import Foundation

/// The stamped file and its writable descriptor belong to a single attempt.
/// The lock also protects retirement when the app and the worker race.
final class InterruptedProof: @unchecked Sendable {
    private let directory: URL?
    private let remove: (URL) -> Bool
    private let invalidate: (FileHandle) -> Bool
    private let lock = NSLock()
    private var current: Attempt?
    private var handle: FileHandle?
    private static let state = Data("proving\n".utf8)
    private enum Start { case marked, unavailable, cancelled }

    init(directory: URL? = nil, remove: @escaping (URL) -> Bool = { (try? FileManager.default.removeItem(at: $0)) != nil },
         invalidate: ((FileHandle) -> Bool)? = nil) {
        let base = directory ?? (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
        self.directory = base?.appendingPathComponent("proof-calculation", isDirectory: true)
        self.remove = remove
        self.invalidate = invalidate ?? Self.truncate
    }

    final class Attempt: @unchecked Sendable {
        private let store: InterruptedProof
        fileprivate var retired = false

        fileprivate init(_ store: InterruptedProof) { self.store = store }

        func calculating<T>(_ calculate: () throws -> T) throws -> T {
            switch store.start(self) {
            case .cancelled: throw CancellationError()
            case .unavailable: store.finish(self)
            case .marked: break
            }
            defer { store.finish(self) }
            return try calculate()
        }

        func cancel() {
            if !store.retire(self) {
                DispatchQueue.global(qos: .utility).async { self.store.finish(self) }
            }
        }
    }

    func attempt() -> Attempt { Attempt(self) }

    private func fileForWriting() throws -> URL? {
        guard var directory else { return nil }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        // Read from a fresh URL to check the filesystem's value.
        let verified = try URL(fileURLWithPath: directory.path, isDirectory: true).resourceValues(forKeys: [.isExcludedFromBackupKey])
        guard verified.isExcludedFromBackup == true else { return nil }
        return directory.appendingPathComponent("proof-in-progress")
    }

    private func start(_ attempt: Attempt) -> Start {
        lock.lock()
        defer { lock.unlock() }
        guard !attempt.retired else { return .cancelled }
        guard current == nil else { return .unavailable }
        do {
            guard let file = try fileForWriting() else { return .unavailable }
            try Data().write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            let opened = try FileHandle(forUpdating: file)
            handle = opened
            current = attempt
            try opened.write(contentsOf: Self.state)
            try opened.synchronize()
            return .marked
        } catch { return .unavailable }
    }

    private func finish(_ attempt: Attempt) {
        // Do not give the calculation's result back to the app while its marker
        // is still live. An open descriptor can invalidate it even if unlink fails.
        while !retire(attempt) { Thread.sleep(forTimeInterval: 0.05) }
    }

    private func retire(_ attempt: Attempt) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        attempt.retired = true
        guard current === attempt else { return true }
        guard let file = directory?.appendingPathComponent("proof-in-progress"), let handle else { return false }
        guard remove(file) || invalidate(handle) else { return false }
        try? handle.close()
        current = nil
        self.handle = nil
        return true
    }

    private static func truncate(_ opened: FileHandle) -> Bool {
        do {
            try opened.truncate(atOffset: 0)
            try opened.synchronize()
            return true
        } catch { return false }
    }

    /// Called once per process. Show the notice only if the marker was consumed.
    func consume() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard let file = directory?.appendingPathComponent("proof-in-progress"),
              let opened = try? FileHandle(forUpdating: file) else { return false }
        defer { try? opened.close() }
        let data = try? opened.read(upToCount: Self.state.count + 1)
        return (remove(file) || invalidate(opened)) && data == Self.state
    }
}
