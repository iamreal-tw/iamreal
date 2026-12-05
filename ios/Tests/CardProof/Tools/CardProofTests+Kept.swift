import XCTest
@testable import IamrealApp

// What the phone keeps and what the server says the card has, for CardProofTests.
extension CardProofTests {
    /// The island proof of the card of these tests as the phone keeps it, of @alice: the short ID is the one the confirmation says.
    func keepsTheCardsProof() async throws {
        let model = makeModel()
        // Whatever the tests before left on this day: the limit of a day would come before the confirmation.
        asked.cardStateAnswer = cardHas(nil)
        try await toConfirmation(model)
        let shortID = try shortID(on: model.screen)
        try await press("取消", in: model)
        keptStore = MemoryKeptProofStore(KeptProof(shortID: shortID, platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06"))
    }

    /// The server's answer to `card-state`, as if the card had `current` (nil: none now) on Threads, after `switches` changes.
    func cardHas(_ current: String?, last: String? = nil, switches: Int = 0, proofsToday: Int? = nil) -> (Data) throws -> Data {
        let date = CardProofFlow.dateInTaiwan(now)
        return { answer in
            var state = try XCTUnwrap(try JSONSerialization.jsonObject(with: answer) as? [String: Any])
            var platforms = try XCTUnwrap(state["platforms"] as? [String: Any])
            platforms["threads"] = ["current": current ?? NSNull(), "last_declared": last ?? current ?? NSNull(), "switch_count": switches] as [String: Any]
            state["platforms"] = platforms
            state["last_card_proof"] = proofsToday == nil ? "2026-11-06" : date
            state["proofs_on_last_date"] = proofsToday ?? 1
            return try JSONSerialization.data(withJSONObject: state)
        }
    }
}
