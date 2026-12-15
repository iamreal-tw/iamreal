package tw.iamreal.app.ui

import android.graphics.BitmapFactory
import android.os.SystemClock
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import tw.iamreal.app.Environment
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.home.ProofDisplay
import tw.iamreal.app.flow.MinApp
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.ui.demo.HangDemo
import tw.iamreal.app.ui.demo.HangDemoWords
import tw.iamreal.app.ui.demo.SenseDemo


/**
 * What a screen asks of the phone: an address opened outside the app (false when no app on the phone opens it), a text put on the clipboard,
 * a text handed to the system's share sheet.
 */
internal class Outside(
    val open: (String) -> Boolean,
    val openDesigner: (String) -> Unit,
    val copy: (String) -> Unit,
    val share: (String) -> Unit,
    val nfcSettings: () -> Unit,
)

/**
 * The home screen (design/copy/app.md, "主畫面"; ui/Home.kt), and the steps after it
 * (design/copy/card-proof.md), one screen each, laid out after design/screens/card-proof-app-*, and the panel of a tap
 * over them. Every sentence is the copy's; which one is [Messages]'s and [Model]'s to say. No screen links to a page of
 * the site but step 6, whose links are the card's own page and the platform's, and the home screen's card, which
 * is the card's page; the home screen's two links of how to get a card are for someone without one yet, who gets no
 * further, step 4's link to the card's page for a card that cannot go on today, and step 5's to the privacy statement,
 * above its buttons (docs/design/principles.md, 1; design/copy/card-proof.md, "5. 確認"). A
 * face's credit with a link, on 你的島民證明 and the page of faces, is that link, as on the card's page (proof-page.md, 署名).
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun CardProofScreens(m: Model, r: ReminderModel, outside: Outside) {
    // The phone does not lock by itself while a step works: the PIN, and an update on its way, would be gone.
    val view = LocalView.current
    DisposableEffect(m.working) {
        view.keepScreenOn = m.working
        onDispose { view.keepScreenOn = false }
    }
    // What stands in the place of the home screen's card, over everything, while it comes down.
    val landing = rememberCardLanding(m)
    val ownerDisplay = rememberOwnerDisplay(m)
    // The tags below are the names a test finds the fields by.
    Box(Modifier.fillMaxSize().background(Colours.bg).safeDrawingPadding().imePadding().semantics { testTagsAsResourceId = true }.onPlaced { landing.within = it }) {
        val home = m.step == Step.HOME && m.gate == null && !m.hangFromHome && !m.facesPage
        Column(Modifier.fillMaxSize().graphicsLayer { translationY = landing.frame.shake.dp.toPx() }) {
            // The settings from the home screen only (design/copy/app.md, "設定"): not while a card proof is under way.
            val settings = m.step == Step.HOME && !m.hangFromHome && !m.facesPage
            Header(r.app.say("test_site.mark"), m.copy.say("common.service_name"), if (settings) r.app.say("settings.open") else null) { r.openSettings() }
            // The page of faces, over the home screen, and 選一張卡面: its card stays at its top, so it scrolls by itself.
            val facesPage = m.step == Step.FACES || (m.facesPage && m.step == Step.HOME && m.gate == null)
            // What stands above the home screen.
            val top = @Composable {
                // Why the card proof came back to the home screen: at the very top (design/copy/card-proof.md, "1. 開始之前", app).
                m.notice?.let { Problem(it) }
                // A card proof withdrew everything, and came back here (design/copy/app.md, "主畫面").
                if (m.withdrawn.isNotEmpty()) Withdrawn(m.withdrawn)
                // The minimum version's sentence is above everything, the reminder's too (design/screens/app-update-soon-phone.png).
                (m.minApp as? MinApp.Until)?.let { UpdateSoon(m, it.from, outside) }
                // Opened from the reminder's notification (design/screens/app-reminder-4-from-notification-phone.png).
                FromReminder(r)
            }
            // The home screen (design/copy/app.md, "主畫面"): it scrolls by itself.
            // From its top when the reminder's notification opens the app: what it says stands there, above where it was scrolled to; so when a start was stopped.
            if (home) key(m.kept == null, r.openings, m.startsStopped) {
                Home(m, r, outside, landing) {
                    if (m.showInterruptedProof) InterruptedProofNotice(r.app, m::dismissInterruptedProof)
                    top()
                }
            }
            if (facesPage) FacesPage(m, outside, if (m.step == Step.HOME) top else ({}))
            // Each step starts at its top, and so does the whole step 6 shown from step 4 or from the home screen.
            if (!home && !facesPage) key(m.step, m.hangFromLimit, m.hangFromHome) {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Type.gutter).padding(top = 28.dp, bottom = 48.dp).testTag("step-${m.step.name.lowercase()}"),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    // What stands in the place of the home screen has no step bar and nothing above it (design/screens/app-update-required-phone.png, app-no-nfc-phone.png).
                    val gate = if (m.step == Step.HOME) m.gate else null
                    // Out of the count: the whole of step 6 from step 4's daily limit, or from the home screen.
                    m.underWay?.let { UnderWayBox(m, it) }
                    m.place?.takeUnless { m.hangFromLimit }?.let {
                        StepBar(m.copy, it)
                        Spacer(Modifier.height(6.dp))
                    }
                    when (m.step) {
                        Step.HOME -> when (gate) {
                            Gate.NO_NFC -> NoNfc(m, outside)
                            Gate.TOO_OLD -> TooOld(m, (m.minApp as MinApp.TooOld).from, outside)
                            null -> HangFromHome(m, outside)
                        }
                        Step.EARLY_ACCESS -> EarlyAccess(m)
                        Step.NEW_CARD -> NewCard(m)
                        Step.CARD -> FirstCard(m, outside)
                        Step.READ -> Read(m, outside)
                        Step.REDACTED -> {
                            val c = m.copy
                            Title(c.say("display_stop.redacted"))
                            Body(c.say(if (m.switchesLeftAfterRedaction > 0) "accounts.redacted_current" else "accounts.redacted_exhausted"))
                            Body(c.say("accounts.redacted_original"))
                            if (m.switchesLeftAfterRedaction > 0) Button(c.say("accounts.switch"), Modifier.fillMaxWidth(), primary = true) { m.start(Purpose.Switch) }
                            Button(c.say("confirm.button_withdraw_all"), Modifier.fillMaxWidth()) { m.start(Purpose.Withdraw) }
                            Cancel(c.say("common.cancel")) { m.cancel() }
                        }
                        Step.ANOTHER_CARD -> AnotherCard(m)
                        Step.PIN -> Pin(m, outside, ownerDisplay)
                        Step.ACCOUNTS -> if (m.hangFromLimit) HangFromLimit(m, outside) else Accounts(m, outside)
                        Step.CONFIRM -> Confirm(m, outside, ownerDisplay)
                        Step.PROGRESS -> Progress(m)
                        Step.RECORDED -> RecordedOtherwise(m)
                        Step.FACES -> {}
                        Step.HANG -> Hang(m, outside)
                        Step.WITHDRAWN -> WithdrawnOtherwise(m)
                    }
                }
            }
        }
        if (home) m.kept?.let { LandingCard(m.copy, it.account, m.keptPicture, landing) }
        m.panel?.let { TapPanel(m, it) }
    }
}

/** Above the home screen: every account was withdrawn, and the link on the profile can be taken down; the frame of the reminder's note. */
@Composable
private fun InterruptedProofNotice(copy: Copy, close: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Colours.stop, RoundedCornerShape(6.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Subhead(copy.say("interrupted_proof.title"), Modifier.semantics { heading() })
        Body(copy.say("interrupted_proof.body"))
        Button(copy.say("interrupted_proof.close"), Modifier.fillMaxWidth(), onClick = close)
    }
}

@Composable
private fun Withdrawn(lines: List<String>) = Column(
    Modifier.fillMaxWidth().background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).padding(16.dp).testTag("home-withdrawn"),
    verticalArrangement = Arrangement.spacedBy(6.dp),
) {
    for ((n, line) in lines.withIndex()) Body(line, strong = n == 0)
}

/** Above the steps of a card proof for another face (#902), small: the face's thumbnail, and its name. */
@Composable
private fun UnderWayBox(m: Model, face: Purpose.Face) = Row(
    Modifier.fillMaxWidth().background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).padding(horizontal = 16.dp, vertical = 10.dp).testTag("under-way"),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    val path = face.thumbnail
    LaunchedEffect(path) { path?.let { m.thumbnail(it) } }
    val png = m.thumbnails[path]
    val bitmap = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    if (bitmap != null) {
        val shape = RoundedCornerShape(6.dp)
        Image(bitmap, null, Modifier.width(56.dp).aspectRatio(360f / 227).clip(shape).border(1.dp, Colours.line, shape), contentScale = ContentScale.Crop)
    }
    Body(m.copy.say("app_faces.under_way_title", "face" to face.name), strong = true)
}

/**
 * before.find_office: a search for household registration offices, handed to the phone's map app (`geo:0,0?q=`,
 * https://developer.android.com/guide/components/intents-common#Maps); on a phone without one, the same search on a map's site, as the
 * web's step 1 opens it (https://developers.google.com/maps/documentation/urls/get-started). The words searched for are
 * design/copy/card-proof.md's ("1. 開始之前"), percent-encoded. The app asks for no location: what is near is the map's to tell.
 */
private const val FIND_OFFICE_QUERY = "%E6%88%B6%E6%94%BF%E4%BA%8B%E5%8B%99%E6%89%80"
internal const val FIND_OFFICE_MAP = "geo:0,0?q=$FIND_OFFICE_QUERY"
internal const val FIND_OFFICE_SITE = "https://www.google.com/maps/search/?api=1&query=$FIND_OFFICE_QUERY"

/** before.how_to_get_moica: the certificate authority's page on applying (design/copy/card-proof.md, "1. 開始之前"). */
internal const val MOICA = "https://moica.nat.gov.tw/rac.html"

/** The store the app is updated from, as the copy's `{store}` (design/copy/card-proof.md: on Android, Google Play). */
private const val STORE = "Google Play"

/** The room above a screen that stands in the place of the home screen, where the step bar is not (design/screens/app-update-required-phone.png). */
private val GATE_TOP = 56.dp

/** Above the home screen while this version still does card proofs and will not from [from] on (design/copy/card-proof.md, "1. 開始之前", app). */
@Composable
private fun UpdateSoon(m: Model, from: String, outside: Outside) {
    val c = m.copy
    Column(
        Modifier.fillMaxWidth().background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).padding(16.dp).testTag("update-soon"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        BasicText(c.say("app_before.update_soon", "min_app_from" to from, "store" to STORE), style = TextStyle(color = Colours.ink, fontSize = 15.sp, lineHeight = 1.75.em))
        // The app's own page on Google Play (Environment.kt); the development build has none, and no button.
        Environment.STORE_PAGE?.let { page -> Button(c.say("app_before.update", "store" to STORE), Modifier.fillMaxWidth(), height = 44.dp) { outside.open(page) } }
    }
}

/** In place of the home screen from the date the minimum version starts on: nothing of a card proof can be reached. */
@Composable
private fun TooOld(m: Model, from: String, outside: Outside) {
    val c = m.copy
    Spacer(Modifier.height(GATE_TOP))
    Title(c.say("app_before.too_old_title"))
    Body(c.say("app_before.too_old", "min_app_from" to from))
    Body(c.say("app_before.nothing_sent"))
    Environment.STORE_PAGE?.let { page -> Actions { Button(c.say("app_before.update", "store" to STORE), Modifier.fillMaxWidth(), primary = true) { outside.open(page) } } }
    Small(c.say("app_before.or_reader", "domain" to m.domain))
}

/**
 * In place of the home screen on a phone without NFC: nothing of a card proof can be reached. The site's name is a link to it: the app
 * cannot go on, so this screen links out (card-proof.md, step 1, "app").
 */
@Composable
private fun NoNfc(m: Model, outside: Outside) {
    val c = m.copy
    Spacer(Modifier.height(GATE_TOP))
    Title(c.say("app_before.no_nfc_title"))
    Body(c.say("app_before.no_nfc"))
    LinkInSentence(c.say("app_before.no_nfc_reader", "domain" to m.domain), m.domain, "open-site") { outside.open(m.site) }
}

/**
 * Two of the home screen's questions, which were step 1's (design/copy/card-proof.md, "1. 開始之前"): why the card has to be
 * the physical one, and how to get one. Its two links are the one way out of the screen: someone without a card yet gets no
 * further, and has to know where to get one.
 */
@Composable
internal fun BeforeQuestions(m: Model, outside: Outside) {
    val c = m.copy
    Question(c.say("before.why_physical")) {
        Answer(c.say("before.why_physical_card"))
        Answer(c.say("before.why_physical_mobile"))
    }
    Question(c.say("before.how_to_get")) {
        Answer(c.say("before.how_to_get_counter"))
        // Nothing of a card proof goes with either: there is none yet.
        Button(c.say("before.find_office"), Modifier.fillMaxWidth().testTag("find-office"), height = 46.dp) {
            if (!outside.open(FIND_OFFICE_MAP)) outside.open(FIND_OFFICE_SITE)
        }
        Link(c.say("before.how_to_get_moica"), Modifier.padding(top = 4.dp, bottom = 8.dp), size = 15.sp) { outside.open(MOICA) }
    }
}

/** 換了新的自然人憑證, from the settings: what a new card means. */
@Composable
private fun NewCard(m: Model) {
    val c = m.copy
    val platform = "platform" to Platforms.THREADS.name
    Title(c.say("app_new_card.title"))
    Body(c.say("app_new_card.intro"))
    for (key in listOf("same_account", "link", "old_stays", "renewed")) Point(c.say("app_new_card.$key", platform))
    Actions { Button(c.say("app_new_card.button"), Modifier.fillMaxWidth().testTag("new-card"), primary = true, enabled = !m.starting) { m.start(Purpose.NewCard) } }
    Cancel(c.say("common.cancel"), enabled = !m.starting) { m.cancel() }
}

/** The early-access code (#1759): asked for before anything else of a card proof while the server takes none without one. */
@Composable
private fun EarlyAccess(m: Model) {
    val c = m.copy
    val open = !m.starting
    Title(c.say("early_access.title"))
    Body(c.say("early_access.lead"))
    // A refused code: said above its field (design/copy/card-proof/early-access.md).
    if (m.earlyAccessRefused) Problem(c.say("early_access.refused"), Modifier.testTag("early-access-refused"))
    Subhead(c.say("early_access.label"))
    CodeField(m.earlyAccessTyped, c.say("early_access.label"), enabled = open, tag = "early-access-code", modifier = Modifier.fillMaxWidth()) { m.earlyAccessTyped = it }
    Actions {
        Button(c.say("early_access.next"), Modifier.fillMaxWidth().testTag("early-access-next"), primary = true, enabled = open && m.earlyAccessTyped.isNotBlank()) { m.startWithEarlyAccess() }
    }
    Cancel(c.say("common.cancel"), enabled = open) { m.cancel() }
}

/** An update was signed by a card that never had an island proof. Nothing was sent, and nothing is until the confirmation. */
@Composable
private fun AnotherCard(m: Model) {
    val c = m.copy
    val open = !m.pinBusy
    Title(c.say("app_new_card.another_title"))
    Body(c.say("app_new_card.another_none") + "\n" + c.say("app_new_card.another_nothing"))
    for (key in listOf("another_new", "another_wrong")) Point(c.say("app_new_card.$key"))
    SideBySide(Modifier.fillMaxWidth().padding(top = 20.dp), firstOnRight = true) {
        Button(c.say("app_new_card.another_button"), Modifier.fillMaxWidth().testTag("another-get"), primary = true, enabled = open) { m.getWithThisCard() }
        Button(c.say("app_new_card.another_change"), Modifier.fillMaxWidth(), enabled = open) { m.pinFromStart() }
    }
    Cancel(c.say("common.cancel"), enabled = open) { m.cancel() }
}

/** Until the card came, at either tap: where it goes, above the panel. No button of its own: the panel has them. */
@Composable
private fun WaitsForCard(m: Model) {
    val c = m.copy
    Title(c.say("app_sign.wait_title"))
    m.senseDemo?.let { SenseDemo(it, c.say("app_demo.sense_android")) }
}

/** 感應卡片, the first screen of a first island proof: the card is read and checked, without a PIN. */
@Composable
private fun FirstCard(m: Model, outside: Outside) {
    val c = m.copy
    val wide = Modifier.fillMaxWidth()
    val begun = m.cardItems.any { it != ItemState.NONE }
    if (m.cardBusy && !m.cardCame) return WaitsForCard(m)
    Title(c.say("app_read.title"))
    if (!begun) {
        // First the button, then the card: from the top down, as they are numbered.
        Numbered(1, c.say("app_sign.card_step_1"))
        if (m.nfcOff) {
            Problem(c.say("app_stops.nfc_off"))
            Button(c.say("app_read.nfc_settings"), wide, primary = true) { outside.nfcSettings() }
        } else {
            Button(c.say("app_sign.card_start"), wide.testTag("card-start"), primary = true) { m.readFirst() }
        }
        Numbered(2, c.say("app_sign.card_step_2_android"))
        m.senseDemo?.let { demo -> DemoFrame(demo, c, "sense-demo-button") { SenseDemo(demo, c.say("app_demo.sense_android"), it) } }
        return Cancel(c.say("common.cancel")) { m.cancel() }
    }
    if (m.cardBusy && m.cardItems.first() == ItemState.DONE) Body(c.say("app_read.lift"), strong = true)
    TaskList(c, listOf(c.say("read.certificate"), c.say("read.check"), c.say("read.crl")), m.cardItems, m.cardMessage, "card-list")
    m.cardStop?.let { StopNotes(m, it) }
    if (m.cardBusy) return
    val name = m.cardName
    if (name == null) {
        // Turned off in the shade of the notifications since: no card can be read until it is on.
        val off = c.say("app_stops.nfc_off")
        if (m.nfcOff && m.cardMessage != off) Problem(off)
        Actions {
            if (m.nfcOff) Button(c.say("app_read.nfc_settings"), wide, primary = true) { outside.nfcSettings() }
            else Button(c.say("app_read.tap_again"), wide, primary = true) { m.readFirst() }
        }
    } else {
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Subhead(c.say("pin.card_read"))
            if (name.isNotEmpty()) Stress(name, Modifier.testTag("card-name"))
            val change = c.say("app_sign.change_card")
            LinkInSentence(c.say("app_sign.card_not_this", "change_card" to change), change, "card-change") { m.otherCard() }
        }
        Actions { Button(c.say("common.next"), wide, primary = true) { m.toAccount() } }
    }
    Cancel(c.say("common.cancel")) { m.cancel() }
}

/** 用自然人憑證簽署 once its button was pressed: the tap, and what follows it. It goes on by itself. */
@Composable
private fun Read(m: Model, outside: Outside) {
    val c = m.copy
    if (m.readBusy && !m.cardCame) return WaitsForCard(m)
    // The last item before the proof names the platform while the app knows one.
    val state = Platforms.known.singleOrNull()?.let { c.say("app_read.state_single", "platform" to it.name) } ?: c.say("app_read.state")
    val labels = when (m.tapList) {
        TapList.SIGNS -> listOf(c.say("app_sign.item_sign"), state)
        TapList.ALL -> listOf(c.say("read.certificate"), c.say("read.check"), c.say("read.crl"), state)
        TapList.PUBLISHES -> listOf(
            c.say("read.certificate"), c.say("read.check"), c.say("read.crl"), state,
            c.say("progress.prove"), c.say("progress.submit"),
        )
    }
    val list = @Composable {
        val announcement = m.submissionAnnouncement.takeIf { m.tapList == TapList.PUBLISHES }
        TaskList(c, labels, m.readItems, m.readMessage, "read-list", submissionAnnouncement = announcement)
        if (m.tapList == TapList.PUBLISHES) m.proofTime?.let { ProofElapsed(c, it) }
    }
    if (m.tapRuns) {
        Title(c.say(if (m.readSigned) "app_sign.title" else "app_sign.busy_title"))
        if (m.readSigned) Body(c.say("app_read.lift"), strong = true)
        // An update is given up when the app is left before it was sent.
        if (m.readSigned && m.tapList == TapList.PUBLISHES) {
            val time = m.proofTime
            if (time == null || time.startedAt != null) {
                val proving = m.readItems[m.tapList.known] == ItemState.NOW
                Body(c.say(if (proving) "app_progress.expect" else "app_progress.keep_open"))
            }
        }
        return list()
    }
    Title(c.say("app_sign.title"))
    // Too many people before the card was asked for, or no connection for 重新輸入 PIN 碼: nothing of the list was begun.
    if (m.readItems.any { it != ItemState.NONE }) list() else m.readMessage?.let { Problem(it) }
    m.readStop?.let { StopNotes(m, it) }
    val over = m.readButton == ReadButton.PIN_AGAIN || m.readButton == ReadButton.HOME
    if (m.readButton == ReadButton.NFC) Button(c.say("app_read.nfc_settings"), Modifier.fillMaxWidth()) { outside.nfcSettings() }
    Actions {
        val wide = Modifier.fillMaxWidth()
        when (m.readButton) {
            ReadButton.TAP -> Button(c.say("progress.retry"), wide, primary = true) { m.tapCard() }
            ReadButton.TAP_AGAIN, ReadButton.NFC -> Button(c.say("app_read.tap_again"), wide, primary = true) { m.tapCard() }
            ReadButton.RETRY -> Button(c.say("progress.retry"), wide, primary = true, enabled = !m.pinBusy) { m.retryCardState() }
            // An expired card is not the one to type the PIN of again.
            ReadButton.PIN_AGAIN -> Button(c.say(if (m.readExpired) "app_sign.change_card" else "app_read.pin_again"), wide, primary = true, enabled = !m.pinBusy) { m.pinFromStart() }
            ReadButton.HOME -> Button(c.say("accounts.restart"), wide, primary = true) { m.cancel() }
        }
        if (!over) Button(c.say("common.back"), wide, enabled = !m.pinBusy) { m.backFromRead() }
    }
    // Of an expired card too: the settings, which its sentence may name, are on the home screen.
    if (!over || m.readExpired) Cancel(c.say("common.cancel"), enabled = !m.pinBusy) { m.cancel() }
}

/**
 * 用自然人憑證簽署: what is signed, and the PIN; or, once the card's state is known ([Model.thirdTap]), the PIN for another list. Its
 * button is the tap.
 */
@Composable
private fun Pin(m: Model, outside: Outside, ownerDisplay: OwnerDisplayLookup) {
    val c = m.copy
    val busy = m.pinBusy
    val displayPending = ownerDisplay.pending(m.displayAccount)
    val view = m.messages.signView(m.signs)
    Title(c.say("app_sign.title"))
    view.intro?.let { Body(it) }
    view.framed?.let { Frame(it) }
    BeforeDisplayNotice(m, ownerDisplay)
    if (view.notes.isNotEmpty()) Notes(view.notes)
    Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Subhead(c.say("app_sign.pin_label"))
        PinInput(m.pin, open = { m.step == Step.PIN && !m.pinBusy && m.pinEnded == null && !m.pinKept && !m.nfcOff }, tag = "pin", modifier = Modifier.fillMaxWidth())
    }
    if (m.nfcOff) {
        Problem(c.say("app_pin.nfc_off"))
    } else m.pinNote?.let { note ->
        val announcement = if (m.pin.rejectedEdit) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier
        Problem(note, announcement)
    }
    m.pinStop?.let { StopNotes(m, it) }
    Small(c.say("app_sign.stays"))
    view.agree?.let { Agree(m, it, outside) }
    // 上一步 where a screen came before this one; otherwise only 取消.
    val back = m.thirdTap || m.typedFirst
    Actions {
        val wide = Modifier.fillMaxWidth()
        when {
            m.pinEnded == PinEnd.HOME -> Button(c.say("accounts.restart"), wide, primary = true) { m.cancel() }
            m.pinEnded == PinEnd.PIN_AGAIN -> Button(c.say("app_read.pin_again"), wide, primary = true, enabled = !busy) { m.pinFromStart() }
            else -> {
                when {
                    m.nfcOff -> Button(c.say("app_read.nfc_settings"), wide, primary = true) { outside.nfcSettings() }
                    m.pinKept -> Button(c.say("app_read.tap_again"), wide, primary = true, enabled = !busy && !displayPending) { m.confirmCard() }
                    else -> Button(view.button, wide.testTag("sign"), primary = true, enabled = !busy && !displayPending) { if (m.thirdTap) m.confirmCard() else m.sign() }
                }
                // Another tap stopped, with the PIN kept since the first: only 取消 is the way out (design/copy/card-proof.md, "5. 確認", app).
                if (back && !(m.pinKept && m.pinFromFirstTap)) Button(c.say("common.back"), wide, enabled = !busy) { m.backFromPin() }
            }
        }
    }
    if (m.pinEnded == null) Cancel(c.say("common.cancel"), enabled = !busy) { m.cancel() }
}

/** The line above the buttons. The links open this build's site, and the card proof stays here. */
@Composable
private fun Agree(m: Model, sentence: String, outside: Outside) {
    val privacy = m.copy.say("confirm.privacy_statement")
    val (beforePrivacy, afterPrivacy) = sentence.split("{privacy_statement}", limit = 2)
    if ("{terms_of_use}" !in beforePrivacy) {
        LinkInSentence(beforePrivacy + privacy + afterPrivacy, privacy, "privacy", small = true) { outside.open("${m.site}/privacy") }
        return
    }
    val (beforeTerms, between) = beforePrivacy.split("{terms_of_use}", limit = 2)
    val style = TextLinkStyles(style = SpanStyle(
        color = Colours.you,
        fontWeight = Type.weightHeading,
        textDecoration = TextDecoration.Underline,
    ))
    val words = buildAnnotatedString {
        append(beforeTerms)
        withLink(LinkAnnotation.Clickable("terms", style) { outside.open("${m.site}/terms") }) {
            append(m.copy.say("confirm.terms_of_use"))
        }
        append(between)
        withLink(LinkAnnotation.Clickable("privacy", style) { outside.open("${m.site}/privacy") }) {
            append(privacy)
        }
        append(afterPrivacy)
    }
    BasicText(
        words,
        Modifier.defaultMinSize(minHeight = Type.minTarget).padding(vertical = 8.dp).testTag("agreement"),
        style = TextStyle(color = Colours.mute, fontSize = Type.sizeSmall, lineHeight = Type.leadingSmall),
    )
}

/** Step 4 (design/copy/card-proof.md, "4. 你的帳號"): the screen for what the card declares, and for what was pressed on it. Whichever, step 5 is next. */
@Composable
private fun Accounts(m: Model, outside: Outside) {
    if (m.accountsMode == AccountsMode.BEFORE) return BeforeAccounts(m, m.beforeAccounts, outside)
    val status = m.status ?: return
    when (m.accountsMode) {
        AccountsMode.BEFORE -> {}
        AccountsMode.SWITCH -> SwitchAccount(m, m.messages.switchView(status, hideCurrent = m.retryingRedactedAccount), outside)
        AccountsMode.WITHDRAW -> m.messages.withdrawView(status)?.let { WithdrawAccount(m, it) }
        AccountsMode.EDIT -> FillAccounts(m, m.messages.editListView(status), outside)
        AccountsMode.OPEN -> when (val view = m.messages.accountsView(status)) {
            is Messages.FillView -> FillAccounts(m, view, outside)
            is Messages.DeclaredView -> DeclaredAccounts(m, view, outside)
        }
    }
}

/** The title of the accounts as the card has them; first under it, that they are another card's than the one of the island proof kept (#1017, 3). */
@Composable
private fun AccountsTitle(m: Model, title: String) {
    Title(title)
    if (m.signedByAnotherCard) Body(m.copy.say("app_new_card.another_accounts"), Modifier.testTag("another-accounts"))
}

/** app_accounts.tap_again under a button that goes on with a list the card has not signed: the card is held to the phone once more. */
@Composable
private fun TapsAgain(m: Model, taps: Boolean) {
    if (taps) Small(m.copy.say("app_accounts.tap_again"), colour = Colours.text)
}

/** The account typed before the PIN: of a first island proof, after its card was read; or another account, the first screen. 下一步 is the PIN. */
@Composable
private fun BeforeAccounts(m: Model, view: Messages.BeforeView, outside: Outside) {
    val c = m.copy
    Title(view.title)
    view.lead?.let { Body(it) }
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        view.heading?.let { Stress(it, Modifier.padding(bottom = 10.dp)) }
        Rule()
        AccountRow(m, view.row, outside)
        Rule()
    }
    for (note in view.notes) Small(note, colour = Colours.text)
    Actions {
        Button(c.say("common.next"), Modifier.fillMaxWidth(), primary = true) { m.toConfirm() }
        if (m.first) Button(c.say("common.back"), Modifier.fillMaxWidth()) { m.backFromBefore() }
    }
    Cancel(c.say("common.cancel")) { m.cancel() }
}

/**
 * 3 records of the card today (the PIN already dropped, [Model]): the sentence, a link to the card's page, 重新放上連結 where the
 * card declares an account the app can hang, and 回到開頭.
 */
@Composable
private fun DailyLimit(m: Model, sentence: String, outside: Outside) {
    val c = m.copy
    val shortId = m.status?.shortId ?: return
    val openProof = c.say("done.open_proof")
    val wide = Modifier.fillMaxWidth()
    Problem(sentence)
    // Nothing more to do in this card proof today: to the card's page, and how to hang its link, out of the flow
    // (design/copy/card-proof.md, "今天已經到了一天的上限").
    LinkInSentence(c.say("hang.look", "open_proof" to openProof), openProof, "open-proof") { outside.open(m.proofUrl(shortId)) }
    Actions {
        Button(c.say("accounts.restart"), wide) { m.cancel() }
        if (m.status?.let { m.messages.canHangFromLimit(it) } == true) Button(c.say("hang.rehang"), wide) { m.showHangFromLimit() }
    }
}

/**
 * The whole of step 6 for the accounts the card declares now, from step 4's 今天已經到了一天的上限 by 重新放上連結: no new record,
 * so no date and no step; 上一步 back to step 4, 回到開頭 to the home screen (design/copy/card-proof.md, "今天已經到了一天的上限").
 */
@Composable
private fun HangFromLimit(m: Model, outside: Outside) {
    val c = m.copy
    val status = m.status ?: return
    val view = m.messages.hangFromLimit(status, m.single)
    val wide = Modifier.fillMaxWidth()
    HangWhole(m, outside, view.title, view.why, view.profiles, view.demoLines, view.account, emptyList(), status.shortId)
    Actions {
        Button(c.say("accounts.restart"), wide) { m.cancel() }
        Button(c.say("common.back"), wide) { m.backFromHangFromLimit() }
    }
}

/**
 * Step 6 for the island proof the phone keeps, from the home screen's "放到 Threads 個人檔案上" (design/copy/app.md,
 * "主畫面"): no new record, so no date and no step; 完成 goes back to the home screen.
 */
@Composable
private fun HangFromHome(m: Model, outside: Outside) {
    val c = m.copy
    val kept = m.kept ?: return
    if (m.keptDisplay == null) {
        val view = m.messages.hangFromHome(kept.account, Platforms.known.singleOrNull()?.name)
        HangWhole(m, outside, view.title, view.why, view.profiles, view.demoLines, view.account, emptyList(), kept.shortId)
    } else KeptDisplayNotice(m, outside)
    HangDone(c) { m.backFromHangFromHome() }
}

/** The end of step 6: 完成, whether or not the link is on the profile, which nothing checks (ADR-0003). [waits]: pressed, for the home screen's card. */
@Composable
private fun HangDone(c: Copy, waits: Boolean = false, onClick: () -> Unit) {
    Actions { Button(c.say(if (waits) "common.working" else "common.done"), Modifier.fillMaxWidth().testTag("hang-done"), enabled = !waits, onClick = onClick) }
}

/** The card declares accounts: what it declares and when it last did, "更新島民證明", and the other things to do. */
@Composable
private fun DeclaredAccounts(m: Model, view: Messages.DeclaredView, outside: Outside) {
    val c = m.copy
    AccountsTitle(m, view.title)
    DeclaredNow(view.declaredNow, view.current, view.last)
    view.dailyLimit?.let { return DailyLimit(m, it, outside) }
    // Why the list cannot be signed as it is: there is no row here to write it under.
    for (message in m.rowMessages.values + listOfNotNull(m.listMessage)) Problem(message)
    // The main button: the list as it is, nothing to type.
    Actions { Button(view.refresh, Modifier.fillMaxWidth(), primary = true) { m.refresh() } }
    Small(view.refreshNote, colour = Colours.text)
    TapsAgain(m, m.refreshTapsAgain)
    Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
        view.switchAccount?.let { TextButton(it, action = true) { m.switchAccount() } }
        view.withdraw?.let {
            TextButton(it, action = true) { m.withdraw() }
            TapsAgain(m, m.withdrawTapsAgain)
        }
        view.editList?.let { TextButton(it, action = true) { m.editList() } }
    }
    Rule(Modifier.padding(top = 8.dp))
    TextButton(c.say("common.cancel")) { m.cancel() }
}

/** What the card declares now, and when it last did. */
@Composable
private fun DeclaredNow(declaredNow: String, current: List<Messages.Declared>, last: String?) = Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Body(declaredNow)
    for (a in current) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (a.name != null) BasicText(a.name, Modifier.width(120.dp).alignByBaseline(), style = TextStyle(color = Colours.mute, fontSize = 15.sp, lineHeight = 1.6.em))
            BasicText(a.account, Modifier.weight(1f).alignByBaseline().testTag("current-${a.platform}"), style = TextStyle(color = Colours.ink, fontSize = Type.sizeH3, lineHeight = Type.leadingH3, fontWeight = Type.weightAccount))
        }
    }
    last?.let { Small(it) }
}

/** Opened with 停用 @alice 的島民證明 of the settings: what the card declares, and that one thing to do. */
@Composable
private fun WithdrawAccount(m: Model, view: Messages.WithdrawView) {
    AccountsTitle(m, view.title)
    DeclaredNow(view.declaredNow, view.current, view.last)
    for (message in m.rowMessages.values + listOfNotNull(m.listMessage)) Problem(message)
    Actions { Button(view.withdraw, Modifier.fillMaxWidth().testTag("accounts-withdraw"), primary = true) { m.withdraw() } }
    TapsAgain(m, m.withdrawTapsAgain)
    Rule(Modifier.padding(top = 22.dp))
    TextButton(m.copy.say("common.cancel")) { m.cancel() }
}

/** A row of step 4: its platform, the field and "預覽", or the account as it is; what is said of it under it. */
@Composable
private fun AccountRow(m: Model, row: Messages.AccountRow, outside: Outside) = Column(Modifier.fillMaxWidth().padding(vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Subhead(row.name)
    if (!row.editable) {
        // Kept as it is, or a day with 3 records: shown, not changed.
        Body(if (row.current.isEmpty()) "" else row.prefix + row.current, Modifier.testTag("account-${row.platform}"))
    } else {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            AccountField(m.fields[row.platform] ?: "", row.prefix, enabled = true, tag = "account-${row.platform}", modifier = Modifier.weight(1f)) {
                m.type(row.platform, it)
            }
            Button(m.copy.say("app_accounts.preview"), height = 52.dp) { m.previewUrl(row.platform)?.let(outside.open) }
        }
    }
    for (line in row.lines) Small(line)
    m.rowMessages[row.platform]?.let { Problem(it) }
}

/** Rows to fill: the card declares nothing (a row filled is a new declaration), or after "修改帳號清單" each row changed on its own. */
@Composable
private fun FillAccounts(m: Model, view: Messages.FillView, outside: Outside) {
    val c = m.copy
    AccountsTitle(m, view.title)
    for (line in view.lead) Body(line)
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Rule()
        for (row in view.rows) {
            AccountRow(m, row, outside)
            Rule()
        }
    }
    view.dailyLimit?.let { return DailyLimit(m, it, outside) }
    for (note in view.notes) Small(note, colour = Colours.text)
    m.listMessage?.let { Problem(it) }
    Actions {
        Button(c.say("common.next"), Modifier.fillMaxWidth(), primary = true) { m.toConfirm() }
        // Opened with 修改帳號清單: 上一步 back to what the card declares, beside 下一步 (card-proof.md, step 4).
        if (view.editList) Button(c.say("common.back"), Modifier.fillMaxWidth()) { m.backToDeclared() }
    }
    TapsAgain(m, m.nextTapsAgain)
    Cancel(c.say("common.cancel")) { m.cancel() }
}

/** After "改成別的帳號" (one platform): the account now, a field for another, what changing it does and what it costs. */
@Composable
private fun SwitchAccount(m: Model, view: Messages.SwitchView, outside: Outside) {
    val c = m.copy
    AccountsTitle(m, view.title)
    view.intro?.let { Body(it) }
    if (view.row != null) {
        Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
            view.heading?.let { Stress(it, Modifier.padding(bottom = 10.dp)) }
            Rule()
            AccountRow(m, view.row, outside)
            Rule()
        }
    }
    Small(view.cost, colour = Colours.text)
    view.previewNote?.let { Small(it, colour = Colours.text) }
    m.listMessage?.let { Problem(it) }
    // 上一步 back to what the card declares, beside 下一步 (none when no switch is left); 取消 ends the card proof (card-proof.md, step 4).
    Actions {
        if (view.row != null) Button(c.say("common.next"), Modifier.fillMaxWidth(), primary = true) { m.toConfirm() }
        Button(view.back, Modifier.fillMaxWidth()) { m.backToDeclared() }
    }
    TapsAgain(m, m.nextTapsAgain)
    Cancel(c.say("common.cancel")) { m.cancel() }
}

/** A list of label and value, between lines, under a line in ink: what is about to be recorded, or what was. */
@Composable
private fun Summary(content: @Composable ColumnScope.() -> Unit) = Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
    Rule(colour = Colours.ink, thickness = 1.5.dp)
    content()
}

/** A row of a [Summary]: the label, and the value with a line under it for each thing said of it. */
@Composable
private fun SummaryRow(label: String, value: @Composable () -> Unit, under: List<String> = emptyList(), tag: String? = null) {
    Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        BasicText(label, Modifier.width(80.dp).alignByBaseline(), style = TextStyle(color = Colours.mute, fontSize = 15.sp, lineHeight = 1.6.em))
        Column(Modifier.weight(1f).alignByBaseline().then(if (tag != null) Modifier.testTag(tag) else Modifier), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            value()
            for (line in under) BasicText(line, style = TextStyle(color = Colours.text, fontSize = 15.sp, lineHeight = 1.6.em))
        }
    }
    Rule()
}

@Composable
private fun SummaryValue(text: String, strong: Boolean = false) =
    BasicText(text, style = TextStyle(color = Colours.ink, fontSize = 18.sp, lineHeight = 1.5.em, fontWeight = if (strong) Type.weightHeading else Type.weightBody))

/** "7K2Q9FM4XD 開頭": the short ID in the system's monospace, in one sentence of the copy. */
@Composable
private fun ShortId(sentence: String, shortId: String, size: androidx.compose.ui.unit.TextUnit = 18.sp, colour: Color = Colours.ink) {
    val at = sentence.indexOf(shortId)
    val text = buildAnnotatedString {
        if (at < 0) {
            append(sentence)
        } else {
            append(sentence.substring(0, at))
            withStyle(SpanStyle(fontFamily = Type.mono, letterSpacing = 0.06.em)) { append(shortId) }
            append(sentence.substring(at + shortId.length))
        }
    }
    BasicText(text, style = TextStyle(color = colour, fontSize = size, lineHeight = 1.5.em))
}

private fun rowName(platform: String, known: Boolean): String = (if (known) Platforms.of(platform)?.name else null) ?: platform

private fun rowAccount(platform: String, known: Boolean, username: String): String = if (known && username.isNotEmpty()) Platforms.handle(platform, username) else username

@Composable
private fun Confirm(m: Model, outside: Outside, ownerDisplay: OwnerDisplayLookup) {
    val c = m.copy
    val q = m.consequence ?: return
    val status = m.status ?: return
    val view = m.messages.confirmView(q, status)
    Title(view.title)
    Body(view.intro)
    val framed = view.framed
    if (framed != null) {
        Frame(framed)
    } else {
        Summary {
            for (row in q.rows) {
                SummaryRow(rowName(row.platform, row.known), { SummaryValue(rowAccount(row.platform, row.known, row.username), strong = true) }, listOf(m.messages.rowSentences(row)), "confirm-${row.platform}")
            }
            SummaryRow(c.say("confirm.date"), { SummaryValue(q.today) })
            SummaryRow(c.say("confirm.short_id_label"), { ShortId(c.say("confirm.short_id", "short_id" to status.shortId), status.shortId) })
        }
    }
    view.withdrawStays?.let { Body(it) }
    // Several platforms: as plain to see as the list, apart from the points. With one, the sentence printed says what is made public.
    view.listedTogether?.let { Stress(it, Modifier.padding(top = 12.dp)) }
    Notes(view.notes)
    BeforeDisplayNotice(m, ownerDisplay)
    Agree(m, view.agree, outside)
    Actions {
        Button(view.button, Modifier.fillMaxWidth().testTag("declare"), primary = true, enabled = !ownerDisplay.pending(m.displayAccount)) { m.declare() }
        Button(c.say("common.back"), Modifier.fillMaxWidth()) { m.backToAccounts() }
    }
    Cancel(c.say("common.cancel")) { m.cancel() }
}

@Composable
private fun Progress(m: Model) {
    val c = m.copy
    val time = m.proofTime
    Title(c.say("progress.title"))
    if (time?.startedAt != null) {
        Body(c.say(if (m.progressItems.first() == ItemState.NOW) "app_progress.expect" else "app_progress.keep_open"))
    }
    // The card signed before the confirmation: the proof and the submission, nothing of the card.
    TaskList(
        c,
        listOf(c.say("progress.prove"), c.say("progress.submit")),
        m.progressItems, m.progressMessage, "progress-list", submissionAnnouncement = m.submissionAnnouncement,
    )
    time?.let { ProofElapsed(c, it) }
    m.progressStop?.let { StopNotes(m, it) }
    when (m.progressButton) {
        ProgressButton.CHANGE_ACCOUNT -> Button(m.copy.say("accounts.switch"), Modifier.fillMaxWidth(), primary = true) { m.start(Purpose.Switch) }
        ProgressButton.NONE -> {}
        // The same record is sent again without the card.
        ProgressButton.RETRY -> {
            Actions { Button(c.say("progress.retry"), Modifier.fillMaxWidth(), primary = true) { m.retryDeclare() } }
            Cancel(c.say("common.cancel")) { m.cancel() }
        }
        ProgressButton.RESTART -> Actions { Button(c.say("accounts.restart"), Modifier.fillMaxWidth(), primary = true) { m.cancel() } }
    }
}

@Composable
private fun ProofElapsed(c: Copy, time: ProofProgressTime) {
    var seconds by remember(time) { mutableStateOf(time.elapsedAt(SystemClock.elapsedRealtime()) / 1000) }
    if (time.startedAt != null) LaunchedEffect(time) {
        while (true) {
            val elapsed = time.elapsedAt(SystemClock.elapsedRealtime())
            seconds = elapsed / 1000
            delay(1000 - elapsed % 1000)
        }
    }
    Small(c.say("progress.elapsed", "seconds" to seconds), Modifier.testTag("proof-elapsed"))
}

/**
 * Under the sentence of a step that stopped (design/copy/card-proof.md, "後端回錯誤時", app): the server's request ID, if
 * it gave one, and for an error, stops.report, which opens the feedback form with that ID in its text. Above the buttons.
 */
@Composable
private fun StopNotes(m: Model, stop: PastStop) {
    stop.requestId?.let { Small(m.copy.say("stops.request_id", "request_id" to it)) }
    if (stop.report) Link(m.copy.say("stops.report"), Modifier.testTag("report"), size = 15.sp) { m.report(stop.requestId) }
}

/**
 * A sentence of the body with `link` in it as a link, in red and underlined; the rest is the text's (design/DESIGN.md, links):
 * "打開你的島民證明看看。", the site's name on a phone without NFC; `small`, as small print: the lines of the
 * privacy statement, on the feedback form and on step 5.
 */
@Composable
internal fun LinkInSentence(sentence: String, link: String, tag: String, small: Boolean = false, onOpen: () -> Unit) {
    val at = sentence.indexOf(link)
    val words = buildAnnotatedString {
        if (at < 0) {
            append(sentence)
        } else {
            append(sentence.substring(0, at))
            withStyle(SpanStyle(color = Colours.you, fontWeight = Type.weightHeading, textDecoration = TextDecoration.Underline)) { append(link) }
            append(sentence.substring(at + link.length))
        }
    }
    BasicText(
        words,
        Modifier.clickable(role = Role.Button, onClick = onOpen).defaultMinSize(minHeight = Type.minTarget).padding(vertical = 8.dp).testTag(tag),
        style = TextStyle(color = if (small) Colours.mute else Colours.ink, fontSize = if (small) Type.sizeSmall else Type.sizeBody, lineHeight = Type.leadingSmall),
    )
}

/** The card's link as the screen writes it, without a scheme: what goes on the profile. */
@Composable
private fun ProofLink(link: String) =
    BasicText(link, Modifier.fillMaxWidth().background(Colours.soft).padding(horizontal = 12.dp, vertical = 8.dp).testTag("proof-link"), style = TextStyle(color = Colours.ink, fontSize = 15.sp, fontFamily = Type.mono))

/** What the proof log recorded, as the server says it: shown only where that is not what step 5 said. */
@Composable
internal fun Recorded(c: Copy, d: CardProof.Done, view: Messages.DoneView) {
    if (!view.showRecord) return
    Stress(c.say("done.recorded"), Modifier.padding(top = 20.dp))
    Body(d.date)
    view.record?.let { Body(it) }
    Summary {
        for (row in view.rows) {
            SummaryRow(
                rowName(row.platform, row.known),
                { row.username?.let { SummaryValue(rowAccount(row.platform, row.known, it), strong = true) } },
                listOfNotNull(row.kind, row.expected, row.switchUsed),
                "recorded-${row.platform}",
            )
        }
    }
    if (view.record != null) Body(c.say("done.short_id", "short_id" to d.shortId))
}

/**
 * Step 6: put the link on the profile (design/copy/card-proof.md, "6. 掛上去", app). Only where an account is new or changed ([Ending]). No way back to step 5: it has submitted. Nothing checks that the
 * link is on the profile (ADR-0003): 完成 ends the card proof, and 複製連結 is what to press first. Where what was recorded is
 * not what the confirmation said, [RecordedOtherwise] has said so.
 */
@Composable
private fun Hang(m: Model, outside: Outside) {
    val c = m.copy
    val d = m.done ?: return
    if (m.keptDisplay == ProofDisplay.PENDING ||
        (m.kept?.shortId == d.shortId && m.kept?.ordinal == d.answer.ordinal && m.keptDisplay != null)
    ) {
        KeptDisplayNotice(m, outside)
        HangDone(c, waits = m.finishing) { m.finishHanging() }
        return
    }
    val view = m.messages.done(d, m.single)
    val account = d.accounts.firstOrNull { (platform, _) -> Platforms.of(platform) != null }?.let { Platforms.handle(it.first, it.second) }
    HangWhole(m, outside, view.hangTitle, view.why, view.profiles, view.demoLines, account, view.notes, d.shortId, replaces = m.newCard)
    HangDone(c, waits = m.finishing) { m.finishHanging() }
}

/**
 * Step 6 without its last buttons (design/copy/card-proof.md, "6. 掛上去", app): the link; 複製連結 and 打開 Threads side by side,
 * as the demonstration's first frame draws them; the demonstration, and the line under it that follows it; then the rare cases.
 * Step 6's, and 重新放上連結's of step 4 on a day with 3 records. `account`: the account the demonstration draws.
 */
@Composable
private fun HangWhole(
    m: Model,
    outside: Outside,
    title: String,
    why: String,
    profiles: List<Messages.OpensProfile>,
    demoLines: List<String>,
    account: String?,
    notes: List<String>,
    shortId: String,
    /** The profile may have the link of the old card's island proof. */
    replaces: Boolean = false,
) {
    val c = m.copy
    val url = m.proofUrl(shortId)
    val link = "${m.domain}/p/$shortId"
    val wide = Modifier.fillMaxWidth()
    var copied by remember { mutableStateOf(false) }
    Title(title)
    Body(why)
    if (replaces) Body(c.say("app_new_card.replace_link"))
    ProofLink(link)
    SideBySide(wide.padding(top = 4.dp, bottom = 12.dp)) {
        Button(if (copied) c.say("done.copied") else c.say("hang.copy"), wide.testTag("hang-copy"), primary = true) {
            m.copiedLink()
            outside.copy(url)
            copied = true
        }
        for (pr in profiles) Button(pr.label, wide.testTag("hang-open"), told = pr.told) { outside.open(pr.address) }
    }
    // The demonstration, with the account and the link of this card proof; under it the line of the part it is at, hidden from a
    // screen reader (it keeps changing): the demonstration reads as the whole sentence (card-proof.md, "示範").
    val demo = m.hangDemo
    val profile = profiles.firstOrNull()
    if (demo != null && profile != null) {
        val words = HangDemoWords(title, account ?: "", link, url, profile.label)
        DemoFrame(demo, c, "hang-demo-button", start = c.say("app_demo.start")) { HangDemo(demo, c, words, c.say("app_demo.hang"), it) }
        // Not started yet: the first part; stopped or played out, the last frame and its line.
        val line = demoLines.getOrNull(demo.step) ?: demoLines.first()
        BasicText(
            line,
            wide.clearAndSetSemantics {}.testTag("hang-demo-line"),
            style = TextStyle(color = Colours.ink, fontSize = 17.sp, lineHeight = 1.6.em, fontWeight = Type.weightHeading),
        )
    }
    for (note in notes) Small(note)
}

/**
 * Everything withdrawn, and the server recorded otherwise than step 5 said (design/copy/card-proof.md, the rare cases): nothing
 * else is left to say it, so one screen more, out of the count, then the home screen.
 */
@Composable
private fun WithdrawnOtherwise(m: Model) {
    val c = m.copy
    val d = m.done ?: return
    val view = m.messages.done(d, m.single)
    view.mismatch?.let { Problem(it, Modifier.testTag("done-mismatch")) }
    Title(c.say("done.withdraw_all"))
    Recorded(c, d, view)
    Actions { Button(c.say("common.next"), Modifier.fillMaxWidth(), primary = true) { m.finish() } }
}

/** What the server recorded is not what the confirmation said, or cannot be read: so, before the way goes on. */
@Composable
private fun RecordedOtherwise(m: Model) {
    val c = m.copy
    val d = m.done ?: return
    val view = m.messages.done(d, m.single)
    view.mismatch?.let { Problem(it, Modifier.testTag("done-mismatch")) }
    view.kindsUnreadable?.let { Body(it) }
    Recorded(c, d, view)
    // The home screen waits for the card it puts down, as after 完成.
    Actions { Button(c.say(if (m.finishing) "common.working" else "common.next"), Modifier.fillMaxWidth(), primary = true, enabled = !m.finishing) { m.afterRecorded() } }
}

/** The panel of a tap, from the bottom of the screen (design/copy/card-proof.md, "app：感應的面板"). */
@Composable
private fun TapPanel(m: Model, tap: CardProof.Tap) {
    val c = m.copy
    // What is under the panel takes no press while it is up, and is seen as it is: where the card goes, then the list.
    Box(Modifier.fillMaxSize().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}, contentAlignment = Alignment.BottomCenter) {
        Column(
            Modifier.fillMaxWidth().shadow(12.dp, RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)).background(Colours.bg).padding(horizontal = Type.gutter, vertical = 24.dp).testTag("tap-panel"),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            val cancel = @Composable { Actions { Button(c.say("common.cancel"), Modifier.fillMaxWidth()) { m.cancelTap() } } }
            when (tap) {
                CardProof.Tap.WAITING -> {
                    Body(c.say("app_panel.android_wait"), strong = true)
                    cancel()
                }
                CardProof.Tap.READING -> {
                    Stress(c.say("app_panel.android_busy_title"))
                    Body(c.say("app_panel.reading"))
                    cancel()
                }
                CardProof.Tap.READ -> Stress(c.say("app_sign.panel_read"))
                CardProof.Tap.SIGNING -> {
                    Stress(c.say("app_sign.panel_signing"))
                    cancel()
                }
                CardProof.Tap.SIGNED -> Stress(c.say("app_sign.panel_signed"))
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
