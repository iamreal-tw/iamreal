import Foundation

/// Choosing a face, with the permit a card proof's answer gave
/// (design/copy/card-proof.md, 你的島民證明和卡面; #1001): `use` sends the
/// one chosen and waits until the server has it. Faces only previewed are
/// none of it.
///
/// Not chosen: the card is the one the server has, asked again, as a
/// request that was not answered may have been carried out; not when the
/// permit is over, as nothing was. While the server does not say either
/// (`unsure`), the card is the last one known, and `settle` asks again: the
/// home screen never shares the link of the face before.
@MainActor
final class FaceChoosing {
    /// Why the face pressed is not the card's.
    enum NotChosen: Equatable {
        /// The permit is over, or there was none: choosing takes a card proof.
        case expired
        /// Any other reason: the server's code, and the request's ID when it gave one.
        case failed(code: String, requestID: String?)
    }

    /// What it asks, and tells. None of it keeps the model.
    struct Options {
        /// The permit is there, and good by the phone's clock.
        var permitted: () -> Bool
        /// `card-face`: the version of the link preview with the face, nil when the answer had none.
        var choose: (String) async throws -> String?
        /// The server has the face, of this version: kept, before anything goes on.
        var chosen: (String, String?) -> Void
        /// The card asked of the server again (`card-page`), and kept: whether it said.
        var ask: () async -> Bool
        /// The code of the face the card has, as last known.
        var face: () -> String?
        /// What the screen shows changed.
        var changed: () -> Void
        /// The face pressed (its code) is not the card's, and why.
        var notChosen: (NotChosen, String) -> Void
    }

    /// The face being chosen: the server does not have it as the card's yet.
    private(set) var picked: String?
    /// Why the last request failed, while the server has not said which face the card has since.
    private var unsure: NotChosen?
    private let card: Options
    private var sending: Task<Void, Never>?
    private var failures = 0

    init(_ card: Options) { self.card = card }

    /// A face is being chosen.
    private var pending: Bool { picked != nil || sending != nil }

    /// The server has the face shown, and has said so: the link shared from here is of it.
    var settled: Bool { !pending && unsure == nil }

    /// 換成這一張, 選這張卡面: `code` is the one chosen, sent at once and waited for as `settle` does.
    func use(_ code: String) async -> Bool {
        picked = code
        return await settle()
    }

    /// Sends what is left to send, at once, and waits until the server has
    /// the face chosen. False when it did not become the card's: `notChosen` was told why.
    func settle() async -> Bool {
        let before = failures
        while !settled, failures == before { await send().value }
        return failures == before
    }

    private func fail(_ why: NotChosen, _ code: String) {
        failures += 1
        picked = nil
        card.notChosen(why, code)
    }

    /// The request on its way, or the one for the face chosen. Not given up when the screens go: what it does is kept.
    private func send() -> Task<Void, Never> {
        if let sending { return sending }
        let code = picked
        let task = Task {
            if let code { await self.send(code) } else { await self.askAgain() }
            self.sending = nil
            if self.unsure == nil, self.picked == self.card.face() { self.picked = nil }
            self.card.changed()
        }
        sending = task
        return task
    }

    private func send(_ code: String) async {
        guard card.permitted() else { return fail(.expired, code) }
        do {
            let version = try await card.choose(code)
            unsure = nil
            card.chosen(code, version)
        } catch let failure as BackendFailure where ["permit_expired", "permit_unknown", "permit_card"].contains(failure.code) {
            fail(.expired, code)
        } catch let failure as BackendFailure where failure.code == "not_eligible" {
            fail(.failed(code: failure.code, requestID: failure.requestID), code)
        } catch {
            let failure = error as? BackendFailure
            let why = NotChosen.failed(code: failure?.code ?? "network", requestID: failure?.requestID)
            unsure = why
            if await card.ask() { unsure = nil }
            // It was carried out after all: nothing to tell.
            if unsure != nil || card.face() != code { fail(why, code) }
        }
    }

    /// Nothing to send, but the server has not said which face the card has. It does not say now either, or it is another
    /// than the one shown: told why the last request failed, and nothing goes on with a card unseen.
    private func askAgain() async {
        guard let why = unsure else { return }
        let shown = card.face()
        if await card.ask() { unsure = nil }
        if picked == nil, unsure != nil || card.face() != shown { fail(why, shown ?? "") }
    }
}
