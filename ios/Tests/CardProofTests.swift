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
///
/// This file holds what every test shares and the test of the four kinds. Its sections, and the other tests by
/// what they are about, are extensions in CardProof/Sections/; what they share is in CardProof/Tools/.
@MainActor
final class CardProofTests: XCTestCase {
    var backend: TestBackend!
    var card: FakeCard!
    /// The device's clock, and the one that only goes forward: `pass` moves both, as time does.
    var now = Date()
    var elapsed: TimeInterval = 1_000
    /// What the app opened outside itself, and what it put on the clipboard.
    var opened: [URL] = []
    var copied: [String] = []
    var shared: [String] = []
    /// The back end of the model made last, which counts what it is asked.
    var asked: CountingBackend!
    var document: CopyDocument!
    /// The values of this run that stand where the document has an example.
    var values: [String: String] = [:]
    /// The system's notifications and what the phone keeps of the reminder, for the model made last.
    var notifier: FakeNotifier!
    var reminderStore: MemoryReminderStore!
    var reminders: Reminders!
    /// How many times the app opened the screen to choose the reminder's interval and time.
    var scheduleOpened = 0
    /// What the lowest version says of the build, when a test changes it under a model.
    var minApp: MinApp?
    /// The counts the models of a test sent, read, in the order they were sent (#434); and the card proof device ID as the
    /// phone keeps it, the same for every model of a test, as for one phone.
    var countsSent: [[String: String]] = []
    /// What the phone keeps of its last island proof, the same for every model of a test that keeps one; and what those
    /// models asked the server of it, in order.
    var keptStore = MemoryKeptProofStore()
    var pagesAsked: [String] = []
    /// What every model of a test asked the server of choosing a face (RecordingFaces), in order.
    var facesAsked: [String] = []
    /// Of each card proof of a model that keeps one, not a withdrawal: what was asked of the card after it, the last one last.
    var askings: [Asking] = []
    /// The card's image does not come, for as long as this is set.
    var imageHeld = false
    var screens: Set<AnyCancellable> = []
    /// Done once, as the next face is being chosen: before the server has its `card-face`.
    var whileChoosing: (() -> Void)?
    var deviceIDStored: String?
    /// The record bodies every model of a test sent.
    var submitted: [Data] = []

    override func setUp() async throws {
        backend = try TestBackend.load()
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
        now = backend.start
        Answers.thumbnails = 0
        document = try CopyDocument.load()
        // Map the fixture values to the document's examples (card-proof.md, 你的島民證明和卡面).
        values = [
            "測○○戶": "王○明",
            backend.origin.host ?? "": "iamreal.tw",
            "測試卡面甲": "海棠花玻璃・白",
            "測試卡面乙": "台灣藍鵲",
            "測試設計師": "島民證明提供",
            "第一類": "海棠花玻璃",
            "第二類": "台灣的動物",
        ]
    }

    /// The server does not take the next faces chosen.
    var choosingFails = false
    /// Nor does it say what the card is now.
    var pagesFail = false
    var pageRedacted = false

    // The four kinds, one card ------------------------------------------------------

    /// A first declaration, three card proofs again, a switch, a new card's first declaration and a withdrawal of the one before it,
    /// in that order: the proof log then holds `first`, `refresh`, `refresh`, `refresh`, `switch`, `first`, `withdraw` on Threads.
    /// Those from the last `refresh` on are on the next day: the back end writes at most 3 records of a card a day. Each is started where a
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
        let secondReceipt = try await aNewCard()
        // What the phone keeps of the card before it withdraws.
        let before = keptStore.proof
        try await withdraws()
        try await updatesACardThatDeclaresNothing(keeping: before)
        ownTimeChecked()
        countsChecked()
        try await recoversRedactedAccounts(receipt: secondReceipt)
    }

    /// The cardholder's other card, of the same PIN, which the proof log has nothing of until `aNewCard`.
    lazy var newCard = FakeCard(certificates: backend.second.certificates, privateKey: backend.second.privateKey, pin: backend.pin)

}
