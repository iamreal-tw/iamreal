import UIKit
import XCTest
@testable import IamrealApp

// The first declaration, shared by the first-record and full-flow tests.
extension CardProofTests {
    func testTheFirstPickerOffersLimitedFacesInTheirCategoryUsingTheSubmittedOrdinal() async throws {
        let faceBackend = FacesTests.Faces()
        faceBackend.limitedList = FacesTests.limitedListBody
        faceBackend.thumbnailImage = UIGraphicsImageRenderer(size: CGSize(width: 360, height: 227)).pngData { context in
            UIColor.systemTeal.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 360, height: 227))
        }
        let model = makeModel(recordBody: Data("{}".utf8), faceBackend: faceBackend)
        try await tapCard(model, typing: "alice")
        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":128,"kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":1}]}"#.utf8)
        let publish = try XCTUnwrap(model.screen.buttons.first { $0.label == Copy.bundled()("app_sign.button_publish_proof") })
        pass(1)
        model.perform(publish.action)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .yours)
        try await until("the limited category and its thumbnails") {
            model.screen.faces?.categories.count == 3
                && model.screen.faces?.tiles.allSatisfy { $0.thumbnail != nil } == true
        }
        let picker = try XCTUnwrap(model.screen.faces)
        // Only the faces of the category chosen are shown: no other line of faces above the categories (#2045).
        XCTAssertEqual(picker.tiles.map(\.code), ["chishima"])
        XCTAssertFalse(picker.texts.contains("海棠花玻璃・夜晚"))
        // 限定 before the designers' categories (#1918).
        XCTAssertEqual(picker.pages.map { $0.map(\.code) }.prefix(2), [["chishima"], ["glass-white", "glass-night", "black-bear"]])
        let takesScreenshots = ProcessInfo.processInfo.environment["IAMREAL_LIMITED_FACE_SCREENSHOTS"] == "1"
        if takesScreenshots { await Snapshot.save(model, as: "limited-faces-first-picker") }
        let limited = try XCTUnwrap(picker.categories.first)
        XCTAssertEqual(limited.label, Copy.bundled()("faces.limited"))
        model.perform(limited.action)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), ["chishima"])
        if takesScreenshots {
            await Snapshot.save(model, as: "limited-faces-category")
            Snapshot.clear()
        }
    }

    func testSubmissionDetailFollowsAnAttemptAndItsRetry() async throws {
        try await onTheLastDay()
        let model = makeModel(recordBody: Data("{}".utf8))
        try await toConfirmation(model)
        let copy = Copy.bundled()
        let detail = copy("progress.submit_detail")
        let elapsedTemplate = copy("progress.elapsed")
        func clock(in screen: Screen) -> ProofProgressTime? {
            for case .proofElapsed(_, let clock) in screen.blocks { return clock }
            return nil
        }
        var attempts = 0
        asked.beforeSubmit = {
            await MainActor.run {
                attempts += 1
                XCTAssertEqual(self.items(on: model.screen).last?.state, .working)
                XCTAssertEqual(self.items(on: model.screen).last?.workingDetail, detail)
                XCTAssertTrue(model.screen.texts.contains(copy("app_progress.keep_open")))
                XCTAssertFalse(model.screen.texts.contains(copy("app_progress.expect")))
                let start = attempts == 1 ? "0" : "3"
                XCTAssertEqual(clock(in: model.screen)?.text(elapsedTemplate, at: self.elapsed), copy("progress.elapsed", ["seconds": start]))
                self.pass(3)
                let later = attempts == 1 ? "3" : "6"
                XCTAssertEqual(clock(in: model.screen)?.text(elapsedTemplate, at: self.elapsed), copy("progress.elapsed", ["seconds": later]))
            }
        }
        asked.submitFails = true
        try await press(copy("app_sign.button_publish_proof"), in: model)
        XCTAssertEqual(attempts, 1)
        XCTAssertEqual(items(on: model.screen).last?.state, .halted)
        XCTAssertFalse(model.screen.texts.contains(detail))
        XCTAssertFalse(model.screen.texts.contains(copy("app_progress.expect")))
        pass(10)
        XCTAssertEqual(clock(in: model.screen)?.text(elapsedTemplate, at: elapsed), copy("progress.elapsed", ["seconds": "3"]))

        asked.submitFails = false
        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"card_image_version":"0123456789ab","kinds":[{"platform":"threads","kind":"first","username":"bob","account_cards":1}]}"#.utf8)
        try await press(copy("progress.retry"), in: model)
        XCTAssertEqual(attempts, 2)
        XCTAssertEqual(asked.submitted.count, 2)
        XCTAssertNotEqual(model.screen.step, .confirm)
        XCTAssertFalse(model.screen.texts.contains(detail))
        XCTAssertNil(clock(in: model.screen))
    }

    private struct ReminderCardPages: CardPageBackend {
        func cardPage(shortID: String) async throws -> Data { Data(#"{"cards":[],"daily_limit":3}"#.utf8) }
        func cardImage(shortID: String, ordinal: Int) async throws -> Data { Data() }
    }

    func testTheCardStartsBeforeReminderSchedulingAndNextWorksAfterward() async throws {
        let model = makeModel(keeping: true, recordBody: Data("{}".utf8), pageBackend: ReminderCardPages())
        let enabled = await reminders.turnOn(interval: .suggested, time: .evening)
        XCTAssertTrue(enabled)
        let scheduledBefore = notifier.scheduled.count
        let (released, release) = AsyncStream<Void>.makeStream()
        notifier.beforeScheduleReturns = { for await _ in released { break } }
        defer { release.finish() }

        try await toConfirmation(model)
        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"card_image_version":"0123456789ab","kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":1}]}"#.utf8)
        let button = try XCTUnwrap(model.screen.buttons.first { $0.label == "公開島民證明" })
        let before = pagesAsked.count
        checkFirstCardOrder = true
        defer {
            askings.first?.releaseAnswers()
            checkFirstCardOrder = false
        }
        pass(1)
        model.perform(button.action)
        let submission = try XCTUnwrap(model.work)
        try await until("the reminder is being scheduled") { notifier.scheduled.count > scheduledBefore }
        XCTAssertEqual(pagesAsked.dropFirst(before).sorted(), ["card-image", "card-page"], "both card requests started before reminder scheduling could finish")
        XCTAssertNotNil(askings.first?.askedMs, "the first-card order check saw both requests")
        XCTAssertEqual(notifier.asked, 1, "scheduling after submission did not request permission again")
        XCTAssertFalse(model.screen.buttons.contains(where: \.enabled), "the next step must wait for reminder scheduling")
        release.finish()
        try await until("the next step is available") { model.screen.buttons.contains { $0.action == .afterRecorded && $0.enabled } }
        let next = try XCTUnwrap(model.screen.buttons.first { $0.action == .afterRecorded && $0.enabled })
        model.perform(next.action)
        try await until("one tap advances after the reminder was scheduled") { model.screen.step == .yours }
        await submission.value
    }

    /// The first time: the six screens, then the home screen with the card (#736, 定了的, 9).
    func declares(throughFirstRecordOnly: Bool) async throws {
        // As the app starts: the screen is drawn, and nothing has been pressed.
        let model = makeModel(opened: false, keeping: true)
        XCTAssertEqual(asked.configRequests, 0)
        await Snapshot.save(model, as: "1-before")
        // Asked as the screen appears, which a busy machine is slow to do.
        for _ in 0..<100 where asked.configRequests == 0 { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertEqual(asked.configRequests, 1, "the app asks for config when it opens, before any card is read")
        XCTAssertEqual(model.screen.step, .home)
        // The home screen, in the place of step 1: nothing is kept on this phone yet.
        let appSay = Copy.bundled("app")
        XCTAssertEqual(model.screen.texts, [
            "在 Threads 上",
            "證明你是台灣人",
            appSay("home.lede"),
            "取得我的島民證明",
            "需要自然人憑證的實體卡片和 PIN 碼",
            Copy.bundled()("before.citizens_only"),
            appSay("home.picture_told"),
            "為什麼一定要實體的卡片？",
            "實體卡片簽章在卡片裡完成，卡片效期約 5 ~ 8 年。",
            "行動自然人憑證簽章依賴內政部伺服器，而且每年會更換金鑰，不適合作為島民證明使用。",
            "還沒有自然人憑證，怎麼申辦？",
            "滿 18 歲，未受監護宣告，本人攜帶身分證到戶政事務所臨櫃申辦，當場拿到卡片，費用 250 元。",
            "找附近的戶政事務所",
            "內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）",
            "島民證明不是 Threads 或政府發的認證。",
            "常見問題",
            "使用條款",
            "隱私權說明",
        ])
        // The two ways to a card: the phone's map, and MOICA's page on applying. Nothing of the app goes with them.
        try await press("找附近的戶政事務所", in: model)
        XCTAssertEqual(opened.last?.absoluteString.removingPercentEncoding, "https://maps.apple.com/?q=戶政事務所")
        try await press("內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://moica.nat.gov.tw/rac.html")
        // The site's three pages at the end of the screen, in the order of its footer.
        model.perform(.openFAQ)
        XCTAssertEqual(opened.last?.path, "/faq")
        model.perform(.openTerms)
        XCTAssertEqual(opened.last?.path, "/terms")
        model.perform(.openPrivacy)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .home)

        let say = Copy.bundled()
        let other = FakeCard(certificates: [backend.certificates[0].dropLast() + Data([0])], privateKey: backend.privateKey, pin: backend.pin)
        try await press("取得我的島民證明", in: model)
        // The card first, without a PIN. The first screen: 取消, and no 上一步. From the top down, as it is numbered.
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "感應卡片",
            "拿出自然人憑證，按下按鈕",
            "開始感應",
            "把卡片平貼在手機背面的上方",
            "示範：手機正面朝你，不用翻面。把自然人憑證貼到手機背面的上方，停住不動。",
            "停止播放",
            "取消",
        ])
        await Snapshot.save(model, as: "1-card")
        // Until the card comes, where it goes, above the system's panel. The panel closed: as before. No card: said, and again.
        var waiting: Screen?
        card.whileWaiting = { [unowned model] in waiting = await model.screen }
        card.nextTapsFail = [.cancelled, .noTap]
        let before = model.screen.texts.filter { $0 != "停止播放" }
        try await press("開始感應", in: model)
        XCTAssertEqual(waiting?.texts.first, "把卡片貼到手機背面")
        XCTAssertEqual(waiting?.buttons, [])
        XCTAssertEqual(model.screen.texts.filter { $0 != "再看一次" }, before, "no reason for a panel that was closed")
        try await press("開始感應", in: model)
        XCTAssertEqual(stopped(on: model.screen), ["讀取卡片", "停在這裡", "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"])
        await Snapshot.save(model, as: "1-card-no-tap")
        try await press("再感應一次", in: model)
        // Its name, masked; another card, and this one again.
        XCTAssertEqual(model.screen.texts, [
            "感應卡片",
            "讀取卡片", "完成",
            "檢查卡片", "完成",
            "確認這張卡片沒有被停用", "完成",
            "已讀到卡片",
            "測○○戶",
            "不是這張？換一張卡片",
            "下一步",
            "取消",
        ])
        await Snapshot.save(model, as: "1-card-read")
        try await press("換一張卡片", in: model)
        XCTAssertFalse(model.screen.texts.contains("已讀到卡片"))
        try await press("開始感應", in: model)
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertNil(asked.asked["card-state"], "nothing was asked of this card")
        try await press("下一步", in: model)

        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "填上你的 Threads 帳號。",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "上一步",
            "下一步",
            "取消",
        ])
        await Snapshot.save(model, as: "2-accounts")
        // Back, the card as it was read; and on.
        try await press("上一步", in: model)
        XCTAssertTrue(model.screen.texts.contains("已讀到卡片"))
        try await press("下一步", in: model)
        // Nothing typed, then an account that is not in Threads' format.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        model.type("alice!", on: "threads")
        for button in ["下一步", "預覽"] {
            try await press(button, in: model)
            XCTAssertEqual(model.screen.step, .accounts)
            XCTAssertTrue(model.screen.texts.contains("帳號只能用英文小寫、數字、句點和底線，最多 30 個字。"), button)
        }
        // As a cardholder would type it: the app tidies it.
        model.type("@Alice", on: "threads")
        try await press("預覽", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        // 上一步: the account as it was typed, and the PIN typed so far gone.
        model.pinText = "12"
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "@Alice")
        XCTAssertFalse(model.holdsPIN)
        try await press("下一步", in: model)
        // What is signed, the PIN, and what is never sent. No name: beside the account, it would look like what is made public.
        XCTAssertEqual(model.screen.texts, [
            "用自然人憑證簽署",
            "你要簽署的是：",
            "有人用一張自然人憑證，表示這個 Threads 帳號是台灣人",
            "@alice",
            "輸入自然人憑證 PIN 碼",
            "PIN 碼、姓名、憑證和簽章，都不會傳送到伺服器。",
            "上一步",
            "感應卡片，開始簽署",
            "取消",
        ])
        await Snapshot.save(model, as: "3-sign")
        // Without a PIN there is no way on.
        try await pressSign(model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))
        XCTAssertEqual(card.taps, 4, "no tap without a PIN")
        try await until("the start's challenge") { asked.asked["challenges"] != nil }
        XCTAssertEqual(asked.asked["challenges"], 1, "the challenge was asked for at the start")
        // Another card than the one that was read gets no PIN.
        card.nextTapFinds = other
        try await signs(model)
        XCTAssertEqual(other.taps, 1)
        XCTAssertEqual(other.pinsReceived + card.pinsReceived, 0)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(stopped(on: model.screen).prefix(2), ["卡片簽署", "停在這裡"])
        await Snapshot.save(model, as: "3-sign-other-card")

        // The card signs both at this tap; with the card away its state, which the account typed fits: the confirmation, by itself.
        let states = asked.asked["card-state", default: 0]
        let hold = asked.hold
        var (signing, during): (Screen?, Screen?)
        card.onceHanded = { [unowned model] in signing = await model.screen }
        asked.hold = { [unowned model] what in
            if what == "card-state" {
                during = model.screen
                XCTAssertEqual(model.pinText, "", "the field is empty once the card has signed")
                await Snapshot.save(model, as: "3-sign-state")
            }
            await hold?(what)
        }
        try await press("再感應一次", in: model)
        asked.hold = hold
        XCTAssertEqual(signing?.texts, ["簽署中，不要移動卡片", "卡片簽署", "進行中……", "查這張卡片現在對應的 Threads 帳號"].filter { signing?.texts.contains($0) == true })
        XCTAssertEqual(signing?.texts.first, "簽署中，不要移動卡片")
        let running = try XCTUnwrap(during, "the card's state was asked for")
        XCTAssertEqual(running.texts, [
            "用自然人憑證簽署",
            "可以把卡片拿開了。",
            "卡片簽署", "完成",
            "查這張卡片現在對應的 Threads 帳號", "進行中……",
        ])
        checkAgainstTheCopy(running, file: #filePath, line: #line)
        XCTAssertEqual(card.taps, 5)
        XCTAssertEqual(card.pinsReceived, 1, "the PIN went to the card once, for both signatures")
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted, [], "nothing is sent before the confirmation")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        let shortID = try shortID(on: model.screen)
        XCTAssertEqual(model.screen.texts, [
            "確認公開",
            "按下後，會公開下列資訊：",
            "有人用一張自然人憑證，表示這個 Threads 帳號是台灣人",
            "@alice",
            "簽署日期", CardProofFlow.dateInTaiwan(now),
            "島民編號", "\(shortID) 開頭",
            say("app_sign.private"),
            say("app_sign.kept_forever", ["cannot_delete": say("app_sign.cannot_delete")]),
            say("app_sign.agree_publish", ["terms_of_use": say("confirm.terms_of_use"), "privacy_statement": say("confirm.privacy_statement")]),
            "上一步",
            "公開島民證明",
            "取消",
        ])
        XCTAssertFalse(model.holdsPIN, "no tap follows: the PIN is gone")
        XCTAssertTrue(model.holdsSignatures, "the signatures wait for the confirmation")
        await Snapshot.save(model, as: "4-confirm")
        // Both links open this build's site; the card proof stays where it is.
        try await press(say("confirm.terms_of_use"), in: model)
        XCTAssertEqual(opened.last?.path, "/terms")
        try await press("隱私權說明", in: model)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .confirm)

        Answers.slow = true
        checkFirstCardOrder = true
        defer {
            askings.first?.releaseAnswers()
            Answers.slow = false
            checkFirstCardOrder = false
        }
        try await press("公開島民證明", in: model)
        // 選一張卡面: the card as the server draws it, the first category of faces, nothing chosen yet (#729, #1015).
        XCTAssertEqual(model.screen.place, Route.Place(step: 5, of: 6))
        let first = try XCTUnwrap(askings.first)
        XCTAssertTrue(first.image)
        if first.image { try await first.waitUntilShown() }
        try await until("the first category's thumbnails") {
            model.screen.faces?.tiles.isEmpty == false && model.screen.faces?.tiles.allSatisfy { $0.thumbnail != nil } == true
        }
        Answers.slow = false
        checkFirstCardOrder = false
        XCTAssertEqual(Answers.thumbnails, first.thumbnailsBefore, "the thumbnails on the screen came before the submission's answer: none after it")
        print("iOS first card timing askedMs=\(first.askedMs ?? .infinity) shownMs=\(first.shownMs ?? .infinity)")
        XCTAssertNotNil(first.askedMs, "both requests started before the test released the image response")
        XCTAssertNotNil(first.shownMs, "the image appeared while the card-page answer was held")
        // Both tests check the first card's request and display order before leaving this step.
        if throughFirstRecordOnly { return }
        try await choosesTheFirstFace(model)
        // The link, to hang on the profile: the last screen.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 6, of: 6))
        let link = "\(try XCTUnwrap(backend.origin.host))/p/\(shortID)"
        XCTAssertEqual(model.screen.texts, [
            "放到 Threads 個人檔案",
            "把連結貼到個人檔案，大家就看得到。",
            link,
            "複製連結", "打開 Threads",
            "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。",
            "播放教學",
            "按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了",
            "完成",
        ])
        await Snapshot.save(model, as: "6-hang")
        // The demonstration, with this card's account and the address of its page. It does not start
        // by itself: 播放教學 plays it, then its button stops it, at its last frame, and plays it again.
        let demo = try XCTUnwrap(demonstration(on: model.screen))
        XCTAssertEqual(demo.account, "@alice")
        XCTAssertEqual(demo.link, link)
        XCTAssertEqual(demo.description, Copy.bundled()("app_demo.hang"))
        XCTAssertEqual(demonstration(on: model.screen)?.played, false)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        try await press("播放教學", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.stop"))
        try await press("停止播放", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.replay"))
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(demonstration(on: model.screen)?.played, true, "at its last frame")
        try await press("再看一次", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, true)
        // Its end, as the picture tells it.
        model.perform(.stopDemo)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, "再看一次")

        // When it opened; then the start's, which has the mark of one, and whose answer is the card proof's (docs/api/card-proof.md, `config`).
        XCTAssertEqual(asked.configRequests, 1, "the app asked for config when it opened, and not again without the mark")
        XCTAssertEqual(asked.startRequests, 1, "取得我的島民證明 asked for config with the mark of a start, once")
        XCTAssertEqual(asked.asked["challenges"], 1, "one challenge")
        // The card was tapped once and signed twice, its state was asked for once and one record sent; nothing is held any more.
        XCTAssertEqual(card.taps, 5, "no tap after the confirmation")
        XCTAssertEqual(card.signatures, 2)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)

        // The link, copied whole; the card's page, in the browser; the account on Threads.
        let address = backend.origin.appendingPathComponent("p").appendingPathComponent(shortID)
        try await press("複製連結", in: model)
        XCTAssertEqual(copied, [address.absoluteString])
        XCTAssertTrue(model.screen.texts.contains("已複製"))
        let (page, response) = try await URLSession.shared.data(from: address)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        let html = String(decoding: page, as: UTF8.self)
        XCTAssertTrue(html.contains("@alice"), "the card's page lists the account")
        // The card's ordinal as its page writes it: the proof log's, which the answer to the submission gave the app.
        let ordinal = try XCTUnwrap(
            html.range(of: #"(?<=<p class="card-ordinal">第 )[0-9,]+(?= 張</p>)"#, options: .regularExpression).map { String(html[$0]) },
            "the card's page writes its ordinal")
        // The version of its link preview, as its page writes it: the proof log's, which the answer gave the app.
        let version = try XCTUnwrap(
            html.range(of: #"(?<=/\#(shortID)/card\.png\?v=)[0-9a-f]+(?=">)"#, options: .regularExpression).map { String(html[$0]) },
            "the card's page has an image of its own")
        try await press("打開 Threads", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")

        // What was pressed since left the demonstration at its last frame.
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(demonstration(on: model.screen)?.played, true)

        // Done: the home screen, with the card. Only the home screen asks about the reminder, and the card is tapped no more.
        try await finish(model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(scheduleOpened, 0)
        XCTAssertNil(reminderStore.kept)
        XCTAssertEqual(notifier.asked, 0, "the system was not asked for notifications")
        XCTAssertEqual(card.taps, 5)
        try await theHomeScreenKeepsIt(model, shortID: shortID, ordinal: ordinal, version: version)
    }
}
