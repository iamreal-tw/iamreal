import Combine
import UIKit
import XCTest
@testable import IamrealApp

/// The card proof screens with fake cards and a local backend substitute.
/// The complete flow installs the Worker fixture and independently checks the log it writes.
@MainActor
final class CardProofTests: XCTestCase {
    var backend: TestBackend!
    private var offline: OfflineCardProofBackend?
    var backendClient: any Backend & CardPageBackend & FaceBackend {
        if let offline { return offline }
        return HTTPBackend(site: backend.origin, publicFiles: backend.origin)
    }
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
    var checkFirstCardOrder = false
    /// The card's image does not come, for as long as this is set.
    var imageHeld = false
    var screens: Set<AnyCancellable> = []
    /// Done once, as the next face is being chosen: before the server has its `card-face`.
    var whileChoosing: (() -> Void)?
    var deviceIDStored: String?
    /// The record bodies every model of a test sent.
    var submitted: [Data] = []

    override func setUp() async throws {
        let fixture = try OfflineCardProofBackend.load()
        offline = fixture.client
        try openFixture(fixture.card)
    }

    func setBackendClock(_ date: Date) async throws {
        if let offline {
            offline.clock = date
        } else {
            try await backend.setClock(date)
        }
    }

    private func openFixture(_ fixture: TestBackend) throws {
        backend = fixture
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
            "測試設計師": "島民證明",
            "第一類": "海棠花玻璃",
            "第二類": "台灣的動物",
        ]
    }

    /// The server does not take the next faces chosen.
    var choosingFails = false
    /// Nor does it say what the card is now.
    var pagesFail = false
    var pageDisplayStop: String?

    // The four kinds, one card ------------------------------------------------------

    private func declareWithWorker(throughFirstRecordOnly: Bool) async throws {
        let worker = try TestBackend.load()
        try XCTSkipIf(worker.firstRecordOnly != throughFirstRecordOnly, "the Worker fixture selects the other card proof test")
        offline = nil
        try openFixture(worker)
        try await backend.setClock(now)
        // Card proofs stopped and taken again (#394, #402): the first declaration is the card proof that goes through after.
        try await cardProofsStopped()
        try await declares(throughFirstRecordOnly: throughFirstRecordOnly)
    }

    // .github/workflows/checks-old-apps.yml runs this test of the apps in the stores by its name (#1771): keep it.
    func testAFirstRecordIsAccepted() async throws {
        try await declareWithWorker(throughFirstRecordOnly: true)
    }

    /// The full sequence starts each card proof where a cardholder does.
    /// It advances the clock after three records the first day, the daily limit for one card.
    func testACardDeclaresComesAgainSwitchesAndWithdraws() async throws {
        try await declareWithWorker(throughFirstRecordOnly: false)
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
