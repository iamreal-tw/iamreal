import Foundation
import SwiftUI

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
        var purchases: FacePurchases? = nil
        var accountDisplay: ((String) async -> OwnerDisplay)? = nil
        /// Keeps the phone from locking by itself: while a card is read and what it signed goes on its way.
        var keepAwake: (Bool) -> Void = { _ in }
    }

    /// How long a permit to choose a face lasts from the record (docs/api/card-proof.md, `card-face`).
    static let permitLifetime: TimeInterval = 30 * 60

    @Published private var shown: Screen
    /// The screen that is up, with where it is in the card proof.
    private(set) var screen: Screen {
        get { shown }
        set {
            var next = newValue
            next.homeAnew = homeAnew
            // The whole of 放到 Threads shown from the home screen, or on a day at the limit, is none of the steps.
            next.place = hangingKept || hangingFromLimit ? nil : route?.place(of: next.step)
            next.underWay = hangingFromLimit ? nil : underWay(on: next.step)
            shown = next
        }
    }
    struct DisplayTarget: Hashable {
        let attempt: ObjectIdentifier
        let account: String
    }

    @Published private var ownerDisplay: [DisplayTarget: OwnerDisplay] = [:]
    private var checkingDisplay: Set<DisplayTarget> = []

    var displayTarget: DisplayTarget? {
        guard deps.accountDisplay != nil, let flow else { return nil }
        let threads = Platform.threads
        let chosen = consequence?.accounts.first { $0.platform == threads.id }?.username
        let account: String?
        switch screen.step {
        case .confirm: account = chosen
        case .pin:
            if status != nil {
                account = chosen
            } else if route?.intent.fillsFirst == true {
                account = threads.tidy(typed[threads.id] ?? "")
            } else {
                account = published?.account
            }
        default: return nil
        }
        guard let account, KeptProofs.isAccount(account) else { return nil }
        return DisplayTarget(attempt: ObjectIdentifier(flow), account: account)
    }

    func lookupOwnerDisplay(retry: Bool = false) {
        guard let target = displayTarget, let flow, let load = deps.accountDisplay,
              !checkingDisplay.contains(target),
              retry ? ownerDisplay[target] == .unavailable : ownerDisplay[target] == nil else { return }
        checkingDisplay.insert(target)
        ownerDisplay.removeValue(forKey: target)
        Task { [weak self] in
            let answer = await load(target.account)
            guard let self, self.flow === flow else { return }
            self.checkingDisplay.remove(target)
            self.ownerDisplay[target] = answer
        }
    }

    /// Display notices decorate the screen without changing the card proof's steps or actions.
    var displayScreen: Screen {
        var result = screen
        if let target = displayTarget {
            if let display = ownerDisplay[target] {
                if let key = display.notice(scopedID: flow?.displayScopedID) {
                    var blocks: [Block] = [.strong(copy(key))]
                    if display == .unavailable {
                        blocks.append(.buttons([Button(label: copy("progress.retry"), action: .retryOwnerDisplay)]))
                    } else {
                        blocks.append(.small(copy("display_stop.replacement_card")))
                    }
                    let insert = result.blocks.firstIndex { if case .pinField = $0 { return true }; return false }
                    result.blocks.insert(contentsOf: blocks, at: insert ?? result.blocks.endIndex)
                }
            } else {
                for index in result.buttons.indices where Self.publishesOrSigns(result.buttons[index].action) {
                    result.buttons[index].enabled = false
                }
            }
        }
        if screen.step == .hang, !hangingFromLimit, hangingKept || finished != nil,
           let display = deps.kept?.display {
            result.blocks = display.blocks(copy)
        }
        return result
    }

    private static func publishesOrSigns(_ action: Action) -> Bool {
        action == .toRead || action == .confirmCard || action == .declare
    }

    /// What the PIN field holds: until the card has signed, also while 感應卡片 is up, whose 上一步 leads back to it. Changed
    /// before that, it is another PIN, whatever its characters.
    @Published var pinText = "" {
        didSet {
            guard pinText != oldValue, screen.step == .pin, status == nil else { return }
            pin?.clear()
            pin = nil
        }
    }

    /// The sentences, for what every screen has above its blocks.
    var copy: Copy { deps.copy }

    private let deps: Dependencies
    private var screens: Screens
    private var flow: CardProofFlow?
    /// The body of GET /api/v1/config, asked for when the app opens.
    private var config: Data?
    private var configuring: Task<Data, Error>?
    /// The maintainer stopped taking card proofs, as the config last said
    /// (docs/api/card-proof.md, `paused`): step 1 says so in place of its
    /// button. Until the config answers, and when it does not: nil, and
    /// the start asks again.
    private var pauseReason: Screens.PauseReason?
    /// What `config` answered when a card proof was last started
    /// (GET /api/v1/config?start), when it could be read: the card proofs
    /// that follow, and the rest of that start, fall back on it when the server turns the `config` they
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
    /// Why the card proof before ended on the home screen, or did not start: what it held was held too long, the card refused the PIN, the
    /// server could not be asked. Said until the next one starts.
    private var ended: Notice?
    private var showInterruptedProof: Bool
    /// The card proof done last withdrew every account: the home screen says so until the next one starts. Not kept on the phone.
    private var withdrawnNote: Notice?
    /// The card proof done last left an account: what it did, which the home screen says that day until the next one starts, and
    /// whether its card is still to be put down (CardLanding). Not kept on the phone.
    private var justFinished: Screens.JustFinished?
    private var cardLands = false
    /// The card proof going on: what it is for, and the screens it goes through; nil on the home screen.
    private var route: Route?
    /// The step under way; tests wait for it.
    private(set) var work: Task<Void, Never>? {
        didSet { deps.keepAwake(work != nil && flow != nil) }
    }
    /// Which step `work` is: one that was broken off says nothing of the next.
    private var workNumber = 0

    /// The PIN taken from the field, the flow's as well from the tap on,
    /// which clears it when it may not be sent again: not cleared, the tap
    /// is made again with it.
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
    /// The demonstration of 感應卡片 is playing; it has played since the screen came up.
    private var sensePlaying = false
    private var sensePlayed = false
    /// What 感應卡片, the first screen of a first island proof, shows.
    private var cardState = Screens.CardState.waiting
    /// A card is at the phone, or was, at the tap under way.
    private var cardCame = false
    /// What 用自然人憑證簽署 says an update makes public: only that is sent without a confirmation.
    private var published: (account: String, date: String, shortID: String)?
    /// What the card proof was for before 用這張卡取得島民證明 made it a new card's: 上一步 of its confirmation goes back to that.
    private var cameFor: Intent?
    private var copied = false
    /// The app was opened from the reminder: step 1 says so until the card proof starts.
    private var fromReminder: FromReminder?
    /// How many times the home screen came up with a note on top it is to be read from (Screen.homeAnew).
    private var homeAnew = 0
    /// How many items of 感應卡片's list are done.
    private var reached = 0
    /// When the confirmation came up, by the clock that only goes forward.
    private var confirmShown: TimeInterval?

    /// The screens after the record was sent: for a card that had no account, 選一張卡面; then, unless the account is the one it
    /// had, 放到 Threads 個人檔案. Before them, what was recorded where it is not what the confirmation said. `going`: none of them yet,
    /// and the list of the submission stays; `withdrawn`: the one that says what was recorded when every account was withdrawn.
    private enum After { case going, recorded, yours, hang, withdrawn }
    /// How long the home screen waits for the card's new image at most, in seconds: the card put down there is the new one. The
    /// test site takes about 2 (#1015).
    private static let cardImageSeconds = 5.0
    /// How many times the card was asked for after a record or another face, and the answer is not all here yet.
    private var askingForCard = 0

    // Choosing a face (#736, 定了的, 19 to 24) --------------------------------------------

    /// The permit the screens of faces choose with, and when it is over by
    /// the phone's clock (docs/api/card-proof.md, `card-face`): the one the
    /// record's answer gave, with the card it is for, or, from the home
    /// screen, the one the phone kept (#900), sent alone (`card` nil: the
    /// phone keeps no scoped ID). `kept`: what the phone keeps of it.
    private var permit: (value: String, card: CardProofFlow.FaceCard?, until: Date, kept: KeptProof.Permit?)?
    /// The list of faces, their thumbnails, and the card drawn with each face pressed.
    private let pictures: FacePictures
    /// The sending of the face chosen. Nil on the page opened from the home screen without a permit.
    private var choosing: FaceChoosing?
    /// The face only previewed on the page of faces, other than the card's.
    private var previewed: String?
    /// A linked face uses the public thumbnail until the holder asks for a preview.
    private var previewedFromLink = false
    /// A listed face brought to the introduction, until the first face picker opens.
    private var faceLinkForFirstPicker: String?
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
    /// 下一步 or 換成這一張 was pressed, or 看全部 with a face of the row not sent yet, and waits until the server has it: the buttons wait.
    private var goingOn = false
    /// The page of faces is up: over 你的島民證明, or from the home screen.
    private var facesPage = false
    private var facesFromHome = false
    private var faceCategory: String?
    /// The card's records today and the limit of a day, asked for as the page of faces opened without a permit.
    private var faceToday: (proofs: Int, limit: Int)?
    /// Link entry waits for a choice in the app before a daily-limit check.
    private var faceTodayDeferred = false
    private var supportOpen = false
    private var supportFace: String?
    /// The catalogue may refresh while an update is under way; a paid choice must still carry its receipt.
    private var updatingPaidProduct: String?
    private var retryingPaidFace: (code: String, product: String)?
    private enum FromReminder {
        case asked
        /// "一週後再提醒我" was pressed.
        case snoozed(ReminderSettings)
    }

    init(_ deps: Dependencies) {
        self.deps = deps
        showInterruptedProof = deps.flow.interruptedProof?.consume() == true
        pictures = FacePictures(deps.faces, clock: deps.flow.clock)
        screens = Screens(copy: deps.copy, appCopy: deps.appCopy, host: deps.site.host ?? "", storePage: deps.storePage != nil)
        shown = Screen(step: .unavailable, blocks: [])
        screen = home()
        pictures.changed = { [weak self] in self?.redraw() }
        deps.purchases?.changed = { [weak self] in
            guard let self else { return }
            if self.onHome, self.deps.kept?.proof != nil { self.pictures.show(self.homeFaceCodes()) }
            self.redraw()
        }
        deps.reminders.observe { [weak self] in self?.redraw() }
        deps.kept?.observe { [weak self] in
            guard let self else { return }
            // Forgotten, or gone from the server: its card's certificate is not told of any more.
            if self.deps.kept?.proof == nil {
                self.deps.reminders.forgetCertificate()
                // Nor is a picture of it left on the page of faces opened from the home screen.
                if self.finished == nil { self.pictures.forgetPreviews() }
                CardPicture.forget()
            }
            self.redraw()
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
        if choosing?.settled != false, !goingOn, (finished != nil && after != .going) || (flow == nil && work == nil) {
            homeAnew += 1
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
            self.pauseReason = answer.flatMap(Screens.PauseReason.fromConfig)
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

    /// Whether a PIN is in memory, here or in the flow.
    var holdsPIN: Bool {
        keptPIN != nil || (flow?.holdsPIN ?? false) || !pinText.isEmpty
    }

    /// The PIN of the tap for another list is one typed again for it, the one the card accepted gone: until the card signed, it is
    /// the field's (card-proof.md, 確認和進行中). False for the one kept since the tap.
    private var typedForThird = false

    /// The app was left while a tap with the PIN, or what comes before or after it, was under way: the PIN is gone, whatever it stops at.
    private var leftWithPIN = false

    /// The PIN typed before, when the tap can be made again with it.
    private var keptPIN: PIN? { pin.flatMap { $0.isEmpty ? nil : $0 } }

    /// Whether the card's signatures are in memory: for tests.
    var holdsSignatures: Bool { flow?.signed ?? false }

    /// What the cardholder typed in the field of `platform`.
    func type(_ text: String, on platform: String) {
        guard screen.step == .accounts, work == nil else { return }
        if beforePIN {
            typed[platform] = text
            screen = accountsBefore()
        } else if let status, !status.dailyLimit {
            typed[platform] = text
            screen = accounts(status)
        }
    }

    func perform(_ action: Action) {
        // The signatures have been held for five minutes: back to the start, whatever was pressed.
        if flow?.expireIfHeldTooLong() == true { return }
        switch action {
        case .dismissInterruptedProof:
            showInterruptedProof = false
            redraw()
        case .start(let intent):
            // Not from a screen that stands in the place of the home screen.
            guard deps.canReadCards(), !version.stops else { return }
            begin(intent)
        case .newCard:
            guard work == nil, flow == nil, deps.canReadCards(), !version.stops else { return }
            showInterruptedProof = false
            reset()
            screen = screens.newCard()
        case .getWithThisCard: getWithThisCard()
        case .pinAgain: run { await self.pinAgain() }
        case .back: back()
        case .readFirst: run { await self.readFirst() }
        case .otherCard:
            guard screen.step == .card, work == nil, let flow else { return }
            flow.forgetCard()
            toCard()
        case .toAccount:
            guard screen.step == .card, work == nil, flow?.cardRead == true else { return }
            fillFirst(route?.intent ?? .get, account: typed[Platform.threads.id] ?? "")
        case .toRead: toRead()
        case .readCard: run { await self.readCard() }
        case .confirmCard: run { await self.confirmCard() }
        case .retryCardState: run { await self.retryCardState() }
        case .toConfirm: toConfirm()
        case .refresh:
            // The list as it is: nothing to type.
            if let status { confirm(Screens.listNow(status)) }
        case .withdraw:
            // The list without its accounts.
            if let status { confirm(Screens.listNow(status).mapValues { _ in "" }) }
        case .toSwitch: edit(.switching)
        case .editList: edit(.editing)
        case .backToDeclared: edit(.open)
        case .openStore: if let page = deps.storePage { deps.open(page) }
        case .findOffice: deps.open(Self.findOffice)
        case .howToApply: deps.open(Self.moica)
        case .openFAQ: deps.open(deps.site.appendingPathComponent("faq"))
        case .openPrivacy: deps.open(deps.site.appendingPathComponent("privacy"))
        case .openTerms: deps.open(deps.site.appendingPathComponent("terms"))
        case .openDisplayTerms:
            var terms = URLComponents(url: deps.site.appendingPathComponent("terms"), resolvingAgainstBaseURL: false)
            terms?.fragment = "display"
            if let page = terms?.url { deps.open(page) }
        case .retryOwnerDisplay: lookupOwnerDisplay(retry: true)
        case .retryKeptDisplay: Task { await refreshKept() }
        case .declare: declare()
        case .submitAgain: run { await self.submit() }
        case .restart: finish()
        case .cardLanded:
            cardLands = false
            redraw()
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
            // Opening Threads from home is not counted (spec/counts.md).
            if let kept = homeShared, kept.platform == platform, let address = Platform.of(platform)?.newPost(kept.text) { deps.open(address) }
        case .share:
            if let kept = homeShared {
                deps.flow.counts?.shareSheetPressed()
                deps.share(kept.text)
            }
        case .preview(let platform): preview(platform)
        case .openSettings: deps.openSettings()
        case .report(let requestID): deps.openFeedback(requestID)
        case .pickFace(let code): pickFace(code)
        case .allFaces: openFacesPage()
        case .homeFace(let code):
            guard screen.home != nil, pictures.list?.face(code) != nil else { return }
            openFacesPage()
            pickFace(code)
        case .openSupport(let code): openSupport(code)
        case .supportDetails:
            guard supportOpen else { return }
            deps.open(deps.site.appendingPathComponent("support"))
        case .buyFace(let code): buySupportFace(code)
        case .useSupportFace(let code): useSupportFace(code)
        case .restorePurchases:
            guard supportOpen, let purchases = deps.purchases else { return }
            Task { await purchases.restore() }
        case .refundFace(let code):
            guard supportOpen, let product = pictures.list?.face(code)?.productID, let purchases = deps.purchases else { return }
            Task { await purchases.refund(product) }
        case .faceCategory(let code):
            guard facesShown else { return }
            faceCategory = code
            showFaces()
            redraw()
        case .chooseFace: chooseFace()
        case .useFace: useFace()
        case .useFirstFace: useFirstFace()
        case .afterRecorded:
            guard finished != nil, after == .recorded else { return }
            run { await self.afterRecorded() }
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
        if let did = finished.flatMap({ Screens.finished($0.done) }) {
            justFinished = Screens.JustFinished(did: did, on: Self.taiwanDay(deps.flow.clock()), others: finished.map { screens.othersOnHome($0.done) } ?? [])
            cardLands = cardIsHere
        }
        reset()
        updatingPaidProduct = nil
        askConfigAgain()
        screen = before()
    }

    /// The home screen as things are, with nothing sent: what `before` shows, and the model's first screen.
    private func home() -> Screen {
        // A phone that cannot read a card, a version that can no longer do a card proof: in the place of step 1.
        var unavailable: Screen?
        if !deps.canReadCards() {
            unavailable = screens.noNFC()
        } else if case .stop(let from) = version {
            unavailable = screens.tooOld(from: from)
        }
        if var unavailable {
            if deps.purchases != nil { unavailable.supportEntry = screens.supportEntry }
            return unavailable
        }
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
            notice: notice, pauseReason: pauseReason, updateFrom: updateFrom, ended: ended, withdrawn: withdrawnNote, finished: justFinished, cardLands: cardLands, busy: startTurnedAway, starting: starting != nil,
            reminder: reminderScreens.home(deps.reminders), today: Self.taiwanDay(deps.flow.clock()), display: deps.kept?.display,
            interruptedProof: showInterruptedProof)
        var home = screens.home(deps.kept?.proof, state)
        if let purchases = deps.purchases {
            home.supportEntry = screens.supportEntry
            if let proof = deps.kept?.proof {
                let store = purchases.display
                home.homeFaceTiles = homeFaceCodes().compactMap { code in
                    guard let face = pictures.list?.face(code) else { return nil }
                    let inUse = proof.face?.code == code
                    return FaceTile(code: code, name: face.name, thumbnail: pictures.thumbnails[code], picked: inUse,
                                    action: .homeFace(code), badge: inUse ? deps.copy("faces.in_use") : nil,
                                    purchaseLabel: screens.purchaseLabel(face, store, today: state.today))
                }
            }
        }
        return home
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
    /// the same screen. Drawn again while the server is asked to let a card
    /// proof start, it is that card proof's, which keeps its attempt.
    private func opened() {
        guard let counts = deps.flow.counts, attempt?.tapped ?? true else { return }
        if starting != nil, let attempt, !attempt.begun { return }
        attempt = counts.attempt()
        attempt?.step("open")
    }

    /// The attempt of the card proof going on: the one step 1 opened, or
    /// a new one if it has begun (a card proof started again from the PIN).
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
    private var recoveringCard: String?
    private var redactedCard: String?

    private func showRedacted(_ card: String?, left: Int) {
        reset()
        redactedCard = card
        screen = screens.redactedCurrent(switchesLeft: left)
    }

    private func begin(_ intent: Intent, paidProduct: String? = nil) {
        if let kept = deps.kept?.proof, kept.redacted == true, let left = kept.switchesLeft {
            switch intent {
            case .update, .face:
                showInterruptedProof = false
                showRedacted(kept.shortID, left: left)
                return
            default: break
            }
        }
        if screen.step == .redacted {
            recoveringCard = redactedCard
        } else if intent == .switchAccount {
            recoveringCard = redactedCard
        } else {
            recoveringCard = nil
        }
        let waiting = starting != nil
        guard waiting || work == nil else { return }
        showInterruptedProof = false
        screens.retryingRedactedAccount = intent == .switchAccount && (screen.step == .confirm || screen.step == .redacted)
        starting = intent
        updatingPaidProduct = paidProduct
        reset()
        screen = before()
        if !waiting { run { await self.start() } }
    }

    /// The start of a card proof, all of it on the home screen: `config` asked with the mark of a start,
    /// the one request of a card proof the server counts against its
    /// site-wide limit (docs/api/card-proof.md, `config`; ADR-0026), then what
    /// `connect` asks. Turned away as too many, step 1 stays and says so; card
    /// proofs stopped, step 1 says that in place of its button; what else
    /// stops it is said on top of step 1. No answer to the first, or
    /// another refusal: `connect` asks again.
    private func start() async {
        ended = nil
        withdrawnNote = nil
        justFinished = nil
        cardLands = false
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
            if let reason = Screens.PauseReason.fromConfig(answer) {
                // A config asked for before this start may still be coming.
                config = answer
                configuring = nil
                pauseReason = reason
                stopped(.server(BackendFailure(code: "paused", requestID: nil)))
                notStarted()
                return
            }
            // Only what a card proof can start from: without it, it is asked for again.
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
        // The card proof's, just answered. With none, asked for again without the mark.
        if let startConfig {
            config = startConfig
            configuring = nil
        } else {
            askConfigAgain()
        }
        let flow: CardProofFlow
        do {
            flow = try await connect()
        } catch {
            if let stop = error as? CardProofFlow.Stop {
                if stop.tooMany {
                    startTurnedAway = true
                } else if !Screens.isPaused(stop) {
                    ended = screens.notStartedNote(stop)
                    homeAnew += 1
                }
            }
            notStarted()
            return
        }
        reset()
        take(flow)
        flow.recoveringCard = recoveringCard
        recoveringCard = nil
        route = starting.map(Route.init)
        starting = nil
        begin(account: "")
    }

    /// The flow of the card proof that begins.
    private func take(_ flow: CardProofFlow) {
        self.flow = flow
        flow.heldExpired = { [weak self, weak flow] in
            guard let self, let flow, self.flow === flow else { return }
            self.dropWork()
            self.flow = nil
            self.endOnHome(.heldTooLong)
        }
        flow.cardCame = { [weak self, weak flow] in
            guard let self, let flow, self.flow === flow else { return }
            self.cardCame = true
            if self.screen.step == .read { self.screen = self.read(.running(reached: self.reached)) }
            if self.screen.step == .card { self.screen = self.card(.running(reached: self.reached)) }
        }
        // The work that brought it goes on.
        deps.keepAwake(false)
    }

    /// The first screen of a card proof for what was pressed.
    private func begin(account: String) {
        switch route?.intent {
        case .get:
            typed = [Platform.threads.id: account]
            toCard()
        case .newCard:
            // Most keep their account: filled in, and can be changed.
            typed = [Platform.threads.id: account.isEmpty ? deps.kept?.proof?.account ?? "" : account]
            toCard()
        case .switchAccount: fillFirst(.switchAccount, account: account)
        default: toPIN()
        }
    }

    /// The start did not go through: the home screen says why, whatever was opened from it meanwhile.
    private func notStarted() {
        starting = nil
        reset()
        screen = before()
    }

    /// This version can no longer do a card proof: the home screen says so (`version`).
    private struct TooOld: Error {}

    /// A new card proof, as far as it goes without a card or a PIN: the
    /// server's `config`, whether it takes card proofs, the lowest version
    /// that may do one, the platforms, and a challenge (CardProofFlow.connect).
    /// Throws a `Stop`, or `TooOld`.
    private func connect() async throws -> CardProofFlow {
        let attempt = going()
        attempt?.step("read")
        do {
            let config: Data
            do {
                config = try await askedConfig()
            } catch let failure as BackendFailure where failure.tooMany && startConfig != nil {
                // Turned away as too many: the card proof goes on with the config of its start (docs/api/card-proof.md, `config`).
                configuring = nil
                config = startConfig!
            } catch {
                configuring = nil
                throw CardProofFlow.Stop.server(error as? BackendFailure ?? BackendFailure(code: "network", requestID: nil))
            }
            // The server answered a config a card proof can start from.
            if CardProofFlow.takes(config) { attempt?.step("config") }
            version = deps.minApp(config, deps.flow.clock())
            switch version {
            case .stop: throw TooOld()
            // As a platform table that cannot be read: the card proof does not go on (ADR-0035).
            case .unreadable: throw CardProofFlow.Stop.server(BackendFailure(code: "malformed_response", requestID: nil))
            case .ok, .okUntil: break
            }
            // Step 1 says so from now on.
            pauseReason = Screens.PauseReason.fromConfig(config)
            let flow = try CardProofFlow(deps.flow, config: config, attempt: attempt)
            // A challenge, which the first screen does not wait for.
            flow.connect()
            return flow
        } catch let stop as CardProofFlow.Stop {
            if let reason = Counts.reason(of: stop) { attempt?.stop(reason) }
            throw stop
        } catch {
            attempt?.stop("app_too_old")
            throw error
        }
    }

    /// How much of the app the cardholder sees (IamrealApp, the scene's phase).
    enum Seen {
        case front
        /// Something of the system's is over it, the NFC panel too, or it is one of the cards of the app switcher.
        case covered
        /// Another app or the home screen is in its place, or the phone is locked.
        case gone

        init(_ phase: ScenePhase) {
            switch phase {
            case .active: self = .front
            case .background: self = .gone
            default: self = .covered
            }
        }
    }

    func seen(_ seen: Seen) {
        switch seen {
        case .front: cameBack()
        case .covered: break
        case .gone: dropPINOnLeaving()
        }
    }

    /// The app was left or the phone locked: the PIN goes at once (issue #947), whatever the
    /// system does with the app from here on. A tap under way is broken off, its panel closed. Before the card has signed, 感應卡片 goes back to
    /// the PIN's screen; there the field is empty, and nothing is said of a PIN that was kept. The card's signatures stay, for their five minutes.
    private func dropPINOnLeaving() {
        // An update has no confirmation: left before its record was handed over, it is not sent.
        // `direct` by itself: the proof made, the flow has dropped the signatures, and the record is not handed over yet.
        if signsDirectly, let flow, !flow.handedOver, route?.direct == true || (flow.signed && (status == nil || screen.step == .confirm)) { return giveUpLeft() }
        guard holdsPIN else { return }
        flow?.forgetPIN()
        pin?.clear()
        pin = nil
        dropField()
        if work != nil {
            leftWithPIN = true
        } else if screen.step == .pin || screen.step == .read, flow?.signed != true || status != nil {
            toPIN()
        }
    }

    /// What the card signed is made public without a confirmation, if the card is as 用自然人憑證簽署 says.
    private var signsDirectly: Bool { published != nil }

    /// The app was left before an update was sent: it is over, and the home screen says so.
    private func giveUpLeft() {
        dropWork()
        ended = screens.leftNote()
        goHome()
    }

    /// The app is in front again.
    func cameBack() {
        // The system does not run the app's clock while it is held in the background, nor while the phone sleeps: what is left
        // is counted from now.
        if flow?.expireIfHeldTooLong() == true { return }
        // The system's panel covered the confirmation, or another app did: it is seen only now.
        if screen.step == .confirm { confirmShown = deps.flow.elapsed() }
        // The maintainer may have stopped card proofs, or resumed them, meanwhile.
        if flow == nil, onHome { askConfigAgain() }
        if supportOpen || facesShown || (onHome && deps.kept?.proof != nil) { refreshPurchaseOwnership() }
    }

    /// The home screen is up, or the one in its place.
    private var onHome: Bool { screen.step == .home || screen.step == .unavailable }

    /// The tap of 用自然人憑證簽署, as it is now.
    private func read(_ state: Screens.ReadState) -> Screen { screens.read(state, list: tapList, came: cardCame) }

    private var tapList: Screens.TapList {
        if signsDirectly { return .publishes }
        return flow?.cardRead == true ? .signs : .all
    }

    /// 感應卡片, the first screen of a first island proof, as it is now, with its demonstration.
    private func card(_ state: Screens.CardState) -> Screen {
        cardState = state
        if sensePlaying { sensePlayed = true }
        return screens.card(state, came: cardCame, demoPlaying: sensePlaying, demoPlayed: sensePlayed)
    }

    /// The settings have 我換了新的自然人憑證, and this card proof did not come from there.
    private var saysNewCard: Bool { deps.kept?.proof != nil && route?.intent != .newCard }

    /// An update, or one for another face, signed by a card that is not the one of the island proof kept, whatever its accounts are.
    private func signedByAnotherCard(_ status: CardProofFlow.CardStatus) -> Bool {
        guard let intent = route?.intent, intent.isUpdate, let kept = deps.kept?.proof else { return false }
        return status.shortID != kept.shortID
    }

    private func toCard() {
        sensePlaying = true
        screen = card(.waiting)
    }

    /// 感應卡片 and 再感應一次 of that screen: the card is read and checked, without a PIN.
    private func readFirst() async {
        guard screen.step == .card, let flow, flow.phase == .start else { return }
        version = deps.minApp(flow.config, deps.flow.clock())
        if version.stops {
            attempt?.stop("app_too_old")
            return goHome()
        }
        sensePlaying = false
        sensePlayed = true
        cardCame = false
        reached = 0
        screen = card(.running(reached: 0))
        do {
            let name = try await flow.readCard { [weak self] _ in
                guard let self, self.flow === flow else { return }
                self.reached = 2
                self.screen = self.card(.running(reached: 2))
            }
            guard self.flow === flow else { return }
            screen = card(.read(name))
        } catch {
            guard self.flow === flow else { return }
            let stop = error as? CardProofFlow.Stop ?? .state
            if stop == .card(.cancelled) { return screen = card(.waiting) }
            screens.newCardInSettings = saysNewCard
            // A certificate refused: the card was read, and stopped at its check.
            if reached == 0, case .certificate = stop { reached = 1 }
            screen = card(.halted(stop, reached: reached))
        }
    }

    /// The demonstration of the screen that is up (of where the card goes, of
    /// hanging the link) from its start, or at its last frame. The screen draws it; here is only which, for
    /// its one button.
    private func playDemo(_ playing: Bool) {
        // Of where the card goes: not while a tap, or 重新輸入 PIN 碼, is under way.
        if screen.step == .card {
            guard work == nil, sensePlaying != playing, cardState == .waiting else { return }
            sensePlaying = playing
            screen = card(.waiting)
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
        case .going: return screen
        case .recorded: return screens.recorded(finished.done, single: finished.single, goingOn: goingOn) ?? screen
        case .yours: return screens.firstFace(faceState())
        case .hang:
            return screens.hang(finished.done, single: finished.single, newCard: route?.intent == .newCard, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed, goingOn: goingOn)
        case .withdrawn:
            return screens.withdrawn(finished.done, single: finished.single)
        }
    }

    /// The reminder changed, the link was copied, or another step is up:
    /// the screen that shows it is drawn again.
    private func redraw() {
        if supportOpen {
            screen = supportScreen()
            return
        }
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
        } else if facesPage, facesFromHome {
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

    private func run(_ step: @escaping @MainActor () async -> Void) {
        guard work == nil else { return }
        leftWithPIN = false
        workNumber += 1
        let number = workNumber
        work = Task {
            await step()
            guard number == self.workNumber else { return }
            self.work = nil
            // The five minutes may have ended meanwhile.
            self.flow?.expireIfHeldTooLong()
        }
    }

    /// What is going on does not go on: `run` and what it does look at the number.
    private func dropWork() {
        workNumber += 1
        work?.cancel()
        work = nil
    }

    /// Drops the flow and every PIN in memory: the card signs nothing more in this card proof.
    private func dropPIN() {
        flow?.cancel()
        flow = nil
        pin?.clear()
        pin = nil
        pinText = ""
    }

    /// Drops the card proof under way, and the PIN with it. What it was for stays, for another from the PIN;
    /// the home screen drops that too.
    private func reset() {
        redactedCard = nil
        ownerDisplay.removeAll()
        checkingDisplay.removeAll()
        confirmShown = nil
        dropPIN()
        route = route.map { Route($0.intent) }
        status = nil
        mode = .open
        typed = [:]
        consequence = nil
        finished = nil
        after = .going
        hangingFromLimit = false
        hangingKept = false
        demoPlaying = false
        demoPlayed = false
        sensePlaying = false
        sensePlayed = false
        copied = false
        reached = 0
        cardCame = false
        published = nil
        cameFor = nil
        permit = nil
        choosing = nil
        previewed = nil
        previewedFromLink = false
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
        supportOpen = false
        supportFace = nil
        retryingPaidFace = nil
    }

    /// The page of faces opened from the home screen is left. Its previews are pictures of the card: left behind,
    /// they would outlive the island proof when it is forgotten in the settings (design/copy/privacy/).
    private func leaveFacesForHome() {
        facesPage = false
        facesFromHome = false
        retryingPaidFace = nil
        permit = nil
        choosing = nil
        chosen = nil
        goingOn = false
        previewed = nil
        previewedFromLink = false
        pictures.forgetPreviews()
        faceToday = nil
    }

    /// The page of faces is left for the home screen. `changed`: the server has the face chosen there, and the card is put down with it.
    private func leaveFaces(changed: Bool = false) {
        // The server has not said which face the card has since a choosing failed: the home screen shows what it says now.
        let unsure = choosing?.settled == false
        leaveFacesForHome()
        if changed {
            // As every other day: nothing was just finished but the face.
            justFinished = nil
            cardLands = cardIsHere
        }
        screen = before()
        if unsure { Task { await refreshKept() } }
    }

    private func back() {
        if supportOpen {
            guard deps.purchases?.display.working != true else { return }
            closeSupport()
            return
        }
        // 上一步 of the page of faces: the card as it was (#1001). Not while a face is being chosen: the screen left for would show the face before.
        if facesPage {
            if !goingOn { leaveFaces() }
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
        // A tap, or what comes before and after it, is under way: the buttons are shut.
        guard work == nil else { return }
        switch screen.step {
        case .read:
            // The card signed already, and the server turned its state away: from the PIN, as another card proof.
            if flow?.signed == true { return run { await self.pinAgain() } }
            // The PIN is in its field, and can be corrected.
            pinText = keptPIN?.text ?? ""
            screen = pinScreen(.waiting([]))
        case .pin:
            // From the accounts as the card has them (the PIN was gone, and the list needs the card again): back to them. Before the
            // tap, back to the account typed first, as typed; where none is, this is the first screen. A PIN that was left is typed again.
            guard status != nil || route?.intent.fillsFirst == true else { return }
            flow?.pinDone()
            dropField()
            screen = status.map { accounts($0) } ?? accountsBefore()
        case .accounts:
            // The account of a first island proof, typed after its card was read: the card again.
            guard beforePIN, route?.intent != .switchAccount, let flow, flow.cardRead else { return }
            screen = card(.read(flow.maskedName))
        case .confirm:
            if let row = status?.rows.first(where: { $0.currentRedacted }) {
                return showRedacted(flow?.recoveringCard, left: row.switchesLeft)
            }
            guard let status, (try? flow?.back()) != nil else { return }
            consequence = nil
            route?.outcome = nil
            // To 這是另一張自然人憑證, where this one came from.
            if let cameFor {
                route = Route(cameFor)
                self.cameFor = nil
                screen = screens.anotherCard()
                return
            }
            // The accounts as the card has them, its field as it was typed: from here on a screen of this card proof.
            if route?.accounts == nil { route?.accounts = Self.declares(status) ? .declared : .fill }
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

    // Another card proof, from the PIN ------------------------------------------------

    /// 重新輸入 PIN 碼, after a card proof that stopped: what is left of it
    /// is dropped, and another for the same thing begins, as the start does
    /// but without its mark; then the PIN, its field empty, the account typed
    /// before it kept. What stops it is said on the screen it was pressed on,
    /// with the same button.
    private func pinAgain() async {
        dropPIN()
        askConfigAgain()
        let (from, number) = (screen.step, workNumber)
        screen.buttons = screen.buttons.map { Button(label: $0.label, action: $0.action, enabled: false) }
        let flow: CardProofFlow
        do {
            flow = try await connect()
        } catch {
            // 取消 was pressed meanwhile.
            guard number == workNumber else { return }
            // This version can no longer do a card proof: in the place of the home screen.
            guard let stop = error as? CardProofFlow.Stop else { return goHome() }
            switch from {
            case .pin: screen = pinScreen(.stopped(screens.message(stop, tap: 1)), stop: stop)
            case .confirm: screen = screens.progressOver(stop)
            default: screen = read(.over(stop, reached: nil))
            }
            return
        }
        guard number == workNumber else { return flow.cancel() }
        let account = typed[Platform.threads.id] ?? ""
        reset()
        take(flow)
        begin(account: account)
        if route?.intent == .switchAccount, !Platform.threads.tidy(account).isEmpty { toPIN() }
    }

    /// The config: the one kept, or the one asked for when the app opened,
    /// or asked for now.
    private func askedConfig() async throws -> Data {
        if let known = config { return known }
        open()
        guard let configuring else { throw BackendFailure(code: "network", requestID: nil) }
        let config = try await configuring.value
        self.config = config
        return config
    }

    // The account typed before the PIN -------------------------------------------------

    /// The first screen where the account is typed first: a first island proof, another account.
    private func fillFirst(_ intent: Intent, account: String) {
        mode = intent == .switchAccount ? .switchBefore : .firstBefore
        typed = [Platform.threads.id: account]
        screen = accountsBefore()
    }

    /// The fields of step 4 are the ones before the PIN: the card's state is not known yet.
    private var beforePIN: Bool { status == nil && (mode == .firstBefore || mode == .switchBefore) }

    private func accountsBefore(errors: [String: String] = [:]) -> Screen {
        let current: String? = deps.kept?.proof.flatMap { receipt in
            receipt.redacted == true || screens.retryingRedactedAccount ? nil : Platform.handle(receipt.platform, receipt.account)
        }
        return screens.accountsBefore(switching: mode == .switchBefore, now: current, typed: typed, errors: errors)
    }

    /// 下一步 of the account typed before the PIN: on to the PIN, or under
    /// the field why not. Nothing is asked of the server.
    private func nextBefore() {
        let threads = Platform.threads
        guard !threads.tidy(typed[threads.id] ?? "").isEmpty else {
            screen = accountsBefore(errors: [threads.id: deps.copy("accounts.need_one")])
            return
        }
        if inFormat(threads.id) { toPIN() }
    }

    /// Whether the account typed before the PIN is in its platform's format; under the field why not.
    private func inFormat(_ platform: String) -> Bool {
        do {
            try flow?.checkFormat(of: typed[platform] ?? "", on: platform)
            return true
        } catch let stop as CardProofFlow.Stop {
            if case .username = stop {
                screen = accountsBefore(errors: [platform: screens.message(stop, tap: 1).first ?? ""])
                return false
            }
            // Anything else is told where the card's state is read.
            return true
        } catch {
            return true
        }
    }

    // The PIN ------------------------------------------------------------------------

    private func stopsRememberedAccount(_ entries: [String: String]) -> Bool {
        guard route?.intent != .get, route?.intent != .newCard,
              deps.kept?.display == .redacted, let kept = deps.kept?.proof,
              let name = entries[kept.platform], Platform.threads.tidy(name) == deps.kept?.redactedName
        else { return false }
        ended = Notice(text: copy("stops.account_redacted"), button: nil, stop: true)
        goHome()
        return true
    }

    /// 輸入 PIN 碼, its field empty.
    private func toPIN() {
        if stopsRememberedAccount(status == nil ? listBefore() : typed) { return }
        dropField()
        typedForThird = status != nil
        screen = pinScreen(.waiting([]))
    }

    /// No PIN in the field, and none taken from it.
    private func dropField() {
        pin?.clear()
        pin = nil
        pinText = ""
    }

    private func pinScreen(_ state: Screens.PINState, stop: CardProofFlow.Stop? = nil) -> Screen {
        let again = status != nil
        return screens.pin(state: state, signs: signs(), stop: stop, again: again, typed: typedForThird, first: !again && route?.intent.fillsFirst != true)
    }

    /// What the card is to sign. Of an update, what the phone knows of the island proof it keeps: what the screen says
    /// is what is sent without a confirmation, or nothing is (`asPublished`).
    private func signs() -> Screens.Signs {
        published = nil
        let threads = Platform.threads
        guard status == nil else { return .list }
        switch route?.intent {
        case .get, .newCard, .switchAccount:
            return .declares(Platform.handle(threads.id, threads.tidy(typed[threads.id] ?? "")))
        case .withdraw:
            guard deps.kept?.proof?.redacted != true else { return .list }
            return deps.kept?.proof.map { .withdraws(Platform.handle($0.platform, $0.account)) } ?? .list
        case .update, .face:
            // With more than one platform the whole list is said at the confirmation (ADR-0019).
            guard let kept = deps.kept?.proof, kept.redacted != true, Platform.known.count == 1, kept.platform == threads.id else { return .list }
            let date = CardProofFlow.dateInTaiwan(deps.flow.clock())
            published = (kept.account, date, kept.shortID)
            return .publishes(Platform.handle(kept.platform, kept.account), date: date, shortID: kept.shortID)
        case nil: return .list
        }
    }

    /// The card is as 用自然人憑證簽署 said, and so is what would be sent: the same island proof, the same account and no other, the same date.
    private func asPublished(_ status: CardProofFlow.CardStatus, _ consequence: CardProofFlow.Consequence) -> Bool {
        guard let published else { return false }
        return status.shortID == published.shortID
            && consequence.accounts == [CardProofFlow.Account(platform: Platform.threads.id, username: published.account)]
            && status.rows.filter { $0.current != nil }.map(\.current) == [published.account]
            && consequence.rows.count == 1
            && Screens.outcome(consequence) == .unchanged
    }

    /// The button of 用自然人憑證簽署: the tap, with the PIN of the field.
    private func toRead() {
        guard screen.step == .pin, work == nil, status == nil, flow != nil else { return }
        // The one taken from the field before, if the field was not changed since: a card may have accepted it.
        let typed = keptPIN.flatMap { $0.text == pinText ? $0 : nil } ?? PIN(pinText)
        guard !typed.isEmpty else {
            screen = pinScreen(.waiting([deps.copy("app_pin.need_pin")]))
            return
        }
        // A PIN no card takes goes to no card: no tap, nothing used up.
        guard CardChannel.cardTakes(typed) else {
            typed.clear()
            dropField()
            screen = pinScreen(.waiting([deps.copy("app_pin.pin_format")]))
            return
        }
        pin = typed
        run { await self.readCard() }
    }

    // The tap --------------------------------------------------------------------------

    /// "感應卡片", and "再感應一次": the card is checked, gets the PIN, and
    /// signs the scope string and the declaration code of the list decided
    /// before; then what needs the network, the card gone. On by itself.
    private func readCard() async {
        guard screen.step == .read || screen.step == .pin, let flow else { return }
        if stopsRememberedAccount(listBefore()) { return }
        guard let pin = keptPIN else { return toPIN() }
        // The lowest version may start on a day that came since the start.
        version = deps.minApp(flow.config, deps.flow.clock())
        if version.stops {
            attempt?.stop("app_too_old")
            // In the place of the home screen from now on.
            return goHome()
        }
        cardCame = false
        reached = 0
        screen = read(.running(reached: 0))
        do {
            let signed = try await flow.signBoth(pin: pin, entries: listBefore()) { [weak self] progress in
                guard let self, self.flow === flow else { return }
                switch progress {
                case .signed:
                    // The PIN is the flow's alone from here on, and what the card signed is held for five minutes.
                    self.pinText = ""
                    self.reached = self.tapList.signed
                    // The app was left as the card signed.
                    if self.leftWithPIN, self.signsDirectly { return self.giveUpLeft() }
                case .checked: self.reached = self.tapList.checked
                case .read: break
                }
                self.screen = self.read(.running(reached: self.reached))
            }
            guard self.flow === flow else { return }
            await cardStateKnown(signed)
        } catch {
            guard self.flow === flow else { return }
            readStopped(error as? CardProofFlow.Stop ?? .state)
        }
    }

    /// 再試一次 of 感應卡片: the card's state asked again, after the server
    /// turned it away as too many. Nothing is signed again.
    private func retryCardState() async {
        guard let flow else { return }
        screen = read(.running(reached: reached))
        do {
            let signed = try await flow.retryCardState()
            guard self.flow === flow else { return }
            await cardStateKnown(signed)
        } catch {
            guard self.flow === flow else { return }
            readStopped(error as? CardProofFlow.Stop ?? .state)
        }
    }

    private func hideKept(shortID: String, left: Int) -> Bool {
        guard deps.kept?.hideAfterCardState(shortID: shortID, switchesLeft: left) != false else {
            ended = Notice(text: copy("common.halted"), button: nil, stop: true)
            goHome()
            return false
        }
        return true
    }

    /// The tap of 感應卡片, or what comes before and after it, stopped: where that is said, and the way on
    /// (card-proof.md, app：每個畫面).
    private func readStopped(_ stop: CardProofFlow.Stop) {
        screens.newCardInSettings = saysNewCard
        let why = screens.message(stop, tap: 1)
        switch stop {
        case .redactedCurrent(let card, let left):
            guard hideKept(shortID: String(card.prefix(10)), left: left) else { return }
            showRedacted(card, left: left)
        case .pinRefused, .heldTooLong:
            endOnHome(stop)
        case _ where stop.tooMany && flow?.signed == true:
            screen = read(.retry(stop))
        case .card(.dropped(.sent)), .card(.failed):
            // The card may have counted a try: the PIN is typed again, and goes to no card by itself.
            toPIN()
            screen = pinScreen(.waiting(why), stop: stop)
        case _ where stop.tooMany:
            // The challenge, before the tap: the PIN was not sent, and the button is pressed again.
            if leftWithPIN { toPIN() } else { screen = read(.turnedAway(stop)) }
        case .card(.noTap), .card(.cancelled), .card(.otherCard), .card(.dropped):
            // The PIN is kept, and the tap made again; but not one the app was left with.
            if leftWithPIN { return toPIN() }
            guard stop == .card(.cancelled) else { return screen = read(.tapAgain(stop)) }
            // The panel was closed: as before the button, the PIN in its field.
            pinText = keptPIN?.text ?? ""
            screen = pinScreen(.waiting([]))
        default:
            // The card proof is over, and the PIN gone with it.
            dropField()
            // A certificate refused: the card was read, and stopped at its check.
            if reached == 0, tapList != .signs, case .certificate = stop { reached = 1 }
            screen = read(.over(stop, reached: reached))
        }
    }

    /// The card refused the PIN, or the signatures waited too long: once is enough, the card proof is over, and the home screen
    /// says so (card-proof.md, PIN 碼不正確之後).
    private func endOnHome(_ stop: CardProofFlow.Stop) {
        if case .pinRefused(let triesLeft) = stop {
            ended = screens.pinRefusedNote(triesLeft: triesLeft, name: flow?.maskedName ?? "")
        } else {
            ended = screens.heldTooLongNote(hadConfirmation: confirmShown != nil)
        }
        goHome()
    }

    /// The list the card signs, decided before the tap
    /// (card-proof.md, app：每個畫面): the account just typed; none for a
    /// withdrawal; the one the phone remembers for an update.
    private func listBefore() -> [String: String] {
        switch route?.intent {
        case .get, .newCard, .switchAccount: return typed
        case .update, .face: return deps.kept?.proof.map { [$0.platform: deps.kept?.redactedName ?? $0.account] } ?? [:]
        case .withdraw, nil: return [:]
        }
    }

    /// "感應卡片" of the PIN's screen, and "再感應一次" there: the tap for another list than the one the card signed, once its
    /// state is known.
    private func confirmCard() async {
        guard flow != nil, status != nil else { return }
        // What goes to the card is what the field holds, and nothing when it is empty. While the field is shut the tap is made
        // again, with the PIN typed for it; what came into the field since is no PIN.
        let before = screen
        let pin: PIN
        if let kept = keptPIN, !before.takesPIN {
            pinText = ""
            pin = kept
        } else {
            let typed = PIN(before.takesPIN ? pinText : "")
            dropField()
            pin = typed
        }
        guard !pin.isEmpty else {
            screen = pinScreen(.waiting(leftWithPIN ? [] : [deps.copy("app_pin.need_pin")]))
            return
        }
        // A PIN no card takes goes to no card: no tap, nothing used up.
        guard CardChannel.cardTakes(pin) else {
            pin.clear()
            screen = pinScreen(.waiting([deps.copy("app_pin.pin_format")]))
            return
        }
        self.pin = pin
        await signAgain(pin, before: before)
    }

    /// The card signs the list chosen on the accounts, which is not the one
    /// it signed. `pin`: typed again, and `before` the screen its button was pressed on; nil for the one the flow kept.
    private func signAgain(_ pin: PIN?, before: Screen? = nil) async {
        if stopsRememberedAccount(typed) { return }
        guard let flow else { return }
        if screen.step == .pin { screen = pinScreen(.tapping) }
        do {
            try await flow.signAgain(pin: pin)
            guard self.flow === flow else { return }
            toConfirmation()
        } catch {
            guard self.flow === flow else { return }
            pinStopped(error as? CardProofFlow.Stop ?? .state, before: before)
        }
    }

    /// The card signed, and its state is known. What the list it signed
    /// does is what was pressed: the confirmation, the PIN dropped.
    /// Otherwise the accounts as the card has them, the PIN the flow's until
    /// a list is chosen there.
    private func cardStateKnown(_ signed: CardProofFlow.Signed) async {
        let (status, before) = (signed.status, beforePIN ? typed[Platform.threads.id] : nil)
        // The card has had its card proofs of today: nothing of this one is sent, so the PIN and the signatures the flow keeps
        // go now, not when 回到開頭 is pressed (card-proof.md, 今天已經到了一天的上限).
        if status.dailyLimit { dropPIN() }
        if let hidden = status.rows.first(where: { $0.currentRedacted && $0.platform == Platform.threads.id }),
           !hideKept(shortID: status.shortID, left: hidden.switchesLeft) { return }
        let signedThreads = listBefore()[Platform.threads.id] ?? ""
        self.status = status
        route?.had = status.rows.contains { $0.current != nil }
        openAccounts(status)
        if signedByNewCard(signed) {
            // No tap follows with this PIN, and nothing the screen said is to be sent any more.
            published = nil
            typed = listBefore()
            flow?.pinDone()
            dropField()
            screen = screens.anotherCard()
            return
        }
        if !status.dailyLimit, status.rows.contains(where: { $0.currentRedacted }), let flow {
            var entries = Screens.listNow(status)
            entries[Platform.threads.id] = signedThreads
            published = nil
            do {
                consequence = try flow.choose(entries)
                if !flow.needsTap { toConfirmation() }
                else if flow.holdsPIN { await signAgain(nil) }
                else { toPIN() }
            } catch { pinStopped(error as? CardProofFlow.Stop ?? .state) }
            return
        }
        guard let consequence = signed.consequence, signed.sameList, !status.dailyLimit,
              route?.intent.isWhatWasPressed(consequence, kept: deps.kept?.proof?.account) == true
        else {
            // Nothing the screen said is to be sent any more: another list is chosen, and confirmed.
            published = nil
            route?.accounts = status.dailyLimit ? .limit : Self.declares(status) ? .declared : .fill
            screen = accounts(status)
            return
        }
        // The accounts as the card has them are no screen of this card proof, unless 上一步 of the confirmation makes them
        // one: with the account as it was typed, where there is a field for it.
        if let before, mode == .switching || !Self.declares(status) { typed[Platform.threads.id] = before }
        self.consequence = consequence
        guard signsDirectly else { return toConfirmation() }
        guard asPublished(status, consequence) else {
            // Another island proof than the one the screen said, though its account is the same: what the card has, nothing sent.
            published = nil
            route?.accounts = .declared
            screen = accounts(status)
            return
        }
        // Said before the card signed, and all of it as said: no confirmation. But after midnight, the new date first.
        guard flow?.signedDate == published?.date, consequence.today == published?.date else { return toConfirmation() }
        flow?.pinDone()
        dropField()
        route?.direct = true
        Task { await pictures.prepare() }
        await proveAndSubmit()
    }

    /// An update, or one for another face, signed by another card than the one of the island proof kept, which never had one
    /// itself: likely the cardholder's new card, or the wrong one.
    private func signedByNewCard(_ signed: CardProofFlow.Signed) -> Bool {
        switch route?.intent {
        case .update, .face: break
        default: return false
        }
        guard let kept = deps.kept?.proof, signed.consequence != nil, signed.sameList else { return false }
        return signed.status.shortID != kept.shortID && signed.status.lastCardProof == nil && !signed.status.dailyLimit && !Self.declares(signed.status)
    }

    /// 用這張卡取得島民證明: the confirmation of the list this card signed, and from there as its first island proof.
    private func getWithThisCard() {
        guard screen.step == .anotherCard, work == nil, let flow, let status, let intent = route?.intent else { return }
        do {
            consequence = try flow.choose(typed)
        } catch {
            return endOnHome(error as? CardProofFlow.Stop ?? .state)
        }
        guard !flow.needsTap else { return goHome() }
        cameFor = intent
        route = Route(.newCard)
        route?.had = Self.declares(status)
        toConfirmation()
    }

    /// The confirmation is next, and no tap follows: the PIN goes now, in
    /// the field and in the flow (card-proof.md, app：每個畫面, 用自然人憑證簽署).
    private func toConfirmation() {
        guard let status, let consequence else { return }
        flow?.pinDone()
        dropField()
        // What 你的島民證明 shows that is the same for every card: while the confirmation is read and the proof is computed, so
        // that it is here by then (#880).
        if route?.intent != .withdraw { Task { await pictures.prepare() } }
        confirmShown = deps.flow.elapsed()
        route?.outcome = Screens.outcome(consequence)
        screen = screens.confirm(status, consequence)
    }

    /// The tap for another list, or what comes before it, stopped: what the PIN's screen says of it, and the way on.
    /// `before`: the screen 感應卡片 or 再感應一次 was pressed on.
    private func pinStopped(_ stop: CardProofFlow.Stop, before: Screen? = nil) {
        // What came into the field while the tap was prepared or under way is no PIN.
        pinText = ""
        let why = screens.message(stop, tap: 3)
        switch stop {
        case .pinRefused, .heldTooLong:
            endOnHome(stop)
        case .card(.otherCard) where leftWithPIN, .card(.firstGeneration) where leftWithPIN, .card(.noTap) where leftWithPIN,
             .card(.cancelled) where leftWithPIN, .card(.dropped(.notSent)) where leftWithPIN, .card(.dropped(.accepted)) where leftWithPIN,
             .state where leftWithPIN:
            // The PIN these would keep is gone; `state`, before the tap with the one the flow kept had begun.
            toPIN()
        case .card(.cancelled) where typedForThird:
            // The panel was closed: the screen as before the button, without a reason said of a PIN typed before it.
            screen = pinBackInField(before) ? pinScreen(.waiting([])) : pinScreen(.tapAgain([]))
        case .card(.dropped(.sent)):
            // The flow dropped the PIN: it is typed again.
            screen = pinScreen(.waiting(why), stop: stop)
        case .card(.otherCard), .card(.firstGeneration), .card(.noTap), .card(.dropped), .card(.cancelled):
            screen = pinScreen(.tapAgain(why), stop: stop)
        default:
            screen = pinScreen(.stopped(why), stop: stop)
        }
    }

    /// The PIN went to no card, and `before` the tap its field was open: it is there again, so that what
    /// goes to the card next is what the field holds. False when the field was shut: the PIN stays kept for the tap.
    private func pinBackInField(_ before: Screen?) -> Bool {
        guard let before, before.takesPIN else { return false }
        guard let pin = keptPIN else { return true }
        pinText = pin.text
        pin.clear()
        self.pin = nil
        return true
    }

    // The accounts as the card has them ------------------------------------------------

    private static func declares(_ status: CardProofFlow.CardStatus) -> Bool { status.rows.contains { $0.current != nil } }

    /// Step 4 as it first shows for the card's state and for what the card
    /// proof is for (card-proof.md, 4. 你的帳號).
    private func openAccounts(_ status: CardProofFlow.CardStatus) {
        // With more than one platform, what the card declares first: which of them is the cardholder's to say.
        guard Self.declares(status), !status.dailyLimit, Screens.onePlatform(status) != nil else { return open(.open, status) }
        switch route?.intent {
        case .switchAccount: open(.switching, status)
        case .withdraw: open(.withdrawing, status)
        default: open(.open, status)
        }
    }

    /// The face `step` says the card proof is for, by the name the list gave it; nothing at the day's limit, nor for a card with
    /// no account, which goes the way of a first island proof and chooses no face.
    private func underWay(on step: Screen.Step) -> UnderWay? {
        guard let route, route.saysFace(on: step), status?.dailyLimit != true, case .face(let code) = route.intent, let name = pictures.list?.face(code)?.name else { return nil }
        return UnderWay(title: deps.copy("app_faces.under_way_title", ["face": name]), picture: pictures.thumbnails[code])
    }

    // The list ----------------------------------------------------------------------

    private func accounts(_ status: CardProofFlow.CardStatus, errors: [String: String] = [:], message: String? = nil) -> Screen {
        var taps = Screens.TapsAgain()
        if let flow {
            let now = Screens.listNow(status)
            taps = Screens.TapsAgain(refresh: !flow.signed(now), withdraw: !flow.signed([:]), next: emptySwitches.isEmpty && !flow.signed(typed))
        }
        screens.byAnotherCard = signedByAnotherCard(status)
        return screens.accounts(status, mode: mode, typed: typed, errors: errors, message: message, taps: taps)
    }

    /// The platforms whose field for another account is empty: 下一步 goes nowhere.
    private var emptySwitches: [String] {
        guard mode == .switching else { return [] }
        return typed.filter { Platform.of($0.key)?.tidy($0.value).isEmpty ?? $0.value.isEmpty }.keys.sorted()
    }

    /// Another of step 4's screens: "改成別的帳號" with an empty field,
    /// "修改帳號清單" and its 上一步 with the list as it is.
    private func edit(_ mode: Screens.AccountsMode) {
        guard screen.step == .accounts, work == nil, let status, !status.dailyLimit else { return }
        open(mode, status)
        screen = accounts(status)
    }

    private func open(_ mode: Screens.AccountsMode, _ status: CardProofFlow.CardStatus) {
        self.mode = mode
        typed = Screens.listNow(status)
        if mode == .switching { typed = typed.mapValues { _ in "" } }
    }

    /// "下一步" of step 4: the account typed before the PIN, or the list the fields make.
    private func toConfirm() {
        guard screen.step == .accounts else { return }
        if beforePIN { return nextBefore() }
        guard let status else { return }
        // Withdrawing is the other action: an empty field goes nowhere.
        if let platform = emptySwitches.first {
            screen = accounts(status, errors: [platform: deps.copy("accounts.need_one")])
            return
        }
        confirm(typed)
    }

    /// On with `entries`, the account on each platform the screens offer;
    /// what is wrong with them stays on step 4. The card signed that list
    /// already: the confirmation. Another list: the card signs it first, at
    /// a tap with the PIN the flow kept, or typed again when that one is gone.
    private func confirm(_ entries: [String: String]) {
        // Not while a tap is under way.
        guard screen.step == .accounts, work == nil, let flow, let status else { return }
        do {
            consequence = try flow.choose(entries)
        } catch {
            let stop = error as? CardProofFlow.Stop ?? .state
            if case .heldTooLong = stop { pinStopped(stop) } else { show(stop, in: status) }
            return
        }
        if !flow.needsTap {
            toConfirmation()
        } else if flow.holdsPIN {
            run { await self.signAgain(nil) }
        } else {
            toPIN()
        }
    }

    /// What is wrong with the list, on the row it is about or under the list.
    private func show(_ stop: CardProofFlow.Stop, in status: CardProofFlow.CardStatus) {
        let why = screens.message(stop, tap: 1, recordsPerDay: status.recordsPerDay).first ?? ""
        switch stop {
        case .blocked("switch_limit", let platform?) where status.rows.contains(where: { $0.platform == platform && $0.lastRedacted }):
            screen = accounts(status, errors: [platform: screens.copy("accounts.row_used_up", ["switches_used": "5"])])
        case .username(let platform), .blocked(_, let platform?):
            screen = accounts(status, errors: [platform: why])
        default:
            screen = accounts(status, message: why)
        }
    }

    private func preview(_ platform: String) {
        guard let flow, let definition = Platform.of(platform) else { return }
        let username = definition.tidy(typed[platform] ?? "")
        guard !username.isEmpty else { return }
        guard let status else {
            if inFormat(platform), let address = definition.profile(username) { deps.open(address) }
            return
        }
        do {
            try flow.checkFormat(of: username, on: platform)
        } catch {
            show(error as? CardProofFlow.Stop ?? .state, in: status)
            return
        }
        if let address = definition.profile(username) { deps.open(address) }
    }

    // The proof, the submission ---------------------------------------------------

    /// How long the confirmation is up before its button does anything, in
    /// seconds: a second press of the button before, which is at the same
    /// place, is not a confirmation. As on Android.
    static let confirmSettles: TimeInterval = 0.6

    /// The button of step 5: the proof of the two signatures the card made, and the submission. No card.
    private func declare() {
        guard screen.step == .confirm, consequence != nil, let confirmShown, deps.flow.elapsed() - confirmShown >= Self.confirmSettles else { return }
        run { await self.proveAndSubmit() }
    }

    private func proveAndSubmit() async {
        guard let flow else { return }
        let direct = route?.direct == true
        screen = direct ? read(.running(reached: tapList.known)) : screens.progress(reached: 0, stop: nil)
        do {
            try await flow.prove()
            guard self.flow === flow else { return }
        } catch {
            guard self.flow === flow else { return }
            let stop = error as? CardProofFlow.Stop ?? .state
            if case .heldTooLong = stop { return pinStopped(stop) }
            screen = screens.progress(reached: 0, stop: stop)
            return
        }
        await submit()
    }

    private func submit() async {
        guard let flow, let status else { return }
        screen = route?.direct == true && signsDirectly && !flow.handedOver ? read(.running(reached: tapList.known + 1)) : screens.progress(reached: 1, stop: nil)
        do {
            let done = try await flow.submit()
            guard self.flow === flow else { return }
            let single = Screens.onePlatform(status)
            // As the server recorded it, from here on.
            var route = self.route
            route?.outcome = Screens.outcome(done)
            route?.had = Screens.hadAccount(done)
            reset()
            self.route = route
            fromReminder = nil
            finished = (done, single)
            after = .going
            // Kept for the home screen, in the place of what was; then the rest of it asked for (#736, 定了的, 6 and 7).
            if let kept = deps.kept, kept.keep(done) {
                await withCheckedContinuation { (started: CheckedContinuation<Void, Never>) in
                    askForCard(kept) { started.resume() }
                }
            }
            flow.countDone()
            // The card can arrive while the system schedules the reminder. Keep this step active until the reminder is set
            // so that neither another card proof nor the home screen's reminder controls can get ahead of it.
            await deps.reminders.cardProofDone(
                validUntil: done.accounts.isEmpty ? nil : done.notAfter.flatMap(Screens.dateOfCertificateTime).flatMap(Day.init(iso:)))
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
            // The face asked for before the card was read: chosen now, with the new permit (#736, 定了的, 22). Nothing can be
            // pressed meanwhile.
            if case .face(let face) = route?.intent {
                goingOn = true
                choosingNamed = true
                _ = await choosing?.use(face)
                choosingNamed = false
                goingOn = false
            }
            if screens.recorded(done, single: single) != nil {
                after = .recorded
                return redraw()
            }
            await afterRecorded()
        } catch {
            guard self.flow === flow else { return }
            let stop = error as? CardProofFlow.Stop ?? .state
            if case .server(let failure) = stop, failure.code == "account_redacted" {
                redactedCard = flow.displayScopedID
            }
            screen = screens.progress(reached: 1, stop: stop, submitFailed: flow.phase == .submitFailed, recordsPerDay: status.recordsPerDay)
        }
    }

    // Choosing a face ----------------------------------------------------------------

    func openPurchases() {
        deps.purchases?.observe()
        guard deps.purchases != nil, deps.kept?.proof != nil else { return }
        refreshPurchaseOwnership()
        Task {
            await pictures.loadList()
            pictures.show(homeFaceCodes())
            await refreshPurchasePrices()
        }
    }

    private func refreshPurchaseOwnership() {
        guard let purchases = deps.purchases else { return }
        purchases.observe()
        Task {
            await purchases.refreshOwnership()
            if deps.kept?.proof != nil { pictures.show(homeFaceCodes()) }
        }
    }

    private func refreshPurchasePrices() async {
        await deps.purchases?.refreshPrices(Set(pictures.list?.faces.compactMap(\.productID) ?? []))
    }

    private func homeFaceCodes() -> [String] {
        guard let list = pictures.list else { return [] }
        let statuses = deps.purchases?.display.statuses ?? [:]
        let owned = list.faces.filter { face in
            face.productID.map { statuses[$0] == .owned } == true
        }.map(\.code)
        var seen: Set<String> = []
        return (list.row + owned).filter { seen.insert($0).inserted }
    }

    private func supportScreen() -> Screen {
        screens.support(.init(list: pictures.list, selected: supportFace, thumbnails: pictures.thumbnails,
                              listFailed: pictures.listFailed || deps.faces == nil,
                              store: deps.purchases?.display ?? .init(), today: Self.taiwanDay(deps.flow.clock()),
                              hasProof: faceCard != nil, inUse: faceCard?.face?.code,
                              permitted: facesShownOrUnderSupport ? permitNow != nil : homePermitIsCurrent))
    }

    private var facesShownOrUnderSupport: Bool { facesPage || (finished != nil && after == .yours) }

    private var homePermitIsCurrent: Bool {
        guard let expires = deps.kept?.proof?.facePermit?.expires else { return false }
        return deps.flow.clock().timeIntervalSince1970 < Double(expires)
    }

    private func openSupport(_ code: String?) {
        guard deps.purchases != nil, !supportOpen, !goingOn, work == nil, starting == nil,
              onHome || facesShown else { return }
        supportOpen = true
        supportFace = code
        refreshPurchaseOwnership()
        redraw()
        Task {
            await pictures.loadList()
            if supportOpen { pictures.show(Screens.supporterFaces(pictures.list, selected: supportFace).map(\.code)) }
            await refreshPurchasePrices()
        }
    }

    private func closeSupport() {
        supportOpen = false
        supportFace = nil
        if !facesShown { screen = home() } else { redraw() }
    }

    private func buySupportFace(_ code: String) {
        guard supportOpen, let purchases = deps.purchases else { return }
        Task {
            guard supportOpen, let face = pictures.list?.face(code), let product = face.productID,
                  let end = face.saleEnd, Self.taiwanDay(deps.flow.clock()) <= end else { return }
            await purchases.buy(product)
        }
    }

    private func useSupportFace(_ code: String) {
        guard supportOpen, let product = pictures.list?.face(code)?.productID,
              deps.purchases?.canApply(product) == true, faceCard != nil, code != faceCard?.face?.code else { return }
        closeSupport()
        if !facesShown { openFacesPage(linkedFace: code) }
        pickFace(code)
        if facesPage, permitNow != nil {
            chooseFace()
        } else if !facesPage, permitNow != nil {
            useFirstFace()
        } else {
            useFace()
        }
    }

    private func paidProduct(for face: String) -> String? {
        if let updatingPaidProduct, route?.intent == .face(face) { return updatingPaidProduct }
        if let retryingPaidFace, retryingPaidFace.code == face { return retryingPaidFace.product }
        return pictures.list?.face(face)?.productID
    }

    private func canApply(_ face: String) -> Bool {
        paidProduct(for: face).map { deps.purchases?.canApply($0) == true } ?? true
    }

    private static func isPurchaseFailure(_ code: String) -> Bool {
        code == "purchase_retry" || FacePurchases.refusal(BackendFailure(code: code, requestID: nil)) != nil
    }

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
        state.pickedProduct = picked.flatMap { paidProduct(for: $0) }
        state.preview = picked.flatMap { pictures.previews[$0] }
        state.previewLost = previewedFromLink || (picked.map(pictures.previewsLost.contains) ?? false)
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
        state.store = deps.purchases?.display ?? .init()
        state.todayInTaiwan = Self.taiwanDay(deps.flow.clock())
        return state
    }

    /// The faces on the screen, or that will be when the list is here: their thumbnails before any other.
    private func showFaces() {
        guard let list = pictures.list else { return }
        let at = list.categories.firstIndex { $0.code == faceCategory } ?? 0
        // Those beside it after it: they come into sight as the list is slid.
        pictures.show([at, at + 1, at - 1].filter(list.categories.indices.contains).flatMap { list.categories[$0].faces })
    }

    /// Whether the screens of faces are up.
    private var facesShown: Bool {
        !supportOpen && ((facesPage && facesFromHome) || (finished != nil && after == .yours))
    }

    /// Resolve only against the public list. An incoming link never interrupts card work.
    func openFaceLink(_ code: String) async {
        guard screen.home != nil || facesShown, !goingOn, starting == nil, work == nil else { return }
        let step = screen.step
        await pictures.loadList()
        guard screen.step == step, !goingOn, starting == nil, work == nil,
              pictures.freshList?.face(code) != nil else { return }
        if facesShown {
            preselectLinkedFace(code)
        } else if screen.home != nil {
            if deps.kept?.proof != nil {
                openFacesPage(linkedFace: code)
            } else {
                faceLinkForFirstPicker = code
            }
        }
    }

    private func preselectLinkedFace(_ code: String) {
        guard let card = faceCard, let list = pictures.freshList, list.face(code) != nil else { return }
        notChanged = false
        faceFailure = nil
        faceCategory = list.categories.first { $0.faces.contains(code) }?.code
        previewed = code == card.face?.code ? nil : code
        previewedFromLink = previewed != nil
        showFaces()
        pictures.show([code])
        redraw()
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
            choose: { [weak self] code in
                guard let self, let backend, let permit else { throw BackendFailure(code: "permit_unknown", requestID: nil) }
                let product = self.paidProduct(for: code)
                let purchases = self.deps.purchases
                let transaction = product.flatMap { purchases?.owned($0) }
                if let product {
                    guard transaction != nil else { throw BackendFailure(code: "purchase_required", requestID: nil) }
                    guard purchases?.canApply(product) == true else { throw BackendFailure(code: "purchase_retry", requestID: nil) }
                }
                do {
                    return try await backend.chooseFace(permit.card, permit: permit.value, face: code, purchase: transaction?.receipt)
                } catch let failure as BackendFailure {
                    if let product, let transaction {
                        purchases?.applyFailed(failure, transactionID: transaction.id, product: product)
                        if failure.status == 429 || failure.status == 503 {
                            throw BackendFailure(code: "purchase_retry", requestID: failure.requestID)
                        }
                    }
                    // Sent alone, a request a site that signs no permits cannot read: the permit is of no use there.
                    let alone = permit.card == nil && failure.code == "malformed"
                    // A permit the server takes no more is not kept (#900). Refused as expired before its moment by the
                    // phone's clock, the phone keeps it in case its clock is slow.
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
                if listed == nil || image == nil, let kept { self?.askForCard(kept) }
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
                case .failed(let error, let requestID) where Self.isPurchaseFailure(error):
                    self.faceFailure = (error, requestID)
                    self.previewed = code
                case _ where self.choosingNamed: self.notChanged = true
                case .expired where self.facesFromHome:
                    // The page of faces offers the update now, the face pressed its preview (#902): nothing went wrong to say.
                    self.previewed = code == self.faceCard?.face?.code || code.isEmpty ? nil : code
                    self.askToday()
                case .expired:
                    self.permitLapsed = true
                    self.previewed = self.paidProduct(for: code) == nil ? nil : code
                case .failed(let code, let requestID):
                    self.faceFailure = (code, requestID)
                    self.previewed = nil
                }
                self.redraw()
            }))
    }

    /// A face pressed is only previewed, and the button is the one that chooses (#1001); the card's own face again, the card as it is.
    private func pickFace(_ code: String) {
        guard facesShown, !goingOn, let card = faceCard, pictures.list?.face(code) != nil else { return }
        notChanged = false
        faceFailure = nil
        permitLapsed = false
        if facesFromHome {
            // Its time ran out with the page up: the page is drawn as it is without one.
            if permit != nil, permitNow == nil {
                permit = nil
                askToday()
            }
        }
        previewedFromLink = false
        previewed = code == card.face?.code ? nil : code
        redraw()
        guard previewed != nil else { return }
        Task { await pictures.preview(shortID: card.shortID, code) }
        redraw()
    }

    /// 換一張卡面 of the home screen: the page of faces. Without a permit, the card's records today are asked for
    /// once (`card-page`): the page says before a card is read that it
    /// cannot be read again today (#736, 定了的, 23).
    private func openFacesPage(linkedFace: String? = nil) {
        guard finished == nil, flow == nil, screen.home != nil, let kept = deps.kept, let proof = kept.proof else { return }
        facesFromHome = true
        previewed = nil
        previewedFromLink = false
        pictures.forgetPreviews()
        notChanged = false
        faceFailure = nil
        permitLapsed = false
        chosen = nil
        // The permit the phone kept, while it is good (#900): 換成這一張 chooses, with no card.
        permit = kept.permit(at: deps.flow.clock()).map { ($0.text, nil, Date(timeIntervalSince1970: TimeInterval($0.expires)), $0) }
        choosing = permit == nil ? nil : faceChoosing(shortID: proof.shortID, ordinal: proof.ordinal)
        facesPage = true
        faceCategory = nil
        faceToday = nil
        faceTodayDeferred = linkedFace != nil
        refreshPurchaseOwnership()
        if let linkedFace {
            preselectLinkedFace(linkedFace)
            redraw()
            Task { await refreshPurchasePrices() }
            return
        }
        showFaces()
        Task {
            await pictures.loadList()
            showFaces()
            await refreshPurchasePrices()
        }
        redraw()
        guard permitNow == nil else { return }
        askToday()
    }

    /// The card's records today, for the page of faces without a permit. Not had: the page says nothing of
    /// today, and the card proof's own screens stop at the limit.
    private func askToday() {
        guard let kept = deps.kept else { return }
        faceTodayDeferred = false
        Task {
            let today = await kept.askToday()
            guard facesPage else { return }
            faceToday = today
            redraw()
        }
    }

    /// The server has the face `sends` is to send, waited for with the buttons shut; `then` once it does. Not chosen, the
    /// screen stays and says why (`notChosen`).
    private func settle(_ sends: @escaping () async -> Bool, then: @escaping () -> Void = {}) {
        goingOn = true
        redraw()
        let choosing = choosing
        Task {
            let settled = await sends()
            // Another choosing by now: the screens this one was for are gone.
            guard self.choosing === choosing else { return }
            goingOn = false
            redraw()
            if settled { then() }
        }
    }

    /// 換成這一張 of the page of faces: the face previewed is sent, and once the server has it, back to where the page was
    /// opened from; not chosen, the page stays and says why, or offers the update (#1001).
    private func chooseFace() {
        guard facesPage, !supportOpen, !goingOn, let face = previewed, canApply(face) else { return }
        guard permitNow != nil, let choosing else {
            permit = nil
            askToday()
            return redraw()
        }
        faceFailure = nil
        settle({
            guard await choosing.use(face) else { return false }
            await self.cardImageHere()
            return true
        }, then: { self.leaveFaces(changed: true) })
    }

    /// The page's button without a permit: the card proof that updates the
    /// island proof starts, and chooses the face previewed once it is done.
    private func useFace() {
        guard facesShown, !goingOn, let face = previewed, canApply(face),
              deps.canReadCards(), !version.stops else { return }
        if let today = faceToday, today.proofs >= today.limit { return }
        let firstPaid = !facesPage && paidProduct(for: face) != nil
        guard facesPage || firstPaid else { return }
        if faceTodayDeferred || (paidProduct(for: face) != nil && faceToday == nil) {
            // A linked face or a first picker with a lapsed paid-face permit has no limit check yet.
            faceTodayDeferred = false
            settle({
                self.faceToday = await self.deps.kept?.askToday()
                return true
            }, then: { self.beginFaceUpdate(face) })
            return
        }
        beginFaceUpdate(face)
    }

    private func beginFaceUpdate(_ face: String) {
        if let today = faceToday, today.proofs >= today.limit { return }
        guard canApply(face) else { return }
        let product = paidProduct(for: face)
        guard let choosing, !choosing.settled else { return begin(.face(face), paidProduct: product) }
        // The server has not said which face the card has since the last request failed.
        settle(choosing.settle) { self.begin(.face(face), paidProduct: product) }
    }

    /// On from the record, once what was recorded was read where it had to be: for a card that had no account before, 選一張卡面;
    /// for another account, 放到 Threads 個人檔案; the home screen for the same one.
    private func afterRecorded() async {
        guard let done = finished?.done else { return }
        if !Screens.hadAccount(done) {
            let linkedFace = faceLinkForFirstPicker
            faceLinkForFirstPicker = nil
            if linkedFace != nil {
                await pictures.loadList()
                guard finished?.done.shortID == done.shortID else { return }
            }
            after = .yours
            faceCategory = nil
            refreshPurchaseOwnership()
            if let linkedFace { preselectLinkedFace(linkedFace) }
            showFaces()
            Task {
                await pictures.loadList()
                showFaces()
                pictures.show(homeFaceCodes())
                await refreshPurchasePrices()
            }
            return redraw()
        }
        if route?.outcome == .changed {
            after = .hang
            return redraw()
        }
        // 下一步 of what was recorded otherwise says that it waits, as 完成 does.
        if after == .recorded {
            goingOn = true
            redraw()
        }
        await cardImageHere()
        guard finished?.done.shortID == done.shortID else { return }
        let unsure = choosing?.settled == false
        let retry = faceFailure
        let retryFace = previewed
        let retryProduct = updatingPaidProduct
        if notChanged { ended = screens.faceNotChangedNote() }
        goHome()
        if let retry, let retryFace, let retryProduct {
            openFacesPage()
            if facesPage {
                retryingPaidFace = (retryFace, retryProduct)
                previewed = retryFace
                previewedFromLink = true
                faceCategory = pictures.list?.categories.first { $0.faces.contains(retryFace) }?.code
                faceFailure = retry
                showFaces()
                redraw()
            }
        }
        if unsure { Task { await refreshKept() } }
    }

    /// 選這張卡面: the face previewed is sent, and once the server has it, on to 放到 Threads 個人檔案; with the card's own, on at once.
    /// Not chosen, the screen stays and says why, the card its own again: pressed again, on with that.
    private func useFirstFace() {
        guard finished != nil, after == .yours, !supportOpen, !goingOn else { return }
        let on = {
            self.after = .hang
            self.redraw()
        }
        guard let choosing, let face = previewed else { return on() }
        if let product = paidProduct(for: face) {
            guard deps.purchases?.canApply(product) == true else { return }
            guard permitNow != nil else { return useFace() }
        }
        faceFailure = nil
        permitLapsed = false
        settle({ await choosing.use(face) }, then: on)
    }

    /// 完成: the home screen, once the card it puts down is here. After 放到 Threads 個人檔案 the button says that it waits.
    private func finish() {
        // 取消 while something waits for the server: what it comes to changes the screen no more. Not a start, which goes on over the home
        // screen while 放到 Threads 個人檔案 is shown from there.
        if finished == nil, starting == nil { dropWork() }
        let unsure = choosing?.settled == false
        guard after == .hang, let done = finished?.done, !unsure, !cardIsHere else {
            goHome()
            if unsure { Task { await refreshKept() } }
            return
        }
        guard !goingOn else { return }
        goingOn = true
        redraw()
        Task {
            await cardImageHere()
            guard goingOn, finished?.done.shortID == done.shortID else { return }
            goHome()
        }
    }

    /// The server asked what the card is now, and for its image.
    private func askForCard(_ kept: KeptProofs, requestsStarted: (() -> Void)? = nil) {
        askingForCard += 1
        Task {
            await kept.refresh(requestsStarted: requestsStarted)
            askingForCard -= 1
        }
    }

    /// The card as it is now is here to be put down: its image downloaded and decoded. Not while the server has not said which face it has
    /// since a choosing failed: the one kept may be the one before.
    private var cardIsHere: Bool { choosing?.settled != false && deps.kept?.proof?.imageNow.map(CardPicture.isDecoded) ?? false }

    /// Waits for the card to be there (`cardIsHere`), no longer than there is an answer to wait for, and `cardImageSeconds` at most.
    /// Without it the home screen puts no card down, and has the image when it comes.
    private func cardImageHere() async {
        guard let kept = deps.kept, choosing?.settled != false else { return }
        let until = DispatchTime.now().uptimeNanoseconds + UInt64(Self.cardImageSeconds * 1_000_000_000)
        while kept.proof?.imageNow == nil, askingForCard > 0, DispatchTime.now().uptimeNanoseconds < until {
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        if let image = kept.proof?.imageNow { await CardPicture.decode(image) }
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
