import Foundation
import XCTest

/// The repository this test was built from, read from the Mac's disk: the
/// tests run in the simulator, which sees the files of the Mac. They read
/// spec/vectors/ in place, as the tests of the other implementations do,
/// rather than a copy.
enum Repository {
    static let root: URL = {
        if let checkout = ProcessInfo.processInfo.environment["IAMREAL_TEST_REPOSITORY"] {
            return URL(fileURLWithPath: checkout, isDirectory: true)
        }
        return URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // ios
            .deletingLastPathComponent()
    }()

    static func data(_ path: String) throws -> Data {
        try Data(contentsOf: root.appendingPathComponent(path))
    }

    static func text(_ path: String) throws -> String {
        String(decoding: try data(path), as: UTF8.self)
    }

    /// design/copy/card-proof.md is an index (#1093): the whole document is its opening and the files of
    /// design/copy/card-proof/ its index links to, in the index's order.
    static func cardProofCopy() throws -> String {
        let index = try text("design/copy/card-proof.md")
        let opening = try XCTUnwrap(index.components(separatedBy: "\n## ").first)
        let link = try NSRegularExpression(pattern: #"\]\((card-proof/[a-z0-9-]+\.md)\)"#)
        let files = link.matches(in: index, range: NSRange(index.startIndex..., in: index)).map { (index as NSString).substring(with: $0.range(at: 1)) }
        XCTAssertGreaterThanOrEqual(files.count, 10, "card-proof.md: the entries of the index")
        return try ([opening] + files.map { try text("design/copy/\($0)") }).joined(separator: "\n")
    }

    /// spec/vectors/<name>, as JSON.
    static func vectors(_ name: String) throws -> [String: Any] {
        try XCTUnwrap(try JSONSerialization.jsonObject(with: data("spec/vectors/\(name)")) as? [String: Any])
    }

    /// The scope string of the test log, from spec/vectors/scope.json.
    static func testScopeString() throws -> String { try scopeString(of: "test") }

    static func productionScopeString() throws -> String { try scopeString(of: "production") }

    /// The scope string spec/vectors/scope.json accepts for that proof log.
    private static func scopeString(of proofLog: String) throws -> String {
        let scopes = try XCTUnwrap(try vectors("scope.json")["scopes"] as? [[String: Any]])
        let accepted = try XCTUnwrap(scopes.first { $0["proof_log"] as? String == proofLog && $0["accepted"] as? Bool == true })
        return try XCTUnwrap(accepted["scope_string"] as? String)
    }
}
