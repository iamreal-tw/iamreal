import XCTest
@testable import IamrealApp

// The section changesTheFaceFromTheHomeScreen of the test of the four kinds.
extension CardProofTests {
    /// The app as it starts again: what the phone keeps goes through the file the app keeps it in, and a new model reads it.
    private func startedAgain() throws -> CardProofModel {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        FileKeptProofStore(directory: directory).save(try XCTUnwrap(keptStore.proof))
        keptStore = MemoryKeptProofStore(try XCTUnwrap(FileKeptProofStore(directory: directory).load()))
        return makeModel(keeping: true)
    }

    private func assertPublicFace(
        _ name: String, code: String, shortID: String, file: StaticString = #filePath, line: UInt = #line
    ) async throws {
        let url = backend.origin.appendingPathComponent("p").appendingPathComponent(shortID)
        // Each choice should already be visible on the public page, without a cached response.
        let session = URLSession(configuration: .ephemeral)
        defer { session.finishTasksAndInvalidate() }
        let (page, response) = try await session.data(from: url)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200, file: file, line: line)
        XCTAssertTrue(
            String(decoding: page, as: UTF8.self).contains("卡面：<a href=\"/faces/\(code)\">\(name)</a>"),
            "the card's face credit links to /faces/\(code)", file: file, line: line
        )
    }

    /// From the home screen, with no card at hand (#900, #902). The app started again, with the permit the phone kept:
    /// 換一張卡面, a face pressed, 換成這一張, and the server has it, of a request with the permit and the face alone; no
    /// card is tapped, no PIN typed. Three months on by the phone's clock, the permit is deleted and the page offers
    /// 更新島民證明後換上: one screen, which says which face, and all that is made public as the card signs; once
    /// the record is written the face is chosen with the new permit, and the home screen has it. The permit of before that
    /// record, as a phone that did not do it would still keep it, is refused: deleted, and the page offers the update,
    /// where the card's records today are the limit: the page says so before the card is read (#736, 定了的, 22 and 23).
    func changesTheFaceFromTheHomeScreen() async throws {
        var model = try startedAgain()
        while let work = model.work { await work.value }
        guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        let earlier = try XCTUnwrap(keptStore.proof?.facePermit, "the card proof before left its permit on the phone")
        let taps = card.taps
        var asked = pagesAsked.count
        for (category, name, code) in [("第二類", "測試卡面乙", "test-light"), ("第一類", "測試卡面甲", "test-dark")] {
            let alone = facesAsked.filter { $0.hasPrefix("alone") }.count
            try await press("換一張卡面", in: model)
            try await until("the list") { model.screen.faces?.tiles.isEmpty == false }
            XCTAssertNotNil(model.screen.faces)
            XCTAssertNil(model.screen.faces?.above)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
            try await press(category, in: model)
            try await press(name, in: model)
            try await until("the preview") { model.screen.faces?.loading == false }
            if code == "test-light" { await Snapshot.save(model, as: "faces-kept-permit") }
            try await press("換成這一張", in: model)
            try await until("the home screen, the server having the face") { model.screen.home != nil }
            XCTAssertEqual(facesAsked.filter { $0.hasPrefix("alone") }.dropFirst(alone), ["alone \(code)"], "the permit and the face, nothing of the card")
            XCTAssertEqual(keptStore.proof?.face?.code, code)
            XCTAssertEqual(keptStore.proof?.facePermit, earlier, "good for another face")
        }
        XCTAssertEqual(card.taps, taps, "no card was read")
        XCTAssertEqual(pagesAsked.dropFirst(asked).filter { $0 == "card-page" }.count, 0, "with a permit, the day's records are not asked for")
        let shortID = try XCTUnwrap(keptStore.proof?.shortID)
        try await assertPublicFace("測試卡面甲", code: "test-dark", shortID: shortID)

        // The permit's moment come by the phone's clock: the permit is deleted, the page is the one without. The moment the
        // phone keeps is put in the past, not the clock three months on: the home screen would say how old the card proof
        // is, and its count go under a new card proof device ID (changed after 31 days, ADR-0039).
        let today = now
        let device = deviceIDStored
        var past = try XCTUnwrap(keptStore.proof)
        past.facePermit?.expires = Int(now.timeIntervalSince1970)
        keptStore.proof = past
        model = try startedAgain()
        while let work = model.work { await work.value }
        pageDisplayStop = "redacted"
        asked = pagesAsked.filter { $0 == "card-page" }.count
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertNil(keptStore.proof?.facePermit, "past its moment: not kept")
        XCTAssertEqual(keptStore.proof?.shortID, shortID)
        try await until("the face page closes when it clears the kept card") {
            keptStore.proof?.redacted == true && model.screen.home != nil
        }
        guard case .kept(let hidden) = model.screen.home else { return XCTFail("expected the kept card") }
        XCTAssertNil(hidden.image)
        XCTAssertEqual(hidden.card.label, "")
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("display_stop.redacted")))
        XCTAssertFalse(model.screen.texts.contains("@alice"))
        XCTAssertEqual(pagesAsked.filter { $0 == "card-page" }.count, asked + 1)
        await Snapshot.save(model, as: "home-after-face-redaction")
        pageDisplayStop = nil
        await model.refreshKept()

        pageDisplayStop = "account_owner"
        await model.refreshKept()
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("display_stop.owner_hidden")))
        XCTAssertNil(keptStore.proof?.cardImage)
        XCTAssertEqual(keptStore.proof?.account, "")
        model = try startedAgain()
        while let work = model.work { await work.value }
        pagesFail = true
        await model.refreshKept()
        XCTAssertEqual(keptStore.proof?.shortID, shortID)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("display_stop.owner_hidden")))
        XCTAssertFalse(model.screen.texts.joined().contains("alice"))
        guard case .kept(let stopped) = model.screen.home else { return XCTFail("missing proof") }
        XCTAssertNil(stopped.image)
        XCTAssertEqual(stopped.card.label, "")
        pageDisplayStop = nil
        pagesFail = false
        await model.refreshKept()
        XCTAssertEqual(keptStore.proof?.account, "alice")
        XCTAssertNotNil(keptStore.proof?.cardImage)

        // No permit: the page asks the day's records once, a face is only previewed, and its button is the update.
        model = try startedAgain()
        while let work = model.work { await work.value }
        asked = pagesAsked.count
        try await press("換一張卡面", in: model)
        try await until("the list and the card's records today") { model.screen.faces?.tiles.isEmpty == false && pagesAsked.count > asked }
        XCTAssertEqual(pagesAsked[asked], "card-page")
        let faces = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(faces.caption, "測試卡面甲\u{3000}測試設計師")
        XCTAssertNil(faces.above, "the date's sentence is on the update's screens")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertEqual(model.screen.buttons.last?.enabled, false, "the card's own face: nothing to read the card for")
        try await press("第二類", in: model)
        try await press("測試卡面乙", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        await Snapshot.save(model, as: "faces-no-permit")
        XCTAssertEqual(card.taps, taps, "nothing tapped while choosing")

        try await press("更新島民證明後換上", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertNil(model.screen.place, "one screen: no steps")
        XCTAssertEqual(model.screen.underWay?.texts, ["換成「測試卡面乙」"])
        XCTAssertEqual(printed(on: model.screen)?.account, "@alice")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["感應卡片，簽署並公開"], "the first screen: no 上一步")
        await Snapshot.save(model, as: "face-sign")
        // Drawn no more: the home screen's card is put down where it is seen.
        Snapshot.clear()
        try await signs(model)
        // The card has @alice, the account the phone keeps: made public as it signed, and the home screen with the face.
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
        XCTAssertEqual(card.taps, taps + 1, "one tap")
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        XCTAssertEqual(home.finished?.cardLands, true)
        XCTAssertEqual(home.image, keptStore.proof?.cardImage, "the card put down is the new one")
        XCTAssertEqual(keptStore.proof?.cardImageOf, keptStore.proof?.cardImageVersion)
        XCTAssertEqual(model.screen.warnings, [], "the face was chosen")
        XCTAssertEqual(self.asked.asked["card-state"], 1)
        XCTAssertEqual(self.asked.submitted.count, 1)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.last, "card-face test-light")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light")
        let newer = try XCTUnwrap(keptStore.proof?.facePermit, "the update's permit is the one kept now")
        XCTAssertNotEqual(newer, earlier)
        await Snapshot.save(model, as: "face-home")

        // With the permit, 換成這一張 chooses, once each time, and the card is put down with it; no card is read.
        let tapsWithPermit = card.taps
        for (category, name, code) in [("第一類", "測試卡面甲", "test-dark"), ("第二類", "測試卡面乙", "test-light")] {
            let before = facesAsked.filter { $0.hasPrefix("card-face") }.count
            try await press("換一張卡面", in: model)
            XCTAssertNil(model.screen.place, "the page of faces is none of the steps")
            try await press(category, in: model)
            try await press(name, in: model)
            try await until("the preview") { model.screen.faces?.loading == false }
            // The reminder's notification pressed meanwhile: the note waits, and the face is chosen.
            whileChoosing = { model.openedFromReminder() }
            try await press("換成這一張", in: model)
            try await until("the home screen, the server having the face") { whileChoosing == nil && keptStore.proof?.face?.code == code && model.screen.home != nil }
            XCTAssertEqual(Array(facesAsked.filter { $0.hasPrefix("card-face") }.dropFirst(before)), ["card-face \(code)"])
            guard case .kept(let home) = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
            XCTAssertEqual(home.image, keptStore.proof?.cardImage)
        }
        XCTAssertEqual(card.taps, tapsWithPermit)

        // The permit's time runs out with the page up: a face pressed draws the page as it is without one, and
        // is only previewed; back on the home screen it is let go.
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.buttons.last?.label, "換成這一張")
        try await press("第一類", in: model)
        now = Date(timeIntervalSince1970: TimeInterval(newer.expires))
        let tapsBefore = card.taps
        let choices = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("測試卡面甲", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertNotNil(model.screen.faces)
        XCTAssertEqual(model.screen.buttons.last?.label, "更新島民證明後換上")
        XCTAssertEqual(card.taps, tapsBefore)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, choices, "no permit: nothing chosen")
        now = today
        deviceIDStored = device
        try await press("上一步", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light", "let go")
        // The card's page has the face; the link shared has its image's version.
        try await assertPublicFace("測試卡面乙", code: "test-light", shortID: shortID)
        try await press("用其他 app 分享", in: model)
        XCTAssertEqual(shared.last?.hasSuffix("?v=\(try XCTUnwrap(keptStore.proof?.cardImageVersion))"), true)

        // A phone that did not do that update still keeps the permit of before it, which the record ended: a face pressed,
        // 換成這一張, and the server refuses it. The permit is deleted, the page offers the update with the face as its preview,
        // and says nothing went wrong. Three records today: it says that, before the card is read, and its button cannot be pressed.
        var other = try XCTUnwrap(keptStore.proof)
        other.facePermit = earlier
        keptStore.proof = other
        model = try startedAgain()
        while let work = model.work { await work.value }
        let sentBefore = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("換一張卡面", in: model)
        try await until("the list") { model.screen.faces?.tiles.isEmpty == false }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
        try await press("第一類", in: model)
        try await press("測試卡面甲", in: model)
        try await press("換成這一張", in: model)
        try await until("the update offered, and the card's records today") { model.screen.faces?.above == "這張島民證明今天已經簽署 3 次，明天才能換卡面。" }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.dropFirst(sentBefore), ["card-face test-dark"])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
        XCTAssertEqual(model.screen.faces?.tiles.first { $0.code == "test-dark" }?.picked, true, "kept as the preview")
        XCTAssertEqual(model.screen.faces?.failed, [])
        XCTAssertNil(keptStore.proof?.facePermit, "refused: not kept")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light", "the card as it was")
        XCTAssertEqual(card.taps, tapsBefore)
        await Snapshot.save(model, as: "faces-daily-limit")
        try await press("上一步", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
    }
}
