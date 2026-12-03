package tw.iamreal.app.feedback

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What the app sends as a feedback, and what it says before and after (docs/api/feedback.md; design/copy/app.md,
 * "意見回饋"; ADR-0041): the request's body, the device's fields, the request ID's line, the rules the server
 * would refuse it by, and how a screenshot is made anew.
 */
class FeedbackTest {
    private val device = Device("android", "2026.11.21", "1000042", "14", "SM-S918B")

    @Test
    fun `without screenshots the request is the feedback's JSON, the device's fields and nothing else`() {
        val r = Feedback.request("第 3 步一直轉圈。", "alice@example.com", device, emptyList(), "b")
        assertEquals("application/json", r.contentType)
        val sent = JSONObject(String(r.body, Charsets.UTF_8))
        assertEquals(setOf("message", "email", "client", "os_version", "app_version", "app_build", "model"), sent.keys().asSequence().toSet())
        assertEquals("第 3 步一直轉圈。", sent.getString("message"))
        assertEquals("alice@example.com", sent.getString("email"))
        assertEquals("android", sent.getString("client"))
        assertEquals("14", sent.getString("os_version"))
        assertEquals("2026.11.21", sent.getString("app_version"))
        assertEquals("1000042", sent.getString("app_build"))
        assertEquals("SM-S918B", sent.getString("model"))
    }

    @Test
    fun `no email written is no email member`() {
        val sent = JSONObject(String(Feedback.request("hi", "", device, emptyList(), "b").body, Charsets.UTF_8))
        assertFalse(sent.has("email"))
    }

    @Test
    fun `with screenshots it is a form of the feedback's JSON and each screenshot, in the order chosen`() {
        val shots = listOf(Feedback.Shot(byteArrayOf(1, 2), "image/png"), Feedback.Shot(byteArrayOf(3), "image/jpeg"))
        val r = Feedback.request("hi", "", Device("android", "dev", "2000000", "10", "sdk_gphone64_arm64"), shots, "XyZ")
        assertEquals("multipart/form-data; boundary=XyZ", r.contentType)
        val head = "--XyZ\r\nContent-Disposition: form-data; name=\"feedback\"\r\n\r\n"
        val tail = "\r\n" +
            "--XyZ\r\n" +
            "Content-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot-1\"\r\n" +
            "Content-Type: image/png\r\n\r\n" +
            "\u0001\u0002\r\n" +
            "--XyZ\r\n" +
            "Content-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot-2\"\r\n" +
            "Content-Type: image/jpeg\r\n\r\n" +
            "\u0003\r\n" +
            "--XyZ--\r\n"
        val body = String(r.body, Charsets.ISO_8859_1)
        assertTrue(body, body.startsWith(head) && body.endsWith(tail))
        // The JSON part: its members (the order of a JSONObject on this computer's JVM is not the phone's).
        val json = JSONObject(String(r.body.copyOfRange(head.length, r.body.size - tail.length), Charsets.UTF_8))
        assertEquals(mapOf("message" to "hi", "client" to "android", "os_version" to "10", "app_build" to "2000000", "model" to "sdk_gphone64_arm64"), json.keys().asSequence().associateWith { json.getString(it) })
    }

    @Test
    fun `a version or a model not in the counts' form is left out, not rewritten`() {
        assertEquals(listOf("client" to "android"), Device("android", "dev", "", "14 QPR1", "Alice's phone").fields)
        assertEquals(listOf("client" to "android", "os_version" to "10", "model" to "moto g(60)"), Device("android", "", "", "10", "moto g(60)").fields)
        assertNull(Device("android", "1.2.3.4.5", "", "", "").appVersion)
        assertNull(Device("android", "", "", "", "x".repeat(33)).model)
    }

    @Test
    fun `the build number is sent after the version, 1 to 7 digits, else left out`() {
        assertEquals(
            listOf("client" to "android", "os_version" to "14", "app_version" to "2026.11.30", "app_build" to "1000042", "model" to "SM-S918B"),
            Device("android", "2026.11.30", "1000042", "14", "SM-S918B").fields,
        )
        assertEquals("2000000", Device("android", "dev", "2000000", "", "").appBuild)
        for (wrong in listOf("12345678", "1.0", "-1", "")) assertNull(wrong, Device("android", "", wrong, "", "").appBuild)
    }

    @Test
    fun `a request ID of the form is the box's first line, an empty line under it`() {
        assertEquals("請求編號：3f9c2a7e5b1d4c80\n\n", Feedback.firstLine("3f9c2a7e5b1d4c80", "請求編號：{request_id}"))
        assertEquals("請求編號：${"a".repeat(64)}\n\n", Feedback.firstLine("a".repeat(64), "請求編號：{request_id}"))
    }

    @Test
    fun `a request ID not of the form is as none`() {
        for (id in listOf(null, "", "3F9C", "3f9c-2a7e", "a".repeat(65), "3f9c\n")) assertNull(id, Feedback.firstLine(id, "請求編號：{request_id}"))
    }

    @Test
    fun `the text is counted in characters, and is sent with something written and at most 4,000 of them`() {
        assertEquals(3, Feedback.length("島😀a"))
        assertTrue(Feedback.sendable("😀".repeat(4_000)))
        assertFalse(Feedback.sendable("😀".repeat(4_001)))
        assertTrue(Feedback.tooLong("a".repeat(4_001)))
        for (blank in listOf("", " ", "\n\n", "\u3000", "\u00a0\t", "\ufeff")) assertFalse("\"$blank\"", Feedback.sendable(blank))
    }

    @Test
    fun `an email is none, or something before an @ and something after it, with no space, control or format character`() {
        for (ok in listOf("", "alice@example.com", "a@b", "愛麗絲@例子.台灣")) assertTrue(ok, Feedback.emailOk(ok))
        for (bad in listOf("alice", "@example.com", "alice@", "a@b@c", "a b@c", "a@b\u0001", "a\u200b@b", "a@b\u202e", "a\udb40\udc61@b", "a\u3000@b", "a@${"b".repeat(253)}")) assertFalse(bad, Feedback.emailOk(bad))
        // 254 characters at most.
        assertTrue(Feedback.emailOk("a@${"b".repeat(252)}"))
    }

    @Test
    fun `each answer that is not 204 has its sentence`() {
        assertEquals("feedback.network", Feedback.sentenceOf(0, null, "hi"))
        assertEquals("feedback.screenshot_too_large", Feedback.sentenceOf(413, "too_large", "hi"))
        assertEquals("feedback.too_long", Feedback.sentenceOf(413, "too_large", "a".repeat(4_001)))
        assertEquals("feedback.rate_limited", Feedback.sentenceOf(429, "rate_limited", "hi"))
        assertEquals("feedback.full_today", Feedback.sentenceOf(503, "full_today", "hi"))
        assertEquals("feedback.other", Feedback.sentenceOf(400, "malformed", "hi"))
        assertEquals("feedback.other", Feedback.sentenceOf(500, "internal", "hi"))
        assertEquals("feedback.other", Feedback.sentenceOf(502, null, "hi"))
    }

    @Test
    fun `a file is a PNG or a JPEG by its first bytes, as the server reads it`() {
        assertEquals("image/png", Feedback.typeOf(byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)))
        assertEquals("image/jpeg", Feedback.typeOf(byteArrayOf(0xff.toByte(), 0xd8.toByte(), 0xff.toByte(), 0xe1.toByte())))
        // HEIC: `ftypheic` after its box's size.
        assertNull(Feedback.typeOf(byteArrayOf(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63)))
        assertNull(Feedback.typeOf(byteArrayOf(0xff.toByte(), 0xd8.toByte(), 0xff.toByte())))
        assertNull(Feedback.typeOf("<html>".toByteArray()))
    }

    /** A picture that saves to [bytes] bytes for each size, type and quality, and says what it was asked. */
    private class Fake(override val width: Int, override val height: Int, val bytes: (w: Int, h: Int, png: Boolean, quality: Int) -> Int) : Remake.Picture {
        val asked = mutableListOf<String>()

        override fun save(width: Int, height: Int, png: Boolean, quality: Int): ByteArray {
            asked += "${width}x$height ${if (png) "png" else "jpeg $quality"}"
            return ByteArray(bytes(width, height, png, quality))
        }
    }

    @Test
    fun `a PNG that fits stays a PNG, its long side at most 2,000`() {
        val p = Fake(1080, 2400) { _, _, _, _ -> 900_000 }
        val shot = Remake.anew(p, png = true)!!
        assertEquals("image/png", shot.type)
        assertEquals(listOf("900x2000 png"), p.asked)
    }

    @Test
    fun `a small picture is not made larger`() {
        val p = Fake(300, 200) { _, _, _, _ -> 10 }
        Remake.anew(p, png = false)
        assertEquals(listOf("300x200 jpeg 92"), p.asked)
    }

    @Test
    fun `a PNG too large is a JPEG, of a lower quality, then smaller, until it fits`() {
        val p = Fake(4000, 3000) { w, _, png, quality -> if (png) 5_000_000 else if (w == 1400 && quality == 75) 1_048_576 else 2_000_000 }
        val shot = Remake.anew(p, png = true)!!
        assertEquals("image/jpeg", shot.type)
        assertEquals(1_048_576, shot.bytes.size)
        assertEquals(listOf("2000x1500 png", "2000x1500 jpeg 92", "2000x1500 jpeg 85", "2000x1500 jpeg 75", "2000x1500 jpeg 60", "1400x1050 jpeg 92", "1400x1050 jpeg 85", "1400x1050 jpeg 75"), p.asked)
    }

    @Test
    fun `a picture that does not fit even at its smallest is none, after six sizes`() {
        val p = Fake(4000, 3000) { _, _, _, _ -> 1_048_577 }
        assertNull(Remake.anew(p, png = false))
        assertEquals(24, p.asked.size)
        assertEquals("336x252 jpeg 60", p.asked.last())
    }
}
