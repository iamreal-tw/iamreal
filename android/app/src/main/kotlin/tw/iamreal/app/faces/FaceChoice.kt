package tw.iamreal.app.faces

import org.json.JSONException
import org.json.JSONObject
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.home.CardPages
import tw.iamreal.app.home.KeptFace
import tw.iamreal.app.home.KeptPermit

/** The requests of choosing a face (docs/api/card-proof.md): the short ID and the scoped ID always in the body, never in the address. */
interface FaceServer : CardPages {
    /** `GET /api/v1/faces`: the body of the answer. */
    fun faces(): ByteArray

    /** `POST /api/v1/face-preview`: the card of [shortId] drawn with [face], a PNG. */
    fun facePreview(shortId: String, face: String): ByteArray

    /** `POST /api/v1/card-face`: [face] chosen with [permit], for [card] when the request names it; the body of the answer. */
    fun cardFace(card: CardKey?, permit: String, face: String): ByteArray
}

/** Which card a face is chosen for: the scope string and the scoped ID of its card proof, as `card-state` was asked with them. */
data class CardKey(val scopeString: String, val scopedId: String)

/**
 * The permit to choose a face, from the answer of a card proof (`face_permit`), taken as good until [until] (the phone's
 * clock, in milliseconds): the moment the answer gave (`face_permit_expires`), or, when it gave none, the server's 30
 * minutes counted a little short from when the answer came (ui/Model.kt, PERMIT_MS). The app does not read what is in it.
 * [card]: the card the request names, right after its card proof; null for the permit the phone kept, which is sent alone.
 * [kept]: what the phone keeps of it (home/KeptProofs.kt), null when it keeps none.
 */
class Permit(val text: String, val card: CardKey?, val until: Long, val kept: KeptPermit? = null)

/**
 * What the server said the card has now: [face] (null: the one the server draws itself), its link preview of version
 * [cardImageVersion]; [image] the preview of it, null when it has not come. For the phone to keep.
 */
class CardNow(val face: KeptFace?, val cardImageVersion: String?, val image: ByteArray?)

/** What sending the face picked did. [card]: what the card has now, when the server said so and it is another face than before. */
sealed class Chosen {
    abstract val card: CardNow?

    /** There was none to send. */
    object NothingPicked : Chosen() {
        override val card: CardNow? get() = null
    }

    /** It is the card's now. */
    class Face(override val card: CardNow) : Chosen()

    /** It is not: [FacesState.failed] says why, unless another was picked since. */
    class NotChanged(override val card: CardNow?) : Chosen()
}

/**
 * Why the last choosing did not change the face (design/copy/card-proof.md, "你的島民證明和卡面"): the permit expired (by the
 * phone's clock, or the server's `permit_expired`, `permit_unknown`); the face named before a card proof was not chosen
 * after it, for whatever reason; any other reason, by the server's code and the request's ID when it gave one. Each puts
 * the card back as it was.
 */
sealed class Failed {
    object Expired : Failed()

    object NotChanged : Failed()

    data class Code(val code: String, val requestId: String?) : Failed()
}

/**
 * What the two screens of choosing a face show (design/copy/card-proof.md, "你的島民證明和卡面"): the list; the card's
 * face and image now; the face picked that the server does not have as the card's, and its preview; until when there is a permit; the day's limit when the card is at
 * it; why the last choosing did not change the face.
 */
data class FacesState(
    val list: FaceList? = null,
    val listFailed: Boolean = false,
    val face: KeptFace?,
    val image: ByteArray?,
    val picked: String? = null,
    val pickedImage: ByteArray? = null,
    val permitUntil: Long?,
    val limit: Int? = null,
    val failed: Failed? = null,
    /** [picked] is only shown: on the page of faces, until its button is pressed (換成這一張, or 更新島民證明後換上). */
    val previewOnly: Boolean = false,
    /** The face picked here is the card's: [image] is its preview, none while it has not come. Otherwise the phone may have the card's image. */
    val chosen: Boolean = false,
) {
    /** The image on the screen: the preview of the face picked (none while it has not come), else the card as it is. */
    val shown: ByteArray? get() = if (picked != null) pickedImage else image

    /** Whether a face can be chosen now, at [now], without a card proof. */
    fun permitted(now: Long): Boolean = permitUntil != null && now < permitUntil
}

/**
 * Choosing a face for the card of [shortId] and [ordinal] (#736, 定了的, 19 to 23; #879, #1001). In the row of 你的島民證明, a
 * face picked is the one chosen: shown at once ([pick], [preview]), and sent on its own (`card-face`, [send]) once the
 * cardholder stopped at it, or when they go on ([settle]). On the page of faces it is only previewed, until [use] makes it
 * the one to send, or a card proof is done for it. [pick], [opened], [use] and [letGo] do not block; every other call may, on the server: for a background thread, and [send], [settle] and
 * [chooseNow] all for the same one, so that one face is sent at a time. [state] is what the screens draw.
 */
class FaceChoice(
    private val server: FaceServer,
    private val now: () -> Long,
    val shortId: String,
    val ordinal: Long?,
    face: KeptFace?,
    image: ByteArray?,
    permit: Permit?,
    private val lists: FaceLists,
) {
    private var permit: Permit? = permit

    /** The previews that came, by the face's code. */
    private val previews = HashMap<String, ByteArray>()

    /** The codes of the previews on their way. */
    private val drawing = HashSet<String>()

    /** A face is on its way to the server; one was sent. */
    private var sending = false
    private var sent = false

    /**
     * Why the last request to change the face failed, while the server has not said which face the card has since: the
     * request may have been carried out.
     */
    private var unsure: Failed? = null

    /** The server said, when it was asked which face the card has, that it has no such card: what the phone keeps of it is to be deleted. */
    @Volatile
    var gone = false
        private set

    /**
     * The permit the phone kept that the server takes no more (another record of the card, another key), to be deleted
     * from the phone. Not one the server only refused for now: a political face, or a phone whose clock is slow.
     */
    @Volatile
    var ended: KeptPermit? = null
        private set

    /** The face picked stays as a preview when the permit turns out not to be good: on the page of faces, which then offers the update. */
    private var keeps = false

    /** The server has the face shown, and what it said of it was told: going on from here shares the right link. */
    val settled: Boolean
        @Synchronized get() = !pending && unsure == null

    /** How many times the face picked was not chosen, for [settle]. */
    @Volatile
    var failures = 0
        private set

    @Volatile
    var state = FacesState(face = face, image = image, permitUntil = permit?.until)
        private set

    /** A face picked is not the card's yet. */
    val pending: Boolean
        @Synchronized get() = sending || (state.picked != null && !state.previewOnly)

    /** The list of faces, or that it could not be had. */
    fun list() {
        val list = lists.get()
        synchronized(this) { state = state.copy(list = list, listFailed = list == null) }
    }

    /**
     * [code] picked: the one shown from now on. In the row of 你的島民證明 it is the one chosen, to be sent; without a permit
     * that is still good it is not, and the screen says what changing the face takes. [onPage]: on the page of faces it is
     * only previewed (#1001). The card's own face again is the card as it is, with nothing to send; in the row, not while
     * another is on its way or the server may have another.
     */
    @Synchronized
    fun pick(code: String, onPage: Boolean = false) {
        keeps = onPage
        if (code == state.face?.code && (onPage || (!sending && unsure == null))) {
            state = state.copy(picked = null, pickedImage = null, failed = null, previewOnly = false)
        } else if (!onPage && good() == null) {
            state = state.copy(picked = code, pickedImage = previews[code])
            notChosen(Failed.Expired)
        } else {
            state = state.copy(picked = code, pickedImage = previews[code] ?: state.image.takeIf { code == state.face?.code }, failed = null, previewOnly = onPage)
        }
    }

    /** The page of faces was opened: a face of the row still to be sent is sent now ([settle]), and stays as a preview there when the permit is not taken. */
    @Synchronized
    fun opened() {
        keeps = true
    }

    /** 換成這一張: the face previewed is the one chosen, to be sent ([settle]). */
    @Synchronized
    fun use() {
        if (state.picked != null) state = state.copy(previewOnly = false)
    }

    /** The card drawn with [code], asked of the server once, while it is the face shown; until it comes, and when it does not, its thumbnail is in its place (ui/Faces.kt). */
    fun preview(code: String) {
        if (isShown(code)) draw(code)
    }

    /**
     * The cards of the row's faces, one after the other, before any is picked: picked, the card is the server's at once
     * (#880). Only the row's: with every face of the list, they would be most of the 30 a minute the server draws
     * for one network (worker/wrangler.jsonc, RATE_FACE_PREVIEWS). One that does not come ends it, the server has enough to do; and so does
     * [wanted] not being true any more. A list that could not be had is asked for again, and is on the screen then too. [changed]: [state] may have.
     */
    fun previewRow(wanted: () -> Boolean, changed: () -> Unit) {
        if (state.list == null) {
            list()
            changed()
        }
        for (f in state.list?.row ?: return) {
            if (!wanted()) return
            if (f.code == synchronized(this) { state.face?.code }) continue
            if (!draw(f.code)) return
            changed()
        }
    }

    /** False when the card with [code] was asked for and did not come; true when it is here, or on its way. */
    private fun draw(code: String): Boolean {
        synchronized(this) { if (previews[code] != null || !drawing.add(code)) return true }
        val image = try {
            server.facePreview(shortId, code)
        } catch (e: ServerException) {
            null
        }
        synchronized(this) {
            drawing -= code
            if (image == null) return false
            previews[code] = image
            if (state.picked == code) state = state.copy(pickedImage = image)
            else if (state.chosen && state.face?.code == code) state = state.copy(image = image)
            return true
        }
    }

    /** [code] is the face picked, or chosen here: the card as it was needs no preview. */
    @Synchronized
    private fun isShown(code: String) = code == (state.picked ?: state.face?.code?.takeIf { state.chosen })

    /** The face only previewed let go of (上一步 of the page of faces): the card as it is, asked of no one. */
    @Synchronized
    fun letGo() {
        if (state.previewOnly) state = state.copy(picked = null, pickedImage = null, previewOnly = false)
    }

    /** The face picked sent, if there is one to send. Not chosen, the card as the server has it, and why. */
    fun send(): Chosen {
        val code = synchronized(this) { state.picked?.takeIf { !state.previewOnly } } ?: return Chosen.NothingPicked
        return attempt(code) { e -> if (e == null || e.code in PERMIT_GONE) Failed.Expired else Failed.Code(e.code, e.requestId) }
    }

    /**
     * Until the server has the face shown, and has said so: [told] what the card has each time the server says another
     * ([Chosen.card]). False when the face shown did not become the card's, since [failures] was [before].
     */
    fun settle(before: Int, told: (CardNow) -> Unit): Boolean {
        while (failures == before) {
            if (settled) return true
            val card = if (pending) send().card else askAgain()
            card?.let(told)
        }
        return false
    }

    /**
     * Nothing to send, but the server has not said which face the card has: asked again. It does not say, or it is another
     * than the one shown: the screen says why the last request failed, and nothing goes on with a card unseen.
     */
    private fun askAgain(): CardNow? {
        val onServer = cardNow()
        synchronized(this) {
            val why = unsure ?: return null
            val changed = onServer?.let(::learned)
            if (onServer != null || gone) unsure = null
            if ((state.picked == null || state.previewOnly) && (onServer == null || changed != null)) notChosen(why)
            return changed
        }
    }

    /**
     * What the phone learned of the card after the card proof (`card-page`, ui/Model.kt, keep): [face] is the one to start
     * from, unless one was sent since.
     */
    @Synchronized
    fun startsFrom(face: KeptFace?) {
        if (sent || face?.code == state.face?.code) return
        state = state.copy(face = face)
        if (state.picked != null && state.picked == face?.code) state = state.copy(picked = null, pickedImage = null, previewOnly = false)
    }

    /** The server has [onServer] as the card's: the card shown is that one. What to keep of it, when the face is another than the one known. */
    private fun learned(onServer: CardNow): CardNow? {
        if (onServer.face?.code == state.face?.code) return null
        val face = onServer.face?.let { f -> state.list?.face(f.code)?.let { KeptFace(it.code, it.name, it.credit) } ?: f }
        val image = previews[face?.code]
        // Not the one picked: the image the phone asks for then, when there is no preview.
        state = state.copy(face = face, image = image, chosen = face != null && face.code == state.picked)
        return CardNow(face, onServer.cardImageVersion, image)
    }

    /** [code] chosen for the card now, without a preview: the face named before a card proof, right after it. Not chosen, for whatever reason, the card as it was. */
    fun chooseNow(code: String): Chosen = attempt(code) { Failed.NotChanged }

    /** The permit, while it is good by the phone's clock. */
    private fun good(): Permit? = permit?.takeIf { now() < it.until }

    /** The face picked is not the card's: [why]. For want of a permit on the page of faces, it stays as a preview, and nothing is said: the page offers the update. */
    private fun notChosen(why: Failed) {
        failures++
        if (why == Failed.Expired || good() == null) permit = null
        state = if (why == Failed.Expired && keeps && state.picked != null) state.copy(failed = null, previewOnly = true, permitUntil = null)
        else state.copy(picked = null, pickedImage = null, failed = why, previewOnly = false, permitUntil = permit?.until)
    }

    /** [code] chosen with the permit; [failed] says why not, from the server's refusal (null: no permit that is still good). */
    private fun attempt(code: String, failed: (ServerException?) -> Failed): Chosen {
        val p = synchronized(this) {
            val p = good()
            // Nothing is sent: a card proof gives a permit.
            if (p == null) {
                notChosen(failed(null))
                return Chosen.NotChanged(null)
            }
            sending = true
            sent = true
            p
        }
        var refused: ServerException? = null
        val onServer: CardNow? = try {
            CardNow(KeptFace(code, "", ""), version(JSONObject(String(server.cardFace(p.card, p.text, code), Charsets.UTF_8))), null)
        } catch (e: JSONException) {
            CardNow(KeptFace(code, "", ""), null, null)
        } catch (e: ServerException) {
            refused = e
            // It may have been carried out all the same, unless the permit is the reason.
            if (gone(p, e)) null else cardNow()
        }
        synchronized(this) {
            sending = false
            if (refused != null && gone(p, refused)) {
                // The server takes this permit no more: another card proof gives one. Its moment not come by the phone's
                // clock, `permit_expired` is of this face (a political one) or of the clock: the phone keeps the permit.
                if (refused.code != "permit_expired" || now() >= p.until) ended = p.kept
                permit = null
                // Sent alone and not read: as with no permit.
                notChosen(failed(refused.takeIf { it.code in PERMIT_GONE }))
                return Chosen.NotChanged(null)
            }
            unsure = if (onServer == null && !gone) failed(refused) else null
            val told = onServer?.let(::learned)
            if (onServer != null && onServer.face?.code == code) {
                if (state.picked == code) state = state.copy(picked = null, pickedImage = null, failed = null)
                // The face it had already: its version all the same.
                return Chosen.Face(told ?: CardNow(state.face, onServer.cardImageVersion, previews[code] ?: state.image))
            }
            // Another was picked while this one was on its way: nothing to tell, and when it is the card's face, nothing to send.
            if (state.picked == null || state.picked == code) notChosen(failed(refused))
            else if (onServer != null && state.picked == onServer.face?.code) state = state.copy(picked = null, pickedImage = null)
            return Chosen.NotChanged(told)
        }
    }

    /** The card as the server has it (`card-page`); null when it does not say, or has no such card ([gone]). */
    private fun cardNow(): CardNow? = try {
        val c = card(JSONObject(String(server.cardPage(shortId), Charsets.UTF_8)))
        gone = c == null
        c?.let {
            CardNow(if (c.isNull("face")) null else c.getJSONObject("face").let { KeptFace(it.getString("code"), it.getString("name"), it.getString("credit")) }, version(c), null)
        }
    } catch (e: ServerException) {
        gone = e.code == "proof_unknown"
        null
    } catch (e: JSONException) {
        null
    }

    private fun version(o: JSONObject): String? = if (o.isNull("card_image_version")) null else o.getString("card_image_version")

    /** The card of the ordinal kept, in `card-page`'s answer; with none kept, the only card. */
    private fun card(answer: JSONObject): JSONObject? {
        val cards = answer.getJSONArray("cards")
        return (0 until cards.length()).map { cards.getJSONObject(it) }.let { all -> if (ordinal == null) all.singleOrNull() else all.firstOrNull { it.getLong("ordinal") == ordinal } }
    }

    /**
     * Whether the card is at the day's limit, asked of the server once before a card is read (`card-page`): its card of
     * the ordinal kept. An answer that does not come, or cannot be read, is no limit: the card proof goes on.
     */
    fun askLimit() {
        val limit = try {
            val answer = JSONObject(String(server.cardPage(shortId), Charsets.UTF_8))
            val card = card(answer)
            val most = answer.getInt("daily_limit")
            if (card != null && card.getInt("proofs_today") >= most) most else null
        } catch (e: ServerException) {
            null
        } catch (e: JSONException) {
            null
        }
        synchronized(this) { state = state.copy(limit = limit) }
    }

    /** The server's refusal [e] is of the permit [p]: its own codes, and for the permit sent alone, that such a request cannot be read (a site that signs none). */
    private fun gone(p: Permit, e: ServerException) = e.code in PERMIT_GONE || (p.card == null && e.code == "malformed")

    private companion object {
        /** The server's codes for a permit it takes no more (docs/api/card-proof.md, `card-face`). */
        val PERMIT_GONE = setOf("permit_expired", "permit_unknown")
    }
}
