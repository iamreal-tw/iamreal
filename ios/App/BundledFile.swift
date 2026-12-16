import Foundation

/// Public artifacts carried with the app (ADR-0035). The core checks the
/// witness data and the uncompressed proving key against its pinned hashes.
enum BundledFile: String {
    case witnessRS2048 = "card_proof_rs2048.dat"
    case witnessRS4096 = "card_proof_rs4096.dat"
    case provingKeyRS2048 = "card_proof_rs2048.proving.key.gz"
    case provingKeyRS4096 = "card_proof_rs4096.proving.key.gz"

    struct Missing: Error {}

    private func load() throws -> Data {
        guard let url = Bundle.main.url(forResource: rawValue, withExtension: nil) else { throw Missing() }
        return try Data(contentsOf: url, options: .alwaysMapped)
    }

    static func proofFiles(for issuer: String) throws -> DeviceCore.ProofFiles {
        // Limit gzip expansion to the pinned uncompressed size for this issuer.
        let (witness, key, uncompressedSize): (BundledFile, BundledFile, Int)
        switch issuer {
        case "G2": (witness, key, uncompressedSize) = (.witnessRS2048, .provingKeyRS2048, 507_637_274)
        case "G3": (witness, key, uncompressedSize) = (.witnessRS4096, .provingKeyRS4096, 618_502_234)
        default: throw Missing()
        }
        return DeviceCore.ProofFiles(
            witnessData: try witness.load(),
            provingKey: try ProvingKey(compressed: key.load(), uncompressedSize: uncompressedSize)
        )
    }
}

/// Owns the uncompressed public key. The C helper unlinks the temporary
/// file before writing any bytes, and the read-only map lasts as long as
/// the proof files, including any ongoing background call.
final class ProvingKey {
    struct Failure: Error {
        let code: Int32
    }

    private static let directory = NSTemporaryDirectory()
    private static let cleanupStatus = directory.withCString { iamreal_key_cleanup($0) }
    private var mapping = iamreal_key_mapping()

    init(compressed: Data, uncompressedSize: Int) throws {
        guard Self.cleanupStatus == 0 else { throw Failure(code: Self.cleanupStatus) }
        let result = Self.directory.withCString { directory in
            compressed.withUnsafeBytes { bytes in
                iamreal_key_map(directory, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count, uncompressedSize, &mapping)
            }
        }
        guard result == 0 else { throw Failure(code: result) }
    }

    deinit {
        iamreal_key_unmap(&mapping)
    }

    func withBytes<T>(_ body: (UnsafeRawBufferPointer) -> T) -> T {
        withExtendedLifetime(self) {
            body(UnsafeRawBufferPointer(start: mapping.data, count: mapping.len))
        }
    }
}

extension HangTimeline {
    /// design/motion/hang.json, as the app carries it: the same file the
    /// site's and the Android app's demonstrations read.
    static let bundled: HangTimeline? = {
        guard let url = Bundle.main.url(forResource: "hang", withExtension: "json"), let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(HangTimeline.self, from: data)
    }()
}

extension SenseTimeline {
    /// design/motion/sense.json, as the app carries it.
    static let bundled: SenseTimeline? = {
        guard let url = Bundle.main.url(forResource: "sense", withExtension: "json"), let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(SenseTimeline.self, from: data)
    }()
}
