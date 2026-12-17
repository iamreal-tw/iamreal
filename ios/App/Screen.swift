import Foundation

/// What one screen of the card proof shows, top to bottom: every word on
/// it and every button. CardProofModel makes it; CardProofView draws it
/// and nothing else, so what a test reads here is what the screen says.
struct Screen: Equatable {
    /// Which screen it is. The comments here and in the rest of the app
    /// number them as the headings of design/copy/card-proof.md do: the home
    /// screen in the place of step 1, the accounts step 4, the confirmation
    /// step 5; the two between are named, 輸入 PIN 碼 and then 感應卡片. Which step of how
    /// many the screen says it is, is the route's to say (Route): `place`.
    enum Step: Hashable {
        /// In the place of the home screen: this version can no longer do a
        /// card proof, this phone cannot read a card.
        case unavailable
        case home
        /// 感應卡片, the first of a first island proof: the card is read, without a PIN.
        case card
        /// 用自然人憑證簽署: what is signed, and the PIN.
        case pin
        /// The same once its button was pressed: the tap, and what follows it.
        case read
        case accounts
        /// The confirmation, and the record on its way.
        case confirm
        /// 你的島民證明.
        case yours
        /// 放到 Threads 個人檔案; also from the home screen, and on a day at the limit.
        case hang
        /// The page of faces.
        case faces
        /// Every account withdrawn, and the server recorded otherwise than step 5 said.
        case withdrawn
        /// 換了新的自然人憑證, opened from the settings: what a new card means, and its first island proof.
        case newCard
        /// 這是另一張自然人憑證: an update was signed by another card than the one of the island proof kept, and nothing was sent.
        case anotherCard, redacted
    }

    var step: Step
    /// "第 2 步，共 6 步" above the screen; nil on a screen that is none of
    /// the card proof's steps. The model's to say, which knows the route.
    var place: Route.Place?
    var blocks: [Block]
    /// The buttons under the blocks, in their order; the last is the way
    /// on, and the main button of the screen unless
    /// `mainButton` is false.
    /// Two side by side, the way on on the right; one under the other where
    /// either's words do not fit on one line in half the width, or where
    /// there are more than two, the way on on top (design/DESIGN.md, the
    /// components: buttons).
    var buttons: [Button] = []
    /// Right above `buttons`: what pressing them accepts, with its link.
    var agree: Block?
    /// The screen's main button alone above `buttons`, as wide as the
    /// screen: the home screen's sharing (design/DESIGN.md, the components: buttons).
    var top: Button?
    /// Beside `top`, a small square button drawn as the system's share
    /// symbol; its label is only spoken (the home screen's share sheet).
    var beside: Button?
    /// Under the buttons: what is not to read before the way on (the
    /// list of 感應卡片 while the card is read, so that the buttons do not move when it
    /// comes; step 1's questions).
    var under: [Block] = []
    /// The last of `buttons` is the screen's main button (design/DESIGN.md,
    /// the components: one main button on a screen).
    var mainButton = true
    /// The way out at the very bottom: drops the PIN and goes back to the home screen.
    var cancel: Button?
    /// Above everything, in their order: that this version stops being
    /// able to do a card proof on a day, why the card proof before ended
    /// (after five minutes, a PIN the card refused).
    var warnings: [Notice] = []
    /// Above the step, under the warnings: the note of a reminder the app was opened from.
    var notice: Notice?
    /// Above the step, under the note: what a card proof begun in the settings is for. The model's to say, which knows the route.
    var underWay: UnderWay?
    /// On the right of the header: the settings (the home screen).
    var settings: Button?

    /// The home screen, in the place of step 1 (#736, 定了的, 2 to 4): what
    /// it shows above the buttons and under them. Nil on every other screen.
    var home: Home?

    /// "你的島民證明" and the page of faces (#736, 定了的, 19 to 23): the
    /// card, its face's name and credit, and the faces to pick. Nil on
    /// every other screen.
    var faces: FacePicker?

    /// Step 4 after "改成別的帳號" or "修改帳號清單": another page under
    /// the same title as what the card declares. Nil for the others.
    var accountsMode: Screens.AccountsMode?

    /// How many times the home screen came up with a note on top it is to be read from: the reminder's notification opened it, or
    /// a card proof could not start. Each is another page, its note in sight though the home screen was scrolled down. The model's to say.
    var homeAnew = 0

    /// Which page a screen is: its step, its title, and on step 4 which
    /// of its pages. Another page is drawn anew, from its top (ScreenView);
    /// a change on the same page (typing, the progress, 已複製) is not.
    struct Page: Hashable {
        var step: Step
        var title: String
        var accountsMode: Screens.AccountsMode?
        var homeAnew: Int
    }

    var page: Page {
        var title = ""
        for case .title(let text) in blocks { title = text; break }
        switch home {
        case .intro(let intro): title = intro.title.joined()
        case .kept: title = "kept"
        case nil: break
        }
        if let faces { title = faces.title }
        return Page(step: step, title: title, accountsMode: accountsMode, homeAnew: homeAnew)
    }

    /// Every sentence on the screen, in its order: for tests. The
    /// header's are not among them: they are not card-proof.md's.
    var texts: [String] {
        warnings.flatMap(\.texts) + (notice?.texts ?? []) + (underWay?.texts ?? []) + (home?.texts ?? []) + (faces?.texts ?? []) + blocks.flatMap(\.texts) + (agree?.texts ?? []) + (top.map { [$0.label] } ?? []) + (beside.map { [$0.label] } ?? []) + buttons.map(\.label) + (home?.rowTexts ?? []) + under.flatMap(\.texts) + (home?.endTexts ?? []) + (cancel.map { [$0.label] } ?? [])
    }

    /// The home screen right after a card proof.
    var saysFinished: Bool {
        guard case .kept(let kept) = home else { return false }
        return kept.finished != nil
    }

    /// Whether a PIN can be typed on this screen.
    var takesPIN: Bool {
        blocks.contains { if case .pinField(_, let open) = $0 { return open } else { return false } }
    }
}

/// The home screen (#736, 定了的, 2 to 4; design/copy/app.md, 主畫面): the
/// introduction while no island proof is kept, the card when one is.
enum Home: Equatable {
    case intro(HomeIntro)
    case kept(HomeKept)

    /// The words above the screen's blocks, in their order.
    var texts: [String] {
        switch self {
        case .intro(let intro): return intro.title + [intro.lead]
        case .kept(let kept):
            let card = [kept.card.spoken ?? kept.card.label, kept.checked]
            guard let finished = kept.finished else { return card }
            return [finished.title] + card + finished.others + (finished.share.map { [$0] } ?? [])
        }
    }

    /// Under the buttons: the introduction's requirements and picture;
    /// the rows of a kept island proof, each label and the value after it.
    var rowTexts: [String] {
        switch self {
        case .intro(let intro): return [intro.need, intro.citizensOnly, intro.picture.description]
        case .kept(let kept): return kept.rows.flatMap(\.texts) + (kept.ask?.texts ?? []) + (kept.expires.map { [$0] } ?? [])
        }
    }

    /// Under the introduction's questions: the reminder's row, while it is on, and the end of the screen.
    var endTexts: [String] {
        guard case .intro(let intro) = self else { return [] }
        return (intro.remind?.texts ?? []) + [intro.notOfficial] + intro.pages.map(\.label)
    }
}

/// The introduction's picture: a sketch of a profile on Threads, and an
/// island proof card laid over its lower edge (design/copy/app.md,
/// 還沒有島民證明時). Fixed examples, the same whoever looks.
struct IntroPicture: Equatable {
    /// What VoiceOver reads in the place of the whole picture.
    var description: String
    /// The words on the sketch of the profile: what it is, the account, the link.
    var profile: String
    var account: String
    var link: String
}

/// The home screen with no island proof kept: the introduction. Its button
/// is the screen's `buttons`, its questions the screen's `under`.
struct HomeIntro: Equatable {
    var picture: IntroPicture
    /// The headline's two lines.
    var title: [String]
    var lead: String
    /// What is needed, in one line under the button.
    var need: String
    var citizensOnly: String
    /// Under the questions, only while the reminder is on: after every
    /// account was withdrawn or the phone forgot the island proof, it is
    /// changed and turned off here all the same.
    var remind: HomeRow?
    /// At the end of the screen: that it is no certification of Threads or
    /// the government, and 常見問題 and 隱私權說明, which open in the browser.
    var notOfficial: String
    var pages: [Button]
}

/// The home screen with an island proof kept: the card, how long ago it
/// was last checked, and under the buttons the other things to do.
struct HomeKept: Equatable {
    /// The card's image as the server drew it, a PNG; none until it came.
    /// Pressed, the card's page opens (`card.action`).
    var image: Data?
    var card: Button
    var checked: String
    /// More than the three months recommended: the line is amber.
    var stale: Bool
    var rows: [HomeRow]
    /// In the place of the reminder's row, until it is answered: whether to turn it on.
    var ask: HomeAsk?
    /// Under the reminder's row, or under the question: the card's certificate ends before the reminder's day.
    var expires: String?
    /// The service's name, which the card drawn until the image came has under the mark.
    var name: String
    /// The name of the action that does what pulling down does, for VoiceOver: one cannot pull down with it.
    var refresh: String
    /// Right after a card proof.
    var finished: HomeFinished?
    /// The card is put down now: right after a card proof, or with the face just chosen.
    var lands = false
}

/// What the home screen says right after a card proof that left an account
/// (#1003; design/copy/app.md, 有島民證明時): over the card that it is done, over the main button to share it.
struct HomeFinished: Equatable {
    var title: String
    var share: String?
    /// The screen comes up for the first time: its card is put down (CardLanding).
    var cardLands: Bool
    /// Under the day, in small words: the other cards that declare the account (done.other_cards).
    var others: [String] = []
}

/// One row under the home screen's buttons: what it does, and on the
/// right what it is set to (the reminder's next day).
struct HomeRow: Equatable {
    var button: Button
    var value: String?

    var texts: [String] { [button.label] + (value.map { [$0] } ?? []) }
}

/// The reminder as the home screen has it (ReminderScreens.home): whether it
/// is on, the day of the next one (none when it came, and waits for the next
/// card proof), whether to ask for it, and the sentence of a certificate
/// that ends before it.
struct HomeReminder: Equatable {
    var on = false
    var day: Day?
    var ask = false
    var expires: String?
}

/// The home screen's question whether to turn the reminder on, asked once
/// (#736, 定了的, 5). Neither button is the screen's main one.
struct HomeAsk: Equatable {
    var question: String
    var yes: Button
    var no: Button

    var texts: [String] { [question, yes.label, no.label] }
}

/// 選一張卡面 of a card proof and the page of faces (design/copy/card-proof.md, 你的島民證明和卡面): the card fixed on top, the
/// categories, the grid. The buttons at the bottom are the screen's.
struct FacePicker: Equatable {
    var title: String
    /// The card as the server drew it, with its face now or the one picked; none until it came.
    var image: Data?
    /// Until it came, or when it did not, the face's thumbnail in its place.
    var interim: InterimCard?
    /// The card as drawn with neither: the account, and the service's name over it.
    var account: String
    /// The card in words for VoiceOver: all the card writes (Screens.cardTold); none when there is no card.
    var told: String?
    var name: String
    /// The server is drawing the face picked.
    var loading: Bool
    /// The name and the credit of the face shown, one line; none for the face the server draws itself.
    var caption: String?
    /// The credit at the end of the caption, and where it leads: the credit is a link then.
    var credit: String?
    var creditURL: URL?
    var creditOpensInApp = false
    var designerNotice: String?
    /// In place of the grid: the list could not be had.
    var unavailable: String?
    /// Where `unavailable` would be: the card's face is no longer in the list (its offering stopped, #1690), so once the card
    /// changes away it cannot choose it back.
    var currentStopped: String?
    /// The categories as tabs, and which is chosen.
    var categories: [Button]
    var category: Int?
    /// The faces of the category chosen.
    var tiles: [FaceTile]
    /// The faces of every category, in the order of the tabs: the pages slid between.
    var pages: [[FaceTile]] = []
    /// A line under the tab at the top of each page, in the order of the tabs: 限定 says up to which ordinal (#1918).
    var notes: [String?] = []
    func note(at page: Int) -> String? { notes.indices.contains(page) ? notes[page] : nil }
    var recommendations: [FaceTile] = []
    /// Above the button at the bottom: what pressing it takes, or why it cannot be pressed today.
    var above: String?
    /// `above` says why it goes no further (drawn on --stop), not what pressing the button takes.
    var aboveStops = false
    /// Above the button at the bottom, why the face pressed was not chosen: choosing again takes a card proof
    /// (faces.expired), or the code of any other reason, and the request's ID under it.
    var failed: [String] = []
    var texts: [String] {
        let visibleTiles = recommendations + tiles
        let note = category.flatMap(note(at:))
        return [title] + [caption, designerNotice, unavailable, currentStopped].compactMap { $0 } + categories.map(\.label)
            + (note.map { [$0] } ?? [])
            + visibleTiles.flatMap { [$0.name] + ($0.badge.map { [$0] } ?? []) } + (above.map { [$0] } ?? [])
            + failed
    }
}

/// The card while the server has not drawn it: the face's thumbnail, which has no words on it, where the card is, so that nothing moves when that image comes (#880). The words are the server's only.
struct InterimCard: Equatable {
    /// Where the card is on the server's image, in its pixels, and the radius of its corners (docs/api/card-proof.md, `face-preview`).
    struct Place: Equatable {
        static let image = CGSize(width: 1200, height: 630)

        var card: CGRect
        var radius: CGFloat

        static let recent = Place(card: CGRect(x: 158, y: 36, width: 884, height: 558), radius: 37)
        /// More than 90 days after the last card proof.
        static let stale = Place(card: CGRect(x: 206, y: 36, width: 788, height: 498), radius: 33)
    }

    var thumbnail: Data
}

/// One face to pick: its thumbnail, marked when it is the one shown.
struct FaceTile: Equatable {
    var code: String
    var name: String
    var thumbnail: Data?
    var picked: Bool
    var action: Action
    /// A small label on the thumbnail: 使用中, on the page of faces (#1001).
    var badge: String? = nil
}

/// A box above the step: a sentence and a button under it, or the sentence alone.
/// `stop`: it says why a card proof stopped (drawn on --stop, not on --soft).
struct Notice: Equatable {
    var text: String
    var button: Button?
    var stop = false
    var title: String? = nil

    var texts: [String] { (title.map { [$0] } ?? []) + [text] + (button.map { [$0.label] } ?? []) }
}

/// The face an update is for, above its steps (design/copy/card-proof.md, 你的島民證明和卡面, app).
struct UnderWay: Equatable {
    var title: String
    /// The face's thumbnail, when it is here.
    var picture: Data? = nil

    var texts: [String] { [title] }
}

/// Counts time spent proving and submitting, including retries.
struct ProofProgressTime: Equatable {
    private(set) var startedAt: TimeInterval? = nil
    private var accumulated: TimeInterval = 0

    mutating func resume(at now: TimeInterval) {
        if startedAt == nil { startedAt = now }
    }

    mutating func pause(at now: TimeInterval) {
        accumulated = elapsed(at: now)
        startedAt = nil
    }

    private func elapsed(at now: TimeInterval) -> TimeInterval {
        accumulated + (startedAt.map { max(0, now - $0) } ?? 0)
    }

    func text(_ template: String, at now: TimeInterval) -> String {
        template.replacingOccurrences(of: "{seconds}", with: String(Int(elapsed(at: now))))
    }
}

enum Block: Equatable {
    case title(String)
    case heading(String)
    /// A heading of one item among others, smaller than `heading`.
    case subheading(String)
    case text(String)
    /// Sentences written one after another as one paragraph.
    case sentences([String])
    /// The account the card declares now, on its own line (step 4).
    case declared(String)
    /// A paragraph as conspicuous as the title's lead: what may change
    /// whether to go on.
    case strong(String)
    /// An emphasised sentence in the headings' typeface.
    case lead(String)
    /// A note in small words.
    case small(String)
    /// What the card is to sign, or a record makes public, in a frame: the
    /// sentence, and what is only known once the card signed, each with its label.
    case signed(String, account: String, [Fact])
    /// Small words under it, a paragraph each; `bold`: the words among them in bold.
    case notes([String], bold: String)
    /// The line under the demonstration of 放到 Threads 個人檔案, one for each of its parts (the
    /// two buttons, the four steps, the result): the screen shows the one the
    /// demonstration is at. Not read out: the demonstration reads its whole sentence.
    case demoLine([String])
    /// A sentence with a link in it: the words before, the link, the words after; `small`: in small words.
    case linked(String, Button, String, small: Bool = false)
    /// The agreement line with two independently actionable links.
    case agreement(String, terms: Button, between: String, privacy: Button, after: String)
    /// Points, each with a dot before it; `bold`: the words among them
    /// written in ink and bold.
    case points([String], bold: String? = nil)
    /// A question that opens to its answer.
    case question(String, [Block])
    /// One of the two progress lists.
    case items([Item])
    /// The elapsed-time caption below the proof and submission list.
    case proofElapsed(String, ProofProgressTime)
    /// The field the PIN is typed in.
    /// `open`: whether a PIN can be typed: only while one is asked for.
    case pinField(label: String, open: Bool)
    /// Why a step stopped, or what is wrong with what was typed.
    case message(String)
    /// A row of the card's list the cardholder can change.
    case account(AccountRow)
    /// A row that is only shown: a platform, an account, what happens to it.
    case row(name: String, account: String, lines: [String])
    /// A label and its value.
    case pair(String, String)
    /// The address of the card's page, as the screen writes it.
    case link(String)
    /// A button among the text; `main`: the screen's main button.
    case button(Button, main: Bool)
    /// Buttons among the text, none of them the main one: two side by side where their words fit, the first on the left.
    case buttons([Button])
    /// The demonstration of hanging the link, which plays when its button is pressed, and that button.
    case demo(HangDemo)
    /// A button that looks like a link, on its own line.
    case action(Button)
    /// The demonstration of where the card goes on the phone (感應卡片), and its one button.
    case senseDemo(SenseDemo)
    /// What to do, in its place among the others: a number, then the words.
    case numbered(Int, String)

    var texts: [String] {
        switch self {
        case .title(let text), .heading(let text), .subheading(let text), .text(let text), .strong(let text),
             .lead(let text), .small(let text), .message(let text), .link(let text), .declared(let text):
            return [text]
        case .sentences(let lines), .demoLine(let lines): return lines
        case .signed(let sentence, let account, let facts): return [sentence, account] + facts.flatMap { [$0.label, $0.value] }
        case .notes(let notes, _): return notes
        case .linked(let before, let link, let after, _): return [before + link.label + after]
        case .agreement(let before, let terms, let between, let privacy, let after):
            return [before + terms.label + between + privacy.label + after]
        case .points(let points, _): return points
        case .question(let question, let answer): return [question] + answer.flatMap(\.texts)
        case .items(let items):
            return items.flatMap { item in
                [item.label] + (item.status.isEmpty ? [] : [item.status]) +
                    (item.workingDetail.map { [$0] } ?? []) + item.why + (item.report.map { [$0.label] } ?? [])
            }
        case .proofElapsed(let template, let time): return [time.text(template, at: time.startedAt ?? 0)]
        case .pinField(let label, _): return [label]
        case .account(let row): return [row.name] + (row.preview.map { [$0.label] } ?? []) + row.lines + (row.error.map { [$0] } ?? [])
        case .row(let name, let account, let lines): return [name, account] + lines
        case .pair(let label, let value): return [label, value]
        case .button(let button, _), .action(let button): return [button.label]
        case .buttons(let buttons): return buttons.map(\.label)
        case .demo(let demo): return [demo.description, demo.control.label]
        case .senseDemo(let demo): return [demo.description, demo.control.label]
        case .numbered(_, let text): return [text]
        }
    }
}

struct Fact: Equatable {
    var label: String
    var value: String
}

/// The demonstration of 感應卡片 (design/copy/card-proof.md, the section on
/// the demonstrations; design/motion/README.md): the phone, which does not
/// move, and the card that goes behind the top of it. What moves and when
/// is the timeline's (TeachingAnimation).
struct SenseDemo: Equatable {
    /// What VoiceOver reads in the place of the whole picture.
    var description: String
    /// The one button beside it: it stops while the demonstration plays, and plays it again otherwise.
    var control: Button
    var playing: Bool
    /// It has played, or is playing, since the screen came up: not playing, it
    /// is then at rest with the card in place; before, the phone alone.
    var played: Bool
}

/// The demonstration of hanging the link (design/copy/card-proof.md, the section on
/// the demonstrations; design/motion/README.md): five screens side by side,
/// the app's own and four sketches of Threads, and a camera that goes from
/// copying the link to the line on the profile. What moves and when is the
/// timeline's (TeachingAnimation); here is what the picture says.
struct HangDemo: Equatable {
    /// The words on the five screens, each from the copy.
    struct Words: Equatable {
        /// The app's own screen: its title, and the two buttons.
        var title: String
        var copy: String
        var copied: String
        var open: String
        /// The profile on Threads.
        var edit: String
        var found: String
        /// Editing the profile: the rows before the links, the links, the row after.
        var rows: [String]
        var links: String
        var featured: String
        /// The links.
        var add: String
        /// Adding a link.
        var done: String
        var url: String
        var paste: String
        var linkTitle: String

        /// Every one of them, for tests.
        var all: [String] {
            [title, copy, copied, open, edit, found] + rows + [links, featured, add, done, url, paste, linkTitle]
        }
    }

    /// What VoiceOver reads in the place of the whole picture.
    var description: String
    /// Its one button: in the middle of its first frame, it plays it; then, in its corner, it stops it
    /// while it plays, and plays it again otherwise.
    var control: Button
    var playing: Bool
    /// It has played, or is playing, since the screen came up: not playing, it
    /// is then at its last frame; before, at its first.
    var played: Bool
    /// The card's account on Threads, as the screens write it, and its
    /// page's address: as the link is shown, and whole as it is pasted.
    var account: String
    var link: String
    var address: String
    var words: Words
}

/// One item of a progress list.
struct Item: Equatable {
    enum State: Equatable { case pending, working, done, halted }
    var label: String
    var state: State
    /// The words after it: in progress, done, stopped here; none before its turn.
    var status: String
    /// Under an item in progress, to explain what it is doing.
    var workingDetail: String? = nil
    /// Under a halted item: why, and the request ID to report.
    var why: [String] = []
    /// Under `why`: 回報問題, where the stop is an error to report.
    var report: Button?
}

struct AccountRow: Equatable {
    var platform: String
    var name: String
    /// What stands before the field: `@`.
    var prefix: String
    /// What the field holds.
    var text: String
    var preview: Button?
    /// The lines under the row: its counts, and whether it can be changed.
    var lines: [String]
    /// What is wrong with what was typed.
    var error: String?
}

struct Button: Equatable {
    var label: String
    var action: Action
    var enabled = true
    /// Among the text (`Block.buttons`): the main button of the screen.
    var main = false
    /// What VoiceOver reads in the place of the label, where the label is
    /// a short form of it.
    var spoken: String?
}

/// What a button does. CardProofModel.perform does it.
enum Action: Equatable {
    case dismissInterruptedProof
    /// A card proof, from the home screen, the settings or the page of faces, with what it is for.
    case start(Intent)
    /// Back one screen.
    case back
    /// 感應卡片 of the first screen of a first island proof: the card is read, without a PIN.
    case readFirst
    /// 換一張卡片: the one that was read is not the one to sign with.
    case otherCard
    /// 下一步 once the card was read: the account.
    case toAccount
    /// The button of 用自然人憑證簽署: the tap with the PIN of the field.
    case toRead
    /// The same tap again: the card is checked, and signs.
    case readCard
    /// The tap for another list than the one the card signed, with the PIN of the field or the one in memory.
    case confirmCard
    /// The card's state asked again, after the server turned it away as too many: nothing signed again.
    case retryCardState
    /// On from the fields of step 4: the account typed before the PIN, or what the list typed would do.
    case toConfirm
    /// "更新島民證明" of step 4: the card's list as it is, to step 5.
    case refresh
    /// "停用 @alice 的島民證明" of step 4: the list without its accounts, to step 5.
    case withdraw
    /// "改成別的帳號" of step 4: a field for another account.
    case toSwitch
    /// "修改帳號清單" of step 4: a row for each platform.
    case editList
    /// 上一步 of the screens opened from step 4: back to what the card declares.
    case backToDeclared
    /// The app's page in the store, to update it.
    case openStore
    /// The phone's map, searching for household registration offices (step 1).
    case findOffice
    /// MOICA's page on applying, in the browser (step 1).
    case howToApply
    /// The site's 常見問題 and 隱私權說明, in the browser (the introduction; the second on step 5 too).
    case openFAQ
    case openPrivacy
    case openTerms
    case openDisplayTerms
    case retryOwnerDisplay
    case retryKeptDisplay
    /// The confirmation, no card: the proof and the submission.
    case declare
    /// The same record to the server again.
    case submitAgain
    /// Drops everything: back to the home screen. 取消 and 回到開頭; 完成, once it is done.
    case restart
    /// The home screen's card is put down, right after a card proof: not a second time.
    case cardLanded
    /// 重新輸入 PIN 碼: another card proof for the same thing, from the PIN, the account typed before it kept.
    case pinAgain
    case copyLink
    /// The card's page, in the browser.
    case openProof
    /// The site of this build, in the browser: a phone that cannot read a card.
    case openSite
    /// The platform's app or the browser, at the account the card declares there.
    case openProfile(String)
    /// The platform's composer, the sentence and the card's page filled in.
    case shareOn(String)
    /// "放到 Threads 個人檔案上" of the home screen: the same screen for the island proof kept.
    case hangKept
    /// 我換了新的自然人憑證 of the settings: what it means, before its card proof starts.
    case newCard
    /// 用這張卡取得島民證明 of 這是另一張自然人憑證: to the confirmation.
    case getWithThisCard
    /// The system's share sheet, with the sentence and the card's page.
    case share
    /// The page of the account typed on a platform.
    case preview(String)
    case openSettings
    /// "重新放上連結" of step 4 on a day at the limit: 放到 Threads 個人檔案
    /// for the accounts the card declares now.
    case hangFromLimit
    /// The demonstration on the screen from its start: its button.
    case playDemo
    /// The demonstration at its last frame: its button, or its end.
    case stopDemo
    /// The screen to choose the reminder's interval and time.
    case adjustReminder
    /// The home screen's question of the reminder answered: `open`, on to its interval and time; or 不用.
    case answerReminder(open: Bool)
    /// "一週後再提醒我", on step 1 opened from the notification.
    case snoozeReminder
    /// A face pressed: of the row, the one chosen; on the page of faces, only previewed.
    case pickFace(String)
    /// 看全部, and 換一張卡面: the page of faces.
    case allFaces
    /// A category of the page of faces.
    case faceCategory(String)
    /// The page of faces' button with a permit, 換成這一張.
    case chooseFace
    /// The page of faces' button without a permit, 更新島民證明後換上.
    case useFace
    /// 選這張卡面: on, once the server has the face previewed, if it is another.
    case useFirstFace
    /// 下一步 of what was recorded, where it is not what the confirmation said.
    case afterRecorded
    /// 回報問題 under why a step stopped: the feedback in the app, with the
    /// server's request ID, if there was one, as the first line of its text.
    case report(String?)
}
