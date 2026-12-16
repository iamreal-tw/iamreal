import Foundation
import Security
@testable import IamrealApp

/// A card made of test keys, in the place of the card read over NFC: it
/// returns its certificates, and signs with its key when the PIN is its
/// own. It records what it was asked, so that a test can say whether a PIN
/// reached it. Only in the tests: no app has it.
final class FakeCard: Card {
    let certificates: [Data]
    private let key: SecKey?
    private let pin: String

    /// How many times it was held to the phone, or looked for.
    private(set) var taps = 0
    /// How many times a PIN was sent to this card.
    private(set) var pinsReceived = 0
    /// How many wrong PINs it takes before it locks; 0: it is locked. Nil: it refuses a PIN without saying how many are left.
    var triesLeft: Int? = 3
    /// What it answered to the PIN of this tap, when it refused it.
    private var refusal: PINRefusal?
    /// How many signatures it made.
    private(set) var signatures = 0
    private(set) var declarationCodes: [Data] = []
    /// The card the next tap finds instead of this one: the cardholder
    /// picked up another card. One tap only.
    var nextTapFinds: FakeCard?
    /// How the next taps end once the certificates were read and the PIN
    /// was handed over, one for each, in their order: a card the phone cannot
    /// set up the secure channel with, one that left before the PIN went, or
    /// after it accepted it.
    var nextSignsFail: [CardFailure] = []
    /// How the next taps end before anything is read or signed, one for
    /// each tap, in their order: a card that never came, a panel that was
    /// closed, a card that left.
    var nextTapsFail: [CardFailure] = []

    /// Done once at the next tap, while the panel waits for a card: the app has asked for one, and none came yet.
    var whileWaiting: (() async -> Void)?
    /// Done once, when the next tap has read the certificates: before they are checked and a PIN goes to the card.
    var onceRead: (() async -> Void)?
    /// Done once at the signing call of the next tap: before taking the PIN, as the real one first reads its keys and
    /// sets up the channel.
    var onceHanded: (() async -> Void)?
    /// Done once, when the card has accepted the PIN of the next tap: before its first signature.
    var onceAccepted: (() async -> Void)?

    init(certificates: [Data], privateKey: Data, pin: String) {
        self.certificates = certificates
        self.pin = pin
        let attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPrivate]
        key = SecKeyCreateWithData(privateKey as CFData, attributes as CFDictionary, nil)
    }

    func tap<T>(_ body: (CardConnection) async throws -> T) async throws -> T {
        let card = nextTapFinds ?? self
        nextTapFinds = nil
        card.taps += 1
        card.refusal = nil
        let waiting = whileWaiting
        whileWaiting = nil
        await waiting?()
        // Broken off while it waited: the panel closed without a card (NFCCard).
        if Task.isCancelled { throw CardFailure.noTap }
        if !nextTapsFail.isEmpty { throw nextTapsFail.removeFirst() }
        return try await body(Connection(card: card))
    }

    private struct Connection: CardConnection {
        let card: FakeCard

        var pinRefusal: PINRefusal? { card.refusal }

        func certificates() async throws -> [Data] {
            let read = card.onceRead
            card.onceRead = nil
            await read?()
            return card.certificates
        }

        func sign(_ message: Data, pin: PinSource) async throws -> Data {
            try await verify(pin)
            return try signVerified(message)
        }

        func signTwo(_ first: Data, _ second: Data, pin: PinSource) async throws -> (Data, Data) {
            try await verify(pin)
            card.declarationCodes.append(second)
            return (try signVerified(first), try signVerified(second))
        }

        @MainActor
        private func verify(_ pin: PinSource) async throws {
            let handed = card.onceHanded
            card.onceHanded = nil
            await handed?()
            // Given up by the app: no other command goes to the card (GpkiCard).
            if Task.isCancelled { throw CardFailure.cancelled }
            if !card.nextSignsFail.isEmpty { throw card.nextSignsFail.removeFirst() }
            let matches = try pin.take { $0.withBytes { $0.elementsEqual(card.pin.utf8) } }
            card.pinsReceived += 1
            if card.triesLeft == 0 {
                card.refusal = .lockedBefore
                throw CardFailure.locked
            }
            if matches {
                let accepted = card.onceAccepted
                card.onceAccepted = nil
                await accepted?()
                if Task.isCancelled { throw CardFailure.cancelled }
                return
            }
            guard let left = card.triesLeft.map({ $0 - 1 }) else { throw CardFailure.pinIncorrect }
            card.triesLeft = left
            card.refusal = left == 0 ? .lockedByThisPIN : .incorrect(triesLeft: left)
            throw left == 0 ? CardFailure.locked : .pinIncorrect
        }

        private func signVerified(_ message: Data) throws -> Data {
            guard let key = card.key,
                  let signature = SecKeyCreateSignature(key, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, nil)
            else { throw CardFailure.failed(code: "fake_card") }
            card.signatures += 1
            return signature as Data
        }
    }
}

/// A card that never comes: every tap ends as if no card was there. For
/// tests that tap no card.
struct NoCardReader: Card {
    func tap<T>(_ body: (CardConnection) async throws -> T) async throws -> T {
        throw CardFailure.noTap
    }
}
