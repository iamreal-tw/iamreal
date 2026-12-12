import Foundation
import XCTest
@testable import IamrealApp

/// Answers the ordinary flow tests locally. A test that reaches submission
/// supplies its own response through CountingBackend.
@MainActor
final class OfflineCardProofBackend: Backend, CardPageBackend, FaceBackend {
    var clock: Date
    private let index: Data
    private let crlBytes: Data
    private let crlSHA256: String

    private init(clock: Date, index: Data, crl: Data, crlSHA256: String) {
        self.clock = clock
        self.index = index
        crlBytes = crl
        self.crlSHA256 = crlSHA256
    }

    static func load() throws -> (card: TestBackend, client: OfflineCardProofBackend) {
        let data = try Repository.data("ios/Tests/CardProof/Fixtures/offline.json")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let card = try TestBackend.decode(json)
        let crl = try XCTUnwrap(Data(base64Encoded: XCTUnwrap(json["crl"] as? String)))
        let index = try XCTUnwrap(json["index"] as? [String: String])
        var indexLine = try JSONSerialization.data(withJSONObject: index)
        indexLine.append(0x0a)
        let client = OfflineCardProofBackend(clock: card.start, index: indexLine, crl: crl,
            crlSHA256: try XCTUnwrap(index["sha256"]))
        return (card, client)
    }

    func config(start: Bool) async throws -> Data {
        Data(#"{"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}],"min_app":{"ios":{"build":1,"from":"2026-11-01"}}}"#.utf8)
    }

    func crlIndex() async throws -> Data { index }

    func crl(sha256: String) async throws -> Data {
        XCTAssertEqual(sha256, crlSHA256)
        return crlBytes
    }

    func cardState(_ body: Data) async throws -> Data {
        Data(#"{"last_card_proof":null,"proofs_on_last_date":0,"daily_limit":3,"platforms":{"threads":{"current":null,"last_declared":null,"switch_count":0}},"count":0}"#.utf8)
    }

    func challenge() async throws -> String {
        "\(CardProofFlow.dateInTaiwan(clock)).000G40R40M30E209185GR38E1W"
    }

    func submit(_ body: Data) async throws -> Data {
        throw unexpected("records")
    }

    func count(_ body: Data) async {}

    func cardPage(shortID: String) async throws -> Data {
        Data(#"{"cards":[],"daily_limit":3}"#.utf8)
    }

    func cardImage(shortID: String, ordinal: Int) async throws -> Data { throw unexpected("card-image") }
    func faces() async throws -> Data { Data(#"{"faces":[],"categories":[]}"#.utf8) }
    func thumbnail(_ path: String) async throws -> Data { throw unexpected("thumbnail") }
    func facePreview(shortID: String, face: String) async throws -> Data { throw unexpected("face-preview") }
    func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String, purchase: PurchaseReceipt?) async throws -> String? {
        throw unexpected("card-face")
    }

    private func unexpected(_ path: String) -> BackendFailure {
        XCTFail("the offline card proof unexpectedly asked for \(path)")
        return BackendFailure(code: "network", requestID: nil)
    }
}
