import XCTest
@testable import IamrealApp

// The tests of a card that has something else than what was pressed.
extension CardProofTests {
    // What the card has is not what was pressed (card-proof.md, app 的來意和步數) ---------------

    /// The server offers a platform the app does not know, and the card has an account there, which goes back into the list
    /// (ADR-0019): not the list the card signed, so nothing is sent before the card signs again.
    func testAnAccountOnAPlatformTheAppDoesNotKnowIsNotInTheListTheCardSigned() async throws {
        try await onTheLastDay()
        let dependencies = flowDependencies()
        let answered = try await asked.config(start: false)
        var config = try XCTUnwrap(try JSONSerialization.jsonObject(with: answered) as? [String: Any])
        let elsewhere = ["platform": "elsewhere", "display_name": "Elsewhere", "username_format": "[a-z0-9._]{1,30}"]
        // The core reads a table in ascending order of platform only.
        let known = try XCTUnwrap(config["platforms"] as? [Any])
        config["platforms"] = [elsewhere] + known
        let offered = try JSONSerialization.data(withJSONObject: config)
        asked.configAnswer = { _ in offered }
        let flow = try CardProofFlow(dependencies, config: offered)
        let threads = cardHas("alice")
        asked.cardStateAnswer = { answer in
            var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: try threads(answer)) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            platforms["elsewhere"] = ["current": "alice.e", "last_declared": "alice.e", "switch_count": 0] as [String: Any]
            state["platforms"] = platforms
            return try JSONSerialization.data(withJSONObject: state)
        }
        flow.connect()
        let signed = try await flow.signBoth(pin: PIN(backend.pin), entries: ["threads": "alice"]) { _ in }
        XCTAssertEqual(signed.consequence?.accounts.map { "\($0.platform):\($0.username)" }.sorted(), ["elsewhere:alice.e", "threads:alice"])
        XCTAssertFalse(signed.sameList)
        XCTAssertTrue(flow.needsTap)
        do {
            try await flow.prove()
            XCTFail("a list the card did not sign was proved")
        } catch { XCTAssertEqual(error as? CardProofFlow.Stop, .state) }
        XCTAssertEqual(asked.submitted.count, 0)
        // The card signs that list at another tap, with the PIN kept.
        try await flow.signAgain(pin: nil)
        XCTAssertFalse(flow.needsTap)
        XCTAssertEqual(card.taps, 2)
        flow.cancel()

        // On the screen: the account typed is the one the card has, and still the accounts come, with the other platform's.
        let answer = asked.cardStateAnswer
        let model = makeModel()
        asked.configAnswer = { _ in offered }
        asked.cardStateAnswer = answer
        try await toPIN(model, typing: "alice")
        model.pinText = backend.pin
        // Not by press(): the other platform's name and account are no example of the copy.
        model.perform(.toRead)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .accounts, "\(model.screen.texts)")
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        XCTAssertTrue(model.screen.texts.contains { $0.contains("alice.e") }, "\(model.screen.texts)")
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)

        // An update, whose screen said @alice alone: not made public by itself, though the card's account on Threads is that one.
        try await keepsTheCardsProof()
        let updating = makeModel(keeping: true)
        while let work = updating.work { await work.value }
        asked.configAnswer = { _ in offered }
        asked.cardStateAnswer = answer
        try await start(.update, in: updating)
        XCTAssertEqual(printed(on: updating.screen)?.account, "@alice")
        updating.pinText = backend.pin
        updating.perform(.toRead)
        while let work = updating.work { await work.value }
        XCTAssertEqual(updating.screen.step, .accounts, "\(updating.screen.texts)")
        XCTAssertTrue(updating.screen.texts.contains { $0.contains("alice.e") }, "\(updating.screen.texts)")
        XCTAssertEqual(asked.submitted, [])
        updating.perform(.refresh)
        while let work = updating.work { await work.value }
        XCTAssertEqual(updating.screen.step, .confirm)
        asked.turnAway["records"] = [BackendFailure(code: "account_redacted", requestID: "3f9c2a7e5b1d4c80", status: 400)]
        pass(1)
        updating.perform(.declare)
        while let work = updating.work { await work.value }
        try await press(Copy.bundled()("accounts.switch"), in: updating)
        checkRedactedRetry(updating.screen)
        XCTAssertEqual(keptStore.proof?.account, "alice")
    }

    func testRedeclarationAfterWithdrawingARedactedAccountUsesASwitch() async throws {
        try await onTheLastDay()
        let deps = flowDependencies()
        let flow = try CardProofFlow(deps, config: try await asked.config(start: false))
        let prior = cardHas(nil)
        asked.cardStateAnswer = { answer in
            var state = try XCTUnwrap(JSONSerialization.jsonObject(with: try prior(answer)) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            platforms["threads"] = ["current": NSNull(), "last_declared": ["commitment": String(repeating: "ab", count: 32)], "switch_count": 0] as [String: Any]
            state["platforms"] = platforms
            return try JSONSerialization.data(withJSONObject: state)
        }
        flow.connect()
        let signed = try await flow.signBoth(pin: PIN(backend.pin), entries: ["threads": "alice"]) { _ in }
        let row = try XCTUnwrap(signed.consequence?.rows.first)
        XCTAssertEqual(row.kind, "switch")
        XCTAssertNil(row.previous)
        XCTAssertEqual(row.switchesLeft, 4)
        XCTAssertTrue(signed.sameList)
        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kinds":[{"platform":"threads","kind":"switch","username":"alice","account_cards":1}]}"#.utf8)
        try await flow.prove()
        let done = try await flow.submit()
        XCTAssertEqual(done.accounts.first?.username, "alice")
        XCTAssertEqual(asked.submitted.count, 1)
    }

    /// 取得 with the account the card has: the confirmation, which says it is an update; no other tap.
    func testGettingTheAccountTheCardHasGoesToTheConfirmation() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("bob")
        try await tapCard(model, typing: "@Bob")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4))
        XCTAssertEqual(card.taps, 2)
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)
    }

    /// The card has another account than what was pressed was about, or none: the accounts as the card has them, with nothing sent
    /// and the PIN kept for the tap another list takes. The phone keeps @alice for an update and a withdrawal.
    func testAnotherStateThanWhatWasPressedShowsTheAccountsAndSendsNothing() async throws {
        try await onTheLastDay()
        let (has, none) = ("這張卡片現在對應：", "這張卡片現在沒有對應任何帳號。")
        let cases: [(Intent, String?, String, Route.Place)] = [
            (.get, "alice", has, Route.Place(step: 2, of: 5)),
            (.switchAccount, nil, none, Route.Place(step: 1, of: 5)),
            (.update, "carol.tw", has, Route.Place(step: 2, of: 4)),
            (.update, nil, none, Route.Place(step: 2, of: 5)),
            (.face("a"), "carol.tw", has, Route.Place(step: 2, of: 4)),
            (.face("a"), nil, none, Route.Place(step: 2, of: 5)),
            (.withdraw, "carol.tw", has, Route.Place(step: 2, of: 3)),
            (.withdraw, nil, none, Route.Place(step: 2, of: 5)),
        ]
        for (intent, current, says, place) in cases {
            let what = "\(intent), the card has \(current ?? "none")"
            keptStore = MemoryKeptProofStore(KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06"))
            let model = makeModel(keeping: !intent.fillsFirst)
            asked.cardStateAnswer = cardHas(current, last: current ?? "alice")
            let taps = card.taps
            try await tapCard(model, for: intent)
            XCTAssertEqual(model.screen.step, .accounts, what)
            XCTAssertEqual(model.screen.place, place, what)
            XCTAssertTrue(model.screen.texts.contains(says), "\(what): \(model.screen.texts)")
            XCTAssertTrue(model.holdsPIN, what)
            XCTAssertEqual(asked.submitted, [], what)
            XCTAssertEqual(card.taps - taps, intent == .get ? 2 : 1, what)
            try await press("取消", in: model)
            XCTAssertFalse(model.holdsPIN, what)
            XCTAssertFalse(model.holdsSignatures, what)
        }
    }

    /// 改帳號 when the card has been changed as often as it may: said on the accounts, nothing sent, and no way to another account.
    func testNoSwitchLeftStopsBeforeAnythingIsSent() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice", switches: 5)
        try await tapCard(model, for: .switchAccount)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("已經改過 5 次，這個平台不能再改成別的帳號。"), "\(model.screen.texts)")
        XCTAssertNil(typed(in: model), "no field")
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)
        XCTAssertFalse(model.holdsPIN)
    }

    /// The limit of a day is the server's (card-state's `daily_limit`; ADR-0018), not 3: on a site whose limit is 20,
    /// a card at it hears 20 on step 4, and a card that reached it between step 4 and 送出 hears 20 under 送出
    /// (card-proof.md, 今天已經到了一天的上限).
    func testTheLimitOfADayIsTheServers() async throws {
        // The phone's clock and the back end's on the same day: the challenge is dated today on both.
        try await onTheLastDay()
        let today = CardProofFlow.dateInTaiwan(now)
        func limit(_ n: Int, recordsToday: Int?) -> (Data) throws -> Data {
            { answer in
                var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: answer) as? [String: Any])
                state["daily_limit"] = n
                if let recordsToday {
                    var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
                    platforms["threads"] = ["current": "alice", "last_declared": "alice", "switch_count": 0]
                    state["platforms"] = platforms
                    state["last_card_proof"] = today
                    state["proofs_on_last_date"] = recordsToday
                }
                return try JSONSerialization.data(withJSONObject: state)
            }
        }
        let atIt = makeModel()
        asked.cardStateAnswer = limit(20, recordsToday: 20)
        try await tapCard(atIt)
        XCTAssertEqual(atIt.screen.step, .accounts)
        XCTAssertTrue(atIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(atIt.screen.texts)")

        let reachedIt = makeModel()
        asked.cardStateAnswer = limit(20, recordsToday: nil)
        try await toConfirmation(reachedIt)
        asked.turnAway["records"] = [BackendFailure(code: "daily_limit", requestID: "3f9c2a7e5b1d4c80", status: 400)]
        try await press(try XCTUnwrap(reachedIt.screen.buttons.last?.label), in: reachedIt)
        XCTAssertEqual(reachedIt.screen.step, .confirm)
        XCTAssertTrue(reachedIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(reachedIt.screen.texts)")
    }

    /// The card has had its 3 card proofs today (card-proof.md, 今天已經到了一天的上限): step 4 drops the PIN and the signatures as it comes
    /// up, and offers the card's page, 重新放上連結 and 回到開頭. 重新放上連結 is 放到 Threads 個人檔案 for the account the
    /// card declares, none of the steps, with no record of today; its 上一步 goes back to step 4. Nothing is signed
    /// again or sent.
    func testThreeCardProofsTodayLeadToTheProofAndToHangingItsLink() async throws {
        try await onTheLastDay()
        let model = makeModel()
        // The server's answer for this card, as if it had declared @alice three times today.
        asked.cardStateAnswer = cardHas("alice", proofsToday: 3)
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertFalse(model.holdsPIN, "dropped as the screen came up")
        XCTAssertFalse(model.holdsSignatures, "and the signatures: nothing of this card proof is sent")
        XCTAssertEqual(Array(model.screen.texts.suffix(4)), ["這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。", "打開你的島民證明看看。", "重新放上連結", "回到開頭"])
        try await press("打開你的島民證明", in: model)
        let shortID = try XCTUnwrap(opened.last?.lastPathComponent)
        XCTAssertEqual(opened.last, backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))

        try await press("重新放上連結", in: model)
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(model.screen.texts.first, "放到 Threads 個人檔案")
        XCTAssertFalse(model.screen.texts.contains { $0.hasSuffix("的紀錄已經公開。") })
        XCTAssertFalse(model.screen.texts.contains("完成"), "上一步 and 回到開頭 instead")
        let counted = countsSent.count
        try await press("複製連結", in: model)
        XCTAssertEqual(copied.last, opened.last?.absoluteString)
        // This card proof was not done: no count of the press (spec/counts.md, `done_copy_link`).
        XCTAssertFalse(countsSent.dropFirst(counted).contains { $0["action"] == "done_copy_link" })
        XCTAssertTrue(model.screen.texts.contains("已複製"))
        try await press("打開 Threads", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")
        try await press("播放教學", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, true)
        await Snapshot.save(model, as: "4-daily-limit-hang")

        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["重新放上連結", "回到開頭"])
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(card.taps, 2)
        XCTAssertEqual(asked.asked["challenges"] ?? 0, 1, "the challenge the start asked for, and no other (#553)")
        XCTAssertEqual(asked.submitted, [])
    }

    /// 感應卡片 of a first island proof: the demonstration of where the card goes plays as the screen comes up, above nothing that
    /// was read yet; its button stops it and plays it again. Once 開始感應 was pressed and no card came, the list says so.
    func testTheDemonstrationOfWhereTheCardGoes() async throws {
        try await onTheLastDay()
        let model = makeModel(card: NoCardReader())
        try await start(.get, in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.description, Copy.bundled()("app_demo.sense_iphone"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true, "it plays as the screen comes up")
        try await press("停止播放", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.played, true, "at rest, with the card in place")
        try await press("再看一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
        // Its three rounds over, as the picture tells it.
        model.perform(.stopDemo)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control, Button(label: "再看一次", action: .playDemo))
        for button in ["開始感應", "再感應一次"] {
            try await press(button, in: model)
            XCTAssertEqual(model.screen.step, .card)
            XCTAssertTrue(model.screen.texts.contains("沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"), "\(model.screen.texts)")
        }
        XCTAssertEqual(asked.asked["card-state", default: 0], 0)
    }

    /// #1301: the receipt hidden on the phone says two changes are left, and a later tap finds none. The phone keeps that,
    /// and from the home screen of the app opened again, without asking the server, only the withdrawal is offered.
    func testAHiddenReceiptTakesTheSwitchesLeftOfALaterTap() async throws {
        try await onTheLastDay()
        try await keepsTheCardsProof()
        var receipt = try XCTUnwrap(keptStore.proof)
        receipt.account = ""
        receipt.redacted = true
        receipt.switchesLeft = 2
        keptStore.proof = receipt
        let copy = Copy.bundled()
        let model = makeModel(keeping: true, expectNoProof: true)
        while let work = model.work { await work.value }
        model.perform(.start(.update))
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .redacted)
        try await press(copy("accounts.switch"), in: model)
        model.type("bob", on: "threads")
        try await press(copy("common.next"), in: model)
        asked.cardStateAnswer = { answer in
            var state = try XCTUnwrap(JSONSerialization.jsonObject(with: answer) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            let hidden = ["commitment": String(repeating: "ab", count: 32)]
            platforms["threads"] = ["current": hidden, "last_declared": hidden, "switch_count": 5] as [String: Any]
            state["platforms"] = platforms
            state["last_card_proof"] = "2026-11-06"
            state["proofs_on_last_date"] = 1
            return try JSONSerialization.data(withJSONObject: state)
        }
        try await signs(model)
        XCTAssertEqual(model.screen.step, .redacted)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(keptStore.proof?.switchesLeft, 0)
        XCTAssertEqual(keptStore.proof?.redacted, true)
        XCTAssertEqual(keptStore.proof?.account, "")
        XCTAssertNil(keptStore.proof?.cardImage)

        let reopened = makeModel(keeping: true, expectNoProof: true)
        while let work = reopened.work { await work.value }
        let before = asked.asked
        reopened.perform(.start(.update))
        while let work = reopened.work { await work.value }
        XCTAssertEqual(asked.asked, before)
        XCTAssertEqual(reopened.screen.step, .redacted)
        XCTAssertTrue(reopened.screen.texts.contains(copy("accounts.redacted_exhausted")))
        XCTAssertEqual(reopened.screen.buttons.map(\.label), [copy("confirm.button_withdraw_all")])
    }
}
