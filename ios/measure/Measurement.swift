import Foundation

enum Issuer: String, CaseIterable, Codable {
    case g2 = "G2"
    case g3 = "G3"

    var rsaBits: Int { self == .g2 ? 2048 : 4096 }
}

enum Stage: String, CaseIterable, Codable {
    case load = "載入假卡資料"
    case certificate = "檢查憑證"
    case crl = "檢查廢止清冊"
    case tree = "建樹"
    case artifacts = "準備與檢查金鑰"
    case challenge = "檢查題目"
    case proof = "出證"
    case summary = "檢查產物與計算摘要"
}

struct Sample: Codable, Identifiable {
    enum Status: String, Codable { case running, completed, failed }

    let id: UUID
    let started: Date
    let issuer: Issuer
    let forceSingle: Bool
    let machine: String
    let os: String
    let memory: UInt64
    var status: Status = .running
    var stage: Stage = .load
    var durations: [Stage: UInt64] = [:]
    var availableMemory: Int?
    var threads: UInt32?
    var peak: UInt64?
    var elapsed: UInt64?
    var maskDigest: String?
    var failure: String?
}

/// Writes the current stage before entering it, so a new process can show
/// where a terminated run stopped. Each sample has its own file.
struct MeasurementJournal {
    let directory: URL

    init() {
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        directory = documents.appendingPathComponent("ProofMeasurements", isDirectory: true)
    }

    func history() throws -> [Sample] {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
            .map { try JSONDecoder().decode(Sample.self, from: Data(contentsOf: $0)) }
            .sorted { $0.started > $1.started }
    }

    func write(_ sample: Sample) throws {
        let path = directory.appendingPathComponent(sample.id.uuidString).appendingPathExtension("json")
        try JSONEncoder().encode(sample).write(to: path, options: .atomic)
    }
}

/// Per-run sampling, so a later run in the same process does not inherit the
/// earlier run's kernel high-water mark.
final class FootprintSampler {
    private let lock = NSLock()
    private var peak: UInt64 = 0
    private let timer = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "measure.footprint"))

    init() {
        timer.schedule(deadline: .now(), repeating: .milliseconds(10), leeway: .milliseconds(1))
        timer.setEventHandler { [weak self] in _ = self?.sample() }
        timer.activate()
    }

    func sample() -> UInt64? {
        let bytes = measurement_footprint()
        lock.lock()
        defer { lock.unlock() }
        peak = max(peak, bytes)
        return peak == 0 ? nil : peak
    }

    deinit { timer.cancel() }
}
