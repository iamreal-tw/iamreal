import XCTest
@testable import IamrealApp

// The counts the card proofs sent, for CardProofTests.
extension CardProofTests {
    /// What the counts of the four card proofs say (#434; spec/counts.md): every count is the iOS app's, with the members
    /// of the table only and nothing of the card or the accounts; each card proof that was done sent every step once and
    /// the three durations, and did not stop; the card proofs stopped sent server_paused, another card at a tap other_card;
    /// 複製連結 pressed after the first card proof was done one count; every record sent carried the card
    /// proof device ID the counts carry.
    func countsChecked() {
        let members: Set<String> = ["client", "event", "step", "reason", "action", "tap", "took", "device_id", "attempt_id", "os_version", "app_version", "model"]
        XCTAssertFalse(countsSent.isEmpty)
        let cardProofCounts = countsSent.filter { $0["action"] != "done_share_sheet" }
        for count in cardProofCounts {
            XCTAssertEqual(count["client"], "ios")
            XCTAssertTrue(Set(count.keys).isSubset(of: members), "\(count)")
            XCTAssertNotNil(count["os_version"], "the system's version: \(count)")
            XCTAssertNotNil(count["model"].flatMap { $0.range(of: #"^[A-Za-z0-9 \-_.,()+]{1,32}$"#, options: .regularExpression) }, "the model: \(count)")
            for never in ["alice", "bob", "carol", backend.pin, "測試用戶"] {
                XCTAssertFalse(count.values.contains { $0.contains(never) }, "\(never) in \(count)")
            }
        }
        var attempts: [String: [[String: String]]] = [:]
        var order: [String] = []
        for count in cardProofCounts {
            let id = count["attempt_id"] ?? ""
            if attempts[id] == nil { order.append(id) }
            attempts[id, default: []].append(count)
        }
        for counts in attempts.values { XCTAssertEqual(Set(counts.map { $0["device_id"] }).count, 1) }
        // In the order of the taps (spec/counts.md, step): the card read and checked before the PIN where the card proof starts with
        // it, and at the tap that signs, after the PIN, where it does not.
        let (start, typed, card) = (["open", "read", "config"], ["pin", "challenge"], ["certificates", "certificate", "crl", "tree", "circuit", "engine", "checked"])
        let end = ["scope_signed", "code_signed", "state", "chosen", "confirmed", "proved", "done"]
        var readFirst = 0
        let done = order.compactMap { attempts[$0] }.filter { $0.contains { $0["event"] == "step" && $0["step"] == "done" } }
        XCTAssertEqual(done.count, 7)
        for counts in done {
            let reached = counts.filter { $0["event"] == "step" }.compactMap { $0["step"] }
            // `open` is step 1's: a card proof begun again while step 1 stayed has none of its own.
            let first = (reached.firstIndex(of: "certificates") ?? 0) < (reached.firstIndex(of: "pin") ?? 0)
            if first { readFirst += 1 }
            let steps = start + (first ? card + typed : typed + card) + end
            XCTAssertEqual(reached, reached.first == "open" ? steps : steps.filter { $0 != "open" })
            XCTAssertEqual(Set(counts.filter { $0["event"] == "duration" }.compactMap { $0["step"] }), ["crl", "tree", "proved"])
            XCTAssertFalse(counts.contains { $0["event"] == "stop" })
        }
        XCTAssertEqual(readFirst, 2, "取得我的島民證明, twice; the new card's was signed at an update's tap")
        let said = Set(countsSent.compactMap { c -> String? in
            guard let event = c["event"], event == "stop" || event == "retry" else { return nil }
            return "\(event):\(c["reason"] ?? "")"
        })
        // Stopped (#394), another card at a tap, and too many people (#420): the start turned away twice, the card's state,
        // the challenge and the record turned away once each, and the record sent again.
        for expected in ["stop:server_paused", "retry:other_card", "stop:server_busy", "stop:server_rate_limited", "retry:server_busy", "retry:server_rate_limited"] {
            XCTAssertTrue(said.contains(expected), "\(expected) not in \(said)")
        }
        XCTAssertTrue(countsSent.contains { $0["event"] == "action" && $0["action"] == "resubmit" })
        // After the first card proof was done, 複製連結 of 放到 Threads 個人檔案: one, under its attempt ID, after its step
        // done. The home share sheet is counted separately.
        let after = cardProofCounts.filter { $0["event"] == "action" && $0["action"]?.hasPrefix("done_") == true }
        XCTAssertEqual(after.map { $0["action"] }, ["done_copy_link"])
        let first = done.first { $0.contains { $0["attempt_id"] == after.first?["attempt_id"] } } ?? []
        let doneAt = first.firstIndex { $0["event"] == "step" && $0["step"] == "done" }
        XCTAssertNotNil(doneAt)
        for count in after { XCTAssertGreaterThan(first.firstIndex(of: count) ?? -1, doneAt ?? Int.max, "\(count)") }
        let ids = Set(countsSent.compactMap { $0["device_id"] })
        XCTAssertEqual(ids.count, 1, "\(countsSent.enumerated().filter { $0.element["device_id"] != countsSent.first?["device_id"] }.map { "\($0.offset)/\(countsSent.count): \($0.element)" })")
        let records = submitted + (asked?.submitted ?? [])
        XCTAssertGreaterThanOrEqual(records.count, 7)
        for body in records {
            let sent = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            XCTAssertEqual(sent?["device_id"] as? String, ids.first)
        }
    }
}
