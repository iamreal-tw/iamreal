import CoreNFC
import XCTest
@testable import IamrealApp

/// How the system's panel is closed at the end of a tap (App/NFCCard.swift),
/// with a panel that records what it is told in the place of the system's:
/// a tap that was done closes it with the sentence that the card can be
/// taken away; every tap that stopped closes it as a failure, with the one
/// sentence of design/copy/card-proof.md, so that the system does not show
/// the tick of a tap that was done (issue #367).
final class NFCCardTests: XCTestCase {
    private let message = Data("iamreal-test:public:0".utf8)
    private var copy: Copy!
    /// The one sentence of a tap that stopped.
    private var failed: String { copy("app_panel.failed") }

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
    }

    /// A panel that records what it is told, over a simulated card. The tap tells it from its own task, and the test reads it meanwhile.
    private final class Panel: CardPanel {
        enum Told: Equatable { case wait(String), say(String), finish(String), fail(String) }

        let card: SimulatedGpkiCard?
        var cancelled = false
        /// Waits for a card until the panel is closed.
        var waits = false
        /// The command under way when the app closes it gets no answer, as Core NFC's when its session is ended.
        var endsWhenClosed = false
        private let lock = NSLock()
        private var said: [Told] = []
        var told: [Told] { lock.withLock { said } }
        private func tell(_ what: Told) { lock.withLock { said.append(what) } }

        /// `card`: nil for a panel that closes without a card.
        init(card: SimulatedGpkiCard?) {
            self.card = card
        }

        func waitForCard(_ message: String) async throws -> APDUTransport {
            tell(.wait(message))
            while waits, !told.contains(where: { if case .fail = $0 { return true } else { return false } }) { try? await Task.sleep(nanoseconds: 10_000_000) }
            guard let card else { throw CardFailure.noTap }
            return Commands(panel: self, card: card)
        }

        private struct Commands: APDUTransport {
            let panel: Panel
            let card: SimulatedGpkiCard

            func send(_ apdu: [UInt8]) async throws -> (data: [UInt8], sw: UInt16) {
                let answer = try await card.send(apdu)
                if panel.endsWhenClosed, panel.closed { throw NFCReaderError(.readerTransceiveErrorSessionInvalidated) }
                return answer
            }
        }

        var closed: Bool { told.contains { if case .fail = $0 { return true } else { return false } } }

        func say(_ message: String) { tell(.say(message)) }
        func finish(_ message: String) { tell(.finish(message)) }
        func fail(_ message: String) { tell(.fail(message)) }
    }

    /// The card over NFC, with `panel` in the place of the system's.
    private func card(over panel: Panel, available: Bool = true) -> NFCCard {
        NFCCard(copy: copy, available: { available }, open: { panel })
    }

    /// The tap ends without what it was for: why.
    private func stopped(_ tap: () async throws -> Void, file: StaticString = #filePath, line: UInt = #line) async -> CardFailure? {
        do {
            try await tap()
            XCTFail("the tap was done", file: file, line: line)
            return nil
        } catch {
            return error as? CardFailure
        }
    }

    /// The sentence the ticket fixed, in the document's table of the system's panel.
    func testTheSentenceIsTheDocuments() throws {
        XCTAssertEqual(failed, "沒有完成，請看 app 畫面上的說明。")
        let document = try Repository.text("design/copy/card-proof/app-nfc-panel.md")
        XCTAssertTrue(document.contains("| 感應沒有完成 | \(failed) |"))
    }

    /// Given up by the app, which was left (issue #947): the panel closes as a failure, before a card came and
    /// with one there, and the tap is over.
    func testATapBrokenOffByTheAppClosesThePanel() async throws {
        for there in [false, true] {
            let panel = Panel(card: there ? try SimulatedGpkiCard() : nil)
            panel.waits = !there
            let card = card(over: panel)
            let tap = Task {
                try await card.tap { _ in
                    panel.say("began")
                    try? await Task.sleep(nanoseconds: 60_000_000_000)
                    throw CardFailure.dropped(.notSent)
                }
            }
            for _ in 0..<500 where !(there ? panel.told.contains(.say("began")) : panel.told.count == 1) { try await Task.sleep(nanoseconds: 10_000_000) }
            tap.cancel()
            let why = await stopped { _ = try await tap.value }
            XCTAssertNotNil(why, "there: \(there)")
            XCTAssertTrue(panel.told.contains(.fail(failed)), "there: \(there): \(panel.told)")
            XCTAssertFalse(panel.told.contains(.finish(copy("app_sign.panel_signed"))))
            // Another tap can begin.
            _ = try await self.card(over: Panel(card: try SimulatedGpkiCard())).tap { try await $0.certificates() }
        }
    }

    /// Given up with a card there and the PIN handed over: the tap is cancelled, also when the command under way fails because
    /// the session was ended, and the card gets no PIN. Once it has gone, what became of it is said.
    func testATapBrokenOffWithThePINHandedOver() async throws {
        for (at, sessionEnds, expected, pins) in [
            (UInt8(0x50), false, CardFailure.cancelled, 0), (0x50, true, .cancelled, 0),
            (0x20, false, .cancelled, 1), (0x20, true, .dropped(.sent), 1),
        ] {
            let simulated = try SimulatedGpkiCard()
            let panel = Panel(card: simulated)
            panel.endsWhenClosed = sessionEnds
            let card = card(over: panel)
            let message = self.message
            simulated.onCommand = { _, ins in if ins == at { withUnsafeCurrentTask { $0?.cancel() } } }
            let why = await stopped {
                try await Task {
                    _ = try await card.tap { connection in
                        _ = try await connection.certificates()
                        return try await connection.signTwo(message, message, pin: PIN("123456"))
                    }
                }.value
            }
            XCTAssertEqual(why, expected, "\(at) \(sessionEnds)")
            XCTAssertEqual(simulated.pinsReceived, pins, "\(at) \(sessionEnds)")
            XCTAssertEqual(simulated.signaturesMade, 0)
            XCTAssertTrue(panel.told.contains(.fail(failed)))
            XCTAssertFalse(panel.told.contains(.finish(copy("app_sign.panel_signed"))))
        }
    }

    func testATapThatReadTheCertificatesAndSignedClosesThePanelAsDone() async throws {
        let panel = Panel(card: try SimulatedGpkiCard())
        let message = self.message
        let (read, signatures) = try await card(over: panel).tap { (try await $0.certificates(), try await $0.signTwo(message, message, pin: PIN("123456"))) }
        XCTAssertEqual(read.count, 2)
        XCTAssertEqual([signatures.0.count, signatures.1.count], [256, 256])
        XCTAssertEqual(panel.told, [
            .wait(copy("app_panel.iphone_wait")),
            .say(copy("app_panel.reading")),
            .say(copy("app_sign.panel_signing")),
            .finish(copy("app_sign.panel_signed")),
        ])
    }

    /// A wrong PIN, as the card answers it: the tap stopped, and the panel says so.
    func testAWrongPINClosesThePanelAsAFailure() async throws {
        let panel = Panel(card: try SimulatedGpkiCard())
        let message = self.message
        let why = await stopped { _ = try await self.card(over: panel).tap { try await $0.sign(message, pin: PIN("654321")) } }
        XCTAssertEqual(why, .pinIncorrect)
        XCTAssertEqual(Array(panel.told.dropFirst()), [.say(copy("app_panel.reading")), .say(copy("app_sign.panel_signing")), .fail(failed)])
    }

    /// Whatever stops a tap once the card is there, the panel is closed
    /// once, as a failure, with the one sentence; never as done.
    func testEveryTapThatStoppedClosesThePanelAsAFailure() async throws {
        struct Other: Error {}
        let stops: [(Error, CardFailure)] = [
            (CardFailure.pinIncorrect, .pinIncorrect),
            (CardFailure.locked, .locked),
            (CardFailure.channel, .channel),
            (CardFailure.firstGeneration, .firstGeneration),
            (CardFailure.otherCard, .otherCard),
            (CardFailure.dropped(.notSent), .dropped(.notSent)),
            (CardFailure.dropped(.sent), .dropped(.sent)),
            (CardFailure.failed(code: "card_error"), .failed(code: "card_error")),
            // As Core NFC says it: the card left, the card stopped answering, the connection ran out.
            (NFCReaderError(.readerTransceiveErrorTagConnectionLost), .dropped(.notSent)),
            (NFCReaderError(.readerTransceiveErrorTagResponseError), .dropped(.notSent)),
            (NFCReaderError(.readerSessionInvalidationErrorSessionTimeout), .dropped(.notSent)),
            (NFCReaderError(.readerErrorUnsupportedFeature), .failed(code: "nfc")),
            (Other(), .failed(code: "nfc")),
        ]
        for (thrown, expected) in stops {
            let panel = Panel(card: try SimulatedGpkiCard())
            let why = await stopped { try await self.card(over: panel).tap { _ in throw thrown } }
            XCTAssertEqual(why, expected, "\(thrown)")
            XCTAssertEqual(Array(panel.told.dropFirst()), [.say(copy("app_panel.reading")), .fail(failed)], "\(thrown)")
        }
    }

    /// Cancelled on the panel: the system has closed it, and the app closes nothing.
    func testATapCancelledOnThePanelIsNotClosedAgain() async throws {
        let panel = Panel(card: try SimulatedGpkiCard())
        let why = await stopped {
            try await self.card(over: panel).tap { _ in
                panel.cancelled = true
                throw NFCReaderError(.readerTransceiveErrorSessionInvalidated)
            }
        }
        XCTAssertEqual(why, .cancelled)
        XCTAssertEqual(panel.told.count, 2, "waiting and reading, and nothing after: \(panel.told)")
    }

    /// Cancelled on the panel after the PIN went to the card: a dropped
    /// tap, since the card may have counted the PIN; the panel is the
    /// system's to close all the same.
    func testATapCancelledAfterThePINIsDroppedAndNotClosedAgain() async throws {
        let panel = Panel(card: try SimulatedGpkiCard())
        let message = self.message
        let why = await stopped {
            try await self.card(over: panel).tap { connection in
                _ = try? await connection.sign(message, pin: PIN("654321"))
                panel.cancelled = true
                throw NFCReaderError(.readerTransceiveErrorSessionInvalidated)
            }
        }
        XCTAssertEqual(why, .dropped(.sent), "the card did not answer the PIN: not known whether it received it")
        XCTAssertEqual(panel.told.count, 3, "waiting, reading and signing, and nothing after: \(panel.told)")
    }

    /// No card came: the system closed the panel, and the app closes nothing.
    func testAPanelThatClosedWithoutACardIsNotClosedAgain() async throws {
        let panel = Panel(card: nil)
        let why = await stopped { try await self.card(over: panel).tap { _ in } }
        XCTAssertEqual(why, .noTap)
        XCTAssertEqual(panel.told, [.wait(copy("app_panel.iphone_wait"))])
    }

    /// A phone that cannot read a card now opens no panel.
    func testNoPanelWhenReadingIsNotAvailable() async throws {
        let panel = Panel(card: try SimulatedGpkiCard())
        let why = await stopped { try await self.card(over: panel, available: false).tap { _ in } }
        XCTAssertEqual(why, .noTap)
        XCTAssertEqual(panel.told, [])
    }
}
