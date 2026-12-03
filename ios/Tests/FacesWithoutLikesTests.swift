import XCTest
@testable import IamrealApp

/// `GET /api/v1/faces` with and without the fields the app never read
/// (#913): `likes` of each face and of the answer. The list the app reads
/// from the two is the same, so the server may leave them out without a
/// new app.
final class FacesWithoutLikesTests: XCTestCase {
    private static let thumb = { (n: Character) in "/face-img/\(String(repeating: n, count: 64)).360.png" }

    /// The answer as docs/api/card-proof.md gives it; `likes` true puts the two `likes` in.
    private static func answer(likes: Bool) -> Data {
        let ofFace = likes ? #","likes":{"cards":412,"recent":128}"# : ""
        let ofAnswer = likes ? #","likes":{"date":"2026-12-10","days":30}"# : ""
        return Data(#"""
        {"faces":[
          {"code":"black-bear","name":"台灣黑熊","credit":"島民證明提供","credit_url":null,"thumbnail":"\#(thumb("a"))"\#(ofFace),"designer":"official","series":"s-x3p8d0qa"},
          {"code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明提供","credit_url":null,"thumbnail":"\#(thumb("c"))"\#(ofFace),"designer":"official","series":"s-x3p8d0qa"}
        ],
        "series":[{"code":"s-x3p8d0qa","name":"海棠花玻璃","designer":"official"}],
        "categories":[
          {"code":"popular","name":"熱門","faces":["black-bear","glass-white"]},
          {"code":"animals","name":"台灣的動物","faces":["black-bear"]}
        ],
        "row":["glass-white","black-bear"]\#(ofAnswer)}
        """#.utf8)
    }

    func testWithoutLikesTheListIsReadAndIsTheListReadWithThem() throws {
        let without = try XCTUnwrap(FaceList(Self.answer(likes: false)))
        XCTAssertEqual(without.faces.map(\.code), ["black-bear", "glass-white"])
        XCTAssertEqual(without.faces.first, FaceList.Face(code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditURL: nil, thumbnail: Self.thumb("a")))
        XCTAssertEqual(without.categories.map(\.name), ["熱門", "台灣的動物"])
        XCTAssertEqual(without.row, ["glass-white", "black-bear"])

        XCTAssertEqual(try XCTUnwrap(FaceList(Self.answer(likes: true))), without)
    }
}
