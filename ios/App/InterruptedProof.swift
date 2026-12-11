import Foundation

/// Best-effort notice. The owner exists only in memory on the main actor.
@MainActor
final class InterruptedProof {
    private let directory: URL?
    private let remove: (URL) -> Bool
    private let truncate: (URL) -> Bool
    private var current: UUID?
    private static let state = Data("proving\n".utf8)
    private var file: URL? { directory?.appendingPathComponent("proof-in-progress") }

    init(directory: URL? = nil,
         remove: @escaping (URL) -> Bool = { (try? FileManager.default.removeItem(at: $0)) != nil },
         truncate: @escaping (URL) -> Bool = { (try? Data().write(to: $0)) != nil }) {
        let base = directory ?? (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
        self.directory = base?.appendingPathComponent("proof-calculation", isDirectory: true)
        self.remove = remove
        self.truncate = truncate
    }

    func start(_ owner: UUID) {
        current = nil
        guard var directory, let file else { return }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try directory.setResourceValues(values)
            let verified = try URL(fileURLWithPath: directory.path, isDirectory: true).resourceValues(forKeys: [.isExcludedFromBackupKey])
            guard verified.isExcludedFromBackup == true else { return }
            try Self.state.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            current = owner
        } catch {
            // Calculation goes ahead even when the marker cannot be written.
        }
    }

    func finish(_ owner: UUID) {
        guard current == owner else { return }
        current = nil
        if let file { _ = clear(file) }
    }

    /// Called once per process. Show the notice only if the marker was consumed.
    func consume() -> Bool {
        guard let file, let data = try? Data(contentsOf: file) else { return false }
        return clear(file) && data == Self.state
    }

    private func clear(_ file: URL) -> Bool { remove(file) || truncate(file) }
}
