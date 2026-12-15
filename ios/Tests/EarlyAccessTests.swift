import Foundation
import XCTest
@testable import IamrealApp

/// The early-access code (#1759): while `config` says `early_access`, the
/// card proof's first screen asks for the code before anything touches the
/// card; the challenge asked with it says whether the server takes it; a
/// refused code brings the cardholder back to that screen; the code stays in
/// memory, and is asked for no more while the app runs. With `early_access`
/// false there is no such screen, and no code is sent or held. Against a fake back end that, as
/// the Worker does, refuses a challenge without a listed code with 403
/// `early_access`, reading the code from the same EarlyAccess that
/// HTTPBackend would put in the header.
@MainActor
final class EarlyAccessTests: XCTestCase {
    private var sentences: Copy!

    override func setUpWithError() throws {
        sentences = Copy(json: try Repository.data("design/copy/card-proof.json"))
    }

    @MainActor
    private final class CodeBackend: Backend {
        let earlyAccess: EarlyAccess
        var on = true
        var codes: Set<String> = ["alice-early"]
        /// Taken in turn by the challenges asked for, before the code is looked at: nil, the code decides.
        var failures: [BackendFailure?] = []
        private(set) var starts = 0
        /// The code each challenge was asked with, in order.
        private(set) var asked: [String?] = []

        init(_ earlyAccess: EarlyAccess) { self.earlyAccess = earlyAccess }

        func config(start: Bool) async throws -> Data {
            if start { starts += 1 }
            return Data(#"{"paused":false,"early_access":\#(on),"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}]}"#.utf8)
        }

        func challenge() async throws -> String {
            asked.append(earlyAccess.code)
            if !failures.isEmpty, let failure = failures.removeFirst() { throw failure }
            if on, !codes.contains(earlyAccess.code ?? "") {
                throw BackendFailure(code: "early_access", requestID: "0123456789abcdef", status: 403)
            }
            return "2026-11-16.AAAA"
        }

        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func count(_ body: Data) async {}
    }

    private func setUp(held: String? = nil) -> (CardProofModel, CodeBackend, EarlyAccess) {
        let earlyAccess = EarlyAccess()
        if let held { earlyAccess.use(held) }
        let backend = CodeBackend(earlyAccess)
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: CardProofFlow.Dependencies(
                proofLog: .test, backend: backend,
                card: NoCardReader(), clock: Date.init, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: Copy.bundled(), appCopy: Copy.bundled("app"),
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: URL(string: "https://test.invalid")!,
            open: { _ in }, copyText: { _ in }, share: { _ in },
            earlyAccess: earlyAccess))
        return (model, backend, earlyAccess)
    }

    private func start(_ model: CardProofModel, _ intent: Intent = .get) async {
        model.perform(.start(intent))
        await model.work?.value
    }

    private func enter(_ model: CardProofModel, _ code: String) async {
        model.typeCode(code)
        model.perform(.enterCode)
        await model.work?.value
    }

    private var refused: String { sentences("early_access.refused") }

    func testOffThereIsNoCodeScreenAndNoCodeIsSent() async {
        let (model, backend, _) = setUp()
        backend.on = false
        await start(model)
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, [nil])
    }

    func testOnTheCodeComesFirstThenTheCardProofGoesOnAndTheCodeIsHeld() async {
        let (model, backend, code) = setUp()
        await start(model)
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertNil(model.screen.place, "not one of the card proof's steps")
        XCTAssertEqual(model.screen.texts, [
            sentences("early_access.title"), sentences("early_access.lead"), sentences("early_access.label"),
            sentences("early_access.next"), sentences("common.cancel"),
        ])
        XCTAssertEqual(backend.asked, [], "no challenge without a code")
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [false], "nothing typed")
        model.typeCode("   ")
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [false], "only spaces")
        // The spaces around it are not the code's.
        await enter(model, " alice-early\n")
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, ["alice-early"])
        XCTAssertEqual(code.code, "alice-early")
        XCTAssertEqual(backend.starts, 1, "the start is asked for once, not again after the code")
        // The next card proof, the app still open: not asked again.
        model.perform(.restart)
        await start(model)
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, ["alice-early", "alice-early"])
    }

    func testARefusedCodeBringsTheCodeScreenBackSayingSoAndIsForgotten() async {
        let (model, backend, code) = setUp()
        await start(model)
        await enter(model, "Alice-Early")
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertTrue(model.screen.blocks.contains(.message(refused)))
        XCTAssertEqual(model.screen.blocks.last, .codeField(label: sentences("early_access.label"), text: ""))
        XCTAssertNil(code.code)
        // Typed again, right: on to the card.
        await enter(model, "alice-early")
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, ["Alice-Early", "alice-early"])
    }

    func testAHeldCodeNoLongerTakenIsForgottenAndAskedFor() async {
        let (model, backend, code) = setUp(held: "alice-early")
        backend.codes = ["alice-later"]
        await start(model)
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertTrue(model.screen.blocks.contains(.message(refused)))
        XCTAssertNil(code.code)
        await enter(model, "alice-later")
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(code.code, "alice-later")
    }

    func testTurnedOffAHeldCodeIsForgottenAndNotSent() async {
        let (model, backend, code) = setUp(held: "alice-early")
        backend.on = false
        await start(model)
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, [nil])
        XCTAssertNil(code.code)
    }

    func testCancelOnTheCodeScreenGoesHome() async {
        let (model, _, _) = setUp()
        await start(model)
        XCTAssertEqual(model.screen.cancel?.action, .restart)
        model.perform(.restart)
        XCTAssertEqual(model.screen.step, .home)
    }

    /// The first challenge had no answer, so whether the code is taken is not known; the one asked as the card is tapped
    /// is refused (the maintainer changed the codes meanwhile): the PIN is dropped, and the code's screen says so.
    func testRefusedOnTheWayTheCodeScreenComesBackAndThePINIsGone() async {
        let (model, backend, _) = setUp()
        backend.failures = [BackendFailure(code: "network", requestID: nil)]
        await start(model, .withdraw)
        await enter(model, "alice-early")
        XCTAssertEqual(model.screen.step, .pin)
        backend.codes = []
        model.pinText = "123456"
        model.perform(.toRead)
        await model.work?.value
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertTrue(model.screen.blocks.contains(.message(refused)))
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.pinText, "")
        // The code typed again, the card proof starts again for what it was for.
        backend.codes = ["alice-later"]
        await enter(model, "alice-later")
        XCTAssertEqual(model.screen.step, .pin)
    }

    func testTheCodeIsTidiedAndOnlyVisibleASCIIIsSent() async {
        XCTAssertEqual(EarlyAccess.tidy("　ａｌｉｃｅ－ｅａｒｌｙ "), "alice-early", "full width made half width, then trimmed")
        XCTAssertEqual(EarlyAccess.tidy("Alice-Early"), "Alice-Early", "capitals as they are")
        let (model, backend, code) = setUp()
        await start(model)
        await enter(model, "邀請碼")
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertTrue(model.screen.blocks.contains(.message(refused)))
        XCTAssertEqual(backend.asked, [], "not sent")
        XCTAssertNil(code.code)
        await enter(model, "ａｌｉｃｅ－ｅａｒｌｙ")
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(backend.asked, ["alice-early"])
    }

    /// The server began to ask for a code after this card proof started, which sent none: the code's screen, without
    /// saying a code was refused.
    func testRefusedWithoutACodeTheCodeScreenSaysNothingOfARefusal() async {
        let (model, backend, _) = setUp()
        backend.on = false
        // No challenge as the first screen comes up: the one asked for at the tap is the one refused.
        backend.failures = [BackendFailure(code: "network", requestID: nil)]
        await start(model, .withdraw)
        XCTAssertEqual(model.screen.step, .pin)
        backend.on = true
        model.pinText = "123456"
        model.perform(.toRead)
        await model.work?.value
        XCTAssertEqual(model.screen.step, .earlyAccess)
        XCTAssertFalse(model.screen.blocks.contains(.message(refused)))
        XCTAssertFalse(model.holdsPIN)
        // The config kept said no code; the one asked for again says one is: the code typed is sent.
        await enter(model, "alice-early")
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(backend.asked.last, "alice-early")
    }

    /// Against the Worker of web/test/app-backend.ts: the header HTTPBackend sends is the one the Worker reads, and the
    /// config says when it asks for a code. Skipped without that Worker.
    func testTheWorkerTakesTheCodeInTheHeader() async throws {
        let worker = try TestBackend.load()
        try await worker.setEarlyAccess(["alice-early"])
        addTeardownBlock { try await worker.setEarlyAccess([]) }
        let code = EarlyAccess()
        let backend = HTTPBackend(site: worker.origin, publicFiles: worker.origin, earlyAccess: code)
        let on = try await backend.config()
        XCTAssertTrue(EarlyAccess.asked(on))
        for typed in [nil, "Alice-Early"] {
            if let typed { code.use(typed) }
            do {
                _ = try await backend.challenge()
                XCTFail("a challenge with \(typed ?? "no code")")
            } catch let failure as BackendFailure {
                XCTAssertEqual(failure.code, "early_access")
                XCTAssertEqual(failure.status, 403)
            }
        }
        code.use("alice-early")
        _ = try await backend.challenge()
        try await worker.setEarlyAccess([])
        let off = try await backend.config()
        XCTAssertFalse(EarlyAccess.asked(off))
    }
}
