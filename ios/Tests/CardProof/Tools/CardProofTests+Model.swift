import Combine
import UIKit
import XCTest
@testable import IamrealApp

// The model as the tests make it, for CardProofTests: its back end, its card, what it keeps.
extension CardProofTests {
    /// A model as the app makes its own, with the card and the back end of
    /// this test. `opened`: it has asked for `config`, as the screen makes
    /// it do when it is first drawn.
    /// `keeping`: the model keeps the island proof of a card proof done (KeptProofs, in `keptStore`); the others' home
    /// screen is the introduction whatever was done before.
    func makeModel(opened: Bool = true, card: Card? = nil, canReadCards: Bool = true, minApp: MinApp = .ok, storePage: URL? = nil, keeping: Bool = false, expectNoProof: Bool = false, recordBody: Data? = nil, pageBackend: CardPageBackend? = nil, faceBackend: FaceBackend? = nil, interruptedProof: InterruptedProof? = nil, beforeProof: ((DeviceCore.Session) throws -> Void)? = nil) -> CardProofModel {
        let backend = self.backend!
        let asked = CountingBackend(backendClient)
        let starts = CardRequestStarts()
        // Until the app asked for the card, the server sends no other answer (Asking).
        let hold: @MainActor (String) async -> Void = { [unowned self] what in
            await self.askings.last?.hold(what)
            while what == "card-image", self.imageHeld { try? await Task.sleep(nanoseconds: 20_000_000) }
        }
        if keeping {
            asked.measuresProofMemory = true
            asked.requestStarted = starts.record
            asked.submitAnswered = { [unowned self] in self.submissionAnswered($0, receivedAt: $1, starts: starts) }
            asked.hold = hold
        }
        if let before = self.asked { submitted += before.submitted }
        self.asked = asked
        notifier = FakeNotifier()
        reminderStore = MemoryReminderStore()
        reminders = Reminders(store: reminderStore, notifier: notifier, clock: { [unowned self] in self.now })
        var flow = flowDependencies(card: card, starts: keeping ? starts : nil)
        flow.interruptedProof = interruptedProof
        if keeping {
            let generate = flow.recordsRequest
            flow.recordsRequest = { session, files, accounts, challenge, scope, declaration in
                starts.record("proof")
                recordProofMemory("prove_begin")
                defer { recordProofMemory("prove_return") }
                return try generate(session, files, accounts, challenge, scope, declaration)
            }
        }
        if expectNoProof {
            flow.recordsRequest = { _, _, _, _, _, _ in
                XCTFail("proof generation was called for a redacted current declaration")
                throw CardProofFlow.Stop.state
            }
        }
        if let recordBody {
            flow.recordsRequest = { _, _, _, _, _, _ in recordBody }
        }
        if let beforeProof {
            let request = flow.recordsRequest
            flow.recordsRequest = { session, files, accounts, challenge, scope, declaration in
                try beforeProof(session)
                return try request(session, files, accounts, challenge, scope, declaration)
            }
        }
        let kept = keeping ? KeptProofs(store: keptStore, backend: RecordingPages(
                backend: pageBackend ?? backendClient,
                recorder: Recorder(asked: { [unowned self] in
                    starts.record($0)
                    self.pagesAsked.append($0)
                    self.askings.last?.asked($0)
                }, hold: hold),
                fails: { [unowned self] in self.pagesFail },
                displayStop: { [unowned self] in self.pageDisplayStop },
                sending: { [unowned self] in self.askings.last?.sending($0) },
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
            faces: faceBackend ?? RecordingFaces(
                backend: backendClient,
                recorder: Recorder(asked: { [unowned self] in
                    starts.record($0)
                    self.facesAsked.append($0)
                    if $0.hasPrefix("card-face"), let once = self.whileChoosing {
                        self.whileChoosing = nil
                        once()
                    }
                }, hold: hold), fails: { [unowned self] in self.choosingFails })))
        if keeping {
            // Told before the change: looked at once it is there.
            model.objectWillChange.receive(on: DispatchQueue.main).sink { [weak self, weak model] _ in
                MainActor.assumeIsolated { self?.askings.last?.shows(model?.screen.faces?.image ?? { if case .kept(let home)? = model?.screen.home { return home.image } else { return nil } }()) }
            }.store(in: &screens)
        }
        if opened { model.open() }
        return model
    }

    /// What a flow is made with, the back end the one of the model made last.
    func flowDependencies(card: Card? = nil, starts: CardRequestStarts? = nil) -> CardProofFlow.Dependencies {
        if asked == nil { asked = CountingBackend(backendClient) }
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
                    // Send the count to the backend used by this test.
                    starts?.record("counts")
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
    private func submissionAnswered(_ body: Data, receivedAt: Date, starts: CardRequestStarts) {
        let answer = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let kinds = (answer?["kinds"] as? [[String: Any]] ?? []).compactMap { $0["kind"] as? String }
        // Everything withdrawn: there is no card to ask for.
        if !kinds.isEmpty, kinds.allSatisfy({ $0 == "withdraw" }) { return }
        let kept = keptStore.proof
        let hasImage = kept?.cardImage != nil && kept?.cardImageOf == answer?["card_image_version"] as? String
        if checkFirstCardOrder {
            Asking.trace("submit-received", at: receivedAt)
            Asking.trace("submit-delivered")
        }
        askings.append(Asking(image: !hasImage, thumbnailsBefore: Answers.thumbnails,
                              firstStarts: checkFirstCardOrder ? starts : nil))
    }
}
