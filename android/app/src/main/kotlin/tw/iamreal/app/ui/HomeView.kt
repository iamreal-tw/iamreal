package tw.iamreal.app.ui

import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.home.KeptProof
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** What a button or a row of the home screen does. */
internal enum class HomeAction { SHARE, FACES, UPDATE, HANG, REMIND }

/** A button or a row of the home screen: what it says, what it does, and, for a row, what is written on its right. */
internal data class HomeRow(val action: HomeAction, val label: String, val value: String? = null)

/**
 * The home screen of a phone that keeps an island proof (design/copy/app.md, "主畫面", "有島民證明時"): the line of the
 * last card proof, amber ([stale]) over three months; the main button; the rows under it; what sharing posts; what a
 * screen reader is told of the card, and the card's page it opens.
 */
internal class HomeView(
    val checked: String,
    val stale: Boolean,
    val main: HomeRow,
    val rows: List<HomeRow>,
    val shared: String,
    val cardTold: String,
    val page: String,
)

/**
 * The days the island proof page counts as recent (proof-page.md, section 1: over 90 days, the amber line): the same on
 * the home screen, counted on the phone from the date kept.
 */
internal const val RECENT_DAYS = 90

/**
 * The home screen of [kept] on [today] (Taiwan's date), with the reminder's next day [reminder]: off when not
 * [reminderOn], and nothing written when it is on with no day to come (it came, and waits for the next card proof). [site] is
 * the site the build talks to: the card's page is on it. While card proofs are [paused], 更新島民證明 is not there: the
 * sentence that says so is in its place (card-proof.md, step 1). `app` is design/copy/app.json, `card` card-proof.json.
 */
internal fun homeView(
    app: Copy,
    card: Copy,
    kept: KeptProof,
    today: LocalDate,
    reminder: LocalDate?,
    site: String,
    reminderOn: Boolean = reminder != null,
    paused: Boolean = false,
): HomeView {
    val days = ChronoUnit.DAYS.between(kept.lastCardProof, today).coerceAtLeast(0)
    val stale = days > RECENT_DAYS
    val checked = when {
        stale -> app.say("home.stale", "days" to days)
        days == 0L -> app.say("home.checked_today")
        else -> app.say("home.checked", "days" to days)
    }
    val share = HomeRow(HomeAction.SHARE, app.say("home.share"))
    val update = HomeRow(HomeAction.UPDATE, app.say("home.update"))
    val faces = HomeRow(HomeAction.FACES, app.say("home.faces"))
    val rest = listOf(
        HomeRow(HomeAction.HANG, app.say("home.hang")),
        HomeRow(HomeAction.REMIND, app.say("home.remind"), if (reminderOn) reminder?.toString() else app.say("home.remind_off")),
    )
    val threads = Platforms.THREADS
    val account = Platforms.handle(threads.platform, kept.account)
    val page = "$site/p/${kept.shortId}"
    return HomeView(
        checked = checked,
        stale = stale,
        // Over three months, updating is what the cardholder should do: it is the main button, and sharing one of the rows.
        main = if (stale && !paused) update else share,
        // 換一張卡面 is the first of the rows, after sharing when sharing is one of them (design/copy/app.md, "有島民證明時").
        rows = (if (paused) listOf(faces) else if (stale) listOf(share, faces) else listOf(faces, update)) + rest,
        // As step 8 shares it: the link with the version of its link preview, so a platform that keeps previews by address shows the card as it is now.
        shared = Messages.sharedWith(Messages.shareText(card, threads.name, account, kept.ordinal), page, kept.cardImageVersion),
        cardTold = app.say("home.card_told", "account" to account),
        page = page,
    )
}
