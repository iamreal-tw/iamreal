import Foundation

/// The card proof as the screens see it: which screen is up, what it says
/// (`screen`), and what each button does (`perform`). It drives one
/// CardProofFlow at a time and turns what the flow returns and throws into
/// a Screen (Screens). It holds no certificate and no signature; the PIN
/// passes through it from the field to the flow.
///
/// Nothing here is saved by the system: no scene storage, no preferences.
/// An app the system ended starts again at the home screen.
@MainActor
final class CardProofModel: ObservableObject {
    struct Dependencies {
        var flow: CardProofFlow.Dependencies
        var copy: Copy
        /// The app's own sentences (design/copy/app.json).
        var appCopy: Copy
        /// The reminder to come back, which every card proof sets again.
        var reminders: Reminders
        /// The screen to choose the reminder's interval and time.
        var openSchedule: () -> Void
        var openSettings: () -> Void
        /// The site of this build: its pages are opened in the browser.
        var site: URL
        /// Opens an address outside the app: the browser, or the platform's app.
        var open: (URL) -> Void
        /// Puts text on the clipboard.
        var copyText: (String) -> Void
        /// The system's share sheet, with a text.
        var share: (String) -> Void
        /// Whether this phone can read a card at all.
        var canReadCards: () -> Bool = { true }
        /// What the server's lowest version says of this build, from the
        /// body of its config and the phone's clock (spec/min-app.md).
        var minApp: (_ config: Data, _ now: Date) -> MinApp = { _, _ in .ok }
        /// The app's page in the store; none in a build that has no such page yet.
        var storePage: URL?
        /// The feedback in the app (回報問題), with the server's request ID if a step stopped with one.
        var openFeedback: (String?) -> Void = { _ in }
        /// The island proof the phone keeps, which the home screen shows (KeptProofs); none: the home screen is always the introduction.
        var kept: KeptProofs?
        /// The server's requests of choosing a face; none: no faces are offered.
        var faces: FaceBackend?
    }

    /// How long a permit to choose a face lasts from the record (docs/api/card-proof.md, `card-face`).
    static let permitLifetime: TimeInterval = 30 * 60

    /// How long a PIN may stay in memory: from the moment it is taken from
    /// the field to the last time it goes to the card, five minutes at
    /// most (issue #133).
    static let pinLifetime: TimeInterval = 5 * 60

    @Published private var shown: Screen
    /// The screen that is up, with where it is in the card proof.
    private(set) var screen: Screen {
        get { shown }
        set {
            var next = newValue
            next.openedFromReminder = openedHome
            // The whole of 放到 Threads shown from the home screen, or on a day at the limit, is none of the steps.
            next.place = hangingKept || hangingFromLimit ? nil : route?.place(of: next.step)
            next.underWay = hangingFromLimit ? nil : underWay(on: next.step)
            shown = next
        }
    }
    /// What the PIN field holds. Emptied as soon as the PIN is handed on.
    @Published var pinText = "" {
        // A PIN is in memory from its first character: its five minutes start then.
        didSet { if oldValue.isEmpty, !pinText.isEmpty, pinDeadline == nil { startPINClock() } }
    }

    /// The sentences, for what every screen has above its blocks.
    var copy: Copy { deps.copy }

    private let deps: Dependencies
    private let screens: Screens
    private var flow: CardProofFlow?
    /// The body of GET /api/v1/config, asked for when the app opens.
    private var config: Data?
    private var configuring: Task<Data, Error>?
    /// The maintainer stopped taking card proofs, as the config last said
    /// (docs/api/card-proof.md, `paused`): step 1 says so in place of its
    /// button. Until the config answers, and when it does not: false, and
    /// step 2 asks again.
    private var paused = false
    /// What `config` answered when a card proof was last started
    /// (GET /api/v1/config?start), when it could be read: the card proofs
    /// that follow fall back on it when the server turns the `config` they
    /// ask away as too many (docs/api/card-proof.md, `config`).
    private var startConfig: Data?
    /// A card proof's button was pressed, and the server has not answered yet: what it is for, as pressed last.
    private var starting: Intent?
    /// The server turned the start away as too many: the home screen says so above
    /// its button, which stays, to be pressed again (card-proof.md, step 1,
    /// 人太多的時候).
    private var startTurnedAway = false
    /// The counts of the card proof to come or under way (Counts); its first count is `open`, as step 1 shows.
    private var attempt: Counts.Attempt?
    /// What the server's lowest version says of this build, as the config
    /// last said. Until the config answers: as if it were not too old.
    private var version = MinApp.ok
    /// When the PIN in memory is dropped whatever the card proof is at, and when its five minutes started.
    private var pinDeadline: Date?
    private var pinSince: Date?
    private var pinTimer: Task<Void, Never>?
    /// The card proof came back to the home screen after five minutes: it says so until the next one starts.
    private var idle = false
    /// The card proof done last withdrew every account: the home screen says so until the next one starts. Not kept on the phone.
    private var withdrawnNote: Notice?
    /// The card proof going on: what it is for, and the screens it goes through; nil on the home screen.
    private var route: Route?
    /// The step under way; tests wait for it.
    private(set) var work: Task<Void, Never>?

    private var name = ""
    /// The PIN between the button and the flow, and while another card
    /// than the one read is in the way: the tap is made again with it.
    private var pin: PIN?
    private var status: CardProofFlow.CardStatus?
    /// Which of step 4's screens is up, and what its fields hold.
    private var mode = Screens.AccountsMode.open
    private var typed: [String: String] = [:]
    private var consequence: CardProofFlow.Consequence?
    private var finished: (done: CardProofFlow.Done, single: String?)?
    /// Which of the steps after the record was sent is up.
    private var after = After.yours
    /// "重新放上連結" of step 4 on a day at the limit: 放到 Threads 個人檔案 is up, for the accounts the card declares now.
    private var hangingFromLimit = false
    /// "放到 Threads 個人檔案上" of the home screen: the same screen is up, for the island proof kept.
    private var hangingKept = false
    /// The demonstration of hanging the link is playing; it has played since its screen came up.
    private var demoPlaying = false
    private var demoPlayed = false
    /// The demonstration of step 2 is playing; it has played since the step came up.
    private var sensePlaying = false
    private var sensePlayed = false
    /// What step 2 shows: how far the list is, whether a tap is under way, why it stopped.
    private var reading: (reached: Int, running: Bool, stop: CardProofFlow.Stop?) = (0, false, nil)
    private var copied = false
    /// The app was opened from the reminder: step 1 says so until the card proof starts.
    private var fromReminder: FromReminder?
    /// How many times the notification opened the home screen (Screen.openedFromReminder).
    private var openedHome = 0
    private var reached = 0

    /// The screens after the record was sent: 你的島民證明, then 放到 Threads 個人檔案; or the one that says what was
    /// recorded when every account was withdrawn.
    private enum After { case yours, hang, withdrawn }

    // Choosing a face (#736, 定了的, 19 to 24) --------------------------------------------

    /// The permit the screens of faces choose with, and when it is over by
    /// the phone's clock (docs/api/card-proof.md, `card-face`): the one the
    /// record's answer gave, with the card it is for, or, from the home
    /// screen, the one the phone kept (#900), sent alone (`card` nil: the
    /// phone keeps no scoped ID). `kept`: what the phone keeps of it.
    private var permit: (value: String, card: CardProofFlow.FaceCard?, until: Date, kept: KeptProof.Permit?)?
    /// The list of faces, their thumbnails, and the card drawn with each face pressed.
    private let pictures: FacePictures
    /// With a card proof done: the face pressed, and its sending. Nil on the page opened from the home screen.
    private var choosing: FaceChoosing?
    /// The face only previewed on the page of faces without a permit, other than the card's.
    private var previewed: String?
    /// For the tests: nothing of the card is left once the page opened from the home screen is.
    var holdsFacePreviews: Bool { !pictures.previews.isEmpty }
    /// The face named before the card proof is being chosen: whatever the reason it was not, `notChanged` says so.
    private var choosingNamed = false
    private var notChanged = false
    /// A face pressed was not chosen because the permit was not taken (choosing again takes a card proof), or for any other reason.
    private var faceFailure: (code: String, requestID: String?)?
    private var permitLapsed = false
    /// The face chosen, for a phone that keeps no island proof.
    private var chosen: String?
    /// 下一步 was pressed, and waits until the server has the face pressed: the buttons wait.
    private var goingOn = false
    /// The page of faces is up: over 你的島民證明, or from the home screen.
    private var facesPage = false
    private var facesFromHome = false
    private var faceCategory: String?
    /// The card's records today and the limit of a day, asked for as the page of faces opened without a permit.
    private var faceToday: (proofs: Int, limit: Int)?
    private enum FromReminder {
        case asked
        /// "一週後再提醒我" was pressed.
        case snoozed(ReminderSettings)
    }

    init(_ deps: Dependencies) {
        self.deps = deps
        pictures = FacePictures(deps.faces, clock: deps.flow.clock)
        screens = Screens(copy: deps.copy, appCopy: deps.appCopy, host: deps.site.host ?? "", storePage: deps.storePage != nil)
        shown = Screen(step: .unavailable, blocks: [])
        screen = home()
        pictures.changed = { [weak self] in self?.redraw() }
        deps.reminders.observe { [weak self] in self?.redraw() }
        deps.kept?.observe { [weak self] in
            // Forgotten, or gone from the server: its card's certificate is not told of any more.
            if deps.kept?.proof == nil {
                deps.reminders.forgetCertificate()
                // Nor is a picture of it left on the page of faces opened from the home screen.
                if self?.finished == nil { self?.pictures.forgetPreviews() }
            }
            self?.redraw()
        }
    }

    /// The home screen pulled down: what the kept island proof says now,
    /// from the server (KeptProofs.refresh). The screen follows the kept
    /// proof: the card as it is now, or the introduction when it is gone.
    func refreshKept() async {
        await deps.kept?.refresh()
    }

    /// The app was opened from the reminder's notification: step 1, with
    /// its note on top until a card proof is done. A card proof under way
    /// is not dropped (a PIN may be in it): the note waits for step 1.
    /// Nor is a face being chosen, or the server yet to say which it has: the home screen would share the link of the face
    /// before (#879).
    func openedFromReminder() {
        fromReminder = .asked
        // Nor what was pressed and is on its way: the start of a card proof, or the reading that waits for the server.
        if choosing?.settled != false, !goingOn, finished != nil || (flow == nil && work == nil) {
            openedHome += 1
            goHome()
        } else {
            redraw()
        }
    }

    /// When the app opens: asks the server for its `config`, before any
    /// card is read.
    func open() {
        guard configuring == nil, config == nil else { return }
        let backend = deps.flow.backend
        let asked = Task { try await backend.config() }
        configuring = asked
        Task {
            let answer = try? await asked.value
            // Not when it was asked again meanwhile: the later answer says.
            guard self.configuring == asked else { return }
            // Kept for the card proof that follows; one that did not come is asked for again.
            if let answer { self.config = answer } else { self.configuring = nil }
            self.paused = answer.flatMap(CardProofFlow.paused) == true
            if let answer { self.version = self.deps.minApp(answer, self.deps.flow.clock()) }
            self.redraw()
        }
    }

    /// Step 1 asks the server for its config each time it opens, as the
    /// web page does (card-proof.md, step 1: the maintainer stopping card
    /// proofs is said before a card is read); the card proof that follows
    /// uses that answer. Not while an answer is still to come.
    private func askConfigAgain() {
        guard config != nil || configuring == nil else { return }
        config = nil
        configuring = nil
        open()
    }

    /// Whether a PIN is in memory, here or in the flow: for tests.
    var holdsPIN: Bool {
        (pin.map { !$0.isEmpty } ?? false) || (flow?.holdsPIN ?? false) || !pinText.isEmpty
    }

    /// What the cardholder typed in the field of `platform`.
    func type(_ text: String, on platform: String) {
        guard screen.step == .accounts, let status, !status.dailyLimit else { return }
        typed[platform] = text
        screen = accounts(status)
    }

    func perform(_ action: Action) {
        // Five minutes with the PIN in memory are over: back to the start, whatever was pressed.
        if dropPINIfItsTimeIsUp() { return }
        switch action {
        case .start(let intent):
            // Not from a screen that stands in the place of the home screen.
            guard deps.canReadCards(), !version.stops else { return }
            begin(intent)
        case .readAgain:
            reset()
            // The card was tapped once already: the demonstration is at rest, and plays again only by its button.
            sensePlayed = true
            screen = read(reached: 0, running: false, stop: nil)
        case .back: back()
        case .readCard: run { await self.readCard() }
        case .toPIN:
            screen = screens.pin(name: name, state: .waiting(nil))
        case .confirmCard: run { await self.confirmCard() }
        case .retryCardState: run { await self.retryCardState() }
        case .toConfirm: toConfirm()
        case .refresh:
            // The list as it is: nothing to type.
            if screen.step == .accounts, let status { confirm(Screens.listNow(status)) }
        case .withdraw:
            // The list without its accounts.
            if screen.step == .accounts, let status { confirm(Screens.listNow(status).mapValues { _ in "" }) }
        case .toSwitch: edit(.switching)
        case .editList: edit(.editing)
        case .backToDeclared: edit(.open)
        case .openStore: if let page = deps.storePage { deps.open(page) }
        case .findOffice: deps.open(Self.findOffice)
        case .howToApply: deps.open(Self.moica)
        case .openFAQ: deps.open(deps.site.appendingPathComponent("faq"))
        case .openPrivacy: deps.open(deps.site.appendingPathComponent("privacy"))
        case .declare: run { await self.declare() }
        case .signAgain: run { await self.signAndSubmit() }
        case .submitAgain: run { await self.submit() }
        case .restart: goHome()
        case .hangKept:
            guard flow == nil, finished == nil, deps.kept?.proof != nil else { return }
            hangingKept = true
            copied = false
            demoPlaying = false
            redraw()
        case .copyLink:
            guard let shortID = proofShown else { return }
            // Pressed is counted, whether or not the pasteboard took it; only after a card proof was done (spec/counts.md, `done_copy_link`).
            attempt?.afterDone("done_copy_link")
            deps.copyText(proofAddress(shortID).absoluteString)
            copied = true
            redraw()
        case .openProof:
            if let shortID = proofShown { deps.open(proofAddress(shortID)) }
        case .openSite: deps.open(deps.site)
        case .openProfile(let platform):
            // The account of the record sent, or the one the card declares now (step 4 on a day at the limit).
            let kept = deps.kept?.proof.map { [CardProofFlow.Account(platform: $0.platform, username: $0.account)] }
            let accounts = finished?.done.accounts ?? status.map(Screens.hangable) ?? (hangingKept ? kept : nil) ?? []
            let username = accounts.first(where: { $0.platform == platform })?.username
            if let username, let address = Platform.of(platform)?.profile(username) { deps.open(address) }
        case .shareOn(let platform):
            // The home screen's two buttons (card-proof.md, 分享到 Threads): not of a card proof, so not counted.
            if let kept = homeShared, kept.platform == platform, let address = Platform.of(platform)?.newPost(kept.text) { deps.open(address) }
        case .share:
            if let kept = homeShared { deps.share(kept.text) }
        case .preview(let platform): preview(platform)
        case .openSettings: deps.openSettings()
        case .report(let requestID): deps.openFeedback(requestID)
        case .pickFace(let code): pickFace(code)
        case .allFaces: openFacesPage()
        case .faceCategory(let code):
            guard facesPage else { return }
            faceCategory = code
            showFaces()
            redraw()
        case .useFace: useFace()
        case .afterYours: run { await self.afterYours() }
        case .adjustReminder: deps.openSchedule()
        case .answerReminder(let open):
            // The screen follows the reminder: its row in the place of the question.
            deps.reminders.answered()
            if open { deps.openSchedule() }
        case .hangFromLimit:
            guard screen.step == .accounts, let status, status.dailyLimit else { return }
            hangingFromLimit = true
            redraw()
        case .playDemo: playDemo(true)
        case .stopDemo: playDemo(false)
        case .snoozeReminder:
            run { await self.snoozeReminder() }
        }
    }

    /// The phone's map, searching for "戶政事務所": a map link, which Maps
    /// opens (https://developer.apple.com/library/archive/featuredarticles/iPhoneURLScheme_Reference/MapLinks/MapLinks.html).
    /// The app asks for no location; what is near is the map's to tell.
    /// Nothing of the card proof goes with it (design/copy/card-proof.md, step 1).
    static let findOffice = URL(string: "https://maps.apple.com/?q=%E6%88%B6%E6%94%BF%E4%BA%8B%E5%8B%99%E6%89%80")!
    /// MOICA's page on applying: who can apply, where and when, what to bring (card-proof.md, step 1).
    static let moica = URL(string: "https://moica.nat.gov.tw/rac.html")!
    // The screens that show the reminder ---------------------------------------------

    /// "一週後再提醒我", on step 1 or on the notification: step 1's note,
    /// if it is up, says when the reminder comes now.
    func snoozeReminder() async {
        await deps.reminders.snooze()
        if fromReminder != nil {
            fromReminder = deps.reminders.settings.map(FromReminder.snoozed)
        }
        redraw()
    }

    private func before() -> Screen {
        opened()
        // On the home screen no card proof goes on, and what the last one was for is over with it.
        route = nil
        return home()
    }

    /// The card proof is over, done or not: everything of it is dropped, and the home screen is up.
    private func goHome() {
        reset()
        askConfigAgain()
        screen = before()
    }

    /// The home screen as things are, with nothing sent: what `before` shows, and the model's first screen.
    private func home() -> Screen {
        // A phone that cannot read a card, a version that can no longer do a card proof: in the place of step 1.
        guard deps.canReadCards() else { return screens.noNFC() }
        if case .stop(let from) = version { return screens.tooOld(from: from) }
        var updateFrom: String?
        if case .okUntil(let from) = version { updateFrom = from }
        let reminderScreens = ReminderScreens(appCopy: deps.appCopy)
        let notice: Notice?
        switch fromReminder {
        case nil: notice = nil
        case .asked: notice = reminderScreens.fromNotification(snoozed: nil)
        case .snoozed(let settings): notice = reminderScreens.fromNotification(snoozed: settings)
        }
        // The home screen, in the place of step 1 (#736, 定了的, 2): what step 1 said, around the introduction or the kept card.
        let state = Screens.HomeState(
            notice: notice, paused: paused, updateFrom: updateFrom, idle: idle, withdrawn: withdrawnNote, busy: startTurnedAway, starting: starting != nil,
            reminder: reminderScreens.home(deps.reminders), today: Self.taiwanDay(deps.flow.clock()))
        return screens.home(deps.kept?.proof, state)
    }

    /// The day of `date` in Taiwan: the dates of the proof log are Taiwan's.
    static func taiwanDay(_ date: Date) -> Day {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei") ?? TimeZone(secondsFromGMT: 8 * 3600) ?? .current
        return Day(date, calendar: calendar)
    }

    // The counts -------------------------------------------------------------------------

    /// Step 1 shows: the first screen of a card proof (spec/counts.md,
    /// `open`). A new attempt, unless the one there has no card asked for
    /// yet: step 1 drawn again, also after its start was turned away, is
    /// the same screen.
    private func opened() {
        guard let counts = deps.flow.counts, attempt?.tapped ?? true else { return }
        attempt = counts.attempt()
        attempt?.step("open")
    }

    /// The attempt of the card proof going on: the one step 1 opened, or
    /// a new one if it has begun (a card proof started again from step 2).
    private func going() -> Counts.Attempt? {
        if let attempt, !attempt.begun { return attempt }
        attempt = deps.flow.counts?.attempt()
        return attempt
    }

    /// The card proof stopped before a flow had it: `stop`'s reason.
    private func stopped(_ stop: CardProofFlow.Stop) {
        if let reason = Counts.reason(of: stop) { going()?.stop(reason) }
    }

    // The start of a card proof ------------------------------------------------------------------

    /// A card proof for `intent`. Pressed again before the server answered (a row of the settings, opened from the
    /// home screen meanwhile), what was pressed last is what it is for.
    private func begin(_ intent: Intent) {
        let waiting = starting != nil
        guard waiting || work == nil else { return }
        starting = intent
        reset()
        screen = before()
        if !waiting { run { await self.start() } }
    }

    /// The start of a card proof: `config` asked with the mark of a start,
    /// the one request of a card proof the server counts against its
    /// site-wide limit (docs/api/card-proof.md, `config`; ADR-0026), before
    /// step 2. Turned away as too many, step 1 stays and says so; card
    /// proofs stopped, step 1 says that in place of its button. No answer, or
    /// another refusal: on to step 2, whose reading asks again.
    private func start() async {
        idle = false
        withdrawnNote = nil
        startTurnedAway = false
        screen = before()
        let answer: Data?
        do {
            answer = try await deps.flow.backend.config(start: true)
        } catch let failure as BackendFailure where failure.tooMany {
            startTurnedAway = true
            stopped(.server(failure))
            notStarted()
            return
        } catch {
            answer = nil
        }
        if let answer {
            if CardProofFlow.paused(answer) == true {
                paused = true
                stopped(.server(BackendFailure(code: "paused", requestID: nil)))
                notStarted()
                return
            }
            // Only what a card proof can start from is one to fall back on: the reading asks again in any case.
            startConfig = (try? CardProofFlow(deps.flow, config: answer)) != nil ? answer : nil
            version = deps.minApp(answer, deps.flow.clock())
            if version.stops {
                going()?.stop("app_too_old")
                notStarted()
                return
            }
        } else {
            startConfig = nil
        }
        // The reading asks config again, without the mark: asked now, while step 2 comes up.
        askConfigAgain()
        reset()
        route = starting.map(Route.init)
        starting = nil
        // The demonstration of where the card goes plays as the step comes up.
        sensePlaying = true
        screen = read(reached: 0, running: false, stop: nil)
    }

    /// The start did not go through: the home screen says why, whatever was opened from it meanwhile.
    private func notStarted() {
        starting = nil
        reset()
        screen = before()
    }

    // The PIN's five minutes ---------------------------------------------------------

    /// A PIN came into memory, in the field: from now it has five minutes.
    private func startPINClock() {
        let now = deps.flow.clock()
        pinSince = now
        pinDeadline = now.addingTimeInterval(Self.pinLifetime)
        pinTimer?.cancel()
        pinTimer = Task { [weak self] in
            // Until the PIN is gone: the system may hold the app meanwhile, and the phone's clock may be set.
            while !Task.isCancelled {
                guard let self, let left = self.pinTimeLeft else { return }
                if left <= 0 {
                    if self.dropPINIfItsTimeIsUp() { return }
                    // A tap or a request is under way: again when it has had time to end.
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                } else {
                    try? await Task.sleep(nanoseconds: UInt64(min(left, Self.pinLifetime) * 1_000_000_000))
                }
            }
        }
    }

    private func stopPINClock() {
        pinDeadline = nil
        pinSince = nil
        pinTimer?.cancel()
        pinTimer = nil
    }

    /// The seconds the PIN in memory still has; nil when no clock runs.
    /// None left as well when the phone's clock is before the moment the
    /// PIN was typed: a clock set back does not give the PIN more time.
    private var pinTimeLeft: TimeInterval? {
        guard let pinDeadline, let pinSince else { return nil }
        let now = deps.flow.clock()
        return now < pinSince ? 0 : pinDeadline.timeIntervalSince(now)
    }

    /// No PIN is in memory any more (it was sent the last time, or
    /// dropped): its clock stops, so that it is not counted against the
    /// next PIN typed.
    private func stopPINClockIfThePINIsGone() {
        if !holdsPIN { stopPINClock() }
    }

    /// Five minutes after a PIN came into memory and one still there: it
    /// is dropped with the card proof, and step 1 says why (card-proof.md,
    /// step 1, "app"). Not in the middle of a tap or a request: when that
    /// ends (`run`), and before the PIN goes to the card the last time
    /// (`declare`). True when it did so.
    @discardableResult
    private func dropPINIfItsTimeIsUp() -> Bool {
        guard work == nil else { return false }
        return dropPINNowIfItsTimeIsUp()
    }

    /// The same, also from inside the step under way.
    private func dropPINNowIfItsTimeIsUp() -> Bool {
        guard let left = pinTimeLeft, left <= 0 else { return false }
        guard holdsPIN else {
            stopPINClock()
            return false
        }
        attempt?.stop("idle")
        idle = true
        goHome()
        return true
    }

    /// The app is in front again.
    func cameBack() {
        // The system does not run the app's clock while it is held in the background.
        if dropPINIfItsTimeIsUp() { return }
        // The maintainer may have stopped card proofs, or resumed them, meanwhile.
        if flow == nil, onHome { askConfigAgain() }
    }

    /// The home screen is up, or the one in its place.
    private var onHome: Bool { screen.step == .home || screen.step == .unavailable }

    /// Step 2 as it is now, with its demonstration.
    private func read(reached: Int, running: Bool, stop: CardProofFlow.Stop?) -> Screen {
        reading = (reached, running, stop)
        if sensePlaying { sensePlayed = true }
        return screens.read(reached: reached, running: running, stop: stop, demoPlaying: sensePlaying, demoPlayed: sensePlayed)
    }

    /// The demonstration of the screen that is up (of where the card goes, of
    /// hanging the link) from its start, or at its last frame. The screen draws it; here is only which, for
    /// its one button.
    private func playDemo(_ playing: Bool) {
        // Step 2's, of where the card goes: not while a tap is under way.
        if screen.step == .read {
            guard !reading.running, sensePlaying != playing else { return }
            sensePlaying = playing
            if playing { sensePlayed = true }
            screen = read(reached: reading.reached, running: reading.running, stop: reading.stop)
            return
        }
        guard screen.step == .hang, demoPlaying != playing else { return }
        demoPlaying = playing
        if playing { demoPlayed = true }
        redraw()
    }

    /// The screen of the step that is up, after the record was sent.
    private func afterSending(_ finished: (done: CardProofFlow.Done, single: String?)) -> Screen {
        switch after {
        case .yours:
            var state = faceState()
            state.notes = screens.yoursNotes(finished.done)
            state.record = screens.yoursRecord(finished.done, single: finished.single)
            return screens.yours(state)
        case .hang:
            return screens.hang(finished.done, single: finished.single, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
        case .withdrawn:
            return screens.withdrawn(finished.done, single: finished.single)
        }
    }

    /// The reminder changed, the link was copied, or another step is up:
    /// the screen that shows it is drawn again.
    private func redraw() {
        // Gone meanwhile (the server has no such card any more): nothing to hang.
        if hangingKept, deps.kept?.proof == nil {
            hangingKept = false
            screen = before()
            return
        }
        if hangingKept, let kept = deps.kept?.proof {
            screen = screens.hangKept(kept, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
        } else if hangingFromLimit, let status {
            screen = screens.hangFromLimit(status, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
        } else if facesPage, facesFromHome || finished != nil {
            // Gone meanwhile, from the home screen: nothing to choose a face for.
            if facesFromHome, deps.kept?.proof == nil {
                leaveFacesForHome()
                screen = before()
            } else {
                screen = screens.facesPage(faceState())
            }
        } else if let finished {
            screen = afterSending(finished)
        } else if flow == nil, onHome {
            screen = before()
        }
    }

    // ---------------------------------------------------------------------------

    private func run(_ step: @escaping () async -> Void) {
        guard work == nil else { return }
        work = Task {
            await step()
            self.work = nil
            // The five minutes may have ended meanwhile.
            self.dropPINIfItsTimeIsUp()
        }
    }

    /// Drops the flow and every PIN in memory: the card signs nothing more in this card proof.
    private func dropPIN() {
        flow?.cancel()
        flow = nil
        stopPINClock()
        pin?.clear()
        pin = nil
        pinText = ""
    }

    /// Drops the card proof under way, and the PIN with it. What it was for stays, for the card to be read again;
    /// the home screen drops that too.
    private func reset() {
        dropPIN()
        route = route.map { Route($0.intent) }
        name = ""
        status = nil
        mode = .open
        typed = [:]
        consequence = nil
        finished = nil
        after = .yours
        hangingFromLimit = false
        hangingKept = false
        demoPlaying = false
        demoPlayed = false
        sensePlaying = false
        sensePlayed = false
        copied = false
        reached = 0
        permit = nil
        choosing = nil
        previewed = nil
        pictures.forgetPreviews()
        choosingNamed = false
        notChanged = false
        faceFailure = nil
        permitLapsed = false
        chosen = nil
        goingOn = false
        facesPage = false
        facesFromHome = false
        faceCategory = nil
        faceToday = nil
    }

    /// The page of faces opened from the home screen is left. Its previews are pictures of the card: left behind,
    /// they would outlive the island proof when it is forgotten in the settings (design/copy/privacy/).
    private func leaveFacesForHome() {
        facesPage = false
        facesFromHome = false
        permit = nil
        choosing = nil
        chosen = nil
        goingOn = false
        previewed = nil
        pictures.forgetPreviews()
        faceToday = nil
    }

    private func back() {
        // The page of faces (選好了, 上一步): 你的島民證明 again, or the home screen it was opened from. A face pressed
        // with a permit is chosen already; one only previewed is let go of (card-proof.md, 你的島民證明和卡面).
        if facesPage {
            if facesFromHome {
                // Once the server has the face chosen with the kept permit, as 下一步 of 你的島民證明 waits (#879): the home
                // screen never shows or shares the face before. Not chosen, the page stays, and says why or offers the update.
                // Pressed again with the reason on the page and no other face pressed, the page is left: without a
                // network it would never be. The home screen then shows what the phone keeps, pulled down for the server's.
                if let choosing, !choosing.settled, !(faceFailure != nil && !choosing.pending) {
                    guard !goingOn else { return }
                    goingOn = true
                    redraw()
                    Task {
                        let settled = await choosing.settle()
                        goingOn = false
                        guard facesPage, facesFromHome else { return }
                        if settled {
                            leaveFacesForHome()
                            screen = before()
                        } else {
                            redraw()
                        }
                    }
                    return
                }
                leaveFacesForHome()
                screen = before()
            } else {
                facesPage = false
                previewed = nil
                redraw()
            }
            return
        }
        // 放到 Threads 個人檔案 shown from step 4 on a day at the limit: step 4 again.
        if hangingFromLimit, let status {
            hangingFromLimit = false
            // Shown again by 重新放上連結, as it was the first time.
            copied = false
            demoPlaying = false
            demoPlayed = false
            screen = accounts(status)
            return
        }
        switch screen.step {
        case .read: goHome()
        case .pin:
            // Back to reading the card, which is read again.
            reset()
            sensePlaying = true
            screen = read(reached: 0, running: false, stop: nil)
        case .confirm:
            guard let status, (try? flow?.back()) != nil else { return }
            consequence = nil
            route?.outcome = nil
            // The screen the button was pressed on, its field as it was typed; an update, which went past step 4,
            // is shown what the card declares and what can be done with it.
            if route?.accounts == .skipped { route?.accounts = .declared }
            screen = accounts(status)
        // Nothing goes back once the record was sent.
        default: break
        }
    }

    private func proofAddress(_ shortID: String) -> URL {
        deps.site.appendingPathComponent("p").appendingPathComponent(shortID)
    }

    /// What the home screen's two buttons share of the kept island proof, and its platform; none off the home screen.
    private var homeShared: (platform: String, text: String)? {
        guard screen.home != nil, let kept = deps.kept?.proof, let text = screens.shared(kept, page: proofAddress(kept.shortID)) else { return nil }
        return (kept.platform, text)
    }

    /// The card whose page the screen links to: the record's; on step 4, and on what is shown from it, the card's whose
    /// state was read; the one kept, from the home screen.
    private var proofShown: String? {
        finished?.done.shortID ?? (screen.step == .accounts || hangingFromLimit ? status?.shortID : nil) ?? (hangingKept || screen.home != nil ? deps.kept?.proof?.shortID : nil)
    }

    // Tap 1 -------------------------------------------------------------------------

    /// The config: the one kept, or the one asked for when the app opened,
    /// or asked for now.
    private func askedConfig() async throws -> Data? {
        if let known = config { return known }
        open()
        guard let configuring else { return nil }
        let config = try await configuring.value
        self.config = config
        return config
    }

    private func readCard() async {
        reset()
        // The tap is on: the demonstration is at rest, and does not play again by itself.
        sensePlayed = true
        reached = 0
        screen = read(reached: 0, running: true, stop: nil)
        let attempt = going()
        attempt?.step("read")
        // The server first: the lowest version that may do a card proof is its to say.
        var config: Data
        do {
            guard let known = try await askedConfig() else { return }
            config = known
            if CardProofFlow.paused(config) == true {
                // An answer that said card proofs are stopped is asked again: the maintainer may have resumed since.
                self.config = nil
                configuring = nil
                guard let again = try await askedConfig() else { return }
                config = again
            }
        } catch let failure as BackendFailure where failure.tooMany && startConfig != nil {
            // Turned away as too many: the card proof goes on with the config of its start (docs/api/card-proof.md, `config`).
            configuring = nil
            config = startConfig!
        } catch {
            configuring = nil
            let failure = error as? BackendFailure ?? BackendFailure(code: "network", requestID: nil)
            stopped(.server(failure))
            screen = read(reached: 0, running: false, stop: .server(failure))
            return
        }
        // The server answered a config a card proof can start from.
        if CardProofFlow.takes(config) { attempt?.step("config") }
        // The lowest version, from the config this card proof will use: before any card is read.
        version = deps.minApp(config, deps.flow.clock())
        switch version {
        case .stop:
            attempt?.stop("app_too_old")
            // In the place of step 1 from now on.
            screen = before()
            return
        case .unreadable:
            // As a platform table that cannot be read: the card proof does not go on (ADR-0035).
            let stop = CardProofFlow.Stop.server(BackendFailure(code: "malformed_response", requestID: nil))
            stopped(stop)
            screen = read(reached: 0, running: false, stop: stop)
            return
        case .ok, .okUntil:
            break
        }
        let flow: CardProofFlow
        do {
            flow = try CardProofFlow(deps.flow, config: config, attempt: attempt)
        } catch CardProofFlow.Stop.server(let failure) where failure.code == "paused" {
            // Step 1 says so from now on.
            paused = true
            stopped(.server(failure))
            screen = read(reached: 0, running: false, stop: .server(failure))
            return
        } catch {
            let stop = error as? CardProofFlow.Stop ?? .state
            stopped(stop)
            screen = read(reached: 0, running: false, stop: stop)
            return
        }
        self.flow = flow
        reached = 1
        screen = read(reached: 1, running: true, stop: nil)
        do {
            name = try await flow.readCard { [weak self] progress in
                guard let self, self.flow === flow else { return }
                switch progress {
                case .certificatesRead: self.reached = 2
                case .certificateChecked: self.reached = 3
                }
                self.screen = self.read(reached: self.reached, running: true, stop: nil)
            }
            // The list ends with the CRL; the tree is built while the PIN is typed.
            try await flow.revocationChecked()
            guard self.flow === flow else { return }
            reached = 4
            screen = read(reached: 4, running: false, stop: nil)
        } catch CardProofFlow.Stop.card(.cancelled) {
            // The panel was closed: the step as before the button, no reason.
            guard self.flow === flow else { return }
            reached = 0
            screen = read(reached: 0, running: false, stop: nil)
        } catch {
            guard self.flow === flow else { return }
            screen = read(reached: reached, running: false, stop: error as? CardProofFlow.Stop ?? .state)
        }
    }

    // Tap 2 -------------------------------------------------------------------------

    private func confirmCard() async {
        await confirmCardOnce()
        // The PIN was refused or dropped: its five minutes are not the next PIN's.
        stopPINClockIfThePINIsGone()
    }

    private func confirmCardOnce() async {
        guard let flow else { return }
        // What goes to the card is what the field holds, and nothing when it is empty. While the field is shut the tap is made
        // again, with the PIN typed for it; what came into the field since is no PIN.
        let before = screen
        let pin: PIN
        if let kept = self.pin, !before.takesPIN {
            pin = kept
        } else {
            self.pin?.clear()
            pin = PIN(before.takesPIN ? pinText : "")
        }
        self.pin = nil
        pinText = ""
        guard !pin.isEmpty else {
            screen = screens.pin(name: name, state: .waiting(deps.copy("app_pin.need_pin")))
            return
        }
        // A PIN no card takes goes to no card: no tap, nothing used up.
        guard CardChannel.cardTakes(pin) else {
            pin.clear()
            screen = screens.pin(name: name, state: .waiting(deps.copy("app_pin.pin_format")))
            return
        }
        screen = screens.pin(name: name, state: .tapping)
        do {
            let status = try await flow.confirmCard(pin: pin) { [weak self] in
                guard let self, self.flow === flow else { return }
                self.screen = self.screens.pin(name: self.name, state: .signed)
            }
            guard self.flow === flow else { return }
            pinText = ""
            showAccounts(status)
        } catch {
            guard self.flow === flow else { return }
            // What came into the field while the tap was prepared or under way is no PIN.
            pinText = ""
            let stop = error as? CardProofFlow.Stop ?? .state
            let why = screens.message(stop, tap: 2)
            switch stop {
            case _ where stop.tooMany:
                // The card signed; the flow keeps the PIN for tap 3, and 再試一次 asks for the card's state again.
                screen = screens.pin(name: name, state: .retry(why))
            case .card(.pinIncorrect), .card(.channel), .card(.dropped(.sent)):
                // The flow dropped the PIN: it is typed again.
                screen = screens.pin(name: name, state: .waiting(why.first), stop: stop)
            case .card(.cancelled):
                // The panel was closed: the screen as before the button, no reason; the PIN is still here. Back in its field where
                // that is open, so that what goes to the card next is what the field holds.
                if before.takesPIN {
                    pinText = pin.text
                    pin.clear()
                    screen = screens.pin(name: name, state: .waiting(nil))
                } else {
                    self.pin = pin
                    screen = before
                }
            case .card(.otherCard), .card(.noTap), .card(.dropped):
                self.pin = pin
                screen = screens.pin(name: name, state: .tapAgain(why.first ?? ""))
            default:
                screen = screens.pin(name: name, state: .stopped(why), stop: stop)
            }
        }
    }

    /// 再試一次 of step 3: the card's state asked again, after the server
    /// turned it away as too many. Nothing is signed again.
    private func retryCardState() async {
        guard let flow else { return }
        // The PIN for the last tap is the flow's: one typed into the field meanwhile goes to no card, and is not kept.
        pinText = ""
        screen = screens.pin(name: name, state: .signed)
        do {
            let status = try await flow.retryCardState()
            guard self.flow === flow else { return }
            pinText = ""
            showAccounts(status)
        } catch {
            guard self.flow === flow else { return }
            pinText = ""
            let stop = error as? CardProofFlow.Stop ?? .state
            let why = screens.message(stop, tap: 2)
            if stop.tooMany {
                screen = screens.pin(name: name, state: .retry(why))
            } else {
                screen = screens.pin(name: name, state: .stopped(why), stop: stop)
            }
        }
        stopPINClockIfThePINIsGone()
    }

    /// Step 4, as it opens for the card's state and for what the card proof
    /// is for (card-proof.md, 4. 你的帳號): an update goes on to step 5, when
    /// the card declares an account to update; one that declares none is
    /// shown the fields to fill, as the first time.
    private func showAccounts(_ status: CardProofFlow.CardStatus) {
        // The card has had its 3 card proofs today: it signs nothing more in this card proof, so the PIN the flow keeps
        // for the last tap goes now, not when 回到開頭 is pressed (card-proof.md, 今天已經到了一天的上限).
        if status.dailyLimit { dropPIN() }
        self.status = status
        mode = .open
        typed = Screens.listNow(status)
        let updates = route?.intent.updates == true
        guard !status.dailyLimit else {
            route?.accounts = updates ? .skipped : .declared
            screen = accounts(status)
            return
        }
        guard typed.values.contains(where: { !$0.isEmpty }) else {
            route?.accounts = status.rows.contains { $0.current != nil } ? .declared : .fill
            screen = accounts(status)
            return
        }
        if updates {
            route?.accounts = .skipped
            confirm(typed)
            return
        }
        route?.accounts = .declared
        // With more than one platform, what the card declares first: which of them is the cardholder's to say.
        if Screens.onePlatform(status) != nil {
            switch route?.intent {
            case .switchAccount: open(.switching, status)
            case .withdraw: open(.withdrawing, status)
            default: break
            }
        }
        screen = accounts(status)
    }

    /// What `step` says the card proof is for. The card's own account once it is read, rather than the one the phone keeps;
    /// nothing when the card cannot do it: the day's limit, no switch left.
    private func underWay(on step: Screen.Step) -> UnderWay? {
        guard let route, route.saysPurpose(on: step), status?.dailyLimit != true else { return nil }
        if case .face(let code) = route.intent {
            // Which face, by the name the list gave it; a card with no account goes the way of a first card proof, and chooses no face.
            guard route.accounts != .fill, let name = pictures.list?.face(code)?.name else { return nil }
            return UnderWay(title: deps.copy("app_faces.under_way_title", ["face": name]), text: deps.copy("app_faces.under_way"), picture: pictures.thumbnails[code])
        }
        let threads = Platform.threads.id
        let row = status?.rows.first { $0.platform == threads }
        if route.intent == .switchAccount, row?.switchesLeft == 0 { return nil }
        guard let account = status == nil ? deps.kept?.proof?.account : row?.current else { return nil }
        return ReminderScreens(appCopy: deps.appCopy).underWay(route.intent, account: Platform.handle(threads, account))
    }

    // The list ----------------------------------------------------------------------

    private func accounts(_ status: CardProofFlow.CardStatus, errors: [String: String] = [:], message: String? = nil) -> Screen {
        screens.accounts(status, mode: mode, typed: typed, errors: errors, message: message)
    }

    /// Another of step 4's screens: "改成別的帳號" with an empty field,
    /// "修改帳號清單" and its 上一步 with the list as it is.
    private func edit(_ mode: Screens.AccountsMode) {
        guard screen.step == .accounts, let status, !status.dailyLimit else { return }
        open(mode, status)
        screen = accounts(status)
    }

    private func open(_ mode: Screens.AccountsMode, _ status: CardProofFlow.CardStatus) {
        self.mode = mode
        typed = Screens.listNow(status)
        if mode == .switching { typed = typed.mapValues { _ in "" } }
    }

    /// "下一步" of step 4: the list the fields make.
    private func toConfirm() {
        guard screen.step == .accounts, let status else { return }
        guard mode == .switching else { return confirm(typed) }
        // Withdrawing is the other action: an empty field goes nowhere.
        let empty = typed.filter { Platform.of($0.key)?.tidy($0.value).isEmpty ?? $0.value.isEmpty }
        if let platform = empty.keys.sorted().first {
            screen = accounts(status, errors: [platform: deps.copy("accounts.need_one")])
            return
        }
        confirm(typed)
    }

    /// To step 5 with `entries`, the account on each platform
    /// the screens offer; what is wrong with them stays on step 4.
    private func confirm(_ entries: [String: String]) {
        guard let flow, let status else { return }
        do {
            let consequence = try flow.choose(entries)
            self.consequence = consequence
            route?.outcome = Screens.outcome(consequence)
            screen = screens.confirm(status, consequence)
        } catch {
            show(error as? CardProofFlow.Stop ?? .state, in: status)
        }
    }

    /// What is wrong with the list, on the row it is about or under the list.
    private func show(_ stop: CardProofFlow.Stop, in status: CardProofFlow.CardStatus) {
        // An update that goes no further is on step 4, which it would have gone past.
        if route?.accounts == .skipped { route?.accounts = .declared }
        let why = screens.message(stop, tap: 2, recordsPerDay: status.recordsPerDay).first ?? ""
        switch stop {
        case .username(let platform), .blocked(_, let platform?):
            screen = accounts(status, errors: [platform: why])
        default:
            screen = accounts(status, message: why)
        }
    }

    private func preview(_ platform: String) {
        guard let flow, let status, let definition = Platform.of(platform) else { return }
        let username = definition.tidy(typed[platform] ?? "")
        guard !username.isEmpty else { return }
        do {
            try flow.checkFormat(of: username, on: platform)
        } catch {
            show(error as? CardProofFlow.Stop ?? .state, in: status)
            return
        }
        if let address = definition.profile(username) { deps.open(address) }
    }

    // Tap 3, the proof, the submission ---------------------------------------------------

    private func declare() async {
        guard let flow else { return }
        reached = 0
        screen = screens.progress(reached: 0, stop: nil)
        // What 你的島民證明 shows that is the same for every card: while the card signs and the proof is computed, so that it is here by then (#880).
        if route?.intent != .withdraw { Task { await pictures.prepare() } }
        do {
            try await flow.prepare()
        } catch {
            guard self.flow === flow else { return }
            screen = screens.progress(reached: 0, stop: error as? CardProofFlow.Stop ?? .state)
            return
        }
        guard self.flow === flow else { return }
        // The server took its time: the PIN does not go to the card past its five minutes.
        if dropPINNowIfItsTimeIsUp() { return }
        reached = 1
        await signAndSubmit()
    }

    private func signAndSubmit() async {
        guard let flow else { return }
        screen = screens.progress(reached: 1, stop: nil)
        do {
            try await flow.sign()
            guard self.flow === flow else { return }
            reached = 2
            screen = screens.progress(reached: 2, stop: nil)
            try await flow.prove()
            guard self.flow === flow else { return }
            reached = 3
        } catch {
            guard self.flow === flow else { return }
            screen = screens.progress(reached: reached, stop: error as? CardProofFlow.Stop ?? .state)
            return
        }
        await submit()
    }

    private func submit() async {
        guard let flow, let status else { return }
        screen = screens.progress(reached: 3, stop: nil)
        do {
            let done = try await flow.submit()
            guard self.flow === flow else { return }
            let single = Screens.onePlatform(status)
            // As the server recorded it, from here on.
            var route = self.route
            route?.outcome = Screens.outcome(done)
            reset()
            self.route = route
            fromReminder = nil
            // Set again from today, as last chosen.
            await deps.reminders.cardProofDone(
                validUntil: done.accounts.isEmpty ? nil : done.notAfter.flatMap(Screens.dateOfCertificateTime).flatMap(Day.init(iso:)))
            finished = (done, single)
            // Kept for the home screen, in the place of what was; then the rest of it asked for (#736, 定了的, 6 and 7).
            let asked = deps.kept.flatMap { kept in kept.keep(done) ? Task { await kept.refresh() } : nil }
            // Everything withdrawn: no card to show and no link to hang. The home screen says so; before it, what the
            // server recorded, when that is not what step 5 said (card-proof.md, 停用島民證明之後).
            if done.accounts.isEmpty {
                withdrawnNote = screens.withdrawnNote(single: single)
                if done.answer.mismatches.isEmpty {
                    goHome()
                } else {
                    after = .withdrawn
                    redraw()
                }
                return
            }
            if let value = done.answer.facePermit, let card = done.card {
                // Good until the moment the answer gave, which the phone keeps too; with none, half an hour, in memory only.
                let kept = KeptProofs.permit(of: done.answer)
                let until = kept.map { Date(timeIntervalSince1970: TimeInterval($0.expires)) } ?? deps.flow.clock().addingTimeInterval(Self.permitLifetime)
                permit = (value, card, until, kept)
            }
            choosing = faceChoosing(shortID: done.shortID, ordinal: done.answer.ordinal)
            after = .yours
            Task {
                await pictures.prepare()
                // The card's own image first.
                _ = await asked?.value
                guard let now = finished, now.done.shortID == done.shortID, after == .yours else { return }
                await pictures.previewRow(shortID: done.shortID, besides: faceCard?.face?.code)
            }
            // The face asked for before the card was read: chosen now, with the new permit (#736, 定了的, 22).
            if case .face(let face) = route?.intent {
                let choosing = choosing
                // Nothing else can be pressed meanwhile, 下一步 neither.
                goingOn = true
                choosingNamed = true
                choosing?.pick(face)
                _ = await choosing?.settle()
                choosingNamed = false
                goingOn = false
            }
            redraw()
        } catch {
            guard self.flow === flow else { return }
            screen = screens.progress(reached: 3, stop: error as? CardProofFlow.Stop ?? .state, submitFailed: flow.phase == .submitFailed, recordsPerDay: status.recordsPerDay)
        }
    }

    // Choosing a face ----------------------------------------------------------------

    /// The permit, while it lasts by the phone's clock.
    private var permitNow: (value: String, card: CardProofFlow.FaceCard?, until: Date, kept: KeptProof.Permit?)? {
        guard let permit, deps.flow.clock() < permit.until else { return nil }
        return permit
    }

    /// The card the faces are for: the record's, or the one kept, from the home screen.
    private var faceCard: (shortID: String, account: String, told: String?, face: KeptProof.Face?, image: Data?)? {
        let kept = deps.kept?.proof
        if let finished {
            guard let account = finished.done.accounts.first else { return nil }
            // The kept proof is this card's once its page was asked for (KeptProofs.keep, refresh).
            let mine = kept.flatMap { $0.shortID == finished.done.shortID && $0.ordinal == finished.done.answer.ordinal ? $0 : nil }
            let handle = Platform.handle(account.platform, account.username)
            let told = Platform.of(account.platform).map { screens.cardTold(platform: $0.name, account: handle, ordinal: finished.done.answer.ordinal, date: finished.done.date) }
            return (finished.done.shortID, handle, told, mine?.face, mine?.cardImage)
        }
        guard let kept else { return nil }
        let handle = Platform.handle(kept.platform, kept.account)
        let told = Platform.of(kept.platform).map { screens.cardTold(platform: $0.name, account: handle, ordinal: kept.ordinal, date: kept.lastCardProof) }
        return (kept.shortID, handle, told, kept.face, kept.cardImage)
    }

    private func faceState() -> Screens.FaceState {
        let card = faceCard
        var state = Screens.FaceState(image: card?.image, face: card?.face, account: card?.account ?? "")
        state.told = card?.told
        state.list = pictures.list
        state.listFailed = pictures.listFailed
        state.thumbnails = pictures.thumbnails
        let picked = choosing?.picked ?? previewed
        state.picked = picked
        state.preview = picked.flatMap { pictures.previews[$0] }
        state.previewLost = picked.map(pictures.previewsLost.contains) ?? false
        // The card of a card proof done just now is not of more than 90 days ago.
        state.stale = finished == nil && deps.kept?.proof.map { Screens.isStale($0.lastCardProof, today: Self.taiwanDay(deps.flow.clock())) } == true
        state.notChanged = notChanged
        state.expired = permitLapsed
        state.failure = faceFailure
        state.permit = permitNow != nil
        // What is kept is newer, where there is one: the server may have said another since.
        if let chosen, state.face == nil, let face = pictures.list?.face(chosen) {
            state.face = KeptProof.Face(code: face.code, name: face.name, credit: face.credit, creditURL: face.creditURL?.absoluteString)
            state.image = nil
        }
        // Chosen before its preview came: never the card with the face before under the name of the new one.
        if state.image == nil { state.image = state.face.flatMap { pictures.previews[$0.code] } }
        state.today = faceToday
        state.category = faceCategory
        state.goingOn = goingOn
        return state
    }

    /// The faces on the screen, or that will be when the list is here: their thumbnails before any other.
    private func showFaces() {
        guard let list = pictures.list else { return }
        guard facesPage else { return pictures.show(list.row) }
        pictures.show((list.categories.first { $0.code == faceCategory } ?? list.categories.first)?.faces ?? [])
    }

    /// Whether the screens of faces are up.
    private var facesShown: Bool {
        facesPage || (finished != nil && after == .yours)
    }

    /// The choosing of a face for the card of `shortID` and `ordinal`, with the permit. What the server was told is kept
    /// even when the screens are gone by the time it answers.
    private func faceChoosing(shortID: String, ordinal: Int?) -> FaceChoosing {
        let kept = deps.kept
        let backend = deps.faces
        let permit = permit
        let clock = deps.flow.clock
        return FaceChoosing(FaceChoosing.Options(
            permitted: { [weak self] in self?.permitNow != nil },
            choose: { code in
                guard let backend, let permit else { throw BackendFailure(code: "permit_unknown", requestID: nil) }
                do {
                    return try await backend.chooseFace(permit.card, permit: permit.value, face: code)
                } catch let failure as BackendFailure {
                    // Sent alone, a request a site that signs no permits cannot read: the permit is of no use there.
                    let alone = permit.card == nil && failure.code == "malformed"
                    // A permit the server takes no more is not kept (#900). Refused as expired before its moment by the
                    // phone's clock, it is of this face (a political one) or of the clock: the phone keeps it.
                    if let stored = permit.kept, alone || failure.code == "permit_unknown" || (failure.code == "permit_expired" && clock() >= permit.until) {
                        kept?.dropPermit(stored)
                    }
                    throw alone ? BackendFailure(code: "permit_unknown", requestID: failure.requestID) : failure
                }
            },
            chosen: { [weak self] code, version in
                let listed = self?.pictures.list?.face(code)
                let face = KeptProof.Face(code: code, name: listed?.name ?? "", credit: listed?.credit ?? "", creditURL: listed?.creditURL?.absoluteString)
                let image = self?.pictures.previews[code]
                self?.chosen = code
                kept?.chose(shortID: shortID, ordinal: ordinal, face: face, version: version, image: image)
                // Its name, or its image, is the server's to give.
                if listed == nil || image == nil { Task { await kept?.refresh() } }
            },
            // Nothing kept, nothing to share.
            ask: {
                guard let kept, kept.proof != nil else { return true }
                return await kept.refresh() != .failed
            },
            face: { [weak self] in self?.faceCard?.face?.code ?? self?.chosen },
            changed: { [weak self] in self?.redraw() },
            notChosen: { [weak self] why, code in
                guard let self else { return }
                if case .expired = why { self.permit = nil }
                switch why {
                case _ where self.choosingNamed: self.notChanged = true
                case .expired where self.facesPage:
                    // The page of faces offers the update now, the face pressed its preview (#902): nothing went wrong to say.
                    self.previewed = code == self.faceCard?.face?.code || code.isEmpty ? nil : code
                    self.askToday()
                case .expired:
                    self.permitLapsed = true
                case .failed(let code, let requestID): self.faceFailure = (code, requestID)
                }
                self.redraw()
            }))
    }

    /// The app is not in front any more: a face pressed is sent now, not once the presses stop.
    func leftFront() {
        choosing?.leaving()
    }

    /// A face pressed: with a permit it is the one chosen (FaceChoosing), on 你的島民證明 without one the screen says what
    /// choosing takes. On the page of faces without a permit it is only previewed: the page's button is the one that
    /// chooses, with a card proof; the card's own face again, the card as it is.
    private func pickFace(_ code: String) {
        guard facesShown, !goingOn, let card = faceCard, pictures.list?.face(code) != nil else { return }
        notChanged = false
        faceFailure = nil
        permitLapsed = false
        if facesPage, permitNow == nil {
            // Its time ran out with the page up: the page is drawn as it is without one.
            if permit != nil {
                permit = nil
                askToday()
            }
            previewed = code == card.face?.code ? nil : code
            redraw()
        } else {
            choosing?.pick(code)
        }
        guard code == previewed || code == choosing?.picked else { return }
        Task { await pictures.preview(shortID: card.shortID, code) }
        redraw()
    }

    /// 看全部 of 你的島民證明, 換一張卡面 of the home screen: the page of
    /// faces. Without a permit, the card's records today are asked for
    /// once (`card-page`): the page says before a card is read that it
    /// cannot be read again today (#736, 定了的, 23).
    private func openFacesPage() {
        if finished != nil {
            guard after == .yours, !goingOn else { return }
            facesFromHome = false
        } else {
            guard flow == nil, screen.home != nil, let kept = deps.kept, let proof = kept.proof else { return }
            facesFromHome = true
            previewed = nil
            pictures.forgetPreviews()
            notChanged = false
            faceFailure = nil
            permitLapsed = false
            chosen = nil
            // The permit the phone kept, while it is good (#900): a face pressed is chosen, with no card.
            permit = kept.permit(at: deps.flow.clock()).map { ($0.text, nil, Date(timeIntervalSince1970: TimeInterval($0.expires)), $0) }
            choosing = permit == nil ? nil : faceChoosing(shortID: proof.shortID, ordinal: proof.ordinal)
        }
        facesPage = true
        faceCategory = nil
        faceToday = nil
        showFaces()
        Task {
            await pictures.loadList()
            showFaces()
        }
        redraw()
        guard permitNow == nil else { return }
        askToday()
    }

    /// The card's records today, for the page of faces without a permit. Not had: the page says nothing of
    /// today, and the card proof's own screens stop at the limit.
    private func askToday() {
        guard let kept = deps.kept else { return }
        Task {
            let today = await kept.askToday()
            guard facesPage else { return }
            faceToday = today
            redraw()
        }
    }

    /// The page's button without a permit: the card proof that updates the
    /// island proof starts, and chooses the face previewed once it is done.
    private func useFace() {
        guard facesPage else { return }
        if let today = faceToday, today.proofs >= today.limit { return }
        guard let face = previewed, deps.canReadCards(), !version.stops else { return }
        guard let choosing, !choosing.settled else { return begin(.face(face)) }
        // The server has not said which face the card has since the last one failed: asked before 你的島民證明 is left, as 下一步 does.
        goingOn = true
        redraw()
        Task {
            let settled = await choosing.settle()
            goingOn = false
            redraw()
            // Not when the page was left meanwhile.
            if settled, facesPage { begin(.face(face)) }
        }
    }

    /// 下一步 of 你的島民證明: once the server has the face pressed, if one
    /// is, 放到 Threads 個人檔案 when an account is new or changed, or the home
    /// screen. It did not become the card's: the screen stays and says so.
    private func afterYours() async {
        guard finished != nil, after == .yours, !facesPage else { return }
        if let choosing, !choosing.settled {
            goingOn = true
            redraw()
            let settled = await choosing.settle()
            goingOn = false
            redraw()
            guard settled else { return }
        }
        guard route?.outcome == .changed else { return goHome() }
        after = .hang
        redraw()
    }
}

/// What the server's lowest version says of this build (spec/min-app.md).
enum MinApp: Equatable {
    /// The build is new enough.
    case ok
    /// Older than the lowest, before the day it starts on: a card proof
    /// goes on, and the app says from which day it cannot.
    case okUntil(String)
    /// Older than the lowest, on that day or after: no card, no PIN.
    case stop(String)
    /// The field cannot be read: the app does not go on either.
    case unreadable

    /// A card proof may not start.
    var stops: Bool {
        if case .stop = self { return true }
        return false
    }

    /// As the core reads the server's `config` for the build `build` of
    /// this app (DeviceCore.minApp). A build number that is not one, or an
    /// answer of the core's the app cannot read, is as a field it cannot
    /// read: the app does not go on.
    static func read(config: Data, build: String?, now: Date) -> MinApp {
        guard let build = build.flatMap(UInt32.init),
              let answer = try? DeviceCore.minApp(config: config, build: build, now: now),
              let verdict = try? JSONSerialization.jsonObject(with: answer) as? [String: Any]
        else { return .unreadable }
        switch (verdict["verdict"] as? String, verdict["from"] as? String) {
        case ("ok", _): return .ok
        case ("ok_until", let from?): return .okUntil(from)
        case ("stop", let from?): return .stop(from)
        default: return .unreadable
        }
    }
}
