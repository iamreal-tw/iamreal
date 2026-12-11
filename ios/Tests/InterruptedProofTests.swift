import Foundation
import XCTest
@testable import IamrealApp

final class InterruptedProofTests: XCTestCase {
    func testANewProcessConsumesOnlyTheStateAndTimeOnce() throws {
        let directory = try directoryForTest()
        let store = InterruptedProof(directory: directory)
        store.start(at: Date(timeIntervalSince1970: 1_800_000_000))
        let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
        XCTAssertEqual(files, ["proof-in-progress"])
        let text = try String(contentsOf: directory.appendingPathComponent("proof-in-progress"), encoding: .utf8)
        XCTAssertEqual(text, "proving\n1800000000000\n")
        XCTAssertTrue(InterruptedProof(directory: directory).consume())
        XCTAssertFalse(InterruptedProof(directory: directory).consume())
    }

    func testRemovingTheMarkerLeavesNothingForTheNextProcess() throws {
        let directory = try directoryForTest()
        let store = InterruptedProof(directory: directory)
        store.start(at: Date(timeIntervalSince1970: 1_800_000_000))
        store.clear()
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
        XCTAssertFalse(InterruptedProof(directory: directory).consume())
    }

    func testAnIncompleteMarkerDoesNotShowTheNotice() throws {
        let directory = try directoryForTest()
        let file = directory.appendingPathComponent("proof-in-progress")
        try Data("proving\n1800".utf8).write(to: file)
        XCTAssertFalse(InterruptedProof(directory: directory).consume())
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    private func directoryForTest() throws -> URL {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: directory) }
        return directory
    }
}
