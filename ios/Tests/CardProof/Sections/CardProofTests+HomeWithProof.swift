import XCTest
@testable import IamrealApp

// The section theHomeScreenKeepsIt of the test of the four kinds, within declares.
extension CardProofTests {
    /// Once the card proof is done, the phone keeps its card page and asks the server for its image, the short ID in the
    /// requests' bodies (ADR-0016); the home screen shows it. Opened again, the app asks nothing of it until pulled down.
    func theHomeScreenKeepsIt(_ model: CardProofModel, shortID: String, ordinal: String, version: String) async throws {
        for _ in 0..<100 where keptStore.proof?.cardImage == nil { try await Task.sleep(nanoseconds: 100_000_000) }
        let kept = try XCTUnwrap(keptStore.proof)
        XCTAssertEqual(kept.shortID, shortID)
        XCTAssertEqual(kept.account, "alice")
        XCTAssertEqual(kept.ordinal.map { Screens.thousands($0) }, ordinal)
        XCTAssertEqual(kept.cardImageVersion, version)
        XCTAssertEqual(kept.cardImageOf, version)
        XCTAssertEqual(kept.cardImage?.prefix(8), Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
        // Once the card proof was done, each once, at the same time; and the card's page again after the face the server did not take,
        // for which face the card has. The face chosen was kept with the answer's version and its preview, nothing more asked.
        XCTAssertEqual(pagesAsked.sorted(), ["card-image", "card-page", "card-page"])
        XCTAssertEqual(kept.face?.code, "test-dark")
        // Nothing of it goes with the counts (ADR-0016): no count carries the short ID.
        XCTAssertFalse(countsSent.contains { $0.values.contains { $0.contains(shortID) } })
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.checked, "上次用自然人憑證簽署：今天")
        XCTAssertEqual(home.finished?.title, "你的島民證明完成了")
        XCTAssertEqual(home.finished?.share, "分享給朋友，讓更多人知道島民證明。")
        // Its card is put down once: not when the home screen is drawn again, nor after the screens opened from it.
        XCTAssertEqual(home.finished?.cardLands, true)
        model.perform(.cardLanded)
        guard case .kept(let landed) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(landed.finished?.title, "你的島民證明完成了")
        XCTAssertEqual(landed.finished?.cardLands, false)
        // The first time back: the reminder is asked about, once. 不用, and its row says 沒開.
        XCTAssertEqual(home.ask?.question, "三個月後提醒你更新島民證明？")
        try await press("不用", in: model)
        guard case .kept(let answered) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertNil(answered.ask)
        XCTAssertEqual(answered.rows.last?.texts, ["提醒我更新", "沒開"])
        XCTAssertNil(reminderStore.kept)
        XCTAssertTrue(reminderStore.asked)
        XCTAssertEqual(scheduleOpened, 0)
        XCTAssertEqual(model.screen.top?.label, "分享到 Threads")
        // Threads's composer, then the share sheet: the sentence, with the card's Threads account, and the card's page with
        // its preview's version.
        let words = Copy(json: try Repository.data("design/copy/card-proof.json"))
        let address = backend.origin.appendingPathComponent("p").appendingPathComponent(shortID)
        let text = "\(words("done.share_text", ["ordinal": ordinal, "platform": "Threads", "account": "@alice"]))\n\(address.absoluteString)?v=\(version)"
        let countsBeforeSharing = countsSent.count
        try await press("分享到 Threads", in: model)
        let composer = try XCTUnwrap(opened.last.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) })
        XCTAssertEqual("\(composer.scheme ?? "")://\(composer.host ?? "")\(composer.path)", "https://www.threads.com/intent/post")
        XCTAssertEqual(composer.queryItems, [URLQueryItem(name: "text", value: text)])
        XCTAssertEqual(shared, [], "Threads's composer is not the share sheet")
        try await press("用其他 app 分享", in: model)
        XCTAssertEqual(shared, [text])
        XCTAssertEqual(Array(countsSent.dropFirst(countsBeforeSharing)), [["client": "ios", "event": "action", "action": "done_share_sheet"]])
        try await press("@alice", in: model)
        XCTAssertEqual(opened.last?.lastPathComponent, shortID)
        // 放到 Threads 個人檔案上: the card proof's last screen again, none of its steps, with the same way back.
        let countsBefore = countsSent.count
        try await press("放到 Threads 個人檔案上", in: model)
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(shortIDInTheLink(on: model.screen), shortID)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["完成"])
        try await press("複製連結", in: model)
        XCTAssertEqual(copied.last, address.absoluteString)
        try await press("完成", in: model)
        guard case .kept(let back) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(back.finished?.cardLands, false, "this 完成 is not a card proof's")
        XCTAssertFalse(countsSent.dropFirst(countsBefore).contains { $0["action"] != nil }, "not of a card proof: not counted")

        let again = makeModel(keeping: true)
        while let work = again.work { await work.value }
        XCTAssertEqual(again.screen.home.map { if case .kept = $0 { true } else { false } }, true)
        XCTAssertEqual(pagesAsked.count, 3, "opening asks nothing of the island proof kept")
        await again.refreshKept()
        XCTAssertEqual(pagesAsked.dropFirst(3), ["card-page"], "the image's version is the same: not asked for again")
        XCTAssertEqual(keptStore.proof, kept)
    }
}
