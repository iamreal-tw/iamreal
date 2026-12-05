import XCTest
@testable import IamrealApp

// Choosing the first face, for CardProofTests.
extension CardProofTests {
    /// 選一張卡面 after the first declaration (#729, #1015): the card the server drew and the faces by category, as the server gives
    /// them. A face pressed, or another category slid to, is only previewed; the button chooses it, and only once the server has it
    /// the link comes. Not chosen, the screen stays and says so.
    func choosesTheFirstFace(_ model: CardProofModel) async throws {
        try await until("the faces and the card's image") {
            model.screen.faces?.tiles.isEmpty == false && model.screen.faces?.image != nil && keptStore.proof?.cardImage != nil
        }
        let (body, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("api/v1/faces"))
        let list = try XCTUnwrap(FaceList(body))
        XCTAssertEqual(list.categories.suffix(2).map(\.name), ["第一類", "第二類"])
        XCTAssertEqual(model.screen.faces?.title, "選一張卡面")
        XCTAssertEqual(model.screen.faces?.categories.map(\.label), list.categories.map(\.name))
        XCTAssertEqual(model.screen.faces?.category, 0)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), list.categories.first?.faces)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["選這張卡面"])
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") })
        await Snapshot.save(model, as: "5-face")

        // Slid to the next category: the tab follows, and the card stays; the tab pressed brings its page.
        let shown = model.screen.faces?.image
        let pages = try XCTUnwrap(Snapshot.pages)
        XCTAssertEqual(pages.contentSize.width, pages.bounds.width * CGFloat(list.categories.count), accuracy: 1)
        pages.setContentOffset(CGPoint(x: pages.bounds.width, y: 0), animated: true)
        try await until("the tab of the category slid to") { model.screen.faces?.category == 1 }
        XCTAssertEqual(model.screen.faces?.image, shown)
        try await Task.sleep(nanoseconds: 500_000_000)
        try await press(try XCTUnwrap(list.categories.first?.name), in: model)
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(Snapshot.pages?.contentOffset.x ?? -1, 0, accuracy: 1)

        // Another face, which the server does not take: the card its own again, and why.
        try await press("第二類", in: model)
        try await press("測試卡面乙", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供")
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") }, "only previewed")
        choosingFails = true
        values["0123456789abcdef"] = "3f9c2a7e5b1d4c80"
        values["busy"] = "`X`"
        model.perform(.useFirstFace)
        try await until("the face not chosen") { model.screen.buttons.first?.enabled == true && model.screen.texts.contains("沒有換成你選的卡面，可以再選一次。") }
        choosingFails = false
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.step, .yours)
        XCTAssertNotEqual(model.screen.faces?.tiles.first { $0.name == "測試卡面乙" }?.picked, true)
        await Snapshot.save(model, as: "5-face-not-chosen")

        // Why stays until a face is pressed.
        try await press("第一類", in: model)
        try await press("測試卡面甲", in: model)
        values["0123456789abcdef"] = nil
        values["busy"] = nil
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertTrue(facesAsked.contains("face-preview test-dark"))
        try await press("選這張卡面", in: model)
        try await until("the link, the server having the face") { model.screen.step == .hang }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }, ["card-face test-light", "card-face test-dark"], "each once")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-dark")
    }
}
