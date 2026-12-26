// The mark drawn here (Logo; not the list's Mark) is the project's mark: Apache License 2.0 section 6 grants no permission to use it as a trademark (README.md, the licence section).
package tw.iamreal.app.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import tw.iamreal.app.Environment
import tw.iamreal.app.ui.demo.DemoPlayer


// What the screens are drawn with, after design/DESIGN.md and
// design/screens/card-proof-app-*: the values are Theme.kt's, which are
// design/tokens.json's. Headings in GenRyuMin2 TW, the body in the system's
// sans-serif. Nothing here means a conclusion: no green, no lock or shield;
// a check mark only in the two lists of what the app is doing (steps 2 and
// 5), in ink (docs/design/principles.md).

private fun style(size: TextUnit, leading: TextUnit, colour: Color = Colours.text, weight: FontWeight = Type.weightBody, display: Boolean = false, mono: Boolean = false) = TextStyle(
    color = colour,
    fontSize = size,
    lineHeight = leading,
    fontWeight = weight,
    fontFamily = if (display) Type.display else if (mono) Type.mono else null,
)

/** The heading of a step: the largest words on the screen. */
@Composable
internal fun Title(text: String, modifier: Modifier = Modifier) = BasicText(text, modifier, style = style(Type.sizeH2, Type.leadingH2, Colours.ink, Type.weightHeading, display = true))

/** A heading in the type of the headings, smaller: a stress, the title next to the small card. */
@Composable
internal fun Stress(text: String, modifier: Modifier = Modifier) = BasicText(text, modifier, style = style(Type.sizeLead, Type.leadingH3, Colours.ink, Type.weightHeading, display = true))

/** The heading of a part of a step, in the body's type. */
@Composable
internal fun Subhead(text: String, modifier: Modifier = Modifier) = BasicText(text, modifier, style = style(Type.sizeBody, Type.leadingH3, Colours.ink, Type.weightHeading))

/** A sentence of the body. `strong`: in ink and bold, as plain to see as the title's first lines. */
@Composable
internal fun Body(text: String, modifier: Modifier = Modifier, strong: Boolean = false) =
    BasicText(text, modifier, style = if (strong) style(Type.sizeBody, Type.leadingBody, Colours.ink, Type.weightHeading) else style(Type.sizeBody, Type.leadingBody))

/** Small print: a note, what is under a row. */
@Composable
internal fun Small(text: String, modifier: Modifier = Modifier, colour: Color = Colours.mute) = BasicText(text, modifier, style = style(Type.sizeSmall, Type.leadingSmall, colour))

/**
 * A sentence that says something went wrong: where it stopped and why. On the pale yellow, which is a card proof's; what
 * is not one (the reminder, the feedback) gives the soft grey as its [ground] (design/DESIGN.md, "顏色").
 */
@Composable
internal fun Problem(text: String, modifier: Modifier = Modifier, ground: Color = Colours.stop) = BasicText(
    text,
    modifier.fillMaxWidth().background(ground, RoundedCornerShape(6.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
    style = style(Type.sizeBody, Type.leadingSmall, Colours.ink),
)

/** A line across, between the parts of a screen. */
@Composable
internal fun Rule(modifier: Modifier = Modifier, colour: Color = Colours.line, thickness: Dp = 1.dp) = Box(modifier.fillMaxWidth().height(thickness).background(colour))

/**
 * What a button looks like (design/DESIGN.md, 按鈕): the step's one primary button filled with the red of what you do, darker
 * while pressed; the others white in a 1dp frame of the fields' grey (--mute), the soft grey while pressed. [Button], [ShareSymbol]
 * and [DemoStart] are drawn with it, and so are the two buttons in
 * the first frame of step 6's demonstration (demo/HangDemo.kt), which look like the step's own. It does not clip what is drawn
 * over it: the demonstration draws the frame of its mark around it.
 */
internal fun Modifier.buttonLook(primary: Boolean, pressed: Boolean = false): Modifier {
    val shape = RoundedCornerShape(Type.radius)
    return if (primary) background(if (pressed) Colours.youPressed else Colours.you, shape) else background(if (pressed) Colours.soft else Colours.bg, shape).border(1.dp, Colours.mute, shape)
}

/** The words of a button, in the middle: white on the primary one, ink on the others. `size`: the demonstration's do not follow the system's font size. */
internal fun buttonWords(primary: Boolean, size: TextUnit = Type.sizeBody): TextStyle =
    TextStyle(color = if (primary) Colours.bg else Colours.ink, fontSize = size, fontWeight = Type.weightHeading, textAlign = TextAlign.Center)

/** A button as wide as the screen ([buttonLook]). */
@Composable
internal fun Button(label: String, modifier: Modifier = Modifier, primary: Boolean = false, enabled: Boolean = true, height: Dp = Type.buttonHeight, told: String? = null, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    Box(
        modifier
            .alpha(if (enabled) 1f else 0.4f)
            .clip(RoundedCornerShape(Type.radius))
            .buttonLook(primary, pressed)
            .clickable(interactionSource = press, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .heightIn(min = height)
            // Words of several lines, with a long account, stay off its edges.
            .padding(horizontal = 16.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        // `told`: what a screen reader reads in place of a label too short to say what the button does.
        BasicText(
            label,
            if (told != null) Modifier.semantics { contentDescription = told } else Modifier,
            style = buttonWords(primary),
        )
    }
}

/**
 * A square button as tall as a button, drawn as Android's share symbol (three dots joined by two lines): the home screen's share sheet.
 * `description`: what a screen reader reads, as the button has no words.
 */
@Composable
internal fun ShareSymbol(description: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    Box(
        modifier
            .size(Type.buttonHeight)
            .clip(RoundedCornerShape(Type.radius))
            .buttonLook(primary = false, pressed = pressed)
            .clickable(interactionSource = press, indication = null, role = Role.Button, onClick = onClick)
            // A test finds it by its tag: a node with neither words nor an ID is not read off the screen (test/emulator.ts).
            .semantics { contentDescription = description }
            .testTag("share-other"),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(22.dp)) {
            val r = size.width * 0.14f
            val top = Offset(size.width - r, r)
            val middle = Offset(r, size.height / 2)
            val bottom = Offset(size.width - r, size.height - r)
            drawLine(Colours.ink, middle, top, strokeWidth = 2.dp.toPx())
            drawLine(Colours.ink, middle, bottom, strokeWidth = 2.dp.toPx())
            for (dot in listOf(top, middle, bottom)) drawCircle(Colours.ink, r, dot)
        }
    }
}

/** A line of text that is pressed: "取消". `action`: one of a step's other things to do ("改成別的帳號"), in ink and the body's size. */
@Composable
internal fun TextButton(label: String, modifier: Modifier = Modifier, action: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) = BasicText(
    label,
    modifier.alpha(if (enabled) 1f else 0.4f).clickable(enabled = enabled, role = Role.Button, onClick = onClick).defaultMinSize(minHeight = Type.minTarget).padding(vertical = 10.dp),
    style = TextStyle(color = if (action) Colours.ink else Colours.mute, fontSize = if (action) Type.sizeBody else 15.sp, textDecoration = TextDecoration.Underline),
)

/** 取消, in the middle right under a step's buttons: the card proof is given up. */
@Composable
internal fun Cancel(label: String, enabled: Boolean = true, onClick: () -> Unit) = Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
    BasicText(
        label,
        Modifier.alpha(if (enabled) 1f else 0.4f).clickable(enabled = enabled, role = Role.Button, onClick = onClick).defaultMinSize(minHeight = Type.minTarget).padding(horizontal = 24.dp, vertical = 10.dp),
        style = TextStyle(color = Colours.text, fontSize = Type.sizeBody, textAlign = TextAlign.Center),
    )
}

/**
 * All of what is signed or made public, and nothing else, in one frame: the sentence as on the island proof, the account large on a
 * line of its own, smaller when it is long, and under a line what else is known of the record. The sentence is broken after its comma.
 */
@Composable
internal fun Frame(framed: Messages.Framed, modifier: Modifier = Modifier) = Column(
    modifier.fillMaxWidth().padding(top = 8.dp).border(1.dp, Colours.frame, RoundedCornerShape(Type.radiusPanel)).padding(horizontal = 18.dp, vertical = 18.dp).testTag("framed"),
) {
    Column(Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = "${framed.sentence}\n${framed.account}"; testTag = "framed-sentence" }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BasicText(framed.sentence.replace("\uFF0C", "\uFF0C\n"), style = style(Type.sizeSigned, Type.leadingSigned, Colours.ink, Type.weightSigned))
        OneLine(framed.account, style(Type.sizeSignedAccount, 1.2.em, Colours.ink, Type.weightHeading, display = true))
    }
    if (framed.facts.isNotEmpty()) {
        Rule(Modifier.padding(top = 14.dp, bottom = 12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            for (fact in framed.facts) Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BasicText(fact.label, Modifier.alignByBaseline(), style = style(Type.sizeSmall, Type.leadingSmall, Colours.mute))
                BasicText(fact.value, Modifier.weight(1f).alignByBaseline(), style = style(Type.sizeSmall, Type.leadingSmall, Colours.ink))
            }
        }
    }
}

/** [text] on one line whatever its length: smaller where it would not fit. */
@Composable
internal fun OneLine(text: String, style: TextStyle) = BoxWithConstraints(Modifier.fillMaxWidth()) {
    val measurer = rememberTextMeasurer()
    val fits = constraints.maxWidth.toFloat() / measurer.measure(text, style, maxLines = 1, softWrap = false).size.width.coerceAtLeast(1)
    // By pixels: the system makes small letters larger than large ones, so a part of the size is not as small as that part.
    val smaller = with(LocalDensity.current) { (style.fontSize.toPx() * fits * 0.98f).toSp() }
    BasicText(text, style = if (fits >= 1f) style else style.copy(fontSize = smaller), maxLines = 1, softWrap = false)
}

/** The notes under the frame, each after a small round dot. */
@Composable
internal fun Notes(notes: List<Messages.Note>) = Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    for (note in notes) Row {
        // In the middle of the first line, however large the letters are.
        val line = with(LocalDensity.current) { Type.sizeSmall.toDp() * Type.leadingKicker.value }
        Box(Modifier.width(16.dp).padding(start = 3.dp, top = (line - 5.dp) / 2)) { Box(Modifier.size(5.dp).background(Colours.ink, CircleShape)) }
        BasicText(emphasised(note.text, note.strong), Modifier.weight(1f), style = style(Type.sizeSmall, Type.leadingKicker))
    }
}

/** [text] with the words [strong] of it in bold ink. */
private fun emphasised(text: String, strong: String?) = buildAnnotatedString {
    val at = if (strong.isNullOrEmpty()) -1 else text.indexOf(strong)
    if (at < 0) {
        append(text)
    } else {
        append(text.substring(0, at))
        withStyle(SpanStyle(color = Colours.ink, fontWeight = Type.weightHeading)) { append(strong!!) }
        append(text.substring(at + strong!!.length))
    }
}

/** A step of what to do, after its number. */
@Composable
internal fun Numbered(number: Int, text: String) = Row(
    Modifier.fillMaxWidth().padding(top = 8.dp).semantics(mergeDescendants = true) {},
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
) {
    Box(Modifier.size(26.dp).background(Colours.ink, CircleShape), contentAlignment = Alignment.Center) {
        BasicText(number.toString(), style = TextStyle(color = Colours.bg, fontSize = Type.sizeSmall, fontWeight = Type.weightHeading))
    }
    BasicText(text, Modifier.weight(1f), style = style(Type.sizeBody, Type.leadingH3, Colours.ink, Type.weightHeading))
}

/** A link inside the body: the red of what you do, underlined, bold. Opens a page outside the app, or the feedback form (stops.report). */
@Composable
internal fun Link(text: String, modifier: Modifier = Modifier, size: TextUnit = 17.sp, onClick: () -> Unit) = BasicText(
    text,
    modifier.clickable(role = Role.Button, onClick = onClick).defaultMinSize(minHeight = Type.minTarget).padding(vertical = 8.dp),
    style = TextStyle(color = Colours.you, fontSize = size, lineHeight = Type.leadingSmall, fontWeight = Type.weightHeading, textDecoration = TextDecoration.Underline),
)

/** Between two buttons side by side ([SideBySide]), and between the two in the first frame of step 6's demonstration. */
internal val SIDE_BY_SIDE_GAP = 12.dp

/**
 * Two buttons side by side, each half the width, where both of their words fit on one line so; one under the other, each as
 * wide as the screen, where one's would not (a long account, the system's font made large), and where there are more than
 * two. One button alone is as wide as the screen. `firstOnRight`: side by side, the first is on the right (a step's way on,
 * [Actions]); otherwise on the left. `narrow`: the second is this wide, and the first has the rest.
 */
@Composable
internal fun SideBySide(modifier: Modifier = Modifier, firstOnRight: Boolean = false, narrow: Dp? = null, content: @Composable () -> Unit) = Layout(content, modifier) { measurables, constraints ->
    val gap = SIDE_BY_SIDE_GAP.roundToPx()
    val width = constraints.maxWidth
    val second = narrow?.roundToPx() ?: ((width - gap) / 2)
    val first = width - gap - second
    val tall = Type.buttonHeight.roundToPx()
    // Its words on one line: as wide as a button needs to be when nothing makes it wrap.
    val beside = measurables.size == 2 && measurables[0].maxIntrinsicWidth(tall) <= first && measurables[1].maxIntrinsicWidth(tall) <= second
    val placed = measurables.mapIndexed { i, m -> m.measure(Constraints.fixedWidth(if (!beside) width else if (i == 0) first else second)) }
    if (beside) {
        val (left, right) = if (firstOnRight) placed[1] to placed[0] else placed[0] to placed[1]
        layout(width, placed.maxOf { it.height }) {
            left.place(0, 0)
            right.place(left.width + gap, 0)
        }
    } else {
        layout(width, placed.sumOf { it.height } + gap * (placed.size - 1).coerceAtLeast(0)) {
            var y = 0
            for (p in placed) {
                p.place(0, y)
                y += p.height + gap
            }
        }
    }
}

/**
 * A demonstration and its one control (design/copy/card-proof.md, "示範"): small words in the picture's bottom right corner,
 * "停止播放" while it plays and "再看一次" otherwise, and pressing the picture does the same. Small, so that the step's own button
 * is the one that stands out. A screen reader presses the words: the picture reads as its one sentence and nothing else.
 *
 * `start`: the words that play it the first time, for one that does not start by itself (step 6's, "播放教學"): until then a button
 * in the middle of its first frame, in place of the small words.
 */
@Composable
internal fun DemoFrame(player: DemoPlayer, copy: Copy, tag: String, enabled: Boolean = true, start: String? = null, picture: @Composable (Modifier) -> Unit) =
    Box(Modifier.fillMaxWidth()) {
        val toggle = { if (player.playing) player.stop() else player.play() }
        val onTap by rememberUpdatedState(toggle)
        picture(Modifier.pointerInput(enabled) { if (enabled) detectTapGestures { onTap() } })
        if (start != null && !player.started) {
            DemoStart(start, "$tag-start", Modifier.matchParentSize()) { player.play() }
            return@Box
        }
        Box(
            Modifier
                .align(Alignment.BottomEnd)
                .padding(8.dp)
                .alpha(if (enabled) 1f else 0.4f)
                .clickable(enabled = enabled, role = Role.Button, onClick = toggle)
                .defaultMinSize(minHeight = Type.minTarget)
                .padding(horizontal = 12.dp)
                .testTag(tag),
            contentAlignment = Alignment.Center,
        ) {
            BasicText(
                if (player.playing) copy.say("app_demo.stop") else copy.say("app_demo.replay"),
                style = TextStyle(color = Colours.ink, fontSize = 15.sp, textDecoration = TextDecoration.Underline),
            )
        }
    }

/**
 * What plays a demonstration the first time. The panel's grey over the picture, so that the buttons drawn in it are not taken for the
 * screen's, and in the middle a button, a triangle before its words. The grey takes no press and says nothing: a press on it is the
 * picture's, which plays too ([DemoFrame]), and a screen reader is not told of what an element that is pressed covers, so one the size
 * of the picture would take the picture's sentence away.
 */
@Composable
private fun DemoStart(label: String, tag: String, modifier: Modifier, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    Box(
        modifier.background(Colours.soft.copy(alpha = 0.8f), RoundedCornerShape(Type.radiusPanel)),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier
                .buttonLook(primary = false, pressed = pressed)
                .clickable(interactionSource = press, indication = null, role = Role.Button, onClick = onClick)
                .testTag(tag)
                .heightIn(min = Type.buttonHeight)
                .padding(horizontal = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Canvas(Modifier.size(12.dp, 14.dp)) {
                val triangle = Path().apply {
                    lineTo(size.width, size.height / 2)
                    lineTo(0f, size.height)
                    close()
                }
                drawPath(triangle, Colours.ink)
            }
            BasicText(label, style = TextStyle(color = Colours.ink, fontSize = Type.sizeBody, fontWeight = Type.weightHeading))
        }
    }
}

/**
 * The buttons of a step (design/DESIGN.md, "元件", 按鈕), written the way on first: side by side, it is on the right and the
 * other (上一步, or what is not the step's way on) on the left; one under the other, it is on top ([SideBySide]).
 */
@Composable
internal fun Actions(content: @Composable () -> Unit) = SideBySide(Modifier.fillMaxWidth().padding(top = 20.dp), firstOnRight = true, narrow = BACK, content = content)

/** How wide 上一步 is beside the way on. */
private val BACK = 104.dp

/** One of the points under a screen's main part: a dot in ink before it. `strong`: the words of it in bold ink (not red: design/DESIGN.md keeps red for what you do). */
@Composable
internal fun Point(text: String, strong: String? = null) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    Box(Modifier.width(18.dp).padding(top = 11.dp)) { Box(Modifier.size(6.dp).background(Colours.ink, RoundedCornerShape(3.dp))) }
    BasicText(emphasised(text, strong), Modifier.weight(1f), style = style(Type.sizeBody, 1.75.em))
}

/** The questions that open to their answers, between lines. */
@Composable
internal fun Questions(content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
    Rule()
    content()
}

/** A question that opens to its answer (design/DESIGN.md, "元件", 常見問題): between lines, an arrow on the right. */
@Composable
internal fun Question(question: String, answer: @Composable ColumnScope.() -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column {
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.heightIn(min = 48.dp).padding(vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BasicText(question, Modifier.weight(1f), style = style(Type.sizeBody, Type.leadingH3, Colours.ink, Type.weightHeading))
            Chevron(open)
        }
        if (open) answer()
        Rule()
    }
}

/** A sentence of a question's answer. */
@Composable
internal fun Answer(text: String) = BasicText(text, Modifier.padding(bottom = 12.dp), style = style(15.sp, 1.75.em))

/** The arrow of a question: down while it is closed, up while it is open. Not part of the question's text. */
@Composable
internal fun Chevron(open: Boolean) = Canvas(Modifier.size(16.dp)) {
    val w = size.width
    val (from, to) = if (open) 0.65f to 0.35f else 0.35f to 0.65f
    val arrow = Path().apply {
        moveTo(0.15f * w, from * w)
        lineTo(0.5f * w, to * w)
        lineTo(0.85f * w, from * w)
    }
    drawPath(arrow, Colours.ink, style = Stroke(1.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}

/** The mark before an item of a list: an empty ring, turning, a check in ink; a thick ring for the item that stopped. */
@Composable
internal fun Mark(state: ItemState) {
    val turn = if (state == ItemState.NOW) {
        val transition = rememberInfiniteTransition(label = "turning")
        transition.animateFloat(0f, 360f, infiniteRepeatable(tween(1000, easing = LinearEasing), RepeatMode.Restart), label = "angle").value
    } else {
        0f
    }
    Canvas(Modifier.size(18.dp)) {
        fun ring(colour: Color, width: Float) = drawCircle(colour, radius = (size.minDimension - width) / 2, style = Stroke(width))
        when (state) {
            ItemState.NONE -> ring(Colours.dot, 1.5.dp.toPx())
            ItemState.NOW -> {
                val w = 2.dp.toPx()
                ring(Colours.line, w)
                drawArc(Colours.ink, turn - 90f, 90f, false, Offset(w / 2, w / 2), Size(size.width - w, size.height - w), style = Stroke(w))
            }
            ItemState.DONE -> {
                // The check of design/screens/card-proof-app-5-progress-phone.png: 3.5,9.5 → 7,13 → 14.5,5 of 18.
                val u = size.width / 18f
                val tick = Path().apply {
                    moveTo(3.5f * u, 9.5f * u)
                    lineTo(7f * u, 13f * u)
                    lineTo(14.5f * u, 5f * u)
                }
                drawPath(tick, Colours.ink, style = Stroke(2.2f * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            ItemState.HALT -> ring(Colours.ink, 2.5.dp.toPx())
        }
    }
}

/** A list of what the app is doing, with details below the active submission or the item that stopped. */
@Composable
internal fun TaskList(
    copy: Copy,
    labels: List<String>,
    states: List<ItemState>,
    message: String?,
    tag: String,
    submissionAnnouncement: SubmissionAnnouncement? = null,
) = Column(Modifier.fillMaxWidth().padding(top = 12.dp).testTag(tag)) {
    Rule()
    for ((i, label) in labels.withIndex()) {
        val state = states[i]
        Column(Modifier.fillMaxWidth().padding(vertical = 13.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.width(26.dp)) { Mark(state) }
                BasicText(label, Modifier.weight(1f), style = style(Type.sizeBody, Type.leadingSmall, if (state == ItemState.NONE) Colours.mute else Colours.text))
                val status = when (state) {
                    ItemState.NOW -> copy.say("common.working")
                    ItemState.DONE -> copy.say("common.done")
                    ItemState.HALT -> copy.say("common.halted")
                    ItemState.NONE -> null
                }
                if (status != null) {
                    val strong = state == ItemState.NOW || state == ItemState.HALT
                    BasicText(status, style = style(Type.sizeSmall, Type.leadingSmall, if (strong) Colours.ink else Colours.mute, if (strong) Type.weightHeading else Type.weightBody))
                }
            }
            val announcement = submissionAnnouncement?.takeIf { i == labels.lastIndex }
            submissionDetail(copy, state, isSubmission = announcement != null, submission = announcement?.submission ?: Submission.VERIFYING)?.let { detail ->
                Small(detail, Modifier.padding(start = 38.dp))
                val view = LocalView.current
                LaunchedEffect(announcement, detail) {
                    // An update's submission row can be below the viewport.
                    withFrameNanos {}
                    if (announcement?.take() != true) return@LaunchedEffect
                    @Suppress("DEPRECATION")
                    view.announceForAccessibility(detail)
                }
            }
            if (state == ItemState.HALT && message != null) Row {
                Spacer(Modifier.width(38.dp))
                Problem(message)
            }
        }
        Rule()
    }
}

/**
 * The frame of a text field: the grey border, the padding and a prefix such as `@` (design/DESIGN.md, 無障礙).
 * It is given to the field as its decoration box (`decorationBox`, or `decorator` for a field with a state), so
 * that the whole frame is the field's own: a tap anywhere in it, on the padding or the prefix too, focuses the
 * field, opens the keyboard and places the cursor, as a tap on the text does. A frame drawn around a field
 * instead shows more than the field takes taps in (#1920). When not [enabled], it is drawn faded. [inner] is the field's
 * text, as the decoration gets it.
 */
@Composable
internal fun FramedField(enabled: Boolean = true, prefix: String? = null, minHeight: Dp = 52.dp, inner: @Composable () -> Unit) = Row(
    Modifier.alpha(if (enabled) 1f else 0.5f).border(1.dp, Colours.mute, RoundedCornerShape(Type.radius)).heightIn(min = minHeight).padding(horizontal = 14.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    if (prefix != null) BasicText(prefix, Modifier.padding(end = 2.dp), style = TextStyle(color = Colours.mute, fontSize = 18.sp))
    Box(Modifier.weight(1f)) { inner() }
}

/** A field for an account name, with the platform's prefix (`@`) in it, before what is typed. */
@Composable
internal fun AccountField(value: String, prefix: String, enabled: Boolean, tag: String, modifier: Modifier = Modifier, onChange: (String) -> Unit) = BasicTextField(
    value,
    { typed -> onChange(typed.filter { it != '\n' }) },
    modifier.testTag(tag),
    enabled = enabled,
    singleLine = true,
    textStyle = TextStyle(color = Colours.ink, fontSize = 18.sp),
    cursorBrush = SolidColor(Colours.ink),
    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
    decorationBox = { FramedField(enabled, prefix, inner = it) },
)

/**
 * The PIN's field. What it holds is a row of marks, drawn as dots: each character typed
 * goes into [pin], which the app overwrites, and never into the field's
 * text. [open] is asked at each change too: a key can come after the field
 * was shut, and before it is drawn so.
 */
@Composable
@OptIn(ExperimentalFoundationApi::class)
internal fun PinInput(pin: PinField, open: () -> Boolean, tag: String, modifier: Modifier = Modifier) {
    val latestOpen by rememberUpdatedState(open)
    val input = remember(pin) { pin.input { latestOpen() } }
    BasicTextField(
        state = pin.editor,
        modifier = modifier.testTag(tag).onPreviewKeyEvent {
            // Undoing a change to the marks cannot undo the corresponding edit to the PIN.
            pin.editor.undoState.clearHistory()
            false
        },
        enabled = open(),
        inputTransformation = input,
        lineLimits = TextFieldLineLimits.SingleLine,
        textStyle = TextStyle(color = Colours.ink, fontSize = 22.sp, fontFamily = Type.mono, letterSpacing = 0.3.em),
        cursorBrush = SolidColor(Colours.ink),
        outputTransformation = {
            for (index in 0 until length) replace(index, index + 1, PinField.DOT.toString())
        },
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        decorator = { FramedField(open(), minHeight = Type.buttonHeight, inner = it) },
    )
}

/** Where in the steps: "第 2 步，共 4 步", then a bar a step, the steps up to this one in ink. */
@Composable
internal fun StepBar(copy: Copy, place: Place) = Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    BasicText(copy.say("common.step", "step" to place.step, "steps" to place.steps), style = style(Type.sizeKicker, Type.leadingKicker, Colours.mute))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (i in 1..place.steps) Box(Modifier.weight(1f).height(4.dp).background(if (i <= place.step) Colours.ink else Colours.line))
    }
}

/**
 * The mark of the test site, framed, above the header of every screen but the splash (design/copy/app.md,
 * "測試網站的標示"); the iPhone's is drawn the same way (ios/App/ReminderViews.swift, AppHeader). Only an app on
 * the test site draws it (Environment.kt): the production app has none.
 */
@Composable
internal fun TestSiteMark(mark: String) {
    if (!Environment.ON_TEST_SITE) return
    BasicText(
        mark,
        Modifier.padding(start = Type.gutter, top = 12.dp)
            .border(1.dp, Colours.ink, RoundedCornerShape(Type.radius))
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .testTag("test-site-mark"),
        style = TextStyle(color = Colours.ink, fontSize = Type.sizeSmall, fontWeight = Type.weightHeading),
    )
}

/** The app's header: on the test site its mark, then the mark and the service's name (design/copy/card-proof.md, "每一步都有的"). */
@Composable
internal fun Header(mark: String, name: String, action: String? = null, onAction: () -> Unit = {}) = Column(Modifier.fillMaxWidth()) {
    TestSiteMark(mark)
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = Type.gutter), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Logo(Modifier.size(24.dp))
        BasicText(name, Modifier.weight(1f), style = TextStyle(color = Colours.ink, fontSize = 17.sp, lineHeight = 1.em, fontWeight = Type.weightHeading, fontFamily = Type.display))
        // On the right, where there is one: "設定".
        if (action != null) {
            BasicText(
                action,
                Modifier.clickable(role = Role.Button, onClick = onAction).defaultMinSize(minHeight = Type.minTarget).padding(vertical = 14.dp).testTag("header-action"),
                style = TextStyle(color = Colours.ink, fontSize = 15.sp),
            )
        }
    }
    Rule()
}

/**
 * The mark: a card set at a slant, the island standing up from behind it
 * (web/src/ui/logo.tsx, the same drawing in its 64 × 64 units).
 */
@Composable
internal fun Logo(modifier: Modifier = Modifier) = Canvas(modifier) {
    scale(size.minDimension / 64f, pivot = Offset.Zero) {
        rotate(-9f, Offset(27f, 39f)) {
            drawRoundRect(Colours.you, Offset(3f, 24f), Size(46f, 30f), CornerRadius(5.5f))
            drawRoundRect(Colours.bg, Offset(9.5f, 31f), Size(10f, 8f), CornerRadius(2f))
        }
        // The island: the outline in the colour of the ground first, as paint-order: stroke.
        withTransform({
            translate(31.5f, 3f)
            scale(0.97f, 0.97f, Offset.Zero)
        }) {
            drawPath(TAIWAN, Colours.bg, style = Stroke(2.6f, join = StrokeJoin.Round))
            drawPath(TAIWAN, Colours.ink)
        }
    }
}

/**
 * The outline of the main island, as web/src/ui/logo.tsx writes it: from
 * Natural Earth's public-domain map data (1:50m). The system's splash draws
 * the same (res/drawable/splash_mark.xml; ThemeTest compares them).
 */
internal const val TAIWAN_OUTLINE =
    "M14.84 45.97 L13.85 48.00 L13.07 50.14 L12.75 52.17 L12.77 54.25 L12.55 56.14 L12.16 58.00 L10.62 57.46 L9.79 56.13 L9.59 53.94 " +
        "L8.48 51.29 L8.06 50.54 L6.45 49.06 L4.99 48.32 L3.86 47.23 L4.01 47.32 L3.18 45.85 L2.54 44.28 L1.23 39.83 L0.78 38.76 L0.17 37.78 " +
        "L0.00 36.81 L0.21 35.73 L0.77 34.12 L1.12 32.49 L0.84 30.29 L0.95 28.10 L1.37 27.13 L8.83 13.81 L10.85 10.98 L12.10 9.59 L13.14 8.02 " +
        "L14.13 6.04 L15.34 4.22 L16.21 3.67 L20.49 2.04 L21.82 0.48 L22.89 0.00 L24.10 0.03 L24.89 0.77 L25.58 1.65 L26.31 2.12 L28.21 2.98 " +
        "L29.04 3.81 L29.42 5.25 L28.26 6.60 L27.69 7.83 L27.58 9.18 L27.79 11.01 L27.82 12.85 L26.37 17.16 L24.83 19.84 L24.41 21.18 " +
        "L23.94 24.50 L23.03 27.84 L22.26 32.06 L20.99 36.41 L20.28 38.23 L19.38 39.98 L17.25 43.27 Z"

/** [TAIWAN_OUTLINE] as a path: its points, joined by straight lines and closed. */
private val TAIWAN: Path = Path().apply {
    val points = TAIWAN_OUTLINE.removeSuffix(" Z").split(" ").map { it.trimStart('M', 'L').toFloat() }.chunked(2)
    moveTo(points[0][0], points[0][1])
    for (p in points.drop(1)) lineTo(p[0], p[1])
    close()
}
