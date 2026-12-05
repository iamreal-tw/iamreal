import XCTest
@testable import IamrealApp

// The test of the confirmation cancelled.
extension CardProofTests {
    // The PIN ---------------------------------------------------------------------

    /// 取消 of the confirmation: the signatures are dropped, and no record is sent.
    func testCancellingTheConfirmationDropsTheSignaturesAndSendsNothing() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        XCTAssertTrue(model.holdsSignatures)
        XCTAssertFalse(model.holdsPIN)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(card.taps, 2)
    }
}
