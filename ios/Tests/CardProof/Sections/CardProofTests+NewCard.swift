import XCTest
@testable import IamrealApp

// The section aNewCard of the test of the four kinds.
extension CardProofTests {
    /// 換了新的自然人憑證 (#1017): an update signed by another card than the one of the island proof kept is never made public,
    /// whatever that card has, and the one kept stays until another is recorded. To the new card's own by two ways: 我換了新的自然人憑證
    /// of the settings, and 用這張卡取得島民證明 of the screen that says it is another card, both to the confirmation. The phone keeps the
    /// one before again at the end, as another phone of the cardholder's would.
    func aNewCard() async throws -> KeptProof {
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        let before = try XCTUnwrap(keptStore.proof)
        let old = before.shortID
        let new = newCard
        func at(_ step: Screen.Step, _ place: (Int, Int)? = nil, line: UInt = #line) {
            XCTAssertEqual(model.screen.step, step, "\(model.screen.texts)", line: line)
            XCTAssertEqual(model.screen.place, place.map { Route.Place(step: $0.0, of: $0.1) }, line: line)
        }
        /// `count` records were sent, the phone keeps the island proof `kept`, and no PIN.
        func sent(_ count: Int, keeps kept: String, line: UInt = #line) {
            XCTAssertEqual(asked.submitted.count, count, line: line)
            XCTAssertEqual(keptStore.proof?.shortID, kept, line: line)
            XCTAssertFalse(model.holdsPIN, line: line)
            XCTAssertEqual(model.pinText, "", line: line)
        }
        func updates(with other: FakeCard?) async throws {
            card.nextTapFinds = other
            try await signs(model)
        }

        // An expired certificate: no PIN to the card, and the way for a new one.
        let expired = FakeCard(certificates: backend.second.expired, privateKey: backend.second.privateKey, pin: backend.pin)
        try await start(.update, in: model)
        card.nextTapFinds = expired
        model.pinText = backend.pin
        // Not by press(): the day it expired is no example of the copy.
        model.perform(.toRead)
        while let work = model.work { await work.value }
        at(.read)
        XCTAssertEqual(expired.pinsReceived, 0)
        XCTAssertTrue(model.screen.texts.contains { $0.contains("如果換了新卡，請到設定按「我換了新的自然人憑證」。") }, "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["換一張卡片"])
        await Snapshot.save(model, as: "new-card-expired")
        sent(0, keeps: old)
        try await press("取消", in: model)

        // The new card, which never had an island proof: stopped, for as long as it takes, and left.
        // The page of faces, where a face's update starts, has the list: the signing says the face by its name.
        try await press("換一張卡面", in: model)
        try await until("the list") { model.screen.faces?.tiles.isEmpty == false }
        try await press("上一步", in: model)
        // 換成「台灣藍鵲」 is the document's only example of that sentence.
        values["測試卡面甲"] = "台灣藍鵲"
        defer { values["測試卡面甲"] = "海棠花玻璃・白" }
        for intent in [Intent.update, .face("test-dark")] {
            try await start(intent, in: model)
            try await updates(with: new)
            at(.anotherCard)
            if intent == .update { await Snapshot.save(model, as: "new-card-another") }
            sent(0, keeps: old)
            model.seen(.gone)
            pass(120)
            model.seen(.front)
            try await Task.sleep(nanoseconds: 1_500_000_000)
            at(.anotherCard)
            sent(0, keeps: old)
            // The wrong card: the signing again, the PIN typed again.
            try await press("換一張卡片", in: model)
            at(.pin)
            sent(0, keeps: old)
            XCTAssertFalse(model.holdsSignatures)
            XCTAssertEqual(model.screen.underWay != nil, intent != .update)
            try await press("取消", in: model)
            at(.home)
        }
        // Held for five minutes: over.
        try await start(.update, in: model)
        try await updates(with: new)
        at(.anotherCard)
        pass(CardProofFlow.heldSeconds + 1)
        model.seen(.front)
        at(.home)
        sent(0, keeps: old)
        XCTAssertFalse(model.holdsSignatures)

        // From the settings, the card that has an island proof already aside: given up at the confirmation, the old one stays.
        model.perform(.newCard)
        at(.newCard)
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        await Snapshot.save(model, as: "new-card-means")
        try await press("取消", in: model)
        at(.home)
        model.perform(.newCard)
        try await press("用新卡取得島民證明", in: model)
        at(.card, (1, 6))
        card.nextTapFinds = new
        try await press("開始感應", in: model)
        try await press("下一步", in: model)
        XCTAssertEqual(typed(in: model), "carol.tw", "the account it had, filled in")
        try await press("下一步", in: model)
        card.nextTapFinds = new
        try await signs(model)
        at(.confirm, (4, 6))
        XCTAssertEqual(printed(on: model.screen)?.account, "@carol.tw")
        sent(0, keeps: old)
        try await press("取消", in: model)
        sent(0, keeps: old)

        // From the update: the confirmation, which waits; back; given up; and then made public.
        for givenUp in [true, false] {
            try await start(.update, in: model)
            try await updates(with: new)
            let taps = new.taps
            try await press("用這張卡取得島民證明", in: model)
            at(.confirm, (4, 6))
            pass(120)
            try await Task.sleep(nanoseconds: 1_500_000_000)
            at(.confirm, (4, 6))
            sent(0, keeps: old)
            try await press("上一步", in: model)
            at(.anotherCard)
            try await press("用這張卡取得島民證明", in: model)
            at(.confirm, (4, 6))
            sent(0, keeps: old)
            XCTAssertEqual(new.taps, taps, "no other tap")
            if givenUp {
                try await press("取消", in: model)
                at(.home)
                sent(0, keeps: old)
            }
        }
        try await press("公開島民證明", in: model)
        at(.yours, (5, 6))
        let its = try XCTUnwrap(keptStore.proof?.shortID)
        XCTAssertNotEqual(its, old)
        sent(1, keeps: its)
        try await until("the card's image") { model.screen.faces?.image != nil }
        // Another face, and the server says neither that it took it nor which the card has: the screen stays.
        try await until("the faces") { model.screen.faces?.tiles.isEmpty == false }
        try await press("第二類", in: model)
        try await press("測試卡面乙", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        let chosen = facesAsked.filter { $0.hasPrefix("card-face") }.count
        (choosingFails, pagesFail) = (true, true)
        values["0123456789abcdef"] = "3f9c2a7e5b1d4c80"
        values["busy"] = "`X`"
        model.perform(.useFirstFace)
        try await until("the face not chosen") { model.screen.buttons.first?.enabled == true && model.screen.texts.contains("沒有換成你選的卡面，可以再選一次。") }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, chosen + 1)
        at(.yours, (5, 6))
        // On with the face it has: nothing is sent.
        try await press("選這張卡面", in: model)
        try await until("the link") { model.screen.step == .hang }
        values["0123456789abcdef"] = nil
        values["busy"] = nil
        at(.hang, (6, 6))
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, chosen + 1)
        XCTAssertTrue(model.screen.texts.contains("如果個人檔案上有舊的連結，請換成這一個。"), "\(model.screen.texts)")
        await Snapshot.save(model, as: "new-card-hang")
        // The card with the face it had is there to be put down; it may have the other by now, so it is not.
        let had = try XCTUnwrap(keptStore.proof?.imageNow)
        await CardPicture.decode(had)
        XCTAssertTrue(CardPicture.isDecoded(had))
        (choosingFails, pagesFail) = (false, false)
        let pages = pagesAsked.filter { $0 == "card-page" }.count
        try await finish(model)
        guard case .kept(let home) = model.screen.home else {
            XCTFail("not the card: \(model.screen.texts)")
            throw CardProofFlow.Stop.state
        }
        XCTAssertEqual(home.finished?.title, "你的島民證明完成了")
        XCTAssertEqual(home.finished?.cardLands, false)
        XCTAssertFalse(home.lands)
        try await until("the server asked which face the card has") { pagesAsked.filter { $0 == "card-page" }.count > pages }
        XCTAssertEqual(keptStore.proof?.account, "carol.tw")

        // Another card that has an island proof, of the same account too: the accounts as that card has them, and nothing sent.
        for intent in [Intent.update, .face("test-dark")] {
            try await start(intent, in: model)
            try await updates(with: nil)
            at(.accounts, (2, 4))
            XCTAssertTrue(model.screen.texts.contains("這是另一張自然人憑證，剛才沒有公開任何東西。"), "\(model.screen.texts)")
            XCTAssertEqual(asked.submitted.count, 1)
            XCTAssertEqual(keptStore.proof?.shortID, its)
            if intent == .update { await Snapshot.save(model, as: "new-card-has-one") }
            try await press("取消", in: model)
            sent(1, keeps: its)
        }
        let secondReceipt = try XCTUnwrap(keptStore.proof)
        keptStore = MemoryKeptProofStore(before)
        return secondReceipt
    }
}
