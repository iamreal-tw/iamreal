import XCTest
@testable import IamrealApp

/// The card put down on the home screen after a card proof
/// (design/DESIGN.md, 動態; the same numbers as Android's CardLandingTest).
final class CardLandingTests: XCTestCase {
    private func numbers(_ ms: Double) -> [Double] {
        let f = CardLanding.at(ms)
        return [f.above, f.scale, f.turn, f.opacity, f.height, f.settled]
    }

    private func assertAt(_ ms: Double, _ expected: [Double], line: UInt = #line) {
        for (e, n) in zip(expected, numbers(ms)) { XCTAssertEqual(e, n, accuracy: 0.0001, "at \(ms) ms", line: line) }
    }

    func testAboveItsPlaceAndTurnedDownToTheTableThenAtRest() {
        assertAt(0, [0.06, 1.08, -5, 0, 1, 0])
        assertAt(128, [0.05, 1.07, -4.4, 1, 0.8976, 0])
        assertAt(400, [0, 0.985, 0, 1, 0, 0])
        assertAt(640, [0, 1, 0, 1, 0, 1])
        XCTAssertEqual(CardLanding.at(5000), CardLanding.Frame())
    }

    func testNothingJumpsOnTheWay() {
        var before = numbers(0)
        for ms in 1...640 {
            let now = numbers(Double(ms))
            // Of the turn, in degrees, a fifth of one; of the rest, a fiftieth.
            for i in now.indices { XCTAssertLessThan(abs(now[i] - before[i]), i == 2 ? 0.2 : 0.02, "number \(i) at \(ms) ms") }
            before = now
        }
    }
}
