package tw.iamreal.app.home

import org.json.JSONException
import org.json.JSONObject
import tw.iamreal.app.backend.ServerException
import java.time.LocalDate
import java.time.format.DateTimeParseException
import kotlin.concurrent.thread

/**
 * The island proof the phone keeps (ADR-0016, "app 在手機上留下什麼"): what its page shows to anyone, and nothing
 * else. [account] is the account on Threads without the @; [ordinal] the card's (null when the server's answer had
 * none); [lastCardProof] the date of the card's last card proof; [face] the face it is drawn with, null for the one
 * the server draws itself or when not known yet; [cardImageVersion] the version of its link preview, for the link
 * that is shared (`?v=`).
 */
data class KeptProof(
    val shortId: String,
    val account: String,
    val ordinal: Long?,
    val lastCardProof: LocalDate,
    val face: KeptFace?,
    val cardImageVersion: String?,
    val recordSeq: Long? = null,
    val hiddenBy: ProofDisplay? = null,
    val switchesLeft: Int? = null,
) {
    val redacted get() = hiddenBy == ProofDisplay.REDACTED
}

/** A face of the list as `card-page` names it: its code, name and credit. */
data class KeptFace(val code: String, val name: String, val credit: String)

/**
 * The permit to choose a face for the island proof kept (ADR-0016, "app 在手機上留下什麼"): [text] as the server's answer
 * had it (`face_permit`; the app does not read what is in it), good until [expires], the answer's `face_permit_expires`
 * in seconds since the epoch. Its text is in no line of a log, no count and no feedback: [toString] does not have it.
 */
class KeptPermit(val text: String, val expires: Long) {
    override fun toString() = "KeptPermit(until $expires)"
}

/**
 * What a card proof done on this phone got: the card's short ID, the account it declares on Threads now (null when it
 * declares none: everything was withdrawn), the ordinal and the version of the link preview from the server's answer,
 * the date of the record (`YYYY-MM-DD`), and the permit to choose a face, when the answer had one with its moment.
 */
data class Got(val shortId: String, val account: String?, val ordinal: Long?, val date: String, val cardImageVersion: String?, val permit: KeptPermit? = null, val recordSeq: Long? = null)

/** Where it is kept: a few values, and the card's image. Both outside the system's backups and the transfer to another device (AndroidManifest.xml). */
interface KeptStorage {
    fun read(): Map<String, String>

    /** Replaces everything with [values]; empty deletes it all, and leaves nothing behind. */
    fun write(values: Map<String, String>)

    fun readImage(): ByteArray?

    /** Replaces the image; null deletes it. Throws [java.io.IOException] when it could not be written, and the image there stays. */
    fun writeImage(bytes: ByteArray?)

    /**
     * The hiding of a card that the values could take neither by replacement nor by removal (#1305), kept apart from
     * them: the app opened again shows that card hidden. Null when there is none, or it cannot be read.
     */
    fun readPendingHide(): PendingHide?

    /** Keeps [hide]; null deletes it. Throws [java.io.IOException] when it could not be written or deleted. */
    fun writePendingHide(hide: PendingHide?)
}

/** The card of [shortId] is to be shown hidden by [display], whatever the values still say of it. */
data class PendingHide(val shortId: String, val display: ProofDisplay)

/** The two requests that carry the short ID, in their bodies (docs/api/card-proof.md, `card-page`, `card-image`). */
interface CardPages {
    /** `POST /api/v1/card-page`: the body of the answer. */
    fun cardPage(shortId: String): ByteArray

    /** `POST /api/v1/card-image`: the PNG. */
    fun cardImage(shortId: String, ordinal: Long): ByteArray
}

/** What pulling down did: replaced what is kept, deleted it (the server has no such card), or nothing (no answer that could be used). */
enum class Refreshed { KEPT, GONE, FAILED }

/** Only reasons for hiding a card are stored with the receipt. */
enum class ProofDisplay {
    PENDING, ACCOUNT_OWNER, OTHER, REDACTED, UNAVAILABLE;

    val hidesCard get() = this == ACCOUNT_OWNER || this == OTHER || this == REDACTED

    companion object {
        /** The reason that hides a card, from its stored name; null for any other. */
        fun hiding(name: String?): ProofDisplay? = entries.firstOrNull { it.hidesCard && it.name == name }
    }
}

/**
 * The one island proof this phone keeps (#736, 定了的, 6 and 7): kept when a card proof is done, the newest one, and
 * asked for then ([afterCardProof]); given the face chosen ([chose]); asked for again when the cardholder pulls down ([refresh]); forgotten from the
 * settings ([forget]). With it, and gone with it, the one permit to choose a face for it ([permit], #900). The app opening asks nothing: it shows [kept]. Every call may block on the server or the storage: for a background
 * thread, except [kept], [image] and [permit], which the screen asks as the page of faces opens (it writes the storage
 * only the once the permit's moment has come).
 *
 * Nothing kept here goes into the counts (spec/counts.md): with the card proof device ID, a short ID that does not
 * change would join a phone's counts of a month ago to today's (ADR-0039, "不動的線").
 */
class KeptProofs(private val storage: KeptStorage, private val pages: CardPages) {
    @Volatile
    var kept: KeptProof? = hiddenBy(read(storage.read()), storage.readPendingHide())
        private set
    @Volatile
    var display: ProofDisplay? = kept?.hiddenBy
        private set

    @Volatile
    var redactedName: String? = null
        private set

    private var imageRead = false
    private var imageBytes: ByteArray? = null

    /** The card's image, read from the storage the first time it is asked for: not on the thread that draws the screen. */
    val image: ByteArray?
        @Synchronized get() {
            if (!imageRead) {
                imageBytes = if (kept != null && kept?.hiddenBy == null) storage.readImage() else null
                imageRead = true
            }
            return imageBytes
        }

    /** [image], when it is the card's as it is now: not the one of before the last card proof, or of the face before. */
    val imageNow: ByteArray?
        @Synchronized get() = kept?.cardImageVersion?.let { version -> image.takeIf { imageVersion == version } }

    /** The permit as the storage has it, whatever the time. */
    private var keptPermit: KeptPermit? = readPermit(storage.read())

    /**
     * The permit to choose a face for [kept], while it is good at [now] (the phone's clock, in milliseconds). One whose
     * moment has come is deleted here: the phone keeps no permit it cannot use.
     */
    @Synchronized
    fun permit(now: Long): KeptPermit? {
        val p = keptPermit ?: return null
        if (now < p.expires * 1000) return p
        dropPermit(p)
        return null
    }

    /** The server takes [permit] no more, or its moment has come: it is deleted, if it is still the one kept. */
    @Synchronized
    fun dropPermit(permit: KeptPermit) {
        val p = kept ?: return
        if (keptPermit?.text != permit.text) return
        keptPermit = null
        write(p, imageVersion)
    }

    /** The version of the link preview [image] was drawn for. */
    private var imageVersion: String? = storage.read()[IMAGE_VERSION]

    /** Changed by every keep, face chosen and forget: an answer to a request sent before is not written over them. */
    private var generation = 0

    /** A page can still say whether the same proof is shown after its face has changed. */
    private var displayRequests = 0
    private var answeredDisplay = 0

    /**
     * A card proof was done on this phone: what it got replaces what was kept, or, with no account left, deletes it. The
     * permit is the one it got, or none: the record it wrote ended the one before, the same card's too.
     */
    @Synchronized
    fun keep(got: Got): Boolean {
        generation++
        answeredDisplay = displayRequests
        val account = got.account
        val date = parseDate(got.date)
        if (account == null || date == null) {
            return clear()
        }
        val before = kept
        // The same card keeps its face and its image until the server says otherwise; another card's go.
        val same = before != null && before.shortId == got.shortId && before.ordinal == got.ordinal
        if (!same && !clear()) return false
        redactedName = null
        display = ProofDisplay.PENDING
        keptPermit = got.permit
        return write(KeptProof(got.shortId, account, got.ordinal, date, if (same) before!!.face else null, got.cardImageVersion, got.recordSeq), if (same) imageVersion else null)
    }

    /**
     * The card's image for the version kept, when the image there is of another version or there is none: the image of
     * its link preview, drawn by the server. Not asked without an ordinal (several cards may have the short ID). Nothing
     * is changed when it does not come.
     */
    fun fillImage(): Boolean {
        val (p, at) = synchronized(this) {
            val p = kept ?: return true
            if (p.hiddenBy != null || image != null && imageVersion == p.cardImageVersion) return true
            p to generation
        }
        val ordinal = p.ordinal ?: return true
        val png = try {
            pages.cardImage(p.shortId, ordinal)
        } catch (e: ServerException) {
            return true
        }
        if (!isPng(png)) return true
        synchronized(this) {
            // What the server said of the card meanwhile ([refresh]) stays; the image is of the version it was asked for.
            val now = kept
            if (generation != at || now == null || now.hiddenBy != null) return true
            try {
                storage.writeImage(png)
            } catch (e: java.io.IOException) {
                return false
            }
            imageBytes = png
            imageRead = true
            return write(now, p.cardImageVersion)
        }
    }

    /**
     * Pulled down: `card-page` for the short ID kept. Its card of the same ordinal replaces what is kept (and its image,
     * when its version changed); with none, or the server having no card page for it, everything kept is deleted. An
     * answer that does not come, or cannot be read, changes nothing.
     */
    fun refresh(): Refreshed {
        val result = readPage()
        return if (result == Refreshed.KEPT && !fillImage()) Refreshed.FAILED else result
    }

    /** What [refresh] does, but for the image. */
    private fun readPage(): Refreshed {
        val (p, at, turn) = synchronized(this) {
            val p = kept ?: return Refreshed.GONE
            Triple(p, generation, ++displayRequests)
        }
        val answer = try {
            pages.cardPage(p.shortId)
        } catch (e: ServerException) {
            if (e.status == 404 && e.code == "proof_unknown") return gone(at, turn)
            return displayFailed(turn)
        }
        val cards = readCards(answer) ?: return displayFailed(turn)
        // Without an ordinal kept (an answer that had none), one card is the card; several cannot be told apart.
        val card = if (p.ordinal != null) cards.firstOrNull { it.ordinal == p.ordinal } else if (cards.size > 1) return displayFailed(turn) else cards.singleOrNull()
        if (card == null) return gone(at, turn)
        if (card.display?.hidesCard == true) {
            return hide(p, card, turn)
        }
        val account = card.account ?: return gone(at, turn)
        synchronized(this) {
            if (turn <= answeredDisplay) return Refreshed.FAILED
            acceptDisplay(turn, card.display)
            if (generation != at) return Refreshed.FAILED
            redactedName = null
            if (!write(KeptProof(p.shortId, account, card.ordinal, card.lastCardProof, card.face, card.cardImageVersion, p.recordSeq.takeIf { p.account == account }), imageVersion)) return Refreshed.FAILED
        }
        return Refreshed.KEPT
    }

    // A redacted receipt on disk may have survived a failed image deletion, or not be written at all.
    private var cleanupPending = kept?.redacted == true

    @Synchronized
    fun hideAfterCardState(shortId: String, switchesLeft: Int): Boolean {
        val p = kept ?: return true
        if (p.shortId != shortId) return true
        if (p.redacted && !cleanupPending) {
            // Already hidden and cleaned: only the changes left are new (#1301). Not written, the phone keeps the count
            // it had; the server refuses a change that is not left anyway.
            if (p.switchesLeft != switchesLeft) write(p.copy(switchesLeft = switchesLeft), null)
            return true
        }
        val card = Card(null, p.ordinal ?: 0, p.lastCardProof, null, null, ProofDisplay.REDACTED, null, switchesLeft)
        return hide(p, card, ++displayRequests) == Refreshed.KEPT
    }

    @Synchronized
    private fun hide(p: KeptProof, card: Card, turn: Int): Refreshed {
        if (turn <= answeredDisplay || kept?.shortId != p.shortId || kept?.ordinal != p.ordinal) return Refreshed.FAILED
        redactedName = when {
            card.display != ProofDisplay.REDACTED || card.redactedSeq == null || p.recordSeq != card.redactedSeq -> null
            p.redacted -> redactedName
            else -> p.account
        }
        val redacted = card.display == ProofDisplay.REDACTED
        val hidden = KeptProof(
            p.shortId, "", p.ordinal ?: card.ordinal.takeIf { it > 0 }, card.lastCardProof, null, null,
            recordSeq = card.redactedSeq.takeIf { redacted }, hiddenBy = card.display,
            switchesLeft = card.switchesLeft.takeIf { redacted },
        )
        generation++
        imageRead = true
        imageBytes = null
        kept = hidden
        acceptDisplay(turn, card.display)
        // The commit's result is the disk's: SharedPreferences may already expose the replacement in memory after it failed.
        val saved = write(hidden, null)
        if (!saved) {
            // Remove the old on-disk receipt independently, then still try to remove the image.
            try {
                storage.write(emptyMap())
            } catch (_: java.io.IOException) {
                // Neither: the app opened again offline still shows the card hidden (#1305).
                try {
                    card.display?.let { storage.writePendingHide(PendingHide(p.shortId, it)) }
                } catch (_: java.io.IOException) {
                    // Nothing more can be written; cleanup stays pending.
                }
            }
        }
        val imageRemoved = try {
            storage.writeImage(null)
            storage.readImage() == null
        } catch (_: java.io.IOException) {
            false
        }
        cleanupPending = !saved || !imageRemoved
        return if (cleanupPending) Refreshed.FAILED else Refreshed.KEPT
    }

    /** The face page asks for today's count. Apply any display stop from the very same response. */
    fun facePage(shortId: String, ordinal: Long?): ByteArray {
        val (p, turn) = synchronized(this) { kept to ++displayRequests }
        val body = pages.cardPage(shortId)
        if (p == null || p.shortId != shortId || p.ordinal != ordinal) return body
        val cards = readCards(body) ?: throw JSONException("invalid card page")
        val card = if (ordinal == null) cards.singleOrNull() else cards.firstOrNull { it.ordinal == ordinal }
        if (card?.display?.hidesCard == true && hide(p, card, turn) == Refreshed.FAILED) throw JSONException("display cleanup incomplete")
        return body
    }

    /**
     * Right after [keep], in the background: what the server says of the card now (as [refresh]: its face, and the image
     * of its version), and at the same time the image of the version the card proof's answer gave (#880), all there is
     * without an answer that can be used. [imageCame]: the image is here, the page may not be.
     */
    fun afterCardProof(imageCame: () -> Unit = {}): Refreshed {
        val (asked, at) = synchronized(this) { kept?.cardImageVersion to generation }
        val image = thread(name = "card image") {
            fillImage()
            imageCame()
        }
        val said = readPage()
        // Publish a stop immediately. Its generation change discards the outstanding image.
        if (kept?.hiddenBy != null) return said
        image.join()
        // The server said another version: that one's. One that did not come is not asked for again at once, and the one of a
        // face chosen meanwhile is asked for by whoever chose it ([chose]).
        if (synchronized(this) { generation == at && kept?.cardImageVersion != asked }) fillImage()
        return said
    }

    /**
     * The server has [face] for the card of [shortId] and [ordinal] now (#736, 定了的, 6): when it is the card kept, its face and
     * the version of its link preview are that one's, and its image [image], the preview of it the server drew; without
     * one there is none until the caller asked for it ([fillImage]), never the one with the face before. Another card's changes nothing kept. Asks
     * the server nothing: the link shared right after it has the new version (#879).
     */
    fun chose(shortId: String, ordinal: Long?, face: KeptFace?, cardImageVersion: String?, image: ByteArray?) {
        synchronized(this) {
            val p = kept ?: return
            if (p.hiddenBy != null || p.shortId != shortId || p.ordinal != ordinal) return
            generation++
            val now = p.copy(face = face, cardImageVersion = cardImageVersion)
            val shown = image?.takeIf(::isPng)
            val written = try {
                storage.writeImage(shown)
                shown
            } catch (e: java.io.IOException) {
                try {
                    storage.writeImage(null)
                } catch (failure: java.io.IOException) {
                    display = ProofDisplay.UNAVAILABLE
                    return
                }
                null
            }
            imageBytes = written
            imageRead = true
            write(now, if (written != null) cardImageVersion else null)
        }
    }

    /** "讓這支手機忘記這張島民證明": nothing of it is left on the phone. */
    @Synchronized
    fun forget(): Boolean {
        generation++
        return clear()
    }

    @Synchronized
    private fun gone(at: Int, turn: Int): Refreshed {
        if (generation == at && turn > answeredDisplay) {
            generation++
            if (!clear()) return Refreshed.FAILED
        } else {
            acceptDisplay(turn, ProofDisplay.UNAVAILABLE)
        }
        return Refreshed.GONE
    }

    private fun clear(): Boolean {
        try {
            storage.writeImage(null)
            storage.write(emptyMap())
            storage.writePendingHide(null)
        } catch (e: java.io.IOException) {
            if (kept?.hiddenBy == null) display = ProofDisplay.UNAVAILABLE
            return false
        }
        kept = null
        redactedName = null
        answeredDisplay = displayRequests
        display = null
        keptPermit = null
        imageBytes = null
        imageRead = true
        imageVersion = null
        return true
    }

    /** The values are what was written: no hiding kept apart from them is needed. One that stays hides only its card, until the next write. */
    private fun dropPendingHide() {
        try {
            storage.writePendingHide(null)
        } catch (_: java.io.IOException) {
        }
    }

    @Synchronized
    private fun displayFailed(turn: Int): Refreshed {
        acceptDisplay(turn, ProofDisplay.UNAVAILABLE)
        return Refreshed.FAILED
    }

    private fun acceptDisplay(turn: Int, status: ProofDisplay?) {
        if (turn <= answeredDisplay) return
        answeredDisplay = turn
        display = if (status == ProofDisplay.UNAVAILABLE) kept?.hiddenBy ?: status else status
    }

    private fun write(p: KeptProof, imageVersion: String?): Boolean {
        val values =
            buildMap {
                put(SHORT_ID, p.shortId)
                when {
                    p.redacted -> put(REDACTED, "1")
                    p.hiddenBy != null -> put(DISPLAY_STOP, p.hiddenBy.name)
                    else -> put(ACCOUNT, p.account)
                }
                p.switchesLeft?.let { put("switches_left", it.toString()) }
                p.recordSeq?.let { put(RECORD_SEQ, it.toString()) }
                p.ordinal?.let { put(ORDINAL, it.toString()) }
                put(LAST_CARD_PROOF, p.lastCardProof.toString())
                p.face?.let {
                    put(FACE_CODE, it.code)
                    put(FACE_NAME, it.name)
                    put(FACE_CREDIT, it.credit)
                }
                p.cardImageVersion?.let { put(CARD_IMAGE_VERSION, it) }
                imageVersion?.let { put(IMAGE_VERSION, it) }
                keptPermit?.let {
                    put(FACE_PERMIT, it.text)
                    put(FACE_PERMIT_EXPIRES, it.expires.toString())
                }
            }
        kept = p
        this.imageVersion = imageVersion
        return try {
            storage.write(values)
            dropPendingHide()
            true
        } catch (e: java.io.IOException) {
            if (p.hiddenBy == null) display = ProofDisplay.UNAVAILABLE
            false
        }
    }

    /** A card of `card-page`'s answer: null account for one that declares none on Threads. */
    private class Card(val account: String?, val ordinal: Long, val lastCardProof: LocalDate, val face: KeptFace?, val cardImageVersion: String?, val display: ProofDisplay?, val redactedSeq: Long?, val switchesLeft: Int?)

    /** The cards of `card-page`'s answer; null when it cannot be read whole. A field the app does not know is left alone. */
    private fun readCards(body: ByteArray): List<Card>? = try {
        val list = JSONObject(String(body, Charsets.UTF_8)).getJSONArray("cards")
        (0 until list.length()).map { i ->
            val c = list.getJSONObject(i)
            val account = if (c.isNull("account")) null else c.getString("account").also { require(isAccount(it)) }
            val face = if (c.isNull("face")) null else c.getJSONObject("face").let { KeptFace(it.getString("code"), it.getString("name"), it.getString("credit")) }
            val version = if (c.isNull("card_image_version")) null else c.getString("card_image_version").also { require(isVersion(it)) }
            val display = when {
                c.isNull("display_stop") -> null
                c.opt("display_stop") == "account_owner" -> ProofDisplay.ACCOUNT_OWNER
                c.opt("display_stop") == "redacted" -> ProofDisplay.REDACTED
                c.opt("display_stop") == "other" -> ProofDisplay.OTHER
                else -> ProofDisplay.UNAVAILABLE
            }
            if (display == ProofDisplay.REDACTED && (account != null || !c.has("account"))) return null
            Card(account, c.getLong("ordinal"), parseDate(c.getString("last_card_proof")) ?: return null, face, version, display, c.optLong("redacted_seq", 0).takeIf { it > 0 }, c.optInt("switches_left", -1).takeIf { it in 0..5 })
        }
    } catch (e: JSONException) {
        null
    } catch (e: IllegalArgumentException) {
        null
    }

    private companion object {
        const val SHORT_ID = "short_id"
        const val REDACTED = "redacted"
        const val DISPLAY_STOP = "display_stop"
        const val RECORD_SEQ = "record_seq"
        const val ACCOUNT = "account"
        const val ORDINAL = "ordinal"
        const val LAST_CARD_PROOF = "last_card_proof"
        const val FACE_CODE = "face_code"
        const val FACE_NAME = "face_name"
        const val FACE_CREDIT = "face_credit"
        const val CARD_IMAGE_VERSION = "card_image_version"
        const val IMAGE_VERSION = "image_version"
        const val FACE_PERMIT = "face_permit"
        const val FACE_PERMIT_EXPIRES = "face_permit_expires"

        val PNG = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10)

        fun isPng(bytes: ByteArray): Boolean = bytes.size > PNG.size && PNG.indices.all { bytes[it] == PNG[it] }

        /** An account on Threads as the server writes it: 1 to 30 of letters, digits, `.` and `_`. */
        fun isAccount(s: String): Boolean = s.length in 1..30 && s.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '.' || it == '_' }

        fun isVersion(s: String): Boolean = s.length in 1..64 && s.all { it in '0'..'9' || it in 'a'..'f' }

        fun parseDate(s: String): LocalDate? = try {
            if (Regex("\\d{4}-\\d{2}-\\d{2}").matches(s)) LocalDate.parse(s) else null
        } catch (e: DateTimeParseException) {
            null
        }

        /** The permit kept with the island proof; none without both of its values, or without an island proof. */
        fun readPermit(values: Map<String, String>): KeptPermit? {
            if (read(values) == null) return null
            val text = values[FACE_PERMIT] ?: return null
            return KeptPermit(text, values[FACE_PERMIT_EXPIRES]?.toLongOrNull() ?: return null)
        }

        /** [p] as the card is shown when [hide] is its card's: hidden, with no name, face or image. */
        fun hiddenBy(p: KeptProof?, hide: PendingHide?): KeptProof? {
            if (p == null || hide == null || hide.shortId != p.shortId || p.hiddenBy != null) return p
            return p.copy(account = "", face = null, cardImageVersion = null, recordSeq = null, hiddenBy = hide.display)
        }

        fun read(values: Map<String, String>): KeptProof? {
            val shortId = values[SHORT_ID] ?: return null
            val hiddenBy = if (values[REDACTED] == "1") ProofDisplay.REDACTED
                else ProofDisplay.hiding(values[DISPLAY_STOP])
            val account = if (hiddenBy != null) "" else values[ACCOUNT] ?: return null
            val date = values[LAST_CARD_PROOF]?.let(::parseDate) ?: return null
            val face = values[FACE_CODE]?.let { KeptFace(it, values[FACE_NAME] ?: "", values[FACE_CREDIT] ?: "") }
            return KeptProof(shortId, account, values[ORDINAL]?.toLongOrNull(), date, face, values[CARD_IMAGE_VERSION], values[RECORD_SEQ]?.toLongOrNull(), hiddenBy, values["switches_left"]?.toIntOrNull()?.takeIf { it in 0..5 })
        }
    }
}
