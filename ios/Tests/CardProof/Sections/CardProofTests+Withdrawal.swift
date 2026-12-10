import XCTest
@testable import IamrealApp

// The section withdraws of the test of the four kinds.
extension CardProofTests {
    func testTheHomeButtonWorksAfterTheWithdrawalReminderIsScheduled() async throws {
        try await keepsTheCardsProof()
        let model = makeModel(keeping: true, recordBody: Data("{}".utf8))
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model, for: .withdraw)
        XCTAssertEqual(model.screen.step, .confirm)
        let enabled = await reminders.turnOn(interval: .suggested, time: .evening)
        XCTAssertTrue(enabled)
        let scheduledBefore = notifier.scheduled.count
        let (released, release) = AsyncStream<Void>.makeStream()
        notifier.beforeScheduleReturns = { for await _ in released { break } }
        defer { release.finish() }

        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kinds":[{"platform":"threads","kind":"withdraw","username":"alice","account_cards":null}]}"#.utf8)
        pass(1)
        model.perform(.declare)
        let submission = try XCTUnwrap(model.work)
        try await until("the reminder is being scheduled") { notifier.scheduled.count > scheduledBefore }
        XCTAssertFalse(model.screen.buttons.contains(where: \.enabled), "the home button must wait for reminder scheduling")
        XCTAssertNil(model.screen.settings, "home settings must wait for reminder scheduling")
        release.finish()
        try await until("the withdrawal returned home") { model.screen.step == .home }
        let get = try XCTUnwrap(model.screen.buttons.first { $0.action == .start(.get) && $0.enabled })
        model.perform(get.action)
        try await until("one tap starts another card proof after the reminder was scheduled") { model.screen.step == .card }
        await submission.value
    }

    /// 停用 @carol.tw 的島民證明 of the settings: two screens, the confirmation the last, then the home screen as without an
    /// island proof.
    func withdraws() async throws {
        // The phone's clock went on while what was held ran out: the back end's goes with it.
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        // Changed today, and changing it again today is another switch all the same (rules version 3: no correction).
        try await tapCard(model, for: .switchAccount, typing: "bob")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.screen.texts.contains { $0.contains("之後還可以改 3 次") }, "\(model.screen.texts)")
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(asked.submitted, [])

        let (taps, states) = (card.taps, asked.asked["card-state", default: 0])
        try await start(.withdraw, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 2))
        XCTAssertNil(model.screen.underWay, "the frame says what is signed")
        XCTAssertEqual(printed(on: model.screen)?.sentence, "停用這個 Threads 帳號的島民證明")
        XCTAssertEqual(printed(on: model.screen)?.account, "@carol.tw")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["感應卡片，開始簽署"])
        await Snapshot.save(model, as: "withdraw-sign")
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 2))
        // 上一步: that alone, and its button without a tap, as the card signed it.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 3))
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號", "這張卡片現在對應：", "@carol.tw", "上次用自然人憑證簽署：今天", "停用 @carol.tw 的島民證明", "取消",
        ])
        await Snapshot.save(model, as: "withdraw-accounts")
        // The CRL changes after the phone downloaded it (#553): the mirror hands the Worker a newer one, and the cardholder
        // takes 3 minutes more. The Worker takes the root of the second newest only for a challenge issued before it learned
        // of the newest, or at most 2 minutes after; the card signed the challenge the phone asked for before the CRL's index.
        try await backend.newCRL("G3")
        pass(3 * 60)
        try await backend.setClock(now)
        try await press("停用 @carol.tw 的島民證明", in: model)
        let shortID = try shortID(on: model.screen)
        let say = Copy.bundled()
        XCTAssertEqual(model.screen.texts, [
            "確認停用",
            "按下後，這張島民證明不再寫著任何帳號：",
            "停用這個 Threads 帳號的島民證明",
            "@carol.tw",
            "簽署日期", CardProofFlow.dateInTaiwan(now),
            "島民編號", "\(shortID) 開頭",
            say("app_sign.withdraw_search", ["account": "@carol.tw"]),
            say("app_sign.private"),
            say("app_sign.withdraw_kept", ["cannot_delete": say("app_sign.cannot_delete")]),
            "停用即表示你接受隱私權說明。",
            "上一步",
            "停用 @carol.tw 的島民證明",
            "取消",
        ])
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 3), "through the accounts, one more")
        await Snapshot.save(model, as: "withdraw-confirm")

        try await press("停用 @carol.tw 的島民證明", in: model)
        // Everything withdrawn: the home screen as without an island proof, which says so on top until the next card proof.
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        guard case .intro = model.screen.home else { return XCTFail("not the introduction: \(model.screen.texts)") }
        XCTAssertEqual(model.screen.warnings, [Notice(text: "已停用島民證明\n你可以拿掉 Threads 個人檔案上的證明連結。", button: nil)])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertNil(keptStore.proof)
        XCTAssertEqual(card.taps - taps, 1)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        await Snapshot.save(model, as: "1-withdrawn")
        // Said once: not after the next card proof began, and not by the app opened again.
        try await press("取得我的島民證明", in: model)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [])
    }
}
