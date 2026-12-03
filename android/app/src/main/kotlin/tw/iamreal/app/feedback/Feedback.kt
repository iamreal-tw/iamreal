package tw.iamreal.app.feedback

import org.json.JSONObject
import tw.iamreal.app.core.DeviceCore
import java.io.ByteArrayOutputStream

/**
 * One feedback as the app sends it to `POST /api/v1/feedback` (docs/api/feedback.md; ADR-0041): what the
 * cardholder wrote, the email if one was written, the device's fields, and the screenshots made anew on the
 * phone ([Remake]). The rules here are the server's (worker/src/feedback.ts), so that what it would refuse is
 * said before it is sent; the server checks them all again.
 *
 * Nothing else goes with it: no card proof device ID, attempt ID, request ID or visit ID (ADR-0041, "不和過卡連起來").
 * A request ID is in the text only, where the cardholder sees it and can delete it ([firstLine]).
 */
object Feedback {
    /** The longest text, in Unicode code points. */
    const val MESSAGE_MOST = 4_000

    /** The longest email. */
    const val EMAIL_MOST = 254

    /** The most screenshots, and the largest one, in bytes. */
    const val SCREENSHOTS_MOST = 3
    const val SCREENSHOT_MOST_BYTES = 1_048_576

    /** The longest side of a screenshot, in pixels. */
    const val SCREENSHOT_LONG_SIDE = 2_000

    /** A request ID the text may begin with (design/copy/feedback.md, "從過卡出錯的畫面打開時"). */
    private val REQUEST_ID = Regex("[0-9a-f]{1,64}")

    /** Something before an `@` and something after it, no space, control character or format character (a zero width one). The server refuses a few more that cannot be seen (docs/api/feedback.md). */
    private val EMAIL = Regex("[^@\\p{Cntrl}\\p{Cf}\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+@[^@\\p{Cntrl}\\p{Cf}\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+")

    /** How many characters [text] is, as the page counts them: a Chinese character, a letter and a punctuation mark are one each. */
    fun length(text: String): Int = text.codePointCount(0, text.length)

    fun tooLong(text: String): Boolean = length(text) > MESSAGE_MOST

    /** Not only white space, as JavaScript's `trim` takes it. */
    private fun written(text: String): Boolean = text.any { !it.isWhitespace() && it != '\uFEFF' }

    /** Whether the feedback can be sent as it is: a text, not over [MESSAGE_MOST]. */
    fun sendable(text: String): Boolean = written(text) && !tooLong(text)

    /** No email, or one in the server's form. */
    fun emailOk(email: String): Boolean = email.isEmpty() || (length(email) <= EMAIL_MOST && EMAIL.matches(email))

    /**
     * What the box begins with, opened from a card proof that stopped with [requestId]: [line] (`feedback.request_line`)
     * with the ID in it, and an empty line under it. Null for none, or for one not of the form, which is as none.
     */
    fun firstLine(requestId: String?, line: String): String? =
        requestId?.takeIf { REQUEST_ID.matches(it) }?.let { line.replace("{request_id}", it) + "\n\n" }

    /** The sentence (a key of design/copy/app.json) of an answer that is not `204`; [status] 0 for none. */
    fun sentenceOf(status: Int, code: String?, text: String): String = when {
        status == 0 -> "feedback.network"
        // Too large: the text, when it is over the limit; else a screenshot.
        code == "too_large" -> if (tooLong(text)) "feedback.too_long" else "feedback.screenshot_too_large"
        code == "rate_limited" -> "feedback.rate_limited"
        code == "full_today" -> "feedback.full_today"
        // `malformed` too: the page's sentence for it has the page reloaded, which an app has no way to (design/copy/app.md, "意見回饋").
        else -> "feedback.other"
    }

    /** A screenshot made anew: its bytes, and their type, `image/png` or `image/jpeg`. */
    class Shot(val bytes: ByteArray, val type: String)

    /** A request's body and its `Content-Type`. */
    class Request(val body: ByteArray, val contentType: String)

    /**
     * The request: the feedback's JSON alone, or with [shots] in a form of the two (`multipart/form-data`, RFC 7578),
     * the JSON a part with no file name, each screenshot a file of a name of no meaning (the server reads none).
     * [boundary] is the form's: random, so that no screenshot holds it.
     */
    fun request(text: String, email: String, device: Device, shots: List<Shot>, boundary: String): Request {
        val feedback = JSONObject()
        feedback.put("message", text)
        if (email.isNotEmpty()) feedback.put("email", email)
        for ((name, value) in device.fields) feedback.put(name, value)
        val json = feedback.toString().toByteArray(Charsets.UTF_8)
        if (shots.isEmpty()) return Request(json, "application/json")
        val out = ByteArrayOutputStream()
        fun line(s: String) = out.write("$s\r\n".toByteArray(Charsets.UTF_8))
        line("--$boundary")
        line("Content-Disposition: form-data; name=\"feedback\"")
        line("")
        out.write(json)
        line("")
        shots.forEachIndexed { i, shot ->
            line("--$boundary")
            line("Content-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot-${i + 1}\"")
            line("Content-Type: ${shot.type}")
            line("")
            out.write(shot.bytes)
            line("")
        }
        line("--$boundary--")
        return Request(out.toByteArray(), "multipart/form-data; boundary=$boundary")
    }

    /** The type a file is by its first bytes, as the server reads them: a PNG's signature, a JPEG's start, or null. */
    fun typeOf(head: ByteArray): String? {
        fun begins(vararg bytes: Int) = head.size > bytes.size && bytes.indices.all { head[it] == bytes[it].toByte() }
        return when {
            begins(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) -> "image/png"
            begins(0xff, 0xd8, 0xff) -> "image/jpeg"
            else -> null
        }
    }
}

/**
 * The device's fields of a feedback: the same values as the counts' (spec/counts.md; flow/Counts.kt), checked by the core
 * as it checks them for a count ([DeviceCore.feedbackDevice], `idc_feedback_device`): a version or a model not in its
 * format is left out; nothing is shortened or rewritten. No `os`: an app's counts have none, the client says it. One more
 * than the counts: [appBuild], the build number (`versionCode`), which tells apart two uploads of one day
 * (docs/api/feedback.md, "A build number").
 */
class Device(val client: String, appVersion: String, appBuild: String, osVersion: String, model: String) {
    /** The members sent, in spec/counts.md's order, the build number after the app's version. */
    val fields: List<Pair<String, String>> = run {
        val given = JSONObject()
        given.put("client", client)
        given.put("os_version", osVersion)
        given.put("app_version", appVersion)
        given.put("app_build", appBuild)
        given.put("model", model)
        val kept = JSONObject(String(DeviceCore.feedbackDevice(given.toString().toByteArray(Charsets.UTF_8)), Charsets.UTF_8))
        ORDER.filter { kept.has(it) }.map { it to kept.getString(it) }
    }

    private val kept = fields.toMap()
    val appVersion: String? = kept["app_version"]
    val appBuild: String? = kept["app_build"]
    val osVersion: String? = kept["os_version"]
    val model: String? = kept["model"]

    private companion object {
        /** spec/counts.md's order of these members, the build number after the app's version, as the core writes them. */
        val ORDER = listOf("client", "os_version", "app_version", "app_build", "model")
    }
}

/**
 * A screenshot made anew (ADR-0041, "回饋收什麼"): drawn again from its pixels alone and saved, so that nothing of
 * the file's EXIF (the place, the camera) is in it; no longer than [Feedback.SCREENSHOT_LONG_SIDE] on its long side;
 * no larger than [Feedback.SCREENSHOT_MOST_BYTES]. A PNG stays a PNG if it fits; else, and for a JPEG, it is a JPEG,
 * of a lower quality and then smaller until it fits. The same steps as the page's (worker/feedback/form.js).
 */
object Remake {
    /** A picture decoded from the file chosen: its size, and the picture drawn at a size and saved. */
    interface Picture {
        val width: Int
        val height: Int

        /** The picture drawn at [width] × [height] and saved as a PNG, or as a JPEG of [quality] (0 to 100) on white; null if it cannot be. */
        fun save(width: Int, height: Int, png: Boolean, quality: Int): ByteArray?
    }

    private const val ROUNDS = 6
    private const val SMALLER = 0.7
    private val QUALITIES = listOf(92, 85, 75, 60)

    /** [picture], of a file that is a PNG ([png]) or a JPEG, made anew; null if it does not fit even at its smallest. */
    fun anew(picture: Picture, png: Boolean): Feedback.Shot? {
        var scale = minOf(1.0, Feedback.SCREENSHOT_LONG_SIDE.toDouble() / maxOf(picture.width, picture.height))
        for (round in 0 until ROUNDS) {
            val w = maxOf(1, Math.round(picture.width * scale).toInt())
            val h = maxOf(1, Math.round(picture.height * scale).toInt())
            if (round == 0 && png) picture.save(w, h, true, 100)?.takeIf { it.size <= Feedback.SCREENSHOT_MOST_BYTES }?.let { return Feedback.Shot(it, "image/png") }
            for (quality in QUALITIES) {
                picture.save(w, h, false, quality)?.takeIf { it.size <= Feedback.SCREENSHOT_MOST_BYTES }?.let { return Feedback.Shot(it, "image/jpeg") }
            }
            scale *= SMALLER
        }
        return null
    }
}
