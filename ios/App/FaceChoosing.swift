import Foundation

/// Choosing a face, with the permit a card proof's answer gave
/// (design/copy/card-proof.md, 你的島民證明和卡面). In the row of
/// 你的島民證明, a face pressed is the one chosen (#879), shown at once, and
/// `card-face` is sent on its own. On the page of faces, only `use` chooses
/// (#1001). As the web's `src/ui/face-choosing.ts`:
///
///   - Only the face the presses stop at is sent: a press waits `quiet` for
///     another one. One request at a time; a face pressed while one is on
///     its way is sent after it.
///   - 下一步 does not wait for the presses to stop: `settle` sends what is
///     left to send and waits until the server has the face shown. Nor does
///     the app leaving the front: `leaving`.
///   - Not chosen: the card is the one the server has, asked again, as a
///     request that was not answered may have been carried out; not when the
///     permit is over, as nothing was. While the server does not say either
///     (`unsure`), the card is the last one known, and `settle` asks again:
///     the home screen never shares the link of the face before.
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

    /// How long the presses must have stopped before the face is sent: of
    /// the 30 requests a minute `card-face` takes (worker/wrangler.jsonc, the limits).
    static let quiet: UInt64 = 2_000_000_000

    /// The face pressed that the server does not have as the card's yet.
    private(set) var picked: String?
    /// Why the last request failed, while the server has not said which face the card has since.
    private var unsure: NotChosen?
    private let card: Options
    private let quiet: UInt64
    private var waiting: Task<Void, Never>?
    private var sending: Task<Void, Never>?
    private var failures = 0
    /// The app left the front with a face pressed and another on its way: the one pressed goes right after it.
    private var left = false

    init(_ card: Options, quiet: UInt64 = FaceChoosing.quiet) {
        self.card = card
        self.quiet = quiet
    }

    /// A face pressed is not the card's yet.
    var pending: Bool { picked != nil || sending != nil }

    /// The server has the face shown, and has said so: the link shared from here is of it.
    var settled: Bool { !pending && unsure == nil }

    /// The face `code` pressed: it is the one chosen.
    func pick(_ code: String) {
        letGo()
        left = false
        if code == card.face(), sending == nil, unsure == nil { return card.changed() }
        guard card.permitted() else { return fail(.expired, code) }
        picked = code
        wait()
        card.changed()
    }

    /// 換成這一張 of the page of faces: `code` is the one chosen, sent at once and waited for as `settle` does.
    func use(_ code: String) async -> Bool {
        letGo()
        picked = code
        return await settle()
    }

    /// Sends what is left to send, at once, and waits until the server has
    /// the face shown. False when it did not become the card's: `notChosen` was told why.
    func settle() async -> Bool {
        let before = failures
        while !settled, failures == before { await send().value }
        return failures == before
    }

    /// The app is not in front any more: the face pressed is sent now.
    func leaving() {
        guard picked != nil else { return }
        left = sending != nil
        _ = send()
    }

    private func wait() {
        waiting?.cancel()
        waiting = Task { [weak self, quiet] in
            try? await Task.sleep(nanoseconds: quiet)
            guard !Task.isCancelled, let self, self.picked != nil else { return }
            _ = self.send()
        }
    }

    /// No face pressed is left to send.
    private func letGo() {
        waiting?.cancel()
        picked = nil
    }

    private func fail(_ why: NotChosen, _ code: String) {
        failures += 1
        letGo()
        card.notChosen(why, code)
    }

    /// The request on its way, or the one for the face pressed. Not given up when the screens go: what it does is kept.
    private func send() -> Task<Void, Never> {
        if let sending { return sending }
        waiting?.cancel()
        let code = picked
        let task = Task {
            if let code { await self.send(code) } else { await self.askAgain() }
            self.sending = nil
            // Pressed while this one was on its way: the card's again, or the next to send.
            if self.unsure == nil, self.picked == self.card.face() { self.letGo() }
            if self.picked != nil { if self.left { _ = self.send() } else { self.wait() } }
            self.left = false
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
            // Another pressed meanwhile: that one is the one wanted.
            fail(.expired, picked ?? code)
        } catch {
            let failure = error as? BackendFailure
            let why = NotChosen.failed(code: failure?.code ?? "network", requestID: failure?.requestID)
            unsure = why
            if await card.ask() { unsure = nil }
            // It was carried out after all, or another was pressed since: nothing to tell.
            if picked == code, unsure != nil || card.face() != code { fail(why, code) }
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
