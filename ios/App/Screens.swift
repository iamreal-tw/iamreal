import Foundation

/// The screens of the card proof, each from what the flow knows at
/// that step: which sentence of design/copy/card-proof.md goes where (the
/// paragraphs marked "app", and the shared ones where the app has none).
/// Pure functions; the sentences come from `copy`, never from here.
///
/// The rows of steps 4 and 5 and what was recorded follow web/src/ui/messages.ts, which makes the
/// same screens for the web page.
struct Screens {
    let copy: Copy
    /// The app's own sentences (design/copy/app.json): the header's
    /// settings, and how a reminder's day and time are written.
    let appCopy: Copy
    /// The site of this build, as a link on the screen writes it: its host.
    let host: String
    /// The build has a page in the store that a button can open.
    var storePage = false
    /// The settings have 我換了新的自然人憑證: an expired certificate says so.
    var newCardInSettings = false
    /// An update was signed by another card than the one of the island proof kept: the accounts are that card's, and nothing was sent.
    var byAnotherCard = false
    var retryingRedactedAccount = false

    /// The store the app is updated from, as the copy's `{store}` (design/copy/card-proof.md: App Store on an iPhone).
    static let store = "App Store"

    typealias Flow = CardProofFlow

    /// The screens speak of one platform (design/copy/card-proof.md,
    /// the section on one platform): the server's table has one platform the app
    /// knows, and the card keeps no account on a platform it does not
    /// know. The platform's name if so.
    static func onePlatform(_ status: Flow.CardStatus) -> String? {
        guard status.knownPlatforms.count == 1, status.rows.allSatisfy(\.known) else { return nil }
        return Platform.of(status.knownPlatforms[0])?.name
    }

    // Step 1: before starting ------------------------------------------------------------------

    /// The way to the app's page in the store; none in a build that opens no such page (the development build, AppEnvironment).
    var update: Button? {
        storePage ? Button(label: copy("app_before.update", ["store": Self.store]), action: .openStore) : nil
    }

    /// In the place of step 1 from the day the server's lowest version
    /// starts on, for a build older than it (card-proof.md, step 1, "app";
    /// ADR-0035): nothing leads to a card or a PIN. `from`: that day.
    func tooOld(from: String) -> Screen {
        var blocks: [Block] = [
            .title(copy("app_before.too_old_title")),
            .text(copy("app_before.too_old", ["min_app_from": from])),
            .text(copy("app_before.nothing_sent")),
        ]
        if let update { blocks.append(.button(update, main: true)) }
        blocks.append(.small(copy("app_before.or_reader", ["domain": host])))
        return Screen(step: .unavailable, blocks: blocks, settings: settingsButton)
    }

    /// The way left on a phone that cannot read a card, with the site's
    /// name as a link to it: the app cannot go on, so this screen links out
    /// (card-proof.md, step 1, "app").
    private var reader: Block {
        let (before, after) = Copy.around(copy("app_before.no_nfc_reader"), "domain")
        return .linked(before, Button(label: host, action: .openSite), after)
    }

    /// In the place of step 1 on a phone that cannot read a card
    /// (card-proof.md, step 1, "app"): nothing leads to a tap.
    func noNFC() -> Screen {
        Screen(
            step: .unavailable,
            blocks: [.title(copy("app_before.no_nfc_title")), .text(copy("app_before.no_nfc")), reader],
            settings: settingsButton)
    }

    var settingsButton: Button { Button(label: appCopy("settings.open"), action: .openSettings) }

    // The two lists ----------------------------------------------------------------

    /// What a submission in progress says, by its sentence in the copy: the server verifies the proof; it takes longer than
    /// usual; no answer came, and the card's state is asked whether the record got through.
    enum SubmissionNote: String {
        case verifying = "progress.submit_detail"
        case longer = "app_progress.longer"
        case checking = "app_progress.checking"
    }

    /// The items of a list: those before `reached` are done, the one at
    /// `reached` is in progress while `running`, or stopped there with
    /// `why`; the ones after it show nothing yet.
    /// `report`: 回報問題 under why the halted item stopped.
    /// `submitLast`: the last item submits the proof to the server;
    /// `note`: what it says of that while it waits.
    func items(_ labels: [String], reached: Int, running: Bool, why: [String]?, report: Button? = nil, submitLast: Bool = false, note: SubmissionNote = .verifying) -> [Item] {
        labels.enumerated().map { index, label in
            if index < reached { return Item(label: label, state: .done, status: copy("common.done")) }
            if index == reached, let why { return Item(label: label, state: .halted, status: copy("common.halted"), why: why, report: report) }
            if index == reached, running {
                let detail = submitLast && index == labels.count - 1 ? copy(note.rawValue) : nil
                return Item(label: label, state: .working, status: copy("common.working"), workingDetail: detail)
            }
            return Item(label: label, state: .pending, status: "")
        }
    }

    // Another card than the one of the island proof kept --------------------------------------

    /// 換了新的自然人憑證, from the settings.
    func newCard() -> Screen {
        let platform = ["platform": Platform.threads.name]
        return Screen(step: .newCard, blocks: [
            .title(copy("app_new_card.title")),
            .text(copy("app_new_card.intro")),
            .points([
                copy("app_new_card.same_account", platform), copy("app_new_card.link", platform),
                copy("app_new_card.old_stays"), copy("app_new_card.renewed"),
            ], bold: ""),
        ], buttons: [Button(label: copy("app_new_card.button"), action: .start(.newCard))], cancel: cancel)
    }

    /// 這是另一張自然人憑證: an update was signed by a card that never had an island proof. Nothing was sent, and nothing is until
    /// the confirmation.
    func redactedCurrent(switchesLeft: Int) -> Screen {
        let change = Button(label: copy("accounts.switch"), action: .start(.switchAccount))
        let withdraw = Button(label: copy("confirm.button_withdraw_all"), action: .start(.withdraw))
        return Screen(step: .redacted, blocks: [
            .title(copy("display_stop.redacted")),
            .text(copy(switchesLeft > 0 ? "accounts.redacted_current" : "accounts.redacted_exhausted")),
            .text(copy("accounts.redacted_original")),
        ], buttons: switchesLeft > 0 ? [withdraw, change] : [withdraw], cancel: cancel)
    }

    func anotherCard() -> Screen {
        Screen(step: .anotherCard, blocks: [
            .title(copy("app_new_card.another_title")),
            .text(copy("app_new_card.another_none") + "\n" + copy("app_new_card.another_nothing")),
            .points([copy("app_new_card.another_new"), copy("app_new_card.another_wrong")], bold: ""),
        ], buttons: [
            Button(label: copy("app_new_card.another_change"), action: .pinAgain),
            Button(label: copy("app_new_card.another_button"), action: .getWithThisCard),
        ], cancel: cancel)
    }

    // The PIN ------------------------------------------------------------------

    enum PINState: Equatable {
        /// Waiting for the PIN, with what went wrong the last time, if anything.
        case waiting([String])
        /// The tap for another list is under way.
        case tapping
        /// That tap ended and the PIN is kept (another card than the one that signed, one of the first generation, no card, the
        /// card left before the PIN went or after it was accepted): why, and the same tap again.
        case tapAgain([String])
        /// The card proof stopped at that tap.
        case stopped([String])
    }

    /// 輸入 PIN 碼. Before the card is held to the phone, its way on is 下一步, to 感應卡片, and `first` says that no screen came
    /// before it: 取消, and no 上一步. `again`: the card's state is known and the card signs another list, at a tap that begins here;
    /// stopped with the PIN in memory, the way out is 取消, as step 5's (card-proof.md, app：每個畫面). `typed`: but with the PIN
    /// typed again for it, the way back is 上一步. `stop`: why the step stopped, for 回報問題 under its sentence where it is one to
    /// report.
    func pin(state: PINState, signs: Signs = .list, stop: Flow.Stop? = nil, again: Bool = false, typed: Bool = false, first: Bool = false) -> Screen {
        // Open only while a PIN is asked for. Shut, what comes into it is no PIN, and 上一步 is the way to another, or 取消 at the tap for another list.
        let open: Bool
        if case .waiting = state { open = true } else { open = false }
        var blocks: [Block] = [.title(copy("app_sign.title"))]
        var agrees: Block?
        var publishes = false
        switch signs {
        case .list: break
        case .declares(let account):
            blocks += [.text(copy("app_sign.intro_sign")), .signed(sentence, account: account, [])]
        case .withdraws(let account):
            blocks += [.text(copy("app_sign.intro_sign")), .signed(withdraws, account: account, [])]
        case .publishes(let account, let date, let shortID):
            publishes = true
            blocks += [
                .text(copy("app_sign.intro_publish")),
                .signed(sentence, account: account, facts(date: date, today: true, shortID: shortID)),
                .notes([copy("app_sign.private"), copy("app_sign.cannot_delete")], bold: copy("app_sign.cannot_delete")),
            ]
            agrees = agree("app_sign.agree_sign")
        }
        blocks.append(.pinField(label: copy("app_sign.pin_label"), open: open))
        let back = Button(label: copy("common.back"), action: .back)
        // 上一步 is a button, where there is a screen to go back to; 取消 is always there, but while a tap is on.
        var way: Button? = first ? nil : back
        var cancel: Button? = self.cancel
        let on = again
            ? Button(label: copy("app_sign.button_sign"), action: .confirmCard)
            : Button(label: copy(publishes ? "app_sign.button_publish" : "app_sign.button_sign"), action: .toRead)
        var buttons = [on]
        switch state {
        case .waiting(let why):
            blocks += why.map(Block.message)
            blocks += stop.map(report) ?? []
        case .tapping:
            buttons = [Button(label: on.label, action: on.action, enabled: false)]
            (way, cancel) = (nil, nil)
        case .tapAgain(let why):
            blocks += why.map(Block.message)
            blocks += stop.map(report) ?? []
            buttons = [Button(label: copy("app_read.tap_again"), action: .confirmCard)]
            way = again && !typed ? nil : back
        case .stopped(let why):
            blocks += why.map(Block.message)
            blocks += stop.map(report) ?? []
            // The phone could not talk to the card at the tap for another list, or a card proof begun again would stop at the same:
            // back to the start (card-proof.md, step 5, and its app).
            let start = (again && stop == .card(.channel)) || stop.map(Self.stopsAgain) == true
            buttons = [start ? Button(label: copy("accounts.restart"), action: .restart) : pinAgain]
            (way, cancel) = (nil, nil)
        }
        blocks.append(.small(copy("app_sign.stays")))
        return Screen(step: .pin, blocks: blocks, buttons: (way.map { [$0] } ?? []) + buttons, agree: agrees, cancel: cancel)
    }

    /// What the card is to sign, on 用自然人憑證簽署. The accounts as the screens write them.
    enum Signs: Equatable {
        /// The list chosen on the accounts as the card has them: they say it.
        case list
        case declares(String)
        case withdraws(String)
        /// An update, made public once the card signed: all that will be.
        case publishes(String, date: String, shortID: String)
    }

    /// What is known of a record besides its sentence. `today`: its date is the one that changes.
    private func facts(date: String, today: Bool = false, shortID: String) -> [Fact] {
        [
            Fact(label: copy("app_sign.date"), value: today ? copy("app_sign.date_today", ["date": date]) : date),
            Fact(label: copy("confirm.short_id_label"), value: copy("confirm.short_id", ["short_id": shortID])),
        ]
    }

    /// The sentence a record makes public, as the island proof has it: the account is on a line of its own under it.
    private var sentence: String { copy("app_sign.sentence", ["platform": Platform.threads.name]) }
    private var withdraws: String { copy("app_sign.withdraw", ["platform": Platform.threads.name]) }

    /// The line above the buttons with links to the site's terms and privacy statement.
    private func agree(_ key: String) -> Block {
        let (beforePrivacy, after) = Copy.around(copy(key), "privacy_statement")
        let privacy = Button(label: copy("confirm.privacy_statement"), action: .openPrivacy)
        guard key != "app_sign.agree_withdraw" else {
            return .linked(beforePrivacy, privacy, after, small: true)
        }
        let (before, between) = Copy.around(beforePrivacy, "terms_of_use")
        let terms = Button(label: copy("confirm.terms_of_use"), action: .openTerms)
        return .agreement(before, terms: terms, between: between, privacy: privacy, after: after)
    }

    // 感應卡片, the first screen of a first island proof --------------------------------------

    enum CardState: Equatable {
        case waiting
        /// The panel is up, or what follows it goes on; `reached` of the three items are done.
        case running(reached: Int)
        /// It stopped at the item `reached`: the tap again, with this card or another.
        case halted(Flow.Stop, reached: Int)
        /// The card passed. The name on it, masked.
        case read(String)
    }

    /// Until the card came, at either tap: where it goes, above the system's panel. No button of its own: the panel is under it.
    private var waitsForCard: [Block] {
        let demo = SenseDemo(description: copy("app_demo.sense_iphone"), control: Button(label: "", action: .stopDemo, enabled: false), playing: true, played: true)
        return [.title(copy("app_sign.wait_title")), .senseDemo(demo)]
    }

    func card(_ state: CardState, came: Bool = true, demoPlaying: Bool, demoPlayed: Bool) -> Screen {
        let labels = [copy("read.certificate"), copy("read.check"), copy("read.crl")]
        let title = Block.title(copy("app_read.title"))
        switch state {
        case .waiting:
            // First the button, then the card: from the top down, as they are numbered.
            let control = demoPlaying ? Button(label: copy("app_demo.stop"), action: .stopDemo) : Button(label: copy("app_demo.replay"), action: .playDemo)
            return Screen(step: .card, blocks: [
                title,
                .numbered(1, copy("app_sign.card_step_1")),
                .button(Button(label: copy("app_sign.card_start"), action: .readFirst), main: true),
                .numbered(2, copy("app_sign.card_step_2", ["spot": copy("app_read.spot_iphone")])),
                .senseDemo(SenseDemo(description: copy("app_demo.sense_iphone"), control: control, playing: demoPlaying, played: demoPlaying || demoPlayed)),
            ], cancel: cancel)
        case .running(let reached):
            if reached == 0, !came { return Screen(step: .card, blocks: waitsForCard) }
            let list = Block.items(items(labels, reached: reached, running: true, why: nil))
            return Screen(step: .card, blocks: [title] + (reached > 0 ? [.text(copy("app_read.lift"))] : []) + [list])
        case .halted(let stop, let reached):
            let list = Block.items(items(labels, reached: reached, running: false, why: message(stop, tap: 1), report: reportButton(stop)))
            return Screen(step: .card, blocks: [title, list], buttons: [Button(label: copy("app_read.tap_again"), action: .readFirst)], cancel: cancel)
        case .read(let name):
            let (before, after) = Copy.around(copy("app_sign.card_not_this"), "change_card")
            var blocks: [Block] = [title, .items(items(labels, reached: labels.count, running: false, why: nil)), .subheading(copy("pin.card_read"))]
            if !name.isEmpty { blocks.append(.declared(name)) }
            blocks.append(.linked(before, Button(label: copy("app_sign.change_card"), action: .otherCard), after))
            return Screen(step: .card, blocks: blocks, buttons: [Button(label: copy("common.next"), action: .toAccount)], cancel: cancel)
        }
    }

    /// The way on after a card proof that stopped: another, from the PIN.
    private var pinAgain: Button { Button(label: copy("app_read.pin_again"), action: .pinAgain) }
    /// The same after a card that has expired, whose PIN is not to be typed again.
    private var changeCard: Button { Button(label: copy("app_sign.change_card"), action: .pinAgain) }

    // The tap, and what is checked after it ------------------------------------------------

    /// What 感應卡片 shows. Of the list's four items the first two are done
    /// together, once the card has signed.
    enum ReadState: Equatable {
        /// The button was not pressed, or its panel was closed.
        case waiting
        /// The server turned the challenge away as too many, before the tap: the same button again.
        case turnedAway(Flow.Stop)
        /// The tap, or what follows it, is under way; `reached` items are done.
        case running(reached: Int)
        /// The tap ended and the PIN is kept: the same tap again.
        case tapAgain(Flow.Stop)
        /// The card signed and the server turned its state away as too many: the same request again.
        case retry(Flow.Stop)
        /// The card proof is over, at the item `reached`; nil when another could not begin.
        case over(Flow.Stop, reached: Int?)
    }

    /// How many items of the list are done once the card has signed, and once every check before the card's state has passed.
    static let (signedItems, checkedItems) = (2, 3)

    /// Which list the screen of the tap has.
    enum TapList: Equatable {
        /// The card was read before (取得): it signs, its state is asked.
        case signs
        /// The card is read, checked and signs at this tap; then the checks that need the network, and its state.
        case all
        /// The same, then the proof and the submission: an update.
        case publishes

        /// The items done once the card has signed, and once the checks passed.
        var signed: Int { self == .signs ? 1 : Screens.signedItems }
        var checked: Int { self == .signs ? 1 : Screens.checkedItems }
        var known: Int { checked + 1 }
    }

    /// The tap of 用自然人憑證簽署, and what follows it. Until the card came (`came`), where it goes, above the system's panel; then
    /// the list. It goes on by itself.
    func read(_ state: ReadState, list: TapList = .all, came: Bool = true, note: SubmissionNote = .verifying, proofTime: ProofProgressTime? = nil) -> Screen {
        let state4 = says("app_read.state", single: "app_read.state_single")
        let labels: [String]
        switch list {
        case .signs: labels = [copy("app_sign.item_sign"), state4]
        case .all: labels = [copy("read.certificate"), copy("read.check"), copy("read.crl"), state4]
        case .publishes: labels = [copy("read.certificate"), copy("read.check"), copy("read.crl"), state4] + proofLabels
        }
        let title = Block.title(copy("app_sign.title"))
        let back = Button(label: copy("common.back"), action: .back)
        func halted(_ stop: Flow.Stop, at reached: Int) -> Block {
            .items(items(labels, reached: reached, running: false, why: message(stop, tap: 1), report: reportButton(stop)))
        }
        switch state {
        case .waiting:
            return Screen(step: .read, blocks: [title], buttons: [back, Button(label: copy("app_read.tap_again"), action: .readCard)], cancel: cancel)
        case .turnedAway(let stop):
            return Screen(step: .read, blocks: [title] + message(stop, tap: 1).map(Block.message), buttons: [back, Button(label: copy("progress.retry"), action: .readCard)], cancel: cancel)
        case .running(let reached):
            if reached == 0, !came { return Screen(step: .read, blocks: waitsForCard) }
            let progress = Block.items(items(labels, reached: reached, running: true, why: nil, submitLast: list == .publishes, note: note))
            if reached < list.signed { return Screen(step: .read, blocks: [.title(copy("app_sign.busy_title")), progress]) }
            // An update is given up when the app is left before it was sent.
            var blocks: [Block] = [title, .text(copy("app_read.lift"))]
            if list == .publishes, reached < labels.count {
                blocks.append(.text(copy(reached == list.known ? "app_progress.expect" : "app_progress.keep_open")))
            }
            blocks.append(progress)
            if let proofTime { blocks.append(.proofElapsed(copy("progress.elapsed"), proofTime)) }
            return Screen(step: .read, blocks: blocks)
        case .tapAgain(let stop):
            return Screen(step: .read, blocks: [title, halted(stop, at: 0)], buttons: [back, Button(label: copy("app_read.tap_again"), action: .readCard)], cancel: cancel)
        case .retry(let stop):
            return Screen(step: .read, blocks: [title, halted(stop, at: list.checked)], buttons: [back, Button(label: copy("progress.retry"), action: .retryCardState)], cancel: cancel)
        case .over(let stop, let reached):
            let why = reached.map { [halted(stop, at: $0)] } ?? message(stop, tap: 1).map(Block.message) + report(stop)
            return Screen(step: .read, blocks: [title] + why, buttons: [Self.stopsAgain(stop) ? Button(label: copy("accounts.restart"), action: .restart) : Self.isExpired(stop) ? changeCard : pinAgain],
                          // The settings, which the sentence may name, are on the home screen.
                          cancel: Self.isExpired(stop) ? cancel : nil)
        }
    }

    private static func isExpired(_ stop: Flow.Stop) -> Bool {
        if case .certificate("expired", _) = stop { return true } else { return false }
    }

    /// A sentence that speaks of the card's accounts: by the platforms the app knows; with one, it names it.
    private func says(_ key: String, single: String) -> String {
        guard Platform.known.count == 1, let only = Platform.known.first else { return copy(key) }
        return copy(single, ["platform": only.name])
    }

    // Step 4: the card's accounts ------------------------------------------------------------------

    /// The lines under one row (step 4, the table of the line under each row).
    func rowLines(_ row: Flow.StatusRow) -> [String] {
        guard row.known else { return [copy("accounts.row_unknown_platform")] }
        guard row.lastRedacted || row.lastDeclared != nil else { return [copy("accounts.row_unused")] }
        let used = String(row.switchCount)
        let left = String(row.switchesLeft)
        let count = row.switchCount == 0
            ? copy("accounts.row_no_switches_yet", ["switches_left": left])
            : row.switchesLeft > 0
                ? copy("accounts.row_switches", ["switches_used": used, "switches_left": left])
                : copy("accounts.row_used_up", ["switches_used": used])
        guard let name = row.lastDeclared else { return [count] }
        let last = Platform.handle(row.platform, name)
        var lines: [String] = []
        if row.current == nil { lines.append(copy("accounts.row_withdrawn", ["last_declared": last])) }
        lines.append(count)
        if row.switchesLeft == 0 {
            lines.append(row.current != nil ? copy("accounts.row_can_clear") : copy("accounts.row_only_back", ["last_declared": last]))
        }
        return lines
    }

    /// On the home screen after the signatures waited for the confirmation too long (card-proof.md, app：每個畫面).
    func heldTooLongNote(hadConfirmation: Bool = true) -> Notice {
        let text = hadConfirmation ? copy("app_before.confirm_idle") : copy("app_before.before_confirm_idle")
        return Notice(text: text, button: nil, stop: true)
    }

    /// On the home screen after an update the app was left in the middle of: it was not sent.
    func leftNote() -> Notice { Notice(text: copy("app_sign.left"), button: nil, stop: true) }

    /// On the home screen after a card proof that could not start: why, and the server's request ID, if there was one.
    func notStartedNote(_ stop: Flow.Stop) -> Notice {
        Notice(text: message(stop, tap: 1).joined(separator: "\n"), button: nil, stop: true)
    }

    /// On the home screen after a PIN the card refused, which ended the
    /// card proof (card-proof.md, PIN 碼不正確之後): that nothing was made
    /// public, whose card it was (`name`, masked as the core gives it; no
    /// line when it is empty), the tries the card says are left, and what to
    /// do; or that this PIN locked the card.
    func pinRefusedNote(triesLeft: Int?, name: String) -> Notice {
        let whose = name.isEmpty ? [] : [copy("app_before.whose_card", ["name": name])]
        let lines: [String]
        switch triesLeft {
        case 0: lines = [copy("app_before.pin_locked")] + whose + [copy("app_before.pin_unlock")]
        default:
            let left = triesLeft == 2 ? "read.pin_tries_2" : triesLeft == 1 ? "read.pin_tries_1" : "read.pin_tries_unknown"
            lines = [copy("read.pin_incorrect")] + whose + [copy(left), copy("app_before.pin_restart")]
        }
        return Notice(text: lines.joined(separator: "\n"), button: nil, stop: true)
    }

    /// Which of step 4's screens is up.
    enum AccountsMode: Hashable {
        /// Before the PIN, for a first island proof: the card's state is not
        /// known yet, and a field is all there is.
        case firstBefore
        /// The same, for another account.
        case switchBefore
        /// As the step opens: the rows to fill when the card declares
        /// nothing; what it declares and what can be done when it does.
        case open
        /// After "改成別的帳號" (one platform): a field for another account.
        case switching
        /// After "修改帳號清單" (more than one platform): a row for each.
        case editing
        /// From 停用 @alice 的島民證明 of the settings (one platform): what the card
        /// declares, withdrawing it the only thing to do.
        case withdrawing
    }

    /// The card's list as it is: for each platform the screens offer, its account now, or "".
    static func listNow(_ status: Flow.CardStatus) -> [String: String] {
        Dictionary(status.rows.filter(\.known).map { ($0.platform, $0.current ?? "") }, uniquingKeysWith: { first, _ in first })
    }

    private func accountsTitle(_ single: String?) -> Block {
        .title(single.map { copy("accounts.title_single", ["platform": $0]) } ?? copy("accounts.title"))
    }

    /// A row with a field for each platform the app knows; the row as it
    /// is for an account on a platform it does not know. `lines`: whether
    /// a row says its counts.
    private func fields(_ status: Flow.CardStatus, typed: [String: String], errors: [String: String], lines: Bool) -> [Block] {
        status.rows.map { row -> Block in
            guard row.known, let platform = Platform.of(row.platform) else {
                // Shown as the server sent it; kept in the list as it is.
                return .row(name: row.platform, account: row.current ?? "", lines: rowLines(row))
            }
            return field(row, platform, typed: typed, errors: errors, lines: lines ? rowLines(row) : [])
        }
    }

    /// A row with a field, and beside it the preview of the account typed.
    private func field(_ row: Flow.StatusRow, _ platform: Platform, typed: [String: String], errors: [String: String], lines: [String]) -> Block {
        .account(AccountRow(
            platform: row.platform,
            name: platform.name,
            prefix: platform.prefix,
            text: typed[row.platform] ?? "",
            preview: Button(label: copy("app_accounts.preview"), action: .preview(row.platform)),
            lines: lines,
            error: errors[row.platform]))
    }

    /// Which of step 4's ways on lead to a list the card has not signed: it is held to the phone once more, which a line under
    /// the button says before it is pressed (app_accounts.tap_again).
    struct TapsAgain {
        var refresh = false
        var withdraw = false
        /// 下一步, by what the fields hold.
        var next = false
    }

    private func tapNote(_ taps: Bool) -> [Block] { taps ? [.small(copy("app_accounts.tap_again"))] : [] }

    /// The account typed before the PIN (card-proof.md, app：每個畫面, 你的帳號（輸入 PIN 之前）): nothing of what the card
    /// declares, which is not known yet. `switching`: for another account. The first screen: 取消, and no 上一步.
    func accountsBefore(switching: Bool, now: String?, typed: [String: String], errors: [String: String]) -> Screen {
        let threads = Platform.threads
        let row = Flow.StatusRow(platform: threads.id, known: true, current: nil, lastDeclared: nil, switchCount: 0, switchesLeft: 0)
        let blocks: [Block] = [
            accountsTitle(threads.name),
            switching ? now.map { .text(copy("app_sign.switch_now", ["account": $0])) } ?? .subheading(copy("accounts.switch")) : .text(copy("accounts.fill_one_single", ["platform": threads.name])),
            field(row, threads, typed: typed, errors: errors, lines: []),
        ] + previewNote(threads.name, counted: false) + (switching ? [.text(copy("app_accounts.switches_later"))] : [])
        return Screen(
            step: .accounts, blocks: blocks,
            buttons: (switching ? [] : [Button(label: copy("common.back"), action: .back)]) + [Button(label: copy("common.next"), action: .toConfirm)],
            cancel: cancel, accountsMode: switching ? .switchBefore : .firstBefore)
    }

    /// The sentence under the fields about the preview, naming the
    /// platform (the app knows Threads alone). With the switches a typo
    /// costs, unless the screen already says how many are left
    /// (`counted`; card-proof.md, step 4).
    private func previewNote(_ single: String?, counted: Bool) -> [Block] {
        guard let name = single ?? Platform.known.first?.name else { return [] }
        return [.text(copy(counted ? "accounts.preview_note_single_counted" : "accounts.preview_note_single", ["platform": name]))]
    }

    private var cancel: Button { Button(label: copy("common.cancel"), action: .restart) }
    /// 上一步 of step 4's screens opened from it: back to what the card
    /// declares, beside 下一步 as on the other steps; 取消 ends the card
    /// proof (card-proof.md, step 4).
    private var backToDeclared: Button { Button(label: copy("common.back"), action: .backToDeclared) }

    /// Step 4 (design/copy/card-proof.md, step 4, and its "app"), by what
    /// the card declares and by `mode`; the same choices as accountsView,
    /// switchView and editListView of web/src/ui/messages.ts. `typed`: what
    /// each field holds; `errors`: what is wrong with a row, by platform;
    /// `message`: what is wrong with the whole list; `taps`: the ways on that take another tap.
    func accounts(_ status: Flow.CardStatus, mode: AccountsMode = .open, typed: [String: String], errors: [String: String], message: String?, taps: TapsAgain = TapsAgain()) -> Screen {
        var screen = accountsOf(status, mode: mode, typed: typed, errors: errors, message: message, taps: taps)
        // First of all, whatever the card declares (#1017, 3).
        if byAnotherCard { screen.blocks.insert(.text(copy("app_new_card.another_accounts")), at: 1) }
        return screen
    }

    private func accountsOf(_ status: Flow.CardStatus, mode: AccountsMode, typed: [String: String], errors: [String: String], message: String?, taps: TapsAgain) -> Screen {
        let declared = status.rows.contains { $0.current != nil }
        guard declared else { return fill(status, typed: typed, errors: errors, message: message, taps: taps) }
        // No field to write it under: what is wrong with a row is said as what is wrong with the list.
        let whole = message ?? errors.keys.sorted().first.flatMap { errors[$0] }
        // At the limit of a day: what the card declares, and the way back to the start.
        if status.dailyLimit { return declaredNow(status, message: whole) }
        switch mode {
        case .open, .firstBefore, .switchBefore: return declaredNow(status, message: whole, taps: taps)
        case .withdrawing: return declaredNow(status, message: whole, withdrawing: true, taps: taps)
        case .switching: return switching(status, typed: typed, errors: errors, message: message, taps: taps)
        case .editing: return editing(status, typed: typed, errors: errors, message: message, taps: taps)
        }
    }

    /// The card declares nothing: a row to fill for each platform.
    private func fill(_ status: Flow.CardStatus, typed: [String: String], errors: [String: String], message: String?, taps: TapsAgain) -> Screen {
        let single = Self.onePlatform(status)
        let never = status.lastCardProof == nil
        var blocks: [Block] = [
            accountsTitle(single),
            .text(never ? copy("accounts.none_yet") : copy("accounts.nothing_now")),
            .text(single.map { copy("accounts.fill_one_single", ["platform": $0]) } ?? copy("accounts.fill_one")),
        ]
        if status.dailyLimit {
            // The rows as they are, without a field.
            blocks += status.rows.map { row in
                Block.row(name: row.known ? Platform.of(row.platform)?.name ?? row.platform : row.platform, account: "", lines: [])
            }
            if let message { blocks.append(.message(message)) }
            return dailyLimit(status, blocks)
        }
        // One platform: no line under a row never declared, and no rules of switching.
        blocks += fields(status, typed: typed, errors: errors, lines: single == nil || !never)
        if let message { blocks.append(.message(message)) }
        if single == nil {
            blocks.append(.text((never ? copy("accounts.one_per_platform") : copy("accounts.how_change")) + copy("accounts.switches_limited")))
        }
        // A row never declared on one platform says no count: the full sentence.
        blocks += previewNote(single, counted: single == nil || !never)
        return Screen(step: .accounts, blocks: blocks, buttons: [Button(label: copy("common.next"), action: .toConfirm)], under: tapNote(taps.next), cancel: cancel)
    }

    /// The card declares accounts: which, when it last did, "更新島民證明",
    /// and under it the other things that can be done. `withdrawing`: the
    /// cardholder came to withdraw the account, the one thing offered
    /// (card-proof.md, 停用島民證明).
    private func declaredNow(_ status: Flow.CardStatus, message: String?, withdrawing: Bool = false, taps: TapsAgain = TapsAgain()) -> Screen {
        let single = Self.onePlatform(status)
        var blocks: [Block] = [accountsTitle(single), .text(copy("accounts.declared_now"))]
        let current = status.rows.filter { $0.current != nil }
        if single != nil {
            blocks += current.map { Block.declared(Platform.handle($0.platform, $0.current ?? "")) }
        } else {
            blocks += current.map { row in
                row.known
                    ? Block.row(name: Platform.of(row.platform)?.name ?? row.platform, account: Platform.handle(row.platform, row.current ?? ""), lines: [])
                    : Block.row(name: row.platform, account: row.current ?? "", lines: [copy("accounts.row_unknown_platform")])
            }
        }
        if let days = status.daysSince {
            blocks.append(.text(days <= 0 ? copy("accounts.last_proof_today") : copy("accounts.last_proof", ["days_ago": String(days)])))
        }
        if let message { blocks.append(.message(message)) }
        if status.dailyLimit { return dailyLimit(status, blocks) }
        let only = single == nil ? nil : current.first
        let withdraw = only.map { Button(label: copy("accounts.withdraw", ["account": Platform.handle($0.platform, $0.current ?? "")]), action: .withdraw) }
        if withdrawing, let withdraw {
            return Screen(step: .accounts, blocks: blocks + [.button(withdraw, main: true)] + tapNote(taps.withdraw), cancel: cancel, accountsMode: .withdrawing)
        }
        blocks += [
            .button(Button(label: copy("accounts.refresh"), action: .refresh), main: true),
            .small(copy("accounts.refresh_note")),
        ] + tapNote(taps.refresh)
        if let withdraw {
            blocks += [.action(Button(label: copy("accounts.switch"), action: .toSwitch)), .action(withdraw)] + tapNote(taps.withdraw)
        } else {
            blocks.append(.action(Button(label: copy("accounts.edit_list"), action: .editList)))
        }
        return Screen(step: .accounts, blocks: blocks, cancel: cancel)
    }

    /// The card is at the server's limit of a day, `limit` (card-state's
    /// `daily_limit`, card-proof.md, 今天已經到了一天的上限): the sentence with it.
    private func dailyLimitSentence(_ limit: Int) -> String {
        copy("stops.daily_limit", ["daily_limit": String(limit)])
    }

    /// The server's limit of records of the card today (card-proof.md, 今天已經到了一天的上限): under
    /// what the card declares, the sentence and the card's page; 重新放上連結
    /// where the card declares an account the app can hang, and 回到開頭.
    /// Neither is the main button: the card proof goes no further today.
    private func dailyLimit(_ status: Flow.CardStatus, _ blocks: [Block]) -> Screen {
        let rehang = Self.hangable(status).isEmpty ? [] : [Button(label: copy("hang.rehang"), action: .hangFromLimit)]
        return Screen(
            step: .accounts, blocks: blocks + [.message(dailyLimitSentence(status.recordsPerDay)), openingTheProof("hang.look")],
            buttons: rehang + [Button(label: copy("accounts.restart"), action: .restart)], mainButton: false)
    }

    /// The accounts the card declares now on platforms the app knows: those a link can be hung for.
    static func hangable(_ status: Flow.CardStatus) -> [Flow.Account] {
        status.rows.compactMap { row in
            guard row.known, Platform.of(row.platform) != nil, let current = row.current else { return nil }
            return Flow.Account(platform: row.platform, username: current)
        }
    }

    /// 重新放上連結 of a day at the limit: 放到 Threads 個人檔案 for the
    /// accounts the card declares now (card-proof.md, 今天已經到了一天的上限,
    /// app). None of the card proof's steps, and no record this time: no
    /// notes of one. 上一步 back to step 4, 回到開頭 to the home screen.
    /// `copied`, `demoPlaying`, `demoPlayed` as for `hang`.
    func hangFromLimit(_ status: Flow.CardStatus, copied: Bool, demoPlaying: Bool = false, demoPlayed: Bool = false) -> Screen {
        let blocks = hangWhole(Self.hangable(status), shortID: status.shortID, single: Self.onePlatform(status), copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
        return Screen(
            step: .hang, blocks: blocks,
            buttons: [Button(label: copy("common.back"), action: .back), Button(label: copy("accounts.restart"), action: .restart)],
            mainButton: false)
    }

    /// After "改成別的帳號": the account now, a field for another, what
    /// changing it does and what it costs. No field when no switch is left.
    private func switching(_ status: Flow.CardStatus, typed: [String: String], errors: [String: String], message: String?, taps: TapsAgain) -> Screen {
        let single = Self.onePlatform(status)
        guard let row = status.rows.first(where: { $0.known && $0.current != nil }), let platform = Platform.of(row.platform) else {
            return declaredNow(status, message: message)
        }
        let now = Platform.handle(row.platform, row.current ?? "")
        var blocks: [Block] = [accountsTitle(single)]
        if !retryingRedactedAccount { blocks.append(.text(copy("accounts.declared_inline", ["account": now]))) }
        // Used up: no other account can be declared.
        if row.switchesLeft == 0 {
            blocks.append(.text(copy("accounts.row_used_up", ["switches_used": String(row.switchCount)])))
            if let whole = message ?? errors[row.platform] { blocks.append(.message(whole)) }
            return Screen(step: .accounts, blocks: blocks, buttons: [backToDeclared], mainButton: false, cancel: cancel, accountsMode: .switching)
        }
        let cost = row.switchesLeft == 1
            ? copy("confirm.uses_final_switch")
            : copy("accounts.switch_limit", ["switches_left": String(row.switchesLeft - 1)])
        blocks += [
            .subheading(copy("accounts.switch")),
            field(row, platform, typed: typed, errors: errors, lines: []),
        ]
        if let message { blocks.append(.message(message)) }
        blocks.append(.sentences(retryingRedactedAccount ? [cost] : [copy("accounts.switch_effect", ["account": now]), cost]))
        blocks += previewNote(single, counted: true)
        return Screen(step: .accounts, blocks: blocks, buttons: [backToDeclared, Button(label: copy("common.next"), action: .toConfirm)], under: tapNote(taps.next), cancel: cancel, accountsMode: .switching)
    }

    /// After "修改帳號清單": a row for each platform, each changed on its own.
    private func editing(_ status: Flow.CardStatus, typed: [String: String], errors: [String: String], message: String?, taps: TapsAgain) -> Screen {
        let single = Self.onePlatform(status)
        var blocks: [Block] = [accountsTitle(single), .text(copy("accounts.current"))]
        blocks += fields(status, typed: typed, errors: errors, lines: true)
        if let message { blocks.append(.message(message)) }
        blocks.append(.text(copy("accounts.how_change") + copy("accounts.switches_limited")))
        blocks += previewNote(single, counted: true)
        return Screen(step: .accounts, blocks: blocks, buttons: [backToDeclared, Button(label: copy("common.next"), action: .toConfirm)], under: tapNote(taps.next), cancel: cancel, accountsMode: .editing)
    }

    // Step 5: confirming ----------------------------------------------------------------------

    /// What a row does (step 5, the table of what each row does), and for a
    /// switch what it uses up.
    func rowSentences(_ row: Flow.ConsequenceRow) -> [String] {
        var lines: [String]
        switch row.kind {
        case "first": lines = [copy("kinds.first")]
        case "refresh": lines = [row.current == row.username ? copy("kinds.unchanged") : copy("kinds.again")]
        case "withdraw": lines = [copy("kinds.withdraw")]
        default: lines = [row.previous.map { copy("kinds.switch", ["previous": Platform.handle(row.platform, $0)]) } ?? copy("confirm.linked_redacted", ["account": Platform.handle(row.platform, row.username)])]
        }
        if row.kind == "switch" { lines.append(switchUse(row)) }
        return lines
    }

    /// What a switch uses up, by the switches left after it.
    private func switchUse(_ row: Flow.ConsequenceRow) -> String {
        row.switchesLeft == 0 ? copy("confirm.uses_final_switch") : copy("confirm.uses_switch", ["switches_left": String(row.switchesLeft ?? 0)])
    }

    private func row(_ row: Flow.ConsequenceRow, lines: [String]) -> Block {
        .row(
            name: row.known ? Platform.of(row.platform)?.name ?? row.platform : row.platform,
            account: row.known && !row.username.isEmpty ? Platform.handle(row.platform, row.username) : row.username,
            lines: lines)
    }

    private static func allUnchanged(_ rows: [Flow.ConsequenceRow]) -> Bool {
        rows.allSatisfy { $0.kind == "refresh" && $0.current == $0.username }
    }

    /// Step 5 (design/copy/card-proof.md, step 5); the same choices as
    /// confirmView of web/src/ui/messages.ts. With one platform, the
    /// sentence the record makes public, printed as it is; with more, the
    /// whole list and what each row does.
    func confirm(_ status: Flow.CardStatus, _ consequence: Flow.Consequence) -> Screen {
        let single = Self.onePlatform(status)
        let empty = consequence.accounts.isEmpty
        let unchanged = Self.allUnchanged(consequence.rows)
        // The first point says no record can be deleted, in ink and bold: red is for the way on, not for a warning.
        let cannotDelete = copy("app_sign.cannot_delete")
        let hiddenWithdrawal = consequence.rows.contains { $0.kind == "withdraw" && $0.username.isEmpty }
        let kept = hiddenWithdrawal ? "accounts.redacted_withdraw_kept" : empty ? "app_sign.withdraw_kept" : "app_sign.kept_forever"
        let points = [copy("app_sign.private"), copy(kept, ["cannot_delete": cannotDelete])]
        var blocks: [Block] = [.title(copy(empty ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"))]
        let button: String
        if let single, consequence.rows.count == 1, let only = consequence.rows.first, !only.username.isEmpty {
            let account = Platform.handle(only.platform, only.username)
            blocks.append(.text(empty ? copy("confirm.intro_withdraw_all") : copy("app_sign.confirm_intro")))
            blocks.append(.signed(
                empty ? withdraws : copy("app_sign.sentence", ["platform": single]), account: account,
                facts(date: consequence.today, shortID: status.shortID)))
            // First what this one does. A switch: what anyone can tell afterwards, and what it uses up. A withdrawal: the account's
            // search finds the card no more.
            var does: [String] = []
            if empty { does = [copy("app_sign.withdraw_search", ["account": account])] }
            if only.kind == "switch" {
                let linked = only.previous.map { copy("confirm.linked", ["previous": Platform.handle(only.platform, $0), "account": account]) } ?? copy("confirm.linked_redacted", ["account": account])
                does = [linked + switchUse(only)]
            }
            blocks.append(.notes(does + points, bold: cannotDelete))
            button = empty
                ? copy("confirm.button_withdraw", ["account": account])
                : only.kind == "switch" ? copy("confirm.button_switch", ["account": account])
                : copy("app_sign.button_publish_proof")
        } else {
            blocks.append(.text(empty ? copy("confirm.intro_withdraw_all") : copy("confirm.intro")))
            blocks += consequence.rows.map { row($0, lines: rowSentences($0)) }
            blocks += [
                .pair(copy("confirm.date"), consequence.today),
                .pair(copy("confirm.short_id_label"), copy("confirm.short_id", ["short_id": status.shortID])),
            ]
            if !empty {
                if consequence.rows.contains(where: { $0.kind == "withdraw" && !$0.username.isEmpty }) { blocks.append(.text(copy("confirm.withdraw_stays"))) }
                blocks.append(.lead(copy("confirm.listed_together")))
            }
            blocks.append(.notes(points, bold: cannotDelete))
            button = empty ? copy("confirm.button_withdraw_all") : unchanged ? copy("confirm.button_refresh") : copy("confirm.button_declare")
        }
        // Above the buttons: the one link out of this screen, and the card proof is still here on the way back.
        return Screen(
            step: .confirm, blocks: blocks,
            buttons: [Button(label: copy("common.back"), action: .back), Button(label: button, action: .declare)],
            agree: agree(empty ? "app_sign.agree_withdraw" : "app_sign.agree_publish"),
            cancel: cancel)
    }

    private var proofLabels: [String] { [copy("progress.prove"), copy("progress.submit")] }

    /// Step 5 once the button was pressed, no card asked for: it signed
    /// before the confirmation. `reached`: how many items are done (0 to
    /// 2); `stop`: why it stopped at the next one, and whether the record
    /// can be sent again as it is; `recordsPerDay`: the server's limit of a
    /// day as the card's state had it, for `daily_limit`; `note`: what
    /// the submission says while it waits.
    func progress(reached: Int, stop: Flow.Stop?, submitFailed: Bool = false, recordsPerDay: Int? = nil,
                  note: SubmissionNote = .verifying, proofTime: ProofProgressTime? = nil) -> Screen {
        var blocks: [Block] = [.title(copy("progress.title"))]
        if stop == nil, reached < proofLabels.count {
            blocks.append(.text(copy(reached == 0 ? "app_progress.expect" : "app_progress.keep_open")))
        }
        let why = stop.map { submitFailed && !$0.tooMany ? [copy("stops.submit_failed")] : message($0, tap: 1, recordsPerDay: recordsPerDay) }
        blocks.append(.items(items(proofLabels, reached: reached, running: stop == nil, why: why, report: stop.flatMap(reportButton), submitLast: true, note: note)))
        if let proofTime { blocks.append(.proofElapsed(copy("progress.elapsed"), proofTime)) }
        guard let stop else { return Screen(step: .confirm, blocks: blocks) }
        if stop.tooMany {
            // Too many people: the record sent again; the card is not read again.
            return Screen(
                step: .confirm, blocks: blocks,
                buttons: [Button(label: copy("progress.retry"), action: .submitAgain)],
                cancel: cancel)
        }
        // The server takes no card proof for now (docs/api/card-proof.md, `paused`): the same record would be refused again.
        if case .server(let failure) = stop, failure.code == "account_redacted" {
            return Screen(step: .confirm, blocks: blocks, buttons: [Button(label: copy("accounts.switch"), action: .start(.switchAccount))], cancel: cancel)
        }
        if case .server(let failure) = stop, failure.code == "paused" {
            return Screen(step: .confirm, blocks: blocks, buttons: [Button(label: copy("accounts.restart"), action: .restart)])
        }
        var buttons = [pinAgain]
        if submitFailed { buttons.append(Button(label: copy("progress.retry"), action: .submitAgain)) }
        return Screen(step: .confirm, blocks: blocks, buttons: buttons)
    }

    /// The same screen after 重新輸入 PIN 碼, when another card proof could not begin: why, and the same button.
    func progressOver(_ stop: Flow.Stop) -> Screen {
        Screen(
            step: .confirm, blocks: [.title(copy("progress.title"))] + message(stop, tap: 1).map(Block.message) + report(stop),
            buttons: [Self.stopsAgain(stop) ? Button(label: copy("accounts.restart"), action: .restart) : pinAgain])
    }

    // After the record was sent ------------------------------------------------

    /// What the server says was recorded changes nothing: a card proof again.
    private static func recordedUnchanged(_ done: Flow.Done) -> Bool {
        guard let kinds = done.answer.kinds else { return false }
        let current = Dictionary(done.expected.map { ($0.platform, $0.current) }, uniquingKeysWith: { first, _ in first })
        return kinds.allSatisfy { $0.kind == "refresh" && current[$0.platform] == .some($0.username) }
    }

    /// The rows of "證明紀錄記下了這一筆": one for every platform the server
    /// says the record has a kind on, and one for every platform step 5
    /// showed that the answer does not have, in ascending order of
    /// platform. Under a row: what was recorded; where it differs from
    /// step 5, what step 5 said; and that a switch was used when step 5
    /// did not say one would be. The same choices as doneView of
    /// web/src/ui/messages.ts.
    private func recordedRows(_ done: Flow.Done, kinds: [Flow.Recorded]) -> [Block] {
        let expected = Dictionary(done.expected.map { ($0.platform, $0) }, uniquingKeysWith: { first, _ in first })
        // A platform step 5 did not show (the server's answer differs) is named as the app knows it.
        func known(_ platform: String) -> Bool { expected[platform]?.known ?? (Platform.of(platform) != nil) }
        func expectedLine(_ platform: String) -> String {
            let said = expected[platform].map { rowSentences($0).joined() } ?? copy("done.mismatch_no_platform")
            return copy("done.mismatch_expected", ["expected": said])
        }
        var rows: [(platform: String, block: Block)] = kinds.map { kind in
            let shown = expected[kind.platform]
            // kinds.switch names the account the screen knew was replaced.
            let previous = shown?.previous ?? shown?.current
            var lines: [String] = []
            if let username = kind.username, !(kind.kind == "switch" && previous == nil) {
                let recorded = Flow.ConsequenceRow(
                    platform: kind.platform, known: known(kind.platform), kind: kind.kind, username: username,
                    current: shown?.current, previous: previous, switchesLeft: nil)
                lines.append(rowSentences(recorded)[0])
            } else if kind.kind == "withdraw" {
                lines.append(copy("kinds.withdraw"))
            }
            if done.answer.mismatches.contains(kind.platform) {
                lines.append(expectedLine(kind.platform))
                if kind.kind == "switch", shown?.kind != "switch" { lines.append(copy("done.mismatch_switch_used")) }
            }
            return (kind.platform, .row(
                name: known(kind.platform) ? Platform.of(kind.platform)?.name ?? kind.platform : kind.platform,
                account: kind.username.map { known(kind.platform) ? Platform.handle(kind.platform, $0) : $0 } ?? "",
                lines: lines))
        }
        for shown in done.expected where !kinds.contains(where: { $0.platform == shown.platform }) {
            rows.append((shown.platform, row(shown, lines: [expectedLine(shown.platform)])))
        }
        return rows.sorted { $0.platform < $1.platform }.map(\.block)
    }

    /// What the record did to the card's accounts, as the server recorded
    /// it; as step 5 said it when the answer's kinds could not be read.
    static func outcome(_ done: Flow.Done) -> Route.Outcome {
        if done.accounts.isEmpty { return .withdrawn }
        let unchanged = done.answer.kinds == nil ? allUnchanged(done.expected) : recordedUnchanged(done)
        return unchanged ? .unchanged : .changed
    }

    /// The card declared an account before this record (更新, 改成別的帳號): 你的島民證明 has no row of faces then (#1002).
    /// By the card's state as step 5 had it: what the server recorded does not tell an update from the same account again
    /// after 停用島民證明, both `refresh` (spec/record-rules.md).
    static func hadAccount(_ done: Flow.Done) -> Bool { done.expected.contains { $0.current != nil } }

    /// What step 5's list does to the card's accounts.
    static func outcome(_ consequence: Flow.Consequence) -> Route.Outcome {
        if consequence.accounts.isEmpty { return .withdrawn }
        return allUnchanged(consequence.rows) ? .unchanged : .changed
    }

    /// What the proof log recorded, shown only where it is not what step 5
    /// said (card-proof.md, 證明紀錄記下的，和確認時畫面說的不同): under the
    /// card on 你的島民證明, or on a screen of its own when everything was withdrawn.
    private func record(_ done: Flow.Done, single: String?) -> [Block] {
        guard let kinds = done.answer.kinds, !done.answer.mismatches.isEmpty else { return [] }
        let first = done.accounts.isEmpty ? copy("done.record_withdraw_all") : single != nil ? copy("done.record_single") : copy("done.record_list")
        return [.heading(copy("done.recorded")), .text(done.date), .text(first)]
            + recordedRows(done, kinds: kinds)
            + [.text(copy("done.short_id", ["short_id": done.shortID]))]
    }

    /// What the first screen after the record was sent starts with: that
    /// what was recorded differs from step 5, when it does.
    private func mismatch(_ done: Flow.Done) -> [Block] {
        done.answer.mismatches.isEmpty ? [] : [.message(copy("done.mismatch"))]
    }

    /// A sentence of the copy with the link to the card's page in the place of `{open_proof}`.
    private func openingTheProof(_ key: String) -> Block {
        let (before, after) = Copy.around(copy(key), "open_proof")
        return .linked(before, Button(label: copy("done.open_proof"), action: .openProof), after)
    }

    /// Above the title of 你的島民證明 (card-proof.md, 少見的情況): what was
    /// recorded is not what step 5 said, or the answer's kinds could not be read.
    func recordNotes(_ done: Flow.Done) -> [Block] {
        mismatch(done) + (done.answer.kinds == nil ? [.text(copy("done.kinds_unreadable"))] : [])
    }

    /// The other cards that declare the account, on the home screen after an update: no 放到 Threads 個人檔案 says it.
    func othersOnHome(_ done: Flow.Done) -> [String] {
        guard Self.hadAccount(done), Self.outcome(done) == .unchanged else { return [] }
        return otherCards(done).flatMap(\.texts)
    }

    /// A sentence for each account that another card declares too.
    private func otherCards(_ done: Flow.Done) -> [Block] {
        (done.answer.kinds ?? []).filter { $0.kind != "withdraw" && ($0.accountCards ?? 0) > 1 }.compactMap { kind in
            guard let username = kind.username else { return nil }
            let account = (done.expected.first { $0.platform == kind.platform }?.known ?? (Platform.of(kind.platform) != nil))
                ? Platform.handle(kind.platform, username) : username
            return Block.small(copy("done.other_cards", ["account": account]))
        }
    }

    /// 放到 Threads 個人檔案: put the link on the profile (card-proof.md,
    /// 6. 掛上去, app). `single`: the one platform's name, as step 5 decided
    /// it. `copied`: the link was copied. Nothing checks that the link is
    /// on the profile (ADR-0003): 完成 goes back to the home screen. `demoPlaying`: the demonstration is playing;
    /// `demoPlayed`: it has played since the screen came up.
    /// `newCard`: the profile may have the link of the old card's island proof.
    func hang(_ done: Flow.Done, single: String?, newCard: Bool = false, copied: Bool, demoPlaying: Bool = false, demoPlayed: Bool = false, goingOn: Bool = false) -> Screen {
        var blocks = hangWhole(done.accounts, shortID: done.shortID, single: single, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
        // Right above the link.
        if newCard, let link = blocks.firstIndex(where: { if case .link = $0 { return true } else { return false } }) {
            blocks.insert(.text(copy("app_new_card.replace_link")), at: link)
        }
        // The rare cases: a withdrawn account's link, the other cards that declare an account.
        let withdrew = done.answer.kinds.map { $0.contains { $0.kind == "withdraw" } } ?? done.expected.contains { $0.kind == "withdraw" }
        if withdrew { blocks.append(.small(copy("done.withdrawn_link"))) }
        return hangScreen(blocks + otherCards(done), goingOn: goingOn)
    }

    /// 放到 Threads 個人檔案 with its way on, to the home screen. `goingOn`: pressed, and waits for the card put down there.
    func hangScreen(_ blocks: [Block], goingOn: Bool = false) -> Screen {
        Screen(step: .hang, blocks: blocks, buttons: [Button(label: copy(goingOn ? "common.working" : "common.done"), action: .restart, enabled: !goingOn)], mainButton: false)
    }

    /// Every account withdrawn, and the server recorded otherwise than step
    /// 5 said: what it recorded, then the home screen (card-proof.md,
    /// 停用島民證明之後). Recorded as said, the home screen comes at once.
    func withdrawn(_ done: Flow.Done, single: String?) -> Screen {
        Screen(
            step: .withdrawn,
            blocks: mismatch(done) + [.title(copy("done.withdraw_all"))] + record(done, single: single),
            buttons: [Button(label: copy("common.next"), action: .restart)])
    }

    /// Before the home screen, or the step that follows: what the server recorded is not what the confirmation said, or cannot
    /// be read. Nil: nothing to say.
    func recorded(_ done: Flow.Done, single: String?, goingOn: Bool = false) -> Screen? {
        let blocks = recordNotes(done) + record(done, single: single)
        return blocks.isEmpty ? nil : Screen(step: .withdrawn, blocks: blocks, buttons: [Button(label: copy(goingOn ? "common.working" : "common.next"), action: .afterRecorded, enabled: !goingOn)])
    }

    /// On the home screen after a card proof for another face, which the server did not choose.
    func faceNotChangedNote() -> Notice { Notice(text: copy("app_faces.not_changed"), button: nil, stop: true) }

    /// What the home screen says on top once every account was withdrawn:
    /// that it was, and that the link on the profile can go.
    func withdrawnNote(single: String?) -> Notice {
        let unlink = single.map { copy("finish.unlink_single", ["platform": $0]) } ?? copy("done.withdrawn_link")
        return Notice(text: copy("done.withdraw_all") + "\n" + unlink, button: nil)
    }

    /// The card's page, as the screens write it: without the scheme.
    private func address(_ shortID: String) -> String { "\(host)/p/\(shortID)" }

    /// 放到 Threads 個人檔案 without its last buttons, for `accounts` on
    /// platforms the app knows and the card's page (card-proof.md, 6. 掛上去,
    /// app): the title, why, the link; copying it and the public page of
    /// each account side by side, as the demonstration's first frame draws
    /// them; the demonstration, and the line under it that follows it. The card proof's, the home screen's, and
    /// 重新放上連結's of step 4 on a day at the limit.
    func hangWhole(_ accounts: [Flow.Account], shortID: String, single: String?, copied: Bool, demoPlaying: Bool, demoPlayed: Bool) -> [Block] {
        // The public page of each account of the card on a platform the app knows: the short words, and VoiceOver
        // reads whose profile it opens.
        let profiles = accounts.compactMap { account in
            Platform.of(account.platform).map { platform in
                Button(
                    label: copy("hang.open_threads", ["platform": platform.name]),
                    action: .openProfile(account.platform),
                    spoken: copy("done.open_profile", ["account": Platform.handle(account.platform, account.username), "platform": platform.name]))
            }
        }
        var blocks: [Block] = [
            .title(single.map { copy("hang.title_single", ["platform": $0]) } ?? copy("hang.title")),
            .text(single != nil ? copy("hang.why_single") : copy("done.anyone")),
            .link(address(shortID)),
            .buttons([Button(label: copied ? copy("done.copied") : copy("hang.copy"), action: .copyLink, main: true)] + profiles),
        ]
        if let demo = hangDemo(accounts, shortID: shortID, playing: demoPlaying, played: demoPlayed) {
            blocks.append(.demo(demo))
            blocks.append(.demoLine([
                copy("hang.demo_buttons", ["platform": Platform.threads.name]),
                copy("done.step_edit"), copy("done.step_link"), copy("done.step_add"), copy("done.step_paste"),
                copy("hang.demo_result"),
            ]))
        }
        return blocks
    }

    /// The demonstration of hanging the link, for the card's account on
    /// Threads (card-proof.md, the demonstrations); none for a card
    /// without one. Its first screen is this step's own, with this step's
    /// words; the other four are the sketches of Threads.
    func hangDemo(_ done: Flow.Done, playing: Bool, played: Bool = false) -> HangDemo? {
        hangDemo(done.accounts, shortID: done.shortID, playing: playing, played: played)
    }

    private func hangDemo(_ accounts: [Flow.Account], shortID: String, playing: Bool, played: Bool) -> HangDemo? {
        let threads = Platform.threads
        guard let account = accounts.first(where: { $0.platform == threads.id }) else { return nil }
        let handle = Platform.handle(threads.id, account.username)
        let link = address(shortID)
        let words = HangDemo.Words(
            title: copy("hang.title_single", ["platform": threads.name]),
            copy: copy("hang.copy"),
            copied: copy("done.copied"),
            open: copy("hang.open_threads", ["platform": threads.name]),
            edit: copy("app_demo_hang.edit"),
            found: copy("app_demo_hang.found"),
            rows: [copy("app_demo_hang.row_name"), copy("app_demo_hang.row_username"), copy("app_demo_hang.row_bio"), copy("app_demo_hang.row_interests")],
            links: copy("app_demo_hang.row_links"),
            featured: copy("app_demo_hang.row_featured"),
            add: copy("app_demo_hang.add"),
            done: copy("app_demo_hang.done"),
            url: copy("app_demo_hang.url"),
            paste: copy("app_demo_hang.paste"),
            linkTitle: copy("app_demo_hang.link_title"))
        return HangDemo(
            description: copy("app_demo.hang"),
            control: playing
                ? Button(label: copy("app_demo.stop"), action: .stopDemo)
                : Button(label: copy(played ? "app_demo.replay" : "app_demo.start"), action: .playDemo),
            playing: playing,
            played: playing || played,
            account: handle,
            link: link,
            address: "https://" + link,
            words: words)
    }

    /// A whole number with a comma between groups of three digits.
    static func thousands(_ n: Int) -> String {
        let digits = String(n)
        return digits.enumerated().map { i, c in (i > 0 && (digits.count - i) % 3 == 0 ? "," : "") + String(c) }.joined()
    }

    // Why a step stopped -------------------------------------------------------------

    /// 回報問題 under why a step stopped, where it is an error to report
    /// (card-proof.md, "後端回錯誤時", app): it opens the feedback in the
    /// app, with the server's request ID if there is one. Not where the
    /// screen already says how to go on: the tap to make again, a PIN that
    /// is not the card's, an account's form, a list that cannot be sent;
    /// nor when card proofs are stopped or there are too many.
    func report(_ stop: Flow.Stop) -> [Block] {
        reportButton(stop).map { [.action($0)] } ?? []
    }

    /// 回報問題 for `stop`, or none where it is not one to report: in a
    /// progress list, under the halted item's why; a block under the
    /// sentence elsewhere (`report`).
    func reportButton(_ stop: Flow.Stop) -> Button? {
        Self.reportable(stop) ? Button(label: copy("stops.report"), action: .report(Self.requestID(of: stop))) : nil
    }

    static func reportable(_ stop: Flow.Stop) -> Bool {
        switch stop {
        case .card(.noTap), .card(.cancelled), .card(.pinIncorrect), .card(.otherCard), .card(.dropped): return false
        case .pinRefused, .heldTooLong: return false
        case .username, .blocked: return false
        case .server(let failure): return failure.code != "paused" && !failure.tooMany
        default: return true
        }
    }

    private static func requestID(of stop: Flow.Stop) -> String? {
        if case .server(let failure) = stop { return failure.requestID }
        return nil
    }

    /// The sentence for a stop, and after it the server's request ID when
    /// there is one. `tap`: in which tap a card failure happened, 1 or
    /// 3 (CardProofFlow; the sentences differ). Where the copy has no sentence the screen shows
    /// the code alone, as the web page does (web/src/ui/messages.ts): a
    /// reason code the app does not know, a step called out of order.
    /// `recordsPerDay`: the server's limit of a day as the card's state had it,
    /// which the sentence of `daily_limit` says; without it, the code alone.
    func message(_ stop: Flow.Stop, tap: Int, recordsPerDay: Int? = nil) -> [String] {
        switch stop {
        case .card(.noTap): return [copy("app_stops.no_tap", ["spot": copy("app_read.spot_iphone")]), copy("app_stops.no_tap_expired"), copy("app_stops.no_tap_before_2017_08"), copy("app_stops.no_tap_from_2020_12")]
        // These end the card proof on the home screen, which says them (pinRefusedNote, heldTooLongNote).
        case .card(.pinIncorrect), .pinRefused, .heldTooLong: return []
        case .card(.otherCard): return [tap == 3 ? copy("app_stops.other_card_declare") : copy("app_stops.other_card")]
        case .card(.locked): return [copy("stops.card_locked")]
        case .card(.channel): return [copy("app_stops.channel")]
        case .card(.firstGeneration): return [copy("app_stops.first_generation")]
        // The card left: the PIN is kept, but for one that went to the card and was never accepted: that one is typed again (#133).
        case .card(.dropped(.sent)): return [copy("app_stops.pin_maybe_received")]
        case .card(.dropped(let pin)):
            if tap == 3 { return [copy("app_stops.dropped")] }
            return [copy(pin == .accepted ? "app_stops.dropped_pin_kept" : "app_stops.read_dropped")]
        // The panel closed by the cardholder: said only at the tap for another list.
        case .card(.cancelled): return tap == 3 ? [copy("app_stops.tap_cancelled")] : []
        case .card(.failed(let code)): return [copy("stops.card_error", ["code": code])]
        case .certificate(let problem, let date):
            let day = date.flatMap(Self.dateOfCertificateTime)
            switch (problem, day) {
            case ("expired", let day?): return [copy("stops.expired", ["expiry_date": day])] + (newCardInSettings ? [copy("app_new_card.expired")] : [])
            case ("not_yet_valid", let day?): return [copy("stops.not_yet_valid", ["valid_from": day])]
            case ("not_citizen_primary", _): return [copy("stops.not_citizen_primary")]
            case ("unsupported_format", _): return [copy("stops.unsupported_format")]
            case ("ambiguous_certificate", _): return [copy("stops.two_certificates")]
            case ("unknown_issuer", _): return [copy("stops.unknown_issuer")]
            case ("no_certificate", _): return [copy("app_stops.no_certificate")]
            default: return [problem]
            }
        case .revocation(let problem, let days):
            switch (problem, days) {
            case ("crl_stale", let days?): return [copy("stops.crl_stale", ["crl_days": String(days)])]
            case ("crl_rollback", _): return [copy("app_stops.crl_rollback")]
            case ("revoked", _): return [copy("stops.revoked")]
            default: return [copy("stops.crl_unavailable", ["code": problem])]
            }
        case .redactedCurrent(_, let left): return [copy(left > 0 ? "accounts.redacted_current" : "accounts.redacted_exhausted")]
        case .unknownRedactedPlatform: return [copy("accounts.redacted_unknown")]
        case .cardSignature: return [copy("stops.card_error", ["code": "card_signature"])]
        case .artifact: return [copy("stops.artifact")]
        case .core: return [copy("stops.engine")]
        case .username(let platform):
            return [Platform.of(platform).map { copy($0.formatHint) } ?? copy("accounts.format_no_hint")]
        case .blocked(let reason, _):
            if reason == "daily_limit" { return [recordsPerDay.map(dailyLimitSentence) ?? reason] }
            return [reason == "empty" ? copy("accounts.need_one") : copy("accounts.row_cannot_switch")]
        case .challengeNotToday: return [copy("app_stops.date_mismatch")]
        case .state: return ["state"]
        case .server(let failure):
            let requestID = failure.requestID.map { [copy("stops.request_id", ["request_id": $0])] } ?? []
            // Too many people (429, or 503 `busy`; ADR-0026): the same request can be sent again, the card not tapped again.
            if failure.tooMany { return [copy("stops.too_many")] + requestID }
            let sentence: String
            switch failure.code {
            case "challenge_unknown": sentence = copy("stops.challenge_expired")
            case "crl_stale": sentence = copy("stops.server_crl_stale")
            // The server's limit as the card's state had it; without it, the code alone.
            case "daily_limit": sentence = recordsPerDay.map(dailyLimitSentence) ?? failure.code
            // The server takes no card proof for now (docs/api/card-proof.md, `paused`): not a failure to send again.
            case "paused": sentence = copy(failure.proofUntrusted ? "stops.paused_proof_untrusted" : "stops.paused")
            case "account_redacted": sentence = copy("stops.account_redacted")
            case "switch_limit": sentence = copy("stops.switch_limit")
            case "empty": sentence = copy("stops.empty")
            // A record was accepted for this card proof's challenge: it may be public.
            case "challenge_used": sentence = copy("stops.challenge_used", ["code": failure.code])
            case "scope", "platform", "malformed", "challenge_attempts", "proof", "root", "date_order":
                sentence = copy("stops.rejected", ["code": failure.code])
            default: sentence = copy("stops.server_unreadable", ["code": failure.code])
            }
            return [sentence] + requestID
        }
    }

    /// The server takes no card proof for now.
    static func isPaused(_ stop: Flow.Stop) -> Bool {
        if case .server(let failure) = stop { return failure.code == "paused" }
        return false
    }

    /// A card proof begun again would stop at the same: the server takes none for now, or the card has a redacted account on a
    /// platform the app does not know, until a newer app (card-proof/app-screens.md). Its only button is 回到開頭.
    static func stopsAgain(_ stop: Flow.Stop) -> Bool {
        if case .unknownRedactedPlatform = stop { return true }
        return isPaused(stop)
    }

    /// A certificate's time, YYMMDDHHMMSS (UTC), as its date in Taiwan.
    static func dateOfCertificateTime(_ time: String) -> String? {
        let digits = time.utf8.map { Int($0) - 48 }
        guard digits.count == 12, digits.allSatisfy({ (0...9).contains($0) }) else { return nil }
        let pair = { (i: Int) in digits[i] * 10 + digits[i + 1] }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let parts = DateComponents(year: 2000 + pair(0), month: pair(2), day: pair(4), hour: pair(6), minute: pair(8), second: pair(10))
        return calendar.date(from: parts).map(CardProofFlow.dateInTaiwan)
    }
}
