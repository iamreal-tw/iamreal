import Combine
import UIKit
import XCTest
@testable import IamrealApp

/// Card proofs from the screens, with a card made of test keys, against
/// the Worker in the local workerd (web/test/app-backend.ts): what the
/// screens of each route say, what goes to the card, and what the proof log then holds,
/// which the script has Go's iamreal-verify re-verify once these tests end.
///
/// The model is driven the way the screen drives it: a button is pressed by
/// the words on it, so a button the screen does not show cannot be pressed.
@MainActor
final class CardProofTests: XCTestCase {
    private var backend: TestBackend!
    private var card: FakeCard!
    /// The device's clock, and the one that only goes forward: `pass` moves both, as time does.
    private var now = Date()
    private var elapsed: TimeInterval = 1_000
    /// What the app opened outside itself, and what it put on the clipboard.
    private var opened: [URL] = []
    private var copied: [String] = []
    private var shared: [String] = []
    /// The back end of the model made last, which counts what it is asked.
    private var asked: CountingBackend!
    private var document: CopyDocument!
    /// The values of this run that stand where the document has an example.
    private var values: [String: String] = [:]
    /// The system's notifications and what the phone keeps of the reminder, for the model made last.
    private var notifier: FakeNotifier!
    private var reminderStore: MemoryReminderStore!
    private var reminders: Reminders!
    /// How many times the app opened the screen to choose the reminder's interval and time.
    private var scheduleOpened = 0
    /// What the lowest version says of the build, when a test changes it under a model.
    private var minApp: MinApp?
    /// The counts the models of a test sent, read, in the order they were sent (#434); and the card proof device ID as the
    /// phone keeps it, the same for every model of a test, as for one phone.
    private var countsSent: [[String: String]] = []
    /// What the phone keeps of its last island proof, the same for every model of a test that keeps one; and what those
    /// models asked the server of it, in order.
    private var keptStore = MemoryKeptProofStore()
    private var pagesAsked: [String] = []
    /// What every model of a test asked the server of choosing a face (RecordingFaces), in order.
    private var facesAsked: [String] = []
    /// Of each card proof of a model that keeps one, not a withdrawal: what was asked of the card after it, the last one last.
    private var askings: [Asking] = []
    private var screens: Set<AnyCancellable> = []
    /// Done once, as the next face is being chosen: before the server has its `card-face`.
    private var whileChoosing: (() -> Void)?
    private var deviceIDStored: String?
    /// The record bodies every model of a test sent.
    private var submitted: [Data] = []

    override func setUp() async throws {
        backend = try TestBackend.load()
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
        now = backend.start
        Answers.thumbnails = 0
        document = try CopyDocument.load()
        // The faces app-backend.ts lists, and their categories: the document's examples (card-proof.md, 你的島民證明和卡面).
        values = ["測○○戶": "王○明", backend.origin.host ?? "": "iamreal.tw", "測試卡面甲": "海棠花玻璃・白", "測試卡面乙": "台灣藍鵲", "第一類": "海棠花玻璃", "第二類": "台灣的動物"]
    }

    /// The flow being tried, whose words are not in the document yet.
    private var tried = false
    private var keptForTried: KeptProofs?
    /// The server does not take the next faces chosen.
    private var choosingFails = false

    /// The flow the project owner is to try: 取得, 更新, 改帳號, 停用, with what must hold of the PIN on the way.
    func testTheFlowBeingTried() async throws {
        tried = true
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        func at(_ step: Screen.Step, _ place: (Int, Int)?, line: UInt = #line) {
            XCTAssertEqual(model.screen.step, step, "\(model.screen.texts)", line: line)
            XCTAssertEqual(model.screen.place, place.map { Route.Place(step: $0.0, of: $0.1) }, line: line)
        }
        func lands() -> Bool { if case .kept(let home)? = model.screen.home { return home.lands } else { return false } }
        let other = FakeCard(certificates: [backend.certificates[0].dropLast() + Data([0])], privateKey: backend.privateKey, pin: backend.pin)

        // 取得 --------------------------------------------------------------------
        try await press("取得我的島民證明", in: model)
        at(.card, (1, 6))
        await Snapshot.save(model, as: "get-1-card")
        await Snapshot.small(model, as: "get-1-card-se")
        // Before the card came there is nothing to wait for; a panel that was closed leaves the screen as it was.
        card.nextTapsFail = [.cancelled, .noTap]
        card.whileWaiting = {
            at(.card, (1, 6))
            XCTAssertTrue(model.screen.texts.contains("把卡片貼到手機背面"), "\(model.screen.texts)")
            await Snapshot.save(model, as: "get-1-card-waiting", after: 2500)
        }
        try await press("開始感應", in: model)
        at(.card, (1, 6))
        try await press("開始感應", in: model)
        await Snapshot.save(model, as: "get-1-card-no-tap")
        try await press("再感應一次", in: model)
        at(.card, (1, 6))
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertNil(asked.asked["card-state"])
        await Snapshot.save(model, as: "get-1-card-read")
        try await press("換一張卡片", in: model)
        XCTAssertFalse(model.screen.texts.contains("已讀到卡片"))
        try await press("開始感應", in: model)
        XCTAssertTrue(model.screen.texts.contains("已讀到卡片"), "\(model.screen.texts)")
        try await press("下一步", in: model)
        at(.accounts, (2, 6))
        await Snapshot.save(model, as: "get-2-account")
        try await press("上一步", in: model)
        XCTAssertTrue(model.screen.texts.contains("已讀到卡片"))
        try await press("下一步", in: model)
        model.type("alice", on: "threads")
        try await press("下一步", in: model)
        at(.pin, (3, 6))
        await Snapshot.save(model, as: "get-3-sign")
        await Snapshot.small(model, as: "get-3-sign-se")
        // Left with the PIN in the field: it is gone.
        model.pinText = backend.pin
        model.seen(.gone)
        XCTAssertFalse(model.holdsPIN)
        model.seen(.front)
        at(.pin, (3, 6))
        // Another card than the one that was read gets no PIN.
        model.pinText = backend.pin
        card.nextTapFinds = other
        card.whileWaiting = { await Snapshot.save(model, as: "get-3-sign-waiting") }
        try await press("感應卡片，開始簽署", in: model)
        XCTAssertEqual(other.taps, 1)
        XCTAssertEqual(other.pinsReceived, 0)
        XCTAssertEqual(card.pinsReceived, 0)
        at(.read, (3, 6))
        await Snapshot.save(model, as: "get-3-sign-other-card")
        card.onceAccepted = { await Snapshot.save(model, as: "get-3-sign-signing") }
        try await press("再感應一次", in: model)
        at(.confirm, (4, 6))
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(asked.submitted.count, 0)
        await Snapshot.save(model, as: "get-4-confirm")
        await Snapshot.small(model, as: "get-4-confirm-se")
        try await press("公開島民證明", in: model)
        at(.yours, (5, 6))
        XCTAssertEqual(asked.submitted.count, 1)
        for _ in 0..<100 where model.screen.faces?.tiles.count ?? 0 < 2 || model.screen.faces?.image == nil { try await Task.sleep(nanoseconds: 50_000_000) }
        await Snapshot.save(model, as: "get-5-face")
        // Slid to the next category: the tab follows, and the card stays; pressed, the tab brings its page.
        let shown = model.screen.faces?.image
        let pages = try XCTUnwrap(Snapshot.pages)
        XCTAssertEqual(pages.contentSize.width, pages.bounds.width * CGFloat(model.screen.faces?.categories.count ?? 0), accuracy: 1)
        pages.setContentOffset(CGPoint(x: pages.bounds.width * 0.4, y: 0), animated: false)
        Snapshot.again("get-5-face-sliding")
        pages.setContentOffset(CGPoint(x: pages.bounds.width, y: 0), animated: true)
        for _ in 0..<40 where model.screen.faces?.category != 1 { try await Task.sleep(nanoseconds: 50_000_000) }
        XCTAssertEqual(model.screen.faces?.category, 1)
        XCTAssertEqual(model.screen.faces?.image, shown)
        try await Task.sleep(nanoseconds: 500_000_000)
        Snapshot.again("get-5-face-slid")
        try await press(try XCTUnwrap(model.screen.faces?.categories.first?.label), in: model)
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(Snapshot.pages?.contentOffset.x ?? -1, 0, accuracy: 1)
        // Another face is only previewed, until the button.
        let asksBefore = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("測試卡面乙", in: model)
        for _ in 0..<100 where model.screen.faces?.loading == true { try await Task.sleep(nanoseconds: 50_000_000) }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, asksBefore)
        await Snapshot.save(model, as: "get-5-face-previewed")
        await Snapshot.small(model, as: "get-5-face-previewed-se")
        // Not chosen: said, the card its own again, and on with that when pressed again; here another is tried.
        choosingFails = true
        try await press("選這張卡面", in: model)
        for _ in 0..<100 where model.screen.buttons.first?.enabled == false { try await Task.sleep(nanoseconds: 50_000_000) }
        choosingFails = false
        at(.yours, (5, 6))
        XCTAssertTrue(model.screen.texts.contains("沒有換成你選的卡面，可以再選一次。"), "\(model.screen.texts)")
        XCTAssertNotEqual(model.screen.faces?.tiles.first { $0.name == "測試卡面乙" }?.picked, true)
        await Snapshot.save(model, as: "get-5-face-not-chosen")
        try await press("測試卡面乙", in: model)
        for _ in 0..<100 where model.screen.faces?.loading == true { try await Task.sleep(nanoseconds: 50_000_000) }
        try await press("選這張卡面", in: model)
        for _ in 0..<100 where model.screen.step == .yours { try await Task.sleep(nanoseconds: 50_000_000) }
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, asksBefore + 2)
        at(.hang, (6, 6))
        await Snapshot.save(model, as: "get-6-hang")
        try await press("完成", in: model)
        at(.home, nil)

        XCTAssertEqual(keptStore.proof?.face?.name, "測試卡面乙")
        await Snapshot.save(model, as: "get-7-home")

        // 更新 --------------------------------------------------------------------
        let sign = "感應卡片，簽署並公開"
        try await press("更新島民證明", in: model)
        at(.pin, nil)
        await Snapshot.save(model, as: "update-1-sign")
        await Snapshot.small(model, as: "update-1-sign-se")
        // Left at each place before the record is handed over: nothing is sent, and the home screen says so.
        for place in ["card-state", "submission"] {
            if model.screen.step == .home { try await press("更新島民證明", in: model) }
            model.pinText = backend.pin
            let hold = asked.hold
            if place == "card-state" {
                asked.hold = { what in if what == "card-state" { model.seen(.gone) } }
            } else {
                // As the proof begins: the card's state is known.
                asked.hold = { what in if what == "card-state" { Task { @MainActor in
                    while model.screen.step == .read, !model.screen.texts.contains("送出") || self.items(on: model.screen).filter({ $0.state == .done }).count < 4 { try? await Task.sleep(nanoseconds: 1_000_000) }
                    model.seen(.gone)
                } } }
            }
            try await press(sign, in: model)
            for _ in 0..<50 where model.screen.step != .home { try await Task.sleep(nanoseconds: 100_000_000) }
            asked.hold = hold
            model.seen(.front)
            at(.home, nil)
            XCTAssertTrue(model.screen.texts.contains("你離開了 app，這次沒有完成，也沒有公開任何東西。"), "\(place): \(model.screen.texts)")
            XCTAssertFalse(model.holdsSignatures)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertEqual(asked.submitted.count, 1, place)
            if place == "card-state" { await Snapshot.save(model, as: "update-left") }
        }
        // Left as the card accepts the PIN.
        try await press("更新島民證明", in: model)
        model.pinText = backend.pin
        card.onceAccepted = { await model.seen(.gone) }
        try await press(sign, in: model)
        model.seen(.front)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertNotEqual(model.screen.step, .yours)
        XCTAssertEqual(asked.submitted.count, 1)
        if model.screen.step != .home { try await press("取消", in: model) }
        // A wrong PIN ends the card proof.
        try await press("更新島民證明", in: model)
        model.pinText = "999999"
        try await press(sign, in: model)
        at(.home, nil)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(asked.submitted.count, 1)
        // The card left when it may have had the PIN: typed again, and to no card by itself.
        try await press("更新島民證明", in: model)
        model.pinText = backend.pin
        let tapsBefore = card.taps
        card.nextSignsFail = [.dropped(.sent)]
        try await press(sign, in: model)
        at(.pin, nil)
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.taps, tapsBefore + 1)
        await Snapshot.save(model, as: "update-1-dropped")
        try await press("取消", in: model)
        // Another account than the screen said, and one more than it said: nothing is published.
        for answer in [cardHas("bob"), cardHas(nil, last: "alice")] {
            try await press("更新島民證明", in: model)
            asked.cardStateAnswer = answer
            model.pinText = backend.pin
            try await press(sign, in: model)
            asked.cardStateAnswer = nil
            XCTAssertEqual(model.screen.step, .accounts, "\(model.screen.texts)")
            XCTAssertEqual(asked.submitted.count, 1)
            try await press("取消", in: model)
        }
        // As the screen says: published as the card signs.
        try await press("更新島民證明", in: model)
        model.pinText = backend.pin
        let hold = asked.hold
        var during: [String] = []
        card.whileWaiting = { await Snapshot.save(model, as: "update-1-waiting") }
        card.onceAccepted = { await Snapshot.save(model, as: "update-1-signing") }
        asked.hold = { what in
            during.append(what)
            if what == "card-state" {
                await Snapshot.save(model, as: "update-1-checking")
                Snapshot.clear()
            }
            await hold?(what)
        }
        let pins = card.pinsReceived
        try await press(sign, in: model)
        asked.hold = hold
        at(.home, nil)
        XCTAssertEqual(card.pinsReceived, pins + 1)
        XCTAssertEqual(asked.submitted.count, 2)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertNotNil(keptStore.proof?.cardImage)
        XCTAssertEqual(keptStore.proof?.cardImageOf, keptStore.proof?.cardImageVersion, "the card put down is the new one")
        XCTAssertTrue(lands())
        await Snapshot.film(model, as: "update-2-home", at: [60, 200, 400, 520, 640, 780, 900, 1300])
        XCTAssertFalse(lands(), "once")
        XCTAssertEqual(model.screen.home.flatMap { home -> String? in if case .kept(let kept) = home { return kept.finished?.title } else { return nil } }, "島民證明更新好了")

        // 改帳號 ------------------------------------------------------------------
        try await start(.switchAccount, in: model)
        at(.accounts, (1, 4))
        await Snapshot.save(model, as: "switch-1-account")
        // As long as Threads has them, in one line.
        model.type("wonderful.morning_in_taiwan.wm", on: "threads")
        try await press("下一步", in: model)
        await Snapshot.save(model, as: "switch-2-sign-long")
        try await press("上一步", in: model)
        // Letters that go down.
        model.type("happy_alice", on: "threads")
        try await press("下一步", in: model)
        await Snapshot.save(model, as: "switch-2-sign-descends")
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        at(.pin, (2, 4))
        await Snapshot.save(model, as: "switch-2-sign")
        model.pinText = backend.pin
        try await press("感應卡片，開始簽署", in: model)
        at(.confirm, (3, 4))
        await Snapshot.save(model, as: "switch-3-confirm")
        await Snapshot.small(model, as: "switch-3-confirm-se")
        try await press("改成 @carol.tw", in: model)
        at(.hang, (4, 4))
        try await press("完成", in: model)
        XCTAssertEqual(asked.submitted.count, 3)

        // 停用, the next day: at most 3 records a day -------------------------------
        now = backend.start.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        // Another face, without a permit: the same as an update.
        let faces = try await HTTPBackend(site: backend.origin, publicFiles: backend.origin).faces()
        let face = try XCTUnwrap(Self.secondFace(faces))
        try await start(.face(face), in: model)
        at(.pin, nil)
        await Snapshot.save(model, as: "face-1-sign")
        await Snapshot.small(model, as: "face-1-sign-se")
        model.pinText = backend.pin
        try await press(sign, in: model)
        at(.home, nil)
        XCTAssertEqual(asked.submitted.count, 4)
        XCTAssertEqual(keptStore.proof?.face?.code, face)
        XCTAssertEqual(keptStore.proof?.cardImageOf, keptStore.proof?.cardImageVersion)
        await Snapshot.save(model, as: "face-2-home")
        // With the permit it gave, another face from the home screen: the card is put down with it, and nothing else is said.
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.step, .faces)
        let first = try XCTUnwrap(model.screen.faces?.tiles.first { $0.code != face }?.name)
        try await press(first, in: model)
        for _ in 0..<100 where model.screen.faces?.loading == true { try await Task.sleep(nanoseconds: 50_000_000) }
        Snapshot.clear()
        try await press("換成這一張", in: model)
        for _ in 0..<100 where model.screen.step == .faces { try await Task.sleep(nanoseconds: 50_000_000) }
        at(.home, nil)
        if case .kept(let home) = model.screen.home {
            XCTAssertNil(home.finished)
            XCTAssertEqual(home.image, keptStore.proof?.cardImage)
        }
        XCTAssertTrue(lands())
        await Snapshot.film(model, as: "face-3-home", at: [60, 300, 520, 900])
        await Snapshot.save(model, as: "face-3-home", after: 1200)
        // Left without another: nothing is put down.
        try await press("換一張卡面", in: model)
        try await press("上一步", in: model)
        XCTAssertFalse(lands())
        // Forgotten on this phone, and had again: the card had an account before, so the confirmation and then the home screen.
        keptForTried?.forget()
        XCTAssertTrue(model.screen.texts.contains("取得我的島民證明"), "\(model.screen.texts)")
        try await press("取得我的島民證明", in: model)
        try await press("開始感應", in: model)
        try await press("下一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片，開始簽署", in: model)
        at(.confirm, (4, 4))
        await Snapshot.save(model, as: "get-again-4-confirm")
        try await press("公開島民證明", in: model)
        at(.home, nil)
        XCTAssertEqual(asked.submitted.count, 5)
        XCTAssertNotNil(keptStore.proof?.cardImage)
        await Snapshot.save(model, as: "get-again-home")
        try await start(.withdraw, in: model)
        at(.pin, (1, 2))
        await Snapshot.save(model, as: "withdraw-1-sign")
        model.pinText = backend.pin
        try await press("感應卡片，開始簽署", in: model)
        at(.confirm, (2, 2))
        await Snapshot.save(model, as: "withdraw-2-confirm")
        await Snapshot.small(model, as: "withdraw-2-confirm-se")
        try await press(try XCTUnwrap(model.screen.buttons.last?.label), in: model)
        XCTAssertEqual(asked.submitted.count, 6)
        await Snapshot.save(model, as: "withdraw-3-done")
        print("the flow tried: \(during)")
    }

    /// A card that is not the one of the island proof kept: an update it signed is never made public, whatever the card has. On
    /// to its own island proof only by two buttons, and the one kept stays until that is done.
    func testAnUpdateSignedByAnotherCardPublishesNothing() async throws {
        tried = true
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        let new = FakeCard(certificates: backend.second.certificates, privateKey: backend.second.privateKey, pin: backend.pin)
        func at(_ step: Screen.Step, _ place: (Int, Int)? = nil, line: UInt = #line) {
            XCTAssertEqual(model.screen.step, step, "\(model.screen.texts)", line: line)
            XCTAssertEqual(model.screen.place, place.map { Route.Place(step: $0.0, of: $0.1) }, line: line)
        }
        /// Nothing was sent since the record number `count`, and the phone keeps the island proof it kept.
        func nothingSent(_ count: Int, _ kept: String?, line: UInt = #line) {
            XCTAssertEqual(asked.submitted.count, count, line: line)
            XCTAssertEqual(keptStore.proof?.shortID, kept, line: line)
            XCTAssertFalse(model.holdsPIN, line: line)
            XCTAssertEqual(model.pinText, "", line: line)
        }
        func sign(with other: FakeCard?) async throws {
            model.pinText = backend.pin
            card.nextTapFinds = other
            try await press("感應卡片，簽署並公開", in: model)
        }
        func get(with other: FakeCard?, typing account: String?) async throws {
            card.nextTapFinds = other
            try await press("開始感應", in: model)
            try await press("下一步", in: model)
            if let account { model.type(account, on: "threads") }
            try await press("下一步", in: model)
            model.pinText = backend.pin
            card.nextTapFinds = other
            try await press("感應卡片，開始簽署", in: model)
        }

        try await press("取得我的島民證明", in: model)
        try await get(with: nil, typing: "alice")
        try await press("公開島民證明", in: model)
        try await press("選這張卡面", in: model)
        for _ in 0..<100 where model.screen.step == .yours { try await Task.sleep(nanoseconds: 50_000_000) }
        XCTAssertFalse(model.screen.texts.contains("個人檔案上有舊的連結的話，請換成這一個。"), "\(model.screen.texts)")
        try await press("完成", in: model)
        let old = try XCTUnwrap(keptStore.proof?.shortID)
        nothingSent(1, old)

        // An expired certificate: no PIN to the card, and the way for a new one.
        let expired = FakeCard(certificates: backend.second.expired, privateKey: backend.second.privateKey, pin: backend.pin)
        try await press("更新島民證明", in: model)
        try await sign(with: expired)
        at(.read)
        XCTAssertEqual(expired.pinsReceived, 0)
        XCTAssertTrue(model.screen.texts.contains("如果換了新卡，請到設定按「我換了新的自然人憑證」。"), "\(model.screen.texts)")
        await Snapshot.save(model, as: "new-card-expired")
        nothingSent(1, old)
        try await press("取消", in: model)

        // The new card, which never had an island proof: stopped, for as long as it takes, and left.
        let faces = try await HTTPBackend(site: backend.origin, publicFiles: backend.origin).faces()
        let face = try XCTUnwrap(Self.secondFace(faces))
        for intent in [Intent.update, .face(face)] {
            try await start(intent, in: model)
            try await sign(with: new)
            at(.anotherCard)
            if intent == .update {
                await Snapshot.save(model, as: "new-card-3-another")
                await Snapshot.small(model, as: "new-card-3-another-se")
            }
            nothingSent(1, old)
            model.seen(.gone)
            pass(120)
            model.seen(.front)
            try await Task.sleep(nanoseconds: 1_500_000_000)
            at(.anotherCard)
            nothingSent(1, old)
            // The wrong card: the sign page again, its PIN typed again, and the screen says what it did.
            try await press("換一張卡片", in: model)
            at(.pin)
            nothingSent(1, old)
            XCTAssertFalse(model.holdsSignatures)
            if intent != .update { XCTAssertNotNil(model.screen.underWay) }
            try await press("取消", in: model)
            at(.home)
        }
        // Held for five minutes: over.
        try await press("更新島民證明", in: model)
        try await sign(with: new)
        at(.anotherCard)
        pass(CardProofFlow.heldSeconds + 1)
        model.seen(.front)
        at(.home)
        nothingSent(1, old)
        XCTAssertFalse(model.holdsSignatures)
        // The wrong card, and then the one kept: updated.
        try await press("更新島民證明", in: model)
        try await sign(with: new)
        try await press("換一張卡片", in: model)
        try await sign(with: nil)
        at(.home)
        nothingSent(2, old)

        // From the settings, given up at the confirmation: the old one stays.
        model.perform(.newCard)
        at(.newCard)
        await Snapshot.save(model, as: "new-card-2-means")
        await Snapshot.small(model, as: "new-card-2-means-se")
        try await press("取消", in: model)
        at(.home)
        model.perform(.newCard)
        try await press("用新卡取得島民證明", in: model)
        at(.card, (1, 6))
        try await get(with: new, typing: nil)
        at(.confirm, (4, 6))
        XCTAssertTrue(model.screen.texts.contains("@alice"), "the account it had, filled in: \(model.screen.texts)")
        nothingSent(2, old)
        try await press("取消", in: model)
        nothingSent(2, old)

        // From the update: the confirmation, which waits; back; and given up.
        for givenUp in [true, false] {
            try await press("更新島民證明", in: model)
            try await sign(with: new)
            let taps = new.taps
            try await press("用這張卡取得島民證明", in: model)
            at(.confirm, (4, 6))
            if givenUp { await Snapshot.save(model, as: "new-card-4-confirm") }
            pass(120)
            try await Task.sleep(nanoseconds: 1_500_000_000)
            at(.confirm, (4, 6))
            nothingSent(2, old)
            try await press("上一步", in: model)
            at(.anotherCard)
            try await press("用這張卡取得島民證明", in: model)
            at(.confirm, (4, 6))
            nothingSent(2, old)
            XCTAssertEqual(new.taps, taps, "no other tap")
            if givenUp {
                try await press("取消", in: model)
                at(.home)
                nothingSent(2, old)
            }
        }
        try await press("公開島民證明", in: model)
        at(.yours, (5, 6))
        let its = try XCTUnwrap(keptStore.proof?.shortID)
        XCTAssertNotEqual(its, old)
        nothingSent(3, its)
        for _ in 0..<100 where model.screen.faces?.image == nil { try await Task.sleep(nanoseconds: 50_000_000) }
        try await press("選這張卡面", in: model)
        for _ in 0..<100 where model.screen.step == .yours { try await Task.sleep(nanoseconds: 50_000_000) }
        at(.hang, (6, 6))
        XCTAssertTrue(model.screen.texts.contains("個人檔案上有舊的連結的話，請換成這一個。"), "\(model.screen.texts)")
        await Snapshot.save(model, as: "new-card-6-hang")
        try await press("完成", in: model)
        XCTAssertEqual(keptStore.proof?.account, "alice")

        // Another card that has an island proof, of the same account too: the accounts as that card has them.
        for intent in [Intent.update, .face(face)] {
            try await start(intent, in: model)
            try await sign(with: nil)
            at(.accounts, model.screen.place.map { ($0.step, $0.of) })
            nothingSentButPIN(3, its)
            if intent == .update { await Snapshot.save(model, as: "new-card-has-one") }
            try await press("取消", in: model)
            nothingSent(3, its)
        }
        func nothingSentButPIN(_ count: Int, _ kept: String?, line: UInt = #line) {
            XCTAssertEqual(asked.submitted.count, count, line: line)
            XCTAssertEqual(keptStore.proof?.shortID, kept, line: line)
        }
        // The new one as any other day.
        try await press("更新島民證明", in: model)
        try await sign(with: new)
        at(.home)
        nothingSent(4, its)
    }

    private static func secondFace(_ faces: Data) -> String? {
        ((try? JSONSerialization.jsonObject(with: faces)) as? [String: Any])?["faces"].flatMap { $0 as? [[String: Any]] }?.dropFirst().first?["code"] as? String
    }

    private func items(on screen: Screen) -> [Item] {
        for case .items(let items) in screen.blocks { return items }
        return []
    }

    // The four kinds, one card ------------------------------------------------------

    /// A first declaration, a card proof again, a switch and a withdrawal,
    /// in that order: the proof log then holds `first`, `refresh`, `switch`,
    /// `withdraw` on Threads. The last three are on the next day: the back
    /// end writes at most 3 records of a card a day. Each is started where a
    /// cardholder starts it (#736, 定了的, 9 to 14), and goes through the
    /// screens of that route.
    func testACardDeclaresComesAgainSwitchesAndWithdraws() async throws {
        try await backend.setClock(now)
        // Card proofs stopped and taken again (#394, #402): the first declaration is the card proof that goes through after.
        try await cardProofsStopped()
        try await declares()
        try await comesAgain()
        try await changesTheFaceFromTheHomeScreen()
        now = backend.start.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        try await updatesFromTheHomeScreen()
        try await switchesWithAnotherCardInTheWay()
        // What the phone keeps of the card before it withdraws.
        let before = keptStore.proof
        try await withdraws()
        try await updatesACardThatDeclaresNothing(keeping: before)
        ownTimeChecked()
        countsChecked()
    }

    /// The app's own time (#880, #911): from each submission's answer to its last request for the card, and from the image's
    /// answer to the screen. What the server and the drawing take is in none of it. What else this machine does can only add to
    /// it, so the shortest tells the app's: an app that waits longer each time does in the shortest too. Of those that ask for
    /// the image: the others would be the shortest of an app that is late with the image. The first has a limit of its own, in
    /// `declares`.
    private func ownTimeChecked() {
        func said(_ ms: KeyPath<Asking, Double?>) -> String {
            askings.map { ($0.image ? "" : "without the image ") + ($0[keyPath: ms].map { String(format: "%.0f", $0) } ?? "never") }.joined(separator: ", ")
        }
        print("#880 iOS: asked for the card after the submission's answer, in ms: \(said(\.askedMs))")
        print("#880 iOS: showed its image after it came, in ms: \(said(\.shownMs))")
        XCTAssertEqual(askings.count, 5, "five card proofs ended in 你的島民證明")
        let withImage = askings.filter(\.image)
        XCTAssertGreaterThanOrEqual(withImage.count, 3, "asked for the image: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.askedMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.shownMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.shownMs))")
    }

    /// What the counts of the four card proofs say (#434; spec/counts.md): every count is the iOS app's, with the members
    /// of the table only and nothing of the card or the accounts; each card proof that was done sent every step once and
    /// the three durations, and did not stop; the card proofs stopped sent server_paused, another card at a tap other_card;
    /// 複製連結 pressed after the first card proof was done one count; every record sent carried the card
    /// proof device ID the counts carry.
    private func countsChecked() {
        let members: Set<String> = ["client", "event", "step", "reason", "action", "tap", "took", "device_id", "attempt_id", "os_version", "app_version", "model"]
        XCTAssertFalse(countsSent.isEmpty)
        for count in countsSent {
            XCTAssertEqual(count["client"], "ios")
            XCTAssertTrue(Set(count.keys).isSubset(of: members), "\(count)")
            XCTAssertNotNil(count["os_version"], "the system's version: \(count)")
            XCTAssertNotNil(count["model"].flatMap { $0.range(of: #"^[A-Za-z0-9 \-_.,()+]{1,32}$"#, options: .regularExpression) }, "the model: \(count)")
            for never in ["alice", "bob", "carol", backend.pin, "測試用戶"] {
                XCTAssertFalse(count.values.contains { $0.contains(never) }, "\(never) in \(count)")
            }
        }
        var attempts: [String: [[String: String]]] = [:]
        var order: [String] = []
        for count in countsSent {
            let id = count["attempt_id"] ?? ""
            if attempts[id] == nil { order.append(id) }
            attempts[id, default: []].append(count)
        }
        for counts in attempts.values { XCTAssertEqual(Set(counts.map { $0["device_id"] }).count, 1) }
        let steps = ["open", "read", "config", "pin", "challenge", "certificates", "certificate", "crl", "tree", "circuit", "engine", "checked", "scope_signed", "code_signed", "state", "chosen", "confirmed", "proved", "done"]
        let done = order.compactMap { attempts[$0] }.filter { $0.contains { $0["event"] == "step" && $0["step"] == "done" } }
        XCTAssertEqual(done.count, 6)
        for counts in done {
            let reached = counts.filter { $0["event"] == "step" }.compactMap { $0["step"] }
            // `open` is step 1's: a card proof begun again while step 1 stayed has none of its own.
            let expected = reached.first == "open" ? steps : steps.filter { $0 != "open" }
            // In the order of one tap (spec/counts.md, step): the PIN before the card, the checks that need the network after it.
            XCTAssertEqual(reached, expected)
            XCTAssertEqual(Set(counts.filter { $0["event"] == "duration" }.compactMap { $0["step"] }), ["crl", "tree", "proved"])
            XCTAssertFalse(counts.contains { $0["event"] == "stop" })
        }
        let said = Set(countsSent.compactMap { c -> String? in
            guard let event = c["event"], event == "stop" || event == "retry" else { return nil }
            return "\(event):\(c["reason"] ?? "")"
        })
        // Stopped (#394), another card at a tap, and too many people (#420): the start turned away twice, the card's state,
        // the challenge and the record turned away once each, and the record sent again.
        for expected in ["stop:server_paused", "retry:other_card", "stop:server_busy", "stop:server_rate_limited", "retry:server_busy", "retry:server_rate_limited"] {
            XCTAssertTrue(said.contains(expected), "\(expected) not in \(said)")
        }
        XCTAssertTrue(countsSent.contains { $0["event"] == "action" && $0["action"] == "resubmit" })
        // After the first card proof was done, 複製連結 of 放到 Threads 個人檔案: one, under its attempt ID, after its step
        // done. Sharing is the home screen's, of no card proof: none (spec/counts.md, "Actions of a card proof").
        let after = countsSent.filter { $0["event"] == "action" && $0["action"]?.hasPrefix("done_") == true }
        XCTAssertEqual(after.map { $0["action"] }, ["done_copy_link"])
        let first = done.first { $0.contains { $0["attempt_id"] == after.first?["attempt_id"] } } ?? []
        let doneAt = first.firstIndex { $0["event"] == "step" && $0["step"] == "done" }
        XCTAssertNotNil(doneAt)
        for count in after { XCTAssertGreaterThan(first.firstIndex(of: count) ?? -1, doneAt ?? Int.max, "\(count)") }
        let ids = Set(countsSent.compactMap { $0["device_id"] })
        XCTAssertEqual(ids.count, 1, "\(countsSent.enumerated().filter { $0.element["device_id"] != countsSent.first?["device_id"] }.map { "\($0.offset)/\(countsSent.count): \($0.element)" })")
        let records = submitted + (asked?.submitted ?? [])
        XCTAssertGreaterThanOrEqual(records.count, 6)
        for body in records {
            let sent = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            XCTAssertEqual(sent?["device_id"] as? String, ids.first)
        }
    }

    /// The first time: the six screens, then the home screen with the card (#736, 定了的, 9).
    private func declares() async throws {
        // As the app starts: the screen is drawn, and nothing has been pressed.
        let model = makeModel(opened: false, keeping: true)
        XCTAssertEqual(asked.configRequests, 0)
        await Snapshot.save(model, as: "1-before")
        // Asked as the screen appears, which a busy machine is slow to do.
        for _ in 0..<100 where asked.configRequests == 0 { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertEqual(asked.configRequests, 1, "the app asks for config when it opens, before any card is read")
        XCTAssertEqual(model.screen.step, .home)
        // The home screen, in the place of step 1: nothing is kept on this phone yet.
        let appSay = Copy.bundled("app")
        XCTAssertEqual(model.screen.texts, [
            "在 Threads 上",
            "證明你是台灣人",
            appSay("home.lede"),
            "取得我的島民證明",
            "需要自然人憑證的實體卡片和 PIN 碼",
            appSay("home.picture_told"),
            "為什麼一定要實體的卡片？",
            "實體卡片簽章在卡片裡完成，卡片效期約 5 ~ 8 年。",
            "行動自然人憑證簽章依賴內政部伺服器，而且每年會更換金鑰，不適合作為島民證明使用。",
            "還沒有自然人憑證，怎麼申辦？",
            "滿 18 歲，未受監護宣告，本人攜帶身分證到戶政事務所臨櫃申辦，當場拿到卡片，費用 250 元。",
            "找附近的戶政事務所",
            "內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）",
            "島民證明不是 Threads 或政府發的認證。",
            "常見問題",
            "隱私權說明",
        ])
        // The two ways to a card: the phone's map, and MOICA's page on applying. Nothing of the app goes with them.
        try await press("找附近的戶政事務所", in: model)
        XCTAssertEqual(opened.last?.absoluteString.removingPercentEncoding, "https://maps.apple.com/?q=戶政事務所")
        try await press("內政部憑證管理中心：怎麼申辦自然人憑證（moica.nat.gov.tw）", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://moica.nat.gov.tw/rac.html")
        // The site's two pages at the end of the screen.
        model.perform(.openFAQ)
        XCTAssertEqual(opened.last?.path, "/faq")
        model.perform(.openPrivacy)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .home)

        try await press("取得我的島民證明", in: model)
        // The account first: nothing is known of the card. The first screen: 取消, and no 上一步.
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "填上你的 Threads 帳號。",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "下一步",
            "取消",
        ])
        await Snapshot.save(model, as: "4-accounts")
        // Nothing typed, then an account that is not in Threads' format.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        model.type("alice!", on: "threads")
        for button in ["下一步", "預覽"] {
            try await press(button, in: model)
            XCTAssertEqual(model.screen.step, .accounts)
            XCTAssertTrue(model.screen.texts.contains("帳號只能用英文小寫、數字、句點和底線，最多 30 個字。"), button)
        }
        // As a cardholder would type it: the app tidies it.
        model.type("@Alice", on: "threads")
        try await press("預覽", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 6))
        // 上一步: the account as it was typed, and the PIN typed so far gone.
        model.pinText = "12"
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "@Alice")
        XCTAssertFalse(model.holdsPIN)
        try await press("下一步", in: model)
        // What stays on the phone: the project owner's words, as the copy has them. Nothing of a card, which was not read yet.
        let stays = Copy(json: try Repository.data("design/copy/card-proof.json"))("app_pin.stays")
        XCTAssertEqual(model.screen.texts, [
            "輸入 PIN 碼",
            "PIN 碼",
            "感應之後，你會先看到要公開的內容；按下確認之前，不會公開任何東西。",
            stays,
            "上一步",
            "下一步",
        ])
        await Snapshot.save(model, as: "3-pin")

        // Without a PIN there is no way on.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))

        try await toRead(model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertEqual(model.screen.texts, [
            "感應卡片",
            "按「感應卡片」，再把自然人憑證平貼在手機背面的上方，不要移動，直到畫面說可以拿開。",
            // The demonstration of where the card goes: what VoiceOver reads in its place, and its button. It plays
            // as the step comes up.
            "示範：手機正面朝你，不用翻面。把自然人憑證貼到手機背面的上方，停住不動。",
            "停止播放",
            // The buttons right under it; no list until "感應卡片" is pressed (#738).
            "上一步",
            "感應卡片",
        ])

        // Its button stops it, at rest with the card in place, and then plays it again; its three rounds over, as
        // the picture tells it, it is at rest again.
        XCTAssertEqual(senseDemonstration(on: model.screen)?.description, Copy.bundled()("app_demo.sense_iphone"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
        try await press("停止播放", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.replay"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.played, true)
        try await press("再看一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.stop"))
        model.perform(.stopDemo)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        try await press("再看一次", in: model)
        // 上一步: the PIN is still in its field, to be corrected.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.pinText, backend.pin)
        try await press("下一步", in: model)
        XCTAssertEqual(card.taps, 0, "no card before 感應卡片")
        XCTAssertEqual(asked.asked["challenges"], 1, "the challenge was asked for at the start")

        // The card signs both at this tap; with the card away, the checks that need the network, then its state, which the
        // account typed fits: the confirmation, by itself.
        let states = asked.asked["card-state", default: 0]
        let hold = asked.hold
        var during: Screen?
        asked.hold = { [unowned model] what in
            if what == "card-state" {
                during = model.screen
                XCTAssertEqual(model.pinText, "", "the field is empty once the card has signed")
                await Snapshot.save(model, as: "2-read")
            }
            await hold?(what)
        }
        try await press("感應卡片", in: model)
        asked.hold = hold
        let running = try XCTUnwrap(during, "the card's state was asked for")
        XCTAssertEqual(running.texts, [
            "感應卡片",
            "可以把卡片拿開了。",
            "讀取卡片", "完成",
            "檢查卡片", "完成",
            "確認這張卡片沒有被停用", "完成",
            "查這張卡片現在對應的 Threads 帳號", "進行中……",
        ])
        checkAgainstTheCopy(running, file: #filePath, line: #line)
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(card.pinsReceived, 1, "the PIN went to the card once, for both signatures")
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted, [], "nothing is sent before the confirmation")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        let shortID = try shortID(on: model.screen)
        let today = CardProofFlow.dateInTaiwan(now)
        XCTAssertEqual(model.screen.texts, [
            "確認",
            "按下後，會公開這一句：",
            "有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人",
            "\(today)・島民編號 \(shortID) 開頭",
            "公開之後無法刪除。之後改了帳號或停用島民證明，這次的紀錄也會留著，任何人都看得到。",
            "不會公開你的姓名、身分證字號，也看不出是哪一張自然人憑證。",
            "送出前，請先閱讀隱私權說明。",
            "上一步",
            "取得島民證明",
            "取消",
        ])
        XCTAssertFalse(model.holdsPIN, "no tap follows: the PIN is gone")
        XCTAssertTrue(model.holdsSignatures, "the signatures wait for the confirmation")
        await Snapshot.save(model, as: "5-confirm")
        // The privacy statement, in the browser; the card proof stays where it is.
        try await press("隱私權說明", in: model)
        XCTAssertEqual(opened.last?.path, "/privacy")
        XCTAssertEqual(model.screen.step, .confirm)

        Answers.slow = true
        defer { Answers.slow = false }
        try await press("取得島民證明", in: model)
        // 你的島民證明: the card as the server draws it, a row of faces, nothing chosen yet (#729).
        XCTAssertEqual(model.screen.place, Route.Place(step: 5, of: 6))
        try await until("the card and the row's thumbnails") {
            model.screen.faces?.image != nil && model.screen.faces?.tiles.count == 2 && model.screen.faces?.tiles.allSatisfy { $0.thumbnail != nil } == true && askings.first?.shownMs != nil
        }
        Answers.slow = false
        let first = try XCTUnwrap(askings.first)
        XCTAssertEqual(Answers.thumbnails, first.thumbnailsBefore, "the row's thumbnails, all on the screen, came before the submission's answer: none after it")
        XCTAssertTrue(first.image)
        XCTAssertLessThan(first.askedMs ?? .infinity, Asking.firstLimitMs, "the first time: the card was asked for soon after the submission's answer")
        XCTAssertLessThan(first.shownMs ?? .infinity, Asking.firstLimitMs, "the first time: the card was shown soon after its image came")
        try await yoursPicksAFace(model)
        // The link, to hang on the profile: the last screen.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 6, of: 6))
        let link = "\(try XCTUnwrap(backend.origin.host))/p/\(shortID)"
        XCTAssertEqual(model.screen.texts, [
            "放到 Threads 個人檔案",
            "把連結貼到個人檔案，大家就看得到。",
            link,
            "複製連結", "打開 Threads",
            "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。",
            "播放教學",
            "按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了",
            "完成",
        ])
        await Snapshot.save(model, as: "6-hang")
        // The demonstration, with this card's account and the address of its page. It does not start
        // by itself: 播放教學 plays it, then its button stops it, at its last frame, and plays it again.
        let demo = try XCTUnwrap(demonstration(on: model.screen))
        XCTAssertEqual(demo.account, "@alice")
        XCTAssertEqual(demo.link, link)
        XCTAssertEqual(demo.description, Copy.bundled()("app_demo.hang"))
        XCTAssertEqual(demonstration(on: model.screen)?.played, false)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        try await press("播放教學", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.stop"))
        try await press("停止播放", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, Copy.bundled()("app_demo.replay"))
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(demonstration(on: model.screen)?.played, true, "at its last frame")
        try await press("再看一次", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, true)
        // Its end, as the picture tells it.
        model.perform(.stopDemo)
        XCTAssertEqual(demonstration(on: model.screen)?.control.label, "再看一次")

        // When it opened; then the start's, which has the mark of one, and whose answer is the card proof's (docs/api/card-proof.md, `config`).
        XCTAssertEqual(asked.configRequests, 1, "the app asked for config when it opened, and not again without the mark")
        XCTAssertEqual(asked.startRequests, 1, "取得我的島民證明 asked for config with the mark of a start, once")
        XCTAssertEqual(asked.asked["challenges"], 1, "one challenge")
        // The card was tapped once and signed twice, its state was asked for once and one record sent; nothing is held any more.
        XCTAssertEqual(card.taps, 1, "no tap after the confirmation")
        XCTAssertEqual(card.signatures, 2)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)

        // The link, copied whole; the card's page, in the browser; the account on Threads.
        let address = backend.origin.appendingPathComponent("p").appendingPathComponent(shortID)
        try await press("複製連結", in: model)
        XCTAssertEqual(copied, [address.absoluteString])
        XCTAssertTrue(model.screen.texts.contains("已複製"))
        let (page, response) = try await URLSession.shared.data(from: address)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        let html = String(decoding: page, as: UTF8.self)
        XCTAssertTrue(html.contains("@alice"), "the card's page lists the account")
        // The card's ordinal as its page writes it: the proof log's, which the answer to the submission gave the app.
        let ordinal = try XCTUnwrap(
            html.range(of: #"(?<=<p class="card-ordinal">第 )[0-9,]+(?= 張</p>)"#, options: .regularExpression).map { String(html[$0]) },
            "the card's page writes its ordinal")
        // The version of its link preview, as its page writes it: the proof log's, which the answer gave the app.
        let version = try XCTUnwrap(
            html.range(of: #"(?<=/\#(shortID)/card\.png\?v=)[0-9a-f]+(?=">)"#, options: .regularExpression).map { String(html[$0]) },
            "the card's page has an image of its own")
        try await press("打開 Threads", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")

        // What was pressed since left the demonstration at its last frame.
        XCTAssertEqual(demonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(demonstration(on: model.screen)?.played, true)

        // Done: the home screen, with the card. Only the home screen asks about the reminder, and the card is tapped no more.
        try await press("完成", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(scheduleOpened, 0)
        XCTAssertNil(reminderStore.kept)
        XCTAssertEqual(notifier.asked, 0, "the system was not asked for notifications")
        XCTAssertEqual(card.taps, 1)
        try await theHomeScreenKeepsIt(model, shortID: shortID, ordinal: ordinal, version: version)
    }

    /// Once the card proof is done, the phone keeps its card page and asks the server for its image, the short ID in the
    /// requests' bodies (ADR-0016); the home screen shows it. Opened again, the app asks nothing of it until pulled down.
    private func theHomeScreenKeepsIt(_ model: CardProofModel, shortID: String, ordinal: String, version: String) async throws {
        for _ in 0..<100 where keptStore.proof?.cardImage == nil { try await Task.sleep(nanoseconds: 100_000_000) }
        let kept = try XCTUnwrap(keptStore.proof)
        XCTAssertEqual(kept.shortID, shortID)
        XCTAssertEqual(kept.account, "alice")
        XCTAssertEqual(kept.ordinal.map { Screens.thousands($0) }, ordinal)
        XCTAssertEqual(kept.cardImageVersion, version)
        XCTAssertEqual(kept.cardImageOf, version)
        XCTAssertEqual(kept.cardImage?.prefix(8), Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
        // Once the card proof was done; the face chosen was kept with the answer's version and its preview, nothing more asked.
        XCTAssertEqual(pagesAsked.sorted(), ["card-image", "card-page"], "each once, at the same time")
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
        try await press("分享到 Threads", in: model)
        let composer = try XCTUnwrap(opened.last.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) })
        XCTAssertEqual("\(composer.scheme ?? "")://\(composer.host ?? "")\(composer.path)", "https://www.threads.com/intent/post")
        XCTAssertEqual(composer.queryItems, [URLQueryItem(name: "text", value: text)])
        XCTAssertEqual(shared, [], "Threads's composer is not the share sheet")
        try await press("用其他 app 分享", in: model)
        XCTAssertEqual(shared, [text])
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
        XCTAssertEqual(pagesAsked.count, 2, "opening asks nothing of the island proof kept")
        await again.refreshKept()
        XCTAssertEqual(pagesAsked.dropFirst(2), ["card-page"], "the image's version is the same: not asked for again")
        XCTAssertEqual(keptStore.proof, kept)
    }

    /// 你的島民證明 after the first declaration (#729): the card the server drew, the row of faces as the server gives it,
    /// and 看全部 to the page of faces, its categories as the server gives them. A face pressed is the one chosen (#879),
    /// with the permit the record's answer gave: of several, the last one only, and 下一步 waits for it.
    private func yoursPicksAFace(_ model: CardProofModel) async throws {
        try await until("the faces and the card's image") {
            model.screen.faces?.tiles.count == 2 && model.screen.faces?.image != nil && keptStore.proof?.cardImage != nil
        }
        let faces = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(faces.kind, .yours)
        XCTAssertEqual(model.screen.texts.first, "你的島民證明")
        XCTAssertEqual(faces.pick, "選一張卡面")
        XCTAssertEqual(faces.tiles.map(\.name), ["測試卡面甲", "測試卡面乙"])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"])
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") })
        await Snapshot.save(model, as: "yours")

        // 看全部: the page, the card on top, the server's categories as it gives them, the first one chosen (the
        // server's own, 熱門, comes before app-backend.ts's two, #899); a face pressed is only previewed (#1001):
        // 上一步 goes back without it, 換成這一張 with it.
        try await press("看全部", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .page)
        let (body, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("api/v1/faces"))
        let list = try XCTUnwrap(FaceList(body))
        XCTAssertEqual(list.categories.suffix(2).map(\.name), ["第一類", "第二類"])
        XCTAssertEqual(model.screen.faces?.categories.map(\.label), list.categories.map(\.name))
        XCTAssertEqual(model.screen.faces?.category, 0)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), list.categories.first?.faces)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
        XCTAssertEqual(model.screen.buttons.last?.enabled, false, "nothing previewed yet")
        try await press("第二類", in: model)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.name), ["測試卡面乙"])
        try await press("測試卡面乙", in: model)
        await Snapshot.save(model, as: "faces")
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertFalse(facesAsked.contains { $0.hasPrefix("card-face") }, "left: nothing chosen")
        try await press("看全部", in: model)
        try await press("第一類", in: model)
        try await press("測試卡面甲", in: model)
        try await press("換成這一張", in: model)
        try await until("你的島民證明, the server having the face") { model.screen.faces?.kind == .yours }
        XCTAssertEqual(model.screen.faces?.tiles.map(\.picked), [true, false], "the face chosen there")
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }, ["card-face test-dark"])

        // A face of the row, and 看全部 before it was sent: sent first, and the one 使用中 there is the server's.
        try await press("測試卡面乙", in: model)
        try await press("看全部", in: model)
        try await until("the row's face chosen") { keptStore.proof?.face?.code == "test-light" && model.screen.buttons.first?.enabled == true }
        try await press("第二類", in: model)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.badge), ["使用中"])
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [true, false])
        try await press("上一步", in: model)

        // Another pressed: the card the server drew with it, its name under it.
        try await press("測試卡面甲", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面甲\u{3000}島民證明提供")
        XCTAssertEqual(model.screen.faces?.tiles.first?.picked, true)
        XCTAssertTrue(facesAsked.contains("face-preview test-dark"))
        try await press("下一步", in: model)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }, ["card-face test-dark", "card-face test-light", "card-face test-dark"], "each once")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-dark")
    }

    /// The app as it starts again: what the phone keeps goes through the file the app keeps it in, and a new model reads it.
    private func startedAgain() throws -> CardProofModel {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        FileKeptProofStore(directory: directory).save(try XCTUnwrap(keptStore.proof))
        keptStore = MemoryKeptProofStore(try XCTUnwrap(FileKeptProofStore(directory: directory).load()))
        return makeModel(keeping: true)
    }

    /// From the home screen, with no card at hand (#900, #902). The app started again, with the permit the phone kept:
    /// 換一張卡面, a face pressed, 換成這一張, and the server has it, of a request with the permit and the face alone; no
    /// card is tapped, no PIN typed. Three months on by the phone's clock, the permit is deleted and the page offers
    /// 更新島民證明後換上, which asks for the PIN and taps the card, and goes to the confirmation without the accounts, each screen saying which face; once
    /// the record is written the face is chosen with the new permit, and 你的島民證明 shows it. The permit of before that
    /// record, as a phone that did not do it would still keep it, is refused: deleted, and the page offers the update,
    /// where the card's records today are the limit: the page says so before the card is read (#736, 定了的, 22 and 23).
    private func changesTheFaceFromTheHomeScreen() async throws {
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
            XCTAssertEqual(model.screen.faces?.kind, .page)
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
        let (drawn, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))
        XCTAssertTrue(String(decoding: drawn, as: UTF8.self).contains("卡面：測試卡面甲"))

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
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertNil(keptStore.proof?.facePermit, "past its moment: not kept")
        XCTAssertEqual(keptStore.proof?.shortID, shortID)
        try await press("上一步", in: model)

        // No permit: the page asks the day's records once, a face is only previewed, and its button is the update.
        model = try startedAgain()
        while let work = model.work { await work.value }
        asked = pagesAsked.count
        try await press("換一張卡面", in: model)
        try await until("the list and the card's records today") { model.screen.faces?.tiles.isEmpty == false && pagesAsked.count > asked }
        XCTAssertEqual(pagesAsked[asked], "card-page")
        let faces = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(faces.kind, .page)
        XCTAssertEqual(faces.caption, "測試卡面甲\u{3000}島民證明提供")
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
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 4))
        XCTAssertEqual(model.screen.underWay?.texts, ["換成「測試卡面乙」", "島民證明上的簽署日期也會更新成今天。"])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["下一步"], "the first screen: no 上一步")
        try await toRead(model)
        XCTAssertEqual(model.screen.underWay?.texts.first, "換成「測試卡面乙」")
        try await press("感應卡片", in: model)
        // The card declares @alice, the account the phone keeps: what was pressed, and the confirmation.
        XCTAssertEqual(card.taps, taps + 1, "one tap")
        XCTAssertEqual(model.screen.underWay?.texts.first, "換成「測試卡面乙」")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4))
        XCTAssertEqual(card.taps, taps + 1, "none after the confirmation")
        XCTAssertEqual(self.asked.asked["card-state"], 1)
        XCTAssertEqual(self.asked.submitted.count, 1)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.last, "card-face test-light")
        XCTAssertNil(model.screen.faces?.notChanged)
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供")
        XCTAssertEqual(keptStore.proof?.face?.code, "test-light")
        let newer = try XCTUnwrap(keptStore.proof?.facePermit, "the update's permit is the one kept now")
        XCTAssertNotEqual(newer, earlier)

        // 換一張卡面 in place of the row, and 完成: the card had an account before (#1002).
        XCTAssertNil(model.screen.faces?.pick)
        XCTAssertEqual(model.screen.faces?.tiles, [])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["完成"])
        await Snapshot.save(model, as: "yours-updated")

        // With the permit, 換成這一張 chooses, once each time, and 你的島民證明 shows it; no card is read.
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
            try await until("the face chosen") { whileChoosing == nil && keptStore.proof?.face?.code == code && model.screen.faces?.kind == .yours }
            XCTAssertEqual(model.screen.faces?.kind, .yours)
            XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.dropFirst(before), ["card-face \(code)"])
            XCTAssertEqual(model.screen.faces?.caption, "\(name)\u{3000}島民證明提供")
            XCTAssertEqual(keptStore.proof?.face?.code, code)
        }
        XCTAssertEqual(card.taps, tapsWithPermit)

        // The permit's time runs out with the page up: a face pressed draws the page as it is without one, and
        // is only previewed; back on 你的島民證明 it is let go.
        try await press("換一張卡面", in: model)
        XCTAssertEqual(model.screen.buttons.last?.label, "換成這一張")
        try await press("第一類", in: model)
        now = Date(timeIntervalSince1970: TimeInterval(newer.expires))
        let tapsBefore = card.taps
        let choices = facesAsked.filter { $0.hasPrefix("card-face") }.count
        try await press("測試卡面甲", in: model)
        try await until("the preview") { model.screen.faces?.loading == false }
        XCTAssertEqual(model.screen.faces?.kind, .page)
        XCTAssertEqual(model.screen.buttons.last?.label, "更新島民證明後換上")
        XCTAssertEqual(card.taps, tapsBefore)
        XCTAssertEqual(facesAsked.filter { $0.hasPrefix("card-face") }.count, choices, "no permit: nothing chosen")
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.faces?.caption, "測試卡面乙\u{3000}島民證明提供", "let go")
        now = today
        deviceIDStored = device
        try await press("完成", in: model)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the home screen: \(model.screen.texts)") }
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        // The card's page has the face; the link shared has its image's version.
        // Not the copy fetched after the first declaration: no cache.
        let (page, _) = try await URLSession(configuration: .ephemeral).data(from: backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))
        XCTAssertTrue(String(decoding: page, as: UTF8.self).contains("卡面：測試卡面乙"))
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

    /// Waits for what the model does without a button: a request it made by itself.
    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertTrue(condition(), what)
    }

    /// A phone that keeps no island proof, with a card that has @alice, and @bob typed for 取得我的島民證明: not what was
    /// pressed, so the accounts as the card has them, and nothing sent. 更新島民證明 there is another list than the one the
    /// card signed: another tap, with the PIN kept, and the confirmation. No link to hang, and the phone keeps the card.
    private func comesAgain() async throws {
        keptStore = MemoryKeptProofStore()
        let model = makeModel(keeping: true)
        let (taps, signatures, pins) = (card.taps, card.signatures, card.pinsReceived)
        // Too many people on the way (#420): step 1, the start's config, the challenge, and the card's state turned away.
        try await tooManyToTheList(model)
        // The account is not typed again: the main button is the card proof again. Each of the two lists was not signed.
        XCTAssertEqual(model.screen.texts, [
            "你的 Threads 帳號",
            "這張卡片現在對應：",
            "@alice",
            "上次用自然人憑證簽署：今天",
            "更新島民證明",
            "帳號不變，把島民證明上的簽署日期更新成今天。",
            "按下之後，要再感應一次卡片。",
            "改成別的帳號",
            "停用 @alice 的島民證明",
            "按下之後，要再感應一次卡片。",
            "取消",
        ])
        XCTAssertNil(typed(in: model), "no field")
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(asked.submitted, [])
        XCTAssertTrue(model.holdsPIN, "for the tap another list takes")
        await Snapshot.save(model, as: "4-declared")

        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.taps - taps, 2, "the list had not been signed")
        XCTAssertEqual(card.signatures - signatures, 3)
        XCTAssertEqual(card.pinsReceived - pins, 2, "the PIN was not typed again")
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明"])
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 5))
        // Back: the screen the button was pressed on, whose list is the one signed now.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在對應："))
        XCTAssertEqual(model.screen.texts.filter { $0 == "按下之後，要再感應一次卡片。" }.count, 1, "under 停用 only")
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.taps - taps, 2, "signed already: no tap")

        // The reminder is on, as a cardholder who turned it on the last time has it.
        await reminders.turnOn(interval: .weeks12, time: .evening)
        // The record turned away (#420): sent again, with no card.
        try await tooManyAtTheSubmission(model, button: "更新島民證明")
        // Set again from today, as last chosen.
        XCTAssertEqual(reminderStore.kept, ReminderSettings(interval: .weeks12, time: .evening, next: Day(now).adding(days: 84)))
        // 你的島民證明, and 完成 with no face picked: nothing chosen, and the home screen: the account has not changed, so
        // there is no link to hang.
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertEqual(model.screen.place, Route.Place(step: 5, of: 5))
        let asksOfFaces = { self.facesAsked.filter { $0.hasPrefix("card-face") || $0.hasPrefix("face-preview") }.count }
        let before = asksOfFaces()
        XCTAssertNotNil(model.screen.faces?.change)
        try await press("完成", in: model)
        XCTAssertEqual(asksOfFaces(), before, "no face picked, none chosen nor drawn")
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        XCTAssertEqual(keptStore.proof?.account, "alice", "the phone keeps it now")
        // Its face, chosen on the other phone, comes with the card's page and its image.
        try await until("the kept proof's face and image") { keptStore.proof?.face != nil && keptStore.proof?.cardImage != nil }
    }

    /// 更新島民證明 of the home screen: four screens, with no step 4 and no link to hang (#736, 定了的, 10). 上一步 of step 5
    /// leads to what the card declares all the same.
    private func updatesFromTheHomeScreen() async throws {
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        var went: [Screen.Step] = []
        func at(_ step: Screen.Step, _ place: Route.Place?) {
            XCTAssertEqual(model.screen.step, step)
            XCTAssertEqual(model.screen.place, place, "\(step)")
            went.append(model.screen.step)
        }
        try await press("更新島民證明", in: model)
        at(.pin, Route.Place(step: 1, of: 4))
        try await toRead(model)
        at(.read, Route.Place(step: 2, of: 4))
        try await press("感應卡片", in: model)
        at(.confirm, Route.Place(step: 3, of: 4))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明"])
        await Snapshot.save(model, as: "5-update")
        let firstSubmitted = asked.submitted.count
        // Back: what can be done with the card, as when the phone keeps nothing of it; and on again.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("改成別的帳號"))
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertTrue(model.holdsSignatures)
        try await press("取消", in: model)
        guard case .kept = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertFalse(model.holdsSignatures, "given up: the signatures are gone")
        XCTAssertEqual(asked.submitted.count, firstSubmitted, "and nothing was sent")

        went = []
        let (taps, states) = (card.taps, asked.asked["card-state", default: 0])
        try await press("更新島民證明", in: model)
        at(.pin, Route.Place(step: 1, of: 4))
        try await toRead(model)
        at(.read, Route.Place(step: 2, of: 4))
        try await press("感應卡片", in: model)
        at(.confirm, Route.Place(step: 3, of: 4))
        try await press("更新島民證明", in: model)
        at(.yours, Route.Place(step: 4, of: 4))
        try await press("完成", in: model)
        at(.home, nil)
        XCTAssertEqual(went, [.pin, .read, .confirm, .yours, .home])
        XCTAssertEqual(card.taps - taps, 1)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, firstSubmitted + 1)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.checked, "上次用自然人憑證簽署：今天")
        XCTAssertEqual(home.finished?.title, "島民證明更新好了")
        XCTAssertFalse(model.holdsPIN)
    }

    /// 更新島民證明 with a card that declares no account now: withdrawn on another phone, and this one still keeps it. The
    /// fields to fill, as the first time, and the six screens of it (#736, 定了的, 13).
    private func updatesACardThatDeclaresNothing(keeping kept: KeptProof?) async throws {
        keptStore = MemoryKeptProofStore(try XCTUnwrap(kept))
        // The day after: the card has had its 3 card proofs on this one.
        now = now.addingTimeInterval(24 * 3600)
        try await backend.setClock(now)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        try await tapCard(model, for: .update)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        XCTAssertTrue(model.screen.texts.contains("這張卡片現在沒有對應任何帳號。"), "\(model.screen.texts)")
        XCTAssertEqual(typed(in: model), "")
        await Snapshot.save(model, as: "4-update-nothing-declared")
        // Another account than the one the card signed takes a tap more, which the screen says; the one it signed does not.
        let line = "按下之後，要再感應一次卡片。"
        model.type("bob", on: "threads")
        XCTAssertTrue(model.screen.texts.contains(line))
        model.type("@Carol.tw", on: "threads")
        XCTAssertFalse(model.screen.texts.contains(line))
        let taps = card.taps
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        XCTAssertEqual(card.taps, taps, "the list the card signed: no tap")
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
    }

    /// 改成別的帳號 of the settings: six screens, the account before the PIN.
    /// Before the tap for another list, and before one made again after the
    /// card accepted the PIN, the cardholder picks up another card: the app
    /// compares the certificates first, and the PIN never reaches that card.
    private func switchesWithAnotherCardInTheWay() async throws {
        let other = FakeCard(certificates: [Data([0x30, 0x03, 0x02, 0x01, 0x01])], privateKey: backend.privateKey, pin: backend.pin)
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        let another = ["把島民證明改到別的 Threads 帳號", "現在是 @alice。最後按下確認之前，什麼都不會改變。"]

        // First given up at the end: the account typed is the one the card has, then changed on the way.
        try await start(.switchAccount, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(model.screen.texts, another + [
            "你的 Threads 帳號",
            "改成別的帳號",
            "Threads", "預覽",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。",
            "這張卡片還可以改幾次，會寫在確認的畫面上。",
            "下一步",
            "取消",
        ])
        XCTAssertEqual(typed(in: model), "", "the field starts empty")
        await Snapshot.save(model, as: "4-switch")
        // An empty field goes nowhere: withdrawing is the other action.
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("請至少填一個帳號。"))
        model.type("@Alice", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 6))
        try await toRead(model)
        try await press("感應卡片", in: model)
        // The account it has is no other account: what the card declares, the field with what was typed one step away.
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(model.screen.texts, another + [
            "你的 Threads 帳號",
            "這張卡片現在對應 @alice。",
            "改成別的帳號",
            "Threads", "預覽",
            "改了之後，@alice 不再是這張島民證明現在的帳號。", "一張卡片終身最多只能改 5 次，這次之後還可以改 4 次。",
            "請預覽你的 Threads 個人檔案，避免打錯帳號。",
            "上一步", "下一步",
            "取消",
        ])
        // The tap for another list, with another card in the way: the PIN is kept, and does not go to that one.
        model.type("bob", on: "threads")
        XCTAssertTrue(model.screen.texts.contains("按下之後，要再感應一次卡片。"))
        card.nextTapFinds = other
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。"), "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
        XCTAssertEqual(model.screen.cancel?.label, "取消")
        XCTAssertEqual(other.taps, 1)
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        await Snapshot.save(model, as: "3-other-card-third")
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        XCTAssertFalse(model.holdsPIN)
        // Back to the field as it was typed, and another account yet: the PIN is gone, and is typed again for the tap.
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "bob")
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        // 上一步 of that: the accounts, not the card read again.
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "carol.tw")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(printed(on: model.screen)?.sentence, "有人用一張自然人憑證，表示 Threads 的 @carol.tw 是台灣人")
        // 上一步 twice: what the card declares.
        try await press("上一步", in: model)
        try await press("上一步", in: model)
        XCTAssertEqual(Array(model.screen.texts.prefix(6)), another + ["你的 Threads 帳號", "這張卡片現在對應：", "@alice", "上次用自然人憑證簽署：今天"])
        try await press("取消", in: model)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertFalse(model.holdsSignatures)

        // Then as a cardholder does it: the card leaves once it has accepted the PIN, and is tapped again.
        let (taps, signatures, states) = (card.taps, card.signatures, asked.asked["card-state", default: 0])
        try await toPIN(model, for: .switchAccount, typing: "carol.tw")
        // The card 3 minutes after the start (#553): the challenge the start asked for is too old by the tap, and the
        // phone asks for its own before it.
        let challenges = asked.asked["challenges", default: 0]
        XCTAssertGreaterThan(challenges, 0, "the start asked for a challenge")
        try await toRead(model)
        pass(CardProofFlow.heldChallengeSeconds)
        card.nextSignsFail = [.dropped(.accepted)]
        try await press("感應卡片", in: model)
        // Another card is picked up: the PIN is the first one's.
        card.nextTapFinds = other
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("這不是剛才讀到的那張卡片，PIN 碼沒有送出。請換回剛才那張卡片，再感應一次。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertEqual(other.pinsReceived, 0, "the PIN did not go to the other card")
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
        await Snapshot.save(model, as: "3-other-card")

        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 6))
        XCTAssertTrue(model.screen.blocks.contains(.lead("改了之後，任何人都看得出 @alice 和 @carol.tw 用的是同一張自然人憑證。這次會用掉一次改帳號的機會，之後還可以改 4 次。")))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "改成 @carol.tw"])
        try await press("改成 @carol.tw", in: model)
        XCTAssertEqual(card.taps - taps, 2, "the one it left, and this one; the other card had the tap between")
        XCTAssertEqual(card.signatures - signatures, 2, "two signatures for the card proof")
        XCTAssertEqual(asked.asked["challenges", default: 0] - challenges, 1, "one challenge of its own; the tap made again signs the same")
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.faces?.kind, .yours)
        XCTAssertNotNil(model.screen.faces?.change, "the card had an account before")
        try await press("下一步", in: model)
        // Another account: its link is to be hung, on the new account's profile.
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertEqual(model.screen.place, Route.Place(step: 6, of: 6))
        XCTAssertTrue(model.screen.texts.contains("放到 Threads 個人檔案"))
        XCTAssertTrue(model.screen.blocks.contains(.buttons([
            Button(label: "複製連結", action: .copyLink),
            Button(label: "打開 Threads", action: .openProfile("threads"), spoken: "打開 @carol.tw 的 Threads 個人檔案"),
        ])))
        try await press("完成", in: model)
        guard case .kept(let home) = model.screen.home else { return XCTFail("not the card: \(model.screen.texts)") }
        XCTAssertEqual(home.card.label, "@carol.tw")
        XCTAssertEqual(home.finished?.title, "島民證明改到 @carol.tw 了")
    }

    /// 停用 @carol.tw 的島民證明 of the settings: three screens, the confirmation the last, then the home screen as without an
    /// island proof.
    private func withdraws() async throws {
        let model = makeModel(keeping: true)
        while let work = model.work { await work.value }
        // Changed today, and changing it again today is another switch all the same (rules version 3: no correction).
        try await tapCard(model, for: .switchAccount, typing: "bob")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.screen.texts.contains { $0.contains("之後還可以改 3 次") }, "\(model.screen.texts)")
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(asked.submitted, [])

        let (taps, states) = (card.taps, asked.asked["card-state", default: 0])
        try await start(.withdraw, in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 3))
        XCTAssertEqual(model.screen.underWay?.title, "停用 @carol.tw 的島民證明")
        try await toRead(model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 3))
        XCTAssertEqual(model.screen.underWay?.title, "停用 @carol.tw 的島民證明")
        await Snapshot.save(model, as: "2-withdraw")
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 3))
        // 上一步: that alone, and its button without a tap, as the card signed it.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 4))
        XCTAssertEqual(model.screen.texts, [
            "停用 @carol.tw 的島民證明", "最後按下確認之前，什麼都不會改變。",
            "你的 Threads 帳號", "這張卡片現在對應：", "@carol.tw", "上次用自然人憑證簽署：今天", "停用 @carol.tw 的島民證明", "取消",
        ])
        await Snapshot.save(model, as: "4-withdraw")
        // The CRL changes after the phone downloaded it (#553): the mirror hands the Worker a newer one, and the cardholder
        // takes 3 minutes more. The Worker takes the root of the second newest only for a challenge issued before it learned
        // of the newest, or at most 2 minutes after; the card signed the challenge the phone asked for before the CRL's index.
        try await backend.newCRL("G3")
        pass(3 * 60)
        try await backend.setClock(now)
        try await press("停用 @carol.tw 的島民證明", in: model)
        let shortID = try shortID(on: model.screen)
        XCTAssertEqual(model.screen.texts, [
            "確認",
            "按下後，這張島民證明不再寫著任何帳號：",
            "停用 @carol.tw 的島民證明（Threads）",
            "\(CardProofFlow.dateInTaiwan(now))・島民編號 \(shortID) 開頭",
            "在網站上搜尋 @carol.tw，會找不到你的島民證明。之後想恢復，可以再簽署一次。",
            "公開之後無法刪除。過去的紀錄也會留著，任何人都看得出這張卡片寫過哪些帳號。",
            "不會公開你的姓名、身分證字號，也看不出是哪一張自然人憑證。",
            "送出前，請先閱讀隱私權說明。",
            "上一步",
            "停用 @carol.tw 的島民證明",
            "取消",
        ])
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 4), "through the accounts, one more")
        XCTAssertNil(model.screen.underWay, "the confirmation says itself what it is for")
        await Snapshot.save(model, as: "5-withdraw")

        try await press("停用 @carol.tw 的島民證明", in: model)
        // Everything withdrawn: the home screen as without an island proof, which says so on top until the next card proof.
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNil(model.screen.place)
        guard case .intro = model.screen.home else { return XCTFail("not the introduction: \(model.screen.texts)") }
        XCTAssertEqual(model.screen.warnings, [Notice(text: "已停用島民證明\n你可以拿掉 Threads 個人檔案上的證明連結。", button: nil)])
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertNil(keptStore.proof)
        XCTAssertEqual(card.taps - taps, 1)
        XCTAssertEqual(asked.asked["card-state", default: 0], states + 1)
        XCTAssertEqual(asked.submitted.count, 1)
        await Snapshot.save(model, as: "1-withdrawn")
        // Said once: not after the next card proof began, and not by the app opened again.
        try await press("取得我的島民證明", in: model)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [])
    }

    // The date -------------------------------------------------------------------

    /// The phone's date is not the server's: the challenge is dated
    /// another day, and the card proof stops before the tap. The
    /// card is not asked to sign what no record can be made of.
    func testAChallengeOfAnotherDateStopsBeforeTheTap() async throws {
        // The phone is on the last day; the back end, whose challenge it is, on the one before.
        try await backend.setClock(backend.start.addingTimeInterval(24 * 3600))
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        let model = makeModel()
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("這支手機的日期和伺服器不一致，請檢查手機的時間。"), "\(model.screen.texts)")
        // An error to report (card-proof.md, "後端回錯誤時", app): no request ID, the app found it itself.
        XCTAssertTrue(model.screen.texts.contains("回報問題"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["重新輸入 PIN 碼"])
        XCTAssertEqual(card.taps, 0, "no tap")
        XCTAssertFalse(model.holdsPIN)
    }

    /// Midnight between the start and the tap: the start's challenge is of the day before, so one of the new day is asked for
    /// before the card is, and the card signs that one.
    func testMidnightBetweenTheStartAndTheTapAsksForAChallengeOfTheNewDay() async throws {
        // 23:59 in Taiwan, the day before the last.
        let (day, taiwan) = (24.0 * 3600, 8.0 * 3600)
        let lastDay = backend.start.addingTimeInterval(2 * day).timeIntervalSince1970 + taiwan
        now = Date(timeIntervalSince1970: (lastDay / day).rounded(.down) * day - taiwan - 60)
        try await backend.setClock(now)
        let model = makeModel()
        try await toPIN(model)
        try await toRead(model)
        XCTAssertEqual(asked.asked["challenges"], 1, "the start's")
        let before = CardProofFlow.dateInTaiwan(now)
        // Well under the 3 minutes the start's challenge is held for.
        pass(2 * 60)
        try await backend.setClock(now)
        XCTAssertNotEqual(CardProofFlow.dateInTaiwan(now), before)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(asked.asked["challenges"], 2, "one of the new day")
        XCTAssertEqual(card.taps, 1)
        XCTAssertTrue(model.screen.texts.contains { $0.hasPrefix(CardProofFlow.dateInTaiwan(now)) }, "\(model.screen.texts)")
        try await press("取消", in: model)
        XCTAssertEqual(asked.submitted, [])
    }

    // The PIN ---------------------------------------------------------------------

    /// 取消 of the confirmation: the signatures are dropped, and no record is sent.
    func testCancellingTheConfirmationDropsTheSignaturesAndSendsNothing() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        XCTAssertTrue(model.holdsSignatures)
        XCTAssertFalse(model.holdsPIN)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(card.taps, 1)
    }

    // What the card has is not what was pressed (card-proof.md, app：只感應一次, 來意和步數) ---------------

    /// The server's answer to `card-state`, as if the card had `current` (nil: none now) on Threads, after `switches` changes.
    private func cardHas(_ current: String?, last: String? = nil, switches: Int = 0, proofsToday: Int? = nil) -> (Data) throws -> Data {
        let date = CardProofFlow.dateInTaiwan(now)
        return { answer in
            var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: answer) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            platforms["threads"] = ["current": current ?? NSNull(), "last_declared": last ?? current ?? NSNull(), "switch_count": switches] as [String: Any]
            state["platforms"] = platforms
            state["last_card_proof"] = proofsToday == nil ? "2026-11-06" : date
            state["proofs_on_last_date"] = proofsToday ?? 1
            return try JSONSerialization.data(withJSONObject: state)
        }
    }

    /// The server offers a platform the app does not know, and the card has an account there, which goes back into the list
    /// (ADR-0019): not the list the card signed, so nothing is sent before the card signs again.
    func testAnAccountOnAPlatformTheAppDoesNotKnowIsNotInTheListTheCardSigned() async throws {
        try await onTheLastDay()
        let dependencies = flowDependencies()
        let answered = try await asked.config(start: false)
        var config = try XCTUnwrap(try JSONSerialization.jsonObject(with: answered) as? [String: Any])
        let elsewhere = ["platform": "elsewhere", "display_name": "Elsewhere", "username_format": "[a-z0-9._]{1,30}"]
        // The core reads a table in ascending order of platform only.
        let known = try XCTUnwrap(config["platforms"] as? [Any])
        config["platforms"] = [elsewhere] + known
        let offered = try JSONSerialization.data(withJSONObject: config)
        asked.configAnswer = { _ in offered }
        let flow = try CardProofFlow(dependencies, config: offered)
        let threads = cardHas("alice")
        asked.cardStateAnswer = { answer in
            var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: try threads(answer)) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            platforms["elsewhere"] = ["current": "alice.e", "last_declared": "alice.e", "switch_count": 0] as [String: Any]
            state["platforms"] = platforms
            return try JSONSerialization.data(withJSONObject: state)
        }
        flow.connect()
        let signed = try await flow.signBoth(pin: PIN(backend.pin), entries: ["threads": "alice"]) { _ in }
        XCTAssertEqual(signed.consequence?.accounts.map { "\($0.platform):\($0.username)" }.sorted(), ["elsewhere:alice.e", "threads:alice"])
        XCTAssertFalse(signed.sameList)
        XCTAssertTrue(flow.needsTap)
        do {
            try await flow.prove()
            XCTFail("a list the card did not sign was proved")
        } catch { XCTAssertEqual(error as? CardProofFlow.Stop, .state) }
        XCTAssertEqual(asked.submitted.count, 0)
        // The card signs that list at another tap, with the PIN kept.
        try await flow.signAgain(pin: nil)
        XCTAssertFalse(flow.needsTap)
        XCTAssertEqual(card.taps, 2)
        flow.cancel()

        // On the screen: the account typed is the one the card has, and still the accounts come, with the other platform's.
        let answer = asked.cardStateAnswer
        let model = makeModel()
        asked.configAnswer = { _ in offered }
        asked.cardStateAnswer = answer
        try await toPIN(model, typing: "alice")
        try await toRead(model)
        // Not by press(): the other platform's name and account are no example of the copy.
        model.perform(.readCard)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .accounts, "\(model.screen.texts)")
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertTrue(model.screen.texts.contains { $0.contains("alice.e") }, "\(model.screen.texts)")
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)
    }

    /// 取得 with the account the card has: the confirmation, which says it is an update; no other tap.
    func testGettingTheAccountTheCardHasGoesToTheConfirmation() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("bob")
        try await tapCard(model, typing: "@Bob")
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(model.screen.place, Route.Place(step: 4, of: 5))
        XCTAssertEqual(printed(on: model.screen)?.notes.last, "帳號不變，簽署日期更新成今天")
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)
    }

    /// The card has another account than what was pressed was about, or none: the accounts as the card has them, with nothing sent
    /// and the PIN kept for the tap another list takes. The phone keeps @alice for an update and a withdrawal.
    func testAnotherStateThanWhatWasPressedShowsTheAccountsAndSendsNothing() async throws {
        try await onTheLastDay()
        let (has, none) = ("這張卡片現在對應：", "這張卡片現在沒有對應任何帳號。")
        let cases: [(Intent, String?, String, Route.Place)] = [
            (.get, "alice", has, Route.Place(step: 1, of: 6)),
            (.switchAccount, nil, none, Route.Place(step: 1, of: 6)),
            (.update, "carol.tw", has, Route.Place(step: 3, of: 6)),
            (.update, nil, none, Route.Place(step: 3, of: 6)),
            (.face("a"), "carol.tw", has, Route.Place(step: 3, of: 6)),
            (.face("a"), nil, none, Route.Place(step: 3, of: 6)),
            (.withdraw, "carol.tw", has, Route.Place(step: 3, of: 4)),
            (.withdraw, nil, none, Route.Place(step: 3, of: 6)),
        ]
        for (intent, current, says, place) in cases {
            let what = "\(intent), the card has \(current ?? "none")"
            keptStore = MemoryKeptProofStore(KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06"))
            let model = makeModel(keeping: !intent.fillsFirst)
            asked.cardStateAnswer = cardHas(current, last: current ?? "alice")
            let taps = card.taps
            try await tapCard(model, for: intent)
            XCTAssertEqual(model.screen.step, .accounts, what)
            XCTAssertEqual(model.screen.place, place, what)
            XCTAssertTrue(model.screen.texts.contains(says), "\(what): \(model.screen.texts)")
            XCTAssertTrue(model.holdsPIN, what)
            XCTAssertEqual(asked.submitted, [], what)
            XCTAssertEqual(card.taps - taps, 1, what)
            try await press("取消", in: model)
            XCTAssertFalse(model.holdsPIN, what)
            XCTAssertFalse(model.holdsSignatures, what)
        }
    }

    /// 改帳號 when the card has been changed as often as it may: said on the accounts, nothing sent, and no way to another account.
    func testNoSwitchLeftStopsBeforeAnythingIsSent() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice", switches: 5)
        try await tapCard(model, for: .switchAccount)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertTrue(model.screen.texts.contains("已經改過 5 次，這個平台不能再改成別的帳號。"), "\(model.screen.texts)")
        XCTAssertNil(typed(in: model), "no field")
        XCTAssertEqual(asked.submitted, [])
        try await press("取消", in: model)
        XCTAssertFalse(model.holdsPIN)
    }

    /// The limit of a day is the server's (card-state's `daily_limit`; ADR-0018), not 3: on a site whose limit is 20,
    /// a card at it hears 20 on step 4, and a card that reached it between step 4 and 送出 hears 20 under 送出
    /// (card-proof.md, 今天已經到了一天的上限).
    func testTheLimitOfADayIsTheServers() async throws {
        // The phone's clock and the back end's on the same day: the challenge is dated today on both.
        try await onTheLastDay()
        let today = CardProofFlow.dateInTaiwan(now)
        func limit(_ n: Int, recordsToday: Int?) -> (Data) throws -> Data {
            { answer in
                var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: answer) as? [String: Any])
                state["daily_limit"] = n
                if let recordsToday {
                    var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
                    platforms["threads"] = ["current": "alice", "last_declared": "alice", "switch_count": 0]
                    state["platforms"] = platforms
                    state["last_card_proof"] = today
                    state["proofs_on_last_date"] = recordsToday
                }
                return try JSONSerialization.data(withJSONObject: state)
            }
        }
        let atIt = makeModel()
        asked.cardStateAnswer = limit(20, recordsToday: 20)
        try await tapCard(atIt)
        XCTAssertEqual(atIt.screen.step, .accounts)
        XCTAssertTrue(atIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(atIt.screen.texts)")

        let reachedIt = makeModel()
        asked.cardStateAnswer = limit(20, recordsToday: nil)
        try await toConfirmation(reachedIt)
        asked.turnAway["records"] = [BackendFailure(code: "daily_limit", requestID: "3f9c2a7e5b1d4c80", status: 400)]
        try await press(try XCTUnwrap(reachedIt.screen.buttons.last?.label), in: reachedIt)
        XCTAssertEqual(reachedIt.screen.step, .confirm)
        XCTAssertTrue(reachedIt.screen.texts.contains("這張卡片今天已經到了一天 20 次的上限，明天才能再取得或更新島民證明。"), "\(reachedIt.screen.texts)")
    }

    /// The card has had its 3 card proofs today (card-proof.md, 今天已經到了一天的上限): step 4 drops the PIN and the signatures as it comes
    /// up, and offers the card's page, 重新放上連結 and 回到開頭. 重新放上連結 is 放到 Threads 個人檔案 for the account the
    /// card declares, none of the steps, with no record of today; its 上一步 goes back to step 4. Nothing is signed
    /// again or sent.
    func testThreeCardProofsTodayLeadToTheProofAndToHangingItsLink() async throws {
        try await onTheLastDay()
        let model = makeModel()
        // The server's answer for this card, as if it had declared @alice three times today.
        asked.cardStateAnswer = cardHas("alice", proofsToday: 3)
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertFalse(model.holdsPIN, "dropped as the screen came up")
        XCTAssertFalse(model.holdsSignatures, "and the signatures: nothing of this card proof is sent")
        XCTAssertEqual(Array(model.screen.texts.suffix(4)), ["這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。", "打開你的島民證明看看。", "重新放上連結", "回到開頭"])
        try await press("打開你的島民證明", in: model)
        let shortID = try XCTUnwrap(opened.last?.lastPathComponent)
        XCTAssertEqual(opened.last, backend.origin.appendingPathComponent("p").appendingPathComponent(shortID))

        try await press("重新放上連結", in: model)
        XCTAssertEqual(model.screen.step, .hang)
        XCTAssertNil(model.screen.place)
        XCTAssertEqual(model.screen.texts.first, "放到 Threads 個人檔案")
        XCTAssertFalse(model.screen.texts.contains { $0.hasSuffix("的紀錄已經公開。") })
        XCTAssertFalse(model.screen.texts.contains("完成"), "上一步 and 回到開頭 instead")
        let counted = countsSent.count
        try await press("複製連結", in: model)
        XCTAssertEqual(copied.last, opened.last?.absoluteString)
        // This card proof was not done: no count of the press (spec/counts.md, `done_copy_link`).
        XCTAssertFalse(countsSent.dropFirst(counted).contains { $0["action"] == "done_copy_link" })
        XCTAssertTrue(model.screen.texts.contains("已複製"))
        try await press("打開 Threads", in: model)
        XCTAssertEqual(opened.last?.absoluteString, "https://www.threads.com/@alice")
        try await press("播放教學", in: model)
        XCTAssertEqual(demonstration(on: model.screen)?.playing, true)
        await Snapshot.save(model, as: "4-daily-limit-hang")

        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["重新放上連結", "回到開頭"])
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(asked.asked["challenges"] ?? 0, 1, "the challenge the start asked for, and no other (#553)")
        XCTAssertEqual(asked.submitted, [])
    }

    /// "感應卡片" was pressed and no card came: the demonstration of where the card goes is at rest with the card
    /// in place, and does not play again by itself, also not after "再感應一次"; its button plays it again.
    func testTheDemonstrationDoesNotPlayAgainByItselfOnceTheCardWasTapped() async throws {
        try await onTheLastDay()
        let model = makeModel(card: NoCardReader())
        try await toPIN(model)
        try await toRead(model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true, "it plays as the screen comes up")
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains("沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"))
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.played, true)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.control, Button(label: "再看一次", action: .playDemo))
        try await press("再感應一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, false)
        try await press("再看一次", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
        // Back to the PIN and on again: it plays as the screen comes up.
        try await press("再感應一次", in: model)
        try await press("上一步", in: model)
        try await press("下一步", in: model)
        XCTAssertEqual(senseDemonstration(on: model.screen)?.playing, true)
    }

    // The PIN has no clock (#947); the signatures have five minutes (#949) ---------------------------------------------------

    private static let notConfirmed = Notice(text: "超過 5 分鐘沒有按下確認，這次已經結束，沒有公開任何東西。請重新開始。", button: nil, stop: true)

    /// What happens clears the PIN, no clock does: long in its field and on 感應卡片, and the phone's clock set meanwhile, it goes
    /// to the card all the same.
    func testThePINHasNoClock() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        model.pinText = backend.pin
        for step in [Screen.Step.pin, .read] {
            if step == .read { try await press("下一步", in: model) }
            for _ in 0..<2 {
                model.seen(.covered)
                pass(10 * 60)
                model.seen(.front)
                XCTAssertEqual(model.screen.step, step)
                XCTAssertTrue(model.holdsPIN)
            }
        }
        now = now.addingTimeInterval(-3600)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The PIN kept on the accounts for another tap goes with the card's signatures, five minutes after the card signed, and the
    /// home screen says why until the next card proof starts. The phone's clock set back gives them no more time: the other
    /// clock runs on.
    func testThePINKeptGoesWithTheSignatures() async throws {
        try await onTheLastDay()
        for setBack in [false, true] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            XCTAssertEqual(model.screen.step, .accounts)
            if setBack { now = now.addingTimeInterval(-3600) }
            model.seen(.covered)
            pass(4 * 60 + 50)
            model.cameBack()
            XCTAssertEqual(model.screen.step, .accounts)
            XCTAssertTrue(model.holdsPIN)
            pass(11)
            model.cameBack()
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertFalse(model.holdsSignatures)
            XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            XCTAssertEqual(asked.submitted, [])
            // Starting again: the note is gone.
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .accounts)
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.warnings, [])
            if setBack { now = now.addingTimeInterval(3600) }
        }
    }

    /// Five minutes at the confirmation from when the card signed: whatever is pressed then, the signatures are dropped,
    /// nothing is sent, and the home screen says so.
    func testAfterFiveMinutesAtTheConfirmationNothingIsSent() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(5 * 60)
        model.perform(try XCTUnwrap(model.screen.buttons.last).action)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], "idle")
    }

    /// The signatures' five minutes are from the first tap: going back and signing another list gives no more time.
    func testAnotherTapGivesTheConfirmationNoMoreTime() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        pass(60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
    }

    /// Confirmed in time, at 4:58: the five minutes are over while the proof is made and the record sent, and nothing is
    /// dropped. A record that could not be sent is still there to send again, however much later.
    func testNothingIsTimedOutOnceTheConfirmationWasPressed() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60 + 55)
        asked.beforeSubmit = { [unowned self] in await MainActor.run { self.pass(60) } }
        asked.submitFails = true
        model.perform(.declare)
        try await until("the proof under way") { model.screen.texts.contains("進行中") }
        // Its time comes up in the middle of the proof, as the app comes back to the front.
        pass(10)
        model.cameBack()
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted.count, 1, "the record was sent")
        for _ in 0..<2 {
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertTrue(model.screen.buttons.map(\.label).contains("再試一次"))
            XCTAssertEqual(model.screen.warnings, [])
            pass(6 * 60)
            model.cameBack()
        }
        XCTAssertEqual(card.taps, 1)
    }

    /// Wherever the signatures are when their time is over, they are gone, with nothing pressed and the app left in front (issue
    /// #947), and the PIN kept with them: the tap under way is broken off, and the home screen says why. A panel that waits for
    /// a card closes half a minute before.
    func testTheSignaturesAreGoneAfterTheirTimeWhateverIsGoingOn() async throws {
        try await onTheLastDay()
        for place in ["the checks that follow the tap", "the accounts", "the panel of another tap", "the confirmation"] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            if place == "the confirmation" {
                try await toConfirmation(model)
                pass(5 * 60)
            } else if place == "the checks that follow the tap" {
                try await toPIN(model)
                try await toRead(model)
                // The list of revoked cards is on its way, for longer than that.
                asked.hold = { [unowned self] what in
                    guard what == "crl" else { return }
                    XCTAssertTrue(model.holdsSignatures)
                    self.pass(5 * 60)
                    try? await Task.sleep(nanoseconds: 60_000_000_000)
                }
                model.perform(.readCard)
            } else {
                asked.cardStateAnswer = cardHas("alice")
                try await tapCard(model)
                XCTAssertEqual(model.screen.step, .accounts, place)
                XCTAssertTrue(model.holdsPIN, place)
                if place == "the accounts" {
                    pass(5 * 60)
                } else {
                    card.whileWaiting = { [unowned self] in
                        await MainActor.run { self.pass(4 * 60 + 30) }
                        // Broken off, or the test waits for it in vain.
                        try? await Task.sleep(nanoseconds: 60_000_000_000)
                    }
                    model.perform(.refresh)
                }
            }
            try await until("\(place): the card proof is over") { model.screen.step == .home }
            XCTAssertFalse(model.holdsPIN, place)
            XCTAssertFalse(model.holdsSignatures, place)
            XCTAssertNil(model.work, "\(place): nothing is under way")
            XCTAssertEqual(model.screen.warnings, [Self.notConfirmed], place)
            XCTAssertEqual(card.pinsReceived, 1, place)
            XCTAssertEqual(asked.submitted, [], place)
            XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], "idle", place)
            if place == "the checks that follow the tap" { XCTAssertEqual(asked.asked["card-state", default: 0], 0, "nothing that names the card was sent") }
            asked.hold = nil
            asked.cardStateAnswer = nil
            // Another card proof can begin, and what was broken off does not touch it.
            try await toPIN(model)
            XCTAssertEqual(model.screen.step, .pin, place)
            XCTAssertEqual(model.pinText, "", place)
        }
    }

    /// Covered by the system's reading panel, or by its notifications, the PIN stays. With the app left or the phone locked it is
    /// gone at once, wherever it is (issue #947): a tap that did not give it to a card ends, and the same card proof goes on
    /// with the PIN typed again; what the card signed stays.
    func testThePINIsGoneWhenTheAppIsLeft() async throws {
        try await onTheLastDay()
        let places = [
            "the PIN's screen", "before the tap", "kept for the tap again", "the challenge asked for", "the panel", "a card just read",
            "the PIN handed over", "the PIN accepted", "the PIN handed over for another list", "the PIN accepted for another list",
            "the checks that follow the tap", "the card's state asked for", "too many people to the card's state", "the accounts", "the panel of another tap",
        ]
        for place in places {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            try await toPIN(model)
            if place == "the PIN's screen" { model.pinText = backend.pin } else { try await toRead(model) }
            var left = false
            let leave: @MainActor () -> Void = {
                model.seen(.covered)
                XCTAssertTrue(model.holdsPIN, "\(place): covered, the PIN is still there")
                model.seen(.gone)
                XCTAssertFalse(model.holdsPIN, "\(place): left, it is gone at once")
                left = true
            }
            // The panel waits on when the app does not close it.
            let untilClosed: () async -> Void = {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                XCTAssertTrue(Task.isCancelled, "\(place): left, the panel closes")
            }
            var signed = true
            // How many times a PIN went to the card by then.
            var sent = 1
            switch place {
            case "the PIN's screen", "before the tap":
                leave()
                signed = false
            case "kept for the tap again":
                card.nextTapsFail = [.noTap]
                try await press("感應卡片", in: model)
                XCTAssertFalse(model.screen.takesPIN)
                leave()
                signed = false
            case "the challenge asked for":
                pass(CardProofFlow.heldChallengeSeconds)
                asked.hold = { what in if what == "challenges", !left { leave() } }
                try await press("感應卡片", in: model)
                signed = false
            case "the panel":
                card.whileWaiting = {
                    await leave()
                    await untilClosed()
                }
                try await press("感應卡片", in: model)
                signed = false
            case "a card just read":
                card.onceRead = { await leave() }
                try await press("感應卡片", in: model)
                signed = false
            case "the PIN handed over":
                card.onceHanded = { await leave() }
                try await press("感應卡片", in: model)
                signed = false
            case "the PIN accepted":
                card.onceAccepted = { await leave() }
                try await press("感應卡片", in: model)
                signed = false
            case "the PIN handed over for another list", "the PIN accepted for another list":
                try await press("感應卡片", in: model)
                if place == "the PIN handed over for another list" {
                    card.onceHanded = { await leave() }
                } else {
                    card.onceAccepted = { await leave() }
                    sent = 2
                }
                try await press("更新島民證明", in: model)
            case "the checks that follow the tap":
                asked.hold = { what in if what == "crl", !left { leave() } }
                try await press("感應卡片", in: model)
            case "the card's state asked for":
                asked.hold = { what in if what == "card-state", !left { leave() } }
                try await press("感應卡片", in: model)
            case "too many people to the card's state":
                asked.turnAway["card-state"] = [CountingBackend.busy]
                model.perform(.readCard)
                while let work = model.work { await work.value }
                leave()
                try await press("再試一次", in: model)
            default:
                try await press("感應卡片", in: model)
                if place == "the accounts" {
                    leave()
                } else {
                    card.whileWaiting = {
                        await leave()
                        await untilClosed()
                    }
                    try await press("更新島民證明", in: model)
                    XCTAssertEqual(model.screen.step, .pin, place)
                }
            }
            XCTAssertTrue(left, place)
            asked.hold = nil
            model.seen(.front)
            XCTAssertEqual(model.holdsSignatures, signed, place)
            if !signed, place != "the PIN accepted" { sent = 0 }
            XCTAssertEqual(card.pinsReceived, sent, "\(place): no card got it after the app was left")
            XCTAssertEqual(card.signatures, signed ? 2 : 0, "\(place): the card signs no more")
            if model.screen.step == .accounts { try await press("更新島民證明", in: model) }
            XCTAssertEqual(model.screen.step, .pin, place)
            // Typed again, and nothing is said of the one before.
            XCTAssertTrue(model.screen.takesPIN, place)
            XCTAssertEqual(model.pinText, "", place)
            XCTAssertFalse(model.screen.texts.contains { $0.contains("PIN 碼還在") }, place)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", signed ? "感應卡片" : "下一步"], place)
            if signed { model.pinText = backend.pin } else { try await toRead(model) }
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, signed ? .confirm : .accounts, place)
            XCTAssertEqual(card.pinsReceived, sent + 1, place)
            XCTAssertEqual(asked.submitted, [], place)
        }
    }

    /// The button pressed and the app left before anything came of the press: the same as a tap given up.
    func testThePINIsGoneWhenTheAppIsLeftAsTheButtonIsPressed() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        func pressedAndLeft(_ action: Action, then button: String) async {
            model.perform(action)
            XCTAssertNotNil(model.work)
            model.seen(.gone)
            XCTAssertFalse(model.holdsPIN)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.screen.takesPIN)
            XCTAssertEqual(model.screen.buttons.last?.label, button)
            XCTAssertFalse(model.screen.texts.contains("請輸入 PIN 碼。"))
        }
        try await toPIN(model)
        try await toRead(model)
        await pressedAndLeft(.readCard, then: "下一步")
        try await toRead(model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        await pressedAndLeft(.refresh, then: "感應卡片")
        XCTAssertEqual(card.pinsReceived, 1)
        model.pinText = backend.pin
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
    }

    /// Only the background is leaving: the system's NFC panel, its notifications and its dialogs make the app inactive.
    func testWhatCountsAsLeavingTheApp() {
        XCTAssertEqual(CardProofModel.Seen(.active), .front)
        XCTAssertEqual(CardProofModel.Seen(.inactive), .covered)
        XCTAssertEqual(CardProofModel.Seen(.background), .gone)
    }

    /// At the confirmation no PIN is on the phone: the app left and back within the five minutes, it is sent as it was signed.
    func testTheSignaturesStayWhenTheAppIsLeft() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        XCTAssertFalse(model.holdsPIN)
        model.seen(.gone)
        pass(4 * 60)
        model.seen(.front)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.holdsSignatures)
        pass(60)
        model.seen(.front)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
        XCTAssertFalse(model.holdsSignatures)
    }

    /// In their last half minute no other tap begins that would have to be broken off, with the PIN kept or one just typed; a
    /// card that came before signs to the end.
    func testNoOtherTapBeginsInTheSignaturesLastHalfMinute() async throws {
        try await onTheLastDay()
        // `press` takes a second itself.
        for (after, goes) in [(4 * 60 + 28.0, true), (4 * 60 + 29.0, false)] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            pass(after)
            // The card is there when the last half minute begins, and takes most of it.
            card.onceRead = { [unowned self] in await MainActor.run { self.pass(29) } }
            try await press("更新島民證明", in: model)
            XCTAssertEqual(model.screen.step, goes ? .confirm : .home, "\(after)")
            XCTAssertEqual(card.taps, goes ? 2 : 1, "\(after)")
            XCTAssertEqual(card.pinsReceived, goes ? 2 : 1, "\(after)")
            if !goes { XCTAssertEqual(model.screen.warnings, [Self.notConfirmed]) }
        }
        asked.cardStateAnswer = nil
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60 + 20)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        pass(10)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(card.taps, 1)
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
    }

    /// The tap for another list begun in time, and the signatures' five minutes over while the card is read: the card gets no PIN.
    func testAnotherTapThatTookTooLongSendsNoPIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        let pins = card.pinsReceived
        pass(4 * 60 + 20)
        card.onceRead = { [unowned self] in await MainActor.run { self.pass(41) } }
        try await press("更新島民證明", in: model)
        XCTAssertEqual(card.pinsReceived, pins, "the PIN went to the card again")
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
    }

    /// The card proof given up while a tap is being prepared, the server still to send the challenge: the PIN is gone at once,
    /// and no panel opens when the answer comes.
    func testACardProofLeftWhileATapIsPreparedOpensNoPanel() async throws {
        try await onTheLastDay()
        let flow = try CardProofFlow(flowDependencies(), config: try await asked.config(start: false))
        let pin = PIN(backend.pin)
        var answer: CheckedContinuation<Void, Never>?
        asked.hold = { what in if what == "challenges" { await withCheckedContinuation { answer = $0 } } }
        let tap = Task { try await flow.signBoth(pin: pin, entries: ["threads": "bob"]) { _ in } }
        try await until("the challenge asked for") { answer != nil }
        XCTAssertTrue(flow.holdsPIN)
        flow.cancel()
        XCTAssertTrue(pin.isEmpty, "overwritten at once, not when the answer comes")
        answer?.resume()
        do {
            _ = try await tap.value
            XCTFail("a flow given up signed")
        } catch {}
        XCTAssertEqual(card.taps, 0, "no panel")
        XCTAssertEqual(card.pinsReceived, 0)
    }

    /// The same once the panel is up: the card comes after the card proof was given up, and is asked for nothing.
    func testACardProofLeftWhileThePanelWaitsSendsNoPIN() async throws {
        try await onTheLastDay()
        for read in [false, true] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model)
            let leave: () async -> Void = { [unowned model] in await MainActor.run { model.perform(.restart) } }
            if read { card.onceRead = leave } else { card.whileWaiting = leave }
            try await toRead(model)
            model.perform(.readCard)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertEqual(card.pinsReceived, 0)
            XCTAssertEqual(card.signatures, 0)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertEqual(asked.asked["card-state", default: 0], 0)
        }
    }

    /// A second press of the button before, landing on the confirmation as it comes up, is not its own: nothing is made public
    /// by it. Once the confirmation has been there a moment, its button works.
    func testAPressThatLandsOnTheConfirmationAsItComesUpDoesNothing() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        asked.submitFails = true
        for after in [0, 0.59] {
            let shown = elapsed
            elapsed += after
            model.perform(.declare)
            while let work = model.work { await work.value }
            elapsed = shown
            XCTAssertEqual(asked.submitted, [], "\(after) s after the confirmation came up")
            XCTAssertTrue(model.screen.texts.contains("按下後，會公開這一句："), "\(after): still the confirmation")
        }
        // The system's panel was still over the screen, or the app behind another: it has only now come to be seen.
        elapsed += 0.6
        model.cameBack()
        model.perform(.declare)
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted, [], "as the app is in front again")
        elapsed += 0.6
        model.perform(.declare)
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted.count, 1)
    }

    /// The card accepted the PIN and then left; in the tap made again it leaves while the PIN goes to it. The
    /// PIN is the card's: it is not dropped, and the tap is made again (#133). So after 上一步 and on again, the field as it was.
    func testAPINTheCardAcceptedIsSentAgainWhereverTheNextTapLosesTheCard() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        card.nextSignsFail = [.dropped(.accepted), .dropped(.sent), .dropped(.sent)]
        try await toRead(model)
        try await press("感應卡片", in: model)
        for again in ["再感應一次", "感應卡片"] {
            if again == "感應卡片" {
                try await press("上一步", in: model)
                XCTAssertEqual(model.pinText, backend.pin)
                try await press("下一步", in: model)
            }
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", again])
            try await press(again, in: model)
            XCTAssertTrue(model.screen.texts.contains("卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"))
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertTrue(model.holdsPIN)
        }
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        // Each a card that left during the tap, counted as such: the PIN had been accepted when it left as it went.
        let dropped = countsSent.filter { $0["event"] == "action" && $0["action"] == "tap_dropped" }
        XCTAssertEqual(dropped.map { $0["tap"] }, ["1", "1", "1"])
        XCTAssertFalse(countsSent.contains { $0["reason"] == "pin_maybe_received" })
    }

    /// The card accepted the PIN and left, and the cardholder went 上一步. A PIN typed there takes
    /// the place of the one the card accepted, and nothing is known of it: when the card leaves while it goes to it, it is dropped and typed again.
    /// For another list too, with a PIN typed again.
    func testAPINTypedAfterTheOneTheCardAcceptedIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        card.nextSignsFail = [.dropped(.accepted), .dropped(.sent)]
        try await toRead(model)
        try await press("感應卡片", in: model)
        try await press("上一步", in: model)
        try await toRead(model, typing: "654321")
        try await press("感應卡片", in: model)
        let typedAgain = Copy.bundled()("app_stops.pin_maybe_received")
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains(typedAgain), "\(model.screen.texts)")
        XCTAssertFalse(model.holdsPIN, "neither the PIN typed nor the one before is kept")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "下一步"], "it is typed again: no 再感應一次")
        XCTAssertEqual(countsSent.filter { $0["reason"] == "pin_maybe_received" }.count, 1)
        try await toRead(model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)

        // The PIN accepted is gone; the one typed for another list has not been accepted by any card.
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        card.nextTapsFail = [.dropped(.sent)]
        model.pinText = "654321"
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains(typedAgain), "\(model.screen.texts)")
        XCTAssertFalse(model.holdsPIN)
    }

    // The server does not answer --------------------------------------------------------------------

    /// The server does not answer when asked for its config: the home screen says so, before a PIN is asked for, and the
    /// card proof begins once it answers.
    func testAServerThatDoesNotAnswerIsSaidOnTheHomeScreen() async throws {
        try await onTheLastDay()
        let model = makeModel(opened: false)
        asked.configFails = true
        values["network"] = "`X`"
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Notice(text: "伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 network）", button: nil, stop: true)])
        asked.configFails = false
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(card.taps, 0)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.warnings, [])
    }

    /// From the day, the screen in the place of step 1 is drawn again when the config says otherwise: back in
    /// the app after the server's lowest version was put back, step 1 is there again.
    func testTheScreenOfAnOlderBuildGoesWhenTheConfigSaysOtherwise() async throws {
        try await onTheLastDay()
        minApp = .stop("2027-03-01")
        let model = makeModel()
        while model.screen.step != .unavailable { await Task.yield() }
        minApp = .ok
        model.cameBack()
        while model.screen.step != .home { await Task.yield() }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
    }

    // The lowest version, a phone without NFC (ADR-0035) ---------------------------------------------

    /// A build older than the server's lowest, before the day it starts on: said above step 1, with the way
    /// to the store, and a card proof goes on as usual.
    func testBeforeTheDayAnOlderBuildSaysSoAndGoesOn() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .okUntil("2027-03-01"), storePage: store)
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Notice(
            text: "這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。",
            button: Button(label: "到 App Store 更新", action: .openStore))])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        model.perform(.openStore)
        XCTAssertEqual(opened.last, store)
        // Above the reminder's note too.
        model.openedFromReminder()
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertNotNil(model.screen.notice)
        XCTAssertEqual(Array(model.screen.texts.prefix(3)), ["這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。", "到 App Store 更新", "這是更新島民證明的提醒。現在不方便的話，可以晚點再做。"])
        try await toConfirmation(model)
    }

    /// From that day on: the screen in the place of step 1, with nothing that leads to a card or a PIN.
    func testFromTheDayAnOlderBuildDoesNotReachTheCard() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .stop("2027-03-01"), storePage: store)
        while model.screen.step != .unavailable { await Task.yield() }
        XCTAssertEqual(model.screen.texts, [
            "這一版需要更新",
            "從 2027-03-01 起，這一版的島民證明 app 不能取得或更新島民證明。請更新到最新的版本。",
            "卡片還沒有被讀取，沒有任何東西送出去。",
            "到 App Store 更新",
            "也可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        XCTAssertEqual(model.screen.settings?.label, "設定")
        // Pressed all the same, as no screen lets: nothing starts.
        model.perform(.start(.get))
        model.perform(.readCard)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, 0)
        try await press("到 App Store 更新", in: model)
        XCTAssertEqual(opened.last, store)
    }

    /// The config said the build was new enough when the app opened, and says it must stop as a card proof starts, or the day
    /// comes by the time the card would be tapped: no PIN is asked for, no card is tapped.
    func testAnOlderBuildStopsBeforeTheTapWhenTheConfigSaysSoThen() async throws {
        try await onTheLastDay()
        for started in [false, true] {
            minApp = .ok
            let model = makeModel()
            if started {
                try await toPIN(model)
                try await toRead(model)
            }
            minApp = .stop("2027-03-01")
            model.perform(started ? .readCard : .start(.get))
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .unavailable)
            XCTAssertTrue(model.screen.texts.contains("這一版需要更新"))
            XCTAssertEqual(card.taps, 0)
            XCTAssertFalse(model.holdsPIN)
            // A build with no page in the store yet: the sentences without the button.
            XCTAssertFalse(model.screen.texts.contains("到 App Store 更新"))
        }
    }

    /// A lowest version the app cannot read: the card proof does not go on, as with a config it cannot read.
    func testALowestVersionThatCannotBeReadIsSaidOnTheHomeScreen() async throws {
        try await onTheLastDay()
        let model = makeModel(minApp: .unreadable)
        // The document writes the code as `X`.
        values["malformed_response"] = "`X`"
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(model.screen.texts.contains("伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 malformed_response）"))
        XCTAssertEqual(card.taps, 0)
    }

    /// A phone that cannot read a card: the screen in the place of step 1, and nothing leads to a tap.
    func testAPhoneThatCannotReadACardSaysSoInThePlaceOfStepOne() async throws {
        let model = makeModel(canReadCards: false)
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(model.screen.texts, [
            "這支手機不能感應卡片",
            "這支手機沒有 NFC，不能用 app 取得或更新島民證明。",
            "可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        model.perform(.start(.get))
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, 0)
    }

    // The card leaves, the panel is closed (#172) -------------------------------------------------

    /// Whether 回報問題 is on `screen`.
    private func offersReport(_ screen: Screen) -> Bool {
        screen.blocks.contains { if case .action(let button) = $0 { return button.label == Copy.bundled()("stops.report") } else { return false } }
    }

    /// The tap, with the PIN in memory: only the tap is made again, and the PIN is not typed again, when no card came, when the
    /// card left before the PIN went to it, and when it left after it had accepted the PIN. A panel the cardholder closed leaves
    /// the screen as before the button, with no reason written and the PIN still there.
    func testTheTapIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        try await toRead(model)
        let before = model.screen.texts.filter { $0 != "停止播放" }
        let left = "卡片在讀取途中離開了手機。請再感應一次，感應時不要移動卡片。"
        // Before anything was read, or once the PIN was handed over.
        for (read, failure, sentence) in [
            (false, CardFailure.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"), (false, .dropped(.notSent), left), (true, .dropped(.notSent), left),
            (true, .dropped(.accepted), "卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"),
        ] {
            if read { card.nextSignsFail = [failure] } else { card.nextTapsFail = [failure] }
            try await press(try XCTUnwrap(model.screen.buttons.last?.label), in: model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertEqual(Array(model.screen.texts.dropFirst(4).prefix(3)), ["讀取卡片", "停在這裡", sentence], "\(failure)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertFalse(offersReport(model.screen), "\(failure)")
            XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
        }
        card.nextTapsFail = [.cancelled]
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.texts.filter { $0 != "再看一次" }, before, "no reason for a panel that was closed")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertTrue(model.holdsPIN)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "the same tap again, with the PIN that was in memory")
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertEqual(model.pinText, "")
    }

    /// The panel closed: no reason, the screen as before the button, the PIN kept. What goes to the
    /// card is what the field holds: deleted there, the PIN goes to no card.
    func testThePanelClosedLeavesThePINToBeCorrected() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        try await toRead(model)
        for _ in 1...2 {
            card.nextTapsFail = [.cancelled]
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
            XCTAssertFalse(model.screen.blocks.contains { if case .message = $0 { return true } else { return false } }, "no reason")
        }
        try await press("上一步", in: model)
        XCTAssertEqual(model.pinText, backend.pin, "in its field")
        let taps = card.taps
        model.pinText = ""
        XCTAssertFalse(model.holdsPIN, "deleted in the field, it is nowhere")
        try await press("下一步", in: model)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("app_pin.need_pin")), "\(model.screen.texts)")
        XCTAssertEqual(card.taps, taps, "no panel")
        XCTAssertEqual(card.pinsReceived, 0)
        try await toRead(model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The app's timers stand still while the phone sleeps: in front again before the five minutes are over, the app waits for
    /// what is left of them, and not for what was left when the phone went to sleep.
    func testTheFiveMinutesGoOnWhenTheAppIsInFrontAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        // The app has begun to wait for the five minutes, when the phone goes to sleep.
        try await Task.sleep(nanoseconds: 200_000_000)
        // `press` took a second itself, after the card signed at the most.
        pass(4 * 60 + 58)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .confirm, "a moment is left")
        pass(2)
        try await until("the signatures are dropped when it is over, with nothing pressed") { !model.holdsSignatures }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
    }

    /// The server turned the challenge away as too many, before the tap: the PIN is kept, also one the card has accepted, no card is
    /// asked for, and the same button is pressed again.
    func testTooManyBeforeTheTapKeepsThePIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        try await toRead(model)
        func tapTurnedAway() async {
            // The challenge there is, is too old by now: the tap asks for its own.
            pass(CardProofFlow.heldChallengeSeconds)
            let taps = card.taps
            asked.turnAway["challenges"] = [CountingBackend.rateLimited]
            model.perform(.readCard)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("stops.too_many")), "\(model.screen.texts)")
            XCTAssertTrue(model.screen.texts.contains { $0.contains("0123456789abcdef") }, "the request's number: \(model.screen.texts)")
            XCTAssertFalse(model.screen.texts.contains("停在這裡"), "no list")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
            XCTAssertTrue(model.holdsPIN)
            XCTAssertEqual(card.taps, taps, "no panel")
        }
        await tapTurnedAway()
        card.nextSignsFail = [.dropped(.accepted)]
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        await tapTurnedAway()
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The card signed, and the server turned its state away as too many: 上一步 gives up what it signed, and is another card
    /// proof from the PIN, the account typed kept.
    func testTheCardsStateTurnedAwayCanBeGivenUpForThePINAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model, typing: "carol.tw")
        try await toRead(model)
        asked.turnAway["card-state"] = [CountingBackend.busy]
        model.perform(.readCard)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertTrue(model.holdsSignatures)
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(asked.startRequests, 1, "not a start of the home screen")
        try await press("上一步", in: model)
        XCTAssertEqual(typed(in: model), "carol.tw")
        try await press("下一步", in: model)
        try await toRead(model)
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(asked.submitted, [])
    }

    /// Whatever comes into the field while the tap for another list is under way is no PIN: the one the card accepted goes to it.
    func testWhatIsTypedWhileTheCardSignsIsNoPIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.pinText, "")
        card.whileWaiting = { [unowned model] in await MainActor.run { model.pinText = "654321" } }
        card.nextTapsFail = [.noTap]
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.pinText, "")
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(card.pinsReceived, 2)
    }

    /// The card left while the PIN was going to it, and has never accepted this PIN, or it answered what the app does not know:
    /// whether it counted a try is not known. The PIN is not sent again by itself: it is dropped, the PIN's screen says so, and
    /// it is typed again.
    func testAPINThatMayHaveReachedTheCardIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        values["apdu"] = "`X`"
        for (failure, sentence) in [
            (CardFailure.dropped(.sent), "感應在送出 PIN 碼的時候中斷了，不確定卡片有沒有收到。為了不在你不知道的時候多用掉一次 PIN 碼的錯誤次數，app 不會自動重送。請再輸入一次 PIN 碼，再感應一次。"),
            (.failed(code: "apdu"), Copy.bundled()("stops.card_error", ["code": "apdu"])),
        ] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model)
            card.nextSignsFail = [failure]
            try await toRead(model)
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.screen.texts.contains(sentence), "\(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "下一步"])
            XCTAssertFalse(model.holdsPIN, "the PIN is dropped")
            // Without a PIN typed again, no tap.
            try await press("下一步", in: model)
            XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))
            XCTAssertEqual(card.taps, 1)
            try await toRead(model)
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertEqual(card.pinsReceived, 1)
        }
    }

    /// The tap for another list than the card signed: the card has accepted the PIN before, so wherever this tap loses
    /// the card, also while the PIN goes to it, only this tap is made again with the PIN in memory. A panel the cardholder
    /// closed says that nothing was made public. 取消 drops the PIN and the signatures.
    func testTheTapForAnotherListIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let left = "卡片在感應途中離開了手機。請再感應一次。"
        let model = makeModel()
        for end in ["signed", "given up"] {
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            XCTAssertEqual(model.screen.step, .accounts)
            let signatures = card.signatures
            var button = "更新島民證明"
            for (failure, sentence) in [(CardFailure.dropped(.notSent), left), (.dropped(.sent), left), (.dropped(.accepted), left), (.cancelled, "已取消感應，沒有公開任何東西。"), (.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"), (.firstGeneration, Copy.bundled()("app_stops.first_generation"))] {
                card.nextTapsFail = [failure]
                try await press(button, in: model)
                XCTAssertEqual(model.screen.step, .pin)
                XCTAssertTrue(model.screen.texts.contains(sentence), "\(failure): \(model.screen.texts)")
                XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
                XCTAssertEqual(offersReport(model.screen), failure == .firstGeneration, "\(failure): 回報問題 (card-proof.md, step 5, app)")
                XCTAssertEqual(model.screen.cancel?.label, "取消")
                XCTAssertTrue(model.holdsPIN, "the PIN is kept: \(failure)")
                XCTAssertEqual(card.signatures, signatures, "the card did not sign")
                button = "再感應一次"
            }
            if end == "signed" {
                try await press("再感應一次", in: model)
                XCTAssertEqual(model.screen.step, .confirm)
                XCTAssertEqual(card.signatures, signatures + 1)
            }
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertFalse(model.holdsSignatures)
        }
        XCTAssertEqual(asked.submitted, [])
    }

    /// The tap for another list with a PIN typed again, after 上一步 of the confirmation: until the card signed it is the
    /// field's. The panel closed: in its field, to be corrected, and no reason. Anything else shuts the field, with 再感應一次 and
    /// 上一步, also when the card has accepted it; 上一步 is the accounts, and the PIN is gone (card-proof.md, 確認和進行中).
    func testAPINTypedAgainForAnotherListCanBeCorrected() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        let (signatures, pins) = (card.signatures, card.pinsReceived)
        /// The accounts, with another account than the one signed, and on to the PIN.
        func chooseAnother() async throws {
            model.type("carol.tw", on: "threads")
            try await press("下一步", in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertEqual(model.pinText, "", "typed again")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        }
        func hasReason() -> Bool { model.screen.blocks.contains { if case .message = $0 { return true } else { return false } } }
        try await press("上一步", in: model)
        try await chooseAnother()

        // The panel closed: the field is as it was, with the time it had, and what it holds then is what goes to the card.
        model.pinText = "000000"
        card.nextTapsFail = [.cancelled]
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.pinText, "000000")
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(hasReason(), "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertNil(model.screen.cancel)
        model.pinText = backend.pin

        // Another card, and then the panel closed: shut, and shut it stays.
        card.nextTapsFail = [.otherCard]
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains("這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。"), "\(model.screen.texts)")
        for again in [false, true] {
            if again {
                card.nextTapsFail = [.cancelled]
                try await press("再感應一次", in: model)
                XCTAssertFalse(model.screen.texts.contains("已取消感應，沒有公開任何東西。"), "the panel closed is no reason to write")
            }
            XCTAssertFalse(model.screen.takesPIN)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertNil(model.screen.cancel)
        }
        XCTAssertEqual(card.pinsReceived, pins, "no card was handed it")

        // 上一步: the accounts, the PIN gone.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertTrue(model.holdsSignatures)
        try await chooseAnother()

        // Corrected after the panel closed, as the card shows: it takes no other. It accepts it and leaves: the same two buttons,
        // and the same PIN.
        model.pinText = "000000"
        card.nextTapsFail = [.cancelled]
        try await press("感應卡片", in: model)
        model.pinText = backend.pin
        card.nextTapsFail = [.dropped(.accepted)]
        try await press("感應卡片", in: model)
        XCTAssertFalse(model.screen.takesPIN)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertNil(model.screen.cancel)
        XCTAssertTrue(model.holdsPIN)
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.signatures, signatures + 1)
        XCTAssertEqual(asked.submitted, [])
    }

    /// A PIN typed again that the card may have counted: typed once more, the field open and empty.
    func testAPINTypedAgainTheCardMayHaveCountedIsTypedOnceMore() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        card.nextTapsFail = [.dropped(.sent)]
        try await press("感應卡片", in: model)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("app_stops.pin_maybe_received")), "\(model.screen.texts)")
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
    }

    /// What ends the card proof before the PIN goes to a card: said under 讀取卡片, the PIN gone. 重新輸入 PIN 碼 is another card
    /// proof for the same thing: the server is asked again, the PIN's field is empty, and the account typed is kept.
    /// What keeps it from beginning is said on the same screen, with the same button.
    func testThePINAgainKeepsTheAccountTyped() async throws {
        try await onTheLastDay()
        values["network"] = "`X`"
        let say = Copy.bundled()
        for (failure, sentence) in [(CardFailure.firstGeneration, say("app_stops.first_generation")), (.channel, "卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"), (.locked, say("stops.card_locked"))] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model, typing: "carol.tw")
            switch failure {
            case .firstGeneration: card.nextTapsFail = [failure]
            case .channel: card.nextSignsFail = [failure]
            // Locked before: it did not refuse this PIN.
            default: card.triesLeft = 0
            }
            try await toRead(model)
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertEqual(Array(model.screen.texts.dropFirst(4).prefix(3)), ["讀取卡片", "停在這裡", sentence], "\(failure)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["重新輸入 PIN 碼"], "\(failure)")
            XCTAssertFalse(model.holdsPIN, "\(failure)")
            XCTAssertEqual(model.pinText, "")
            XCTAssertEqual(card.signatures, 0)

            asked.configFails = true
            try await press("重新輸入 PIN 碼", in: model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertTrue(model.screen.texts.contains("伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 network）"), "\(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons, [Button(label: "重新輸入 PIN 碼", action: .pinAgain)])
            asked.configFails = false
            let challenges = asked.asked["challenges", default: 0]
            try await press("重新輸入 PIN 碼", in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 6))
            XCTAssertEqual(model.pinText, "")
            XCTAssertEqual(asked.asked["challenges", default: 0], challenges + 1, "a challenge of its own")
            XCTAssertEqual(asked.startRequests, 1, "the mark is the home screen's")
            try await press("上一步", in: model)
            XCTAssertEqual(typed(in: model), "carol.tw")
            try await press("下一步", in: model)
            card.triesLeft = 3
            try await toRead(model)
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertEqual(printed(on: model.screen)?.sentence, "有人用一張自然人憑證，表示 Threads 的 @carol.tw 是台灣人")
            // Not after it: 取消 and a card proof begun again have an empty field.
            try await press("取消", in: model)
            try await start(.get, in: model)
            XCTAssertEqual(typed(in: model), "")
        }
    }

    /// The PIN's step after the accounts as the card has them is no step before theirs, where they were one step more.
    func testThePINAfterTheAccountsIsNotAStepBefore() async throws {
        try await onTheLastDay()
        let model = makeModel()
        // 停用 of a card that has no account: the accounts are the third of six, and the step of the tap for another list is that one too.
        try await tapCard(model, for: .withdraw)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
        model.type("bob", on: "threads")
        card.nextTapsFail = [.noTap]
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 3, of: 6))
    }

    /// A PIN the card refuses ends the card proof at once (card-proof.md, PIN 碼不正確之後): the home screen says what the card
    /// said is left and whose card it is, the name masked, the PIN is gone, and nothing was asked of the server. Wrong at the tap for another list too.
    func testAPINTheCardRefusesEndsTheCardProof() async throws {
        try await onTheLastDay()
        let refused = "PIN 碼不正確，這次沒有完成，也沒有公開任何東西。"
        let whose = "這張卡片是 測○○戶 的。"
        let again = "請先確認 PIN 碼，再重新開始。"
        for (tries, lines, reason) in [
            (3, [refused, whose, "卡片回報還剩 2 次輸入機會；累計輸入錯誤三次，卡片會被鎖住。", again], "pin_incorrect"),
            (2, [refused, whose, "卡片回報只剩 1 次輸入機會：再輸入錯誤一次，卡片就會被鎖住。", again], "pin_incorrect"),
            (nil, [refused, whose, "累計輸入錯誤三次，卡片會被鎖住。", again], "pin_incorrect"),
            (1, ["PIN 碼不正確，已經累計輸入錯誤三次，卡片被鎖住了。這次沒有完成，也沒有公開任何東西。", whose, "請到內政部憑證管理中心的網站解鎖。"], "card_locked"),
        ] as [(Int?, [String], String)] {
            let model = makeModel()
            try await toPIN(model)
            card.triesLeft = tries
            let pins = card.pinsReceived
            try await toRead(model, typing: "000000")
            try await press("感應卡片", in: model)
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertEqual(model.screen.warnings, [Notice(text: lines.joined(separator: "\n"), button: nil, stop: true)])
            XCTAssertFalse(model.holdsPIN)
            XCTAssertEqual(card.pinsReceived, pins + 1, "sent once")
            XCTAssertEqual(card.signatures, 0)
            XCTAssertEqual(asked.asked["card-state", default: 0], 0)
            XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], reason)
            // The next card proof starts, and the note is gone.
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .accounts)
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.warnings, [])
        }
        card.triesLeft = 3
        let model = makeModel()
        try await toConfirmation(model)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = "000000"
        try await press("感應卡片", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(model.screen.texts.contains { $0.hasPrefix("\(refused)\n\(whose)\n") })
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
    }

    /// No secure channel with the card at the tap for another list: the PIN and the signatures are dropped, and
    /// the only way on is back to the start.
    func testNoChannelAtTheTapForAnotherListEndsTheCardProof() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        card.nextSignsFail = [.channel]
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["回到開頭"])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(card.signatures, 2, "those of the first tap")
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
    }

    // ---------------------------------------------------------------------------

    /// Two days after the back end started: the last day the test of the
    /// four kinds uses, on which it makes no record, so that these tests,
    /// which make none either, can run before it or after it.
    private func onTheLastDay() async throws {
        now = backend.start.addingTimeInterval(2 * 24 * 3600)
        try await backend.setClock(now)
    }

    /// Time passes, on both clocks.
    private func pass(_ seconds: TimeInterval) {
        now = now.addingTimeInterval(seconds)
        elapsed += seconds
    }

    /// A model as the app makes its own, with the card and the back end of
    /// this test. `opened`: it has asked for `config`, as the screen makes
    /// it do when it is first drawn.
    /// `keeping`: the model keeps the island proof of a card proof done (KeptProofs, in `keptStore`); the others' home
    /// screen is the introduction whatever was done before.
    private func makeModel(opened: Bool = true, card: Card? = nil, canReadCards: Bool = true, minApp: MinApp = .ok, storePage: URL? = nil, keeping: Bool = false) -> CardProofModel {
        let backend = self.backend!
        let asked = CountingBackend(HTTPBackend(site: backend.origin, publicFiles: backend.origin))
        // Until the app asked for the card, the server sends no other answer (Asking).
        let hold: @MainActor (String) async -> Void = { [unowned self] in await self.askings.last?.hold($0) }
        if keeping {
            asked.submitAnswered = { [unowned self] in self.submissionAnswered($0) }
            asked.hold = hold
        }
        if let before = self.asked { submitted += before.submitted }
        self.asked = asked
        notifier = FakeNotifier()
        reminderStore = MemoryReminderStore()
        reminders = Reminders(store: reminderStore, notifier: notifier, clock: { [unowned self] in self.now })
        let flow = flowDependencies(card: card)
        let kept = keeping ? KeptProofs(store: keptStore, backend: RecordingPages(
                backend: HTTPBackend(site: backend.origin, publicFiles: backend.origin),
                recorder: Recorder(asked: { [unowned self] in
                    self.pagesAsked.append($0)
                    self.askings.last?.asked($0)
                }, hold: hold),
                imageAnswered: { [unowned self] in self.askings.last?.imageAnswered($0) })) : nil
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: flow,
            copy: Copy.bundled(),
            appCopy: Copy.bundled("app"),
            reminders: reminders,
            openSchedule: { [unowned self] in self.scheduleOpened += 1 },
            openSettings: {},
            site: backend.origin,
            open: { [unowned self] in self.opened.append($0) },
            copyText: { [unowned self] in self.copied.append($0) },
            share: { [unowned self] in self.shared.append($0) },
            canReadCards: { canReadCards },
            minApp: { [unowned self] _, _ in self.minApp ?? minApp },
            storePage: storePage,
            kept: kept,
            faces: RecordingFaces(
                backend: HTTPBackend(site: backend.origin, publicFiles: backend.origin),
                recorder: Recorder(asked: { [unowned self] in
                    self.facesAsked.append($0)
                    if $0.hasPrefix("card-face"), let once = self.whileChoosing {
                        self.whileChoosing = nil
                        once()
                    }
                }, hold: hold), fails: { [unowned self] in self.choosingFails })))
        keptForTried = kept
        if keeping {
            // Told before the change: looked at once it is there.
            model.objectWillChange.receive(on: DispatchQueue.main).sink { [weak self, weak model] _ in
                MainActor.assumeIsolated { self?.askings.last?.shows(model?.screen.faces?.image) }
            }.store(in: &screens)
        }
        if opened { model.open() }
        return model
    }

    /// What a flow is made with, the back end the one of the model made last.
    private func flowDependencies(card: Card? = nil) -> CardProofFlow.Dependencies {
        if asked == nil { asked = CountingBackend(HTTPBackend(site: backend.origin, publicFiles: backend.origin)) }
        let asked = self.asked!
        return CardProofFlow.Dependencies(
            proofLog: .test,
            backend: asked,
            card: card ?? self.card,
            clock: { [unowned self] in self.now },
            crlNumbers: MemoryCRLNumbers(),
            openSession: backend.openSession,
            proofFiles: BundledFile.proofFiles(for:),
            counts: Counts(Counts.Dependencies(
                send: { [unowned self] body in
                    if let count = (try? JSONSerialization.jsonObject(with: body)) as? [String: String] { self.countsSent.append(count) }
                    // On to the Worker, which takes it as from the app.
                    Task { await asked.count(body) }
                },
                clock: { [unowned self] in self.now },
                random: { Data((0..<$0).map { _ in UInt8.random(in: 0...255) }) },
                stored: { [unowned self] in self.deviceIDStored },
                store: { [unowned self] in self.deviceIDStored = $0 },
                osVersion: UIDevice.current.systemVersion,
                appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                model: Counts.machine())),
            elapsed: { [unowned self] in self.elapsed })
    }

    /// The server's answer to a submission, as it goes to the app: what the app is to ask of the card now. `card-page`, and the
    /// image where the phone has none of the version the answer gives.
    private func submissionAnswered(_ body: Data) {
        let answer = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let kinds = (answer?["kinds"] as? [[String: Any]] ?? []).compactMap { $0["kind"] as? String }
        // Everything withdrawn: there is no card to ask for.
        if !kinds.isEmpty, kinds.allSatisfy({ $0 == "withdraw" }) { return }
        let kept = keptStore.proof
        let hasImage = kept?.cardImage != nil && kept?.cardImageOf == answer?["card_image_version"] as? String
        askings.append(Asking(image: !hasImage, thumbnailsBefore: Answers.thumbnails))
    }

    /// A card proof for `intent`, started where the cardholder starts it: the home screen's button, or a row of the settings,
    /// which has the model start it as here (IamrealApp).
    private func start(_ intent: Intent, in model: CardProofModel) async throws {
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

    /// To 輸入 PIN 碼: `account` typed where it is typed first. @bob is an account of the document's examples.
    private func toPIN(_ model: CardProofModel, for intent: Intent = .get, typing account: String = "bob") async throws {
        try await start(intent, in: model)
        if intent.fillsFirst {
            model.type(account, on: "threads")
            try await press("下一步", in: model)
        }
        XCTAssertEqual(model.screen.step, .pin)
    }

    /// From 輸入 PIN 碼 to 感應卡片, with `typed` in the field; the card's own PIN when there is none.
    private func toRead(_ model: CardProofModel, typing typed: String? = nil) async throws {
        model.pinText = typed ?? backend.pin
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .read, "\(model.screen.texts)")
    }

    /// The one tap: to the confirmation, or to what the card has that is not what was pressed.
    private func tapCard(_ model: CardProofModel, for intent: Intent = .get, typing account: String = "bob") async throws {
        try await toPIN(model, for: intent, typing: account)
        try await toRead(model)
        try await press("感應卡片", in: model)
    }

    /// To the confirmation of @bob as a first island proof: the card of these tests has no account.
    private func toConfirmation(_ model: CardProofModel) async throws {
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
    }

    /// Presses the button with these words on the screen, waits for what
    /// it starts to end, and checks the screen it leaves against the copy.
    private func press(_ label: String, in model: CardProofModel, file: StaticString = #filePath, line: UInt = #line) async throws {
        func within(_ block: Block) -> [Button] {
            switch block {
            case .button(let button, _), .linked(_, let button, _, _), .action(let button): return [button]
            case .buttons(let buttons): return buttons
            case .demo(let demo): return [demo.control]
            case .senseDemo(let demo): return [demo.control]
            case .account(let row): return row.preview.map { [$0] } ?? []
            // Under a question: what its answer holds, once it is opened.
            case .question(_, let answer): return answer.flatMap(within)
            default: return []
            }
        }
        let inline = (model.screen.blocks + model.screen.under).flatMap(within)
        var home: [Button] = []
        if case .kept(let kept) = model.screen.home { home = [kept.card] + kept.rows.map(\.button) + (kept.ask.map { [$0.yes, $0.no] } ?? []) }
        // 你的島民證明 and the page of faces: 看全部 or 換一張卡面, the categories, each face by its name.
        if let faces = model.screen.faces {
            home += (faces.all.map { [$0] } ?? []) + (faces.change.map { [$0] } ?? []) + faces.categories + faces.tiles.map { Button(label: $0.name, action: $0.action) }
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

    /// Every sentence on the screen is one of design/copy/card-proof.md.
    private func checkAgainstTheCopy(_ screen: Screen, file: StaticString, line: UInt) {
        // Being tried: its words are not in the document yet.
        if tried { return }
        document.check(screen, values: values, file: file, line: line)
    }

    /// The short ID the confirm screen shows.
    /// The island ID step 5 shows under the sentence it prints: "{date}・島民編號 {short_id} 開頭".
    private func shortID(on screen: Screen) throws -> String {
        let dated = try XCTUnwrap(printed(on: screen)?.notes.first)
        let value = try XCTUnwrap(dated.components(separatedBy: "・島民編號 ").last)
        XCTAssertTrue(value.hasSuffix(" 開頭"))
        let id = String(value.dropLast(" 開頭".count))
        XCTAssertEqual(id.count, 10)
        return id
    }

    /// The sentence step 5 prints, with one platform, and the small lines under it.
    private func printed(on screen: Screen) -> (sentence: String, notes: [String])? {
        for case .signed(let sentence, _, let notes) in screen.blocks { return (sentence, notes.map(\.value)) }
        return nil
    }

    /// The demonstration of where the card goes.
    private func senseDemonstration(on screen: Screen) -> SenseDemo? {
        for case .senseDemo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The demonstration of hanging the link.
    private func demonstration(on screen: Screen) -> HangDemo? {
        for case .demo(let demo) in screen.blocks { return demo }
        return nil
    }

    /// The short ID in the link that is to be hung.
    private func shortIDInTheLink(on screen: Screen) -> String? {
        for case .link(let link) in screen.blocks { return link.components(separatedBy: "/p/").last }
        return nil
    }

    /// What the field of Threads holds.
    private func typed(in model: CardProofModel) -> String? {
        for case .account(let row) in model.screen.blocks where row.platform == "threads" { return row.text }
        return nil
    }

    // Too many people (#420) -----------------------------------------------------------

    /// What a screen says under the item it stopped at, the request ID of this run standing where the copy has its example.
    private func checkWithTheRequestID(_ model: CardProofModel) {
        values["0123456789abcdef"] = "3f9c2a7e5b1d4c80"
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        values["0123456789abcdef"] = nil
    }

    /// A card proof to the accounts with the server turning requests away as too many
    /// (docs/api/card-proof.md, "Rules for every endpoint"; ADR-0026): the
    /// config step 1 asks as the app comes back changes nothing; the start
    /// (`config?start`) turned away keeps step 1, which says so above
    /// the button, and no PIN is asked for; the start
    /// answered, no other config is asked for; the
    /// challenge turned away, no tap is made; the card's state turned away,
    /// 再試一次 asks again without a tap.
    private func tooManyToTheList(_ model: CardProofModel) async throws {
        let say = Copy.bundled()
        // The config of step 1 as the app comes back.
        for _ in 0..<500 where asked.asked["config", default: 0] < 2 {
            asked.turnAway["config"] = [CountingBackend.rateLimited]
            model.cameBack()
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        for _ in 0..<500 where asked.turnAway["config"] != [] { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(asked.turnAway["config"], [], "step 1 asked config as the app came back, and it was turned away")
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertFalse(model.screen.texts.contains(say("before.busy")) || model.screen.texts.contains(say("before.paused")), "step 1's config turned away: step 1 as it was")

        // The start turned away: busy, then rate limited.
        for failure in [CountingBackend.busy, CountingBackend.rateLimited] {
            asked.turnAway["config?start"] = [failure]
            let (starts, taps) = (asked.startRequests, card.taps)
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .home, failure.code)
            XCTAssertEqual(model.screen.blocks.last, .message(say("before.busy")), "\(failure.code): the sentence right above the button")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"], failure.code)
            XCTAssertEqual(asked.startRequests, starts + 1, "\(failure.code): config asked with the mark, once")
            XCTAssertEqual(card.taps, taps, "\(failure.code): no card tapped")
            if failure == CountingBackend.busy { await Snapshot.save(model, as: "1-busy") }
        }

        // The start goes through, with no other config. The challenge it
        // asks for is turned away: that is no stop, and the tap asks for its own (#553).
        asked.turnAway["challenges"] = [CountingBackend.busy]
        let plain = asked.asked["config", default: 0]
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .accounts, "with the start's config")
        XCTAssertFalse(model.screen.texts.contains(say("before.busy")))
        XCTAssertEqual(asked.asked["config", default: 0], plain, "the start's config is the card proof's")
        // Asked for while the first screen comes up.
        for _ in 0..<500 where asked.turnAway["challenges"] != [] { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertEqual(asked.turnAway["challenges"], [], "the start asked for a challenge, and it was turned away")
        model.type("bob", on: "threads")
        try await press("下一步", in: model)
        try await toRead(model)

        // The challenge turned away, before the tap: no card is asked for, and the PIN is kept for 感應卡片 pressed again.
        asked.turnAway["challenges"] = [CountingBackend.rateLimited]
        let before = card.taps
        model.perform(.readCard)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        XCTAssertEqual(model.screen.step, .read)
        XCTAssertTrue(model.screen.texts.contains(say("stops.too_many")), "the challenge: \(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片"])
        XCTAssertEqual(card.taps, before, "the challenge turned away: no tap")
        XCTAssertTrue(model.holdsPIN, "the challenge turned away: the PIN is kept")
        await Snapshot.save(model, as: "3-busy-challenge")

        // The card's state turned away: the card signed, and 再試一次 asks again.
        asked.turnAway["card-state"] = [CountingBackend.busy]
        model.perform(.readCard)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        XCTAssertEqual(model.screen.step, .read)
        let texts = model.screen.texts
        let halted = texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { texts[$0 - 1] }, "查這張卡片現在對應的 Threads 帳號")
        XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.too_many"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap another list would take")
        XCTAssertTrue(model.holdsSignatures)
        await Snapshot.save(model, as: "3-busy")
        let (taps, pins, states) = (card.taps, card.pinsReceived, asked.asked["card-state", default: 0])
        try await press("再試一次", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.pinText, "")
        XCTAssertEqual(card.taps, taps, "再試一次: no tap")
        XCTAssertEqual(card.pinsReceived, pins, "再試一次: no PIN to the card")
        XCTAssertEqual(asked.asked["card-state"], states + 1)
    }

    /// The confirmation's `button` pressed, with the record turned away as too
    /// many: it stops at 送出 with 再試一次 and 取消, and 再試一次 sends the
    /// same record again. The card is not asked for.
    private func tooManyAtTheSubmission(_ model: CardProofModel, button: String) async throws {
        let say = Copy.bundled()
        asked.turnAway["records"] = [CountingBackend.busy]
        let taps = card.taps
        pass(1)
        model.perform(try XCTUnwrap(model.screen.buttons.first { $0.label == button }).action)
        while let work = model.work { await work.value }
        checkWithTheRequestID(model)
        let texts = model.screen.texts
        XCTAssertEqual(model.screen.step, .confirm)
        let halted = texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { texts[$0 - 1] }, "送出")
        XCTAssertEqual(halted.map { texts[$0 + 1] }, say("stops.too_many"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["再試一次"])
        XCTAssertEqual(model.screen.cancel?.label, "取消")
        XCTAssertFalse(texts.contains(say("stops.submit_failed")))
        await Snapshot.save(model, as: "5-busy-submit")
        try await press("再試一次", in: model)
        XCTAssertEqual(card.taps, taps, "no tap")
        XCTAssertEqual(asked.asked["records"], 2)
    }

    // Card proofs stopped -----------------------------------------------------------

    /// The maintainer stops taking card proofs, and takes them again
    /// (app-backend.ts, PUT /__app-test/paused; #394, #402): the app opened
    /// while they are stopped says so at step 1, in place of 取得我的島民證明, and
    /// asks again as it comes back; stopped after step 1, `challenges` answers
    /// `paused` before the tap, then `records` after the confirmation:
    /// stops.paused, and only 回到開頭, after which step 1 says they are
    /// stopped. No record is made.
    private func cardProofsStopped() async throws {
        let say = Copy.bundled()
        func until(_ what: String, _ condition: () -> Bool) async throws {
            for _ in 0..<500 where !condition() { try await Task.sleep(nanoseconds: 20_000_000) }
            XCTAssertTrue(condition(), what)
        }
        func stepOneStopped(_ model: CardProofModel, _ context: String) async throws {
            try await until("\(context): step 1 says card proofs are stopped") { model.screen.texts.contains(say("before.paused")) }
            XCTAssertEqual(model.screen.step, .home, context)
            XCTAssertFalse(model.screen.buttons.map(\.label).contains("取得我的島民證明"), "\(context): no 取得我的島民證明")
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        }
        /// Presses the way on, which stops: the request ID of this run stands where the copy has its example.
        func goesOnAndStops(_ model: CardProofModel) async throws {
            let button = try XCTUnwrap(model.screen.buttons.last)
            pass(1)
            model.perform(button.action)
            while let work = model.work { await work.value }
            let prefix = say("stops.request_id", ["request_id": ""])
            let ids = model.screen.texts.filter { $0.hasPrefix(prefix) && $0 != prefix }.map { String($0.dropFirst(prefix.count)) }
            for id in ids { values[id] = "3f9c2a7e5b1d4c80" }
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            for id in ids { values[id] = nil }
        }
        let requestID = say("stops.request_id", ["request_id": ""])
        func stopped(_ model: CardProofModel, on step: Screen.Step, _ context: String) {
            let texts = model.screen.texts
            XCTAssertEqual(model.screen.step, step, context)
            XCTAssertTrue(texts.contains(say("stops.paused")), "\(context): \(texts)")
            XCTAssertTrue(texts.contains { $0.hasPrefix(requestID) && $0 != requestID }, "\(context): the request ID")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["回到開頭"], "\(context): only 回到開頭, not 再試一次")
            XCTAssertNil(model.screen.cancel, context)
            XCTAssertFalse(model.holdsPIN, context)
        }

        // The app opened while card proofs are stopped; taken again while it was away.
        try await backend.setPaused(true)
        let model = makeModel()
        try await stepOneStopped(model, "opened while card proofs are stopped")
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        XCTAssertFalse(model.screen.texts.contains(say("before.paused")))

        // Stopped after step 1: challenges answers paused, before the tap. The challenge the start asks for is turned
        // away, so that the tap asks for its own (#553).
        asked.turnAway["challenges"] = [CountingBackend.busy]
        try await toPIN(model)
        try await toRead(model)
        try await backend.setPaused(true)
        let taps = card.taps
        try await goesOnAndStops(model)
        stopped(model, on: .read, "challenges paused")
        XCTAssertEqual(card.taps, taps, "challenges paused: the card was not asked to sign")
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "challenges paused, 回到開頭")

        // Stopped once the challenge was issued: records answers paused, after the card signed and the proof was computed.
        try await backend.setPaused(false)
        model.cameBack()
        try await until("card proofs taken again: 取得我的島民證明") { model.screen.buttons.map(\.label) == ["取得我的島民證明"] }
        try await toConfirmation(model)
        asked.beforeSubmit = { [backend] in try await backend!.setPaused(true) }
        try await goesOnAndStops(model)
        asked.beforeSubmit = nil
        stopped(model, on: .confirm, "records paused")
        let halted = model.screen.texts.firstIndex(of: say("common.halted"))
        XCTAssertEqual(halted.map { model.screen.texts[$0 - 1] }, "送出")
        try await press("回到開頭", in: model)
        try await stepOneStopped(model, "records paused, 回到開頭")

        // Taken again: the first declaration goes through, with a card that has not been tapped yet.
        try await backend.setPaused(false)
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
    }
}

/// What the app asks of the card as soon as a submission is answered (#880): all of it at once. Until it did, the server
/// sends no other answer, so an app that waits for another answer first never gets to it, however fast or slow this machine is (#911).
@MainActor
private final class Asking {
    /// From the submission's answer to the last request, and from the image's answer to the screen that shows it: of the
    /// shortest card proof, and of the first.
    static let shortestLimitMs = 500.0
    static let firstLimitMs = 1_000.0
    /// How long the answers are held back at most: less than `until` waits, so that what is said first is what the app did not ask for.
    static let heldAtMostSeconds = 8.0

    /// The card's image is asked for too.
    let image: Bool
    /// How many thumbnails had been answered by the submission's answer.
    let thumbnailsBefore: Int
    /// How long after the submission's answer the last of it was asked.
    private(set) var askedMs: Double?
    /// How long after the image was answered the screen showed it; nil when the screen was left before.
    private(set) var shownMs: Double?

    private var left: Set<String>
    private let submitted = ProcessInfo.processInfo.systemUptime
    private var answeredImage: (data: Data, at: TimeInterval)?
    private var held: [(what: String, go: CheckedContinuation<Void, Never>)] = []
    private var over = false

    init(image: Bool, thumbnailsBefore: Int) {
        self.image = image
        self.thumbnailsBefore = thumbnailsBefore
        left = image ? ["card-page", "card-image"] : ["card-page"]
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.heldAtMostSeconds * 1_000_000_000))
            guard let self, !self.over else { return }
            XCTFail("the app did not ask for \(self.left.sorted()) in \(Int(Self.heldAtMostSeconds)) s of the submission's answer; meanwhile it had no answer to \(self.held.map(\.what))")
            self.end()
        }
    }

    /// The app asks for `what`, as it comes in.
    func asked(_ what: String) {
        guard !over, left.remove(what) != nil, left.isEmpty else { return }
        askedMs = (ProcessInfo.processInfo.systemUptime - submitted) * 1_000
        end()
    }

    /// Returns once the answer to `what` may go.
    func hold(_ what: String) async {
        if over { return }
        await withCheckedContinuation { held.append((what, $0)) }
    }

    /// The card's image goes to the app.
    func imageAnswered(_ data: Data) {
        if image, answeredImage == nil { answeredImage = (data, ProcessInfo.processInfo.systemUptime) }
    }

    /// The screen changed: its card is drawn with `data`.
    func shows(_ data: Data?) {
        guard shownMs == nil, let answeredImage, data == answeredImage.data else { return }
        shownMs = (ProcessInfo.processInfo.systemUptime - answeredImage.at) * 1_000
    }

    private func end() {
        over = true
        let waiting = held
        held = []
        for one in waiting { one.go.resume() }
    }
}

/// What a test hears of the app's requests: each as it is asked, and its answer, which waits until it may go.
private struct Recorder {
    let asked: @MainActor (String) -> Void
    let hold: @MainActor (String) async -> Void

    /// The answer of `request`, once it may go: also of a request under way when the answers began to be held back.
    func answer<T>(_ what: String, _ request: () async throws -> T) async throws -> T {
        await asked(what)
        do {
            let answer = try await request()
            await hold(what)
            return answer
        } catch {
            await hold(what)
            throw error
        }
    }
}

/// How long the server takes to answer what 你的島民證明 is made of, on an ordinary network: about what the test site took
/// on 2026-12-03 (#880). `slow`: the requests below take that long.
@MainActor
private enum Answers {
    static var slow = false
    /// How many thumbnails were answered since the test began.
    static var thumbnails = 0

    static func wait(_ milliseconds: UInt64) async throws {
        if slow { try await Task.sleep(nanoseconds: milliseconds * 1_000_000) }
    }
}

/// The server's requests of choosing a face, through to it, each told by its name and, for a face, its code.
private struct RecordingFaces: FaceBackend {
    let backend: HTTPBackend
    let recorder: Recorder
    var fails: @MainActor () -> Bool = { false }

    func faces() async throws -> Data {
        try await recorder.answer("faces") {
            try await Answers.wait(900)
            return try await backend.faces()
        }
    }

    func thumbnail(_ path: String) async throws -> Data {
        let image = try await recorder.answer("thumbnail") {
            try await Answers.wait(230)
            return try await backend.thumbnail(path)
        }
        await MainActor.run { Answers.thumbnails += 1 }
        return image
    }

    func facePreview(shortID: String, face: String) async throws -> Data {
        try await recorder.answer("face-preview \(face)") {
            try await Answers.wait(1_000)
            return try await backend.facePreview(shortID: shortID, face: face)
        }
    }

    func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String? {
        try await recorder.answer("card-face \(face)") {
            // Sent with the permit alone: no scope string, no scoped ID (HTTPBackend.chooseFace).
            if card == nil { await recorder.asked("alone \(face)") }
            if await fails() { throw BackendFailure(code: "busy", requestID: "0123456789abcdef", status: 503) }
            return try await backend.chooseFace(card, permit: permit, face: face)
        }
    }
}

/// The server's two requests of a kept island proof, through to it, each told by its name as it is asked.
private struct RecordingPages: CardPageBackend {
    let backend: HTTPBackend
    let recorder: Recorder
    /// Told the card's image as it goes to the app.
    let imageAnswered: @MainActor (Data) -> Void

    func cardPage(shortID: String) async throws -> Data {
        try await recorder.answer("card-page") {
            try await Answers.wait(300)
            return try await backend.cardPage(shortID: shortID)
        }
    }

    func cardImage(shortID: String, ordinal: Int) async throws -> Data {
        let image = try await recorder.answer("card-image") {
            try await Answers.wait(1_000)
            return try await backend.cardImage(shortID: shortID, ordinal: ordinal)
        }
        await imageAnswered(image)
        return image
    }
}
