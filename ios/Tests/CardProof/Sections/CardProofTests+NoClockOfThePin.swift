import XCTest
@testable import IamrealApp

// The tests of how long the PIN and the signatures are kept.
extension CardProofTests {
    // The PIN has no clock (#947); the signatures have five minutes (#949) ---------------------------------------------------

    static let notConfirmed = Notice(text: "超過 5 分鐘沒有按下確認，這次已經結束，沒有公開任何東西。請重新開始。", button: nil, stop: true)
    static var expiredBeforeConfirmation: Notice {
        Notice(text: Copy.bundled()("app_before.before_confirm_idle"), button: nil, stop: true)
    }

    /// What happens clears the PIN, no clock does: long in its field and on 感應卡片, and the phone's clock set meanwhile, it goes
    /// to the card all the same.
    func testThePINHasNoClock() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        model.pinText = backend.pin
        for _ in 0..<2 {
            model.seen(.covered)
            pass(10 * 60)
            model.seen(.front)
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.holdsPIN)
        }
        now = now.addingTimeInterval(-3600)
        try await pressSign(model)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertEqual(card.pinsReceived, 1)
    }

    func testThePINFieldIsClearedAfterTheFirstTwoSignatures() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model, typing: "alice")
        let typed = backend.pin
        var sawVERIFY = false
        card.onceAccepted = {
            await MainActor.run {
                sawVERIFY = true
                XCTAssertEqual(model.pinText, typed, "the card has not yet answered VERIFY")
            }
        }
        var askedForState = false
        asked.beforeCardState = { [unowned model] in
            askedForState = true
            XCTAssertTrue(model.pinText.isEmpty, "the PIN field must be empty before asking for the card's state")
        }

        try await signs(model)
        XCTAssertTrue(sawVERIFY)
        XCTAssertTrue(askedForState)
        XCTAssertEqual(model.screen.step, .confirm)
    }

    /// The PIN kept on the accounts for another tap goes with the card's signatures, five minutes after the card signed, and the
    /// home screen says why until the next card proof starts. The phone's clock set back gives them no more time: the other
    /// clock runs on.
    func testThePINKeptGoesWithTheSignatures() async throws {
        try await onTheLastDay()
        for setBack in [false, true] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            XCTAssertEqual(model.screen.step, .accounts)
            if setBack { now = now.addingTimeInterval(-3600) }
            model.seen(.covered)
            pass(4 * 60 + 50)
            model.cameBack()
            XCTAssertEqual(model.screen.step, .accounts)
            XCTAssertTrue(model.holdsPIN)
            pass(11)
            model.cameBack()
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertFalse(model.holdsSignatures)
            XCTAssertEqual(model.screen.warnings, [Self.expiredBeforeConfirmation])
            checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
            XCTAssertEqual(asked.submitted, [])
            // Starting again: the note is gone.
            try await press("取得我的島民證明", in: model)
            XCTAssertEqual(model.screen.step, .card)
            try await press("取消", in: model)
            XCTAssertEqual(model.screen.warnings, [])
            if setBack { now = now.addingTimeInterval(3600) }
        }
    }

    /// Five minutes at the confirmation from when the card signed: whatever is pressed then, the signatures are dropped,
    /// nothing is sent, and the home screen says so.
    func testAfterFiveMinutesAtTheConfirmationNothingIsSent() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(5 * 60)
        model.perform(try XCTUnwrap(model.screen.buttons.last).action)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(asked.submitted, [])
        XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], "idle")
    }

    /// The signatures' five minutes are from the first tap: going back and signing another list gives no more time.
    func testAnotherTapGivesTheConfirmationNoMoreTime() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
        pass(60)
        model.cameBack()
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
    }

    /// Confirmed in time, at 4:58: the five minutes are over while the proof is made and the record sent, and nothing is
    /// dropped. A record that could not be sent is still there to send again, however much later.
    func testNothingIsTimedOutOnceTheConfirmationWasPressed() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60 + 55)
        asked.beforeSubmit = { [unowned self] in await MainActor.run { self.pass(60) } }
        asked.submitFails = true
        model.perform(.declare)
        try await until("the proof under way") { model.screen.texts.contains("進行中") }
        // Its time comes up in the middle of the proof, as the app comes back to the front.
        pass(10)
        model.cameBack()
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted.count, 1, "the record was sent")
        for _ in 0..<2 {
            XCTAssertEqual(model.screen.step, .confirm)
            XCTAssertTrue(model.screen.buttons.map(\.label).contains("再試一次"))
            XCTAssertEqual(model.screen.warnings, [])
            pass(6 * 60)
            model.cameBack()
        }
        XCTAssertEqual(card.taps, 2)
    }

    /// Wherever the signatures are when their time is over, they are gone, with nothing pressed and the app left in front (issue
    /// #947), and the PIN kept with them: the tap under way is broken off, and the home screen says why. A panel that waits for
    /// a card closes half a minute before.
    func testTheSignaturesAreGoneAfterTheirTimeWhateverIsGoingOn() async throws {
        try await onTheLastDay()
        for place in ["the checks that follow the tap", "the accounts", "the panel of another tap", "the confirmation"] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            if place == "the confirmation" {
                try await toConfirmation(model)
                pass(5 * 60)
            } else if place == "the checks that follow the tap" {
                // The first island proof's card is checked before the PIN; another account's after the tap.
                try await toPIN(model, for: .switchAccount)
                model.pinText = backend.pin
                // The list of revoked cards is on its way, for longer than that.
                asked.hold = { [unowned self] what in
                    guard what == "crl" else { return }
                    XCTAssertTrue(model.holdsSignatures)
                    self.pass(5 * 60)
                    try? await Task.sleep(nanoseconds: 60_000_000_000)
                }
                model.perform(.toRead)
            } else {
                asked.cardStateAnswer = cardHas("alice")
                try await tapCard(model)
                XCTAssertEqual(model.screen.step, .accounts, place)
                XCTAssertTrue(model.holdsPIN, place)
                if place == "the accounts" {
                    pass(5 * 60)
                } else {
                    card.whileWaiting = { [unowned self] in
                        await MainActor.run { self.pass(4 * 60 + 30) }
                        // Broken off, or the test waits for it in vain.
                        try? await Task.sleep(nanoseconds: 60_000_000_000)
                    }
                    model.perform(.refresh)
                }
            }
            try await until("\(place): the card proof is over") { model.screen.step == .home }
            XCTAssertFalse(model.holdsPIN, place)
            XCTAssertFalse(model.holdsSignatures, place)
            XCTAssertNil(model.work, "\(place): nothing is under way")
            XCTAssertEqual(model.screen.warnings, [place == "the confirmation" ? Self.notConfirmed : Self.expiredBeforeConfirmation], place)
            XCTAssertEqual(card.pinsReceived, 1, place)
            XCTAssertEqual(asked.submitted, [], place)
            XCTAssertEqual(countsSent.last { $0["event"] == "stop" }?["reason"], "idle", place)
            if place == "the checks that follow the tap" { XCTAssertEqual(asked.asked["card-state", default: 0], 0, "nothing that names the card was sent") }
            asked.hold = nil
            asked.cardStateAnswer = nil
            // Another card proof can begin, and what was broken off does not touch it.
            try await toPIN(model)
            XCTAssertEqual(model.screen.step, .pin, place)
            XCTAssertEqual(model.pinText, "", place)
        }
    }

    /// Covered by the system's reading panel, or by its notifications, the PIN stays. With the app left or the phone locked it is
    /// gone at once, wherever it is (issue #947): a tap that did not give it to a card ends, and the same card proof goes on
    /// with the PIN typed again; what the card signed stays.
    func testThePINIsGoneWhenTheAppIsLeft() async throws {
        try await onTheLastDay()
        let places = [
            "the PIN's screen", "kept for the tap again", "the challenge asked for", "the panel", "a card just read",
            "the PIN handed over", "the PIN accepted", "the PIN handed over for another list", "the PIN accepted for another list",
            "the checks that follow the tap", "the card's state asked for", "too many people to the card's state", "the accounts", "the panel of another tap",
        ]
        for place in places {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            // The first island proof's card is checked before the PIN; another account's after the tap. @alice is what the card has.
            let switches = place == "the checks that follow the tap"
            if switches { try await toPIN(model, for: .switchAccount, typing: "alice") } else { try await toPIN(model) }
            model.pinText = backend.pin
            var left = false
            let leave: @MainActor () -> Void = {
                model.seen(.covered)
                XCTAssertTrue(model.holdsPIN, "\(place): covered, the PIN is still there")
                model.seen(.gone)
                XCTAssertFalse(model.holdsPIN, "\(place): left, it is gone at once")
                left = true
            }
            // The panel waits on when the app does not close it.
            let untilClosed: () async -> Void = {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                XCTAssertTrue(Task.isCancelled, "\(place): left, the panel closes")
            }
            var signed = true
            // How many times a PIN went to the card by then.
            var sent = 1
            switch place {
            case "the PIN's screen":
                leave()
                signed = false
            case "kept for the tap again":
                card.nextTapsFail = [.noTap]
                try await pressSign(model)
                XCTAssertFalse(model.screen.takesPIN)
                leave()
                signed = false
            case "the challenge asked for":
                pass(CardProofFlow.heldChallengeSeconds)
                asked.hold = { what in if what == "challenges", !left { leave() } }
                try await pressSign(model)
                signed = false
            case "the panel":
                card.whileWaiting = {
                    await leave()
                    await untilClosed()
                }
                try await pressSign(model)
                signed = false
            case "a card just read":
                card.onceRead = { await leave() }
                try await pressSign(model)
                signed = false
            case "the PIN handed over":
                card.onceHanded = { await leave() }
                try await pressSign(model)
                signed = false
            case "the PIN accepted":
                card.onceAccepted = { await leave() }
                try await pressSign(model)
                signed = false
            case "the PIN handed over for another list", "the PIN accepted for another list":
                try await pressSign(model)
                if place == "the PIN handed over for another list" {
                    card.onceHanded = { await leave() }
                } else {
                    card.onceAccepted = { await leave() }
                    sent = 2
                }
                try await press("更新島民證明", in: model)
            case "the checks that follow the tap":
                asked.hold = { what in if what == "crl", !left { leave() } }
                try await pressSign(model)
            case "the card's state asked for":
                asked.hold = { what in if what == "card-state", !left { leave() } }
                try await pressSign(model)
            case "too many people to the card's state":
                asked.turnAway["card-state"] = [CountingBackend.busy]
                model.perform(.toRead)
                while let work = model.work { await work.value }
                leave()
                try await press("再試一次", in: model)
            default:
                try await pressSign(model)
                if place == "the accounts" {
                    leave()
                } else {
                    card.whileWaiting = {
                        await leave()
                        await untilClosed()
                    }
                    try await press("更新島民證明", in: model)
                    XCTAssertEqual(model.screen.step, .pin, place)
                }
            }
            XCTAssertTrue(left, place)
            asked.hold = nil
            model.seen(.front)
            XCTAssertEqual(model.holdsSignatures, signed, place)
            if !signed, place != "the PIN accepted" { sent = 0 }
            XCTAssertEqual(card.pinsReceived, sent, "\(place): no card got it after the app was left")
            XCTAssertEqual(card.signatures, signed ? 2 : 0, "\(place): the card signs no more")
            if model.screen.step == .accounts {
                if switches { model.type("carol.tw", on: "threads") }
                try await press(switches ? "下一步" : "更新島民證明", in: model)
            }
            XCTAssertEqual(model.screen.step, .pin, place)
            // Typed again, and nothing is said of the one before.
            XCTAssertTrue(model.screen.takesPIN, place)
            XCTAssertEqual(model.pinText, "", place)
            XCTAssertFalse(model.screen.texts.contains { $0.contains("PIN 碼還在") }, place)
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"], place)
            try await signs(model)
            XCTAssertEqual(model.screen.step, signed ? .confirm : .accounts, place)
            XCTAssertEqual(card.pinsReceived, sent + 1, place)
            XCTAssertEqual(asked.submitted, [], place)
        }
    }

    /// The button pressed and the app left before anything came of the press: the same as a tap given up.
    func testThePINIsGoneWhenTheAppIsLeftAsTheButtonIsPressed() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        func pressedAndLeft(_ action: Action) async {
            model.perform(action)
            XCTAssertNotNil(model.work)
            model.seen(.gone)
            XCTAssertFalse(model.holdsPIN)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .pin)
            XCTAssertTrue(model.screen.takesPIN)
            XCTAssertEqual(model.screen.buttons.last?.label, "感應卡片，開始簽署")
            XCTAssertFalse(model.screen.texts.contains("請輸入 PIN 碼。"))
        }
        try await toPIN(model)
        model.pinText = backend.pin
        await pressedAndLeft(.toRead)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .accounts)
        await pressedAndLeft(.refresh)
        XCTAssertEqual(card.pinsReceived, 1)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)
    }

    /// Only the background is leaving: the system's NFC panel, its notifications and its dialogs make the app inactive.
    func testWhatCountsAsLeavingTheApp() {
        XCTAssertEqual(CardProofModel.Seen(.active), .front)
        XCTAssertEqual(CardProofModel.Seen(.inactive), .covered)
        XCTAssertEqual(CardProofModel.Seen(.background), .gone)
    }

    /// At the confirmation no PIN is on the phone: the app left and back within the five minutes, it is sent as it was signed.
    func testTheSignaturesStayWhenTheAppIsLeft() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        XCTAssertFalse(model.holdsPIN)
        model.seen(.gone)
        pass(4 * 60)
        model.seen(.front)
        XCTAssertEqual(model.screen.step, .confirm)
        XCTAssertTrue(model.holdsSignatures)
        pass(60)
        model.seen(.front)
        XCTAssertEqual(model.screen.warnings, [Self.notConfirmed])
        XCTAssertFalse(model.holdsSignatures)
    }

    /// In their last half minute no other tap begins that would have to be broken off, with the PIN kept or one just typed; a
    /// card that came before signs to the end.
    func testNoOtherTapBeginsInTheSignaturesLastHalfMinute() async throws {
        try await onTheLastDay()
        // `press` takes a second itself.
        for (after, goes) in [(4 * 60 + 28.0, true), (4 * 60 + 29.0, false)] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            asked.cardStateAnswer = cardHas("alice")
            try await tapCard(model)
            pass(after)
            // The card is there when the last half minute begins, and takes most of it.
            card.onceRead = { [unowned self] in await MainActor.run { self.pass(29) } }
            try await press("更新島民證明", in: model)
            XCTAssertEqual(model.screen.step, goes ? .confirm : .home, "\(after)")
            XCTAssertEqual(card.taps, goes ? 3 : 2, "\(after)")
            XCTAssertEqual(card.pinsReceived, goes ? 2 : 1, "\(after)")
            if !goes { XCTAssertEqual(model.screen.warnings, [Self.expiredBeforeConfirmation]) }
        }
        asked.cardStateAnswer = nil
        card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
        let model = makeModel()
        try await toConfirmation(model)
        pass(4 * 60 + 20)
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        model.pinText = backend.pin
        pass(10)
        try await pressSign(model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(card.taps, 2)
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
    }

    /// The tap for another list begun in time, and the signatures' five minutes over while the card is read: the card gets no PIN.
    func testAnotherTapThatTookTooLongSendsNoPIN() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        let pins = card.pinsReceived
        pass(4 * 60 + 20)
        card.onceRead = { [unowned self] in await MainActor.run { self.pass(41) } }
        try await press("更新島民證明", in: model)
        XCTAssertEqual(card.pinsReceived, pins, "the PIN went to the card again")
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Self.expiredBeforeConfirmation])
    }

    /// The card and its credentials are ready in time, but channel setup takes the tap past the deadline.
    func testAnotherTapCrossesTheDeadlineAfterTheCertificatesWereChecked() async throws {
        try await onTheLastDay()
        let model = makeModel()
        asked.cardStateAnswer = cardHas("alice")
        try await tapCard(model)
        pass(4 * 60 + 20)
        card.onceRead = { [unowned self] in await MainActor.run { self.pass(34) } }
        var reachedChannel = false
        card.onceHanded = { [unowned self] in
            await MainActor.run {
                reachedChannel = true
                self.pass(6)
            }
        }
        try await press("更新島民證明", in: model)
        XCTAssertTrue(reachedChannel)
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertFalse(model.holdsPIN)
        XCTAssertFalse(model.holdsSignatures)
        XCTAssertEqual(model.screen.warnings, [Self.expiredBeforeConfirmation])
    }

    /// The card proof given up while a tap is being prepared, the server still to send the challenge: the PIN is gone at once,
    /// and no panel opens when the answer comes.
    func testACardProofLeftWhileATapIsPreparedOpensNoPanel() async throws {
        try await onTheLastDay()
        let flow = try CardProofFlow(flowDependencies(), config: try await asked.config(start: false))
        let pin = PIN(backend.pin)
        var answer: CheckedContinuation<Void, Never>?
        asked.hold = { what in if what == "challenges" { await withCheckedContinuation { answer = $0 } } }
        let tap = Task { try await flow.signBoth(pin: pin, entries: ["threads": "bob"]) { _ in } }
        try await until("the challenge asked for") { answer != nil }
        XCTAssertTrue(flow.holdsPIN)
        flow.cancel()
        XCTAssertTrue(pin.isEmpty, "overwritten at once, not when the answer comes")
        answer?.resume()
        do {
            _ = try await tap.value
            XCTFail("a flow given up signed")
        } catch {}
        XCTAssertEqual(card.taps, 0, "no panel")
        XCTAssertEqual(card.pinsReceived, 0)
    }

    /// The same once the panel is up: the card comes after the card proof was given up, and is asked for nothing.
    func testACardProofLeftWhileThePanelWaitsSendsNoPIN() async throws {
        try await onTheLastDay()
        for read in [false, true] {
            card = FakeCard(certificates: backend.certificates, privateKey: backend.privateKey, pin: backend.pin)
            let model = makeModel()
            try await toPIN(model)
            let leave: () async -> Void = { [unowned model] in await MainActor.run { model.perform(.restart) } }
            if read { card.onceRead = leave } else { card.whileWaiting = leave }
            model.pinText = backend.pin
            model.perform(.toRead)
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .home)
            XCTAssertEqual(card.pinsReceived, 0)
            XCTAssertEqual(card.signatures, 0)
            XCTAssertFalse(model.holdsPIN)
            XCTAssertEqual(asked.asked["card-state", default: 0], 0)
        }
    }

    /// A second press of the button before, landing on the confirmation as it comes up, is not its own: nothing is made public
    /// by it. Once the confirmation has been there a moment, its button works.
    func testAPressThatLandsOnTheConfirmationAsItComesUpDoesNothing() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toConfirmation(model)
        asked.submitFails = true
        for after in [0, 0.59] {
            let shown = elapsed
            elapsed += after
            model.perform(.declare)
            while let work = model.work { await work.value }
            elapsed = shown
            XCTAssertEqual(asked.submitted, [], "\(after) s after the confirmation came up")
            XCTAssertTrue(model.screen.texts.contains("確認公開"), "\(after): still the confirmation")
        }
        // The system's panel was still over the screen, or the app behind another: it has only now come to be seen.
        elapsed += 0.6
        model.cameBack()
        model.perform(.declare)
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted, [], "as the app is in front again")
        elapsed += 0.6
        model.perform(.declare)
        while let work = model.work { await work.value }
        XCTAssertEqual(asked.submitted.count, 1)
    }

    /// The card accepted the PIN and then left; in the tap made again it leaves while the PIN goes to it. The
    /// PIN is the card's: it is not dropped, and the tap is made again (#133). So after 上一步 and on again, the field as it was.
    func testAPINTheCardAcceptedIsSentAgainWhereverTheNextTapLosesTheCard() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        card.nextSignsFail = [.dropped(.accepted), .dropped(.sent), .dropped(.sent)]
        try await signs(model)
        for again in ["再感應一次", "感應卡片，開始簽署"] {
            if again != "再感應一次" {
                try await press("上一步", in: model)
                XCTAssertEqual(model.pinText, backend.pin)
            }
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", again])
            try await press(again, in: model)
            XCTAssertTrue(model.screen.texts.contains("卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。"))
            XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "再感應一次"])
            XCTAssertTrue(model.holdsPIN)
        }
        try await press("再感應一次", in: model)
        XCTAssertEqual(model.screen.step, .confirm)
        // Each a card that left during the tap, counted as such: the PIN had been accepted when it left as it went.
        let dropped = countsSent.filter { $0["event"] == "action" && $0["action"] == "tap_dropped" }
        XCTAssertEqual(dropped.map { $0["tap"] }, ["1", "1", "1"])
        XCTAssertFalse(countsSent.contains { $0["reason"] == "pin_maybe_received" })
    }

    /// The card accepted the PIN and left, and the cardholder went 上一步. A PIN typed there takes
    /// the place of the one the card accepted, and nothing is known of it: when the card leaves while it goes to it, it is dropped and typed again.
    /// For another list too, with a PIN typed again.
    func testAPINTypedAfterTheOneTheCardAcceptedIsNotSentAgainByItself() async throws {
        try await onTheLastDay()
        let model = makeModel()
        try await toPIN(model)
        card.nextSignsFail = [.dropped(.accepted), .dropped(.sent)]
        try await signs(model)
        try await press("上一步", in: model)
        try await signs(model, typing: "654321")
        let typedAgain = Copy.bundled()("app_stops.pin_maybe_received")
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains(typedAgain), "\(model.screen.texts)")
        XCTAssertFalse(model.holdsPIN, "neither the PIN typed nor the one before is kept")
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "感應卡片，開始簽署"], "it is typed again: no 再感應一次")
        XCTAssertEqual(countsSent.filter { $0["reason"] == "pin_maybe_received" }.count, 1)
        try await signs(model)
        XCTAssertEqual(model.screen.step, .confirm)

        // The PIN accepted is gone; the one typed for another list has not been accepted by any card.
        try await press("上一步", in: model)
        model.type("carol.tw", on: "threads")
        try await press("下一步", in: model)
        card.nextTapsFail = [.dropped(.sent)]
        try await signs(model, typing: "654321")
        XCTAssertEqual(model.screen.step, .pin)
        XCTAssertTrue(model.screen.texts.contains(typedAgain), "\(model.screen.texts)")
        XCTAssertFalse(model.holdsPIN)
    }
}
