package tw.iamreal.app.ui

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.feedback.Device
import tw.iamreal.app.feedback.Feedback
import tw.iamreal.app.feedback.Screenshots
import java.util.concurrent.Executors

/**
 * The feedback form (design/copy/app.md, "意見回饋"; ADR-0041): the same form as the site's page, sent to the same
 * endpoint ([Feedback]). What is written is in memory only, never stored, and is emptied when the form closes ([close])
 * and made anew when it opens ([open]). From a card proof that stopped, the request ID the screen showed is the text's first line, and
 * nothing else of the card proof goes with it.
 */
internal class FeedbackModel(
    /** design/copy/app.json. */
    val app: Copy,
    /** design/copy/card-proof.json: the `、` between the device's parts (confirm.platform_separator). */
    private val card: Copy,
    private val device: Device,
    /** Sends the request, blocking: null when it was kept ([tw.iamreal.app.backend.Backend.feedback]). */
    private val send: (Feedback.Request) -> ServerException?,
    /** Makes a screenshot anew, blocking ([Screenshots.make]). */
    private val make: (Uri) -> Screenshots.Made,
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

    /** The screenshots made anew, in the order chosen. */
    val shots = mutableStateListOf<Feedback.Shot>()

    /** How many chosen files are being made anew: until they are, the feedback is not sent. */
    var making by mutableStateOf(0)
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
        shots.clear()
        making = 0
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
    val room: Int get() = if (sending) 0 else Feedback.SCREENSHOTS_MOST - shots.size - making

    val canSend: Boolean get() = !sending && making == 0 && Feedback.sendable(text.text)

    /** What the photo picker gave back: each made anew in turn and listed; the sentence of the first that is not. */
    fun picked(uris: List<Uri>) {
        if (uris.isEmpty()) return
        problem = null
        val taken = uris.take(maxOf(0, room))
        val over = uris.size > taken.size
        if (taken.isEmpty()) {
            problem = "feedback.screenshots_most"
            return
        }
        making += taken.size
        val at = opened
        worker.execute {
            val made = taken.map(make)
            main.post {
                if (at != opened) return@post
                making -= taken.size
                var first: String? = null
                for (m in made) {
                    when (m) {
                        is Screenshots.Made.Shot -> shots.add(m.shot)
                        Screenshots.Made.NotPicture -> first = first ?: "feedback.screenshot_type"
                        Screenshots.Made.TooLarge -> first = first ?: "feedback.screenshot_too_large"
                    }
                }
                problem = first ?: if (over) "feedback.screenshots_most" else problem
            }
        }
    }

    fun remove(index: Int) {
        if (sending || index !in shots.indices) return
        shots.removeAt(index)
        problem = null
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
        val request = Feedback.request(message, email, device, shots.toList(), boundary())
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

    /** What is sent of the phone, as the form says it: `Android app、app 版本 2026.11.30、build 號碼 1000042、作業系統 Android 14、手機型號 SM-S918B`. */
    val deviceLine: String
        get() = listOfNotNull(
            app.say("feedback.client_android"),
            device.appVersion?.let { app.say("feedback.app_version", "app_version" to it) },
            device.appBuild?.let { app.say("feedback.app_build", "app_build" to it) },
            // No version, no part: as app.md has it, and as iOS writes it.
            device.osVersion?.let { app.say("feedback.os", "os" to "$ANDROID $it") },
            device.model?.let { app.say("feedback.model", "model" to it) },
        ).joinToString(card.say("confirm.platform_separator"))

    private companion object {
        /** The name of the system (design/copy/feedback.md, the table of names: `android`). */
        const val ANDROID = "Android"
    }
}

/** A box framed in ink, as the card proof's fields are. */
@Composable
private fun Framed(modifier: Modifier = Modifier, content: @Composable () -> Unit) =
    Box(modifier.fillMaxWidth().border(1.5.dp, Colours.ink, RoundedCornerShape(Type.radius)).padding(horizontal = 14.dp, vertical = 12.dp)) { content() }

private val fieldStyle = TextStyle(color = Colours.ink, fontSize = Type.sizeBody, lineHeight = Type.leadingBody)

/**
 * The feedback form (design/copy/app.md, "意見回饋"), top to bottom as the site's page; the bar at the top goes back to
 * where it was opened. [pick] opens the system's photo picker for up to that many pictures, which come back to
 * [FeedbackModel.picked]; [privacy] opens the site's privacy notice at its part on feedback.
 */
@Composable
internal fun FeedbackScreen(f: FeedbackModel, back: String, onBack: () -> Unit, pick: (most: Int) -> Unit, privacy: () -> Unit) {
    val a = f.app
    Page("feedback", { BackBar(back, onBack) }) {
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
            Button(a.say("feedback.pick"), Modifier.fillMaxWidth().testTag("feedback-pick"), enabled = f.room > 0) { pick(f.room) }
            Small(a.say("feedback.screenshots_note"))
            Small(a.say("feedback.screenshots_made"))
            Column(Modifier.fillMaxWidth()) {
                for (i in f.shots.indices) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        BasicText(a.say("feedback.screenshot", "number" to i + 1), Modifier.weight(1f).testTag("feedback-shot-${i + 1}"), style = fieldStyle)
                        TextButton(a.say("feedback.remove"), Modifier.testTag("feedback-remove-${i + 1}"), action = true) { f.remove(i) }
                    }
                    Rule()
                }
            }
        }
        Body(a.say("feedback.device", "device" to f.deviceLine), Modifier.padding(top = 8.dp).testTag("feedback-device"))
        Column(Modifier.fillMaxWidth()) {
            Small(a.say("feedback.who"))
            Link(a.say("feedback.privacy"), Modifier.testTag("feedback-privacy"), size = Type.sizeSmall) { privacy() }
        }
        f.problem?.let { Problem(a.say(it), Modifier.testTag("feedback-problem")) }
        Actions {
            Button(if (f.sending) a.say("feedback.sending") else a.say("feedback.send"), Modifier.fillMaxWidth().testTag("feedback-send"), primary = true, enabled = f.canSend) { f.submit() }
        }
    }
}
