import Foundation

/// The home screen (#736, 定了的, 1 to 5; design/copy/app.md, 主畫面), in
/// the place of the card proof's step 1: the introduction while the phone
/// keeps no island proof, the card when it keeps one (KeptProof). Pure
/// functions, as the rest of Screens; the sentences come from the copy.
extension Screens {
    enum PauseReason: String {
        case maintenance
        case proofUntrusted = "proof_untrusted"
        case unknown

        @MainActor
        static func fromConfig(_ config: Data) -> Self? {
            guard CardProofFlow.paused(config) == true else { return nil }
            let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any]
            return (body?["pause_reason"] as? String).flatMap(Self.init(rawValue:)) ?? .unknown
        }

        var copyKey: String {
            switch self {
            case .maintenance: return "before.paused"
            case .proofUntrusted: return "before.paused_proof_untrusted"
            case .unknown: return "before.paused_unknown"
            }
        }
    }

    /// What the home screen is drawn from besides the kept proof: what
    /// card-proof.md's step 1 says above and in place of its button, and
    /// the reminder's row.
    struct HomeState {
        /// On top, when the app was opened from the reminder.
        var notice: Notice?
        /// The maintainer stopped taking card proofs, as the server's config
        /// said: said in place of the button that starts one.
        var pauseReason: PauseReason?
        var paused: Bool { pauseReason != nil }
        /// The day from which this version can no longer do a card proof,
        /// for a build older than the server's lowest: said above
        /// everything, and a card proof goes on as usual.
        var updateFrom: String?
        /// Why the card proof before ended here: what it held was held too
        /// long, or the card refused the PIN (heldTooLongNote, pinRefusedNote).
        var ended: Notice?
        /// The card proof done last withdrew every account: what to say of it (withdrawnNote).
        var withdrawn: Notice?
        /// What the card proof just done did, when it left an account; and whether the card is still to be put down.
        var finished: JustFinished?
        var cardLands = false
        /// The server turned the start away as too many: said right above
        /// the button, which stays (card-proof.md, step 1, 人太多的時候).
        var busy = false
        /// The button was pressed and the server has not answered yet.
        var starting = false
        var reminder = HomeReminder()
        /// Today, Taiwan's date: how long ago the last card proof was is counted to it.
        var today: Day
        var display: ProofDisplay? = nil
        var interruptedProof = false
    }

    /// What a card proof that left an account did, as the home screen says it right after it (#1003).
    enum Finished: Equatable { case got, updated, switched }

    /// `did` on the day `on` of the phone, in Taiwan: said that day only, also in an app that stays open for longer.
    struct JustFinished: Equatable {
        var did: Finished
        var on: Day
        /// Of an update, that other cards declare the account too: said nowhere else.
        var others: [String] = []
    }

    /// The card's first account, also after a withdrawal; the same account
    /// again; or another in its place. Nil when no account is left.
    static func finished(_ done: Flow.Done) -> Finished? {
        switch outcome(done) {
        case .withdrawn: return nil
        case .unchanged: return .updated
        case .changed: return hadAccount(done) ? .switched : .got
        }
    }

    private func finishedTitle(_ finished: Finished, account: String) -> String {
        switch finished {
        case .got: return appCopy("home.finished_got")
        case .updated: return appCopy("home.finished_updated")
        case .switched: return appCopy("home.finished_switched", ["account": account])
        }
    }

    /// More days than this since the last card proof, and it is more than
    /// the three months recommended: the card's page says so in amber
    /// (worker/src/views.ts, RECENT_DAYS), and the home screen too (#736, 定了的, 4).
    static let recentDays = 90

    /// The days from `day` to `today`; nil when `day` is not a day.
    static func days(since day: String, to today: Day) -> Int? {
        guard let from = Day(iso: day) else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let date = { (d: Day) in calendar.date(from: DateComponents(year: d.year, month: d.month, day: d.day, hour: 12)) }
        guard let a = date(from), let b = date(today), let days = calendar.dateComponents([.day], from: a, to: b).day else { return nil }
        // A day after today (a clock set back) is today.
        return max(0, days)
    }

    /// The last card proof was more than `recentDays` before `today`.
    static func isStale(_ lastCardProof: String, today: Day) -> Bool {
        (days(since: lastCardProof, to: today) ?? 0) > recentDays
    }

    /// The home screen. `kept`: the island proof the phone keeps, if any.
    func home(_ kept: KeptProof?, _ state: HomeState) -> Screen {
        var warnings: [Notice] = []
        if state.interruptedProof {
            warnings.append(Notice(
                text: appCopy("interrupted_proof.body"),
                button: Button(label: appCopy("interrupted_proof.close"), action: .dismissInterruptedProof),
                stop: true, title: appCopy("interrupted_proof.title")))
        }
        if let updateFrom = state.updateFrom {
            warnings.append(Notice(text: copy("app_before.update_soon", ["min_app_from": updateFrom, "store": Self.store]), button: update))
        }
        if let ended = state.ended { warnings.append(ended) }
        if let withdrawn = state.withdrawn { warnings.append(withdrawn) }
        var blocks: [Block] = []
        // No platform table yet: by the platforms the app has its own definition of; one platform: step 5 says it.
        if kept == nil, Platform.known.count != 1 {
            blocks += [.text(copy("before.one_proof")), .strong(copy("before.listed_together"))]
        }
        // Card proofs stopped: said in place of the button that starts one; too many: right above it (card-proof.md, step 1).
        if let reason = state.pauseReason { blocks.append(.message(copy(reason.copyKey))) } else if state.busy { blocks.append(.message(copy("before.busy"))) }
        guard let kept, let platform = Platform.of(kept.platform) else {
            return intro(state, warnings: warnings, blocks: blocks)
        }
        return keptHome(kept, platform: platform, state: state, warnings: warnings, blocks: blocks)
    }

    private func intro(_ state: HomeState, warnings: [Notice], blocks: [Block]) -> Screen {
        let intro = HomeIntro(
            picture: IntroPicture(
                description: appCopy("home.picture_told"),
                profile: appCopy("home.picture_title"),
                account: appCopy("home.picture_account"),
                link: appCopy("home.picture_link", ["domain": host])),
            title: [appCopy("home.title_1"), appCopy("home.title_2")],
            lead: appCopy("home.lede"),
            need: appCopy("home.need"),
            remind: state.reminder.on ? remindRow(state.reminder) : nil,
            notOfficial: appCopy("home.not_official"),
            pages: [
                Button(label: appCopy("settings.faq"), action: .openFAQ),
                Button(label: appCopy("settings.privacy"), action: .openPrivacy),
            ])
        // Under the picture, closed: why the card, how to apply.
        let questions: [Block] = [
            .question(copy("before.why_physical"), [.text(copy("before.why_physical_card")), .text(copy("before.why_physical_mobile"))]),
            .question(copy("before.how_to_get"), [
                .text(copy("before.how_to_get_counter")),
                .button(Button(label: copy("before.find_office"), action: .findOffice), main: false),
                .action(Button(label: copy("before.how_to_get_moica"), action: .howToApply)),
            ]),
        ]
        let get = state.paused ? [] : [Button(label: appCopy("home.get"), action: .start(.get), enabled: !state.starting)]
        return Screen(step: .home, blocks: blocks, buttons: get, under: questions, warnings: warnings, notice: state.notice, settings: settingsButton, home: .intro(intro))
    }

    private func remindRow(_ reminder: HomeReminder) -> HomeRow {
        HomeRow(button: Button(label: appCopy("home.remind"), action: .adjustReminder), value: reminder.on ? reminder.day?.iso : appCopy("home.remind_off"))
    }

    private func keptHome(_ kept: KeptProof, platform: Platform, state: HomeState, warnings: [Notice], blocks: [Block]) -> Screen {
        let days = Self.days(since: kept.lastCardProof, to: state.today) ?? 0
        let stale = Self.isStale(kept.lastCardProof, today: state.today)
        let checked: String
        if stale {
            checked = appCopy("home.stale", ["days": String(days)])
        } else if days == 0 {
            checked = appCopy("home.checked_today")
        } else {
            checked = appCopy("home.checked", ["days": String(days)])
        }
        let handle = kept.hiddenBy == nil ? Platform.handle(kept.platform, kept.account) : ""
        let spoken: String
        switch kept.hiddenBy {
        case .accountOwner: spoken = copy("display_stop.owner_hidden")
        case .other: spoken = copy("display_stop.other_hidden")
        case .redacted: spoken = copy("display_stop.redacted")
        default: spoken = cardTold(platform: platform.name, account: handle, ordinal: kept.ordinal, date: kept.lastCardProof)
        }
        let card = Button(label: handle, action: .openProof, spoken: spoken)
        let share = Button(label: appCopy("home.share"), action: .shareOn(platform.id))
        let shareOther = Button(label: copy("app_done.share_other"), action: .share)
        let update = Button(label: appCopy("home.update"), action: .start(.update), enabled: !state.starting)
        // The page of faces, no card needed to look (#736, 定了的, 3 and 22): the first row, after sharing when that is one.
        let faces = HomeRow(button: Button(label: appCopy("home.faces"), action: .allFaces))
        var rows: [HomeRow] = []
        // More than three months: updating is the main button, sharing the first of the rows (#736, 定了的, 4).
        if state.display != nil {
            rows = [faces]
        } else if stale {
            rows = [HomeRow(button: share), faces]
        } else {
            rows = [faces] + (state.paused ? [] : [HomeRow(button: update)])
        }
        if state.display == nil {
            rows.append(HomeRow(button: Button(label: appCopy("home.hang"), action: .hangKept)))
        }
        // Not answered yet: the question in the place of the reminder's row (#736, 定了的, 5).
        var ask: HomeAsk?
        if state.reminder.ask {
            ask = HomeAsk(
                question: appCopy("home.remind_ask"),
                yes: Button(label: appCopy("reminder.turn_on"), action: .answerReminder(open: true)),
                no: Button(label: appCopy("home.remind_no"), action: .answerReminder(open: false)))
        } else {
            rows.append(remindRow(state.reminder))
        }
        let home = HomeKept(
            image: kept.imageNow, card: card, checked: checked, stale: stale, rows: rows, ask: ask, expires: state.reminder.expires, name: copy("common.service_name"), refresh: appCopy("home.refresh"),
            finished: state.finished.flatMap { $0.on == state.today && kept.hiddenBy == nil ? $0 : nil }.map { HomeFinished(title: finishedTitle($0.did, account: handle), share: state.display == nil ? appCopy("home.finished_share") : nil, cardLands: state.cardLands, others: $0.others) },
            lands: state.cardLands)
        let blocks = blocks + (state.display?.blocks(copy) ?? [])
        if stale || state.display != nil {
            // Stopped card proofs: no button to start one, the message in its place.
            return Screen(step: .home, blocks: blocks, buttons: state.paused ? [] : [update], warnings: warnings, notice: state.notice, settings: settingsButton, home: .kept(home))
        }
        return Screen(step: .home, blocks: blocks, top: share, beside: shareOther, warnings: warnings, notice: state.notice, settings: settingsButton, home: .kept(home))
    }

    /// The card the server draws, in words for VoiceOver: all the card
    /// writes, as the alt text of its link preview has it (card-proof.md,
    /// 你的島民證明和卡面; #923). The words on the card's picture need only
    /// come to 3:1 (design/DESIGN.md, 無障礙), so the ordinal and the day
    /// (`YYYY-MM-DD`) are told too; without an ordinal, the sentence
    /// without one. `account` is as the card writes it (`@alice`).
    func cardTold(platform: String, account: String, ordinal: Int?, date: String) -> String {
        let values = ["platform": platform, "account": account, "date": date]
        return ordinal.map { copy("done.card_told", values.merging(["ordinal": Self.thousands($0)]) { $1 }) } ?? copy("done.card_told_unnumbered", values)
    }

    /// What sharing the kept island proof posts, to the platform's composer
    /// and to the share sheet alike (card-proof.md, 分享到 Threads): the
    /// sentence, with the card's ordinal written as the card's page writes
    /// it, or without a number when the server's answer had none; and on the
    /// line under it the card's page with the version of its link preview
    /// (`?v=`): an address that changes whenever anything drawn on the card
    /// does, so that a platform which keeps previews by address shows the
    /// card as it is now (spec/records-response.md). Only this link carries
    /// it: the one for the profiles is the card's page.
    func shared(_ kept: KeptProof, page: URL) -> String? {
        guard let platform = Platform.of(kept.platform) else { return nil }
        let values = ["platform": platform.name, "account": Platform.handle(kept.platform, kept.account)]
        let text = kept.ordinal.map { copy("done.share_text", values.merging(["ordinal": Self.thousands($0)]) { $1 }) } ?? copy("done.share_text_unnumbered", values)
        let link = kept.cardImageVersion.map { "\(page.absoluteString)?v=\($0)" } ?? page.absoluteString
        return "\(text)\n\(link)"
    }

    /// "放到 Threads 個人檔案上" of the home screen: the card proof's screen
    /// for the island proof kept, with the same way back here. None of
    /// a card proof's steps, and no notes of a record.
    func hangKept(_ kept: KeptProof, copied: Bool, demoPlaying: Bool = false, demoPlayed: Bool = false) -> Screen {
        let account = Flow.Account(platform: kept.platform, username: kept.account)
        let single = Platform.known.count == 1 ? Platform.of(kept.platform)?.name : nil
        return hangScreen(hangWhole([account], shortID: kept.shortID, single: single, copied: copied, demoPlaying: demoPlaying, demoPlayed: demoPlayed))
    }
}
