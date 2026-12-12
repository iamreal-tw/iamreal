package tw.iamreal.app.backend

import com.sun.net.httpserver.HttpServer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import tw.iamreal.app.faces.CardKey
import tw.iamreal.app.faces.PlayReceipt

class PurchaseSendTest {
    private val receipt = PlayReceipt("support.2027", "test-receipt")

    @Test
    fun `registering sends only the store token and product, separately from changing a face`() {
        withServer { backend, requests ->
            backend.registerPurchase(receipt)
            backend.cardFace(null, "face-permit", "support-27", receipt)
            backend.cardFace(CardKey("test-scope", "test-scoped-id"), "face-permit", "black-bear")

            val register = requests.poll(2, TimeUnit.SECONDS)!!
            assertEquals("/api/v1/purchases", register.target)
            assertFalse(register.hasCookie)
            assertEquals(mapOf("store" to "google", "credential" to receipt.token, "product_id" to receipt.productId), register.fields)

            val paid = requests.poll(2, TimeUnit.SECONDS)!!
            assertEquals("/api/v1/card-face", paid.target)
            assertEquals(mapOf("store" to "google", "credential" to receipt.token, "face_permit" to "face-permit", "face" to "support-27"), paid.fields)

            val free = requests.poll(2, TimeUnit.SECONDS)!!
            assertEquals(mapOf("scope_string" to "test-scope", "scoped_id" to "test-scoped-id", "face_permit" to "face-permit", "face" to "black-bear"), free.fields)
        }
    }

    @Test
    fun `retry after from a busy registration is available to the caller`() {
        withServer(status = 503, answer = """{"error":"busy"}""", retryAfter = "15") { backend, _ ->
            val error = assertThrows(ServerException::class.java) { backend.registerPurchase(receipt) }
            assertEquals("busy", error.code)
            assertEquals(15_000L, error.retryAfterMillis)
        }
    }

    private data class Request(val target: String, val fields: Map<String, Any>, val hasCookie: Boolean)

    private fun withServer(
        status: Int = 200,
        answer: String = """{"status":"active"}""",
        retryAfter: String? = null,
        run: (Backend, LinkedBlockingQueue<Request>) -> Unit,
    ) {
        val requests = LinkedBlockingQueue<Request>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            exchange.use {
                val fields = JSONObject(String(exchange.requestBody.readBytes(), Charsets.UTF_8))
                requests.add(Request(exchange.requestURI.toString(), fields.keys().asSequence().associateWith(fields::get), exchange.requestHeaders.containsKey("Cookie")))
                retryAfter?.let { exchange.responseHeaders.add("Retry-After", it) }
                val response = answer.toByteArray()
                exchange.sendResponseHeaders(status, response.size.toLong())
                exchange.responseBody.write(response)
            }
        }
        server.start()
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            run(Backend(origin, origin), requests)
        } finally {
            server.stop(0)
        }
    }
}
