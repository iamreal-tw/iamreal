import Foundation

/// A local marker for the native calculation, excluded from backups.
final class InterruptedProof {
    private let file: URL?

    init(directory: URL? = nil) {
        let base = directory ?? (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
        file = base?.appendingPathComponent("proof-in-progress")
    }

    func start(at now: Date) {
        guard var file else { return }
        let time = Int64(now.timeIntervalSince1970 * 1000)
        do {
            try Data("proving\n\(time)\n".utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try file.setResourceValues(values)
        } catch {
            clear()
        }
    }

    func clear() {
        guard let file else { return }
        try? FileManager.default.removeItem(at: file)
    }

    /// Called once per process. Show the notice only if the marker was consumed.
    func consume() -> Bool {
        guard let file, let data = try? Data(contentsOf: file),
              (try? FileManager.default.removeItem(at: file)) != nil,
              let text = String(data: data, encoding: .utf8) else { return false }
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
        return lines.count == 3 && lines[0] == "proving" && Int64(lines[1]) != nil && lines[2].isEmpty
    }
}
