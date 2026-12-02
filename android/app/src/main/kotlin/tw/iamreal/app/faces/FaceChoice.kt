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

/** What choosing did: nothing was picked; the face was chosen; it was not ([FacesState.failed] says why). */
sealed class Chosen {
    object NothingPicked : Chosen()

    /** [code] is the card's face now, its link preview of version [cardImageVersion]; [image] the preview of it, null when none was drawn. */
    class Face(val code: String, val cardImageVersion: String?, val image: ByteArray?) : Chosen()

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
 * face and image now; the face picked and its preview; until when there is a permit; the day's limit when the card is at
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
) {
    /** The image on the screen: the preview of the face picked (none when it did not come), else the card as it is. */
    val shown: ByteArray? get() = if (picked != null) pickedImage else image

    /** Whether a face can be chosen now, at [now], without a card proof. */
    fun permitted(now: Long): Boolean = permitUntil != null && now < permitUntil
}

/**
 * Choosing a face for the card of [shortId] and [ordinal] (#736, 定了的, 19 to 23): a face picked is previewed, drawn by the
 * server (`face-preview`); it is chosen (`card-face`) only by [choose], once, and only with a [permit] that is still good.
 * Every call may block on the server: for a background thread. [state] is what the screens draw.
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

    @Volatile
    var state = FacesState(face = face, image = image, permitUntil = permit?.until)
        private set

    /** The list of faces, or that it could not be had. */
    fun list() {
        val list = try {
            FaceList.read(server.faces())
        } catch (e: ServerException) {
            null
        }
        state = state.copy(list = list, listFailed = list == null)
    }

    /**
     * [code] picked: the card previewed with it; the preview not coming, picked all the same, with no card in its place.
     * The card's own face again is the card as it is, asked of no one.
     */
    fun pick(code: String) {
        if (code == state.face?.code) {
            state = state.copy(picked = null, pickedImage = null, failed = null)
            return
        }
        val image = try {
            server.facePreview(shortId, code)
        } catch (e: ServerException) {
            null
        }
        state = state.copy(picked = code, pickedImage = image, failed = null)
    }

    /** The face picked let go of (上一步 of the page of faces): the card as it is, asked of no one. */
    fun letGo() {
        state = state.copy(picked = null, pickedImage = null)
    }

    /** The face picked chosen for the card, if one is picked: once. Not chosen, the card as it was, and why. */
    fun choose(): Chosen {
        val code = state.picked ?: return Chosen.NothingPicked
        return attempt(code, state.pickedImage) { e -> if (e == null || e.code in PERMIT_GONE) Failed.Expired else Failed.Code(e.code, e.requestId) }
    }

    /** [code] chosen for the card now, without a preview: the face named before a card proof, right after it. Not chosen, for whatever reason, the card as it was. */
    fun chooseNow(code: String): Chosen = attempt(code, null) { Failed.NotChanged }

    /** [code] chosen with the permit; [failed] says why not, from the server's refusal (null: no permit that is still good). */
    private fun attempt(code: String, image: ByteArray?, failed: (ServerException?) -> Failed): Chosen {
        val p = permit?.takeIf { now() < it.until }
        if (p == null) {
            // Nothing is sent: a card proof gives a permit.
            permit = null
            state = state.copy(picked = null, pickedImage = null, failed = failed(null), permitUntil = null)
            return Chosen.NotChanged
        }
        val answer = try {
            server.cardFace(p.card, p.text, code)
        } catch (e: ServerException) {
            // The server takes this permit no more: another card proof gives one.
            if (e.code in PERMIT_GONE) permit = null
            state = state.copy(picked = null, pickedImage = null, failed = failed(e), permitUntil = permit?.until)
            return Chosen.NotChanged
        }
        val version = try {
            JSONObject(String(answer, Charsets.UTF_8)).let { if (it.isNull("card_image_version")) null else it.getString("card_image_version") }
        } catch (e: JSONException) {
            null
        }
        val face = state.list?.face(code)?.let { KeptFace(it.code, it.name, it.credit) } ?: KeptFace(code, "", "")
        state = state.copy(face = face, image = image ?: state.image, picked = null, pickedImage = null, failed = null)
        return Chosen.Face(code, version, image)
    }

    /**
     * Whether the card is at the day's limit, asked of the server once before a card is read (`card-page`): its card of
     * the ordinal kept. An answer that does not come, or cannot be read, is no limit: the card proof goes on.
     */
    fun askLimit() {
        val limit = try {
            val answer = JSONObject(String(server.cardPage(shortId), Charsets.UTF_8))
            val cards = answer.getJSONArray("cards")
            val card = (0 until cards.length()).map { cards.getJSONObject(it) }.firstOrNull { it.getLong("ordinal") == ordinal }
            val most = answer.getInt("daily_limit")
            if (card != null && card.getInt("proofs_today") >= most) most else null
        } catch (e: ServerException) {
            null
        } catch (e: JSONException) {
            null
        }
        state = state.copy(limit = limit)
    }

    private companion object {
        /** The server's codes for a permit it takes no more (docs/api/card-proof.md, `card-face`). */
        val PERMIT_GONE = setOf("permit_expired", "permit_unknown")
    }
}
