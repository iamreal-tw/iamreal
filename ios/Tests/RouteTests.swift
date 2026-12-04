import XCTest
@testable import IamrealApp

/// The steps a card proof has, by what the cardholder set out to do and by
/// what the card has (design/copy/card-proof.md, app 的來意和步數).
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

    /// The card read first, then the account and the signing, and the confirmation; a face and the link after it.
    func testTheFirstTimeIsSixSteps() {
        for intent in [Intent.get, .newCard] {
            XCTAssertEqual(places(route(intent), [.card, .accounts, .pin, .read]), ["card 1/6", "accounts 2/6", "pin 3/6", "read 3/6"])
            XCTAssertEqual(places(route(intent, nil, .changed), [.confirm, .yours, .hang]), ["confirm 4/6", "yours 5/6", "hang 6/6"])
        }
    }

    func testAnotherAccountIsFour() {
        XCTAssertEqual(places(route(.switchAccount), [.accounts, .pin, .read]), ["accounts 1/4", "pin 2/4", "read 2/4"])
        XCTAssertEqual(places(route(.switchAccount, nil, .changed), [.confirm, .hang]), ["confirm 3/4", "hang 4/4"])
    }

    /// An update is one screen, with no steps to count.
    func testAnUpdateHasNoStepsAndNeitherHasAnotherFace() {
        for intent in [Intent.update, .face("glass-white")] {
            XCTAssertEqual(places(route(intent), [.pin, .read]), ["pin none", "read none"])
        }
    }

    func testWithdrawingIsTwoAndEndsWithTheConfirmation() {
        XCTAssertEqual(places(route(.withdraw), [.pin, .read]), ["pin 1/2", "read 1/2"])
        XCTAssertEqual(places(route(.withdraw, nil, .withdrawn), [.confirm]), ["confirm 2/2"])
    }

    /// The account typed is the one the card has: the confirmation is the last, with no face to choose and no link to hang.
    func testGettingTheAccountTheCardHasIsFour() {
        var had = route(.get, nil, .unchanged)
        had.had = true
        XCTAssertEqual(places(had, [.confirm]), ["confirm 4/4"])
    }

    /// What the card has is not what was pressed: the accounts come after the tap. Where they were typed first they are that step again.
    func testTheAccountsAsTheCardHasThem() {
        XCTAssertEqual(places(route(.get, .declared), [.accounts, .pin]), ["accounts 2/5", "pin 3/5"])
        XCTAssertEqual(places(route(.get, .fill), [.accounts, .pin]), ["accounts 2/6", "pin 3/6"])
        XCTAssertEqual(places(route(.switchAccount, .declared), [.accounts, .pin]), ["accounts 1/4", "pin 2/4"])
        XCTAssertEqual(places(route(.switchAccount, .fill), [.accounts, .pin]), ["accounts 1/5", "pin 2/5"])
        // One step more, the second, where the signing was the first; the PIN asked for after them is no step before theirs (#972).
        for intent in [Intent.update, .face("glass-white")] {
            XCTAssertEqual(places(route(intent, .declared), [.accounts, .pin]), ["accounts 2/4", "pin 2/4"], "\(intent)")
        }
        XCTAssertEqual(places(route(.withdraw, .declared), [.accounts, .pin]), ["accounts 2/3", "pin 2/3"], "only the withdrawal, and its confirmation, are left")
        for intent in [Intent.update, .face("glass-white"), .withdraw] {
            XCTAssertEqual(places(route(intent, .fill), [.accounts, .pin]), ["accounts 2/5", "pin 2/5"], "\(intent)")
            XCTAssertEqual(places(route(intent, .limit), [.accounts]), ["accounts 2/2"], "\(intent)")
        }
        // From there on: the confirmation next, and after it what is new to the card.
        for intent in [Intent.update, .withdraw] {
            XCTAssertEqual(places(route(intent, .declared, .changed), [.confirm, .hang]), ["confirm 3/4", "hang 4/4"], "\(intent)")
            XCTAssertEqual(places(route(intent, .declared, .unchanged), [.confirm]), ["confirm 3/3"], "\(intent)")
            XCTAssertEqual(places(route(intent, .declared, .withdrawn), [.confirm]), ["confirm 3/3"], "\(intent)")
            XCTAssertEqual(places(route(intent, .fill, .changed), [.confirm, .yours, .hang]), ["confirm 3/5", "yours 4/5", "hang 5/5"], "\(intent)")
        }
    }

    func testAScreenThatIsNoStepHasNoPlace() {
        for step in [Screen.Step.home, .unavailable, .faces, .withdrawn, .newCard, .anotherCard] {
            XCTAssertNil(Route(.get).place(of: step))
        }
    }

    /// #902: an update for another face says which, above its steps up to the confirmation; nothing else says what it is for there,
    /// the frame does.
    func testOnlyAnotherFaceSaysWhich() {
        let steps: [Screen.Step] = [.card, .accounts, .pin, .read, .confirm, .yours, .hang]
        for intent in [Intent.get, .newCard, .update, .switchAccount, .withdraw] {
            XCTAssertEqual(steps.filter(route(intent).saysFace), [])
        }
        XCTAssertEqual(steps.filter(route(.face("glass-white")).saysFace), [.accounts, .pin, .read, .confirm])
        XCTAssertEqual(steps.filter(route(.face("glass-white"), .fill).saysFace), [.pin, .read, .confirm], "the card declares nothing to change")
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
        XCTAssertEqual(done(.newCard), done(.get))
        XCTAssertEqual(done(.update), [false, true, false, false, false])
        XCTAssertEqual(done(.face("glass-white")), [false, true, false, false, false])
        XCTAssertEqual(done(.switchAccount), [false, false, true, false, false])
        XCTAssertEqual(done(.withdraw), [false, false, false, false, true])
        // 停用 @alice 的島民證明, and the card has another account now.
        XCTAssertFalse(Intent.withdraw.isWhatWasPressed(consequence("withdraw", "bob", current: "bob"), kept: "alice"))
    }
}
