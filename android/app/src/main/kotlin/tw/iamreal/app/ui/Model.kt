package tw.iamreal.app.ui

import android.graphics.BitmapFactory
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldBuffer
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.TextRange
import java.security.SecureRandom
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread
import tw.iamreal.app.core.ProofBudget
import tw.iamreal.app.core.ProofFiles
import tw.iamreal.app.Wiring
import tw.iamreal.app.backend.Backend
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.SecureChannel
import tw.iamreal.app.faces.CardNow
import tw.iamreal.app.faces.FaceChoice
import tw.iamreal.app.faces.FaceLink
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.FaceLists
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.faces.Permit
import tw.iamreal.app.flow.Blocked
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.earlyAccessCodeOf
import tw.iamreal.app.flow.Counts
import tw.iamreal.app.flow.InterruptedProof
import tw.iamreal.app.flow.MinApp
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.flow.Stop
import tw.iamreal.app.flow.TypedPin
import tw.iamreal.app.home.Got
import tw.iamreal.app.home.KeptPermit
import tw.iamreal.app.home.KeptProof
import tw.iamreal.app.home.KeptProofs
import tw.iamreal.app.home.KeptStorage
import tw.iamreal.app.home.ProofDisplay
import tw.iamreal.app.ui.demo.HangDemoPlayer
import tw.iamreal.app.ui.demo.HangTimeline
import tw.iamreal.app.ui.demo.SenseDemoPlayer


/** What an item of a list shows after it: nothing yet, in progress, done, stopped here. */
internal enum class ItemState { NONE, NOW, DONE, HALT }

/** One announcement for a submission attempt, even if its view is recreated. */
internal class SubmissionAnnouncement {
    private var pending = true

    fun take(): Boolean = pending.also { pending = false }
}

/** Counts time spent proving and submitting, including retries. */
internal data class ProofProgressTime(val startedAt: Long? = null, private val accumulated: Long = 0) {
    fun elapsedAt(now: Long): Long = accumulated + (startedAt?.let { (now - it).coerceAtLeast(0) } ?: 0)

    fun resume(now: Long): ProofProgressTime = copy(startedAt = now)

    fun pause(now: Long): ProofProgressTime = ProofProgressTime(accumulated = elapsedAt(now))
}

/** The button of a tap that stopped. TAP: the tap was not asked for yet; RETRY: the server turned the card's state away as too many; PIN_AGAIN, HOME: the card proof is over. */
internal enum class ReadButton { TAP, TAP_AGAIN, NFC, RETRY, PIN_AGAIN, HOME }

/**
 * What the card is to sign on 用自然人憑證簽署: the account [typed] before it, or that of the island proof [kept]. [again]: the list
 * chosen on the accounts as the card has them. Without a confirmation only while the app knows one platform: the sentence is of one account.
 */
internal fun signsOf(purpose: Purpose, kept: KeptProof?, typed: String, again: Boolean, today: String): Signs {
    val threads = Platforms.THREADS.platform
    return when {
        again -> Signs.Chosen
        fillsFirst(purpose) -> Signs.Declares(Platforms.handle(threads, typed))
        kept == null || kept.hiddenBy != null -> Signs.Chosen
        purpose == Purpose.Withdraw -> Signs.Withdraws(Platforms.handle(threads, kept.account))
        Platforms.known.size != 1 -> Signs.Declares(Platforms.handle(threads, kept.account))
        else -> Signs.Publishes(Platforms.handle(threads, kept.account), Published(kept.account, today, kept.shortId))
    }
}

/**
 * Which list the tap's screen has: how many items, how many are done once the card has signed ([signed]), once the checks have
 * passed ([checked]), and once the card's state is known ([known]).
 */
internal enum class TapList(val size: Int, val signed: Int, val checked: Int) {
    /** The card was read before (取得): it signs, its state is asked. */
    SIGNS(2, 1, 1),

    /** The card is read, checked and signs at this tap; then the checks that need the network, and its state. */
    ALL(4, 2, 3),

    /** The same, then the proof and the submission: an update. */
    PUBLISHES(6, 2, 3);

    val known: Int get() = checked + 1

    /** How many are done once [item] is; null for one the list does not have. */
    fun after(item: CardProof.Item): Int? = when (item) {
        CardProof.Item.CARD -> if (this == SIGNS) 0 else 1
        CardProof.Item.CHECK -> signed
        CardProof.Item.CRL -> checked
        CardProof.Item.PROVED -> if (this == PUBLISHES) known + 1 else null
    }
}

/** What the card is to sign, on 用自然人憑證簽署. The accounts as the screens write them. */
internal sealed interface Signs {
    /** The list chosen on the accounts as the card has them: they say it. */
    data object Chosen : Signs

    data class Declares(val account: String) : Signs

    data class Withdraws(val account: String) : Signs

    /** An update, made public once the card signed: all that will be. */
    data class Publishes(val account: String, val said: Published) : Signs
}

/**
 * Which screen of step 4 (design/copy/card-proof.md, "4. 你的帳號"): as it opens (rows to fill, or what the card
 * declares and the actions); after accounts.switch (one platform); after accounts.edit_list (several); 停用 @alice 的島民證明 of the
 * settings (one platform): what the card declares, and that action only.
 */
internal enum class AccountsMode {
    /** Before the PIN: the account typed for a first island proof, or for another account; the card's state is not known. */
    BEFORE,
    OPEN, SWITCH, EDIT, WITHDRAW,
}

/** What stands in the place of the home screen: a phone that cannot read a card, or a version of the app that can no longer do a card proof. */
internal enum class Gate { NO_NFC, TOO_OLD }

/** The one button of the PIN's step once the card proof ended there, at another tap: 重新輸入 PIN 碼, or 回到開頭. */
internal enum class PinEnd { PIN_AGAIN, HOME }

/** The buttons under step 5's list when it stopped. RETRY sends the same record again. */
internal enum class ProgressButton { NONE, RETRY, RESTART, CHANGE_ACCOUNT }

/**
 * What a step that stopped shows under its sentence besides: the server's request ID, if the stop has one
 * (stops.request_id), and whether it is an error the cardholder can report (stops.report, [Messages.reportable]).
 */
internal class PastStop(val requestId: String?, val report: Boolean)

/**
 * A stop that a card proof begun again would stop at as well: the server takes none for now (`paused`), or the card has a redacted
 * account on a platform the app does not know, until a newer app (design/copy/card-proof/app-screens.md).
 */
private fun stopsAgain(stop: Stop): Boolean = stop.values["code"] == "paused" || stop.code == "unknown_redacted_platform"

/**
 * The button of 感應卡片 after a stop that is said there. A card proof that is [over]: from the PIN again, or 回到開頭 where that would
 * stop at the same ([stopsAgain]). Otherwise the same tap again, with the PIN still there; [signed], only the card's state is asked again.
 */
internal fun readButtonAfter(stop: Stop, over: Boolean, signed: Boolean): ReadButton = when {
    over -> if (stopsAgain(stop)) ReadButton.HOME else ReadButton.PIN_AGAIN
    stop.tooMany -> if (signed) ReadButton.RETRY else ReadButton.TAP
    stop.values["reason"] == CardException.Reason.CANCELLED.name -> ReadButton.TAP
    stop.values["reason"] == CardException.Reason.NFC_OFF.name -> ReadButton.NFC
    else -> ReadButton.TAP_AGAIN
}

/** The card may have got the PIN, or gave an answer the app does not know, which may be its answer to it: the PIN is typed again, never sent again by itself. */
internal fun typesAgain(stop: Stop): Boolean =
    stop.code == "card" && (stop.values["reason"] == CardException.Reason.PIN_MAYBE_SENT.name || stop.values["reason"] == CardException.Reason.OTHER.name)

/**
 * The button of the PIN's step after a stop of another tap that ended the card proof there. Where starting from the PIN would stop at the
 * same thing, back to the beginning: [stopsAgain], or the secure channel cannot be made with the card (design/copy/card-proof.md, "5. 確認").
 */
internal fun pinEndAfter(stop: Stop): PinEnd =
    if (stopsAgain(stop) || stop.values["reason"] == CardException.Reason.CHANNEL.name) PinEnd.HOME else PinEnd.PIN_AGAIN

/**
 * Step 5's button after a stop. 再試一次 sends the same record again when the submission can be retried.
 */
internal fun progressButtonAfter(stop: Stop): ProgressButton = if (stop.canResubmit) ProgressButton.RETRY else ProgressButton.RESTART

/**
 * What the PIN's step does after another tap that stopped with the PIN still good: whose sentences it says, and whether the PIN's field
 * stays [shut].
 */
internal class AfterTap(val at: Messages.At, val shut: Boolean)

/** [typed]: the field holds the PIN, typed again for this tap; otherwise it is the one the flow kept since the card signed. */
internal fun afterTap(stop: Stop, typed: Boolean, shut: Boolean): AfterTap {
    val cancelled = stop.values["reason"] == CardException.Reason.CANCELLED.name
    // Cancelling the panel is back to the screen as it was: a PIN in its field can be corrected. Anything else offers the tap again.
    // A field that was shut stays shut: the card may have taken the PIN already.
    return AfterTap(if (cancelled && typed) Messages.At.PIN else Messages.At.AGAIN, shut || !cancelled || !typed)
}

/**
 * Whether a press of the confirmation's button [now] is one, the confirmation having come up at [shownAt]: the second of two quick presses of
 * 感應卡片, which is at the same place, would send before what becomes public was seen.
 */
internal fun confirmationPressed(shownAt: Long, now: Long): Boolean = now - shownAt >= 600

/**
 * The PIN as it is typed: characters in an array this class overwrites,
 * never a String of the app's. It is in memory only: not in the saved
 * state of the activity, not in any file.
 */
@OptIn(ExperimentalFoundationApi::class)
internal class PinField {
    private val chars = CharArray(MAX)
    var length by mutableIntStateOf(0)
        private set

    /** Another number after every change of the field ([TypedPin.typing]). */
    private var typing = 0

    // Only marks are committed to the editor, including when an IME sends several edits before redraw.
    val editor = TextFieldState()
    var rejectedEdit by mutableStateOf(false)
        private set

    fun input(open: () -> Boolean) = InputTransformation {
        if (!open()) {
            revertAllChanges()
            return@InputTransformation
        }
        if (changes.changeCount == 0) return@InputTransformation
        val text = asCharSequence()
        val dots = reusedDots(text)
        val replacedAll = changes.changeCount == 1 && changes.getOriginalRange(0) == TextRange(0, this@PinField.length)
        if (replacedAll && dots > 0 && text.getOrNull(dots) == ' ') {
            rejectedEdit = true
            revertAllChanges()
            return@InputTransformation
        }
        val reentered = replacedAll && dots == 0 && text.isNotEmpty()
        if (applyInput(this, dots) || reentered) rejectedEdit = false
        val caret = TextRange(selection.start.coerceAtMost(this@PinField.length), selection.end.coerceAtMost(this@PinField.length))
        val marks = MARK.toString().repeat(this@PinField.length)
        if (!asCharSequence().contentEquals(marks)) replace(0, length, marks)
        selection = caret
    }

    /** The dots a service read and set again, with text after them or fewer dots. */
    private fun reusedDots(text: CharSequence): Int {
        val dots = text.indexOfFirst { it != DOT }.let { if (it < 0) text.length else it }
        return if (dots > 0 && MARK !in text && (dots == length || dots < length && dots == text.length)) dots else 0
    }

    private fun applyInput(buffer: TextFieldBuffer, dots: Int): Boolean {
        val text = buffer.asCharSequence()
        val next = CharArray(MAX)
        var size = 0
        fun put(c: Char) {
            if (size < MAX) next[size++] = c
        }
        // A trailing line break is the Enter key or the end of a paste, neither is part of the PIN.
        val end = text.indexOfLast { it != '\n' && it != '\r' } + 1
        if (dots > 0) {
            for (i in 0 until dots) put(chars[i])
            for (i in dots until end) put(text[i])
        } else {
            var original = 0
            for (i in 0 until buffer.changes.changeCount) {
                val replaced = buffer.changes.getOriginalRange(i)
                val inserted = buffer.changes.getRange(i)
                for (j in original until replaced.min) put(chars[j])
                for (j in inserted.min until minOf(inserted.max, end)) put(if (text[j] == MARK) UNKNOWN else text[j])
                original = replaced.max
            }
            for (i in original until length) put(chars[i])
        }
        val changed = size != length || (0 until size).any { next[it] != chars[it] }
        if (changed) {
            next.copyInto(chars)
            length = size
            typing++
        }
        next.fill(0.toChar())
        return changed
    }

    fun clear() {
        chars.fill(0.toChar())
        length = 0
        typing++
        rejectedEdit = false
        editor.edit { replace(0, length, "") }
    }

    /**
     * The PIN as the card takes it, for one tap, 0 for a character it does not take ([SecureChannel.pinBlock] is null then); whoever is
     * given it overwrites it. Null while the field is empty.
     */
    fun typed(): TypedPin? =
        if (length == 0 || rejectedEdit) null
        else TypedPin(ByteArray(length) { i -> chars[i].code.let { c -> if (c in 0x20..0x7E) c.toByte() else 0 } }, typing)

    companion object {
        private const val MAX = 32

        /** Stands in the field's text for a character that is here: one no keyboard has, so that a dot that is typed is none. Drawn as a dot. */
        const val MARK = '\uE000'

        /** What a [MARK] is drawn as. */
        const val DOT = '•'

        /** In the place of a character that cannot be told: no card takes it. */
        private const val UNKNOWN = '\u0000'
    }
}

/**
 * What the screens show, and what a button does: the card proof
 * ([CardProof]) run step by step on a background thread, its state held
 * here for the screens to draw. One of it lives as long as the app's
 * process; nothing of it is saved anywhere, so an app the system ended
 * starts at the home screen.
 */
internal class Model(
    private val wiring: Wiring,
    private val proofFiles: (String) -> ProofFiles,
    private val proofBudget: () -> ProofBudget,
    private val crlNumbers: CardProof.CrlNumbers,
    val copy: Copy,
    /** design/motion/hang.json, as the installer carries it: read when a card proof first gets to step 6. */
    hangMotion: () -> String,
    /** design/motion/sense.json, as the installer carries it: read when 感應卡片 first comes up. */
    senseMotion: () -> String,
    /** Where the card proof device ID is kept (flow/Counts.kt). */
    deviceIdStore: Counts.Store,
    /** The app's own version as the store shows it (`versionName`). */
    appVersion: String,
    /** Where the phone keeps the island proof the home screen shows (home/StoredProof.kt). */
    keptStorage: KeptStorage,
    private val interruptedProof: InterruptedProof,
) {
    val messages = Messages(copy)
    private val backend = Backend(wiring.site, wiring.data)
    private val keptProofs = KeptProofs(keptStorage, backend)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "card-proof") }

    /** The counts' requests, one after the other, never in the way of a card proof's. */
    private val sender = Executors.newSingleThreadExecutor { Thread(it, "counts") }

    private val counts = Counts(object : Counts.Deps {
        override fun send(body: ByteArray) {
            sender.execute { backend.count(body) }
        }

        override fun now() = System.currentTimeMillis()

        override fun random(bytes: ByteArray) = source.nextBytes(bytes)

        private val source = SecureRandom()
        override val store = deviceIdStore
        override val client = "android"
        override val osVersion: String = Build.VERSION.RELEASE ?: ""
        override val appVersion = appVersion
        override val model: String = Build.MODEL ?: ""
    })

    /** The counts of the card proof to come or under way (flow/Counts.kt); its first count is `open`, as the home screen shows. */
    private var attempt: Counts.Attempt? = null

    /**
     * The home screen shows: the first screen of a card proof (spec/counts.md, `open`). A new attempt, unless the one there has not
     * begun: the cardholder came back to the home screen without a card read.
     */
    private fun opened() {
        if (attempt?.begun != false) attempt = counts.attempt().also { it.step("open") }
    }

    init {
        opened()
    }
    private var flow: CardProof? = null

    val displayAttempt: Any? get() = flow

    /** The public username alone is passed to the display lookup. */
    val displayAccount: String?
        get() {
            val proposed = consequence?.accounts?.firstOrNull { it.first == Platforms.THREADS.platform }?.second
            return when (step) {
                Step.CONFIRM -> proposed
                Step.PIN -> when (val signing = signs) {
                    Signs.Chosen -> proposed
                    is Signs.Declares -> signing.account.removePrefix("@")
                    is Signs.Publishes -> signing.said.account
                    is Signs.Withdraws -> null
                }
                else -> null
            }?.takeIf { it.isNotEmpty() }?.lowercase()
        }

    fun accountDisplay(account: String) = backend.accountDisplay(account)

    var step by mutableStateOf(Step.HOME)
        private set

    var showInterruptedProof by mutableStateOf(interruptedProof.consume())
        private set

    fun dismissInterruptedProof() {
        showInterruptedProof = false
    }

    /**
     * The maintainer stopped taking card proofs, as the server's config last said (docs/api/card-proof.md, `paused`): the home screen
     * says so in place of its button. Until the config answers, and when it does not: null, and the start asks again. Written on
     * the main thread only; the Model is made there, so the first answer finds [config] set.
     */
    var pauseReason by mutableStateOf<CardProof.PauseReason?>(null)
        private set
    val paused: Boolean get() = pauseReason != null

    /**
     * What the minimum app version of the server's config last said of this build (spec/min-app.md; ADR-0035): the home screen
     * says from which date this version can no longer do a card proof, or is replaced when it no longer can. Until the
     * config answers, and when it does not or cannot be read: [MinApp.Ok], and the start asks again and stops there.
     */
    var minApp by mutableStateOf<MinApp>(MinApp.Ok)
        private set

    /** Whether this phone can read a card at all; a phone without NFC has the home screen replaced. True until the card says otherwise. */
    var hasNfc by mutableStateOf(true)
        private set

    init {
        thread(name = "nfc") {
            val has = wiring.card.hasNfc
            main.post { hasNfc = has }
        }
    }

    /** What the card proof under way was begun for; the next one's, once its button is pressed ([start]). */
    private var purpose by mutableStateOf<Purpose>(Purpose.Get)

    /** The accounts, as the card has them, were a screen of this card proof: 上一步 of the confirmation makes them one. */
    private var throughAccounts by mutableStateOf(false)

    /** "第 2 步，共 4 步" of the screen that is up, by its own way; null out of the count (#736, 定了的, 14). */
    val place: Place?
        get() {
            val ending = done?.let(messages::ending) ?: consequence?.let(messages::ending)
            val status = status
            val had = done?.let(messages::hadAccount) ?: status?.slots?.any { it.current != null }
            return place(step, purpose, throughAccounts, ending, had, status?.dailyLimit == true)
        }

    /** A refusal cannot identify the account on the saved receipt. */
    var retryingRedactedAccount = false
        private set

    val beforeAccounts: Messages.BeforeView
        get() {
            val current = kept?.takeUnless { it.hiddenBy != null || retryingRedactedAccount }
            return messages.beforeView(purpose == Purpose.Switch, current?.let { Platforms.handle(Platforms.THREADS.platform, it.account) })
        }

    /** The account was typed before the PIN: 你的帳號 is the screen before it. */
    val typedFirst: Boolean get() = fillsFirst(purpose)

    /** The card proof is a first island proof of the card: 感應卡片 is its first screen. */
    val first: Boolean get() = isFirst(purpose)

    /** It is for a new card: the profile may have the link of the old one's island proof. */
    val newCard: Boolean get() = purpose == Purpose.NewCard

    /** What it was for before 用這張卡取得島民證明 made it a new card's: 上一步 of its confirmation goes back to that. */
    private var cameFor: Purpose? = null

    /** The face the screen that is up says above itself the card proof is for. */
    val underWay: Purpose.Face? get() = underWay(step, purpose, status)

    /** A step works: the phone does not lock by itself. */
    var working by mutableStateOf(false)
        private set

    /** What stands in the place of the home screen (design/copy/card-proof.md, "1. 開始之前", app), if anything: nothing of a card proof can be reached from it. */
    val gate: Gate?
        get() = when {
            !hasNfc -> Gate.NO_NFC
            minApp is MinApp.TooOld -> Gate.TOO_OLD
            else -> null
        }

    /** How many times a start was stopped with [notice] above the home screen, which is shown from its top then. */
    var startsStopped by mutableIntStateOf(0)
        private set

    /** Above the home screen: why the card proof came back to it, or did not start. */
    var notice by mutableStateOf<String?>(null)
        private set

    /**
     * Above the home screen, after a card proof that withdrew everything: that it did, and that the link on the profile can be
     * taken down (design/copy/app.md, "主畫面"). In memory only: gone with the next card proof, or with the app.
     */
    var withdrawn by mutableStateOf<List<String>>(emptyList())
        private set

    /**
     * On the home screen, after a card proof that left an account (#1003): what it did, said over the card with a sentence to
     * share it (design/copy/app.md, "有島民證明時"), on that day. In memory only: gone with the next card proof, or with the app.
     */
    var finished by mutableStateOf<JustFinished?>(null)
        private set

    /** The home screen comes up after it for the first time: its card is put down ([CardLanding]), once. */
    var cardLands by mutableStateOf(false)
        private set

    fun cardLanded() {
        cardLands = false
    }

    /** The home screen's button was pressed, and the server has not answered yet ([start]). */
    var starting by mutableStateOf(false)
        private set

    // The early-access code (#1759) -------------------------------------------------------

    /** What is typed in the field of the early-access code ([Step.EARLY_ACCESS]). */
    var earlyAccessTyped by mutableStateOf("")

    /** The server refused the code sent, or what was typed cannot be one: the screen says so. */
    var earlyAccessRefused by mutableStateOf(false)
        private set

    /**
     * The code card proofs send while the server asks for one: the one last typed. In memory only, for this run of the app: it
     * is typed again once the app was closed, the server refused it, or a start found the server asking for none.
     */
    private var earlyAccessCode: String? = null

    /** What the start the early-access code stopped was recovering (a hidden card's account): given back to it once the code is typed. */
    private class Resume(val recovering: String?, val retrying: Boolean)

    private var earlyAccessFor: Resume? = null

    /** 下一步 of the early-access code: the card proof starts again with what was typed, for what was pressed before it. */
    fun startWithEarlyAccess() {
        if (step != Step.EARLY_ACCESS || starting) return
        val code = earlyAccessCodeOf(earlyAccessTyped) ?: run {
            earlyAccessRefused = true
            return
        }
        earlyAccessCode = code
        start(purpose)
    }

    /**
     * A card proof stopped for its early-access code: none yet, or the server refused the one sent, which the app then forgets.
     * Everything is dropped, and the code is asked for before anything else; the refusal is said only of a code that was sent,
     * not when the server began to ask for one after the card proof started without. False for any other stop.
     */
    private fun asksEarlyAccess(stop: Stop): Boolean {
        val refused = stop.code == "server" && stop.values["code"] == CardProof.EARLY_ACCESS
        if (stop.code != CardProof.EARLY_ACCESS && !refused) return false
        earlyAccessFor = Resume(flow?.recoveringCard, retryingRedactedAccount)
        dropAll()
        earlyAccessRefused = refused && earlyAccessCode != null
        if (refused) earlyAccessCode = null
        earlyAccessTyped = ""
        step = Step.EARLY_ACCESS
        return true
    }

    /**
     * The server turned the start away as too many (`config?start`, docs/api/card-proof.md): the home screen says so above its button,
     * which stays, to be pressed again (design/copy/card-proof.md, "1. 開始之前", 人太多的時候).
     */
    var startTurnedAway by mutableStateOf(false)
        private set

    /**
     * What `config` answered when the home screen's button was last pressed: the card proofs that follow without the home screen (重新輸入 PIN 碼)
     * fall back on it when the server turns their `config` away as too many.
     */
    private var startConfig: ByteArray? = null

    /** The panel of a tap, or null. */
    var panel by mutableStateOf<CardProof.Tap?>(null)
        private set

    private val senseJson by lazy(senseMotion)

    /** The demonstration of where the card goes: it plays by itself once as 感應卡片 comes up, and once while a card is waited for. */
    var senseDemo by mutableStateOf<SenseDemoPlayer?>(null)
        private set

    /** A card is at the phone, or was, at the tap under way: until then its screen shows where the card goes. */
    var cardCame by mutableStateOf(false)
        private set

    // 感應卡片, the first screen of a first island proof
    var cardItems by mutableStateOf(List(CARD_ITEMS) { ItemState.NONE })
        private set
    var cardBusy by mutableStateOf(false)
        private set
    var cardMessage by mutableStateOf<String?>(null)
        private set

    /** Where the reading stopped, for its request ID and stops.report; null while it did not. */
    var cardStop by mutableStateOf<PastStop?>(null)
        private set

    /** The name on the card that was read and passed, masked; null until one did. */
    var cardName by mutableStateOf<String?>(null)
        private set

    /** The settings have 我換了新的自然人憑證, and the card proof is not that: an expired card says to go there. */
    val newCardInSettings: Boolean get() = kept != null && purpose != Purpose.NewCard

    /** An update, or one for another face, was signed by a card that is not the one of the island proof kept, whatever its accounts are. */
    val signedByAnotherCard: Boolean get() = isUpdate(purpose) && kept != null && status?.let { it.shortId != kept?.shortId } == true

    // 用自然人憑證簽署, and its tap
    /** What the screen says the card is to sign. */
    var signs by mutableStateOf<Signs>(Signs.Chosen)
        private set

    /** What it says an update makes public: only that is sent without a confirmation ([asPublished]). */
    private var published: Published? = null

    /** The record is made and sent right after the card's state came: an update, the card as the screen said. */
    private var direct by mutableStateOf(false)

    /** The tap is under way, or what follows it. */
    val tapRuns: Boolean get() = readBusy || direct

    /** It stopped at a card that has expired: the way on is another card. */
    var readExpired by mutableStateOf(false)
        private set

    var tapList by mutableStateOf(TapList.ALL)
        private set
    var readItems by mutableStateOf(List(TapList.ALL.size) { ItemState.NONE })
        private set
    var readMessage by mutableStateOf<String?>(null)
        private set

    /** Where the tap stopped, for its request ID and stops.report. */
    var readStop by mutableStateOf<PastStop?>(null)
        private set
    var readButton by mutableStateOf(ReadButton.TAP)
        private set
    var readBusy by mutableStateOf(false)
        private set

    /** The card signed, and need not stay at the phone: what follows needs the network and the phone only. */
    var readSigned by mutableStateOf(false)
        private set

    val pin = PinField()

    /** The phone's NFC is turned off, said before a PIN is typed: opening the settings leaves the app, and the PIN goes ([left]). */
    var nfcOff by mutableStateOf(false)
        private set

    /** How long the card's signatures and any retry PIN may still wait for the confirmation. */
    private fun heldFor(): Long? = flow?.heldFor()

    /** Another tap, or what follows 重新輸入 PIN 碼, is under way from the PIN's step or the accounts. */
    var pinBusy by mutableStateOf(false)
        private set
    var pinMessage by mutableStateOf<String?>(null)
        private set

    /** Where the PIN's step stopped, for its request ID and stops.report. */
    var pinStop by mutableStateOf<PastStop?>(null)
        private set

    /** What is said under the PIN's field. "請輸入 PIN 碼。" and the sentence of the PIN's form only while the field is empty (design/copy/card-proof.md, "3. 輸入 PIN 碼", app). */
    val pinNote: String? get() =
        if (pin.rejectedEdit) copy.say("app_pin.edit_rejected")
        else pinMessage?.takeUnless { (it == copy.say("app_pin.need_pin") || it == copy.say("app_pin.pin_format")) && pin.length > 0 }

    /**
     * Another tap did not get as far as a PIN the card refused, and the PIN is still the one to send: the card left, or was not the
     * card that signed. The one button is 再感應一次, and the field is not typed in.
     */
    var pinKept by mutableStateOf(false)
        private set

    /** The app was left while a tap with the PIN, or what comes before or after it, was under way ([left]): the PIN is gone, whatever it stops at. */
    private var pinLeft = false

    /** The card proof ended while the PIN was asked for: the only way on ([pinEndAfter]). Null while it goes on. */
    var pinEnded: PinEnd? by mutableStateOf(null)
        private set

    // Step 4
    var status by mutableStateOf<CardProof.Status?>(null)
        private set

    /** The list the card has signed the declaration code of: every account of it, by platform. Null before the tap. */
    private var signedList by mutableStateOf<Map<String, String>?>(null)
    var accountsMode by mutableStateOf(AccountsMode.OPEN)
        private set
    val fields = mutableStateMapOf<String, String>()
    val rowMessages = mutableStateMapOf<String, String>()
    var listMessage by mutableStateOf<String?>(null)
        private set

    // Step 5
    var consequence by mutableStateOf<CardProof.Consequence?>(null)
        private set
    var progressItems by mutableStateOf(List(2) { ItemState.NONE })
        private set
    var proofTime by mutableStateOf<ProofProgressTime?>(null)
        private set
    var submissionAnnouncement by mutableStateOf(SubmissionAnnouncement())
        private set
    var progressMessage by mutableStateOf<String?>(null)
        private set
    /** Where step 5 stopped, for its request ID and stops.report. */
    var progressStop by mutableStateOf<PastStop?>(null)
        private set
    var progressButton by mutableStateOf(ProgressButton.NONE)
        private set

    // After the submission
    var done by mutableStateOf<CardProof.Done?>(null)
        private set

    private val hangTimeline by lazy { HangTimeline(hangMotion()) }

    /** The demonstration of step 6, for this card proof: where it has got to is kept while the steps after the submission are gone through, so coming back to step 6 does not play it again from its start. */
    var hangDemo by mutableStateOf<HangDemoPlayer?>(null)
        private set

    var single by mutableStateOf<String?>(null)
        private set

    val domain: String get() = wiring.domain

    /** The site the app talks to, without a slash at the end: the settings' links open its pages. */
    val site: String get() = wiring.site

    /** Told of every card proof that is completed: the reminder comes again from today. */
    var onDone: (CardProof.Done) -> Unit = {}

    /** Told when the phone keeps no island proof any more: forgotten, or gone from the server. */
    var onForgotten: () -> Unit = {}

    /**
     * stops.report of a step that stopped: the feedback form, opened with the request ID the screen shows, if any
     * (design/copy/app.md, "意見回饋"). Set by the activity. Nothing else of the card proof goes with it.
     */
    var onReport: (requestId: String?) -> Unit = {}

    /** stops.report pressed under [requestId]'s stop. */
    fun report(requestId: String?) = onReport(requestId)

    /** The address of a card's page on the site. */
    fun proofUrl(shortId: String): String = "${wiring.site}/p/$shortId"

    // The server's config: asked for when the app opens --------------------------------

    // A config requested before a failed start must not replace the pause notice from that start.
    @Volatile private var pauseRevision = 0
    private var config: FutureTask<ByteArray> = askConfig()

    private fun askConfig(): FutureTask<ByteArray> = FutureTask { backend.config() }.also {
        val revision = pauseRevision
        thread(name = "config") {
            it.run()
            val said = try { CardProof.pauseReasonIn(it.get()) } catch (e: ExecutionException) { null }
            // An answer that did not come, or a clock the core does not take, says nothing of the version: what the last answer
            // said stands, and the start stops there. A field that cannot be read leaves the home screen as usual: the start says so.
            val version = try { CardProof.minApp(it.get(), wiring.appBuild, System.currentTimeMillis()) } catch (e: ExecutionException) { null } catch (e: Stop) { null }
            // Not when it was asked again meanwhile: the later answer says.
            main.post {
                if (synchronized(this@Model) { config === it }) {
                    if (revision == pauseRevision) pauseReason = said
                    if (version != null) minApp = if (version == MinApp.Unreadable) MinApp.Ok else version
                }
            }
        }
    }

    /**
     * The config, once the server answered. An answer that did not come is asked for again the next time; one that said card
     * proofs are stopped is asked for again now, once: the maintainer may have resumed since.
     */
    private fun awaitConfig(): ByteArray {
        val kept = answerOf(synchronized(this) { config })
        if (CardProof.pausedIn(kept) != true) return kept
        return answerOf(synchronized(this) { askConfig().also { config = it } })
    }

    private fun answerOf(asked: FutureTask<ByteArray>): ByteArray {
        try {
            return asked.get()
        } catch (e: ExecutionException) {
            synchronized(this) { if (config === asked) config = askConfig() }
            throw e.cause as? ServerException ?: ServerException(Backend.NETWORK, 0, null)
        }
    }

    /** A new card proof; [started], the start's config it falls back on ([startConfig]). */
    private fun newFlow(started: ByteArray?): CardProof {
        confirmShown = null
        flow?.cancel()
        val heldTimer = Any()
        return CardProof(object : CardProof.Deps {
            override val backend = this@Model.backend
            override val card = wiring.card
            override fun config() = awaitConfig()
            override fun openSession() = wiring.openSession()
            override fun proofFiles(issuer: String) = this@Model.proofFiles(issuer)
            override fun proofBudget() = this@Model.proofBudget()
            override fun recordsRequest(session: Long, files: ProofFiles, accounts: ByteArray, challenge: ByteArray, scope: ByteArray, code: ByteArray): ByteArray {
                wiring.beforeProof()
                return super.recordsRequest(session, files, accounts, challenge, scope, code)
            }
            override fun now() = System.currentTimeMillis()
            override fun elapsed() = SystemClock.elapsedRealtime()
            override fun scheduleHeld(ms: Long, look: (() -> Unit)?) {
                main.removeCallbacksAndMessages(heldTimer)
                if (look != null) main.postAtTime(look, heldTimer, SystemClock.uptimeMillis() + ms)
            }

            override fun heldExpired(f: CardProof) {
                if (flow !== f) return
                flow = null
                showStopped(Stop("idle"))
            }
            override val appBuild = wiring.appBuild
            override val earlyAccessCode = this@Model.earlyAccessCode
            override val crlNumbers = this@Model.crlNumbers
            override val interruptedProof = this@Model.interruptedProof
            override val counts = this@Model.counts

            // The one the home screen opened, unless a card was read for it: one that begins at the PIN again is another.
            override val attempt = this@Model.attempt?.takeIf { !it.begun } ?: this@Model.counts.attempt().also { this@Model.attempt = it }
        }, started).also { flow = it }
    }

    /** Runs a step of [f] off the main thread; [then] and [failed] run on the main thread, unless the card proof is no longer [f]. */
    private fun <T> step(f: CardProof, step: () -> T, then: (T) -> Unit, failed: (Stop) -> Unit) {
        working = true
        worker.execute {
            val result = try {
                Result.success(step())
            } catch (e: Stop) {
                Result.failure(e)
            } catch (e: Exception) {
                // Whatever else went wrong carries nothing to show: the card proof stopped, and keeps nothing.
                f.end(Stop("engine"))
                Result.failure(Stop("engine"))
            }
            main.post {
                if (flow !== f) return@post
                working = false
                result.fold(then) { failed(it as Stop) }
            }
        }
    }

    /** Panel and list updates from the step's thread, in order, on the main thread. */
    private fun events(f: CardProof, onDone: (CardProof.Item) -> Unit) = object : CardProof.Events {
        override fun done(item: CardProof.Item) {
            main.post { if (flow === f) onDone(item) }
        }

        override fun tap(panel: CardProof.Tap?) {
            main.post {
                if (flow !== f) return@post
                val shown = this@Model.panel
                if (panel != null && panel != CardProof.Tap.WAITING) cardCame = true
                // "可以拿開卡片了" stays for a moment before the panel closes.
                if (panel == null && (shown == CardProof.Tap.SIGNED || shown == CardProof.Tap.READ)) {
                    main.postDelayed({
                        if (this@Model.panel == shown) {
                            this@Model.panel = null
                            // The confirmation came up behind the panel: it is seen only now ([declare]).
                            if (step == Step.CONFIRM) confirmShown = SystemClock.elapsedRealtime()
                        }
                    }, PANEL_DONE_MS)
                } else {
                    this@Model.panel = panel
                }
            }
        }
    }

    /** The states of a list whose first [doneCount] items are done; the next is in progress while [running], or stopped. */
    private fun items(size: Int, doneCount: Int, running: Boolean, halted: Boolean = false): List<ItemState> = List(size) {
        when {
            it < doneCount -> ItemState.DONE
            it == doneCount && halted -> ItemState.HALT
            it == doneCount && running -> ItemState.NOW
            else -> ItemState.NONE
        }
    }

    // The start ---------------------------------------------------------------------------

    /**
     * The start of a card proof: all the server may stop it with, before a PIN is asked for ([CardProof.begin], [CardProof.connect]).
     * Turned away as too many, the home screen stays and says so; card proofs stopped, the home screen says that in place of its
     * button; a version that is too old replaces it; anything else is said above it.
     */
    private var redactedCard: String? = null
    var switchesLeftAfterRedaction by mutableIntStateOf(0)
        private set

    private fun showRedacted(card: String?, left: Int) {
        dropAll()
        redactedCard = card
        switchesLeftAfterRedaction = left
        step = Step.REDACTED
    }

    fun start(purpose: Purpose) {
        val left = kept?.switchesLeft
        if (kept?.redacted == true && isUpdate(purpose) && left != null) {
            dismissInterruptedProof()
            showRedacted(kept?.shortId, left)
            return
        }
        val afterRefusal = step == Step.PROGRESS && progressButton == ProgressButton.CHANGE_ACCOUNT && purpose == Purpose.Switch
        val fromRedactedChoice = step == Step.REDACTED
        // From the early-access code: the start it stood in the way of, as it was.
        val again = step == Step.EARLY_ACCESS
        val recovering = when {
            again -> earlyAccessFor?.recovering
            fromRedactedChoice && (purpose == Purpose.Switch || purpose == Purpose.Withdraw) -> redactedCard
            afterRefusal -> status?.card?.scopedId
            else -> null
        }
        val retrying = if (again) earlyAccessFor?.retrying == true else afterRefusal || fromRedactedChoice
        // Nothing of a card proof from a screen that stands in the place of the home screen.
        if (gate != null) return
        dismissInterruptedProof()
        // Pressed again from the settings before the server answered: the same start, for what was pressed last.
        if (starting) {
            this.purpose = purpose
            return
        }
        // From the home screen, where a start turned away is said; 換了新的自然人憑證 stays until the server answered.
        if (step != Step.HOME && step != Step.NEW_CARD && step != Step.EARLY_ACCESS) cancel()
        dropAll()
        this.purpose = purpose
        retryingRedactedAccount = retrying
        earlyAccessFor = null
        notice = null
        withdrawn = emptyList()
        finished = null
        cardLands = false
        startTurnedAway = false
        starting = true
        val f = newFlow(null)
        f.recoveringCard = recovering
        step(
            f,
            {
                f.begin()
                // No answer to go on with: asked again without the mark (CardProof.connect), not the one the home screen got when it opened.
                if (f.startedWith == null) askConfigAgain()
                f.connect()
            },
            {
                starting = false
                startConfig = f.startedWith
                // The server asks for no code now: the one typed is dropped, and asked for again if it asks once more.
                if (!f.earlyAccess) earlyAccessCode = null
                // The page of faces a card proof to change the face began from is left behind.
                facesPage = false
                faceChoice = null
                faces = null
                hangFromHome = false
                hangDemo = null
                begin("")
            },
            { stop ->
                starting = false
                notStarted(stop)
            },
        )
    }

    /** A card proof did not begin: the home screen says why, and another can begin there. */
    private fun notStarted(stop: Stop) {
        if (replacesHome(stop)) return
        step = Step.HOME
        // What was opened over the home screen meanwhile would hide it.
        if (hangFromHome) backFromHangFromHome()
        if (facesPage) closeFaces()
        when {
            stop.tooMany -> startTurnedAway = true
            stop.code == "server" && stop.values["code"] == "paused" -> {
                pauseRevision++
                pauseReason = CardProof.PauseReason.of(stop.values["pause_reason"])
            }
            else -> {
                notice = listOfNotNull(
                    messages.stop(stop, Messages.At.READ) ?: copy.say("common.halted"),
                    stop.requestId?.let { copy.say("stops.request_id", "request_id" to it) },
                ).joinToString("\n")
                startsStopped++
            }
        }
        opened()
    }

    /** The first screen of a card proof, by what it is for. [account]: as it was typed in the one before it. */
    private fun begin(account: String) {
        throughAccounts = false
        when {
            isFirst(purpose) -> {
                // Most keep their account with a new card: filled in, and can be changed.
                fillBefore(account.ifEmpty { if (purpose == Purpose.NewCard) kept?.account ?: "" else "" })
                toCard()
            }
            purpose == Purpose.Switch -> {
                fillBefore(account)
                step = Step.ACCOUNTS
            }
            else -> toPin()
        }
    }

    /** 我換了新的自然人憑證 of the settings: what it means, before its card proof starts. */
    fun showNewCard() {
        if (step != Step.HOME || gate != null || starting || kept == null) return
        dismissInterruptedProof()
        step = Step.NEW_CARD
    }

    // 感應卡片, the first screen of a first island proof -----------------------------------

    /** A card is to be read, no PIN typed yet. */
    private fun toCard() {
        senseDemo = SenseDemoPlayer(senseJson)
        waitForCard()
        step = Step.CARD
        checkNfc()
    }

    private fun waitForCard() {
        cardItems = items(CARD_ITEMS, 0, false)
        cardBusy = false
        cardMessage = null
        cardStop = null
        cardName = null
    }

    /** 開始感應 and 再感應一次: the card is read and checked, without a PIN ([CardProof.readCard]). */
    fun readFirst() {
        val f = flow ?: return
        if (cardBusy || step != Step.CARD || nfcOff) return
        var doneCount = 0
        senseDemo = SenseDemoPlayer(senseJson)
        cardCame = false
        cardMessage = null
        cardStop = null
        cardName = null
        cardBusy = true
        cardItems = items(CARD_ITEMS, 0, true)
        step(
            f,
            {
                f.readCard(events(f) {
                    doneCount++
                    cardItems = items(CARD_ITEMS, doneCount, true)
                })
            },
            { name ->
                cardBusy = false
                cardItems = items(CARD_ITEMS, CARD_ITEMS, false)
                cardName = name
            },
            { stop ->
                cardBusy = false
                when {
                    replacesHome(stop) -> {}
                    f.over -> stopped(stop)
                    // The panel was closed: as before the button, the demonstration at rest.
                    stop.values["reason"] == CardException.Reason.CANCELLED.name -> {
                        senseDemo?.stop()
                        waitForCard()
                    }
                    else -> {
                        cardItems = items(CARD_ITEMS, doneCount, false, halted = true)
                        cardMessage = said(stop, Messages.At.READ) ?: copy.say("common.halted")
                        cardStop = PastStop(stop.requestId, Messages.reportable(stop))
                    }
                }
            },
        )
    }

    /** 換一張卡片: the one that was read is not the one to sign with. */
    fun otherCard() {
        if (step != Step.CARD || cardBusy) return
        flow?.forgetCard()
        toCard()
    }

    /** 下一步 once the card was read: the account. */
    fun toAccount() {
        if (step == Step.CARD && !cardBusy && cardName != null) step = Step.ACCOUNTS
    }

    /** 上一步 of the account typed before the PIN: the card that was read; with none to go back to, the card proof is given up. */
    fun backFromBefore() {
        if (first) step = Step.CARD else cancel()
    }

    /** What is said of a stop before the card signed. A card that expired may have been replaced: the settings have the way on then. */
    private fun said(stop: Stop, at: Messages.At): String? = messages.stop(stop, at, newCardInSettings)

    // The account, before the PIN ------------------------------------------------------

    /** The account of a first island proof, or another account, to be typed before the PIN. */
    private fun fillBefore(account: String) {
        accountsMode = AccountsMode.BEFORE
        fields.clear()
        fields[Platforms.THREADS.platform] = account
        rowMessages.clear()
        listMessage = null
    }

    /** 下一步 of the account typed before the PIN: on to the PIN, or under the field why not. Nothing is asked of the server. */
    private fun beforeNext() {
        val f = flow ?: return
        val platform = Platforms.THREADS.platform
        val username = typed(platform)
        rowMessages.clear()
        when {
            username.isEmpty() -> rowMessages[platform] = copy.say("accounts.need_one")
            !inFormat(f, platform, username) -> rowMessages[platform] = messages.formatHint(platform)
            else -> toPin()
        }
    }

    /** Whether [username] is in its platform's format: against the card's state once it is known. A flow that is over reads as in format; its stop is told. */
    private fun inFormat(f: CardProof, platform: String, username: String): Boolean = try {
        if (status == null) f.inFormatBefore(platform, username) else f.inFormat(platform, username)
    } catch (e: Stop) {
        stopped(e)
        true
    }

    // The PIN --------------------------------------------------------------------------

    /** The PIN's step, its field empty. */
    private fun stopsRememberedAccount(account: String?): Boolean {
        if (purpose == Purpose.Get || purpose == Purpose.NewCard || keptDisplay != ProofDisplay.REDACTED) return false
        if (account.isNullOrEmpty() || account != keptProofs.redactedName) return false
        cancel()
        notice = copy.say("stops.account_redacted")
        return true
    }

    private fun toPin() {
        if (stopsRememberedAccount(if (thirdTap) typed(Platforms.THREADS.platform) else listBefore()[Platforms.THREADS.platform])) return
        pin.clear()
        pinBusy = false
        pinMessage = null
        pinStop = null
        pinEnded = null
        pinKept = false
        signs = signsOf(purpose, kept, typed(Platforms.THREADS.platform), thirdTap, taiwanToday().toString())
        published = (signs as? Signs.Publishes)?.said
        step = Step.PIN
        checkNfc()
    }

    /** Whether the screen before a tap says NFC is off, before a PIN is typed: looked at as it comes up, and as the app is in front again. */
    fun checkNfc() {
        if (step == Step.PIN || step == Step.CARD) nfcOff = !thirdTap && !wiring.card.nfcOn
    }

    /** The PIN for one tap, as a card takes it; null when there is none, or one no card takes: what to do about it is under the field, and no panel comes up. */
    private fun typedPin(): TypedPin? {
        if (pin.rejectedEdit) return null
        val typed = pin.typed()
        if (typed == null) {
            // Never sent without a PIN: no panel.
            pinMessage = copy.say("app_pin.need_pin")
            pinStop = null
            return null
        }
        // A PIN no card takes is not sent: it is typed again.
        val block = SecureChannel.pinBlock(typed.bytes)
        if (block == null) {
            typed.wipe()
            pin.clear()
            pinMessage = copy.say("app_pin.pin_format")
            pinStop = null
            return null
        }
        block.fill(0)
        return typed
    }

    /** The button of 用自然人憑證簽署: the tap, with the PIN in its field until the card has signed. */
    fun sign() {
        if (pinBusy || thirdTap || nfcOff || step != Step.PIN) return
        tapCard()
    }

    /**
     * "上一步" of the PIN's step. For another tap: back to the accounts as the card has them. Where the account was typed first: back to
     * it, as typed. Otherwise this is the first screen, and there is none: the card proof is given up. The PIN goes in any case.
     */
    fun backFromPin() {
        // Another tap is under way: the button is shut, and the system's back does as little.
        if (pinBusy) return
        when {
            pinEnded == PinEnd.HOME -> cancel()
            pinEnded != null -> pinFromStart()
            thirdTap || fillsFirst(purpose) -> {
                pin.clear()
                flow?.pinDone()
                step = Step.ACCOUNTS
            }
            else -> cancel()
        }
    }

    /**
     * 重新輸入 PIN 碼, after a stop that ended the card proof, and 換一張卡片 of 這是另一張自然人憑證: a new one, connected before its first screen
     * ([begin]); an account typed before the PIN is kept. What stops it is said where the button is.
     */
    fun pinFromStart() {
        if (pinBusy || readBusy) return
        val account = if (fillsFirst(purpose)) typed(Platforms.THREADS.platform) else ""
        val from = step
        published = null
        // A new card proof asks the server again: the answer the last one stopped at may have been the reason.
        askConfigAgain()
        val f = newFlow(startConfig)
        pin.clear()
        // Not readBusy: no card is asked for, and the screen stays as it is, its buttons shut.
        pinBusy = true
        step(
            f,
            { f.connect() },
            {
                // The card's state, if it was known, was that of the card proof that is over.
                status = null
                single = null
                consequence = null
                signedList = null
                readBusy = false
                pinBusy = false
                begin(account)
                if (purpose == Purpose.Switch && account.isNotEmpty()) toPin()
            },
            { stop ->
                readBusy = false
                pinBusy = false
                // From 這是另一張自然人憑證: it has no place to say why.
                if (from == Step.ANOTHER_CARD) {
                    dropAll()
                    return@step notStarted(stop)
                }
                if (replacesHome(stop)) return@step
                val said = said(stop, Messages.At.READ) ?: copy.say("common.halted")
                val past = PastStop(stop.requestId, Messages.reportable(stop))
                if (from == Step.READ) {
                    readSigned = false
                    readItems = items(tapList.size, 0, false)
                    readMessage = said
                    readStop = past
                    readButton = readButtonAfter(stop, over = true, signed = false)
                } else {
                    pinMessage = said
                    pinStop = past
                    pinEnded = pinEndAfter(stop)
                }
            },
        )
    }

    // The tap --------------------------------------------------------------------------

    /** "上一步" of a tap that stopped: the PIN's step, the PIN in its field, where it can be corrected. Where the card proof is over or the card has signed, from the PIN again. */
    fun backFromRead() {
        // An update goes on by itself from the tap to the home screen: its record may be public already.
        if (tapRuns || pinBusy) return
        when (readButton) {
            ReadButton.HOME -> return cancel()
            ReadButton.PIN_AGAIN, ReadButton.RETRY -> return pinFromStart()
            else -> {}
        }
        pinMessage = null
        pinStop = null
        step = Step.PIN
        checkNfc()
    }

    /** The home screen in front again: asks the server whether card proofs are stopped, or resumed, meanwhile, and what its minimum app version is now. */
    fun checkConfig() {
        if (step == Step.HOME) askConfigAgain()
    }

    /**
     * The home screen asks the server for its config each time it opens, as the web page does (design/copy/card-proof.md, step 1: the
     * maintainer stopping card proofs is said before anything is asked for); a start asks again. Not while an answer is still to come.
     */
    private fun askConfigAgain() {
        synchronized(this) { if (config.isDone) config = askConfig() }
    }

    /** The list the card signs, decided before the tap: for every platform the app knows, the account or "" (design/copy/card-proof.md, "app：每個畫面"). */
    private fun listBefore(): Map<String, String> {
        val threads = Platforms.THREADS.platform
        val none = Platforms.known.associate { it.platform to "" }
        return when (purpose) {
            Purpose.Get, Purpose.NewCard, Purpose.Switch -> none + (threads to typed(threads))
            Purpose.Withdraw -> none
            // The account the phone remembers.
            Purpose.Update, is Purpose.Face -> none + (threads to (keptProofs.redactedName ?: kept?.account ?: ""))
        }
    }

    /**
     * The button of 用自然人憑證簽署, and "再感應一次": the tap. The card's certificate is read and checked, or is the one read before
     * ([CardProof.readCard]); then it gets the PIN, and signs the scope string and the declaration code of the list decided
     * before. What needs the network comes after it, the card gone.
     */
    fun tapCard() {
        val f = flow ?: return
        // Pressed twice before the button was shut: one tap.
        if (readBusy || (step != Step.READ && step != Step.PIN)) return
        if (stopsRememberedAccount(listBefore()[Platforms.THREADS.platform])) return
        pinLeft = false
        val typed = typedPin()
        if (typed == null) {
            step = Step.PIN
            return
        }
        val list = listBefore()
        var doneCount = 0
        pinMessage = null
        pinStop = null
        senseDemo = SenseDemoPlayer(senseJson)
        cardCame = false
        tapList = if (published != null) TapList.PUBLISHES else if (f.cardRead) TapList.SIGNS else TapList.ALL
        readBusy = true
        readSigned = false
        readMessage = null
        readStop = null
        readButton = ReadButton.TAP
        readItems = items(tapList.size, 0, true)
        step = Step.READ
        // The list the card signs, if it does: read only once the card's state is known, which may be at 再試一次 ([retryCardState]).
        signedList = list.filterValues { it.isNotEmpty() }
        step(
            f,
            f.preparePinStep(typed) {
                f.signBoth(typed, list, events(f) { item ->
                    doneCount = tapList.after(item) ?: doneCount
                    readItems = items(tapList.size, doneCount, true)
                    if (item == CardProof.Item.CHECK) {
                        // The card has signed: the PIN is the flow's alone, and the signatures' time runs.
                        readSigned = true
                        pin.clear()
                        // The app was left as the card signed.
                        if (pinLeft && published != null) giveUpLeft()
                    }
                })
            },
            ::cardStateKnown,
        ) { readStopped(it, doneCount) }
    }

    private fun hideKept(shortId: String, left: Int): Boolean {
        val saved = keptProofs.hideAfterCardState(shortId, left)
        keptChanged()
        if (!saved) {
            cancel()
            notice = copy.say("common.halted")
        }
        return saved
    }

    /** The tap stopped, or what follows it, [doneCount] items of its list done: what it says, and the way on. */
    private fun readStopped(stop: Stop, doneCount: Int) {
        readBusy = false
        val redacted = stop.values["card"]?.takeIf { stop.code == "redacted_current" || stop.code == "unknown_redacted_platform" }
        if (redacted != null) {
            val left = stop.values.getValue("left").toInt()
            if (!hideKept(redacted.take(10), left)) return
            if (stop.code == "redacted_current") return showRedacted(redacted, left)
        }
        if (pinRefused(stop)) return
        if (stop.code == "idle") return stopped(stop)
        if (replacesHome(stop)) return
        val f = flow
        val over = f?.over != false
        val signed = f?.signed == true
        // The app was left before the card had signed: the PIN is gone, and is typed again; nothing is said of the one before, unless
        // the card may have got it and counted a try.
        if (pinLeft && !over && !signed && !typesAgain(stop)) return toPin()
        if (over || signed) pin.clear()
        val said = said(stop, Messages.At.READ)
        val past = PastStop(stop.requestId, Messages.reportable(stop))
        if (!over && typesAgain(stop)) {
            f.pinDone()
            toPin()
            // An answer the app does not know has no sentence yet.
            pinMessage = said ?: copy.say("common.halted")
            pinStop = past
            return
        }
        // The panel was closed: as before the button, the PIN in its field.
        if (!over && !signed && stop.values["reason"] == CardException.Reason.CANCELLED.name) {
            step = Step.PIN
            return checkNfc()
        }
        readButton = readButtonAfter(stop, over, signed)
        // Nothing was asked of the card: no item of the list was begun.
        val untouched = readButton == ReadButton.TAP
        readItems = items(tapList.size, if (untouched) 0 else doneCount, false, halted = !untouched)
        readMessage = said ?: copy.say("common.halted")
        readExpired = stop.code == "certificate" && stop.values["problem"] == "expired"
        readStop = past
    }

    /**
     * The button of the PIN's step, and "再感應一次": another tap, once the card's state is known and another list was chosen than the one it
     * signed, with the PIN typed again, or the one the flow kept.
     */
    fun confirmCard() {
        val f = flow ?: return
        // Pressed twice before the button was shut: one tap.
        if (pinBusy || !thirdTap) return
        if (stopsRememberedAccount(typed(Platforms.THREADS.platform))) return
        pinLeft = false
        if (CardProof.over(heldFor(), waits = true)) return stopped(Stop("idle"))
        // The PIN the flow kept since the card signed, when the field holds none.
        if (f.pinKept && pin.length == 0) return tapAgain(f, null)
        val typed = typedPin() ?: return
        tapAgain(f, typed)
    }

    /**
     * The card signs the list chosen on the accounts, which is not the one it signed. [typed]: the PIN of the field,
     * the flow's from here on; null for the one the flow kept.
     */
    private fun tapAgain(f: CardProof, typed: TypedPin?) {
        pinLeft = false
        pinMessage = null
        pinStop = null
        pinBusy = true
        step(
            f,
            f.preparePinStep(typed) { f.signAgain(typed, events(f) {}) },
            {
                pinBusy = false
                pinKept = false
                signedList = consequence?.accounts?.toMap()
                toConfirmed()
            },
            ::pinStopped,
        )
    }

    /** The confirmation is next, and no tap follows: the PIN goes now, in the field and in the flow (design/copy/card-proof.md, "app：每個畫面", 用自然人憑證簽署). */
    private fun toConfirmed() {
        flow?.pinDone()
        pin.clear()
        // Not at the button: no tap comes between it and the submission, only the proof, and the pictures would come after it.
        if (purpose != Purpose.Withdraw) prepareFaces()
        confirmShown = SystemClock.elapsedRealtime()
        step = Step.CONFIRM
    }

    /**
     * The app's screen is not seen any more ([MainActivity.onStop]): the PIN goes at once (issue #947). Back on the PIN's step the field is
     * empty, and 感應卡片 goes back to it; a sentence that says the PIN is still there goes too. The card's signatures stay, for their 5 minutes.
     */
    fun left() {
        // An update has no confirmation: left before its record was handed over, it is not sent.
        // [direct] by itself: the proof made, the flow has dropped the signatures, and the record is not handed over yet.
        if (published != null && (direct || (flow?.signed == true && (status == null || step == Step.CONFIRM))) && giveUpLeft()) return
        val busy = pinBusy || readBusy
        if (!busy && pin.length == 0 && flow?.pinKept != true) return
        pinLeft = busy
        pin.clear()
        flow?.forgetPin()
        when {
            // What the tap comes to says where to go on.
            busy -> {}
            // Signed: only the card's state is asked again.
            step == Step.READ -> if (readButton != ReadButton.RETRY) toPin()
            else -> pinAgain()
        }
    }

    /** The app was left before an update was sent: it is over, and the home screen says so. False when the record is on its way. */
    private fun giveUpLeft(): Boolean {
        if (flow?.giveUp() != true) return false
        dropAll()
        notice = copy.say("app_sign.left")
        askConfigAgain()
        step = Step.HOME
        opened()
        return true
    }

    /** The PIN is to be typed, and nothing is said of the one before. */
    private fun pinAgain() {
        pinKept = false
        pinMessage = null
        pinStop = null
    }

    /** 再試一次 after the tap: the card's state asked again, after the server turned it away as too many. Nothing is signed again. */
    fun retryCardState() {
        val f = flow ?: return
        if (readBusy || pinBusy) return
        if (CardProof.over(heldFor(), waits = false)) return stopped(Stop("idle"))
        pinLeft = false
        readMessage = null
        readStop = null
        readBusy = true
        readItems = items(tapList.size, tapList.checked, true)
        step(f, { f.retryCardState() }, ::cardStateKnown) { readStopped(it, tapList.checked) }
    }

    /**
     * The card signed, and its state is known. What the list it signed does is what was pressed: the confirmation, the PIN
     * dropped; of an update, with all as the screen said, the proof and the submission. Otherwise the accounts as the card has
     * them, the PIN the flow's until a list is chosen there.
     */
    private fun cardStateKnown(signed: CardProof.Signed) {
        // What was typed before the PIN, for the field of the accounts as the card has them.
        val threads = Platforms.THREADS.platform
        val hidden = signed.status.slots.firstOrNull { it.currentRedacted && it.platform == threads }
        if (hidden != null && !hideKept(signed.status.shortId, hidden.switchesLeft)) return
        val before = if (fillsFirst(purpose)) typed(threads) else null
        pin.clear()
        readBusy = false
        if (byAnotherCard(purpose, kept, signed)) {
            // No tap follows with this PIN, and nothing the screen said is to be sent any more.
            published = null
            flow?.pinDone()
            status = signed.status
            single = messages.onePlatform(signed.status)
            step = Step.ANOTHER_CARD
            return
        }
        if (!signed.status.dailyLimit && signed.status.slots.any { it.currentRedacted }) {
            val entries = listNow(signed.status) + (threads to listBefore()[threads].orEmpty())
            published = null
            status = signed.status
            single = messages.onePlatform(signed.status)
            throughAccounts = false
            choose(entries)
            return
        }
        val q = signed.consequence
        val ending = q?.let(messages::ending)
        val pressed = q != null && ending != null && asPressed(purpose, ending, q.rows, kept?.account)
        if (q == null || ending == null || !pressed || !signed.sameList || signed.status.dailyLimit) return showAccounts(signed.status)
        val said = published
        // Another island proof than the one the screen said, though its account is the same: what the card has, nothing sent.
        if (said != null && !asPublished(said, signed.status, ending, q)) return showAccounts(signed.status)
        status = signed.status
        single = messages.onePlatform(signed.status)
        // The accounts as the card has them are no screen of this card proof, unless 上一步 of the confirmation makes them one.
        openAccounts(accountsModeOf(purpose, messages.accountsView(signed.status)))
        if (before != null && (accountsMode == AccountsMode.SWITCH || messages.accountsView(signed.status) is Messages.FillView)) fields[threads] = before
        throughAccounts = false
        consequence = q
        // Said before the card signed, and all of it as said: no confirmation. But after midnight, the new date first.
        val f = flow
        if (said == null || f == null || f.signedDate != said.date || q.today != said.date) return toConfirmed()
        f.pinDone()
        prepareFaces()
        direct = true
        progress(f, 0) { f.declare(it) }
    }

    /** 用這張卡取得島民證明 of 這是另一張自然人憑證: the confirmation of the list this card signed, and from there as its first island proof. */
    fun getWithThisCard() {
        val f = flow ?: return
        if (step != Step.ANOTHER_CARD || pinBusy) return
        try {
            consequence = f.choose(listBefore())
        } catch (e: Blocked) {
            return stopped(Stop("state"))
        } catch (e: Stop) {
            return stopped(e)
        }
        cameFor = purpose
        purpose = Purpose.NewCard
        throughAccounts = false
        toConfirmed()
    }

    /**
     * A PIN the card refused: the card proof is over, the PIN gone, and the home screen says so with the tries the card says
     * are left (design/copy/card-proof.md, "PIN 碼不正確之後"). False for any other stop.
     */
    private fun pinRefused(stop: Stop): Boolean {
        val lines = messages.pinRefused(stop, flow?.maskedName ?: "") ?: return false
        flow?.end(stop)
        dropAll()
        notice = lines.joinToString("\n")
        askConfigAgain()
        step = Step.HOME
        opened()
        return true
    }

    /** The PIN is for another tap: the card's state is known, and another list than the one it signed was chosen. */
    val thirdTap: Boolean get() = status != null

    /** The PIN is the one the flow kept since the card signed, and in no field: the card has taken it, and the tap is made again with it or given up. */
    val pinFromFirstTap: Boolean get() = thirdTap && pinKept && pin.length == 0

    /** Another tap stopped: what is said under the PIN's field, and the way on. */
    private fun pinStopped(stop: Stop) {
        pinBusy = false
        if (pinRefused(stop)) return
        if (stop.code == "idle") return stopped(stop)
        if (replacesHome(stop)) return
        if (step != Step.PIN) {
            // The tap began on the accounts, with the PIN the flow kept: what it stopped at is said where the PIN is.
            pinEnded = null
            pinKept = false
            nfcOff = false
            // Not the list of the first tap, which the screen said then.
            signs = Signs.Chosen
            step = Step.PIN
        }
        val left = pinLeft
        // The tap was to have the PIN the flow kept, and the app was left before it began.
        if (left && stop.code == "state") return pinAgain()
        if (left) pinKept = false
        val after = afterTap(stop, pin.length > 0, pinKept)
        pinMessage = messages.stop(stop, after.at)
        pinStop = PastStop(stop.requestId, Messages.reportable(stop))
        val reason = stop.values["reason"]
        when {
            // The card may have got the PIN when it left: the PIN is typed again, never resent by itself.
            reason == CardException.Reason.PIN_MAYBE_SENT.name -> {
                flow?.pinDone()
                pin.clear()
                pinKept = false
                if (pinMessage == null) pinMessage = copy.say("common.halted")
            }
            // The flow has ended and dropped the signatures. The field must drop its copy of the PIN as well.
            stop.code == "card" && flow?.over == true -> {
                pin.clear()
                pinKept = false
                pinEnded = pinEndAfter(stop)
                if (pinMessage == null) pinMessage = copy.say("common.halted")
            }
            // The PIN did not reach a card, or the tap was cancelled: the same PIN, the tap again.
            stop.code == "card" || stop.code == "other_card" -> {
                if (left) return pinAgain()
                pinKept = after.shut
                if (pinMessage == null && reason != CardException.Reason.CANCELLED.name) pinMessage = copy.say("common.halted")
            }
            else -> {
                pin.clear()
                pinKept = false
                pinEnded = pinEndAfter(stop)
                if (pinMessage == null) pinMessage = copy.say("common.halted")
            }
        }
    }

    // Step 4 ---------------------------------------------------------------------------

    /** The accounts as the card has them: what the list the card signed does is not what was pressed, or cannot be sent. */
    private fun showAccounts(status: CardProof.Status) {
        if (status.dailyLimit) flow = null
        published = null
        this.status = status
        single = messages.onePlatform(status)
        openAccounts(accountsModeOf(purpose, messages.accountsView(status)))
        step = Step.ACCOUNTS
        throughAccounts = true
    }

    /** A screen of step 4 as it first shows: each field holds the account its row has now; the one of accounts.switch is empty. */
    private fun openAccounts(mode: AccountsMode) {
        val status = status ?: return
        accountsMode = mode
        fields.clear()
        for (slot in status.slots) if (slot.known) fields[slot.platform] = slot.current ?: ""
        if (mode == AccountsMode.SWITCH) messages.switchSlot(status)?.let { fields[it.platform] = "" }
        rowMessages.clear()
        listMessage = null
    }

    /** "改成別的帳號": the same step, with a field for the other account. */
    fun switchAccount() {
        // Only with an account to change: the screen is drawn from that row.
        if (status?.let(messages::switchSlot) != null) openAccounts(AccountsMode.SWITCH)
    }

    /** "修改帳號清單": the same step, with a row for each platform. */
    fun editList() = openAccounts(AccountsMode.EDIT)

    /** 上一步 of the screens opened from step 4: back to what the card declares, nothing typed kept. */
    fun backToDeclared() = openAccounts(AccountsMode.OPEN)

    /** The card's list as it is: each platform the screens offer, its account now or "". */
    private fun listNow(status: CardProof.Status): Map<String, String> = status.slots.filter { it.known }.associate { it.platform to (it.current ?: "") }

    /** "更新島民證明": the list as it is, to step 5. */
    fun refresh() {
        choose(listNow(status ?: return))
    }

    /** "停用 @alice 的島民證明" (one platform): the list without it, to step 5. */
    fun withdraw() {
        choose(listNow(status ?: return).mapValues { "" })
    }

    /** What is typed into a row's field. What was said of the row and of the list when a button was last pressed is no longer about what is there. */
    fun type(platform: String, text: String) {
        fields[platform] = text
        rowMessages.remove(platform)
        listMessage = null
    }

    /** What is in a row's field, tidied the way its platform writes an account. */
    fun typed(platform: String): String = Platforms.of(platform)?.normalize(fields[platform] ?: "") ?: ""

    /** The account of a row, if what is typed is in the platform's format; says so under the row if not. For "預覽". */
    fun previewUrl(platform: String): String? {
        val f = flow ?: return null
        val username = typed(platform)
        if (username.isEmpty()) return null
        rowMessages.remove(platform)
        if (!inFormat(f, platform, username)) {
            rowMessages[platform] = messages.formatHint(platform)
            return null
        }
        return if (flow == null) null else Platforms.of(platform)?.profileUrl?.invoke(username)
    }

    /** The list 下一步 of a screen with fields would send, as typed now; null where the screen has none, or an empty field goes nowhere. */
    private fun listTyped(): Map<String, String>? {
        val status = status ?: return null
        return when (accountsMode) {
            AccountsMode.BEFORE, AccountsMode.WITHDRAW -> null
            AccountsMode.SWITCH -> messages.switchSlot(status)?.platform?.let { platform -> typed(platform).takeIf { it.isNotEmpty() }?.let { listNow(status) + (platform to it) } }
            AccountsMode.OPEN, AccountsMode.EDIT -> fields.keys.associateWith { typed(it) }
        }
    }

    /**
     * Whether the card must sign again for the list [entries]: it is not the one the card signed, with the accounts the card
     * keeps on platforms the app does not know (ADR-0019). The line under the button says so before it is pressed
     * (app_accounts.tap_again).
     */
    private fun tapsAgain(entries: Map<String, String>?): Boolean {
        val status = status ?: return false
        val signed = signedList ?: return false
        if (entries == null || flow == null) return false
        val kept = status.slots.filter { !it.known && it.current != null }.associate { it.platform to it.current!! }
        return entries.filterValues { it.isNotEmpty() } + kept != signed
    }

    /** Under 更新島民證明 of what the card declares. */
    val refreshTapsAgain: Boolean get() = tapsAgain(status?.let(::listNow))

    /** Under 停用 @alice 的島民證明. */
    val withdrawTapsAgain: Boolean get() = tapsAgain(status?.let { listNow(it).mapValues { "" } })

    /** Under 下一步 of a screen with fields, by what is typed now. */
    val nextTapsAgain: Boolean get() = tapsAgain(listTyped())

    /** "下一步" of a screen with fields: the list as typed, to step 5. */
    fun toConfirm() {
        if (accountsMode == AccountsMode.BEFORE) return beforeNext()
        val status = status ?: return
        if (accountsMode != AccountsMode.SWITCH) return choose(fields.keys.associateWith { typed(it) })
        val platform = messages.switchSlot(status)?.platform ?: return
        val username = typed(platform)
        if (username.isEmpty()) {
            // Withdrawing is the other action: an empty field goes nowhere.
            rowMessages[platform] = copy.say("accounts.need_one")
            return
        }
        choose(listNow(status) + (platform to username))
    }

    /**
     * Step 5 for the list [entries], or under a row or the list why it cannot be sent. Whatever was pressed on step 4, what
     * goes on is one list. The card signed it already: the confirmation. Another list: the card signs it first, at a tap with
     * the PIN the flow kept, or typed again when that one is gone.
     */
    private fun choose(entries: Map<String, String>) {
        val f = flow ?: return
        // A tap is under way.
        if (pinBusy) return
        rowMessages.clear()
        listMessage = null
        try {
            consequence = f.choose(entries)
            when {
                !f.needsTap -> toConfirmed()
                f.pinKept && CardProof.over(heldFor(), waits = true) -> stopped(Stop("idle"))
                f.pinKept -> tapAgain(f, null)
                else -> toPin()
            }
        } catch (e: Blocked) {
            when (e.reason) {
                "username" -> rowMessages[e.platform!!] = messages.formatHint(e.platform)
                "switch_limit" -> {
                    val slot = status?.slots?.find { it.platform == e.platform }
                    rowMessages[e.platform!!] = if (slot?.lastRedacted == true) copy.say("accounts.row_used_up", "switches_used" to slot.switchCount) else copy.say("accounts.row_cannot_switch")
                }
                "daily_limit" -> listMessage = status?.let(messages::dailyLimit)
                else -> listMessage = copy.say("accounts.need_one")
            }
        } catch (e: Stop) {
            stopped(e)
        }
    }

    // Step 5 ---------------------------------------------------------------------------

    /**
     * "上一步" of step 5: the screen of step 4 the button was pressed on, its fields as they were typed; of an update, which went
     * past it, what the card declares and the three things to do.
     */
    fun backToAccounts() {
        val hidden = status?.slots?.firstOrNull { it.currentRedacted }
        if (hidden != null) return showRedacted(status?.card?.scopedId, hidden.switchesLeft)
        consequence = null
        // To 這是另一張自然人憑證, where this one came from.
        cameFor?.let {
            purpose = it
            cameFor = null
            step = Step.ANOTHER_CARD
            return
        }
        throughAccounts = true
        step = Step.ACCOUNTS
    }

    /** When the confirmation could be seen, the panel of the tap gone, by a clock that only goes forward. */
    private var confirmShown: Long? = null

    /**
     * The button of step 5: the proof of the two signatures the card made, and the submission. No card, and nothing to take back
     * after it: a press meant for the screen before, or made as the confirmation came up by itself, is none ([confirmationPressed]).
     */
    fun declare() {
        val f = flow ?: return
        val shown = confirmShown ?: return
        if (step != Step.CONFIRM || !confirmationPressed(shown, SystemClock.elapsedRealtime())) return
        if (f.idleExpired()) return stopped(Stop("idle"))
        progress(f, 0) { f.declare(it) }
    }

    /** 再試一次 under step 5's list: the same record sent again. */
    fun retryDeclare() {
        val f = flow ?: return
        if (step != Step.PROGRESS || progressButton != ProgressButton.RETRY) return
        progress(f, 1) { f.resubmit() }
    }

    /** The proof and the submission: [run] on the card proof, the first [from] items done already. Of an update ([direct]) they are the last ones of the tap's list. */
    private fun progress(f: CardProof, from: Int, run: (CardProof.Events) -> CardProof.Done) {
        var doneCount = from
        proofTime = (proofTime ?: ProofProgressTime()).resume(SystemClock.elapsedRealtime())
        submissionAnnouncement = SubmissionAnnouncement()
        progressMessage = null
        progressStop = null
        progressButton = ProgressButton.NONE
        val show = { n: Int, running: Boolean ->
            if (direct) readItems = items(tapList.size, tapList.known + n, running) else progressItems = items(2, n, running)
        }
        show(from, true)
        step = if (direct) Step.READ else Step.PROGRESS
        step(
            f,
            {
                run(events(f) {
                    doneCount++
                    if (doneCount < 2) show(doneCount, true)
                })
            },
            { done ->
                // The progress screen can stay up while the app loads the card face.
                proofTime = proofTime?.pause(SystemClock.elapsedRealtime())
                show(2, false)
                this.done = done
                dropAll(keepDone = true)
                keep(done)
                onDone(done)
                hangDemo = HangDemoPlayer(hangTimeline)
                when {
                    done.accounts.isNotEmpty() -> recorded(done)
                    // Nothing else is left to say it: the home screen does not know what step 5 said.
                    done.answer.mismatches.isNotEmpty() -> step = Step.WITHDRAWN
                    // Everything withdrawn: no card, nothing to hang; the home screen is the introduction, and says so.
                    else -> finish()
                }
            },
            { stop ->
                proofTime = proofTime?.pause(SystemClock.elapsedRealtime())
                if (stop.code == "idle") return@step stopped(stop)
                if (replacesHome(stop)) return@step
                // Why is said under the two items alone, as for any other card proof.
                direct = false
                step = Step.PROGRESS
                progressItems = items(2, doneCount, false, halted = true)
                progressMessage = messages.stop(stop, Messages.At.DECLARE)
                progressStop = PastStop(stop.requestId, Messages.reportable(stop))
                progressButton = if (stop.values["code"] == "account_redacted") ProgressButton.CHANGE_ACCOUNT else progressButtonAfter(stop)
            },
        )
    }

    // After the record: what was recorded, 選一張卡面, 放到 Threads, or the home screen --------------------

    /**
     * The record is in the proof log, an account is left: the face named before the card proof is chosen now, with the new permit;
     * then what was recorded, where it is not what the confirmation said, and the way on ([afterRecorded]). Until then the list
     * of the submission stays on the screen.
     */
    private fun recorded(d: CardProof.Done) = facesFor(d) {
        if (messages.recorded(d).isEmpty()) afterRecorded() else step = Step.RECORDED
    }

    private fun hiddenAfterRecording(d: CardProof.Done) = keptDisplay?.hidesCard == true &&
        kept?.shortId == d.shortId && kept?.ordinal == d.answer.ordinal

    /**
     * For a card that had no account before, 選一張卡面; for another account, 放到 Threads 個人檔案; the home screen for the same one,
     * once the card it puts down is here.
     */
    fun afterRecorded() {
        val d = done ?: return
        when {
            hiddenAfterRecording(d) -> finish()
            !messages.hadAccount(d) -> step = Step.FACES
            messages.ending(d) == Ending.CHANGED -> step = Step.HANG
            finishing -> {}
            else -> {
                finishing = true
                whenPictureHere { if (done === d) finish() }
            }
        }
    }

    /** [then] once the card as it is now is here to be put down, its image downloaded and decoded ([keptPicture]), or will not be ([PictureWait]). */
    private fun whenPictureHere(then: () -> Unit) {
        val nothingMore = pictureWait.start(here = keptPicture != null, then)
        // After everything there is to ask and write of it, which is queued by now.
        keeper.execute { imager.execute { main.post(nothingMore) } }
    }

    private val pictureWait = PictureWait { ms, run -> main.postDelayed(run, ms) }

    // The faces --------------------------------------------------------------------------------

    /** The list of faces and the previews, one after the other, never in the way of a card proof's requests. */
    private val facesWorker = Executors.newSingleThreadExecutor { Thread(it, "faces") }

    /** The face picked sent to the server, one at a time; a preview that is slow does not hold it. */
    private val choosingWorker = Executors.newSingleThreadExecutor { Thread(it, "choosing") }

    /** The thumbnails of the faces, as many at a time as the row has on the screen. */
    private val thumbnailWorker = Executors.newFixedThreadPool(4) { Thread(it, "thumbnails") }

    private val faceLists = FaceLists(backend, System::currentTimeMillis)

    /** Set on the main thread; whether one is still the one on the screen is looked at on others. */
    @Volatile
    private var faceChoice: FaceChoice? = null

    /** What 選一張卡面 and the page of faces show (faces/FaceChoice.kt); null when neither is there. */
    var faces by mutableStateOf<FacesState?>(null)
        private set

    /** The page of faces is open over the home screen (換一張卡面). */
    var facesPage by mutableStateOf(false)
        private set

    /** The face to reveal in the grid, with the identity of the link that opened it. */
    var facesLink by mutableStateOf<FaceLink?>(null)
        private set
    private var faceLinkRequest = 0
    private var firstFaceLink: FaceLink? = null

    /** The face named before the card proof is being chosen, or [facesGoingOn]: the buttons wait. */
    var facesBusy by mutableStateOf(false)
        private set

    /** 選這張卡面 or 換成這一張 was pressed, and waits until the server has the face picked. */
    var facesGoingOn by mutableStateOf(false)
        private set

    /** The thumbnails that came, by their path: the same for every card, and never changed (docs/api/card-proof.md, `faces`). */
    val thumbnails = mutableStateMapOf<String, ByteArray>()
    private val thumbnailsAsked = java.util.Collections.synchronizedSet(HashSet<String>())

    /**
     * What 選一張卡面 shows that is the same for every card, the list and the thumbnails of its first page, asked for with nothing
     * of the card while the confirmation is read and the proof is computed, so that it is here by then (#880).
     */
    private fun prepareFaces() = facesWorker.execute {
        for (f in faceLists.get()?.categories?.firstOrNull()?.faces.orEmpty().take(FIRST_FACES)) thumbnail(f.thumbnail)
    }

    /** The card the faces are of: the one of the card proof done, or the one kept on the home screen. */
    val facesShortId: String? get() = done?.shortId ?: kept?.shortId

    private fun facePage(shortId: String, ordinal: Long?): ByteArray = try {
        keptProofs.facePage(shortId, ordinal)
    } finally {
        if (keptProofs.kept?.hiddenBy != null) keptChanged()
    }

    /** [run] for [c] on the faces' thread, then what it shows, if [c] is still the one on the screen. */
    private fun withFaces(c: FaceChoice, busy: Boolean = false, on: Executor = facesWorker, run: () -> Unit, then: () -> Unit = {}) {
        if (busy) facesBusy = true
        on.execute {
            try {
                run()
                // As when it is pulled down: what is kept of a card the server does not have any more is deleted.
                if (on === choosingWorker && c.gone) {
                    keptProofs.refresh()
                    keptChanged()
                }
                // A permit the server takes no more is not kept (#900).
                if (on === choosingWorker) c.ended?.let(keptProofs::dropPermit)
            } finally {
                main.post {
                    if (faceChoice !== c) return@post
                    if (busy) facesBusy = false
                    faces = c.state
                    then()
                }
            }
        }
    }

    /**
     * The faces for the card of the card proof [d] done, with its permit, good until the moment the answer
     * gave, which the phone keeps too ([keep]); with no moment, in memory only, for as long as the card proof's screens are
     * there and half an hour at most. The face named before it is chosen now; [then] once it was, or was not.
     */
    private fun facesFor(d: CardProof.Done, then: () -> Unit) {
        val same = kept?.takeIf { it.shortId == d.shortId && it.ordinal == d.answer.ordinal }
        val card = d.card
        val keptPermit = keptPermitOf(d)
        val permit = d.answer.facePermit?.let { if (card == null) null else Permit(it, card, keptPermit?.let { k -> k.expires * 1000 } ?: (System.currentTimeMillis() + PERMIT_MS), keptPermit) }
        val c = FaceChoice(backend, System::currentTimeMillis, d.shortId, d.answer.ordinal, same?.face, null, permit, faceLists) { facePage(d.shortId, d.answer.ordinal) }
        show(c)
        facesPage = false
        val want = (purpose as? Purpose.Face)?.code
        if (want != null) return withFaces(c, busy = true, on = choosingWorker, run = { c.chooseNow(want).card?.let { told(c, it) } }, then = then)
        withFaces(c, run = { c.list() }) {
            // A link lookup waiting on the same worker can have finished while the proof was being recorded.
            val link = firstFaceLink.takeUnless { messages.hadAccount(d) }
            if (link != null) firstFaceLink = null
            if ((step == Step.FACES || step == Step.RECORDED) && link != null && link.request == faceLinkRequest &&
                c.state.list?.face(link.code) != null) {
                revealFace(link)
            }
        }
        then()
    }

    /** [c] the choosing on the screen: a preview or a choosing of the one before, still under way, no longer holds the buttons. */
    private fun show(c: FaceChoice?) {
        faceChoice = c
        faces = c?.state
        facesLink = null
        limitAsked = false
        facesBusy = false
        facesGoingOn = false
    }

    /**
     * The server said what the card has [now]: the phone keeps its face, and the version the link shared from now on has (#736,
     * 定了的, 6), before anything goes on: the home screen never shares the link of the face before (#879). On the thread that
     * chooses. Its name and credit not known (no list), the server says them (`card-page`), as after a card proof; the image
     * of the new version is asked for when its preview had not come.
     */
    private fun told(c: FaceChoice, now: CardNow) {
        // The card proof that gave the permit is the one kept by then.
        keeping?.get()
        keptProofs.chose(c.shortId, c.ordinal, now.face, now.cardImageVersion, now.image)
        keptChanged()
        // Not after what the card proof asked of the card with the face before.
        imager.execute {
            // The image first: the home screen waits for it, not for the name.
            keptProofs.fillImage()
            keptChanged()
            if (now.face?.name?.isEmpty() == true) {
                keptProofs.refresh()
                keptChanged()
            }
        }
    }

    /** A face pressed, the card shown with it: only previewed, the button is the one that chooses ([useFace], [useFirstFace]; #1001). */
    fun pickFace(code: String) {
        val c = faceChoice ?: return
        if (facesBusy) return
        c.pick(code, keeps = facesPage)
        faces = c.state
        askLimitOnce(c)
        // Of the face chosen already too, when its preview did not come.
        withFaces(c, run = { c.preview(code) })
    }

    /**
     * 選這張卡面: the face previewed is sent, and once the server has it, on to 放到 Threads 個人檔案; with the card's own, on at once. Not
     * chosen, the screen stays and says why, the card its own again: pressed again, on with that.
     */
    fun useFirstFace() {
        val c = faceChoice ?: return
        if (facesBusy || step != Step.FACES) return
        if (c.state.picked == null) {
            step = Step.HANG
            return
        }
        c.use()
        settleFace(c) { step = Step.HANG }
    }

    /**
     * On the page of faces without a permit still good, the day's limit is asked of the server, once for the page: when it
     * opens, or when the permit turns out not to be good (#736, 定了的, 23; #902).
     */
    private fun askLimitOnce(c: FaceChoice, then: (() -> Unit)? = null) {
        if (!facesPage || limitAsked || c.state.permitted(System.currentTimeMillis())) return
        limitAsked = true
        withFaces(c, busy = then != null, run = { c.askLimit() }, then = then ?: {})
    }

    private var limitAsked = false

    /** What the phone keeps of the permit of the card proof [d]: the permit with its moment, none when the answer gave no moment. */
    private fun keptPermitOf(d: CardProof.Done): KeptPermit? = d.answer.facePermit?.let { text -> d.answer.facePermitExpires?.let { KeptPermit(text, it) } }

    /**
     * 換一張卡面 of the home screen: the page of faces for the island proof kept, with the permit the phone keeps for it while
     * it is good (#900): 換成這一張 chooses the face previewed, with no card. Without one, the day's limit is asked of the server once,
     * before a card is read (#736, 定了的, 23).
     */
    fun openFacesFromHome() = openFacesFromHome(null)

    private fun openFacesFromHome(list: FaceList?) {
        val k = kept ?: return
        if (k.hiddenBy != null) return
        val now = System.currentTimeMillis()
        // Sent alone: the phone keeps no scoped ID to name the card with.
        val permit = keptProofs.permit(now)?.let { Permit(it.text, null, it.expires * 1000, it) }
        val c = FaceChoice(backend, System::currentTimeMillis, k.shortId, k.ordinal, k.face, null, permit, faceLists) { facePage(k.shortId, k.ordinal) }
        if (list != null) c.list(list)
        show(c)
        facesPage = true
        // One after the other, so that the faces do not wait for the limit to be answered.
        if (list == null) {
            withFaces(c, run = { c.list() })
            askLimitOnce(c)
        }
    }

    /** Opens a listed face for preview. With no proof yet, the first picker uses the link after the normal card proof. */
    fun openLinkedFace(code: String) {
        val currentStep = step
        if (currentStep != Step.FACES && currentStep != Step.HOME) return
        if (gate != null || starting || hangFromHome || facesBusy) return
        val first = currentStep == Step.HOME && kept == null
        val previous = faceChoice
        facesWorker.execute {
            val list = faceLists.get() ?: return@execute
            if (list.face(code) == null) return@execute
            main.post {
                if (gate != null) return@post
                if (first && kept == null) {
                    firstFaceLink = FaceLink(++faceLinkRequest, code)
                    return@post
                }
                if (step != currentStep || starting || hangFromHome || facesBusy) return@post
                if (faceChoice !== previous && facesLink == null) return@post
                if (step == Step.HOME && !facesPage) openFacesFromHome(list) else faceChoice?.list(list)
                revealFace(FaceLink(++faceLinkRequest, code))
            }
        }
    }

    private fun revealFace(link: FaceLink) {
        val c = faceChoice ?: return
        // An outside intent can pick the thumbnail. Only a press in the app can ask for anything of the card.
        c.pick(link.code, keeps = facesPage)
        facesLink = link
        faces = c.state
    }

    /** 上一步 of the page of faces, and the system's back: the home screen again, the card as it was. Not while one is being chosen: the home screen would show the face before. */
    fun closeFaces() {
        if (facesBusy || !facesPage) return
        facesPage = false
        val c = faceChoice
        show(null)
        // The server has not said which face the card has since a choosing failed: the home screen shows what it says now.
        if (c?.settled == false) refreshKept()
    }

    /** The server has the face chosen on the page of faces: the home screen, and the card put down with it. */
    private fun faceChosen(c: FaceChoice) {
        facesBusy = true
        facesGoingOn = true
        whenPictureHere {
            if (faceChoice !== c) return@whenPictureHere
            facesBusy = false
            closeFaces()
            // As every other day: nothing was just finished but the face.
            finished = null
            cardLands = keptPicture != null
        }
    }

    /** The face picked sent, and waited for with the buttons held ([FaceChoice.settle]); [then] once the server has it. Not chosen, the screen stays and says why. */
    private fun settleFace(c: FaceChoice, then: () -> Unit) {
        facesGoingOn = true
        val before = c.failures
        var settled = false
        withFaces(c, busy = true, on = choosingWorker, run = { settled = c.settle(before) { told(c, it) } }) {
            facesGoingOn = false
            if (settled) then() else askLimitOnce(c)
        }
    }

    /**
     * The button of the page of faces. 換成這一張 ([chooses]): the face previewed is sent, and once the server has it, back to
     * where the page was opened from; not chosen, the page stays and says why, or offers the update (#1001). Without a
     * permit, the card proof that gives one, the face previewed chosen right after it (更新島民證明後換上).
     */
    fun useFace(chooses: Boolean) {
        val c = faceChoice ?: return
        val s = c.state
        val picked = s.picked ?: return
        if (facesBusy) return
        if (chooses) {
            c.use()
            return settleFace(c) { faceChosen(c) }
        }
        val view = facesPageView(copy, s, System.currentTimeMillis(), pauseReason)
        if (!view.enabled) return
        if (facesLink != null && !limitAsked) return askLimitOnce(c) { useFace(chooses = false) }
        val wanted = s.list?.face(picked).let { Purpose.Face(picked, it?.name ?: "", it?.thumbnail) }
        if (c.settled) return start(wanted)
        // The server has not said which face the card has since the last one failed: asked before the page is left.
        settleFace(c) { start(wanted) }
    }

    /** A face's thumbnail, asked for once; [thumbnails] has it when it comes. */
    fun thumbnail(path: String) {
        if (!thumbnailsAsked.add(path)) return
        thumbnailWorker.execute {
            val png = try {
                backend.thumbnail(path)
            } catch (e: ServerException) {
                null
            }
            main.post {
                if (png != null) thumbnails[path] = png else thumbnailsAsked.remove(path)
            }
        }
    }

    // The home screen ---------------------------------------------------------------------

    /**
     * The island proof the phone keeps, and its image (design/copy/app.md, "主畫面"): read from the phone when the app opens,
     * never asked of the server then (ADR-0016). Null: the home screen is the introduction.
     */
    var kept by mutableStateOf<KeptProof?>(keptProofs.kept)
        private set
    /** Read in the background as the app opens: not on the thread that draws the screen. */
    var keptImage by mutableStateOf<ByteArray?>(null)
        private set

    /** [keptImage] decoded, when it is the card's as it is now; null until then: the home screen draws the card itself. */
    var keptPicture by mutableStateOf<ImageBitmap?>(null)
        private set

    /** Pulled down: `card-page` is under way. */
    var refreshing by mutableStateOf(false)
        private set

    /** What is kept, read and written one at a time, never in the way of a card proof's requests. */
    private val keeper = Executors.newSingleThreadExecutor { Thread(it, "kept") }.also { it.execute { keptChanged() } }

    /** The image of the card with the face just chosen. */
    private val imager = Executors.newSingleThreadExecutor { Thread(it, "card image") }

    /** Keeping what the last card proof got: until it is done, a face chosen for that card has nothing to be written to. */
    @Volatile
    private var keeping: Future<*>? = null

    /** Not on the main thread: the image is decoded here, so that the screen has it whole from its first frame. */
    private fun keptChanged() {
        val png = keptProofs.imageNow
        if (png == null) decoded = null
        val picture = png?.let { decoded?.takeIf { (of, _) -> of === png }?.second ?: BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
        if (png != null && picture != null) decoded = png to picture
        main.post { keptIs(png, picture) }
    }

    /** The image decoded last, and what from: it is told of more than once. */
    @Volatile
    private var decoded: Pair<ByteArray, ImageBitmap>? = null

    private fun keptIs(png: ByteArray?, picture: ImageBitmap?) {
        kept = keptProofs.kept
        keptDisplay = keptProofs.display
        keptImage = keptProofs.image
        // Another by now: whoever changed it tells so too.
        keptPicture = picture.takeIf { png === keptProofs.imageNow }
        if (keptPicture != null) pictureWait.came()
        if (kept == null) onForgotten()
        // The server has no such card any more, told while its link was shown: the introduction, not a screen with nothing on it.
        if ((kept == null || kept?.hiddenBy != null) && hangFromHome) backFromHangFromHome()
        if (kept?.hiddenBy != null && facesPage) {
            facesPage = false
            show(null)
        }
        if ((step == Step.FACES || step == Step.HANG) && done?.let(::hiddenAfterRecording) == true) finish()
    }

    var keptDisplay by mutableStateOf(keptProofs.display)
        private set

    /**
     * A card proof was done on this phone: the island proof it got is the one kept, without asking (#736, 定了的, 7), and
     * then what the server says of it now, and its image. Everything withdrawn: nothing is kept.
     */
    private fun keep(d: CardProof.Done) {
        keptDisplay = if (d.accounts.isEmpty()) null else ProofDisplay.PENDING
        if (d.accounts.isEmpty()) {
            // At once, as after 忘記: the home screen comes up before what is queued is done.
            kept = null
            keptImage = null
        }
        // What was drawn before this card proof is not put down.
        keptPicture = null
        val got = Got(d.shortId, d.accounts.firstOrNull { it.first == Platforms.THREADS.platform }?.second, d.answer.ordinal, d.date, d.answer.cardImageVersion, keptPermitOf(d), d.answer.seq)
        val saved = keeper.submit<Boolean> {
            val ok = keptProofs.keep(got)
            keptChanged()
            ok
        }
        keeping = saved
        keeper.execute {
            if (!saved.get()) return@execute
            // What the server says of the card now, and its image (design/copy/app.md, "主畫面").
            keptProofs.afterCardProof(imageCame = ::keptChanged)
            keptChanged()
            // The face may have been changed elsewhere since the phone last asked: the one a press is compared with.
            main.post {
                val c = faceChoice?.takeIf { it.shortId == got.shortId && it.ordinal == got.ordinal } ?: return@post
                keptProofs.kept?.takeIf { it.shortId == got.shortId && it.ordinal == got.ordinal }?.let {
                    c.startsFrom(it.face)
                    faces = c.state
                }
            }
        }
    }

    /** Pulled down on the home screen: what is kept is replaced by what the server says now, or deleted (KeptProofs.refresh). */
    fun refreshKept() {
        if (refreshing || kept == null) return
        refreshing = true
        keeper.execute {
            try {
                keptProofs.refresh()
            } finally {
                keptChanged()
                main.post { refreshing = false }
            }
        }
    }

    /**
     * "忘記" of the settings: nothing of the island proof is left on the phone, and the home screen is the introduction at once
     * (design/copy/privacy/: nothing of it is left in the app).
     */
    fun forgetKept(): Boolean {
        // Here, not after what is queued: an answer to a pull under way, written to the screen before, would show the card again.
        if (!keptProofs.forget()) return false
        kept = null
        keptDisplay = null
        onForgotten()
        keptImage = null
        keptPicture = null
        decoded = null
        hangFromHome = false
        // Nor what the page of faces has, and the permit to change its face, in memory.
        show(null)
        facesPage = false
        // A card proof that began under the settings goes on as what it is.
        if (step == Step.HOME && !starting) purpose = Purpose.Get
        return true
    }

    /** "放到 Threads 個人檔案上" of the home screen: the whole of step 6 for the island proof kept. */
    var hangFromHome by mutableStateOf(false)
        private set

    fun showHangFromHome() {
        if (kept == null) return
        hangDemo = HangDemoPlayer(hangTimeline)
        hangFromHome = true
    }

    /** 完成 of step 6 shown from the home screen: the home screen again. */
    fun backFromHangFromHome() {
        hangFromHome = false
        hangDemo = null
    }

    // After the submission --------------------------------------------------------------------

    /** Step 4's 今天已經到了一天的上限 showed the whole of step 6 (重新放上連結); 上一步 goes back to it. */
    var hangFromLimit by mutableStateOf(false)
        private set

    /** 重新放上連結 of step 4's 今天已經到了一天的上限: the whole of step 6 for the accounts the card declares now. */
    fun showHangFromLimit() {
        if (status == null) return
        hangDemo = HangDemoPlayer(hangTimeline)
        hangFromLimit = true
    }

    /** 上一步 of the whole step 6 shown from step 4: step 4's 今天已經到了一天的上限 again. */
    fun backFromHangFromLimit() {
        hangFromLimit = false
        hangDemo = null
    }

    /**
     * The card proof is done, and its last screen with it: 完成 of step 6 (nothing checks the profile,
     * ADR-0003), that of 你的島民證明 where there is no step 6 and of the screen of a withdrawal recorded otherwise. The home
     * screen, with what the phone keeps now.
     */
    fun finish() {
        val d = done ?: return
        val said = if (d.accounts.isEmpty()) messages.withdrawn(single) else emptyList()
        val did = messages.finished(d)
        val others = messages.othersOnHome(d)
        val c = faceChoice
        cancel()
        withdrawn = said
        finished = did?.let { JustFinished(it, taiwanToday(), others) }
        // The server has not said which face the card has since a choosing failed: the one kept may be the one before.
        cardLands = did != null && keptPicture != null && c?.settled != false
        // The face the card proof was for.
        if (c?.state?.failed == Failed.NotChanged) notice = copy.say("app_faces.not_changed")
        if (c?.settled == false) refreshKept()
        // A card that had an account skipped the first picker; the home picker can now preview the linked face.
        val link = firstFaceLink
        firstFaceLink = null
        if (link != null && d.accounts.isNotEmpty()) openLinkedFace(link.code)
    }

    /** 完成 of 放到 Threads was pressed, and waits for the card the home screen puts down. */
    var finishing by mutableStateOf(false)
        private set

    /** 完成 of 放到 Threads: the home screen, once the card it puts down is here. */
    fun finishHanging() {
        val d = done ?: return
        if (finishing) return
        // Which card it is now is asked after it ([finish]).
        if (faceChoice?.settled == false) return finish()
        finishing = true
        whenPictureHere { if (done === d) finish() }
    }

    /**
     * The reminder's notification was pressed: the screens after the submission are over, as their last button does. Not while
     * the server has yet to have the face picked, or to say which it has: 下一步 waits for that, and the home screen would
     * share the link of the face before (#879).
     */
    fun finishForReminder() {
        if (!step.submitted || facesBusy || faceChoice?.settled == false) return
        finish()
    }

    /**
     * 複製連結 of step 6 was pressed (spec/counts.md, `done_copy_link`): counted whether or not the clipboard took it, under
     * the attempt ID of the card proof that was done.
     */
    fun copiedLink() {
        attempt?.afterDone("done_copy_link")
    }

    fun shareSheetPressed() = counts.shareSheetPressed()

    // Leaving ----------------------------------------------------------------------------

    /**
     * The app was left (its activity finished) while this process goes on: the attempt of a card proof that was done is
     * dropped, so 複製連結 after done is not counted when the app is opened again (spec/counts.md, "Actions of a card
     * proof"). The screen stays; the next card proof begins a new attempt at the home screen, as it would.
     */
    fun leftApp() {
        if (attempt?.done == true) attempt = null
        // Left: the early-access code is typed again (#1759).
        earlyAccessCode = null
        withdrawn = emptyList()
        finished = null
        cardLands = false
    }

    /** "取消" on the panel of a tap. */
    fun cancelTap() {
        flow?.cancelTap()
    }

    /** "取消" of steps 4 and 5, "回到開頭", the end of a card proof ([finish]): drops the PIN and everything else; back to the home screen. */
    fun cancel() {
        dropAll()
        askConfigAgain()
        step = Step.HOME
        opened()
    }

    /** A stop outside the lists: the card proof is over. The counts are told why, unless the flow told them already. */
    private fun stopped(stop: Stop) {
        if (asksEarlyAccess(stop)) return
        flow?.end(stop)
        showStopped(stop)
    }

    private fun showStopped(stop: Stop) {
        val hadConfirmation = confirmShown != null
        dropAll()
        notice = when {
            stop.code != "idle" -> null
            hadConfirmation -> copy.say("app_before.confirm_idle")
            else -> copy.say("app_before.before_confirm_idle")
        }
        askConfigAgain()
        step = Step.HOME
        opened()
    }

    /**
     * A tap that found what stands in the place of the home screen: this build went past the server's minimum version since the home screen
     * asked, or the phone has no NFC. Everything is dropped, back to the home screen, which is replaced ([gate]). A stop for the early-access
     * code goes to its screen instead ([asksEarlyAccess]). False for any other stop.
     */
    private fun replacesHome(stop: Stop): Boolean {
        if (asksEarlyAccess(stop)) return true
        when {
            stop.code == "min_app" -> minApp = MinApp.TooOld(stop.values.getValue("from"))
            stop.code == "card" && stop.values["reason"] == CardException.Reason.NO_NFC.name -> hasNfc = false
            else -> return false
        }
        dropAll()
        step = Step.HOME
        opened()
        return true
    }

    /** The app is back in front, so recheck the flow's deadline immediately. */
    fun checkIdle() {
        flow?.expireIfHeldTooLong()
    }

    private fun dropAll(keepDone: Boolean = false) {
        redactedCard = null
        confirmShown = null
        flow?.cancel()
        flow = null
        working = false
        panel = null
        senseDemo = null
        cardBusy = false
        cardName = null
        published = null
        cameFor = null
        pin.clear()
        pinBusy = false
        pinMessage = null
        pinStop = null
        readBusy = false
        // A start whose answer will not be told any more (step() tells only the card proof that is there): 下一步 is pressed again.
        starting = false
        status = null
        hangFromLimit = false
        hangFromHome = false
        accountsMode = AccountsMode.OPEN
        fields.clear()
        rowMessages.clear()
        listMessage = null
        consequence = null
        signedList = null
        if (!keepDone) {
            proofTime = null
            direct = false
            throughAccounts = false
            show(null)
            facesPage = false
            done = null
            finishing = false
            single = null
            hangDemo = null
        }
    }

    private companion object {
        /**
         * How long the app takes a permit to be good: the server's 30 minutes run from when it wrote the record, a little
         * before its answer came (docs/api/card-proof.md, `face_permit`).
         */
        const val PERMIT_MS = 29 * 60_000L
        /** The items of 感應卡片: read, checked, not revoked. */
        const val CARD_ITEMS = 3

        /** The thumbnails of 選一張卡面 asked for before it is there: about what its first page shows. */
        const val FIRST_FACES = 12

        /** How long the panel says the card can be taken away before it closes. */
        const val PANEL_DONE_MS = 1200L
    }
}
