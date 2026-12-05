import XCTest
@testable import IamrealApp

// Too many people: turned away and let in, for CardProofTests.
extension CardProofTests {
    // Too many people (#420) -----------------------------------------------------------

    /// What a screen says under the item it stopped at, the request ID of this run standing where the copy has its example.
    private func checkWithTheRequestID(_ model: CardProofModel) {
        values["0123456789abcdef"] = "3f9c2a7e5b1d4c80"
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        values["0123456789abcdef"] = nil
    }

    /// A card proof to the accounts with the server turning requests away as too many
    /// (docs/api/card-proof.md, "Rules for every endpoint"; ADR-0026): the
    /// config step 1 asks as the app comes back changes nothing; the start
    /// (`config?start`) turned away keeps step 1, which says so above
    /// the button, and no PIN is asked for; the start
    /// answered, no other config is asked for; the
    /// challenge turned away, no tap is made; the card's state turned away,
    /// 再試一次 asks again without a tap.
    func tooManyToTheList(_ model: CardProofModel) async throws {
        let say = Copy.bundled()
        // The config of step 1 as the app comes back.
        for _ in 0..<500 where asked.asked["config", default: 0] < 2 {
            asked.turnAway["config"] = [CountingBackend.rateLimited]
            model.cameBack()
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        for _ in 0..<500 where asked.turnAway["config"] != [] { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(asked.turnAway["config"], [], "step 1 asked config as the app came back, and it was turned away")
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertFalse(model.screen.texts.contains(say("before.busy")) || model.screen.texts.contains(say("before.paused")), "step 1's config turned away: step 1 as it was")

        // The start turned away: busy, then rate limited.
        for failure in [CountingBackend.busy, CountingBackend.rateLimited] {
            asked.turnAway["config?start"] = [failure]
            let (starts, taps) = (asked.startRequests, card.taps)
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .home, failure.code)
            XCTAssertEqual(model.screen.blocks.last, .message(say("before.busy")), "\(failure.code): the sentence right above the button")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"], failure.code)
            XCTAssertEqual(asked.startRequests, starts + 1, "\(failure.code): config asked with the mark, once")
            XCTAssertEqual(card.taps, taps, "\(failure.code): no card tapped")
            if failure == CountingBackend.busy { await Snapshot.save(model, as: "1-busy") }
        }

        // The start goes through, with no other config. The challenge it
        // asks for is turned away: that is no stop, and the tap asks for its own (#553).
        asked.turnAway["challenges"] = [CountingBackend.busy]
        let plain = asked.asked["config", default: 0]
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .card, "with the start's config")
        XCTAssertFalse(model.screen.texts.contains(say("before.busy")))
        XCTAssertEqual(asked.asked["config", default: 0], plain, "the start's config is the card proof's")
        // Asked for while the first screen comes up.
        for _ in 0..<500 where asked.turnAway["challenges"] != [] { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertEqual(asked.turnAway["challenges"], [], "the start asked for a challenge, and it was turned away")
        try await readsFirst(model, .get)
        model.type("bob", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin

        // The challenge turned away, before the tap: no card is asked for, and the PIN is kept for 再試一次.
        asked.turnAway["challenges"] = [CountingBackend.rateLimited]
        let before = card.taps
        model.perform(.toRead)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains(say("stops.too_many")), "the challenge: \(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertEqual(card.taps, before, "the challenge turned away: no tap")
        XCTAssertTrue(model.holdsPIN, "the challenge turned away: the PIN is kept")
        await Snapshot.save(model, as: "3-busy-challenge")

        // The card's state turned away: the card signed, and 再試一次 asks again.
        asked.turnAway["card-state"] = [CountingBackend.busy]
        model.perform(.readCard)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        XCTAssertEqual(model.screen.step, .read)
        let texts = model.screen.texts
        let halted = texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { texts[$0 - 1] }, "查這張卡片現在對應的 Threads 帳號")
        XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.too_many"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap another list would take")
        XCTAssertTrue(model.holdsSignatures)
        await Snapshot.save(model, as: "3-busy")
        let (taps, pins, states) = (card.taps, card.pinsReceived, asked.asked["card-state", default: 0])
        try await press("再試一次", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.pinText, "")
        XCTAssertEqual(card.taps, taps, "再試一次: no tap")
        XCTAssertEqual(card.pinsReceived, pins, "再試一次: no PIN to the card")
        XCTAssertEqual(asked.asked["card-state"], states + 1)
    }

    /// The confirmation's `button` pressed, with the record turned away as too
    /// many: it stops at 送出 with 再試一次 and 取消, and 再試一次 sends the
    /// same record again. The card is not asked for.
    func tooManyAtTheSubmission(_ model: CardProofModel, button: String) async throws {
        let say = Copy.bundled()
        asked.turnAway["records"] = [CountingBackend.busy]
        let taps = card.taps
        pass(1)
        model.perform(try XCTUnwrap(model.screen.buttons.first { $0.label == button }).action)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        let texts = model.screen.texts
        XCTAssertEqual(model.screen.step, .confirm)
        let halted = texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { texts[$0 - 1] }, "送出")
        XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.too_many"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["再試一次"])
        XCTAssertEqual(model.screen.cancel?.label, "取消")
        XCTAssertFalse(texts.contains(say("stops.submit_failed")))
        await Snapshot.save(model, as: "5-busy-submit")
        try await press("再試一次", in: model)
        XCTAssertEqual(card.taps, taps, "no tap")
        XCTAssertEqual(asked.asked["records"], 2)
    }
}
