import XCTest
@testable import IamrealApp

/// Choosing a face (App/FaceChoosing.swift; #1001): what is sent, and what
/// the card is when it was not chosen.
@MainActor
final class FaceChoosingTests: XCTestCase {
    /// The server: the card's face, and each `card-face` answered when the test says so.
    private final class Server {
        var has: String? = "a"
        var known: String? = "a"
        var version: String? = "v-first"
        var permitted = true
        /// `card-page` answers.
        var says = true
        var asked: [String] = []
        var pages = 0
        var told: [FaceChoosing.NotChosen] = []
        var waiting: [CheckedContinuation<String?, Error>] = []

        func answer() {
            has = asked.last
            waiting.removeFirst().resume(returning: "v-\(asked.last!)")
        }

        func fail(_ error: Error = BackendFailure(code: "busy", requestID: nil)) {
            waiting.removeFirst().resume(throwing: error)
        }
    }

    private let server = Server()

    private func choosing() -> FaceChoosing {
        let server = server
        return FaceChoosing(FaceChoosing.Options(
            permitted: { server.permitted },
            choose: { code in
                server.asked.append(code)
                return try await withCheckedThrowingContinuation { server.waiting.append($0) }
            },
            chosen: { (server.known, server.version) = ($0, $1) },
            ask: {
                server.pages += 1
                guard server.says else { return false }
                server.known = server.has
                server.version = server.has.map { "v-\($0)" }
                return true
            },
            face: { server.known },
            changed: {},
            notChosen: { why, _ in server.told.append(why) }))
    }

    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<300 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(condition(), what)
    }

    /// 換成這一張 of the page of faces (#1001): sent at once, once, and true once the server has it.
    func testAFaceUsedIsSentAtOnceAndWaitedFor() async throws {
        let c = choosing()
        let used = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        XCTAssertEqual(c.picked, "b")
        server.answer()
        let has = await used.value
        XCTAssertTrue(has)
        XCTAssertTrue(c.settled)
        XCTAssertEqual(server.asked, ["b"])
        XCTAssertEqual(server.version, "v-b")
        // Not chosen: false, and told why; with the permit over, nothing is sent.
        let refused = Task { await c.use("c") }
        try await until("sent") { !server.waiting.isEmpty }
        server.fail()
        let chosen = await refused.value
        XCTAssertFalse(chosen)
        XCTAssertEqual(server.told, [.failed(code: "busy", requestID: nil)])
        XCTAssertNil(c.picked)
        server.permitted = false
        let lapsed = await c.use("c")
        XCTAssertFalse(lapsed)
        XCTAssertEqual(server.told.last, .expired)
        XCTAssertEqual(server.asked, ["b", "c"])
    }

    func testThePermitNotTakenTheCardIsAsItWasAndNotAskedFor() async throws {
        let c = choosing()
        let settled = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        server.fail(BackendFailure(code: "permit_unknown", requestID: nil))
        let ok = await settled.value
        XCTAssertFalse(ok)
        XCTAssertEqual(server.told, [.expired])
        XCTAssertEqual(server.pages, 0)
        XCTAssertNil(c.picked)
    }

    func testNotChosenTheCardIsTheOneTheServerHas() async throws {
        let c = choosing()
        let settled = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        server.fail()
        let ok = await settled.value
        XCTAssertFalse(ok)
        XCTAssertEqual(server.told, [.failed(code: "busy", requestID: nil)])
        XCTAssertEqual(server.known, "a")
        XCTAssertTrue(c.settled)
        let again = await c.settle()
        XCTAssertTrue(again, "told already: going on is free")
    }

    func testNotAnsweredButCarriedOutNothingIsTold() async throws {
        let c = choosing()
        let settled = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        server.has = "b"
        server.fail()
        let ok = await settled.value
        XCTAssertTrue(ok)
        XCTAssertEqual(server.told, [])
        XCTAssertEqual(server.version, "v-b")
    }

    func testTheServerDoesNotSayTheLastKnownFaceCanBeSent() async throws {
        server.says = false
        let c = choosing()
        let settled = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        server.fail()
        let ok = await settled.value
        XCTAssertFalse(ok)
        XCTAssertFalse(c.settled)
        let going = await c.settle()
        XCTAssertFalse(going, "asked again, and not said: nothing goes on")
        XCTAssertEqual(server.pages, 2)
        let sent = Task { await c.use("a") }
        try await until("sent again") { !server.waiting.isEmpty }
        server.answer()
        let now = await sent.value
        XCTAssertTrue(now)
        XCTAssertTrue(c.settled)
        XCTAssertEqual(server.asked, ["b", "a"])
    }

    func testAskedAgainTheServerSaysAnotherFaceItIsSeenBeforeGoingOn() async throws {
        server.says = false
        let c = choosing()
        let settled = Task { await c.use("b") }
        try await until("sent") { !server.waiting.isEmpty }
        server.has = "b"
        server.fail()
        _ = await settled.value
        server.says = true
        let seen = await c.settle()
        XCTAssertFalse(seen, "the card shown was a")
        XCTAssertEqual(server.known, "b")
        XCTAssertEqual(server.version, "v-b")
        let on = await c.settle()
        XCTAssertTrue(on)
        XCTAssertEqual(server.asked, ["b"])
    }
}
