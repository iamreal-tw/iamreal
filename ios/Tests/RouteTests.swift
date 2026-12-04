import XCTest
@testable import IamrealApp

/// The steps a card proof has, by what the cardholder set out to do and by
/// what the card has (design/copy/card-proof.md, app：只感應一次, 來意和步數).
final class RouteTests: XCTestCase {
    private func places(_ route: Route, _ steps: [Screen.Step]) -> [String] {
        steps.map { step in route.place(of: step).map { "\(step) \($0.step)/\($0.of)" } ?? "\(step) none" }
    }

    private func route(_ intent: Intent, _ accounts: Route.Accounts? = nil, _ outcome: Route.Outcome? = nil) -> Route {
        var route = Route(intent)
        route.accounts = accounts
        route.outcome = outcome
        return route
    }

    /// The account and the PIN before the tap, and the confirmation right after it.
    func testTheFirstTimeIsSixStepsAndSoIsAnotherAccount() {
        for intent in [Intent.get, .switchAccount] {
            XCTAssertEqual(places(route(intent), [.accounts, .pin, .read]), ["accounts 1/6", "pin 2/6", "read 3/6"])
            XCTAssertEqual(places(route(intent, nil, .changed), [.confirm, .yours, .hang]), ["confirm 4/6", "yours 5/6", "hang 6/6"])
        }
    }

    func testAnUpdateIsFourAndSoIsAnotherFace() {
        for intent in [Intent.update, .face("glass-white")] {
            XCTAssertEqual(places(route(intent), [.pin, .read]), ["pin 1/4", "read 2/4"])
            XCTAssertEqual(places(route(intent, nil, .unchanged), [.confirm, .yours]), ["confirm 3/4", "yours 4/4"])
        }
    }

    func testWithdrawingIsThreeAndEndsWithTheConfirmation() {
        XCTAssertEqual(places(route(.withdraw), [.pin, .read]), ["pin 1/3", "read 2/3"])
        XCTAssertEqual(places(route(.withdraw, nil, .withdrawn), [.confirm]), ["confirm 3/3"])
    }

    /// The account typed is the one the card has: the confirmation says it is an update, with no link to hang.
    func testGettingTheAccountTheCardHasIsFive() {
        XCTAssertEqual(places(route(.get, nil, .unchanged), [.confirm, .yours]), ["confirm 4/5", "yours 5/5"])
    }

    /// What the card has is not what was pressed: the accounts come after the tap. Where they were typed first they are that step again.
    func testTheAccountsAsTheCardHasThem() {
        for accounts in [Route.Accounts.declared, .fill, .limit] {
            for intent in [Intent.get, .switchAccount] {
                XCTAssertEqual(places(route(intent, accounts), [.accounts]), ["accounts 1/6"], "\(intent) \(accounts)")
            }
        }
        for intent in [Intent.update, .face("glass-white"), .withdraw] {
            XCTAssertEqual(places(route(intent, .fill), [.accounts]), ["accounts 3/6"], "\(intent)")
            XCTAssertEqual(places(route(intent, .limit), [.accounts]), ["accounts 3/4"], "\(intent)")
        }
        XCTAssertEqual(places(route(.update, .declared), [.accounts]), ["accounts 3/6"])
        XCTAssertEqual(places(route(.withdraw, .declared), [.accounts]), ["accounts 3/4"], "only the withdrawal, and its confirmation, are left")
        // The PIN asked for after them, for the list chosen there: no step before theirs (#972).
        for accounts in [Route.Accounts.declared, .fill] {
            for intent in [Intent.get, .switchAccount] {
                XCTAssertEqual(places(route(intent, accounts), [.pin]), ["pin 2/6"], "\(intent) \(accounts)")
            }
            for intent in [Intent.update, .face("glass-white")] {
                XCTAssertEqual(places(route(intent, accounts), [.pin]), ["pin 3/6"], "\(intent) \(accounts)")
            }
        }
        XCTAssertEqual(places(route(.withdraw, .declared), [.pin]), ["pin 3/4"])
        XCTAssertEqual(places(route(.withdraw, .fill), [.pin]), ["pin 3/6"])
        // From there the confirmation is the fourth, whatever was pressed on the home screen.
        for intent in [Intent.get, .switchAccount, .update, .withdraw] {
            XCTAssertEqual(places(route(intent, .declared, .changed), [.confirm, .yours, .hang]), ["confirm 4/6", "yours 5/6", "hang 6/6"], "\(intent)")
            XCTAssertEqual(places(route(intent, .declared, .unchanged), [.confirm, .yours]), ["confirm 4/5", "yours 5/5"], "\(intent)")
            XCTAssertEqual(places(route(intent, .declared, .withdrawn), [.confirm]), ["confirm 4/4"], "\(intent)")
        }
    }

    func testAnUpdateRecordedAsAChangeIsSix() {
        XCTAssertEqual(places(route(.update, nil, .changed), [.yours, .hang]), ["yours 5/6", "hang 6/6"])
    }

    func testAScreenThatIsNoStepHasNoPlace() {
        for step in [Screen.Step.home, .unavailable, .faces, .withdrawn] {
            XCTAssertNil(Route(.get).place(of: step))
        }
    }

    /// Above the steps until the confirmation, only for what is begun in the settings (design/copy/app.md, 設定).
    func testOnlyTheSettingsTwoSayWhatTheyAreFor() {
        let steps: [Screen.Step] = [.accounts, .pin, .read, .confirm, .yours, .hang]
        for intent in [Intent.switchAccount, .withdraw] {
            XCTAssertEqual(steps.filter(route(intent).saysPurpose), [.accounts, .pin, .read])
            XCTAssertEqual(steps.filter(route(intent, .declared).saysPurpose), [.accounts, .pin, .read])
            XCTAssertEqual(steps.filter(route(intent, .fill).saysPurpose), [.pin, .read], "the card declares nothing to change")
        }
        for intent in [Intent.get, .update] {
            XCTAssertEqual(steps.filter(route(intent).saysPurpose), [])
        }
        // #902: an update for another face says which up to the confirmation, which says nothing of a face itself.
        XCTAssertEqual(steps.filter(route(.face("glass-white")).saysPurpose), [.accounts, .pin, .read, .confirm])
    }

    // What the card has against what was pressed -------------------------------------------------

    private func consequence(_ kind: String, _ username: String, current: String?) -> CardProofFlow.Consequence {
        CardProofFlow.Consequence(
            accounts: kind == "withdraw" ? [] : [.init(platform: "threads", username: username)],
            rows: [.init(platform: "threads", known: true, kind: kind, username: username, current: current, previous: nil, switchesLeft: nil)],
            today: "2026-11-16")
    }

    /// Whether the confirmation comes right after the tap, for every intent
    /// and what the list signed does (card-proof.md, 來意和步數).
    func testTheConfirmationComesOnlyForWhatWasPressed() {
        let first = consequence("first", "alice", current: nil)
        let refresh = consequence("refresh", "alice", current: "alice")
        let change = consequence("switch", "bob", current: "alice")
        // The card withdrew its account before: by the rules a switch, with no account to change.
        let afterWithdrawing = consequence("switch", "bob", current: nil)
        let withdrawal = consequence("withdraw", "alice", current: "alice")
        func done(_ intent: Intent) -> [Bool] {
            [first, refresh, change, afterWithdrawing, withdrawal].map { intent.isWhatWasPressed($0, kept: "alice") }
        }
        XCTAssertEqual(done(.get), [true, true, false, true, false])
        XCTAssertEqual(done(.update), [false, true, false, false, false])
        XCTAssertEqual(done(.face("glass-white")), [false, true, false, false, false])
        XCTAssertEqual(done(.switchAccount), [false, false, true, false, false])
        XCTAssertEqual(done(.withdraw), [false, false, false, false, true])
        // 停用 @alice 的島民證明, and the card has another account now.
        XCTAssertFalse(Intent.withdraw.isWhatWasPressed(consequence("withdraw", "bob", current: "bob"), kept: "alice"))
    }
}
