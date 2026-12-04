import Foundation

/// The card, as the card proof uses it: read its certificates, and with
/// the PIN have it sign. The flow (CardProofFlow) knows nothing else about
/// a card; reading one over NFC is one implementation of this
/// (NFCCard.swift), a card made of test keys is another (Tests/).
///
/// A card proof holds the card twice, each a tap:
///
///   1. the certificates are read, without a PIN;
///   2. the card signs the scope string and the declaration code, the PIN
///      sent once;
///
/// and once more only when another list than the one signed is chosen:
///
///   3. the card signs the declaration code of that list.
///
/// In taps 2 and 3 the flow reads the certificates again and compares
/// them with those of tap 1 before it hands the PIN over, so a PIN never
/// goes to another card than the one whose name the screen showed.
protocol Card {
    /// One tap: waits for a card, runs `body` with it, and lets go of the
    /// card when `body` returns or throws. Nothing in `body` waits for a
    /// person or for the network: a phone ends the connection about 20
    /// seconds after the card is there (issue #89).
    func tap<T>(_ purpose: TapPurpose, _ body: (CardConnection) async throws -> T) async throws -> T
}

/// What a tap is for: which sentences the panel shows while it lasts.
enum TapPurpose: Equatable {
    case readCertificates
    case sign
}

/// A card that is there, for the length of one tap.
protocol CardConnection {
    /// The certificates on the card (DER), in the card's order. No PIN.
    func certificates() async throws -> [Data]
    /// Sends the PIN to the card and has it sign `message` (RSA PKCS #1
    /// v1.5 with SHA-256): 256 bytes.
    func sign(_ message: Data, pin: PIN) async throws -> Data
    /// Sends the PIN to the card once and has it sign `first`, then
    /// `second`, in this one connection (spec/card-channel.md, `sign_two`):
    /// the two signatures, in that order. Both or neither: when the card
    /// leaves or refuses after the first, nothing is returned, and the PIN
    /// is not sent a second time whatever the card answers. Only on a
    /// connection whose `certificates()` were read; a connection sends one
    /// PIN, so after `sign` or `signTwo` sent one, neither sends another.
    func signTwo(_ first: Data, _ second: Data, pin: PIN) async throws -> (Data, Data)
    /// What the card answered to the PIN of this connection, when it
    /// refused it; nil when it did not, and from a card that does not say.
    var pinRefusal: PINRefusal? { get }
    /// The card's answer (SW1 SW2) to a command it refused after it had
    /// accepted the PIN of this connection, as a card that wants the PIN
    /// again before a second signature; nil when there was none.
    var refusedAfterPIN: UInt16? { get }
}

extension CardConnection {
    var pinRefusal: PINRefusal? { nil }
    var refusedAfterPIN: UInt16? { nil }
}

/// What a card answered to a PIN it refused: said beside `CardFailure`'s
/// `pinIncorrect` and `locked`, which the tap ends with.
enum PINRefusal: Equatable {
    /// Not its PIN. `triesLeft`: the wrong PINs the card still takes
    /// before it locks, 1 or more.
    case incorrect(triesLeft: Int)
    /// Not its PIN, and no try is left: this PIN locked the card.
    case lockedByThisPIN
    /// The card was locked before: it did not take this PIN.
    case lockedBefore
}

/// Why a tap ended without what it was for.
enum CardFailure: Error, Equatable {
    /// No card came, or reading is not possible on this device.
    case noTap
    /// The cardholder closed the panel of the tap before the PIN went to
    /// the card: nothing was read or signed.
    case cancelled
    /// The card answered that the PIN is not the one it has.
    case pinIncorrect
    /// The card is locked: it answered that no try of the PIN is left.
    case locked
    /// The secure channel a second-generation card requires could not be
    /// set up. The PIN was not sent.
    case channel
    /// A first-generation card, which the app does not read. Nothing was
    /// read and the PIN was not sent.
    case firstGeneration
    /// The card is not the one read in the first tap. The PIN was not sent.
    case otherCard
    /// The connection to the card was lost during the tap: the card was
    /// taken away, or the system ended the connection; and what had become
    /// of the PIN by then.
    case dropped(PINFate)
    /// Anything else the card or the connection did. `code` is a short
    /// fixed word, never a value read from the card.
    case failed(code: String)
}

/// What had become of the PIN when a tap lost the card (issue #133: what
/// happens next depends on it).
enum PINFate: Equatable {
    /// It had not gone to the card.
    case notSent
    /// It had gone to the card, and the card had not answered: whether the
    /// card received it, and counted a try if it is wrong, is not known.
    case sent
    /// The card had accepted it: it is the card's PIN.
    case accepted
}

/// The PIN, kept in memory only: from the field on the screen to the last
/// time it goes to the card. It is never written anywhere, and is not part
/// of what the system saves of a scene. `clear()` overwrites it; the card
/// proof clears it when no tap follows with it, when it is done, cancelled
/// or stopped. A PIN typed again is another `PIN`, whatever its characters.
final class PIN {
    private var bytes: [UInt8]
    /// When its first character was typed: it may be on the phone
    /// `CardProofFlow.heldSeconds` from then, at most (issue #133).
    let typedAt: HeldSince
    /// The card has accepted this PIN once: it is the card's. From then on
    /// a tap that loses the card while the PIN goes to it is made again
    /// with it (issue #133).
    var accepted = false

    init(_ text: String, typedAt: HeldSince = .now()) {
        bytes = Array(text.utf8)
        self.typedAt = typedAt
    }

    /// A copy for one tap, which its taker clears: the one it was made of
    /// can be cleared meanwhile, and a card never gets half a PIN.
    func copy() -> PIN { PIN(self) }

    private init(_ other: PIN) {
        // Bytes of its own: an array shared is copied at its first change, and clearing one would leave the other's as they are.
        bytes = other.bytes.withUnsafeBufferPointer { Array($0) }
        typedAt = other.typedAt
        accepted = other.accepted
    }

    /// Nothing typed, or cleared.
    var isEmpty: Bool { bytes.isEmpty }

    /// The PIN's bytes, for the length of `body`: what a card is sent.
    func withBytes<T>(_ body: (UnsafeBufferPointer<UInt8>) throws -> T) rethrows -> T {
        try bytes.withUnsafeBufferPointer(body)
    }

    /// As it was typed, to be in its field again.
    var text: String { String(decoding: bytes, as: UTF8.self) }

    /// Overwrites the PIN with zeros and forgets it.
    func clear() {
        bytes.withUnsafeMutableBufferPointer { buffer in
            for i in buffer.indices { buffer[i] = 0 }
        }
        bytes.removeAll(keepingCapacity: false)
    }

    deinit {
        clear()
    }
}
