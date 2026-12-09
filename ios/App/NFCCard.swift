// Source of the commands it carries (GpkiCard.swift): GpkiCard.kt of mctea01/my-Bonds-fork-android at a8696253 (Apache-2.0), https://github.com/mctea01/my-Bonds-fork-android/blob/a8696253a4c4be6c88a3618fded4c716b13f72fa/core/src/commonMain/kotlin/diw/wallet/core/document/card/GpkiCard.kt

import CoreNFC
import Foundation

/// The card over the iPhone's NFC (Core NFC): each tap is one reader
/// session, with the system's panel over the app. The panel's middle
/// sentence is design/copy/card-proof.md's ("app：感應的面板"): where to
/// hold the card while it waits, that it is read, then that the card
/// signs, and that the card can be taken away when the tap is done. When a tap
/// stops, the panel closes as a failure, with the one sentence that sends
/// the cardholder to the step's screen, which says why: closed without a
/// sentence, the system shows the tick of a tap that was done (issue #367).
///
/// What a tap does with the card is GpkiCard's; what this file adds is the
/// session around it:
///
/// - One reader session at a time: a tap asked for while one is under way
///   fails at once (`busy`) instead of starting a second session, which
///   the system holds until the first ends (issue #89).
/// - The system ends the connection about 20 seconds after the card is
///   there (issue #89), so nothing in a tap waits for a person or the
///   network: CardProofFlow does those between taps.
/// - Given up by the app (the task of the tap is cancelled: the app was
///   left, or the signatures' five minutes are over, issue #947), the panel closes as a failure, whether
///   a card is there or not, and no other command goes to the card (GpkiCard).
/// - The card applications the app selects by name are the three of
///   Config/Info.plist; the system selects the first it finds before it
///   hands the card over.
final class NFCCard: Card {
    private let copy: Copy
    private let available: () -> Bool
    private let open: () -> CardPanel
    private let lock = NSLock()
    private var reading = false

    /// Whether this phone can read a card: false on one without NFC.
    static var available: Bool { NFCTagReaderSession.readingAvailable }

    convenience init(copy: Copy) {
        self.init(copy: copy, available: { Self.available }, open: { TagReader() })
    }

    /// `available`: whether this phone can read a card now. `open`: a new
    /// panel for one tap; the system's, or a test's.
    init(copy: Copy, available: @escaping () -> Bool, open: @escaping () -> CardPanel) {
        self.copy = copy
        self.available = available
        self.open = open
    }

    func tap<T>(_ body: (CardConnection) async throws -> T) async throws -> T {
        guard available() else { throw CardFailure.noTap }
        guard claim() else { throw CardFailure.failed(code: "busy") }
        defer { release() }

        let panel = open()
        let failed = copy("app_panel.failed")
        return try await withTaskCancellationHandler {
            try await Self.tap(panel, wait: copy("app_panel.iphone_wait"), reading: copy("app_panel.reading"), signing: copy("app_sign.panel_signing"), read: copy("app_sign.panel_read"), done: copy("app_sign.panel_signed"), failed: failed, body)
        } onCancel: {
            panel.fail(failed)
        }
    }

    private static func tap<T>(_ panel: CardPanel, wait: String, reading: String, signing: String, read: String, done: String, failed: String, _ body: (CardConnection) async throws -> T) async throws -> T {
        // No card came: the system closed the panel itself.
        let transport = try await panel.waitForCard(wait)
        panel.say(reading)
        let card = GpkiCard(transport, signing: { panel.say(signing) })
        do {
            let result = try await body(card)
            panel.finish(card.pinSent ? done : read)
            return result
        } catch {
            // Read before the session is ended here, which the system may also report as cancelled.
            let cancelled = panel.cancelled
            // Whatever stopped the tap, the panel closes as a failure. Cancelled on the panel, the system has closed it.
            if !cancelled { panel.fail(failed) }
            // Cancelled on the panel once the card was there, before the
            // PIN went out: cancelled, as before it came. After, the card
            // may have counted the PIN: that is a dropped tap (#172).
            // Given up by the app, the same, whatever the command under way says of its session.
            if (cancelled || Task.isCancelled) && !card.pinSent { throw CardFailure.cancelled }
            switch error {
            case let failure as CardFailure: throw failure
            case let error as NFCReaderError: throw failure(error, pin: card.pinFate)
            default: throw CardFailure.failed(code: "nfc")
            }
        }
    }

    private func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if reading { return false }
        reading = true
        return true
    }

    private func release() {
        lock.lock()
        reading = false
        lock.unlock()
    }

    /// An error of Core NFC once the card was there.
    private static func failure(_ error: NFCReaderError, pin: PINFate) -> CardFailure {
        switch error.code {
        case .readerTransceiveErrorTagConnectionLost, .readerTransceiveErrorTagResponseError,
             .readerTransceiveErrorRetryExceeded, .readerTransceiveErrorTagNotConnected,
             .readerTransceiveErrorSessionInvalidated, .readerSessionInvalidationErrorSessionTimeout:
            return .dropped(pin)
        default:
            return .failed(code: "nfc")
        }
    }
}

/// The commands of a tap, to the card Core NFC connected to.
private struct TagTransport: APDUTransport {
    let tag: NFCISO7816Tag

    @MainActor func send(_ apdu: [UInt8]) async throws -> (data: [UInt8], sw: UInt16) {
        guard let command = NFCISO7816APDU(data: Data(apdu)) else { throw CardFailure.failed(code: "apdu") }
        var (data, sw1, sw2) = try await tag.sendCommand(apdu: command)
        defer { data.resetBytes(in: 0..<data.count) }
        return (Array(data), UInt16(sw1) << 8 | UInt16(sw2))
    }
}

/// The panel over the app for one tap, from waiting for a card to the end
/// of the tap: the system's (TagReader), or a test's. NFCCard calls it
/// from the task of the tap, one call after another.
protocol CardPanel {
    /// Whether the panel closed because it was cancelled on the panel itself.
    var cancelled: Bool { get }
    /// Shows the panel with `message` and returns the way to send the card
    /// commands once it is connected. Throws when the panel closes
    /// without a card: `CardFailure.cancelled` when the cardholder closed
    /// it, `CardFailure.noTap` otherwise.
    func waitForCard(_ message: String) async throws -> APDUTransport
    /// The panel's middle sentence, while the tap goes on.
    func say(_ message: String)
    /// The tap is done: the panel says so as it closes.
    func finish(_ message: String)
    /// The tap stopped: the panel closes as a failure, with `message`.
    func fail(_ message: String)
}

/// One reader session: the system's panel. The delegate's calls come on a
/// queue of its own.
private final class TagReader: NSObject, NFCTagReaderSessionDelegate, CardPanel {
    private let queue = DispatchQueue(label: "tw.iamreal.app.nfc")
    private var session: NFCTagReaderSession?
    /// Waiting for a card; resumed once, with the card or why none came.
    private var waiting: CheckedContinuation<NFCISO7816Tag, Error>?
    private var cancelledOnPanel = false
    /// Closed by the app, perhaps before it was up.
    private var closed = false

    /// Whether the session ended because "取消" was pressed on the panel.
    var cancelled: Bool { queue.sync { cancelledOnPanel } }

    /// Throws when the session ends without a card: `cancelled` when the
    /// cardholder closed the panel; `noTap` when it timed out or the app
    /// went to the background.
    func waitForCard(_ message: String) async throws -> APDUTransport {
        let tag: NFCISO7816Tag = try await withCheckedThrowingContinuation { continuation in
            queue.async {
                guard !self.closed, let session = NFCTagReaderSession(pollingOption: .iso14443, delegate: self, queue: self.queue) else {
                    continuation.resume(throwing: CardFailure.noTap)
                    return
                }
                self.waiting = continuation
                self.session = session
                session.alertMessage = message
                session.begin()
            }
        }
        return TagTransport(tag: tag)
    }

    func say(_ message: String) {
        queue.async { self.session?.alertMessage = message }
    }

    /// Closed without an error message: the system shows its tick.
    func finish(_ message: String) {
        queue.async {
            self.session?.alertMessage = message
            self.session?.invalidate()
        }
    }

    /// Closed with an error message: the system shows a failure, and the message.
    func fail(_ message: String) {
        queue.async {
            self.closed = true
            self.session?.invalidate(errorMessage: message)
        }
    }

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        if (error as? NFCReaderError)?.code == .readerSessionInvalidationErrorUserCanceled { cancelledOnPanel = true }
        // The panel is closed: nothing more is said on it, and it is not closed again.
        self.session = nil
        // Before a card: the cardholder closed the panel, or no card came. After, the commands fail on their own.
        waiting?.resume(throwing: cancelledOnPanel ? CardFailure.cancelled : CardFailure.noTap)
        waiting = nil
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard waiting != nil else { return }
        // One card, of the kind a citizen card is; anything else, look again.
        guard tags.count == 1, case let .iso7816(card) = tags[0] else {
            session.restartPolling()
            return
        }
        session.connect(to: tags[0]) { error in
            self.queue.async {
                if error != nil {
                    session.restartPolling()
                    return
                }
                self.waiting?.resume(returning: card)
                self.waiting = nil
            }
        }
    }
}
