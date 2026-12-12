package tw.iamreal.app.backend

import org.json.JSONObject
import tw.iamreal.app.feedback.Feedback
import tw.iamreal.app.faces.CardKey
import tw.iamreal.app.faces.FaceServer
import tw.iamreal.app.faces.PlayReceipt
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import java.net.URL

/**
 * The requests of a card proof (docs/api/card-proof.md): the server's API
 * on [site], and the CRL archive on [data] (ADR-0027). The two origins are
 * the build's (Target.kt); nothing a server answers changes them.
 *
 * No request carries a cookie. Of the phone, only the counts ([count]) and
 * the submission carry anything: the card proof device ID, and in a count
 * the system's version, the app's and the phone's model, and a failure as a
 * code of the table (spec/counts.md; ADR-0032, ADR-0039). A feedback
 * ([feedback]) carries what the cardholder wrote and chose, and the same
 * three values of the phone; no ID (ADR-0041). The two of the home screen
 * ([cardPage], [cardImage]) and the preview of a face ([facePreview]) carry
 * the short ID of the island proof, in the body; choosing a face
 * ([cardFace]) carries the card's scoped ID and its permit, in the body.
 * An answer is the
 * bytes of its body as they came; the core reads them. Every call blocks:
 * for a background thread.
 */
class Backend(private val site: String, private val data: String) : FaceServer {
    /**
     * `GET /api/v1/config`: the body. With [start], `GET /api/v1/config?start`: the one request of a card proof's start, which
     * the server counts against its site-wide limit (docs/api/card-proof.md, ADR-0026).
     */
    fun config(start: Boolean = false): ByteArray = request("GET", if (start) "$site/api/v1/config?start" else "$site/api/v1/config", null, API_TIMEOUT_MS, MAX_ANSWER)

    /** `POST /api/v1/card-state` with [body], the core's: the body of the answer. */
    fun cardState(body: ByteArray): ByteArray = request("POST", "$site/api/v1/card-state", body, API_TIMEOUT_MS, MAX_ANSWER)

    /**
     * `POST /api/v1/challenges`: the challenge, as the server issued it. Sent once more when the first went out and
     * the first line of an answer did not come (issue #404): the connection the app kept from an earlier
     * request may have gone dead while the cardholder was on steps 4 and 5, and asking again costs nothing but a
     * challenge the server issued for no one. The only request that is: a submission is never sent twice by itself.
     */
    fun challenge(): String {
        val answer = request("POST", "$site/api/v1/challenges", null, API_TIMEOUT_MS, MAX_ANSWER, again = true)
        return try {
            JSONObject(String(answer, Charsets.UTF_8)).getString("challenge")
        } catch (e: org.json.JSONException) {
            throw ServerException("malformed_response", 200, null)
        }
    }

    /**
     * `POST /api/v1/records` with [body], the core's: the body of the answer, which is a `201` and no other
     * status. A `201` is a record in the proof log whatever follows it (spec/records-response.md): a body that
     * does not arrive whole is no bytes, not a failure.
     */
    fun submit(body: ByteArray): ByteArray = request("POST", "$site/api/v1/records", body, API_TIMEOUT_MS, MAX_ANSWER, created = true)

    /**
     * `POST /api/v1/counts` with [body], the core's (`idc_count`). Its answer says nothing and is not read; a count that
     * does not get through is nobody's failure, and is not sent again.
     */
    fun count(body: ByteArray) {
        try {
            request("POST", "$site/api/v1/counts", body, API_TIMEOUT_MS, MAX_ANSWER)
        } catch (e: ServerException) {
            // Not taken, or not answered: the same.
        }
    }

    /**
     * `POST /api/v1/feedback` with [feedback] (docs/api/feedback.md): null when the server kept it (`204`); else why
     * not, the status 0 for no answer ([NETWORK]). Sent once: a feedback that may have gone out is not sent again by itself.
     */
    fun feedback(feedback: Feedback.Request): ServerException? = try {
        request("POST", "$site/api/v1/feedback", feedback.body, API_TIMEOUT_MS, MAX_ANSWER, contentType = feedback.contentType)
        null
    } catch (e: ServerException) {
        e
    }

    /**
     * `POST /api/v1/card-page`: what the card page of [shortId] says now (the body of the answer). Only once a card
     * proof is done on this phone or the card's face changed, when the cardholder pulls down the home screen, and when
     * the page of faces asks the day's records: the short ID in the body, never in the address (ADR-0016).
     */
    override fun cardPage(shortId: String): ByteArray =
        request("POST", "$site/api/v1/card-page", JSONObject().put("short_id", shortId).toString().toByteArray(), API_TIMEOUT_MS, MAX_ANSWER)

    /** The public display setting for this username. The request contains only the account. */
    fun accountDisplay(account: String): OwnerDisplay = try {
        val body = JSONObject().put("account", account).toString().toByteArray()
        OwnerDisplay.read(request("POST", "$site/api/v1/account-display", body, 3_000, MAX_ANSWER))
    } catch (_: ServerException) {
        OwnerDisplay.Unavailable
    }

    /** `POST /api/v1/card-image`: the image of the link preview of the card of [shortId] and [ordinal], a PNG; the two in the body. */
    override fun cardImage(shortId: String, ordinal: Long): ByteArray =
        request("POST", "$site/api/v1/card-image", JSONObject().put("short_id", shortId).put("ordinal", ordinal).toString().toByteArray(), API_TIMEOUT_MS, MAX_IMAGE)

    /** `GET /api/v1/faces`: the list of faces, the body of the answer. */
    override fun faces(): ByteArray = request("GET", "$site/api/v1/faces", null, API_TIMEOUT_MS, MAX_ANSWER)

    /** `POST /api/v1/face-preview`: the card of [shortId] drawn with [face], a PNG; the two in the body, never in the address (ADR-0039). */
    override fun facePreview(shortId: String, face: String): ByteArray =
        request("POST", "$site/api/v1/face-preview", JSONObject().put("short_id", shortId).put("face", face).toString().toByteArray(), API_TIMEOUT_MS, MAX_IMAGE)

    /**
     * `POST /api/v1/card-face`: [face] chosen with [permit]; the body of the answer. With [card], the card proof's own, the
     * request names it; without (the permit the phone kept: it keeps no scoped ID), the permit and the face alone, which
     * a site that signs its permits takes (#907).
     */
    override fun cardFace(card: CardKey?, permit: String, face: String, purchase: PlayReceipt?): ByteArray = request(
        "POST", "$site/api/v1/card-face",
        JSONObject().apply {
            card?.let { put("scope_string", it.scopeString).put("scoped_id", it.scopedId) }
            purchase?.let { put("store", "google").put("credential", it.token) }
            put("face_permit", permit).put("face", face)
        }.toString().toByteArray(),
        API_TIMEOUT_MS, MAX_ANSWER,
    )

    /** Register a completed Play purchase independently of any card or permit. The server acknowledges it in Play. */
    fun registerPurchase(purchase: PlayReceipt) {
        val body = JSONObject().put("store", "google").put("credential", purchase.token).put("product_id", purchase.productId)
        val answer = request("POST", "$site/api/v1/purchases", body.toString().toByteArray(), API_TIMEOUT_MS, MAX_ANSWER)
        if (runCatching { JSONObject(String(answer, Charsets.UTF_8)).optString("status") }.getOrNull() != "active") {
            throw ServerException(NETWORK, 0, null)
        }
    }

    /** A face's thumbnail, by the path the list gives (`/face-img/…`): a PNG, the same for every card. */
    fun thumbnail(path: String): ByteArray {
        require(path.startsWith("/face-img/") && ".." !in path)
        return request("GET", "$site$path", null, API_TIMEOUT_MS, MAX_IMAGE)
    }

    /** The index of the CRL archive, `crl/index.jsonl`. */
    fun crlIndex(): ByteArray = request("GET", "$data/crl/index.jsonl", null, FILE_TIMEOUT_MS, MAX_INDEX)

    /** A file of the CRL archive, by the SHA-256 the core chose from the index. */
    fun crl(sha256: String): ByteArray {
        require(sha256.length == 64 && sha256.all { it in '0'..'9' || it in 'a'..'f' })
        return request("GET", "$data/crl/$sha256.crl", null, FILE_TIMEOUT_MS, MAX_CRL)
    }

    /**
     * [again]: a request that went out and got no first line of an answer is made once more. The system's client has
     * dropped the connection that failed, so the second goes on another: a new one, unless it kept a second one to the server.
     */
    private fun request(method: String, url: String, body: ByteArray?, timeoutMs: Int, most: Int, created: Boolean = false, again: Boolean = false, contentType: String = "application/json"): ByteArray =
        try {
            once(method, url, body, timeoutMs, most, created, contentType)
        } catch (e: Unanswered) {
            if (!again) throw ServerException(NETWORK, 0, null)
            try {
                once(method, url, body, timeoutMs, most, created, contentType)
            } catch (e: Unanswered) {
                throw ServerException(NETWORK, 0, null)
            }
        }

    /** The request went out, or may have, and the first line of an answer did not come: the connection was closed, or the time limit ran out. */
    private class Unanswered : Exception()

    private fun once(method: String, url: String, body: ByteArray?, timeoutMs: Int, most: Int, created: Boolean, contentType: String): ByteArray {
        val connection = try {
            URL(url).openConnection() as HttpURLConnection
        } catch (e: IOException) {
            throw ServerException(NETWORK, 0, null)
        }
        try {
            connection.requestMethod = method
            connection.connectTimeout = timeoutMs
            connection.readTimeout = timeoutMs
            // In place of Android's own, which names the phone's model and its version of Android.
            connection.setRequestProperty("User-Agent", USER_AGENT)
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            if (method == "POST") {
                connection.doOutput = true
                if (body != null) connection.setRequestProperty("Content-Type", contentType)
                connection.setFixedLengthStreamingMode(body?.size ?: 0)
            }
            // Up to the answer's first line. A connection kept from an earlier request may be one the server, or something on the
            // way, has closed: the request then goes out and nothing comes back, at once or when the time limit runs out. The
            // body is sent as it is written and not kept, so the system's own client does not send it again by itself
            // (AOSP's external/okhttp, StreamAllocation.recover). Where in these calls that client fails for such a connection
            // is its own affair, so they are taken together; only a server that could not be connected to at all is told
            // apart, by what the system says of it: then nothing was sent.
            val status = try {
                if (method == "POST") connection.outputStream.use { if (body != null) it.write(body) }
                connection.responseCode
            } catch (e: ConnectException) {
                throw ServerException(NETWORK, 0, null)
            } catch (e: UnknownHostException) {
                throw ServerException(NETWORK, 0, null)
            } catch (e: NoRouteToHostException) {
                throw ServerException(NETWORK, 0, null)
            } catch (e: IOException) {
                throw Unanswered()
            }
            val requestId = connection.getHeaderField("X-Request-Id")?.takeIf { id -> id.length in 1..64 && id.all { it.isLetterOrDigit() || it == '-' } }
            if (status !in 200..299) {
                val retryAfter = connection.getHeaderField("Retry-After")?.toLongOrNull()
                    ?.takeIf { it in 0..Long.MAX_VALUE / 1_000 }?.coerceAtLeast(1)?.times(1_000)
                throw failure(status, requestId, retryAfter) { connection.errorStream }
            }
            if (created) {
                // Another 2xx is not a record made: like a refusal, by the code its body names.
                if (status != 201) throw failure(status, requestId) { connection.inputStream }
                return try {
                    read(connection.inputStream, most)
                } catch (e: IOException) {
                    ByteArray(0)
                }
            }
            return read(connection.inputStream, most)
        } catch (e: IOException) {
            throw ServerException(NETWORK, 0, null)
        } finally {
            connection.disconnect()
        }
    }

    private fun failure(status: Int, requestId: String?, retryAfterMillis: Long? = null, body: () -> java.io.InputStream?): ServerException {
        val answer = try {
            body()?.let { JSONObject(String(read(it, MAX_ANSWER), Charsets.UTF_8)) }
        } catch (e: Exception) {
            null
        }
        val code = runCatching { answer?.getString("error") }.getOrNull()
            ?.takeIf { c -> c.length in 1..40 && c.all { it in 'a'..'z' || it == '_' } } ?: "http_$status"
        val proofUntrusted = code == "paused" && answer?.opt("pause_reason") == "proof_untrusted"
        return ServerException(code, status, requestId, proofUntrusted, retryAfterMillis)
    }

    /** The whole body, or an [IOException] for one longer than [most] bytes. */
    private fun read(stream: java.io.InputStream, most: Int): ByteArray = stream.use {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val n = it.read(buffer)
            if (n < 0) break
            if (out.size() + n > most) throw IOException()
            out.write(buffer, 0, n)
        }
        out.toByteArray()
    }

    companion object {
        /** What every request calls itself: the same for every phone and every version of the app. */
        const val USER_AGENT = "iamreal"

        /** The code of a request that got no answer: no connection, a time limit, a body cut short or too long. */
        const val NETWORK = "network"

        // The time limits of web/src/api.ts: a small JSON answer, and a file of the CRL archive.
        private const val API_TIMEOUT_MS = 30_000
        private const val FILE_TIMEOUT_MS = 5 * 60_000

        // The most the app reads of an answer: a JSON answer; the index; a CRL (G2's is 16.9 MB); a card's image.
        private const val MAX_ANSWER = 1 shl 20
        private const val MAX_INDEX = 16 shl 20
        private const val MAX_CRL = 64 shl 20

        // A card's image: 1200 by 630 pixels, the picture of its face under the words.
        private const val MAX_IMAGE = 4 shl 20
    }
}

/**
 * The server answered with an error, or did not answer ([Backend.NETWORK]).
 * [code] is the server's error code, or `http_<status>` when it sent none;
 * [requestId] the answer's `X-Request-Id`, which the screen shows next to
 * the error (docs/api/card-proof.md).
 */
class ServerException(
    val code: String,
    val status: Int,
    val requestId: String?,
    val proofUntrusted: Boolean = false,
    val retryAfterMillis: Long? = null,
) : Exception(code) {
    /**
     * The server turned the request away as too many: rate limited (`429`), or the proof log overloaded or too many card proofs
     * starting (`503` `busy`). The same request can be sent again later (docs/api/card-proof.md, "Rules for every endpoint").
     */
    val tooMany: Boolean get() = status == 429 || (status == 503 && code == "busy")
}
