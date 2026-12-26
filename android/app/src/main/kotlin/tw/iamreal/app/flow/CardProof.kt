package tw.iamreal.app.flow

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import tw.iamreal.app.backend.Backend
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.faces.CardKey
import tw.iamreal.app.card.Card
import tw.iamreal.app.card.CardConnection
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.PinSource
import tw.iamreal.app.card.TapCancel
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.DeviceCoreException
import tw.iamreal.app.core.ProofBudget
import tw.iamreal.app.core.ProofFiles
import java.time.Instant
import java.time.ZoneOffset
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread

/**
 * One card proof, without a screen: the card signs both messages at one tap.
 *
 *   begin()            the start: the server's config, asked with the
 *                      mark of a start; turned away as too many, nothing more
 *   connect()          the server's config, read: the start's; asked without
 *                      the mark when there is none. All that can stop a
 *                      card proof before a PIN is asked for. A challenge
 *                      is asked for, before the CRL's index, and not waited for
 *   readCard()         a first island proof only: a tap without a PIN. The
 *                      certificates, which the core checks, the CRL, the tree
 *                      and the proof's files. Nothing that stops it ends the
 *                      card proof. The PIN goes to this card only
 *   forgetCard()       another card is to be read
 *   inFormatBefore()   whether an account typed before the PIN is in its
 *                      platform's format; nothing signed, nothing sent
 *   signBoth(pin, entries)
 *                      the list is decided before the tap; the challenge of
 *                      connect(), or a new one ([HELD_CHALLENGE_MS]), in
 *                      hand before the panel opens. The tap: the
 *                      certificates, which the core checks; then the PIN
 *                      once; the card signs the scope string and the
 *                      declaration code of that list. After it, the card
 *                      gone: the CRL is downloaded and checked, the tree
 *                      built, the proof's files checked (unless readCard()
 *                      did); only then the
 *                      card's state, and what the list does by it
 *   retryCardState()   the card's state again, after the server turned it
 *                      away as too many; nothing signed again
 *   choose(entries)    what another list would do; nothing signed, nothing
 *                      sent. [needsTap] when it is not the list the card signed
 *   signAgain(pin?)    one more tap, only for a list that is not the one signed: the
 *                      same card, then the PIN; the declaration code of the
 *                      new list with the same challenge
 *   pinDone()          no tap will follow: the PIN is dropped
 *   declare()          no card: the proof from the two signatures; the
 *                      submission. Only for the list the card signed
 *   resubmit()         the same record again, after no answer or a rejection for load; nothing signed again
 *   giveUp()           drops everything, unless the record is on its way
 *   cancel()           drops everything
 *
 * Every check and every computation is the core's (device-core/, through
 * [DeviceCore]); this class asks the card, the server and the core in
 * order. The core refuses a scoped ID before every check has passed, so a
 * step out of order here sends nothing that names the card.
 *
 * Where each secret is:
 *   PIN            from the caller, kept here from signBoth() until [pinDone]
 *                  (the screen knows no tap follows), [forgetPin] (the app
 *                  was left), [cancel] or a stop; overwritten then, and the
 *                  card's copy once the card has answered it. It has no
 *                  clock of its own (issue #947). A PIN the card refuses ends
 *                  the card proof. Never written anywhere
 *   certificate    the chosen one, here (to compare at another tap) and in
 *                  the core's session; overwritten at the end
 *   signatures     here from the tap until the proof is made, [cancel], a
 *                  stop, or [IDLE_MS] after the tap; overwritten then
 *   name           in the core, which gives out only its two ends
 *                  ([maskedName])
 * Nothing of a card proof under way is written to storage. Stored are the
 * highest CRL number used, per issuer key ([CrlNumbers]), and the card proof
 * device ID ([Counts]).
 *
 * The counts ([Counts]): each step the table names is sent once as it is
 * reached; a stop that ends the card proof as `stop`, one the screen offers
 * to try again as `retry`; a card that left during a tap as an action. The
 * cardholder leaving is not attempt. Nothing waits for them.
 *
 * The steps that wait for a card or a server block: each is called on a
 * background thread, one at a time. [choose], [inFormat] and [inFormatBefore] ask only the
 * core and return at once. [cancel] may be called from any thread: a step
 * under way finds the card proof ended after its next wait and goes no
 * further.
 */
class CardProof(
    private val deps: Deps,
    /**
     * What `config` answered when the cardholder last started a card proof (`GET /api/v1/config?start`, [begin]), for one
     * that does not begin there (重新輸入 PIN 碼): the `config` it asks is not counted against the site-wide limit, and when that one is
     * turned away as too many, the card proof goes on with this one (docs/api/card-proof.md, `config`). Null: none.
     */
    started: ByteArray? = null,
) {
    interface Deps {
        fun accountRandom(bytes: ByteArray) = systemAccountRandom(bytes)

        val backend: Backend
        val card: Card

        /**
         * The body of `GET /api/v1/config`. The app asks when it opens and keeps the answer for the card
         * proofs of this run; this waits for it. Throws [ServerException] when the server did not answer.
         */
        fun config(): ByteArray

        /** Opens a session of the core: [DeviceCore.sessionOpen] in the app that goes out. */
        fun openSession(): Long

        fun recordsRequest(session: Long, files: ProofFiles, accounts: ByteArray, challenge: ByteArray, scope: ByteArray, code: ByteArray): ByteArray =
            DeviceCore.sessionRecordsRequest(session, files, proofBudget(), accounts, challenge, scope, code)

        /** The proof files for the certificate's issuer (ADR-0035). */
        fun proofFiles(issuer: String): ProofFiles

        /** Sampled immediately before giving the proof request to the core. */
        fun proofBudget(): ProofBudget = ProofBudget()

        /** The phone's clock, in milliseconds since 1970. */
        fun now(): Long

        val interruptedProof: InterruptedProof? get() = null

        /** The app's own build, the `versionCode` (spec/min-app.md). */
        val appBuild: Int

        val crlNumbers: CrlNumbers

        /** The counts of this run of the app: the card proof device ID of the submission. */
        val counts: Counts

        /** This card proof's counts ([Counts.attempt]): the screen may have sent its `open` already. */
        val attempt: Counts.Attempt

        /** A clock that only goes forward, in milliseconds: how long a timed step took. */
        fun elapsed(): Long = System.nanoTime() / 1_000_000

        /** Replace the deadline callback on the app's thread, or remove it when [look] is null. */
        fun scheduleHeld(ms: Long, look: (() -> Unit)?) {}
        fun heldExpired(f: CardProof) {}
    }

    /** The highest CRL number the phone has used, per issuer key (spec/device-checks.md): stored by the app, with the card proof device ID. */
    interface CrlNumbers {
        fun get(issuer: String): String?

        fun set(issuer: String, number: String)
    }

    /** What the screen is told while a step runs. Called on the step's thread. */
    interface Events {
        /** An item of the list of the step is done. */
        fun done(item: Item) {}

        /** The panel of a tap: what it shows now, or null when it closes. */
        fun tap(panel: Tap?) {}

        /** The submission had no answer, or the challenge was used: the card's state is asked whether the record got through. */
        fun checking() {}
    }

    enum class PauseReason(val code: String) {
        MAINTENANCE("maintenance"),
        PROOF_UNTRUSTED("proof_untrusted"),
        UNKNOWN("unknown");

        companion object {
            fun of(code: String?): PauseReason = entries.firstOrNull { it.code == code } ?: UNKNOWN
        }
    }

    /** [CARD] and [CHECK] once the card has signed, or was read without a PIN; [CARD] alone when its certificate did not pass. [CRL]: every check has passed. */
    enum class Item { CARD, CHECK, CRL, PROVED }

    /** [READ]: the card was read at a tap without a PIN, and can be taken away. */
    enum class Tap { WAITING, READING, READ, SIGNING, SIGNED }

    /** One row of the card's list as the server reports it. */
    class Slot(
        val platform: String,
        /** False for a platform the app does not know: its account is kept as it is. */
        val known: Boolean,
        val current: String?,
        val lastDeclared: String?,
        val switchCount: Int,
        val switchesLeft: Int,
        val lastRedacted: Boolean = false,
        val currentRedacted: Boolean = false,
    )

    class Status(
        val shortId: String,
        /** `YYYY-MM-DD`, or null for a card without a valid record. */
        val lastCardProof: String?,
        /** The days from it to today. */
        val daysSince: Int?,
        val slots: List<Slot>,
        /** The platforms of the server's table the app knows. */
        val tablePlatforms: List<String>,
        /** The server writes no more records of the card today (`card-state`'s `daily_limit`). */
        val dailyLimit: Boolean,
        /** The most records of one card the server writes with one date (`card-state`'s `daily_limit`): the number the screen says. */
        val recordsPerDay: Int,
        val today: String,
        /** The card as `card-state` was asked of it (its scope string and scoped ID): in memory only, to choose a face with the permit of its card proof. */
        val card: CardKey? = null,
    )

    /** What a list does on one platform (spec/list-consequence.md, a row). */
    class Row(val platform: String, val known: Boolean, val kind: String, val username: String, val current: String?, val previous: String?, val switchesLeft: Int?)

    class Consequence(
        /** The list the card signs: `platform` and `username`, in order. */
        val accounts: List<Pair<String, String>>,
        val rows: List<Row>,
        val today: String,
        /** [rows] as the core wrote them: what it compares the server's answer with ([Answer.of]). */
        internal val rowsJson: ByteArray,
    )

    /** What the server says the record is on one platform: an element of its answer's `kinds`. */
    class Recorded(
        val platform: String,
        val kind: String,
        /** The account: the list's for that platform, or for `withdraw` the one withdrawn. */
        val username: String?,
        /** The cards that declare this account once the record is applied; null when the answer has no such count. */
        val accountCards: Long?,
    )

    /**
     * The server's answer to the submission, a `201`, as the core read it (spec/records-response.md). The
     * record is in the proof log whatever the answer holds: what cannot be read is null, never a failure.
     */
    class Answer(
        /** The record's `seq` and hash; both null when nothing of the answer is told. */
        val seq: Long?,
        val recordHash: String?,
        /** The card's ordinal, for the text suggested for sharing; null when it cannot be read, or nothing of the answer is told. */
        val ordinal: Long?,
        /**
         * The version of the card page's link preview, for the link suggested for sharing (`?v=`); null when it
         * cannot be read, or nothing of the answer is told.
         */
        val cardImageVersion: String?,
        /** What the server says the record is on each platform, in ascending order; null when it cannot be read. */
        val kinds: List<Recorded>?,
        /** The platforms on which [kinds] differs from the confirmation screen's rows, in ascending order; empty when [kinds] is null. */
        val mismatches: List<String>,
        /**
         * The permit to choose a face for the card (`face_permit`); null when the answer had none (the card declares no
         * account on Threads) or it cannot be read. The phone keeps it with the island proof (home/KeptProofs.kt; #900).
         */
        val facePermit: String? = null,
        /** The moment [facePermit] expires, in seconds since the epoch (`face_permit_expires`); null when the answer did not say, or there is no permit. */
        val facePermitExpires: Long? = null,
    ) {
        companion object {
            /** An answer of which nothing is told. */
            val NOTHING = Answer(null, null, null, null, null, emptyList())

            /**
             * Reads [response], the body of the `201`, against [rowsJson], the rows the confirmation screen
             * showed. The app cannot check the answer; the core only compares.
             */
            fun of(response: ByteArray, rowsJson: ByteArray): Answer {
                // The record is in the proof log: the core failing to read its answer does not undo it.
                return try {
                    read(JSONObject(String(DeviceCore.recordsResponse(response, rowsJson), Charsets.UTF_8)))
                } catch (e: DeviceCoreException) {
                    NOTHING
                } catch (e: org.json.JSONException) {
                    NOTHING
                }
            }

            /** The core's output (the header, idc_records_response). */
            private fun read(read: JSONObject): Answer {
                val kinds = read.optJSONArray("kinds")
                val mismatches = read.getJSONArray("mismatches")
                return Answer(
                    if (read.isNull("seq")) null else read.getLong("seq"),
                    if (read.isNull("record_hash")) null else read.getString("record_hash"),
                    if (read.isNull("ordinal")) null else read.getLong("ordinal"),
                    if (read.isNull("card_image_version")) null else read.getString("card_image_version"),
                    kinds?.let {
                        (0 until it.length()).map { i ->
                            val k = it.getJSONObject(i)
                            Recorded(k.getString("platform"), k.getString("kind"), if (k.isNull("username")) null else k.getString("username"), if (k.isNull("account_cards")) null else k.getLong("account_cards"))
                        }
                    },
                    (0 until mismatches.length()).map { mismatches.getString(it) },
                    if (read.isNull("face_permit")) null else read.optString("face_permit").takeIf { it.isNotEmpty() },
                    if (read.isNull("face_permit_expires")) null else read.optLong("face_permit_expires").takeIf { it > 0 },
                )
            }
        }
    }

    /**
     * The card proof is in the proof log. [expected] is what the confirmation screen said the list would do;
     * [answer] what the server says it recorded.
     */
    class Done(
        val expected: List<Row>,
        val answer: Answer,
        val date: String,
        val shortId: String,
        val accounts: List<Pair<String, String>>,
        /**
         * The last day the card's certificate is valid, its date in Taiwan; null if it could not be read. In
         * memory only, for the reminder's sentence of a card that expires before it (ui/Reminder.kt); never stored.
         */
        val validUntil: java.time.LocalDate?,
        /** The card the record is of, to choose a face for it with [Answer.facePermit] while its screens are there; in memory only, never stored. */
        val card: CardKey? = null,
    )

    private var config: ByteArray? = null
    private var startConfig: ByteArray? = started

    /** [begin] has been called. */
    private var begun = false
    private var platformsJson: ByteArray? = null
    private var session = 0L
    private var certificate: ByteArray? = null
    private var certificateIndex = -1
    private var issuer = ""
    private var validUntil: java.time.LocalDate? = null

    /**
     * The name on the card of the last tap with all but its ends masked (王○明), for the sentence after a PIN the card refused; "" until a
     * card was read, and for one without. It stays when everything else is dropped, until this object goes.
     */
    @Volatile var maskedName = ""
        private set

    private val pins = PinHolder(IDLE_MS, ::moment)
    private var scopeSignature: ByteArray? = null

    /** The card's signature of the declaration code of [signedAccountsJson] with [signedChallenge]. */
    private var codeSignature: ByteArray? = null
    private var signedAccountsJson: ByteArray? = null
    private var signedRecordAccounts: ByteArray? = null
    private var signedChallenge: String? = null

    /** The list [signBoth] was given: what the card's state is read against, at [retryCardState] too. */
    private var intended: Map<String, String>? = null
    var recoveringCard: String? = null
    private var cardState: ByteArray? = null

    /** The request [cardState] was asked with, to ask again whether a record got through ([foundInCardState]). */
    private var cardStateRequest: ByteArray? = null
    private var status: Status? = null
    private var chosen: Consequence? = null
    private var chosenAccountsJson: ByteArray? = null

    /** The server turned the card's state away as too many: [retryCardState] asks again. */
    private var cardStateTurnedAway = false

    /** The record the server did not answer or turned away as too many, and what [Done] is made of: [resubmit] sends it again. */
    private class Unsent(
        val record: ByteArray, val shown: Consequence, val challenge: String, val shortId: String, val recordsPerDay: Int, val card: CardKey?,
        /** The card's state before the record, and the request it was asked with. */
        val stateBefore: ByteArray, val stateRequest: ByteArray,
    )

    private var unsent: Unsent? = null

    /** The challenge asked for before the CRL's index: what came, when it was asked for ([Deps.now]) and on which date in Taiwan. */
    private class Held(val challenge: String, val askedAt: Long, val day: String)

    private var held: Held? = null

    /** The challenge [connect] asked for, which the first screen does not wait for. */
    private var asking: FutureTask<Held?>? = null

    /** This card proof's counts. */
    private val attempt = deps.attempt

    /**
     * The PIN ([TypedPin.typing]) the card has accepted at some tap, also one that then failed. A card that leaves while that
     * PIN is on its way is a card that left: the PIN is right, and the cardholder can have it sent again (issue #133). Of a PIN
     * with one character changed nothing is known.
     */
    @Volatile private var acceptedTyping: Int? = null

    @Volatile private var ended = false

    /** [readCard] is under way: what stops it does not end the card proof. */
    private var reading = false

    /** The card was read without a PIN, and passed every check that needs no signature. A PIN goes to it alone. */
    @Volatile
    var cardRead = false
        private set

    /** The challenge in hand when that card's CRL was asked for; null when there was none. */
    private var checkedAfter: String? = null

    /** The record is with the server, or on its way there: it cannot be called back. */
    @Volatile
    private var handedOver = false

    /** The date of the challenge the card signed, which is the record's: `YYYY-MM-DD`; null before. */
    val signedDate: String? get() = signedChallenge?.take(10)

    /** The tap under way, to give it up from another thread. */
    @Volatile private var tapCancel: TapCancel? = null

    private fun nowSeconds(): Long = deps.now() / 1000

    /** Today's date in Taiwan by the phone's clock. */
    private fun today(): String = Instant.ofEpochMilli(deps.now()).atOffset(ZoneOffset.ofHours(8)).toLocalDate().toString()

    /**
     * A challenge, asked for before the CRL's index is (#553): the server accepts the root of the second newest CRL only for a
     * challenge issued before it learned of the newest, or at most 2 minutes after (spec/revocation-tree.md, "Who checks what").
     * A challenge asked for before the phone read the index is that, whenever the list changes after. Any failure leaves none:
     * [signBoth] asks then, as it would have. The core checks it when it is used, before the tap. Asked on a thread of its own: the
     * first screen comes up meanwhile.
     */
    private fun askEarly() {
        val askedAt = deps.now()
        val day = today()
        asking = FutureTask {
            try {
                Held(deps.backend.challenge(), askedAt, day)
            } catch (e: ServerException) {
                null
            }
        }.also { thread(name = "challenge", isDaemon = true) { it.run() } }
    }

    /** The challenge of [askEarly], once its answer is there. */
    private fun takeAsked() {
        val asked = asking ?: return
        asking = null
        held = try {
            asked.get()
        } catch (e: ExecutionException) {
            null
        }
    }

    /**
     * The challenge of [connect], if it was asked for less than [HELD_CHALLENGE_MS] ago and today is the date in Taiwan it
     * was asked on; null otherwise. A new date would make it `challenge_not_today`.
     */
    private fun usableHeld(): String? {
        val h = held ?: return null
        val age = deps.now() - h.askedAt
        return h.challenge.takeIf { age >= 0 && age < HELD_CHALLENGE_MS && h.day == today() }
    }

    /** After every wait: a card proof that ended meanwhile goes no further, and keeps nothing. */
    private fun live() {
        if (!ended) return
        drop()
        throw Stop("cancelled")
    }

    /**
     * Stores something the card proof keeps (the session, the certificate, the PIN, a signature): not once
     * it has ended. [cancel] overwrites what is kept under the same lock, so nothing is stored behind it.
     */
    private fun keep(store: () -> Unit) {
        synchronized(this) { if (!ended) return store() }
        live()
    }

    /** Ends the card proof with [stop]: everything is dropped. But nothing is over for a card that was only read: the same one, or another, is read again. */
    private fun fail(stop: Stop): Nothing {
        if (!reading) {
            drop()
            deps.interruptedProof?.finish(proofMarker)
        }
        throw stop
    }

    /**
     * Runs a step of the card proof, and tells the counts why it stopped: as `stop` if the card proof is over, as `retry`
     * if the screen offers the step again on it.
     */
    private inline fun <T> counting(step: () -> T): T = try {
        step()
    } catch (e: Stop) {
        // A call refused as out of order (`state`) changed nothing, also after the card proof was over: nothing to count.
        if (e.code != "state") Counts.reasonOf(e)?.let { if (ended) attempt.stop(it) else attempt.retry(it) }
        throw e
    }

    /** The card proof is over for [stop], which the screen found ([Counts]): everything is dropped. */
    fun end(stop: Stop) {
        Counts.reasonOf(stop)?.let(attempt::stop)
        cancel()
    }

    /**
     * The minimum app version of [config] at the phone's clock now (spec/min-app.md; ADR-0035: before a PIN is asked for and
     * before a card is tapped). Before each tap: the start date may come while a card proof is on its way.
     */
    private fun checkMinApp(config: ByteArray) {
        when (val verdict = minApp(config, deps.appBuild, deps.now())) {
            is MinApp.TooOld -> fail(Stop("min_app", mapOf("from" to verdict.from)))
            MinApp.Unreadable -> fail(Stop("server", mapOf("code" to "malformed_response")))
            else -> {}
        }
    }

    private fun moment() = Moment(deps.now(), deps.elapsed())

    /** The wait from the tap to the confirmation is over ([IDLE_MS]). */
    fun idleExpired(): Boolean = heldFor() == 0L

    /** How long the card's signatures may still wait for the confirmation, and a PIN kept with them; null before the tap and once it was pressed. */
    fun heldFor(): Long? = pins.remaining()

    @Volatile private var waitingForCard = false
    private val heldWatch = HeldWatch(::heldFor, { waitingForCard }, deps::scheduleHeld, ::expireIfHeldTooLong)

    /** The flow cancels the tap and clears private data before it tells the screen. */
    fun expireIfHeldTooLong(): Boolean {
        val tap = synchronized(this) {
            if (!over(heldFor(), waits = waitingForCard)) return false
            val active = tapCancel
            drop()
            active
        }
        attempt.stop("idle")
        tap?.cancel()
        deps.heldExpired(this)
        return true
    }

    private fun checkIdle() {
        if (idleExpired()) fail(Stop("idle"))
    }

    /** The card proof is over: nothing of it can be tried again. */
    val over: Boolean get() = ended

    /** A tap whose PIN went before a card had it ends as one cancelled on its panel. */
    private fun pinGone() = Stop("card", mapOf("reason" to CardException.Reason.CANCELLED.name))

    // The start -------------------------------------------------------------------------

    /**
     * The start of the card proof, before a card is read: `config` asked with the mark of a start, the one request of a card
     * proof the server counts against its site-wide limit (docs/api/card-proof.md, `config`; ADR-0026). Turned away as too
     * many (`429`, `503` `busy`), the card proof ends here: no card is read, and the home screen says so. Card proofs stopped
     * (`paused`): the same. No answer, another refusal, or an answer that cannot be read: it goes on, and [connect] asks
     * again. An answer that can be read is the card proof's, and [startedWith] for a card proof that follows this one.
     */
    fun begin() = counting { beginSteps() }

    private fun beginSteps() {
        if (begun || session != 0L || ended) throw Stop("state")
        begun = true
        val answer = try {
            deps.backend.config(start = true)
        } catch (e: ServerException) {
            if (e.tooMany) fail(Stop.server(e))
            null
        }
        live()
        if (answer != null && pausedIn(answer) == true) fail(pausedStop(answer))
        // Only an answer that can be read: without one, connect() asks again.
        startConfig = answer?.takeIf { pausedIn(it) != null && RawJson.member(it, "platforms") != null }
    }

    /** What `config` answered at the start ([begin], or the card proof's before it): for the card proof that follows this one. */
    val startedWith: ByteArray? get() = startConfig

    /**
     * Everything the server may stop a card proof with before a PIN is asked for: its config, read, not paused and for this build;
     * a challenge is asked for meanwhile ([askEarly]). Any failure ends the card proof.
     */
    fun connect() = counting { connectSteps() }

    private fun connectSteps() {
        if (config != null || ended) throw Stop("state")
        attempt.step("read")
        // The start's, just answered. With none, or in a card proof that did not begin at the home screen, asked without the mark: when
        // that is turned away as too many, the card proof goes on with the one of the start before it (docs/api/card-proof.md,
        // `config`; design/copy/card-proof.md, step 1, 人太多的時候). Any other failure ends it.
        val config = startConfig?.takeIf { begun } ?: try {
            deps.config()
        } catch (e: ServerException) {
            if (!e.tooMany) fail(Stop.server(e))
            startConfig ?: fail(Stop.server(e))
        }
        live()
        // Without a platform table there is nothing to offer (docs/api/card-proof.md).
        platformsJson = RawJson.member(config, "platforms") ?: fail(Stop("server", mapOf("code" to "malformed_response")))
        // The maintainer stopped taking card proofs since the home screen asked (docs/api/card-proof.md, `paused`).
        when (pausedIn(config)) {
            true -> fail(pausedStop(config))
            null -> fail(Stop("server", mapOf("code" to "malformed_response")))
            false -> {}
        }
        attempt.step("config")
        // The minimum app version (spec/min-app.md): the home screen looked too, at the answer it had.
        checkMinApp(config)
        this.config = config
        askEarly()
    }

    /**
     * The certificates of the card that is at the phone, checked by the core in a session of their own: the card gets a PIN only when they
     * pass. A PIN some card has accepted goes to that card only ([acceptedTyping]); any other card may be held to the phone.
     */
    private fun takeCertificates(certificates: List<ByteArray>, pin: TypedPin) {
        if ((cardRead || acceptedTyping == pin.typing) && !isChosen(certificates)) throw Stop("other_card")
        // The card that was read, checked then: still valid today, and the CRL not too old.
        if (cardRead) return try { checkDate() } catch (e: DeviceCoreException) { fail(Stop.core(e)) }
        take(certificates)
    }

    /** The core chooses and checks one of [certificates], in a session of its own. */
    private fun take(certificates: List<ByteArray>) {
        attempt.step("certificates")
        try {
            keep {
                DeviceCore.sessionClose(session)
                session = 0
                session = deps.openSession()
            }
            for (c in certificates) DeviceCore.sessionAddCertificate(session, c)
            val checked = answer(DeviceCore.sessionCheckCertificates(session, nowSeconds()))
            if (!checked.getBoolean("ok")) fail(Stop.certificate(checked))
            maskedName = checked.getString("masked_name")
            issuer = checked.getString("issuer")
            validUntil = Stop.certificateDay(checked.optString("not_after"))?.let(java.time.LocalDate::parse)
            certificateIndex = checked.getInt("chosen")
            // Only the chosen certificate is kept, to compare at another tap.
            keep {
                certificate?.fill(0)
                certificate = certificates[certificateIndex].copyOf()
            }
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }
        attempt.step("certificate")
    }

    /** The card these were read from is the one whose certificate is kept. */
    private fun isChosen(read: List<ByteArray>): Boolean {
        val chosen = certificate
        return chosen != null && read.getOrNull(certificateIndex)?.contentEquals(chosen) == true
    }

    /**
     * What needs no card, after it has signed: the CRL says the card is not revoked, the tree is the one the file announces, and the files of
     * the proof are the ones written into the core. Any failure ends the card proof, the signatures dropped, with no request made that
     * carries the scoped ID; the core refuses one before all of it has passed.
     */
    private fun checkRevocation(config: ByteArray) {
        val crlFrom = deps.elapsed()
        try {
            val index = try {
                deps.backend.crlIndex()
            } catch (e: ServerException) {
                fail(Stop("crl", mapOf("code" to "crl_unavailable")))
            }
            live()
            val choice = answer(DeviceCore.sessionChooseCrl(session, index))
            if (!choice.getBoolean("ok")) fail(Stop.crl(choice))
            val crl = try {
                deps.backend.crl(choice.getString("sha256"))
            } catch (e: ServerException) {
                fail(Stop("crl", mapOf("code" to "crl_unavailable")))
            }
            live()
            val checked = answer(DeviceCore.sessionCheckCrl(session, crl, config, deps.crlNumbers.get(issuer)?.toByteArray()))
            // What the phone remembers from now on, whether or not the file passed.
            checked.optString("highest_after").takeIf { !checked.isNull("highest_after") && it.isNotEmpty() }?.let { deps.crlNumbers.set(issuer, it) }
            if (!checked.getBoolean("ok")) fail(if (checked.getString("problem") == "revoked") Stop("revoked") else Stop.crl(checked))
        } catch (e: DeviceCoreException) {
            live()
            fail(Stop.core(e))
        }
        attempt.took("crl", deps.elapsed() - crlFrom)
        attempt.step("crl")
        try {
            val treeFrom = deps.elapsed()
            DeviceCore.sessionBuildTree(session)
            live()
            attempt.took("tree", deps.elapsed() - treeFrom)
            attempt.step("tree")
            val files = deps.proofFiles(issuer)
            DeviceCore.sessionCheckArtifacts(session, files)
        } catch (e: DeviceCoreException) {
            live()
            // The files are not the ones written into the core, or the core failed.
            fail(if (e.code == DeviceCoreException.INPUT) Stop("artifact") else Stop("engine"))
        }
        live()
        // The files are the ones written into the core, which proves with them.
        attempt.step("circuit")
        attempt.step("engine")
        // Every check that needs no signature has passed.
        attempt.step("checked")
    }

    /** The certificate is still valid and the CRL not too old on today's date, or the card proof stops. */
    private fun checkDate() {
        val date = answer(DeviceCore.sessionCheckDate(session, nowSeconds()))
        if (!date.getBoolean("ok")) fail(Stop.date(date))
    }

    /**
     * A tap with [pin], or with none ([readCard]): the one every card proof has, [number] 1, or the one for another list than the one signed, 3 (spec/counts.md).
     * A card that is not there, or left, ends nothing: the screen offers the tap again.
     */
    private fun <T> tap(events: Events, number: Int, pin: TypedPin?, use: (CardConnection) -> T): T {
        val cancel = TapCancel()
        tapCancel = cancel
        // A card proof that ended before the line above, or a PIN that went, gives this tap up here; after it, through `cancel`.
        live()
        if (pin?.gone == true) {
            tapCancel = null
            throw pinGone()
        }
        waitingForCard = true
        events.tap(Tap.WAITING)
        try {
            return deps.card.tap(cancel) { connection ->
                waitingForCard = false
                use(connection)
            }
        } catch (e: CardException) {
            // A card that left is an action, not a reason (spec/counts.md, "Actions of a card proof").
            if (e.reason == CardException.Reason.DROPPED) attempt.tapDropped(number)
            // The tries the card says are left, for the screen; a card locked by this PIN says 0, one locked before says none.
            val left = e.triesLeft?.let { mapOf("tries_left" to it.toString()) } ?: emptyMap()
            // The PIN is right, and the screen says it is still there.
            val accepted = if (pin != null && acceptedTyping == pin.typing) mapOf("pin_accepted" to "true") else emptyMap()
            throw Stop("card", mapOf("reason" to e.reason.name) + left + accepted)
        } finally {
            waitingForCard = false
            tapCancel = null
            events.tap(null)
        }
    }

    /**
     * One tap that has the card sign, with the PIN sent once. [check] says whether the card the certificates were read from may have it: what
     * it throws is the tap's end, and no PIN was sent.
     */
    private fun <T> withPin(events: Events, number: Int, pin: TypedPin, check: (List<ByteArray>) -> Unit, signing: (CardConnection, PinSource) -> T): T {
        if (over(heldFor(), waits = true)) fail(Stop("idle"))
        return tap(events, number, pin) { connection -> signWith(connection, events, pin, check, signing) }
    }

    private fun <T> signWith(connection: CardConnection, events: Events, pin: TypedPin, check: (List<ByteArray>) -> Unit, signing: (CardConnection, PinSource) -> T): T {
        events.tap(Tap.READING)
        val read = connection.readCertificates()
        try {
            live()
            check(read)
        } finally {
            for (c in read) c.fill(0)
        }
        return try {
            live()
            events.tap(Tap.SIGNING)
            signing(connection, pins.source(pin)).also { events.tap(Tap.SIGNED) }
        } catch (_: PinHolder.Expired) {
            fail(Stop("idle"))
        } catch (e: CardException) {
            // Whether the card took this PIN before is looked at before this tap adds to it.
            val accepted = acceptedTyping == pin.typing
            throw if (e.reason == CardException.Reason.PIN_MAYBE_SENT && accepted) CardException(CardException.Reason.DROPPED) else e
        } finally {
            if (connection.pinAccepted) acceptedTyping = pin.typing
        }
    }

    /**
     * A challenge the core takes: in its one spelling and dated today by the phone's clock. Anything else ends the card proof. Before the card
     * signs it [session] is null: the session takes it once the card has passed, for the proof.
     */
    private fun checkChallenge(challenge: String, session: Long?) {
        val bytes = challenge.toByteArray()
        val taken = answer(if (session == null) DeviceCore.checkChallenge(nowSeconds(), bytes) else DeviceCore.sessionCheckChallenge(session, nowSeconds(), bytes))
        if (taken.getBoolean("ok")) return
        when (taken.getString("problem")) {
            "challenge_malformed" -> fail(Stop("server", mapOf("code" to "challenge_malformed")))
            "challenge_not_today" -> fail(Stop("date_mismatch"))
            else -> fail(Stop.date(taken))
        }
    }

    // The first tap of a first island proof: the card is read, without a PIN ------------

    /**
     * Reads the card and checks all that needs no signature. Returns the name on it, masked. Nothing that stops it ends the card
     * proof: no PIN was typed, and the same card, or another, is read again.
     */
    fun readCard(events: Events): String = counting {
        val config = config
        if (config == null || scopeSignature != null || ended) throw Stop("state")
        checkMinApp(config)
        forgetCard()
        reading = true
        try {
            val read = tap(events, 1, null) { connection ->
                events.tap(Tap.READING)
                connection.readCertificates().also { events.tap(Tap.READ) }
            }
            try {
                live()
                take(read)
            } catch (e: Stop) {
                // The card was read, and stopped at its check.
                if (e.code == "certificate") events.done(Item.CARD)
                throw e
            } finally {
                for (c in read) c.fill(0)
            }
            events.done(Item.CARD)
            events.done(Item.CHECK)
            // Before the CRL's index is asked for (askEarly).
            takeAsked()
            live()
            checkRevocation(config)
            keep {
                cardRead = true
                checkedAfter = held?.challenge
            }
            events.done(Item.CRL)
        } catch (e: Stop) {
            // A phone without NFC reads no other card either: the card proof is over.
            if (e.values["reason"] == CardException.Reason.NO_NFC.name) {
                reading = false
                fail(e)
            }
            forgetCard()
            throw e
        } finally {
            reading = false
        }
        maskedName
    }

    /** The card that was read is not the one to sign with. */
    fun forgetCard() = synchronized(this) {
        if (ended || scopeSignature != null) return
        cardRead = false
        certificate?.fill(0)
        certificate = null
        DeviceCore.sessionClose(session)
        session = 0
        maskedName = ""
    }

    // The tap: the card signs the scope string and the declaration code ----------------

    /**
     * What the tap came to: the card's state, and what the list the card signed does by it. [consequence] is null when that list
     * cannot be sent as the card stands ([blocked] says why: the day's limit, no switch left, nothing to withdraw). [sameList]:
     * the list that would be sent is the one the card signed; false when the card has an account the phone did not know of that
     * goes back into the list (ADR-0019). Whether this is what the cardholder asked for is the screen's to say.
     */
    class Signed(val status: Status, val consequence: Consequence?, val blocked: Blocked?, val sameList: Boolean)

    /**
     * [entries] is the list decided before the tap: for every platform the app knows, the account or "" for none. [pin] is the
     * flow's from here on: overwritten when the card did not sign, when the card proof ends, and at [pinDone]. A PIN the card
     * refuses ends the card proof (#949): the cardholder starts again.
     */
    fun signBoth(pin: TypedPin, entries: Map<String, String>, events: Events): Signed = counting {
        try {
            signBothSteps(pin, entries, events)
        } finally {
            // Not signed: the screen's field has it still, for the next tap.
            if (scopeSignature == null) {
                pins.clear(pin)
            }
        }
    }

    private fun signBothSteps(pin: TypedPin, entries: Map<String, String>, events: Events): Signed {
        val config = config
        if (config == null || scopeSignature != null || ended) throw Stop("state")
        // From now on whatever ends the card proof overwrites it, also while this waits for the network.
        keep { pins.put(pin) }
        attempt.step("pin")
        checkMinApp(config)
        val accounts = accountsJson(entries.filterValues { it.isNotEmpty() })
        val challenge: String
        val code: ByteArray
        val salted: ByteArray
        takeAsked()
        live()
        try {
            // In hand before the panel opens: nothing in a tap waits for the network (issue #133).
            challenge = usableHeld() ?: try {
                val askedAt = deps.now()
                val day = today()
                deps.backend.challenge().also { held = Held(it, askedAt, day) }
            } catch (e: ServerException) {
                live()
                // Too many people: nothing was signed, the PIN was not sent. Called again, this asks for a challenge again.
                if (e.tooMany) throw Stop.server(e)
                fail(Stop.server(e))
            }
            live()
            checkChallenge(challenge, null)
            salted = saltAccounts(accounts)
            code = DeviceCore.declarationCode(salted, challenge.toByteArray())
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }
        attempt.step("challenge")
        signedChallenge = challenge

        val signatures = try {
            withPin(events, 1, pin, { takeCertificates(it, pin) }) { connection, handed -> connection.signTwo(DeviceCore.scopeString(), code, handed) }
        } catch (e: Stop) {
            // The card's certificate did not pass: it was read, and has no PIN of ours.
            if (e.code == "certificate") events.done(Item.CARD)
            if (e.code == "card" && e.values["reason"] !in TAPPED_AGAIN) fail(e)
            throw e
        }
        try {
            keep {
                scopeSignature = signatures.first
                codeSignature = signatures.second
                signedAccountsJson = accounts
                signedRecordAccounts = salted
                intended = entries
                // The wait for the confirmation starts now.
                pins.signed()
                heldWatch.start()
            }
        } catch (e: Stop) {
            signatures.first.fill(0)
            signatures.second.fill(0)
            throw e
        }
        events.done(Item.CARD)
        events.done(Item.CHECK)
        // A card that was read passed these before the PIN was typed. The CRL's index is asked for after the challenge the card
        // signs (spec/revocation-tree.md): one asked for since is later than the index of that tap, which the server may take no more.
        if (!cardRead || checkedAfter != challenge) checkRevocation(config)
        events.done(Item.CRL)
        try {
            checkChallenge(challenge, session)
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }
        return signedNow()
    }

    /** The card's state, and what the list the card signed does by it. */
    private fun signedNow(): Signed {
        val status = cardStateNow()
        if (status.dailyLimit) {
            // No list can be signed or submitted today. Drop the PIN and both signatures before returning to the UI.
            cancel()
            return Signed(status, null, Blocked("daily_limit", null), false)
        }
        val entries = intended ?: throw Stop("cancelled")
        return try {
            val consequence = consequenceOf(entries)
            chosen = consequence
            chosenAccountsJson = accountsJson(consequence.accounts.toMap())
            attempt.step("chosen")
            Signed(status, consequence, null, !needsTap)
        } catch (e: Blocked) {
            Signed(status, null, e, false)
        }
    }

    /**
     * The card's state asked again, after the server turned it away as too many ([signBoth]): the card signed already and
     * the PIN is kept, so nothing is signed again. The wait for the confirmation still counts from the tap.
     */
    fun retryCardState(): Signed = counting {
        if (!cardStateTurnedAway || ended) throw Stop("state")
        checkIdle()
        signedNow()
    }

    /**
     * The card's state, asked of the server with the scoped ID. Turned away as too many (docs/api/card-proof.md, "Rules for
     * every endpoint"), the card proof does not end: [retryCardState] asks again. Any other failure ends it.
     */
    private fun cardStateNow(): Status {
        cardStateTurnedAway = false
        val signature = scopeSignature ?: throw Stop("cancelled")
        val request: ByteArray
        try {
            checkDate()
            request = DeviceCore.sessionCardStateRequest(session, nowSeconds(), signature)
        } catch (e: DeviceCoreException) {
            // The signature is not this card's over the scope string.
            fail(if (e.code == DeviceCoreException.INPUT) Stop("card_signature") else Stop.core(e))
        }
        attempt.step("scope_signed")
        // Signed at the same tap; the core verifies it when the proof is made.
        attempt.step("code_signed")
        val answer = try {
            deps.backend.cardState(request)
        } catch (e: ServerException) {
            live()
            if (!e.tooMany) fail(Stop.server(e))
            checkIdle()
            keep { cardStateTurnedAway = true }
            throw Stop.server(e)
        }
        live()
        checkIdle()
        val today = today()
        // The core reads the two answers by spec/list-consequence.md and says what step 4 shows: what it
        // cannot read, the app does not show.
        val status = try {
            readStatus(DeviceCore.cardStatus(platformsJson!!, answer, Platforms.knownJson, nowSeconds()), shortIdOf(request), today, cardOf(request))
        } catch (e: DeviceCoreException) {
            fail(Stop("server", mapOf("code" to "malformed_response")))
        }
        val hidden = status.slots.firstOrNull { it.currentRedacted && it.platform == Platforms.THREADS.platform }
        if (status.slots.any { it.currentRedacted && it.platform != Platforms.THREADS.platform }) {
            // No list can carry it. A redacted Threads the core read goes with the stop, for the receipt kept to be hidden.
            fail(Stop("unknown_redacted_platform", hidden?.let { redactedValues(cardOf(request).scopedId, it) }.orEmpty()))
        }
        if (hidden != null && ((recoveringCard == null || recoveringCard != status.card?.scopedId && recoveringCard != status.shortId) || hidden.switchesLeft == 0 && !intended?.get(hidden.platform).isNullOrEmpty())) {
            fail(Stop("redacted_current", redactedValues(cardOf(request).scopedId, hidden)))
        }
        keep {
            cardState = answer
            cardStateRequest = request
            this.status = status
        }
        attempt.step("state")
        return status
    }

    /** What a stop says of the redacted Threads [hidden] of [card]: the card's scoped ID and the switches left. */
    private fun redactedValues(card: String, hidden: Slot) = mapOf("card" to card, "left" to hidden.switchesLeft.toString())

    /** The card's state as step 4 shows it, from the core's answer (`idc_card_status`). */
    private fun readStatus(answer: ByteArray, shortId: String, today: String, card: CardKey): Status {
        val status = answer(answer)
        val rows = status.getJSONArray("rows")
        val known = status.getJSONArray("known_platforms")
        val slots = (0 until rows.length()).map {
            val row = rows.getJSONObject(it)
            val current = row.opt("current") as? String
            if (row.getBoolean("known")) {
                Slot(
                    row.getString("platform"), true, current,
                    row.opt("last_declared") as? String,
                    row.getInt("switch_count"), row.getInt("switches_left"), row.optJSONObject("last_declared") != null, row.optJSONObject("current") != null,
                )
            } else {
                // An account on a platform the app does not know: kept as it is; redacted, no list can carry it.
                Slot(row.getString("platform"), false, current, current, 0, 0, currentRedacted = row.optJSONObject("current") != null)
            }
        }
        return Status(
            shortId,
            if (status.isNull("last_card_proof")) null else status.getString("last_card_proof"),
            // A date of the server's that is later than the phone's is shown as today.
            if (status.isNull("days_since")) null else maxOf(0, status.getInt("days_since")),
            slots,
            (0 until known.length()).map { known.getString(it) },
            status.getBoolean("daily_limit"),
            status.getInt("records_per_day"),
            today,
            card,
        )
    }

    // The cardholder edits the list ----------------------------------------------------

    /**
     * What the list would do. [entries] has, for every platform the screen offers, the account typed (tidied
     * by its [Presentation]) or "" for none. Throws [Blocked] for a list that cannot be signed: the
     * cardholder changes it. Nothing is signed, nothing is sent.
     */
    fun choose(entries: Map<String, String>): Consequence {
        if (status == null || ended) throw Stop("state")
        val hidden = status?.slots?.firstOrNull { it.currentRedacted }
        if (hidden != null && entries[hidden.platform].orEmpty() != intended?.get(hidden.platform).orEmpty()) throw Stop("state")
        val consequence = counting {
            checkIdle()
            try {
                consequenceOf(entries)
            } catch (e: Blocked) {
                // The cardholder changes the list: the card proof goes on.
                attempt.retry(Counts.reasonOf(e))
                throw e
            }
        }
        chosen = consequence
        // The list the card signs, as the core takes it.
        chosenAccountsJson = accountsJson(consequence.accounts.toMap())
        attempt.step("chosen")
        return consequence
    }

    /** Whether [username] is in the format of [platform], by the core's reading of the server's table: for "預覽". */
    fun inFormat(platform: String, username: String): Boolean {
        if (status == null || ended) throw Stop("state")
        return try {
            consequenceOf(mapOf(platform to username))
            true
        } catch (e: Blocked) {
            e.reason != "username"
        }
    }

    /**
     * Whether [username] is in the format of [platform], before the card's state is known (the account is typed before the
     * PIN, #949): the core's reading of the server's table, against a card that has declared nothing.
     */
    fun inFormatBefore(platform: String, username: String): Boolean {
        if (platformsJson == null || ended) throw Stop("state")
        return try {
            consequenceOf(mapOf(platform to username), noRecords())
            true
        } catch (e: Blocked) {
            e.reason != "username"
        } catch (e: JSONException) {
            // A table the app cannot read into slots: the core says so when the card's state is read.
            true
        }
    }

    /** `card-state` of a card that has no record, with a slot for every platform the server offers (docs/api/card-proof.md). */
    private fun noRecords(): ByteArray {
        val offered = JSONArray(String(platformsJson!!, Charsets.UTF_8))
        val slots = JSONObject()
        for (i in 0 until offered.length()) {
            slots.put(offered.getJSONObject(i).getString("platform"), JSONObject().put("current", JSONObject.NULL).put("last_declared", JSONObject.NULL).put("switch_count", 0))
        }
        return JSONObject().put("last_card_proof", JSONObject.NULL).put("proofs_on_last_date", 0).put("daily_limit", 1).put("platforms", slots).put("count", 0)
            .toString().toByteArray()
    }

    /** The list that would be sent is not the one the card signed: [signAgain] before [declare]. */
    val needsTap: Boolean get() = chosenAccountsJson?.let { c -> signedAccountsJson?.let { !c.contentEquals(it) } } ?: true

    private fun consequenceOf(entries: Map<String, String>, state: ByteArray = cardState!!): Consequence {
        val list = entries.filterValues { it.isNotEmpty() }
        val bytes = try {
            DeviceCore.listConsequence(platformsJson!!, state, Platforms.knownJson, accountsJson(list), nowSeconds())
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }
        val result = answer(bytes)
        if (!result.getBoolean("valid")) throw Blocked(result.getString("reason"), result.optString("platform").takeIf { it.isNotEmpty() })
        val accounts = result.getJSONArray("accounts")
        val rows = result.getJSONArray("rows")
        return Consequence(
            (0 until accounts.length()).map { accounts.getJSONObject(it).let { a -> a.getString("platform") to a.getString("username") } },
            (0 until rows.length()).map {
                val r = rows.getJSONObject(it)
                Row(
                    r.getString("platform"), r.getBoolean("known"), r.getString("kind"), r.getString("username"),
                    if (r.isNull("current")) null else r.getString("current"),
                    if (r.isNull("previous")) null else r.getString("previous"),
                    if (r.isNull("switches_left")) null else r.getInt("switches_left"),
                )
            },
            today(),
            // The core's own words, cut out as they are; a list that is valid has rows.
            RawJson.member(bytes, "rows") ?: fail(Stop("engine")),
        )
    }

    private fun saltAccounts(accounts: ByteArray): ByteArray = try {
        saltedAccounts(accounts, deps::accountRandom)
    } catch (e: RuntimeException) {
        fail(Stop("engine"))
    }

    /** The cardholder's list as the core takes it: in ascending order of platform. */
    private fun accountsJson(list: Map<String, String>): ByteArray =
        JSONArray(list.toSortedMap().map { (platform, username) -> JSONObject().put("platform", platform).put("username", username) }).toString().toByteArray()

    // Another tap, for another list than the one signed; the proof; the submission ----------

    /**
     * The card signs the declaration code of the list [choose] took, which is not the one it signed, with the same
     * challenge. [pin]: the PIN typed again when [pinDone] dropped the one kept; null to use the one kept. The flow keeps one
     * typed again only when the card signed. A PIN the card refuses ends the card proof.
     */
    fun signAgain(pin: TypedPin?, events: Events) = counting {
        var signed = false
        try {
            signAgainSteps(pin, events)
            signed = true
        } finally {
            // Not signed: the screen's field has it still, for the next tap, and it can be corrected there.
            if (pin != null && !signed) {
                pins.clear(pin)
            }
        }
    }

    private fun signAgainSteps(typed: TypedPin?, events: Events) {
        if (chosen == null || scopeSignature == null || !needsTap || ended) throw Stop("state")
        checkIdle()
        config?.let(::checkMinApp)
        val accounts = chosenAccountsJson ?: throw Stop("cancelled")
        val challenge = signedChallenge ?: throw Stop("cancelled")
        val salted: ByteArray
        val code = try {
            checkDate()
            checkChallenge(challenge, session)
            salted = saltAccounts(accounts)
            DeviceCore.declarationCode(salted, challenge.toByteArray())
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }
        if (typed != null) {
            keep { pins.put(typed) }
        }
        val signature = try {
            withPin(events, 3, pins.pin ?: throw Stop("state"), { if (!isChosen(it)) throw Stop("other_card") }) { connection, handed -> connection.sign(code, handed) }
        } catch (e: Stop) {
            if (e.code == "card" && e.values["reason"] in ENDS_AT_PIN_TAP) fail(e)
            throw e
        }
        try {
            keep {
                codeSignature?.fill(0)
                codeSignature = signature
                signedAccountsJson = accounts
                signedRecordAccounts = salted
                pinDone()
            }
        } catch (e: Stop) {
            signature.fill(0)
            throw e
        }
    }

    /** Takes ownership on the caller's thread, before the signing step is queued. */
    internal fun <T> preparePinStep(pin: TypedPin?, sign: () -> T): () -> T {
        if (pin != null) synchronized(this) {
            if (ended) pin.wipe()
            else pins.put(pin)
        }
        return sign
    }

    /** No tap follows with this PIN: it is not needed again. The signatures stay until [declare], [cancel] or [IDLE_MS] after the tap. */
    fun pinDone() {
        pins.clear()
    }

    /**
     * The cardholder left the app (issue #947): the PIN is overwritten at once, whatever is going on. A tap that did not hand it to a card
     * ends as one cancelled on its panel, and the card proof goes on with a PIN typed again; what the card has signed stays.
     */
    fun forgetPin() {
        tapCancel?.cancel()
        pinDone()
    }

    /** The card signed: what follows asks its state, or another signature, never both again. */
    val signed: Boolean get() = scopeSignature != null

    /** Whether a PIN is kept: [signAgain] needs one typed again when not. */
    val pinKept: Boolean get() = pins.pin?.gone == false

    /** The confirmation: the proof of the two signatures the card made, and the submission. No card. */
    fun declare(events: Events): Done = counting { declareSteps(events) }

    private fun declareSteps(events: Events): Done {
        val shown = chosen
        if (shown == null || ended) throw Stop("state")
        // Only the list the card signed is sent.
        if (needsTap) throw Stop("state")
        attempt.step("confirmed")
        // Once confirmed, the proof has no five-minute deadline.
        keep {
            checkIdle()
            config?.let(::checkMinApp)
            releaseHeld()
        }
        // What the list does is not worked out again after midnight: since version 3 of the record rules (ADR-0018)
        // no event rule reads the date, and a new day only lifts the day's limit.
        val accounts = signedRecordAccounts ?: throw Stop("cancelled")
        val challenge = signedChallenge ?: throw Stop("cancelled")
        try {
            // The certificate, the CRL and the challenge again, on today's date: the card may have signed before midnight.
            checkDate()
            checkChallenge(challenge, session)
        } catch (e: DeviceCoreException) {
            fail(Stop.core(e))
        }

        val provedFrom = deps.elapsed()
        val files = try {
            deps.proofFiles(issuer)
        } catch (_: DeviceCoreException) {
            fail(Stop("artifact"))
        }
        live()
        deps.interruptedProof?.start(proofMarker) { !ended }
        val record = try {
            deps.recordsRequest(
                session, files,
                accounts, challenge.toByteArray(), scopeSignature ?: throw Stop("cancelled"), codeSignature ?: throw Stop("cancelled"),
            )
        } catch (e: DeviceCoreException) {
            fail(
                when (e.code) {
                    DeviceCoreException.INPUT -> Stop("card_signature")
                    else -> Stop("engine")
                },
            )
        }
        // The proof holds everything the server needs: the certificate and the signatures are needed by no one.
        val status = status!!
        val stateBefore = cardState!!
        val stateRequest = cardStateRequest!!
        dropSecrets()
        live()
        deps.interruptedProof?.finish(proofMarker)
        attempt.took("proved", deps.elapsed() - provedFrom)
        attempt.step("proved")
        events.done(Item.PROVED)
        return submit(Unsent(record, shown, challenge, status.shortId, status.recordsPerDay, status.card, stateBefore, stateRequest), events, again = false)
    }

    /** The record [declare] made, sent again without signing or computing anything again. */
    fun resubmit(events: Events): Done = counting {
        val kept = unsent
        if (kept == null || ended) throw Stop("state")
        attempt.resubmitted()
        submit(kept, events, again = true)
    }

    /**
     * The submission. With no answer or turned away as too many, [resubmit] sends the same record again.
     * The challenge can be accepted only once (docs/api/card-proof/records.md): with no answer, or a record sent
     * [again] whose challenge was used or ran out meanwhile (the first may have got through), the card's state says whether the record is in the proof log.
     */
    private fun submit(record: Unsent, events: Events, again: Boolean): Done {
        // Given up a moment ago: nothing is sent. From here on it cannot be called back.
        keep { handedOver = true }
        unsent = null
        val answer = try {
            deps.backend.submit(deps.counts.deviceIdOrNull()?.let { withDeviceId(record.record, it) } ?: record.record)
        } catch (e: ServerException) {
            live()
            val refused = again && e.code in setOf("challenge_used", "challenge_unknown")
            if (refused || e.code == Backend.NETWORK) {
                events.checking()
                val found = foundInCardState(record, challengeUsed = e.code == "challenge_used")
                live()
                // What the server recorded on each platform, the ordinal and the permit are not known here.
                if (found == true) return done(record, Answer.NOTHING)
                if (refused && found == null) {
                    keep { unsent = record }
                    throw Stop.server(ServerException(Backend.NETWORK, 0, null), "submitting" to "true")
                }
            }
            // Not at the limit when the card's state was asked, and at it now: the screen says the limit the state had.
            val limit = if (e.code == "daily_limit") arrayOf("records_per_day" to record.recordsPerDay.toString()) else emptyArray()
            val stop = Stop.server(e, "submitting" to "true", *limit)
            if (!stop.canResubmit) fail(stop)
            keep { unsent = record }
            throw stop
        }
        return done(record, Answer.of(answer, record.shown.rowsJson))
    }

    private fun done(record: Unsent, answer: Answer): Done {
        ended = true
        attempt.step("done")
        val shown = record.shown
        return Done(shown.rows, answer, record.challenge.substring(0, 10), record.shortId, shown.accounts, validUntil, record.card)
    }

    /**
     * Whether the card's state, asked again, shows [sent]: the card's list is the list sent and its last card proof is of the
     * record's date. A server that said [challengeUsed] took a record for this card proof's own challenge, so that is enough.
     * After no answer it is not: the card may have declared the same list earlier that day, so there must be more records of
     * that day than when the card's state was read before the confirmation. Null when the state cannot be read. The request is
     * the one that read it, byte for byte.
     */
    private fun foundInCardState(sent: Unsent, challengeUsed: Boolean): Boolean? {
        val day = sent.challenge.substring(0, 10)
        val state: ByteArray
        val status = try {
            state = deps.backend.cardState(sent.stateRequest)
            answer(DeviceCore.cardStatus(platformsJson!!, state, Platforms.knownJson, nowSeconds()))
        } catch (_: ServerException) {
            return null
        } catch (_: DeviceCoreException) {
            return null
        }
        if (status.isNull("last_card_proof") || status.getString("last_card_proof") != day) return false
        val rows = status.getJSONArray("rows").let { rows -> (0 until rows.length()).map { rows.getJSONObject(it) } }
        if (rows.any { it.optJSONObject("current") != null }) return false
        val now = rows.mapNotNull { row -> (row.opt("current") as? String)?.let { row.getString("platform") to it } }.toMap()
        if (now != sent.shown.accounts.toMap()) return false
        return challengeUsed || recordsOn(day, state) > recordsOn(day, sent.stateBefore)
    }

    /** The records of the card dated [day], by a `card-state` the core has read (docs/api/card-proof/card-state.md). */
    private fun recordsOn(day: String, state: ByteArray): Long =
        answer(state).let { if (it.opt("last_card_proof") == day) it.getLong("proofs_on_last_date") else 0 }

    // The end --------------------------------------------------------------------------

    private val proofMarker = Any()

    /** Drops everything, as [cancel], unless the record was handed over: then false, and the card proof goes on. */
    fun giveUp(): Boolean {
        synchronized(this) {
            if (handedOver) return false
            ended = true
        }
        cancel()
        return true
    }

    /** Drops everything. The card proof cannot go on. */
    fun cancel() {
        ended = true
        tapCancel?.cancel()
        drop()
        deps.interruptedProof?.finish(proofMarker)
    }

    /** Gives up the tap that is waiting for a card (the panel's 取消): the step ends as one whose tap did not happen. */
    fun cancelTap() {
        tapCancel?.cancel()
    }

    @Synchronized
    private fun drop() {
        ended = true
        dropSecrets()
        status = null
        cardState = null
        cardStateRequest = null
        chosen = null
        chosenAccountsJson = null
        validUntil = null
        cardStateTurnedAway = false
        unsent = null
    }

    private fun releaseHeld() {
        pins.reset()
        deps.scheduleHeld(0, null)
    }

    private fun dropSecrets() {
        releaseHeld()
        scopeSignature?.fill(0)
        scopeSignature = null
        codeSignature?.fill(0)
        codeSignature = null
        signedAccountsJson = null
        signedRecordAccounts = null
        signedChallenge = null
        intended = null
        certificate?.fill(0)
        certificate = null
        // The core overwrites what it kept; if a step is inside the session, when that step returns.
        DeviceCore.sessionClose(session)
        session = 0
    }

    private fun answer(bytes: ByteArray): JSONObject = JSONObject(String(bytes, Charsets.UTF_8))

    /** The short ID (spec/scoped-id.md) of the scoped ID the core put in the request. */
    private fun shortIdOf(cardStateRequest: ByteArray): String =
        String(DeviceCore.shortId(answer(cardStateRequest).getString("scoped_id").toByteArray()), Charsets.US_ASCII)

    /** The scope string and the scoped ID the core put in the request: what `card-face` names the card by. */
    private fun cardOf(cardStateRequest: ByteArray): CardKey =
        answer(cardStateRequest).let { CardKey(it.getString("scope_string"), it.getString("scoped_id")) }

    companion object {
        /** The longest the card's signatures wait from the tap for the confirmation, and a PIN kept with them: 5 minutes (issue #949). */
        const val IDLE_MS = 5 * 60_000L

        /**
         * In the last half minute of [IDLE_MS] no other tap begins, and a panel that still waits for a card is closed (issue #947): a card
         * that came before can sign to the end. A tap takes a few seconds, and an iPhone ends one about 20 seconds after the card is
         * there (issue #89). The same on the iPhone (ios/App/CardProofFlow.swift, `lastTapSeconds`).
         */
        const val LAST_TAP_MS = 30_000L

        /**
         * Whether the signatures that may wait for [left] more milliseconds are to be dropped now, and the card proof with them: their time
         * is over, or a panel [waits] for a card that could not be read to the end any more. False when there are none (null).
         */
        fun over(left: Long?, waits: Boolean): Boolean = left != null && left <= if (waits) LAST_TAP_MS else 0

        /**
         * The challenge asked for before the CRL's index (#553) is the one the card signs if the tap is made less than this after
         * it was asked for, on the same date in Taiwan; otherwise [signBoth] asks for a new one before the tap. The panel waits
         * for a card up to a minute, and the confirmation comes at most [IDLE_MS] after the tap, so the challenge is at most about
         * 9 minutes old when the proof is made, of the 10 the server takes it for (spec/challenge.md): about 1 is left for the
         * proof and the submission.
         */
        const val HELD_CHALLENGE_MS = 3 * 60_000L

        /**
         * Why the tap for another list than the one signed ends the card proof, the PIN and the signatures dropped with everything else: the
         * card refused the PIN (#949), is locked, or could not be read safely. The phone having no NFC also ends it.
         */
        private val ENDS_AT_PIN_TAP = setOf(
            CardException.Reason.PIN_INCORRECT.name, CardException.Reason.LOCKED.name, CardException.Reason.NO_NFC.name,
            CardException.Reason.CHANNEL.name, CardException.Reason.OTHER.name,
        )

        /**
         * Why the first tap is made again on the same card proof, with the PIN, or with one typed again where the card may have got it;
         * any other reason ends it (design/copy/card-proof.md, "app：每個畫面").
         */
        private val TAPPED_AGAIN: Set<String> = setOf(
            CardException.Reason.NO_TAP.name, CardException.Reason.DROPPED.name, CardException.Reason.NFC_OFF.name, CardException.Reason.CANCELLED.name,
            CardException.Reason.PIN_MAYBE_SENT.name, CardException.Reason.OTHER.name,
        )

        /**
         * The submission [record], the core's, carrying the card proof device ID (docs/api/card-proof.md, `device_id`): a
         * member the server writes in the connection log and nowhere else (ADR-0022, ADR-0039).
         */
        internal fun withDeviceId(record: ByteArray, deviceId: String): ByteArray {
            require(record.size > 2 && record[0] == '{'.code.toByte() && deviceId.length == 32 && deviceId.all { it in '0'..'9' || it in 'a'..'f' })
            return "{\"device_id\":\"$deviceId\",".toByteArray() + record.copyOfRange(1, record.size)
        }

        /**
         * `config`'s `paused` (docs/api/card-proof.md): whether the maintainer stopped taking card proofs. Absent is false; null when
         * it is there and is neither true nor false (spec/device-checks.md: `malformed_response`).
         */
        fun pausedIn(config: ByteArray): Boolean? = when (RawJson.member(config, "paused")?.toString(Charsets.UTF_8)) {
            null, "false" -> false
            "true" -> true
            else -> null
        }

        /** The reason only matters while stopped. An absent or unfamiliar reason makes no promise about prior proofs. */
        fun pauseReasonIn(config: ByteArray): PauseReason? {
            if (pausedIn(config) != true) return null
            val reason = RawJson.member(config, "pause_reason")?.toString(Charsets.UTF_8)
                ?.takeIf { it.startsWith('"') && it.endsWith('"') }
                ?.removeSurrounding("\"")
            return PauseReason.of(reason)
        }

        private fun pausedStop(config: ByteArray): Stop =
            Stop("server", mapOf("code" to "paused", "pause_reason" to checkNotNull(pauseReasonIn(config)).code))

        /**
         * What the minimum app version of `config` says of the build [appBuild] at the phone's clock [nowMs]
         * (spec/min-app.md), as the core reads it. Throws [Stop] `clock` for a clock the core does not take.
         */
        fun minApp(config: ByteArray, appBuild: Int, nowMs: Long): MinApp {
            val answer = try {
                JSONObject(String(DeviceCore.minApp(config, appBuild, nowMs / 1000), Charsets.UTF_8))
            } catch (e: DeviceCoreException) {
                // Whatever the config holds is a verdict, never an error: the one input the core refuses here is the clock.
                throw Stop(if (e.code == DeviceCoreException.INPUT) "clock" else "engine")
            }
            return when (answer.getString("verdict")) {
                "ok" -> MinApp.Ok
                "ok_until" -> MinApp.Until(answer.getString("from"))
                "stop" -> MinApp.TooOld(answer.getString("from"))
                else -> MinApp.Unreadable
            }
        }

    }
}

/**
 * Why a card proof stopped, or a step did not go through. It stays on the
 * phone: no request reports it (ADR-0016). [code] names the kind and
 * [values] what the sentence on the screen needs. Of what the card holds,
 * only the two dates of its certificate are ever in them, which the screen
 * shows (design/copy/card-proof.md, "憑證過期").
 *
 *   card            a tap: `reason` is a [CardException.Reason]; `tries_left` when the card said how many
 *                   wrong PINs it still takes (0: this PIN locked it); `pin_accepted` when a card has
 *                   accepted the PIN of this tap
 *   other_card      not the card that accepted this PIN, or whose signatures are kept; the PIN was not sent
 *   certificate     `problem`, a reason code of spec/device-checks.md; `date`
 *   crl             `code`, a reason code; `days` for crl_stale
 *   revoked
 *   card_signature  a signature that is not the card's over its message
 *   artifact        a bundled file is not the one written into the core
 *   engine          the core failed
 *   server          `code`, the server's error code or what the app could not read;
 *                   `submitting` when it answered the submission; `too_many` when it
 *                   turned the request away as too many ([tooMany]); for `daily_limit`
 *                   when submitting, `records_per_day`, the limit the card's state had
 *   date_mismatch   the challenge is not dated today by the phone's clock
 *   idle            [CardProof.IDLE_MS] passed after the tap without the confirmation, or too little of them is left for another tap
 *   min_app         this build is older than the server's minimum app version, since `from`
 *   clock           the phone's clock is outside the years the core takes
 *   cancelled, state
 */
class Stop(val code: String, val values: Map<String, String> = emptyMap(), val requestId: String? = null) : Exception(code) {
    /** The server turned the request away as too many ([ServerException.tooMany]): the same request can be sent again. */
    val tooMany: Boolean get() = code == "server" && values["too_many"] == "true"

    /** A submission can retry the same record after a missing answer or a rejection for load. */
    val canResubmit: Boolean get() = code == "server" && values["submitting"] == "true" && (tooMany || values["code"] == Backend.NETWORK)

    companion object {
        fun server(e: ServerException, vararg more: Pair<String, String>): Stop {
            val values = buildMap {
                put("code", e.code)
                if (e.tooMany) put("too_many", "true")
                if (e.proofUntrusted) put("pause_reason", CardProof.PauseReason.PROOF_UNTRUSTED.code)
                putAll(more)
            }
            return Stop("server", values, e.requestId)
        }

        fun core(e: DeviceCoreException) = Stop(if (e.code == DeviceCoreException.ARGUMENT) "clock" else "engine")

        /** A certificate that did not pass (`{"ok":false,"problem":…}` of the core). */
        fun certificate(answer: JSONObject): Stop {
            val problem = answer.getString("problem")
            val time = answer.optString(if (problem == "expired") "not_after" else "not_before")
            return Stop("certificate", mapOf("problem" to problem) + (certificateDay(time)?.let { mapOf("date" to it) } ?: emptyMap()))
        }

        /** A CRL that did not pass. */
        fun crl(answer: JSONObject): Stop {
            val problem = answer.getString("problem")
            return Stop("crl", mapOf("code" to problem) + if (problem == "crl_stale") mapOf("days" to answer.getInt("days").toString()) else emptyMap())
        }

        /** The date conditions, checked again, did not hold. */
        fun date(answer: JSONObject): Stop = if (answer.getString("problem") == "crl_stale") crl(answer) else certificate(answer)

        /** A certificate's time, `YYMMDDHHMMSS` in UTC, as its date in Taiwan. */
        internal fun certificateDay(t: String): String? {
            if (t.length != 12 || !t.all { it in '0'..'9' }) return null
            val n = { from: Int -> t.substring(from, from + 2).toInt() }
            return try {
                java.time.LocalDateTime.of(2000 + n(0), n(2), n(4), n(6), n(8), n(10)).plusHours(8).toLocalDate().toString()
            } catch (e: java.time.DateTimeException) {
                null
            }
        }
    }
}

/** What the minimum app version says of this build (spec/min-app.md, "What the app does"). */
sealed interface MinApp {
    /** The app goes on as usual. */
    data object Ok : MinApp

    /** The app goes on as usual, and says that from [from] (`YYYY-MM-DD`, in Taiwan) this version can no longer do a card proof. */
    data class Until(val from: String) : MinApp

    /** This version can no longer do a card proof, since [from]: no PIN is asked for and no card read. */
    data class TooOld(val from: String) : MinApp

    /** The field cannot be read: the app does not go on, as with a platform table it cannot read. */
    data object Unreadable : MinApp
}

/** A list that cannot be signed (spec/list-consequence.md): `username`, `empty`, `switch_limit`, `daily_limit`. The cardholder changes the list. */
class Blocked(val reason: String, val platform: String?) : Exception(reason)


internal fun systemAccountRandom(bytes: ByteArray) = java.security.SecureRandom().nextBytes(bytes)

internal fun saltedAccounts(accounts: ByteArray, random: (ByteArray) -> Unit): ByteArray {
    val rows = JSONArray(String(accounts, Charsets.UTF_8))
    for (i in 0 until rows.length()) {
        val bytes = ByteArray(16).also(random)
        rows.getJSONObject(i).put("random", JSONArray(bytes.map { it.toInt() and 255 }))
    }
    return DeviceCore.saltAccounts(rows.toString().toByteArray())
}
