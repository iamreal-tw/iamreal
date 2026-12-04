package tw.iamreal.app.ui

import android.graphics.BitmapFactory
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.min
import kotlin.math.roundToInt
import tw.iamreal.app.R
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.home.KeptProof

/**
 * The home screen (design/copy/app.md, "主畫面"): what the app shows after the splash, before a card
 * proof, and where a card proof comes back to. Without an island proof kept, the introduction; with one, its card and
 * what can be done with it. [top] is what stands above it: why the card proof came back, the minimum
 * version, the reminder's notification.
 */
@Composable
internal fun Home(m: Model, r: ReminderModel, outside: Outside, top: @Composable () -> Unit) {
    val kept = m.kept
    if (kept == null) Intro(m, r, outside, top) else Kept(m, r, outside, kept, top)
}

/** Today in Taiwan: the days since the last card proof are counted as the island proof page counts them (proof-page.md, section 3). */
internal fun taiwanToday(): LocalDate = LocalDate.now(ZoneId.of("Asia/Taipei"))

// Without an island proof ----------------------------------------------------------------

/** The room above the home screen's first line and under its last. */
private val HOME_TOP = 20.dp
private val HOME_BOTTOM = 48.dp

/** The gap between the parts of the home screen. */
private val HOME_GAP = 14.dp

/**
 * The introduction (design/copy/app.md, "還沒有島民證明時"), in the order of the site's home page on a phone: the headline,
 * 取得我的島民證明 and what is needed, which are on the first screen, then the picture, its top showing under them, the two
 * questions, and at the end 常見問題 and 隱私權說明, which open in the browser.
 */
@Composable
private fun Intro(m: Model, r: ReminderModel, outside: Outside, top: @Composable () -> Unit) {
    val a = r.app
    val c = m.copy
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Type.gutter).padding(top = HOME_TOP, bottom = HOME_BOTTOM).testTag("home"),
        verticalArrangement = Arrangement.spacedBy(HOME_GAP),
    ) {
        top()
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Title(a.say("home.title_1") + "\n" + a.say("home.title_2"), Modifier.testTag("home-title"))
            Body(a.say("home.lede"))
            // The maintainer stopped taking card proofs: said here, before a card is read, in place of the button (card-proof.md, step 1).
            if (m.paused) {
                Problem(c.say("before.paused"), Modifier.padding(top = 8.dp))
            } else {
                // Too many people now: above the button, which stays to be pressed again (card-proof.md, step 1, 人太多的時候).
                if (m.startTurnedAway) Problem(c.say("before.busy"), Modifier.padding(top = 8.dp))
                Button(a.say("home.get"), Modifier.fillMaxWidth().padding(top = 8.dp).testTag("home-get"), primary = true, enabled = !m.starting) { m.start(Purpose.Get) }
            }
            Centred(a.say("home.need"), Colours.text)
        }
        // Turned, the card is a little wider than the profile: it stays clear of the screen's edges.
        Box(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 10.dp, bottom = 22.dp), contentAlignment = Alignment.TopCenter) {
            HomePicture(a, m.domain)
        }
        Questions { BeforeQuestions(m, outside) }
        remindRowWithoutProof(a, r.home)?.let { row ->
            Column(Modifier.fillMaxWidth()) {
                Rule()
                HomeRowLine(row) { r.openSchedule() }
            }
        }
        Column(Modifier.fillMaxWidth().padding(top = 6.dp)) {
            Centred(a.say("home.not_official"), Colours.mute)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally)) {
                SitePage(a.say("settings.faq"), "home-faq") { outside.open("${m.site}/faq") }
                SitePage(a.say("settings.privacy"), "home-privacy") { outside.open("${m.site}/privacy") }
            }
        }
    }
}

/** A small line in the middle of the screen. */
@Composable
private fun Centred(text: String, colour: Color) = BasicText(
    text,
    Modifier.fillMaxWidth(),
    style = TextStyle(color = colour, fontSize = Type.sizeSmall, lineHeight = Type.leadingSmall, textAlign = TextAlign.Center),
)

/** A link to a page of the site, at the end of the introduction. */
@Composable
private fun SitePage(text: String, tag: String, onClick: () -> Unit) = Box(
    Modifier.clickable(role = Role.Button, onClick = onClick).defaultMinSize(minHeight = Type.minTarget).testTag(tag),
    contentAlignment = Alignment.Center,
) {
    BasicText(text, style = TextStyle(color = Colours.text, fontSize = Type.sizeSmall, textDecoration = TextDecoration.Underline))
}

/** The width the home screen's picture is drawn at: no wider on a wide screen, made smaller as a whole on a narrow one. */
private val PICTURE_WIDTH = 350.dp

/** The card of the link preview, within its 1200 by 630 image: where its corners are (proof-page.md, section 7). */
private val CARD_IN_IMAGE = Rect(158f, 36f, 1042f, 594f)

/**
 * The home screen's picture (design/copy/app.md, "還沒有島民證明時"), as on the site's home page: a Threads profile drawn as
 * an example, the link under its bio framed in ink, and an island proof card as wide, laid over the profile's lower edge
 * and turned 3 degrees. The card is the example the server draws (raw/home_card.png). A screen reader is told one
 * sentence for all of it.
 */
@Composable
private fun HomePicture(a: Copy, domain: String) {
    // From raw/, where the build puts it byte for byte (README.md, "內建的檔案"), not from drawable/.
    val resources = LocalContext.current.resources
    val card = remember(resources) { resources.openRawResource(R.raw.home_card).use { BitmapFactory.decodeStream(it) }.asImageBitmap() }
    Scaled(PICTURE_WIDTH, Modifier.clearAndSetSemantics { contentDescription = a.say("home.picture_told"); testTag = "home-picture" }) {
        Column {
            PictureText(a.say("home.picture_title"), 13.dp, Colours.mute, Modifier.padding(bottom = 6.dp))
            Column(Modifier.fillMaxWidth().border(1.dp, Colours.line, RoundedCornerShape(Type.radiusPanel)).padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 48.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Bar(112.dp)
                        PictureText(a.say("home.picture_account"), 15.dp, Colours.ink)
                    }
                    Avatar()
                }
                Spacer(Modifier.height(12.dp))
                Bar(272.dp)
                Spacer(Modifier.height(8.dp))
                Bar(174.dp)
                PictureText(
                    a.say("home.picture_link", "domain" to domain),
                    13.dp,
                    Colours.ink,
                    Modifier.padding(top = 12.dp).width(272.dp).border(2.dp, Colours.ink, RoundedCornerShape(4.dp)).padding(horizontal = 10.dp, vertical = 7.dp),
                    Type.weightHeading,
                )
            }
            ExampleCard(card)
        }
    }
}

/** The card, [PICTURE_WIDTH] wide, cut out of its image at its edges, over the profile's lower 30 dp. */
@Composable
private fun ExampleCard(card: ImageBitmap) {
    val shape = RoundedCornerShape(PICTURE_WIDTH * 0.042f)
    Canvas(
        Modifier.layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            val over = 30.dp.roundToPx()
            layout(placeable.width, placeable.height - over) { placeable.place(0, -over) }
        }.fillMaxWidth().aspectRatio(CARD_IN_IMAGE.width / CARD_IN_IMAGE.height).rotate(-3f).shadow(14.dp, shape).background(Colours.bg, shape),
    ) {
        drawImage(
            card,
            srcOffset = IntOffset(CARD_IN_IMAGE.left.roundToInt(), CARD_IN_IMAGE.top.roundToInt()),
            srcSize = IntSize(CARD_IN_IMAGE.width.roundToInt(), CARD_IN_IMAGE.height.roundToInt()),
            dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
            filterQuality = FilterQuality.High,
        )
    }
}

/** Words of the picture: part of a drawing, they keep their size whatever the system's font size is. */
@Composable
private fun PictureText(text: String, size: Dp, colour: Color, modifier: Modifier = Modifier, weight: FontWeight = FontWeight.Normal) =
    BasicText(text, modifier, style = TextStyle(color = colour, fontSize = with(LocalDensity.current) { size.toSp() }, fontWeight = weight), maxLines = 1)

/** The example profile's picture: nobody's. */
@Composable
private fun Avatar() = Canvas(Modifier.size(56.dp).clip(CircleShape).background(Colours.line)) {
    val w = size.width
    drawCircle(Colours.dot, 0.145f * w, Offset(0.5f * w, 0.39f * w))
    drawOval(Colours.dot, Offset(0.14f * w, 0.66f * w), Size(0.72f * w, 0.5f * w))
}

/** A grey bar of the example profile: a line of text not written out. */
@Composable
private fun Bar(width: Dp) = Box(Modifier.width(width).height(10.dp).background(Colours.line, RoundedCornerShape(5.dp)))

/**
 * [content] drawn [width] wide, and made smaller as a whole, never larger, to fit what it is given: its words keep
 * their places on its lines whatever the size.
 */
@Composable
private fun Scaled(width: Dp, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Layout(content, modifier) { measurables, constraints ->
        val w = width.roundToPx()
        val placeable = measurables.single().measure(Constraints.fixedWidth(w))
        val scale = min(1f, min(constraints.maxWidth.toFloat() / w, if (constraints.hasBoundedHeight) constraints.maxHeight.toFloat() / placeable.height else 1f))
        layout((w * scale).roundToInt(), (placeable.height * scale).roundToInt()) {
            placeable.placeWithLayer(0, 0) {
                scaleX = scale
                scaleY = scale
                transformOrigin = TransformOrigin(0f, 0f)
            }
        }
    }
}

// With an island proof -------------------------------------------------------------------

/**
 * The island proof the phone keeps (design/copy/app.md, "有島民證明時"): its card, which opens its page; the line of the
 * last card proof; the main button; the rows. Pulled down, it asks the server for what the card page says now.
 */
@Composable
private fun Kept(m: Model, r: ReminderModel, outside: Outside, kept: KeptProof, top: @Composable () -> Unit) {
    val a = r.app
    val view = homeView(a, m.copy, kept, taiwanToday(), r.home, m.site, paused = m.paused, finished = m.finished)
    // Right after a card proof a screen reader begins at the headline, as the card is put down: not every time the screen comes up.
    val headline = remember { FocusRequester() }
    val comesUp = remember { m.cardLands }
    LaunchedEffect(Unit) { if (comesUp && view.finishedTitle != null) headline.requestFocus() }
    val landing = rememberCardLanding(m.cardLands) { m.cardLanded() }
    val act = { action: HomeAction ->
        when (action) {
            HomeAction.SHARE -> {
                outside.open(Platforms.THREADS.newPostUrl(view.shared))
            }
            HomeAction.UPDATE -> m.start(Purpose.Update)
            HomeAction.HANG -> m.showHangFromHome()
            HomeAction.REMIND -> r.openSchedule()
            HomeAction.FACES -> m.openFacesFromHome()
        }
    }
    PullDown(m.refreshing, a.say("home.refresh"), { m.refreshKept() }) { scroll ->
        Column(
            Modifier.fillMaxSize().then(scroll).padding(horizontal = Type.gutter).padding(top = HOME_TOP, bottom = HOME_BOTTOM).testTag("home-kept"),
            verticalArrangement = Arrangement.spacedBy(HOME_GAP),
        ) {
            top()
            view.finishedTitle?.let { Title(it, Modifier.focusRequester(headline).focusable().semantics { heading() }.testTag("home-finished")) }
            KeptCard(m.copy, kept.account, m.keptImage, view.cardTold, "home-card", landing) { outside.open(view.page) }
            BasicText(
                view.checked,
                Modifier.testTag("home-checked"),
                style = if (view.stale) {
                    TextStyle(color = Colours.stale, fontSize = Type.sizeBody, lineHeight = Type.leadingH3, fontWeight = Type.weightHeading)
                } else {
                    TextStyle(color = Colours.ink, fontSize = Type.sizeH3, lineHeight = Type.leadingH3, fontWeight = Type.weightHeading, fontFamily = Type.display)
                },
            )
            // As above the introduction's button (card-proof.md, step 1): card proofs stopped, or too many people now; 更新島民證明 stays to be pressed again.
            if (m.paused) Problem(m.copy.say("before.paused"), Modifier.padding(top = 6.dp))
            if (m.startTurnedAway) Problem(m.copy.say("before.busy"), Modifier.padding(top = 6.dp))
            view.finishedShare?.let { Body(it, Modifier.padding(top = 6.dp).testTag("home-finished-share")) }
            if (view.main.action == HomeAction.SHARE) {
                // Threads' composer, the text filled in; beside it the system's share sheet with the same text.
                Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(view.main.label, Modifier.weight(1f).testTag("home-main"), primary = true, enabled = !m.starting) { act(view.main.action) }
                    ShareSymbol(m.copy.say("app_done.share_other")) { outside.share(view.shared) }
                }
            } else {
                Button(view.main.label, Modifier.fillMaxWidth().padding(top = 6.dp).testTag("home-main"), primary = true, enabled = !m.starting) { act(view.main.action) }
            }
            Column(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                Rule()
                for (row in view.rows) HomeRowLine(row) { act(row.action) }
                if (view.ask != null) {
                    AskReminder(view.ask, view.expires, r::answerAsk)
                } else {
                    view.expires?.let { Small(it, Modifier.padding(top = 10.dp).testTag("home-expires"), colour = Colours.text) }
                }
            }
        }
    }
}

/**
 * In the place of the reminder's row, until it is answered (design/copy/app.md, "有島民證明時"; design/screens/app-home-ask-phone.png):
 * whether to turn the reminder on. Neither button is the screen's main one.
 */
@Composable
private fun AskReminder(ask: HomeAsk, expires: String?, answer: (open: Boolean) -> Unit) = Column(
    Modifier.fillMaxWidth().padding(top = 14.dp).background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).padding(16.dp).testTag("home-ask"),
    verticalArrangement = Arrangement.spacedBy(12.dp),
) {
    Subhead(ask.question)
    expires?.let { Small(it, Modifier.testTag("home-expires"), colour = Colours.text) }
    SideBySide(Modifier.fillMaxWidth(), firstOnRight = true) {
        Button(ask.yes, Modifier.fillMaxWidth().testTag("home-ask-yes"), height = 44.dp) { answer(true) }
        Button(ask.no, Modifier.fillMaxWidth().testTag("home-ask-no"), height = 44.dp) { answer(false) }
    }
}

/** A row under the main button: what it does on the left; on the right what it has to say, and an arrow. */
@Composable
private fun HomeRowLine(row: HomeRow, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).defaultMinSize(minHeight = 54.dp).padding(vertical = 8.dp).testTag("home-${row.action.name.lowercase()}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        BasicText(row.label, Modifier.weight(1f), style = TextStyle(color = Colours.ink, fontSize = Type.sizeBody, lineHeight = 1.5.em))
        row.value?.let { BasicText(it, style = TextStyle(color = Colours.text, fontSize = 15.sp)) }
        Arrow()
    }
    Rule()
}

/**
 * The card of an island proof: the image the server drew for it; until there is one, its [account] (without the @)
 * under the mark. Pressed, [onOpen], when there is one: on the home screen, its page opens in the browser. A screen
 * reader is told [told]: all the card writes (Messages.cardTold). `landing`: how far into [CardLanding] it is, in milliseconds.
 */
@Composable
internal fun KeptCard(c: Copy, account: String, image: ByteArray?, told: String, tag: String, landing: () -> Float = { CardLanding.RESTS_MS }, onOpen: (() -> Unit)? = null) {
    val bitmap = remember(image) { image?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    val tap = Modifier.fillMaxWidth().then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier).clearAndSetSemantics {
        contentDescription = told
        if (onOpen != null) role = Role.Button
        testTag = tag
    }
    if (bitmap != null) {
        Box(
            tap.aspectRatio(1200f / 630).drawWithContent {
                val ms = landing()
                if (ms >= CardLanding.RESTS_MS) return@drawWithContent drawContent()
                val frame = CardLanding.at(ms)
                // The whole image, with the card's shadow at rest, comes as the card settles.
                drawImage(bitmap, dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()), alpha = frame.settled, filterQuality = FilterQuality.High)
                drawLandingCard(bitmap, CARD_IN_IMAGE, frame)
            },
        ) { Image(bitmap, null, Modifier.fillMaxSize()) }
        return
    }
    Column(
        tap.aspectRatio(884f / 558).graphicsLayer {
            val frame = CardLanding.at(landing())
            translationY = -frame.above * size.height
            scaleX = frame.scale
            scaleY = frame.scale
            rotationZ = frame.turn
            alpha = frame.alpha
        }.background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).border(1.dp, Colours.line, RoundedCornerShape(Type.radiusPanel)).padding(20.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Logo(Modifier.size(24.dp))
            BasicText(c.say("done.proof"), style = TextStyle(color = Colours.ink, fontSize = 15.sp, fontWeight = Type.weightHeading))
        }
        BasicText(
            Platforms.handle(Platforms.THREADS.platform, account),
            style = TextStyle(color = Colours.ink, fontSize = 32.sp, lineHeight = 1.2.em, fontFamily = Type.display),
            maxLines = 1,
        )
    }
}

/** How far the screen is pulled before letting go asks the server again. */
private val PULL_ENOUGH = 72.dp

/**
 * Pull down to refresh, with Compose's own pieces (the app has no Material, README.md "工具和套件"): what [content]
 * scrolls, pulled further down at its top, shows a ring that fills; let go when it is full, [onRefresh]. While
 * [refreshing], the ring turns. A screen reader has [label] as an action instead.
 */
@Composable
private fun PullDown(refreshing: Boolean, label: String, onRefresh: () -> Unit, content: @Composable (Modifier) -> Unit) {
    val enough = with(LocalDensity.current) { PULL_ENOUGH.toPx() }
    var pulled by remember { mutableFloatStateOf(0f) }
    val refresh by rememberUpdatedState(onRefresh)
    val connection = remember(enough) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                // Pushed back up while pulled: the pull gives way first.
                if (pulled <= 0f || available.y >= 0f) return Offset.Zero
                val used = maxOf(available.y, -pulled)
                pulled += used
                return Offset(0f, used)
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                // At the top already, and pulled further down by a finger: half of it, up to twice enough.
                if (source != NestedScrollSource.UserInput || available.y <= 0f) return Offset.Zero
                pulled = minOf(pulled + available.y / 2, enough * 2)
                return Offset(0f, available.y)
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (pulled >= enough) refresh()
                pulled = 0f
                return Velocity.Zero
            }
        }
    }
    Box(Modifier.fillMaxSize().nestedScroll(connection).semantics { customActions = listOf(CustomAccessibilityAction(label) { refresh(); true }) }) {
        content(Modifier.verticalScroll(rememberScrollState()))
        if (refreshing || pulled > 0f) {
            val turn = if (refreshing) {
                val spin = rememberInfiniteTransition(label = "refreshing")
                spin.animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing), RepeatMode.Restart), label = "turn").value
            } else {
                0f
            }
            val filled = if (refreshing) 0.3f else min(1f, pulled / enough)
            Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.TopCenter) {
                Canvas(Modifier.size(36.dp).background(Colours.bg, CircleShape).border(1.dp, Colours.line, CircleShape).padding(8.dp).testTag("home-refreshing")) {
                    drawArc(Colours.ink, turn - 90f, 360f * filled, false, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round))
                }
            }
        }
    }
}
