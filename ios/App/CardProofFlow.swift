import Foundation
import Security

/// One card proof, as a state machine without a screen: the PIN first, then
/// the card held to the phone once (issue #1004), as on Android
/// (flow/CardProof.kt):
///
///   connect()         a challenge, asked for before the CRL's index is
///   signBoth(pin, entries)
///                     the list is decided before the tap. The challenge of
///                     connect(), or a new one (heldChallengeSeconds), in
///                     hand and dated today before the panel opens. The tap:
///                     the certificates; the core chooses and checks one;
///                     then the PIN once, and the card signs the scope string
///                     and the declaration code of that list. The card taken
///                     away: the CRL (downloaded and checked), the tree, the
///                     files a proof needs, the core's own look at the
///                     challenge. All of them passed: the core computes the
///                     scoped ID; the card's state; what the list does by it
///   retryCardState()  the card's state again, after the server turned it
///                     away as too many; nothing signed again
///   choose(entries)   the account typed on each platform offered: the list
///                     that would be sent and what it does (the core
///                     computes it). No request, no signature. `needsTap`
///                     when it is not the list the card signed
///   back()            from the consequence to the card's state again
///   signAgain(pin?)   another tap, only for a list that is not the one
///                     signed: the same card, then the PIN; the declaration
///                     code of that list, with the same challenge
///   pinDone()         no tap will follow: the PIN is cleared
///   prove()           the confirmation, no card: the proof of the two
///                     signatures, made by the core; the certificate and
///                     the signatures are overwritten. Only for the list
///                     the card signed
///   submit()          the record goes to the server; again after a
///                     failure, as it is, and after the server turned it
///                     away as too many
///   cancel()          drops everything
///
/// Nothing is asked of a person or of the network during a tap: the
/// challenge is fetched before it, the CRL and the card's state after it.
///
/// The PIN goes to no card whose certificate the core refused. One a card
/// has accepted goes to no other card: in a tap made again with it, and in
/// the tap for another list, that card's certificate must be there
/// (`CardFailure.otherCard` otherwise; the tap can be made again with the
/// right card).
///
/// In the counts the taps are 1, the one of signBoth(), and 3, the one of
/// signAgain() (spec/counts.md, `tap`).
///
/// The core holds the order: it computes no scoped ID and writes no
/// request before its own checks passed (device-core/README.md). This
/// class only calls it in that order.
///
/// Where each value is:
///   PIN              from the caller, in a `PIN`; this flow's from
///                    signBoth() on, also while that waits for the network:
///                    cleared when the card may have counted it wrong or
///                    answered what is not known, at pinDone(), and when the
///                    flow stops or is cancelled. A
///                    PIN the card refuses ends the flow. Never written anywhere
///   certificate,     from the card; the chosen certificate and the two
///   signatures       signatures stay here until the proof is made, the
///                    flow stops or is cancelled, or `heldSeconds` after the
///                    card signed, then are overwritten; the core's copies go
///                    with its session
///   name             only masked, as the core gives it, for the caller to say
///                    whose card refused a PIN; sent nowhere
///   failures         thrown to the caller; of a failure only its reason
///                    code goes in a count (Counts), never its text
///
/// The counts (Counts, spec/counts.md): each step the table names is sent
/// once as it is reached; a failure that stops the flow as `stop`, one
/// that leaves the step to be done again as `retry`; a card that left
/// during a tap as an action, and the record sent again as another. The
/// flow cancelled, or a call refused as out of order, is not counted.
/// Nothing waits for them.
@MainActor
final class CardProofFlow {
    struct Dependencies {
        /// Which proof log's scope string the card signs: fixed by the build.
        var proofLog: DeviceCore.ProofLog
        var backend: Backend
        var card: Card
        /// The device's clock.
        var clock: () -> Date
        var crlNumbers: CRLNumbers
        /// Opens the core's session: one that checks against MOICA's keys.
        var openSession: () throws -> DeviceCore.Session
        /// The files a proof needs, for the issuer of the certificate (G2, G3).
        var proofFiles: (_ issuer: String) throws -> DeviceCore.ProofFiles
        /// The counts of this run of the app: the card proof device ID of the
        /// submission. None in a test that does not look at them.
        var counts: Counts?
        /// A clock that only goes forward, in seconds, and runs on while the
        /// phone sleeps: with `clock`, how long something is held (HeldSince).
        var elapsed: () -> TimeInterval = HeldSince.sinceStart
        /// Asks the system for time to finish the download and returns the operation that releases it.
        var beginCRLDownload: @MainActor () -> (@MainActor () -> Void) = { {} }

        var interruptedProof: InterruptedProof? = nil

        var recordsRequest: (DeviceCore.Session, DeviceCore.ProofFiles, Data, Data, Data, Data) throws -> Data = { session, files, accounts, challenge, scope, declaration in
            try session.recordsRequest(files, accounts: accounts, challenge: challenge, scopeSignature: scope, declarationCodeSignature: declaration)
        }

        var accountRandom: () throws -> [UInt8] = CardProofFlow.systemAccountRandom

        var moment: HeldSince { HeldSince(wall: clock(), elapsed: elapsed()) }
    }

    /// Why a step did not do what it is for.
    enum Stop: Error, Equatable {
        case card(CardFailure)
        /// The card refused the PIN, and the card proof is over (#949).
        /// `triesLeft`: how many PINs the card says it still takes, 0 when
        /// this PIN locked it; nil when the card did not say. A card that
        /// was locked before is `card(.locked)`: it did not take this PIN.
        case pinRefused(triesLeft: Int?)
        /// The signatures waited for the confirmation longer than
        /// `heldSeconds`.
        case heldTooLong
        /// A reason code of spec/device-checks.md, "The certificate";
        /// `date` is the certificate's time the reason is about
        /// (YYMMDDHHMMSS), when it has one.
        case certificate(problem: String, date: String?)
        /// A reason code of spec/device-checks.md for the CRL, or
        /// `revoked`; `days` is the CRL's age for `crl_stale`.
        case revocation(problem: String, days: Int?)
        /// The card's signature is not the certificate's over the message.
        case cardSignature
        case redactedCurrent(card: String, switchesLeft: Int)
        /// No list can carry a redacted current on a platform the app does not know. `card` and `switchesLeft` are those of
        /// a redacted Threads the core read with it, for the receipt kept to be hidden; nil when Threads is not redacted.
        case unknownRedactedPlatform(card: String?, switchesLeft: Int?)
        case server(BackendFailure)
        /// A file a proof needs is not the one written into the core.
        case artifact
        /// The core failed, or refused a call: a mistake of the app.
        case core(Int32)
        /// The account typed for `platform` is not in its format.
        case username(platform: String)
        /// The list is not possible by the record rules: `empty`,
        /// `daily_limit`, or `switch_limit` on `platform`.
        case blocked(reason: String, platform: String?)
        /// The challenge is not dated today in Taiwan by the device's
        /// clock. Nothing was signed.
        case challengeNotToday
        /// A step called out of order.
        case state

        /// The server turned the request away as too many (BackendFailure.tooMany): the same request can be sent again.
        var tooMany: Bool {
            if case .server(let failure) = self { return failure.tooMany }
            return false
        }
    }

    /// What signBoth() has done, for the screen's list.
    enum Progress: Equatable {
        /// 取得's first tap: the card's certificate passed, and it can be taken away.
        case read
        /// The card's certificate passed and the card signed: it can be taken away.
        case signed
        /// Every check that needs no signature has passed; the card's state is asked next.
        case checked
    }

    enum Phase: Equatable {
        case start, checking, cardStateTurnedAway, statusKnown, chosen, proving, submitting, submitFailed, done, stopped
    }

    struct Account: Equatable {
        let platform: String
        let username: String
    }

    /// One row of the card's state (idc_card_status).
    struct StatusRow: Equatable {
        let platform: String
        /// False for an account kept on a platform the app does not know.
        let known: Bool
        let current: String?
        let lastDeclared: String?
        let switchCount: Int
        let switchesLeft: Int
        var lastRedacted = false
        var currentRedacted = false
    }

    struct CardStatus: Equatable {
        let shortID: String
        let lastCardProof: String?
        let daysSince: Int?
        let dailyLimit: Bool
        /// The most records of one card the server writes with one date
        /// (`card-state`'s `daily_limit`): the number the screen says.
        let recordsPerDay: Int
        /// The platforms of the server's table the app knows.
        let knownPlatforms: [String]
        let rows: [StatusRow]
    }

    /// What a list does on one platform (idc_list_consequence, a row).
    struct ConsequenceRow: Equatable {
        let platform: String
        let known: Bool
        let kind: String
        let username: String
        let current: String?
        let previous: String?
        let switchesLeft: Int?
    }

    struct Consequence: Equatable {
        /// The list that would be sent.
        let accounts: [Account]
        let rows: [ConsequenceRow]
        /// The date the record would have: today in Taiwan.
        let today: String
    }

    /// What signBoth() came to: the card's state, and what the list the card
    /// signed does by it. Whether that is what the cardholder pressed is
    /// the screen's to say (Route).
    struct Signed: Equatable {
        let status: CardStatus
        /// Nil when that list cannot be sent as the card stands: the limit
        /// of the day, no switch left, nothing to withdraw.
        let consequence: Consequence?
        /// The list that would be sent is the one the card signed; not when
        /// the card has an account on a platform the app does not know,
        /// which goes back into the list (ADR-0019).
        let sameList: Bool
    }

    /// What the server says the record is on one platform: an element of
    /// its answer's `kinds`.
    struct Recorded: Equatable {
        let platform: String
        let kind: String
        /// The account: the list's for that platform, or for `withdraw`
        /// the one withdrawn.
        let username: String?
        /// The cards that declare this account once the record is applied;
        /// nil when the answer has no such count.
        let accountCards: Int?
    }

    /// The server's answer to the submission, a 201, as the core read it
    /// (spec/records-response.md). The record is in the proof log whatever
    /// the answer holds: what cannot be read is nil, never a failure.
    struct Answer: Equatable {
        /// The record's `seq` and hash; both nil when nothing of the
        /// answer is told.
        let seq: Int?
        let recordHash: String?
        /// The card's ordinal, for the text suggested for sharing; nil
        /// when it cannot be read, or nothing of the answer is told.
        let ordinal: Int?
        /// The version of the card page's link preview, for the link
        /// suggested for sharing (`?v=`); nil when it cannot be read, or
        /// nothing of the answer is told.
        var cardImageVersion: String?
        /// The permit to choose a face for the card
        /// (docs/api/card-proof.md, `card-face`): never read; the phone
        /// keeps it with the island proof (KeptProof.Permit; #900). Nil
        /// when the card page draws no card, or it cannot be read.
        var facePermit: String? = nil
        /// The moment `facePermit` expires, in seconds since the epoch
        /// (`face_permit_expires`); nil when the answer did not say, or
        /// there is no permit.
        var facePermitExpires: Int? = nil
        /// What the server says the record is on each platform, in
        /// ascending order; nil when it cannot be read.
        let kinds: [Recorded]?
        /// The platforms on which `kinds` differs from the confirmation
        /// screen's rows, in ascending order; empty when `kinds` is nil.
        let mismatches: [String]

        /// An answer of which nothing is told.
        static let nothing = Answer(seq: nil, recordHash: nil, ordinal: nil, cardImageVersion: nil, facePermit: nil, kinds: nil, mismatches: [])

        /// Reads `response`, the body of the 201, against `rows`, the
        /// rows the confirmation screen showed as the core takes them.
        /// The app cannot check the answer; the core only compares.
        static func read(_ response: Data, rows: Data) -> Answer {
            // The record is in the proof log: the core failing to read its answer does not undo it.
            guard let json = try? DeviceCore.recordsResponse(response, rows: rows),
                  let read = try? JSONSerialization.jsonObject(with: json) as? [String: Any]
            else { return nothing }
            let kinds = (read["kinds"] as? [[String: Any]])?.map { kind in
                Recorded(
                    platform: kind["platform"] as? String ?? "",
                    kind: kind["kind"] as? String ?? "",
                    username: kind["username"] as? String,
                    accountCards: kind["account_cards"] as? Int)
            }
            return Answer(
                seq: read["seq"] as? Int,
                recordHash: read["record_hash"] as? String,
                ordinal: read["ordinal"] as? Int,
                cardImageVersion: read["card_image_version"] as? String,
                facePermit: read["face_permit"] as? String,
                facePermitExpires: read["face_permit_expires"] as? Int,
                kinds: kinds,
                mismatches: read["mismatches"] as? [String] ?? [])
        }
    }

    struct Done: Equatable {
        /// The record's date: the challenge's.
        let date: String
        let shortID: String
        /// The list the card signed: what the record states.
        let accounts: [Account]
        /// What the confirmation said the list would do.
        let expected: [ConsequenceRow]
        /// What the server says it recorded.
        let answer: Answer
        /// When the card's certificate ends, YYMMDDHHMMSS (UTC): to be
        /// compared with the reminder's day. Kept in memory only (Reminders).
        var notAfter: String? = nil
        /// The card as `card-face` names it: the scope string and the
        /// scoped ID the card proof sent, which go with the answer's
        /// permit. In memory for as long as the screens after the record
        /// are up, as the permit; nil when the flow had none.
        var card: FaceCard? = nil
    }

    /// The card a face is chosen for (docs/api/card-proof.md, `card-face`):
    /// what the server already has of it from the record.
    struct FaceCard: Equatable {
        let scopeString: String
        let scopedID: String
    }

    /// Bytes to overwrite when they are no longer needed: a certificate, a
    /// signature. They are in memory of this object's own, so `wipe()`
    /// overwrites the one place they are, whoever else is reading them: a
    /// `Data` passed around shares its bytes until one copy is written to,
    /// and overwriting it then only overwrites a new copy.
    private final class Secret {
        private let memory: UnsafeMutableRawBufferPointer

        init(_ bytes: Data) {
            memory = .allocate(byteCount: bytes.count, alignment: 1)
            bytes.copyBytes(to: memory)
        }

        /// The bytes where they are, not a copy: for as long as this object lives.
        var bytes: Data {
            guard let address = memory.baseAddress else { return Data() }
            return Data(bytesNoCopy: address, count: memory.count, deallocator: .none)
        }

        func wipe() {
            memory.initializeMemory(as: UInt8.self, repeating: 0)
        }

        deinit {
            wipe()
            memory.deallocate()
        }
    }

    private let deps: Dependencies
    /// The body of GET /api/v1/config, and its `platforms`.
    let config: Data
    private let platforms: Data
    private let knownPlatforms: Data
    private(set) var phase = Phase.start

    private var session: DeviceCore.Session?
    private var certificate: Secret?
    private var issuer = ""
    /// When the chosen certificate ends, to be compared with the reminder's day.
    private var notAfter: String?
    /// The name on the card checked last, masked; empty when there is none to say.
    private(set) var maskedName = ""
    private var files: DeviceCore.ProofFiles?
    private let pins: PinHolder
    private var scopeSignature: Secret?
    private var codeSignature: Secret?
    private var recoveringPlatform: String?
    var recoveringCard: String?
    private var cardState: Data?
    /// The request the card's state was asked with, to ask again whether a record got through (foundInCardState).
    private var cardStateBody: Data?
    private var shortID = ""
    /// The scope string and scoped ID the card's state was asked with.
    private var faceCard: FaceCard?
    /// The card already known to the flow, for comparing the account owner’s selection on the device.
    var displayScopedID: String? { faceCard?.scopedID }
    /// The list chosen: what the screen said of it, the list as it would be
    /// sent and the screen's rows, both as the core takes them.
    private var chosen: (consequence: Consequence, accounts: Data, rows: Data)?
    /// The list whose declaration code the card signed (`codeSignature`),
    /// with this challenge.
    private var signedAccounts: [Account]?
    private var signedRecordAccounts: Data?
    private var challenge: String?
    /// The list signBoth() was given: what the card's state is read against, at retryCardState() too.
    private var intended: [String: String]?
    /// The accounts the card keeps on platforms the app does not know: part of every list (ADR-0019).
    private var keptUnknown: [Account] = []
    /// The challenge asked for before the CRL's index: what came, when it
    /// was asked for (deps.clock) and on which date in Taiwan.
    private struct Held {
        let challenge: String
        let askedAt: Date
        let day: String
    }

    private var held: Held?
    private var submission: Data?

    /// `config` is the body of GET /api/v1/config, fetched when the app
    /// opened. Throws `Stop.server` when it has no `platforms`, and with
    /// the code `paused` when it says the maintainer stopped taking card
    /// proofs (docs/api/card-proof.md): before the card is read.
    /// This card proof's counts (Counts.attempt): the screen sent its first ones.
    private let attempt: Counts.Attempt?
    /// Cancelled by the caller: what fails after it is not counted.
    private var cancelled = false

    init(_ deps: Dependencies, config: Data, attempt: Counts.Attempt? = nil) throws {
        self.deps = deps
        pins = PinHolder(lifetime: Self.heldSeconds, clock: { deps.moment })
        self.config = config
        self.attempt = attempt
        guard let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any],
              let table = body["platforms"],
              let platforms = try? JSONSerialization.data(withJSONObject: table, options: [.fragmentsAllowed]),
              let paused = Self.paused(config)
        else { throw Stop.server(BackendFailure(code: "malformed_response", requestID: nil)) }
        if paused {
            let proofUntrusted = (body["pause_reason"] as? String) == "proof_untrusted"
            throw Stop.server(BackendFailure(code: "paused", requestID: nil, proofUntrusted: proofUntrusted))
        }
        self.platforms = platforms
        knownPlatforms = (try? JSONSerialization.data(withJSONObject: Platform.known.map(\.id))) ?? Data("[]".utf8)
    }

    /// Whether a card proof can start from `config`: it has a table of
    /// platforms and says card proofs are taken. For the count of the step
    /// `config` (spec/counts.md), before the lowest version is read.
    static func takes(_ config: Data) -> Bool {
        guard paused(config) == false, let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any] else { return false }
        return body["platforms"] != nil
    }

    /// `config`'s `paused` (docs/api/card-proof.md): whether the maintainer
    /// stopped taking card proofs. Absent is false; nil when it is there
    /// and is neither true nor false (spec/device-checks.md:
    /// `malformed_response`), or the body is not an object.
    static func paused(_ config: Data) -> Bool? {
        guard let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any] else { return nil }
        guard let value = body["paused"] else { return false }
        // JSON's true and false, not a number that NSNumber would also read as a Bool.
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }

    /// Whether this flow has a PIN: the tap for another list needs one typed again when not.
    var holdsPIN: Bool { pins.pin.map { !$0.isEmpty } ?? false }

    /// The card signed: what follows asks its state, or another signature, never that tap again.
    var signed: Bool { scopeSignature != nil }

    /// How long the card's signatures may stay on the phone, from the tap to
    /// the confirmation (issue #949), and a PIN kept with them: five
    /// minutes at most.
    static let heldSeconds: TimeInterval = 5 * 60

    /// In the last half minute of `heldSeconds` no third tap begins, and a panel
    /// that still waits for a card is closed (issue #947): a card that came
    /// before can sign to the end, since the system ends a tap about 20
    /// seconds after the card is there (issue #89). The same on Android
    /// (flow/CardProof.kt, `LAST_TAP_MS`).
    static let lastTapSeconds: TimeInterval = 30

    /// Whether the signatures that may wait for `left` more seconds are to
    /// be dropped now, and the card proof with them: their time is over, or a
    /// panel `waits` for a card that could not be read to the end any more.
    static func over(_ left: TimeInterval?, waits: Bool) -> Bool {
        left.map { $0 <= (waits ? lastTapSeconds : 0) } ?? false
    }

    /// A panel is up, or about to be, and no card came yet.
    private var waitsForCard = false
    /// Called once a card is at the phone, at each tap.
    var cardCame: (() -> Void)?

    /// 取得: the card was read at a tap without a PIN, and passed every check that needs no signature. A PIN goes to it alone.
    private(set) var cardRead = false
    /// The challenge in hand when that card's CRL was asked for; nil when there was none.
    private var checkedAfter: String?
    /// The record is with the server, or on its way there: it cannot be called back.
    private(set) var handedOver = false
    /// The date of the challenge the card signed, which is the record's: YYYY-MM-DD.
    var signedDate: String? { challenge.map { String($0.prefix(10)) } }

    /// Breaks off the tap under way, from before its panel is up until it
    /// is over; nil when there is none.
    private var breakOff: (() -> Void)?

    /// The seconds the card's signatures may still wait for the
    /// confirmation; nil when there are none, and once it was pressed.
    private var heldFor: TimeInterval? { pins.remaining }
    private var heldWatch: Task<Void, Never>?
    var heldExpired: (() -> Void)?

    /// Rechecks on return to the foreground as well as on the flow's timer.
    @discardableResult
    func expireIfHeldTooLong() -> Bool {
        guard Self.over(heldFor, waits: waitsForCard) else { return false }
        attempt?.stop("idle")
        end()
        heldExpired?()
        return true
    }

    private func watchHeld() {
        heldWatch = Task { [weak self] in
            while !Task.isCancelled {
                guard let left = self?.heldFor else { return }
                try? await Task.sleep(nanoseconds: UInt64(min(left, 1) * 1_000_000_000))
                if Task.isCancelled || self?.expireIfHeldTooLong() != false { return }
            }
        }
    }

    private func releaseHeld() {
        heldWatch?.cancel()
        heldWatch = nil
        pins.reset()
    }

    // Before the first screen ------------------------------------------------------

    /// The challenge asked for as the first screen comes up, which the first screen does not wait for.
    private var asking: Task<Held?, Never>?

    /// What is asked of the server as the first screen comes up: a challenge, to
    /// be signed if the tap comes soon enough. Asked for before the CRL's
    /// index is (#553): the server accepts the root of the second newest CRL only for a challenge
    /// issued before it learned of the newest, or at most 2 minutes after
    /// (spec/revocation-tree.md, "Who checks what"). A challenge asked for
    /// before the phone read the index is that, whenever the list changes
    /// after. Any failure leaves none: signBoth() asks then, as it would
    /// have. The core checks it when it is used, before the tap.
    func connect() {
        guard phase == .start, held == nil, asking == nil else { return }
        let (askedAt, backend) = (deps.clock(), deps.backend)
        let day = Self.dateInTaiwan(askedAt)
        asking = Task {
            guard let challenge = try? await backend.challenge() else { return nil }
            return Held(challenge: challenge, askedAt: askedAt, day: day)
        }
    }

    /// The challenge connect() asked for, once its answer is there.
    private func takeAsked() async {
        guard let asking else { return }
        let asked = await asking.value
        self.asking = nil
        if phase == .start { held = asked }
    }

    // 取得's first tap: the card is read, without a PIN --------------------------------

    /// Reads the card and checks all that needs no signature. Returns the
    /// name on it, masked. Nothing that stops it ends the flow: no PIN was
    /// typed, and the same or another card is read again.
    func readCard(_ progress: (Progress) -> Void) async throws -> String {
        try await counted {
            guard self.phase == .start, self.scopeSignature == nil else { throw Stop.state }
            self.forgetCard()
            self.waitsForCard = true
            defer { self.waitsForCard = false }
            var read: [Data]
            do {
                read = try await self.deps.card.tap { connection in
                    self.waitsForCard = false
                    self.cardCame?()
                    return try await connection.certificates()
                }
            } catch {
                self.dropped(error, tap: 1)
                throw Self.stop(error)
            }
            defer { for i in read.indices { Self.wipe(&read[i]) } }
            try self.live()
            do {
                try self.take(read)
                progress(.read)
                // Before the CRL's index is asked for (connect).
                await self.takeAsked()
                try self.live()
                guard let session = self.session else { throw Stop.state }
                try await self.checkRevocation(session, issuer: self.issuer)
                try await self.buildTree(session, issuer: self.issuer)
            } catch {
                let stop = Self.stop(error)
                if self.phase != .stopped { self.forgetCard() }
                throw stop
            }
            self.attempt?.step("checked")
            self.cardRead = true
            self.checkedAfter = self.held?.challenge
            return self.maskedName
        }
    }

    /// The card that was read is not the one to sign with.
    func forgetCard() {
        guard phase == .start, scopeSignature == nil else { return }
        cardRead = false
        certificate?.wipe()
        certificate = nil
        session = nil
        files = nil
        maskedName = ""
    }

    /// The challenge asked for before the CRL's index (#553) is the one the
    /// card signs if the tap is asked for less than this after it was,
    /// on the same date in Taiwan; otherwise signBoth() asks for a new one
    /// before the tap. The panel waits for a card
    /// up to a minute, and the confirmation comes at most `heldSeconds`
    /// after the card signed, so the challenge is at most about 9 minutes old when the
    /// proof is made, of the 10 the server takes it for (spec/challenge.md):
    /// about 1 is left for the proof and the submission. As on Android.
    static let heldChallengeSeconds: TimeInterval = 3 * 60

    /// The challenge asked for already, if it was asked for less than
    /// heldChallengeSeconds ago and today is the date in Taiwan it was
    /// asked on; nil otherwise. A new date would make it
    /// `challenge_not_today`.
    private func usableHeld() -> String? {
        guard let held else { return nil }
        let now = deps.clock()
        let age = now.timeIntervalSince(held.askedAt)
        guard age >= 0, age < Self.heldChallengeSeconds, held.day == Self.dateInTaiwan(now) else { return nil }
        return held.challenge
    }

    private func downloadCRL(_ session: DeviceCore.Session) async throws -> Data {
        let end = heldFor != nil ? deps.beginCRLDownload() : nil
        defer { end?() }
        let unavailable = Stop.revocation(problem: "crl_unavailable", days: nil)
        let answer = try? await deps.backend.crlIndex()
        try live()
        try checkHeld()
        guard let index = answer else { throw unavailable }
        let choice = try Self.object(try session.chooseCRL(index: index))
        guard choice["ok"] as? Bool == true, let sha256 = choice["sha256"] as? String else {
            throw Stop.revocation(problem: choice["problem"] as? String ?? "crl_unavailable", days: nil)
        }
        let file = try? await deps.backend.crl(sha256: sha256)
        try live()
        try checkHeld()
        guard let file else { throw unavailable }
        return file
    }

    /// The first of the checks that need no signature: the CRL of the
    /// certificate's issuer, and that the certificate is not on it.
    private func checkRevocation(_ session: DeviceCore.Session, issuer: String) async throws {
        let from = Date()
        let crl = try await downloadCRL(session)
        let (config, highest) = (config, deps.crlNumbers.highest(for: issuer))
        let checked = try Self.object(try await Self.background { try session.checkCRL(crl, config: config, highest: highest) })
        if let highest = checked["highest_after"] as? String { deps.crlNumbers.remember(highest, for: issuer) }
        try live()
        guard checked["ok"] as? Bool == true else {
            throw Stop.revocation(problem: checked["problem"] as? String ?? "crl_unavailable", days: checked["days"] as? Int)
        }
        attempt?.took("crl", seconds: Date().timeIntervalSince(from))
        attempt?.step("crl")
    }

    /// The rest of them: the tree and the certificate's path in it, and the
    /// files a proof needs.
    private func buildTree(_ session: DeviceCore.Session, issuer: String) async throws {
        let from = Date()
        try await Self.background { try session.buildTree() }
        try live()
        attempt?.took("tree", seconds: Date().timeIntervalSince(from))
        attempt?.step("tree")
        let load = deps.proofFiles
        let files: DeviceCore.ProofFiles
        do {
            files = try await Self.background {
                let files = try load(issuer)
                try session.checkArtifacts(files)
                return files
            }
        } catch is BundledFile.Missing {
            throw Stop.artifact
        } catch is ProvingKey.Failure {
            throw Stop.artifact
        } catch let failure as DeviceCore.Failure where failure.code == IDC_ERR_INPUT {
            throw Stop.artifact
        }
        // The files are the ones written into the core, which proves with them.
        attempt?.step("circuit")
        attempt?.step("engine")
        // A flow cancelled meanwhile keeps nothing.
        try live()
        self.files = files
    }

    // The tap: the card signs the scope string and the declaration code -----------------

    /// `entries` is the list decided before the tap: the account typed on
    /// each platform, or "" for none. The card's certificate is checked, and
    /// the card signs the scope string and the declaration code of that
    /// list, at one tap with the PIN sent once; then, with the card away, the
    /// checks that need the network; then the card's state, and what the
    /// list does by it.
    ///
    /// `pin` is this flow's from here on. A certificate the core refuses, a
    /// check that does not pass and a PIN the card refuses end the flow. No
    /// card, another card, a card that left or answered what is not known
    /// leave the tap to be made again: with the same PIN where it did not go
    /// to a card that may have counted it wrong, with a PIN typed again
    /// otherwise (`holdsPIN`); and so does the server turning the challenge
    /// away as too many, before the tap. `progress` is called when the card
    /// has signed and can be taken away, and when the checks have passed.
    func signBoth(pin: PIN, entries: [String: String], _ progress: (Progress) -> Void) async throws -> Signed {
        attempt?.step("pin")
        return try await counted { try await self.signBothSteps(pin: pin, entries: entries, progress) }
    }

    private func signBothSteps(pin: PIN, entries: [String: String], _ progress: (Progress) -> Void) async throws -> Signed {
        guard phase == .start, scopeSignature == nil else {
            pin.clear()
            throw Stop.state
        }
        // From now on whatever ends the flow clears it, also while this waits for the network.
        pins.put(pin)
        let list = Self.list(of: entries)
        await takeAsked()
        try live()
        let (scope, code, challenge, salted): (Data, Data, String, Data)
        do {
            if let kept = usableHeld() {
                challenge = kept
            } else {
                let askedAt = deps.clock()
                challenge = try await deps.backend.challenge()
                held = Held(challenge: challenge, askedAt: askedAt, day: Self.dateInTaiwan(askedAt))
            }
            try live()
            // Before the PIN goes to a card; the session, which no card has yet, takes it after the checks.
            try Self.taken(try DeviceCore.checkChallenge(now: deps.clock(), challenge: Data(challenge.utf8)))
            scope = try DeviceCore.scopeString(deps.proofLog)
            salted = try Self.saltAccounts(list, random: deps.accountRandom)
            code = try DeviceCore.declarationCode(deps.proofLog, accounts: salted, challenge: Data(challenge.utf8))
        } catch let failure as BackendFailure where failure.tooMany {
            // Too many people: nothing was signed and the PIN was not sent. Called again, this asks for a challenge again.
            try live()
            throw Stop.server(failure)
        } catch {
            throw fail(error)
        }
        attempt?.step("challenge")
        self.challenge = challenge

        var signatures = try await withPIN(pin, tap: 1, check: { try self.checkCard($0, for: pin) }) { try await $0.signTwo(scope, code, pin: $1) }
        defer {
            Self.wipe(&signatures.0)
            Self.wipe(&signatures.1)
        }
        try live()
        scopeSignature = Secret(signatures.0)
        codeSignature = Secret(signatures.1)
        signedAccounts = list
        signedRecordAccounts = salted
        intended = entries
        // The wait for the confirmation starts now, the checks that follow in it.
        pins.signed()
        watchHeld()
        phase = .checking
        progress(.signed)

        // No request carries the scoped ID before these pass.
        do {
            guard let session else { throw Stop.state }
            // 取得: these passed before the PIN was typed. The CRL's index is asked for after the challenge the card signs
            // (spec/revocation-tree.md): one asked for since is later than the index of that tap, which the server may take no more.
            if !cardRead || checkedAfter != challenge {
                try await checkRevocation(session, issuer: issuer)
                try await buildTree(session, issuer: issuer)
                attempt?.step("checked")
            }
            // The challenge the card signed: the proof is made for the one the session took, and only if it is still dated today.
            try checkChallenge(challenge)
            try checkHeld()
        } catch {
            throw fail(error)
        }
        progress(.checked)
        return try await signedNow()
    }

    /// The card of signBoth()'s tap, before the PIN goes to it: the core
    /// chooses and checks one of its `certificates`. One it refuses ends the
    /// flow, the PIN cleared. Taken anew at each tap: another card may be
    /// there; not when a card has accepted this PIN, which is then that card's.
    private func checkCard(_ certificates: [Data], for pin: PIN) throws {
        attempt?.step("certificates")
        if pin.accepted || cardRead {
            guard let certificate, certificates.contains(where: { $0 == certificate.bytes }) else { throw CardFailure.otherCard }
        }
        do {
            // 取得: the card that was read, checked then; still valid today.
            if cardRead { try stillValid(at: deps.clock()) } else { try take(certificates) }
        } catch {
            throw fail(error)
        }
    }

    /// The core chooses and checks one of `certificates`, in a session of its own.
    private func take(_ certificates: [Data]) throws {
        attempt?.step("certificates")
        let session = try deps.openSession()
        for certificate in certificates { try session.add(certificate: certificate) }
        var answer = try session.checkCertificates(now: deps.clock())
        defer { Self.wipe(&answer) }
        let result = try Self.object(answer)
        guard result["ok"] as? Bool == true else {
            throw Stop.certificate(
                problem: result["problem"] as? String ?? "",
                date: (result["not_after"] ?? result["not_before"]) as? String)
        }
        guard let chosen = result["chosen"] as? Int, certificates.indices.contains(chosen), let issuer = result["issuer"] as? String
        else { throw Stop.core(IDC_ERR_INTERNAL) }
        self.session = session
        self.issuer = issuer
        notAfter = result["not_after"] as? String
        maskedName = result["masked_name"] as? String ?? ""
        certificate?.wipe()
        certificate = Secret(certificates[chosen])
        attempt?.step("certificate")
    }

    /// The card's state asked again, after the server turned it away as
    /// too many (signBoth): the card signed already and the PIN is kept, so
    /// nothing is signed again. The wait for the confirmation still counts
    /// from the tap.
    func retryCardState() async throws -> Signed {
        try await counted {
            try self.expect(.cardStateTurnedAway)
            try self.checkHeld()
            return try await self.signedNow()
        }
    }

    /// The card's state, and what the list the card signed does by it.
    private func signedNow() async throws -> Signed {
        let status: CardStatus
        do {
            status = try await cardStateNow()
        } catch let away as TurnedAway {
            throw Stop.server(away.failure)
        } catch {
            throw fail(error)
        }
        guard let intended else { throw fail(Stop.state) }
        do {
            let found = try consequence(of: intended)
            chose(found)
            return Signed(status: status, consequence: found.0, sameList: !needsTap)
        } catch Stop.blocked {
            return Signed(status: status, consequence: nil, sameList: false)
        } catch Stop.username {
            return Signed(status: status, consequence: nil, sameList: false)
        } catch {
            throw fail(error)
        }
    }

    /// The server turned a request away as too many people
    /// (docs/api/card-proof.md, "Rules for every endpoint"): the card proof
    /// does not end, and the same request can be sent again.
    private struct TurnedAway: Error {
        let failure: BackendFailure
    }

    /// The card's state, asked of the server with the scoped ID. Turned
    /// away as too many, the flow waits in `cardStateTurnedAway`.
    private func cardStateNow() async throws -> CardStatus {
        guard let session, let scopeSignature else { throw Stop.state }
        try checkHeld()
        try stillValid(at: deps.clock())
        let body: Data
        do {
            body = try session.cardStateRequest(now: deps.clock(), scopeSignature: scopeSignature.bytes)
        } catch let failure as DeviceCore.Failure where failure.code == IDC_ERR_INPUT {
            throw Stop.cardSignature
        }
        let request = try Self.object(body)
        guard let scopedID = request["scoped_id"] as? String else { throw Stop.core(IDC_ERR_INTERNAL) }
        shortID = try DeviceCore.shortID(of: scopedID)
        faceCard = (request["scope_string"] as? String).map { FaceCard(scopeString: $0, scopedID: scopedID) }
        attempt?.step("scope_signed")
        // Signed at the same tap; the core verifies it when the proof is made.
        attempt?.step("code_signed")
        let state: Data
        do {
            state = try await deps.backend.cardState(body)
        } catch let failure as BackendFailure where failure.tooMany {
            try live()
            try checkHeld()
            phase = .cardStateTurnedAway
            throw TurnedAway(failure: failure)
        }
        try live()
        try checkHeld()
        let status = try status(of: state)
        if status.rows.contains(where: { $0.currentRedacted && $0.platform != Platform.threads.id }) {
            let threads = status.rows.first { $0.currentRedacted && $0.platform == Platform.threads.id }
            throw Stop.unknownRedactedPlatform(card: threads.map { _ in scopedID }, switchesLeft: threads?.switchesLeft)
        }
        if let hidden = status.rows.first(where: { $0.currentRedacted }),
           (recoveringCard != scopedID && recoveringCard != status.shortID) || (hidden.switchesLeft == 0 && !(intended?[hidden.platform] ?? "").isEmpty) {
            throw Stop.redactedCurrent(card: scopedID, switchesLeft: hidden.switchesLeft)
        }
        recoveringPlatform = status.rows.first(where: { $0.currentRedacted })?.platform
        cardState = state
        cardStateBody = body
        keptUnknown = status.rows.compactMap { row in row.known ? nil : row.current.map { Account(platform: row.platform, username: $0) } }
        phase = .statusKnown
        attempt?.step("state")
        return status
    }

    // A tap with the PIN -------------------------------------------------------------

    /// No tap follows with this PIN: it is not needed again. The signatures
    /// stay until the proof, the end of the flow, or `heldSeconds` after the card signed.
    func pinDone() {
        pins.clear()
    }

    /// The app was left (issue #947): the PIN goes at once, whatever is
    /// going on. A tap under way is broken off, also with a card there: the
    /// panel closes, and no other command goes to the card. It ends as one
    /// cancelled, and the flow goes on with a PIN typed again. A request
    /// under way goes on, and what the card has signed stays.
    func forgetPIN() {
        pinDone()
        breakOff?()
    }

    /// A tap with the PIN, 1 or 3. Once a card came, `check` looks at its
    /// certificates, or the PIN is not sent: it throws the CardFailure of
    /// another card, or why the flow ended. Then `signing` has the card
    /// sign, taking the PIN only when the VERIFY command can be sent.
    /// A PIN the card refuses, a card that takes none, and
    /// what cannot be tapped again end the flow; otherwise the same tap can
    /// be made again, with this PIN unless the card may have counted it
    /// wrong or answered what is not known (it is then cleared).
    private func withPIN<T>(_ pin: PIN, tap: Int, check: @escaping ([Data]) throws -> Void, _ signing: @escaping (CardConnection, PinSource) async throws -> T) async throws -> T {
        try mayBeSent(pin)
        if Self.over(heldFor, waits: true) { throw fail(Stop.heldTooLong) }
        // A task of its own: broken off when the app is left, and what follows the tap is not.
        let tapping = Task { try await self.tapWithPIN(pin, tap: tap, check: check, signing) }
        waitsForCard = true
        breakOff = { tapping.cancel() }
        defer {
            waitsForCard = false
            breakOff = nil
        }
        return try await withTaskCancellationHandler { try await tapping.value } onCancel: { tapping.cancel() }
    }

    private func tapWithPIN<T>(_ pin: PIN, tap: Int, check: @escaping ([Data]) throws -> Void, _ signing: @escaping (CardConnection, PinSource) async throws -> T) async throws -> T {
        var refusal: PINRefusal?
        // Why the PIN was not sent though a card came: a tap ends with a CardFailure, whatever its body threw.
        var withheld: Error?
        do {
            let result = try await deps.card.tap { connection in
                self.waitsForCard = false
                self.cardCame?()
                var now = try await connection.certificates()
                defer { for i in now.indices { Self.wipe(&now[i]) } }
                do {
                    try self.mayBeSent(pin)
                    try check(now)
                } catch {
                    if !(error is CardFailure) { withheld = error }
                    throw error
                }
                do {
                    return try await signing(connection, self.pins.source(for: pin))
                } catch is PinHolder.Expired {
                    let stop = self.fail(Stop.heldTooLong)
                    withheld = stop
                    throw stop
                } catch {
                    refusal = connection.pinRefusal
                    throw error
                }
            }
            pin.accepted = true
            return result
        } catch {
            if let withheld { throw withheld }
            dropped(error, tap: tap, pinAccepted: pin.accepted)
            guard let failure = error as? CardFailure else { throw fail(error) }
            switch failure {
            case .pinIncorrect:
                if case .incorrect(let left)? = refusal { throw fail(Stop.pinRefused(triesLeft: left)) }
                throw fail(Stop.pinRefused(triesLeft: nil))
            case .locked where refusal == .lockedByThisPIN:
                throw fail(Stop.pinRefused(triesLeft: 0))
            case .dropped(.accepted):
                pin.accepted = true
            case .dropped(.sent) where pin.accepted:
                // The card has accepted this PIN before: wherever this tap lost the card, it is right (issue #133).
                throw Stop.card(.dropped(.accepted))
            case .dropped(.sent):
                // Whether the card counted a try is not known. Not sent again by itself; the cardholder types it again.
                pinDone()
            case .failed where tap == 1:
                // An answer not known: whether a try was counted is not either. Typed again, as above.
                pinDone()
            case .firstGeneration where tap == 3, .otherCard, .noTap, .cancelled, .dropped(.notSent):
                // The PIN went to no card: it is kept, and the same tap is made again.
                break
            default:
                throw fail(failure)
            }
            throw Stop.card(failure)
        }
    }

    /// Throws when `pin` goes to no card any more: the flow was given up, or what it holds has been held too long.
    private func mayBeSent(_ pin: PIN) throws {
        try live()
        try checkHeld()
        // Cleared since the tap was asked for: the app was left (issue #947). The tap ends as one cancelled on its panel.
        guard pins.pin === pin, !pin.isEmpty else { throw Stop.card(.cancelled) }
    }

    /// What is held has been held too long (`heldSeconds`): the flow is over.
    private func checkHeld() throws {
        if heldFor == 0 { throw fail(Stop.heldTooLong) }
    }

    /// A card that left during tap `tap` is an action, not a reason (spec/counts.md, "Actions of a card proof"); but
    /// one that left while a PIN the card never accepted was going to it is the reason `pin_maybe_received`, and not
    /// this action as well.
    private func dropped(_ error: Error, tap: Int, pinAccepted: Bool = false) {
        guard case CardFailure.dropped(let fate) = error, fate != .sent || pinAccepted else { return }
        attempt?.tapDropped(tap)
    }

    /// Runs a step of the flow, and tells the counts why it failed: as
    /// `stop` if the flow stopped, as `retry` if the step can be done again.
    private func counted<T>(_ step: () async throws -> T) async throws -> T {
        do {
            return try await step()
        } catch {
            count(error)
            throw error
        }
    }

    private func count(_ error: Error) {
        // Cancelled by the caller, or a call refused as out of order: nothing changed, nothing to count.
        guard !cancelled, let stop = error as? Stop, stop != .state, let reason = Counts.reason(of: stop) else { return }
        if phase == .stopped { attempt?.stop(reason) } else { attempt?.retry(reason) }
    }

    /// The card's state as the core reads it, for the screen.
    private func status(of state: Data) throws -> CardStatus {
        let answer: Data
        do {
            answer = try DeviceCore.cardStatus(platforms: platforms, cardState: state, knownPlatforms: knownPlatforms, now: deps.clock())
        } catch let failure as DeviceCore.Failure where failure.code == IDC_ERR_INPUT {
            // The table or the state cannot be read: no list can be built from it.
            throw Stop.server(BackendFailure(code: "malformed_response", requestID: nil))
        }
        let status = try Self.object(answer)
        let rows = (status["rows"] as? [[String: Any]] ?? []).map { row in
            StatusRow(
                platform: row["platform"] as? String ?? "",
                known: row["known"] as? Bool ?? false,
                current: row["current"] as? String,
                lastDeclared: row["last_declared"] as? String,
                switchCount: row["switch_count"] as? Int ?? 0,
                switchesLeft: row["switches_left"] as? Int ?? 0,
                lastRedacted: row["last_declared"] is [String: Any],
                currentRedacted: row["current"] is [String: Any])
        }
        return CardStatus(
            shortID: shortID,
            lastCardProof: status["last_card_proof"] as? String,
            daysSince: status["days_since"] as? Int,
            dailyLimit: status["daily_limit"] as? Bool ?? false,
            recordsPerDay: status["records_per_day"] as? Int ?? 0,
            knownPlatforms: status["known_platforms"] as? [String] ?? [],
            rows: rows)
    }

    // The cardholder edits the list; nothing is signed or sent ------------------

    /// What the list `entries` makes would do: for every platform offered,
    /// the account typed, or "" for none. A list that is not possible, or
    /// an account not in its platform's format, throws without stopping
    /// the flow: the cardholder changes the list again.
    func choose(_ entries: [String: String]) throws -> Consequence {
        guard phase == .statusKnown || phase == .chosen else { throw Stop.state }
        if let platform = recoveringPlatform, (entries[platform] ?? "") != (intended?[platform] ?? "") { throw Stop.state }
        do {
            try checkHeld()
            let found = try consequence(of: entries)
            chose(found)
            return found.0
        } catch {
            count(error)
            throw error
        }
    }

    private func chose(_ found: (Consequence, Data, Data)) {
        chosen = found
        phase = .chosen
        attempt?.step("chosen")
    }

    /// The list that would be sent is not the one the card signed: signAgain() before prove().
    var needsTap: Bool { chosen?.consequence.accounts != signedAccounts }

    /// Whether the list `entries` makes, with the accounts the card keeps
    /// on platforms the app does not know, is the one the card signed: the
    /// screen says before a button is pressed that the card is tapped again.
    func signed(_ entries: [String: String]) -> Bool {
        (Self.list(of: entries) + keptUnknown).sorted { $0.platform < $1.platform } == signedAccounts
    }

    /// Whether `typed`, tidied, is an account in the format of
    /// `platform`: throws `Stop.username` when it is not. For the preview
    /// of an account's page, before the list is confirmed, and for the
    /// account typed before the PIN: the card's state is not known then, and
    /// the core reads the server's table against a card that has no record.
    func checkFormat(of typed: String, on platform: String) throws {
        do {
            _ = try consequence(of: [platform: typed], for: cardState ?? noRecords())
        } catch Stop.blocked {
            // The rules are for the whole list, when it is confirmed.
        } catch Stop.core where cardState == nil {
            // A table that cannot be read: said when the card's state is.
        }
    }

    /// `card-state` of a card that has no record, with a slot for every
    /// platform the server offers (docs/api/card-proof.md).
    private func noRecords() throws -> Data {
        let offered = try? JSONSerialization.jsonObject(with: platforms) as? [[String: Any]]
        let slot: [String: Any] = ["current": NSNull(), "last_declared": NSNull(), "switch_count": 0]
        let slots = (offered ?? []).compactMap { $0["platform"] as? String }.map { ($0, slot) }
        return try JSONSerialization.data(withJSONObject: [
            "last_card_proof": NSNull(), "proofs_on_last_date": 0, "daily_limit": 1, "count": 0,
            "platforms": Dictionary(slots, uniquingKeysWith: { first, _ in first }),
        ] as [String: Any])
    }

    /// Back from the consequence to the card's state.
    func back() throws {
        guard phase == .statusKnown || phase == .chosen else { throw Stop.state }
        chosen = nil
        phase = .statusKnown
    }

    /// The list `entries` makes: the accounts typed, tidied, in ascending order of platform.
    private static func list(of entries: [String: String]) -> [Account] {
        entries.keys.sorted().compactMap { platform in
            let typed = entries[platform] ?? ""
            let username = Platform.of(platform)?.tidy(typed) ?? typed
            return username.isEmpty ? nil : Account(platform: platform, username: username)
        }
    }

    nonisolated static func systemAccountRandom() throws -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: 16)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw Stop.core(Int32(IDC_ERR_SALT))
        }
        return bytes
    }

    static func saltAccounts(_ list: [Account], random: () throws -> [UInt8]) throws -> Data {
        let rows: [[String: Any]] = try list.map { account in
            ["platform": account.platform, "username": account.username, "random": try random()]
        }
        return try DeviceCore.saltAccounts(JSONSerialization.data(withJSONObject: rows))
    }

    /// A list as the core takes it.
    private static func json(_ list: [Account]) throws -> Data {
        try JSONSerialization.data(withJSONObject: list.map { ["platform": $0.platform, "username": $0.username] }, options: [.sortedKeys])
    }

    private func consequence(of entries: [String: String]) throws -> (Consequence, Data, Data) {
        guard let cardState else { throw Stop.state }
        return try consequence(of: entries, for: cardState)
    }

    /// The core's answer for `entries` by the card's state on today's date,
    /// with the list that would be sent and the rows written again as JSON,
    /// for the core to take.
    private func consequence(of entries: [String: String], for cardState: Data) throws -> (Consequence, Data, Data) {
        let now = deps.clock()
        let answer: [String: Any]
        do {
            let json = try Self.json(Self.list(of: entries))
            answer = try Self.object(try DeviceCore.listConsequence(platforms: platforms, cardState: cardState, knownPlatforms: knownPlatforms, accounts: json, now: now))
        } catch {
            throw Self.stop(error)
        }
        guard answer["valid"] as? Bool == true else {
            let platform = answer["platform"] as? String
            if answer["reason"] as? String == "username", let platform { throw Stop.username(platform: platform) }
            throw Stop.blocked(reason: answer["reason"] as? String ?? "", platform: platform)
        }
        guard let list = (answer["accounts"] as? [[String: String]])?.map({ Account(platform: $0["platform"] ?? "", username: $0["username"] ?? "") }),
              let accounts = try? Self.json(list)
        else { throw Stop.core(IDC_ERR_INTERNAL) }
        guard let written = answer["rows"] as? [[String: Any]],
              let rowsJSON = try? JSONSerialization.data(withJSONObject: written, options: [.sortedKeys])
        else { throw Stop.core(IDC_ERR_INTERNAL) }
        let rows = written.map { row in
            ConsequenceRow(
                platform: row["platform"] as? String ?? "",
                known: row["known"] as? Bool ?? false,
                kind: row["kind"] as? String ?? "",
                username: row["username"] as? String ?? "",
                current: row["current"] as? String,
                previous: row["previous"] as? String,
                switchesLeft: row["switches_left"] as? Int)
        }
        let consequence = Consequence(
            accounts: list,
            rows: rows,
            today: Self.dateInTaiwan(now))
        return (consequence, accounts, rowsJSON)
    }

    // Tap 3, for another list than the one signed; the proof; the submission ------------

    /// The card signs the declaration code of the list choose() took, which
    /// is not the one it signed, with the same challenge. `typed`: the PIN
    /// typed again when none is kept (`holdsPIN`); nil to use the one kept.
    /// Stops as signBoth() does.
    func signAgain(pin typed: PIN?) async throws {
        try await counted { try await self.signAgainSteps(pin: typed) }
    }

    private func signAgainSteps(pin typed: PIN?) async throws {
        guard phase == .chosen, scopeSignature != nil, needsTap, let chosen, let challenge else {
            typed?.clear()
            throw Stop.state
        }
        if let typed { pins.put(typed) }
        try checkHeld()
        guard let pin = pins.pin, !pin.isEmpty else { throw Stop.state }
        let code: Data
        let salted: Data
        do {
            try stillValid(at: deps.clock())
            try checkChallenge(challenge)
            salted = try Self.saltAccounts(chosen.consequence.accounts, random: deps.accountRandom)
            code = try DeviceCore.declarationCode(deps.proofLog, accounts: salted, challenge: Data(challenge.utf8))
        } catch {
            throw fail(error)
        }
        guard let certificate else { throw fail(Stop.state) }
        // The card that signed: a PIN goes to no other.
        let same: ([Data]) throws -> Void = { now in
            guard now.contains(where: { $0 == certificate.bytes }) else { throw CardFailure.otherCard }
        }
        var signature = try await withPIN(pin, tap: 3, check: same) { try await $0.sign(code, pin: $1) }
        defer { Self.wipe(&signature) }
        try live()
        codeSignature?.wipe()
        codeSignature = Secret(signature)
        signedAccounts = chosen.consequence.accounts
        signedRecordAccounts = salted
        pinDone()
    }

    /// The confirmation: the proof of the two signatures the card made, and
    /// the record's fields, made by the core. The certificate and the
    /// signatures are overwritten when it returns.
    func prove() async throws {
        // Let proveSteps drop its secrets and leave scope before touching the marker.
        defer { deps.interruptedProof?.finish(proofMarker) }
        try await counted { try await self.proveSteps() }
    }

    private func proveSteps() async throws {
        // Only the list the card signed is sent.
        guard phase == .chosen, !needsTap else { throw Stop.state }
        attempt?.step("confirmed")
        try checkHeld()
        guard let session, let files, let chosen, let challenge, let scopeSignature, let codeSignature else { throw fail(Stop.state) }
        // Confirmed in time: nothing waits for the cardholder from here on.
        releaseHeld()
        phase = .proving
        // What the list does is not worked out again after midnight: since
        // version 3 of the record rules (ADR-0018) no event rule reads the
        // date, and a new day only lifts the day's limit.
        let from = Date()
        do {
            // The certificate, the CRL and the challenge again, on today's date: the card may have signed before midnight.
            try stillValid(at: deps.clock())
            try checkChallenge(challenge)
            guard let accounts = signedRecordAccounts else { throw Stop.state }
            let body: Data
            do {
                let request = deps.recordsRequest
                deps.interruptedProof?.start(proofMarker)
                body = try await Self.background {
                    try request(session, files, accounts, Data(challenge.utf8), scopeSignature.bytes, codeSignature.bytes)
                }
            } catch let failure as DeviceCore.Failure where failure.code == IDC_ERR_INPUT {
                throw Stop.cardSignature
            }
            try live()
            // The proof holds everything the server needs.
            dropSecrets()
            submission = body
            phase = .submitting
            attempt?.took("proved", seconds: Date().timeIntervalSince(from))
            attempt?.step("proved")
        } catch {
            throw fail(error)
        }
    }

    /// Sends the record. After `Stop.server` with the code `network`, or
    /// one the server turned away as too many, it can be sent again as it is.
    /// With no answer, or a record sent again whose challenge was used or ran
    /// out meanwhile (the first may have got through), the card's
    /// state says whether the record is in the proof log; `checking` is
    /// called before it is asked.
    func submit(checking: () -> Void = {}) async throws -> Done {
        try await counted { try await self.submitSteps(checking: checking) }
    }

    private func submitSteps(checking: () -> Void) async throws -> Done {
        guard phase == .submitting || phase == .submitFailed else { throw Stop.state }
        guard let submission, let chosen, let challenge else { throw fail(Stop.state) }
        // The same record again, after a submission that did not get through.
        let again = phase == .submitFailed
        if again { attempt?.resubmitted() }
        phase = .submitting
        let response: Data
        handedOver = true
        do {
            response = try await deps.backend.submit(deps.counts?.deviceID().map { Self.withDeviceID(submission, $0) } ?? submission)
        } catch let failure as BackendFailure where failure.tooMany {
            try live()
            phase = .submitFailed
            throw Stop.server(failure)
        } catch let failure as BackendFailure where failure.code == "network" || (again && ["challenge_used", "challenge_unknown"].contains(failure.code)) {
            try live()
            checking()
            let found = await foundInCardState(chosen.consequence.accounts, day: String(challenge.prefix(10)), challengeUsed: failure.code == "challenge_used")
            try live()
            switch found {
            case true?:
                // What the server recorded on each platform, the ordinal and the permit are not known here.
                response = Data()
            case false? where failure.code != "network":
                throw fail(failure)
            default:
                phase = .submitFailed
                throw Stop.server(BackendFailure(code: "network", requestID: nil))
            }
        } catch {
            throw fail(error)
        }
        do { try live() } catch { throw fail(error) }
        phase = .done
        self.submission = nil
        return Done(
            date: String(challenge.prefix(10)),
            shortID: shortID,
            accounts: chosen.consequence.accounts,
            expected: chosen.consequence.rows,
            answer: Answer.read(response, rows: chosen.rows),
            notAfter: notAfter,
            card: faceCard)
    }

    /// Whether the card's state, asked again, shows the record sent with the
    /// list `accounts` on `day`: the card's list is that list and its last
    /// card proof is of that day. A server that said `challengeUsed` took a
    /// record for this card proof's own challenge, so that is enough. After
    /// no answer it is not: the card may have declared the same list earlier
    /// that day, so there must be more records of that day than when the
    /// card's state was read before the confirmation. Nil when the state
    /// cannot be read. The request is the one that read it, byte for byte.
    private func foundInCardState(_ accounts: [Account], day: String, challengeUsed: Bool) async -> Bool? {
        guard let cardStateBody, let before = cardState,
              let state = try? await deps.backend.cardState(cardStateBody),
              let status = try? status(of: state)
        else { return nil }
        guard status.lastCardProof == day, !status.rows.contains(where: \.currentRedacted) else { return false }
        let now = status.rows.compactMap { row in row.current.map { Account(platform: row.platform, username: $0) } }
        guard now.sorted(by: { $0.platform < $1.platform }) == accounts.sorted(by: { $0.platform < $1.platform }) else { return false }
        return challengeUsed || Self.records(in: state, on: day) > Self.records(in: before, on: day)
    }

    /// The records of the card dated `day`, by a `card-state` the core has read (docs/api/card-proof.md, `card-state`).
    private static func records(in state: Data, on day: String) -> Int {
        guard let state = try? object(state), state["last_card_proof"] as? String == day else { return 0 }
        return state["proofs_on_last_date"] as? Int ?? 0
    }

    /// Count the successful submission after the model starts asking for the card.
    func countDone() {
        attempt?.step("done")
    }

    /// Drops everything. The flow cannot continue.
    func cancel() {
        cancelled = true
        end()
        deps.interruptedProof?.finish(proofMarker)
    }

    private let proofMarker = UUID()

    /// The submission `body`, the core's, carrying the card proof device ID
    /// (docs/api/card-proof.md, `device_id`): a member the server writes in
    /// the connection log and nowhere else (ADR-0022, ADR-0039).
    nonisolated static func withDeviceID(_ body: Data, _ id: String) -> Data {
        guard body.count > 2, body.first == UInt8(ascii: "{"), id.utf8.count == 32, id.utf8.allSatisfy({ (UInt8(ascii: "0")...UInt8(ascii: "9")).contains($0) || (UInt8(ascii: "a")...UInt8(ascii: "f")).contains($0) }) else { return body }
        return Data("{\"device_id\":\"\(id)\",".utf8) + body.dropFirst()
    }

    // ---------------------------------------------------------------------------

    /// The certificate is still valid and the CRL no older than its bound,
    /// on the date of `now`: a card proof can cross midnight.
    private func stillValid(at now: Date) throws {
        guard let session else { throw Stop.state }
        let answer = try Self.object(try session.checkDate(now: now))
        guard answer["ok"] as? Bool == true else { throw Self.dateStop(answer) }
    }

    /// The core's session takes `challenge`: in its one spelling, and dated
    /// today in Taiwan by the device's clock. The record is dated the
    /// challenge's date, and the core makes a proof only for a challenge its
    /// session took, which is after every check that needs no signature;
    /// after midnight it checks the date conditions again too. Anything else
    /// stops the flow.
    private func checkChallenge(_ challenge: String) throws {
        guard let session else { throw Stop.state }
        try Self.taken(try session.checkChallenge(now: deps.clock(), challenge: Data(challenge.utf8)))
    }

    /// Throws why the core did not take a challenge, from its answer.
    private static func taken(_ answer: Data) throws {
        let taken = try object(answer)
        if taken["ok"] as? Bool == true { return }
        switch taken["problem"] as? String {
        case "challenge_malformed": throw Stop.server(BackendFailure(code: "challenge_malformed", requestID: nil))
        case "challenge_not_today": throw Stop.challengeNotToday
        default: throw dateStop(taken)
        }
    }

    /// Why the date conditions did not hold: the answer of the core's
    /// checkDate, or of checkChallenge after midnight.
    private static func dateStop(_ answer: [String: Any]) -> Stop {
        let problem = answer["problem"] as? String ?? ""
        if problem == "crl_stale" { return Stop.revocation(problem: problem, days: answer["days"] as? Int) }
        return Stop.certificate(problem: problem, date: (answer["not_after"] ?? answer["not_before"]) as? String)
    }

    private func expect(_ phase: Phase) throws {
        guard self.phase == phase else { throw Stop.state }
    }

    /// After every wait: a flow that was cancelled meanwhile goes no further.
    private func live() throws {
        if phase == .stopped { throw Stop.state }
    }

    /// Stops the flow, drops everything, and gives the reason to throw.
    private func fail(_ error: Error) -> Stop {
        end()
        return Self.stop(error)
    }

    private func end() {
        phase = .stopped
        dropSecrets()
        breakOff?()
        cardState = nil
        cardStateBody = nil
        chosen = nil
        challenge = nil
        held = nil
        submission = nil
        notAfter = nil
    }

    /// The PIN, the certificate, the signatures, and the core's session
    /// with its own copies.
    private func dropSecrets() {
        releaseHeld()
        signedAccounts = nil
        signedRecordAccounts = nil
        intended = nil
        keptUnknown = []
        certificate?.wipe()
        scopeSignature?.wipe()
        codeSignature?.wipe()
        certificate = nil
        scopeSignature = nil
        codeSignature = nil
        files = nil
        session = nil
    }

    private static func stop(_ error: Error) -> Stop {
        switch error {
        case let stop as Stop: return stop
        case let failure as CardFailure: return .card(failure)
        case let failure as BackendFailure: return .server(failure)
        case let failure as DeviceCore.Failure: return .core(failure.code)
        default: return .core(IDC_ERR_INTERNAL)
        }
    }

    private static func object(_ json: Data) throws -> [String: Any] {
        guard let object = try? JSONSerialization.jsonObject(with: json) as? [String: Any] else { throw Stop.core(IDC_ERR_INTERNAL) }
        return object
    }

    /// Overwrites the bytes with zeros.
    private static func wipe(_ data: inout Data) {
        data.resetBytes(in: 0..<data.count)
    }

    /// Runs `work`, which blocks while the core computes, off the main thread.
    private static func background<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await Task.detached(priority: .userInitiated, operation: work).value
    }

    /// The date in Taiwan (UTC+8), YYYY-MM-DD.
    nonisolated static func dateInTaiwan(_ time: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 8 * 3600) ?? .current
        let day = calendar.dateComponents([.year, .month, .day], from: time)
        return String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
    }
}
