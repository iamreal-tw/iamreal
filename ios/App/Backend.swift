import Foundation

/// The back end, as the card proof uses it (docs/api/card-proof.md): the
/// site's API and the files of the CRL archive on the data domain
/// (ADR-0027). Bodies go in and out as bytes: the core writes the requests
/// and reads the answers, not this file.
protocol Backend {
    /// GET /api/v1/config: the body. With `start`, GET /api/v1/config?start:
    /// the one request of a card proof's start, which the server counts
    /// against its site-wide limit (docs/api/card-proof.md, ADR-0026).
    func config(start: Bool) async throws -> Data
    /// The index of the CRL archive: the body of crl/index.jsonl.
    func crlIndex() async throws -> Data
    /// One CRL of the archive: the body of crl/<sha256>.crl.
    func crl(sha256: String) async throws -> Data
    /// POST /api/v1/card-state with `body`: the answer's body.
    func cardState(_ body: Data) async throws -> Data
    /// POST /api/v1/challenges: the challenge, as the server issued it.
    func challenge() async throws -> String
    /// POST /api/v1/records with `body`. Returns when the server answered
    /// 201: the record is in the proof log. The answer's body, as it came;
    /// the core reads it (spec/records-response.md).
    func submit(_ body: Data) async throws -> Data
    /// POST /api/v1/counts with `body`, the core's (spec/counts.md). Its
    /// answer says nothing and is not read; one that does not get through
    /// is nobody's failure, and is not sent again.
    func count(_ body: Data) async
}

extension Backend {
    /// GET /api/v1/config, without the mark of a start.
    func config() async throws -> Data {
        try await config(start: false)
    }
}

/// The back end did not give what was asked for.
struct BackendFailure: Error, Equatable {
    /// The server's error code, `http_<status>` when it gave none,
    /// `malformed_response` for an answer that cannot be read, `network`
    /// when there was no answer.
    let code: String
    /// The answer's X-Request-Id, for the cardholder to report.
    let requestID: String?
    /// The answer's HTTP status; 0 when there was no answer, or the app
    /// itself could not read one.
    let status: Int

    /// The pause was explicitly attributed to a proof incident.
    let proofUntrusted: Bool

    init(code: String, requestID: String?, status: Int = 0, proofUntrusted: Bool = false) {
        self.code = code
        self.requestID = requestID
        self.status = status
        self.proofUntrusted = proofUntrusted
    }

    /// The server turned the request away as too many: rate limited
    /// (429), or the proof log overloaded or too many card proofs starting
    /// (503 `busy`). The same request can be sent again later
    /// (docs/api/card-proof.md, "Rules for every endpoint").
    var tooMany: Bool { status == 429 || (status == 503 && code == "busy") }

    /// A request ID as the server writes one: 1 to 64 of 0–9, a–f.
    static func isRequestID(_ id: String) -> Bool {
        (1...64).contains(id.utf8.count) && id.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
}

/// The back end over HTTPS. The two hosts are fixed when the app is built
/// (AppEnvironment); a test gives it the address of a local Worker.
///
/// No request carries a cookie or a cache, and nothing is stored: the
/// session is ephemeral. Of the device, only the counts and the submission
/// carry anything: the card proof device ID, and in a count the system's
/// version, the app's and the phone's model (spec/counts.md; ADR-0039). While the server asks for an
/// early-access code, the request for a challenge and the submission carry
/// the code, one the maintainer gave to many (EarlyAccess). Two headers the system
/// would fill with what differs from phone to phone are fixed: User-Agent
/// (the system's has the app's build and the system's version) and
/// Accept-Language (the system's is the phone's list of languages). The
/// others the system adds (Accept, Accept-Encoding, Connection) had, when
/// measured, values that name nothing of the phone (UserAgentTests).
struct HTTPBackend: Backend, FeedbackBackend {
    let site: URL
    let publicFiles: URL
    /// The early-access code, which the challenge request and the submission carry while there is one (EarlyAccess).
    let earlyAccess: EarlyAccess?
    private let session: URLSession

    init(site: URL, publicFiles: URL, earlyAccess: EarlyAccess? = nil) {
        self.site = site
        self.publicFiles = publicFiles
        self.earlyAccess = earlyAccess
        session = Self.newSession()
    }

    /// The early-access code in its header, if there is one: only the two requests the server asks it of (EarlyAccess).
    private func withCode(_ request: inout URLRequest) {
        if let code = earlyAccess?.code { request.setValue(code, forHTTPHeaderField: EarlyAccess.header) }
    }

    /// A session of its own: no cookie, no cache, nothing stored, and no
    /// connection kept from any other session.
    private static func newSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        // In place of the system's own, which name the app's build, the system's version and the phone's languages (#444).
        configuration.httpAdditionalHeaders = ["User-Agent": Self.userAgent, "Accept-Language": Self.acceptLanguage]
        configuration.timeoutIntervalForRequest = 30
        // A CRL is tens of megabytes.
        configuration.timeoutIntervalForResource = 5 * 60
        return URLSession(configuration: configuration)
    }

    func config(start: Bool) async throws -> Data {
        try await api("GET", "api/v1/config", query: start ? "start" : nil, body: nil, expecting: 200)
    }

    func accountDisplay(_ account: String) async -> OwnerDisplay {
        var request = URLRequest(url: site.appendingPathComponent("api/v1/account-display"), timeoutInterval: 3)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let body = try? JSONSerialization.data(withJSONObject: ["account": account]) else { return .unavailable }
        request.httpBody = body
        guard let (data, response) = try? await send(request), response.statusCode == 200 else { return .unavailable }
        return OwnerDisplay.read(data)
    }

    func crlIndex() async throws -> Data {
        try await file("crl/index.jsonl")
    }

    func crl(sha256: String) async throws -> Data {
        // The name comes from the index, which a server wrote: only a SHA-256 in hex is a file's name.
        guard sha256.utf8.count == 64, sha256.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
            throw BackendFailure(code: "malformed_response", requestID: nil)
        }
        return try await file("crl/\(sha256).crl")
    }

    func cardState(_ body: Data) async throws -> Data {
        try await api("POST", "api/v1/card-state", body: body, expecting: 200)
    }

    /// Asked once more when the first request went out and the head of an
    /// answer did not come (#404): the connection the app kept from an
    /// earlier request may have gone dead while the cardholder typed the
    /// account and the PIN, and asking again costs nothing but a challenge the server
    /// issued for no one. The second time on a session of its own, so on a
    /// connection that is new: the first session may still hold the dead
    /// one (a time limit that ran out does not always close it). The only
    /// request that is asked twice: a submission is never sent again by itself.
    func challenge() async throws -> String {
        let body: Data
        do {
            body = try await challengeOnce(on: session)
        } catch is Unanswered {
            let fresh = Self.newSession()
            defer { fresh.invalidateAndCancel() }
            do {
                body = try await challengeOnce(on: fresh)
            } catch is Unanswered {
                throw BackendFailure(code: "network", requestID: nil)
            }
        }
        guard let answer = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              let challenge = answer["challenge"] as? String
        else { throw BackendFailure(code: "malformed_response", requestID: nil) }
        return challenge
    }

    /// The request went out, or may have, and the head of an answer did not
    /// come: the connection was closed, or the time limit ran out.
    private struct Unanswered: Error {}

    /// What the system says of a server that could not be connected to at
    /// all: then nothing was sent, and asking again is not what #404 is for.
    private static let notReached: Set<URLError.Code> = [.cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .notConnectedToInternet]

    /// `POST /api/v1/challenges`, once: the body of a 200. The head first,
    /// then the body, so that a failure before the head (`Unanswered`) is
    /// told from one after it.
    private func challengeOnce(on session: URLSession) async throws -> Data {
        var request = URLRequest(url: site.appendingPathComponent("api/v1/challenges"))
        request.httpMethod = "POST"
        withCode(&request)
        let bytes: URLSession.AsyncBytes
        let response: HTTPURLResponse
        do {
            let (stream, answer) = try await session.bytes(for: request)
            guard let http = answer as? HTTPURLResponse else { throw BackendFailure(code: "network", requestID: nil) }
            (bytes, response) = (stream, http)
        } catch let failure as BackendFailure {
            throw failure
        } catch let error as URLError where Self.notReached.contains(error.code) {
            throw BackendFailure(code: "network", requestID: nil)
        } catch {
            // Given up, not unanswered: whoever stopped waiting for it is not asked for a second request.
            if Task.isCancelled || error is CancellationError || (error as? URLError)?.code == .cancelled {
                throw BackendFailure(code: "network", requestID: nil)
            }
            throw Unanswered()
        }
        var data = Data()
        do {
            for try await byte in bytes {
                data.append(byte)
                if data.count > Self.mostOfAnAnswer { throw BackendFailure(code: "network", requestID: nil) }
            }
        } catch {
            throw BackendFailure(code: "network", requestID: nil)
        }
        guard response.statusCode == 200 else {
            throw Self.failure(data, response: response)
        }
        return data
    }

    func submit(_ body: Data) async throws -> Data {
        var request = URLRequest(url: site.appendingPathComponent("api/v1/records"))
        request.httpMethod = "POST"
        request.httpBody = body
        withCode(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // The status first, then the body: a 201 is a record in the proof log
        // whatever follows it (spec/records-response.md), so a body that
        // does not arrive whole is no bytes, not a failure.
        let bytes: URLSession.AsyncBytes
        let response: HTTPURLResponse
        do {
            let (stream, answer) = try await session.bytes(for: request)
            guard let http = answer as? HTTPURLResponse else { throw BackendFailure(code: "network", requestID: nil) }
            (bytes, response) = (stream, http)
        } catch let failure as BackendFailure {
            throw failure
        } catch {
            throw BackendFailure(code: "network", requestID: nil)
        }
        var data = Data()
        do {
            for try await byte in bytes {
                data.append(byte)
                if data.count > Self.mostOfAnAnswer { throw BackendFailure(code: "network", requestID: nil) }
            }
        } catch {
            data = Data()
        }
        guard response.statusCode == 201 else {
            throw Self.failure(data, response: response)
        }
        return data
    }

    func count(_ body: Data) async {
        var request = URLRequest(url: site.appendingPathComponent("api/v1/counts"))
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // Taken or dropped, answered or not: the same.
        _ = try? await session.data(for: request)
    }

    /// POST /api/v1/feedback (docs/api/feedback.md): FeedbackForm's body,
    /// on a session made as the card proof's is, so with the same fixed
    /// headers and nothing stored. The answer is read for its status and
    /// error code only.
    func feedback(_ body: Data, contentType: String) async throws {
        var request = URLRequest(url: site.appendingPathComponent("api/v1/feedback"))
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        let (data, response) = try await send(request)
        guard response.statusCode == 204 else {
            throw BackendFailure(code: Self.errorCode(try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? "http_\(response.statusCode)", requestID: nil, status: response.statusCode)
        }
    }

    /// What every request calls itself: the same for every phone and every
    /// version of the app, and the same as Android's (Backend.kt, USER_AGENT).
    static let userAgent = "iamreal"

    /// The one language every request names, whatever the phone's
    /// languages are: URLSession sends the header in any case (an empty
    /// value goes out as an empty header), and the back end does not read it.
    static let acceptLanguage = "zh-TW"

    /// The most the app reads of the answer to a submission or to the request for a challenge: 1 MiB.
    private static let mostOfAnAnswer = 1 << 20

    /// `query`: the part of the URL after the `?`, as it is.
    private func api(_ method: String, _ path: String, query: String? = nil, body: Data?, expecting status: Int) async throws -> Data {
        var url = site.appendingPathComponent(path)
        if let query, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            parts.percentEncodedQuery = query
            url = parts.url ?? url
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await send(request)
        guard response.statusCode == status else {
            throw Self.failure(data, response: response)
        }
        return data
    }

    /// A `GET` of the site answered 200: the body.
    func get(_ url: URL) async throws -> Data {
        let (data, response) = try await send(URLRequest(url: url))
        guard response.statusCode == 200 else {
            throw Self.failure(data, response: response)
        }
        return data
    }

    /// A `POST` of `body`, JSON, to the site's `path`, answered 200: the body.
    func post(_ path: String, _ body: Data) async throws -> Data {
        try await api("POST", path, body: body, expecting: 200)
    }

    /// A PNG, or a failure: nothing else is shown as a card.
    static func png(_ data: Data) throws -> Data {
        guard data.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) else {
            throw BackendFailure(code: "malformed_response", requestID: nil)
        }
        return data
    }

    private func file(_ path: String) async throws -> Data {
        let (data, response) = try await send(URLRequest(url: publicFiles.appendingPathComponent(path)))
        guard response.statusCode == 200 else {
            throw BackendFailure(code: "http_\(response.statusCode)", requestID: nil)
        }
        return data
    }

    private func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw BackendFailure(code: "network", requestID: nil) }
            return (data, http)
        } catch let failure as BackendFailure {
            throw failure
        } catch {
            throw BackendFailure(code: "network", requestID: nil)
        }
    }

    /// The `error` of an answer that is not the expected one: a short code
    /// of lowercase letters and `_`, or nothing.
    private static func errorCode(_ answer: [String: Any]?) -> String? {
        guard let code = answer?["error"] as? String,
              (1...40).contains(code.utf8.count),
              code.utf8.allSatisfy({ (97...122).contains($0) || $0 == 95 })
        else { return nil }
        return code
    }

    private static func failure(_ data: Data, response: HTTPURLResponse) -> BackendFailure {
        let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        let code = errorCode(answer) ?? "http_\(response.statusCode)"
        let proofUntrusted = code == "paused" && (answer?["pause_reason"] as? String) == "proof_untrusted"
        return BackendFailure(code: code, requestID: requestID(response), status: response.statusCode, proofUntrusted: proofUntrusted)
    }

    /// The server's request ID: hex digits, or nothing is shown.
    private static func requestID(_ response: HTTPURLResponse) -> String? {
        guard let id = response.value(forHTTPHeaderField: "X-Request-Id"), BackendFailure.isRequestID(id) else { return nil }
        return id
    }
}

/// The kept proof's two requests (docs/api/card-proof.md, `card-page` and
/// `card-image`), on a session like the card proof's: nothing cached, nothing
/// stored but what KeptProofs keeps. The short ID is in the body, never in
/// the address (ADR-0016).
extension HTTPBackend: CardPageBackend {
    func cardPage(shortID: String) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: ["short_id": shortID])
        return try await api("POST", "api/v1/card-page", body: body, expecting: 200)
    }

    func cardImage(shortID: String, ordinal: Int) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: ["short_id": shortID, "ordinal": ordinal] as [String: Any])
        // A PNG, or nothing is kept.
        return try Self.png(try await api("POST", "api/v1/card-image", body: body, expecting: 200))
    }
}
