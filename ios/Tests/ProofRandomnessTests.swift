import Foundation
import XCTest
@testable import IamrealApp

final class ProofRandomnessTests: XCTestCase {
    func testG2() throws {
        try makeProof("card_proof_rs2048")
    }

    func testG3() throws {
        try makeProof("card_proof_rs4096")
    }

    private func makeProof(_ circuit: String) throws {
        let directory = Repository.root.appendingPathComponent("web/test-output/proof-randomness-ios")
        guard FileManager.default.fileExists(atPath: directory.path) else {
            throw XCTSkip("run with ios/test-proof-randomness.mjs to relaunch the app between proofs")
        }
        let fixture = try json(Data(contentsOf: directory.appendingPathComponent("\(circuit).json")))
        func text(_ key: String) throws -> String {
            try XCTUnwrap(fixture[key] as? String, key)
        }
        func bytes(_ key: String) throws -> Data {
            try XCTUnwrap(Data(base64Encoded: text(key)), key)
        }
        func utf8(_ key: String) throws -> Data {
            try Data(text(key).utf8)
        }
        func check(_ result: Data) throws {
            XCTAssertEqual(try json(result)["ok"] as? Bool, true, String(decoding: result, as: UTF8.self))
        }

        let issuers = try utf8("issuers")
        var handle: idc_session = 0
        let code = issuers.withUnsafeBytes {
            idc_testing_session_open(UInt32(IDC_PROOF_LOG_TEST), $0.bindMemory(to: UInt8.self).baseAddress, $0.count, &handle)
        }
        guard code == IDC_OK else { throw DeviceCore.Failure(code: code) }
        let session = DeviceCore.Session(handle: handle)
        let now = Date(timeIntervalSince1970: try XCTUnwrap(fixture["now"] as? TimeInterval))
        try session.add(certificate: bytes("certificate"))
        try check(session.checkCertificates(now: now))
        try check(session.chooseCRL(index: utf8("index")))
        try check(session.checkCRL(bytes("crl"), config: utf8("config"), highest: nil))
        try session.buildTree()
        let files = try BundledFile.proofFiles(for: text("issuer"))
        try session.checkArtifacts(files)
        let challenge = try utf8("challenge")
        try check(session.checkChallenge(now: now, challenge: challenge))
        let request = try json(session.recordsRequest(
            files, accounts: utf8("accounts"), challenge: challenge,
            scopeSignature: bytes("scope_signature"), declarationCodeSignature: bytes("declaration_code_signature")
        ))
        XCTAssertEqual(request["issuer"] as? String, try text("issuer"))
        XCTAssertEqual(request["circuit"] as? String, try text("verificationKeyHash"))
        XCTAssertEqual(request["smt_root"] as? String, try text("root"))
        let proof = try XCTUnwrap(Data(base64Encoded: XCTUnwrap(request["proof"] as? String)))

        // A second write from this same process must fail. A fixed seed
        // advances across proofs within one process and could pass the comparison.
        let pid = ProcessInfo.processInfo.processIdentifier
        try proof.write(to: directory.appendingPathComponent("\(circuit)-\(pid).proof"), options: .withoutOverwriting)
    }

    private func json(_ data: Data) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
