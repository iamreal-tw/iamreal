import XCTest
@testable import IamrealApp

// The section comesAgain of the test of the four kinds.
extension CardProofTests {
    /// A phone that keeps no island proof, with a card that has @alice, and @bob typed for 取得我的島民證明: not what was
    /// pressed, so the accounts as the card has them, and nothing sent. 更新島民證明 there is another list than the one the
    /// card signed: another tap, with the PIN kept, and the confirmation. No link to hang, and the phone keeps the card.
    func comesAgain() async throws {
        keptStore = MemoryKeptProofStore()
        let model = makeModel(keeping: true)
        let (taps, signatures, pins) = (card.taps, card.signatures, card.pinsReceived)
        // Too many people on the way (#420): step 1, the start's config, the challenge, and the card's state turned away.
        try await tooManyToTheList(model)
        // The account is not typed again: the main button is the card proof again. Each of the two lists was not signed.
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應：",
            "@alice",
            "上次用自然人憑證簽署：今天",
            "更新島民證明",
            "帳號不變，把島民證明上的簽署日期更新成今天。",
            "按下之後，要再感應一次卡片。",
            "改成別的帳號",
            "停用 @alice 的島民證明",
            "按下之後，要再感應一次卡片。",
            "取消",
        ])
        XCTAssertNil(typed(in: model), "no field")
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        XCTAssertEqual(asked.submitted, [])
        XCTAssertTrue(model.holdsPIN, "for the tap another list takes")
        await Snapshot.save(model, as: "accounts-declared")

        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.taps - taps, 3, "the list had not been signed")
        XCTAssertEqual(card.signatures - signatures, 3)
        XCTAssertEqual(card.pinsReceived - pins, 2, "the PIN was not typed again")
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "公開島民證明"])
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4), "the account has not changed: no face to choose, no link to hang")
        // Back: the screen the button was pressed on, whose list is the one signed now.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在對應："))
        XCTAssertEqual(model.screen.texts.filter { $0 == "按下之後，要再感應一次卡片。" }.count, 1, "under 停用 only")
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.taps - taps, 3, "signed already: no tap")

        // The reminder is on, as a cardholder who turned it on the last time has it.
        await reminders.turnOn(interval: .weeks12, time: .evening)
        // The record turned away (#420): sent again, with no card; then the home screen, nothing chosen.
        let asksOfFaces = { self.facesAsked.filter { $0.hasPrefix("card-face") || $0.hasPrefix("face-preview") }.count }
        let before = asksOfFaces()
        try await tooManyAtTheSubmission(model, button: "公開島民證明")
        // Set again from today, as last chosen.
        XCTAssertEqual(reminderStore.kept, ReminderSettings(interval: .weeks12, time: .evening, next: Day(now).adding(days: 84)))
        XCTAssertEqual(asksOfFaces(), before, "no face picked, none chosen nor drawn")
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        XCTAssertEqual(keptStore.proof?.account, "alice", "the phone keeps it now")
        // Its face, chosen on the other phone, comes with the card's page and its image.
        try await until("the kept proof's face and image") { keptStore.proof?.face != nil && keptStore.proof?.cardImage != nil }
    }
}
