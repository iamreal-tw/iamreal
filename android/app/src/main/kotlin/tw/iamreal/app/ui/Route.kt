package tw.iamreal.app.ui

import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.home.KeptProof

/**
 * The screens of a card proof (design/copy/card-proof.md), and the home screen it begins at and comes back to. Which of
 * them a card proof goes through is its [Purpose]'s and the card's to say ([place]).
 */
internal enum class Step {
    HOME,

    /** The early-access code, before anything else of a card proof while the server asks for one (#1759). */
    EARLY_ACCESS,

    /** 換了新的自然人憑證, opened from the settings: what a new card means, before its card proof starts. */
    NEW_CARD,

    /** 感應卡片, the first of a first island proof: the card is read, without a PIN. */
    CARD,

    /** 用自然人憑證簽署: what is signed, and the PIN. */
    PIN,

    /** The same once its button was pressed: the tap, and what follows it. */
    READ,
    ACCOUNTS,

    /** 這是另一張自然人憑證: an update was signed by another card than the one of the island proof kept, and nothing was sent. */
    ANOTHER_CARD, REDACTED,
    CONFIRM, PROGRESS,

    /** What was recorded, where it is not what the confirmation said, before the way goes on. */
    RECORDED,

    /** 選一張卡面, for a card that had no account before. */
    FACES,

    /** 放到 Threads 個人檔案. */
    HANG,

    /** Everything withdrawn, and the server recorded otherwise than the confirmation said: the sentence, and what was recorded. */
    WITHDRAWN;

    /** After the submission: the card proof is recorded, and nothing of the card is kept. */
    val submitted: Boolean get() = this == RECORDED || this == FACES || this == HANG || this == WITHDRAWN
}

/** What the cardholder came for: the button pressed on the home screen, in the settings, or on the page of faces (#736, 定了的, 9 to 14, 22). */
internal sealed interface Purpose {
    /** 取得我的島民證明. */
    data object Get : Purpose

    /** The same with a new card, from 換了新的自然人憑證 or 這是另一張自然人憑證: the phone keeps the old card's until it is done. */
    data object NewCard : Purpose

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

/** A first island proof of the card: its card is read before anything is typed. */
internal fun isFirst(purpose: Purpose): Boolean = purpose == Purpose.Get || purpose == Purpose.NewCard

/** The account is typed before the PIN: a first island proof, and another account (design/copy/card-proof.md, "app：每個畫面"). */
internal fun fillsFirst(purpose: Purpose): Boolean = isFirst(purpose) || purpose == Purpose.Switch

/** An update, which is made public as the card signs when the card is as the screen said ([asPublished]). */
internal fun isUpdate(purpose: Purpose): Boolean = purpose == Purpose.Update || purpose is Purpose.Face

/**
 * The face a card proof is for (#902), said above its steps up to the confirmation, which says nothing of a face; null for any
 * other card proof, and for a card without an account, which goes the way of a first island proof and chooses none.
 * [status]: the card's, once it is known.
 */
internal fun underWay(step: Step, purpose: Purpose, status: CardProof.Status?): Purpose.Face? {
    val face = purpose as? Purpose.Face ?: return null
    if (step != Step.PIN && step != Step.READ && step != Step.ACCOUNTS && step != Step.CONFIRM) return null
    val declares = status == null || status.slots.any { it.current != null }
    return face.takeIf { status?.dailyLimit != true && declares && it.name.isNotEmpty() }
}

/** What a card proof does to the card's list: as the confirmation says it, then as the server recorded it. */
internal enum class Ending {
    /** No account is left: nothing to show or hang. */
    WITHDRAWN,
    UNCHANGED,

    /** An account is new or changed: its link is to be put on the profile. */
    CHANGED,
}

/** "第 [step] 步，共 [steps] 步". */
internal data class Place(val step: Int, val steps: Int)

/**
 * Whether what the list the card signed does, as the card stands, is what the cardholder pressed: then the confirmation is next;
 * otherwise the accounts, as the card has them (design/copy/card-proof.md, "app 的來意和步數"). [ending] and [rows]: of
 * that list's consequence. [kept]: the account the phone remembers, which 停用 @alice 的島民證明 named. Looked at by what the
 * card has now, not by the kind alone: a card that withdrew its account and declares another is a switch by the record rules
 * (spec/record.md), and has no account to change.
 */
internal fun asPressed(purpose: Purpose, ending: Ending, rows: List<CardProof.Row>, kept: String?): Boolean = when (purpose) {
    // The account as it is.
    Purpose.Update, is Purpose.Face -> ending == Ending.UNCHANGED
    // A card without an account, or the one typed is the one it has.
    Purpose.Get, Purpose.NewCard -> ending != Ending.WITHDRAWN && rows.all { it.current == null || it.kind == "refresh" }
    Purpose.Switch -> rows.any { it.kind == "switch" && it.current != null }
    // The card having another account than the one named is not what was pressed.
    Purpose.Withdraw -> ending == Ending.WITHDRAWN && rows.all { it.kind != "withdraw" || it.current == kept }
}

/** What 用自然人憑證簽署 says an update makes public, from what the phone keeps: only that is sent without a confirmation. [date]: `YYYY-MM-DD`. */
internal data class Published(val account: String, val date: String, val shortId: String)

/**
 * The card is as 用自然人憑證簽署 said, and so is what would be sent: the same island proof, the same account and no other. The
 * date is looked at besides: another day's is a new date to show, not another card.
 */
internal fun asPublished(said: Published, status: CardProof.Status, ending: Ending, q: CardProof.Consequence): Boolean =
    status.shortId == said.shortId &&
        q.accounts == listOf(Platforms.THREADS.platform to said.account) &&
        status.slots.mapNotNull { it.current } == listOf(said.account) &&
        q.rows.size == 1 && ending == Ending.UNCHANGED

/**
 * An update, or one for another face, signed by another card than the one of the island proof [kept], which never had one
 * itself: likely the cardholder's new card, or the wrong one.
 */
internal fun byAnotherCard(purpose: Purpose, kept: KeptProof?, signed: CardProof.Signed): Boolean {
    if (!isUpdate(purpose) || kept == null || signed.consequence == null || !signed.sameList) return false
    val status = signed.status
    return status.shortId != kept.shortId && status.lastCardProof == null && !status.dailyLimit && status.slots.all { it.current == null }
}

/**
 * Where [step] is on its way, or null for a screen that is none of its steps. Up to the signing there are 感應卡片, the account and the
 * signing of a first island proof; the account and the signing of another account; the signing alone of the others. An update is
 * one screen, with nothing to count, unless the accounts as the card has them came up ([throughAccounts]). Those are the step the account
 * was typed at, or one more after the signing. After the confirmation: choosing a face, where the card had no account ([had], null until its
 * state is known); hanging the link, where an account is new to it. [ending] is null until the confirmation.
 */
internal fun place(step: Step, purpose: Purpose, throughAccounts: Boolean, ending: Ending?, had: Boolean?, dailyLimit: Boolean): Place? {
    if (isUpdate(purpose) && !throughAccounts) return null
    val first = fillsFirst(purpose)
    val signing = if (isFirst(purpose)) 3 else if (first) 2 else 1
    val accounts = if (first) signing - 1 else signing + 1
    val confirm = (if (first || !throughAccounts) signing else accounts) + 1
    val hadOne = had ?: !isFirst(purpose)
    val after = when {
        ending == Ending.WITHDRAWN -> 0
        ending == Ending.UNCHANGED && hadOne -> 0
        // A withdrawal that finds an account to withdraw ends at its confirmation.
        ending == null && purpose == Purpose.Withdraw && (hadOne || !throughAccounts) -> 0
        else -> if (hadOne) 1 else 2
    }
    val last = confirm + after
    return when (step) {
        Step.CARD -> Place(1, last)
        // After the accounts as the card has them, for the list chosen there: their step, not the one before it.
        Step.PIN, Step.READ -> Place(if (first || !throughAccounts) signing else accounts, last)
        Step.ACCOUNTS -> Place(accounts, if (dailyLimit && !first) accounts else last)
        Step.CONFIRM, Step.PROGRESS -> Place(confirm, last)
        Step.FACES -> Place(confirm + 1, last)
        Step.HANG -> Place(last, last)
        Step.HOME, Step.EARLY_ACCESS, Step.NEW_CARD, Step.ANOTHER_CARD, Step.REDACTED, Step.RECORDED, Step.WITHDRAWN -> null
    }
}

/** The screen the accounts open as: what was pressed in the settings, where [view] offers it; otherwise as the card is. */
internal fun accountsModeOf(purpose: Purpose, view: Messages.AccountsView): AccountsMode = when {
    view !is Messages.DeclaredView -> AccountsMode.OPEN
    purpose == Purpose.Switch && view.switchAccount != null -> AccountsMode.SWITCH
    purpose == Purpose.Withdraw && view.withdraw != null -> AccountsMode.WITHDRAW
    else -> AccountsMode.OPEN
}
