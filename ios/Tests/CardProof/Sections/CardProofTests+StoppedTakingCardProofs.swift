import XCTest
@testable import IamrealApp

// The section cardProofsStopped of the test of the four kinds.
extension CardProofTests {
    // Card proofs stopped -----------------------------------------------------------

    /// The maintainer stops taking card proofs, and takes them again
    /// (app-backend.ts, PUT /__app-test/paused; #394, #402): the app opened
    /// while they are stopped says so at step 1, in place of 取得我的島民證明, and
    /// asks again as it comes back; stopped after step 1, `challenges` answers
    /// `paused` before the tap, then `records` after the confirmation:
    /// the pause sentence for each reason, and only 回到開頭, after which step 1 says they are
    /// stopped. No record is made.
    func cardProofsStopped() async throws {
        let say = Copy.bundled()
        func until(_ what: String, _ condition: () -> Bool) async throws {
            for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
            XCTAssertTrue(condition(), what)
        }
        func stepOneStopped(_ model: CardProofModel, _ context: String, copyKey: String = "before.paused") async throws {
            try await until("\(context): step 1 says card proofs are stopped") { model.screen.texts.contains(say(copyKey)) }
            XCTAssertEqual(model.screen.step, .home, context)
            XCTAssertFalse(model.screen.buttons.map(\.label).contains("取得我的島民證明"), "\(context): no 取得我的島民證明")
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        }
        /// Presses the way on, which stops: the request ID of this run stands where the copy has its example.
        func goesOnAndStops(_ model: CardProofModel) async throws {
            let button = try XCTUnwrap(model.screen.buttons.last)
            pass(1)
            model.perform(button.action)
            while let work = model.work { await work.value }
            let prefix = say("stops.request_id", ["request_id": ""])
            let ids = model.screen.texts.filter { $0.hasPrefix(prefix) && $0 != prefix }.map { String($0.dropFirst(prefix.count)) }
            for id in ids { values[id] = "3f9c2a7e5b1d4c80" }
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            for id in ids { values[id] = nil }
        }
        let requestID = say("stops.request_id", ["request_id": ""])
        func stopped(_ model: CardProofModel, on step: Screen.Step, _ context: String, copyKey: String = "stops.paused") {
            let texts = model.screen.texts
            XCTAssertEqual(model.screen.step, step, context)
            XCTAssertTrue(texts.contains(say(copyKey)), "\(context): \(texts)")
            XCTAssertTrue(texts.contains { $0.hasPrefix(requestID) && $0 != requestID }, "\(context): the request ID")
            XCTAssertEqual(model.screen.buttons.map(\.label), [copyKey == "stops.account_redacted" ? say("accounts.switch") : "回到開頭"], "\(context): only 回到開頭, not 再試一次")
            if copyKey != "stops.account_redacted" { XCTAssertNil(model.screen.cancel, context) }
            XCTAssertFalse(model.holdsPIN, context)
        }

        // The app opened while card proofs are stopped; taken again while it was away.
        try await backend.setPaused(true)
        let model = makeModel()
        try await stepOneStopped(model, "opened while card proofs are stopped")
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        XCTAssertFalse(model.screen.texts.contains(say("before.paused")))

        // Stopped after step 1: challenges answers paused, before the tap. The challenge the start asks for is turned
        // away, so that the tap asks for its own (#553).
        asked.turnAway["challenges"] = [CountingBackend.busy]
        try await toPIN(model)
        model.pinText = backend.pin
        try await backend.setPaused(true)
        let taps = card.taps
        try await goesOnAndStops(model)
        stopped(model, on: .read, "challenges paused")
        XCTAssertEqual(card.taps, taps, "challenges paused: the card was not asked to sign")
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "challenges paused, 回到開頭")

        // Stopped once the challenge was issued: records answers paused, after the card signed and the proof was computed.
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        try await toConfirmation(model)
        asked.beforeSubmit = { [backend] in try await backend!.setPaused(true, proofUntrusted: true) }
        try await goesOnAndStops(model)
        asked.beforeSubmit = nil
        stopped(model, on: .confirm, "records paused", copyKey: "stops.paused_proof_untrusted")
        let halted = model.screen.texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { model.screen.texts[$0 - 1] }, "送出")
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "records paused, 回到開頭", copyKey: "before.paused_proof_untrusted")

        // Taken again: the first declaration goes through, with a card that has not been tapped yet.
        try await backend.setPaused(false)
        let refused = makeModel()
        try await toConfirmation(refused)
        asked.turnAway["records"] = [BackendFailure(code: "account_redacted", requestID: "3f9c2a7e5b1d4c80", status: 400)]
        try await goesOnAndStops(refused)
        stopped(refused, on: .confirm, "redacted account", copyKey: "stops.account_redacted")
        await Snapshot.save(refused, as: "account-refused")
        try await press(Copy.bundled()("accounts.switch"), in: refused)
        XCTAssertEqual(refused.screen.step, .accounts)
        await Snapshot.save(refused, as: "account-refused-retry")
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
    }
}
