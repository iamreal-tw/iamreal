import Combine
import UIKit
import XCTest
@testable import IamrealApp

/// Card proofs from the screens, with a card made of test keys, against
/// the Worker in the local workerd (web/test/app-backend.ts): what the
/// screens of each route say, what goes to the card, and what the proof log then holds,
/// which the script has Go's iamreal-verify re-verify once these tests end.
///
/// The model is driven the way the screen drives it: a button is pressed by
/// the words on it, so a button the screen does not show cannot be pressed.
@MainActor
final class CardProofTests: XCTestCase {
    private var backend: TestBackend!
    private var card: FakeCard!
    /// The device's clock.
    private var now = Date()
    /// What the app opened outside itself, and what it put on the clipboard.
    private var opened: [URL] = []
    private var copied: [String] = []
    private var shared: [String] = []
    /// The back end of the model made last, which counts what it is asked.
    private var asked: CountingBackend!
    private var document: CopyDocument!
    /// The values of this run that stand where the document has an example.
    private var values: [String: String] = [:]
    /// The system's notifications and what the phone keeps of the reminder, for the model made last.
    private var notifier: FakeNotifier!
    private var reminderStore: MemoryReminderStore!
    private var reminders: Reminders!
    /// How many times the app opened the screen to choose the reminder's interval and time.
    private var scheduleOpened = 0
    /// What the lowest version says of the build, when a test changes it under a model.
    private var minApp: MinApp?
    /// The counts the models of a test sent, read, in the order they were sent (#434); and the card proof device ID as the
    /// phone keeps it, the same for every model of a test, as for one phone.
    private var countsSent: [[String: String]] = []
    /// What the phone keeps of its last island proof, the same for every model of a test that keeps one; and what those
    /// models asked the server of it, in order.
    private var keptStore = MemoryKeptProofStore()
    private var pagesAsked: [String] = []
    /// What every model of a test asked the server of choosing a face (RecordingFaces), in order.
    private var facesAsked: [String] = []
    /// Of each card proof of a model that keeps one, not a withdrawal: what was asked of the card after it, the last one last.
    private var askings: [Asking] = []
    private var screens: Set<AnyCancellable> = []
    /// Done once, as the next face is being chosen: before the server has its `card-face`.
    private var whileChoosing: (() -> Void)?
    private var deviceIDStored: String?
    /// The record bodies every model of a test sent.
    private var submitted: [Data] = []

    override func setUp() async throws {
        backend = try TestBackend.load()
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
        now = backend.start
        Answers.thumbnails = 0
        document = try CopyDocument.load()
        // The faces app-backend.ts lists, and their categories: the document's examples (card-proof.md, 你的島民證明和卡面).
        values = ["測試用戶": "王小明", backend.origin.host ?? "": "iamreal.tw", "測試卡面甲": "海棠花玻璃・白", "測試卡面乙": "台灣藍鵲", "第一類": "海棠花玻璃", "第二類": "台灣的動物"]
    }

    // The four kinds, one card ------------------------------------------------------

    /// A first declaration, a card proof again, a switch and a withdrawal,
    /// in that order: the proof log then holds `first`, `refresh`, `switch`,
    /// `withdraw` on Threads. The last three are on the next day: the back
    /// end writes at most 3 records of a card a day. Each is started where a
    /// cardholder starts it (#736, 定了的, 9 to 14), and goes through the
    /// screens of that route.
    func testACardDeclaresComesAgainSwitchesAndWithdraws() async throws {
        try await backend.setClock(now)
        // Card proofs stopped and taken again (#394, #402): the first declaration is the card proof that goes through after.
        try await cardProofsStopped()
        try await declares()
        try await comesAgain()
        try await changesTheFaceFromTheHomeScreen()
        now = backend.start.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        try await updatesFromTheHomeScreen()
        try await switchesWithAnotherCardInTheWay()
        // What the phone keeps of the card before it withdraws.
        let before = keptStore.proof
        try await withdraws()
        try await updatesACardThatDeclaresNothing(keeping: before)
        ownTimeChecked()
        countsChecked()
    }

    /// The app's own time (#880, #911): from each submission's answer to its last request for the card, and from the image's
    /// answer to the screen. What the server and the drawing take is in none of it. What else this machine does can only add to
    /// it, so the shortest tells the app's: an app that waits longer each time does in the shortest too. Of those that ask for
    /// the image: the others would be the shortest of an app that is late with the image. The first has a limit of its own, in
    /// `declares`.
    private func ownTimeChecked() {
        func said(_ ms: KeyPath<Asking, Double?>) -> String {
            askings.map { ($0.image ? "" : "without the image ") + ($0[keyPath: ms].map { String(format: "%.0f", $0) } ?? "never") }.joined(separator: ", ")
        }
        print("#880 iOS: asked for the card after the submission's answer, in ms: \(said(\.askedMs))")
        print("#880 iOS: showed its image after it came, in ms: \(said(\.shownMs))")
        XCTAssertEqual(askings.count, 5, "five card proofs ended in 你的島民證明")
        let withImage = askings.filter(\.image)
        XCTAssertGreaterThanOrEqual(withImage.count, 3, "asked for the image: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.askedMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.shownMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.shownMs))")
    }

    /// What the counts of the four card proofs say (#434; spec/counts.md): every count is the iOS app's, with the members
    /// of the table only and nothing of the card or the accounts; each card proof that was done sent every step once and
    /// the three durations, and did not stop; the card proofs stopped sent server_paused, another card at a tap other_card;
    /// 複製連結 pressed after the first card proof was done one count; every record sent carried the card
    /// proof device ID the counts carry.
    private func countsChecked() {
        let members: Set<String> = ["client", "event", "step", "reason", "action", "tap", "took", "device_id", "attempt_id", "os_version", "app_version", "model"]
        XCTAssertFalse(countsSent.isEmpty)
        for count in countsSent {
            XCTAssertEqual(count["client"], "ios")
            XCTAssertTrue(Set(count.keys).isSubset(of: members), "\(count)")
            XCTAssertNotNil(count["os_version"], "the system's version: \(count)")
            XCTAssertNotNil(count["model"].flatMap { $0.range(of: #"^[A-Za-z0-9 \-_.,()+]{1,32}$"#, options: .regularExpression) }, "the model: \(count)")
            for never in ["alice", "bob", "carol", backend.pin, "測試用戶"] {
                XCTAssertFalse(count.values.contains { $0.contains(never) }, "\(never) in \(count)")
            }
        }
        var attempts: [String: [[String: String]]] = [:]
        var order: [String] = []
        for count in countsSent {
            let id = count["attempt_id"] ?? ""
            if attempts[id] == nil { order.append(id) }
            attempts[id, default: []].append(count)
        }
        for counts in attempts.values { XCTAssertEqual(Set(counts.map { $0["device_id"] }).count, 1) }
        let steps = ["open", "read", "config", "certificates", "certificate", "crl", "tree", "circuit", "engine", "checked", "pin", "scope_signed", "state", "chosen", "confirmed", "challenge", "code_signed", "proved", "done"]
        let done = order.compactMap { attempts[$0] }.filter { $0.contains { $0["event"] == "step" && $0["step"] == "done" } }
        XCTAssertEqual(done.count, 6)
        for counts in done {
            let reached = counts.filter { $0["event"] == "step" }.compactMap { $0["step"] }
            // `open` is step 1's: a card proof begun again while step 1 stayed has none of its own.
            let expected = reached.first == "open" ? steps : steps.filter { $0 != "open" }
            XCTAssertEqual(reached.sorted(), expected.sorted(), "\(reached)")
            XCTAssertEqual(reached.last, "done")
            XCTAssertEqual(Set(counts.filter { $0["event"] == "duration" }.compactMap { $0["step"] }), ["crl", "tree", "proved"])
            XCTAssertFalse(counts.contains { $0["event"] == "stop" })
        }
        let said = Set(countsSent.compactMap { c -> String? in
            guard let event = c["event"], event == "stop" || event == "retry" else { return nil }
            return "\(event):\(c["reason"] ?? "")"
        })
        // Stopped (#394), another card at a tap, and too many people (#420): the start turned away twice, the card's state,
        // the challenge and the record turned away once each, and the record sent again.
        for expected in ["stop:server_paused", "retry:other_card", "stop:server_busy", "stop:server_rate_limited", "retry:server_busy", "retry:server_rate_limited"] {
            XCTAssertTrue(said.contains(expected), "\(expected) not in \(said)")
        }
        XCTAssertTrue(countsSent.contains { $0["event"] == "action" && $0["action"] == "resubmit" })
        // After the first card proof was done, 複製連結 of 放到 Threads 個人檔案: one, under its attempt ID, after its step
        // done. Sharing is the home screen's, of no card proof: none (spec/counts.md, "Actions of a card proof").
        let after = countsSent.filter { $0["event"] == "action" && $0["action"]?.hasPrefix("done_") == true }
        XCTAssertEqual(after.map { $0["action"] }, ["done_copy_link"])
        let first = done.first { $0.contains { $0["attempt_id"] == after.first?["attempt_id"] } } ?? []
        let doneAt = first.firstIndex { $0["event"] == "step" && $0["step"] == "done" }
        XCTAssertNotNil(doneAt)
        for count in after { XCTAssertGreaterThan(first.firstIndex(of: count) ?? -1, doneAt ?? Int.max, "\(count)") }
        let ids = Set(countsSent.compactMap { $0["device_id"] })
        XCTAssertEqual(ids.count, 1, "\(countsSent.enumerated().filter { $0.element["device_id"] != countsSent.first?["device_id"] }.map { "\($0.offset)/\(countsSent.count): \($0.element)" })")
        let records = submitted + (asked?.submitted ?? [])
        XCTAssertGreaterThanOrEqual(records.count, 6)
        for body in records {
            let sent = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            XCTAssertEqual(sent?["device_id"] as? String, ids.first)
        }
    }

    /// The first time: the six screens, then the home screen with the card (#736, 定了的, 9).
    private func declares() async throws {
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
            "隱私權說明",
        ])
        // The two ways to a card: the phone's map, and MOICA's page on applying. Nothing of the app goes with them.
        try await press("找附近的戶政事務所", in: model)
        XCTAssertEqual(opened.last?.absoluteString.removingPercentEncoding, "https://maps.apple.com/?q=戶政事務所")
        try await press("內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://moica.nat.gov.tw/rac.html")
        // The site's two pages at the end of the screen.
        model.perform(.openFAQ)
        XCTAssertEqual(opened.last?.path, "/faq")
        model.perform(.openPrivacy)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .home)

        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "讀取卡片",
            "按「感應卡片」，再把自然人憑證平貼在手機背面的上方，不要移動，直到畫面說可以拿開。",
            // The demonstration of where the card goes: what VoiceOver reads in its place, and its button. It plays
            // as the step comes up.
            "示範：手機正面朝你，不用翻面。把自然人憑證貼到手機背面的上方，停住不動。",
            "停止播放",
            // The buttons right under it; no list until "感應卡片" is pressed (#738).
            "上一步",
            "感應卡片",
        ])

        // Its button stops it, at rest with the card in place, and then plays it again; its three rounds over, as
        // the picture tells it, it is at rest again.
        XCTAssertEqual(senseDemonstration(on: model.screen)?.description, Copy.bundled()("app_demo.sense_iphone"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
        try await press("停止播放", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.replay"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.played, true)
        try await press("再看一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.stop"))
        model.perform(.stopDemo)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        try await press("再看一次", in: model)

        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.texts, [
            "讀取卡片",
            "可以把卡片拿開了。",
            "連線", "完成",
            "讀取卡片", "完成",
            "檢查卡片", "完成",
            "確認這張卡片沒有被停用", "完成",
            "下一步",
        ])
        XCTAssertEqual(card.taps, [.readCertificates])
        XCTAssertEqual(card.pinsReceived, 0, "the first tap takes no PIN")
        await Snapshot.save(model, as: "2-read")

        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 6))
        // What stays on the phone: the project owner's words, as the copy has them.
        let stays = Copy(json: try Repository.data("design/copy/card-proof.json"))("app_pin.stays")
        XCTAssertEqual(model.screen.texts, [
            "輸入 PIN 碼",
            "已讀到卡片", "測試用戶", "（姓名只顯示在這裡，不會送出。）",
            "PIN 碼",
            "這一步只是查這張卡片現在對應哪個 Threads 帳號。",
            stays,
            "上一步",
            "感應卡片",
        ])
        await Snapshot.save(model, as: "3-pin")

        // Without a PIN there is no tap.
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))
        XCTAssertEqual(card.taps, [.readCertificates])

        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertEqual(model.pinText, "", "the field no longer holds the PIN")
        XCTAssertEqual(card.taps, [.readCertificates, .sign])
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "這張卡片還沒有對應過帳號。",
            "填上你的 Threads 帳號。",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "下一步",
            "取消",
        ])
        await Snapshot.save(model, as: "4-accounts")

        // An empty list for a card that declares nothing, then an account that is not in Threads' format.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        model.type("alice!", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("帳號只能用英文小寫、數字、句點和底線，最多 30 個字。"))

        // As a cardholder would type it: the app tidies it.
        model.type("@Alice", on: "threads")
        try await press("預覽", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        let shortID = try shortID(on: model.screen)
        let today = CardProofFlow.dateInTaiwan(now)
        XCTAssertEqual(model.screen.texts, [
            "確認",
            "按下後，會公開這一句：",
            "有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人",
            "\(today)・島民編號 \(shortID) 開頭",
            "公開之後無法刪除。之後改了帳號或停用島民證明，這次的紀錄也會留著，任何人都看得到。",
            "不會公開你的姓名、身分證字號，也看不出是哪一張自然人憑證。",
            "送出前，請先閱讀隱私權說明。",
            "上一步",
            "取得島民證明",
            "取消",
        ])
        XCTAssertTrue(model.holdsPIN, "the PIN waits in memory for the third tap")
        await Snapshot.save(model, as: "5-confirm")
        // The privacy statement, in the browser; the card proof stays where it is.
        try await press("隱私權說明", in: model)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.holdsPIN, "the PIN still waits after the privacy statement")

        Answers.slow = true
        defer { Answers.slow = false }
        try await press("取得島民證明", in: model)
        // 你的島民證明: the card as the server draws it, a row of faces, nothing chosen yet (#729).
        XCTAssertEqual(model.screen.place, Route.Place(step: 5, of: 6))
        try await until("the card and the row's thumbnails") {
            model.screen.faces?.image != nil && model.screen.faces?.tiles.count == 2 && model.screen.faces?.tiles.allSatisfy { $0.thumbnail != nil } == true && askings.first?.shownMs != nil
        }
        Answers.slow = false
        let first = try XCTUnwrap(askings.first)
        XCTAssertEqual(Answers.thumbnails, first.thumbnailsBefore, "the row's thumbnails, all on the screen, came before the submission's answer: none after it")
        XCTAssertTrue(first.image)
        XCTAssertLessThan(first.askedMs ?? .infinity, Asking.firstLimitMs, "the first time: the card was asked for soon after the submission's answer")
        XCTAssertLessThan(first.shownMs ?? .infinity, Asking.firstLimitMs, "the first time: the card was shown soon after its image came")
        try await yoursPicksAFace(model)
        // The link, to hang on the profile: the last screen.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 6, of: 6))
        let link = "\(try XCTUnwrap(backend.origin.host))/p/\(shortID)"
        XCTAssertEqual(model.screen.texts, [
            "放到 Threads 個人檔案",
            "把連結貼到個人檔案，大家就看得到。",
            "複製連結",
            link,
            "複製連結",
            "到 Threads 貼上",
            "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。",
            "播放教學",
            "按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了",
            "打開 Threads",
            "我放好了",
            "之後再放",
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

        // When it opened, and by the reading after 下一步, whose own request had the mark of a start (docs/api/card-proof.md, `config`).
        XCTAssertEqual(asked.configRequests, 2, "the app asked for config when it opened, and the reading asked again")
        XCTAssertEqual(asked.startRequests, 1, "下一步 asked for config with the mark of a start, once")
        // The card was tapped three times and signed twice; the PIN is gone.
        XCTAssertEqual(card.taps, [.readCertificates, .sign, .sign])
        XCTAssertEqual(card.signatures, 2)
        XCTAssertFalse(model.holdsPIN)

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
        try await press("我放好了", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(scheduleOpened, 0)
        XCTAssertNil(reminderStore.kept)
        XCTAssertEqual(notifier.asked, 0, "the system was not asked for notifications")
        XCTAssertEqual(card.taps, [.readCertificates, .sign, .sign])
        try await theHomeScreenKeepsIt(model, shortID: shortID, ordinal: ordinal, version: version)
    }

    /// Once the card proof is done, the phone keeps its card page and asks the server for its image, the short ID in the
    /// requests' bodies (ADR-0016); the home screen shows it. Opened again, the app asks nothing of it until pulled down.
    private func theHomeScreenKeepsIt(_ model: CardProofModel, shortID: String, ordinal: String, version: String) async throws {
        for _ in 0..<100 where keptStore.proof?.cardImage == nil { try await Task.sleep(nanoseconds: 100_000_000) }
        let kept = try XCTUnwrap(keptStore.proof)
        XCTAssertEqual(kept.shortID, shortID)
        XCTAssertEqual(kept.account, "alice")
        XCTAssertEqual(kept.ordinal.map { Screens.thousands($0) }, ordinal)
        XCTAssertEqual(kept.cardImageVersion, version)
        XCTAssertEqual(kept.cardImageOf, version)
        XCTAssertEqual(kept.cardImage?.prefix(8), Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
        // Once the card proof was done; the face chosen was kept with the answer's version and its preview, nothing more asked.
        XCTAssertEqual(pagesAsked.sorted(), ["card-image", "card-page"], "each once, at the same time")
        XCTAssertEqual(kept.face?.code, "test-dark")
        // Nothing of it goes with the counts (ADR-0016): no count carries the short ID.
        XCTAssertFalse(countsSent.contains { $0.values.contains { $0.contains(shortID) } })
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.checked, "上次用自然人憑證簽署：今天")
        // The first time back: the reminder is asked about, once. 不用, and its row says 沒開.
        XCTAssertEqual(home.ask?.question, "三個月後提醒你更新島民證明？")
        try await press("不用", in: model)
        guard case .kept(let answered) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertNil(answered.ask)
        XCTAssertEqual(answered.rows.last?.texts, ["提醒我更新", "沒開"])
        XCTAssertNil(reminderStore.kept)
        XCTAssertTrue(reminderStore.asked)
        XCTAssertEqual(scheduleOpened, 0)
        XCTAssertEqual(model.screen.top?.label, "分享到 Threads")
        // Threads's composer, then the share sheet: the sentence, with the card's Threads account, and the card's page with
        // its preview's version.
        let words = Copy(json: try Repository.data("design/copy/card-proof.json"))
        let address = backend.origin.appendingPathComponent("p").appendingPathComponent(shortID)
        let text = "\(words("done.share_text", ["ordinal": ordinal, "platform": "Threads", "account": "@alice"]))\n\(address.absoluteString)?v=\(version)"
        try await press("分享到 Threads", in: model)
        let composer = try XCTUnwrap(opened.last.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) })
        XCTAssertEqual("\(composer.scheme ?? "")://\(composer.host ?? "")\(composer.path)", "https://www.threads.com/intent/post")
        XCTAssertEqual(composer.queryItems, [URLQueryItem(name: "text", value: text)])
        XCTAssertEqual(shared, [], "Threads's composer is not the share sheet")
        try await press("用其他 app 分享", in: model)
        XCTAssertEqual(shared, [text])
        try await press("@alice", in: model)
        XCTAssertEqual(opened.last?.lastPathComponent, shortID)
        // 放到 Threads 個人檔案上: the card proof's last screen again, none of its steps, with the same two ways back.
        let countsBefore = countsSent.count
        for done in ["我放好了", "之後再放"] {
            try await press("放到 Threads 個人檔案上", in: model)
            XCTAssertEqual(model.screen.step, .hang)
            XCTAssertNil(model.screen.place)
            XCTAssertEqual(shortIDInTheLink(on: model.screen), shortID)
            XCTAssertEqual(model.screen.buttons.map(\.label) + model.screen.links.map(\.label), ["我放好了", "之後再放"])
            try await press("複製連結", in: model)
            XCTAssertEqual(copied.last, address.absoluteString)
            try await press(done, in: model)
            guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        }
        XCTAssertFalse(countsSent.dropFirst(countsBefore).contains { $0["action"] != nil }, "not of a card proof: not counted")

        let again = makeModel(keeping: true)
        while let work = again.work { await work.value }
        XCTAssertEqual(again.screen.home.map { if case .kept = $0 { true } else { false } }, true)
        XCTAssertEqual(pagesAsked.count, 2, "opening asks nothing of the island proof kept")
        await again.refreshKept()
        XCTAssertEqual(pagesAsked.dropFirst(2), ["card-page"], "the image's version is the same: not asked for again")
        XCTAssertEqual(keptStore.proof, kept)
    }

    /// 你的島民證明 after the first declaration (#729): the card the server drew, the row of faces as the server gives it,
    /// and 看全部 to the page of faces, its categories as the server gives them. A face pressed is the one chosen (#879),
    /// with the permit the record's answer gave: of several, the last one only, and 下一步 waits for it.
    private func yoursPicksAFace(_ model: CardProofModel) async throws {
        try await until("the faces and the card's image") {
            model.screen.faces?.tiles.count == 2 && model.screen.faces?.image != nil && keptStore.proof?.cardImage != nil
        }
        let faces = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(faces.kind, .yours)
        XCTAssertEqual(model.screen.texts.first, "你的島民證明")
        XCTAssertEqual(faces.pick, "選一張卡面")
        XCTAssertEqual(faces.tiles.map(\.name), ["測試卡面甲", "測試卡面乙"])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"])
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") })
        await Snapshot.save(model, as: "yours")

        // 看全部: the page, the card on top, the server's categories as it gives them, the first one chosen (the
        // server's own, by likes, come before app-backend.ts's two, #799); a face pressed in 第二類 is chosen, and
        // 選好了 goes back with it.
        try await press("看全部", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .page)
        let (body, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("api/v1/faces"))
        let list = try XCTUnwrap(FaceList(body))
        XCTAssertEqual(list.categories.suffix(2).map(\.name), ["第一類", "第二類"])
        XCTAssertEqual(model.screen.faces?.categories.map(\.label), list.categories.map(\.name))
        XCTAssertEqual(model.screen.faces?.category, 0)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), list.categories.first?.faces)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["選好了"])
        try await press("第二類", in: model)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.name), ["測試卡面乙"])
        await Snapshot.save(model, as: "faces")
        try await press("測試卡面乙", in: model)
        try await press("選好了", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.picked), [false, true], "the face pressed there")
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") }, "not before the presses stop")

        // Another pressed: the card the server drew with it, its name under it.
        try await press("測試卡面甲", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面甲\u{3000}島民證明提供")
        XCTAssertEqual(model.screen.faces?.tiles.first?.picked, true)
        XCTAssertTrue(facesAsked.contains("face-preview test-dark"))
        try await press("下一步", in: model)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }, ["card-face test-dark"], "only the last, once")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-dark")
    }

    /// The app as it starts again: what the phone keeps goes through the file the app keeps it in, and a new model reads it.
    private func startedAgain() throws -> CardProofModel {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        FileKeptProofStore(directory: directory).save(try XCTUnwrap(keptStore.proof))
        keptStore = MemoryKeptProofStore(try XCTUnwrap(FileKeptProofStore(directory: directory).load()))
        return makeModel(keeping: true)
    }

    /// From the home screen, with no card at hand (#900, #902). The app started again, with the permit the phone kept:
    /// 換一張卡面, a face pressed, 選好了, and the server has it, of a request with the permit and the face alone; no
    /// card is tapped, no PIN typed. Three months on by the phone's clock, the permit is deleted and the page offers
    /// 更新島民證明後換上, which reads the card and goes to step 5 without step 4, each screen saying which face; once
    /// the record is written the face is chosen with the new permit, and 你的島民證明 shows it. The permit of before that
    /// record, as a phone that did not do it would still keep it, is refused: deleted, and the page offers the update,
    /// where the card's records today are the limit: the page says so before the card is read (#736, 定了的, 22 and 23).
    private func changesTheFaceFromTheHomeScreen() async throws {
        var model = try startedAgain()
        while let work = model.work { await work.value }
        guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        let earlier = try XCTUnwrap(keptStore.proof?.facePermit, "the card proof before left its permit on the phone")
        let taps = card.taps.count
        var asked = pagesAsked.count
        for (category, name, code) in [("第二類", "測試卡面乙", "test-light"), ("第一類", "測試卡面甲", "test-dark")] {
            let alone = facesAsked.filter { $0.hasPrefix("alone") }.count
            try await press("換一張卡面", in: model)
            try await until("the list") { model.screen.faces?.tiles.isEmpty == false }
            XCTAssertEqual(model.screen.faces?.kind, .page)
            XCTAssertNil(model.screen.faces?.above)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["選好了"])
            try await press(category, in: model)
            try await press(name, in: model)
            try await until("the preview") { model.screen.faces?.loading == false }
            if code == "test-light" { await Snapshot.save(model, as: "faces-kept-permit") }
            try await press("選好了", in: model)
            try await until("the home screen, the server having the face") { model.screen.home != nil }
            XCTAssertEqual(facesAsked.filter { $0.hasPrefix("alone") }.dropFirst(alone), ["alone \(code)"], "the permit and the face, nothing of the card")
            XCTAssertEqual(keptStore.proof?.face?.code, code)
            XCTAssertEqual(keptStore.proof?.facePermit, earlier, "good for another face")
        }
        XCTAssertEqual(card.taps.count, taps, "no card was read")
        XCTAssertEqual(pagesAsked.dropFirst(asked).filter { $0 == "card-page" }.count, 0, "with a permit, the day's records are not asked for")
        let shortID = try XCTUnwrap(keptStore.proof?.shortID)
        let (drawn, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))
        XCTAssertTrue(String(decoding: drawn, as: UTF8.self).contains("卡面：測試卡面甲"))

        // The permit's moment come by the phone's clock: the permit is deleted, the page is the one without. The moment the
        // phone keeps is put in the past, not the clock three months on: the home screen would say how old the card proof
        // is, and its count go under a new card proof device ID (changed after 31 days, ADR-0039).
        let today = now
        let device = deviceIDStored
        var past = try XCTUnwrap(keptStore.proof)
        past.facePermit?.expires = Int(now.timeIntervalSince1970)
        keptStore.proof = past
        model = try startedAgain()
        while let work = model.work { await work.value }
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertNil(keptStore.proof?.facePermit, "past its moment: not kept")
        XCTAssertEqual(keptStore.proof?.shortID, shortID)
        try await press("上一步", in: model)

        // No permit: the page asks the day's records once, a face is only previewed, and its button is the update.
        model = try startedAgain()
        while let work = model.work { await work.value }
        asked = pagesAsked.count
        try await press("換一張卡面", in: model)
        try await until("the list and the card's records today") { model.screen.faces?.tiles.isEmpty == false && pagesAsked.count > asked }
        XCTAssertEqual(pagesAsked[asked], "card-page")
        let faces = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(faces.kind, .page)
        XCTAssertEqual(faces.caption, "測試卡面甲\u{3000}島民證明提供")
        XCTAssertNil(faces.above, "the date's sentence is on the update's screens")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertEqual(model.screen.buttons.last?.enabled, false, "the card's own face: nothing to read the card for")
        try await press("第二類", in: model)
        try await press("測試卡面乙", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        await Snapshot.save(model, as: "faces-no-permit")
        XCTAssertEqual(card.taps.count, taps, "nothing tapped while choosing")

        try await press("更新島民證明後換上", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 4))
        XCTAssertEqual(model.screen.underWay?.texts, ["換成「測試卡面乙」", "島民證明上的簽署日期也會更新成今天。"])
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        // The card declares @alice: an update, without step 4.
        XCTAssertEqual(model.screen.underWay?.texts.first, "換成「測試卡面乙」")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4))
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.last, "card-face test-light")
        XCTAssertNil(model.screen.faces?.notChanged)
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light")
        let newer = try XCTUnwrap(keptStore.proof?.facePermit, "the update's permit is the one kept now")
        XCTAssertNotEqual(newer, earlier)

        // With the permit, a face pressed is chosen, once each time, and 你的島民證明 shows it; no card is read.
        let tapsWithPermit = card.taps.count
        for (category, name, code) in [("第一類", "測試卡面甲", "test-dark"), ("第二類", "測試卡面乙", "test-light")] {
            let before = facesAsked.filter { $0.hasPrefix("card-face") }.count
            try await press("看全部", in: model)
            XCTAssertNil(model.screen.place, "the page of faces is none of the steps")
            try await press(category, in: model)
            try await press(name, in: model)
            try await until("the preview") { model.screen.faces?.loading == false }
            // The reminder's notification pressed meanwhile: the note waits, and the face is chosen.
            whileChoosing = { model.openedFromReminder() }
            try await press("選好了", in: model)
            XCTAssertEqual(model.screen.faces?.kind, .yours)
            // Nothing else pressed: sent once the presses stopped.
            try await until("the face chosen") { whileChoosing == nil && keptStore.proof?.face?.code == code }
            XCTAssertEqual(model.screen.faces?.kind, .yours)
            XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.dropFirst(before), ["card-face \(code)"])
            XCTAssertEqual(model.screen.faces?.caption, "\(name)\u{3000}島民證明提供")
            XCTAssertEqual(keptStore.proof?.face?.code, code)
        }
        XCTAssertEqual(card.taps.count, tapsWithPermit)

        // The permit's time runs out with the page up: a face pressed draws the page as it is without one, and
        // is only previewed; back on 你的島民證明 it is let go, and a face pressed says choosing takes a card proof.
        try await press("看全部", in: model)
        XCTAssertEqual(model.screen.buttons.last?.label, "選好了")
        try await press("第一類", in: model)
        now = Date(timeIntervalSince1970: TimeInterval(newer.expires))
        let tapsBefore = card.taps.count
        let choices = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("測試卡面甲", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertEqual(model.screen.faces?.kind, .page)
        XCTAssertEqual(model.screen.buttons.last?.label, "更新島民證明後換上")
        XCTAssertEqual(card.taps.count, tapsBefore)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, choices, "no permit: nothing chosen")
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供", "let go")
        try await press("測試卡面甲", in: model)
        XCTAssertEqual(model.screen.faces?.failed, ["要換卡面，請再用自然人憑證簽署一次。"])
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供", "the card as it was")
        await Snapshot.save(model, as: "yours-expired")
        now = today
        deviceIDStored = device
        try await press("下一步", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
        // The card's page has the face; the link shared has its image's version.
        // Not the copy fetched after the first declaration: no cache.
        let (page, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))
        XCTAssertTrue(String(decoding: page, as: UTF8.self).contains("卡面：測試卡面乙"))
        try await press("用其他 app 分享", in: model)
        XCTAssertEqual(shared.last?.hasSuffix("?v=\(try XCTUnwrap(keptStore.proof?.cardImageVersion))"), true)

        // A phone that did not do that update still keeps the permit of before it, which the record ended: a face pressed,
        // 選好了, and the server refuses it. The permit is deleted, the page offers the update with the face as its preview,
        // and says nothing went wrong. Three records today: it says that, before the card is read, and its button cannot be pressed.
        var other = try XCTUnwrap(keptStore.proof)
        other.facePermit = earlier
        keptStore.proof = other
        model = try startedAgain()
        while let work = model.work { await work.value }
        let sentBefore = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("換一張卡面", in: model)
        try await until("the list") { model.screen.faces?.tiles.isEmpty == false }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["選好了"])
        try await press("第一類", in: model)
        try await press("測試卡面甲", in: model)
        try await press("選好了", in: model)
        try await until("the update offered, and the card's records today") { model.screen.faces?.above == "這張島民證明今天已經簽署 3 次，明天才能換卡面。" }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.dropFirst(sentBefore), ["card-face test-dark"])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
        XCTAssertEqual(model.screen.faces?.tiles.first { $0.code == "test-dark" }?.picked, true, "kept as the preview")
        XCTAssertEqual(model.screen.faces?.failed, [])
        XCTAssertNil(keptStore.proof?.facePermit, "refused: not kept")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light", "the card as it was")
        XCTAssertEqual(card.taps.count, tapsBefore)
        await Snapshot.save(model, as: "faces-daily-limit")
        try await press("上一步", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
    }

    /// Waits for what the model does without a button: a request it made by itself.
    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertTrue(condition(), what)
    }

    /// A phone that keeps no island proof, with a card that declares an account: 取得我的島民證明, and step 4 shows the
    /// three things that can be done (#736, 定了的, 12). Updated: five screens, no link to hang, and the phone keeps the card.
    private func comesAgain() async throws {
        keptStore = MemoryKeptProofStore()
        let model = makeModel(keeping: true)
        // Too many people on the way (#420): step 1, the reading's config, and the card's state turned away.
        try await tooManyToTheList(model)
        // The account is not typed again: the main button is the card proof again.
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應：",
            "@alice",
            "上次用自然人憑證簽署：今天",
            "更新島民證明",
            "帳號不變，把島民證明上的簽署日期更新成今天。",
            "改成別的帳號",
            "停用 @alice 的島民證明",
            "取消",
        ])
        XCTAssertNil(typed(in: model), "no field")
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        await Snapshot.save(model, as: "4-declared")

        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明"])
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 5))
        // Back: the screen the button was pressed on.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在對應："))
        try await press("更新島民證明", in: model)

        // The reminder is on, as a cardholder who turned it on the last time has it.
        await reminders.turnOn(interval: .weeks12, time: .evening)
        // The challenge and the record turned away (#420): each is asked again, the card tapped once at step 5.
        try await tooManyAtStepFive(model, button: "更新島民證明")
        XCTAssertFalse(model.holdsPIN)
        // Set again from today, as last chosen.
        XCTAssertEqual(reminderStore.kept, ReminderSettings(interval: .weeks12, time: .evening, next: Day(now).adding(days: 84)))
        // 你的島民證明, and 下一步 with no face picked: nothing chosen, and the home screen: the account has not changed, so
        // there is no link to hang.
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertEqual(model.screen.place, Route.Place(step: 5, of: 5))
        let chosen = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("下一步", in: model)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, chosen, "no face picked, none chosen")
        guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(keptStore.proof?.account, "alice", "the phone keeps it now")
        // Its face, chosen on the other phone, comes with the card's page and its image.
        try await until("the kept proof's face and image") { keptStore.proof?.face != nil && keptStore.proof?.cardImage != nil }
    }

    /// 更新島民證明 of the home screen: four screens, with no step 4 and no link to hang (#736, 定了的, 10). 上一步 of step 5
    /// leads to what the card declares all the same.
    private func updatesFromTheHomeScreen() async throws {
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        var went: [Screen.Step] = []
        func at(_ step: Screen.Step, _ place: Route.Place?) {
            XCTAssertEqual(model.screen.step, step)
            XCTAssertEqual(model.screen.place, place, "\(step)")
            went.append(model.screen.step)
        }
        try await press("更新島民證明", in: model)
        at(.read, Route.Place(step: 1, of: 4))
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        at(.pin, Route.Place(step: 2, of: 4))
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        at(.confirm, Route.Place(step: 3, of: 4))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明"])
        await Snapshot.save(model, as: "5-update")
        // Back: what can be done with the card, as when the phone keeps nothing of it; and on again.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("改成別的帳號"))
        XCTAssertEqual(model.screen.place?.step, 3)
        try await press("取消", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }

        went = []
        try await press("更新島民證明", in: model)
        at(.read, Route.Place(step: 1, of: 4))
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        at(.pin, Route.Place(step: 2, of: 4))
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        at(.confirm, Route.Place(step: 3, of: 4))
        try await press("更新島民證明", in: model)
        at(.yours, Route.Place(step: 4, of: 4))
        try await press("下一步", in: model)
        at(.home, nil)
        XCTAssertEqual(went, [.read, .pin, .confirm, .yours, .home])
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.checked, "上次用自然人憑證簽署：今天")
        XCTAssertFalse(model.holdsPIN)
    }

    /// 更新島民證明 with a card that declares no account now: withdrawn on another phone, and this one still keeps it. The
    /// fields to fill, as the first time, and the six screens of it (#736, 定了的, 13).
    private func updatesACardThatDeclaresNothing(keeping kept: KeptProof?) async throws {
        keptStore = MemoryKeptProofStore(try XCTUnwrap(kept))
        // The day after: the card has had its 3 card proofs on this one.
        now = now.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        try await toAccounts(model, for: .update)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在沒有對應任何帳號。"), "\(model.screen.texts)")
        XCTAssertEqual(typed(in: model), "")
        await Snapshot.save(model, as: "4-update-nothing-declared")
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
    }

    /// 改成別的帳號 of the settings: six screens, step 4 opening at the field (#736, 定了的, 11).
    /// Before the second and the third tap the cardholder picks up another
    /// card: the app compares the certificates first, and the PIN never
    /// reaches that card.
    private func switchesWithAnotherCardInTheWay() async throws {
        let other = FakeCard(certificates: [Data([0x30, 0x03, 0x02, 0x01, 0x01])], privateKey: backend.privateKey, pin: backend.pin)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        try await start(.switchAccount, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        // The PIN 5 minutes after the reading (#553): the challenge the reading asked for is too old by step 5, and the
        // phone asks for its own there.
        let challenges = asked.asked["challenges", default: 0]
        XCTAssertGreaterThan(challenges, 0, "the reading asked for a challenge")
        now = now.addingTimeInterval(CardProofFlow.heldChallengeSeconds)

        card.nextTapFinds = other
        let signaturesBefore = card.signatures
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("這不是剛才讀到的那張卡片，PIN 碼沒有送出。請換回剛才那張卡片，再感應一次。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertEqual(other.taps, [.sign])
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
        await Snapshot.save(model, as: "3-other-card")

        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "把島民證明改到別的 Threads 帳號", "現在是 @alice。最後按下確認之前，什麼都不會改變。",
            "你的 Threads 帳號",
            "這張卡片現在對應 @alice。",
            "改成別的帳號",
            "Threads", "預覽",
            "改了之後，@alice 不再是這張島民證明現在的帳號。", "一張卡片終身最多只能改 5 次，這次之後還可以改 4 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "上一步", "下一步",
            "取消",
        ])
        XCTAssertEqual(typed(in: model), "", "the field starts empty")
        await Snapshot.save(model, as: "4-switch")
        // An empty field goes nowhere: withdrawing is the other action.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        // The account it declares now, typed again: the card proof again, as "更新島民證明".
        model.type("@Alice", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明"])
        try await press("上一步", in: model)
        // 上一步: what the card declares again; then to the field once more.
        try await press("上一步", in: model)
        XCTAssertEqual(Array(model.screen.texts.prefix(6)), [
            "把島民證明改到別的 Threads 帳號", "現在是 @alice。最後按下確認之前，什麼都不會改變。",
            "你的 Threads 帳號", "這張卡片現在對應：", "@alice", "上次用自然人憑證簽署：今天",
        ])
        XCTAssertTrue(model.screen.texts.contains("更新島民證明"))
        try await press("改成別的帳號", in: model)

        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(printed(on: model.screen)?.sentence, "有人用一張自然人憑證，表示 Threads 的 @carol.tw 是台灣人")
        XCTAssertTrue(model.screen.blocks.contains(.lead("改了之後，任何人都看得出 @alice 和 @carol.tw 用的是同一張自然人憑證。這次會用掉一次改帳號的機會，之後還可以改 4 次。")))
        // Back: the field as it was typed.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(typed(in: model), "carol.tw")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "改成 @carol.tw"])

        card.nextTapFinds = other
        try await press("改成 @carol.tw", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.texts, [
            "進行中",
            "請不要關閉 app，也不要切到別的 app。",
            "連線", "完成",
            "感應卡片，卡片確認", "停在這裡",
            "這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。",
            "正在這支手機上計算，大約 5 秒",
            "送出",
            "再感應一次",
            "取消",
        ])
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        await Snapshot.save(model, as: "5-other-card")

        try await press("再感應一次", in: model)
        XCTAssertEqual(card.signatures - signaturesBefore, 2, "two signatures for the card proof")
        XCTAssertEqual(asked.asked["challenges", default: 0] - challenges, 1, "step 5 asked for a challenge of its own; the tap made again signs the same")
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        try await press("下一步", in: model)
        // Another account: its link is to be hung, on the new account's profile.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 6, of: 6))
        XCTAssertTrue(model.screen.texts.contains("放到 Threads 個人檔案"))
        XCTAssertTrue(model.screen.blocks.contains(.button(Button(label: "複製連結", action: .copyLink), main: false)))
        XCTAssertTrue(model.screen.blocks.contains(.button(Button(label: "打開 Threads", action: .openProfile("threads"), spoken: "打開 @carol.tw 的 Threads 個人檔案"), main: false)))
        XCTAssertEqual(model.screen.links.map(\.label), ["之後再放"])
        try await press("之後再放", in: model)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.card.label, "@carol.tw")
    }

    /// 停用 @carol.tw 的島民證明 of the settings: four screens, the last one the home screen as without an island proof (#736, 定了的, 11).
    private func withdraws() async throws {
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        // Changed today, and changing it again today is another switch all the same (rules version 3: no correction).
        try await toAccounts(model, for: .switchAccount)
        XCTAssertTrue(model.screen.texts.contains("一張卡片終身最多只能改 5 次，這次之後還可以改 3 次。"))
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)

        try await start(.withdraw, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 4))
        XCTAssertEqual(model.screen.underWay?.title, "停用 @carol.tw 的島民證明")
        await Snapshot.save(model, as: "2-withdraw")
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertEqual(model.screen.texts, [
            "停用 @carol.tw 的島民證明", "最後按下確認之前，什麼都不會改變。",
            "你的 Threads 帳號", "這張卡片現在對應：", "@carol.tw", "上次用自然人憑證簽署：今天", "停用 @carol.tw 的島民證明", "取消",
        ])
        await Snapshot.save(model, as: "4-withdraw")
        // The CRL changes after the phone downloaded it (#553): the mirror hands the Worker a newer one, and the cardholder
        // takes 3 minutes more. The Worker takes the root of the second newest only for a challenge issued before it learned
        // of the newest, or at most 2 minutes after; the phone signs the challenge it asked for before the CRL's index.
        try await backend.newCRL("G3")
        now = now.addingTimeInterval(3 * 60)
        try await backend.setClock(now)
        try await press("停用 @carol.tw 的島民證明", in: model)
        let shortID = try shortID(on: model.screen)
        XCTAssertEqual(model.screen.texts, [
            "確認",
            "按下後，這張島民證明不再寫著任何帳號：",
            "停用 @carol.tw 的島民證明（Threads）",
            "\(CardProofFlow.dateInTaiwan(now))・島民編號 \(shortID) 開頭",
            "在網站上搜尋 @carol.tw，會找不到你的島民證明。之後想恢復，可以再簽署一次。",
            "公開之後無法刪除。過去的紀錄也會留著，任何人都看得出這張卡片寫過哪些帳號。",
            "不會公開你的姓名、身分證字號，也看不出是哪一張自然人憑證。",
            "送出前，請先閱讀隱私權說明。",
            "上一步",
            "停用 @carol.tw 的島民證明",
            "取消",
        ])
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4))
        XCTAssertNil(model.screen.underWay, "the confirmation says itself what it is for")
        await Snapshot.save(model, as: "5-withdraw")

        try await press("停用 @carol.tw 的島民證明", in: model)
        // Everything withdrawn: the home screen as without an island proof, which says so on top until the next card proof.
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        guard case .intro = model.screen.home else { return XCTFail("not the introduction: \(model.screen.texts)") }
        XCTAssertEqual(model.screen.warnings, [Notice(text: "已停用島民證明\n你可以拿掉 Threads 個人檔案上的證明連結。", button: nil)])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertNil(keptStore.proof)
        XCTAssertFalse(model.holdsPIN)
        await Snapshot.save(model, as: "1-withdrawn")
        // Said once: not after the next card proof began, and not by the app opened again.
        try await press("取得我的島民證明", in: model)
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.warnings, [])
    }

    // The date -------------------------------------------------------------------

    /// The phone's date is not the server's: the challenge is dated
    /// another day, and the card proof stops before the third tap. The
    /// card is not asked to sign what no record can be made of.
    func testAChallengeOfAnotherDateStopsBeforeTheThirdTap() async throws {
        // The phone is on the last day; the back end, whose challenge it is, on the one before.
        try await backend.setClock(backend.start.addingTimeInterval(24 * 3600))
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        let model = makeModel()
        try await toAccounts(model)
        try await typeBob(in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        let button = try XCTUnwrap(model.screen.buttons.last?.label)
        try await press(button, in: model)
        XCTAssertEqual(model.screen.texts, [
            "進行中",
            "請不要關閉 app，也不要切到別的 app。",
            "連線", "停在這裡",
            "這支手機的日期和伺服器不一致，請檢查手機的時間。",
            // An error to report (card-proof.md, "後端回錯誤時", app): no request ID, the app found it itself.
            "回報問題",
            "感應卡片，卡片確認",
            "正在這支手機上計算，大約 5 秒",
            "送出",
            "再感應一次卡片",
        ])
        XCTAssertEqual(card.taps, [.readCertificates, .sign], "no third tap")
        XCTAssertFalse(model.holdsPIN)
    }

    // The PIN ---------------------------------------------------------------------

    /// "取消" on the list drops the PIN and goes back to step 1; no record is made.
    func testCancellingDropsThePIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        XCTAssertTrue(model.holdsPIN)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.signatures, 1, "the card signed the scope string only")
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
        try await toAccounts(atIt)
        XCTAssertTrue(atIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(atIt.screen.texts)")

        let reachedIt = makeModel()
        asked.cardStateAnswer = limit(20, recordsToday: nil)
        try await toAccounts(reachedIt)
        try await typeBob(in: reachedIt)
        asked.turnAway["records"] = [BackendFailure(code: "daily_limit", requestID: "3f9c2a7e5b1d4c80", status: 400)]
        try await press(try XCTUnwrap(reachedIt.screen.buttons.last?.label), in: reachedIt)
        XCTAssertEqual(reachedIt.screen.step, .confirm)
        XCTAssertTrue(reachedIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(reachedIt.screen.texts)")
    }

    /// The card has had its 3 card proofs today (card-proof.md, 今天已經到了一天的上限): step 4 drops the PIN as it comes
    /// up, and offers the card's page, 重新放上連結 and 回到開頭. 重新放上連結 is 放到 Threads 個人檔案 for the account the
    /// card declares, none of the steps, with no record of today; its 上一步 goes back to step 4. Nothing is signed
    /// again or sent.
    func testThreeCardProofsTodayLeadToTheProofAndToHangingItsLink() async throws {
        let model = makeModel()
        let today = CardProofFlow.dateInTaiwan(now)
        // The server's answer for this card, as if it had declared @alice three times today.
        asked.cardStateAnswer = { answer in
            var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: answer) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            var threads = try XCTUnwrap(platforms["threads"] as? [String: Any])
            threads["current"] = "alice"
            threads["last_declared"] = "alice"
            platforms["threads"] = threads
            state["platforms"] = platforms
            state["last_card_proof"] = today
            state["proofs_on_last_date"] = 3
            return try JSONSerialization.data(withJSONObject: state)
        }
        try await toAccounts(model)
        XCTAssertFalse(model.holdsPIN, "dropped as the screen came up")
        XCTAssertEqual(Array(model.screen.texts.suffix(4)), ["這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。", "打開你的島民證明看看。", "重新放上連結", "回到開頭"])
        try await press("打開你的島民證明", in: model)
        let shortID = try XCTUnwrap(opened.last?.lastPathComponent)
        XCTAssertEqual(opened.last, backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))

        try await press("重新放上連結", in: model)
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(model.screen.texts.first, "放到 Threads 個人檔案")
        XCTAssertFalse(model.screen.texts.contains { $0.hasSuffix("的紀錄已經公開。") })
        XCTAssertFalse(model.screen.texts.contains("我放好了"), "上一步 and 回到開頭 instead")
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
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["重新放上連結", "回到開頭"])
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(card.signatures, 1, "the card signed the scope string only")
        XCTAssertEqual(asked.asked["challenges"] ?? 0, 1, "the challenge the reading asked for, and no other (#553)")
        XCTAssertEqual(asked.submitted, [])
    }

    /// "感應卡片" was pressed and no card came: the demonstration of where the card goes is at rest with the card
    /// in place, and does not play again by itself, also not after "再感應一次"; its button plays it again.
    func testTheDemonstrationDoesNotPlayAgainByItselfOnceTheCardWasTapped() async throws {
        let model = makeModel(card: NoCardReader())
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true, "it plays as the step comes up")
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.played, true)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control, Button(label: "再看一次", action: .playDemo))
        try await press("再感應一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        try await press("再看一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
        // Back to step 1 and to step 2 again: it plays as the step comes up.
        try await press("再感應一次", in: model)
        model.perform(.restart)
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
    }

    // Five minutes with the PIN in memory (#133) ---------------------------------------------------

    /// The PIN stays in memory while the cardholder is away in another app, and five minutes after it was
    /// typed it is dropped with the card proof: step 1 says why, until the card proof starts again.
    func testThePINIsDroppedFiveMinutesAfterItWasTyped() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        XCTAssertTrue(model.holdsPIN)
        // To another app and back within the five minutes: the PIN and the step are still there.
        now = now.addingTimeInterval(4 * 60 + 59)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.holdsPIN)
        // Past them.
        now = now.addingTimeInterval(2)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.warnings, [Notice(text: "超過 5 分鐘沒有完成，為了不讓 PIN 碼留在手機上太久，已經回到開頭。請再感應一次卡片。", button: nil, stop: true)])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(card.signatures, 1, "the card signed the scope string only")
        // Starting again: step 1's note is gone, and the card is read again.
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .read)
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.warnings, [])
    }

    /// The five minutes are over while the cardholder looks at step 5: whatever is pressed, the card is not
    /// asked to sign, and the card proof is back at its start.
    func testAfterFiveMinutesTheCardDoesNotSignTheDeclaration() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        try await typeBob(in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        now = now.addingTimeInterval(5 * 60)
        let button = try XCTUnwrap(model.screen.buttons.last)
        model.perform(button.action)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(model.screen.texts.contains("超過 5 分鐘沒有完成，為了不讓 PIN 碼留在手機上太久，已經回到開頭。請再感應一次卡片。"))
        XCTAssertEqual(card.taps, [.readCertificates, .sign], "no third tap")
        XCTAssertFalse(model.holdsPIN)
    }

    /// The PIN is gone with the last tap: five minutes after it was typed nothing is dropped, and a record
    /// that could not be sent is still there to send again.
    func testNothingHappensFiveMinutesAfterTheLastTap() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        try await typeBob(in: model)
        asked.submitFails = true
        let button = try XCTUnwrap(model.screen.buttons.last?.label)
        try await press(button, in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.screen.buttons.map(\.label).contains("再試一次"))
        XCTAssertFalse(model.holdsPIN, "the PIN went with the third tap")
        now = now.addingTimeInterval(6 * 60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.screen.buttons.map(\.label).contains("再試一次"))
        XCTAssertEqual(model.screen.warnings, [])
    }

    /// A wrong PIN is dropped, and its five minutes with it: the PIN typed after it has its own.
    func testAPINThatWasDroppedDoesNotCountAgainstTheNext() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = "000000"
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains("PIN 碼不正確。連續輸入錯誤三次，卡片會被鎖住。"))
        // More than five minutes later the cardholder types the right one.
        now = now.addingTimeInterval(6 * 60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .pin, "no PIN was in memory: nothing to drop")
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        // And that one has five minutes from when it was typed.
        now = now.addingTimeInterval(5 * 60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
    }

    /// A PIN typed and left in the field is in memory too: five minutes later it is gone, with the card proof.
    func testAPINLeftInTheFieldIsDroppedAfterFiveMinutes() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        now = now.addingTimeInterval(5 * 60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.pinText, "")
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.pinsReceived, 0)
        // The phone's clock set back to before the PIN was typed gives it no more time.
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        now = now.addingTimeInterval(-3600)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        now = now.addingTimeInterval(3600)
    }

    /// The card accepted the PIN and then left; in the tap made again it leaves while the PIN goes to it. The
    /// PIN is the card's: it is not dropped, and the tap is made again (#133).
    func testAPINTheCardAcceptedIsSentAgainWhereverTheNextTapLosesTheCard() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        card.nextTapsFail = [.dropped(.accepted), .dropped(.sent)]
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        try await press("再感應一次", in: model)
        XCTAssertTrue(model.screen.texts.contains("卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertTrue(model.holdsPIN)
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        // Each a card that left during tap 2, counted as such: the PIN had been accepted when the second left as it went.
        let dropped = countsSent.filter { $0["event"] == "action" && $0["action"] == "tap_dropped" }
        XCTAssertEqual(dropped.map { $0["tap"] }, ["2", "2"])
        XCTAssertFalse(countsSent.contains { $0["reason"] == "pin_maybe_received" })
    }

    /// The card accepted the PIN and left, and the cardholder went 上一步 and read the card again. Nothing is known of the PIN typed then: when the
    /// card leaves while it goes to it, it is dropped and typed again.
    func testAPINTypedAfterTheOneTheCardAcceptedIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        card.nextTapsFail = [.dropped(.accepted)]
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        try await press("上一步", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        card.nextTapsFail = [.dropped(.sent)]
        model.pinText = "654321"
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertFalse(model.holdsPIN, "neither the PIN typed nor the one before is kept")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"], "it is typed again: no 再感應一次")
        XCTAssertEqual(countsSent.filter { $0["reason"] == "pin_maybe_received" }.count, 1)
    }

    // The server does not answer --------------------------------------------------------------------

    /// The server does not answer when asked for its config: step 2 stops at its first item, before any card
    /// is read, and the card is read again once it answers.
    func testAServerThatDoesNotAnswerStopsBeforeTheFirstTap() async throws {
        try await onTheLastDay()
        let model = makeModel(opened: false)
        asked.configFails = true
        values["network"] = "`X`"
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(Array(model.screen.texts.dropFirst(4).prefix(3)), ["連線", "停在這裡", "伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 network）"])
        XCTAssertEqual(card.taps, [])
        asked.configFails = false
        try await press("再感應一次卡片", in: model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"])
    }

    /// From the day, the screen in the place of step 1 is drawn again when the config says otherwise: back in
    /// the app after the server's lowest version was put back, step 1 is there again.
    func testTheScreenOfAnOlderBuildGoesWhenTheConfigSaysOtherwise() async throws {
        try await onTheLastDay()
        minApp = .stop("2027-03-01")
        let model = makeModel()
        while model.screen.step != .unavailable { await Task.yield() }
        minApp = .ok
        model.cameBack()
        while model.screen.step != .home { await Task.yield() }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
    }

    // The lowest version, a phone without NFC (ADR-0035) ---------------------------------------------

    /// A build older than the server's lowest, before the day it starts on: said above step 1, with the way
    /// to the store, and a card proof goes on as usual.
    func testBeforeTheDayAnOlderBuildSaysSoAndGoesOn() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .okUntil("2027-03-01"), storePage: store)
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Notice(
            text: "這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。",
            button: Button(label: "到 App Store 更新", action: .openStore))])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        model.perform(.openStore)
        XCTAssertEqual(opened.last, store)
        // Above the reminder's note too.
        model.openedFromReminder()
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertNotNil(model.screen.notice)
        XCTAssertEqual(Array(model.screen.texts.prefix(3)), ["這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。", "到 App Store 更新", "這是更新島民證明的提醒。現在不方便的話，可以晚點再做。"])
        try await toAccounts(model)
    }

    /// From that day on: the screen in the place of step 1, with nothing that leads to a card or a PIN.
    func testFromTheDayAnOlderBuildDoesNotReachTheCard() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .stop("2027-03-01"), storePage: store)
        while model.screen.step != .unavailable { await Task.yield() }
        XCTAssertEqual(model.screen.texts, [
            "這一版需要更新",
            "從 2027-03-01 起，這一版的島民證明 app 不能取得或更新島民證明。請更新到最新的版本。",
            "卡片還沒有被讀取，沒有任何東西送出去。",
            "到 App Store 更新",
            "也可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        XCTAssertEqual(model.screen.settings?.label, "設定")
        // Pressed all the same, as no screen lets: nothing starts.
        model.perform(.start(.get))
        model.perform(.readCard)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, [])
        try await press("到 App Store 更新", in: model)
        XCTAssertEqual(opened.last, store)
    }

    /// The config said the build was new enough when the app opened, and says it must stop by the time the
    /// card would be read: the card is not read.
    func testAnOlderBuildStopsBeforeTheFirstTapWhenTheConfigSaysSoThen() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        minApp = .stop("2027-03-01")
        model.perform(.readCard)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertTrue(model.screen.texts.contains("這一版需要更新"))
        XCTAssertEqual(card.taps, [])
        // A build with no page in the store yet: the sentences without the button.
        XCTAssertFalse(model.screen.texts.contains("到 App Store 更新"))
    }

    /// A lowest version the app cannot read: the card proof does not go on, as with a config it cannot read.
    func testALowestVersionThatCannotBeReadStopsBeforeTheFirstTap() async throws {
        try await onTheLastDay()
        let model = makeModel(minApp: .unreadable)
        // The document writes the code as `X`.
        values["malformed_response"] = "`X`"
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 malformed_response）"))
        XCTAssertEqual(card.taps, [])
    }

    /// A phone that cannot read a card: the screen in the place of step 1, and nothing leads to a tap.
    func testAPhoneThatCannotReadACardSaysSoInThePlaceOfStepOne() async throws {
        let model = makeModel(canReadCards: false)
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(model.screen.texts, [
            "這支手機不能感應卡片",
            "這支手機沒有 NFC，不能用 app 取得或更新島民證明。",
            "可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        model.perform(.start(.get))
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, [])
    }

    // The card leaves, the panel is closed (#172) -------------------------------------------------

    /// The first tap: a card that left, or none that came, is tapped again; a panel the cardholder closed
    /// leaves the step as it was before the button, with no reason written.
    func testTheFirstTapIsMadeAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        card.nextTapsFail = [.dropped(.notSent), .noTap, .cancelled]
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains("卡片在讀取途中離開了手機。請再感應一次，感應時不要移動卡片。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
        try await press("再感應一次", in: model)
        XCTAssertTrue(model.screen.texts.contains("沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"))
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertFalse(model.screen.texts.contains("停在這裡"), "no reason for a panel that was closed")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"])
        XCTAssertEqual(card.pinsReceived, 0)
    }

    /// The second tap, with the PIN in memory: only that tap is made again, and the PIN is not typed again,
    /// when the card left before the PIN went to it, when it left after it had accepted the PIN, and when no
    /// card came. A panel the cardholder closed leaves the step as before the button, the PIN still there.
    func testTheSecondTapIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        let kept = "卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"
        for (failure, sentence) in [(CardFailure.dropped(.notSent), kept), (.dropped(.accepted), kept), (.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。")] {
            card.nextTapsFail = [failure]
            if model.pinText.isEmpty, !model.holdsPIN { model.pinText = backend.pin }
            let button = try XCTUnwrap(model.screen.buttons.last?.label)
            try await press(button, in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.screen.texts.contains(sentence), "\(failure): \(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
            XCTAssertEqual(model.pinText, "", "and not in the field")
        }
        // The panel closed: the screen as before the button, the PIN kept and its field shut.
        let before = model.screen
        card.nextTapsFail = [.cancelled]
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen, before)
        XCTAssertTrue(model.holdsPIN)
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .accounts, "the same tap again, with the PIN that was in memory")
        XCTAssertEqual(card.pinsReceived, 1, "the PIN went to the card once")
    }

    /// The panel of the first try closed: no reason, the screen as before the button, the PIN in its field. What goes to the
    /// card is what the field holds: deleted there, the PIN goes to no card.
    func testThePanelClosedLeavesThePINInItsField() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        for _ in 1...2 {
            card.nextTapsFail = [.cancelled]
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
            XCTAssertFalse(model.screen.blocks.contains { if case .message = $0 { return true } else { return false } }, "no reason")
            XCTAssertEqual(model.pinText, backend.pin, "in the field, as before the button")
        }
        let taps = card.taps.count
        model.pinText = ""
        XCTAssertFalse(model.holdsPIN, "deleted in the field, it is nowhere")
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("app_pin.need_pin")), "\(model.screen.texts)")
        XCTAssertEqual(card.taps.count, taps, "no panel")
        XCTAssertEqual(card.pinsReceived, 0)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
    }

    /// The panel closed gives a PIN no more time: its five minutes are still those from its first character.
    func testAPINBackInItsFieldHasTheTimeItHad() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        now = now.addingTimeInterval(4 * 60)
        card.nextTapsFail = [.cancelled]
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.pinText, backend.pin)
        now = now.addingTimeInterval(61)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.pinsReceived, 0)
    }

    /// 再感應一次 sends the PIN typed for the tap, and no other: not what came into the field while the app waited for the
    /// card, nor what came into it once the tap had ended. A wrong one would use up a try.
    func testWhatIsTypedAfterTheButtonWasPressedIsNoPIN() async throws {
        try await onTheLastDay()
        for failure in [CardFailure.noTap, .dropped(.notSent), .dropped(.accepted)] {
            for later in [false, true] {
                let what = "\(failure), typed \(later ? "after the tap" : "during it")"
                let model = makeModel()
                try await press("取得我的島民證明", in: model)
                try await press("感應卡片", in: model)
                try await press("下一步", in: model)
                let pins = card.pinsReceived
                card.nextTapsFail = [failure]
                if !later { card.whileWaiting = { [unowned model] in await MainActor.run { model.pinText = "654321" } } }
                model.pinText = backend.pin
                try await press("感應卡片", in: model)
                XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"], what)
                if later { model.pinText = "654321" } else { XCTAssertEqual(model.pinText, "", what) }
                try await press("再感應一次", in: model)
                XCTAssertEqual(model.screen.step, .accounts, "\(what): \(model.screen.texts)")
                XCTAssertEqual(model.pinText, "", what)
                XCTAssertEqual(card.pinsReceived - pins, 1, what)
            }
        }
        // Another PIN is typed after 上一步, which drops the one kept and reads the card again.
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        card.nextTapsFail = [.noTap]
        model.pinText = "654321"
        try await press("感應卡片", in: model)
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertFalse(model.holdsPIN)
    }

    /// The card left while the PIN was going to it, and has never accepted this PIN: whether it counted a try
    /// is not known. The PIN is not sent again by itself: it is dropped, the screen says so, and it is typed again.
    func testAPINThatMayHaveReachedTheCardIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        card.nextTapsFail = [.dropped(.sent)]
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("感應在送出 PIN 碼的時候中斷了，不確定卡片有沒有收到。為了不在你不知道的時候多用掉一次 PIN 碼的錯誤次數，app 不會自動重送。請再輸入一次 PIN 碼，再感應一次。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertFalse(model.holdsPIN, "the PIN is dropped")
        // Without a PIN typed again, no tap.
        let taps = card.taps.count
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))
        XCTAssertEqual(card.taps.count, taps)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
    }

    /// The third tap: the card has accepted the PIN before, so wherever this tap loses the card, also while
    /// the PIN goes to it, only this tap is made again with the PIN in memory. A panel the cardholder closed
    /// says that the card did not sign. "取消" drops the PIN.
    func testTheThirdTapIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        try await typeBob(in: model)
        let signatures = card.signatures
        let left = "卡片在感應途中離開了手機。請再感應一次。"
        var button = try XCTUnwrap(model.screen.buttons.last?.label)
        for (failure, sentence) in [(CardFailure.dropped(.notSent), left), (.dropped(.sent), left), (.dropped(.accepted), left), (.cancelled, "已取消感應，沒有公開任何東西。"), (.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。")] {
            card.nextTapsFail = [failure]
            try await press(button, in: model)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertTrue(model.screen.texts.contains(sentence), "\(failure): \(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
            XCTAssertEqual(model.screen.cancel?.label, "取消")
            XCTAssertTrue(model.holdsPIN, "the PIN is kept: \(failure)")
            XCTAssertEqual(card.signatures, signatures, "the card did not sign")
            button = "再感應一次"
        }
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
    }

    /// A PIN the card refuses is dropped, and asked for again on the same screen.
    func testAWrongPINIsDroppedAndAskedForAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = "000000"
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("PIN 碼不正確。連續輸入錯誤三次，卡片會被鎖住。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.signatures, 0)

        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
    }

    /// No secure channel with the card at tap 2: the PIN was not sent, but
    /// it is dropped all the same and typed again; no "再感應一次卡片".
    func testNoChannelAtTheSecondTapDropsThePIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await press("取得我的島民證明", in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        card.nextSignFails = .channel
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.pinsReceived, 0)

        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
    }

    /// No secure channel with the card at tap 3: the PIN is dropped, and
    /// the only way on is back to the start.
    func testNoChannelAtTheThirdTapDropsThePIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toAccounts(model)
        try await typeBob(in: model)
        card.nextSignFails = .channel
        let button = try XCTUnwrap(model.screen.buttons.last?.label)
        try await press(button, in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.screen.texts.contains("卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["回到開頭"])
        XCTAssertNil(model.screen.cancel)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.signatures, 1, "the card signed the scope string only")
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
    }

    // ---------------------------------------------------------------------------

    /// Two days after the back end started: the last day the test of the
    /// four kinds uses, on which it makes no record, so that these tests,
    /// which make none either, can run before it or after it.
    private func onTheLastDay() async throws {
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        try await backend.setClock(now)
    }

    /// A model as the app makes its own, with the card and the back end of
    /// this test. `opened`: it has asked for `config`, as the screen makes
    /// it do when it is first drawn.
    /// `keeping`: the model keeps the island proof of a card proof done (KeptProofs, in `keptStore`); the others' home
    /// screen is the introduction whatever was done before.
    private func makeModel(opened: Bool = true, card: Card? = nil, canReadCards: Bool = true, minApp: MinApp = .ok, storePage: URL? = nil, keeping: Bool = false) -> CardProofModel {
        let backend = self.backend!
        let asked = CountingBackend(HTTPBackend(site: backend.origin, publicFiles: backend.origin))
        // Until the app asked for the card, the server sends no other answer (Asking).
        let hold: @MainActor (String) async -> Void = { [unowned self] in await self.askings.last?.hold($0) }
        if keeping {
            asked.submitAnswered = { [unowned self] in self.submissionAnswered($0) }
            asked.hold = hold
        }
        if let before = self.asked { submitted += before.submitted }
        self.asked = asked
        notifier = FakeNotifier()
        reminderStore = MemoryReminderStore()
        reminders = Reminders(store: reminderStore, notifier: notifier, clock: { [unowned self] in self.now })
        let flow = CardProofFlow.Dependencies(
            proofLog: .test,
            backend: asked,
            card: card ?? self.card,
            clock: { [unowned self] in self.now },
            crlNumbers: MemoryCRLNumbers(),
            openSession: backend.openSession,
            proofFiles: BundledFile.proofFiles(for:),
            counts: Counts(Counts.Dependencies(
                send: { [unowned self] body in
                    if let count = (try? JSONSerialization.jsonObject(with: body)) as? [String: String] { self.countsSent.append(count) }
                    // On to the Worker, which takes it as from the app.
                    Task { await asked.count(body) }
                },
                clock: { [unowned self] in self.now },
                random: { Data((0..<$0).map { _ in UInt8.random(in: 0...255) }) },
                stored: { [unowned self] in self.deviceIDStored },
                store: { [unowned self] in self.deviceIDStored = $0 },
                osVersion: UIDevice.current.systemVersion,
                appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                model: Counts.machine())))
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: flow,
            copy: Copy.bundled(),
            appCopy: Copy.bundled("app"),
            reminders: reminders,
            openSchedule: { [unowned self] in self.scheduleOpened += 1 },
            openSettings: {},
            site: backend.origin,
            open: { [unowned self] in self.opened.append($0) },
            copyText: { [unowned self] in self.copied.append($0) },
            share: { [unowned self] in self.shared.append($0) },
            canReadCards: { canReadCards },
            minApp: { [unowned self] _, _ in self.minApp ?? minApp },
            storePage: storePage,
            kept: keeping ? KeptProofs(store: keptStore, backend: RecordingPages(
                backend: HTTPBackend(site: backend.origin, publicFiles: backend.origin),
                recorder: Recorder(asked: { [unowned self] in
                    self.pagesAsked.append($0)
                    self.askings.last?.asked($0)
                }, hold: hold),
                imageAnswered: { [unowned self] in self.askings.last?.imageAnswered($0) })) : nil,
            faces: RecordingFaces(
                backend: HTTPBackend(site: backend.origin, publicFiles: backend.origin),
                recorder: Recorder(asked: { [unowned self] in
                    self.facesAsked.append($0)
                    if $0.hasPrefix("card-face"), let once = self.whileChoosing {
                        self.whileChoosing = nil
                        once()
                    }
                }, hold: hold))))
        if keeping {
            // Told before the change: looked at once it is there.
            model.objectWillChange.receive(on: DispatchQueue.main).sink { [weak self, weak model] _ in
                MainActor.assumeIsolated { self?.askings.last?.shows(model?.screen.faces?.image) }
            }.store(in: &screens)
        }
        if opened { model.open() }
        return model
    }

    /// The server's answer to a submission, as it goes to the app: what the app is to ask of the card now. `card-page`, and the
    /// image where the phone has none of the version the answer gives.
    private func submissionAnswered(_ body: Data) {
        let answer = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let kinds = (answer?["kinds"] as? [[String: Any]] ?? []).compactMap { $0["kind"] as? String }
        // Everything withdrawn: there is no card to ask for.
        if !kinds.isEmpty, kinds.allSatisfy({ $0 == "withdraw" }) { return }
        let kept = keptStore.proof
        let hasImage = kept?.cardImage != nil && kept?.cardImageOf == answer?["card_image_version"] as? String
        askings.append(Asking(image: !hasImage, thumbnailsBefore: Answers.thumbnails))
    }

    /// A card proof for `intent`, started where the cardholder starts it: the home screen's button, or a row of the settings,
    /// which has the model start it as here (IamrealApp).
    private func start(_ intent: Intent, in model: CardProofModel) async throws {
        switch intent {
        case .get: try await press("取得我的島民證明", in: model)
        case .update: try await press("更新島民證明", in: model)
        case .switchAccount, .withdraw, .face:
            model.perform(.start(intent))
            while let work = model.work { await work.value }
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        }
        XCTAssertEqual(model.screen.step, .read)
    }

    /// To the card's list.
    private func toAccounts(_ model: CardProofModel, for intent: Intent = .get) async throws {
        try await start(intent, in: model)
        try await press("感應卡片", in: model)
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
    }

    /// From step 4 to step 5 with @bob, an account of the document's
    /// examples, whatever this card declares: in the field of a card that
    /// declares nothing, or after "改成別的帳號" of one that declares an account.
    private func typeBob(in model: CardProofModel) async throws {
        if model.screen.texts.contains("改成別的帳號") { try await press("改成別的帳號", in: model) }
        model.type("bob", on: "threads")
        try await press("下一步", in: model)
    }

    /// Presses the button with these words on the screen, waits for what
    /// it starts to end, and checks the screen it leaves against the copy.
    private func press(_ label: String, in model: CardProofModel, file: StaticString = #filePath, line: UInt = #line) async throws {
        func within(_ block: Block) -> [Button] {
            switch block {
            case .button(let button, _), .linked(_, let button, _, _), .action(let button): return [button]
            case .demo(let demo): return [demo.control]
            case .senseDemo(let demo): return [demo.control]
            case .account(let row): return row.preview.map { [$0] } ?? []
            // Under a question: what its answer holds, once it is opened.
            case .question(_, let answer): return answer.flatMap(within)
            default: return []
            }
        }
        let inline = (model.screen.blocks + model.screen.under).flatMap(within)
        var home: [Button] = []
        if case .kept(let kept) = model.screen.home { home = [kept.card] + kept.rows.map(\.button) + (kept.ask.map { [$0.yes, $0.no] } ?? []) }
        // 你的島民證明 and the page of faces: 看全部, the categories, each face by its name.
        if let faces = model.screen.faces {
            home += (faces.all.map { [$0] } ?? []) + faces.categories + faces.tiles.map { Button(label: $0.name, action: $0.action) }
        }
        let buttons = (model.screen.top.map { [$0] } ?? []) + (model.screen.beside.map { [$0] } ?? []) + model.screen.buttons + model.screen.links + (model.screen.cancel.map { [$0] } ?? []) + inline + home
        let button = try XCTUnwrap(buttons.first { $0.label == label }, "no button \(label) among \(buttons.map(\.label))", file: file, line: line)
        XCTAssertTrue(button.enabled, "\(label) cannot be pressed", file: file, line: line)
        model.perform(button.action)
        while let work = model.work { await work.value }
        checkAgainstTheCopy(model.screen, file: file, line: line)
    }

    /// Every sentence on the screen is one of design/copy/card-proof.md.
    private func checkAgainstTheCopy(_ screen: Screen, file: StaticString, line: UInt) {
        document.check(screen, values: values, file: file, line: line)
    }

    /// The short ID the confirm screen shows.
    /// The island ID step 5 shows under the sentence it prints: "{date}・島民編號 {short_id} 開頭".
    private func shortID(on screen: Screen) throws -> String {
        let dated = try XCTUnwrap(printed(on: screen)?.notes.first)
        let value = try XCTUnwrap(dated.components(separatedBy: "・島民編號 ").last)
        XCTAssertTrue(value.hasSuffix(" 開頭"))
        let id = String(value.dropLast(" 開頭".count))
        XCTAssertEqual(id.count, 10)
        return id
    }

    /// The sentence step 5 prints, with one platform, and the small lines under it.
    private func printed(on screen: Screen) -> (sentence: String, notes: [String])? {
        for case .printed(let sentence, let notes) in screen.blocks { return (sentence, notes) }
        return nil
    }

    /// The demonstration of step 2.
    private func senseDemonstration(on screen: Screen) -> SenseDemo? {
        for case .senseDemo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The demonstration of hanging the link.
    private func demonstration(on screen: Screen) -> HangDemo? {
        for case .demo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The short ID in the link that is to be hung.
    private func shortIDInTheLink(on screen: Screen) -> String? {
        for case .link(let link) in screen.blocks { return link.components(separatedBy: "/p/").last }
        return nil
    }

    /// What the field of Threads holds.
    private func typed(in model: CardProofModel) -> String? {
        for case .account(let row) in model.screen.blocks where row.platform == "threads" { return row.text }
        return nil
    }

    // Too many people (#420) -----------------------------------------------------------

    /// What a screen says under the item it stopped at, the request ID of this run standing where the copy has its example.
    private func checkWithTheRequestID(_ model: CardProofModel) {
        values["0123456789abcdef"] = "3f9c2a7e5b1d4c80"
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        values["0123456789abcdef"] = nil
    }

    /// Steps 1 to 3 with the server turning requests away as too many
    /// (docs/api/card-proof.md, "Rules for every endpoint"; ADR-0026): the
    /// config step 1 asks as the app comes back changes nothing; the start
    /// (`config?start`) turned away keeps step 1, which says so above
    /// 下一步, and no card is tapped; the config the reading asks again
    /// turned away, the card proof goes on with the start's; the card's
    /// state turned away, 再試一次 asks again without a tap.
    private func tooManyToTheList(_ model: CardProofModel) async throws {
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
            let (starts, taps) = (asked.startRequests, card.taps.count)
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .home, failure.code)
            XCTAssertEqual(model.screen.blocks.last, .message(say("before.busy")), "\(failure.code): the sentence right above 下一步")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"], failure.code)
            XCTAssertEqual(asked.startRequests, starts + 1, "\(failure.code): 下一步 asked config with the mark, once")
            XCTAssertEqual(card.taps.count, taps, "\(failure.code): no card tapped")
            if failure == CountingBackend.busy { await Snapshot.save(model, as: "1-busy") }
        }

        // The start goes through; the config the reading asks again (asked as step 2 comes up, and once more if that one
        // has failed by the tap) is turned away, and the card is read all the same, with the start's. The challenge the reading
        // asks for is turned away too: that is no stop, and step 5 asks for its own (tooManyAtStepFive; #553).
        asked.turnAway["config"] = [CountingBackend.rateLimited, CountingBackend.rateLimited]
        asked.turnAway["challenges"] = [CountingBackend.busy]
        let plain = asked.asked["config", default: 0]
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertFalse(model.screen.texts.contains(say("before.busy")))
        try await press("感應卡片", in: model)
        let turned = 2 - (asked.turnAway["config"]?.count ?? 0)
        XCTAssertEqual(asked.asked["config", default: 0] - plain, turned, "every config the reading asked was turned away (\(turned))")
        XCTAssertGreaterThan(turned, 0)
        asked.turnAway["config"] = []
        XCTAssertEqual(asked.turnAway["challenges"], [], "the reading asked for a challenge, and it was turned away")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"], "the card was read with the start's config")
        try await press("下一步", in: model)

        // The card's state turned away: the card signed, and 再試一次 asks again.
        asked.turnAway["card-state"] = [CountingBackend.busy]
        model.pinText = backend.pin
        model.perform(.confirmCard)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains(say("stops.too_many")), "step 3: \(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the last tap")
        await Snapshot.save(model, as: "3-busy")
        let (taps, pins, states) = (card.taps.count, card.pinsReceived, asked.asked["card-state", default: 0])
        // Typed into the field meanwhile: the field has no say in it, and what was typed is not kept.
        model.pinText = "000000"
        // And while the state is asked again.
        asked.hold = { [unowned model] in if $0 == "card-state" { model.pinText = "111111" } }
        try await press("再試一次", in: model)
        asked.hold = nil
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.pinText, "", "a PIN typed after the card signed is not kept")
        XCTAssertEqual(card.taps.count, taps, "再試一次: no tap")
        XCTAssertEqual(card.pinsReceived, pins, "再試一次: no PIN to the card")
        XCTAssertEqual(asked.asked["card-state"], states + 1)
    }

    /// Step 5's `button` pressed, with the challenge and then the record
    /// turned away as too many: each stops at its item with 再試一次 and
    /// 取消; 再試一次 asks for the challenge again, then the card signs once;
    /// the record is sent again, the card not tapped again.
    private func tooManyAtStepFive(_ model: CardProofModel, button: String) async throws {
        let say = Copy.bundled()
        func stoppedAt(_ item: String, _ context: String) {
            checkWithTheRequestID(model)
            let texts = model.screen.texts
            XCTAssertEqual(model.screen.step, .confirm, context)
            let halted = texts.firstIndex(of: say("common.halted"))
            XCTAssertEqual(halted.map { texts[$0 - 1] }, item, "\(context): stopped at \(item)")
            XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.too_many"), context)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["再試一次"], context)
            XCTAssertEqual(model.screen.cancel?.label, "取消", context)
        }
        asked.turnAway["challenges"] = [CountingBackend.rateLimited]
        asked.turnAway["records"] = [CountingBackend.busy]
        let (taps, signatures) = (card.taps.count, card.signatures)
        model.perform(try XCTUnwrap(model.screen.buttons.first { $0.label == button }).action)
        while let work = model.work { await work.value }
        stoppedAt("連線", "the challenge turned away")
        XCTAssertEqual(card.taps.count, taps, "the challenge turned away: no tap")
        XCTAssertTrue(model.holdsPIN, "the challenge turned away: the PIN is kept")
        await Snapshot.save(model, as: "5-busy")
        // 再試一次, as the screen has it.
        model.perform(try XCTUnwrap(model.screen.buttons.first).action)
        while let work = model.work { await work.value }
        stoppedAt("送出", "the record turned away")
        XCTAssertEqual(card.taps.count, taps + 1, "the card signed once")
        XCTAssertEqual(card.signatures, signatures + 1)
        XCTAssertFalse(model.screen.texts.contains(say("stops.submit_failed")))
        await Snapshot.save(model, as: "5-busy-submit")
        try await press("再試一次", in: model)
        XCTAssertEqual(card.taps.count, taps + 1, "the record sent again: no tap")
        XCTAssertEqual(asked.asked["records"], 2)
    }

    // Card proofs stopped -----------------------------------------------------------

    /// The maintainer stops taking card proofs, and takes them again
    /// (app-backend.ts, PUT /__app-test/paused; #394, #402): the app opened
    /// while they are stopped says so at step 1, in place of 取得我的島民證明, and
    /// asks again as it comes back; stopped after step 1, `challenges`, then
    /// `records`, answer `paused`: step 5 says stops.paused, and offers only
    /// 回到開頭, after which step 1 says they are stopped. No record is made.
    private func cardProofsStopped() async throws {
        let say = Copy.bundled()
        func until(_ what: String, _ condition: () -> Bool) async throws {
            for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
            XCTAssertTrue(condition(), what)
        }
        func stepOneStopped(_ model: CardProofModel, _ context: String) async throws {
            try await until("\(context): step 1 says card proofs are stopped") { model.screen.texts.contains(say("before.paused")) }
            XCTAssertEqual(model.screen.step, .home, context)
            XCTAssertFalse(model.screen.buttons.map(\.label).contains("取得我的島民證明"), "\(context): no 取得我的島民證明")
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        }
        /// Presses step 5's button, which stops: the request ID of this run stands where the copy has its example.
        func declare(_ model: CardProofModel) async throws {
            let button = try XCTUnwrap(model.screen.buttons.last)
            model.perform(button.action)
            while let work = model.work { await work.value }
            let prefix = say("stops.request_id", ["request_id": ""])
            let ids = model.screen.texts.filter { $0.hasPrefix(prefix) && $0 != prefix }.map { String($0.dropFirst(prefix.count)) }
            for id in ids { values[id] = "3f9c2a7e5b1d4c80" }
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            for id in ids { values[id] = nil }
        }
        func stepFiveStopped(_ model: CardProofModel, at item: String, _ context: String) {
            let texts = model.screen.texts
            XCTAssertEqual(model.screen.step, .confirm, context)
            let halted = texts.firstIndex(of: say("common.halted"))
            XCTAssertEqual(halted.map { texts[$0 - 1] }, item, "\(context): stopped at \(item)")
            XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.paused"), context)
            XCTAssertTrue(texts.contains { $0.hasPrefix(say("stops.request_id", ["request_id": ""])) && $0 != say("stops.request_id", ["request_id": ""]) }, "\(context): the request ID")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["回到開頭"], "\(context): only 回到開頭, not 再試一次")
            XCTAssertNil(model.screen.cancel, context)
        }

        // The app opened while card proofs are stopped; taken again while it was away.
        try await backend.setPaused(true)
        let model = makeModel()
        try await stepOneStopped(model, "opened while card proofs are stopped")
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        XCTAssertFalse(model.screen.texts.contains(say("before.paused")))

        // Stopped after step 1: challenges answers paused. The card signs nothing more. The challenge the reading asks for is
        // turned away, so that step 5 asks for its own (#553).
        asked.turnAway["challenges"] = [CountingBackend.busy]
        try await toAccounts(model)
        try await typeBob(in: model)
        try await backend.setPaused(true)
        let signatures = card.signatures
        try await declare(model)
        stepFiveStopped(model, at: "連線", "challenges paused")
        XCTAssertEqual(card.signatures, signatures, "challenges paused: the card was not asked to sign")
        XCTAssertFalse(model.holdsPIN)
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "challenges paused, 回到開頭")

        // Stopped once the challenge was issued: records answers paused, after the card signed and the proof was computed.
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        try await toAccounts(model)
        try await typeBob(in: model)
        asked.beforeSubmit = { [backend] in try await backend!.setPaused(true) }
        try await declare(model)
        asked.beforeSubmit = nil
        stepFiveStopped(model, at: "送出", "records paused")
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "records paused, 回到開頭")

        // Taken again: the first declaration goes through, with a card that has not been tapped yet.
        try await backend.setPaused(false)
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
    }
}

/// What the app asks of the card as soon as a submission is answered (#880): all of it at once. Until it did, the server
/// sends no other answer, so an app that waits for another answer first never gets to it, however fast or slow this machine is (#911).
@MainActor
private final class Asking {
    /// From the submission's answer to the last request, and from the image's answer to the screen that shows it: of the
    /// shortest card proof, and of the first.
    static let shortestLimitMs = 500.0
    static let firstLimitMs = 1_000.0
    /// How long the answers are held back at most: less than `until` waits, so that what is said first is what the app did not ask for.
    static let heldAtMostSeconds = 8.0

    /// The card's image is asked for too.
    let image: Bool
    /// How many thumbnails had been answered by the submission's answer.
    let thumbnailsBefore: Int
    /// How long after the submission's answer the last of it was asked.
    private(set) var askedMs: Double?
    /// How long after the image was answered the screen showed it; nil when the screen was left before.
    private(set) var shownMs: Double?

    private var left: Set<String>
    private let submitted = ProcessInfo.processInfo.systemUptime
    private var answeredImage: (data: Data, at: TimeInterval)?
    private var held: [(what: String, go: CheckedContinuation<Void, Never>)] = []
    private var over = false

    init(image: Bool, thumbnailsBefore: Int) {
        self.image = image
        self.thumbnailsBefore = thumbnailsBefore
        left = image ? ["card-page", "card-image"] : ["card-page"]
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.heldAtMostSeconds * 1_000_000_000))
            guard let self, !self.over else { return }
            XCTFail("the app did not ask for \(self.left.sorted()) in \(Int(Self.heldAtMostSeconds)) s of the submission's answer; meanwhile it had no answer to \(self.held.map(\.what))")
            self.end()
        }
    }

    /// The app asks for `what`, as it comes in.
    func asked(_ what: String) {
        guard !over, left.remove(what) != nil, left.isEmpty else { return }
        askedMs = (ProcessInfo.processInfo.systemUptime - submitted) * 1_000
        end()
    }

    /// Returns once the answer to `what` may go.
    func hold(_ what: String) async {
        if over { return }
        await withCheckedContinuation { held.append((what, $0)) }
    }

    /// The card's image goes to the app.
    func imageAnswered(_ data: Data) {
        if image, answeredImage == nil { answeredImage = (data, ProcessInfo.processInfo.systemUptime) }
    }

    /// The screen changed: its card is drawn with `data`.
    func shows(_ data: Data?) {
        guard shownMs == nil, let answeredImage, data == answeredImage.data else { return }
        shownMs = (ProcessInfo.processInfo.systemUptime - answeredImage.at) * 1_000
    }

    private func end() {
        over = true
        let waiting = held
        held = []
        for one in waiting { one.go.resume() }
    }
}

/// What a test hears of the app's requests: each as it is asked, and its answer, which waits until it may go.
private struct Recorder {
    let asked: @MainActor (String) -> Void
    let hold: @MainActor (String) async -> Void

    /// The answer of `request`, once it may go: also of a request under way when the answers began to be held back.
    func answer<T>(_ what: String, _ request: () async throws -> T) async throws -> T {
        await asked(what)
        do {
            let answer = try await request()
            await hold(what)
            return answer
        } catch {
            await hold(what)
            throw error
        }
    }
}

/// How long the server takes to answer what 你的島民證明 is made of, on an ordinary network: about what the test site took
/// on 2026-12-03 (#880). `slow`: the requests below take that long.
@MainActor
private enum Answers {
    static var slow = false
    /// How many thumbnails were answered since the test began.
    static var thumbnails = 0

    static func wait(_ milliseconds: UInt64) async throws {
        if slow { try await Task.sleep(nanoseconds: milliseconds * 1_000_000) }
    }
}

/// The server's requests of choosing a face, through to it, each told by its name and, for a face, its code.
private struct RecordingFaces: FaceBackend {
    let backend: HTTPBackend
    let recorder: Recorder

    func faces() async throws -> Data {
        try await recorder.answer("faces") {
            try await Answers.wait(900)
            return try await backend.faces()
        }
    }

    func thumbnail(_ path: String) async throws -> Data {
        let image = try await recorder.answer("thumbnail") {
            try await Answers.wait(230)
            return try await backend.thumbnail(path)
        }
        await MainActor.run { Answers.thumbnails += 1 }
        return image
    }

    func facePreview(shortID: String, face: String) async throws -> Data {
        try await recorder.answer("face-preview \(face)") {
            try await Answers.wait(1_000)
            return try await backend.facePreview(shortID: shortID, face: face)
        }
    }

    func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String? {
        try await recorder.answer("card-face \(face)") {
            // Sent with the permit alone: no scope string, no scoped ID (HTTPBackend.chooseFace).
            if card == nil { await recorder.asked("alone \(face)") }
            return try await backend.chooseFace(card, permit: permit, face: face)
        }
    }
}

/// The server's two requests of a kept island proof, through to it, each told by its name as it is asked.
private struct RecordingPages: CardPageBackend {
    let backend: HTTPBackend
    let recorder: Recorder
    /// Told the card's image as it goes to the app.
    let imageAnswered: @MainActor (Data) -> Void

    func cardPage(shortID: String) async throws -> Data {
        try await recorder.answer("card-page") {
            try await Answers.wait(300)
            return try await backend.cardPage(shortID: shortID)
        }
    }

    func cardImage(shortID: String, ordinal: Int) async throws -> Data {
        let image = try await recorder.answer("card-image") {
            try await Answers.wait(1_000)
            return try await backend.cardImage(shortID: shortID, ordinal: ordinal)
        }
        await imageAnswered(image)
        return image
    }
}
