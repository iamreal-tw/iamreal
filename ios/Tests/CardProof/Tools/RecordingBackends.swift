import XCTest
@testable import IamrealApp

// The back ends of CardProofTests that record what the app asks after a card proof, and hold or slow the answers.
/// What a test hears of the app's requests: each as it is asked, and its answer, which waits until it may go.
struct Recorder {
    let asked: @MainActor (String) -> Void
    let hold: @MainActor (String) async -> Void

    /// The answer of `request`, once it may go: also of a request under way when the answers began to be held back.
    @MainActor func answer<T>(_ what: String, _ request: () async throws -> T) async throws -> T {
        asked(what)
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
enum Answers {
    static var slow = false
    /// How many thumbnails were answered since the test began.
    static var thumbnails = 0

    static func wait(_ milliseconds: UInt64) async throws {
        if slow { try await Task.sleep(nanoseconds: milliseconds * 1_000_000) }
    }
}

/// The server's requests of choosing a face, through to it, each told by its name and, for a face, its code.
struct RecordingFaces: FaceBackend {
    let backend: FaceBackend
    let recorder: Recorder
    var fails: @MainActor () -> Bool = { false }

    func faces() async throws -> Data {
        try await recorder.answer("faces") {
            try await Answers.wait(900)
            return try await backend.faces()
        }
    }

    func limitedFaces() async throws -> Data {
        try await backend.limitedFaces()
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
struct RecordingPages: CardPageBackend {
    let backend: CardPageBackend
    let recorder: Recorder
    let fails: @MainActor () -> Bool
    let displayStop: @MainActor () -> String?
    /// After the simulated network delay, just before calling the HTTP backend.
    var sending: @MainActor (String) -> Void = { _ in }
    /// Told the card's image as it goes to the app.
    let imageAnswered: @MainActor (Data) -> Void

    @MainActor func cardPage(shortID: String) async throws -> Data {
        try await recorder.answer("card-page") {
            try await Answers.wait(300)
            if await fails() { throw BackendFailure(code: "network", requestID: nil) }
            sending("card-page")
            let page = try await backend.cardPage(shortID: shortID)
            guard let reason = await displayStop() else { return page }
            var object = try XCTUnwrap(JSONSerialization.jsonObject(with: page) as? [String: Any])
            var cards = try XCTUnwrap(object["cards"] as? [[String: Any]])
            XCTAssertEqual(cards.count, 1)
            cards[0]["account"] = NSNull()
            cards[0]["face"] = NSNull()
            cards[0]["card_image_version"] = NSNull()
            cards[0]["display_stop"] = reason
            object["cards"] = cards
            return try JSONSerialization.data(withJSONObject: object)
        }
    }

    @MainActor func cardImage(shortID: String, ordinal: Int) async throws -> Data {
        let image = try await recorder.answer("card-image") {
            try await Answers.wait(1_000)
            sending("card-image")
            return try await backend.cardImage(shortID: shortID, ordinal: ordinal)
        }
        await imageAnswered(image)
        return image
    }
}
