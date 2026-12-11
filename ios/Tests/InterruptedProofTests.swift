import Foundation
import XCTest
@testable import IamrealApp

@MainActor
final class InterruptedProofTests: XCTestCase {
    func testTheProductionDirectoryIsExcludedBeforeTheMarkerCanBeRead() throws {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = base.appendingPathComponent("proof-calculation", isDirectory: true)
        let marker = directory.appendingPathComponent("proof-in-progress")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var unmarked = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = false
        try unmarked.setResourceValues(values)
        let store = InterruptedProof()
        let owner = UUID()
        store.start(owner)
        defer { store.finish(owner) }
        XCTAssertEqual(try directory.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")
    }

    func testASeparateLaunchConsumesTheMarkerOnce() throws {
        let (base, marker) = try pathsForTest()
        try Data("proving\n".utf8).write(to: marker)
        XCTAssertTrue(InterruptedProof(directory: base).consume())
        XCTAssertFalse(InterruptedProof(directory: base).consume())
    }

    func testPartialOrExtraBytesDoNotShowTheNotice() throws {
        let (base, marker) = try pathsForTest()
        for invalid in ["prov", "proving\n1800000000000\n"] {
            try Data(invalid.utf8).write(to: marker)
            XCTAssertFalse(InterruptedProof(directory: base).consume())
            XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
        }
    }

    func testFinishingRemovesTheMarker() throws {
        let (base, marker) = try pathsForTest()
        let store = InterruptedProof(directory: base)
        let owner = UUID()
        store.start(owner)
        XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
        store.finish(owner)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }

    func testAFailedDeleteFallsBackToTruncation() throws {
        let (base, marker) = try pathsForTest()
        let store = InterruptedProof(directory: base, remove: { _ in false })
        let owner = UUID()
        store.start(owner)
        store.finish(owner)
        XCTAssertEqual(try Data(contentsOf: marker), Data())
        XCTAssertFalse(InterruptedProof(directory: base).consume())
    }

    func testFailedCancellationDoesNotLetAnOldReturnTouchTheNewMarker() throws {
        let (base, marker) = try pathsForTest()
        var operations: [String] = []
        let store = InterruptedProof(directory: base,
            remove: { _ in operations.append("delete"); return false },
            truncate: { _ in operations.append("truncate"); return false })
        let old = UUID()
        store.start(old)
        store.finish(old)
        XCTAssertEqual(operations, ["delete", "truncate"])
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")

        try Data("stale".utf8).write(to: marker)
        store.start(UUID())
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")
        store.finish(old)
        XCTAssertEqual(operations, ["delete", "truncate"])
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")
    }

    func testAFailedWriteDoesNotOwnTheMarker() throws {
        let (base, marker) = try pathsForTest()
        try FileManager.default.createDirectory(at: marker, withIntermediateDirectories: false)
        let store = InterruptedProof(directory: base, remove: { _ in XCTFail("no marker to delete"); return false })
        let owner = UUID()
        store.start(owner)
        store.finish(owner)
    }

    private func pathsForTest() throws -> (base: URL, marker: URL) {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let directory = base.appendingPathComponent("proof-calculation", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: base) }
        return (base, directory.appendingPathComponent("proof-in-progress"))
    }
}
