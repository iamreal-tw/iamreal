import Foundation
import Network
import XCTest
@testable import IamrealApp

/// Too many people (ADR-0026; docs/api/card-proof.md, `config` and "Rules
/// for every endpoint"; #420), without a back end: the request of the start
/// carries the mark (`?start`) and a 429 or a 503 `busy` is read as too many;
/// the start turned away keeps step 1, which says so, and no card is tapped;
/// the start answered, nothing else is waited for before the first screen; a
/// `config` without the mark turned away at 重新輸入 PIN 碼 is not a stop, the
/// card proof goes on with the start's; the card's state, the challenge and
/// the submission turned away say stops.too_many, and the same request can be sent again.
/// CardProofTests goes through the same with a card and the Worker.
@MainActor
final class BusyTests: XCTestCase {
    typealias Flow = CardProofFlow

    private var sentences: Copy!
    private var screens: Screens!

    override func setUpWithError() throws {
        sentences = Copy(json: try Repository.data("design/copy/card-proof.json"))
        screens = Screens(copy: sentences, appCopy: Copy(json: try Repository.data("design/copy/app.json")), host: "iamreal.tw")
    }

    private func copy(_ key: String, _ values: [String: String] = [:]) -> String { sentences(key, values) }

    private static let rateLimited = CountingBackend.rateLimited
    private static let busy = CountingBackend.busy

    // The requests ----------------------------------------------------------------------

    /// Answers each connection in turn with the next of `answers`, and keeps the first line of each request.
    private final class Server {
        let listener: NWListener
        private let answers: [String]
        private let lock = NSLock()
        private var lines: [String] = []

        var requests: [String] { lock.withLock { lines } }

        init(_ answers: [String]) throws {
            listener = try NWListener(using: .tcp, on: .any)
            self.answers = answers
        }

        func start() async throws -> URL {
            listener.newConnectionHandler = { [weak self] connection in
                connection.start(queue: .global())
                connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, _, _ in
                    guard let self, let first = String(decoding: data ?? Data(), as: UTF8.self).split(separator: "\r\n").first, first.hasSuffix("HTTP/1.1") else { return connection.cancel() }
                    let answer: String? = self.lock.withLock {
                        self.lines.append(String(first))
                        return self.lines.count <= self.answers.count ? self.answers[self.lines.count - 1] : nil
                    }
                    guard let answer else { return connection.cancel() }
                    connection.send(content: Data(answer.utf8), isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
                }
            }
            let port: UInt16 = try await withCheckedThrowingContinuation { done in
                var resumed = false
                listener.stateUpdateHandler = { [listener] state in
                    guard !resumed else { return }
                    switch state {
                    case .ready:
                        resumed = true
                        done.resume(returning: listener.port!.rawValue)
                    case let .failed(error):
                        resumed = true
                        done.resume(throwing: error)
                    default:
                        break
                    }
                }
                listener.start(queue: .global())
            }
            return URL(string: "http://localhost:\(port)")!
        }

        deinit { listener.cancel() }
    }

    private static func answer(_ status: Int, _ reason: String, _ body: String) -> String {
        "HTTP/1.1 \(status) \(reason)\r\nContent-Type: application/json\r\nRetry-After: 60\r\nX-Request-Id: 0123456789abcdef\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
    }

    func testTheStartCarriesTheMarkAndTooManyIsReadFromTheStatus() async throws {
        let server = try Server([
            Self.answer(503, "Service Unavailable", #"{"error":"busy"}"#),
            Self.answer(429, "Too Many Requests", #"{"error":"rate_limited"}"#),
            Self.answer(503, "Service Unavailable", #"{"error":"unavailable"}"#),
        ])
        let site = try await server.start()
        let backend = HTTPBackend(site: site, publicFiles: site)
        var failures: [BackendFailure] = []
        for start in [true, false, true] {
            do {
                _ = try await backend.config(start: start)
                XCTFail("an answer")
            } catch let failure as BackendFailure {
                failures.append(failure)
            }
        }
        XCTAssertEqual(server.requests, ["GET /api/v1/config?start HTTP/1.1", "GET /api/v1/config HTTP/1.1", "GET /api/v1/config?start HTTP/1.1"])
        XCTAssertEqual(failures.map(\.code), ["busy", "rate_limited", "unavailable"])
        XCTAssertEqual(failures.map(\.tooMany), [true, true, false], "a 503 that is not busy is not too many people")
        XCTAssertEqual(failures.map(\.requestID), ["0123456789abcdef", "0123456789abcdef", "0123456789abcdef"])
    }

    // The start, and the tap --------------------------------------------------------------

    /// `config` with the mark answered or turned away as the test says, and without it as `plain` says; the CRL never comes.
    @MainActor
    private final class BusyBackend: Backend {
        var start: BackendFailure?
        var plain: BackendFailure?
        private(set) var asked: [Bool] = []

        func config(start: Bool) async throws -> Data {
            asked.append(start)
            if let failure = start ? self.start : plain { throw failure }
            return Data(#"{"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}]}"#.utf8)
        }

        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func challenge() async throws -> String { throw BackendFailure(code: "network", requestID: nil) }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func count(_ body: Data) async {}
    }

    /// A card that is never there, and counts the taps that looked for it.
    private final class CountedNoCard: Card {
        private(set) var taps = 0

        func tap<T>(_ body: (CardConnection) async throws -> T) async throws -> T {
            taps += 1
            throw CardFailure.noTap
        }
    }

    private func model(_ backend: Backend, _ card: Card) -> CardProofModel {
        let site = URL(string: "https://test.invalid")!
        return CardProofModel(CardProofModel.Dependencies(
            flow: Flow.Dependencies(
                proofLog: .test, backend: backend,
                card: card, clock: Date.init, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: Copy.bundled(), appCopy: Copy.bundled("app"),
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: site,
            open: { _ in }, copyText: { _ in }, share: { _ in }))
    }

    private func perform(_ action: Action, on model: CardProofModel) async {
        model.perform(action)
        while let work = model.work { await work.value }
    }

    private func why(_ screen: Screen) -> [String] {
        screen.blocks.compactMap { if case .items(let items) = $0 { return items.first { $0.state == .halted }?.why } else { return nil } }.first ?? []
    }

    func testTheStartTurnedAwayStaysAtStepOneAndNoCardIsTapped() async throws {
        for failure in [Self.busy, Self.rateLimited] {
            let backend = BusyBackend()
            backend.start = failure
            let card = CountedNoCard()
            let model = model(backend, card)
            await perform(.start(.get), on: model)
            XCTAssertEqual(model.screen.step, .home, failure.code)
            XCTAssertEqual(model.screen.blocks.last, .message(copy("before.busy")), "\(failure.code): right above 取得我的島民證明, which stays")
            XCTAssertEqual(model.screen.buttons.map(\.label), [Copy.bundled("app")("home.get")], failure.code)
            // Nothing on the screen reads a card: 取得我的島民證明 is its one button.
            XCTAssertEqual(model.screen.buttons.map(\.action), [.start(.get)], failure.code)
            XCTAssertEqual(card.taps, 0, "\(failure.code): no card tapped")
            XCTAssertEqual(backend.asked, [true], failure.code)
            // Pressed again once the server lets it: on to the first screen, the sentence gone.
            backend.start = nil
            await perform(.start(.get), on: model)
            XCTAssertEqual(model.screen.step, .card, failure.code)
        }
    }

    /// 停用 @alice 的島民證明 of the settings, opened while the server has not answered the start yet: what was pressed last is done.
    func testTheStartIsForWhatWasPressedLast() async throws {
        let model = model(BusyBackend(), CountedNoCard())
        model.perform(.start(.get))
        model.perform(.start(.withdraw))
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 2))
    }

    /// To 用自然人憑證簽署, which is the first screen here, with a PIN a card takes in its field.
    private func toSign(_ model: CardProofModel) async {
        await perform(.start(.withdraw), on: model)
        XCTAssertEqual(model.screen.step, .pin)
        model.pinText = "123456"
    }

    /// The reminder's notification pressed while a card proof waits for the server, and once it is on its way: it goes on, as what
    /// it was for.
    func testTheReminderDoesNotTakeTheRouteFromACardProof() async throws {
        let card = CountedNoCard()
        let backend = ChallengedBackend()
        let model = model(backend, card)
        model.perform(.start(.withdraw))
        model.openedFromReminder()
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .pin)
        model.openedFromReminder()
        model.pinText = "123456"
        model.perform(.toRead)
        model.openedFromReminder()
        while let work = model.work { await work.value }
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 2))
    }

    /// As BusyBackend, with challenges dated today: the tap comes.
    @MainActor
    private final class ChallengedBackend: Backend {
        let busy = BusyBackend()
        var turnAway: BackendFailure?
        private(set) var challenges = 0
        /// Done before a challenge is answered.
        var hold: (@MainActor () async -> Void)?

        func config(start: Bool) async throws -> Data { try await busy.config(start: start) }
        func crlIndex() async throws -> Data { try await busy.crlIndex() }
        func crl(sha256: String) async throws -> Data { try await busy.crl(sha256: sha256) }
        func cardState(_ body: Data) async throws -> Data { try await busy.cardState(body) }
        func challenge() async throws -> String {
            challenges += 1
            await hold?()
            if let turnAway { throw turnAway }
            return "\(Flow.dateInTaiwan(Date())).\(String(repeating: "0", count: 26))"
        }
        func submit(_ body: Data) async throws -> Data { try await busy.submit(body) }
        func count(_ body: Data) async {}

        /// The start asks for its challenge on the side, maybe after the first screen is up: what a test counts after this is
        /// the tap's.
        func startAsked() async throws {
            for _ in 0..<500 where challenges == 0 { try await Task.sleep(nanoseconds: 10_000_000) }
            XCTAssertEqual(challenges, 1, "the start's challenge")
        }
    }

    /// The first screen comes up on the start's answer alone: no other config is asked for, and the challenge is still on its way;
    /// the tap waits for that one, and asks for no other.
    func testTheFirstScreenWaitsForTheStartAlone() async throws {
        let backend = ChallengedBackend()
        var answered = false
        backend.hold = { while !answered { try? await Task.sleep(nanoseconds: 5_000_000) } }
        let card = CountedNoCard()
        let model = model(backend, card)
        await toSign(model)
        XCTAssertEqual(backend.busy.asked, [true])
        try await backend.startAsked()
        model.perform(.toRead)
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(backend.challenges, 1)
        XCTAssertEqual(card.taps, 0, "no panel before the challenge is in hand")
        answered = true
        while let work = model.work { await work.value }
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(backend.challenges, 1)
    }

    /// 重新輸入 PIN 碼: a card proof that did not begin at the home screen.
    func testTheConfigAskedWithoutTheMarkTurnedAwayGoesOnWithTheStarts() async throws {
        let backend = ChallengedBackend()
        let card = CountedNoCard()
        let model = model(backend, card)
        await toSign(model)
        backend.busy.plain = Self.rateLimited
        await perform(.pinAgain, on: model)
        XCTAssertEqual(model.screen.step, .pin)
        model.pinText = "123456"
        await perform(.toRead, on: model)
        // On to the card, which never comes here: not a stop of the server.
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(why(model.screen), [copy("app_stops.no_tap", ["spot": copy("app_read.spot_iphone")]), copy("app_stops.no_tap_expired"), copy("app_stops.no_tap_no_nfc")])
        XCTAssertEqual(backend.busy.asked.first, true)
        XCTAssertTrue(backend.busy.asked.dropFirst().contains(false), "config was asked again without the mark")
    }

    /// The start got no answer, so there is nothing to fall back on: the next config turned away is too many people too, said on the
    /// home screen before a PIN is asked for.
    func testWithNoStartsToGoOnWithTheNextConfigTurnedAwayStaysOnTheHomeScreen() async throws {
        let backend = BusyBackend()
        backend.start = BackendFailure(code: "network", requestID: nil)
        backend.plain = Self.busy
        let model = model(backend, CountedNoCard())
        await perform(.start(.get), on: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.blocks.last, .message(copy("before.busy")))
        XCTAssertEqual(model.screen.buttons.map(\.action), [.start(.get)])
    }

    /// What else stops the start is said on top of the home screen, with the request ID on the next line, until the next one
    /// starts; no first screen, no PIN.
    func testAServerThatCannotBeReadKeepsTheHomeScreenAndSaysWhy() async throws {
        let backend = BusyBackend()
        let model = model(backend, CountedNoCard())
        // The start has no answer, so it is asked for again.
        backend.start = BackendFailure(code: "network", requestID: nil)
        for (failure, lines) in [
            (BackendFailure(code: "network", requestID: nil), [copy("stops.server_unreadable", ["code": "network"])]),
            (BackendFailure(code: "internal", requestID: "0123456789abcdef", status: 500), [copy("stops.server_unreadable", ["code": "internal"]), copy("stops.request_id", ["request_id": "0123456789abcdef"])]),
        ] {
            backend.plain = failure
            let page = model.screen.page
            await perform(.start(.get), on: model)
            XCTAssertEqual(model.screen.step, .home, failure.code)
            XCTAssertEqual(model.screen.warnings, [Notice(text: lines.joined(separator: "\n"), button: nil, stop: true)], failure.code)
            XCTAssertNotEqual(model.screen.page, page, "\(failure.code): drawn from its top, where the note is")
            XCTAssertEqual(model.screen.buttons.map(\.action), [.start(.get)], failure.code)
        }
        backend.plain = nil
        await perform(.start(.get), on: model)
        XCTAssertEqual(model.screen.step, .card)
        await perform(.restart, on: model)
        XCTAssertEqual(model.screen.warnings, [])
    }

    /// The challenge turned away before the tap: no list and no panel, the sentence and the request ID, the PIN kept, the same
    /// button again.
    func testTheChallengeTurnedAwayLeavesThePINAndTheButton() async throws {
        let backend = ChallengedBackend()
        backend.turnAway = Self.rateLimited
        let card = CountedNoCard()
        let model = model(backend, card)
        await toSign(model)
        try await backend.startAsked()
        await perform(.toRead, on: model)
        XCTAssertEqual(backend.challenges, 2, "the start's, turned away, and the tap's")
        XCTAssertEqual(card.taps, 0)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.holdsPIN)
        backend.turnAway = nil
        await perform(.readCard, on: model)
        XCTAssertEqual(card.taps, 1)
    }

    // Steps 3 and 5 -------------------------------------------------------------------------

    func testTheCardsStateTurnedAwayIsAskedAgain() {
        let screen = screens.read(.retry(.server(Self.busy)))
        XCTAssertEqual(why(screen), [copy("stops.too_many"), copy("stops.request_id", ["request_id": "0123456789abcdef"])])
        guard case .items(let items)? = screen.blocks.last else { return XCTFail("no list: \(screen.blocks)") }
        XCTAssertEqual(items.map(\.state), [.done, .done, .done, .halted])
        XCTAssertEqual(screen.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("progress.retry"), action: .retryCardState)])
    }

    func testTheChallengeOrTheRecordTurnedAwayIsAskedOrSentAgain() {
        for failure in [Self.rateLimited, Self.busy] {
            let said = [copy("stops.too_many"), copy("stops.request_id", ["request_id": "0123456789abcdef"])]
            // The challenge, before the tap: 再試一次, with the PIN typed before, and nothing of the list.
            let challenge = screens.read(.turnedAway(.server(failure)))
            XCTAssertEqual(why(challenge), [], failure.code)
            XCTAssertEqual(challenge.blocks.compactMap { if case .message(let text) = $0 { return text } else { return nil } }, said, failure.code)
            XCTAssertEqual(challenge.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("progress.retry"), action: .readCard)], failure.code)
            // The record: the last item; the same record again, not the sentence of a submission that failed.
            let record = screens.progress(reached: 1, stop: .server(failure), submitFailed: true)
            XCTAssertEqual(why(record), said, failure.code)
            XCTAssertEqual(record.buttons, [Button(label: copy("progress.retry"), action: .submitAgain)], failure.code)
            XCTAssertEqual(record.cancel?.label, copy("common.cancel"), failure.code)
        }
    }
}
