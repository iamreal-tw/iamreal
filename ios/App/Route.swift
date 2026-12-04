import Foundation

/// What the cardholder set out to do when a card proof started (#736,
/// 定了的, 9 to 14; design/copy/card-proof.md, app：只感應一次). It decides
/// which screens the card proof has, and the list the card signs.
enum Intent: Equatable {
    /// 取得我的島民證明 of the home screen.
    case get
    /// 更新島民證明 of the home screen.
    case update
    /// 把島民證明改到別的 Threads 帳號 of the settings.
    case switchAccount
    /// 停用 @alice 的島民證明 of the settings.
    case withdraw
    /// 更新島民證明後換上 of the page of faces: an update, and the face is chosen once it is done.
    case face(String)

    /// The account is typed before the PIN: a first island proof, and another account (design/copy/card-proof.md, app：只感應一次).
    var fillsFirst: Bool {
        switch self {
        case .get, .switchAccount: return true
        case .update, .withdraw, .face: return false
        }
    }

    /// Whether what the list the card signed does, as the card stands, is
    /// what the cardholder pressed: then the confirmation is next;
    /// otherwise the accounts, as the card has them (design/copy/card-proof.md,
    /// app：只感應一次, 來意和步數). `kept`: the account the phone remembers,
    /// which 停用 @alice 的島民證明 named. Looked at by what the card has
    /// now, not by the kind alone: a card that withdrew its account and
    /// declares another is a switch by the record rules (spec/record.md),
    /// and has no account to change.
    func isWhatWasPressed(_ consequence: CardProofFlow.Consequence, kept: String?) -> Bool {
        let (outcome, rows) = (Screens.outcome(consequence), consequence.rows)
        switch self {
        // The account as it is.
        case .update, .face: return outcome == .unchanged
        // A card without an account, or the one typed is the one it has.
        case .get: return outcome != .withdrawn && rows.allSatisfy { $0.current == nil || $0.kind == "refresh" }
        case .switchAccount: return rows.contains { $0.kind == "switch" && $0.current != nil }
        // The card having another account than the one named is not what was pressed.
        case .withdraw: return outcome == .withdrawn && rows.allSatisfy { $0.kind != "withdraw" || $0.current == kept }
        }
    }
}

/// Where the screens of one card proof are in it: as long as the intent
/// makes it, until the card's accounts and the list chosen say otherwise
/// (design/copy/card-proof.md, app：只感應一次, 來意和步數).
struct Route: Equatable {
    /// The accounts as the card has them, once they are a screen of this
    /// card proof: what it does was not what was pressed, or 上一步 of the
    /// confirmation.
    enum Accounts: Equatable {
        /// What the card declares, and what can be done with it.
        case declared
        /// The card declares nothing: the fields to fill, whatever the intent was.
        case fill
        /// The card is at the limit of a day: the card proof goes no further.
        case limit
    }

    /// What the record does to the card's accounts: as step 5 says it, then as the server recorded it.
    enum Outcome: Equatable {
        /// An account is new or changed: its link is to be put on the profile.
        case changed
        case unchanged
        /// No account is left: no card to show, no link to hang.
        case withdrawn
    }

    let intent: Intent
    /// Nil until the card's state is known, and when the confirmation comes right after it.
    var accounts: Accounts?
    var outcome: Outcome?

    init(_ intent: Intent) { self.intent = intent }

    /// "第 2 步，共 6 步" above a screen.
    struct Place: Equatable {
        var step: Int
        var of: Int
    }

    /// The step says above itself what the card proof is for (`Screen.underWay`), so that a screen every card proof has does not
    /// look like another's: one begun in the settings, until the accounts; the confirmation says it itself. One for
    /// another face (#902), on the confirmation too, which says nothing of a face: every step up to it.
    func saysPurpose(on step: Screen.Step) -> Bool {
        let before = step == .pin || step == .read || (step == .accounts && accounts != .fill)
        if case .face = intent { return before || step == .confirm }
        guard intent == .switchAccount || intent == .withdraw else { return false }
        return before
    }

    /// The screens of a first island proof, and of another account; of an update; of a withdrawal.
    private static let (whole, short, withdrawal) = (6, 4, 3)

    /// Where `step` is in the card proof; nil for a screen that is none of
    /// its steps. The accounts as the card has them are the same step 1 of
    /// 6 where they were typed first; of an update and a withdrawal one
    /// step more, the third, and the way goes on as a first island proof's
    /// unless the card is at the day's limit, or a withdrawal finds an
    /// account to withdraw. From the confirmation on, `outcome` says where
    /// it ends.
    func place(of step: Screen.Step) -> Place? {
        let first = intent.fillsFirst
        let all = first ? Self.whole : intent == .withdraw ? Self.withdrawal : Self.short
        // An update the server recorded as a change counts as one, though the accounts were no screen of it (card-proof.md, 照後端記成什麼算).
        let confirm = first || accounts != nil || outcome == .changed ? 4 : 3
        let last: Int
        switch outcome {
        case .withdrawn: last = confirm
        case .unchanged: last = confirm + 1
        case .changed, nil: last = confirm + 2
        }
        switch step {
        case .pin:
            if first { return Place(step: 2, of: all) }
            // After the accounts as the card has them, for the list chosen there: their step, not the one before it.
            return accounts == nil ? Place(step: 1, of: all) : place(of: .accounts)
        case .read: return Place(step: first ? 3 : 2, of: all)
        case .accounts:
            if first { return Place(step: 1, of: Self.whole) }
            return Place(step: 3, of: accounts == .limit || (intent == .withdraw && accounts != .fill) ? Self.short : Self.whole)
        case .confirm: return Place(step: confirm, of: last)
        case .yours: return Place(step: confirm + 1, of: last)
        case .hang: return Place(step: confirm + 2, of: last)
        case .unavailable, .home, .faces, .withdrawn: return nil
        }
    }
}
