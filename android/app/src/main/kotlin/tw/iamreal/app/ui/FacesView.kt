package tw.iamreal.app.ui

import tw.iamreal.app.faces.Category
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.Failed

/**
 * 你的島民證明 (design/copy/card-proof.md, "你的島民證明和卡面"): the card, its face's name and credit under it, the row
 * of faces with the one shown [marked], 選一張卡面 and 看全部; without a list, the sentence in their place. [notChanged],
 * under the card: the face named before the card proof was not chosen; [failure], above the button: the permit expired, or
 * the code of any other reason, with [failureRequest], the request's ID, under it.
 */
internal class YourProofView(
    val title: String,
    val credit: String?,
    val creditLinked: String?,
    val creditUrl: String?,
    val pick: String?,
    val all: String?,
    val row: List<Face>,
    val marked: String?,
    val unavailable: String?,
    val notChanged: String?,
    val failure: String?,
    val failureRequest: String?,
    val next: String,
)

/**
 * The page of faces: the card fixed at the top and its line of name and credit, the categories, and the one button, with
 * the line [above] it: back to 你的島民證明, or, without a permit, the card proof that gives one, the face picked chosen right
 * after it (#736, 定了的, 22).
 */
internal class FacesPageView(
    val credit: String?,
    val creditLinked: String?,
    val creditUrl: String?,
    val categories: List<Category>,
    val marked: String?,
    val unavailable: String?,
    val notChanged: String?,
    val above: String?,
    /** [above] says why it goes no further, not what pressing the button takes. */
    val aboveStops: Boolean,
    val aboveRequest: String?,
    val button: String,
    val enabled: Boolean,
)

/**
 * Where the card is on the server's image, in its pixels, and the radius of its corners (docs/api/card-proof.md,
 * `face-preview`): smaller more than 90 days after the last card proof ([STALE]), with a line of words under it.
 */
internal enum class CardPlace(val x: Int, val y: Int, val width: Int, val height: Int, val radius: Int) {
    RECENT(158, 36, 884, 558, 37),
    STALE(206, 36, 788, 498, 33),
    ;

    companion object {
        const val IMAGE_WIDTH = 1200f
        const val IMAGE_HEIGHT = 630f
    }
}

/**
 * The line of name and credit of the face shown, a full-width space between them (proof-page.md, 署名), and the credit's
 * link when the list gives one: the credit is the link. None for the face the server draws itself.
 */
private class CreditLine(val text: String, val linked: String?, val url: String?)

private fun creditLine(s: FacesState): CreditLine? {
    val listed = (s.picked ?: s.face?.code)?.let { s.list?.face(it) }
    val (name, credit) = when {
        s.picked != null && listed != null -> listed.name to listed.credit
        else -> s.face?.let { it.name to it.credit } ?: return null
    }
    if (name.isEmpty()) return null
    if (credit.isEmpty()) return CreditLine(name, null, null)
    val url = listed?.creditUrl?.takeIf { listed.credit == credit }
    return CreditLine("$name\u3000$credit", if (url != null) credit else null, url)
}

private fun failure(c: Copy, s: FacesState): String? = when (val f = s.failed) {
    Failed.Expired -> c.say("faces.expired")
    is Failed.Code -> f.code
    else -> null
}

private fun failureRequest(c: Copy, s: FacesState): String? = (s.failed as? Failed.Code)?.requestId?.let { c.say("stops.request_id", "request_id" to it) }

private fun notChanged(c: Copy, s: FacesState): String? = if (s.failed == Failed.NotChanged) c.say("app_faces.not_changed") else null

internal fun yourProofView(c: Copy, s: FacesState): YourProofView {
    val listed = s.list != null
    val credit = creditLine(s)
    return YourProofView(
        title = c.say("faces.title"),
        credit = credit?.text,
        creditLinked = credit?.linked,
        creditUrl = credit?.url,
        pick = if (listed) c.say("faces.pick") else null,
        all = if (listed) c.say("faces.all") else null,
        row = s.list?.row ?: emptyList(),
        marked = s.picked ?: s.face?.code,
        unavailable = if (s.listFailed) c.say("faces.unavailable") else null,
        notChanged = notChanged(c, s),
        failure = failure(c, s),
        failureRequest = failureRequest(c, s),
        next = c.say("common.next"),
    )
}

/**
 * The page of faces at [now] (the phone's clock, as the permit's time is counted). With a permit, a face pressed is chosen,
 * and the button is 選好了, back to where the page was opened from (#879); without one, 更新島民證明後換上 (#902), and, the card
 * at the day's limit or card proofs [paused], the sentence that says so above it, and the button cannot be pressed, nor
 * before a face other than the card's is picked. The last choosing not done, why, in that line's place.
 */
internal fun facesPageView(c: Copy, s: FacesState, now: Long, paused: Boolean): FacesPageView {
    val permitted = s.permitted(now)
    val limit = s.limit
    val stopped = failure(c, s) ?: when {
        permitted -> null
        paused -> c.say("before.paused")
        limit != null -> c.say("app_faces.daily_limit", "count" to limit)
        else -> null
    }
    val credit = creditLine(s)
    return FacesPageView(
        credit = credit?.text,
        creditLinked = credit?.linked,
        creditUrl = credit?.url,
        categories = s.list?.categories ?: emptyList(),
        marked = s.picked ?: s.face?.code,
        unavailable = if (s.listFailed) c.say("faces.unavailable") else null,
        notChanged = notChanged(c, s),
        // What the update changes besides the face is said on its screens (ui/Route.kt, underWay): here, only what stops it.
        above = stopped,
        aboveStops = stopped != null,
        aboveRequest = failureRequest(c, s),
        button = if (permitted) c.say("faces.back") else c.say("app_faces.use_after_check"),
        enabled = permitted || (s.picked != null && !paused && limit == null),
    )
}
