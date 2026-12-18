import XCTest
@testable import IamrealApp

/// The home screen (#736; design/copy/app.md, 主畫面) and what the phone
/// keeps for it (ADR-0016): where it is kept, what asking the server keeps,
/// what the screen says of it.
@MainActor
final class HomeTests: XCTestCase {
    private var copy: Copy!
    private var appCopy: Copy!
    private var screens: Screens!

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
        appCopy = Copy(json: try Repository.data("design/copy/app.json"))
        screens = Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw")
    }

    private static let alice = KeptProof(
        shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06",
        face: nil, cardImageVersion: "0123456789ab", cardImage: Data([1, 2, 3]), cardImageOf: "0123456789ab")

    // MARK: Where it is kept

    func testTheFileIsLeftOutOfBackupsAndGoneWhenForgotten() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = FileKeptProofStore(directory: directory)
        XCTAssertNil(store.load())
        store.save(Self.alice)
        XCTAssertEqual(store.load(), Self.alice)
        let values = try XCTUnwrap(store.file).resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
        // Saved again: a new file, marked again.
        var other = Self.alice
        other.account = "bob"
        store.save(other)
        XCTAssertEqual(store.load()?.account, "bob")
        XCTAssertEqual(try XCTUnwrap(store.file).resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        store.forget()
        XCTAssertNil(store.load())
        XCTAssertFalse(FileManager.default.fileExists(atPath: try XCTUnwrap(store.file).path))
    }

    /// Nothing of the card: the file holds what the card's page shows anyone.
    func testTheFileHoldsOnlyWhatTheCardPageShows() throws {
        let keys = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(Self.alice)) as? [String: Any]).keys
        XCTAssertEqual(Set(keys), ["shortID", "platform", "account", "ordinal", "lastCardProof", "cardImageVersion", "cardImage", "cardImageOf"])
    }

    // MARK: Asking the server

    @MainActor
    private final class Pages: CardPageBackend {
        var page: Result<Data, Error>
        var images: [Int: Data] = [:]
        var asked: [String] = []

        init(_ page: Result<Data, Error>) { self.page = page }

        static func cards(_ cards: [[String: Any]]) -> Data {
            try! JSONSerialization.data(withJSONObject: ["cards": cards, "daily_limit": 3])
        }

        var answersPageOnceImageAsked = false
        /// What happens while `card-page` is on its way.
        var onCardPage: () -> Void = {}

        func cardPage(shortID: String) async throws -> Data {
            asked.append("card-page \(shortID)")
            onCardPage()
            while answersPageOnceImageAsked, !asked.contains(where: { $0.hasPrefix("card-image") }) { try await Task.sleep(nanoseconds: 5_000_000) }
            return try page.get()
        }

        /// What happens while `card-image` is on its way.
        var onCardImage: () async -> Void = {}

        func cardImage(shortID: String, ordinal: Int) async throws -> Data {
            asked.append("card-image \(shortID) \(ordinal)")
            await onCardImage()
            guard let image = images[ordinal] else { throw BackendFailure(code: "proof_unknown", requestID: nil) }
            return image
        }
    }

    private static func card(_ account: String, _ ordinal: Int, version: String = "0123456789ab", last: String = "2026-11-20") -> [String: Any] {
        ["account": account, "ordinal": ordinal, "last_card_proof": last, "face": NSNull(), "card_image_version": version, "proofs_today": 0]
    }

    func testRedactionOnlyRecognizesTheExactReceiptAndForgetsTheNameOnRestart() async {
        for seq in [17, 18] {
            var original = Self.alice
            original.recordSeq = 17
            let store = MemoryKeptProofStore(original)
            var card = Self.card("alice", 128)
            card["account"] = NSNull()
            card["display_stop"] = "redacted"
            card["redacted_seq"] = seq
            let pages = Pages(.success(Pages.cards([card])))
            let kept = KeptProofs(store: store, backend: pages)
            let result = await kept.refresh()
            XCTAssertEqual(result, .kept)
            XCTAssertEqual(kept.redactedName, seq == 17 ? "alice" : nil)
            XCTAssertEqual(store.proof?.account, "")
            XCTAssertNil(store.proof?.cardImage)
            let reopened = KeptProofs(store: store, backend: pages)
            XCTAssertEqual(reopened.proof?.shortID, original.shortID)
            XCTAssertEqual(reopened.display, .redacted)
            XCTAssertNil(reopened.redactedName)
        }
    }

    func testCardStateCleanupCanRetryAFailedSaveWithoutShowingTheOldReceiptOffline() {
        let store = FailingKeptProofStore(Self.alice)
        store.savesFail = true
        let kept = KeptProofs(store: store, backend: nil)
        XCTAssertFalse(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 4))
        let offline = KeptProofs(store: store, backend: nil)
        XCTAssertNotEqual(offline.proof?.account, Self.alice.account)
        XCTAssertNil(offline.proof?.cardImage)
        store.savesFail = false
        XCTAssertTrue(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 4))
        XCTAssertEqual(KeptProofs(store: store, backend: nil).proof?.redacted, true)
    }

    /// #1301: a later card state of the card already hidden updates what is left, and nothing else of the receipt.
    func testALaterCardStateUpdatesTheSwitchesLeftOfAReceiptAlreadyHidden() async {
        var original = Self.alice
        original.recordSeq = 17
        let store = FailingKeptProofStore(original)
        var card = Self.card("alice", 128)
        card["account"] = NSNull()
        card["display_stop"] = "redacted"
        card["redacted_seq"] = 17
        card["switches_left"] = 2
        let kept = KeptProofs(store: store, backend: Pages(.success(Pages.cards([card]))))
        let result = await kept.refresh()
        XCTAssertEqual(result, .kept)
        XCTAssertEqual(store.proof?.switchesLeft, 2)
        XCTAssertTrue(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 0))
        XCTAssertEqual(kept.redactedName, "alice")
        let reopened = KeptProofs(store: store, backend: nil).proof
        XCTAssertEqual(reopened?.switchesLeft, 0)
        XCTAssertEqual(reopened?.redacted, true)
        XCTAssertEqual(reopened?.account, "")
        XCTAssertEqual(reopened?.recordSeq, 17)
        XCTAssertNil(reopened?.cardImage)
        // Not written: the receipt stays hidden as it was, and the card proof goes on.
        store.savesFail = true
        XCTAssertTrue(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 1))
        XCTAssertEqual(store.proof?.switchesLeft, 0)
        XCTAssertEqual(store.proof?.redacted, true)
    }

    /// #1305: a pull or today's count that failed to write the redaction leaves the cleanup pending for the card proof's
    /// state, and a reopened app offline shows neither the old name nor the old image.
    func testAFailedRedactionFromPullOrTodayStaysPendingForTheCardStateAndIsNotShownOffline() async {
        for viaToday in [false, true] {
            let store = FailingKeptProofStore(Self.alice)
            store.savesFail = true
            var card = Self.card("alice", 128)
            card["account"] = NSNull()
            card["display_stop"] = "redacted"
            card["switches_left"] = 4
            let kept = KeptProofs(store: store, backend: Pages(.success(Pages.cards([card]))))
            if viaToday {
                let today = await kept.askToday()
                XCTAssertNil(today)
            } else {
                let result = await kept.refresh()
                XCTAssertEqual(result, .failed)
            }
            // The old file is gone: nothing of the card, rather than its old name and image.
            XCTAssertNil(KeptProofs(store: store, backend: nil).proof)
            XCTAssertFalse(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 4))
            store.savesFail = false
            XCTAssertTrue(kept.hideAfterCardState(shortID: Self.alice.shortID, switchesLeft: 4))
            let reopened = KeptProofs(store: store, backend: nil)
            XCTAssertEqual(reopened.proof?.redacted, true)
            XCTAssertEqual(reopened.proof?.account, "")
            XCTAssertNil(reopened.proof?.cardImage)
        }
    }

    /// #1299: forgetting that did not delete the file says so, and is still there to do again; once it does, the app
    /// opened again has neither the name nor the card's image.
    func testForgettingThatFailsToDeleteSaysSoAndCanBeDoneAgain() {
        let store = FailingKeptProofStore(Self.alice)
        store.deletesFail = true
        let kept = KeptProofs(store: store, backend: nil)
        XCTAssertFalse(kept.forget())
        XCTAssertEqual(kept.proof, Self.alice, "still there to forget again")
        XCTAssertEqual(KeptProofs(store: store, backend: nil).proof, Self.alice)
        store.deletesFail = false
        XCTAssertTrue(kept.forget())
        XCTAssertNil(kept.proof)
        let reopened = KeptProofs(store: store, backend: nil)
        XCTAssertNil(reopened.proof?.account)
        XCTAssertNil(reopened.proof?.cardImage)
    }

    /// #1299: a pull whose answer could not be written says so, as one that did not come does; pulled again once it
    /// can be, the app opened again has what the server said.
    func testAPullThatFailsToWriteSaysSoAndCanBeDoneAgain() async {
        let store = FailingKeptProofStore(Self.alice)
        store.savesFail = true
        let pages = Pages(.success(Pages.cards([Self.card("alice", 128, last: "2026-11-20")])))
        let kept = KeptProofs(store: store, backend: pages)
        let failed = await kept.refresh()
        XCTAssertEqual(failed, .failed)
        XCTAssertEqual(kept.display, .unavailable)
        XCTAssertEqual(KeptProofs(store: store, backend: nil).proof?.lastCardProof, "2026-11-06")
        store.savesFail = false
        let again = await kept.refresh()
        XCTAssertEqual(again, .kept)
        XCTAssertNil(kept.display)
        XCTAssertEqual(KeptProofs(store: store, backend: nil).proof?.lastCardProof, "2026-11-20")
    }

    /// #1299: the server has no such card page any more, and the file could not be deleted: that fails too, and is
    /// done again by the next pull.
    func testAPullThatFailsToDeleteAGoneProofSaysSoAndCanBeDoneAgain() async {
        let store = FailingKeptProofStore(Self.alice)
        store.deletesFail = true
        let pages = Pages(.failure(BackendFailure(code: "proof_unknown", requestID: nil)))
        let kept = KeptProofs(store: store, backend: pages)
        let failed = await kept.refresh()
        XCTAssertEqual(failed, .failed)
        XCTAssertEqual(kept.display, .unavailable)
        XCTAssertEqual(KeptProofs(store: store, backend: nil).proof, Self.alice)
        store.deletesFail = false
        let gone = await kept.refresh()
        XCTAssertEqual(gone, .gone)
        XCTAssertNil(kept.proof)
        XCTAssertNil(KeptProofs(store: store, backend: nil).proof)
    }

    func testFacesPageRedactionRetriesFailedStorage() async {
        let store = FailingKeptProofStore(Self.alice)
        store.savesFail = true
        var card = Self.card("alice", 128)
        card["display_stop"] = "redacted"
        let pages = Pages(.success(Pages.cards([card])))
        let kept = KeptProofs(store: store, backend: pages)
        let malformed = await kept.askToday()
        XCTAssertNil(malformed)
        XCTAssertEqual(store.proof, Self.alice)
        card["account"] = NSNull()
        card["card_image_version"] = NSNull()
        pages.page = .success(Pages.cards([card]))
        let failed = await kept.askToday()
        XCTAssertNil(failed)
        XCTAssertNil(store.proof)
        store.savesFail = false
        let done = await kept.askToday()
        XCTAssertEqual(done?.proofs, 0)
        XCTAssertEqual(store.proof?.account, "")
        XCTAssertNil(store.proof?.cardImage)
        XCTAssertEqual(pages.asked.count, 3)
    }

    func testOpeningKeepsWhatWasKeptAndAsksNothing() {
        let pages = Pages(.success(Pages.cards([])))
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: pages)
        XCTAssertEqual(kept.proof, Self.alice)
        XCTAssertEqual(pages.asked, [])
    }

    private static func stopped(_ reason: String, ordinal: Int = 128) -> [String: Any] {
        var card = Self.card("alice", ordinal)
        card["display_stop"] = reason
        card["account"] = NSNull()
        card["card_image_version"] = NSNull()
        return card
    }

    func testStoppedDisplayClearsTheReceiptUntilVisibleAgain() async {
        for (reason, display) in [("account_owner", ProofDisplay.accountOwner), ("redacted", .redacted)] {
            let pages = Pages(.success(Pages.cards([Self.stopped(reason)])))
            let store = MemoryKeptProofStore(Self.alice)
            let kept = KeptProofs(store: store, backend: pages)
            let stopped = await kept.refresh()
            XCTAssertEqual(stopped, .kept)
            XCTAssertEqual(kept.display, display)
            XCTAssertEqual(store.proof?.account, "")
            XCTAssertNil(store.proof?.cardImage)
            XCTAssertNil(store.proof?.cardImageOf)
            XCTAssertNil(store.proof?.cardImageVersion)
            XCTAssertEqual(pages.asked, ["card-page 7K2Q9FM4XD"])
            let reopened = KeptProofs(store: store, backend: pages)
            XCTAssertEqual(reopened.display, display)
            XCTAssertEqual(reopened.proof?.ordinal, 128)
            for unreadable in [Data("{}".utf8), Pages.cards([Self.stopped("unknown")])] {
                pages.page = .success(unreadable)
                let unavailable = await reopened.refresh()
                XCTAssertEqual(unavailable, .failed)
                XCTAssertEqual(reopened.display, display)
                XCTAssertEqual(reopened.proof?.account, "")
                XCTAssertNil(reopened.proof?.cardImage)
            }
            pages.page = .success(Pages.cards([Self.card("alice", 128)]))
            pages.images[128] = Data([9])
            pages.onCardImage = {
                XCTAssertEqual(reopened.display, display, "sharing waits until the account is back")
            }
            let restored = await reopened.refresh()
            XCTAssertEqual(restored, .kept)
            XCTAssertNil(reopened.display)
            XCTAssertEqual(store.proof?.account, "alice")
            XCTAssertEqual(store.proof?.imageNow, Data([9]))
        }
    }

    func testTheFacePageStopOverridesEarlierAndLaterChoices() async {
        let pages = Pages(.success(Pages.cards([Self.stopped("account_owner")])))
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: pages)
        let face = KeptProof.Face(code: "black-bear", name: "台灣黑熊", credit: "島民證明", creditURL: nil)
        pages.onCardPage = { kept.chose(shortID: "7K2Q9FM4XD", ordinal: 128, face: face, version: "ba9876543210", image: Data([9])) }
        let today = await kept.askToday()
        XCTAssertEqual(today?.proofs, 0)
        pages.onCardPage()
        XCTAssertEqual(kept.display, .accountOwner)
        XCTAssertNil(store.proof?.face)
        XCTAssertNil(store.proof?.cardImage)
        XCTAssertEqual(store.proof?.account, "")
    }

    func testTheStoppedProofIsStillShownWithoutSharingActions() async throws {
        var stopped = state()
        let pages = Pages(.success(Pages.cards([Self.stopped("account_owner")])))
        let proofs = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: pages)
        await proofs.refresh()
        stopped.display = proofs.display
        let screen = screens.home(proofs.proof, stopped)
        XCTAssertFalse(screen.texts.joined().contains("alice"))
        XCTAssertTrue(screen.texts.contains(copy("display_stop.owner_hidden")))
        XCTAssertTrue(screen.texts.contains(copy("display_stop.replacement_card")))
        XCTAssertNil(screen.top)
        XCTAssertNil(screen.beside)
        XCTAssertEqual(screen.buttons.last?.action, .start(.update))
        guard case .kept(let kept) = screen.home else { return XCTFail("the proof is still shown") }
        XCTAssertNil(kept.image)
        XCTAssertEqual(kept.card.label, "")
        XCTAssertFalse(kept.rows.contains { $0.button.action == .hangKept || $0.button.action == .allFaces })
        if #available(iOS 16.4, *) {
            let view = ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in }, unscrolled: true)
            let image = await ScreensTests.draw(view, height: nil)
            try ScreensTests.save(try XCTUnwrap(image), as: "app-owner-display-stopped-phone")
        }
    }

    func testTheOwnerSettingComparesTheFullScopedID() {
        let prefix = "7K2Q9FM4XD"
        let card = prefix + String(repeating: "0", count: 42)
        let another = prefix + "8" + String(repeating: "0", count: 41)
        let visible = OwnerDisplay.read(Data(#"{"selection":"only","visible_card":"\#(card)"}"#.utf8))
        XCTAssertEqual(OwnerDisplay.read(Data(#"{"selection":"none"}"#.utf8)).notice(scopedID: card), "display_stop.before_hidden")
        XCTAssertNil(visible.notice(scopedID: card))
        XCTAssertEqual(visible.notice(scopedID: another), "display_stop.before_hidden")
        XCTAssertEqual(visible.notice(scopedID: nil), "display_stop.before_selection_unknown")
        XCTAssertEqual(OwnerDisplay.read(Data(#"{"selection":"only","visible_card":null}"#.utf8)), .only(nil))
        XCTAssertEqual(OwnerDisplay.read(Data(#"{"selection":"only","visible_card":"7K2Q9FM4XD"}"#.utf8)), .unavailable)
        let noncanonical = String(card.dropLast()) + "F"
        XCTAssertEqual(OwnerDisplay.read(Data(#"{"selection":"only","visible_card":"\#(noncanonical)"}"#.utf8)), .unavailable)
        XCTAssertEqual(OwnerDisplay.read(Data(#"{"selection":null}"#.utf8)), .unset)
    }

    func testOnlyTheSelectedCardOfTwoWithTheSameShortIDShowsTheAccount() async {
        let pages = Pages(.success(Pages.cards([Self.card("alice", 7), Self.stopped("account_owner")])))
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: pages)
        let hidden = await kept.refresh()
        XCTAssertEqual(hidden, .kept)
        XCTAssertEqual(kept.display, .accountOwner)
        XCTAssertEqual(kept.proof?.account, "")
        XCTAssertNil(kept.proof?.cardImage)
        pages.page = .success(Pages.cards([Self.stopped("account_owner", ordinal: 7), Self.card("alice", 128)]))
        pages.images[128] = Data([9])
        let visible = await kept.refresh()
        XCTAssertEqual(visible, .kept)
        XCTAssertNil(kept.display)
        XCTAssertEqual(kept.proof?.account, "alice")
        XCTAssertEqual(kept.proof?.imageNow, Data([9]))
    }

    func testAmbiguousCardPageKeepsTheLocalProof() async {
        var proof = Self.alice
        proof.ordinal = nil
        let pages = Pages(.success(Pages.cards([Self.stopped("account_owner"), Self.card("alice", 2)])))
        let store = MemoryKeptProofStore(proof)
        let kept = KeptProofs(store: store, backend: pages)
        let result = await kept.refresh()
        XCTAssertEqual(result, .failed)
        XCTAssertEqual(kept.display, .unavailable)
        XCTAssertEqual(kept.proof, proof)
        XCTAssertEqual(store.proof, proof)
    }

    func testTheCardOfTheKeptOrdinalIsKept() async {
        let pages = Pages(.success(Pages.cards([Self.card("bob", 3), Self.card("alice", 128, last: "2026-11-20")])))
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: pages)
        let refreshed = await kept.refresh()
        XCTAssertEqual(refreshed, .kept)
        XCTAssertEqual(kept.proof?.account, "alice")
        XCTAssertEqual(kept.proof?.lastCardProof, "2026-11-20")
        // The same version of the image: not asked for again.
        XCTAssertEqual(pages.asked, ["card-page 7K2Q9FM4XD"])
        XCTAssertEqual(store.proof, kept.proof)
    }

    /// The link shared right after a face was chosen has its version (#879), though the server was not asked again, or had been before.
    func testAFaceChosenIsKeptAtOnceAndAnAnswerAskedForBeforeDoesNotUndoIt() async {
        let card = Self.card("alice", 128)
        let pages = Pages(.success(Pages.cards([card])))
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: pages)
        let face = KeptProof.Face(code: "black-bear", name: "台灣黑熊", credit: "島民證明", creditURL: nil)
        pages.onCardPage = { kept.chose(shortID: "7K2Q9FM4XD", ordinal: 128, face: face, version: "ba9876543210", image: Data([9])) }
        let refreshed = await kept.refresh()
        XCTAssertEqual(refreshed, .failed)
        XCTAssertNil(kept.display)
        XCTAssertEqual(store.proof?.face, face)
        XCTAssertEqual(store.proof?.cardImageVersion, "ba9876543210")
        XCTAssertEqual(store.proof?.cardImage, Data([9]))
        // Another card's changes nothing; without its preview there is no image, not the one with the face before.
        kept.chose(shortID: "7K2Q9FM4XD", ordinal: 7, face: face, version: "000000000000", image: nil)
        XCTAssertEqual(store.proof?.cardImageVersion, "ba9876543210")
        kept.chose(shortID: "7K2Q9FM4XD", ordinal: 128, face: face, version: "000000000000", image: nil)
        XCTAssertNil(store.proof?.cardImage)
        XCTAssertEqual(store.proof?.cardImageVersion, "000000000000")
    }

    /// Asked twice at once: the answer of the one asked first, still waiting for its image, is not kept over the other's.
    func testTheAnswerOfTheLaterRequestStays() async {
        let pages = Pages(.success(Pages.cards([Self.card("alice", 128, version: "111111111111")])))
        pages.images[128] = Data([9])
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: pages)
        pages.onCardImage = {
            pages.onCardImage = {}
            pages.page = .success(Pages.cards([Self.card("alice", 128, version: "222222222222")]))
            let later = await kept.refresh()
            XCTAssertEqual(later, .kept)
        }
        let first = await kept.refresh()
        XCTAssertEqual(first, .failed)
        XCTAssertEqual(store.proof?.cardImageVersion, "222222222222")
    }

    func testANewVersionOfTheImageIsFetched() async {
        let pages = Pages(.success(Pages.cards([Self.card("alice", 128, version: "ba9876543210")])))
        pages.images[128] = Data([9])
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: pages)
        await kept.refresh()
        XCTAssertEqual(pages.asked, ["card-page 7K2Q9FM4XD", "card-image 7K2Q9FM4XD 128"])
        XCTAssertEqual(kept.proof?.cardImage, Data([9]))
        XCTAssertEqual(kept.proof?.cardImageOf, "ba9876543210")
        XCTAssertEqual(kept.proof?.cardImageVersion, "ba9876543210")
    }

    /// Right after a card proof the answer gave the version, and its image is not here: asked for at the same time as
    /// `card-page`, once (#880). When the server says another version by then, that one's.
    func testTheImageOfAVersionKnownIsAskedForWithThePage() async {
        for version in ["ba9876543210", "222222222222"] {
            var proof = Self.alice
            proof.cardImageVersion = "ba9876543210"
            let pages = Pages(.success(Pages.cards([Self.card("alice", 128, version: version)])))
            pages.images[128] = Data([9])
            // `card-page` is not answered before the image was asked for.
            pages.answersPageOnceImageAsked = true
            let kept = KeptProofs(store: MemoryKeptProofStore(proof), backend: pages)
            let refreshed = await kept.refresh()
            XCTAssertEqual(refreshed, .kept)
            XCTAssertEqual(pages.asked.filter { $0.hasPrefix("card-image") }.count, version == "ba9876543210" ? 1 : 2)
            XCTAssertEqual(kept.proof?.cardImage, Data([9]))
            XCTAssertEqual(kept.proof?.cardImageOf, version)
        }
    }

    /// `card-page` is not answered, or not so that it can be read: the image that came is the card's all the same.
    func testTheImageIsKeptWithoutThePage() async {
        for page in [Result<Data, Error>.failure(BackendFailure(code: "rate_limited", requestID: nil, status: 429)), .success(Data("{}".utf8))] {
            var proof = Self.alice
            proof.cardImage = Data([1])
            proof.cardImageOf = "111111111111"
            proof.cardImageVersion = "ba9876543210"
            let pages = Pages(page)
            pages.images[128] = Data([9])
            let kept = KeptProofs(store: MemoryKeptProofStore(proof), backend: pages)
            let refreshed = await kept.refresh()
            XCTAssertEqual(refreshed, .failed)
            XCTAssertEqual(kept.proof?.cardImage, Data([9]))
            XCTAssertEqual(kept.proof?.cardImageOf, "ba9876543210")
        }
    }

    func testAnImageThatDidNotComeIsAskedForNextTime() async {
        let pages = Pages(.success(Pages.cards([Self.card("alice", 128, version: "ba9876543210")])))
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: pages)
        await kept.refresh()
        XCTAssertEqual(kept.proof?.cardImage, Data([1, 2, 3]), "the old image stays until the new one comes")
        XCTAssertEqual(kept.proof?.cardImageOf, "0123456789ab")
        pages.images[128] = Data([9])
        await kept.refresh()
        XCTAssertEqual(kept.proof?.cardImage, Data([9]))
    }

    func testNoCardOfTheShortIDAnyMoreAndItIsForgotten() async {
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: Pages(.failure(BackendFailure(code: "proof_unknown", requestID: nil))))
        let refreshed = await kept.refresh()
        XCTAssertEqual(refreshed, .gone)
        XCTAssertNil(kept.proof)
        XCTAssertNil(store.proof)
    }

    func testAnotherOrdinalOnlyAndItIsForgotten() async {
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: Pages(.success(Pages.cards([Self.card("bob", 3)]))))
        let refreshed = await kept.refresh()
        XCTAssertEqual(refreshed, .gone)
        XCTAssertNil(kept.proof)
    }

    func testNoAnswerAndWhatWasKeptStays() async {
        for page: Result<Data, Error> in [.failure(BackendFailure(code: "network", requestID: nil)), .success(Data("{}".utf8)), .success(Pages.cards([["account": "ALICE!", "ordinal": 128, "last_card_proof": "2026-11-20"]]))] {
            let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: Pages(page))
            let refreshed = await kept.refresh()
            XCTAssertEqual(refreshed, .failed)
            XCTAssertEqual(kept.proof, Self.alice)
        }
    }

    private static func done(_ accounts: [CardProofFlow.Account], ordinal: Int? = 129, shortID: String = "7K2Q9FM4XD") -> CardProofFlow.Done {
        CardProofFlow.Done(
            date: "2026-12-02", shortID: shortID, accounts: accounts, expected: [],
            answer: CardProofFlow.Answer(seq: 1, recordHash: nil, ordinal: ordinal, cardImageVersion: "ba9876543210", kinds: nil, mismatches: []))
    }

    func testACardProofDoneIsKeptInThePlaceOfWhatWas() {
        let kept = KeptProofs(store: MemoryKeptProofStore(Self.alice), backend: nil)
        XCTAssertTrue(kept.keep(Self.done([CardProofFlow.Account(platform: "threads", username: "bob")], ordinal: 128)))
        XCTAssertEqual(kept.proof?.account, "bob")
        XCTAssertEqual(kept.proof?.lastCardProof, "2026-12-02")
        XCTAssertEqual(kept.proof?.cardImageVersion, "ba9876543210")
        XCTAssertEqual(kept.proof?.cardImage, Data([1, 2, 3]), "the same card: its image until the new one comes")
        XCTAssertTrue(kept.keep(Self.done([CardProofFlow.Account(platform: "threads", username: "carol")], shortID: "A1B2C3D4E5")))
        XCTAssertEqual(kept.proof?.shortID, "A1B2C3D4E5")
        XCTAssertNil(kept.proof?.cardImage, "another card: none of the other's image")
    }

    // MARK: The permit to choose a face (#900, #902)

    private static let permit = KeptProof.Permit(text: "2.138.1795327200.1803139200.6a6a", expires: 1_803_139_200)
    private static let before = Date(timeIntervalSince1970: 1_803_139_199)

    private static func done(permit: String?, expires: Int?, accounts: [CardProofFlow.Account] = [CardProofFlow.Account(platform: "threads", username: "alice")], shortID: String = "7K2Q9FM4XD") -> CardProofFlow.Done {
        CardProofFlow.Done(
            date: "2026-12-02", shortID: shortID, accounts: accounts, expected: [],
            answer: CardProofFlow.Answer(seq: 1, recordHash: nil, ordinal: 128, cardImageVersion: "ba9876543210", facePermit: permit, facePermitExpires: expires, kinds: nil, mismatches: []))
    }

    func testThePermitIsKeptWithTheIslandProofInTheSameFile() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = FileKeptProofStore(directory: directory)
        let kept = KeptProofs(store: store, backend: nil)
        kept.keep(Self.done(permit: Self.permit.text, expires: Self.permit.expires))
        // The app started again.
        XCTAssertEqual(KeptProofs(store: FileKeptProofStore(directory: directory), backend: nil).permit(at: Self.before), Self.permit)
        let file = try XCTUnwrap(store.file)
        XCTAssertEqual(try file.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        let saved = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        XCTAssertEqual(Set(saved.keys), ["shortID", "platform", "account", "ordinal", "lastCardProof", "cardImageVersion", "facePermit", "recordSeq"])
        XCTAssertEqual(saved["recordSeq"] as? Int, 1)
        #if !targetEnvironment(simulator)
        XCTAssertEqual(try file.resourceValues(forKeys: [.fileProtectionKey]).fileProtection, .completeUntilFirstUserAuthentication)
        #endif
        kept.forget()
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    func testTheNextCardProofReplacesThePermitAndOneWithoutAMomentLeavesNone() {
        let kept = KeptProofs(store: MemoryKeptProofStore(), backend: nil)
        kept.keep(Self.done(permit: Self.permit.text, expires: Self.permit.expires))
        kept.keep(Self.done(permit: "2.139.1795330000.1803141000.7b7b", expires: 1_803_141_000, accounts: [CardProofFlow.Account(platform: "threads", username: "bob")], shortID: "A1B2C3D4E5"))
        XCTAssertEqual(kept.permit(at: Self.before)?.text, "2.139.1795330000.1803141000.7b7b")
        // The same card again, the answer with a permit of no known moment (a site that signs none): the record ended the one before.
        kept.keep(Self.done(permit: "1795321800.6a6a", expires: nil, accounts: [CardProofFlow.Account(platform: "threads", username: "bob")], shortID: "A1B2C3D4E5"))
        XCTAssertNil(kept.permit(at: Self.before))
        XCTAssertNotNil(kept.proof)
        // Everything withdrawn: nothing kept, no permit.
        kept.keep(Self.done(permit: Self.permit.text, expires: Self.permit.expires))
        kept.keep(Self.done(permit: Self.permit.text, expires: Self.permit.expires, accounts: []))
        XCTAssertNil(kept.proof)
        XCTAssertNil(kept.permit(at: Self.before))
    }

    func testAPermitWhoseMomentHasComeIsDeletedAndTheIslandProofStays() {
        let store = MemoryKeptProofStore()
        let kept = KeptProofs(store: store, backend: nil)
        kept.keep(Self.done(permit: Self.permit.text, expires: Self.permit.expires))
        XCTAssertNil(kept.permit(at: Date(timeIntervalSince1970: 1_803_139_200)))
        XCTAssertNil(store.proof?.facePermit)
        XCTAssertEqual(store.proof?.shortID, "7K2Q9FM4XD")
        XCTAssertNil(kept.permit(at: Self.before), "not back a moment earlier")
    }

    func testAPermitTheServerTakesNoMoreIsDeletedButNotALaterOne() {
        let store = MemoryKeptProofStore()
        let kept = KeptProofs(store: store, backend: nil)
        kept.keep(Self.done(permit: "2.139.1795330000.1803141000.7b7b", expires: 1_803_141_000))
        kept.dropPermit(Self.permit)
        XCTAssertNotNil(kept.permit(at: Self.before))
        kept.dropPermit(KeptProof.Permit(text: "2.139.1795330000.1803141000.7b7b", expires: 1_803_141_000))
        XCTAssertNil(store.proof?.facePermit)
        XCTAssertNotNil(store.proof)
    }

    func testWhatTheServerSaysOfTheCardAndAFaceChosenLeaveThePermit() async {
        var with = Self.alice
        with.facePermit = Self.permit
        let pages = Pages(.success(Pages.cards([["account": "alice", "ordinal": 128, "last_card_proof": "2026-12-01", "face": NSNull(), "card_image_version": "0123456789ab", "proofs_today": 0]])))
        let kept = KeptProofs(store: MemoryKeptProofStore(with), backend: pages)
        let refreshed = await kept.refresh()
        XCTAssertEqual(refreshed, .kept)
        kept.chose(shortID: "7K2Q9FM4XD", ordinal: 128, face: KeptProof.Face(code: "black-bear", name: "台灣黑熊", credit: "島民證明"), version: "fedcba987654", image: nil)
        XCTAssertEqual(kept.proof?.facePermit, Self.permit)
        XCTAssertEqual(kept.proof?.lastCardProof, "2026-12-01")
    }

    /// Nothing that describes the permit, or what holds it, has its text: a line of a log or a crash report made of them has none.
    func testNothingThatDescribesThePermitHasItsText() {
        var with = Self.alice
        with.facePermit = Self.permit
        var dumped = ""
        dump(with, to: &dumped)
        for text in ["\(Self.permit)", String(describing: with), String(reflecting: with), dumped, String(describing: Optional(Self.permit))] {
            XCTAssertFalse(text.contains("6a6a"), text)
            XCTAssertFalse(text.contains("1795327200"), text)
        }
    }

    func testEverythingWithdrawnAndNothingIsKept() {
        let store = MemoryKeptProofStore(Self.alice)
        let kept = KeptProofs(store: store, backend: nil)
        XCTAssertFalse(kept.keep(Self.done([])))
        XCTAssertNil(kept.proof)
        XCTAssertNil(store.proof)
    }

    // MARK: The screen

    private func state(_ today: Day = Day(2026, 11, 18), reminder: HomeReminder = HomeReminder(), paused: Bool = false) -> Screens.HomeState {
        Screens.HomeState(pauseReason: paused ? .maintenance : nil, reminder: reminder, today: today)
    }

    func testWithoutAProofTheHomeScreenIsTheIntroduction() throws {
        let screen = screens.home(nil, state())
        guard case .intro(let intro) = screen.home else { return XCTFail("not the introduction") }
        XCTAssertEqual(intro.title, ["在 Threads 上", "證明你是台灣人"])
        XCTAssertEqual(intro.need, "需要自然人憑證的實體卡片和 PIN 碼")
        XCTAssertEqual(intro.pages.map(\.action), [.openFAQ, .openTerms, .openPrivacy])
        XCTAssertEqual(intro.picture.link, "iamreal.tw/p/7K2Q9FM4XD")
        XCTAssertEqual(screen.buttons.map(\.label), ["取得我的島民證明"])
        XCTAssertEqual(screen.buttons.first?.action, .start(.get))
        XCTAssertNil(screen.place)
        XCTAssertEqual(screen.under.count, 2)
        XCTAssertNotNil(screen.settings)
    }

    func testStoppedCardProofsAndTheMessageIsInThePlaceOfTheButton() {
        let screen = screens.home(nil, state(paused: true))
        XCTAssertEqual(screen.buttons, [])
        XCTAssertTrue(screen.texts.contains(copy("before.paused")))
    }

    func testAProofKeptIsShownWithHowLongAgo() {
        let screen = screens.home(Self.alice, state(Day(2026, 11, 18), reminder: HomeReminder(on: true, day: Day(2027, 2, 8))))
        guard case .kept(let kept) = screen.home else { return XCTFail("not the card") }
        XCTAssertEqual(kept.checked, "上次用自然人憑證簽署：12 天前")
        XCTAssertFalse(kept.stale)
        XCTAssertEqual(kept.card.action, .openProof)
        // VoiceOver is told all the card writes: the sentence, the ordinal and the day (#923).
        XCTAssertEqual(kept.card.spoken, "島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 128 張。2026-11-06 簽署。")
        XCTAssertEqual(screen.top?.label, "分享到 Threads")
        XCTAssertEqual(screen.top?.action, .shareOn("threads"))
        XCTAssertEqual(screen.beside?.action, .share)
        XCTAssertEqual(kept.rows.map(\.button.label), ["換一張卡面", "更新島民證明", "放到 Threads 個人檔案上", "提醒我更新"])
        XCTAssertEqual(kept.rows[1].button.action, .start(.update))
        XCTAssertEqual(kept.rows.map(\.value), [nil, nil, nil, "2027-02-08"])
        XCTAssertEqual(screens.home(Self.alice, state(Day(2026, 11, 6))).home.flatMap { if case .kept(let k) = $0 { k.checked } else { nil } }, "上次用自然人憑證簽署：今天")
    }

    func testMoreThanThreeMonthsAndUpdatingIsTheMainButton() {
        let screen = screens.home(Self.alice, state(Day(2027, 2, 14)))
        guard case .kept(let kept) = screen.home else { return XCTFail("not the card") }
        XCTAssertTrue(kept.stale)
        XCTAssertEqual(kept.checked, "上次用自然人憑證簽署是 100 天前，超過建議的三個月")
        XCTAssertNil(screen.top)
        XCTAssertEqual(screen.buttons.map(\.label), ["更新島民證明"])
        XCTAssertEqual(kept.rows.map(\.button.label), ["分享到 Threads", "換一張卡面", "放到 Threads 個人檔案上", "提醒我更新"])
        XCTAssertEqual(kept.rows.last?.value, "沒開")
        // On, and its day passed with no next one yet: nothing on the right.
        guard case .kept(let passed) = screens.home(Self.alice, state(reminder: HomeReminder(on: true))).home else { return XCTFail() }
        XCTAssertEqual(passed.rows.last?.value, nil)
        // Ninety days is still within.
        guard case .kept(let ninety) = screens.home(Self.alice, state(Day(2027, 2, 4))).home else { return XCTFail() }
        XCTAssertFalse(ninety.stale)
    }

    /// Until it is answered, whether to turn the reminder on is asked in the place of its row (#736, 定了的, 5).
    func testTheReminderIsAskedAboutInThePlaceOfItsRow() {
        let screen = screens.home(Self.alice, state(reminder: HomeReminder(ask: true)))
        guard case .kept(let kept) = screen.home else { return XCTFail("not the card") }
        XCTAssertEqual(kept.ask?.texts, ["三個月後提醒你更新島民證明？", "開啟提醒", "不用"])
        XCTAssertEqual(kept.ask?.yes.action, .answerReminder(open: true))
        XCTAssertEqual(kept.ask?.no.action, .answerReminder(open: false))
        XCTAssertEqual(kept.rows.map(\.button.label), ["換一張卡面", "更新島民證明", "放到 Threads 個人檔案上"])
        XCTAssertEqual(screen.top?.label, "分享到 Threads", "the screen's main button stays")
        guard case .kept(let answered) = screens.home(Self.alice, state()).home else { return XCTFail("not the card") }
        XCTAssertNil(answered.ask)
        XCTAssertEqual(answered.rows.last?.texts, ["提醒我更新", "沒開"])
    }

    func testACertificateThatEndsFirstIsSaidOnce() {
        for reminder in [HomeReminder(ask: true, expires: "E"), HomeReminder(on: true, day: Day(2027, 2, 8), expires: "E")] {
            XCTAssertEqual(screens.home(Self.alice, state(reminder: reminder)).texts.filter { $0 == "E" }.count, 1)
        }
    }

    /// No island proof kept and the reminder on: its row is under the introduction; off, there is none, and nothing is asked.
    func testTheIntroductionHasTheReminderOnlyWhileItIsOn() {
        let on = screens.home(nil, state(reminder: HomeReminder(on: true, day: Day(2027, 2, 8))))
        XCTAssertEqual(Array(on.texts.suffix(6)), ["提醒我更新", "2027-02-08", appCopy("home.not_official"), "常見問題", "使用條款", "隱私權說明"])
        for reminder in [HomeReminder(), HomeReminder(ask: true)] {
            let off = screens.home(nil, state(reminder: reminder))
            XCTAssertFalse(off.texts.contains("提醒我更新"))
            XCTAssertFalse(off.texts.contains(appCopy("home.remind_ask")))
        }
    }

    func testSharingTheKeptProof() {
        let text = screens.shared(Self.alice, page: URL(string: "https://iamreal.tw/p/7K2Q9FM4XD")!)
        XCTAssertEqual(text, copy("done.share_text", ["platform": "Threads", "account": "@alice", "ordinal": "128"]) + "\nhttps://iamreal.tw/p/7K2Q9FM4XD?v=0123456789ab")
    }

    func testTheSettingsHaveTheProofsRowsOnlyWhenOneIsKept() {
        let reminders = ReminderScreens(appCopy: appCopy)
        XCTAssertNil(reminders.settings(version: "dev").proof)
        let proof = reminders.settings(version: "dev", kept: Self.alice).proof
        XCTAssertEqual(proof?.title, "這支手機記著的島民證明")
        XCTAssertEqual(proof?.switchAccount, "把島民證明改到別的 Threads 帳號")
        XCTAssertEqual(proof?.withdraw, "停用 @alice 的島民證明")
        XCTAssertEqual(proof?.forget, "讓這支手機忘記這張島民證明")
    }

    /// The same screen as the card proof's, with the same way to the home screen (card-proof.md, 6. 掛上去, app).
    func testTheKeptProofsHangingIsTheCardProofsScreen() {
        let screen = screens.hangKept(Self.alice, copied: false)
        XCTAssertNil(screen.place)
        XCTAssertEqual(screen.buttons, [Button(label: "完成", action: .restart)])
        XCTAssertTrue(screen.texts.contains { $0.contains("7K2Q9FM4XD") })
    }

    /// Right after a card proof: that it is done, over the card; to share it, over the button. Nothing of it otherwise.
    func testRightAfterACardProofItSaysItIsDone() throws {
        for (did, title) in [(Screens.Finished.got, "你的島民證明完成了"), (.updated, "島民證明更新好了"), (.switched, "島民證明改到 @alice 了")] {
            var state = state(Day(2026, 11, 6))
            state.finished = Screens.JustFinished(did: did, on: Day(2026, 11, 6))
            state.cardLands = true
            let screen = screens.home(Self.alice, state)
            guard case .kept(let kept) = screen.home else { return XCTFail("not the card") }
            XCTAssertEqual(kept.finished, HomeFinished(title: title, share: "分享給朋友，讓更多人知道島民證明。", cardLands: true))
            XCTAssertEqual(Array(screen.texts.prefix(5)), [title, try XCTUnwrap(kept.card.spoken), "上次用自然人憑證簽署：今天", "分享給朋友，讓更多人知道島民證明。", "分享到 Threads"])
            try CopyDocument.load().check(screen)
        }
        // The app still open the next day: no longer.
        var later = state(Day(2026, 11, 7))
        later.finished = Screens.JustFinished(did: .got, on: Day(2026, 11, 6))
        guard case .kept(let nextDay) = screens.home(Self.alice, later).home else { return XCTFail("not the card") }
        XCTAssertNil(nextDay.finished)
        guard case .kept(let usual) = screens.home(Self.alice, state(Day(2026, 11, 6))).home else { return XCTFail("not the card") }
        XCTAssertNil(usual.finished)
    }

    func testDaysAreCountedByTheCalendar() {
        XCTAssertEqual(Screens.days(since: "2026-11-06", to: Day(2026, 11, 18)), 12)
        XCTAssertEqual(Screens.days(since: "2026-02-28", to: Day(2026, 3, 1)), 1)
        XCTAssertEqual(Screens.days(since: "2026-12-03", to: Day(2026, 12, 2)), 0)
        XCTAssertNil(Screens.days(since: "not a day", to: Day(2026, 12, 2)))
    }
}

/// The kept proof where writing, or deleting, fails until it is told not to, as a full or failing disk would (#1299).
final class FailingKeptProofStore: KeptProofStore {
    var proof: KeptProof?
    var savesFail = false
    var deletesFail = false
    init(_ proof: KeptProof?) { self.proof = proof }
    func load() -> KeptProof? { proof }
    func save(_ proof: KeptProof) { if !savesFail { self.proof = proof } }
    func forget() { if !deletesFail { proof = nil } }
}
