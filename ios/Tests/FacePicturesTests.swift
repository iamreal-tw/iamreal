import XCTest
@testable import IamrealApp

/// The pictures of the faces (#880): what is asked of the server, in what
/// order, how many at a time, and what is kept of it. How soon they are on
/// the screen is FacesTests'; through the Worker, CardProofTests'.
@MainActor
final class FacePicturesTests: XCTestCase {
    /// Twelve faces, the first four of them the first category; each request waits until it is let go.
    @MainActor
    private final class Server: FaceBackend {
        static let codes = (1...12).map { "face-\($0)" }
        static let first = Array(codes.prefix(4))
        static let second = Array(codes.suffix(8))

        var asked: [String] = []
        var holds = false
        var failing: Set<String> = []
        private var held: [CheckedContinuation<Void, Never>] = []

        private func answer(_ what: String) async throws {
            asked.append(what)
            if holds { await withCheckedContinuation { held.append($0) } }
            if failing.contains(what) { throw BackendFailure(code: "rate_limited", requestID: nil, status: 429) }
        }

        func letGo() {
            let now = held
            held = []
            now.forEach { $0.resume() }
        }

        func faces() async throws -> Data {
            try await answer("faces")
            let faces = Self.codes.enumerated().map { i, code -> [String: Any] in
                ["code": code, "name": code, "credit": "島民證明提供", "credit_url": NSNull(), "thumbnail": "/face-img/\(String(format: "%064x", i)).360.png"]
            }
            return try JSONSerialization.data(withJSONObject: ["faces": faces, "categories": [["code": "popular", "name": "熱門", "faces": Self.first], ["code": "animals", "name": "台灣的動物", "faces": Self.second]]])
        }

        func thumbnail(_ path: String) async throws -> Data {
            let code = Self.codes[Int(path.dropFirst("/face-img/".count).prefix(64), radix: 16) ?? 0]
            try await answer("thumbnail \(code)")
            return Data(code.utf8)
        }

        func facePreview(shortID: String, face: String) async throws -> Data {
            try await answer("preview \(shortID) \(face)")
            return Data(face.utf8)
        }

        func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String, purchase: PurchaseReceipt?) async throws -> String? { nil }
    }

    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<300 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(condition(), what)
    }

    /// Before 選一張卡面: nothing of the card is asked with, and the first category's thumbnails only.
    func testPreparedAreTheListAndTheFirstCategory() async throws {
        let server = Server()
        let pictures = FacePictures(server, clock: Date.init)
        async let first: Void = pictures.prepare()
        async let second: Void = pictures.prepare()
        _ = await (first, second)
        try await until("the first category") { pictures.thumbnails.count == 4 }
        XCTAssertEqual(server.asked.first, "faces")
        XCTAssertEqual(server.asked.dropFirst().sorted(), Server.first.map { "thumbnail \($0)" }.sorted(), "each once, none of the others")
    }

    func testWhatIsShownLastIsFetchedNextAFewAtATime() async throws {
        let server = Server()
        let pictures = FacePictures(server, clock: Date.init)
        await pictures.loadList()
        server.asked = []
        server.holds = true
        pictures.show(Server.codes)
        try await until("the first") { server.asked.count == FacePictures.atATime }
        pictures.show(Array(Server.codes.suffix(4)))
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(server.asked.sorted(), Server.codes.prefix(4).map { "thumbnail \($0)" }.sorted(), "no more than these on their way")
        server.letGo()
        try await until("the next") { server.asked.count == 2 * FacePictures.atATime }
        XCTAssertEqual(server.asked.suffix(4).sorted(), Server.codes.suffix(4).map { "thumbnail \($0)" }.sorted())
    }

    func testAPreviewIsAskedForOnceAndAgainWhenItDidNotCome() async throws {
        let server = Server()
        let pictures = FacePictures(server, clock: Date.init)
        async let first: Void = pictures.preview(shortID: "7K2Q9FM4XD", "face-1")
        async let second: Void = pictures.preview(shortID: "7K2Q9FM4XD", "face-1")
        _ = await (first, second)
        XCTAssertEqual(server.asked, ["preview 7K2Q9FM4XD face-1"])
        server.failing = ["preview 7K2Q9FM4XD face-2"]
        await pictures.preview(shortID: "7K2Q9FM4XD", "face-2")
        XCTAssertEqual(pictures.previewsLost, ["face-2"])
        server.failing = []
        await pictures.preview(shortID: "7K2Q9FM4XD", "face-2")
        XCTAssertEqual(pictures.previews["face-2"], Data("face-2".utf8))
        XCTAssertEqual(pictures.previewsLost, [])
    }

    /// The screens left: no picture of the card stays, nor one that comes later.
    func testForgottenPreviewsDoNotComeBack() async throws {
        let server = Server()
        let pictures = FacePictures(server, clock: Date.init)
        await pictures.preview(shortID: "7K2Q9FM4XD", "face-1")
        server.holds = true
        async let late: Void = pictures.preview(shortID: "7K2Q9FM4XD", "face-2")
        try await until("on its way") { server.asked.count == 2 }
        pictures.forgetPreviews()
        server.letGo()
        await late
        XCTAssertEqual(pictures.previews, [:])
    }

    /// The card is cut out where the image has it: smaller with the amber line under it, whatever day the phone has.
    func testWhereTheCardIsOnAnImageIsToldByTheImage() throws {
        let place = { (name: String) in InterimCard.Place.of(try XCTUnwrap(UIImage(data: Repository.data("design/screens/\(name).png")))) }
        XCTAssertEqual(try place("proof-og-image"), .recent)
        XCTAssertEqual(try place("proof-og-image-over"), .stale)
    }

    /// Where the thumbnail is laid is where docs/api/card-proof/face-preview.md says the card is on the server's image.
    func testTheInterimCardIsWhereTheServersIs() throws {
        let doc = String(decoding: try Repository.data("docs/api/card-proof/face-preview.md"), as: UTF8.self).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let place = { (p: InterimCard.Place) in "is at \(Int(p.card.minX)), \(Int(p.card.minY)), \(Int(p.card.width)) by \(Int(p.card.height))" }
        XCTAssertTrue(doc.contains("The card \(place(.recent)) pixels, its corners rounded by \(Int(InterimCard.Place.recent.radius)), on white."))
        XCTAssertTrue(doc.contains("it \(place(.stale)), its corners rounded by \(Int(InterimCard.Place.stale.radius)), with a line of words under it."))
    }
}
