package tw.iamreal.app.ui

import tw.iamreal.app.faces.Category
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FacesState

/**
 * 你的島民證明 (design/copy/card-proof.md, "你的島民證明和卡面"): the card, its face's name and credit under it, the row
 * of faces with the one shown [marked], 選一張卡面 and 看全部; without a list, the sentence in their place. [notChanged]:
 * the last choosing did not change the face.
 */
internal class YourProofView(
    val title: String,
    val credit: String?,
    val pick: String?,
    val all: String?,
    val row: List<Face>,
    val marked: String?,
    val unavailable: String?,
    val notChanged: String?,
    val next: String,
)

/**
 * The page of faces: the card fixed at the top and its line of name and credit, the categories, and the one button,
 * whose words alone change with the state (#736, 定了的, 21), with the line [above] it. [needsCardProof]: pressing it
 * starts the card proof that gives a permit, the face picked chosen right after it (#736, 定了的, 22).
 */
internal class FacesPageView(
    val title: String,
    val credit: String?,
    val categories: List<Category>,
    val marked: String?,
    val unavailable: String?,
    val notChanged: String?,
    val above: String?,
    val button: String,
    val enabled: Boolean,
    val needsCardProof: Boolean,
)

/** The name and the credit of the face shown, a full-width space between them (proof-page.md, 署名); none for the face the server draws itself. */
private fun credit(s: FacesState): String? {
    val picked = s.picked?.let { s.list?.face(it) }
    val (name, credit) = if (picked != null) picked.name to picked.credit else (s.face?.let { it.name to it.credit } ?: return null)
    if (name.isEmpty()) return null
    return if (credit.isEmpty()) name else "$name\u3000$credit"
}

internal fun yourProofView(c: Copy, s: FacesState): YourProofView {
    val listed = s.list != null
    return YourProofView(
        title = c.say("faces.title"),
        credit = credit(s),
        pick = if (listed) c.say("faces.pick") else null,
        all = if (listed) c.say("faces.all") else null,
        row = s.list?.row ?: emptyList(),
        marked = s.picked ?: s.face?.code,
        unavailable = if (s.listFailed) c.say("faces.unavailable") else null,
        notChanged = if (s.notChanged) c.say("app_faces.not_changed") else null,
        next = c.say("common.next"),
    )
}

/**
 * The page of faces at [now] (the phone's clock, as the permit's time is counted). With a permit, 用這一張; without one,
 * 用自然人憑證確認後換上 and the line that says what it takes, or, the card at the day's limit or card proofs [paused], the
 * sentence that says so, and the button cannot be pressed. Either chooses only a face other than the card's.
 */
internal fun facesPageView(c: Copy, s: FacesState, now: Long, paused: Boolean): FacesPageView {
    val permitted = s.permitted(now)
    val limit = s.limit
    val above = when {
        permitted -> null
        paused -> c.say("before.paused")
        limit != null -> c.say("app_faces.daily_limit", "count" to limit)
        else -> c.say("app_faces.confirm_first")
    }
    return FacesPageView(
        title = c.say("faces.page_title"),
        credit = credit(s),
        categories = s.list?.categories ?: emptyList(),
        marked = s.picked ?: s.face?.code,
        unavailable = if (s.listFailed) c.say("faces.unavailable") else null,
        notChanged = if (s.notChanged) c.say("app_faces.not_changed") else null,
        above = above,
        button = if (permitted) c.say("faces.use") else c.say("app_faces.use_after_check"),
        enabled = s.picked != null && (permitted || (!paused && limit == null)),
        needsCardProof = !permitted,
    )
}
