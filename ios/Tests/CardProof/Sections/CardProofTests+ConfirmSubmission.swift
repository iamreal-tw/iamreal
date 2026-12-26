import XCTest
@testable import IamrealApp

// A submission with no answer, and one sent again and answered `challenge_used` (#2049): the card's state, asked again, says
// whether the record is in the proof log. The record is not a proof here.
extension CardProofTests {
    private static let challengeUsed = BackendFailure(code: "challenge_used", requestID: "3f9c2a7e5b1d4c80", status: 400)

    /// What the card is submitted for: the state before the record, and the one after it.
    private struct Submission {
        let intent: Intent
        let before: (Data) throws -> Data
        let after: (Data) throws -> Data
    }

    /// An island proof obtained, updated on the day of another record of the same list (only the number of records tells the
    /// two states apart), and withdrawn.
    private func submissions() -> [Submission] {
        [
            Submission(intent: .get, before: { $0 }, after: cardHas("bob", proofsToday: 1)),
            Submission(intent: .update, before: cardHas("alice", proofsToday: 1), after: cardHas("alice", proofsToday: 2)),
            Submission(intent: .withdraw, before: cardHas("alice"), after: cardHas(nil, last: "alice", proofsToday: 1)),
        ]
    }

    /// The card proof sent once, with no answer: `written` when the server took the record before the connection was lost.
    private func submitsWithNoAnswer(_ submission: Submission, written: Bool) async throws -> CardProofModel {
        if submission.intent == .get { keptStore = MemoryKeptProofStore() } else { try await keepsTheCardsProof() }
        let model = makeModel(keeping: submission.intent != .get, recordBody: Data("{}".utf8))
        while let work = model.work { await work.value }
        asked.cardStateAnswer = submission.before
        asked.submitFails = true
        let copy = Copy.bundled()
        asked.beforeSubmit = { [unowned self] in
            await MainActor.run {
                if written { self.asked.cardStateAnswer = submission.after }
                self.asked.beforeCardState = {
                    XCTAssertEqual(self.items(on: model.screen).last?.state, .working)
                    XCTAssertEqual(self.items(on: model.screen).last?.workingDetail, copy("app_progress.checking"))
                    XCTAssertFalse(model.screen.texts.contains(copy("stops.submit_failed")))
                }
            }
        }
        try await tapCard(model, for: submission.intent)
        // An update goes on by itself; the others wait for the confirmation.
        if submission.intent != .update {
            XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
            pass(1)
            model.perform(.declare)
            while let work = model.work { await work.value }
        }
        XCTAssertEqual(asked.submitted.count, 1)
        XCTAssertEqual(asked.asked["card-state"], 2, "asked once more by itself")
        return model
    }

    private func isDone(_ model: CardProofModel, _ intent: Intent) {
        XCTAssertFalse(items(on: model.screen).contains { $0.state == .halted }, "\(intent): \(model.screen.texts)")
        if intent == .withdraw {
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertEqual(model.screen.warnings.map(\.text), ["已停用島民證明\n你可以拿掉 Threads 個人檔案上的證明連結。"])
            XCTAssertNil(keptStore.proof)
        } else {
            XCTAssertNotEqual(model.screen.step, .confirm, "\(intent): \(model.screen.texts)")
            XCTAssertNotEqual(model.screen.step, .read, "\(intent): \(model.screen.texts)")
        }
    }

    func testARecordWrittenBeforeTheConnectionWasLostIsDone() async throws {
        for submission in submissions() {
            let model = try await submitsWithNoAnswer(submission, written: true)
            isDone(model, submission.intent)
            XCTAssertEqual(asked.submitted.count, 1)
        }
    }

    func testARecordSentAgainAndAnsweredChallengeUsedIsDoneWhenTheCardHasIt() async throws {
        let copy = Copy.bundled()
        for submission in submissions() {
            let model = try await submitsWithNoAnswer(submission, written: false)
            XCTAssertTrue(model.screen.texts.contains(copy("stops.submit_failed")), "\(model.screen.texts)")
            asked.cardStateAnswer = submission.after
            asked.beforeSubmit = nil
            asked.turnAway["records"] = [Self.challengeUsed]
            let taps = card.taps
            try await press(copy("progress.retry"), in: model)
            isDone(model, submission.intent)
            XCTAssertEqual(asked.submitted.count, 2)
            XCTAssertEqual(card.taps, taps, "no tap")
        }
    }

    func testChallengeUsedIsRefusedWhenTheCardHasAnotherList() async throws {
        let copy = Copy.bundled()
        for submission in submissions() {
            let model = try await submitsWithNoAnswer(submission, written: false)
            asked.cardStateAnswer = cardHas("carol.tw", proofsToday: 2)
            asked.beforeSubmit = nil
            asked.turnAway["records"] = [Self.challengeUsed]
            model.perform(.submitAgain)
            while let work = model.work { await work.value }
            XCTAssertEqual(items(on: model.screen).last?.state, .halted)
            XCTAssertTrue(model.screen.texts.contains(copy("stops.challenge_used", ["code": "challenge_used"])), "\(model.screen.texts)")
            XCTAssertFalse(model.screen.buttons.map(\.label).contains(copy("progress.retry")))
        }
    }

    func testARecordSentAgainAfterItsChallengeRanOutIsLookedForInTheCardsState() async throws {
        let copy = Copy.bundled()
        for written in [true, false] {
            let submission = submissions()[0]
            let model = try await submitsWithNoAnswer(submission, written: false)
            if written { asked.cardStateAnswer = submission.after }
            asked.beforeSubmit = nil
            asked.turnAway["records"] = [BackendFailure(code: "challenge_unknown", requestID: nil, status: 400)]
            model.perform(.submitAgain)
            while let work = model.work { await work.value }
            if written { isDone(model, submission.intent) } else { XCTAssertTrue(model.screen.texts.contains(copy("stops.challenge_expired")), "\(model.screen.texts)") }
        }
    }

    func testASubmissionThatTakesLongerSaysSo() async throws {
        let copy = Copy.bundled()
        let model = makeModel(recordBody: Data("{}".utf8))
        model.submissionLonger = 50_000_000
        try await toConfirmation(model)
        asked.submissionReply = Data("{}".utf8)
        asked.beforeSubmit = { [unowned self] in
            try await self.until("the submission says that it takes longer") {
                self.items(on: model.screen).last?.workingDetail == copy("app_progress.longer")
            }
        }
        pass(1)
        model.perform(.declare)
        while let work = model.work { await work.value }
        isDone(model, .get)
    }

    func testChallengeUsedStaysUnknownWhileTheCardsStateCannotBeRead() async throws {
        let copy = Copy.bundled()
        let submission = submissions()[0]
        let model = try await submitsWithNoAnswer(submission, written: false)
        asked.cardStateAnswer = submission.after
        asked.beforeSubmit = nil
        asked.turnAway = ["records": [Self.challengeUsed, Self.challengeUsed], "card-state": [CountingBackend.busy]]
        try await press(copy("progress.retry"), in: model)
        XCTAssertTrue(model.screen.texts.contains(copy("stops.submit_failed")), "\(model.screen.texts)")
        try await press(copy("progress.retry"), in: model)
        isDone(model, submission.intent)
    }
}
