import XCTest
@testable import IamrealApp

// The section switchesWithAnotherCardInTheWay of the test of the four kinds.
extension CardProofTests {
    /// 改成別的帳號 of the settings: four screens, the account before the PIN.
    /// Before the tap for another list, and before one made again after the
    /// card accepted the PIN, the cardholder picks up another card: the app
    /// compares the certificates first, and the PIN never reaches that card.
    func switchesWithAnotherCardInTheWay() async throws {
        let other = FakeCard(certificates: [Data([0x30, 0x03, 0x02, 0x01, 0x01])], privateKey: backend.privateKey, pin: backend.pin)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }

        // First given up at the end: the account typed is the one the card has, then changed on the way.
        try await start(.switchAccount, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 4))
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "現在是 @alice，要改成哪個帳號？",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "這張卡片還可以改幾次，會寫在確認的畫面上。",
            "下一步",
            "取消",
        ])
        XCTAssertEqual(typed(in: model), "", "the field starts empty")
        await Snapshot.save(model, as: "4-switch")
        // An empty field goes nowhere: withdrawing is the other action.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        model.type("@Alice", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 4))
        try await signs(model)
        // The account it has is no other account: what the card declares, the field with what was typed one step away.
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 4))
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應 @alice。",
            "改成別的帳號",
            "Threads", "預覽",
            "改了之後，@alice 不再是這張島民證明現在的帳號。", "一張卡片終身最多只能改 5 次，這次之後還可以改 4 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "上一步", "下一步",
            "取消",
        ])
        // The tap for another list, with another card in the way: the PIN is kept, and does not go to that one.
        model.type("bob", on: "threads")
        XCTAssertTrue(model.screen.texts.contains("按下之後，要再感應一次卡片。"))
        card.nextTapFinds = other
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。"), "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
        XCTAssertEqual(model.screen.cancel?.label, "取消")
        XCTAssertEqual(other.taps, 1)
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        await Snapshot.save(model, as: "3-other-card-third")
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertFalse(model.holdsPIN)
        // Back to the field as it was typed, and another account yet: the PIN is gone, and is typed again for the tap.
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "bob")
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
        // 上一步 of that: the accounts, not the card read again.
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "carol.tw")
        try await press("下一步", in: model)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(printed(on: model.screen)?.account, "@carol.tw")
        // 上一步 twice: what the card declares.
        try await press("上一步", in: model)
        try await press("上一步", in: model)
        XCTAssertEqual(Array(model.screen.texts.prefix(4)), ["你的 Threads 帳號", "這張卡片現在對應：", "@alice", "上次用自然人憑證簽署：今天"])
        try await press("取消", in: model)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertFalse(model.holdsSignatures)

        // Then as a cardholder does it: the card leaves once it has accepted the PIN, and is tapped again.
        let (taps, signatures, states) = (card.taps, card.signatures, asked.asked["card-state", default: 0])
        try await toPIN(model, for: .switchAccount, typing: "carol.tw")
        // The card 3 minutes after the start (#553): the challenge the start asked for is too old by the tap, and the
        // phone asks for its own before it.
        let challenges = asked.asked["challenges", default: 0]
        XCTAssertGreaterThan(challenges, 0, "the start asked for a challenge")
        pass(CardProofFlow.heldChallengeSeconds)
        card.nextSignsFail = [.dropped(.accepted)]
        try await signs(model)
        // Another card is picked up: the PIN is the first one's.
        card.nextTapFinds = other
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("這不是剛才讀到的那張卡片，PIN 碼沒有送出。請換回剛才那張卡片，再感應一次。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
        await Snapshot.save(model, as: "3-other-card")

        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertTrue(model.screen.texts.contains("改了之後，任何人都看得出 @alice 和 @carol.tw 用的是同一張自然人憑證。這次會用掉一次改帳號的機會，之後還可以改 4 次。"), "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "改成 @carol.tw"])
        imageHeld = true
        try await press("改成 @carol.tw", in: model)
        XCTAssertEqual(card.taps - taps, 2, "the one it left, and this one; the other card had the tap between")
        XCTAssertEqual(card.signatures - signatures, 2, "two signatures for the card proof")
        XCTAssertEqual(asked.asked["challenges", default: 0] - challenges, 1, "one challenge of its own; the tap made again signs the same")
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        XCTAssertFalse(model.holdsPIN)
        // Another account: its link is to be hung, on the new account's profile. The card had an account before: no face to choose.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4))
        XCTAssertTrue(model.screen.texts.contains("放到 Threads 個人檔案"))
        XCTAssertTrue(model.screen.blocks.contains(.buttons([
            Button(label: "複製連結", action: .copyLink, main: true),
            Button(label: "打開 Threads", action: .openProfile("threads"), spoken: "打開 @carol.tw 的 Threads 個人檔案"),
        ])))
        // The new card's image does not come: 完成 says that it waits, 5 seconds at most, and the home screen is there with no
        // card put down, nor the one of @alice, which the phone still has (#1015).
        XCTAssertNotNil(keptStore.proof?.cardImage)
        XCTAssertNotEqual(keptStore.proof?.cardImageOf, keptStore.proof?.cardImageVersion)
        let pressed = ProcessInfo.processInfo.systemUptime
        try await press("完成", in: model)
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.buttons, [Button(label: "進行中……", action: .restart, enabled: false)])
        for _ in 0..<800 where model.screen.step != .home { try await Task.sleep(nanoseconds: 10_000_000) }
        let waited = ProcessInfo.processInfo.systemUptime - pressed
        XCTAssertGreaterThan(waited, 4.5)
        XCTAssertLessThan(waited, 7)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.card.label, "@carol.tw")
        XCTAssertEqual(home.finished?.title, "島民證明改到 @carol.tw 了")
        XCTAssertEqual(home.finished?.cardLands, false)
        XCTAssertNil(home.image, "not the card of the account before")
        // Once it is here it is shown, and nothing lands then.
        imageHeld = false
        try await until("the new card's image") { if case .kept(let home) = model.screen.home { return home.image != nil } else { return false } }
        guard case .kept(let late) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(late.finished?.cardLands, false)
    }
}
