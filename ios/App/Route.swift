import Foundation

/// What the cardholder set out to do when a card proof started (#736,
/// 定了的, 9 to 14; design/copy/card-proof.md, app：只感應一次). It decides
/// which screens the card proof has, and the list the card signs.
enum Intent: Equatable {
    /// 取得我的島民證明 of the home screen.
    case get
    /// The same with a new card, from 換了新的自然人憑證 or 這是另一張自然人憑證: the phone keeps the old card's until it is done.
    case newCard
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
        case .get, .newCard, .switchAccount: return true
        case .update, .withdraw, .face: return false
        }
    }

    /// An update, which is made public as the card signs when the card is as the screen said.
    var isUpdate: Bool {
        switch self {
        case .update, .face: return true
        case .get, .newCard, .switchAccount, .withdraw: return false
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
        case .get, .newCard: return outcome != .withdrawn && rows.allSatisfy { $0.current == nil || $0.kind == "refresh" }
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
    /// Whether the card had an account before this card proof, once its state is known.
    var had: Bool?
    /// The record was sent without a confirmation: an update, the card as the screen said.
    var direct = false

    init(_ intent: Intent) { self.intent = intent }

    /// "第 2 步，共 6 步" above a screen.
    struct Place: Equatable {
        var step: Int
        var of: Int
    }

    /// The step says above itself what the card proof is for (`Screen.underWay`), so that a screen every card proof has does not
    /// look like another's: one for another face (#902), on every step up to the confirmation, which says nothing of a face.
    func saysPurpose(on step: Screen.Step) -> Bool {
        guard case .face = intent else { return false }
        return step == .pin || step == .read || step == .confirm || (step == .accounts && accounts != .fill)
    }

    /// The screens up to the signing: 感應卡片, the account and the signing of a first island proof; the account and the
    /// signing of another account; the signing alone of the others.
    private var signing: Int {
        switch intent {
        case .get, .newCard: return 3
        case .switchAccount: return 2
        case .update, .withdraw, .face: return 1
        }
    }

    /// Where `step` is in the card proof; nil for a screen that is none of
    /// its steps. The accounts as the card has them are the same step 1 of
    /// 6 where they were typed first; of an update and a withdrawal one
    /// step more, the third, and the way goes on as a first island proof's
    /// unless the card is at the day's limit, or a withdrawal finds an
    /// account to withdraw. From the confirmation on, `outcome` says where
    /// it ends.
    func place(of step: Screen.Step) -> Place? {
        // An update is one screen: no steps to count. Not once the accounts as the card has them came up, which are another.
        if accounts == nil {
            switch intent {
            case .update, .face: return nil
            case .get, .newCard, .switchAccount, .withdraw: break
            }
        }
        let first = intent.fillsFirst
        // The accounts as the card has them are the step they were typed at, or one more after the signing.
        let accountsStep = first ? signing - 1 : signing + 1
        let confirm = (first || accounts == nil ? signing : accountsStep) + 1
        let had = self.had ?? accounts.map { $0 != .fill } ?? (intent != .get && intent != .newCard)
        // After the confirmation: choosing a face, where the card had no account; hanging the link, where an account is new to it.
        let after: Int
        switch outcome {
        case .withdrawn: after = 0
        case .unchanged where had: after = 0
        case nil where intent == .withdraw && accounts != .fill: after = 0
        case .unchanged, .changed, nil: after = had ? 1 : 2
        }
        let last = confirm + after
        switch step {
        case .card: return Place(step: 1, of: last)
        case .pin, .read:
            // After the accounts as the card has them, for the list chosen there: their step, not the one before it.
            return accounts == nil || first ? Place(step: signing, of: last) : Place(step: accountsStep, of: last)
        case .accounts: return Place(step: accountsStep, of: accounts == .limit && !first ? accountsStep : last)
        case .confirm: return Place(step: confirm, of: last)
        case .yours: return Place(step: confirm + 1, of: last)
        case .hang: return Place(step: last, of: last)
        case .unavailable, .home, .faces, .withdrawn, .newCard, .anotherCard: return nil
        }
    }
}
