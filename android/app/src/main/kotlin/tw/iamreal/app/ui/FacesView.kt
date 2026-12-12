package tw.iamreal.app.ui

import tw.iamreal.app.faces.Category
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.faces.PurchaseState
import tw.iamreal.app.faces.PurchaseStatus
import tw.iamreal.app.faces.purchaseRefusal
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
    val designerNotice: String?,
    val categories: List<Category>,
    val marked: String?,
    val inUse: String?,
    val inUseLabel: String,
    val unavailable: String?,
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
    is Failed.RetryAfter -> c.say("app_support.apply_busy")
    is Failed.Code -> when (purchaseRefusal(f.code)) {
        PurchaseStatus.PENDING -> c.say("app_support.pending")
        PurchaseStatus.REJECTED -> c.say("app_support.rejected")
        else -> f.code
    }
    else -> null
}

private fun failureRequest(c: Copy, s: FacesState): String? = (s.failed as? Failed.Code)?.requestId?.let { c.say("stops.request_id", "request_id" to it) }

/**
 * 選一張卡面, after a record of a card that had no account before: the page of faces, with a title and one button. A face pressed is
 * only previewed; the button chooses it, and goes on with the card's own when it is the one shown. Not chosen, or without the list, it
 * still goes on.
 */
internal fun firstFaceView(
    c: Copy,
    s: FacesState,
    purchases: PurchaseState = PurchaseState(),
    now: Long = System.currentTimeMillis(),
    pauseReason: PauseReason? = null,
    retryNow: Long = now,
): FacesPageView {
    val support = needsPurchase(s, purchases)
    val renew = s.pickedProduct != null && !support && !s.permitted(now)
    val why = when (s.failed) {
        null -> if (renew) blocksRenewal(c, s, pauseReason) else null
        Failed.Expired -> c.say("faces.expired")
        Failed.NotChanged -> c.say("app_faces.not_changed")
        is Failed.RetryAfter -> failure(c, s)
        is Failed.Code -> c.say("app_faces.not_changed") + "\n" + failure(c, s)
    }
    val button = when {
        support -> supportEntry(c)
        renew -> c.say("app_faces.use_after_check")
        else -> c.say("app_sign.face_use")
    }
    val enabled = (!renew || blocksRenewal(c, s, pauseReason) == null) && !s.waitingToRetry(retryNow)
    return page(c, s, title = c.say("app_sign.face_title"), stops = why, button = button, chooses = !support && !renew, enabled = enabled)
}

/**
 * The page of faces at [now] (the phone's clock, as the permit's time is counted). A face pressed is only previewed. With a
 * permit, the button that changes it is 換成這一張 (#1001); without one, 更新島民證明後換上 (#902), and, the card at the day's limit
 * or card proofs stopped for [pauseReason], the sentence that says so above it, and the button cannot be pressed. Neither can be before a
 * face other than the card's is picked. The last choosing not done, why, in that line's place.
 */
internal fun facesPageView(
    c: Copy,
    s: FacesState,
    now: Long,
    pauseReason: PauseReason?,
    purchases: PurchaseState = PurchaseState(),
    retryNow: Long = now,
): FacesPageView {
    val support = needsPurchase(s, purchases)
    val permitted = s.permitted(now)
    val blocked = if (permitted || support) null else blocksRenewal(c, s, pauseReason)
    val stopped = failure(c, s) ?: blocked
    return page(
        c, s,
        title = null,
        stops = stopped,
        button = when {
            support -> supportEntry(c)
            permitted -> c.say("faces.use")
            else -> c.say("app_faces.use_after_check")
        },
        chooses = permitted && !support,
        enabled = s.picked != null && s.picked != s.face?.code && blocked == null && !s.waitingToRetry(retryNow),
    )
}

private fun FacesState.waitingToRetry(now: Long): Boolean = (failed as? Failed.RetryAfter)?.let { now < it.until } == true

private fun blocksRenewal(c: Copy, s: FacesState, pauseReason: PauseReason?): String? = when {
    pauseReason != null -> c.pauseNotice(pauseReason)
    s.limit != null -> c.say("app_faces.daily_limit", "count" to s.limit)
    else -> null
}

private fun needsPurchase(s: FacesState, purchases: PurchaseState): Boolean {
    val product = s.pickedProduct ?: return false
    return purchases.status(product) != PurchaseStatus.OWNED
}

private fun page(c: Copy, s: FacesState, title: String?, stops: String?, button: String, chooses: Boolean, enabled: Boolean): FacesPageView {
    val shown = s.picked ?: s.face?.code
    val listed = shown?.let { s.list?.face(it) }
    val credit = creditLine(s, listed)
    val categories = s.list?.categories.orEmpty().map { if (it.code == "support") it.copy(name = supportEntry(c)) else it }
    return FacesPageView(
        title = title,
        credit = credit?.text,
        creditLinked = credit?.linked,
        designerPath = credit?.designerPath,
        designerNotice = if (listed?.designerSeesUse == true) c.say("faces.designer_notice") else null,
        categories = categories,
        marked = shown,
        inUse = s.face?.code,
        inUseLabel = c.say("faces.in_use"),
        unavailable = if (s.listFailed) c.say("faces.unavailable") else null,
        // What the update changes besides the face is said on its screens: here, only what stops it.
        stops = stops,
        stopsRequest = failureRequest(c, s),
        back = if (title == null) c.say("common.back") else null,
        button = button,
        chooses = chooses,
        enabled = enabled,
    )
}
