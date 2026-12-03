import Foundation

/// What the cardholder set out to do when a card proof started (#736,
/// 定了的, 9 to 14; design/copy/card-proof.md, app 的來意和步數). It decides
/// which screens the card proof has, and what step 4 opens as.
enum Intent: Equatable {
    /// 取得我的島民證明 of the home screen.
    case get
    /// 更新島民證明 of the home screen.
    case update
    /// 把島民證明改到別的 Threads 帳號 of the settings.
    case switchAccount
    /// 停用 @alice 的島民證明 of the settings.
    case withdraw
    /// 用自然人憑證簽署後換上 of the page of faces: an update, and the face is chosen once it is done.
    case face(String)

    /// The card proof updates what the card declares: no step 4 for a card that declares an account.
    var updates: Bool {
        switch self {
        case .update, .face: return true
        case .get, .switchAccount, .withdraw: return false
        }
    }
}

/// The screens one card proof goes through, and where in them it is: the
/// intent's, until the card's accounts and the list chosen say otherwise.
struct Route: Equatable {
    /// Step 4 of this card proof, once the card's state is known.
    enum Accounts: Equatable {
        /// An update goes past it.
        case skipped
        /// It shows what the card declares, and what can be done with it.
        case declared
        /// The card declares nothing: the fields to fill, whatever the intent was.
        case fill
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
    var accounts: Accounts?
    var outcome: Outcome?

    init(_ intent: Intent) { self.intent = intent }

    var screens: [Screen.Step] {
        let skipped = accounts.map { $0 == .skipped } ?? intent.updates
        // An update the server recorded as a change counts as one, though it went past step 4 (card-proof.md, 照後端記成什麼算).
        let before: [Screen.Step] = [.read, .pin] + (skipped && outcome != .changed ? [] : [.accounts]) + [.confirm]
        switch outcome ?? expected(skipped: skipped) {
        case .changed: return before + [.yours, .hang]
        case .unchanged: return before + [.yours]
        case .withdrawn: return before
        }
    }

    /// What the record is expected to do, before step 5 says it.
    private func expected(skipped: Bool) -> Outcome {
        if skipped { return .unchanged }
        return intent == .withdraw && accounts != .fill ? .withdrawn : .changed
    }

    /// "第 2 步，共 6 步" above a screen.
    struct Place: Equatable {
        var step: Int
        var of: Int
    }

    /// The step says above itself what the card proof is for (`Screen.underWay`), so that a screen every card proof has does not
    /// look like another's: one begun in the settings, until the accounts; the confirmation says it itself. One for
    /// another face (#902), on the confirmation too, which says nothing of a face: every step before the card signs.
    func saysPurpose(on step: Screen.Step) -> Bool {
        let before = step == .read || step == .pin || (step == .accounts && accounts != .fill)
        if case .face = intent { return before || step == .confirm }
        guard intent == .switchAccount || intent == .withdraw else { return false }
        return before
    }

    /// Where `step` is in the card proof; nil for a screen that is none of its steps.
    func place(of step: Screen.Step) -> Place? {
        let screens = screens
        // The limit of a day is said on step 4, also in an update, which has no step 4 of its own (card-proof.md, 今天已經到了一天的上限).
        let index = screens.firstIndex(of: step) ?? (step == .accounts ? screens.firstIndex(of: .confirm) : nil)
        return index.map { Place(step: $0 + 1, of: screens.count) }
    }
}
