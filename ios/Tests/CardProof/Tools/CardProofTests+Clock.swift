import XCTest
@testable import IamrealApp

// The day and the clocks, for CardProofTests.
extension CardProofTests {
    // ---------------------------------------------------------------------------

    /// Two days after the back end started: the last day the test of the
    /// four kinds uses, on which it makes no record, so that these tests,
    /// which make none either, can run before it or after it.
    func onTheLastDay() async throws {
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        try await backend.setClock(now)
    }

    /// Time passes, on both clocks.
    func pass(_ seconds: TimeInterval) {
        now = now.addingTimeInterval(seconds)
        elapsed += seconds
    }
}
