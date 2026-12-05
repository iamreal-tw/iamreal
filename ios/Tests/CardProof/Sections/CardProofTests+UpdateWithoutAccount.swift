import XCTest
@testable import IamrealApp

// The section updatesACardThatDeclaresNothing of the test of the four kinds.
extension CardProofTests {
    /// 更新島民證明 with a card that declares no account now: withdrawn on another phone, and this one still keeps it. The
    /// fields to fill, as the first time (#736, 定了的, 13).
    func updatesACardThatDeclaresNothing(keeping kept: KeptProof?) async throws {
        keptStore = MemoryKeptProofStore(try XCTUnwrap(kept))
        // The day after: the card has had its 3 card proofs on this one.
        now = now.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        try await tapCard(model, for: .update)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在沒有對應任何帳號。"), "\(model.screen.texts)")
        XCTAssertEqual(typed(in: model), "")
        await Snapshot.save(model, as: "4-update-nothing-declared")
        // Another account than the one the card signed takes a tap more, which the screen says; the one it signed does not.
        let line = "按下之後，要再感應一次卡片。"
        model.type("bob", on: "threads")
        XCTAssertTrue(model.screen.texts.contains(line))
        model.type("@Carol.tw", on: "threads")
        XCTAssertFalse(model.screen.texts.contains(line))
        let taps = card.taps
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 5))
        XCTAssertEqual(card.taps, taps, "the list the card signed: no tap")
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
    }
}
