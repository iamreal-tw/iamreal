import XCTest
@testable import IamrealApp

// The section updatesFromTheHomeScreen of the test of the four kinds.
extension CardProofTests {
    /// 更新島民證明 of the home screen: one screen, made public as the card signs when the card is as the screen said (#1014). Given up
    /// on the way, whatever it was, nothing is sent: the app left before the record was handed over, a PIN the card refuses, a card
    /// that may have had the PIN, another account than the screen said, another card.
    func updatesFromTheHomeScreen() async throws {
        // The app already signed the remembered name when it learns that a slot is redacted.
        values["malformed_response"] = "`X`"
        for (platform, used) in [("threads", 0), ("threads", 5), ("elsewhere", 0)] {
            let updating = makeModel(keeping: true, expectNoProof: true)
            while let work = updating.work { await work.value }
            try await start(.update, in: updating)
            let signatures = card.signatures
            let firstCount = countsSent.count
            asked.cardStateAnswer = { answer in
                var state = try XCTUnwrap(JSONSerialization.jsonObject(with: answer) as? [String: Any])
                var slots = try XCTUnwrap(state["platforms"] as? [String: Any])
                let hidden = ["commitment": String(repeating: "ab", count: 32)]
                slots[platform] = ["current": hidden, "last_declared": hidden, "switch_count": used] as [String: Any]
                state["platforms"] = slots
                return try JSONSerialization.data(withJSONObject: state)
            }
            try await signs(updating)
            let key = platform == "threads" ? (used == 0 ? "accounts.redacted_current" : "accounts.redacted_exhausted") : "accounts.redacted_unknown"
            XCTAssertTrue(updating.screen.texts.contains(Copy.bundled()(key)))
            XCTAssertEqual(card.signatures, signatures + 2)
            XCTAssertEqual(asked.asked["card-state"], 1)
            XCTAssertFalse(updating.holdsSignatures)
            XCTAssertFalse(updating.holdsPIN)
            XCTAssertFalse(countsSent.dropFirst(firstCount).contains { $0["step"] == "proved" })
            XCTAssertEqual(asked.submitted, [])
            if platform == "threads" {
                let copy = Copy.bundled()
                XCTAssertEqual(updating.screen.buttons.contains { $0.label == copy("accounts.switch") }, used == 0)
                await Snapshot.save(updating, as: used == 0 ? "redacted-current" : "redacted-exhausted")
                if used == 0 {
                    try await press(copy("accounts.switch"), in: updating)
                    updating.type("bob", on: "threads")
                    try await press(copy("common.next"), in: updating)
                } else {
                    try await press(copy("confirm.button_withdraw_all"), in: updating)
                }
                try await signs(updating)
                XCTAssertEqual(updating.screen.step, .confirm)
                if used == 0 {
                    let warning = copy("confirm.linked_redacted", ["account": "@bob"])
                    XCTAssertTrue(updating.screen.texts.contains { $0.contains(warning) })
                } else {
                    XCTAssertTrue(updating.screen.texts.contains(copy("app_sign.confirm_title_withdraw")))
                }
                XCTAssertEqual(asked.submitted, [])
                try await press(copy("common.cancel"), in: updating)
            }
        }
        values["malformed_response"] = nil
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        let say = Copy.bundled()
        let kept = try XCTUnwrap(keptStore.proof)
        func onTheHomeScreen(_ what: String, line: UInt = #line) {
            guard case .kept = model.screen.home else { return XCTFail("\(what): \(model.screen.texts)", line: line) }
            XCTAssertNil(model.screen.place, what, line: line)
            XCTAssertFalse(model.holdsPIN, what, line: line)
            XCTAssertFalse(model.holdsSignatures, what, line: line)
            XCTAssertEqual(asked.submitted, [], "\(what): nothing was sent", line: line)
            XCTAssertEqual(keptStore.proof?.lastCardProof, kept.lastCardProof, what, line: line)
        }
        try await start(.update, in: model)
        XCTAssertNil(model.screen.place, "one screen: no steps")
        XCTAssertEqual(model.screen.texts, [
            "用自然人憑證簽署",
            "簽署後，會公開下列資訊：",
            "有人用一張自然人憑證，表示這個 Threads 帳號是台灣人",
            "@alice",
            "簽署日期", "\(CardProofFlow.dateInTaiwan(now))（今天）",
            "島民編號", "\(kept.shortID) 開頭",
            say("app_sign.private"),
            "公開之後無法刪除。",
            "輸入自然人憑證 PIN 碼",
            "PIN 碼、姓名、憑證和簽章，都不會傳送到伺服器。",
            say("app_sign.agree_sign", ["terms_of_use": say("confirm.terms_of_use"), "privacy_statement": say("confirm.privacy_statement")]),
            "感應卡片，簽署並公開",
            "取消",
        ])
        await Snapshot.save(model, as: "update-sign")
        try await press("取消", in: model)
        onTheHomeScreen("取消")

        // Left while the card's state is asked for, and as the proof is made: nobody is looking, so it is given up.
        let left = "你離開了 app，這次沒有完成，也沒有公開任何東西。"
        let hold = asked.hold
        for proving in [false, true] {
            try await start(.update, in: model)
            asked.hold = { [unowned self, unowned model] what in
                guard what == "card-state" else { return }
                if !proving { return model.seen(.gone) }
                Task { @MainActor in
                    // Once the card's state is known: the fifth of the six items.
                    while model.screen.step == .read, self.items(on: model.screen).filter({ $0.state == .done }).count < 4 { try? await Task.sleep(nanoseconds: 1_000_000) }
                    model.seen(.gone)
                }
            }
            try await signs(model)
            try await until("the home screen, the app left") { model.screen.step == .home }
            asked.hold = hold
            model.seen(.front)
            onTheHomeScreen("left, proving: \(proving)")
            XCTAssertEqual(model.screen.warnings.map(\.text), [left])
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            if !proving { await Snapshot.save(model, as: "update-left") }
        }
        // Left as the card accepts the PIN.
        try await start(.update, in: model)
        card.onceAccepted = { [unowned model] in await model.seen(.gone) }
        try await signs(model)
        model.seen(.front)
        XCTAssertFalse(model.holdsPIN)
        if model.screen.step != .home { try await press("取消", in: model) }
        onTheHomeScreen("left as the card signed")
        // A PIN the card refuses ends it.
        try await start(.update, in: model)
        try await signs(model, typing: "999999")
        onTheHomeScreen("the PIN refused")
        card.triesLeft = 3
        // The card left when it may have had the PIN: typed again, and to no card by itself.
        try await start(.update, in: model)
        let taps = card.taps
        card.nextSignsFail = [.dropped(.sent)]
        try await signs(model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.taps, taps + 1)
        try await press("取消", in: model)
        onTheHomeScreen("the PIN may have been sent")
        // Another account than the screen said, and none: the accounts as the card has them.
        for answer in [cardHas("bob"), cardHas(nil, last: "alice")] {
            try await start(.update, in: model)
            asked.cardStateAnswer = answer
            try await signs(model)
            asked.cardStateAnswer = nil
            XCTAssertEqual(model.screen.step, .accounts, "\(model.screen.texts)")
            XCTAssertEqual(model.screen.place?.step, 2)
            try await press("取消", in: model)
            onTheHomeScreen("another account")
        }
        // Another card, which never had an island proof: stopped; the one of the island proof kept, and it is made public by itself.
        try await start(.update, in: model)
        card.nextTapFinds = newCard
        try await signs(model)
        XCTAssertEqual(model.screen.step, .anotherCard)
        try await press("換一張卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.pinText, "")
        XCTAssertEqual(asked.submitted, [])
        let (tapsThen, states, pins) = (card.taps, asked.asked["card-state", default: 0], card.pinsReceived)
        var during: Screen?
        asked.hold = { [unowned model] what in
            if what == "card-state" {
                during = model.screen
                await Snapshot.save(model, as: "update-state")
                // Drawn no more: the home screen's card is put down where it is seen.
                Snapshot.clear()
            }
            await hold?(what)
        }
        try await signs(model)
        asked.hold = hold
        XCTAssertEqual(during?.texts, [
            "用自然人憑證簽署",
            "可以把卡片拿開了。",
            "請不要關閉 app，也不要切到別的 app。",
            "讀取卡片", "完成",
            "檢查卡片", "完成",
            "確認這張卡片沒有被停用", "完成",
            "查這張卡片現在對應的 Threads 帳號", "進行中……",
            "正在這支手機上計算，大約 5 秒",
            "送出",
        ])
        XCTAssertEqual(card.taps - tapsThen, 1)
        XCTAssertEqual(card.pinsReceived - pins, 1)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.checked, "上次用自然人憑證簽署：今天")
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        XCTAssertEqual(home.finished?.cardLands, true)
        XCTAssertEqual(home.image, keptStore.proof?.cardImage, "the card put down is the new one")
        XCTAssertEqual(keptStore.proof?.cardImageOf, keptStore.proof?.cardImageVersion)
        XCTAssertFalse(model.holdsPIN)
        await Snapshot.save(model, as: "update-home")
    }
}
