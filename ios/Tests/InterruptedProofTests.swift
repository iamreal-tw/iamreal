import Foundation
import XCTest
@testable import IamrealApp

final class InterruptedProofTests: XCTestCase {
    func testTheProductionDirectoryIsExcludedBeforeTheMarkerCanBeRead() throws {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = base.appendingPathComponent("proof-calculation", isDirectory: true)
        let marker = directory.appendingPathComponent("proof-in-progress")
        // Exercise the production path with an existing directory that is not excluded.
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var unmarked = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = false
        try unmarked.setResourceValues(values)
        try InterruptedProof().attempt().calculating {
            XCTAssertEqual(try directory.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
            XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }

    func testASeparateLaunchConsumesTheMarkerOnce() throws {
        let (base, marker) = try pathsForTest()
        try Data("proving\n".utf8).write(to: marker)
        XCTAssertTrue(InterruptedProof(directory: base).consume())
        XCTAssertFalse(InterruptedProof(directory: base).consume())
    }

    func testAnIncompleteMarkerDoesNotShowTheNotice() throws {
        let (base, marker) = try pathsForTest()
        try Data("prov".utf8).write(to: marker)
        XCTAssertFalse(InterruptedProof(directory: base).consume())
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }

    func testAMarkerWithExtraBytesDoesNotShowTheNotice() throws {
        let (base, marker) = try pathsForTest()
        try Data("proving\n1800000000000\n".utf8).write(to: marker)
        XCTAssertFalse(InterruptedProof(directory: base).consume())
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }

    func testASuccessfulCalculationRemovesTheMarkerBeforeReturning() throws {
        let (base, marker) = try pathsForTest()
        let result = try InterruptedProof(directory: base).attempt().calculating {
            XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
            return 42
        }
        XCTAssertEqual(result, 42)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }

    func testAFailedDeleteInvalidatesTheMarkerBeforeReturning() throws {
        let (base, marker) = try pathsForTest()
        var attempts = 0
        let store = InterruptedProof(directory: base, remove: { _ in false }, invalidate: { handle in
            attempts += 1
            guard attempts > 1 else { return false }
            return (try? handle.truncate(atOffset: 0)) != nil && (try? handle.synchronize()) != nil
        })
        try store.attempt().calculating {
            XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
        }
        XCTAssertEqual(attempts, 2)
        XCTAssertEqual(try Data(contentsOf: marker), Data())
        XCTAssertFalse(InterruptedProof(directory: base).consume())
    }

    func testCancellationInvalidatesImmediatelyAndAnOldReturnLeavesTheNewMarkerAlone() throws {
        let (base, marker) = try pathsForTest()
        let store = InterruptedProof(directory: base, remove: { _ in false })
        let old = store.attempt()
        let entered = DispatchSemaphore(value: 0)
        let release = DispatchSemaphore(value: 0)
        let finished = DispatchSemaphore(value: 0)
        DispatchQueue.global().async {
            defer { finished.signal() }
            do {
                try old.calculating {
                    entered.signal()
                    _ = release.wait(timeout: .now() + 5)
                }
            } catch {
                XCTFail("the old calculation already started")
            }
        }
        defer { release.signal() }
        XCTAssertEqual(entered.wait(timeout: .now() + 5), .success)
        old.cancel()
        XCTAssertEqual(try Data(contentsOf: marker), Data())
        try store.attempt().calculating {
            release.signal()
            XCTAssertEqual(finished.wait(timeout: .now() + 5), .success)
            XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "proving\n")
        }
        XCTAssertFalse(InterruptedProof(directory: base).consume())
    }

    private func pathsForTest() throws -> (base: URL, marker: URL) {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let directory = base.appendingPathComponent("proof-calculation", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: base) }
        return (base, directory.appendingPathComponent("proof-in-progress"))
    }
}
