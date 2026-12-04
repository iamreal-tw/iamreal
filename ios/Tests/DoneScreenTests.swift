import XCTest
@testable import IamrealApp

/// The server's answer to a submission: how the app holds it
/// (CardProofFlow.Answer, read by the core, against
/// spec/vectors/records-response.json) and what the screens after it say
/// (design/copy/card-proof.md, 6. 掛上去 and 少見的情況): what was recorded
/// where it is not what the confirmation said, hanging the link, every
/// account withdrawn. 選一張卡面 is FacesTests'. The sentences expected here
/// are looked up in design/copy/card-proof.json by their keys.
final class DoneScreenTests: XCTestCase {
    typealias Flow = CardProofFlow

    private var copy: Copy!
    private var screens: Screens!

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
        screens = Screens(copy: copy, appCopy: Copy(json: try Repository.data("design/copy/app.json")), host: "iamreal.tw")
    }

    // The answer, read by the core -----------------------------------------------------------

    func testTheAnswerIsWhatTheVectorsSayCaseByCase() throws {
        let cases = try XCTUnwrap(try Repository.vectors("records-response.json")["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 129)
        for item in cases {
            let name = try XCTUnwrap(item["name"] as? String)
            let body = Data(try XCTUnwrap(item["body"] as? String).utf8)
            let rows = try JSONSerialization.data(withJSONObject: try XCTUnwrap(item["rows"]))
            let result = try XCTUnwrap(item["result"] as? [String: Any])
            let kinds = (result["kinds"] as? [[String: Any]])?.map {
                Flow.Recorded(
                    platform: $0["platform"] as? String ?? "", kind: $0["kind"] as? String ?? "",
                    username: $0["username"] as? String ?? "", accountCards: $0["account_cards"] as? Int)
            }
            let expected = Flow.Answer(
                seq: result["seq"] as? Int, recordHash: result["record_hash"] as? String, ordinal: result["ordinal"] as? Int,
                cardImageVersion: result["card_image_version"] as? String, facePermit: result["face_permit"] as? String,
                facePermitExpires: result["face_permit_expires"] as? Int,
                kinds: kinds, mismatches: try XCTUnwrap(result["mismatches"] as? [String]))
            XCTAssertEqual(Flow.Answer.read(body, rows: rows), expected, name)
        }
    }

    func testRowsTheCoreDoesNotTakeAreAnAnswerWithNothingToldNotAFailure() throws {
        let body = Data(#"{"seq":138,"record_hash":"\#(String(repeating: "3f", count: 32))","kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":1}]}"#.utf8)
        XCTAssertNotEqual(Flow.Answer.read(body, rows: Data(#"[{"platform":"threads","kind":"first","username":"alice"}]"#.utf8)), .nothing)
        XCTAssertEqual(Flow.Answer.read(body, rows: Data("not rows".utf8)), .nothing)
    }

    // The steps after the record was sent ------------------------------------------------------

    /// By its state when step 5 asked (#1002).
    func testTheCardHadAnAccountBefore() {
        for (row, had) in [
            (row("threads", "refresh", "alice", current: "alice"), true),
            (row("threads", "switch", "carol.tw", current: "alice", previous: "alice"), true),
            // After 停用: the same account again, and another.
            (row("threads", "refresh", "alice"), false),
            (row("threads", "switch", "carol.tw", previous: "alice"), false),
            (row("threads", "first", "alice"), false),
        ] {
            XCTAssertEqual(Screens.hadAccount(done([row], [recorded("threads", row.kind, row.username, 1)])), had, row.kind)
            XCTAssertEqual(Screens.hadAccount(done([row], nil)), had, "\(row.kind), not said")
        }
    }

    private func row(_ platform: String, _ kind: String, _ username: String, current: String? = nil, previous: String? = nil, known: Bool = true) -> Flow.ConsequenceRow {
        Flow.ConsequenceRow(platform: platform, known: known, kind: kind, username: username, current: current, previous: previous, switchesLeft: nil)
    }

    private func done(_ expected: [Flow.ConsequenceRow], _ kinds: [Flow.Recorded]?, mismatches: [String] = [], seq: Int? = 138, ordinal: Int? = 128, version: String? = "5e3d92c8bbb9") -> Flow.Done {
        Flow.Done(
            date: "2026-11-16", shortID: "7K2Q9FM4XD",
            accounts: expected.filter { $0.kind != "withdraw" }.map { Flow.Account(platform: $0.platform, username: $0.username) },
            expected: expected,
            answer: Flow.Answer(seq: seq, recordHash: seq == nil ? nil : String(repeating: "3f", count: 32), ordinal: seq == nil ? nil : ordinal, cardImageVersion: seq == nil ? nil : version, kinds: kinds, mismatches: mismatches))
    }

    private func recorded(_ platform: String, _ kind: String, _ username: String, _ cards: Int? = 1) -> Flow.Recorded {
        Flow.Recorded(platform: platform, kind: kind, username: username, accountCards: cards)
    }

    /// What the home screen says right after it (#1003).
    func testWhatTheHomeScreenSaysRightAfterACardProof() {
        func said(_ kind: String, _ username: String, current: String?, previous: String?, read: Bool = true) -> Screens.Finished? {
            Screens.finished(done([row("threads", kind, username, current: current, previous: previous)], read ? [recorded("threads", kind, username)] : nil))
        }
        XCTAssertEqual(said("first", "alice", current: nil, previous: nil), .got)
        // Got again after a withdrawal, with the account it had and with another: the card has no account when it begins.
        XCTAssertEqual(said("refresh", "alice", current: nil, previous: "alice"), .got)
        XCTAssertEqual(said("switch", "bob", current: nil, previous: "alice"), .got)
        XCTAssertEqual(said("refresh", "alice", current: "alice", previous: "alice"), .updated)
        XCTAssertEqual(said("switch", "bob", current: "alice", previous: "alice"), .switched)
        // The answer's kinds cannot be read: as step 5 said.
        XCTAssertEqual(said("refresh", "alice", current: "alice", previous: "alice", read: false), .updated)
        XCTAssertNil(said("withdraw", "alice", current: "alice", previous: "alice"))
    }

    /// The blocks after "公開的是這一筆紀錄", as their texts.
    private func record(of screen: Screen) throws -> [[String]] {
        let from = try XCTUnwrap(screen.blocks.firstIndex(of: .heading(copy("done.recorded"))))
        return screen.blocks[(from + 1)...].map(\.texts)
    }

    private func title(of screen: Screen) -> String? {
        for case .title(let title) in screen.blocks { return title }
        return nil
    }

    /// The buttons and links among the blocks, with whether each is the main button.
    private func inline(_ screen: Screen) -> [(action: Action, main: Bool)] {
        screen.blocks.flatMap { block -> [(action: Action, main: Bool)] in
            switch block {
            case .button(let button, let main): return [(button.action, main)]
            case .buttons(let buttons): return buttons.map { ($0.action, $0.main) }
            case .linked(_, let link, _, _): return [(link.action, false)]
            case .action(let link): return [(link.action, false)]
            default: return []
            }
        }
    }

    private let first = "first"
    private var again: Flow.Done { done([row("threads", "refresh", "alice", current: "alice")], [recorded("threads", "refresh", "alice")]) }

    // Hanging the link -----------------------------------------------------------------

    /// 放到 Threads 個人檔案 for a card's first record, word for word as
    /// design/copy/card-proof.md writes it for the app.
    func testHangingTheLinkOfAFirstDeclaration() throws {
        let screen = screens.hang(done([row("threads", "first", "alice")], [recorded("threads", "first", "alice")]), single: "Threads", copied: false)
        XCTAssertEqual(screen.step, .hang)
        XCTAssertEqual(screen.texts, [
            "放到 Threads 個人檔案",
            "把連結貼到個人檔案，大家就看得到。",
            "iamreal.tw/p/7K2Q9FM4XD",
            "複製連結", "打開 Threads",
            // The demonstration: what VoiceOver reads in its place, and its one button.
            "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。",
            "播放教學",
            // The line under it, one for each part of it; the screen shows the one it is at.
            "按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了",
            "完成",
        ])
        // The link, the two buttons in one row, as the demonstration's first frame draws them, then the demonstration and its line.
        let link = try XCTUnwrap(screen.blocks.firstIndex(of: .link("iamreal.tw/p/7K2Q9FM4XD")))
        XCTAssertEqual(screen.blocks[link + 1], .buttons([
            Button(label: "複製連結", action: .copyLink, main: true),
            Button(label: "打開 Threads", action: .openProfile("threads"), spoken: "打開 @alice 的 Threads 個人檔案"),
        ]))
        guard case .demo = screen.blocks[link + 2], case .demoLine = screen.blocks[link + 3] else { return XCTFail("the demonstration, then its line: \(screen.blocks)") }
        // No link to the card's page. Copying the link is the screen's one main button.
        XCTAssertFalse(inline(screen).contains { $0.action == .openProof })
        XCTAssertEqual(inline(screen).filter(\.main).map(\.action), [.copyLink])
        // 完成, to the home screen, whenever it is pressed: not the main button. No way back: the record was sent.
        XCTAssertFalse(screen.mainButton)
        XCTAssertEqual(screen.buttons, [Button(label: "完成", action: .restart)])
        XCTAssertNil(screen.cancel)
        XCTAssertNil(screen.settings)
        // As step 5 said: the record is not shown again.
        XCTAssertNil(screen.blocks.firstIndex(of: .heading(copy("done.recorded"))))
        try CopyDocument.load().check(screen)
    }

    // Its demonstration -----------------------------------------------------------------

    private func demo(of screen: Screen) -> HangDemo? {
        for case .demo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// Its one button says what it does: it plays it, stops it while it plays, and then plays it again.
    func testTheDemonstrationsButtonSaysWhatItDoes() throws {
        let still = try XCTUnwrap(demo(of: screens.hang(again, single: "Threads", copied: false)))
        XCTAssertEqual(still.control, Button(label: "播放教學", action: .playDemo))
        XCTAssertFalse(still.playing)
        XCTAssertFalse(still.played, "its first frame, before it ever played")
        let playing = try XCTUnwrap(demo(of: screens.hang(again, single: "Threads", copied: false, demoPlaying: true)))
        XCTAssertEqual(playing.control, Button(label: "停止播放", action: .stopDemo))
        XCTAssertTrue(playing.playing)
        XCTAssertTrue(playing.played)
        // Stopped or at its end: its last frame.
        let stopped = try XCTUnwrap(demo(of: screens.hang(again, single: "Threads", copied: false, demoPlayed: true)))
        XCTAssertEqual(stopped.control, Button(label: "再看一次", action: .playDemo))
        XCTAssertTrue(stopped.played)
        try CopyDocument.load().check(screens.hang(again, single: "Threads", copied: false, demoPlaying: true))
    }

    /// The account and the address on the five screens are the card's own; every other word on them is
    /// one of card-proof.md's list for the demonstration, and the first screen is this step's own.
    func testTheDemonstrationShowsTheCardsOwnAccountAndAddress() throws {
        let finished = done([row("threads", "switch", "carol.tw", current: "alice", previous: "alice")], [recorded("threads", "switch", "carol.tw")])
        let demo = try XCTUnwrap(demo(of: screens.hang(finished, single: "Threads", copied: false)))
        XCTAssertEqual(demo.account, "@carol.tw")
        XCTAssertEqual(demo.link, "iamreal.tw/p/7K2Q9FM4XD")
        XCTAssertEqual(demo.address, "https://iamreal.tw/p/7K2Q9FM4XD")
        XCTAssertEqual(demo.words.all, [
            "放到 Threads 個人檔案", "複製連結", "已複製", "打開 Threads",
            "編輯個人檔案", "訪客找的就是這一行",
            "名稱", "用戶名稱", "個人簡介", "興趣", "連結", "精選",
            "新增連結", "完成", "網址", "貼上", "標題（選填）",
        ])
        let document = try CopyDocument.load()
        for sentence in demo.words.all { XCTAssertTrue(document.contains(sentence), "not in design/copy/card-proof.md: \(sentence)") }
        // More than one platform: still the account on Threads. A card without one has no demonstration.
        let two = [row("test-example", "refresh", "a-b", current: "a-b", known: false), row("threads", "refresh", "alice", current: "alice")]
        XCTAssertEqual(self.demo(of: screens.hang(done(two, [recorded("test-example", "refresh", "a-b"), recorded("threads", "refresh", "alice")]), single: nil, copied: false))?.account, "@alice")
        let none = [row("test-example", "refresh", "a-b", current: "a-b", known: false)]
        XCTAssertNil(self.demo(of: screens.hang(done(none, [recorded("test-example", "refresh", "a-b")]), single: nil, copied: false)))
    }

    /// Still the main button, and 完成 as it was: nothing checks that the link is on the profile.
    func testTheCopiedLinkSaysSo() {
        let before = screens.hang(again, single: "Threads", copied: false)
        let screen = screens.hang(again, single: "Threads", copied: true)
        XCTAssertTrue(screen.texts.contains("已複製"))
        XCTAssertFalse(screen.texts.contains("複製連結"))
        XCTAssertEqual(inline(screen).filter(\.main).map(\.action), [.copyLink])
        XCTAssertEqual(screen.buttons, before.buttons)
        XCTAssertEqual(screen.mainButton, before.mainButton)
    }

    /// The same from the home screen, for the island proof kept.
    func testTheKeptIslandProofsHangingHasTheSameButtons() {
        let kept = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-16", face: nil)
        let screen = screens.hangKept(kept, copied: false, demoPlaying: false, demoPlayed: false)
        XCTAssertEqual(inline(screen).filter(\.main).map(\.action), [.copyLink])
        XCTAssertFalse(screen.mainButton)
        XCTAssertEqual(screen.buttons, [Button(label: "完成", action: .restart)])
    }

    /// With a new card, the profile may still have the old card's link: said right above the new one (#1017).
    func testHangingTheLinkOfANewCardSaysToReplaceTheOldOne() throws {
        let first = done([row("threads", "first", "alice")], [recorded("threads", "first", "alice")])
        let screen = screens.hang(first, single: "Threads", newCard: true, copied: false)
        let link = try XCTUnwrap(screen.blocks.firstIndex(of: .link("iamreal.tw/p/7K2Q9FM4XD")))
        XCTAssertEqual(screen.blocks[link - 1], .text(copy("app_new_card.replace_link")))
        // Nothing else differs from any other first island proof, which does not say it.
        var without = screen
        without.blocks.remove(at: link - 1)
        XCTAssertEqual(without, screens.hang(first, single: "Threads", copied: false))
        try CopyDocument.loadWithTheSignFlow().check(screen)
    }

    // What was recorded, where it is not what the confirmation said --------------------------------

    /// As it said: no screen of it.
    func testARecordThatIsAsTheConfirmationSaidHasNoScreen() {
        XCTAssertNil(screens.recorded(again, single: "Threads"))
        XCTAssertNil(screens.recorded(done([row("threads", "first", "alice")], [recorded("threads", "first", "alice")]), single: "Threads"))
    }

    /// The kinds could not be read: said on a screen of its own, and from there on as the confirmation said.
    func testKindsTheAppCannotReadAreSaidOnAScreenOfTheirOwn() throws {
        let unread = done([row("threads", "refresh", "alice", current: "alice")], nil)
        let screen = try XCTUnwrap(screens.recorded(unread, single: "Threads"))
        XCTAssertEqual(screen.blocks, [.text(copy("done.kinds_unreadable"))])
        XCTAssertEqual(screen.buttons, [Button(label: copy("common.next"), action: .afterRecorded)])
        XCTAssertNil(screen.cancel, "it was sent")
        XCTAssertEqual(Screens.outcome(unread), .unchanged)
        XCTAssertEqual(Screens.outcome(done([row("threads", "first", "alice")], nil, seq: nil)), .changed)
        try CopyDocument.load().check(screen)
    }

    private func notes(_ screen: Screen) -> [String] { screen.blocks.compactMap { block in if case .small(let text) = block { return text } else { return nil } } }

    /// Said where the link is hung; after an update, which hangs none, on the home screen that day (card-proof.md, 少見的情況).
    func testOtherCardsDeclareTheAccountTooSaidOncePerSuchAccountAndNotOfOneWithdrawn() throws {
        let expected = [row("test-example", "withdraw", "a-b", current: "a-b", known: false), row("threads", "refresh", "alice", current: "alice")]
        let withdrew = done(expected, [recorded("test-example", "withdraw", "a-b", 4), recorded("threads", "refresh", "alice", 2)])
        let screen = screens.hang(withdrew, single: nil, copied: false)
        let others = copy("done.other_cards", ["account": "@alice"])
        XCTAssertEqual(notes(screen), [copy("done.withdrawn_link"), others])
        XCTAssertEqual(screens.othersOnHome(withdrew), [], "the link is hung after it")
        XCTAssertNil(screens.recorded(withdrew, single: nil))
        // More than one platform: the title and the reason are the general ones.
        XCTAssertEqual(title(of: screen), copy("hang.title"))
        XCTAssertTrue(screen.texts.contains(copy("done.anyone")))
        try CopyDocument.load().check(screen)
        // An update: under the card and its day on the home screen, until another day.
        let updated = done([expected[1]], [recorded("threads", "refresh", "alice", 2)])
        XCTAssertEqual(screens.othersOnHome(updated), [others])
        let kept = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-16", face: nil)
        func home(on day: Day) -> Screen {
            screens.home(kept, Screens.HomeState(finished: Screens.JustFinished(did: .updated, on: Day(2026, 11, 16), others: screens.othersOnHome(updated)), today: day))
        }
        let today = home(on: Day(2026, 11, 16))
        guard case .kept(let shown) = today.home else { return XCTFail("the kept card") }
        XCTAssertEqual(shown.finished?.others, [others])
        XCTAssertTrue(today.texts.contains(others))
        try CopyDocument.load().check(today)
        XCTAssertFalse(home(on: Day(2026, 11, 17)).texts.contains(others))
        // One card, or a number the answer does not have: nothing said.
        for cards in [1, 0, nil] {
            let alone = done([expected[1]], [recorded("threads", "refresh", "alice", cards)])
            XCTAssertEqual(screens.othersOnHome(alone) + notes(screens.hang(alone, single: "Threads", copied: false)), [])
        }
        // A first island proof and another account hang the link, which says it: not said twice.
        for changed in [row("threads", "first", "alice"), row("threads", "switch", "alice", current: "bob", previous: "bob"), row("threads", "refresh", "alice")] {
            let hung = done([changed], [recorded("threads", changed.kind, "alice", 2)])
            XCTAssertEqual(screens.othersOnHome(hung), [], changed.kind)
            XCTAssertEqual(notes(screens.hang(hung, single: "Threads", copied: false)), [others], changed.kind)
        }
    }

    func testASwitchRecordedWhereTheScreenSaidTheAccountStays() throws {
        // A card's state that hid the switch: the screen took bob for the account declared now.
        let shown = row("threads", "refresh", "bob", current: "bob")
        let finished = done([shown], [recorded("threads", "switch", "bob")], mismatches: ["threads"])
        let screen = try XCTUnwrap(screens.recorded(finished, single: "Threads"))
        // As the server recorded it: the link is to be hung.
        XCTAssertEqual(Screens.outcome(finished), .changed)
        // First of all.
        XCTAssertEqual(screen.blocks.first, .message(copy("done.mismatch")))
        XCTAssertEqual(try record(of: screen), [
            ["2026-11-16"],
            [copy("done.record_single")],
            [
                "Threads", "@bob", copy("kinds.switch", ["previous": "@bob"]),
                copy("done.mismatch_expected", ["expected": copy("kinds.unchanged")]),
                copy("done.mismatch_switch_used"),
            ],
            [copy("done.short_id", ["short_id": "7K2Q9FM4XD"])],
        ])
        XCTAssertEqual(screen.buttons, [Button(label: copy("common.next"), action: .afterRecorded)])
    }

    func testAnotherAccountAPlatformMoreAndAPlatformLess() throws {
        let expected = [row("test-example", "refresh", "a-b", current: "a-b", known: false), row("threads", "refresh", "alice", current: "alice")]
        let kinds = [recorded("threads", "refresh", "carol"), recorded("x-new", "switch", "zed")]
        let screen = try XCTUnwrap(screens.recorded(done(expected, kinds, mismatches: ["test-example", "threads", "x-new"]), single: nil))
        XCTAssertEqual(screen.blocks.first, .message(copy("done.mismatch")))
        let unchanged = copy("done.mismatch_expected", ["expected": copy("kinds.unchanged")])
        XCTAssertEqual(Array(try record(of: screen)[2...4]), [
            // Step 5 showed it, the answer has nothing: no sentence of what was recorded.
            ["test-example", "a-b", unchanged],
            ["Threads", "@carol", copy("kinds.again"), unchanged],
            // The answer has a platform step 5 did not show: a switch from an account the app does not have.
            ["x-new", "zed", copy("done.mismatch_expected", ["expected": copy("done.mismatch_no_platform")]), copy("done.mismatch_switch_used")],
        ])
    }

    // What the record did --------------------------------------------------------------------

    func testWhatTheRecordDidIsWhatTheServerRecorded() {
        let unchanged = [row("threads", "refresh", "alice", current: "alice")]
        XCTAssertEqual(Screens.outcome(done([row("threads", "first", "alice")], [recorded("threads", "first", "alice")])), .changed)
        XCTAssertEqual(Screens.outcome(again), .unchanged)
        XCTAssertEqual(Screens.outcome(done([row("threads", "switch", "carol.tw", current: "alice", previous: "alice")], [recorded("threads", "switch", "carol.tw")])), .changed)
        // Declared again after everything was withdrawn.
        XCTAssertEqual(Screens.outcome(done([row("threads", "refresh", "alice")], [recorded("threads", "refresh", "alice")])), .changed)
        // A switch where step 5 said nothing changes.
        XCTAssertEqual(Screens.outcome(done(unchanged, [recorded("threads", "switch", "alice")], mismatches: ["threads"])), .changed)
        XCTAssertEqual(Screens.outcome(done([row("threads", "withdraw", "alice", current: "alice")], [recorded("threads", "withdraw", "alice", 0)])), .withdrawn)
    }

    // Sharing, from the home screen --------------------------------------------------------------

    /// "分享到 Threads" opens Threads's web intent, written as the web's encodeURIComponent writes it (the value from Node).
    func testThreadsComposerAddressIsEncodedAsTheWebEncodesIt() {
        XCTAssertEqual(
            Platform.threads.newPost("我剛剛換了第 1,284 張島民證明。\nhttps://iamreal.tw/p/7K2Q9FM4XD (!)")?.absoluteString,
            "https://www.threads.com/intent/post?text=%E6%88%91%E5%89%9B%E5%89%9B%E6%8F%9B%E4%BA%86%E7%AC%AC%201%2C284%20%E5%BC%B5%E5%B3%B6%E6%B0%91%E8%AD%89%E6%98%8E%E3%80%82%0Ahttps%3A%2F%2Fiamreal.tw%2Fp%2F7K2Q9FM4XD%20(!)")
    }

    /// What the home screen shares: the ordinal with a comma every three digits, or the sentence without a number; the
    /// account on Threads; and the card's page with the version of its preview, or alone (card-proof.md, 分享到 Threads).
    func testTheTextSharedSaysTheOrdinalAndTheAccountAndCarriesTheVersion() throws {
        let page = try XCTUnwrap(URL(string: "https://iamreal.tw/p/7K2Q9FM4XD"))
        func shared(_ ordinal: Int?, _ version: String? = "0a1b2c3d4e5f", account: String = "alice") -> [String]? {
            let kept = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: account, ordinal: ordinal, lastCardProof: "2026-11-16", face: nil, cardImageVersion: version)
            return screens.shared(kept, page: page)?.components(separatedBy: "\n")
        }
        let link = "https://iamreal.tw/p/7K2Q9FM4XD?v=0a1b2c3d4e5f"
        XCTAssertEqual(shared(1), ["我取得了第 1 張島民證明，表示 Threads 的 @alice 是台灣人。", link])
        XCTAssertEqual(shared(999), ["我取得了第 999 張島民證明，表示 Threads 的 @alice 是台灣人。", link])
        XCTAssertEqual(shared(1284), ["我取得了第 1,284 張島民證明，表示 Threads 的 @alice 是台灣人。", link])
        XCTAssertEqual(shared(1_234_567), ["我取得了第 1,234,567 張島民證明，表示 Threads 的 @alice 是台灣人。", link])
        XCTAssertEqual(shared(nil), ["我取得了一張島民證明，表示 Threads 的 @alice 是台灣人。", link])
        XCTAssertEqual(shared(128, account: "carol.tw")?.first, "我取得了第 128 張島民證明，表示 Threads 的 @carol.tw 是台灣人。")
        XCTAssertEqual(shared(128, nil)?.last, "https://iamreal.tw/p/7K2Q9FM4XD")
    }

    // Everything withdrawn ------------------------------------------------------------------------

    /// Recorded as step 5 said: the home screen says it, on top of the introduction (card-proof.md, 停用島民證明之後（app）).
    func testEveryAccountWithdrawnIsSaidOnTheHomeScreen() throws {
        let state = Screens.HomeState(withdrawn: screens.withdrawnNote(single: "Threads"), today: Day(2026, 11, 16))
        let home = screens.home(nil, state)
        XCTAssertEqual(home.warnings, [Notice(text: "已停用島民證明\n你可以拿掉 Threads 個人檔案上的證明連結。", button: nil)])
        XCTAssertEqual(home.buttons.map(\.action), [.start(.get)])
        // More than one platform.
        XCTAssertEqual(screens.withdrawnNote(single: nil).text, "已停用島民證明\n已經拿掉的帳號，個人檔案上的連結也可以刪掉。")
    }

    /// Recorded as something else than step 5 said: a screen of its own, the record under its title, then the home screen.
    func testEveryAccountWithdrawnButNotAsStepFiveSaid() throws {
        let finished = done([row("threads", "withdraw", "alice", current: "alice")], [recorded("threads", "withdraw", "bob", 0)], mismatches: ["threads"])
        let screen = screens.withdrawn(finished, single: "Threads")
        XCTAssertEqual(screen.step, .withdrawn)
        XCTAssertEqual(Array(screen.blocks.prefix(2)), [.message(copy("done.mismatch")), .title("已停用島民證明")])
        XCTAssertEqual(try record(of: screen)[1], [copy("done.record_withdraw_all")])
        XCTAssertEqual(screen.buttons, [Button(label: "下一步", action: .restart)])
        // What step 5 said is its own sentence after 確認時畫面說的是：, of which the document has one example.
        let said = copy("done.mismatch_expected", ["expected": "拿掉"])
        XCTAssertTrue(screen.texts.contains(said), "\(screen.texts)")
        let document = try CopyDocument.load()
        for sentence in screen.texts where sentence != said && !sentence.isEmpty { XCTAssertTrue(document.contains(sentence), sentence) }
    }

    /// The times of day, as design/copy/app.md writes them.
    func testTheTimesOfDay() throws {
        let when = When(appCopy: Copy(json: try Repository.data("design/copy/app.json")))
        XCTAssertEqual(when.time(TimeOfDay(hour: 0, minute: 30)), "上午 12:30")
        XCTAssertEqual(when.time(TimeOfDay(hour: 11, minute: 59)), "上午 11:59")
        XCTAssertEqual(when.time(TimeOfDay(hour: 12, minute: 0)), "下午 12:00")
        XCTAssertEqual(when.time(TimeOfDay(hour: 17, minute: 59)), "下午 5:59")
        XCTAssertEqual(when.time(TimeOfDay(hour: 18, minute: 0)), "晚上 6:00")
        XCTAssertEqual(when.time(.evening), "晚上 9:00")
        XCTAssertEqual(when.day(Day(2027, 2, 14)), "2027-02-14（星期日）")
        XCTAssertEqual(when.day(Day(2027, 2, 13)), "2027-02-13（星期六）")
    }
}
