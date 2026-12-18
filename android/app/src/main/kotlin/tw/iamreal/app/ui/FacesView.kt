package tw.iamreal.app.ui

import tw.iamreal.app.faces.Category
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.flow.CardProof.PauseReason

/**
 * The page of faces: the card fixed at the top and its line of name and credit, the categories, the face of the card now
 * ([inUse]) with its label, and two buttons, with what [stops] it above them: 上一步, and 換成這一張 ([chooses]), or, without a permit,
 * the card proof that gives one, the face picked chosen right after it (#736, 定了的, 22; #1001).
 */
internal class FacesPageView(
    /** Of 選一張卡面; the page of faces has none, the card says what it is. */
    val title: String?,
    val credit: String?,
    val creditLinked: String?,
    val designerPath: String?,
    /** Which proofs show the face is public, and whether its designer sees them in the studio too (ADR-0043). */
    val notice: String,
    val categories: List<Category>,
    /** Under the name of each limited face: up to which ordinal it can be chosen (#1918). */
    val badges: Map<String, String>,
    val marked: String?,
    val inUse: String?,
    val inUseLabel: String,
    val unavailable: String?,
    /**
     * In [unavailable]'s place: the card's face now is no longer offered (the list leaves it out), and once changed away it
     * cannot be chosen back (#1690). Not told without the list, nor for the face the server draws itself.
     */
    val currentStopped: String?,
    /** Above the buttons: why it goes no further, and the request's ID. */
    val stops: String?,
    val stopsRequest: String?,
    /** 上一步; none on 選一張卡面, which comes after the record. */
    val back: String?,
    val button: String,
    /** The button is 換成這一張. */
    val chooses: Boolean,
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

        /** The colour of the line under [STALE] (design/tokens.json, `--stale`). */
        private const val LINE = 0x8A5A00

        /**
         * Where the card is on an image of [width] by [height] pixels, by the image itself: the one the phone keeps may be from before
         * those 90 days were over, or the card may have had another card proof since. [STALE] has the line's colour under the card, and
         * on both sides of it only white and its shadow, where [RECENT] has the card. `pixel`: the colour at x, y.
         */
        fun of(width: Int, height: Int, pixel: (Int, Int) -> Int): CardPlace {
            if (width != IMAGE_WIDTH.toInt() || height != IMAGE_HEIGHT.toInt()) return RECENT
            val below = STALE.y + STALE.height
            if ((below until RECENT.y + RECENT.height).none { y -> (STALE.x until STALE.x + STALE.width).any { x -> pixel(x, y) and 0xFFFFFF == LINE } }) return RECENT
            val sides = (RECENT.x + 8 until STALE.x step 8) + (STALE.x + STALE.width + 8 until RECENT.x + RECENT.width step 8)
            val bare = sides.all { x -> (RECENT.y + 40 until below step 20).all { y -> pixel(x, y).let { it and 0xFF == it shr 8 and 0xFF && it and 0xFF == it shr 16 and 0xFF } } }
            return if (bare) STALE else RECENT
        }
    }
}

/**
 * The line of name and credit of the face shown, a full-width space between them (proof-page.md, 署名), and the credit's
 * link to the designer's page of the listed face.
 */
private class CreditLine(val text: String, val linked: String?, val designerPath: String?)

private fun creditLine(s: FacesState, listed: Face?): CreditLine? {
    val (name, credit) = when {
        listed != null -> listed.name to listed.credit
        else -> s.face?.let { it.name to it.credit } ?: return null
    }
    if (name.isEmpty()) return null
    if (credit.isEmpty()) return CreditLine(name, null, null)
    val path = listed?.designer?.let { "/designers/$it" }
    return CreditLine("$name\u3000$credit", credit.takeIf { path != null }, path)
}

private fun failure(c: Copy, s: FacesState): String? = when (val f = s.failed) {
    Failed.Expired -> c.say("faces.expired")
    Failed.NotChanged -> c.say("app_faces.not_changed")
    is Failed.Code -> f.code
    else -> null
}

private fun failureRequest(c: Copy, s: FacesState): String? = (s.failed as? Failed.Code)?.requestId?.let { c.say("stops.request_id", "request_id" to it) }

/**
 * 選一張卡面, after a record of a card that had no account before: the page of faces, with a title and one button. A face pressed is
 * only previewed; the button chooses it, and goes on with the card's own when it is the one shown. Not chosen, or without the list, it
 * still goes on.
 */
internal fun firstFaceView(c: Copy, s: FacesState): FacesPageView {
    val why = when (val f = s.failed) {
        null -> null
        Failed.Expired -> c.say("faces.expired")
        Failed.NotChanged -> c.say("app_faces.not_changed")
        is Failed.Code -> c.say("app_faces.not_changed") + "\n" + f.code
    }
    return page(c, s, title = c.say("app_sign.face_title"), stops = why, button = c.say("app_sign.face_use"), chooses = true, enabled = true)
}

/**
 * The page of faces at [now] (the phone's clock, as the permit's time is counted). A face pressed is only previewed. With a
 * permit, the button that changes it is 換成這一張 (#1001); without one, 更新島民證明後換上 (#902), and, the card at the day's limit
 * or card proofs stopped for [pauseReason], the sentence that says so above it, and the button cannot be pressed. Neither can be before a
 * face other than the card's is picked. The last choosing not done, why, in that line's place.
 */
internal fun facesPageView(c: Copy, s: FacesState, now: Long, pauseReason: PauseReason?): FacesPageView {
    val permitted = s.permitted(now)
    val limit = s.limit
    val stopped = failure(c, s) ?: when {
        permitted -> null
        pauseReason != null -> c.pauseNotice(pauseReason)
        limit != null -> c.say("app_faces.daily_limit", "count" to limit)
        else -> null
    }
    return page(
        c, s,
        title = null,
        stops = stopped,
        button = if (permitted) c.say("faces.use") else c.say("app_faces.use_after_check"),
        chooses = permitted,
        enabled = s.picked != null && s.picked != s.face?.code && (permitted || (pauseReason == null && limit == null)),
    )
}

private fun page(c: Copy, s: FacesState, title: String?, stops: String?, button: String, chooses: Boolean, enabled: Boolean): FacesPageView {
    val shown = s.picked ?: s.face?.code
    val listed = shown?.let { s.list?.face(it) }
    val credit = creditLine(s, listed)
    val categories = s.list?.categories.orEmpty().map { category ->
        when (category.code) {
            FaceList.RECOMMENDED -> category.copy(name = c.say("faces.title"))
            FaceList.LIMITED -> category.copy(name = c.say("faces.limited"))
            else -> category
        }
    }
    return FacesPageView(
        title = title,
        credit = credit?.text,
        creditLinked = credit?.linked,
        designerPath = credit?.designerPath,
        notice = c.say(if (listed?.designerSeesUse == true) "faces.designer_notice" else "faces.public_notice"),
        categories = categories,
        badges = s.list?.faces.orEmpty().mapNotNull { f -> f.limit?.let { f.code to c.say("faces.limited_badge", "limit" to Messages.thousands(it)) } }.toMap(),
        marked = shown,
        inUse = s.face?.code,
        inUseLabel = c.say("faces.in_use"),
        unavailable = if (s.listFailed && s.list == null) c.say("faces.unavailable") else null,
        currentStopped = if (!s.listFailed && s.list != null && s.face != null && s.list.face(s.face.code) == null &&
            s.offeredLimitedCodes?.contains(s.face.code) == false) c.say("faces.current_stopped") else null,
        // What the update changes besides the face is said on its screens: here, only what stops it.
        stops = stops,
        stopsRequest = failureRequest(c, s),
        back = if (title == null) c.say("common.back") else null,
        button = button,
        chooses = chooses,
        enabled = enabled,
    )
}
