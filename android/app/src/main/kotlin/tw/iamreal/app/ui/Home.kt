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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import tw.iamreal.app.R
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.home.KeptProof
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.min
import kotlin.math.roundToInt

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
 * The introduction (design/copy/app.md, "還沒有島民證明時"): the picture, the headline, what is needed, 取得我的島民證明, and
 * under it the three questions. The button is on the first screen whatever its height: the picture gives up the room.
 */
@Composable
private fun Intro(m: Model, r: ReminderModel, outside: Outside, top: @Composable () -> Unit) {
    val a = r.app
    val c = m.copy
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewport = maxHeight
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Type.gutter).padding(top = HOME_TOP, bottom = HOME_BOTTOM).testTag("home"),
            verticalArrangement = Arrangement.spacedBy(HOME_GAP),
        ) {
            FirstScreen(
                viewport - HOME_TOP - HOME_GAP,
                above = { Column(verticalArrangement = Arrangement.spacedBy(HOME_GAP)) { top() } },
                picture = { HomePicture(a, m.domain) },
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Title(a.say("home.title"))
                    Body(a.say("home.lede"))
                    Subhead(a.say("home.need"), Modifier.padding(top = 4.dp))
                    Column {
                        Point(a.say("home.need_card"))
                        Point(a.say("home.need_pin"))
                    }
                    // The maintainer stopped taking card proofs: said here, before a card is read, in place of the button (card-proof.md, step 1).
                    if (m.paused) {
                        Problem(c.say("before.paused"), Modifier.padding(top = 8.dp))
                    } else {
                        // Too many people now: above the button, which stays to be pressed again (card-proof.md, step 1, 人太多的時候).
                        if (m.startTurnedAway) Problem(c.say("before.busy"), Modifier.padding(top = 8.dp))
                        Button(a.say("home.get"), Modifier.fillMaxWidth().padding(top = 8.dp).testTag("home-get"), primary = true, enabled = !m.starting) { m.start(Purpose.Get) }
                    }
                }
            }
            Questions {
                Question(a.say("home.what")) {
                    Answer(a.say("home.intro_1"))
                    Answer(a.say("home.intro_2"))
                    Answer(a.say("home.citizens_only"))
                }
                BeforeQuestions(m, outside)
            }
            remindRowWithoutProof(a, r.home)?.let { row ->
                Column(Modifier.fillMaxWidth()) {
                    Rule()
                    HomeRowLine(row) { r.openSchedule() }
                }
            }
        }
    }
}

/**
 * [above], [picture] and [below] one under the other, within [height] where they can be: the picture is made smaller
 * (never larger than it is), down to nothing, so that what is under it, the button, is not pushed off the first screen.
 */
@Composable
private fun FirstScreen(height: Dp, above: @Composable () -> Unit, picture: @Composable () -> Unit, below: @Composable () -> Unit) {
    val gap = with(LocalDensity.current) { HOME_GAP.roundToPx() }
    val budget = with(LocalDensity.current) { height.roundToPx() }
    Layout({ above(); picture(); below() }) { (a, p, b), constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0, maxHeight = Constraints.Infinity)
        val top = a.measure(loose)
        val under = b.measure(loose)
        val gaps = (if (top.height > 0) gap else 0) + gap
        val room = budget - top.height - under.height - gaps
        val pictureNatural = p.maxIntrinsicHeight(constraints.maxWidth)
        val pictureHeight = room.coerceIn(0, pictureNatural)
        val pic = p.measure(loose.copy(maxHeight = pictureHeight))
        val total = top.height + pic.height + under.height + gaps
        layout(constraints.maxWidth, total) {
            var y = 0
            top.place(0, y)
            if (top.height > 0) y += top.height + gap
            pic.place((constraints.maxWidth - pic.width) / 2, y)
            y += pic.height + gap
            under.place(0, y)
        }
    }
}

/** The width the home screen's picture is drawn at, and made smaller from. */
private val PICTURE_WIDTH = 320.dp

/** The card of the link preview, within its 1200 by 630 image: where its corners are (proof-page.md, section 7). */
private val CARD_IN_IMAGE = Rect(158f / 1200, 36f / 630, 1042f / 1200, 594f / 630)

/**
 * The home screen's picture (design/copy/app.md, "還沒有島民證明時"): a Threads profile drawn as an example, the link
 * under its bio framed in ink, and two thin lines from the frame's ends down to the card's top corners. The card is the
 * example the server draws (raw/home_card.png). A screen reader is told one sentence for all of it.
 */
@Composable
private fun HomePicture(a: Copy, domain: String) {
    // From raw/, where the build puts it byte for byte (README.md, "內建的檔案"), not from drawable/.
    val resources = LocalContext.current.resources
    val card = remember(resources) { resources.openRawResource(R.raw.home_card).use { BitmapFactory.decodeStream(it) }.asImageBitmap() }
    // Where the link's frame and the card's image are, in the picture: the two lines join them.
    var whole by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var frame by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var image by remember { mutableStateOf<LayoutCoordinates?>(null) }
    Scaled(PICTURE_WIDTH, Modifier.clearAndSetSemantics { contentDescription = a.say("home.picture_told"); testTag = "home-picture" }) {
        Column(
            Modifier.onGloballyPositioned { whole = it }.drawWithContent {
                drawContent()
                val w = whole?.takeIf { it.isAttached } ?: return@drawWithContent
                val f = frame?.takeIf { it.isAttached }?.let { w.localBoundingBoxOf(it) } ?: return@drawWithContent
                val i = image?.takeIf { it.isAttached }?.let { w.localBoundingBoxOf(it) } ?: return@drawWithContent
                val left = Offset(i.left + i.width * CARD_IN_IMAGE.left, i.top + i.height * CARD_IN_IMAGE.top)
                val right = Offset(i.left + i.width * CARD_IN_IMAGE.right, left.y)
                drawLine(Colours.ink, f.bottomLeft, left, 1.dp.toPx())
                drawLine(Colours.ink, f.bottomRight, right, 1.dp.toPx())
            },
        ) {
            BasicText(a.say("home.picture_title"), Modifier.padding(bottom = 6.dp), style = TextStyle(color = Colours.mute, fontSize = 12.sp))
            Column(
                Modifier.fillMaxWidth().border(1.dp, Colours.line, RoundedCornerShape(Type.radiusPanel)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.size(36.dp).background(Colours.dot, CircleShape))
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Bar(90.dp)
                        BasicText(a.say("home.picture_account"), style = TextStyle(color = Colours.ink, fontSize = 15.sp, fontWeight = Type.weightHeading))
                    }
                }
                Bar(240.dp)
                Bar(170.dp)
                BasicText(
                    a.say("home.picture_link", "domain" to domain),
                    Modifier.border(1.5.dp, Colours.ink, RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 4.dp)
                        .onGloballyPositioned { frame = it },
                    style = TextStyle(color = Colours.ink, fontSize = 13.sp, fontFamily = Type.mono),
                )
            }
            Spacer(Modifier.height(28.dp))
            Image(card, null, Modifier.fillMaxWidth().aspectRatio(1200f / 630).onGloballyPositioned { image = it })
        }
    }
}

/** A grey bar of the example profile: a line of text not written out. */
@Composable
private fun Bar(width: Dp) = Box(Modifier.width(width).height(10.dp).background(Colours.dot, RoundedCornerShape(5.dp)))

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
    val view = homeView(a, m.copy, kept, taiwanToday(), r.home, m.site, paused = m.paused)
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
            KeptCard(m.copy, kept.account, m.keptImage, view.cardTold, "home-card") { outside.open(view.page) }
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
 * reader is told the sentence of the card.
 */
@Composable
internal fun KeptCard(c: Copy, account: String, image: ByteArray?, told: String, tag: String, onOpen: (() -> Unit)? = null) {
    val bitmap = remember(image) { image?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    val tap = Modifier.fillMaxWidth().then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier).clearAndSetSemantics {
        contentDescription = told
        if (onOpen != null) role = Role.Button
        testTag = tag
    }
    if (bitmap != null) {
        Image(bitmap, null, tap.aspectRatio(1200f / 630))
        return
    }
    Column(
        tap.aspectRatio(884f / 558).background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).border(1.dp, Colours.line, RoundedCornerShape(Type.radiusPanel)).padding(20.dp),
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
