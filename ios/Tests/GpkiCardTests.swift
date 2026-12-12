import Security
import XCTest
@testable import IamrealApp

/// The commands to a citizen card (App/GpkiCard.swift), against a card
/// that answers them the way a second-generation card does
/// (SimulatedGpkiCard): what is read without a PIN, when the PIN is sent,
/// and when a tap stops before it is.
final class GpkiCardTests: XCTestCase {
    private let message = Data("iamreal-test:public:0".utf8)

    func testTheCertificatesAreReadInTheOrderOfTheCardWithoutAPINOrAChannel() async throws {
        let card = try SimulatedGpkiCard()
        let read = try await GpkiCard(card).certificates()
        XCTAssertEqual(read, card.certificates.map { Data($0) })
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertFalse(card.commands.contains(0x50), "no secure channel is set up to read")
    }

    func testTheCardSignsWithItsSigningKeyAfterThePIN() async throws {
        let card = try SimulatedGpkiCard(pin: "12345678")
        let signature = try await GpkiCard(card).sign(message, pin: PIN("12345678"))
        XCTAssertEqual(signature.count, 256)
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, signature as CFData, nil))
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// As in taps 2 and 3: the certificates, then the signature, in one connection.
    func testCertificatesThenASignatureInOneTap() async throws {
        let card = try SimulatedGpkiCard()
        let connection = GpkiCard(card)
        let read = try await connection.certificates()
        XCTAssertEqual(read.count, 2)
        let signature = try await connection.sign(message, pin: PIN("123456"))
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, signature as CFData, nil))
    }

    func testAWrongPINIsIncorrectAndTheLastTryLocksTheCard() async throws {
        let card = try SimulatedGpkiCard()
        for _ in 0..<2 {
            do {
                _ = try await GpkiCard(card).sign(message, pin: PIN("654321"))
                XCTFail("signed with a wrong PIN")
            } catch {
                XCTAssertEqual(error as? CardFailure, .pinIncorrect)
            }
        }
        for _ in 0..<2 {
            do {
                _ = try await GpkiCard(card).sign(message, pin: PIN("654321"))
                XCTFail("signed with a wrong PIN")
            } catch {
                XCTAssertEqual(error as? CardFailure, .locked)
            }
        }
        XCTAssertEqual(card.triesLeft, 0)
    }

    func testAPINNoCardTakesIsNotSent() async throws {
        let card = try SimulatedGpkiCard()
        for pin in ["12345", "12345678901", "12345é"] {
            do {
                _ = try await GpkiCard(card).sign(message, pin: PIN(pin))
                XCTFail("signed with \(pin)")
            } catch {
                XCTAssertEqual(error as? CardFailure, .failed(code: "pin_format"))
            }
        }
        XCTAssertEqual(card.commands, [])
    }

    func testWhenTheCardsCryptogramIsWrongThePINIsNotSent() async throws {
        let card = try SimulatedGpkiCard(quirks: .init(wrongCryptogram: true))
        do {
            _ = try await GpkiCard(card).sign(message, pin: PIN("123456"))
            XCTFail("signed without a secure channel")
        } catch {
            XCTAssertEqual(error as? CardFailure, .channel)
        }
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertFalse(card.commands.contains(0x82), "no EXTERNAL AUTHENTICATE to a card that did not prove its keys")
        XCTAssertEqual(card.commands.last, 0x50)
    }

    func testWhenTheCardHasOtherKeysThePINIsNotSent() async throws {
        let card = try SimulatedGpkiCard(quirks: .init(longKeys: true))
        do {
            _ = try await GpkiCard(card).sign(message, pin: PIN("123456"))
            XCTFail("signed without a secure channel")
        } catch {
            XCTAssertEqual(error as? CardFailure, .channel)
        }
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertFalse(card.commands.contains(0x50))
    }

    func testAFirstGenerationCardStopsBeforeAnythingIsReadOrThePINIsSent() async throws {
        let card = try SimulatedGpkiCard(quirks: .init(firstGeneration: true))
        do {
            _ = try await GpkiCard(card).certificates()
            XCTFail("read a first-generation card")
        } catch {
            XCTAssertEqual(error as? CardFailure, .firstGeneration)
        }
        do {
            _ = try await GpkiCard(card).sign(message, pin: PIN("123456"))
            XCTFail("signed with a first-generation card")
        } catch {
            XCTAssertEqual(error as? CardFailure, .firstGeneration)
        }
        XCTAssertEqual(card.pinsReceived, 0)
        XCTAssertFalse(card.commands.contains(0xb0), "nothing is read")
    }

    /// When the card leaves, the tap says whether the PIN had been sent:
    /// what happens next depends on it (#172).
    func testWhenTheCardLeavesTheTapKnowsWhetherThePINWasSent() async throws {
        for (leavesAt, sent, fate) in [(UInt8(0x50), false, PINFate.notSent), (0x20, true, .sent), (0xea, true, .accepted)] {
            let card = try SimulatedGpkiCard(quirks: .init(leavesAt: leavesAt))
            let connection = GpkiCard(card)
            do {
                _ = try await connection.sign(message, pin: PIN("123456"))
                XCTFail("signed by a card that left")
            } catch {
                XCTAssertTrue(error is SimulatedGpkiCard.Left)
            }
            XCTAssertEqual(connection.pinSent, sent, "left at \(leavesAt)")
            // Before the channel: not sent. At the PIN's command: sent, not answered. At the signature: the card had accepted it.
            XCTAssertEqual(connection.pinFate, fate, "left at \(leavesAt)")
        }
    }

    // One PIN, two signatures (#953) -------------------------------------------------

    private let second = Data("iamreal-test:public:1".utf8)

    /// The commands of spec/vectors/card-channel.json, `sign_two`, one for
    /// one: every command the card took in the channel, as the card
    /// decrypted it with its own count of commands. That those wrap to the
    /// vectors' bytes is CardChannelTests'.
    func testOneTapSignsTwoMessagesWithThePINSentOnceByTheCommandsOfTheVectors() async throws {
        let vector = try XCTUnwrap(try Repository.vectors("card-channel.json")["sign_two"] as? [String: Any])
        let messages = try XCTUnwrap(vector["messages"] as? [String]).map { Data(Self.unhex($0)) }
        XCTAssertEqual(vector["key_reference"] as? Int, Int(SimulatedGpkiCard.signingKeyRef))
        let pin = try XCTUnwrap(vector["pin"] as? String)
        // The vectors' card: no data from the signing commands, 128 bytes from each read.
        let card = try SimulatedGpkiCard(pin: pin, quirks: .init(signatureByReads: true))
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        let (one, two) = try await connection.signTwo(messages[0], messages[1], pin: PIN(pin))
        let expected = try XCTUnwrap(vector["steps"] as? [[String: Any]]).map { step in
            SimulatedGpkiCard.plainForm(
                counter: step["counter"] as! Int, cla: step["cla"] as! Int, ins: step["ins"] as! Int,
                p1: step["p1"] as! Int, p2: step["p2"] as! Int, data: step["data"] as! String)
        }
        XCTAssertEqual(expected.count, 15)
        XCTAssertEqual(card.plain, expected)
        XCTAssertEqual(card.pinsReceived, 1)
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, messages[0] as CFData, one as CFData, nil))
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, messages[1] as CFData, two as CFData, nil))
    }

    /// A card that answers the second signing command with half of the signature, as the simulated card does by default.
    func testTwoSignaturesFromACardThatAnswersTheSigningCommandWithData() async throws {
        let card = try SimulatedGpkiCard()
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        let (one, two) = try await connection.signTwo(message, second, pin: PIN("123456"))
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, one as CFData, nil))
        XCTAssertTrue(SecKeyVerifySignature(card.publicKey, .rsaSignatureMessagePKCS1v15SHA256, second as CFData, two as CFData, nil))
        XCTAssertEqual(card.pinsReceived, 1)
    }

    /// The tries the card says are left; the PIN that locks it, and a card
    /// locked before, are told apart. Nothing follows the PIN.
    func testARefusedPINSaysWhatTheCardAnswered() async throws {
        let cases: [(tries: Int, CardFailure, PINRefusal)] = [
            (3, .pinIncorrect, .incorrect(triesLeft: 2)), (2, .pinIncorrect, .incorrect(triesLeft: 1)),
            (1, .locked, .lockedByThisPIN), (0, .locked, .lockedBefore),
        ]
        for (tries, failure, refusal) in cases {
            for signsTwo in [false, true] {
                let card = try SimulatedGpkiCard(triesLeft: tries)
                let connection = GpkiCard(card)
                _ = try await connection.certificates()
                do {
                    if signsTwo { _ = try await connection.signTwo(message, second, pin: PIN("654321")) } else { _ = try await connection.sign(message, pin: PIN("654321")) }
                    XCTFail("signed with a wrong PIN")
                } catch {
                    XCTAssertEqual(error as? CardFailure, failure, "\(tries) tries, two \(signsTwo)")
                }
                XCTAssertEqual(connection.pinRefusal, refusal, "\(tries) tries, two \(signsTwo)")
                XCTAssertEqual(card.pinsReceived, 1)
                XCTAssertEqual(card.commands.last, 0x20, "nothing after the PIN")
                XCTAssertEqual(card.signaturesMade, 0)
            }
        }
        // An accepted PIN was not refused.
        let good = try SimulatedGpkiCard()
        let connection = GpkiCard(good)
        _ = try await connection.sign(message, pin: PIN("123456"))
        XCTAssertNil(connection.pinRefusal)
    }

    func testWhenTheCardLeavesAtTheSecondSignatureTheTapFailsAndThePINWasAccepted() async throws {
        // Each signature is two commands: the third is the first of the second signature.
        let card = try SimulatedGpkiCard(quirks: .init(leavesAt: 0xea, leavesAtCount: 3))
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        do {
            _ = try await connection.signTwo(message, second, pin: PIN("123456"))
            XCTFail("signed by a card that left")
        } catch {
            XCTAssertTrue(error is SimulatedGpkiCard.Left)
        }
        XCTAssertEqual(connection.pinFate, .accepted)
        XCTAssertEqual(card.signaturesMade, 1)
        XCTAssertEqual(card.pinsReceived, 1)
    }

    func testWhenTheCardLeavesAsThePINOfTwoSignaturesGoesItIsNotKnownWhetherItTookIt() async throws {
        let card = try SimulatedGpkiCard(quirks: .init(leavesAt: 0x20))
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        do {
            _ = try await connection.signTwo(message, second, pin: PIN("123456"))
            XCTFail("signed by a card that left")
        } catch {
            XCTAssertTrue(error is SimulatedGpkiCard.Left)
        }
        XCTAssertEqual(connection.pinFate, .sent)
        XCTAssertEqual(card.signaturesMade, 0)
    }

    func testACardThatWantsThePINAgainBeforeTheSecondSignatureEndsTheTapAndGetsNoSecondPIN() async throws {
        for answer: UInt16 in [0x6982, 0x6985] {
            let card = try SimulatedGpkiCard(quirks: .init(secondSigningAnswer: answer))
            let connection = GpkiCard(card)
            _ = try await connection.certificates()
            do {
                _ = try await connection.signTwo(message, second, pin: PIN("123456"))
                XCTFail("signed twice")
            } catch {
                XCTAssertEqual(error as? CardFailure, .failed(code: "sign_refused"))
            }
            XCTAssertEqual(connection.refusedAfterPIN, answer)
            XCTAssertEqual(card.pinsReceived, 1)
            XCTAssertEqual(card.commands.last, 0xea, "nothing after the command the card refused")
        }
    }

    /// After a PIN the card accepted, one it refused, and one it did not answer.
    func testAConnectionSendsOnePIN() async throws {
        let cards: [(first: String, SimulatedGpkiCard.Quirks)] = [("123456", .init()), ("654321", .init()), ("123456", .init(leavesAt: 0x20))]
        for (first, quirks) in cards {
            for signsTwo in [false, true] {
                let card = try SimulatedGpkiCard(quirks: quirks)
                let connection = GpkiCard(card)
                _ = try await connection.certificates()
                _ = try? await connection.sign(message, pin: PIN(first))
                let sent = card.commands.count
                do {
                    if signsTwo { _ = try await connection.signTwo(message, second, pin: PIN("123456")) } else { _ = try await connection.sign(second, pin: PIN("123456")) }
                    XCTFail("a second PIN went")
                } catch {
                    XCTAssertEqual(error as? CardFailure, .failed(code: "pin_sent"))
                }
                XCTAssertEqual(card.commands.count, sent, "nothing was sent")
                XCTAssertEqual(card.pinsReceived, quirks.leavesAt == nil ? 1 : 0)
                XCTAssertEqual(card.commands.filter { $0 == 0x20 }.count, 1)
            }
        }
    }

    /// The PIN's command is not sent again with another length, and no GET RESPONSE follows it.
    func testThePINGoesOnceWhateverTheCardAnswers() async throws {
        for answer: UInt16 in [0x6c00, 0x6c10, 0x6110] {
            for signsTwo in [false, true] {
                let card = try SimulatedGpkiCard(quirks: .init(pinAnswer: answer))
                let connection = GpkiCard(card)
                _ = try await connection.certificates()
                do {
                    if signsTwo { _ = try await connection.signTwo(message, second, pin: PIN("123456")) } else { _ = try await connection.sign(message, pin: PIN("123456")) }
                    XCTFail("signed")
                } catch {
                    XCTAssertEqual(error as? CardFailure, .failed(code: "pin_refused"))
                }
                XCTAssertEqual(card.pinsReceived, 1)
                XCTAssertEqual(card.commands.last, 0x20, "nothing after the PIN")
            }
        }
    }

    /// The caller compares the certificates before the PIN goes: without them nothing is sent.
    func testTwoSignaturesOnAConnectionThatReadNoCertificatesSendNothing() async throws {
        let card = try SimulatedGpkiCard()
        do {
            _ = try await GpkiCard(card).signTwo(message, second, pin: PIN("123456"))
            XCTFail("signed")
        } catch {
            XCTAssertEqual(error as? CardFailure, .failed(code: "certificates_not_read"))
        }
        XCTAssertEqual(card.commands, [])
    }

    /// The two commands that try the channel before the PIN of two
    /// signatures: a card that refuses them gets no PIN.
    func testAChannelTheCardDoesNotTakeGetsNoPINOfTwoSignatures() async throws {
        let card = try SimulatedGpkiCard(quirks: .init(refusesChannel: true))
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        do {
            _ = try await connection.signTwo(message, second, pin: PIN("123456"))
            XCTFail("signed without a channel")
        } catch {
            XCTAssertEqual(error as? CardFailure, .channel)
        }
        XCTAssertFalse(card.commands.contains(0x20), "no PIN's command")
        XCTAssertEqual(connection.pinFate, .notSent)
    }

    /// The tap given up by the app as each of its commands goes, from the first to the last: no other goes after it. Up to
    /// the PIN's command the card gets no PIN; after it, one, and it signs no more.
    func testATapGivenUpSendsNoOtherCommand() async throws {
        func tap(_ card: SimulatedGpkiCard, _ pin: PIN) async throws {
            let (message, second) = (self.message, self.second)
            let connection = GpkiCard(card)
            try await Task {
                _ = try await connection.certificates()
                _ = try await connection.signTwo(message, second, pin: pin)
            }.value
        }
        let whole = try SimulatedGpkiCard()
        try await tap(whole, PIN("123456"))
        let verify = try XCTUnwrap(whole.commands.firstIndex(of: 0x20))
        XCTAssertGreaterThan(verify, 20)
        for last in whole.commands.indices.dropLast() {
            let card = try SimulatedGpkiCard()
            card.onCommand = { place, _ in if place == last { withUnsafeCurrentTask { $0?.cancel() } } }
            do {
                try await tap(card, PIN("123456"))
                XCTFail("signed, given up at command \(last)")
            } catch {
                XCTAssertEqual(error as? CardFailure, .cancelled, "\(last)")
            }
            XCTAssertEqual(card.commands.count, last + 1, "given up at command \(last)")
            XCTAssertEqual(card.pinsReceived, last < verify ? 0 : 1, "given up at command \(last)")
        }
    }

    /// The PIN handed over is overwritten before the card signs with it, whatever the card answers to it.
    func testThePINHandedOverIsGoneBeforeVERIFYWaitsForTheCard() async throws {
        for (typed, quirks) in [("123456", SimulatedGpkiCard.Quirks()), ("654321", .init()), ("123456", .init(leavesAt: 0x20)), ("123456", .init(pinAnswer: 0x6f00))] {
            let card = try SimulatedGpkiCard(quirks: quirks)
            let connection = GpkiCard(card)
            let pin = PIN(typed)
            var signing = false
            card.onCommand = { _, ins in
                if ins == 0x20 { XCTAssertTrue(pin.isEmpty) }
                guard ins == 0xea else { return }
                signing = true
                XCTAssertTrue(pin.isEmpty, "still there as the card signs")
            }
            _ = try await connection.certificates()
            _ = try? await connection.signTwo(message, second, pin: pin)
            XCTAssertTrue(pin.isEmpty, "\(typed) \(quirks)")
            XCTAssertEqual(signing, typed == "123456" && quirks.leavesAt == nil && quirks.pinAnswer == nil)
        }
    }

    @MainActor
    func testVERIFYChecksTheClockAfterTheLastSecureSelectWithoutATimer() async throws {
        let card = try SimulatedGpkiCard()
        let connection = GpkiCard(card)
        _ = try await connection.certificates()
        var elapsed: TimeInterval = 0
        let holder = PinHolder(lifetime: 300) {
            HeldSince(wall: Date(timeIntervalSince1970: elapsed), elapsed: elapsed)
        }
        let retained = PIN("123456")
        holder.put(retained)
        holder.signed()
        elapsed = 299
        var channelOpen = false
        var selects = 0
        card.onCommand = { _, ins in
            if ins == 0x82 { channelOpen = true }
            if channelOpen && ins == 0xa4 {
                selects += 1
                if selects == 2 { elapsed = 300 }
            }
        }
        let pin = holder.source(for: retained)
        do {
            _ = try await connection.signTwo(message, second, pin: pin)
            XCTFail("VERIFY took an expired PIN")
        } catch is PinHolder.Expired {
            XCTAssertEqual(selects, 2)
            XCTAssertEqual(card.pinsReceived, 0)
            XCTAssertTrue(retained.isEmpty)
        }
    }

    private static func unhex(_ s: String) -> [UInt8] {
        stride(from: 0, to: s.count, by: 2).map { i in
            UInt8(s[s.index(s.startIndex, offsetBy: i)..<s.index(s.startIndex, offsetBy: i + 2)], radix: 16)!
        }
    }
}

// Fixed input for the command-vector tests. The flow supplies a deadline-aware source.
extension CardConnection {
    @MainActor
    func sign(_ message: Data, pin: PIN) async throws -> Data {
        try await sign(message, pin: PinSource(validating: pin) { pin })
    }

    @MainActor
    func signTwo(_ first: Data, _ second: Data, pin: PIN) async throws -> (Data, Data) {
        try await signTwo(first, second, pin: PinSource(validating: pin) { pin })
    }
}
