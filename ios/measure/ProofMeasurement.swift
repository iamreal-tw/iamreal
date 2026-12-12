import CryptoKit
import Foundation

enum ProofMeasurement {
    private struct Fixture: Decodable {
        let issuer: Issuer
        let issuers: String
        let now: TimeInterval
        let certificate: Data
        let crl: Data
        let index: String
        let root: String
        let config: String
        let accounts: String
        let challenge: String
        let scopeSignature: Data
        let declarationCodeSignature: Data
        let circuitID: String
        let size: Int

        enum CodingKeys: String, CodingKey {
            case issuer, issuers, now, certificate, crl, index, root, config, accounts, challenge, circuitID, size
            case scopeSignature = "scope_signature"
            case declarationCodeSignature = "declaration_code_signature"
        }
    }

    private struct Request: Decodable {
        let issuer: Issuer
        let circuit: String
        let root: String
        let proof: Data

        enum CodingKeys: String, CodingKey {
            case issuer, circuit, proof
            case root = "smt_root"
        }
    }

    private enum Failure: LocalizedError {
        case fixture, reply, proof

        var errorDescription: String? {
            switch self {
            case .fixture: return "假卡資料缺少或格式不符"
            case .reply: return "裝置核心拒絕輸入"
            case .proof: return "證明資料與測試設定不符"
            }
        }
    }

    static func run(_ initial: Sample, checkpoint: (Sample) throws -> Void) -> Sample {
        var sample = initial
        let sampler = FootprintSampler()
        let started = DispatchTime.now().uptimeNanoseconds
        func stage<Result>(_ stage: Stage, _ perform: () throws -> Result) throws -> Result {
            sample.stage = stage
            sample.peak = sampler.sample()
            try checkpoint(sample)
            let start = DispatchTime.now().uptimeNanoseconds
            defer {
                sample.durations[stage] = DispatchTime.now().uptimeNanoseconds - start
                sample.peak = sampler.sample()
            }
            return try perform()
        }

        do {
            let fixture = try stage(.load) {
                guard let url = Bundle.main.url(forResource: initial.issuer.rawValue, withExtension: "json") else {
                    throw Failure.fixture
                }
                let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
                guard fixture.issuer == initial.issuer else { throw Failure.fixture }
                return fixture
            }
            let now = Date(timeIntervalSince1970: fixture.now)
            let (handle, session) = try stage(.certificate) {
                var handle: idc_session = 0
                let code = Data(fixture.issuers.utf8).withUnsafeBytes { bytes in
                    idc_testing_session_open(UInt32(IDC_PROOF_LOG_TEST), bytes.uint8, bytes.count, &handle)
                }
                guard code == IDC_OK else { throw DeviceCore.Failure(code: code) }
                let session = DeviceCore.Session(handle: handle)
                try session.add(certificate: fixture.certificate)
                try accepted(session.checkCertificates(now: now))
                return (handle, session)
            }
            try stage(.crl) {
                try accepted(session.chooseCRL(index: Data(fixture.index.utf8)))
                try accepted(session.checkCRL(fixture.crl, config: Data(fixture.config.utf8), highest: nil))
            }
            try stage(.tree) { try session.buildTree() }
            let files = try stage(.artifacts) {
                let files = try BundledFile.proofFiles(for: fixture.issuer.rawValue)
                try session.checkArtifacts(files)
                return files
            }
            let challenge = Data(fixture.challenge.utf8)
            try stage(.challenge) { try accepted(session.checkChallenge(now: now, challenge: challenge)) }
            let available = os_proc_available_memory()
            let budget = DeviceCore.proofBudget(
                memoryAvailable: sample.forceSingle ? 0 : available,
                activeCPUs: ProcessInfo.processInfo.activeProcessorCount
            )
            sample.availableMemory = available
            sample.threads = idc_proof_threads(budget)
            let request = try stage(.proof) {
                try withExtendedLifetime(session) { try recordsRequest(handle, files, budget, fixture, challenge) }
            }
            let digest = try stage(.summary) {
                let response = try JSONDecoder().decode(Request.self, from: request)
                guard response.issuer == fixture.issuer, response.root == fixture.root,
                      response.circuit == fixture.circuitID, response.proof.count == fixture.size else {
                    throw Failure.proof
                }
                return try maskDigest(response.proof)
            }
            sample.maskDigest = digest
            sample.status = .completed
        } catch let error as DeviceCore.Failure {
            sample.status = .failed
            sample.failure = "裝置核心錯誤 \(error.code)"
        } catch let error as ProvingKey.Failure {
            sample.status = .failed
            sample.failure = "證明金鑰讀取錯誤 \(error.code)"
        } catch {
            sample.status = .failed
            sample.failure = error.localizedDescription
        }
        sample.elapsed = DispatchTime.now().uptimeNanoseconds - started
        sample.peak = sampler.sample()
        return sample
    }

    private static func accepted(_ data: Data) throws {
        guard let answer = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              answer["ok"] as? Bool == true else { throw Failure.reply }
    }

    /// The app's usual C proving call, with the exact measured budget supplied by the caller.
    private static func recordsRequest(
        _ handle: idc_session, _ files: DeviceCore.ProofFiles, _ budget: idc_proof_budget,
        _ fixture: Fixture, _ challenge: Data
    ) throws -> Data {
        var out = idc_buf(ptr: nil, len: 0)
        let code = files.witnessData.withUnsafeBytes { witness in
            files.provingKey.withBytes { key in
                Data(fixture.accounts.utf8).withUnsafeBytes { accounts in
                    challenge.withUnsafeBytes { question in
                        fixture.scopeSignature.withUnsafeBytes { scope in
                            fixture.declarationCodeSignature.withUnsafeBytes { declaration in
                                idc_session_records_request(
                                    handle, witness.uint8, witness.count, key.uint8, key.count, budget,
                                    accounts.uint8, accounts.count, question.uint8, question.count,
                                    scope.uint8, scope.count, declaration.uint8, declaration.count, &out
                                )
                            }
                        }
                    }
                }
            }
        }
        guard code == IDC_OK else { throw DeviceCore.Failure(code: code) }
        defer { idc_buf_free(&out) }
        guard let bytes = out.ptr else { throw Failure.proof }
        return Data(bytes: bytes, count: out.len)
    }

    private static func maskDigest(_ proof: Data) throws -> String {
        // The same bincode commitment vector as ios/test-proof-randomness.mjs.
        let offset = 10
        let end = offset + 33 * 2048
        guard proof.count >= end, proof.prefix(2).allSatisfy({ $0 == 0 }),
              proof[2..<10].elementsEqual([0, 8, 0, 0, 0, 0, 0, 0]) else { throw Failure.proof }
        return SHA256.hash(data: proof[offset..<end]).prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}

private extension UnsafeRawBufferPointer {
    var uint8: UnsafePointer<UInt8>? { bindMemory(to: UInt8.self).baseAddress }
}
