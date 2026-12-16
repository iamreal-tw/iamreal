package tw.iamreal.app.ui

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.concurrent.Executors
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.feedback.Cells
import tw.iamreal.app.feedback.Device
import tw.iamreal.app.feedback.Feedback
import tw.iamreal.app.feedback.Screenshots

/**
 * The feedback form (design/copy/app.md, "意見回饋"; ADR-0041): the same form as the site's page, sent to the same
 * endpoint ([Feedback]). What is written is in memory only, never stored, and is emptied when the form closes ([close])
 * and made anew when it opens ([open]). From a card proof that stopped, the request ID the screen showed is the text's first line, and
 * nothing else of the card proof goes with it.
 */
internal class FeedbackModel(
    /** design/copy/app.json. */
    val app: Copy,
    private val device: Device,
    /** Sends the request, blocking: null when it was kept ([tw.iamreal.app.backend.Backend.feedback]). */
    private val send: (Feedback.Request) -> ServerException?,
    /** Makes a screenshot anew, blocking ([Screenshots.make]). */
    private val make: (Uri) -> Screenshots.Made,
    /** The thumbnail of a screenshot made anew, from what is sent, blocking ([Screenshots.thumbnail]); null if it cannot be drawn. */
    private val thumbnail: (Feedback.Shot) -> ImageBitmap?,
    /** A new boundary for a form: random. */
    private val boundary: () -> String,
) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "feedback") }

    /** Each opening of the form: what comes back for an earlier one is dropped. */
    private var opened = 0

    var text by mutableStateOf(TextFieldValue(""))
        private set
    var email by mutableStateOf("")
        private set

    /** A screenshot made anew, to be attached, and its thumbnail. */
    class Attached(val shot: Feedback.Shot, val thumbnail: ImageBitmap)

    /** The row of screenshots chosen, in the order chosen: until each is made anew, the feedback is not sent. */
    var cells by mutableStateOf(Cells<Attached>())
        private set

    /** Each cell's [Cells.Cell.id]: never the same twice. */
    private var nextCell = 0L

    /** How many times 移除 was pressed: each time, the focus goes to 選擇截圖. */
    var removals by mutableStateOf(0)
        private set
    var sending by mutableStateOf(false)
        private set

    /** The sentence above 送出 (a key of app.json), or none. */
    var problem by mutableStateOf<String?>(null)
        private set

    /** Opened with a request ID: its sentence under the box's note. */
    var requestNote by mutableStateOf(false)
        private set

    /** The server kept it: the form is replaced by feedback.received. */
    var received by mutableStateOf(false)
        private set

    /** The form, empty, or with [requestId]'s line first (design/copy/app.md, "從過卡出錯的畫面打開時"). */
    fun open(requestId: String?) = reset(Feedback.firstLine(requestId, app.say("feedback.request_line")) ?: "")

    /** The form closed: nothing of it is kept, and what comes back for it is dropped. */
    fun close() = reset("")

    /** An empty form, its box beginning with [first]; what comes back for the form before is dropped. */
    private fun reset(first: String) {
        opened++
        text = TextFieldValue(first, TextRange(first.length))
        email = ""
        cells = Cells()
        sending = false
        problem = null
        requestNote = first.isNotEmpty()
        received = false
    }

    fun type(value: TextFieldValue) {
        text = value
        // The sentence of a text over the limit is shown as soon as it is, and goes as soon as it is not.
        if (Feedback.tooLong(value.text)) problem = "feedback.too_long" else if (problem == "feedback.too_long") problem = null
    }

    fun typeEmail(value: String) {
        email = value.filter { it != '\n' }
        if (problem == "feedback.email_invalid") problem = null
    }

    /** How many more screenshots can be chosen now. */
    val room: Int get() = if (sending) 0 else cells.room

    val canSend: Boolean get() = !sending && cells.ready && Feedback.sendable(text.text)

    /**
     * What the photo picker gave back: a cell each, 處理中, each made anew in turn and its cell then made, or taken away if
     * it cannot be attached; the sentence of the first that is not (those over the three are after the others).
     */
    fun picked(uris: List<Uri>) {
        if (uris.isEmpty()) return
        problem = null
        val taken = uris.take(maxOf(0, room))
        if (uris.size > taken.size) problem = "feedback.screenshots_most"
        if (taken.isEmpty()) return
        val ids = taken.map { nextCell++ }
        cells = cells.adding(ids)
        val at = opened
        // Of the ones taken, one not attached already: its sentence stays, whatever comes after.
        var failed = false
        for ((id, uri) in ids.zip(taken)) {
            worker.execute {
                val m = make(uri)
                val made = (m as? Screenshots.Made.Shot)?.let { s -> thumbnail(s.shot)?.let { Attached(s.shot, it) } }
                main.post {
                    if (at != opened) return@post
                    cells = cells.made(id, made)
                    if (made == null && !failed) {
                        failed = true
                        problem = if (m == Screenshots.Made.NotPicture) "feedback.screenshot_type" else "feedback.screenshot_too_large"
                    }
                }
            }
        }
    }

    /** 移除 of the cell of [id]: it goes, and the focus goes to 選擇截圖. */
    fun remove(id: Long) {
        if (sending) return
        cells = cells.without(id)
        problem = null
        removals++
    }

    fun submit() {
        if (!canSend) return
        if (!Feedback.emailOk(email)) {
            problem = "feedback.email_invalid"
            return
        }
        problem = null
        sending = true
        val message = text.text
        val request = Feedback.request(message, email, device, cells.made.map { it.shot }, boundary())
        val at = opened
        worker.execute {
            val refused = send(request)
            main.post {
                if (at != opened) return@post
                sending = false
                if (refused == null) {
                    received = true
                } else {
                    problem = Feedback.sentenceOf(refused.status, refused.code, message)
                }
            }
        }
    }
}

/**
 * A cell of the row of screenshots chosen (design/copy/feedback.md, "選好的截圖"): a square on the soft grey, framed in a
 * line; 處理中 in its middle until the screenshot is made anew, then the thumbnail of what is sent, whole, as large as fits
 * inside the frame (the grey showing on two sides), and 移除 under it. Read as 截圖 [number] and 移除截圖 [number]; a
 * press on the thumbnail does nothing.
 */
@Composable
private fun ShotCell(a: Copy, cell: Cells.Cell<FeedbackModel.Attached>, number: Int, modifier: Modifier, remove: () -> Unit) = Column(modifier) {
    val shape = RoundedCornerShape(Type.radius)
    val made = cell.made
    Box(
        Modifier.fillMaxWidth().aspectRatio(1f).clip(shape).background(Colours.soft, shape).border(1.dp, Colours.line, shape).padding(1.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (made == null) {
            Small(a.say("feedback.making"), Modifier.testTag("feedback-making-$number"))
        } else {
            Image(made.thumbnail, a.say("feedback.screenshot", "number" to number), Modifier.fillMaxSize().testTag("feedback-shot-$number"), contentScale = ContentScale.Fit)
        }
    }
    if (made != null) {
        val told = a.say("feedback.remove_screenshot", "number" to number)
        BasicText(
            a.say("feedback.remove"),
            Modifier.fillMaxWidth().semantics { contentDescription = told }.clickable(role = Role.Button, onClick = remove)
                .defaultMinSize(minHeight = Type.minTarget).padding(vertical = 10.dp).testTag("feedback-remove-$number"),
            style = TextStyle(color = Colours.you, fontSize = 15.sp, fontWeight = Type.weightHeading, textDecoration = TextDecoration.Underline, textAlign = TextAlign.Center),
        )
    }
}

/**
 * How long a feedback is kept, above 送出 (feedback.md, "頁面"): the line of the 90 days, and under it a line that opens
 * to the two paragraphs of the letters and the AI company, the second's 隱私權說明 a link. Closed, only that line.
 */
@Composable
private fun Kept(a: Copy, privacy: () -> Unit) = Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
    // Kept when the screen turns, as the form's fields are.
    var open by rememberSaveable { mutableStateOf(false) }
    Small(a.say("feedback.kept"))
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.heightIn(min = Type.minTarget).padding(vertical = 10.dp).testTag("feedback-kept"),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Small(a.say("feedback.kept_more"), Modifier.weight(1f), colour = Colours.ink)
        Chevron(open)
    }
    if (open) {
        Small(a.say("feedback.kept_ai"))
        LinkInSentence(a.say("feedback.kept_yours", "privacy" to a.say("feedback.privacy")), a.say("feedback.privacy"), "feedback-privacy", small = true) { privacy() }
    }
}

/** A box framed in the grey of the card proof's fields (design/DESIGN.md, 無障礙). */
@Composable
private fun Framed(modifier: Modifier = Modifier, content: @Composable () -> Unit) =
    Box(modifier.fillMaxWidth().border(1.dp, Colours.mute, RoundedCornerShape(Type.radius)).padding(horizontal = 14.dp, vertical = 12.dp)) { content() }

private val fieldStyle = TextStyle(color = Colours.ink, fontSize = Type.sizeBody, lineHeight = Type.leadingBody)

/**
 * The feedback form (design/copy/app.md, "意見回饋"), top to bottom as the site's page; the bar at the top goes back to
 * where it was opened. [pick] opens the system's photo picker for up to that many pictures, which come back to
 * [FeedbackModel.picked]; [privacy] opens the site's privacy notice at its part on feedback.
 */
@Composable
internal fun FeedbackScreen(f: FeedbackModel, back: String, onBack: () -> Unit, pick: (most: Int) -> Unit, privacy: () -> Unit) {
    val a = f.app
    Page("feedback", { BackBar(a.say("test_site.mark"), back, onBack) }) {
        Title(a.say("feedback.title"))
        if (f.received) {
            Body(a.say("feedback.received"), Modifier.testTag("feedback-received"))
            return@Page
        }
        Body(a.say("feedback.intro"))
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Subhead(a.say("feedback.message"))
            Framed {
                BasicTextField(
                    f.text,
                    { f.type(it) },
                    Modifier.fillMaxWidth().heightIn(min = 160.dp).testTag("feedback-message"),
                    enabled = !f.sending,
                    textStyle = fieldStyle,
                    cursorBrush = SolidColor(Colours.ink),
                )
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                Small(a.say("feedback.count", "count" to Feedback.length(f.text.text)), Modifier.testTag("feedback-count"))
            }
            Small(a.say("feedback.message_note"))
            if (f.requestNote) Small(a.say("feedback.request_note"), Modifier.testTag("feedback-request-note"))
        }
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Subhead(a.say("feedback.email"))
            Framed {
                BasicTextField(
                    f.email,
                    { f.typeEmail(it) },
                    Modifier.fillMaxWidth().testTag("feedback-email"),
                    enabled = !f.sending,
                    singleLine = true,
                    textStyle = fieldStyle,
                    cursorBrush = SolidColor(Colours.ink),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
                )
            }
            Small(a.say("feedback.email_note"))
        }
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Subhead(a.say("feedback.screenshots"))
            val pickFocus = remember { FocusRequester() }
            // Focusable even on a touch screen, as a button is not, so that the focus can be moved to it after 移除.
            Button(a.say("feedback.pick"), Modifier.focusRequester(pickFocus).focusProperties { canFocus = f.room > 0 }.fillMaxWidth().testTag("feedback-pick"), enabled = f.room > 0) { pick(f.room) }
            // After 移除, once 選擇截圖 can be pressed again; not when the form is drawn anew (opened again, turned).
            var handled by remember { mutableStateOf(f.removals) }
            LaunchedEffect(f.removals) {
                if (f.removals != handled) {
                    handled = f.removals
                    pickFocus.requestFocus()
                }
            }
            Small(a.say("feedback.screenshots_note"))
            if (f.cells.cells.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    f.cells.cells.forEachIndexed { i, cell ->
                        // Known by the cell, not its place: one made or taken away leaves the others as they are.
                        key(cell.id) { ShotCell(a, cell, i + 1, Modifier.weight(1f)) { f.remove(cell.id) } }
                    }
                    // Fewer than three: the cells are as large, from the left.
                    repeat(Feedback.SCREENSHOTS_MOST - f.cells.cells.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
        // Above 送出; what is sent of the phone is not listed: the privacy page says it (app.md, "意見回饋").
        Kept(a, privacy)
        f.problem?.let { Problem(a.say(it), Modifier.testTag("feedback-problem"), ground = Colours.soft) }
        Actions {
            Button(if (f.sending) a.say("feedback.sending") else a.say("feedback.send"), Modifier.fillMaxWidth().testTag("feedback-send"), primary = true, enabled = f.canSend) { f.submit() }
        }
    }
}
