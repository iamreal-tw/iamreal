import XCTest
@testable import IamrealApp

// Reading the screen, for CardProofTests.
extension CardProofTests {
    func items(on screen: Screen) -> [Item] {
        for case .items(let items) in screen.blocks { return items }
        return []
    }

    func checkRedactedRetry(_ screen: Screen, typed: String = "", file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(screen.step, .accounts, file: file, line: line)
        XCTAssertFalse(screen.texts.contains { $0.contains("alice") }, file: file, line: line)
        let fields = screen.blocks.compactMap { block -> AccountRow? in
            if case .account(let row) = block { return row }
            return nil
        }
        XCTAssertEqual(fields.map(\.name), [Platform.threads.name], file: file, line: line)
        XCTAssertEqual(fields.map(\.text), [typed], file: file, line: line)
        let buttons = screen.buttons + fields.compactMap(\.preview)
        XCTAssertFalse(buttons.contains { ($0.spoken ?? $0.label).contains("alice") }, file: file, line: line)
    }

    /// Every sentence on the screen is one of design/copy/card-proof.md.
    func checkAgainstTheCopy(_ screen: Screen, file: StaticString, line: UInt) {
        document.check(screen, values: values, file: file, line: line)
    }

    /// The short ID the frame of the confirmation has: "島民編號", and under or beside it "{short_id} 開頭".
    func shortID(on screen: Screen) throws -> String {
        let value = try XCTUnwrap(printed(on: screen)?.facts.last?.value)
        XCTAssertTrue(value.hasSuffix(" 開頭"))
        let id = String(value.dropLast(" 開頭".count))
        XCTAssertEqual(id.count, 10)
        return id
    }

    /// What the frame of the signing or the confirmation has, with one platform: the sentence, the account, what else is known.
    func printed(on screen: Screen) -> (sentence: String, account: String, facts: [Fact])? {
        for case .signed(let sentence, let account, let facts) in screen.blocks { return (sentence, account, facts) }
        return nil
    }

    /// The item a screen stopped at, 停在這裡 and what it says under it.
    func stopped(on screen: Screen) -> [String] {
        let texts = screen.texts
        guard let at = texts.firstIndex(of: "停在這裡"), at > 0 else { return [] }
        return Array(texts[(at - 1)...].prefix(3))
    }

    /// The demonstration of where the card goes.
    func senseDemonstration(on screen: Screen) -> SenseDemo? {
        for case .senseDemo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The demonstration of hanging the link.
    func demonstration(on screen: Screen) -> HangDemo? {
        for case .demo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The short ID in the link that is to be hung.
    func shortIDInTheLink(on screen: Screen) -> String? {
        for case .link(let link) in screen.blocks { return link.components(separatedBy: "/p/").last }
        return nil
    }

    /// What the field of Threads holds.
    func typed(in model: CardProofModel) -> String? {
        for case .account(let row) in model.screen.blocks where row.platform == "threads" { return row.text }
        return nil
    }
}
