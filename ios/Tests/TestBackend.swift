import Darwin
import Foundation
import XCTest
@testable import IamrealApp

/// The back end and the card of web/test/app-backend.ts, which starts a
/// local Worker, runs these tests and then has Go's iamreal-verify
/// re-verify the proof log they wrote. It leaves what a test needs in
/// web/test-output/app/backend.json; without that file the tests that need
/// a back end are skipped (the other tests of this directory need none).
struct TestBackend {
    /// Where the Worker's front server listens: the site and the data domain in one.
    let origin: URL
    /// The time the Worker's clock started at.
    let start: Date
    /// The two issuer keys, in the shape idc_testing_session_open takes.
    let issuers: Data
    /// What the card returns (DER), in its order, and which of them signs.
    let certificates: [Data]
    let signing: Int
    /// The card's key: PKCS #1 RSAPrivateKey, DER.
    let privateKey: Data
    let pin: String
    /// The harness runs either the first-record test or the full flow against this Worker.
    let firstRecordOnly: Bool
    /// Another card, of the same PIN; `expired`: the certificate it had before.
    let second: (certificates: [Data], expired: [Data], privateKey: Data)

    static func load(skipMessage: String = "no back end: run these tests through web/test/app-backend.ts") throws -> TestBackend {
        // Not a file of the repository: the script writes it for the length of its run.
        guard let file = try? Data(contentsOf: Repository.root.appendingPathComponent("web/test-output/app/backend.json")) else {
            throw XCTSkip(skipMessage)
        }
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: file) as? [String: Any])
        return try decode(json)
    }

    static func decode(_ json: [String: Any]) throws -> TestBackend {
        let time = ISO8601DateFormatter()
        time.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let second = try XCTUnwrap(json["second"] as? [String: Any])
        return TestBackend(
            origin: try XCTUnwrap(URL(string: try XCTUnwrap(json["origin"] as? String))),
            start: try XCTUnwrap(time.date(from: try XCTUnwrap(json["now"] as? String))),
            issuers: try JSONSerialization.data(withJSONObject: try XCTUnwrap(json["issuers"])),
            certificates: try XCTUnwrap(json["certificates"] as? [String]).map { try XCTUnwrap(Data(base64Encoded: $0)) },
            signing: try XCTUnwrap(json["signing"] as? Int),
            privateKey: try XCTUnwrap(Data(base64Encoded: try XCTUnwrap(json["private_key"] as? String))),
            pin: try XCTUnwrap(json["pin"] as? String),
            firstRecordOnly: json["first_record_only"] as? Bool ?? false,
            second: (
                certificates: try XCTUnwrap(second["certificates"] as? [String]).map { try XCTUnwrap(Data(base64Encoded: $0)) },
                expired: try XCTUnwrap(second["expired"] as? [String]).map { try XCTUnwrap(Data(base64Encoded: $0)) },
                privateKey: try XCTUnwrap(Data(base64Encoded: try XCTUnwrap(second["private_key"] as? String)))))
    }

    func redactThreads(_ shortID: String) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/redact-threads"))
        request.httpMethod = "PUT"
        request.httpBody = Data(shortID.utf8)
        let (data, response) = try await URLSession.shared.data(for: request)
        try requireNoContent(response, for: "redact Threads", detail: String(decoding: data, as: UTF8.self))
    }

    func checkThreads(_ shortID: String, current: String?, kind: String, switches: Int) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/check-threads"))
        request.httpMethod = "PUT"
        request.httpBody = try JSONSerialization.data(withJSONObject: ["shortId": shortID, "current": current ?? NSNull(), "kind": kind, "switches": switches] as [String: Any])
        let (data, response) = try await URLSession.shared.data(for: request)
        try requireNoContent(response, for: "check the Threads state after \(kind)", detail: String(decoding: data, as: UTF8.self))
    }

    /// From now on the Worker's clock shows `time`.
    func setClock(_ time: Date) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/clock"))
        request.httpMethod = "PUT"
        request.httpBody = Data(ISO8601DateFormatter().string(from: time).utf8)
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }

    private func requireNoContent(_ response: URLResponse, for step: String, detail: String = "") throws {
        let status = (response as? HTTPURLResponse)?.statusCode
        if status != 204 { throw StateCheckFailed(step: step, status: status, detail: detail) }
    }

    private struct StateCheckFailed: LocalizedError {
        let step: String
        let status: Int?
        let detail: String

        var errorDescription: String? {
            "\(step) expected HTTP 204, got \(status.map(String.init) ?? "no HTTP status")\(detail.isEmpty ? "" : " (\(detail))")"
        }
    }

    /// From now on the maintainer has stopped taking card proofs, or taken
    /// them again (`CARD_PROOFS_PAUSED`; app-backend.ts, PUT /__app-test/paused).
    func setPaused(_ paused: Bool, proofUntrusted: Bool = false) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/paused"))
        request.httpMethod = "PUT"
        request.httpBody = Data((paused && proofUntrusted ? "proof_untrusted" : String(paused)).utf8)
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }

    /// The Worker asks for one of `codes` from now on (`EARLY_ACCESS_CODES`; app-backend.ts, PUT
    /// /__app-test/early-access); none: it asks for no code.
    func setEarlyAccess(_ codes: [String]) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/early-access"))
        request.httpMethod = "PUT"
        request.httpBody = Data(codes.joined(separator: ",").utf8)
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }

    /// MOICA publishes a newer CRL of `issuer` (`G2`, `G3`), listing the
    /// same cards, and the Worker's mirror hands it on before this returns
    /// (app-backend.ts, PUT /__app-test/crl).
    func newCRL(_ issuer: String) async throws {
        var request = URLRequest(url: origin.appendingPathComponent("__app-test/crl"))
        request.httpMethod = "PUT"
        request.httpBody = Data(issuer.utf8)
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }

    /// A session of the core that trusts the back end's issuer keys in
    /// place of MOICA's: the library of the tests has the function, the
    /// library of an app for an iPhone does not.
    func openSession() throws -> DeviceCore.Session {
        var handle: idc_session = 0
        let code = issuers.withUnsafeBytes {
            idc_testing_session_open(UInt32(IDC_PROOF_LOG_TEST), $0.bindMemory(to: UInt8.self).baseAddress, $0.count, &handle)
        }
        guard code == IDC_OK else { throw DeviceCore.Failure(code: code) }
        return DeviceCore.Session(handle: handle)
    }
}

/// The CRL numbers of one test, in memory.
final class MemoryCRLNumbers: CRLNumbers {
    private var numbers: [String: String] = [:]

    func highest(for issuer: String) -> String? {
        numbers[issuer]
    }

    func remember(_ number: String, for issuer: String) {
        numbers[issuer] = number
    }
}

/// Read the test process directly at the proof boundaries, even if the host's ps is delayed.
func recordProofMemory(_ phase: String) {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout.size(ofValue: info) / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &info) { data in
        data.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
            task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
        }
    }
    guard result == KERN_SUCCESS else { return }
    let atMs = Int64(Date().timeIntervalSince1970 * 1_000)
    print("app memory \(phase) atMs=\(atMs) pid=\(getpid()) rssBytes=\(info.resident_size) footprintBytes=\(info.phys_footprint)")
}

/// A back end that counts the requests on their way to the real one; a test can turn them away, and hold their answers back.
final class CountingBackend: Backend {
    private let backend: Backend
    /// The requests for `config` without the mark of a start, and with it.
    var configRequests: Int { asked["config", default: 0] }
    var startRequests: Int { asked["config?start", default: 0] }
    /// How many requests were made of each path, turned away or not.
    var asked: [String: Int] { lock.withLock { counted } }
    /// Two requests can be made at once: the config the app asks for as it opens, and a start's.
    private let lock = NSLock()
    private var counted: [String: Int] = [:]
    /// Done before a record is sent on: for a test to change the back end between the challenge and the record.
    var beforeSubmit: (() async throws -> Void)?
    /// Told the server's answer to a record, before the app has it.
    var submissionReply: Data?
    var submitAnswered: (@MainActor (Data, Date) -> Void)?
    var measuresProofMemory = false
    var requestStarted: ((String) -> Void)?
    /// Waited for before an answer goes to the app, but a record's: for a test to hold the answers back.
    var hold: (@MainActor (String) async -> Void)?
    /// The record does not reach the server: as a phone that lost the network.
    var submitFails = false
    /// The body of every record sent, as it went: for the card proof device ID it carries.
    private(set) var submitted: [Data] = []
    /// The server does not answer when asked for its config.
    var configFails = false
    /// The next requests to a path (`config?start`, `config`, `card-state`,
    /// `challenges`, `records`) are turned away as the Worker turns one away
    /// as too many (docs/api/card-proof.md, "Rules for every endpoint"),
    /// one for each failure, in order, without reaching the server.
    var turnAway: [String: [BackendFailure]] = [:]

    /// `429` `rate_limited`, as the Worker answers a network over its limit.
    static let rateLimited = BackendFailure(code: "rate_limited", requestID: "0123456789abcdef", status: 429)
    /// `503` `busy`, as the Worker answers when the proof log is overloaded or too many card proofs start.
    static let busy = BackendFailure(code: "busy", requestID: "0123456789abcdef", status: 503)

    init(_ backend: Backend) {
        self.backend = backend
    }

    /// Counts a request to `path`, and throws what the test turns it away with.
    private func request(_ path: String) throws {
        requestStarted?(path)
        lock.lock()
        defer { lock.unlock() }
        counted[path, default: 0] += 1
        if var failures = turnAway[path], !failures.isEmpty {
            let failure = failures.removeFirst()
            turnAway[path] = failures
            throw failure
        }
    }

    /// Changes the server's `config`: for a platform the app does not know.
    var configAnswer: ((Data) throws -> Data)?
    func config(start: Bool) async throws -> Data {
        try request(start ? "config?start" : "config")
        if configFails { throw BackendFailure(code: "network", requestID: nil) }
        let answer = try await backend.config(start: start)
        await hold?("config")
        return try configAnswer?(answer) ?? answer
    }

    func crlIndex() async throws -> Data {
        requestStarted?("crl/index.jsonl")
        let answer = try await backend.crlIndex()
        await hold?("crl/index.jsonl")
        return answer
    }
    func crl(sha256: String) async throws -> Data {
        requestStarted?("crl")
        let answer = try await backend.crl(sha256: sha256)
        await hold?("crl")
        return answer
    }
    /// Called before the app's `card-state` request is passed to the backend.
    var beforeCardState: (@MainActor () -> Void)?
    /// Changes the server's answer to `card-state`: for a card's state the test back end cannot make without
    /// records a test does not want in the proof log (3 records today).
    var cardStateAnswer: ((Data) throws -> Data)?
    func cardState(_ body: Data) async throws -> Data {
        await beforeCardState?()
        try request("card-state")
        let answer = try await backend.cardState(body)
        await hold?("card-state")
        return try cardStateAnswer?(answer) ?? answer
    }
    func challenge() async throws -> String {
        try request("challenges")
        let answer = try await backend.challenge()
        await hold?("challenges")
        return answer
    }
    func count(_ body: Data) async {
        await backend.count(body)
        await hold?("counts")
    }
    func submit(_ body: Data) async throws -> Data {
        try await beforeSubmit?()
        if measuresProofMemory { recordProofMemory("submit") }
        submitted.append(body)
        try request("records")
        if submitFails { throw BackendFailure(code: "network", requestID: nil) }
        let answer: Data
        if let submissionReply {
            answer = submissionReply
        } else {
            answer = try await backend.submit(body)
        }
        let receivedAt = Date()
        await submitAnswered?(answer, receivedAt)
        return answer
    }
}
