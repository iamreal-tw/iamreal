import Foundation

/// One card proof, as a state machine without a screen: the card held to
/// the phone twice (issue #949), as on Android (flow/CardProof.kt):
///
///   readCard()        tap 1: the certificates, no PIN. The core chooses
///                     and checks the certificate; then the checks that
///                     need no signature start: a challenge, the CRL
///                     (downloaded and checked), the tree, the files a
///                     proof needs
///   revocationChecked()  returns when the CRL passed; the screen then
///                     goes on, while the tree is built
///   signBoth(pin, entries)
///                     the list is decided before the tap. When every check
///                     that needs no signature has passed: the date
///                     conditions again; the challenge of readCard(), or a
///                     new one (heldChallengeSeconds), dated today, in hand
///                     before the panel opens. Tap 2: the same card, then
///                     the PIN once; the card signs the scope string and the
///                     declaration code of that list. The core computes the
///                     scoped ID; the card's state; what the list does by it
///   retryCardState()  the card's state again, after the server turned it
///                     away as too many; nothing signed again
///   choose(entries)   the account typed on each platform offered: the list
///                     that would be sent and what it does (the core
///                     computes it). No request, no signature. `needsTap`
///                     when it is not the list the card signed
///   back()            from the consequence to the card's state again
///   signAgain(pin?)   tap 3, only for a list that is not the one signed:
///                     the same card, then the PIN; the declaration code of
///                     that list, with the same challenge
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
/// challenge is fetched before tap 2, the card's state after it.
///
/// In taps 2 and 3 the certificates are read again and the chosen one must
/// be among them before the PIN goes to the card (`CardFailure.otherCard`
/// otherwise; the step can be done again with the right card).
///
/// The core holds the order: it computes no scoped ID and writes no
/// request before its own checks passed (device-core/README.md). This
/// class only calls it in that order.
///
/// Where each value is:
///   PIN              from the caller, in a `PIN`; this flow's from
///                    signBoth() on, also while that waits for the network:
///                    cleared when the card may have counted it wrong, at
///                    pinDone(), and when the flow stops or is cancelled. A
///                    PIN the card refuses ends the flow. Never written anywhere
///   certificate,     from the card; the chosen certificate and the two
///   signatures       signatures stay here until the proof is made, the
///                    flow stops or is cancelled, or `heldSeconds` after tap
///                    2, then are overwritten; the core's copies go with its
///                    session
///   name             from the core's check of the certificate, returned
///                    to the caller for the screen; sent nowhere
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
        /// What was held longer than `heldSeconds`: the PIN, or, when no
        /// PIN was held any more, the signatures that waited for the
        /// confirmation.
        case heldTooLong(pin: Bool)
        /// A reason code of spec/device-checks.md, "The certificate";
        /// `date` is the certificate's time the reason is about
        /// (YYMMDDHHMMSS), when it has one.
        case certificate(problem: String, date: String?)
        /// A reason code of spec/device-checks.md for the CRL, or
        /// `revoked`; `days` is the CRL's age for `crl_stale`.
        case revocation(problem: String, days: Int?)
        /// The card's signature is not the certificate's over the message.
        case cardSignature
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

    /// What tap 1 has done, for the screen's list.
    enum Progress: Equatable {
        case certificatesRead
        case certificateChecked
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

    /// What tap 2 came to: the card's state, and what the list the card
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
        let username: String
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
                    username: kind["username"] as? String ?? "",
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
    private let config: Data
    private let platforms: Data
    private let knownPlatforms: Data
    private(set) var phase = Phase.start

    private var session: DeviceCore.Session?
    private var certificate: Secret?
    private var issuer = ""
    /// When the chosen certificate ends, to be compared with the reminder's day.
    private var notAfter: String?
    /// The CRL downloaded and checked; then that, the tree and the files.
    private var revocation: Task<Void, Error>?
    private var checks: Task<Void, Error>?
    private var files: DeviceCore.ProofFiles?
    private var pin: PIN?
    private var scopeSignature: Secret?
    private var codeSignature: Secret?
    private var cardState: Data?
    private var shortID = ""
    /// The scope string and scoped ID the card's state was asked with.
    private var faceCard: FaceCard?
    /// The list chosen: what the screen said of it, the list as it would be
    /// sent and the screen's rows, both as the core takes them.
    private var chosen: (consequence: Consequence, accounts: Data, rows: Data)?
    /// The list whose declaration code the card signed (`codeSignature`),
    /// with this challenge.
    private var signedAccounts: [Account]?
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
    /// When the card signed at tap 2: the wait for the confirmation counts from here, whatever comes between.
    private var firstSignedAt: HeldSince?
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
        self.config = config
        self.attempt = attempt
        guard let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any],
              let table = body["platforms"],
              let platforms = try? JSONSerialization.data(withJSONObject: table, options: [.fragmentsAllowed]),
              let paused = Self.paused(config)
        else { throw Stop.server(BackendFailure(code: "malformed_response", requestID: nil)) }
        if paused { throw Stop.server(BackendFailure(code: "paused", requestID: nil)) }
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
    var holdsPIN: Bool { pin.map { !$0.isEmpty } ?? false }

    /// The card signed at tap 2: what follows asks its state, or another signature, never tap 2 again.
    var signed: Bool { scopeSignature != nil }

    /// How long a PIN may stay on the phone, from its first character
    /// (issue #133), and the card's signatures, from tap 2 to the
    /// confirmation (issue #949): five minutes at most.
    static let heldSeconds: TimeInterval = 5 * 60

    /// In the last half minute of `heldSeconds` no tap begins, and a panel
    /// that still waits for a card is closed (issue #947): a card that came
    /// before can sign to the end, since the system ends a tap about 20
    /// seconds after the card is there (issue #89). The same on Android
    /// (flow/CardProof.kt, `LAST_TAP_MS`).
    static let lastTapSeconds: TimeInterval = 30

    /// Whether what may be held for `left` more seconds is to be dropped
    /// now, and the card proof with it: its time is over, or a panel
    /// `waits` for a card that could not be read to the end any more.
    static func over(_ left: TimeInterval?, waits: Bool) -> Bool {
        left.map { $0 <= (waits ? lastTapSeconds : 0) } ?? false
    }

    /// A panel is up, or about to be, and no card came yet.
    private(set) var waitsForCard = false

    /// The seconds that what this flow holds may still be held: its PIN,
    /// and its signatures; nil when it holds neither.
    var heldFor: TimeInterval? {
        let now = deps.moment
        return [holdsPIN ? pin?.typedAt : nil, firstSignedAt].compactMap { $0?.left(of: Self.heldSeconds, at: now) }.min()
    }

    // Tap 1 -------------------------------------------------------------------

    /// Reads the card and has the core choose and check its certificate.
    /// Returns the name on it, for the screen before the PIN. The checks
    /// that need no signature go on after it returns (`checksDone`).
    func readCard(_ progress: @escaping (Progress) -> Void) async throws -> String {
        try await counted { try await self.readCardSteps(progress) }
    }

    private func readCardSteps(_ progress: @escaping (Progress) -> Void) async throws -> String {
        try expect(.start)
        var certificates: [Data]
        do {
            certificates = try await deps.card.tap(.readCertificates) { try await $0.certificates() }
        } catch {
            dropped(error, tap: 1)
            let stop = Self.stop(error)
            // Nothing is held yet: a tap that did not happen, was closed or lost the card is made again (Screens.tapsAgain);
            // any other ends the card proof, and step 2 starts a new one.
            if Screens.tapsAgain(stop) { throw stop }
            throw fail(stop)
        }
        defer { for i in certificates.indices { Self.wipe(&certificates[i]) } }
        try live()
        attempt?.step("certificates")
        progress(.certificatesRead)
        do {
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
            guard let chosen = result["chosen"] as? Int, certificates.indices.contains(chosen),
                  let name = result["name"] as? String, let issuer = result["issuer"] as? String
            else { throw Stop.core(IDC_ERR_INTERNAL) }
            self.session = session
            self.issuer = issuer
            notAfter = result["not_after"] as? String
            certificate = Secret(certificates[chosen])
            attempt?.step("certificate")
            progress(.certificateChecked)
            phase = .checking
            let revocation = Task { try await self.checkRevocation(session, issuer: issuer) }
            self.revocation = revocation
            checks = Task {
                do {
                    try await revocation.value
                    try await self.buildTree(session, issuer: issuer)
                    // Every check that needs no signature has passed.
                    self.attempt?.step("checked")
                } catch {
                    // Counted when it fails, as on the web page; the flow stops on it when the screen waits for it.
                    if !self.cancelled, self.phase != .stopped, let reason = Counts.reason(of: Self.stop(error)) {
                        self.attempt?.stop(reason)
                    }
                    throw error
                }
            }
            return name
        } catch {
            throw fail(error)
        }
    }

    /// The challenge asked for before the CRL's index (#553) is the one the
    /// card signs if tap 2 is made less than this after it was asked for,
    /// on the same date in Taiwan; otherwise signBoth() asks for a new one
    /// before the tap. The panel waits for a card
    /// up to a minute, and the confirmation comes at most `heldSeconds`
    /// after tap 2, so the challenge is at most about 9 minutes old when the
    /// proof is made, of the 10 the server takes it for (spec/challenge.md):
    /// about 1 is left for the proof and the submission. As on Android.
    static let heldChallengeSeconds: TimeInterval = 3 * 60

    /// A challenge, asked for before the CRL's index is (#553): the server
    /// accepts the root of the second newest CRL only for a challenge
    /// issued before it learned of the newest, or at most 2 minutes after
    /// (spec/revocation-tree.md, "Who checks what"). A challenge asked for
    /// before the phone read the index is that, whenever the list changes
    /// after. Any failure leaves none: signBoth() asks then, as it would
    /// have. The core checks it when it is used, before tap 2.
    private func askEarly() async -> Held? {
        let askedAt = deps.clock()
        let day = Self.dateInTaiwan(askedAt)
        guard let challenge = try? await deps.backend.challenge() else { return nil }
        return Held(challenge: challenge, askedAt: askedAt, day: day)
    }

    /// The challenge of readCard(), if it was asked for less than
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

    /// The first of the checks that need no signature: the CRL of the
    /// certificate's issuer, and that the certificate is not on it. Before
    /// it, a challenge (askEarly).
    private func checkRevocation(_ session: DeviceCore.Session, issuer: String) async throws {
        held = await askEarly()
        try live()
        let from = Date()
        let unavailable = Stop.revocation(problem: "crl_unavailable", days: nil)
        guard let index = try? await deps.backend.crlIndex() else { throw unavailable }
        let choice = try Self.object(try session.chooseCRL(index: index))
        guard choice["ok"] as? Bool == true, let sha256 = choice["sha256"] as? String else {
            throw Stop.revocation(problem: choice["problem"] as? String ?? "crl_unavailable", days: nil)
        }
        guard let crl = try? await deps.backend.crl(sha256: sha256) else { throw unavailable }
        let (config, highest) = (config, deps.crlNumbers.highest(for: issuer))
        let checked = try Self.object(try await Self.background { try session.checkCRL(crl, config: config, highest: highest) })
        if let highest = checked["highest_after"] as? String { deps.crlNumbers.remember(highest, for: issuer) }
        guard checked["ok"] as? Bool == true else {
            throw Stop.revocation(problem: checked["problem"] as? String ?? "crl_unavailable", days: checked["days"] as? Int)
        }
        attempt?.took("crl", seconds: Date().timeIntervalSince(from))
        attempt?.step("crl")
    }

    /// The rest of them, while the cardholder types the PIN: the tree and
    /// the certificate's path in it, and the files a proof needs.
    private func buildTree(_ session: DeviceCore.Session, issuer: String) async throws {
        let from = Date()
        try await Self.background { try session.buildTree() }
        attempt?.took("tree", seconds: Date().timeIntervalSince(from))
        attempt?.step("tree")
        let files = try deps.proofFiles(issuer)
        do {
            try await Self.background { try session.checkArtifacts(files) }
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

    /// Returns when the CRL passed and the certificate is not on it;
    /// throws why not, and the flow stops. The other checks go on.
    func revocationChecked() async throws {
        try await counted { try await self.revocationCheckedSteps() }
    }

    private func revocationCheckedSteps() async throws {
        try expect(.checking)
        do {
            try await revocation?.value
        } catch {
            throw fail(error)
        }
        try live()
    }

    /// Returns when every check that needs no signature has passed; throws
    /// the first that did not, and the flow stops.
    private func checksDone() async throws {
        do {
            try await checks?.value
        } catch {
            throw fail(error)
        }
        try live()
    }

    // Tap 2: the card signs the scope string and the declaration code -----------------

    /// `entries` is the list decided before the tap: the account typed on
    /// each platform, or "" for none. The card signs the scope string and
    /// the declaration code of that list, at one tap with the PIN sent
    /// once; then the card's state, and what the list does by it.
    ///
    /// `pin` is this flow's from here on. A PIN the card refuses ends the
    /// flow (#949). Another card, no card or a card that left leaves the
    /// step to be done again: with the same PIN where it did not go to a
    /// card that may have counted it wrong, with a PIN typed again
    /// otherwise; and so does the server turning the challenge away as too
    /// many, before the tap. `signed` is called when the card has signed
    /// and can be taken away.
    func signBoth(pin: PIN, entries: [String: String], signed: () -> Void) async throws -> Signed {
        attempt?.step("pin")
        return try await counted { try await self.signBothSteps(pin: pin, entries: entries, signed: signed) }
    }

    private func signBothSteps(pin: PIN, entries: [String: String], signed: () -> Void) async throws -> Signed {
        guard phase == .checking, scopeSignature == nil else {
            pin.clear()
            throw Stop.state
        }
        // From now on whatever ends the flow clears it, also while this waits for the network.
        hold(pin)
        // Nothing is signed, and no request carries the scoped ID, before these pass.
        try await checksDone()
        let list = Self.list(of: entries)
        let (scope, code, challenge): (Data, Data, String)
        do {
            // The certificate and the CRL again, on today's date: the card may have been read before midnight.
            try stillValid(at: deps.clock())
            if let kept = usableHeld() {
                challenge = kept
            } else {
                let askedAt = deps.clock()
                challenge = try await deps.backend.challenge()
                held = Held(challenge: challenge, askedAt: askedAt, day: Self.dateInTaiwan(askedAt))
            }
            try live()
            try checkChallenge(challenge)
            scope = try DeviceCore.scopeString(deps.proofLog)
            code = try DeviceCore.declarationCode(deps.proofLog, accounts: try Self.json(list), challenge: Data(challenge.utf8))
        } catch let failure as BackendFailure where failure.tooMany {
            // Too many people: nothing was signed and the PIN was not sent. Called again, this asks for a challenge again.
            try live()
            throw Stop.server(failure)
        } catch {
            throw fail(error)
        }
        attempt?.step("challenge")
        self.challenge = challenge

        var signatures = try await withPIN(pin, tap: 2) { try await $0.signTwo(scope, code, pin: $1) }
        defer {
            Self.wipe(&signatures.0)
            Self.wipe(&signatures.1)
        }
        try live()
        scopeSignature = Secret(signatures.0)
        codeSignature = Secret(signatures.1)
        signedAccounts = list
        intended = entries
        // The wait for the confirmation starts now.
        firstSignedAt = deps.moment
        signed()
        return try await signedNow()
    }

    /// The card's state asked again, after the server turned it away as
    /// too many (signBoth): the card signed already and the PIN is kept, so
    /// nothing is signed again. The wait for the confirmation still counts
    /// from tap 2.
    func retryCardState() async throws -> Signed {
        try await counted {
            try self.expect(.cardStateTurnedAway)
            try self.checkHeld()
            return try await self.signedNow()
        }
    }

    /// The card's state, and what the list of tap 2 does by it.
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
        cardState = state
        keptUnknown = status.rows.compactMap { row in row.known ? nil : row.current.map { Account(platform: row.platform, username: $0) } }
        phase = .statusKnown
        attempt?.step("state")
        return status
    }

    // A tap with the PIN -------------------------------------------------------------

    /// The PIN of the next tap; the one before it, if another, is cleared.
    private func hold(_ pin: PIN) {
        if self.pin !== pin { self.pin?.clear() }
        self.pin = pin
    }

    /// No tap follows with this PIN: it is not needed again. The signatures
    /// stay until the proof, the end of the flow, or `heldSeconds` after tap 2.
    func pinDone() {
        pin?.clear()
        pin = nil
    }

    /// Tap 2 or 3: the card must hold the certificate chosen in tap 1, or
    /// the PIN is not sent. Then `signing` has it sign, with a copy of the
    /// PIN for this tap: a panel can wait for a card longer than the PIN may
    /// be held, and the card proof can be given up meanwhile, so both are
    /// looked at again once a card came. A PIN the card refuses, a card that takes none, and
    /// what cannot be tapped again end the flow; otherwise the same tap can
    /// be made again, with this PIN unless the card may have counted it
    /// wrong (it is then cleared).
    private func withPIN<T>(_ pin: PIN, tap: Int, _ signing: @escaping (CardConnection, PIN) async throws -> T) async throws -> T {
        guard let certificate else { throw fail(Stop.state) }
        try mayBeSent(pin)
        if Self.over(heldFor, waits: true) { throw fail(Stop.heldTooLong(pin: holdsPIN)) }
        waitsForCard = true
        defer { waitsForCard = false }
        var refusal: PINRefusal?
        // Why the PIN was not sent though a card came: a tap ends with a CardFailure, whatever its body threw.
        var withheld: Error?
        do {
            let result = try await deps.card.tap(.sign) { connection in
                self.waitsForCard = false
                var now = try await connection.certificates()
                defer { for i in now.indices { Self.wipe(&now[i]) } }
                do {
                    try self.mayBeSent(pin)
                } catch {
                    withheld = error
                    throw error
                }
                guard now.contains(where: { $0 == certificate.bytes }) else { throw CardFailure.otherCard }
                let handed = pin.copy()
                defer { handed.clear() }
                do {
                    return try await signing(connection, handed)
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
            case .channel where tap == 2:
                // The PIN went nowhere, but it is typed again all the same: the phone could not talk to this card, and the
                // screen says to use a computer instead.
                pinDone()
            case .otherCard, .firstGeneration, .noTap, .cancelled, .dropped(.notSent):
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
        guard !pin.isEmpty else { throw Stop.card(.cancelled) }
    }

    /// What is held has been held too long (`heldSeconds`): the flow is over.
    private func checkHeld() throws {
        if heldFor == 0 { throw fail(Stop.heldTooLong(pin: holdsPIN)) }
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
                switchesLeft: row["switches_left"] as? Int ?? 0)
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
        if let typed { hold(typed) }
        try checkHeld()
        guard let pin, !pin.isEmpty else { throw Stop.state }
        let code: Data
        do {
            try stillValid(at: deps.clock())
            try checkChallenge(challenge)
            code = try DeviceCore.declarationCode(deps.proofLog, accounts: chosen.accounts, challenge: Data(challenge.utf8))
        } catch {
            throw fail(error)
        }
        var signature = try await withPIN(pin, tap: 3) { try await $0.sign(code, pin: $1) }
        defer { Self.wipe(&signature) }
        try live()
        codeSignature?.wipe()
        codeSignature = Secret(signature)
        signedAccounts = chosen.consequence.accounts
    }

    /// The confirmation: the proof of the two signatures the card made, and
    /// the record's fields, made by the core. The certificate and the
    /// signatures are overwritten when it returns.
    func prove() async throws {
        try await counted { try await self.proveSteps() }
    }

    private func proveSteps() async throws {
        // Only the list the card signed is sent.
        guard phase == .chosen, !needsTap else { throw Stop.state }
        attempt?.step("confirmed")
        try checkHeld()
        guard let session, let files, let chosen, let challenge, let scopeSignature, let codeSignature else { throw fail(Stop.state) }
        // Confirmed in time: nothing waits for the cardholder from here on.
        pinDone()
        firstSignedAt = nil
        phase = .proving
        // What the list does is not worked out again after midnight: since
        // version 3 of the record rules (ADR-0018) no event rule reads the
        // date, and a new day only lifts the day's limit.
        let from = Date()
        do {
            // The certificate, the CRL and the challenge again, on today's date: the card may have signed before midnight.
            try stillValid(at: deps.clock())
            try checkChallenge(challenge)
            let accounts = chosen.accounts
            let body: Data
            do {
                body = try await Self.background {
                    try session.recordsRequest(files, accounts: accounts, challenge: Data(challenge.utf8), scopeSignature: scopeSignature.bytes, declarationCodeSignature: codeSignature.bytes)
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
    func submit() async throws -> Done {
        try await counted { try await self.submitSteps() }
    }

    private func submitSteps() async throws -> Done {
        guard phase == .submitting || phase == .submitFailed else { throw Stop.state }
        guard let submission, let chosen, let challenge else { throw fail(Stop.state) }
        // The same record again, after a submission that did not get through.
        if phase == .submitFailed { attempt?.resubmitted() }
        phase = .submitting
        let response: Data
        do {
            response = try await deps.backend.submit(deps.counts?.deviceID().map { Self.withDeviceID(submission, $0) } ?? submission)
        } catch let failure as BackendFailure where failure.code == "network" || failure.tooMany {
            try live()
            phase = .submitFailed
            throw Stop.server(failure)
        } catch {
            throw fail(error)
        }
        do { try live() } catch { throw fail(error) }
        phase = .done
        self.submission = nil
        attempt?.step("done")
        return Done(
            date: String(challenge.prefix(10)),
            shortID: shortID,
            accounts: chosen.consequence.accounts,
            expected: chosen.consequence.rows,
            answer: Answer.read(response, rows: chosen.rows),
            notAfter: notAfter,
            card: faceCard)
    }

    /// Drops everything. The flow cannot continue.
    func cancel() {
        cancelled = true
        end()
    }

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

    /// The core takes `challenge`: in its one spelling, and dated today in
    /// Taiwan by the device's clock. The record is dated the challenge's
    /// date, and the core makes a proof only for a challenge it took; after
    /// midnight it checks the date conditions again too. Anything else stops
    /// the flow, and before a tap, before the PIN goes to the card.
    private func checkChallenge(_ challenge: String) throws {
        guard let session else { throw Stop.state }
        let taken = try Self.object(try session.checkChallenge(now: deps.clock(), challenge: Data(challenge.utf8)))
        if taken["ok"] as? Bool == true { return }
        switch taken["problem"] as? String {
        case "challenge_malformed": throw Stop.server(BackendFailure(code: "challenge_malformed", requestID: nil))
        case "challenge_not_today": throw Stop.challengeNotToday
        default: throw Self.dateStop(taken)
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
        revocation?.cancel()
        checks?.cancel()
        revocation = nil
        checks = nil
        dropSecrets()
        cardState = nil
        chosen = nil
        challenge = nil
        held = nil
        submission = nil
        notAfter = nil
    }

    /// The PIN, the certificate, the signatures, and the core's session
    /// with its own copies.
    private func dropSecrets() {
        pinDone()
        firstSignedAt = nil
        signedAccounts = nil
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
