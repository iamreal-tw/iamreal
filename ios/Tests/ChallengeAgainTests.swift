import Foundation
import Network
import XCTest
@testable import IamrealApp

/// The challenge asked for a second time (#404): a request that went out
/// and got no head of an answer is made once more, and only for
/// `POST /api/v1/challenges`. Against a server on this machine that reads
/// each request and then answers it, or closes the connection without a
/// byte, as a connection that went dead while the phone waited on steps 4
/// and 5 does.
final class ChallengeAgainTests: XCTestCase {
    private static let challenge = #"{"challenge":"2026-11-16.AAAA"}"#
    private static let ok = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: \(challenge.utf8.count)\r\nConnection: close\r\n\r\n\(challenge)"

    /// Listens on this machine. Each connection in turn gets the next of
    /// `answers`: bytes to write, or nil to close with the request read and
    /// nothing written.
    private final class Server {
        let listener: NWListener
        private let answers: [String?]
        private let lock = NSLock()
        private var served = 0
        private var lines: [String] = []
        private var wholeHeads: [String] = []

        /// The first line of each request that came, in order.
        var requests: [String] { lock.withLock { lines } }
        /// The head of each request that came, its header lines lowercased, in order.
        var heads: [String] { lock.withLock { wholeHeads } }

        init(_ answers: [String?]) throws {
            listener = try NWListener(using: .tcp, on: .any)
            self.answers = answers
        }

        func start() async throws -> URL {
            listener.newConnectionHandler = { [weak self] connection in
                connection.start(queue: .global())
                Server.readRequest(connection, Data()) { head in
                    guard let self else { return connection.cancel() }
                    // A connection that brought no request (opened and left, as a second try of `localhost` may be) is none of the answers' turns.
                    guard let first = head.split(separator: "\r\n").first, first.hasSuffix("HTTP/1.1") else { return connection.cancel() }
                    let answer: String? = self.lock.withLock {
                        defer { self.served += 1 }
                        self.lines.append(String(first))
                        self.wholeHeads.append(head.lowercased())
                        return self.served < self.answers.count ? self.answers[self.served] : nil
                    }
                    guard let answer else { return connection.cancel() }
                    connection.send(content: Data(answer.utf8), isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
                }
            }
            let port: UInt16 = try await withCheckedThrowingContinuation { done in
                var resumed = false
                listener.stateUpdateHandler = { [listener] state in
                    guard !resumed else { return }
                    switch state {
                    case .ready:
                        resumed = true
                        done.resume(returning: listener.port!.rawValue)
                    case let .failed(error):
                        resumed = true
                        done.resume(throwing: error)
                    default:
                        break
                    }
                }
                listener.start(queue: .global())
            }
            return URL(string: "http://localhost:\(port)")!
        }

        /// Reads the request's head and as many bytes as its Content-Length says, then `then` with the head.
        private static func readRequest(_ connection: NWConnection, _ got: Data, then: @escaping (String) -> Void) {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
                let all = got + (data ?? Data())
                if let end = all.range(of: Data("\r\n\r\n".utf8)) {
                    let head = String(decoding: all[..<end.lowerBound], as: UTF8.self)
                    let length = head.lowercased().split(separator: "\r\n").first { $0.hasPrefix("content-length:") }
                        .flatMap { Int($0.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)) } ?? 0
                    if all.count - end.upperBound >= length { return then(head) }
                }
                if isComplete || error != nil { return then(String(decoding: all, as: UTF8.self)) }
                readRequest(connection, all, then: then)
            }
        }

        deinit { listener.cancel() }
    }

    private let post = "POST /api/v1/challenges HTTP/1.1"

    /// The failure of `ask`, which must be the code `network`.
    private func assertNetwork(_ what: String, _ ask: () async throws -> Void, file: StaticString = #filePath, line: UInt = #line) async {
        do {
            try await ask()
            XCTFail("\(what): an answer", file: file, line: line)
        } catch let failure as BackendFailure {
            XCTAssertEqual(failure.code, "network", what, file: file, line: line)
        } catch {
            XCTFail("\(what): \(error)", file: file, line: line)
        }
    }

    func testAChallengeThatGotNoAnswerIsAskedForOnceMoreAndTheSecondAnswerIsTheChallenge() async throws {
        let server = try Server([nil, Self.ok])
        let site = try await server.start()
        let challenge = try await HTTPBackend(site: site, publicFiles: site).challenge()
        XCTAssertEqual(challenge, "2026-11-16.AAAA")
        XCTAssertEqual(server.requests, [post, post])
    }

    func testOnceMoreOnlyASecondRequestWithoutAnAnswerIsNoAnswer() async throws {
        let server = try Server([nil, nil, Self.ok])
        let site = try await server.start()
        await assertNetwork("two requests unanswered") { _ = try await HTTPBackend(site: site, publicFiles: site).challenge() }
        XCTAssertEqual(server.requests, [post, post])
    }

    func testAnAnswerWhateverItSaysIsNotAskedForAgain() async throws {
        let refused = #"{"error":"rate_limited"}"#
        let server = try Server(["HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nContent-Length: \(refused.utf8.count)\r\nConnection: close\r\n\r\n\(refused)", Self.ok])
        let site = try await server.start()
        do {
            _ = try await HTTPBackend(site: site, publicFiles: site).challenge()
            XCTFail("a refusal read as a challenge")
        } catch let failure as BackendFailure {
            XCTAssertEqual(failure.code, "rate_limited")
        }
        XCTAssertEqual(server.requests, [post])
    }

    func testAnAnswerCutShortAfterItsHeadIsNoAnswerAndNotAskedForAgain() async throws {
        // The head says 500 bytes; 10 come, and the connection is closed.
        let cut = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 500\r\nConnection: close\r\n\r\n" + String(repeating: " ", count: 10)
        let server = try Server([cut, Self.ok])
        let site = try await server.start()
        await assertNetwork("a body cut short") { _ = try await HTTPBackend(site: site, publicFiles: site).challenge() }
        XCTAssertEqual(server.requests, [post])
    }

    func testAChallengeGivenUpIsNotAskedForAgain() async throws {
        // A server that reads the request and says nothing: the task that waits is cancelled.
        final class Silent {
            let listener: NWListener
            private let lock = NSLock()
            private var count = 0
            private var held: [NWConnection] = []
            var requests: Int { lock.withLock { count } }
            init() throws { listener = try NWListener(using: .tcp, on: .any) }
            func start() async throws -> URL {
                listener.newConnectionHandler = { [weak self] connection in
                    connection.start(queue: .global())
                    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, _, _ in
                        guard let self, let data, !data.isEmpty else { return connection.cancel() }
                        self.lock.withLock {
                            self.count += 1
                            self.held.append(connection)
                        }
                    }
                }
                let port: UInt16 = try await withCheckedThrowingContinuation { done in
                    var resumed = false
                    listener.stateUpdateHandler = { [listener] state in
                        guard !resumed else { return }
                        if case .ready = state {
                            resumed = true
                            done.resume(returning: listener.port!.rawValue)
                        } else if case let .failed(error) = state {
                            resumed = true
                            done.resume(throwing: error)
                        }
                    }
                    listener.start(queue: .global())
                }
                return URL(string: "http://localhost:\(port)")!
            }
            deinit { listener.cancel() }
        }
        let server = try Silent()
        let site = try await server.start()
        let asking = Task { try await HTTPBackend(site: site, publicFiles: site).challenge() }
        // Until the request has come; then the cardholder's side gives it up.
        for _ in 0..<200 where server.requests == 0 { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(server.requests, 1)
        asking.cancel()
        do {
            _ = try await asking.value
            XCTFail("a challenge from a server that said nothing")
        } catch let failure as BackendFailure {
            XCTAssertEqual(failure.code, "network")
        }
        // No second request follows the one given up.
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(server.requests, 1)
    }

    func testASubmissionAndTheCardsStateAreSentOnceAnswerOrNone() async throws {
        let body = Data("{}".utf8)
        let submissions = try Server([nil, Self.ok])
        let submitTo = try await submissions.start()
        await assertNetwork("a submission") { _ = try await HTTPBackend(site: submitTo, publicFiles: submitTo).submit(body) }
        XCTAssertEqual(submissions.requests, ["POST /api/v1/records HTTP/1.1"])
        let states = try Server([nil, Self.ok])
        let stateOf = try await states.start()
        await assertNetwork("the card's state") { _ = try await HTTPBackend(site: stateOf, publicFiles: stateOf).cardState(body) }
        XCTAssertEqual(states.requests, ["POST /api/v1/card-state HTTP/1.1"])
    }
    /// The early-access code goes in its header with the request for a challenge and with the submission, and only while
    /// there is one (#1759): not with the card's state.
    func testTheEarlyAccessCodeGoesWithTheChallengeAndTheSubmissionOnly() async throws {
        let code = EarlyAccess()
        code.typed("alice-early")
        let server = try Server([Self.ok, nil, nil, Self.ok])
        let site = try await server.start()
        let backend = HTTPBackend(site: site, publicFiles: site, earlyAccess: code)
        _ = try await backend.challenge()
        await assertNetwork("a submission") { _ = try await backend.submit(Data("{}".utf8)) }
        await assertNetwork("the card's state") { _ = try await backend.cardState(Data("{}".utf8)) }
        code.forget()
        _ = try await backend.challenge()
        XCTAssertEqual(server.requests, [post, "POST /api/v1/records HTTP/1.1", "POST /api/v1/card-state HTTP/1.1", post])
        XCTAssertEqual(server.heads.map { $0.contains("\r\nearly-access-code: alice-early") }, [true, true, false, false])
        XCTAssertEqual(server.heads.map { $0.contains("early-access-code") }, [true, true, false, false])
    }
}
