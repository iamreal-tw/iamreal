package tw.iamreal.app.faces

import org.json.JSONException
import org.json.JSONObject
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.home.CardPages
import tw.iamreal.app.home.KeptFace

/** The requests of choosing a face (docs/api/card-proof.md): the short ID and the scoped ID always in the body, never in the address. */
interface FaceServer : CardPages {
    /** `GET /api/v1/faces`: the body of the answer. */
    fun faces(): ByteArray

    /** `POST /api/v1/face-preview`: the card of [shortId] drawn with [face], a PNG. */
    fun facePreview(shortId: String, face: String): ByteArray

    /** `POST /api/v1/card-face`: [face] chosen for [card] with [permit]; the body of the answer. */
    fun cardFace(card: CardKey, permit: String, face: String): ByteArray
}

/** Which card a face is chosen for: the scope string and the scoped ID of its card proof, as `card-state` was asked with them. */
data class CardKey(val scopeString: String, val scopedId: String)

/**
 * The permit to choose a face for [card], from the answer of its card proof (`face_permit`), taken as good until [until]
 * (the phone's clock, in milliseconds): the server's 30 minutes, counted a little short from when the answer came (ui/Model.kt, PERMIT_MS). The app does not read what is in it. In memory
 * only, never in the phone's storage (#687, 定了的, 3).
 */
class Permit(val text: String, val card: CardKey, val until: Long)

/** What sending the face picked did: there was none to send; the face was chosen; it was not ([FacesState.failed] says why, unless another was picked since). */
sealed class Chosen {
    object NothingPicked : Chosen()

    /** [face] is the card's now, its link preview of version [cardImageVersion]; [image] the preview of it, null when it has not come. */
    class Face(val face: KeptFace, val cardImageVersion: String?, val image: ByteArray?) : Chosen()

    object NotChanged : Chosen()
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
    /** [picked] is only shown: there is no permit, and a card proof has to be done to choose it (用自然人憑證確認後換上). */
    val previewOnly: Boolean = false,
    /** A face was chosen here: [image] is its preview, none while it has not come. Until then the phone may have the card's image. */
    val chosen: Boolean = false,
) {
    /** The image on the screen: the preview of the face picked (none while it has not come), else the card as it is. */
    val shown: ByteArray? get() = if (picked != null) pickedImage else image

    /** Whether a face can be chosen now, at [now], without a card proof. */
    fun permitted(now: Long): Boolean = permitUntil != null && now < permitUntil
}

/**
 * Choosing a face for the card of [shortId] and [ordinal] (#736, 定了的, 19 to 23; #879). With a permit, a face picked is the
 * one chosen: shown at once ([pick], [preview]), and sent on its own (`card-face`, [send]) once the cardholder stopped at
 * it, or when they go on ([settle]). Without one, a face picked is only previewed, until a card proof is done for it.
 * [pick] and [letGo] do not block; every other call may, on the server: for a background thread, and [send], [settle] and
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
) {
    private var permit: Permit? = permit

    /** The previews that came, by the face's code. */
    private val previews = HashMap<String, ByteArray>()

    /** A face is on its way to the server. */
    private var sending = false

    /** The server has not said which face the card has since a request to change it got no answer: it may have been carried out. */
    @Volatile
    var unsure = false
        private set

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
        val list = try {
            FaceList.read(server.faces())
        } catch (e: ServerException) {
            null
        }
        synchronized(this) { state = state.copy(list = list, listFailed = list == null) }
    }

    /**
     * [code] picked: the one shown from now on. [chooses]: it is the one chosen, to be sent; without a permit that is still
     * good it is not, and the screen says what changing the face takes. Not [chooses]: only previewed. The card's own face
     * again is the card as it is, with nothing to send, unless another is on its way or the server may have another.
     */
    @Synchronized
    fun pick(code: String, chooses: Boolean) {
        if (code == state.face?.code && !sending && !unsure) {
            state = state.copy(picked = null, pickedImage = null, failed = null, previewOnly = false)
        } else if (chooses && good() == null) {
            notChosen(Failed.Expired)
        } else {
            state = state.copy(picked = code, pickedImage = previews[code] ?: state.image.takeIf { code == state.face?.code }, failed = null, previewOnly = !chooses)
        }
    }

    /** The card drawn with [code], asked of the server once, while it is the face shown; not coming, its place stays empty. */
    fun preview(code: String) {
        synchronized(this) { if (!isShown(code) || previews[code] != null) return }
        val image = try {
            server.facePreview(shortId, code)
        } catch (e: ServerException) {
            return
        }
        synchronized(this) {
            previews[code] = image
            if (state.picked == code) state = state.copy(pickedImage = image)
            else if (state.chosen && state.face?.code == code) state = state.copy(image = image)
        }
    }

    /** [code] is the face picked, or chosen here: the card as it was needs no preview. */
    private fun isShown(code: String) = code == (state.picked ?: state.face?.code?.takeIf { state.chosen })

    /** The face only previewed let go of (上一步 of the page of faces): the card as it is, asked of no one. One that is chosen stays. */
    @Synchronized
    fun letGo() {
        if (state.previewOnly) state = state.copy(picked = null, pickedImage = null, previewOnly = false)
    }

    /** The face picked sent, if there is one to send. Not chosen, the card as the server has it, and why. */
    fun send(): Chosen {
        val code = synchronized(this) { state.picked?.takeIf { !state.previewOnly } } ?: return Chosen.NothingPicked
        return attempt(code, shown = true) { e -> if (e == null || e.code in PERMIT_GONE) Failed.Expired else Failed.Code(e.code, e.requestId) }
    }

    /**
     * Until the server has the face picked: each one [chosen] told. False when it did not become the card's, since [failures]
     * was [before].
     */
    fun settle(before: Int, chosen: (Chosen.Face) -> Unit): Boolean {
        while (failures == before) {
            when (val did = send()) {
                Chosen.NothingPicked -> return true
                is Chosen.Face -> chosen(did)
                // Another picked since is sent next; without one, [failures] went up.
                Chosen.NotChanged -> {}
            }
        }
        return false
    }

    /** [code] chosen for the card now, without a preview: the face named before a card proof, right after it. Not chosen, for whatever reason, the card as it was. */
    fun chooseNow(code: String): Chosen = attempt(code, shown = false) { Failed.NotChanged }

    /** The permit, while it is good by the phone's clock. */
    private fun good(): Permit? = permit?.takeIf { now() < it.until }

    /** The face picked is not the card's: [why]. */
    private fun notChosen(why: Failed) {
        failures++
        if (why == Failed.Expired || good() == null) permit = null
        state = state.copy(picked = null, pickedImage = null, failed = why, previewOnly = false, permitUntil = permit?.until)
    }

    /**
     * [code] chosen with the permit; [failed] says why not, from the server's refusal (null: no permit that is still good).
     * [shown]: it is the face on the screen.
     */
    private fun attempt(code: String, shown: Boolean, failed: (ServerException?) -> Failed): Chosen {
        val p = synchronized(this) {
            val p = good()
            // Nothing is sent: a card proof gives a permit.
            if (p == null) {
                notChosen(failed(null))
                return Chosen.NotChanged
            }
            sending = true
            p
        }
        var refused: ServerException? = null
        var now: CardNow? = null
        try {
            val version = version(JSONObject(String(server.cardFace(p.card, p.text, code), Charsets.UTF_8)))
            now = CardNow(KeptFace(code, "", ""), version)
        } catch (e: ServerException) {
            refused = e
            // It may have been carried out all the same, unless the permit is the reason.
            if (e.code !in PERMIT_GONE) now = cardNow()
        } catch (e: JSONException) {
            now = CardNow(KeptFace(code, "", ""), null)
        }
        synchronized(this) {
            sending = false
            if (refused != null && refused.code in PERMIT_GONE) {
                // The server takes this permit no more: another card proof gives one.
                permit = null
                notChosen(failed(refused))
                return Chosen.NotChanged
            }
            unsure = now == null
            val others = state.picked != null && state.picked != code
            if (now != null && now.face?.code != state.face?.code) {
                val face = now.face?.let { f -> state.list?.face(f.code)?.let { KeptFace(it.code, it.name, it.credit) } ?: f }
                state = state.copy(face = face, image = if (shown) previews[face?.code] else state.image, chosen = shown || state.chosen)
            }
            if (now?.face?.code == code) {
                state = if (others) state else state.copy(picked = null, pickedImage = null, failed = null)
                return Chosen.Face(state.face!!, now.version, previews[code])
            }
            // Another was picked while this one was on its way: nothing to tell, and when it is the card's face, nothing to send.
            if (!others) notChosen(failed(refused)) else if (now != null && state.picked == now.face?.code) state = state.copy(picked = null, pickedImage = null)
            return Chosen.NotChanged
        }
    }

    /** The card's face and the version of its link preview. */
    private class CardNow(val face: KeptFace?, val version: String?)

    /** The card as the server has it (`card-page`); null when it does not say. */
    private fun cardNow(): CardNow? = try {
        card(JSONObject(String(server.cardPage(shortId), Charsets.UTF_8)))?.let { c ->
            CardNow(if (c.isNull("face")) null else c.getJSONObject("face").let { KeptFace(it.getString("code"), it.getString("name"), it.getString("credit")) }, version(c))
        }
    } catch (e: ServerException) {
        null
    } catch (e: JSONException) {
        null
    }

    private fun version(o: JSONObject): String? = if (o.isNull("card_image_version")) null else o.getString("card_image_version")

    /** The card of the ordinal kept, in `card-page`'s answer. */
    private fun card(answer: JSONObject): JSONObject? {
        val cards = answer.getJSONArray("cards")
        return (0 until cards.length()).map { cards.getJSONObject(it) }.firstOrNull { it.getLong("ordinal") == ordinal }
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

    private companion object {
        /** The server's codes for a permit it takes no more (docs/api/card-proof.md, `card-face`). */
        val PERMIT_GONE = setOf("permit_expired", "permit_unknown")
    }
}
