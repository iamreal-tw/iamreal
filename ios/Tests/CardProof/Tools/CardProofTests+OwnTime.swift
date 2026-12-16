import XCTest
@testable import IamrealApp

// The app's own time after a card proof, for CardProofTests: what is measured and what the test of the four kinds checks of it.
extension CardProofTests {
    /// The app's own time (#880, #911): from each submission's answer to its last request for the card, and from the image's
    /// answer to the screen. What the server and the drawing take is in none of it. What else this machine does can only add to
    /// it, so the shortest tells the app's: an app that waits longer each time does in the shortest too. The first declaration
    /// also checks request order and which answers the card can appear without.
    func ownTimeChecked() {
        func said(_ ms: KeyPath<Asking, Double?>) -> String {
            askings.map { ($0.image ? "" : "without the image ") + ($0[keyPath: ms].map { String(format: "%.0f", $0) } ?? "never") }.joined(separator: ", ")
        }
        print("#880 iOS: asked for the card after the submission's answer, in ms: \(said(\.askedMs))")
        print("#880 iOS: showed its image after it came, in ms: \(said(\.shownMs))")
        XCTAssertEqual(askings.count, 6, "the card proofs that left an island proof")
        let withImage = askings.filter(\.image)
        XCTAssertGreaterThanOrEqual(withImage.count, 3, "asked for the image: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.askedMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.askedMs))")
        XCTAssertLessThan(withImage.compactMap(\.shownMs).min() ?? .infinity, Asking.shortestLimitMs, "the shortest of them: \(said(\.shownMs))")
    }
}

/// Request and prover starts, including those outside the main actor.
final class CardRequestStarts {
    private let lock = NSLock()
    private var events: [String] = []

    var count: Int { lock.withLock { events.count } }

    func record(_ event: String) { lock.withLock { events.append(event) } }

    func since(_ index: Int) -> [String] { lock.withLock { Array(events.dropFirst(index)) } }
}

/// What the app asks of the card as soon as a submission is answered (#880): all of it at once. Until it did, the server
/// sends no other answer, so an app that waits for another answer first never gets to it, however fast or slow this machine is (#911).
@MainActor
final class Asking {
    /// From the submission's answer to the last request, and from the image's answer to the screen that shows it.
    static let shortestLimitMs = 500.0
    /// How long the answers are held back at most: less than `until` waits, so that what is said first is what the app did not ask for.
    static let heldAtMostSeconds = 8.0
    /// The first proof checks ordering. This only ends the case if a held answer prevents progress.
    private static let firstCardTimeoutSeconds = 120.0

    private struct FirstCardTimeout: Error, CustomStringConvertible {
        let description: String
    }

    /// The card's image is asked for too.
    let image: Bool
    /// How many thumbnails had been answered by the submission's answer.
    let thumbnailsBefore: Int
    /// How long after the submission's answer the last of it was asked.
    private(set) var askedMs: Double?
    /// How long after the image was answered the screen showed it; nil when the screen was left before.
    private(set) var shownMs: Double?

    private var left: Set<String>
    private let firstStarts: CardRequestStarts?
    private let answeredAt: Int
    private let submitted = ProcessInfo.processInfo.systemUptime
    private var answeredImage: (data: Data, at: TimeInterval)?
    private var held: [(what: String, go: CheckedContinuation<Void, Never>)] = []
    private var over = false
    private let display = AsyncThrowingStream<Void, Error>.makeStream()

    init(image: Bool, thumbnailsBefore: Int, firstStarts: CardRequestStarts? = nil) {
        self.image = image
        self.thumbnailsBefore = thumbnailsBefore
        self.firstStarts = firstStarts
        answeredAt = firstStarts?.count ?? 0
        left = image ? ["card-page", "card-image"] : ["card-page"]
        let limit = firstStarts == nil ? Self.heldAtMostSeconds : Self.firstCardTimeoutSeconds
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(limit * 1_000_000_000))
            guard let self, !self.over else { return }
            if let firstStarts = self.firstStarts {
                let events = firstStarts.since(self.answeredAt)
                let description = "first card check did not finish in \(Int(limit)) s; events: \(events), " +
                    "requests still missing: \(self.left.sorted()), answers held: \(self.held.map(\.what)), image received: \(self.answeredImage != nil)"
                self.display.continuation.finish(throwing: FirstCardTimeout(description: description))
            } else {
                XCTFail("the app did not ask for \(self.left.sorted()) in \(Int(limit)) s of the submission's answer; meanwhile it had no answer to \(self.held.map(\.what))")
            }
            self.releaseAnswers()
        }
    }

    /// The app asks for `what`, as it comes in.
    func asked(_ what: String) {
        guard !over, left.remove(what) != nil else { return }
        if firstStarts != nil { Self.trace("\(what)-task-resumed") }
        guard left.isEmpty else { return }
        askedMs = (ProcessInfo.processInfo.systemUptime - submitted) * 1_000
        if let firstStarts, image {
            XCTAssertEqual(firstStarts.since(answeredAt).sorted(), ["card-image", "card-page"],
                           "after the submission answer, ask for both parts of the card before other requests or proving")
            let imageAnswer = held.filter { $0.what == "card-image" }
            held.removeAll { $0.what == "card-image" }
            for one in imageAnswer { one.go.resume() }
        } else {
            releaseAnswers()
        }
    }

    func sending(_ what: String) {
        if firstStarts != nil, !over { Self.trace("\(what)-http-start") }
    }

    static func trace(_ event: String, at time: Date = Date()) {
        print("iOS first card timing event=\(event) atMs=\(Int64(time.timeIntervalSince1970 * 1_000))")
    }

    /// Returns once the answer to `what` may go.
    func hold(_ what: String) async {
        if over || (firstStarts != nil && image && askedMs != nil && what == "card-image") { return }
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
        if firstStarts != nil {
            releaseAnswers()
            display.continuation.finish()
        }
    }

    func waitUntilShown() async throws {
        for try await _ in display.stream {}
        try Task.checkCancellation()
    }

    func releaseAnswers() {
        over = true
        let waiting = held
        held = []
        for one in waiting { one.go.resume() }
    }
}
