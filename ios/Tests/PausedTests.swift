import Foundation
import XCTest
@testable import IamrealApp

/// The maintainer stopped taking card proofs (docs/api/card-proof.md,
/// `paused`; #394): step 1 says so in place of common.next; a `config` that
/// says so on the way stops the start before a PIN is asked for; `challenges`
/// and `records` answered `paused` stop with stops.paused and only a new
/// card proof. Against a fake back end: its `config` says `paused` or not,
/// and its `challenges` and `records` answer `paused`, as the Worker does
/// while card proofs are stopped.
@MainActor
final class PausedTests: XCTestCase {
    typealias Flow = CardProofFlow

    private var sentences: Copy!
    private var screens: Screens!

    override func setUpWithError() throws {
        sentences = Copy(json: try Repository.data("design/copy/card-proof.json"))
        screens = Screens(copy: sentences, appCopy: Copy(json: try Repository.data("design/copy/app.json")), host: "iamreal.tw")
    }

    /// The back end: `config` as `paused` says, counted; `challenges` and `records` answer `paused`.
    @MainActor
    private final class PausedBackend: Backend {
        var paused: Bool
        var reason: String? = "maintenance"
        /// The start's config (`?start`) has no answer.
        var startFails = false
        private(set) var configs = 0

        init(paused: Bool) { self.paused = paused }

        func config(start: Bool) async throws -> Data {
            configs += 1
            if start, startFails { throw BackendFailure(code: "network", requestID: nil) }
            let reasonField = reason.map { #""pause_reason":"\#($0)","# } ?? ""
            return Data(#"{"paused":\#(paused),\#(reasonField)"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}]}"#.utf8)
        }

        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func challenge() async throws -> String { throw BackendFailure(code: "paused", requestID: "0123456789abcdef") }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "paused", requestID: "0123456789abcdef") }
        func count(_ body: Data) async {}
    }

    private func model(_ backend: Backend) -> CardProofModel {
        let site = URL(string: "https://test.invalid")!
        return CardProofModel(CardProofModel.Dependencies(
            flow: Flow.Dependencies(
                proofLog: .test, backend: backend,
                card: NoCardReader(), clock: Date.init, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: Copy.bundled(), appCopy: Copy.bundled("app"),
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: site,
            open: { _ in }, copyText: { _ in }, share: { _ in }))
    }

    /// Waits for what the model does without a button: the config it asked for when the app opened.
    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<300 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(condition(), what)
    }

    private func says(_ screen: Screen, _ sentence: String) -> Bool { screen.blocks.contains(.message(sentence)) }

    private func why(_ screen: Screen) -> [String] {
        screen.blocks.compactMap { if case .items(let items) = $0 { return items.first { $0.state == .halted }?.why } else { return nil } }.first ?? []
    }

    func testConfigsPausedRead() {
        func config(_ paused: String?) -> Data {
            Data(("{" + (paused.map { #""paused":\#($0),"# } ?? "") + #""crl_max_age_days":3,"platforms":[]}"#).utf8)
        }
        XCTAssertEqual(Flow.paused(config("true")), true)
        XCTAssertEqual(Flow.paused(config("false")), false)
        XCTAssertEqual(Flow.paused(config(nil)), false)
        // There and neither true nor false (spec/device-checks.md).
        for other in ["1", "0", #""true""#, "null"] { XCTAssertNil(Flow.paused(config(other)), other) }
    }

    func testStepOneSaysSoInPlaceOfNext() async throws {
        let backend = PausedBackend(paused: true)
        let model = model(backend)
        XCTAssertEqual(model.screen.buttons.map(\.action), [.start(.get)], "before the config answers")
        model.open()
        try await until("step 1 says card proofs are stopped") { says(model.screen, copy("before.paused")) }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.buttons, [], "no common.next")
        // Resumed, and the app comes back to the front: asked again, and common.next is back.
        backend.paused = false
        model.cameBack()
        try await until("common.next again") { model.screen.buttons.map(\.action) == [.start(.get)] }
        XCTAssertFalse(says(model.screen, copy("before.paused")))
        XCTAssertEqual(backend.configs, 2)
    }

    func testStepOneShowsTheReasonFromConfig() async throws {
        let markdown = String(decoding: try Repository.data("design/copy/card-proof/1-before.md"), as: UTF8.self)
        let section = markdown.components(separatedBy: "### 停止收過卡時")[1].components(separatedBy: "### 人太多的時候")[0]
        let blocks = section.components(separatedBy: "```")
        let expected = [1, 3, 5].map { blocks[$0].trimmingCharacters(in: .whitespacesAndNewlines) }
        for (reason, sentence) in zip(["maintenance", "proof_untrusted", "future", nil], expected + [expected[2]]) {
            let backend = PausedBackend(paused: true)
            backend.reason = reason
            let model = model(backend)
            model.open()
            try await until("step 1 shows the config's pause reason") { says(model.screen, sentence) }
            XCTAssertEqual(model.screen.buttons, [])
            if reason != "maintenance" { XCTAssertFalse(says(model.screen, expected[0])) }
        }
    }

    func testStoppedAfterTheAppOpenedStepOneSaysSoWhenItOpensAgain() async throws {
        let backend = PausedBackend(paused: false)
        let model = model(backend)
        model.open()
        try await until("the config answered") { backend.configs == 1 }
        XCTAssertEqual(model.screen.buttons.map(\.action), [.start(.get)])
        // The maintainer stops card proofs; the cardholder presses 取得我的島民證明, whose config (with the mark of a start) says so.
        backend.paused = true
        backend.reason = "proof_untrusted"
        model.perform(.start(.get))
        await model.work?.value
        try await until("step 1 shows the proof incident") { says(model.screen, copy("before.paused_proof_untrusted")) }
        XCTAssertEqual(model.screen.buttons, [])
        XCTAssertEqual(backend.configs, 2)
    }

    func testConfigSaysSoOnTheWayTheStartStops() async throws {
        let backend = PausedBackend(paused: true)
        // The start's config had no answer: the one asked for without the mark says so.
        backend.startFails = true
        let model = model(backend)
        // Step 1 did not hear it yet (the config had not answered): the start stops there.
        model.perform(.start(.get))
        await model.work?.value
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(says(model.screen, copy("before.paused")))
        XCTAssertEqual(model.screen.buttons, [])
        XCTAssertEqual(model.screen.warnings, [], "said once, in place of the button")
        // Once resumed, and the app in front again, a card proof starts.
        backend.paused = false
        model.cameBack()
        try await until("common.next again") { model.screen.buttons.map(\.action) == [.start(.get)] }
        model.perform(.start(.get))
        await model.work?.value
        XCTAssertEqual(model.screen.step, .card)
    }

    /// Stopped since the start: the challenge of the tap says so, and the PIN is gone. 回到開頭 only.
    func testChallengesAnsweredPausedEndsTheCardProofBeforeTheTap() async throws {
        let model = model(PausedBackend(paused: false))
        model.perform(.start(.withdraw))
        await model.work?.value
        XCTAssertEqual(model.screen.step, .pin)
        model.pinText = "123456"
        model.perform(.toRead)
        await model.work?.value
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(why(model.screen), [copy("stops.paused"), copy("stops.request_id", ["request_id": "0123456789abcdef"])], "not app_stops.no_tap: no panel")
        XCTAssertEqual(model.screen.buttons, [Button(label: copy("accounts.restart"), action: .restart)])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.pinText, "")
    }

    /// 重新輸入 PIN 碼 while card proofs are stopped: said on the same screen, with 回到開頭 in place of the button.
    func testAnotherCardProofThatCannotBeginSaysSoWhereItsButtonIs() {
        let stop = Flow.Stop.server(BackendFailure(code: "paused", requestID: nil))
        for screen in [screens.read(.over(stop, reached: nil)), screens.progressOver(stop)] {
            XCTAssertTrue(says(screen, copy("stops.paused")))
            XCTAssertEqual(screen.buttons, [Button(label: copy("accounts.restart"), action: .restart)])
        }
        let other = Flow.Stop.server(BackendFailure(code: "network", requestID: nil))
        for screen in [screens.read(.over(other, reached: nil)), screens.progressOver(other)] {
            XCTAssertTrue(says(screen, copy("stops.server_unreadable", ["code": "network"])))
            XCTAssertEqual(screen.buttons, [Button(label: copy("app_read.pin_again"), action: .pinAgain)])
        }
    }

    func testChallengesOrRecordsAnsweredPausedOnlyANewCardProof() {
        let stop = Flow.Stop.server(BackendFailure(code: "paused", requestID: "0123456789abcdef"))
        // challenges: before the tap; records: under 送出. Only 回到開頭: not progress.retry, it would be paused again.
        let said = [copy("stops.paused"), copy("stops.request_id", ["request_id": "0123456789abcdef"])]
        let start = [Button(label: copy("accounts.restart"), action: .restart)]
        for screen in [screens.read(.over(stop, reached: 0)), screens.progress(reached: 1, stop: stop, submitFailed: false)] {
            XCTAssertEqual(why(screen), said)
            XCTAssertEqual(screen.buttons, start)
        }
    }

    private func copy(_ key: String, _ values: [String: String] = [:]) -> String { sentences(key, values) }
}
