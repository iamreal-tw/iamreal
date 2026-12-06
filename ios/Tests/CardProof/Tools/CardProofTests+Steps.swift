import XCTest
@testable import IamrealApp

// The steps of a card proof, for CardProofTests: starting, the tap, the PIN, pressing a button by its words.
extension CardProofTests {
    /// Waits for what the model does without a button: a request it made by itself.
    /// Not Objective-C's: a method of a test case that is not private is given to it, and an async one cannot take a closure that does not escape.
    @nonobjc func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertTrue(condition(), what)
    }

    /// A card proof for `intent`, started where the cardholder starts it: the home screen's button, or a row of the settings,
    /// which has the model start it as here (IamrealApp).
    func start(_ intent: Intent, in model: CardProofModel) async throws {
        switch intent {
        case .get: try await press("取得我的島民證明", in: model)
        case .update: try await press("更新島民證明", in: model)
        case .switchAccount, .withdraw, .face, .newCard:
            model.perform(.start(intent))
            while let work = model.work { await work.value }
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        }
        XCTAssertEqual(model.screen.step, intent == .get || intent == .newCard ? .card : intent.fillsFirst ? .accounts : .pin, "\(model.screen.texts)")
    }

    /// The card read without a PIN, where the card proof starts with it, and on to the account.
    func readsFirst(_ model: CardProofModel, _ intent: Intent) async throws {
        guard intent == .get || intent == .newCard else { return }
        try await press("開始感應", in: model)
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts, "\(model.screen.texts)")
    }

    /// To 用自然人憑證簽署: the card read and `account` typed where they come first. @bob is an account of the document's examples.
    /// The start asks for its challenge on the side: it has been asked for after this, and what a test counts is the tap's.
    func toPIN(_ model: CardProofModel, for intent: Intent = .get, typing account: String = "bob") async throws {
        let challenges = asked.asked["challenges", default: 0]
        try await start(intent, in: model)
        try await readsFirst(model, intent)
        try await until("the start's challenge") { asked.asked["challenges", default: 0] > challenges }
        if intent.fillsFirst {
            model.type(account, on: "threads")
            try await press("下一步", in: model)
        }
        XCTAssertEqual(model.screen.step, .pin)
    }

    /// The button of 用自然人憑證簽署, with `typed` in the field; the card's own PIN when there is none.
    func signs(_ model: CardProofModel, typing typed: String? = nil) async throws {
        model.pinText = typed ?? backend.pin
        try await pressSign(model)
    }

    /// The same, with the PIN that is in the field.
    func pressSign(_ model: CardProofModel) async throws {
        XCTAssertEqual(model.screen.step, .pin, "\(model.screen.texts)")
        try await press(try XCTUnwrap(model.screen.buttons.last?.label), in: model)
    }

    /// The tap that signs: to the confirmation, or to what the card has that is not what was pressed.
    func tapCard(_ model: CardProofModel, for intent: Intent = .get, typing account: String = "bob") async throws {
        try await toPIN(model, for: intent, typing: account)
        try await signs(model)
    }

    /// To the confirmation of @bob as a first island proof: the card of these tests has no account.
    func toConfirmation(_ model: CardProofModel) async throws {
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
    }

    /// Presses the button with these words on the screen, waits for what
    /// it starts to end, and checks the screen it leaves against the copy.
    func press(_ label: String, in model: CardProofModel, file: StaticString = #filePath, line: UInt = #line) async throws {
        func within(_ block: Block) -> [Button] {
            switch block {
            case .button(let button, _), .linked(_, let button, _, _), .action(let button): return [button]
            case .agreement(_, let terms, _, let privacy, _): return [terms, privacy]
            case .buttons(let buttons): return buttons
            case .demo(let demo): return [demo.control]
            case .senseDemo(let demo): return [demo.control]
            case .account(let row): return row.preview.map { [$0] } ?? []
            // Under a question: what its answer holds, once it is opened.
            case .question(_, let answer): return answer.flatMap(within)
            default: return []
            }
        }
        let inline = (model.screen.blocks + model.screen.under + (model.screen.agree.map { [$0] } ?? [])).flatMap(within)
        var home: [Button] = []
        if case .kept(let kept) = model.screen.home { home = [kept.card] + kept.rows.map(\.button) + (kept.ask.map { [$0.yes, $0.no] } ?? []) }
        // 選一張卡面 and the page of faces: the categories, each face by its name.
        if let faces = model.screen.faces {
            home += faces.categories + faces.tiles.map { Button(label: $0.name, action: $0.action) }
        }
        let buttons = (model.screen.top.map { [$0] } ?? []) + (model.screen.beside.map { [$0] } ?? []) + model.screen.buttons + (model.screen.cancel.map { [$0] } ?? []) + inline + home
        let button = try XCTUnwrap(buttons.first { $0.label == label }, "no button \(label) among \(buttons.map(\.label))", file: file, line: line)
        XCTAssertTrue(button.enabled, "\(label) cannot be pressed", file: file, line: line)
        // A person takes a moment to press (the confirmation's button does nothing in its first one).
        pass(1)
        model.perform(button.action)
        while let work = model.work { await work.value }
        checkAgainstTheCopy(model.screen, file: file, line: line)
    }

    /// 完成 of 放到 Threads 個人檔案 after a card proof: the home screen, once the card it puts down is here.
    func finish(_ model: CardProofModel, file: StaticString = #filePath, line: UInt = #line) async throws {
        // Drawn no more: the home screen's card is put down where it is seen.
        Snapshot.clear()
        try await press("完成", in: model, file: file, line: line)
        try await until("the home screen") { model.screen.step == .home }
    }
}
