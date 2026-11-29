import Foundation
import ImageIO
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import XCTest
@testable import IamrealApp

/// The feedback in the app (design/copy/app.md, "意見回饋"; ADR-0041;
/// docs/api/feedback.md): opened from the settings and from 回報問題 of a
/// card proof that stopped, its words app.md's, the screenshots made anew
/// on the phone, and what reaches the back end. The last test sends one to
/// the local Worker of web/test/app-backend.ts and reads back what it kept;
/// without that back end it is skipped.
@MainActor
final class FeedbackTests: XCTestCase {
    typealias Flow = CardProofFlow

    private var copy: Copy!
    private var appCopy: Copy!
    private let device = FeedbackDevice(appVersion: "2026.11.21", appBuild: "1000042", osVersion: "18.1", model: "iPhone15,2")

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
        appCopy = Copy(json: try Repository.data("design/copy/app.json"))
    }

    private func form(requestID: String? = nil, backend: FeedbackBackend = NoFeedbackBackend()) -> FeedbackForm {
        FeedbackForm(FeedbackForm.Dependencies(appCopy: appCopy, copy: copy, device: device, backend: backend), requestID: requestID)
    }

    private func pages(opened: @escaping (URL) -> Void = { _ in }) -> ReminderPages {
        ReminderPages(ReminderPages.Dependencies(
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier()), appCopy: appCopy, serviceName: "",
            site: URL(string: "https://test.iamreal.tw")!, version: "dev", open: opened,
            feedback: { [unowned self] in self.form(requestID: $0) }))
    }

    // Where it opens -----------------------------------------------------------------------

    func testTheSettingsOpenTheFeedbackAndItsBackGoesToThem() {
        let pages = pages()
        pages.openSettings()
        XCTAssertEqual(pages.settings.links.first, SettingsScreen.Link(label: "提供回饋", opens: .feedback))
        pages.open(.feedback)
        XCTAssertEqual(pages.pages, [.settings, .feedback])
        let form = try? XCTUnwrap(pages.feedback)
        XCTAssertEqual(form?.text, "", "no request ID from the settings")
        XCTAssertEqual(form?.fromRequestID, false)
        pages.back()
        XCTAssertEqual(pages.pages, [.settings])
        XCTAssertNil(pages.feedback, "nothing of it is kept once it is left")
    }

    /// A back end whose config with the mark of a start fails as no answer,
    /// and whose config of the card proof answers 500 with a request ID: step
    /// 2 stops at its first item, an error to report.
    private final class FailingBackend: Backend {
        func config(start: Bool) async throws -> Data {
            if start { throw BackendFailure(code: "network", requestID: nil) }
            throw BackendFailure(code: "internal", requestID: "3f9c2a7e5b1d4c80", status: 500)
        }
        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func challenge() async throws -> String { throw BackendFailure(code: "network", requestID: nil) }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func count(_ body: Data) async {}
    }

    func testACardProofThatStoppedWithARequestIDOpensTheFeedbackWithItInTheText() async throws {
        let pages = pages()
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: Flow.Dependencies(
                proofLog: .test, backend: FailingBackend(),
                card: NoCardReader(), clock: Date.init, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: copy, appCopy: appCopy,
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: URL(string: "https://test.invalid")!,
            open: { _ in }, copyText: { _ in }, share: { _ in },
            openFeedback: { [weak pages] in pages?.openFeedback(requestID: $0) }))
        model.perform(.start)
        await model.work?.value
        model.perform(.readCard)
        await model.work?.value
        XCTAssertEqual(model.screen.step, 2)
        let texts = model.screen.texts
        let request = try XCTUnwrap(texts.firstIndex(of: copy("stops.request_id", ["request_id": "3f9c2a7e5b1d4c80"])))
        // 回報問題 right under why it stopped and the request ID, above the button.
        XCTAssertEqual(texts[request + 1], "回報問題")
        let report = Button(label: "回報問題", action: .report("3f9c2a7e5b1d4c80"))
        let halted = model.screen.blocks.compactMap { if case .items(let items) = $0 { return items.first { $0.state == .halted } } else { return nil } }.first
        XCTAssertEqual(halted?.report, report)
        model.perform(report.action)
        XCTAssertEqual(pages.pages, [.feedback])
        let form = try XCTUnwrap(pages.feedback)
        XCTAssertEqual(form.text, "請求編號：3f9c2a7e5b1d4c80\n\n")
        XCTAssertTrue(form.fromRequestID)
        XCTAssertTrue(form.texts.contains(appCopy("feedback.request_note")))
        // Back: the card proof's screen, as it was.
        pages.back()
        XCTAssertEqual(pages.pages, [])
        XCTAssertEqual(model.screen.step, 2)
    }

    func testAStopThatSaysHowToGoOnHasNoReport() {
        let screens = Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw")
        let report = { (stop: Flow.Stop) in screens.report(stop) }
        // Not reported: the tap to make again, the PIN, an account's form or list, paused, too many.
        for stop: Flow.Stop in [
            .card(.noTap), .card(.cancelled), .card(.pinIncorrect), .card(.otherCard), .card(.dropped(.notSent)), .card(.dropped(.sent)),
            .username(platform: "threads"), .blocked(reason: "empty", platform: nil),
            .server(BackendFailure(code: "paused", requestID: "0123456789abcdef", status: 503)),
            .server(BackendFailure(code: "rate_limited", requestID: "0123456789abcdef", status: 429)),
            .server(BackendFailure(code: "busy", requestID: "0123456789abcdef", status: 503)),
        ] {
            XCTAssertEqual(report(stop), [], "\(stop)")
        }
        // Reported: errors, the request ID with it when there is one.
        for (stop, id): (Flow.Stop, String?) in [
            (.card(.channel), nil), (.card(.locked), nil), (.card(.firstGeneration), nil), (.card(.failed(code: "x")), nil),
            (.certificate(problem: "unknown_issuer", date: nil), nil), (.revocation(problem: "crl_stale", days: 4), nil),
            (.core(1), nil), (.challengeNotToday, nil), (.state, nil),
            (.server(BackendFailure(code: "network", requestID: nil)), nil),
            (.server(BackendFailure(code: "root", requestID: "3f9c2a7e5b1d4c80", status: 400)), "3f9c2a7e5b1d4c80"),
        ] {
            XCTAssertEqual(report(stop), [.action(Button(label: "回報問題", action: .report(id)))], "\(stop)")
        }
        // Step 3's: under the sentence; 請輸入 PIN, before any card, has none.
        let channel = screens.pin(name: "王小明", state: .waiting(copy("app_stops.channel")), stop: .card(.channel))
        XCTAssertTrue(channel.texts.contains("回報問題"))
        let noPIN = screens.pin(name: "王小明", state: .waiting(copy("app_pin.need_pin")))
        XCTAssertFalse(noPIN.texts.contains("回報問題"))
        // Step 5's.
        let failed = screens.progress(reached: 3, stop: .server(BackendFailure(code: "root", requestID: "3f9c2a7e5b1d4c80", status: 400)))
        let halted = failed.blocks.compactMap { if case .items(let items) = $0 { return items.first { $0.state == .halted } } else { return nil } }.first
        XCTAssertEqual(halted?.report, Button(label: "回報問題", action: .report("3f9c2a7e5b1d4c80")))
        XCTAssertEqual(Array(failed.texts.drop { $0 != copy("stops.request_id", ["request_id": "3f9c2a7e5b1d4c80"]) }.prefix(2)), [copy("stops.request_id", ["request_id": "3f9c2a7e5b1d4c80"]), "回報問題"])
        // Too many: the same record again, no report.
        let busy = screens.progress(reached: 3, stop: .server(BackendFailure(code: "busy", requestID: "3f9c2a7e5b1d4c80", status: 503)))
        XCTAssertFalse(busy.texts.contains("回報問題"))
    }

    func testARequestIDNotInItsFormIsAsNone() {
        for id in ["", "XYZ", "3F9C", String(repeating: "a", count: 65), "3f9c\n"] {
            let form = form(requestID: id)
            XCTAssertEqual(form.text, "", id)
            XCTAssertFalse(form.fromRequestID, id)
        }
    }

    // Its words ---------------------------------------------------------------------------------

    /// Every sentence on the form is a value of app.json, so a line of app.md's code blocks (Android's AppCopyTest
    /// holds the two to each other), with the example's numbers; in app.md's order.
    func testTheFormSaysWhatAppMDWrites() async throws {
        let form = form(requestID: "3f9c2a7e5b1d4c80")
        form.text += "第 3 步一直轉圈。"
        await form.take([Self.picture(width: 400, height: 300)])
        XCTAssertEqual(form.texts, [
            "返回", "意見回饋",
            "哪裡不好用、哪裡看不懂，或有改進的想法，歡迎告訴我們。",
            "想告訴我們的事", "\(("請求編號：3f9c2a7e5b1d4c80\n\n第 3 步一直轉圈。" as String).unicodeScalars.count) / 4,000",
            "最多 4,000 字。請不要寫下 PIN 或身分證字號。",
            "第一行是過卡出錯時畫面上的請求編號。附上這個編號，我們可能查得到那一次過卡送出的島民編號和帳號；不想附上，送出前刪除這一行即可。",
            "Email（選填）", "需要進一步了解時，我們會寫信給你。不填也可以送出。",
            "截圖（選填）", "選擇截圖",
            "最多三張，PNG 或 JPEG。截圖中可能有真實姓名、PIN 的長度等個資，介意的話，請先自行打上馬賽克。我們處理時，可能把回饋的文字和截圖交給 AI 工具。",
            "送出前，會在你的裝置上拿掉圖片裡的拍攝地點、拍攝裝置等資料，太大的圖片會先縮小。",
            "截圖 1", "移除",
            "送出時會一起帶上：iOS app、app 版本 2026.11.21、build 號碼 1000042、作業系統 iOS 18.1、手機型號 iPhone15,2",
            "回饋不會公開，收到 90 天後自動刪除。我們處理時，可能把回饋，包括你填的 Email 和附上的截圖，交給 AI 工具（Anthropic 的 Claude）；交給 AI 工具的資料不受 90 天的限制。",
            "隱私權說明", "送出",
        ])
        let values = Set(try Self.values(of: "design/copy/app.json"))
        for text in form.texts {
            let example = text
                .replacingOccurrences(of: #"^\d+ / 4,000$"#, with: "{count} / 4,000", options: .regularExpression)
                .replacingOccurrences(of: #"^截圖 \d$"#, with: "截圖 {number}", options: .regularExpression)
                .replacingOccurrences(of: #"^送出時會一起帶上：.*$"#, with: "送出時會一起帶上：{device}", options: .regularExpression)
            XCTAssertTrue(values.contains(example), "not in design/copy/app.json: \(text)")
        }
    }

    func testTheDeviceLineLeavesOutWhatIsNotSent() {
        // By the core's rule (idc_feedback_device), the counts' own.
        let none = FeedbackDevice(appVersion: "dev", appBuild: "1.0", osVersion: "18.1 beta", model: "Alice's iPhone")
        XCTAssertEqual(none.fields, ["client": "ios"])
        XCTAssertEqual(none.written(appCopy: appCopy, joiner: "、"), "iOS app")
        XCTAssertEqual(device.fields, ["client": "ios", "app_version": "2026.11.21", "app_build": "1000042", "os_version": "18.1", "model": "iPhone15,2"])
        XCTAssertEqual(device.written(appCopy: appCopy, joiner: "、"), "iOS app、app 版本 2026.11.21、build 號碼 1000042、作業系統 iOS 18.1、手機型號 iPhone15,2")
        for wrong in ["12345678", "1.0.1", "-1", ""] {
            XCTAssertNil(FeedbackDevice(appVersion: "", appBuild: wrong, osVersion: "", model: "").appBuild, wrong)
        }
    }

    /// The settings write the date and the build number (app.md, "設定");
    /// the development build `dev` alone.
    func testTheSettingsWriteTheVersionWithItsBuildNumber() {
        XCTAssertEqual(SettingsScreen.version(appCopy: appCopy, version: "2026.11.30", build: "1000042", development: false), "2026.11.30（1000042）")
        XCTAssertEqual(SettingsScreen.version(appCopy: appCopy, version: "2026.11.20", build: "2000000", development: true), "dev")
    }

    // The keyboard -----------------------------------------------------------------------

    /// The form as a phone shows it, scrolled, in a window of the app: the
    /// text's return is a new line, the Email's the system's 完成; a drag
    /// down the screen pulls the keyboard down; a tap anywhere but in a field
    /// or by one puts it away and goes on to what it was on; with the keyboard away the
    /// screen scrolls down to 送出. The tap itself is the real-device check's:
    /// a test cannot make the system's touches.
    func testTheKeyboardGoesAwayByADragOrATapAndLeavesTheSendButtonInSight() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let pages = pages()
        pages.openSettings()
        pages.open(.feedback)
        let host = UIHostingController(rootView: FeedbackView(pages: pages, form: try XCTUnwrap(pages.feedback)))
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(nanoseconds: 1_000_000_000)

        func all(_ view: UIView) -> [UIView] { [view] + view.subviews.flatMap(all) }
        let views = all(window)
        let text = try XCTUnwrap(views.compactMap { $0 as? UITextView }.first)
        let email = try XCTUnwrap(views.compactMap { $0 as? UITextField }.first)
        XCTAssertEqual(text.returnKeyType, .default, "the text's return is a new line")
        XCTAssertEqual(email.returnKeyType, .done, "the last field's return puts the keyboard away")
        let screen = try XCTUnwrap(views.compactMap { $0 as? UIScrollView }.first { !($0 is UITextView) && $0.contentSize.height > 844 })
        if #available(iOS 16, *) {
            // SwiftUI's interactively: the keyboard follows the finger, with what is above it.
            XCTAssertTrue([.interactive, .interactiveWithAccessory].contains(screen.keyboardDismissMode), "a drag down pulls the keyboard down, as in Messages")
        }

        // Watching the window, only while the form is in it.
        let tapAway = try XCTUnwrap(views.compactMap { $0 as? TapAwayView }.first)
        XCTAssertTrue(window.gestureRecognizers?.contains(tapAway.tap) == true)
        XCTAssertFalse(tapAway.tap.cancelsTouchesInView, "a tap on a button or the picker still works")
        func away(_ point: CGPoint, on view: UIView? = nil) -> Bool {
            TapAwayView.putsTheKeyboardAway(at: point, on: view ?? host.view, screen: host.view)
        }
        let textBox = text.convert(text.bounds, to: window)
        let emailBox = email.convert(email.bounds, to: window)
        XCTAssertFalse(away(CGPoint(x: textBox.midX, y: textBox.midY), on: text), "in the text")
        XCTAssertFalse(away(CGPoint(x: emailBox.midX, y: emailBox.midY), on: email), "in the Email")
        // The box drawn around a field is larger than the field: a tap by it is one on the field.
        XCTAssertFalse(away(CGPoint(x: emailBox.minX - 10, y: emailBox.minY - 10)))
        XCTAssertFalse(away(CGPoint(x: textBox.maxX + 8, y: textBox.maxY + 8)))
        XCTAssertTrue(away(CGPoint(x: emailBox.midX, y: emailBox.minY - TapAwayView.margin - 4)), "the field's label above it")
        XCTAssertTrue(away(CGPoint(x: 20, y: 10)), "the header")
        // What the system draws over the screen, as the menu of 貼上: not the screen's.
        let over = UIView(frame: window.bounds)
        window.addSubview(over)
        XCTAssertFalse(away(CGPoint(x: 20, y: 10), on: over))
        over.removeFromSuperview()
        if #available(iOS 16, *) {
            XCTAssertEqual(text.keyboardDismissMode, .none, "a drag in the text scrolls it, and leaves the keyboard")
        }

        for field in [text as UIView, email] {
            XCTAssertTrue(field.becomeFirstResponder())
            XCTAssertTrue(field.isFirstResponder)
            tapAway.tapped()
            XCTAssertFalse(field.isFirstResponder, "a tap outside the fields puts the keyboard away")
        }

        // With the keyboard away the screen is the window's whole height again, and scrolls to its end,
        // where 送出 is (app.md, "意見回饋"). SwiftUI's button is not found from here: where it is
        // is the order of the form, and the real-device check's.
        try await Task.sleep(nanoseconds: 500_000_000)
        // A keyboard is over 200 points high; SwiftUI keeps a few of its own.
        XCTAssertLessThan(screen.adjustedContentInset.bottom, 100, "no keyboard over the bottom of the screen")
        let end = screen.contentSize.height - screen.bounds.height
        screen.setContentOffset(CGPoint(x: 0, y: end), animated: false)
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(screen.contentOffset.y + screen.bounds.height, screen.contentSize.height, accuracy: 1)
        XCTAssertEqual(screen.convert(screen.bounds, to: window).maxY, window.bounds.maxY, accuracy: 1, "the screen ends at the window's bottom")

        window.rootViewController = nil
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertFalse(window.gestureRecognizers?.contains(tapAway.tap) == true, "no longer watched once the form is left")
    }

    func testWhatCannotBeSentIsSaidBefore() async {
        let form = form()
        XCTAssertFalse(form.canSend, "no text")
        form.text = "   \n"
        XCTAssertFalse(form.canSend, "white space only")
        form.text = String(repeating: "字", count: 4001)
        XCTAssertFalse(form.canSend)
        XCTAssertEqual(form.sentence, "超過 4,000 字，請刪減後再送出。")
        form.text = String(repeating: "字", count: 4000)
        XCTAssertTrue(form.canSend)
        XCTAssertNil(form.sentence)
        // What was said before the text went over the limit does not come back when it is within it again.
        let offline = self.form(backend: NoFeedbackBackend(failure: BackendFailure(code: "network", requestID: nil)))
        offline.text = "第 3 步一直轉圈。"
        await offline.send()
        XCTAssertEqual(offline.sentence, "送不出去，請檢查網路連線後再試一次。")
        offline.text = String(repeating: "字", count: 4001)
        offline.text = "第 3 步一直轉圈。"
        XCTAssertNil(offline.sentence)
        form.email = "alice"
        await form.send()
        XCTAssertEqual(form.sentence, "Email 的格式不對，請檢查後再送出。")
        XCTAssertFalse(form.received)
        for good in ["alice@example.com", "a@b"] { XCTAssertTrue(Feedback.isEmail(good), good) }
        for bad in ["@b", "a@", "a b@c", "a@b@c", "a@b\u{7}", String(repeating: "a", count: 250) + "@b.cd"] { XCTAssertFalse(Feedback.isEmail(bad), bad) }
    }

    func testTheServersAnswersAreSaid() async {
        let cases: [(BackendFailure, String)] = [
            (BackendFailure(code: "network", requestID: nil), "送不出去，請檢查網路連線後再試一次。"),
            (BackendFailure(code: "too_large", requestID: nil, status: 413), "截圖太大，請換一張。"),
            (BackendFailure(code: "rate_limited", requestID: nil, status: 429), "這個網路送出的請求太多，請過一分鐘再試。"),
            (BackendFailure(code: "full_today", requestID: nil, status: 503), "現在收不下，請明天再試。"),
            (BackendFailure(code: "malformed", requestID: nil, status: 400), "送不出去，請稍後再試。"),
            (BackendFailure(code: "internal", requestID: nil, status: 500), "送不出去，請稍後再試。"),
        ]
        for (failure, sentence) in cases {
            let form = form(backend: NoFeedbackBackend(failure: failure))
            form.text = "第 3 步一直轉圈。"
            await form.send()
            XCTAssertEqual(form.sentence, sentence, failure.code)
            XCTAssertFalse(form.received)
            XCTAssertTrue(form.canSend, "the form stays, to send again")
        }
        let sent = NoFeedbackBackend()
        let form = form(backend: sent)
        form.text = "第 3 步一直轉圈。"
        await form.send()
        XCTAssertTrue(form.received)
        XCTAssertEqual(form.texts, ["返回", "意見回饋", "收到了，謝謝你的回饋。"])
    }

    // The screenshots ---------------------------------------------------------------------------

    func testAtMostThreeScreenshotsAndOnlyPNGOrJPEG() async {
        let form = form()
        await form.take([Self.picture(width: 300, height: 200), Data("GIF89a......".utf8), Self.picture(width: 300, height: 200)])
        XCTAssertEqual(form.shots.count, 2)
        XCTAssertEqual(form.sentence, "只能附 PNG 或 JPEG 的圖片。")
        await form.take([nil])
        XCTAssertEqual(form.sentence, "只能附 PNG 或 JPEG 的圖片。", "one the photo library gave as another type (HEIC)")
        await form.take([Self.picture(width: 300, height: 200), Self.picture(width: 300, height: 200)])
        XCTAssertEqual(form.shots.count, 3)
        XCTAssertEqual(form.sentence, "最多附三張截圖。")
        XCTAssertFalse(form.canPick)
        form.remove(form.shots[0])
        XCTAssertNil(form.sentence)
        XCTAssertTrue(form.canPick)
        XCTAssertEqual(form.texts.filter { $0.hasPrefix("截圖 ") }, ["截圖 1", "截圖 2"], "numbered again")
    }

    func testAPhotoIsMadeAnewWithoutItsEXIFAndNoLargerThanTheLimits() throws {
        let photo = Self.picture(width: 4000, height: 3000, noise: true)
        XCTAssertNotNil(Self.gps(of: photo), "the test's photo has a place")
        XCTAssertGreaterThan(photo.count, Screenshot.mostBytes)
        let made = try XCTUnwrap(Screenshot.makeAnew(photo))
        XCTAssertEqual(made.type, .jpeg)
        try Self.checkMadeAnew(made.bytes, type: "image/jpeg")
    }

    func testAPNGStaysAPNGWithoutItsMetadataAndATurnedPhotoIsTurned() throws {
        let png = Self.picture(width: 1170, height: 2532, type: .png)
        let made = try XCTUnwrap(Screenshot.makeAnew(png))
        XCTAssertEqual(made.type, .png)
        try Self.checkMadeAnew(made.bytes, type: "image/png")
        let size = try XCTUnwrap(Self.size(of: made.bytes))
        XCTAssertEqual(size.height, 2000)
        // EXIF orientation 6: stored 300 × 200, to be seen 200 × 300.
        let turned = try XCTUnwrap(Screenshot.makeAnew(Self.picture(width: 300, height: 200, orientation: 6)))
        XCTAssertEqual(Self.size(of: turned.bytes).map { [$0.width, $0.height] }, [200, 300])
    }

    func testTheBodyHasTheTextTheEmailAndTheDeviceAndNothingElse() throws {
        let (json, type) = Feedback.body(message: "第 3 步一直轉圈。", email: "alice@example.com", device: device, screenshots: [])
        XCTAssertEqual(type, "application/json")
        let object = try XCTUnwrap(try JSONSerialization.jsonObject(with: json) as? [String: String])
        XCTAssertEqual(object, ["message": "第 3 步一直轉圈。", "email": "alice@example.com", "client": "ios", "app_version": "2026.11.21", "app_build": "1000042", "os_version": "18.1", "model": "iPhone15,2"])
        let shot = try XCTUnwrap(Screenshot.makeAnew(Self.picture(width: 300, height: 200)))
        let (form, formType) = Feedback.body(message: "x", email: nil, device: device, screenshots: [shot], boundary: "b0undary")
        XCTAssertEqual(formType, "multipart/form-data; boundary=b0undary")
        let text = String(decoding: form, as: UTF8.self)
        XCTAssertTrue(text.hasPrefix("--b0undary\r\nContent-Disposition: form-data; name=\"feedback\"\r\n\r\n{"))
        XCTAssertTrue(text.contains("Content-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot-1.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n"))
        XCTAssertTrue(text.hasSuffix("\r\n--b0undary--\r\n"))
        XCTAssertFalse(text.contains("email"))
    }

    // To the back end ---------------------------------------------------------------------------

    /// A photo with its place and camera, larger than the limits, from a card proof that stopped with a request
    /// ID, to the local Worker: what it kept has the text with the request ID's line, the device's fields as the
    /// counts send them and no ID, and a screenshot with no EXIF within the limits.
    func testAFeedbackReachesTheBackEndAsShown() async throws {
        let backend = try TestBackend.load()
        let site = HTTPBackend(site: backend.origin, publicFiles: backend.origin)
        let form = FeedbackForm(FeedbackForm.Dependencies(appCopy: appCopy, copy: copy, device: .ofThisPhone(), backend: site), requestID: "3f9c2a7e5b1d4c80")
        let marker = "第 3 步一直轉圈。\(UUID().uuidString)"
        form.text += marker
        form.email = "alice@example.com"
        await form.take([Self.picture(width: 4000, height: 3000, noise: true)])
        XCTAssertEqual(form.shots.count, 1)
        await form.send()
        XCTAssertNil(form.sentence)
        XCTAssertTrue(form.received)

        let (data, response) = try await URLSession.shared.data(from: backend.origin.appendingPathComponent("__app-test/feedback"))
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        let all = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [[String: Any]])
        let kept = try XCTUnwrap(all.first { (($0["feedback"] as? [String: Any])?["message"] as? String)?.hasSuffix(marker) == true })
        let feedback = try XCTUnwrap(kept["feedback"] as? [String: Any])
        XCTAssertEqual(Set(feedback.keys), ["received", "message", "email", "device"])
        XCTAssertEqual(feedback["message"] as? String, "請求編號：3f9c2a7e5b1d4c80\n\n" + marker)
        XCTAssertEqual(feedback["email"] as? String, "alice@example.com")
        let phone = FeedbackDevice.ofThisPhone()
        XCTAssertEqual(feedback["device"] as? [String: String], phone.fields)
        XCTAssertEqual(phone.fields["client"], "ios")
        XCTAssertNotNil(phone.fields["os_version"])
        XCTAssertEqual(phone.fields["app_build"], "2000000", "the development build's build number (the project file's Debug)")
        XCTAssertNotNil(phone.fields["model"], "the simulator's model")
        let raw = String(decoding: try JSONSerialization.data(withJSONObject: feedback), as: UTF8.self)
        XCTAssertNil(raw.range(of: #"[0-9a-f]{32}"#, options: .regularExpression), "no ID of any kind")
        for name in ["device_id", "attempt_id", "request_id", "visit_id"] { XCTAssertFalse(raw.contains(name), name) }
        let shots = try XCTUnwrap(kept["screenshots"] as? [[String: String]])
        XCTAssertEqual(shots.count, 1)
        XCTAssertEqual(shots[0]["type"], "image/jpeg")
        let bytes = try XCTUnwrap(Data(base64Encoded: try XCTUnwrap(shots[0]["base64"])))
        XCTAssertEqual(bytes, form.shots[0].made.bytes, "kept as sent")
        try Self.checkMadeAnew(bytes, type: "image/jpeg")
    }

    // Pictures for the tests --------------------------------------------------------------------

    /// What a screenshot made anew is: of `type`, no EXIF, GPS, TIFF or other
    /// metadata, its long side at most 2,000 pixels, at most 1 MiB.
    static func checkMadeAnew(_ bytes: Data, type: String, file: StaticString = #filePath, line: UInt = #line) throws {
        XCTAssertLessThanOrEqual(bytes.count, Screenshot.mostBytes, file: file, line: line)
        let source = try XCTUnwrap(CGImageSourceCreateWithData(bytes as CFData, nil), file: file, line: line)
        XCTAssertEqual(CGImageSourceGetType(source) as String?, type == "image/png" ? UTType.png.identifier : UTType.jpeg.identifier, file: file, line: line)
        let properties = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any], file: file, line: line)
        for key in [kCGImagePropertyGPSDictionary, kCGImagePropertyExifDictionary, kCGImagePropertyTIFFDictionary, kCGImagePropertyIPTCDictionary] {
            XCTAssertNil(properties[key], "\(key)", file: file, line: line)
        }
        XCTAssertNil(bytes.range(of: Data("Exif".utf8)), "no EXIF segment", file: file, line: line)
        XCTAssertNil(bytes.range(of: Data("eXIf".utf8)), "no eXIf chunk", file: file, line: line)
        XCTAssertNil(bytes.range(of: Data("iamreal-test-camera".utf8)), "nothing of the camera", file: file, line: line)
        let size = try XCTUnwrap(Self.size(of: bytes), file: file, line: line)
        XCTAssertLessThanOrEqual(max(size.width, size.height), Screenshot.longSide, file: file, line: line)
    }

    /// A picture of `width` × `height`, as a camera saves one: with its
    /// place (GPS), the camera's make and model, and `orientation`. `noise`:
    /// pixels of no pattern, which do not compress.
    static func picture(width: Int, height: Int, type: UTType = .jpeg, orientation: Int = 1, noise: Bool = false) -> Data {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        if noise, let pixels = context.data {
            let count = context.bytesPerRow * height
            let bytes = pixels.bindMemory(to: UInt8.self, capacity: count)
            var seed: UInt64 = 0x9E3779B97F4A7C15
            for i in 0..<count {
                seed = seed &* 6364136223846793005 &+ 1442695040888963407
                bytes[i] = i % 4 == 3 ? 255 : UInt8(truncatingIfNeeded: seed >> 56)
            }
        } else {
            context.setFillColor(CGColor(red: 0.75, green: 0.13, blue: 0.31, alpha: 1))
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            context.fill(CGRect(x: width / 4, y: height / 4, width: width / 2, height: height / 2))
        }
        let image = context.makeImage()!
        let out = NSMutableData()
        let destination = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil)!
        let properties: [CFString: Any] = [
            kCGImagePropertyOrientation: orientation,
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 25.0330, kCGImagePropertyGPSLatitudeRef: "N", kCGImagePropertyGPSLongitude: 121.5654, kCGImagePropertyGPSLongitudeRef: "E"],
            kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFMake: "iamreal-test-camera", kCGImagePropertyTIFFModel: "iamreal-test-camera 1", kCGImagePropertyTIFFOrientation: orientation],
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:11:29 12:00:00", kCGImagePropertyExifLensModel: "iamreal-test-camera lens"],
            kCGImageDestinationLossyCompressionQuality: 1.0,
        ]
        CGImageDestinationAddImage(destination, image, properties as CFDictionary)
        CGImageDestinationFinalize(destination)
        return out as Data
    }

    static func gps(of data: Data) -> [CFString: Any]? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return (CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])?[kCGImagePropertyGPSDictionary] as? [CFString: Any]
    }

    static func size(of data: Data) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int
        else { return nil }
        return (width, height)
    }

    /// Every string of a copy file, whatever its group.
    static func values(of path: String) throws -> [String] {
        let groups = try XCTUnwrap(try JSONSerialization.jsonObject(with: Repository.data(path)) as? [String: [String: String]])
        return groups.values.flatMap(\.values)
    }
}

/// A back end for the feedback that sends nothing: it answers 204, or `failure`.
struct NoFeedbackBackend: FeedbackBackend {
    var failure: BackendFailure?
    func feedback(_ body: Data, contentType: String) async throws {
        if let failure { throw failure }
    }
}
