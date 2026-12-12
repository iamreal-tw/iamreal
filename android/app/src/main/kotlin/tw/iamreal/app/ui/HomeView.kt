package tw.iamreal.app.ui

import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.PurchaseState
import tw.iamreal.app.faces.PurchaseStatus
import tw.iamreal.app.home.KeptProof
import tw.iamreal.app.home.ProofDisplay
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** What a button or a row of the home screen does. */
internal enum class HomeAction { SHARE, FACES, UPDATE, HANG, REMIND }

/** A button or a row of the home screen: what it says, what it does, and, for a row, what is written on its right. */
internal data class HomeRow(val action: HomeAction, val label: String, val value: String? = null)

/** A bought face remains within reach even when it is absent from the server's featured row. */
internal fun homeFaceRow(list: FaceList?, purchases: PurchaseState) = if (list == null) emptyList() else
    (list.row + list.faces.filter { purchases.status(it.productId) == PurchaseStatus.OWNED }).distinctBy { it.code }

/**
 * The reminder as the home screen has it ([ReminderModel.home]): whether it is [on], the [day] of the next one (null when
 * it came, and waits for the next card proof), whether to [ask] for it, and the sentence of a certificate that [expires] before it.
 */
internal data class HomeReminder(val on: Boolean, val day: LocalDate?, val ask: Boolean, val expires: String?)

/** What the card proof just done did, as the home screen says it once ([homeView]): not kept on the phone. */
internal enum class Finished { GOT, UPDATED, SWITCHED }

/** [did] on the day [on] of the phone, in Taiwan: said that day only, also in an app that stays open for longer. */
internal data class JustFinished(val did: Finished, val on: LocalDate, val others: List<String> = emptyList())

/** In the place of the reminder's row, once: whether to turn it on, and the two answers. */
internal data class HomeAsk(val question: String, val yes: String, val no: String)

/**
 * The home screen of a phone that keeps an island proof (design/copy/app.md, "主畫面", "有島民證明時"): the line of the
 * last card proof, amber ([stale]) over three months; the main button; the rows under it, and the question in the place of
 * the reminder's ([ask]), and under either that the certificate [expires] before the reminder; what sharing posts; what a screen reader is told of the card, and the card's page it opens.
 */
internal class HomeView(
    val checked: String,
    val stale: Boolean,
    val main: HomeRow,
    val rows: List<HomeRow>,
    val ask: HomeAsk?,
    val expires: String?,
    val shared: String,
    val cardTold: String,
    val page: String,
    /** Above the card and above the main button, right after a card proof (#1003): that it is done, and to share it. */
    val finishedTitle: String?,
    val finishedShare: String?,
    /** Under the day, in small words: the other cards that declare the account (done.other_cards). */
    val others: List<String> = emptyList(),
)

/**
 * The days the island proof page counts as recent (proof-page.md, section 1: over 90 days, the amber line): the same on
 * the home screen, counted on the phone from the date kept.
 */
internal const val RECENT_DAYS = 90

/** The last card proof was more than [RECENT_DAYS] before [today]. */
internal fun isStale(lastCardProof: LocalDate, today: LocalDate): Boolean = ChronoUnit.DAYS.between(lastCardProof, today) > RECENT_DAYS

/**
 * The home screen of [kept] on [today] (Taiwan's date), with the [reminder]: its row says the next day, that it is off, or
 * nothing when it is on with no day to come; or it is asked about. [site] is the site the build talks to: the card's page is on it. While card proofs are [paused], 更新島民證明 is not there: the
 * sentence that says so is in its place (card-proof.md, step 1). `app` is design/copy/app.json, `card` card-proof.json.
 */
internal fun homeView(
    app: Copy,
    card: Copy,
    kept: KeptProof,
    today: LocalDate,
    reminder: HomeReminder,
    site: String,
    paused: Boolean = false,
    finished: JustFinished? = null,
    display: ProofDisplay? = null,
): HomeView {
    val just = finished?.takeIf { it.on == today && !kept.redacted }
    val did = just?.did
    val days = ChronoUnit.DAYS.between(kept.lastCardProof, today).coerceAtLeast(0)
    val stale = isStale(kept.lastCardProof, today)
    val checked = when {
        stale -> app.say("home.stale", "days" to days)
        days == 0L -> app.say("home.checked_today")
        else -> app.say("home.checked", "days" to days)
    }
    val share = HomeRow(HomeAction.SHARE, app.say("home.share"))
    val update = HomeRow(HomeAction.UPDATE, app.say("home.update"))
    val faces = HomeRow(HomeAction.FACES, app.say("home.faces"))
    val rest = listOfNotNull(
        if (display == null) HomeRow(HomeAction.HANG, app.say("home.hang")) else null,
        if (reminder.ask) null else remindRow(app, reminder),
    )
    val main = when {
        display != null && paused -> faces
        display != null || (stale && !paused) -> update
        else -> share
    }
    val actions = when {
        display != null -> listOf(faces).filter { it != main }
        paused -> listOf(faces)
        stale -> listOf(share, faces)
        else -> listOf(faces, update)
    }
    val threads = Platforms.THREADS
    val account = Platforms.handle(threads.platform, kept.account)
    val page = "$site/p/${kept.shortId}"
    return HomeView(
        checked = checked,
        stale = stale,
        // Over three months, updating is what the cardholder should do: it is the main button, and sharing one of the rows.
        main = main,
        // 換一張卡面 is the first of the rows, after sharing when sharing is one of them (design/copy/app.md, "有島民證明時").
        rows = actions + rest,
        ask = if (reminder.ask) HomeAsk(app.say("home.remind_ask"), yes = app.say("reminder.turn_on"), no = app.say("home.remind_no")) else null,
        expires = reminder.expires,
        // The link with the version of its link preview, so a platform that keeps previews by address shows the card as it is now.
        shared = Messages.sharedWith(Messages.shareText(card, threads.name, account, kept.ordinal), page, kept.cardImageVersion),
        cardTold = if (kept.redacted) card.say("display_stop.redacted") else Messages.cardTold(card, threads.name, account, kept.ordinal, kept.lastCardProof.toString()),
        page = page,
        finishedTitle = when (did) {
            null -> null
            Finished.GOT -> app.say("home.finished_got")
            Finished.UPDATED -> app.say("home.finished_updated")
            Finished.SWITCHED -> app.say("home.finished_switched", "account" to account)
        },
        finishedShare = did?.takeIf { display == null }?.let { app.say("home.finished_share") },
        others = just?.others ?: emptyList(),
    )
}

private fun remindRow(app: Copy, reminder: HomeReminder) =
    HomeRow(HomeAction.REMIND, app.say("home.remind"), if (reminder.on) reminder.day?.toString() else app.say("home.remind_off"))

/**
 * The reminder's row under the introduction (design/copy/app.md, "還沒有島民證明時"): only while it is on, after every account was
 * withdrawn or the phone forgot the island proof, so that it can still be changed and turned off.
 */
internal fun remindRowWithoutProof(app: Copy, reminder: HomeReminder): HomeRow? = if (reminder.on) remindRow(app, reminder) else null
