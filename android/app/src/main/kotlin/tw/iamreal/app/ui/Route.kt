package tw.iamreal.app.ui

import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.Platforms

/**
 * The screens of a card proof (design/copy/card-proof.md), and the home screen it begins at and comes back to. Which of
 * them a card proof goes through is its [Purpose]'s and the card's to say ([place]). After the submission, one thing a
 * screen: the card and its face (你的島民證明), then the link on the profile (放到 Threads 個人檔案).
 */
internal enum class Step {
    HOME, READ, PIN, ACCOUNTS, CONFIRM, PROGRESS, FACES, HANG,

    /** Everything withdrawn, and the server recorded otherwise than the confirmation said: the sentence, and what was recorded. */
    WITHDRAWN;

    /** After the submission: the card proof is recorded, and nothing of the card is kept. */
    val submitted: Boolean get() = this == FACES || this == HANG || this == WITHDRAWN
}

/** What the cardholder came for: the button pressed on the home screen, in the settings, or on the page of faces (#736, 定了的, 9 to 14, 22). */
internal sealed interface Purpose {
    /** 取得我的島民證明. */
    data object Get : Purpose

    /** 更新島民證明: the account as it is. */
    data object Update : Purpose

    /** 把島民證明改到別的 Threads 帳號 of the settings. */
    data object Switch : Purpose

    /** 停用 @alice 的島民證明 of the settings. */
    data object Withdraw : Purpose

    /**
     * 更新島民證明後換上 of the page of faces: an update, the face [code] chosen right after it, with its permit. [name] and
     * [thumbnail] as the list has them, for what its steps say above themselves ([underWay]).
     */
    data class Face(val code: String, val name: String = "", val thumbnail: String? = null) : Purpose
}

/**
 * What a card proof is to change, said above its steps ([underWay]): its [purpose], and, of one begun in the settings, the
 * [account] the card declares, as written (`@alice`); of one for another face, the face is the purpose's.
 */
internal data class UnderWay(val purpose: Purpose, val account: String)

/** The step is before the card signs: every screen of a card proof up to the confirmation. */
private fun beforeSigning(step: Step) = step == Step.READ || step == Step.PIN || step == Step.ACCOUNTS || step == Step.CONFIRM

/**
 * What [step] says above itself that this card proof is for, so that a screen every card proof has does not look like another's:
 * from the settings until the accounts, the confirmation saying it itself. [status]: the card's, once it is read; its account is
 * said rather than the one [kept], and nothing when the card cannot do it: no account, the day's limit, no switch left.
 */
internal fun underWay(step: Step, purpose: Purpose, kept: String?, status: CardProof.Status?): UnderWay? {
    // For another face (#902), on the confirmation too, which says nothing of a face; a card with no account chooses none.
    if (purpose is Purpose.Face) {
        val declares = status == null || status.slots.any { it.current != null }
        return if (beforeSigning(step) && status?.dailyLimit != true && declares && purpose.name.isNotEmpty()) UnderWay(purpose, "") else null
    }
    if (purpose != Purpose.Switch && purpose != Purpose.Withdraw) return null
    if (step != Step.READ && step != Step.PIN && step != Step.ACCOUNTS) return null
    if (status?.dailyLimit == true) return null
    val threads = Platforms.THREADS.platform
    val slot = status?.slots?.find { it.platform == threads }
    if (purpose == Purpose.Switch && slot?.switchesLeft == 0) return null
    val account = if (status == null) kept else slot?.current
    return account?.let { UnderWay(purpose, Platforms.handle(threads, it)) }
}

/** The last screen of a card proof, by what it does to the card's list. */
internal enum class Ending {
    /** Everything withdrawn: nothing to show or hang. */
    CONFIRM,

    /** No account is new or changed: the link on the profile is the same. */
    FACES,

    /** An account is new or changed. */
    HANG,
}

/** "第 [step] 步，共 [steps] 步". */
internal class Place(val step: Int, val steps: Int)

/** The account is typed before the PIN: a first island proof, and another account (design/copy/card-proof.md, "app：只感應一次"). */
internal fun fillsFirst(purpose: Purpose): Boolean = purpose == Purpose.Get || purpose == Purpose.Switch

/**
 * Whether what the list the card signed does, as the card stands, is what the cardholder pressed: then the confirmation is next;
 * otherwise the accounts, as the card has them (design/copy/card-proof.md, "app：只感應一次", 來意和步數). [ending] and [rows]: of
 * that list's consequence. [kept]: the account the phone remembers, which 停用 @alice 的島民證明 named. Looked at by what the
 * card has now, not by the kind alone: a card that withdrew its account and declares another is a switch by the record rules
 * (spec/record.md), and has no account to change.
 */
internal fun asPressed(purpose: Purpose, ending: Ending, rows: List<CardProof.Row>, kept: String?): Boolean = when (purpose) {
    // The account as it is.
    Purpose.Update, is Purpose.Face -> ending == Ending.FACES
    // A card without an account, or the one typed is the one it has.
    Purpose.Get -> ending != Ending.CONFIRM && rows.all { it.current == null || it.kind == "refresh" }
    Purpose.Switch -> rows.any { it.kind == "switch" && it.current != null }
    // The card having another account than the one named is not what was pressed.
    Purpose.Withdraw -> ending == Ending.CONFIRM && rows.all { it.kind != "withdraw" || it.current == kept }
}

/**
 * Where [step] is on its way, or null for a screen that is out of the count. Until the confirmation, the way is as long as
 * [purpose] makes it: 6 where the account is typed first, 4 for an update, 3 for a withdrawal. The accounts shown once the
 * card's state is known are the same step 1 of those 6; of an update and a withdrawal one step more, the third,
 * and the way goes on as a first island proof's unless the card is at the day's limit, or a withdrawal finds an account to
 * withdraw ([declares]). From the confirmation on, [ending] says where it ends, and [throughAccounts] whether the accounts
 * were a screen of it. [thirdTap]: the PIN is for the list chosen on the accounts, and counts as the same step as theirs where they come after it.
 */
internal fun place(step: Step, purpose: Purpose, throughAccounts: Boolean, ending: Ending?, declares: Boolean, dailyLimit: Boolean, thirdTap: Boolean = false): Place? {
    val short = !fillsFirst(purpose)
    val whole = when {
        !short -> WHOLE
        purpose == Purpose.Withdraw -> WITHDRAWAL
        else -> SHORT
    }
    // An update the server recorded as another account is counted as one, though the accounts were no screen of it.
    val confirm = if (!short || throughAccounts || ending == Ending.HANG) 4 else 3
    val last = when (ending) {
        Ending.CONFIRM -> confirm
        Ending.FACES -> confirm + 1
        Ending.HANG, null -> confirm + 2
    }
    // The accounts of an update or a withdrawal, which goes on from there as a first island proof does, and the PIN after them.
    val accounts = Place(3, if (dailyLimit || purpose == Purpose.Withdraw && declares) SHORT else WHOLE)
    return when (step) {
        Step.HOME, Step.WITHDRAWN -> null
        Step.READ -> if (short) Place(2, whole) else Place(3, WHOLE)
        Step.PIN -> when {
            !short -> Place(2, WHOLE)
            thirdTap -> accounts
            else -> Place(1, whole)
        }
        Step.ACCOUNTS -> if (short) accounts else Place(1, WHOLE)
        Step.CONFIRM, Step.PROGRESS -> Place(confirm, last)
        Step.FACES -> Place(confirm + 1, last)
        Step.HANG -> Place(confirm + 2, last)
    }
}

private const val WHOLE = 6
private const val SHORT = 4
private const val WITHDRAWAL = 3

/** The screen the accounts open as: what was pressed in the settings, where [view] offers it; otherwise as the card is. */
internal fun accountsModeOf(purpose: Purpose, view: Messages.AccountsView): AccountsMode = when {
    view !is Messages.DeclaredView -> AccountsMode.OPEN
    purpose == Purpose.Switch && view.switchAccount != null -> AccountsMode.SWITCH
    purpose == Purpose.Withdraw && view.withdraw != null -> AccountsMode.WITHDRAW
    else -> AccountsMode.OPEN
}
