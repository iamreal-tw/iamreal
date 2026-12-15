import XCTest
@testable import IamrealApp

// The tests of a card that leaves and a panel that is closed.
extension CardProofTests {
    func testTheInterruptedProofNoticeClearsOnDismissalOrStartingAgain() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = InterruptedProof(directory: directory)
        let storage = directory.appendingPathComponent("proof-calculation", isDirectory: true)
        try FileManager.default.createDirectory(at: storage, withIntermediateDirectories: true)
        let marker = storage.appendingPathComponent("proof-in-progress")
        let markerData = Data("proving\n".utf8)
        let title = Copy.bundled("app")("interrupted_proof.title")

        try markerData.write(to: marker)
        let firstLaunch = makeModel(opened: false, interruptedProof: store)
        XCTAssertEqual(firstLaunch.screen.texts.first, title)
        let close = try XCTUnwrap(firstLaunch.screen.warnings.first?.button)
        firstLaunch.perform(close.action)
        XCTAssertFalse(firstLaunch.screen.texts.contains(title))
        XCTAssertFalse(makeModel(opened: false, interruptedProof: store).screen.texts.contains(title))

        try markerData.write(to: marker)
        let secondLaunch = makeModel(opened: false, interruptedProof: store)
        XCTAssertEqual(secondLaunch.screen.texts.first, title)
        try await press(Copy.bundled("app")("home.get"), in: secondLaunch)
        XCTAssertEqual(secondLaunch.screen.step, .card)
        try await press(try XCTUnwrap(secondLaunch.screen.cancel?.label), in: secondLaunch)
        XCTAssertEqual(secondLaunch.screen.step, .home)
        XCTAssertFalse(secondLaunch.screen.texts.contains(title))
    }

    func testAnOrdinaryCalculationFailureRemovesTheMarkerBeforeRestart() async throws {
        try await onTheLastDay()
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = InterruptedProof(directory: directory)
        let marker = directory.appendingPathComponent("proof-calculation/proof-in-progress")
        let model = makeModel(interruptedProof: store, beforeProof: { _ in
            let text = try? String(contentsOf: marker, encoding: .utf8)
            XCTAssertEqual(text, "proving\n")
            throw DeviceCore.Failure(code: IDC_ERR_INTERNAL)
        })
        try await toConfirmation(model)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
        try await press("公開島民證明", in: model)
        XCTAssertEqual(model.screen.texts.first, Copy.bundled()("progress.title"))
        XCTAssertTrue(asked.submitted.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
        XCTAssertFalse(store.consume())
    }

    func testTheMarkerIsGoneAtSuccessfulSubmission() async throws {
        try await onTheLastDay()
        let shared = ProcessInfo.processInfo.environment["IAMREAL_INTERRUPTED_PROOF_TEST"]
        let directory = shared.map { URL(fileURLWithPath: $0, isDirectory: true) }
            ?? FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { if shared == nil { try? FileManager.default.removeItem(at: directory) } }
        let marker = directory.appendingPathComponent("proof-calculation/proof-in-progress")
        let store = InterruptedProof(directory: directory)
        let model = makeModel(interruptedProof: store, beforeProof: { _ in
            XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
        })
        try await toConfirmation(model)
        asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"card_image_version":"0123456789ab","kinds":[{"platform":"threads","kind":"first","username":"bob","account_cards":1}]}"#.utf8)
        asked.requestStarted = { what in
            if what == "records" { XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path)) }
        }
        try await press("公開島民證明", in: model)
        XCTAssertEqual(asked.submitted.count, 1)
        let restarted = makeModel(opened: false, interruptedProof: InterruptedProof(directory: directory))
        XCTAssertFalse(restarted.screen.texts.contains(Copy.bundled("app")("interrupted_proof.title")))
    }

    func testPersistentMarkerErrorsDoNotDelaySecretCleanupOrChangeTheResult() async throws {
        try await onTheLastDay()
        for proofFails in [false, true] {
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: directory) }
            let marker = directory.appendingPathComponent("proof-calculation/proof-in-progress")
            weak var observedModel: CardProofModel?
            weak var nativeSession: DeviceCore.Session?
            var operations: [String] = []
            let store = InterruptedProof(directory: directory, remove: { _ in
                XCTAssertEqual(observedModel?.holdsSignatures, false)
                XCTAssertEqual(observedModel?.holdsPIN, false)
                XCTAssertNil(nativeSession)
                operations.append("delete")
                return false
            }, truncate: { _ in
                operations.append("truncate")
                return false
            })
            let model = makeModel(recordBody: Data("{}".utf8), interruptedProof: store, beforeProof: { session in
                nativeSession = session
                XCTAssertEqual(try? String(contentsOf: marker, encoding: .utf8), "proving\n")
                if proofFails { throw DeviceCore.Failure(code: IDC_ERR_INTERNAL) }
            })
            observedModel = model
            try await toConfirmation(model)
            asked.submissionReply = Data(#"{"seq":1,"record_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"card_image_version":"0123456789ab","kinds":[{"platform":"threads","kind":"first","username":"bob","account_cards":1}]}"#.utf8)
            try await press("公開島民證明", in: model)
            XCTAssertEqual(asked.submitted.count, proofFails ? 0 : 1)
            if proofFails {
                XCTAssertEqual(model.screen.texts.first, Copy.bundled()("progress.title"))
            }
            XCTAssertEqual(operations, ["delete", "truncate"])
            XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
        }
    }

    // These two tests are run in separate app processes by test-proof-interruption.mjs.
    func testHoldProofForProcessTermination() async throws {
        let directory = try proofRendezvous()
        try await onTheLastDay()
        let marker = directory.appendingPathComponent("proof-calculation/proof-in-progress")
        let model = makeModel(interruptedProof: InterruptedProof(directory: directory), beforeProof: { _ in
            let text = try String(contentsOf: marker, encoding: .utf8)
            guard text == "proving\n" else { throw CardProofFlow.Stop.state }
            try Data().write(to: directory.appendingPathComponent("held"), options: .atomic)
            // The host should be terminated while this calculation is still held.
            Thread.sleep(forTimeInterval: 90)
            XCTFail("the test host was not terminated during calculation")
            throw CardProofFlow.Stop.state
        })
        try await toConfirmation(model)
        try await press("公開島民證明", in: model)
    }

    func testNoticeAfterAnInterruptedProcess() async throws {
        let directory = try proofRendezvous()
        let title = Copy.bundled("app")("interrupted_proof.title")
        let model = makeModel(opened: false, interruptedProof: InterruptedProof(directory: directory))
        XCTAssertEqual(model.screen.texts.first, title)
        let close = try XCTUnwrap(model.screen.warnings.first?.button)
        model.perform(close.action)
        XCTAssertFalse(model.screen.texts.contains(title))
    }

    func testNoNoticeAfterACompletedOrConsumedProof() throws {
        let directory = try proofRendezvous()
        let model = makeModel(opened: false, interruptedProof: InterruptedProof(directory: directory))
        XCTAssertFalse(model.screen.texts.contains(Copy.bundled("app")("interrupted_proof.title")))
    }

    private func proofRendezvous() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["IAMREAL_INTERRUPTED_PROOF_TEST"] else {
            throw XCTSkip("run with test-proof-interruption.mjs to terminate the simulator test host")
        }
        return URL(fileURLWithPath: path, isDirectory: true)
    }

    // The card leaves, the panel is closed (#172) -------------------------------------------------

    /// Whether 回報問題 is on `screen`.
    private func offersReport(_ screen: Screen) -> Bool {
        screen.blocks.contains { if case .action(let button) = $0 { return button.label == Copy.bundled()("stops.report") } else { return false } }
    }

    /// The tap, with the PIN in memory: only the tap is made again, and the PIN is not typed again, when no card came, when the
    /// card left before the PIN went to it, and when it left after it had accepted the PIN. A panel the cardholder closed leaves
    /// the screen as before the button, with no reason written and the PIN still there.
    func testTheTapIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        model.pinText = backend.pin
        let before = model.screen.texts
        let left = "卡片在讀取途中離開了手機。請再感應一次，感應時不要移動卡片。"
        // Before anything was read, or once the PIN was handed over.
        for (read, failure, sentence) in [
            (false, CardFailure.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"), (false, .dropped(.notSent), left), (true, .dropped(.notSent), left),
            (true, .dropped(.accepted), "卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"),
        ] {
            if read { card.nextSignsFail = [failure] } else { card.nextTapsFail = [failure] }
            try await press(try XCTUnwrap(model.screen.buttons.last?.label), in: model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertEqual(stopped(on: model.screen), ["卡片簽署", "停在這裡", sentence], "\(failure)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertFalse(offersReport(model.screen), "\(failure)")
            XCTAssertTrue(model.holdsPIN, "the PIN is kept for the tap to be made again")
        }
        card.nextTapsFail = [.cancelled]
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.texts, before, "no reason for a panel that was closed")
        XCTAssertTrue(model.holdsPIN)
        try await pressSign(model)
        XCTAssertEqual(model.screen.step, .confirm, "the same tap again, with the PIN that was in memory")
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertEqual(model.pinText, "")
    }

    /// The panel closed: no reason, the screen as before the button, the PIN kept. What goes to the
    /// card is what the field holds: deleted there, the PIN goes to no card.
    func testThePanelClosedLeavesThePINToBeCorrected() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        model.pinText = backend.pin
        for _ in 1...2 {
            card.nextTapsFail = [.cancelled]
            try await pressSign(model)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
            XCTAssertFalse(model.screen.blocks.contains { if case .message = $0 { return true } else { return false } }, "no reason")
        }
        XCTAssertEqual(model.pinText, backend.pin, "in its field")
        let taps = card.taps
        model.pinText = ""
        XCTAssertFalse(model.holdsPIN, "deleted in the field, it is nowhere")
        try await pressSign(model)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("app_pin.need_pin")), "\(model.screen.texts)")
        XCTAssertEqual(card.taps, taps, "no panel")
        XCTAssertEqual(card.pinsReceived, 0)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The app's timers stand still while the phone sleeps: in front again before the five minutes are over, the app waits for
    /// what is left of them, and not for what was left when the phone went to sleep.
    func testTheFiveMinutesGoOnWhenTheAppIsInFrontAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        // The app has begun to wait for the five minutes, when the phone goes to sleep.
        try await Task.sleep(nanoseconds: 200_000_000)
        // `press` took a second itself, after the card signed at the most.
        pass(4 * 60 + 58)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .confirm, "a moment is left")
        pass(2)
        try await until("the signatures are dropped when it is over, with nothing pressed") { !model.holdsSignatures }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
    }

    /// The server turned the challenge away as too many, before the tap: the PIN is kept, also one the card has accepted, no card is
    /// asked for, and the same button is pressed again.
    func testTooManyBeforeTheTapKeepsThePIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        model.pinText = backend.pin
        func tapTurnedAway(_ action: Action) async {
            // The challenge there is, is too old by now: the tap asks for its own.
            pass(CardProofFlow.heldChallengeSeconds)
            let taps = card.taps
            asked.turnAway["challenges"] = [CountingBackend.rateLimited]
            model.perform(action)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("stops.too_many")), "\(model.screen.texts)")
            XCTAssertTrue(model.screen.texts.contains { $0.contains("0123456789abcdef") }, "the request's number: \(model.screen.texts)")
            XCTAssertFalse(model.screen.texts.contains("停在這裡"), "no list")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
            XCTAssertTrue(model.holdsPIN)
            XCTAssertEqual(card.taps, taps, "no panel")
        }
        await tapTurnedAway(.toRead)
        card.nextSignsFail = [.dropped(.accepted)]
        try await press("再試一次", in: model)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        await tapTurnedAway(.readCard)
        try await press("再試一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The card signed, and the server turned its state away as too many: 上一步 gives up what it signed, and is another card
    /// proof from the PIN, the account typed kept.
    func testTheCardsStateTurnedAwayCanBeGivenUpForThePINAgain() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model, typing: "carol.tw")
        model.pinText = backend.pin
        asked.turnAway["card-state"] = [CountingBackend.busy]
        model.perform(.toRead)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再試一次"])
        XCTAssertTrue(model.holdsSignatures)
        try await press("上一步", in: model)
        // From the card again: what it signed is gone, and so is what was read of it.
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(asked.startRequests, 1, "not a start of the home screen")
        try await readsFirst(model, .get)
        XCTAssertEqual(typed(in: model), "carol.tw")
        try await press("下一步", in: model)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(asked.submitted, [])
    }

    /// Whatever comes into the field while the tap for another list is under way is no PIN: the one the card accepted goes to it.
    func testWhatIsTypedWhileTheCardSignsIsNoPIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.pinText, "")
        card.whileWaiting = { [unowned model] in await MainActor.run { model.pinText = "654321" } }
        card.nextTapsFail = [.noTap]
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.pinText, "")
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm, "\(model.screen.texts)")
        XCTAssertEqual(card.pinsReceived, 2)
    }

    /// The card left while the PIN was going to it, and has never accepted this PIN, or it answered what the app does not know:
    /// whether it counted a try is not known. The PIN is not sent again by itself: it is dropped, the PIN's screen says so, and
    /// it is typed again.
    func testAPINThatMayHaveReachedTheCardIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        values["apdu"] = "`X`"
        for (failure, sentence) in [
            (CardFailure.dropped(.sent), "感應在送出 PIN 碼的時候中斷了，不確定卡片有沒有收到。為了不在你不知道的時候多用掉一次 PIN 碼的錯誤次數，app 不會自動重送。請再輸入一次 PIN 碼，再感應一次。"),
            (.failed(code: "apdu"), Copy.bundled()("stops.card_error", ["code": "apdu"])),
        ] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model)
            card.nextSignsFail = [failure]
            try await signs(model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.screen.texts.contains(sentence), "\(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
            XCTAssertFalse(model.holdsPIN, "the PIN is dropped")
            // Without a PIN typed again, no tap.
            try await pressSign(model)
            XCTAssertTrue(model.screen.texts.contains("請輸入 PIN 碼。"))
            XCTAssertEqual(card.taps, 2)
            try await signs(model)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertEqual(card.pinsReceived, 1)
        }
    }

    /// The tap for another list than the card signed: the card has accepted the PIN before, so wherever this tap loses
    /// the card, also while the PIN goes to it, only this tap is made again with the PIN in memory. A panel the cardholder
    /// closed says that nothing was made public. 取消 drops the PIN and the signatures.
    func testTheTapForAnotherListIsMadeAgainWithThePINInMemory() async throws {
        try await onTheLastDay()
        let left = "卡片在感應途中離開了手機。請再感應一次。"
        let model = makeModel()
        for end in ["signed", "given up"] {
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            XCTAssertEqual(model.screen.step, .accounts)
            let signatures = card.signatures
            var button = "更新島民證明"
            for (failure, sentence) in [(CardFailure.dropped(.notSent), left), (.dropped(.sent), left), (.dropped(.accepted), left), (.cancelled, "已取消感應，沒有公開任何東西。"), (.noTap, "沒有感應到卡片。請再感應一次，把卡片平貼在手機背面的上方。"), (.firstGeneration, Copy.bundled()("app_stops.first_generation"))] {
                card.nextTapsFail = [failure]
                try await press(button, in: model)
                XCTAssertEqual(model.screen.step, .pin)
                XCTAssertTrue(model.screen.texts.contains(sentence), "\(failure): \(model.screen.texts)")
                XCTAssertEqual(model.screen.buttons.map(\.label), ["再感應一次"])
                XCTAssertEqual(offersReport(model.screen), failure == .firstGeneration, "\(failure): 回報問題 (card-proof.md, step 5, app)")
                XCTAssertEqual(model.screen.cancel?.label, "取消")
                XCTAssertTrue(model.holdsPIN, "the PIN is kept: \(failure)")
                XCTAssertEqual(card.signatures, signatures, "the card did not sign")
                button = "再感應一次"
            }
            if end == "signed" {
                try await press("再感應一次", in: model)
                XCTAssertEqual(model.screen.step, .confirm)
                XCTAssertEqual(card.signatures, signatures + 1)
            }
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertFalse(model.holdsSignatures)
        }
        XCTAssertEqual(asked.submitted, [])
    }

    /// The tap for another list with a PIN typed again, after 上一步 of the confirmation: until the card signed it is the
    /// field's. The panel closed: in its field, to be corrected, and no reason. Anything else shuts the field, with 再感應一次 and
    /// 上一步, also when the card has accepted it; 上一步 is the accounts, and the PIN is gone (card-proof.md, 確認和進行中).
    func testAPINTypedAgainForAnotherListCanBeCorrected() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        let (signatures, pins) = (card.signatures, card.pinsReceived)
        /// The accounts, with another account than the one signed, and on to the PIN.
        func chooseAnother() async throws {
            model.type("carol.tw", on: "threads")
            try await press("下一步", in: model)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertEqual(model.pinText, "", "typed again")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
        }
        func hasReason() -> Bool { model.screen.blocks.contains { if case .message = $0 { return true } else { return false } } }
        try await press("上一步", in: model)
        try await chooseAnother()

        // The panel closed: the field is as it was, with the time it had, and what it holds then is what goes to the card.
        model.pinText = "000000"
        card.nextTapsFail = [.cancelled]
        try await press("感應卡片，開始簽署", in: model)
        XCTAssertEqual(model.pinText, "000000")
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(hasReason(), "\(model.screen.texts)")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
        XCTAssertEqual(model.screen.cancel?.action, .restart)
        model.pinText = backend.pin

        // Another card, and then the panel closed: shut, and shut it stays.
        card.nextTapsFail = [.otherCard]
        try await press("感應卡片，開始簽署", in: model)
        let otherCard = Copy.bundled()("app_stops.other_card_declare")
        XCTAssertTrue(model.screen.texts.contains(otherCard), "\(model.screen.texts)")
        for again in [false, true] {
            if again {
                card.nextTapsFail = [.cancelled]
                try await press("再感應一次", in: model)
                XCTAssertFalse(model.screen.texts.contains("已取消感應，沒有公開任何東西。"), "the panel closed is no reason to write")
                XCTAssertFalse(model.screen.texts.contains(otherCard), "the previous stop is cleared as well")
            }
            XCTAssertFalse(model.screen.takesPIN)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertEqual(model.screen.cancel?.action, .restart)
        }
        XCTAssertEqual(card.pinsReceived, pins, "no card was handed it")

        // 上一步: the accounts, the PIN gone.
        try await press("上一步", in: model)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertTrue(model.holdsSignatures)
        try await chooseAnother()

        // Corrected after the panel closed, as the card shows: it takes no other. It accepts it and leaves: the same two buttons,
        // and the same PIN.
        model.pinText = "000000"
        card.nextTapsFail = [.cancelled]
        try await press("感應卡片，開始簽署", in: model)
        model.pinText = backend.pin
        card.nextTapsFail = [.dropped(.accepted)]
        try await press("感應卡片，開始簽署", in: model)
        XCTAssertFalse(model.screen.takesPIN)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
        XCTAssertEqual(model.screen.cancel?.action, .restart)
        XCTAssertTrue(model.holdsPIN)
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(card.signatures, signatures + 1)
        XCTAssertEqual(asked.submitted, [])
    }

    func testAnUnknownAnswerAtAnotherTapEndsTheCardProof() async throws {
        try await onTheLastDay()
        values["apdu"] = "`X`"
        let model = makeModel()
        try await toConfirmation(model)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        card.nextSignsFail = [.failed(code: "apdu")]
        try await signs(model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertFalse(model.screen.takesPIN)
        XCTAssertEqual(model.screen.buttons.map(\.action), [.pinAgain])
        XCTAssertEqual(asked.submitted, [])
    }

    /// A PIN typed again that the card may have counted: typed once more, the field open and empty.
    func testAPINTypedAgainTheCardMayHaveCountedIsTypedOnceMore() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        card.nextTapsFail = [.dropped(.sent)]
        try await press("感應卡片，開始簽署", in: model)
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("app_stops.pin_maybe_received")), "\(model.screen.texts)")
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"])
    }

    /// What ends the card proof before the PIN goes to a card: said under 讀取卡片, the PIN gone. 重新輸入 PIN 碼 is another card
    /// proof for the same thing: the server is asked again, the PIN's field is empty, and the account typed is kept.
    /// What keeps it from beginning is said on the same screen, with the same button.
    func testThePINAgainKeepsTheAccountTyped() async throws {
        try await onTheLastDay()
        values["network"] = "`X`"
        let say = Copy.bundled()
        for (failure, sentence) in [(CardFailure.firstGeneration, say("app_stops.first_generation")), (.channel, "卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"), (.locked, say("stops.card_locked"))] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model, typing: "carol.tw")
            switch failure {
            case .firstGeneration: card.nextTapsFail = [failure]
            case .channel: card.nextSignsFail = [failure]
            // Locked before: it did not refuse this PIN.
            default: card.triesLeft = 0
            }
            try await signs(model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertEqual(stopped(on: model.screen), ["卡片簽署", "停在這裡", sentence], "\(failure)")
            XCTAssertEqual(model.screen.buttons.map(\.label), ["重新輸入 PIN 碼"], "\(failure)")
            XCTAssertFalse(model.holdsPIN, "\(failure)")
            XCTAssertEqual(model.pinText, "")
            XCTAssertEqual(card.signatures, 0)

            asked.configFails = true
            try await press("重新輸入 PIN 碼", in: model)
            XCTAssertEqual(model.screen.step, .read)
            XCTAssertTrue(model.screen.texts.contains("伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 network）"), "\(model.screen.texts)")
            XCTAssertEqual(model.screen.buttons, [Button(label: "重新輸入 PIN 碼", action: .pinAgain)])
            asked.configFails = false
            let challenges = asked.asked["challenges", default: 0]
            try await press("重新輸入 PIN 碼", in: model)
            // From the card, which may be another one now; the account typed is kept.
            XCTAssertEqual(model.screen.step, .card)
            XCTAssertEqual(model.screen.place, Route.Place(step: 1, of: 6))
            XCTAssertEqual(model.pinText, "")
            try await until("a challenge of its own") { asked.asked["challenges", default: 0] > challenges }
            XCTAssertEqual(asked.asked["challenges", default: 0], challenges + 1, "a challenge of its own")
            XCTAssertEqual(asked.startRequests, 1, "the mark is the home screen's")
            try await readsFirst(model, .get)
            XCTAssertEqual(typed(in: model), "carol.tw")
            try await press("下一步", in: model)
            card.triesLeft = 3
            try await signs(model)
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertEqual(printed(on: model.screen)?.account, "@carol.tw")
            // Not after it: 取消 and a card proof begun again have an empty field.
            try await press("取消", in: model)
            try await start(.get, in: model)
            try await readsFirst(model, .get)
            XCTAssertEqual(typed(in: model), "")
        }
    }

    /// The PIN's step after the accounts as the card has them is no step before theirs, where they were one step more.
    func testThePINAfterTheAccountsIsNotAStepBefore() async throws {
        try await onTheLastDay()
        let model = makeModel()
        // 停用島民證明 for a card that has no account: the accounts are the second of five, and the step of the tap for another list is that one too.
        try await tapCard(model, for: .withdraw)
        XCTAssertEqual(model.screen.step, .accounts)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
        model.type("bob", on: "threads")
        card.nextTapsFail = [.noTap]
        try await press("下一步", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertEqual(model.screen.place, Route.Place(step: 2, of: 5))
    }

    /// A PIN the card refuses ends the card proof at once (card-proof.md, PIN 碼不正確之後): the home screen says what the card
    /// said is left and whose card it is, the name masked, the PIN is gone, and nothing was asked of the server. Wrong at the tap for another list too.
    func testAPINTheCardRefusesEndsTheCardProof() async throws {
        try await onTheLastDay()
        let refused = "PIN 碼不正確，這次沒有完成，也沒有公開任何東西。"
        let whose = "這張卡片是 測○○戶 的。"
        let again = "請先確認 PIN 碼，再重新開始。"
        for (tries, lines, reason) in [
            (3, [refused, whose, "卡片回報還剩 2 次輸入機會；累計輸入錯誤三次，卡片會被鎖住。", again], "pin_incorrect"),
            (2, [refused, whose, "卡片回報只剩 1 次輸入機會：再輸入錯誤一次，卡片就會被鎖住。", again], "pin_incorrect"),
            (nil, [refused, whose, "累計輸入錯誤三次，卡片會被鎖住。", again], "pin_incorrect"),
            (1, ["PIN 碼不正確，已經累計輸入錯誤三次，卡片被鎖住了。這次沒有完成，也沒有公開任何東西。", whose, "請到內政部憑證管理中心的網站解鎖。"], "card_locked"),
        ] as [(Int?, [String], String)] {
            let model = makeModel()
            try await toPIN(model)
            card.triesLeft = tries
            let pins = card.pinsReceived
            try await signs(model, typing: "000000")
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertEqual(model.screen.warnings, [Notice(text: lines.joined(separator: "\n"), button: nil, stop: true)])
            XCTAssertFalse(model.holdsPIN)
            XCTAssertEqual(card.pinsReceived, pins + 1, "sent once")
            XCTAssertEqual(card.signatures, 0)
            XCTAssertEqual(asked.asked["card-state", default: 0], 0)
            XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], reason)
            // The next card proof starts, and the note is gone.
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .card)
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.warnings, [])
        }
        card.triesLeft = 3
        let model = makeModel()
        try await toConfirmation(model)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        try await signs(model, typing: "000000")
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(model.screen.texts.contains { $0.hasPrefix("\(refused)\n\(whose)\n") })
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
    }

    /// No secure channel with the card at the tap for another list: the PIN and the signatures are dropped, and
    /// the only way on is back to the start.
    func testNoChannelAtTheTapForAnotherListEndsTheCardProof() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        card.nextSignsFail = [.channel]
        try await press("更新島民證明", in: model)
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains("卡片和這支手機建立不起加密的連線，PIN 碼沒有送出。請改用電腦和讀卡機。"))
        XCTAssertEqual(model.screen.buttons.map(\.label), ["回到開頭"])
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(card.signatures, 2, "those of the first tap")
        try await press("回到開頭", in: model)
        XCTAssertEqual(model.screen.step, .home)
    }
}
