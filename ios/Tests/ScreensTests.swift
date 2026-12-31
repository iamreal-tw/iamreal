import SwiftUI
import UIKit
import XCTest
import Vision
@testable import IamrealApp

/// The screens of design/screens/ (card-proof-app-*, app-splash), made from
/// the examples of design/copy/card-proof.md (`@alice`, `7K2Q9FM4XD`,
/// 2026-11-16, 王小明) without a back end: every sentence on them is in the
/// document, and each is drawn as the app draws it, the whole screen 390
/// points wide, to web/test-output/app/screens-ios/ under the name of the
/// picture it stands for (ios/README.md, the screenshots).
@MainActor
final class ScreensTests: XCTestCase {
    typealias Flow = CardProofFlow

    private var copy: Copy!
    private var appCopy: Copy!
    private var screens: Screens!
    private var document: CopyDocument!

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
        appCopy = Copy(json: try Repository.data("design/copy/app.json"))
        screens = Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw")
        document = try CopyDocument.load()
    }

    /// The reminder's screens on 2026-11-16 (a Monday), at noon in Taiwan,
    /// with nothing kept yet: three months from it is 2027-02-08.
    private func reminderPages(kept: KeptProofs? = nil) -> (Reminders, ReminderPages) {
        var taipei = Calendar(identifier: .gregorian)
        taipei.timeZone = TimeZone(identifier: "Asia/Taipei")!
        let noon = taipei.date(from: DateComponents(year: 2026, month: 11, day: 16, hour: 12))!
        let reminders = Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: { noon }, calendar: taipei)
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: reminders, appCopy: appCopy, serviceName: copy("common.service_name"),
            site: URL(string: "https://iamreal.tw")!, version: "dev", open: { _ in }, kept: kept))
        return (reminders, pages)
    }

    /// A card that has declared nothing, on the one platform the app knows.
    private let newCard = Flow.CardStatus(
        shortID: "7K2Q9FM4XD", lastCardProof: nil, daysSince: nil, dailyLimit: false, recordsPerDay: 3, knownPlatforms: ["threads"],
        rows: [Flow.StatusRow(platform: "threads", known: true, current: nil, lastDeclared: nil, switchCount: 0, switchesLeft: 5)])

    /// A card that declares @alice, `days` days after its last card proof,
    /// with `used` of its 5 switches used.
    private func card(days: Int = 12, used: Int = 1, dailyLimit: Bool = false, recordsPerDay: Int = 3) -> Flow.CardStatus {
        Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-04", daysSince: days, dailyLimit: dailyLimit, recordsPerDay: recordsPerDay, knownPlatforms: ["threads"],
            rows: [Flow.StatusRow(platform: "threads", known: true, current: "alice", lastDeclared: "alice", switchCount: used, switchesLeft: 5 - used)])
    }

    private func consequence(_ kind: String, _ username: String, switchesLeft: Int? = nil) -> Flow.Consequence {
        let row = Flow.ConsequenceRow(platform: "threads", known: true, kind: kind, username: username, current: "alice", previous: kind == "switch" ? "alice" : nil, switchesLeft: switchesLeft)
        return Flow.Consequence(accounts: kind == "withdraw" ? [] : [Flow.Account(platform: "threads", username: username)], rows: [row], today: "2026-11-16")
    }

    /// A later card proof of the card that declares @alice, recorded as step 5 said.
    private func recorded(_ kind: String, _ username: String) -> Flow.Done {
        let shown = consequence(kind, username, switchesLeft: kind == "switch" ? 3 : nil)
        return Flow.Done(
            date: "2026-11-16", shortID: "7K2Q9FM4XD", accounts: shown.accounts, expected: shown.rows,
            answer: Flow.Answer(seq: 139, recordHash: String(repeating: "3f", count: 32), ordinal: 128, cardImageVersion: "5e3d92c8bbb9", kinds: [Flow.Recorded(platform: "threads", kind: kind, username: username, accountCards: kind == "withdraw" ? 0 : 1)], mismatches: []))
    }

    private func declaration() -> (Flow.Consequence, Flow.Done) {
        let row = Flow.ConsequenceRow(platform: "threads", known: true, kind: "first", username: "alice", current: nil, previous: nil, switchesLeft: nil)
        let accounts = [Flow.Account(platform: "threads", username: "alice")]
        let consequence = Flow.Consequence(accounts: accounts, rows: [row], today: "2026-11-16")
        let done = Flow.Done(
            date: "2026-11-16", shortID: "7K2Q9FM4XD", accounts: accounts, expected: [row],
            answer: Flow.Answer(seq: 138, recordHash: String(repeating: "3f", count: 32), ordinal: 128, cardImageVersion: "5e3d92c8bbb9", kinds: [Flow.Recorded(platform: "threads", kind: "first", username: "alice", accountCards: 1)], mismatches: []))
        return (consequence, done)
    }

    /// `screen` with its place in the card proof of `route`, as the model puts it there.
    private func placed(_ screen: Screen, _ route: Route) -> Screen {
        var placed = screen
        placed.place = route.place(of: screen.step)
        return placed
    }

    private func route(_ intent: Intent, _ accounts: Route.Accounts?, _ outcome: Route.Outcome? = nil) -> Route {
        var route = Route(intent)
        route.accounts = accounts
        route.outcome = outcome
        return route
    }

    private let proofTimeAtFiveSeconds: ProofProgressTime = {
        var time = ProofProgressTime()
        time.resume(at: 0)
        time.pause(at: 5)
        return time
    }()

    /// The screens of a first island proof, by the name of their picture. 選一張卡面, the fifth, is FacesTests'.
    private func firstDeclaration() -> [(String, Screen)] {
        let (consequence, done) = declaration()
        return [
            ("app-home-intro-phone", screens.home(nil, Self.homeState())),
            // The demonstration at rest: the card in place behind the top of the phone.
            ("card-proof-app-2-read-iphone-phone", screens.card(.waiting, demoPlaying: false, demoPlayed: true)),
            ("card-proof-app-4-accounts-phone", screens.accountsBefore(switching: false, now: nil, typed: ["threads": "alice"], errors: [:])),
            ("card-proof-app-3-pin-phone", screens.pin(state: .waiting([]), signs: .declares("@alice"))),
            ("card-proof-app-3-signing-phone", screens.read(.running(reached: 0), list: .signs)),
            ("card-proof-app-5-confirm-phone", screens.confirm(newCard, consequence)),
            ("card-proof-app-5-progress-phone", screens.progress(reached: 0, stop: nil, proofTime: proofTimeAtFiveSeconds)),
            ("card-proof-app-6-hang-phone", screens.hang(done, single: "Threads", copied: false)),
        ].map { ($0, placed($1, route(.get, nil, .changed))) }
    }

    /// What an update says is made public once the card signed, 12 days after the last card proof.
    private let published = Screens.Signs.publishes("@alice", date: "2026-11-16", shortID: "7K2Q9FM4XD")

    /// The signing of another face, with the face's picture on top, as the model puts it there.
    private func anotherFace() throws -> Screen {
        var screen = placed(screens.pin(state: .waiting([]), signs: published, first: true), route(.face("blue-magpie"), nil))
        screen.underWay = UnderWay(
            title: copy("app_faces.under_way_title", ["face": "台灣藍鵲"]), picture: try Repository.data("design/screens/proof-og-image.png"))
        return screen
    }

    func testEverySentenceOfTheScreensIsInTheDocument() {
        for (_, screen) in firstDeclaration() + laterCardProofs() {
            document.check(screen)
        }
    }

    /// The screens of the other card proofs, for a card that declares @alice, by the name of a picture.
    private func laterCardProofs() -> [(String, Screen)] {
        [
            ("card-proof-app-update-3-sign-phone", placed(screens.pin(state: .waiting([]), signs: published, first: true), route(.update, nil))),
            ("card-proof-app-update-3-dropped-phone", placed(screens.pin(state: .waiting(screens.message(.card(.dropped(.sent)), tap: 1)), signs: published, first: true), route(.update, nil))),
            ("card-proof-app-update-5-progress-phone", placed(screens.read(.running(reached: 4), list: .publishes, proofTime: proofTimeAtFiveSeconds), route(.update, nil))),
            ("card-proof-app-4-accounts-existing-phone", placed(screens.accounts(card(), typed: ["threads": "alice"], errors: [:], message: nil, taps: Screens.TapsAgain(refresh: true, withdraw: true)), route(.get, .declared))),
            ("card-proof-app-4-accounts-switch-phone", placed(screens.accountsBefore(switching: true, now: "@alice", typed: ["threads": "carol.tw"], errors: [:]), route(.switchAccount, nil))),
            ("card-proof-app-3-sign-switch-phone", placed(screens.pin(state: .waiting([]), signs: .declares("@carol.tw")), route(.switchAccount, nil))),
            ("card-proof-app-5-confirm-refresh-phone", placed(screens.confirm(card(), consequence("refresh", "alice")), route(.get, nil, .unchanged))),
            ("card-proof-app-5-confirm-switch-phone", placed(screens.confirm(card(), consequence("switch", "carol.tw", switchesLeft: 3)), route(.switchAccount, nil, .changed))),
            ("card-proof-app-3-sign-withdraw-phone", placed(screens.pin(state: .waiting([]), signs: .withdraws("@alice"), first: true), route(.withdraw, nil))),
            ("card-proof-app-5-confirm-withdraw-phone", placed(screens.confirm(card(), consequence("withdraw", "alice")), route(.withdraw, nil, .withdrawn))),
            ("card-proof-app-4-accounts-withdraw-phone", placed(screens.accounts(card(), mode: .withdrawing, typed: ["threads": "alice"], errors: [:], message: nil), route(.withdraw, .declared))),
            ("card-proof-app-account-refused-phone", placed(screens.progress(reached: 1, stop: .server(BackendFailure(code: "account_redacted", requestID: nil, status: 400)), proofTime: proofTimeAtFiveSeconds), route(.get, nil, .changed))),
            // With a new card (#1017).
            ("app-new-card-phone", screens.newCard()),
            ("card-proof-app-another-card-phone", screens.anotherCard()),
        ]
    }

    /// Each screen a button leads to is another page, drawn anew from its
    /// top: nothing of the screen before (a button at the same place) is
    /// carried over to it (ScreenView). A change on the same page is not
    /// another page: the keyboard stays up while typing.
    func testAButtonLeadsToAnotherPageAndAChangeOnThePageDoesNot() {
        // A card's first declaration, from the home screen to the link hung: each screen another page.
        let pages = firstDeclaration().map(\.1.page)
        XCTAssertEqual(Set(pages).count, pages.count, pages.map { "\($0)" }.joined(separator: "\n"))
        // Step 4: what the card declares, changing the account, changing the list (上一步 goes from one to the other).
        let open = screens.accounts(card(), typed: ["threads": "alice"], errors: [:], message: nil)
        let switching = screens.accounts(card(), mode: .switching, typed: ["threads": "carol.tw"], errors: [:], message: nil)
        let editing = screens.accounts(card(), mode: .editing, typed: ["threads": "carol.tw"], errors: [:], message: nil)
        XCTAssertEqual(Set([open.page, switching.page, editing.page]).count, 3)
        // Typing, and what is wrong with it, stay on the page.
        XCTAssertEqual(screens.accounts(card(), mode: .switching, typed: ["threads": "c"], errors: ["threads": "x"], message: nil).page, switching.page)
        // Hanging the link: copying it stays on it.
        let hang = screens.hang(recorded("refresh", "alice"), single: "Threads", copied: false)
        XCTAssertEqual(screens.hang(recorded("refresh", "alice"), single: "Threads", copied: true).page, hang.page)
        // 3 records today: step 4 and the hanging its 重新放上連結 shows, and back with 上一步.
        let limit = card(dailyLimit: true)
        // Why the card proof goes no further is said as every stop is (--stop).
        XCTAssertTrue(screens.accounts(limit, typed: [:], errors: [:], message: nil).blocks.contains(.message(copy("stops.daily_limit", ["daily_limit": "3"]))))
        XCTAssertNotEqual(screens.accounts(limit, typed: [:], errors: [:], message: nil).page, screens.hangFromLimit(limit, copied: false).page)
        XCTAssertEqual(screens.hangFromLimit(limit, copied: true).page, screens.hangFromLimit(limit, copied: false).page)
        // 用自然人憑證簽署, with why the PIN is typed again; and pressed, which is another: the tap.
        let sign = screens.pin(state: .waiting([]), signs: .declares("@alice")).page
        XCTAssertEqual(screens.pin(state: .waiting(["x"]), signs: .declares("@alice")).page, sign)
        XCTAssertNotEqual(screens.read(.running(reached: 0), came: false).page, sign)
        // Where the card goes, the card signing, and the list, whatever that comes to: three.
        let tap = [false, true].map { screens.read(.running(reached: 0), came: $0).page }
        let list = [Screens.ReadState.running(reached: 2), .running(reached: 3), .tapAgain(.card(.noTap)), .retry(.server(CountingBackend.busy)), .over(.card(.locked), reached: 0)].map { screens.read($0).page }
        XCTAssertEqual(Set(list).count, 1)
        XCTAssertEqual(Set(tap + list).count, 3)
        // 感應卡片: its button, then where the card goes, then the same page with the list.
        let first = [Screens.CardState.waiting, .running(reached: 2), .halted(.card(.noTap), reached: 0), .read("王○明")].map { screens.card($0, demoPlaying: false, demoPlayed: false).page }
        XCTAssertEqual(Set(first).count, 1)
        XCTAssertNotEqual(screens.card(.running(reached: 0), came: false, demoPlaying: false, demoPlayed: false).page, first[0])
        // When the card declares no account the app knows, switching shows what the card declares: that page.
        let elsewhere = Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-04", daysSince: 12, dailyLimit: false, recordsPerDay: 3, knownPlatforms: ["threads"],
            rows: [Flow.StatusRow(platform: "test-example", known: false, current: "alice-b", lastDeclared: "alice-b", switchCount: 0, switchesLeft: 5)])
        let none = screens.accounts(elsewhere, mode: .switching, typed: [:], errors: [:], message: nil)
        XCTAssertEqual(none.page, screens.accounts(elsewhere, typed: [:], errors: [:], message: nil).page)
    }

    /// ScreenView knows the buttons under the blocks by their words: no
    /// screen has two with the same words.
    func testNoScreenHasTwoButtonsWithTheSameWords() {
        for (name, screen) in firstDeclaration() + laterCardProofs() {
            let labels = screen.buttons.map(\.label)
            XCTAssertEqual(Set(labels).count, labels.count, name)
        }
    }

    /// The home screen in the place of step 1 (app.md, 主畫面): what is
    /// needed, the picture, the two questions, and the site's two pages.
    func testTheHomeScreenSaysWhatIsNeededAndWhereToGetACard() {
        let screen = screens.home(nil, Self.homeState())
        XCTAssertEqual(screen.texts, [
            "在 Threads 上",
            "證明你是台灣人",
            appCopy("home.lede"),
            "取得我的島民證明",
            "需要自然人憑證的實體卡片和 PIN 碼",
            copy("before.citizens_only"),
            appCopy("home.picture_told"),
            "為什麼一定要實體的卡片？",
            "實體卡片簽章在卡片裡完成，卡片效期約 5 ~ 8 年。",
            "行動自然人憑證簽章依賴內政部伺服器，而且每年會更換金鑰，不適合作為島民證明使用。",
            "還沒有自然人憑證，怎麼申辦？",
            "滿 18 歲，未受監護宣告，本人攜帶身分證到戶政事務所臨櫃申辦，當場拿到卡片，費用 250 元。",
            "找附近的戶政事務所",
            "內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）",
            "島民證明不是 Threads 或政府發的認證。",
            "常見問題",
            "使用條款",
            "隱私權說明",
        ])
        // The way on above the picture and the questions, which can be skipped (card-proof.md, step 1).
        XCTAssertEqual(screen.buttons.map(\.label), ["取得我的島民證明"])
        guard case .question(_, let answer)? = screen.under.last else { return XCTFail("no question at the end: \(screen.under)") }
        XCTAssertEqual(Array(answer.dropFirst()), [
            .button(Button(label: "找附近的戶政事務所", action: .findOffice), main: false),
            .action(Button(label: "內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）", action: .howToApply)),
        ])
        // The phone's map searches for the word; the app sends no place of its own.
        XCTAssertEqual(CardProofModel.findOffice.absoluteString.removingPercentEncoding, "https://maps.apple.com/?q=戶政事務所")
        XCTAssertEqual(CardProofModel.moica.absoluteString, "https://moica.nat.gov.tw/rac.html")
    }

    // 感應卡片, the first step of a first island proof ---------------------------------

    private func card(_ state: Screens.CardState, came: Bool = true, demoPlaying: Bool = false, demoPlayed: Bool = false) -> Screen {
        screens.card(state, came: came, demoPlaying: demoPlaying, demoPlayed: demoPlayed)
    }

    private var firstItems: [String] { ["read.certificate", "read.check", "read.crl"].map { copy($0) } }

    /// The items of the list on `screen`, which is its last block.
    private func list(of screen: Screen) throws -> [Item] {
        guard case .items(let items)? = screen.blocks.last else {
            XCTFail("no list: \(screen.blocks)")
            return []
        }
        return items
    }

    /// The states of a list of `count` items stopped, or at work, at the item `reached`.
    private func states(_ count: Int, reached: Int, _ at: Item.State) -> [Item.State] {
        (0..<count).map { $0 < reached ? .done : $0 == reached ? at : .pending }
    }

    /// From the top down as they are numbered: the button, then where the card goes. 取消 is at the bottom, under the demonstration.
    func testTheFirstStepSaysToPressAndThenWhereTheCardGoes() {
        let screen = card(.waiting)
        XCTAssertEqual(screen.blocks.dropLast(), [
            .title(copy("app_read.title")),
            .numbered(1, copy("app_sign.card_step_1")),
            .button(Button(label: copy("app_sign.card_start"), action: .readFirst), main: true),
            .numbered(2, copy("app_sign.card_step_2", ["spot": copy("app_read.spot_iphone")])),
        ])
        guard case .senseDemo? = screen.blocks.last else { return XCTFail("no demonstration at the end: \(screen.blocks)") }
        XCTAssertEqual(screen.buttons, [])
        XCTAssertEqual(screen.cancel, Button(label: copy("common.cancel"), action: .restart))
        XCTAssertFalse(screen.takesPIN)
        document.check(screen)
    }

    /// Its one button: it stops the demonstration while it plays, and plays it again otherwise. Not playing, it is the phone alone
    /// before it ever played, and at rest with the card in place after.
    func testTheDemonstrationOfWhereTheCardGoesAndItsButton() throws {
        func demo(_ screen: Screen) throws -> SenseDemo {
            try XCTUnwrap(screen.blocks.lazy.compactMap { block -> SenseDemo? in if case .senseDemo(let demo) = block { return demo } else { return nil } }.first)
        }
        let playing = try demo(card(.waiting, demoPlaying: true))
        XCTAssertEqual(playing.description, copy("app_demo.sense_iphone"))
        XCTAssertEqual(playing.control, Button(label: copy("app_demo.stop"), action: .stopDemo))
        XCTAssertTrue(playing.playing && playing.played)
        let before = try demo(card(.waiting))
        XCTAssertEqual(before.control, Button(label: copy("app_demo.replay"), action: .playDemo))
        XCTAssertFalse(before.playing || before.played)
        let rested = try demo(card(.waiting, demoPlayed: true))
        XCTAssertTrue(!rested.playing && rested.played)
        // Pressed, at either tap: it plays until the card came, whatever it did before, and has no button to press: the system's
        // panel is under it. Then it is gone.
        for waiting in [card(.running(reached: 0), came: false), screens.read(.running(reached: 0), came: false), screens.read(.running(reached: 0), list: .signs, came: false), screens.read(.running(reached: 0), list: .publishes, came: false)] {
            XCTAssertEqual(waiting.blocks.first, .title(copy("app_sign.wait_title")))
            XCTAssertEqual(waiting.blocks.count, 2)
            let tapping = try demo(waiting)
            XCTAssertTrue(tapping.playing && tapping.played)
            XCTAssertFalse(tapping.control.enabled)
            XCTAssertEqual(waiting.buttons, [])
            XCTAssertNil(waiting.cancel)
            document.check(waiting)
        }
        for came in [card(.running(reached: 0)), card(.running(reached: 2)), card(.halted(.card(.noTap), reached: 0)), card(.read("王○明")), screens.read(.running(reached: 0)), screens.read(.tapAgain(.card(.noTap)))] {
            XCTAssertFalse(came.blocks.contains { if case .senseDemo = $0 { return true } else { return false } }, "\(came.blocks)")
        }
    }

    /// While the card is read and checked: the list, and once it has been read, that it can be taken away. Nothing to press.
    func testTheFirstStepWhileTheCardIsReadAndChecked() throws {
        for reached in [0, 2] {
            let screen = card(.running(reached: reached))
            XCTAssertEqual(try list(of: screen).map(\.label), firstItems)
            XCTAssertEqual(try list(of: screen).map(\.state), states(3, reached: reached, .working))
            XCTAssertEqual(screen.texts.contains(copy("app_read.lift")), reached > 0)
            XCTAssertEqual(screen.buttons, [])
            XCTAssertNil(screen.cancel)
            document.check(screen)
        }
    }

    /// The card passed: the name on it, masked, and the way to another card. The name is on no other screen of the card proof.
    func testTheFirstStepNamesTheCardOnceItWasRead() throws {
        let screen = card(.read("王○明"))
        let (before, after) = Copy.around(copy("app_sign.card_not_this"), "change_card")
        XCTAssertEqual(Array(screen.blocks.suffix(3)), [
            .subheading(copy("pin.card_read")),
            .declared("王○明"),
            .linked(before, Button(label: copy("app_sign.change_card"), action: .otherCard), after),
        ])
        guard case .items(let items) = screen.blocks[1] else { return XCTFail("no list: \(screen.blocks)") }
        XCTAssertEqual(items.map(\.state), [.done, .done, .done])
        XCTAssertEqual(screen.buttons, [Button(label: copy("common.next"), action: .toAccount)])
        XCTAssertEqual(screen.cancel?.action, .restart)
        // The document's example of a name on the card.
        document.check(screen, values: ["王○明": "王小明"])
        // A certificate without a name the core can mask.
        XCTAssertFalse(card(.read("")).blocks.contains { if case .declared = $0 { return true } else { return false } })
    }

    /// Stopped at the first step: why, under the item it stopped at, and the tap again, with this card or another. No PIN was asked for.
    func testACardThatDoesNotPassStopsAtTheFirstStepWithoutAPIN() throws {
        for (stop, reached): (Flow.Stop, Int) in [
            (.card(.noTap), 0), (.card(.dropped(.notSent)), 0), (.card(.firstGeneration), 0),
            (.certificate(problem: "expired", date: "261101000000"), 1), (.certificate(problem: "not_citizen_primary", date: nil), 1),
            (.revocation(problem: "revoked", days: nil), 2),
        ] {
            let screen = card(.halted(stop, reached: reached))
            let items = try list(of: screen)
            XCTAssertEqual(items.map(\.label), firstItems, "\(stop)")
            XCTAssertEqual(items.map(\.state), states(3, reached: reached, .halted), "\(stop)")
            XCTAssertEqual(items[reached].why, screens.message(stop, tap: 1), "\(stop)")
            XCTAssertFalse(items[reached].why.isEmpty, "\(stop)")
            XCTAssertEqual(screen.buttons, [Button(label: copy("app_read.tap_again"), action: .readFirst)], "\(stop)")
            XCTAssertEqual(screen.cancel?.action, .restart, "\(stop)")
            XCTAssertFalse(screen.takesPIN, "\(stop)")
            document.check(screen)
        }
    }

    // 用自然人憑證簽署 -------------------------------------------------------------------

    /// The sentence as the frame has it: the account is on a line of its own under it.
    private var sentence: String { copy("app_sign.sentence", ["platform": "Threads"]) }
    private var withdrawal: String { copy("app_sign.withdraw", ["platform": "Threads"]) }

    private func facts(today: Bool) -> [Fact] {
        [
            Fact(label: copy("app_sign.date"), value: today ? copy("app_sign.date_today", ["date": "2026-11-16"]) : "2026-11-16"),
            Fact(label: copy("confirm.short_id_label"), value: copy("confirm.short_id", ["short_id": "7K2Q9FM4XD"])),
        ]
    }

    /// The agreement line above the buttons and its link actions.
    private func agree(_ key: String) -> Block {
        let text = copy(key)
        let (beforePrivacy, after) = Copy.around(text, "privacy_statement")
        let privacy = Button(label: copy("confirm.privacy_statement"), action: .openPrivacy)
        if key == "app_sign.agree_withdraw" {
            XCTAssertFalse(text.contains("{terms_of_use}"))
            return .linked(beforePrivacy, privacy, after, small: true)
        }
        XCTAssertTrue(text.contains("{terms_of_use}"))
        let (before, between) = Copy.around(beforePrivacy, "terms_of_use")
        let terms = Button(label: copy("confirm.terms_of_use"), action: .openTerms)
        return .agreement(before, terms: terms, between: between, privacy: privacy, after: after)
    }

    /// 取得 and 改帳號: what is signed in its frame, the PIN's field, and what is never sent. No date and no island ID, which only the
    /// signature tells; nothing is made public yet, so nothing is accepted.
    func testSigningAnAccountSaysWhatIsSignedAndAsksForThePIN() {
        for account in ["@alice", "@carol.tw"] {
            let screen = screens.pin(state: .waiting([]), signs: .declares(account))
            XCTAssertEqual(screen.blocks, [
                .title(copy("app_sign.title")),
                .text(copy("app_sign.intro_sign")),
                .signed(sentence, account: account, []),
                .pinField(label: copy("app_sign.pin_label"), open: true),
                .small(copy("app_sign.stays")),
            ])
            XCTAssertNil(screen.agree)
            // 上一步 is a button beside the way on, 取消 under them.
            XCTAssertEqual(screen.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("app_sign.button_sign"), action: .toRead)])
            XCTAssertEqual(screen.cancel, Button(label: copy("common.cancel"), action: .restart))
            document.check(screen)
        }
    }

    /// 停用島民證明, its first screen: no screen to go back to.
    func testSigningAWithdrawal() {
        let screen = screens.pin(state: .waiting([]), signs: .withdraws("@alice"), first: true)
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_sign.title")),
            .text(copy("app_sign.intro_sign")),
            .signed(withdrawal, account: "@alice", []),
            .pinField(label: copy("app_sign.pin_label"), open: true),
            .small(copy("app_sign.stays")),
        ])
        XCTAssertNil(screen.agree)
        XCTAssertEqual(screen.buttons, [Button(label: copy("app_sign.button_sign"), action: .toRead)])
        XCTAssertEqual(screen.cancel?.action, .restart)
        document.check(screen)
    }

    /// An update is made public as the card signs, so all that will be is said before the PIN: the date, which is today's, the island
    /// ID, the two points, and what pressing accepts right above the button. In the order VoiceOver reads: the title, what is made
    /// public, the points, the PIN's field, the button.
    func testSigningAnUpdateSaysAllThatIsMadePublic() throws {
        let update = screens.pin(state: .waiting([]), signs: published, first: true)
        XCTAssertEqual(update.blocks, [
            .title(copy("app_sign.title")),
            .text(copy("app_sign.intro_publish")),
            .signed(sentence, account: "@alice", facts(today: true)),
            .notes([copy("app_sign.private"), copy("app_sign.cannot_delete")], bold: copy("app_sign.cannot_delete")),
            .pinField(label: copy("app_sign.pin_label"), open: true),
            .small(copy("app_sign.stays")),
        ])
        XCTAssertEqual(update.agree, agree("app_sign.agree_sign"))
        XCTAssertEqual(update.buttons, [Button(label: copy("app_sign.button_publish"), action: .toRead)])
        XCTAssertEqual(update.cancel?.action, .restart)
        XCTAssertEqual(update.texts, [
            copy("app_sign.title"),
            copy("app_sign.intro_publish"), sentence, "@alice",
            copy("app_sign.date"), copy("app_sign.date_today", ["date": "2026-11-16"]),
            copy("confirm.short_id_label"), copy("confirm.short_id", ["short_id": "7K2Q9FM4XD"]),
            copy("app_sign.private"), copy("app_sign.cannot_delete"),
            copy("app_sign.pin_label"), copy("app_sign.stays"),
            copy("app_sign.agree_sign", ["terms_of_use": copy("confirm.terms_of_use"), "privacy_statement": copy("confirm.privacy_statement")]),
            copy("app_sign.button_publish"),
            copy("common.cancel"),
        ])
        document.check(update)
        // Another face: the same, under which face it is.
        let face = try anotherFace()
        XCTAssertEqual(face.texts, [copy("app_faces.under_way_title", ["face": "台灣藍鵲"])] + update.texts)
        document.check(face)
        // Neither says which of how many it is: there is one.
        XCTAssertNil(face.place)
        XCTAssertNil(placed(update, route(.update, nil)).place)
    }

    /// For another list than the one the card signed, chosen on the accounts as the card has them: they say it, and the tap begins here.
    func testSigningAnotherListOnceTheCardsStateIsKnown() {
        let screen = screens.pin(state: .waiting([]), again: true)
        XCTAssertEqual(screen.blocks, [.title(copy("app_sign.title")), .pinField(label: copy("app_sign.pin_label"), open: true), .small(copy("app_sign.stays"))])
        XCTAssertEqual(screen.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("app_sign.button_sign"), action: .confirmCard)])
        document.check(screen)
    }

    /// The account typed before the PIN: nothing of the card's state, which is not known. 取得 has 感應卡片 before it; of another
    /// account it is the first screen, which says the one the phone keeps.
    func testTheAccountBeforeThePINSaysNothingOfWhatTheCardDeclares() {
        let threads = ["platform": "Threads"]
        let field = ["Threads", copy("app_accounts.preview"), copy("accounts.preview_note_single", threads)]
        let first = screens.accountsBefore(switching: false, now: "@alice", typed: ["threads": ""], errors: [:])
        XCTAssertEqual(first.texts, [copy("accounts.title_single", threads), copy("accounts.fill_one_single", threads)] + field + [copy("common.back"), copy("common.next"), copy("common.cancel")])
        XCTAssertEqual(first.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("common.next"), action: .toConfirm)])
        let another = screens.accountsBefore(switching: true, now: "@alice", typed: ["threads": ""], errors: [:])
        XCTAssertEqual(another.texts, [copy("accounts.title_single", threads), copy("app_sign.switch_now", ["account": "@alice"])] + field + [copy("app_accounts.switches_later"), copy("common.next"), copy("common.cancel")])
        XCTAssertEqual(another.buttons, [Button(label: copy("common.next"), action: .toConfirm)])
        for screen in [first, another] { document.check(screen) }
        // Another page than the accounts as the card has them, which come after the tap.
        XCTAssertNotEqual(first.page, screens.accounts(newCard, typed: ["threads": ""], errors: [:], message: nil).page)
        XCTAssertNotEqual(another.page, screens.accounts(card(), mode: .switching, typed: ["threads": ""], errors: [:], message: nil).page)
    }

    /// Under each way on that has the card sign another list than it did, and under no other: it is held to the phone once more.
    func testAWayOnThatTakesAnotherTapSaysSoUnderItsButton() {
        let line = "按下之後，要再感應一次卡片。"
        func under(_ label: String, _ screen: Screen) -> Bool {
            guard let at = screen.texts.firstIndex(of: label) else { return false }
            return screen.texts.dropFirst(at + 1).prefix(2).contains(line)
        }
        let all = Screens.TapsAgain(refresh: true, withdraw: true, next: true)
        let declared = screens.accounts(card(), typed: [:], errors: [:], message: nil, taps: all)
        XCTAssertTrue(under("更新島民證明", declared))
        XCTAssertTrue(under("停用 @alice 的島民證明", declared))
        XCTAssertEqual(declared.texts.filter { $0 == line }.count, 2, "改成別的帳號 opens a field: no tap")
        XCTAssertFalse(under("停用 @alice 的島民證明", screens.accounts(card(), typed: [:], errors: [:], message: nil, taps: Screens.TapsAgain(refresh: true))), "signed already")
        for screen in [
            screens.accounts(newCard, typed: ["threads": "bob"], errors: [:], message: nil, taps: all),
            screens.accounts(card(), mode: .switching, typed: ["threads": "bob"], errors: [:], message: nil, taps: all),
            screens.accounts(card(), mode: .editing, typed: ["threads": "bob"], errors: [:], message: nil, taps: all),
        ] {
            XCTAssertEqual(screen.under, [.small(line)])
            document.check(screen)
        }
        document.check(declared)
        XCTAssertFalse(screens.accounts(card(), mode: .switching, typed: ["threads": "bob"], errors: [:], message: nil).texts.contains(line))
    }

    // Step 4, by what the card declares ------------------------------------------

    func testStepFourOfACardThatDeclaresNothingHasOnlyTheField() {
        let screen = screens.accounts(newCard, typed: ["threads": ""], errors: [:], message: nil)
        XCTAssertEqual(screen.texts, [
            "你的 Threads 帳號",
            "這張卡片還沒有對應過帳號。",
            "填上你的 Threads 帳號。",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "下一步",
            "取消",
        ])
        XCTAssertEqual(screen.buttons.map(\.action), [.toConfirm])
    }

    /// Everything was withdrawn: the field, and under it the account declared last and the switches left.
    func testStepFourOfACardThatWithdrewEverything() {
        let withdrawn = Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-04", daysSince: 12, dailyLimit: false, recordsPerDay: 3, knownPlatforms: ["threads"],
            rows: [Flow.StatusRow(platform: "threads", known: true, current: nil, lastDeclared: "bob", switchCount: 1, switchesLeft: 4)])
        let screen = screens.accounts(withdrawn, typed: ["threads": ""], errors: [:], message: nil)
        XCTAssertEqual(screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在沒有對應任何帳號。",
            "填上你的 Threads 帳號。",
            "Threads", "預覽",
            "上一次填的是 @bob。填回 @bob 不用掉改帳號的次數。",
            "改過 1 次，還可以改 4 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "下一步",
            "取消",
        ])
        document.check(screen)
    }

    func testStepFourOfACardThatDeclaresAnAccount() {
        let screen = screens.accounts(card(), typed: ["threads": "alice"], errors: [:], message: nil)
        XCTAssertEqual(screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應：",
            "@alice",
            "上次用自然人憑證簽署：12 天前",
            "更新島民證明",
            "帳號不變，把島民證明上的簽署日期更新成今天。",
            "改成別的帳號",
            "停用 @alice 的島民證明",
            "取消",
        ])
        // One main button; the other two are links under it.
        XCTAssertEqual(Array(screen.blocks.suffix(4)), [
            .button(Button(label: "更新島民證明", action: .refresh), main: true),
            .small("帳號不變，把島民證明上的簽署日期更新成今天。"),
            .action(Button(label: "改成別的帳號", action: .toSwitch)),
            .action(Button(label: "停用 @alice 的島民證明", action: .withdraw)),
        ])
        XCTAssertEqual(screen.buttons, [])
        XCTAssertFalse(screen.blocks.contains { if case .account = $0 { return true } else { return false } }, "nothing to type")
        // The same day: "today", not "0 days ago".
        XCTAssertTrue(screens.accounts(card(days: 0), typed: [:], errors: [:], message: nil).texts.contains("上次用自然人憑證簽署：今天"))
    }

    /// 停用 @alice 的島民證明 of the settings: that alone, and out of it (card-proof.md, app 的來意和步數).
    func testStepFourFromWithdrawingInTheSettings() {
        let screen = screens.accounts(card(), mode: .withdrawing, typed: ["threads": "alice"], errors: [:], message: nil)
        XCTAssertEqual(screen.texts, ["你的 Threads 帳號", "這張卡片現在對應：", "@alice", "上次用自然人憑證簽署：12 天前", "停用 @alice 的島民證明", "取消"])
        XCTAssertTrue(screen.texts.filter { $0 == "停用 @alice 的島民證明" }.count == 1)
        document.check(screen)
    }

    func testStepFourToAnotherAccount() {
        let screen = screens.accounts(card(), mode: .switching, typed: ["threads": "carol.tw"], errors: [:], message: nil)
        XCTAssertEqual(screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應 @alice。",
            "改成別的帳號",
            "Threads", "預覽",
            "改了之後，@alice 不再是這張島民證明現在的帳號。", "一張卡片終身最多只能改 5 次，這次之後還可以改 3 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "上一步", "下一步",
            "取消",
        ])
        XCTAssertEqual(screen.buttons, [Button(label: "上一步", action: .backToDeclared), Button(label: "下一步", action: .toConfirm)])
        // What it costs, by the switches left.
        func cost(_ status: Flow.CardStatus) -> String? {
            for case .sentences(let sentences) in screens.accounts(status, mode: .switching, typed: [:], errors: [:], message: nil).blocks { return sentences.last }
            return nil
        }
        XCTAssertEqual(cost(card(used: 4)), "這次會用掉最後一次改帳號的機會。之後這個平台不能再改成別的帳號。")
        // None left: no field, and the only ways are back.
        let usedUp = screens.accounts(card(used: 5), mode: .switching, typed: [:], errors: [:], message: nil)
        XCTAssertEqual(usedUp.texts, ["你的 Threads 帳號", "這張卡片現在對應 @alice。", "已經改過 5 次，這個平台不能再改成別的帳號。", "上一步", "取消"])
        for status in [card(used: 4), card(used: 5)] {
            document.check(screens.accounts(status, mode: .switching, typed: [:], errors: [:], message: nil))
        }
    }

    /// The number in the sentence is the server's limit of a day (card-state's `daily_limit`), not 3: on step 4, under
    /// the list when it is refused, and under 送出 when the server refuses the record (card-proof.md, 今天已經到了一天的上限).
    func testRefusedAccountStartsOver() {
        let stop = Flow.Stop.server(BackendFailure(code: "account_redacted", requestID: nil, status: 400))
        let screen = screens.progress(reached: 1, stop: stop)
        XCTAssertEqual(screen.buttons, [Button(label: copy("accounts.switch"), action: .start(.switchAccount))])
        XCTAssertTrue(screen.texts.contains(copy("stops.account_redacted")))
    }

    func testSubmissionExplainsWhatTheServerIsDoingWhileWorking() throws {
        let detail = copy("progress.submit_detail")
        let stop = Flow.Stop.server(CountingBackend.busy)
        let progress = screens.progress(reached: 1, stop: nil)
        let update = screens.read(.running(reached: 5), list: .publishes)
        for screen in [progress, update] {
            let items = try list(of: screen)
            XCTAssertEqual(items.last?.label, copy("progress.submit"))
            XCTAssertEqual(items.compactMap(\.workingDetail), [detail])
            XCTAssertEqual(items.last?.workingDetail, detail)
            XCTAssertTrue(screen.texts.contains(detail))
            XCTAssertTrue(screen.texts.contains(copy("app_progress.keep_open")))
            XCTAssertFalse(screen.texts.contains(copy("app_progress.expect")))
        }
        for screen in [
            screens.progress(reached: 0, stop: nil),
            screens.progress(reached: 2, stop: nil),
            screens.progress(reached: 1, stop: stop),
            screens.read(.running(reached: 4), list: .publishes),
            screens.read(.running(reached: 6), list: .publishes),
            screens.read(.over(stop, reached: 5), list: .publishes),
        ] {
            XCTAssertFalse(screen.texts.contains(detail))
        }
    }

    func testProofCoreFailureHasTheAppMessage() {
        let screen = screens.progress(reached: 0, stop: .core(-1))
        XCTAssertTrue(screen.texts.contains(copy("stops.engine")))
        XCTAssertFalse(screen.texts.contains(copy("stops.web_engine")))
        document.check(screen)
    }

    func testTheDailyLimitSaysTheServersNumber() {
        for limit in [1, 3, 20] {
            let want = "這張卡片今天已經到了一天 \(limit) 次的上限，明天才能再取得或更新島民證明。"
            let screen = screens.accounts(card(days: 0, dailyLimit: true, recordsPerDay: limit), mode: .open, typed: [:], errors: [:], message: nil)
            XCTAssertTrue(screen.texts.contains(want), "\(limit): \(screen.texts)")
            XCTAssertEqual(screens.message(.blocked(reason: "daily_limit", platform: nil), tap: 1, recordsPerDay: limit), [want])
            let refused = BackendFailure(code: "daily_limit", requestID: "0123456789abcdef", status: 400)
            XCTAssertEqual(screens.message(.server(refused), tap: 3, recordsPerDay: limit), [want, "回報問題時請附上這個編號：0123456789abcdef"])
            XCTAssertTrue(screens.progress(reached: 1, stop: .server(refused), recordsPerDay: limit).texts.contains(want), "\(limit)")
        }
        // Without the card's state there is no number to say: the code alone, as for a code the app has no sentence for.
        XCTAssertEqual(screens.message(.server(BackendFailure(code: "daily_limit", requestID: nil, status: 400)), tap: 3), ["daily_limit"])
    }

    /// 3 records today: what the card declares, and the way back to the start; whatever the screen was.
    func testStepFourOnADayWithThreeRecords() {
        for mode in [Screens.AccountsMode.open, .switching] {
            let screen = screens.accounts(card(days: 0, dailyLimit: true), mode: mode, typed: [:], errors: [:], message: nil)
            XCTAssertEqual(screen.texts, [
                "你的 Threads 帳號",
                "這張卡片現在對應：",
                "@alice",
                "上次用自然人憑證簽署：今天",
                "這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。",
                "打開你的島民證明看看。",
                "重新放上連結", "回到開頭",
            ])
            // The card's page, and the two ways out of the card proof, neither the main button: there is no way on
            // (card-proof.md, 今天已經到了一天的上限).
            XCTAssertEqual(screen.blocks.last, .linked("", Button(label: "打開你的島民證明", action: .openProof), "看看。"))
            XCTAssertEqual(screen.buttons, [Button(label: "重新放上連結", action: .hangFromLimit), Button(label: "回到開頭", action: .restart)])
            XCTAssertFalse(screen.mainButton)
            XCTAssertNil(screen.cancel)
            document.check(screen)
        }
    }

    /// 3 records today and nothing the app can hang (everything withdrawn today, or only an account on a platform the
    /// app does not know): the card's page, and 回到開頭 alone.
    func testStepFourOnADayWithThreeRecordsAndNothingToHang() {
        let withdrawn = Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-16", daysSince: 0, dailyLimit: true, recordsPerDay: 3, knownPlatforms: ["threads"],
            rows: [Flow.StatusRow(platform: "threads", known: true, current: nil, lastDeclared: "alice", switchCount: 0, switchesLeft: 5)])
        let unknown = Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-16", daysSince: 0, dailyLimit: true, recordsPerDay: 3, knownPlatforms: ["threads"],
            rows: [
                Flow.StatusRow(platform: "test-example", known: false, current: "alice-b", lastDeclared: "alice-b", switchCount: 0, switchesLeft: 5),
                Flow.StatusRow(platform: "threads", known: true, current: nil, lastDeclared: nil, switchCount: 0, switchesLeft: 5),
            ])
        for status in [withdrawn, unknown] {
            let screen = screens.accounts(status, typed: [:], errors: [:], message: nil)
            XCTAssertTrue(screen.texts.contains("打開你的島民證明看看。"))
            XCTAssertEqual(screen.buttons, [Button(label: "回到開頭", action: .restart)])
            document.check(screen)
        }
    }

    /// 重新放上連結 of 3 records today: 放到 Threads 個人檔案 for the account the card declares now, none of the steps,
    /// with no record of today (no date, no sentence of a new card), 上一步 back and 回到開頭 (card-proof.md, 今天已經到了一天的上限, app).
    func testHangingTheLinkFromThreeRecordsToday() throws {
        let screen = screens.hangFromLimit(card(days: 0, dailyLimit: true), copied: false)
        XCTAssertEqual(screen.step, .hang)
        XCTAssertEqual(screen.texts, [
            "放到 Threads 個人檔案",
            "把連結貼到個人檔案，大家就看得到。",
            "iamreal.tw/p/7K2Q9FM4XD",
            "複製連結", "打開 Threads",
            "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。",
            "播放教學",
            "按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了",
            "上一步", "回到開頭",
        ])
        XCTAssertEqual(screen.buttons, [Button(label: "上一步", action: .back), Button(label: "回到開頭", action: .restart)])
        XCTAssertFalse(screen.mainButton)
        guard case .demo(let demo) = try XCTUnwrap(screen.blocks.first { if case .demo = $0 { return true } else { return false } }) else { return }
        XCTAssertEqual(demo.account, "@alice")
        XCTAssertEqual(demo.address, "https://iamreal.tw/p/7K2Q9FM4XD")
        XCTAssertEqual(screens.hangFromLimit(card(days: 0, dailyLimit: true), copied: true).texts[3], "已複製")
        document.check(screen)
    }

    /// The card keeps an account on a platform the app does not know: the
    /// screens speak of more than one platform, and the list is changed row by row.
    func testStepFourWithAPlatformTheAppDoesNotKnow() {
        let rows = [
            Flow.StatusRow(platform: "test-example", known: false, current: "alice-b", lastDeclared: "alice-b", switchCount: 0, switchesLeft: 5),
            Flow.StatusRow(platform: "threads", known: true, current: "alice", lastDeclared: "alice", switchCount: 1, switchesLeft: 4),
        ]
        let status = Flow.CardStatus(shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-04", daysSince: 12, dailyLimit: false, recordsPerDay: 3, knownPlatforms: ["threads"], rows: rows)
        let declared = screens.accounts(status, typed: [:], errors: [:], message: nil)
        XCTAssertEqual(declared.texts, [
            "你的帳號",
            "這張卡片現在對應：",
            "test-example", "alice-b", "這一頁還不認得這個平台。這個帳號會原樣保留，在這裡不能修改。",
            "Threads", "@alice",
            "上次用自然人憑證簽署：12 天前",
            "更新島民證明",
            "帳號不變，把島民證明上的簽署日期更新成今天。",
            "修改帳號清單",
            "取消",
        ])
        let editing = screens.accounts(status, mode: .editing, typed: ["threads": "alice"], errors: [:], message: nil)
        XCTAssertEqual(editing.texts, [
            "你的帳號",
            "這是這張卡片現在對應的帳號。",
            "test-example", "alice-b", "這一頁還不認得這個平台。這個帳號會原樣保留，在這裡不能修改。",
            "Threads", "預覽", "改過 1 次，還可以改 4 次。",
            "空白的欄位可以填上帳號，清空就是拿掉，填上別的帳號就算改一次。一張卡片在每個平台終身最多只能改 5 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "上一步", "下一步",
            "取消",
        ])
        document.check(declared)
        document.check(editing)
    }

    // Step 5 ---------------------------------------------------------------------

    /// The points under what is made public, after what this card proof does (`does`); the record cannot be deleted, in bold.
    private func points(_ does: [String] = [], withdrawing: Bool = false) -> Block {
        let cannotDelete = copy("app_sign.cannot_delete")
        return .notes(
            does + [copy("app_sign.private"), copy(withdrawing ? "app_sign.withdraw_kept" : "app_sign.kept_forever", ["cannot_delete": cannotDelete])],
            bold: cannotDelete)
    }

    private func confirmButtons(_ label: String) -> [ScreenButton] {
        [Button(label: copy("common.back"), action: .back), Button(label: label, action: .declare)]
    }

    /// All that is made public in one frame, the date and the island ID with it; under it the points, and what pressing accepts
    /// right above the buttons.
    func testConfirmingAFirstIslandProof() {
        let screen = screens.confirm(newCard, declaration().0)
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_sign.confirm_title")),
            .text(copy("app_sign.confirm_intro")),
            .signed(sentence, account: "@alice", facts(today: false)),
            points(),
        ])
        XCTAssertEqual(screen.agree, agree("app_sign.agree_publish"))
        XCTAssertEqual(screen.buttons, confirmButtons(copy("app_sign.button_publish_proof")))
        XCTAssertEqual(screen.cancel?.action, .restart)
        // Under the frame, not in it.
        XCTAssertEqual(Array(screen.texts.suffix(6)), [
            copy("app_sign.private"), copy("app_sign.kept_forever", ["cannot_delete": copy("app_sign.cannot_delete")]),
            copy("app_sign.agree_publish", ["terms_of_use": copy("confirm.terms_of_use"), "privacy_statement": copy("confirm.privacy_statement")]),
            copy("common.back"), copy("app_sign.button_publish_proof"), copy("common.cancel"),
        ])
        document.check(screen)
    }

    /// The account the card has, got again after the phone forgot it, or an update past midnight: the same as of a first one. Only
    /// the signing of an update says that the date is today's.
    func testConfirmingTheAccountTheCardHas() {
        let first = screens.confirm(newCard, declaration().0)
        let same = screens.confirm(card(), consequence("refresh", "alice"))
        XCTAssertEqual(same.blocks, first.blocks)
        XCTAssertEqual(same.buttons, first.buttons)
        XCTAssertEqual(same.agree, first.agree)
        // Withdrawn before, and the same account again.
        let again = Flow.ConsequenceRow(platform: "threads", known: true, kind: "refresh", username: "alice", current: nil, previous: nil, switchesLeft: nil)
        let back = screens.confirm(card(), Flow.Consequence(accounts: [Flow.Account(platform: "threads", username: "alice")], rows: [again], today: "2026-11-16"))
        XCTAssertEqual(back.blocks, first.blocks)
        XCTAssertEqual(back.buttons, first.buttons)
    }

    /// Another account: the new one in the frame, and the first point what anyone can tell afterwards with what it uses up.
    func testConfirmingAnotherAccount() {
        let linked = copy("confirm.linked", ["previous": "@alice", "account": "@carol.tw"])
        let screen = screens.confirm(card(), consequence("switch", "carol.tw", switchesLeft: 3))
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_sign.confirm_title")),
            .text(copy("app_sign.confirm_intro")),
            .signed(sentence, account: "@carol.tw", facts(today: false)),
            points([linked + copy("confirm.uses_switch", ["switches_left": "3"])]),
        ])
        XCTAssertEqual(screen.agree, agree("app_sign.agree_publish"))
        XCTAssertEqual(screen.buttons, confirmButtons(copy("confirm.button_switch", ["account": "@carol.tw"])))
        document.check(screen)
        // The document writes the last switch's sentence in its table, not after the linked one.
        let last = screens.confirm(card(used: 4), consequence("switch", "carol.tw", switchesLeft: 0))
        XCTAssertEqual(last.blocks.last, points([linked + copy("confirm.uses_final_switch")]))
    }

    /// The list made empty: the record is the withdrawal, with three points of its own.
    func testConfirmingAWithdrawal() {
        let screen = screens.confirm(card(), consequence("withdraw", "alice"))
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_sign.confirm_title_withdraw")),
            .text(copy("confirm.intro_withdraw_all")),
            .signed(withdrawal, account: "@alice", facts(today: false)),
            points([copy("app_sign.withdraw_search", ["account": "@alice"])], withdrawing: true),
        ])
        XCTAssertEqual(screen.agree, agree("app_sign.agree_withdraw"))
        XCTAssertEqual(screen.buttons, confirmButtons(copy("confirm.button_withdraw", ["account": "@alice"])))
        document.check(screen)
    }

    /// More than one platform: no sentence to print; the whole list, each
    /// row's consequence, the date and the island ID, then the same points.
    func testStepFiveOfMoreThanOnePlatformListsTheRows() {
        let status = Flow.CardStatus(
            shortID: "7K2Q9FM4XD", lastCardProof: "2026-11-04", daysSince: 12, dailyLimit: false, recordsPerDay: 3, knownPlatforms: ["threads"],
            rows: [
                Flow.StatusRow(platform: "test-example", known: false, current: "alice-b", lastDeclared: "alice-b", switchCount: 0, switchesLeft: 5),
                Flow.StatusRow(platform: "threads", known: true, current: "alice", lastDeclared: "alice", switchCount: 1, switchesLeft: 4),
            ])
        let row = { (platform: String, known: Bool, kind: String, username: String, current: String?) in
            Flow.ConsequenceRow(platform: platform, known: known, kind: kind, username: username, current: current, previous: nil, switchesLeft: nil)
        }
        let kept = row("test-example", false, "refresh", "alice-b", "alice-b")
        let accounts = [Flow.Account(platform: "test-example", username: "alice-b")]
        let withdrawing = screens.confirm(status, Flow.Consequence(
            accounts: accounts, rows: [kept, row("threads", true, "withdraw", "alice", "alice")], today: "2026-11-16"))
        let keptForever = copy("app_sign.kept_forever", ["cannot_delete": copy("app_sign.cannot_delete")])
        XCTAssertEqual(withdrawing.texts, [
            copy("app_sign.confirm_title"),
            "按下後，會公開這張卡片的帳號清單：",
            "test-example", "alice-b", "不變",
            "Threads", "@alice", "拿掉",
            "日期", "2026-11-16",
            "島民編號", "7K2Q9FM4XD 開頭",
            "拿掉之後，原本的紀錄還在：看得出這張卡片寫過這個帳號。",
            "這些帳號會公開列在同一張島民證明上。確認裡面沒有你不想被認出來的帳號。",
            copy("app_sign.private"), keptForever,
            copy("app_sign.agree_publish", ["terms_of_use": copy("confirm.terms_of_use"), "privacy_statement": copy("confirm.privacy_statement")]),
            "上一步", "送出這份帳號清單",
            "取消",
        ])
        XCTAssertFalse(withdrawing.blocks.contains { if case .signed = $0 { return true } else { return false } }, "no one sentence to print")
        let unchanged = screens.confirm(status, Flow.Consequence(
            accounts: accounts + [Flow.Account(platform: "threads", username: "alice")], rows: [kept, row("threads", true, "refresh", "alice", "alice")], today: "2026-11-16"))
        XCTAssertEqual(unchanged.buttons.last?.label, "更新島民證明")
        let empty = screens.confirm(status, Flow.Consequence(
            accounts: [], rows: [row("test-example", false, "withdraw", "alice-b", "alice-b"), row("threads", true, "withdraw", "alice", "alice")], today: "2026-11-16"))
        XCTAssertEqual(empty.texts.first(where: { $0.hasPrefix("按下後") }), "按下後，這張島民證明不再寫著任何帳號：")
        XCTAssertFalse(empty.texts.contains("拿掉之後，原本的紀錄還在：看得出這張卡片寫過這個帳號。"))
        XCTAssertEqual(empty.blocks.first, .title(copy("app_sign.confirm_title_withdraw")))
        XCTAssertEqual(empty.blocks.last, points(withdrawing: true))
        XCTAssertEqual(empty.buttons.last?.label, "停用這張島民證明")
    }

    /// The splash screen's words are design/copy/app.md's: the lines of the
    /// code block of its section, in their order.
    func testTheSplashScreenSaysWhatAppMDWrites() throws {
        let document = try Repository.text("design/copy/app.md")
        let section = try XCTUnwrap(document.components(separatedBy: "\n## 啟動畫面\n").dropFirst().first)
        let block = try XCTUnwrap(section.components(separatedBy: "```\n").dropFirst().first)
        let appCopy = Copy(json: try Repository.data("design/copy/app.json"))
        XCTAssertEqual(block.split(separator: "\n").map(String.init), [appCopy("splash.name"), appCopy("splash.site")])
    }

    /// The screen to choose the interval and time, as design/copy/app.md
    /// writes it: nothing kept, so three months, 9:00 in the evening.
    func testTheScheduleScreenSaysWhatAppMDWrites() async throws {
        let (reminders, pages) = reminderPages()
        pages.openSchedule()
        XCTAssertEqual(pages.schedule.texts, [
            "提醒我更新島民證明",
            "多久提醒一次", "一個月（4 週）", "三個月（12 週）", "建議", "六個月（26 週）", "選日期",
            "什麼時候提醒，卡片比較容易在手邊", "時刻", "晚上 9:00", "更改",
            "下次提醒：2027-02-08（星期一）晚上 9:00",
            "開啟提醒", "取消",
        ])
        XCTAssertEqual(pages.schedule.options.map(\.selected), [false, true, false, false])
        // The day follows what is chosen.
        pages.choose(.interval(.weeks4))
        pages.setTime(TimeOfDay(hour: 20, minute: 30))
        XCTAssertEqual(pages.schedule.next, "下次提醒：2026-12-14（星期一）晚上 8:30")
        pages.choose(.pick)
        XCTAssertEqual(pages.schedule.pickable, Day(2026, 11, 17)...Day(2027, 11, 16))
        pages.pick(Day(2027, 1, 1))
        XCTAssertEqual(pages.schedule.next, "下次提醒：2027-01-01（星期五）晚上 8:30")
        await pages.confirm()
        XCTAssertEqual(reminders.settings, ReminderSettings(interval: .weeks4, time: TimeOfDay(hour: 20, minute: 30), next: Day(2027, 1, 1)))
        // Opened again with the reminder on: it is saved.
        pages.openSchedule()
        XCTAssertEqual(Array(pages.schedule.texts.suffix(3)), ["儲存", "取消", "關閉提醒"])
    }

    func testTheScheduleScreenSaysWhyNothingWasSet() async throws {
        let notifier = FakeNotifier()
        notifier.allows = false
        let reminders = Reminders(store: MemoryReminderStore(), notifier: notifier)
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: reminders, appCopy: appCopy, serviceName: "", site: URL(string: "https://iamreal.tw")!, version: "dev", open: { _ in }))
        pages.openSchedule()
        await pages.confirm()
        XCTAssertNil(reminders.settings)
        XCTAssertEqual(pages.pages, [.schedule], "it stays")
        XCTAssertEqual(pages.schedule.message, "沒有排定提醒：手機不允許這個 app 發通知。請到手機的設定開啟通知，再回來開啟提醒。")
    }

    /// Nothing of the reminder, on or off: it is the home screen's (#742).
    func testTheSettingsSayWhatAppMDWrites() async throws {
        let (reminders, pages) = reminderPages()
        let texts = [
            "返回", "設定", "關於", "版本", "dev", "提供回饋", "常見問題", "使用條款", "隱私權說明",
        ]
        XCTAssertEqual(pages.settings.texts, texts)
        await reminders.turnOn(interval: .weeks12, time: .evening)
        pages.openSettings()
        XCTAssertEqual(pages.settings.texts, texts)
    }

    func testTheSettingsOpenTheSitesPages() {
        var opened: [String] = []
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier()), appCopy: appCopy, serviceName: "",
            site: URL(string: "https://test.iamreal.tw")!, version: "dev", open: { opened.append($0.absoluteString) }))
        // Each row as the settings list it: the feedback is the app's own (FeedbackTests), the rest the browser's.
        XCTAssertEqual(pages.settings.links.map(\.opens), [.feedback, .faq, .terms, .privacy])
        for link in pages.settings.links.dropFirst() { pages.open(link.opens) }
        XCTAssertEqual(opened, ["https://test.iamreal.tw/faq", "https://test.iamreal.tw/terms", "https://test.iamreal.tw/privacy"])
    }

    /// The home screen's state: nothing to say above it, unless given.
    static func homeState(notice: Notice? = nil, updateFrom: String? = nil, ended: Notice? = nil, today: Day = Day(2026, 11, 16), reminder: HomeReminder = HomeReminder()) -> Screens.HomeState {
        Screens.HomeState(notice: notice, updateFrom: updateFrom, ended: ended, reminder: reminder, today: today)
    }

    /// @alice's island proof as the phone keeps it, with the example card as its image.
    static func keptAlice() throws -> KeptProof {
        KeptProof(
            shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06",
            face: nil, cardImageVersion: "5e3d92c8bbb9", cardImage: try Repository.data("design/screens/proof-og-image.png"), cardImageOf: "5e3d92c8bbb9")
    }

    /// A build that has its page in the store.
    private var inStore: Screens { Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw", storePage: true) }

    /// The lowest version (card-proof.md, step 1, "app"; ADR-0035): before the day, said above step 1 and above
    /// the reminder's note, with the way to the store; from the day, in the place of step 1, with nothing that
    /// leads to a card. A build with no page in the store yet says the same without the button.
    func testTheLowestVersionBeforeTheDayAndFromIt() {
        let soon = inStore.home(nil, Self.homeState(notice: ReminderScreens(appCopy: appCopy).fromNotification(snoozed: nil), updateFrom: "2027-03-01", ended: inStore.heldTooLongNote()))
        XCTAssertEqual(soon.step, .home)
        XCTAssertEqual(soon.warnings, [
            Notice(text: "這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。", button: Button(label: "到 App Store 更新", action: .openStore)),
            Notice(text: "超過 5 分鐘沒有按下確認，這次已經結束，沒有公開任何東西。請重新開始。", button: nil, stop: true),
        ])
        XCTAssertEqual(Array(soon.texts.prefix(4)), [
            "這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。", "到 App Store 更新",
            "超過 5 分鐘沒有按下確認，這次已經結束，沒有公開任何東西。請重新開始。",
            "這是更新島民證明的提醒。現在不方便的話，可以晚點再做。",
        ])
        XCTAssertEqual(soon.buttons.map(\.action), [.start(.get)], "a card proof goes on as usual")
        let stop = inStore.tooOld(from: "2027-03-01")
        XCTAssertEqual(stop.step, .unavailable, "none of the steps")
        XCTAssertEqual(stop.texts, [
            "這一版需要更新",
            "從 2027-03-01 起，這一版的島民證明 app 不能取得或更新島民證明。請更新到最新的版本。",
            "卡片還沒有被讀取，沒有任何東西送出去。",
            "到 App Store 更新",
            "也可以用電腦和讀卡機，打開 iamreal.tw 取得或更新島民證明。",
        ])
        XCTAssertEqual(stop.buttons, [])
        XCTAssertNil(stop.cancel)
        // No page in the store yet: the same sentences, no button.
        XCTAssertNil(screens.home(nil, Self.homeState(updateFrom: "2027-03-01")).warnings.first?.button)
        XCTAssertFalse(screens.tooOld(from: "2027-03-01").texts.contains("到 App Store 更新"))
        for screen in [inStore.home(nil, Self.homeState(updateFrom: "2027-03-01", ended: inStore.heldTooLongNote())), stop, screens.tooOld(from: "2027-03-01")] { document.check(screen) }
    }

    /// A phone that cannot read a card: in the place of step 1, the other way to a card proof.
    func testAPhoneWithoutNFC() {
        let screen = screens.noNFC()
        XCTAssertEqual(screen.step, .unavailable)
        XCTAssertEqual(screen.texts, ["這支手機不能感應卡片", "這支手機沒有 NFC，不能用 app 取得或更新島民證明。", "可以用電腦和讀卡機，打開 iamreal.tw 取得或更新島民證明。"])
        // The site's name is the link to it: the one way left.
        XCTAssertEqual(screen.blocks.last, .linked("可以用電腦和讀卡機，打開 ", Button(label: "iamreal.tw", action: .openSite), " 取得或更新島民證明。"))
        XCTAssertEqual(screen.buttons, [])
        document.check(screen)
    }

    /// Why the card proof before ended, on the home screen (card-proof.md, PIN 碼不正確之後, and app：每個畫面, 確認): a PIN the
    /// card refused, with what it said is left, and the confirmation not pressed in time.
    func testTheHomeScreenSaysWhyTheCardProofEnded() {
        func lines(_ left: Int?, name: String = "") -> [String] { screens.pinRefusedNote(triesLeft: left, name: name).text.components(separatedBy: "\n") }
        let (refused, again) = ("PIN 碼不正確，這次沒有完成，也沒有公開任何東西。", "請先確認 PIN 碼，再重新開始。")
        XCTAssertEqual(lines(2), [refused, "卡片回報還剩 2 次輸入機會；累計輸入錯誤三次，卡片會被鎖住。", again])
        XCTAssertEqual(lines(1), [refused, "卡片回報只剩 1 次輸入機會：再輸入錯誤一次，卡片就會被鎖住。", again])
        // A card that did not say, or says a number no sentence is for.
        for left in [nil, 5] { XCTAssertEqual(lines(left), [refused, "累計輸入錯誤三次，卡片會被鎖住。", again]) }
        XCTAssertEqual(lines(0), ["PIN 碼不正確，已經累計輸入錯誤三次，卡片被鎖住了。這次沒有完成，也沒有公開任何東西。", "請到內政部憑證管理中心的網站解鎖。"])
        // Whose card it was, after the first line: masked, as the core gives it, and no line of it when there is none.
        for left in [2, 1, nil, 0] {
            let without = lines(left)
            XCTAssertEqual(lines(left, name: "王○明"), [without[0], "這張卡片是 王○明 的。"] + without.dropFirst(), "\(String(describing: left))")
        }
        XCTAssertEqual(screens.heldTooLongNote().text, "超過 5 分鐘沒有按下確認，這次已經結束，沒有公開任何東西。請重新開始。")
        for note in [2, 1, nil, 0].flatMap({ left in ["", "王○明"].map { screens.pinRefusedNote(triesLeft: left, name: $0) } }) + [screens.heldTooLongNote()] {
            let home = screens.home(nil, Self.homeState(ended: note))
            XCTAssertEqual(home.warnings, [note])
            XCTAssertTrue(note.stop)
            XCTAssertEqual(home.buttons.map(\.action), [.start(.get)], "to start again")
            document.check(home)
        }
    }

    /// What a tap that ended says, by which it was (card-proof.md, app：每個畫面): 1, or 3 for another list than the one the card signed.
    func testWhatATapThatEndedSaysByWhichTapItWas() {
        let left = Flow.Stop.card(.dropped(.notSent))
        XCTAssertEqual(screens.message(left, tap: 1), ["卡片在讀取途中離開了手機。請再感應一次，感應時不要移動卡片。"])
        XCTAssertEqual(screens.message(.card(.dropped(.accepted)), tap: 1), ["卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"])
        for fate in [PINFate.notSent, .accepted] {
            XCTAssertEqual(screens.message(.card(.dropped(fate)), tap: 3), ["卡片在感應途中離開了手機。請再感應一次。"])
        }
        // A PIN the card may have counted is typed again, at either: at the third it can be one typed again.
        for tap in [1, 3] { XCTAssertEqual(screens.message(.card(.dropped(.sent)), tap: tap), [copy("app_stops.pin_maybe_received")]) }
        XCTAssertEqual(screens.message(.card(.otherCard), tap: 1), ["這不是剛才讀到的那張卡片，PIN 碼沒有送出。請換回剛才那張卡片，再感應一次。"])
        XCTAssertEqual(screens.message(.card(.otherCard), tap: 3), ["這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。"])
        // The panel closed by the cardholder: said only at the third, which a button of 你的帳號 opened.
        XCTAssertEqual(screens.message(.card(.cancelled), tap: 1), [])
        XCTAssertEqual(screens.message(.card(.cancelled), tap: 3), ["已取消感應，沒有公開任何東西。"])
        // With the PIN kept since the first, the same tap again, or out, as the accounts are behind it.
        let third = screens.pin(state: .tapAgain(screens.message(left, tap: 3)), again: true)
        XCTAssertEqual(third.buttons, [Button(label: "再感應一次", action: .confirmCard)])
        XCTAssertEqual(third.cancel?.label, "取消")
        // The PIN typed again for it: back to the accounts.
        let typed = screens.pin(state: .tapAgain(screens.message(left, tap: 3)), again: true, typed: true)
        XCTAssertEqual(typed.buttons, [Button(label: "上一步", action: .back), Button(label: "再感應一次", action: .confirmCard)])
        XCTAssertEqual(typed.cancel?.label, "取消")
        // The card may have counted it: typed again, on the PIN's screen.
        let maybe = screens.pin(state: .waiting(screens.message(.card(.dropped(.sent)), tap: 1)), signs: .declares("@alice"))
        XCTAssertEqual(maybe.buttons.map(\.label), [copy("common.back"), copy("app_sign.button_sign")])
        // What is signed stays on the screen, and the why is under the field.
        XCTAssertEqual(Array(maybe.blocks.suffix(3)), [.pinField(label: copy("app_sign.pin_label"), open: true), .message(copy("app_stops.pin_maybe_received")), .small(copy("app_sign.stays"))])
        XCTAssertTrue(maybe.blocks.contains(.signed(sentence, account: "@alice", [])))
        for screen in [third, typed, maybe] { document.check(screen) }
    }

    /// Whether a PIN can be typed on `screen`.
    private func pinOpen(_ screen: Screen) -> Bool {
        screen.blocks.contains { if case .pinField(_, true) = $0 { return true } else { return false } }
    }

    /// The field is shut while the PIN typed is kept or goes to the card (card-proof.md, step 3, app: 欄位不能改), and once the
    /// card proof ended there: one typed then would take the place of a PIN the card may have accepted.
    func testThePINsFieldIsOpenOnlyWhileAPINIsAskedFor() {
        for state in [Screens.PINState.waiting([]), .waiting(["x"])] { XCTAssertTrue(pinOpen(screens.pin(state: state)), "\(state)") }
        for state in [Screens.PINState.tapping, .tapAgain(["x"]), .stopped(["x"])] {
            XCTAssertFalse(pinOpen(screens.pin(state: state, again: true)), "\(state)")
        }
    }

    /// Where the phone cannot talk to the card at the tap for another list, the only way is back to the start; so where the server takes no
    /// card proof for now. Another stop leads to the PIN again.
    func testAStopOfThePINStepThatEndsTheCardProof() {
        func stopped(_ stop: Flow.Stop) -> Screen {
            let screen = screens.pin(state: .stopped(screens.message(stop, tap: 3)), stop: stop, again: true)
            document.check(screen)
            return screen
        }
        let (start, again) = ([Button(label: "回到開頭", action: .restart)], [Button(label: "重新輸入 PIN 碼", action: .pinAgain)])
        XCTAssertEqual(stopped(.card(.channel)).buttons, start)
        XCTAssertEqual(stopped(.server(BackendFailure(code: "paused", requestID: nil))).buttons, start)
        XCTAssertEqual(stopped(.unknownRedactedPlatform(card: nil, switchesLeft: nil)).buttons, start)
        XCTAssertEqual(stopped(.card(.locked)).buttons, again)
        XCTAssertEqual(stopped(.challengeNotToday).buttons, again)
    }

    /// A redacted account on a platform the app does not know stays so until a newer app: from the PIN again would stop at the same,
    /// so the tap that stopped there has only 回到開頭 (#1736).
    func testARedactedAccountOnAPlatformTheAppDoesNotKnowOnlyGoesBackToTheStart() {
        let screen = screens.read(.over(.unknownRedactedPlatform(card: nil, switchesLeft: nil), reached: nil))
        document.check(screen)
        XCTAssertTrue(screen.texts.contains(copy("accounts.redacted_unknown")))
        XCTAssertEqual(screen.buttons, [Button(label: "回到開頭", action: .restart)])
    }

    /// Step 1 opened from the notification: the note on top, as app.md writes it.
    func testStepOneFromTheNotification() {
        let reminderScreens = ReminderScreens(appCopy: appCopy)
        let asked = screens.home(nil, Self.homeState(notice: reminderScreens.fromNotification(snoozed: nil)))
        XCTAssertEqual(asked.notice, Notice(text: "這是更新島民證明的提醒。現在不方便的話，可以晚點再做。", button: Button(label: "一週後再提醒我", action: .snoozeReminder)))
        XCTAssertEqual(Array(asked.texts.dropFirst(2)), screens.home(nil, Self.homeState()).texts)
        let snoozed = reminderScreens.fromNotification(snoozed: ReminderSettings(interval: .weeks12, time: .evening, next: Day(2027, 2, 15)))
        XCTAssertEqual(snoozed, Notice(text: "會在 2027-02-15（星期一）晚上 9:00 再提醒你。", button: nil))
        // The settings are on the home screen only.
        XCTAssertEqual(screens.home(nil, Self.homeState()).settings, Button(label: "設定", action: .openSettings))
        XCTAssertNil(screens.read(.waiting).settings)
    }

    /// What each tap's list has: the card signs and its state is asked where it was read before (取得); read and checked as well
    /// where it was not; and of an update, computed and sent after that.
    private func labels(_ list: Screens.TapList) -> [String] {
        let state = copy("app_read.state_single", ["platform": "Threads"])
        switch list {
        case .signs: return [copy("app_sign.item_sign"), state]
        case .all: return firstItems + [state]
        case .publishes: return firstItems + [state, copy("progress.prove"), copy("progress.submit")]
        }
    }

    /// From the tap on it goes by itself: nothing is to be pressed. Until the card has signed, not to move it; then that it can be
    /// taken away.
    func testTheListOfTheTapGoesOnByItself() throws {
        for (tap, reaches) in [(Screens.TapList.signs, [0, 1]), (.all, [0, 2, 3]), (.publishes, [0, 2, 3, 4, 5])] {
            for reached in reaches {
                let screen = screens.read(.running(reached: reached), list: tap)
                let items = try list(of: screen)
                XCTAssertEqual(items.map(\.label), labels(tap), "\(tap) \(reached)")
                XCTAssertEqual(items.map(\.state), states(items.count, reached: reached, .working), "\(tap) \(reached)")
                XCTAssertEqual(screen.blocks.first, .title(copy(reached == 0 ? "app_sign.busy_title" : "app_sign.title")), "\(tap) \(reached)")
                XCTAssertEqual(screen.texts.contains(copy("app_read.lift")), reached > 0, "\(tap) \(reached)")
                // An update is given up when the app is left before it was sent: said while that can be.
                XCTAssertEqual(screen.texts.contains(copy("app_progress.keep_open")), tap == .publishes && reached > 0 && reached != tap.known, "\(tap) \(reached)")
                XCTAssertEqual(screen.texts.contains(copy("app_progress.expect")), tap == .publishes && reached == tap.known, "\(tap) \(reached)")
                XCTAssertEqual(screen.buttons, [], "\(tap) \(reached)")
                XCTAssertNil(screen.cancel, "\(tap) \(reached)")
                document.check(screen)
            }
        }
    }

    /// Stopped, the list says where and why, above the buttons.
    func testAListThatStoppedSaysWhereAndWhy() throws {
        for tap in [Screens.TapList.signs, .all, .publishes] {
            for (state, reached) in [
                (Screens.ReadState.tapAgain(.card(.noTap)), 0), (.retry(.server(CountingBackend.busy)), tap.checked), (.over(.card(.locked), reached: 0), 0),
            ] {
                let screen = screens.read(state, list: tap)
                let items = try list(of: screen)
                XCTAssertEqual(items.map(\.label), labels(tap), "\(tap) \(state)")
                XCTAssertEqual(items.map(\.state), states(items.count, reached: reached, .halted), "\(tap) \(state)")
                XCTAssertFalse(items[reached].why.isEmpty, "\(tap) \(state)")
                XCTAssertEqual(screen.blocks.first, .title(copy("app_sign.title")), "\(tap) \(state)")
                XCTAssertEqual(screen.under, [], "\(tap) \(state)")
                XCTAssertFalse(screen.takesPIN, "\(tap) \(state)")
            }
        }
    }

    /// Two buttons side by side where each one's words fit on one line in half the width (less the space between),
    /// the way on on the right; one under the other where either's do not, and for one or three buttons
    /// (design/DESIGN.md, the components: buttons). The share sheet's pair keeps its first on the left. 上一步 is narrow, and the
    /// way on beside it has the rest.
    func testTwoButtonsSideBySideWhereTheirWordsFitInHalfTheWidth() {
        // 342 points: a phone 390 wide less the margins; half is 165.
        XCTAssertEqual(SideBySide.places(ideal: [96, 120], width: 342, firstOnRight: true), SideBySide.Places(left: 1, right: 0))
        XCTAssertEqual(SideBySide.places(ideal: [165, 165], width: 342, firstOnRight: true), SideBySide.Places(left: 1, right: 0))
        XCTAssertEqual(SideBySide.places(ideal: [96, 120], width: 342, firstOnRight: false), SideBySide.Places(left: 0, right: 1))
        XCTAssertNil(SideBySide.places(ideal: [96, 166], width: 342, firstOnRight: true), "one does not fit: one under the other")
        XCTAssertNil(SideBySide.places(ideal: [96], width: 342, firstOnRight: true))
        XCTAssertNil(SideBySide.places(ideal: [60, 60, 60], width: 342, firstOnRight: true))
        // 上一步, the second of the two, is 104 wide; the way on has the other 226.
        XCTAssertEqual(SideBySide.back, 104)
        func besideBack(_ on: CGFloat, _ back: CGFloat) -> SideBySide.Places? {
            SideBySide.places(ideal: [on, back], width: 342, firstOnRight: true, narrow: SideBySide.back)
        }
        XCTAssertEqual(besideBack(226, 96), SideBySide.Places(left: 1, right: 0), "more than half")
        XCTAssertEqual(besideBack(226, 104), SideBySide.Places(left: 1, right: 0))
        XCTAssertNil(besideBack(227, 96), "a long account, or large letters: one under the other")
        XCTAssertNil(besideBack(120, 105))
    }

    /// No card came: how to hold it, then that it may be expired or have no NFC, at every tap (card-proof.md, step 2, app).
    func testNoCardSensedSaysWhyThatMayBe() {
        let said = [copy("app_stops.no_tap", ["spot": copy("app_read.spot_iphone")]), copy("app_stops.no_tap_expired"), copy("app_stops.no_tap_before_2017_08"), copy("app_stops.no_tap_from_2020_12")]
        for tap in [1, 3] { XCTAssertEqual(screens.message(.card(.noTap), tap: tap), said) }
        for screen in [screens.card(.halted(.card(.noTap), reached: 0), demoPlaying: false, demoPlayed: false), screens.read(.tapAgain(.card(.noTap)))] {
            for line in said { XCTAssertTrue(screen.texts.contains(line), line) }
            document.check(screen)
        }
    }

    /// The tap ended with the PIN kept: 感應卡片 says why, and the same tap is made again, or 上一步 leads to the PIN.
    func testATapThatLostTheCardIsMadeAgain() {
        for (failure, key) in [(CardFailure.dropped(.notSent), "app_stops.read_dropped"), (.dropped(.accepted), "app_stops.dropped_pin_kept"), (.otherCard, "app_stops.other_card")] {
            let screen = screens.read(.tapAgain(.card(failure)))
            XCTAssertTrue(screen.texts.contains(copy(key)), "\(failure)")
            XCTAssertEqual(screen.buttons, [Button(label: copy("common.back"), action: .back), Button(label: copy("app_read.tap_again"), action: .readCard)], "\(failure)")
            XCTAssertFalse(screen.texts.contains(copy("stops.report")), "\(failure)")
            document.check(screen)
        }
    }

    /// What ends the card proof on 感應卡片 is said under the item it stopped at, with one way on: from the PIN again, or back to the
    /// start while the server takes no card proof.
    func testAStopThatEndsTheCardProofLeadsToThePINAgain() {
        let again = [Button(label: "重新輸入 PIN 碼", action: .pinAgain)]
        for (stop, reached): (Flow.Stop, Int) in [
            (.card(.channel), 0), (.card(.firstGeneration), 0), (.card(.locked), 0), (.challengeNotToday, 0),
            (.certificate(problem: "not_citizen_primary", date: nil), 1), (.revocation(problem: "revoked", days: nil), 2), (.artifact, 2), (.cardSignature, 3),
        ] {
            let screen = screens.read(.over(stop, reached: reached))
            guard case .items(let items)? = screen.blocks.last else { return XCTFail("no list: \(screen.blocks)") }
            XCTAssertEqual(items.map(\.state), (0..<4).map { $0 < reached ? .done : $0 == reached ? .halted : .pending }, "\(stop)")
            XCTAssertEqual(items[reached].why, screens.message(stop, tap: 1), "\(stop)")
            XCTAssertEqual(screen.buttons, again, "\(stop)")
            // The document writes a code as `X`.
            document.check(screen, values: ["card_signature": "`X`"])
        }
    }

    // With another card than the one of the island proof kept (#1017) ------------------------

    /// 我換了新的自然人憑證 of the settings: what a new card means, and the way to its first island proof.
    func testANewCardFromTheSettings() {
        let screen = screens.newCard()
        let threads = ["platform": "Threads"]
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_new_card.title")),
            .text(copy("app_new_card.intro")),
            .points([copy("app_new_card.same_account", threads), copy("app_new_card.link", threads), copy("app_new_card.old_stays"), copy("app_new_card.renewed")], bold: ""),
        ])
        XCTAssertEqual(screen.buttons, [Button(label: copy("app_new_card.button"), action: .start(.newCard))])
        XCTAssertEqual(screen.cancel?.action, .restart)
        // None of the steps, which begin after it: the six of a first island proof.
        XCTAssertNil(placed(screen, route(.newCard, nil)).place)
        XCTAssertEqual(placed(card(.waiting), route(.newCard, nil)).place, Route.Place(step: 1, of: 6))
        document.check(screen)
    }

    /// An update signed by a card that never had an island proof: nothing was made public, and the two ways on.
    func testAnUpdateSignedByACardWithoutAnIslandProof() {
        let screen = screens.anotherCard()
        XCTAssertEqual(screen.blocks, [
            .title(copy("app_new_card.another_title")),
            .text(copy("app_new_card.another_none") + "\n" + copy("app_new_card.another_nothing")),
            .points([copy("app_new_card.another_new"), copy("app_new_card.another_wrong")], bold: ""),
        ])
        XCTAssertEqual(screen.buttons, [
            Button(label: copy("app_new_card.another_change"), action: .pinAgain),
            Button(label: copy("app_new_card.another_button"), action: .getWithThisCard),
        ])
        XCTAssertEqual(screen.cancel?.action, .restart)
        XCTAssertFalse(screen.takesPIN)
        XCTAssertNil(placed(screen, route(.update, nil)).place)
        // With this card, from the confirmation on: the fourth of six.
        XCTAssertEqual(placed(screens.confirm(newCard, declaration().0), route(.newCard, nil, .changed)).place, Route.Place(step: 4, of: 6))
        document.check(screen)
    }

    /// An update signed by another card that has had an island proof: its accounts, as any card's, and first of all that it is another
    /// card and nothing was made public; whatever it declares, the same account too.
    func testTheAccountsOfAnotherCardThanTheOneKeptSayThatFirst() {
        var another: Screens = screens
        another.byAnotherCard = true
        let said = Block.text(copy("app_new_card.another_accounts"))
        for (what, status) in [("the same account", card()), ("withdrawn before", newCard)] {
            let typed = ["threads": "alice"]
            let screen = another.accounts(status, typed: typed, errors: [:], message: nil)
            let without = screens.accounts(status, typed: typed, errors: [:], message: nil)
            guard case .title? = screen.blocks.first else { return XCTFail("\(what): \(screen.blocks)") }
            XCTAssertEqual(screen.blocks[1], said, what)
            XCTAssertFalse(without.blocks.contains(said), what)
            // Nothing else differs.
            var rest = screen
            rest.blocks.remove(at: 1)
            XCTAssertEqual(rest, without, what)
            document.check(screen)
        }
    }

    /// An expired certificate names the settings' row for a new card where they have it: with an island proof kept, and not in the
    /// card proof that came from there.
    func testAnExpiredCertificateNamesTheSettingsWhereTheyHaveTheRow() throws {
        let expired = Flow.Stop.certificate(problem: "expired", date: "261101000000")
        let says = copy("stops.expired", ["expiry_date": "2026-11-01"])
        XCTAssertEqual(screens.message(expired, tap: 1), [says])
        var kept: Screens = screens
        kept.newCardInSettings = true
        XCTAssertEqual(kept.message(expired, tap: 1), [says, copy("app_new_card.expired")])
        // A PIN typed again would not help: another card, or the home screen, where the settings are. Whether or not they have the row.
        for (screens, why) in [(screens!, [says]), (kept, [says, copy("app_new_card.expired")])] {
            for tap in [Screens.TapList.signs, .all, .publishes] {
                let screen = screens.read(.over(expired, reached: 1), list: tap)
                XCTAssertEqual(try list(of: screen)[1].why, why)
                XCTAssertEqual(screen.buttons, [Button(label: copy("app_sign.change_card"), action: .pinAgain)])
                XCTAssertEqual(screen.cancel, Button(label: copy("common.cancel"), action: .restart))
                document.check(screen)
            }
        }
        // At the first step of a first island proof, which has no PIN, it is the tap again as of any card that does not pass.
        XCTAssertEqual(try list(of: kept.card(.halted(expired, reached: 1), demoPlaying: false, demoPlayed: false))[1].why, [says, copy("app_new_card.expired")])
        // No other certificate's stop.
        XCTAssertEqual(kept.message(.certificate(problem: "not_citizen_primary", date: nil), tap: 1), screens.message(.certificate(problem: "not_citizen_primary", date: nil), tap: 1))
        XCTAssertFalse(kept.read(.over(.revocation(problem: "revoked", days: nil), reached: 2)).texts.contains(copy("app_new_card.expired")))
    }

    /// The stops only the app has, with the card: each sentence is card-proof.md's.
    func testTheCardsOwnStopsAreInTheDocument() {
        for (stop, key) in [(Flow.Stop.card(.channel), "app_stops.channel"), (.card(.firstGeneration), "app_stops.first_generation"), (.card(.locked), "stops.card_locked")] {
            XCTAssertEqual(screens.message(stop, tap: 1), [copy(key)])
        }
        document.check(screens.pin(state: .waiting([copy("app_pin.pin_format")])))
    }

    /// No screen links out (docs/design/principles.md, principle 1), but
    /// for step 1's two ways to a card and step 5's privacy statement: what
    /// a button opens is the card's page, the account's, the share sheet.
    func testNoScreenOpensAHelpPage() {
        for (name, screen) in firstDeclaration() + laterCardProofs() {
            XCTAssertFalse(screen.texts.contains("了解更多"), name)
        }
    }

    /// The home screen's button shows without scrolling, on the smallest
    /// phone too: only the headline and a sentence are above it (app.md,
    /// 主畫面).
    func testTheIntroductionsButtonIsOnTheFirstScreen() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        // The room under the header: an iPhone SE (1st gen.), 320 by 568, and an iPhone 17, 402 by 874, less the
        // status bar, the header and the test site's band.
        for (width, viewport) in [(CGFloat(320), CGFloat(440)), (402, 740)] {
            var button = CGRect.zero
            let view = ScreenView(
                screen: screens.home(nil, Self.homeState()), copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in },
                unscrolled: true, mainButtonFrame: { button = $0 })
            _ = await Self.draw(view, width: width, height: viewport)
            XCTAssertGreaterThan(button.height, 0, "\(width)")
            XCTAssertLessThanOrEqual(button.maxY, viewport, "\(width): the button below the first screen")
        }
    }

    /// The settings' rows of the island proof kept: shown while one is
    /// kept; 改成別的帳號 and 停用島民證明 start a card proof, the settings closed;
    /// forgetting deletes it and the rows go.
    func testTheSettingsChangeOrForgetTheProofKept() throws {
        let store = MemoryKeptProofStore(try Self.keptAlice())
        let kept = KeptProofs(store: store, backend: nil)
        let reminders = Reminders(store: MemoryReminderStore(), notifier: FakeNotifier())
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: reminders, appCopy: appCopy, serviceName: copy("common.service_name"),
            site: URL(string: "https://iamreal.tw")!, version: "dev", open: { _ in }, kept: kept))
        var started: [Intent] = []
        pages.startCardProof = { started.append($0) }
        pages.openSettings()
        XCTAssertEqual(pages.settings.proof?.withdraw, "停用 @alice 的島民證明")
        XCTAssertEqual(pages.settings.proof?.newCard, appCopy("settings.new_card"))
        pages.changeKeptProof(.switchAccount)
        XCTAssertEqual(pages.pages, [])
        pages.openSettings()
        pages.changeKeptProof(.withdraw)
        XCTAssertEqual(started, [.switchAccount, .withdraw])
        // 我換了新的自然人憑證: what that means first, over nothing of the settings; no card proof yet.
        var shown = 0
        pages.showNewCard = { shown += 1 }
        pages.openSettings()
        pages.newCard()
        XCTAssertEqual(pages.pages, [])
        XCTAssertEqual(shown, 1)
        XCTAssertEqual(started.count, 2)
        pages.openSettings()
        pages.forgetKeptProof()
        XCTAssertNil(store.proof)
        XCTAssertNil(pages.settings.proof)
        pages.changeKeptProof(.switchAccount)
        pages.newCard()
        XCTAssertEqual(started.count, 2, "nothing kept: nothing to change")
        XCTAssertEqual(shown, 1, "nor an old card")
    }

    /// #1299: forgetting that could not delete the file says so under its row, which stays to forget it again.
    func testForgettingFromTheSettingsThatFailsSaysSoAndStaysToTryAgain() throws {
        let store = FailingKeptProofStore(try Self.keptAlice())
        store.deletesFail = true
        let kept = KeptProofs(store: store, backend: nil)
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier()), appCopy: appCopy, serviceName: copy("common.service_name"),
            site: URL(string: "https://iamreal.tw")!, version: "dev", open: { _ in }, kept: kept))
        pages.openSettings()
        XCTAssertNil(pages.settings.proof?.forgetFailed)
        XCTAssertFalse(pages.forgetKeptProof())
        XCTAssertEqual(pages.settings.proof?.forgetFailed, appCopy("settings.forget_failed"))
        XCTAssertNotNil(store.proof)
        // Opened again: asked anew.
        pages.openSettings()
        XCTAssertNil(pages.settings.proof?.forgetFailed)
        XCTAssertFalse(pages.forgetKeptProof())
        store.deletesFail = false
        XCTAssertTrue(pages.forgetKeptProof())
        XCTAssertNil(pages.settings.proof)
        XCTAssertNil(store.proof)
    }

    // As drawn ---------------------------------------------------------------------------

    /// How tall `screen` is, all of it, on a phone `width` wide.
    @available(iOS 16.4, *)
    private func height(_ screen: Screen, width: CGFloat) -> CGFloat {
        let host = UIHostingController(rootView: ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true))
        host.safeAreaRegions = []
        return host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
    }

    /// The signing of an update is on the first screen of an iPhone 17 (402 by 874) down to 取消, and of another face too: under
    /// the status bar, and under 取消 there is only the room every screen ends with. An update is also clear of the home indicator.
    func testAnUpdateFitsOnOneScreen() throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("screens are measured on iOS 16.4 or later") }
        let (statusBar, homeIndicator, roomUnder): (CGFloat, CGFloat, CGFloat) = (62, 34, 48)
        let update = statusBar + height(placed(screens.pin(state: .waiting([]), signs: published, first: true), route(.update, nil)), width: 402) - roomUnder
        XCTAssertGreaterThan(update, 400, "measured at all")
        XCTAssertLessThanOrEqual(update, 874 - homeIndicator)
        let face = statusBar + height(try anotherFace(), width: 402) - roomUnder
        XCTAssertGreaterThan(face, update, "the face's picture is on it")
        XCTAssertLessThanOrEqual(face, 874)
    }

    /// Every screen with a frame: an account as long as Threads has them stays on one line, in smaller letters, so that the screen is
    /// no taller than with a short one. Pictures of both on the smallest phone, for a person to look at.
    func testALongAccountStaysOnOneLineInItsFrame() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let name = "wonderful.morning_in_taiwan.wm"
        XCTAssertEqual(name.count, 30)
        func framed(_ account: String) -> [(String, Screen)] {
            let handle = "@" + account
            return [
                ("sign", placed(screens.pin(state: .waiting([]), signs: .declares(handle)), route(.get, nil))),
                ("sign-update", placed(screens.pin(state: .waiting([]), signs: .publishes(handle, date: "2026-11-16", shortID: "7K2Q9FM4XD"), first: true), route(.update, nil))),
                ("sign-withdraw", placed(screens.pin(state: .waiting([]), signs: .withdraws(handle), first: true), route(.withdraw, nil))),
                ("confirm", placed(screens.confirm(newCard, consequence("first", account)), route(.get, nil, .changed))),
                // These two say the account in their points and on their button too, which may take more lines there: only drawn.
                ("confirm-withdraw", placed(screens.confirm(card(), consequence("withdraw", account)), route(.withdraw, nil, .withdrawn))),
                ("confirm-switch", placed(screens.confirm(card(), consequence("switch", account, switchesLeft: 3)), route(.switchAccount, nil, .changed))),
            ]
        }
        for width in [CGFloat(375), 390, 402] {
            for ((what, short), (_, long)) in zip(framed("carol.tw"), framed(name)).prefix(4) {
                let (short, long) = (height(short, width: width), height(long, width: width))
                XCTAssertLessThanOrEqual(long, short, "\(what), \(width)")
                // Smaller letters only: nothing of the screen is missing.
                XCTAssertGreaterThan(long, short * 0.9, "\(what), \(width)")
            }
        }
        for (account, suffix) in [("carol.tw", ""), (name, "-long")] {
            for (what, screen) in framed(account) {
                let drawn = await Self.draw(ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true), width: 375, height: nil, settle: 150_000_000)
                try Self.save(try XCTUnwrap(drawn), as: "framed/\(what)\(suffix)")
            }
        }
    }

    /// The card of the home screen is as wide as its buttons, whatever room the server's image has around it (#1015): on an ordinary
    /// day and right after a card proof.
    func testTheKeptCardIsAsWideAsTheButtons() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        var kept = try Self.keptAlice()
        kept.cardImage = Self.onlyCard
        var finished = Self.homeState(today: Day(2026, 11, 6))
        finished.finished = Screens.JustFinished(did: .updated, on: Day(2026, 11, 6))
        for (width, buttons) in [(CGFloat(402), CGFloat(362)), (375, 335)] {
            for (what, state) in [("an ordinary day", Self.homeState(today: Day(2026, 11, 18))), ("just finished", finished)] {
                let view = ScreenView(screen: screens.home(kept, state), copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true)
                let drawn = await Self.draw(view, width: width, height: nil, settle: 300_000_000)
                XCTAssertEqual(Self.cardWidth(in: try XCTUnwrap(drawn)), buttons, accuracy: 2, "\(what), \(width)")
            }
        }
    }

    /// The server's image of a card in one colour no screen has, the room around it left white.
    static var onlyCard: Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: InterimCard.Place.image, format: format).pngData { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: InterimCard.Place.image))
            UIColor.green.setFill()
            context.fill(InterimCard.Place.recent.card)
        }
    }

    /// How wide `onlyCard`'s card is in a picture of one pixel a point: the longest line of its colour.
    static func cardWidth(in picture: UIImage) -> CGFloat {
        guard let image = picture.cgImage else { return 0 }
        let (width, height) = (image.width, image.height)
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        guard let context = CGContext(
            data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return 0 }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        var longest = 0
        for y in 0..<height {
            var line = 0
            for x in 0..<width {
                let at = (y * width + x) * 4
                line = pixels[at] < 80 && pixels[at + 1] > 200 && pixels[at + 2] < 80 ? line + 1 : 0
                longest = max(longest, line)
            }
        }
        return CGFloat(longest)
    }

    static func finishedHome(_ screens: Screens) throws -> Screen {
        var finished = Self.homeState(today: Day(2026, 11, 6), reminder: HomeReminder(ask: true))
        finished.finished = Screens.JustFinished(did: .got, on: Day(2026, 11, 6))
        return screens.home(try keptAlice(), finished)
    }

    func testTheScreensAsTheAppDrawsThem() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let submitting = placed(screens.progress(reached: 1, stop: nil, proofTime: proofTimeAtFiveSeconds), route(.get, nil, .changed))
        for (name, screen) in firstDeclaration() + laterCardProofs() + [
            ("card-proof-app-face-3-sign-phone", try anotherFace()),
            ("card-proof-app-5-submit-phone", submitting),
        ] {
            let view = ScreenView(screen: screen, copy: copy, pinText: .constant(screen.takesPIN ? "123456" : ""), perform: { _ in }, type: { _, _ in }, unscrolled: true)
            let drawn = await Self.draw(view, height: nil)
            let image = try XCTUnwrap(drawn)
            XCTAssertEqual(image.size.width, 390)
            try Self.save(image, as: name)
        }
        // The reminder's: step 1 from the notification, the schedule
        // screen with the reminder off and on; and the settings.
        var storeScreens: Screens = screens
        storeScreens.storePage = true
        let reminderScreens: [(String, Screen)] = [
            ("app-reminder-4-from-notification-phone", screens.home(nil, Self.homeState(notice: ReminderScreens(appCopy: appCopy).fromNotification(snoozed: nil)))),
            // The lowest version, as the production app shows it: with the button to its page in the
            // store (AppEnvironment.storePage), which the development build does not have. And a phone without NFC.
            ("app-update-soon-phone", storeScreens.home(nil, Self.homeState(updateFrom: "2027-03-01"))),
            // The home screen with an island proof kept, 12 days after its card proof and 100 (app.md, 主畫面).
            ("app-home-phone", screens.home(try Self.keptAlice(), Self.homeState(today: Day(2026, 11, 18), reminder: HomeReminder(on: true, day: Day(2027, 2, 8))))),
            // The first time back from a card proof: the reminder asked about, in the place of its row.
            ("app-home-ask-phone", screens.home(try Self.keptAlice(), Self.homeState(today: Day(2026, 11, 6), reminder: HomeReminder(ask: true)))),
            // Right after a card proof, once the card is put down.
            ("app-home-finished-phone", try Self.finishedHome(screens)),
            ("app-home-stale-phone", screens.home(try Self.keptAlice(), Self.homeState(today: Day(2027, 2, 14)))),
            ("app-update-required-phone", storeScreens.tooOld(from: "2027-03-01")),
            ("app-no-nfc-phone", screens.noNFC()),
        ]
        for (name, screen) in reminderScreens {
            let drawn = await Self.draw(ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true), height: nil)
            try Self.save(try XCTUnwrap(drawn), as: name)
        }
        // An island proof kept: the settings have its rows.
        let (reminders, pages) = reminderPages(kept: KeptProofs(store: MemoryKeptProofStore(try Self.keptAlice()), backend: nil))
        pages.openSchedule()
        let schedule = await Self.draw(ScheduleView(pages: pages, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(schedule), as: "app-reminder-2-schedule-phone")
        await reminders.turnOn(interval: .weeks12, time: .evening)
        pages.openSchedule()
        let scheduleOn = await Self.draw(ScheduleView(pages: pages, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(scheduleOn), as: "app-reminder-2-schedule-on-phone")
        let settings = await Self.draw(SettingsView(pages: pages, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(settings), as: "app-settings-phone")
        // The feedback (app.md, "意見回饋"): from the settings, and from a card proof that stopped with a request ID,
        // with a screenshot chosen.
        let device = FeedbackDevice(appVersion: "2026.11.21", appBuild: "1000042", osVersion: "18.1", model: "iPhone15,2")
        let blank = FeedbackForm(FeedbackForm.Dependencies(appCopy: appCopy, device: device, backend: NoFeedbackBackend()))
        let drawnBlank = await Self.draw(FeedbackView(pages: pages, form: blank, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(drawnBlank), as: "app-feedback-phone")
        let reported = FeedbackForm(FeedbackForm.Dependencies(appCopy: appCopy, device: device, backend: NoFeedbackBackend()), requestID: "3f9c2a7e5b1d4c80")
        await reported.take([FeedbackTests.picture(width: 1170, height: 2532)])
        let drawnReported = await Self.draw(FeedbackView(pages: pages, form: reported, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(drawnReported), as: "app-feedback-from-error-phone")
        // Three chosen (feedback.md, "選好的截圖"): a wide one and a tall one whole in their squares, and one still
        // being made, saying 處理中. Only in the output: design/screens/ has no picture of it.
        let gate = Gate()
        let three = FeedbackForm(FeedbackForm.Dependencies(appCopy: appCopy, device: device, backend: NoFeedbackBackend(), makeAnew: { data in
            if FeedbackTests.size(of: data)?.width == 999 { await gate.wait() }
            return Screenshot.makeAnew(data)
        }))
        three.text = "第 3 步一直轉圈。"
        let taking = Task { await three.take([FeedbackTests.picture(width: 2532, height: 1170), FeedbackTests.picture(width: 1170, height: 2532), FeedbackTests.picture(width: 999, height: 999)]) }
        while three.shots.map(\.isMade) != [true, true, false] { await Task.yield() }
        let drawnThree = await Self.draw(FeedbackView(pages: pages, form: three, unscrolled: true), height: nil)
        try Self.save(try XCTUnwrap(drawnThree), as: "app-feedback-screenshots-phone")
        await gate.open()
        await taking.value

        let splashView = SplashView(appCopy: Copy(json: try Repository.data("design/copy/app.json")))
        let drawnSplash = await Self.draw(splashView, height: 844)
        let splash = try XCTUnwrap(drawnSplash)
        try Self.save(splash, as: "app-splash-phone")
    }

    func testTheInterruptedProofNoticeSitsAboveBothHomeScreens() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        var state = Self.homeState()
        state.interruptedProof = true
        let title = appCopy("interrupted_proof.title")
        let body = appCopy("interrupted_proof.body")
        let close = appCopy("interrupted_proof.close")
        let examples: [(String, KeptProof?)] = [
            ("app-home-proof-interrupted-phone", nil),
            ("app-home-kept-proof-interrupted-phone", try Self.keptAlice()),
        ]
        for (name, kept) in examples {
            let screen = screens.home(kept, state)
            XCTAssertEqual(Array(screen.texts.prefix(3)), [title, body, close])
            XCTAssertEqual(screen.warnings.first?.button?.action, .dismissInterruptedProof)
            for sentence in [title, body, close] { XCTAssertTrue(document.contains(sentence)) }
            let view = ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true)
            let drawn = await Self.draw(view, height: nil)
            try Self.save(try XCTUnwrap(drawn), as: name)
        }
    }

    /// The demonstration of hanging the link at moments of its timeline, drawn as the
    /// app draws it, 350 points wide (a phone's screen less the margins),
    /// to web/test-output/app/screens-ios/demo/: its first frame, what each of its five
    /// screens looks like, with the longest account there is. Every
    /// fifteenth of a second when IAMREAL_DEMO_FRAMES is set, for a film of it.
    func testTheDemonstrationAsTheAppDrawsIt() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let timeline = try XCTUnwrap(HangTimeline.bundled)
        let (_, done) = declaration()
        let demo = try XCTUnwrap(screens.hangDemo(done, playing: false))
        var long = demo
        long.account = "@" + String(repeating: "abcdefghij", count: 3)
        var moments: [(String, HangDemo, Double)] = [
            ("own", demo, 0), ("copy", demo, 1.7), ("profile", demo, 5.1), ("edit", demo, 7.3), ("links", demo, 9.5), ("paste", demo, 12.7),
            ("pasted", demo, 14.4), ("listed", demo, 16.7), ("result", demo, timeline.duration),
            ("long-own", long, 0), ("long-profile", long, 4.0), ("long-result", long, timeline.duration),
        ]
        if ProcessInfo.processInfo.environment["IAMREAL_DEMO_FRAMES"] == "hang" {
            moments = stride(from: 0, through: timeline.duration, by: 1.0 / 15).enumerated().map { (String(format: "frame-%04d", $0.offset), demo, $0.element) }
        }
        for (name, demo, seconds) in moments {
            let view = HangDemoView(demo: demo, timeline: timeline, perform: { _ in }, step: .constant(0), moment: seconds).frame(width: 350)
            let drawn = await Self.draw(view, width: 350, height: nil, settle: 150_000_000)
            let image = try XCTUnwrap(drawn)
            // The picture is 4 wide to 5 high.
            XCTAssertEqual(image.size.height / image.size.width, 1.25, accuracy: 0.01, name)
            try Self.save(image, as: "demo/\(name)")
        }
    }

    /// The demonstration of where the card goes at moments of its timeline, drawn as the
    /// app draws it, 350 points wide, to
    /// web/test-output/app/screens-ios/demo/: the phone alone, the card
    /// coming in, in place behind the top of the phone, the ring, leaving,
    /// and at rest after three rounds. Every fifteenth of a second when
    /// IAMREAL_DEMO_FRAMES is "sense", for a film of it.
    func testTheDemonstrationOfWhereTheCardGoesAsTheAppDrawsIt() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let timeline = try XCTUnwrap(SenseTimeline.bundled)
        let length = try TeachingAnimation.senseLength(timeline, variant: SenseDemoView.variant)
        let demo = SenseDemo(description: copy("app_demo.sense_iphone"), control: Button(label: copy("app_demo.replay"), action: .playDemo), playing: false, played: false)
        var moments: [(String, Double)] = [("sense-start", 0), ("sense-entering", 0.75), ("sense-in-place", 1.6), ("sense-ring", 2.0), ("sense-leaving", 3.25), ("sense-rest", length)]
        if ProcessInfo.processInfo.environment["IAMREAL_DEMO_FRAMES"] == "sense" {
            moments = stride(from: 0, through: length + 1, by: 1.0 / 15).enumerated().map { (String(format: "sense-frame-%04d", $0.offset), $0.element) }
        }
        for (name, seconds) in moments {
            let view = SenseDemoView(demo: demo, timeline: timeline, perform: { _ in }, moment: seconds).frame(width: 350)
            let drawn = await Self.draw(view, width: 350, height: nil, settle: 150_000_000)
            let image = try XCTUnwrap(drawn)
            XCTAssertEqual(image.size.width / image.size.height, 1.5, accuracy: 0.01, name)
            try Self.save(image, as: "demo/\(name)")
        }
    }

    // ---------------------------------------------------------------------------

    /// `view` 390 points wide, as tall as it is (or `height`), one pixel a
    /// point, once what moves on it has come to rest. `look`: at what is drawn, before it is gone.
    @available(iOS 16.4, *)
    static func draw<V: View>(_ view: V, width: CGFloat = 390, height: CGFloat?, settle: UInt64 = 1_500_000_000, textSize: UIContentSizeCategory? = nil, look: (UIWindow) -> Void = { _ in }) async -> UIImage? {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return nil }
        let host = UIHostingController(rootView: view)
        if #available(iOS 17.0, *), let textSize { host.traitOverrides.preferredContentSizeCategory = textSize }
        host.safeAreaRegions = []
        let size = CGSize(width: width, height: height ?? host.sizeThatFits(in: CGSize(width: width, height: CGFloat.greatestFiniteMagnitude)).height.rounded(.up))
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(origin: .zero, size: size)
        window.rootViewController = host
        window.isHidden = false
        host.view.frame = window.bounds
        host.view.layoutIfNeeded()
        try? await Task.sleep(nanoseconds: settle)
        look(window)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        window.isHidden = true
        return image
    }

    func testTheReminderShowsTheWholeDateAtAccessibilityLarge() async throws {
        guard #available(iOS 17.0, *) else { throw XCTSkip("requires hosted Dynamic Type overrides") }
        let reminder = HomeReminder(on: true, day: Day(2027, 2, 8))
        let screen = screens.home(try Self.keptAlice(), Self.homeState(today: Day(2026, 11, 18), reminder: reminder))
        let view = ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in })
        let drawn = await Self.draw(view, height: 763, settle: 300_000_000, textSize: .accessibilityLarge) { window in
            if let page = Self.scrollView(in: window, where: { $0.contentSize.height > $0.bounds.height }) {
                page.contentOffset.y = page.contentSize.height - page.bounds.height
                window.layoutIfNeeded()
            }
        }
        let snapshot = try XCTUnwrap(drawn)
        try Self.save(snapshot, as: "app-home-reminder-accessibility-phone")
        let image = try XCTUnwrap(snapshot.cgImage)
        let request = VNRecognizeTextRequest()
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        let rendered = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        XCTAssertTrue(rendered.contains { $0.contains("2027-02-08") }, "\(rendered)")
    }

    static func scrollView(in view: UIView, where matches: (UIScrollView) -> Bool) -> UIScrollView? {
        if let scroll = view as? UIScrollView, matches(scroll) { return scroll }
        for child in view.subviews {
            if let scroll = scrollView(in: child, where: matches) { return scroll }
        }
        return nil
    }

    func testTheWrappedIntroductionQuestionsStartBothLinesAtTheLeft() async throws {
        guard #available(iOS 17.0, *) else { throw XCTSkip("requires hosted Dynamic Type overrides") }
        let intro = screens.home(nil, Self.homeState())
        let width: CGFloat = 220
        for block in intro.under {
            guard case .question(let question, _) = block else { continue }
            let screen = Screen(step: .home, blocks: [], under: [block])
            let view = ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true)
            let drawn = await Self.draw(view, width: width, height: 290, settle: 300_000_000, textSize: .accessibilityLarge)
            let image = try XCTUnwrap(drawn?.cgImage)
            let request = VNRecognizeTextRequest()
            request.recognitionLanguages = ["zh-Hant"]
            try VNImageRequestHandler(cgImage: image).perform([request])
            // The isolated question is below the header, with its chevron at the right edge.
            let lines = (request.results ?? []).filter { line in
                line.boundingBox.midY < 0.62 && line.boundingBox.minX < 0.75
            }
            XCTAssertGreaterThanOrEqual(lines.count, 2, question)
            for line in lines {
                XCTAssertEqual(line.boundingBox.minX * width, 20, accuracy: 4, "\(line.topCandidates(1).first?.string ?? "")")
            }
        }
    }

    static func save(_ image: UIImage, as name: String) throws {
        let directory = Repository.root.appendingPathComponent("web/test-output/app/screens-ios")
        let file = directory.appendingPathComponent("\(name).png")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(image.pngData()).write(to: file)
    }
}
