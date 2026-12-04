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
        assertAt(0, [0.22, 1.45, -10, 0, 1, 0])
        assertAt(120, [0.1936, 1.396, -8.8, 1, 0.9424, 0])
        assertAt(500, [0, 0.965, 0, 1, 0, 0])
        assertAt(860, [0, 1, 0, 1, 0, 1])
        XCTAssertEqual(CardLanding.at(5000), CardLanding.Frame())
    }

    func testTheScreenShakesAsTheCardTouchesTheTableAndComesToRest() {
        XCTAssertEqual(CardLanding.at(499).shake, 0)
        XCTAssertEqual(CardLanding.at(500).shake, 5)
        XCTAssertEqual(CardLanding.at(859.999).shake, 0, accuracy: 0.05)
        XCTAssertEqual(CardLanding.at(860).shake, 0)
    }

    func testTheWordsComeUpAfterIt() {
        for (words, from) in [(CardLanding.Words.title, 620.0), (.rest, 800.0)] {
            XCTAssertEqual(words.come(at: 0), 0)
            XCTAssertEqual(words.come(at: from), 0)
            XCTAssertEqual(words.come(at: from + 320), 1)
        }
        XCTAssertEqual(CardLanding.ends, 1120)
    }

    func testNothingJumpsOnTheWay() {
        var before = numbers(0)
        for ms in 1...860 {
            let now = numbers(Double(ms))
            // Of the turn, in degrees, a fifth of one; of the rest, a fiftieth.
            for i in now.indices { XCTAssertLessThan(abs(now[i] - before[i]), i == 2 ? 0.2 : 0.02, "number \(i) at \(ms) ms") }
            before = now
        }
    }
}
