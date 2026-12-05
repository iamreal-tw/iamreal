import XCTest
@testable import IamrealApp

// The tests of the date.
extension CardProofTests {
    // The date -------------------------------------------------------------------

    /// The phone's date is not the server's: the challenge is dated
    /// another day, and the card proof stops before the tap. The
    /// card is not asked to sign what no record can be made of.
    func testAChallengeOfAnotherDateStopsBeforeTheTap() async throws {
        // The phone is on the last day; the back end, whose challenge it is, on the one before.
        try await backend.setClock(backend.start.addingTimeInterval(24 * 3600))
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        let model = makeModel()
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("這支手機的日期和伺服器不一致，請檢查手機的時間。"), "\(model.screen.texts)")
        // An error to report (card-proof.md, "後端回錯誤時", app): no request ID, the app found it itself.
        XCTAssertTrue(model.screen.texts.contains("回報問題"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["重新輸入 PIN 碼"])
        XCTAssertEqual(card.taps, 1, "no tap but the one that read it")
        XCTAssertFalse(model.holdsPIN)
    }

    /// Midnight between the start and the tap: the start's challenge is of the day before, so one of the new day is asked for
    /// before the card is, and the card signs that one.
    func testMidnightBetweenTheStartAndTheTapAsksForAChallengeOfTheNewDay() async throws {
        // 23:59 in Taiwan, the day before the last.
        let (day, taiwan) = (24.0 * 3600, 8.0 * 3600)
        let lastDay = backend.start.addingTimeInterval(2 * day).timeIntervalSince1970 + taiwan
        now = Date(timeIntervalSince1970: (lastDay / day).rounded(.down) * day - taiwan - 60)
        try await backend.setClock(now)
        let model = makeModel()
        try await toPIN(model)
        XCTAssertEqual(asked.asked["challenges"], 1, "the start's")
        let before = CardProofFlow.dateInTaiwan(now)
        // Well under the 3 minutes the start's challenge is held for.
        pass(2 * 60)
        try await backend.setClock(now)
        XCTAssertNotEqual(CardProofFlow.dateInTaiwan(now), before)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(asked.asked["challenges"], 2, "one of the new day")
        XCTAssertEqual(card.taps, 2)
        XCTAssertTrue(model.screen.texts.contains { $0.hasPrefix(CardProofFlow.dateInTaiwan(now)) }, "\(model.screen.texts)")
        try await press("取消", in: model)
        XCTAssertEqual(asked.submitted, [])
    }

    /// An update whose screen said a date, and the card held to the phone after midnight: the confirmation, with the new date, and
    /// nothing is sent before its button. The app left there: given up, as an update is, and the home screen says so (#1014).
    func testAnUpdateSignedAfterMidnightIsConfirmedWithTheNewDate() async throws {
        let (day, taiwan) = (24.0 * 3600, 8.0 * 3600)
        let lastDay = backend.start.addingTimeInterval(2 * day).timeIntervalSince1970 + taiwan
        let midnight = Date(timeIntervalSince1970: (lastDay / day).rounded(.down) * day - taiwan)
        now = midnight.addingTimeInterval(-600)
        try await backend.setClock(now)
        try await keepsTheCardsProof()
        for leaves in [false, true] {
            now = midnight.addingTimeInterval(-60)
            try await backend.setClock(now)
            let before = CardProofFlow.dateInTaiwan(now)
            let model = makeModel(keeping: true)
            while let work = model.work { await work.value }
            asked.cardStateAnswer = cardHas("alice")
            try await start(.update, in: model)
            XCTAssertTrue(model.screen.texts.contains("\(before)（今天）"), "\(model.screen.texts)")
            pass(2 * 60)
            try await backend.setClock(now)
            let after = CardProofFlow.dateInTaiwan(now)
            XCTAssertNotEqual(after, before)
            let taps = card.taps
            try await signs(model)
            XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
            XCTAssertEqual(card.taps, taps + 1)
            XCTAssertEqual(printed(on: model.screen)?.account, "@alice")
            XCTAssertTrue(model.screen.texts.contains { $0.hasPrefix(after) }, "\(model.screen.texts)")
            XCTAssertFalse(model.screen.texts.contains { $0.contains(before) }, "\(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons.last?.label, "公開島民證明")
            XCTAssertTrue(model.holdsSignatures)
            XCTAssertFalse(model.holdsPIN)
            // It waits for its button.
            try await Task.sleep(nanoseconds: 1_500_000_000)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertEqual(asked.submitted, [])
            if leaves {
                model.seen(.gone)
                XCTAssertEqual(model.screen.step, .home)
                model.seen(.front)
                XCTAssertEqual(model.screen.warnings.map(\.text), ["你離開了 app，這次沒有完成，也沒有公開任何東西。"])
            } else {
                try await press("取消", in: model)
                XCTAssertEqual(model.screen.warnings, [])
            }
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertFalse(model.holdsSignatures)
            XCTAssertEqual(asked.submitted, [])
            XCTAssertEqual(keptStore.proof?.lastCardProof, "2026-11-06")
        }
    }
}
