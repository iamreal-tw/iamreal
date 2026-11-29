package tw.iamreal.app.backend

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.feedback.Feedback
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * `POST /api/v1/feedback` (docs/api/feedback.md) from [Backend.feedback], against a server on this computer that answers
 * one request with bytes written by hand: what the request carries, and what each answer is to the screen.
 */
class FeedbackSendTest {
    /** What the server got: the request's head, its body. */
    private class Got(val head: String, val body: ByteArray)

    /** Answers the one request it gets with [answer]; [got] has what it got. Returns the site's address. */
    private fun server(answer: String, got: ArrayBlockingQueue<Got>): String {
        val socket = ServerSocket(0, 1, InetAddress.getLoopbackAddress())
        thread(isDaemon = true) {
            socket.use { s ->
                s.accept().use { c ->
                    val input = BufferedInputStream(c.getInputStream())
                    val head = StringBuilder()
                    while (!head.endsWith("\r\n\r\n")) {
                        val b = input.read()
                        if (b < 0) return@thread
                        head.append(b.toChar())
                    }
                    val length = Regex("(?i)content-length: *(\\d+)").find(head)?.groupValues?.get(1)?.toInt() ?: 0
                    val body = ByteArrayOutputStream()
                    repeat(length) { body.write(input.read()) }
                    got.add(Got(head.toString(), body.toByteArray()))
                    c.getOutputStream().write(answer.toByteArray())
                }
            }
        }
        return "http://127.0.0.1:${socket.localPort}"
    }

    private fun error(status: String, code: String): String {
        val body = """{"error":"$code"}"""
        return "HTTP/1.1 $status\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body"
    }

    private val request = Feedback.Request(byteArrayOf(1, 2, 3), "multipart/form-data; boundary=XyZ")

    @Test
    fun `the request is the body and its type, to the build's site, with no cookie and the app's own user agent`() {
        val got = ArrayBlockingQueue<Got>(1)
        val kept = Backend(server("HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n", got), "http://127.0.0.1:1").feedback(request)
        assertNull(kept)
        val g = got.poll(5, TimeUnit.SECONDS)!!
        assertTrue(g.head, g.head.startsWith("POST /api/v1/feedback HTTP/1.1\r\n"))
        assertTrue(g.head, g.head.contains("Content-Type: multipart/form-data; boundary=XyZ\r\n"))
        assertTrue(g.head, g.head.contains("User-Agent: iamreal\r\n"))
        assertTrue(g.head, !g.head.contains("Cookie", ignoreCase = true))
        assertArrayEquals(byteArrayOf(1, 2, 3), g.body)
    }

    @Test
    fun `a refusal is its status and its code`() {
        for ((status, code) in listOf("413 Payload Too Large" to "too_large", "429 Too Many Requests" to "rate_limited", "503 Service Unavailable" to "full_today", "400 Bad Request" to "malformed")) {
            val refused = Backend(server(error(status, code), ArrayBlockingQueue(1)), "http://127.0.0.1:1").feedback(request)!!
            assertEquals(status.substringBefore(" ").toInt(), refused.status)
            assertEquals(code, refused.code)
        }
    }

    @Test
    fun `no server is no answer`() {
        val closed = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        val none = Backend("http://127.0.0.1:$closed", "http://127.0.0.1:1").feedback(request)!!
        assertEquals(0, none.status)
        assertEquals(Backend.NETWORK, none.code)
    }
}
