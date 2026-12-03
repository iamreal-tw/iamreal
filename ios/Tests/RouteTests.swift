import XCTest
@testable import IamrealApp

/// Which screens a card proof has, by what the cardholder set out to do
/// (#736, 定了的, 9 to 14; design/copy/card-proof.md, app 的來意和步數).
final class RouteTests: XCTestCase {
    private func places(_ route: Route) -> [String] {
        route.screens.map { step in route.place(of: step).map { "\(step) \($0.step)/\($0.of)" } ?? "\(step) none" }
    }

    func testTheFirstTimeIsSixScreensAndSoIsAnotherAccount() {
        for intent in [Intent.get, .switchAccount] {
            XCTAssertEqual(places(Route(intent)), ["read 1/6", "pin 2/6", "accounts 3/6", "confirm 4/6", "yours 5/6", "hang 6/6"])
        }
    }

    func testAnUpdateIsFourAndSoIsAnotherFace() {
        for intent in [Intent.update, .face("glass-white")] {
            XCTAssertEqual(places(Route(intent)), ["read 1/4", "pin 2/4", "confirm 3/4", "yours 4/4"])
        }
    }

    func testWithdrawingIsFourAndEndsWithTheConfirmation() {
        XCTAssertEqual(places(Route(.withdraw)), ["read 1/4", "pin 2/4", "accounts 3/4", "confirm 4/4"])
    }

    /// Above the steps until the confirmation, only for what is begun in the settings (design/copy/app.md, 設定).
    func testOnlyTheSettingsTwoSayWhatTheyAreFor() {
        for intent in [Intent.switchAccount, .withdraw] {
            var route = Route(intent)
            route.accounts = .declared
            XCTAssertEqual(route.screens.filter(route.saysPurpose), [.read, .pin, .accounts])
            route.accounts = .fill
            XCTAssertEqual(route.screens.filter(route.saysPurpose), [.read, .pin], "the card declares nothing to change")
        }
        for intent in [Intent.get, .update] {
            XCTAssertFalse(Route(intent).screens.contains(where: Route(intent).saysPurpose))
        }
    }

    /// #902: an update for another face says which on every step before the card signs, the confirmation too, which says nothing of a face.
    func testAnUpdateForAnotherFaceSaysWhichUpToTheConfirmation() {
        let route = Route(.face("glass-white"))
        XCTAssertEqual(route.screens.filter(route.saysPurpose), [.read, .pin, .confirm])
    }

    func testACardThatDeclaresNothingIsTheFirstTimeWhateverTheIntent() {
        for intent in [Intent.get, .update, .switchAccount, .withdraw, .face("glass-white")] {
            var route = Route(intent)
            route.accounts = .fill
            XCTAssertEqual(route.place(of: .accounts), Route.Place(step: 3, of: 6), "\(intent)")
        }
    }

    /// From step 5 on, what the record does says how many there are.
    func testFromTheConfirmationTheOutcomeSays() {
        var route = Route(.get)
        route.accounts = .declared
        route.outcome = .unchanged
        XCTAssertEqual(places(route), ["read 1/5", "pin 2/5", "accounts 3/5", "confirm 4/5", "yours 5/5"])
        route.outcome = .withdrawn
        XCTAssertEqual(route.place(of: .confirm), Route.Place(step: 4, of: 4))
        route.outcome = .changed
        XCTAssertEqual(route.place(of: .hang), Route.Place(step: 6, of: 6))
        // An update gone back to step 4, where another account is filled in.
        route = Route(.update)
        route.accounts = .declared
        XCTAssertEqual(route.place(of: .accounts), Route.Place(step: 3, of: 6))
    }

    func testAnUpdateRecordedAsAChangeIsSix() {
        var route = Route(.update)
        route.accounts = .skipped
        route.outcome = .changed
        XCTAssertEqual(route.place(of: .yours), Route.Place(step: 5, of: 6))
        XCTAssertEqual(route.place(of: .hang), Route.Place(step: 6, of: 6))
    }

    func testTheLimitOfADayIsSaidOnTheThirdScreenOfTheIntents() {
        var route = Route(.update)
        route.accounts = .skipped
        XCTAssertEqual(route.place(of: .accounts), Route.Place(step: 3, of: 4))
    }

    func testAScreenThatIsNoStepHasNoPlace() {
        for step in [Screen.Step.home, .unavailable, .faces, .withdrawn] {
            XCTAssertNil(Route(.get).place(of: step))
        }
    }
}
