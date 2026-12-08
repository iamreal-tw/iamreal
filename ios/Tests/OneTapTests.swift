import Foundation
import Security
import XCTest
@testable import IamrealApp

/// What stops a card proof around the tap that signs, with the certificates and the
/// CRLs of spec/vectors/device-checks.json and no Worker: a certificate that
/// does not pass, and the card gets no PIN; a card on the CRL, or a CRL that
/// cannot be had, once the card has signed, and no request names the card.
@MainActor
final class OneTapTests: XCTestCase {
    private typealias Flow = CardProofFlow

    /// The files of one mirror; the requests made of the server, in their order. On the main actor as the test is: the app asks
    /// for the challenge on the side, while the test reads `asked`.
    @MainActor
    private final class MirrorBackend: Backend {
        var files: [String: Data] = [:]
        let today: String
        private(set) var asked: [String] = []
        /// Told each request of the checks that follow the tap, before its answer.
        var hold: (@MainActor (String) async -> Void)?
        /// The answer to `config` waits for this.
        var holdConfig: (@MainActor () async -> Void)?
        var failsConfig = false

        init(today: String) { self.today = today }

        private func file(_ name: String) async throws -> Data {
            asked.append(name)
            await hold?(name)
            guard let file = files[name] else { throw BackendFailure(code: "network", requestID: nil) }
            return file
        }

        func config(start: Bool) async throws -> Data {
            asked.append("config")
            await holdConfig?()
            if failsConfig { throw BackendFailure(code: "network", requestID: nil) }
            return Data(#"{"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}]}"#.utf8)
        }
        func crlIndex() async throws -> Data { try await file("index.jsonl") }
        func crl(sha256: String) async throws -> Data { try await file("\(sha256).crl") }
        func cardState(_ body: Data) async throws -> Data {
            asked.append("card-state")
            throw BackendFailure(code: "network", requestID: nil)
        }
        func challenge() async throws -> String {
            asked.append("challenges")
            return "\(today).\(String(repeating: "0", count: 26))"
        }
        func submit(_ body: Data) async throws -> Data {
            asked.append("records")
            throw BackendFailure(code: "network", requestID: nil)
        }
        func count(_ body: Data) async {}
    }

    private static let pin = "123456"
    private var vectors: [String: Any] = [:]
    private var elapsed: TimeInterval = 1_000
    private var backend: MirrorBackend!
    private var card: FakeCard!

    override func setUp() async throws {
        vectors = try Repository.vectors("device-checks.json")
    }

    private func bytes(_ hex: String) throws -> Data {
        var data = Data()
        var rest = hex[...]
        while !rest.isEmpty {
            data.append(try XCTUnwrap(UInt8(rest.prefix(2), radix: 16)))
            rest = rest.dropFirst(2)
        }
        return data
    }

    private func certificateCase(_ what: String) throws -> [String: Any] {
        let cases = try XCTUnwrap((vectors["certificate"] as? [String: Any])?["cases"] as? [[String: Any]])
        return try XCTUnwrap(cases.first { $0["what"] as? String == what }, what)
    }

    /// The card of `certificate`, the server as `mirror` says, and a card proof that reads the card at the tap that signs, on
    /// 用自然人憑證簽署 with the PIN typed.
    private func onSign(
        _ certificate: [String: Any], mirror: [String: Any] = [:],
        beginCRLDownload: (@MainActor () -> (@MainActor () -> Void))? = nil,
        accountRandom: (() throws -> [UInt8])? = nil, kept: KeptProofs? = nil, accountDisplay: ((String) async -> OwnerDisplay)? = nil
    ) async throws -> CardProofModel {
        let flow = try flowDependencies(certificate, mirror: mirror, accountRandom: accountRandom, beginCRLDownload: beginCRLDownload)
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: flow, copy: Copy.bundled(), appCopy: Copy.bundled("app"),
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: URL(string: "https://test.invalid")!,
            open: { _ in }, copyText: { _ in }, share: { _ in }, kept: kept, accountDisplay: accountDisplay))
        model.perform(.start(kept == nil ? .withdraw : .update))
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .pin)
        // The start asks for the challenge on the side: what a test counts after this is the tap's.
        for _ in 0..<500 where !backend.asked.contains("challenges") { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertEqual(backend.asked, ["config", "challenges"])
        model.pinText = Self.pin
        return model
    }

    private func flowDependencies(_ certificate: [String: Any], mirror: [String: Any] = [:],
                                  accountRandom: (() throws -> [UInt8])? = nil,
                                  beginCRLDownload: (@MainActor () -> (@MainActor () -> Void))? = nil) throws -> Flow.Dependencies {
        let today = try XCTUnwrap(certificate["today"] as? String)
        let noon = try XCTUnwrap(ISO8601DateFormatter().date(from: "\(today)T12:00:00+08:00"))
        let start = elapsed
        let backend = MirrorBackend(today: today)
        for (name, answer) in mirror {
            let answer = try XCTUnwrap(answer as? [String: Any])
            if answer["status"] as? Int == 200 { backend.files[name] = try bytes(try XCTUnwrap(answer["body"] as? String)) }
        }
        self.backend = backend
        let key = try XCTUnwrap(SecKeyCreateRandomKey([kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeySizeInBits: 2048] as CFDictionary, nil))
        card = FakeCard(
            certificates: try XCTUnwrap(certificate["certificates"] as? [String]).map(bytes),
            privateKey: try XCTUnwrap(SecKeyCopyExternalRepresentation(key, nil)) as Data, pin: Self.pin)
        let issuers = try JSONSerialization.data(withJSONObject: try XCTUnwrap(vectors["issuers"] as? [[String: Any]]).map { key in
            ["issuer": try XCTUnwrap(key["issuer"] as? String), "modulus": try XCTUnwrap(key["modulus"] as? String).replacingOccurrences(of: "0x", with: "")]
        })
        var flow = Flow.Dependencies(
            proofLog: .test, backend: backend, card: card,
            clock: { [unowned self] in noon.addingTimeInterval(self.elapsed - start) },
            crlNumbers: MemoryCRLNumbers(),
            openSession: {
                var handle: idc_session = 0
                let code = issuers.withUnsafeBytes {
                    idc_testing_session_open(UInt32(IDC_PROOF_LOG_TEST), $0.bindMemory(to: UInt8.self).baseAddress, $0.count, &handle)
                }
                guard code == IDC_OK else { throw DeviceCore.Failure(code: code) }
                return DeviceCore.Session(handle: handle)
            },
            proofFiles: BundledFile.proofFiles(for:),
            elapsed: { [unowned self] in self.elapsed })
        if let accountRandom { flow.accountRandom = accountRandom }
        if let beginCRLDownload { flow.beginCRLDownload = beginCRLDownload }
        return flow
    }

    func testFreshRandomnessForEachAccountOfEachProof() async throws {
        let certificate = try certificateCase("a citizen's primary-card signing certificate, issued with G3")
        var draws: [[UInt8]] = []
        let deps = try flowDependencies(certificate, accountRandom: {
            let bytes = try Flow.systemAccountRandom()
            draws.append(bytes)
            return bytes
        })
        let list = [Flow.Account(platform: "test-example", username: "alice"), Flow.Account(platform: "threads", username: "alice")]
        let config = try await backend.config(start: true)
        let challenge = try await backend.challenge()
        var salts = Set<[UInt8]>()
        for attempt in 0..<2 {
            draws.removeAll()
            let flow = try Flow(deps, config: config)
            flow.connect()
            // The mirror has no CRL. Inspect the declaration already handed to the card.
            _ = try? await flow.signBoth(pin: PIN(Self.pin), entries: ["test-example": "alice", "threads": "alice"]) { _ in }
            XCTAssertEqual(draws.count, 2)
            var samples = draws.makeIterator()
            let accounts = try Flow.saltAccounts(list, random: { try XCTUnwrap(samples.next()) })
            let expected = try DeviceCore.declarationCode(.test, accounts: accounts, challenge: Data(challenge.utf8))
            XCTAssertEqual(card.declarationCodes.count, attempt + 1)
            XCTAssertEqual(card.declarationCodes.last, expected)
            for bytes in draws { XCTAssertTrue(salts.insert(bytes).inserted) }
        }
        XCTAssertEqual(salts.count, 4)
    }

    func testRandomFailureStopsBeforeSigningOrSending() async throws {
        let certificate = try certificateCase("a citizen's primary-card signing certificate, issued with G3")
        let proof = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128,
                              lastCardProof: "2026-11-16", face: nil)
        let model = try await onSign(certificate, accountRandom: { throw Flow.Stop.core(Int32(IDC_ERR_SALT)) },
                                     kept: KeptProofs(store: MemoryKeptProofStore(proof), backend: nil))
        await tap(model)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertFalse(backend.asked.contains("records"))
        XCTAssertTrue(items(model.screen).contains { $0.state == .halted })
    }

    func testTheSigningScreenShowsTheOwnerSettingAndAllowsSigningAfterALookupFails() async throws {
        let certificate = try certificateCase("a citizen's primary-card signing certificate, issued with G3")
        let proof = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128,
                              lastCardProof: "2026-11-16", face: nil)
        let kept = KeptProofs(store: MemoryKeptProofStore(proof), backend: nil)
        var asked: [String] = []
        let model = try await onSign(certificate, kept: kept, accountDisplay: { account in
            asked.append(account)
            return asked.count == 1 ? .unavailable : .none
        })
        let say = Copy.bundled()
        XCTAssertEqual(model.displayScreen.buttons.last?.enabled, false)
        model.lookupOwnerDisplay()
        for _ in 0..<100 where !model.displayScreen.texts.contains(say("display_stop.before_unavailable")) {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertTrue(model.displayScreen.texts.contains(say("display_stop.before_unavailable")))
        XCTAssertEqual(model.displayScreen.buttons.last?.enabled, true)
        model.perform(.retryOwnerDisplay)
        for _ in 0..<100 where !model.displayScreen.texts.contains(say("display_stop.before_hidden")) {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertTrue(model.displayScreen.texts.contains(say("display_stop.before_hidden")))
        XCTAssertTrue(model.displayScreen.texts.contains(say("display_stop.replacement_card")))
        XCTAssertEqual(model.displayScreen.buttons.last?.enabled, true)
        XCTAssertEqual(asked, ["alice", "alice"])
        XCTAssertFalse(backend.asked.contains("records"))
        if #available(iOS 16.4, *) {
            let view = ScreenView(screen: model.displayScreen, copy: say, pinText: .constant(Self.pin), perform: { _ in }, type: { _, _ in }, unscrolled: true)
            let image = await ScreensTests.draw(view, height: nil)
            try ScreensTests.save(try XCTUnwrap(image), as: "app-owner-display-before-signing-phone")
        }
    }

    private func tap(_ model: CardProofModel) async {
        model.perform(.toRead)
        while let work = model.work { await work.value }
    }

    private func items(_ screen: Screen) -> [Item] {
        for case .items(let items) in screen.blocks { return items }
        return []
    }

    /// The card proof is over, stopped at the item `at`: nothing of the card is on the phone, and only another leads on.
    private func over(_ model: CardProofModel, at: Int, why: String, expired: Bool = false, _ what: String) {
        XCTAssertEqual(model.screen.step, .read, what)
        XCTAssertEqual(items(model.screen).map(\.state), (0..<4).map { $0 < at ? .done : $0 == at ? .halted : .pending }, what)
        XCTAssertEqual(items(model.screen).first { $0.state == .halted }?.why, [why], what)
        XCTAssertEqual(model.screen.buttons, [Button(label: Copy.bundled()(expired ? "app_sign.change_card" : "app_read.pin_again"), action: .pinAgain)], what)
        XCTAssertFalse(model.holdsPIN, what)
        XCTAssertFalse(model.holdsSignatures, what)
        XCTAssertFalse(backend.asked.contains("card-state") || backend.asked.contains("records"), "\(what): \(backend.asked)")
    }

    /// Each certificate the core refuses: the card gets no PIN and signs nothing, and nothing more is asked of the server.
    func testACertificateThatDoesNotPassGetsNoPIN() async throws {
        let say = Copy.bundled()
        let cases = try XCTUnwrap((vectors["certificate"] as? [String: Any])?["cases"] as? [[String: Any]]).filter { ($0["result"] as? [String: Any])?["ok"] as? Bool == false }
        var problems: Set<String> = []
        for refused in cases {
            let what = try XCTUnwrap(refused["what"] as? String)
            let result = try XCTUnwrap(refused["result"] as? [String: Any])
            let problem = try XCTUnwrap(result["problem"] as? String)
            // One of each.
            guard problems.insert(problem).inserted else { continue }
            let model = try await onSign(refused)
            let before = backend.asked.count
            await tap(model)
            let stop = Flow.Stop.certificate(problem: problem, date: (result["not_after"] ?? result["not_before"]) as? String)
            over(model, at: 1, why: Screens(copy: say, appCopy: Copy.bundled("app"), host: "", storePage: false).message(stop, tap: 1)[0], expired: problem == "expired", what)
            XCTAssertEqual(card.taps, 1, what)
            XCTAssertEqual(card.pinsReceived, 0, "\(what): the card got the PIN")
            XCTAssertEqual(card.signatures, 0, what)
            XCTAssertEqual(backend.asked.count, before, what)
        }
        XCTAssertTrue(problems.isSuperset(of: ["expired", "not_yet_valid", "not_citizen_primary"]), "\(problems)")
    }

    /// The CRL that lists the card of the vectors, and that card.
    private func revoked() throws -> (certificate: [String: Any], mirror: [String: Any]) {
        let crls = try XCTUnwrap((vectors["crl"] as? [String: Any])?["cases"] as? [[String: Any]])
        let listed = try XCTUnwrap(crls.first { $0["what"] as? String == "the certificate is on the CRL" })
        let certificate = try certificateCase("a citizen's primary-card signing certificate, issued with G3")
        XCTAssertEqual((certificate["result"] as? [String: Any])?["serial"] as? String, listed["serial"] as? String)
        XCTAssertEqual(certificate["today"] as? String, listed["today"] as? String)
        return (certificate, try XCTUnwrap(listed["mirror"] as? [String: Any]))
    }

    /// The card signed, and it is on the CRL, or the CRL cannot be had: the signatures and the PIN are gone, and the server was
    /// asked for nothing that names the card (ADR-0016).
    func testACardOnTheCRLIsNamedToNoServer() async throws {
        let (certificate, mirror) = try revoked()
        let say = Copy.bundled()
        for (what, files, why) in [
            ("on the CRL", mirror, say("stops.revoked")),
            ("no index", [:], say("stops.crl_unavailable", ["code": "crl_unavailable"])),
            ("no CRL", mirror.filter { $0.key == "index.jsonl" }, say("stops.crl_unavailable", ["code": "crl_unavailable"])),
        ] {
            let model = try await onSign(certificate, mirror: files)
            XCTAssertFalse(backend.asked.contains("index.jsonl"), "\(what): the checks follow the tap")
            var states: [[Item.State]] = []
            var texts: [String] = []
            backend.hold = { [unowned model] _ in
                states.append(self.items(model.screen).map(\.state))
                texts = model.screen.texts
                XCTAssertTrue(model.holdsSignatures)
                XCTAssertEqual(model.screen.buttons, [])
            }
            await tap(model)
            XCTAssertEqual(card.pinsReceived, 1, what)
            XCTAssertEqual(card.signatures, 2, what)
            XCTAssertEqual(Set(states), [[.done, .done, .working, .pending]], what)
            XCTAssertTrue(texts.contains(say("app_read.lift")), what)
            over(model, at: 2, why: why, what)
        }
    }

    func testLeavingDuringTheCRLDownloadClearsPINAndFinishesChecking() async throws {
        let (certificate, mirror) = try revoked()
        for files in [mirror, mirror.filter { $0.key == "index.jsonl" }] {
            var downloadActive = false
            var ended = 0
            let model = try await onSign(certificate, mirror: files, beginCRLDownload: {
                XCTAssertFalse(downloadActive)
                downloadActive = true
                return {
                    XCTAssertTrue(downloadActive)
                    downloadActive = false
                    ended += 1
                }
            })
            backend.hold = { name in
                XCTAssertTrue(downloadActive)
                if name.hasSuffix(".crl") {
                    XCTAssertTrue(model.holdsPIN)
                    model.seen(.gone)
                    XCTAssertFalse(model.holdsPIN)
                    XCTAssertTrue(model.holdsSignatures)
                }
            }
            await tap(model)
            let copy = Copy.bundled()
            let why = files.count == mirror.count ? copy("stops.revoked")
                : copy("stops.crl_unavailable", ["code": "crl_unavailable"])
            over(model, at: 2, why: why, "left during CRL download")
            XCTAssertEqual(card.pinsReceived, 1)
            XCTAssertEqual(ended, 1)
            XCTAssertFalse(downloadActive)
        }
    }

    /// The signatures' five minutes run from the tap, also while the checks that follow it wait for the network, with nothing
    /// pressed: all of it is dropped, the home screen says so, and no request names the card.
    func testTheSignaturesTimeRunsWhileTheChecksDo() async throws {
        let (certificate, mirror) = try revoked()
        let model = try await onSign(certificate, mirror: mirror)
        backend.hold = { [unowned self] _ in
            self.elapsed += Flow.heldSeconds
            // Broken off, or the test waits for it in vain.
            try? await Task.sleep(nanoseconds: 60_000_000_000)
        }
        model.perform(.toRead)
        for _ in 0..<500 where model.screen.step != .home { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings.map(\.text), [Copy.bundled()("app_before.before_confirm_idle")])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(card.signatures, 2)
        XCTAssertFalse(backend.asked.contains("card-state"))
    }

    /// 取消 while 換一張卡片 of an expired card, or 重新輸入 PIN 碼, still waits for the server: the home screen stays when the answer comes.
    func testCancellingWhileTheNextCardProofConnectsStaysOnTheHomeScreen() async throws {
        let cases = try XCTUnwrap((vectors["certificate"] as? [String: Any])?["cases"] as? [[String: Any]])
        for answered in [true, false] {
            let model = try await onSign(try XCTUnwrap(cases.first { (($0["result"] as? [String: Any])?["problem"] as? String) == "expired" }))
            await tap(model)
            XCTAssertEqual(model.screen.step, .read)
            let cancel = try XCTUnwrap(model.screen.cancel, "an expired card leaves 取消")
            var waits = true
            let asked = backend.asked.count
            backend.holdConfig = { while waits { try? await Task.sleep(nanoseconds: 10_000_000); await Task.yield() } }
            backend.failsConfig = !answered
            model.perform(.pinAgain)
            for _ in 0..<500 where backend.asked.count == asked { try await Task.sleep(nanoseconds: 10_000_000) }
            XCTAssertEqual(backend.asked.last, "config")
            model.perform(cancel.action)
            XCTAssertEqual(model.screen.step, .home)
            waits = false
            try await Task.sleep(nanoseconds: 1_000_000_000)
            XCTAssertEqual(model.screen.step, .home, "answered: \(answered)")
            XCTAssertNil(model.work)
        }
    }
}
