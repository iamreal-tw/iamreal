import Foundation

/// What the phone keeps of the last island proof it got: the public content
/// of its card page (ADR-0016, "app 在手機上留下什麼"; #736, 定了的, 6 and
/// 7). The home screen shows it without asking the server. Nothing here is
/// of the card: no certificate, no key, no signature, no PIN, not the whole
/// scoped ID; everything is on the card's page for anyone to read.
struct KeptProof: Equatable, Codable {
    /// The face the card is drawn with, as `card-page` gives it (docs/api/card-proof.md); none for the one the server draws itself.
    struct Face: Equatable, Codable {
        var code: String
        var name: String
        var credit: String
        var creditURL: String?
    }

    var shortID: String
    /// The platform the account is on (`threads`), and the account, without the @.
    var platform: String
    var account: String
    /// The card's ordinal, which tells it from another card of the same short ID (#732); none when the server's answer had none.
    var ordinal: Int?
    /// The day of the last card proof, `2026-11-06`: Taiwan's date.
    var lastCardProof: String
    var face: Face?
    /// The version of the card's image now: the link for sharing carries it (`?v=`).
    var cardImageVersion: String?
    /// The card's image as the server drew it (`card-image`), a PNG, and the version it is of. None until it came.
    var cardImage: Data?
    var cardImageOf: String?
    /// The image, when it is the card's as it is now: not the one of before the last card proof, or of the face before.
    var imageNow: Data? { cardImageVersion != nil && cardImageOf == cardImageVersion ? cardImage : nil }
    /// The permit to choose a face for this island proof (#900), kept with it and gone with it; none when the last
    /// card proof gave none with its moment, or it is over.
    var facePermit: Permit? = nil
    var recordSeq: Int? = nil
    // Keep the legacy key for receipts written before display stops were persisted.
    var redacted: Bool? = nil
    var displayStop: ProofDisplay? = nil
    var hiddenBy: ProofDisplay? { redacted == true ? .redacted : displayStop }
    var switchesLeft: Int? = nil

    /// A permit to choose a face as the server's answer had it (`face_permit`, never read), and the moment it
    /// expires, in seconds since the epoch (`face_permit_expires`). Its text is in no line of a log, no count and no
    /// feedback: nothing that describes it has the text.
    struct Permit: Equatable, Codable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
        var text: String
        var expires: Int

        var description: String { "Permit(until \(expires))" }
        var debugDescription: String { description }
        var customMirror: Mirror { Mirror(self, children: ["expires": expires]) }
    }
}

/// Where the kept proof is. One proof at most; saving another puts it in the place of the one before.
protocol KeptProofStore: AnyObject {
    func load() -> KeptProof?
    func save(_ proof: KeptProof)
    /// Deletes it: nothing of it is left on the phone.
    func forget()
}

/// The kept proof in one file, `kept-proof.json` in the app's Application
/// Support, written whole each time and excluded from the system's backups
/// (`isExcludedFromBackup`): not in iCloud's nor the computer's, so that a
/// backup made before it was forgotten does not bring it back. The file is
/// in no iCloud container and not in the keychain, so nothing syncs it to another
/// device; it cannot be read before the phone is first unlocked after it
/// starts (`completeFileProtectionUntilFirstUserAuthentication`). Not in
/// the app's preferences (user defaults), which go into the backups and
/// cannot be left out of them (ADR-0016). Without Application Support, nothing is kept.
final class FileKeptProofStore: KeptProofStore {
    let file: URL?

    init(directory: URL? = nil) {
        let base = directory ?? (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
        file = base?.appendingPathComponent("kept-proof.json")
    }

    func load() -> KeptProof? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(KeptProof.self, from: data)
    }

    func save(_ proof: KeptProof) {
        guard let file, let data = try? JSONEncoder().encode(proof) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        // A new file each time (atomically): the mark is set on it again after every write.
        guard (try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var marked = file
        if (try? marked.setResourceValues(values)) == nil {
            // Not kept where a backup would take it.
            try? FileManager.default.removeItem(at: file)
        }
    }

    func forget() {
        guard let file else { return }
        try? FileManager.default.removeItem(at: file)
    }
}

/// The kept proof in memory only: for tests.
final class MemoryKeptProofStore: KeptProofStore {
    var proof: KeptProof?

    init(_ proof: KeptProof? = nil) {
        self.proof = proof
    }

    func load() -> KeptProof? { proof }
    func save(_ proof: KeptProof) { self.proof = proof }
    func forget() { proof = nil }
}

/// The server's two requests for a kept proof (docs/api/card-proof.md):
/// what a card page says now, and the image of one of its cards. The short
/// ID goes in the body, never in the address (ADR-0016).
protocol CardPageBackend {
    /// `POST /api/v1/card-page`: the answer's body.
    func cardPage(shortID: String) async throws -> Data
    /// `POST /api/v1/card-image`: the PNG.
    func cardImage(shortID: String, ordinal: Int) async throws -> Data
}

/// The kept proof, and when it changes: once a card proof is done on this
/// phone, when a face was chosen (or may have been), when the cardholder pulls the home screen down, when the
/// cardholder has the phone forget it. Opening the app asks the server
/// nothing (ADR-0016): the home screen shows what is kept.
@MainActor
final class KeptProofs {
    private let store: KeptProofStore
    private let backend: CardPageBackend?
    private(set) var proof: KeptProof?
    private(set) var redactedName: String?
    private(set) var display: ProofDisplay?
    private var observers: [() -> Void] = []
    /// Changed by every card proof, choice of a face and forgetting: an answer to a request sent before is not kept over them.
    private var generation = 0
    /// Two requests may be under way at once: the answer of the one asked first is not kept over the other's.
    private var asked = 0
    private var answered = 0
    /// Display answers stay relevant across a face change, until another proof is kept or forgotten.
    private var answeredDisplay = 0

    init(store: KeptProofStore, backend: CardPageBackend?) {
        self.store = store
        self.backend = backend
        proof = store.load()
        display = proof?.hiddenBy
    }

    /// Calls `changed` each time the kept proof changes.
    func observe(_ changed: @escaping () -> Void) {
        observers.append(changed)
    }

    /// Written (nil: deleted) even when it is what is in memory, so that one a failed write left behind is written again.
    /// True when the file holds it after: read back, as a failed write or deletion leaves the one before (#1299).
    @discardableResult
    private func write(_ proof: KeptProof?) -> Bool {
        let differs = proof != self.proof
        self.proof = proof
        if let proof { store.save(proof) } else { store.forget() }
        if differs { for changed in observers { changed() } }
        return store.load() == proof
    }

    private func setDisplay(_ display: ProofDisplay?) {
        guard self.display != display else { return }
        self.display = display
        for changed in observers { changed() }
    }

    /// The permit to choose a face for the kept proof, while it is good at `now`. One whose moment has come is
    /// deleted here: the phone keeps no permit it cannot use.
    func permit(at now: Date) -> KeptProof.Permit? {
        guard let permit = proof?.facePermit else { return nil }
        if now.timeIntervalSince1970 < TimeInterval(permit.expires) { return permit }
        dropPermit(permit)
        return nil
    }

    /// The server takes `permit` no more, or its moment has come: deleted, if it is still the one kept.
    func dropPermit(_ permit: KeptProof.Permit) {
        guard var now = proof, now.facePermit?.text == permit.text else { return }
        now.facePermit = nil
        write(now)
    }

    /// Nothing of it is left on the phone (設定, 讓這支手機忘記這張島民證明). False when the file could not be deleted:
    /// it is still the one kept, to be forgotten again, and its display is not known (#1299).
    @discardableResult
    func forget() -> Bool {
        generation += 1
        store.forget()
        guard store.load() == nil else {
            if proof?.hiddenBy == nil { setDisplay(.unavailable) }
            return false
        }
        redactedName = nil
        answeredDisplay = asked
        write(nil)
        setDisplay(nil)
        return true
    }

    /// The server has `face` as the face of the card of `shortID` and `ordinal` now, of this version: kept at once, so
    /// that the link shared right after it has its version (#879). `image`: the card as the server drew it with the face;
    /// without it there is none until it is asked for (`refresh`), never the one with the face before.
    /// Another card's changes nothing.
    func chose(shortID: String, ordinal: Int?, face: KeptProof.Face, version: String?, image: Data?) {
        guard var now = proof, now.hiddenBy == nil, now.shortID == shortID, now.ordinal == ordinal else { return }
        generation += 1
        now.face = face
        now.cardImageVersion = version
        now.cardImage = image
        now.cardImageOf = image == nil ? nil : version
        write(now)
    }

    /// A card proof was done on this phone: its card page is kept, in the
    /// place of whatever was (#736, 定了的, 7), from the server's answer;
    /// the rest (the face, the image) is the server's to give, as when the
    /// cardholder pulls down (`refresh`), which the caller asks next.
    /// The permit is the one the answer gave with its moment, or none: the
    /// record ended the one before, the same card's too (#900).
    /// Everything withdrawn: none is kept. True when one is.
    @discardableResult
    func keep(_ done: CardProofFlow.Done) -> Bool {
        guard let platform = Platform.known.first(where: { platform in done.accounts.contains { $0.platform == platform.id } }),
              let account = done.accounts.first(where: { $0.platform == platform.id })
        else {
            forget()
            return false
        }
        generation += 1
        redactedName = nil
        answeredDisplay = asked
        if backend != nil { setDisplay(.pending) }
        // The same card again: its image stays until the new one comes.
        let before = proof.flatMap { $0.shortID == done.shortID && $0.ordinal == done.answer.ordinal ? $0 : nil }
        write(KeptProof(
            shortID: done.shortID,
            platform: platform.id,
            account: account.username,
            ordinal: done.answer.ordinal,
            lastCardProof: done.date,
            face: before?.face,
            cardImageVersion: done.answer.cardImageVersion,
            cardImage: before?.cardImage,
            cardImageOf: before?.cardImageOf,
            facePermit: Self.permit(of: done.answer), recordSeq: done.answer.seq))
        return true
    }

    /// What the phone keeps of the permit of an answer: the permit with its moment; none when the answer gave no moment.
    static func permit(of answer: CardProofFlow.Answer) -> KeptProof.Permit? {
        guard let text = answer.facePermit, let expires = answer.facePermitExpires else { return nil }
        return KeptProof.Permit(text: text, expires: expires)
    }

    /// What asking the server came to.
    enum Refreshed: Equatable {
        /// The kept proof is the server's now.
        case kept
        /// The server has no such card page any more: what was kept is deleted.
        case gone
        /// The server did not answer, or not so that it can be read: what was kept stays.
        case failed
    }

    /// Asks the server what the kept card page says now (`card-page`) and
    /// keeps it, the image too when it changed (`card-image`). The card of
    /// the kept ordinal: a short ID is not certain to be one card's (#732).
    /// None with that ordinal, or none at all: it is gone, and deleted.
    @discardableResult
    func refresh(requestsStarted: (() -> Void)? = nil) async -> Refreshed {
        guard let kept = proof, let backend else {
            requestsStarted?()
            return .failed
        }
        let at = generation
        asked += 1
        let turn = asked
        let needsEarlyImage = kept.ordinal != nil && kept.cardImageVersion != nil &&
            (kept.cardImage == nil || kept.cardImageOf != kept.cardImageVersion)
        var starting = needsEarlyImage ? 2 : 1
        func started() {
            starting -= 1
            if starting == 0 { requestsStarted?() }
        }
        // The version is known and its image is not here (right after a card proof, whose answer gave it): asked for at the
        // same time, not once the server said the version again (#880).
        let early: Task<Void, Never>? = kept.ordinal.flatMap { ordinal in
            guard needsEarlyImage else { return nil }
            return Task {
                // Kept as soon as it is here, whether or not `card-page` answers.
                started()
                guard let image = try? await backend.cardImage(shortID: kept.shortID, ordinal: ordinal),
                      generation == at, var now = proof, now.cardImageVersion == kept.cardImageVersion
                else { return }
                now.cardImage = image
                now.cardImageOf = kept.cardImageVersion
                write(now)
            }
        }
        func acceptDisplay(_ display: ProofDisplay?) {
            guard turn > answeredDisplay else { return }
            answeredDisplay = turn
            setDisplay(display == .unavailable ? proof?.hiddenBy ?? display : display)
        }
        let body: Data
        do {
            started()
            body = try await backend.cardPage(shortID: kept.shortID)
        } catch let failure as BackendFailure where failure.code == "proof_unknown" {
            if generation == at, turn > answered, turn > answeredDisplay { return forget() ? .gone : .failed }
            acceptDisplay(.unavailable)
            return .gone
        } catch {
            acceptDisplay(.unavailable)
            await early?.value
            return .failed
        }
        guard let cards = Self.cards(body) else {
            acceptDisplay(.unavailable)
            await early?.value
            return .failed
        }
        guard kept.ordinal != nil || cards.count <= 1 else {
            acceptDisplay(.unavailable)
            return .failed
        }
        let card = kept.ordinal.map { ordinal in cards.first { $0.ordinal == ordinal } } ?? (cards.count == 1 ? cards.first : nil)
        guard let card else {
            if generation == at, turn > answered, turn > answeredDisplay { return forget() ? .gone : .failed }
            acceptDisplay(.unavailable)
            return .gone
        }
        guard turn > answeredDisplay else { return .failed }
        if card.display?.hidesCard == true {
            return hide(kept, card, turn) ? .kept : .failed
        }
        // Another card proof may have been done meanwhile, or another face chosen.
        // A hidden receipt has no name to share until the replacement is ready.
        acceptDisplay(proof?.hiddenBy ?? card.display)
        guard generation == at, turn > answered else { return .failed }
        var image: Data?
        if card.cardImageVersion == kept.cardImageVersion, let early {
            await early.value
        } else if kept.cardImage == nil || kept.cardImageOf != card.cardImageVersion {
            image = try? await backend.cardImage(shortID: kept.shortID, ordinal: card.ordinal)
        }
        guard generation == at, turn > answered, var now = proof else { return .failed }
        redactedName = nil
        now.redacted = nil
        now.displayStop = nil
        now.switchesLeft = nil
        if card.account != now.account { now.recordSeq = nil }
        now.account = card.account ?? kept.account
        now.ordinal = card.ordinal
        now.lastCardProof = card.lastCardProof
        now.face = card.face
        now.cardImageVersion = card.cardImageVersion
        if let image {
            now.cardImage = image
            now.cardImageOf = card.cardImageVersion
        }
        answered = turn
        guard write(now) else {
            if answeredDisplay == turn { setDisplay(.unavailable) }
            return .failed
        }
        if answeredDisplay == turn { setDisplay(card.display) }
        return .kept
    }

    /// The last hiding (from a pull, today's count or a card proof's state) did not reach the file: the next one writes it again.
    private var cleanupPending = false

    func hideAfterCardState(shortID: String, switchesLeft: Int) -> Bool {
        guard let kept = proof, kept.shortID == shortID else { return true }
        if kept.redacted == true, !cleanupPending {
            // Already hidden and cleaned: only the changes left are new (#1301). Not written, the phone keeps the count
            // it had; the server refuses a change that is not left anyway.
            if kept.switchesLeft != switchesLeft {
                var now = kept
                now.switchesLeft = switchesLeft
                _ = write(now)
            }
            return true
        }
        asked += 1
        let card = Card(account: nil, ordinal: kept.ordinal ?? 0, lastCardProof: kept.lastCardProof,
                        face: nil, cardImageVersion: nil, display: .redacted, switchesLeft: switchesLeft)
        return hide(kept, card, asked)
    }

    private func hide(_ kept: KeptProof, _ card: Card, _ turn: Int) -> Bool {
        guard proof?.shortID == kept.shortID, proof?.ordinal == kept.ordinal else { return false }
        let redacted = card.display == .redacted
        if !redacted || card.redactedSeq == nil || card.redactedSeq != kept.recordSeq {
            redactedName = nil
        } else if kept.redacted != true {
            redactedName = kept.account
        }
        var hidden = kept
        hidden.account = ""
        if card.ordinal > 0 { hidden.ordinal = card.ordinal }
        hidden.redacted = redacted ? true : nil
        hidden.displayStop = redacted ? nil : card.display
        hidden.switchesLeft = redacted ? card.switchesLeft : nil
        hidden.recordSeq = redacted ? card.redactedSeq : nil
        hidden.lastCardProof = card.lastCardProof
        hidden.cardImage = nil
        hidden.cardImageOf = nil
        hidden.cardImageVersion = nil
        hidden.face = nil
        answered = turn
        answeredDisplay = turn
        generation += 1
        setDisplay(card.display)
        // Not in the file (a failed atomic replacement may have left the old one), the old file
        // goes, so that the app opened offline shows neither name nor image (#1305).
        let saved = write(hidden)
        if !saved { store.forget() }
        cleanupPending = !saved
        return saved
    }

    /// Reuse the face page's limit lookup to clear a hidden card.
    func askToday() async -> (proofs: Int, limit: Int)? {
        guard let kept = proof, let backend else { return nil }
        asked += 1
        let turn = asked
        guard let body = try? await backend.cardPage(shortID: kept.shortID),
              turn > answeredDisplay, proof?.shortID == kept.shortID, proof?.ordinal == kept.ordinal else { return nil }
        if let raw = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
           let rows = raw["cards"] as? [[String: Any]], rows.contains(where: { ProofDisplay(flag: $0["display_stop"])?.hidesCard == true }) {
            guard let cards = Self.cards(body) else { return nil }
            let card = kept.ordinal.flatMap { id in cards.first { $0.ordinal == id } } ?? (kept.ordinal == nil && cards.count == 1 ? cards.first : nil)
            if let card, card.display?.hidesCard == true, !hide(kept, card, turn) { return nil }
        }
        return Self.today(body, ordinal: kept.ordinal)
    }

    /// `proofs_today` of the card of `ordinal` (with none, of the only card), and `daily_limit`, in `card-page`'s answer; nil when either is not there.
    static func today(_ body: Data, ordinal: Int?) -> (proofs: Int, limit: Int)? {
        guard let answer = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              let limit = answer["daily_limit"] as? Int, limit > 0,
              let cards = answer["cards"] as? [[String: Any]],
              let card = ordinal.map({ ordinal in cards.first { $0["ordinal"] as? Int == ordinal } }) ?? (cards.count == 1 ? cards.first : nil),
              let proofs = card["proofs_today"] as? Int, proofs >= 0
        else { return nil }
        return (proofs, limit)
    }

    /// One card of `card-page`'s answer.
    struct Card: Equatable {
        var account: String?
        var ordinal: Int
        var lastCardProof: String
        var face: KeptProof.Face?
        var cardImageVersion: String?
        var display: ProofDisplay? = nil
        var redactedSeq: Int? = nil
        var switchesLeft: Int? = nil
    }

    /// An account as a server may give one to be shown and put in a link:
    /// 1 to 30 of `a-z`, `0-9`, `.` and `_`, Threads's (the core holds what
    /// a card signs to the server's own format; this only keeps what is
    /// shown to what the screens can write).
    static func isAccount(_ account: String) -> Bool {
        (1...30).contains(account.utf8.count) && account.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 46 || $0 == 95 }
    }

    /// The cards of `card-page`'s answer; nil when it cannot be read. A
    /// field it does not know is ignored (docs/api/card-proof.md).
    static func cards(_ body: Data) -> [Card]? {
        guard let answer = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              let cards = answer["cards"] as? [[String: Any]]
        else { return nil }
        var out: [Card] = []
        for card in cards {
            let account = card["account"] as? String
            let display = ProofDisplay(flag: card["display_stop"])
            if display == .redacted && !(card["account"] is NSNull) { return nil }
            guard display != .unavailable, display?.hidesCard == true || account.map(Self.isAccount) == true,
                  let ordinal = card["ordinal"] as? Int, ordinal > 0,
                  let last = card["last_card_proof"] as? String, Day(iso: last) != nil
            else { return nil }
            var face: KeptProof.Face?
            if let f = card["face"] as? [String: Any] {
                guard let code = f["code"] as? String, let name = f["name"] as? String, let credit = f["credit"] as? String else { return nil }
                face = KeptProof.Face(code: code, name: name, credit: credit, creditURL: f["credit_url"] as? String)
            }
            let version = (card["card_image_version"] as? String).flatMap { v in
                v.utf8.count == 12 && v.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) ? v : nil
            }
            out.append(Card(account: account, ordinal: ordinal, lastCardProof: last, face: face, cardImageVersion: version, display: display, redactedSeq: (card["redacted_seq"] as? Int).flatMap { $0 > 0 ? $0 : nil }, switchesLeft: (card["switches_left"] as? Int).flatMap { (0...5).contains($0) ? $0 : nil }))
        }
        return out
    }
}
