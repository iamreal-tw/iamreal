package tw.iamreal.app.flow

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import tw.iamreal.app.card.Card
import tw.iamreal.app.card.CardConnection
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.PinSource
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.DeviceCoreException
import tw.iamreal.app.card.TapCancel
import tw.iamreal.app.ui.Copy
import tw.iamreal.app.ui.Messages
import tw.iamreal.app.ui.Ending
import tw.iamreal.app.ui.Purpose
import tw.iamreal.app.ui.asPressed
import java.io.File
import java.io.IOException
import java.time.LocalDate

/**
 * The PIN first, and the card held to the phone once (#1004): at the tap its certificate is checked, then it gets the PIN and signs the
 * scope string and the declaration code of a list decided before; the CRL is asked for after it, then the card's state, and the
 * confirmation sends the record without a card. Against the fake back end of [VectorCardProofFixture], with the card of spec/vectors/.
 */
class OneTapTest : VectorCardProofFixture() {
    private val alice = mapOf("threads" to "alice")
    private val states = "POST /api/v1/card-state"
    private val records = "POST /api/v1/records"
    private val today = declared.getString("challenge").substring(0, 10)

    @get:Rule
    val interruptedProofFiles = TemporaryFolder()

    @Test
    fun `the marker exists only in the calculation and is removed on return failure or cancellation`() {
        val directory = interruptedProofFiles.root
        val markerFile = File(directory, "proof-in-progress")
        val store = InterruptedProof(directory)
        for (outcome in listOf("done", "engine", "cancelled")) {
            val server = server()
            lateinit var attempt: CardProof
            attempt = flow(server, VectorCard(), interruptedProof = store, proofRequest = {
                assertEquals("proving\n", markerFile.readText())
                when (outcome) {
                    "engine" -> throw DeviceCoreException(DeviceCoreException.INTERNAL)
                    "cancelled" -> {
                        attempt.cancel()
                        assertFalse(markerFile.exists())
                        throw Stop("cancelled")
                    }
                    else -> declared.toString().toByteArray()
                }
            })
            attempt.connected()
            attempt.signBoth(typed(), alice, events)
            assertFalse(markerFile.exists())
            if (outcome == "done") {
                attempt.declare(object : CardProof.Events {
                    override fun done(item: CardProof.Item) {
                        if (item == CardProof.Item.PROVED) assertFalse(markerFile.exists())
                    }
                })
                assertTrue(server.lines.contains(records))
            } else {
                assertEquals(outcome, stopOf { attempt.declare(events) }.code)
                assertFalse(server.lines.contains(records))
            }
            assertFalse(InterruptedProof(directory).consume())
        }
    }

    @Test
    fun `marker IO follows secret cleanup and persistent IO errors leave the proof result alone`() {
        val directory = interruptedProofFiles.root
        val markerFile = File(directory, "proof-in-progress")
        for (outcome in listOf("done", "engine", "cancelled")) {
            val server = server()
            val card = VectorCard()
            val operations = mutableListOf<String>()
            lateinit var flow: CardProof
            var session = 0L
            val store = InterruptedProof(directory, remove = {
                assertFalse(flow.signed)
                assertFalse(flow.pinKept)
                val (scope, declaration) = requireNotNull(card.signedBytes)
                assertTrue(scope.all { it == 0.toByte() } && declaration.all { it == 0.toByte() })
                assertTrue(runCatching { DeviceCore.sessionCheckDate(session, now) }.isFailure)
                operations += "delete"
                false
            }, truncate = {
                operations += "truncate"
                throw IOException("test storage error")
            })
            flow = flow(server, card, interruptedProof = store, proofRequest = { handle ->
                session = handle
                assertEquals("proving\n", markerFile.readText())
                when (outcome) {
                    "engine" -> throw DeviceCoreException(DeviceCoreException.INTERNAL)
                    "cancelled" -> {
                        flow.cancel()
                        throw Stop("cancelled")
                    }
                    else -> declared.toString().toByteArray()
                }
            })
            flow.connected()
            flow.signBoth(typed(), alice, events)
            if (outcome == "done") {
                flow.declare(events)
                assertTrue(server.lines.contains(records))
            } else {
                assertEquals(outcome, stopOf { flow.declare(events) }.code)
                assertFalse(server.lines.contains(records))
            }
            assertEquals(listOf("delete", "truncate"), operations)
            assertTrue(markerFile.delete())
        }
    }

    /** The card's state with [account] on Threads, last signed 10 days before the vectors' day. */
    private fun stateWith(account: String, more: String = "") =
        """{"last_card_proof":"${LocalDate.parse(today).minusDays(10)}","proofs_on_last_date":1,"daily_limit":3,"platforms":{"threads":{"current":"$account","last_declared":"$account","switch_count":0}$more},"count":137}"""

    /** The vectors' card, whose answer to the PIN is [refusal]'s, when it gives one. [accepts]: whether it says it took a PIN. */
    private inner class Answering(private val accepts: Boolean = true, private val refusal: () -> CardException?) : Card {
        val inner = VectorCard()

        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { c ->
            use(object : CardConnection by c {
                override val pinAccepted get() = accepts

                override fun signTwo(first: ByteArray, second: ByteArray, pin: PinSource): Pair<ByteArray, ByteArray> {
                    refusal()?.let { throw it }
                    return c.signTwo(first, second, pin)
                }

                override fun sign(message: ByteArray, pin: PinSource): ByteArray {
                    refusal()?.let { throw it }
                    return c.sign(message, pin)
                }
            })
        }
    }

    @Test
    fun `a redacted current discards both signatures before proving or submitting the remembered account`() {
        val commitment = """{"commitment":"${"ab".repeat(32)}"}"""
        val elsewhere = ""","elsewhere":{"current":$commitment,"last_declared":$commitment,"switch_count":0}"""
        var threadsStop: Map<String, String>? = null
        // Redacted: Threads, a platform the app does not know, both, and both in an answer that cannot be read.
        for (platform in listOf("threads", "elsewhere", "both", "unreadable")) {
            val server = server()
            val state = when (platform) {
                "threads" -> stateWith("alice")
                "elsewhere" -> stateWith("alice", elsewhere)
                "both" -> stateWith("alice", elsewhere)
                // A commitment is lowercase.
                else -> stateWith("alice", elsewhere.replace("ab", "AB"))
            }.let { if (platform == "elsewhere") it else it.replace("\"alice\"", commitment) }
            server.answers = { request, _ -> if (request == states) Answer(200, state) else null }
            val card = VectorCard()
            val f = flow(server, card)
            f.connected()
            val pin = typed()
            val stop = stopOf { f.signBoth(pin, alice, events) }
            val code = mapOf("threads" to "redacted_current", "unreadable" to "server").getOrDefault(platform, "unknown_redacted_platform")
            assertEquals(code, stop.code, platform)
            when (platform) {
                "threads" -> threadsStop = stop.values
                // The Threads the core read, for hiding the receipt: the card and the switches left, as when only Threads is redacted.
                "both" -> assertEquals(requireNotNull(threadsStop), stop.values)
                // Nothing of Threads: the receipt stays as it is.
                "elsewhere" -> assertEquals(emptyMap<String, String>(), stop.values)
                else -> assertEquals(mapOf("code" to "malformed_response"), stop.values)
            }
            if (code == "unknown_redacted_platform") {
                val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
                assertEquals(copy.say("accounts.redacted_unknown"), Messages(copy).stop(stop, Messages.At.PIN))
            }
            assertEquals(1, server.lines.count { it == states })
            assertTrue(f.over && !f.signed && !f.pinKept)
            val (scope, declaration) = requireNotNull(card.signedBytes)
            assertTrue(listOf(scope, declaration, pin.bytes).all { bytes -> bytes.all { it == 0.toByte() } })
            assertEquals(0, proofRequests)
            assertFalse(recorded.events().contains("step:proved"))
            assertFalse(server.lines.contains(records))
        }
    }

    @Test
    fun `a new declaration after withdrawing a redacted account uses a switch`() {
        val server = server()
        val slot = JSONObject().put("current", JSONObject.NULL)
            .put("last_declared", JSONObject().put("commitment", "ab".repeat(32))).put("switch_count", 0)
        val state = JSONObject(stateWith("alice")).apply { getJSONObject("platforms").put("threads", slot) }
        server.answers = { request, _ -> if (request == states) Answer(200, state.toString()) else null }
        val flow = flow(server, VectorCard())
        flow.connected()
        val signed = flow.signBoth(typed(), alice, events)
        val row = requireNotNull(signed.consequence).rows.single()
        assertEquals("switch", row.kind)
        assertNull(row.previous)
        assertEquals(4, row.switchesLeft)
        flow.declare(events)
        assertEquals(1, proofRequests)
        assertEquals(1, server.lines.count { it == records })
    }

    @Test
    fun `each account of each card proof gets fresh randomness`() {
        val accounts = """[{"platform":"test-example","username":"alice"},{"platform":"threads","username":"alice"}]""".toByteArray()
        val salts = mutableSetOf<String>()
        val card = VectorCard()
        val draws = mutableListOf<ByteArray>()
        randomForCard = { bytes ->
            systemAccountRandom(bytes)
            draws += bytes.copyOf()
        }
        repeat(2) {
            draws.clear()
            val f = flow(server(), card)
            f.connected()
            // The fixture only has a signature for the fixed vector. Inspect the message at the card.
            runCatching { f.signBoth(typed(), mapOf("test-example" to "alice", "threads" to "alice"), events) }
            assertEquals(2, draws.size)
            val samples = draws.iterator()
            val expected = saltedAccounts(accounts) { samples.next().copyInto(it) }
            val code = DeviceCore.declarationCode(expected, declared.getString("challenge").toByteArray())
            org.junit.Assert.assertArrayEquals(code, card.declarationCodes[it])
            for (sample in draws) assertTrue(salts.add(hex(sample)))
            f.cancel()
        }
        assertEquals(4, salts.size)
    }

    @Test
    fun `a random source failure ends the flow before signing or sending`() {
        randomForCard = { throw java.security.ProviderException() }
        val server = server()
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        assertEquals("engine", stopOf { f.signBoth(typed(), alice, events) }.code)
        assertFalse(f.pinKept)
        assertEquals(0, card.pinsHanded)
        assertFalse(server.lines.contains(records))
    }

    @Test
    fun `the list the card signed is what is sent - one tap, one request for the card's state, one record, and no card after the confirmation`() {
        val server = server()
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        // Nothing is asked of the server for an account typed before the PIN.
        val before = server.lines.size
        assertEquals(listOf(true, false), listOf(f.inFormatBefore("threads", "alice"), f.inFormatBefore("threads", "Alice!")))
        assertEquals(before, server.lines.size)

        val signed = f.signBoth(typed(), alice, events)
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
        assertEquals(listOf("first"), signed.consequence?.rows?.map { it.kind })
        assertTrue(signed.sameList)
        assertNull(signed.blocked)
        // The card signed, and nothing but its state was asked: no record before the confirmation.
        assertEquals(listOf(1, 0), listOf(states, records).map { line -> server.lines.count { it == line } })
        assertTrue(f.pinKept)
        f.pinDone()

        val done = f.declare(events)
        assertEquals(listOf("threads" to "alice"), done.accounts)
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
        assertEquals(listOf(1, 1), listOf(states, records).map { line -> server.lines.count { it == line } })
    }

    @Test
    fun `the card proof given up at the confirmation - the signatures are gone, and no record is sent`() {
        val server = server()
        val f = flow(server, VectorCard())
        f.connected()
        f.signBoth(typed(), alice, events)
        f.cancel()
        assertFalse(f.signed)
        assertFalse(f.pinKept)
        stopOf { f.declare(events) }
        assertEquals(0, server.lines.count { it == records })
    }

    @Test
    fun `the tap before the server was asked - no card is asked for`() {
        val card = VectorCard()
        val f = flow(server(), card)
        assertEquals("state", stopOf { f.signBoth(typed(), alice, events) }.code)
        assertEquals(0, card.taps)
    }

    @Test
    fun `a PIN the card refuses ends the card proof at once, with the tries the card says are left`() {
        val refusals = listOf(
            CardException(CardException.Reason.PIN_INCORRECT, triesLeft = 2) to "2",
            CardException(CardException.Reason.PIN_INCORRECT, triesLeft = 1) to "1",
            CardException(CardException.Reason.PIN_INCORRECT) to null,
            // This PIN locked the card; a card that was locked before says no number.
            CardException(CardException.Reason.LOCKED, triesLeft = 0) to "0",
            CardException(CardException.Reason.LOCKED) to null,
        )
        for ((refusal, left) in refusals) {
            val what = "${refusal.reason} $left"
            val server = server()
            val card = Answering { refusal }
            val f = flow(server, card)
            f.connected()
            val stop = stopOf { f.signBoth(typed(), alice, events) }
            assertEquals(what, listOf("card", refusal.reason.name, left), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            // Over: the PIN is gone, the tap is not made again, and nothing that names the card went to the server.
            assertFalse(what, f.pinKept)
            assertFalse(what, f.signed)
            assertEquals(what, "state", stopOf { f.signBoth(typed(), alice, events) }.code)
            assertEquals(what, "測○○戶", f.maskedName)
            assertEquals(what, 1, card.inner.taps)
            assertEquals(what, 0, server.lines.count { it == states || it == records })
        }
        val said = recorded.events()
        assertEquals(listOf(3, 2), listOf("stop:pin_incorrect", "stop:card_locked").map { reason -> said.count { it == reason } })
    }

    @Test
    fun `a card that leaves is not a PIN the card refused - the tap is made again on the same card proof`() {
        // The card took the PIN and left: the tap again. It left while the PIN was on its way and never took one: the PIN is typed again.
        for ((accepts, reason) in listOf(true to CardException.Reason.DROPPED, false to CardException.Reason.PIN_MAYBE_SENT)) {
            val server = server()
            var leaves = true
            val card = Answering(accepts) { if (leaves) CardException(reason) else null }
            val f = flow(server, card)
            f.connected()
            val stop = stopOf { f.signBoth(typed(), alice, events) }
            assertEquals("$reason", listOf("card", reason.name, null), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            assertFalse("$reason", f.signed)
            leaves = false
            val signed = f.signBoth(typed(), alice, events)
            assertTrue("$reason", signed.sameList)
            assertEquals("$reason", 2, card.inner.taps)
            f.cancel()
        }
        assertTrue(recorded.events().none { it.startsWith("stop:") })
    }

    private val index = "GET /crl/index.jsonl"

    /** The requests, in order, that came while [run] ran. */
    private fun Server.during(run: () -> Unit): List<String> = lines.size.let { before ->
        run()
        lines.drop(before)
    }

    /** The vectors' card, showing [certificates] in place of its own at each tap that has one. */
    private inner class Showing(private val certificates: (tap: Int) -> ByteArray?, private val refusal: (tap: Int) -> CardException? = { null }) : Card {
        val inner = VectorCard()

        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { c ->
            val tap = inner.taps
            use(object : CardConnection by c {
                override val pinAccepted = true

                override fun readCertificates() = certificates(tap)?.let { listOf(it.copyOf()) } ?: c.readCertificates()

                override fun signTwo(first: ByteArray, second: ByteArray, pin: PinSource): Pair<ByteArray, ByteArray> {
                    refusal(tap)?.let { throw it }
                    return c.signTwo(first, second, pin)
                }
            })
        }
    }

    @Test
    fun `the server is asked before the PIN, the CRL after the card has signed, the card's state after every check`() {
        val server = server()
        val f = flow(server, VectorCard())
        assertEquals(listOf("GET /api/v1/config", "POST /api/v1/challenges"), server.during { f.connected() })
        val items = mutableListOf<CardProof.Item>()
        val panel = mutableListOf<CardProof.Tap?>()
        val asked = mutableListOf<Int>()
        val events = object : CardProof.Events {
            override fun done(item: CardProof.Item) {
                items += item
            }

            override fun tap(panel_: CardProof.Tap?) {
                panel += panel_
                asked += server.lines.size
            }
        }
        val before = server.lines.size
        assertEquals(listOf(index, "GET /crl/$crlSha256.crl", states), server.during { f.signBoth(typed(), alice, events) })
        assertEquals(listOf(CardProof.Item.CARD, CardProof.Item.CHECK, CardProof.Item.CRL), items)
        assertEquals(listOf(CardProof.Tap.WAITING, CardProof.Tap.READING, CardProof.Tap.SIGNING, CardProof.Tap.SIGNED, null), panel)
        assertEquals("nothing is asked of the server while the card is at the phone", List(5) { before }, asked)
        f.cancel()
    }

    @Test
    fun `a certificate that does not pass - the card gets no PIN, and nothing is asked of the server`() {
        // Another day by the phone's clock: the certificate is not valid yet, or no more. And a file that is no certificate.
        val cases = listOf(now - 20L * 365 * 86_400_000 to certificate, now + 20L * 365 * 86_400_000 to certificate, now to ByteArray(800) { 1 })
        for ((clock, shown) in cases) {
            val server = server()
            // The challenge is dated the day of the phone's clock: only the certificate stops this.
            val day = java.time.Instant.ofEpochMilli(clock).atOffset(java.time.ZoneOffset.ofHours(8)).toLocalDate()
            val challenge = day.toString() + declared.getString("challenge").drop(10)
            server.answers = { request, _ -> if (request == "POST /api/v1/challenges") Answer(200, """{"challenge":"$challenge"}""") else null }
            val card = Showing({ shown })
            val f = flow(server, card, clock = { clock })
            f.connected()
            val pin = typed()
            val items = mutableListOf<CardProof.Item>()
            var stop: Stop? = null
            val asked = server.during {
                stop = stopOf {
                    f.signBoth(pin, alice, object : CardProof.Events {
                        override fun done(item: CardProof.Item) {
                            items += item
                        }
                    })
                }
            }
            val what = "$day ${stop!!.values}"
            assertEquals(what, "certificate", stop!!.code)
            assertEquals(what, listOf(1, 0), listOf(card.inner.taps, card.inner.pinsHanded))
            assertEquals(what, emptyList<String>(), asked)
            assertEquals(what, listOf(CardProof.Item.CARD), items)
            assertTrue(what, f.over && !f.signed && pin.bytes.all { it == 0.toByte() })
        }
    }

    @Test
    fun `what the CRL stops after the card has signed - the signatures are gone, and no request names the card`() {
        for ((away, code) in listOf(index to "crl_unavailable", "GET /crl/$crlSha256.crl" to "crl_unavailable")) {
            val server = server()
            server.away(away, 503, "unavailable")
            val card = VectorCard()
            val f = flow(server, card)
            f.connected()
            val pin = typed()
            val stop = stopOf { f.signBoth(pin, alice, events) }
            assertEquals(away, listOf("crl", code), listOf(stop.code, stop.values["code"]))
            assertEquals(away, 1, card.pinsHanded)
            assertTrue(away, f.over && !f.signed && !f.pinKept && pin.bytes.all { it == 0.toByte() })
            assertEquals(away, 0, server.lines.count { it == states || it == records })
        }
    }

    @Test
    fun `a PIN a card accepted goes to that card only - another card is told so and gets none`() {
        val other = unhex(inputs.getJSONArray("cases").objects().first { unhex(it.getString("certificate")).let { c -> !c.contentEquals(certificate) } }.getString("certificate"))
        // The card left after it accepted the PIN; at the second tap another card is there, at the third the first one again.
        val card = Showing({ if (it == 2) other else null }) { if (it == 1) CardException(CardException.Reason.DROPPED) else null }
        val f = flow(server(), card)
        f.connected()
        val left = stopOf { f.signBoth(typed(), alice, events) }
        assertEquals(listOf("DROPPED", "true"), listOf(left.values["reason"], left.values["pin_accepted"]))
        assertEquals("other_card", stopOf { f.signBoth(typed(), alice, events) }.code)
        assertEquals("no PIN for it", 0, card.inner.pinsHanded)
        assertFalse(f.over)
        f.signBoth(typed(), alice, events)
        assertEquals(1, card.inner.pinsHanded)
        assertTrue(f.signed)
        f.cancel()
    }

    @Test
    fun `no card has accepted the PIN - whichever card comes next is checked by itself`() {
        // The certificate of the first card does not matter: the one that signs is checked, and is the one of the proof.
        val card = object : Card {
            val inner = VectorCard()
            var taps = 0
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                taps++
                if (taps > 1) return inner.tap(cancel, use)
                return use(object : CardConnection {
                    override val pinAccepted = false
                    override fun readCertificates() = listOf(unhex(inputs.getJSONArray("cases").objects().first { !unhex(it.getString("certificate")).contentEquals(certificate) }.getString("certificate")))
                    override fun sign(message: ByteArray, pin: PinSource): ByteArray = throw AssertionError("one tap")
                    override fun signTwo(first: ByteArray, second: ByteArray, pin: PinSource) = throw CardException(CardException.Reason.PIN_MAYBE_SENT)
                })
            }
        }
        val f = flow(server(), card)
        f.connected()
        assertEquals(CardException.Reason.PIN_MAYBE_SENT.name, stopOf { f.signBoth(typed(), alice, events) }.values["reason"])
        f.signBoth(typed(typing = 2), alice, events)
        assertEquals(listOf("threads" to "alice"), f.declare(events).accounts)
    }

    @Test
    fun `the signatures' time is over while the CRL is asked for - nothing that names the card is sent`() {
        val server = server()
        lateinit var f: CardProof
        val pin = typed()
        var held: Long? = null
        server.answers = { request, _ ->
            if (request == index) {
                held = f.heldFor()
                f.end(Stop("idle"))
            }
            null
        }
        f = flow(server, VectorCard())
        f.connected()
        stopOf { f.signBoth(pin, alice, events) }
        assertEquals("it runs from the tap", CardProof.IDLE_MS, held)
        assertTrue(!f.signed && pin.bytes.all { it == 0.toByte() })
        assertEquals(0, server.lines.count { it == states || it == records })
    }

    @Test
    fun `the app left while the CRL is asked for - the PIN is gone, and the card proof goes on with the signatures`() {
        val server = server()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        server.answers = { request, _ ->
            if (request == index) {
                f.forgetPin()
                seen = pin.bytes.toList()
            }
            null
        }
        f = flow(server, VectorCard())
        f.connected()
        f.signBoth(pin, alice, events)
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals(listOf(true, false), listOf(f.signed, f.pinKept))
        assertEquals(listOf("threads" to "alice"), f.declare(events).accounts)
    }

    @Test
    fun `another PIN typed after one the card took - not sent again by itself when the card leaves while it is on its way`() {
        var accepts = true
        var refusal: CardException? = CardException(CardException.Reason.DROPPED)
        val inner = VectorCard()
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { c ->
                use(object : CardConnection by c {
                    override val pinAccepted get() = accepts

                    override fun signTwo(first: ByteArray, second: ByteArray, pin: PinSource): Pair<ByteArray, ByteArray> {
                        refusal?.let { throw it }
                        return c.signTwo(first, second, pin)
                    }
                })
            }
        }
        val f = flow(server(), card)
        f.connected()
        assertEquals(CardException.Reason.DROPPED.name, stopOf { f.signBoth(typed(), alice, events) }.values["reason"])
        accepts = false
        refusal = CardException(CardException.Reason.PIN_MAYBE_SENT)
        // The same PIN: the card took it, so it only left.
        assertEquals(CardException.Reason.DROPPED.name, stopOf { f.signBoth(typed(), alice, events) }.values["reason"])
        // One character changed, whatever way the field was open again (取消 of the panel as the card signed, 上一步): nothing is known of it.
        assertEquals(CardException.Reason.PIN_MAYBE_SENT.name, stopOf { f.signBoth(typed("654321", typing = 2), alice, events) }.values["reason"])
        f.cancel()
    }

    @Test
    fun `a tap started in time takes no PIN when VERIFY is ready after the deadline`() {
        for (atReading in listOf(true, false)) {
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            val inner = VectorCard()
            var clock = now
            val card = object : Card {
                override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { connection ->
                    use(object : CardConnection by connection {
                        override fun readCertificates() = connection.readCertificates().also {
                            if (inner.taps == 2) clock = now + CardProof.IDLE_MS + if (atReading) 1 else -1
                        }

                        override fun sign(message: ByteArray, pin: PinSource): ByteArray {
                            // Cross after the flow has checked the card, with the screen's callback still pending.
                            clock = now + CardProof.IDLE_MS + 1
                            return connection.sign(message, pin)
                        }
                    })
                }
            }
            val flow = flow(server, card, clock = { clock }, forward = { clock })
            flow.connected()
            val typed = typed()
            flow.signBoth(typed, alice, events)
            flow.choose(mapOf("threads" to "bob"))
            clock += 269_000
            assertEquals("idle", stopOf { flow.signAgain(null, events) }.code)
            assertEquals(2, inner.taps)
            assertEquals(1, inner.pinsHanded)
            assertTrue(typed.gone)
            assertFalse(flow.pinKept)
            assertFalse(flow.signed)
        }
    }

    @Test
    fun `expiry clears private data before it notifies the screen`() {
        val card = VectorCard()
        val typed = typed()
        var clock = now
        var deadlineCallback: (() -> Unit)? = null
        var notified = 0
        val flow = flow(
            server(), card,
            clock = { clock },
            scheduleHeld = { _, look -> deadlineCallback = look },
            heldExpired = {
                assertTrue(typed.gone)
                assertFalse(it.pinKept)
                assertFalse(it.signed)
                notified++
            },
        )
        flow.connected()
        flow.signBoth(typed, alice, events)
        clock += CardProof.IDLE_MS
        requireNotNull(deadlineCallback).invoke()
        assertEquals(1, notified)
        assertNull(deadlineCallback)
    }

    @Test
    fun `ending a card proof wipes a retyped PIN before the queued tap runs`() {
        for (expires in listOf(true, false)) {
            val card = VectorCard()
            var clock = now
            val flow = flow(server(), card, clock = { clock })
            flow.connected()
            flow.signBoth(typed(), alice, events)
            flow.pinDone()
            flow.choose(mapOf("threads" to "bob"))

            val retyped = typed(typing = 2)
            val queued = flow.preparePinStep(retyped) { flow.signAgain(retyped, events) }
            assertFalse(retyped.gone)
            if (expires) {
                clock += CardProof.IDLE_MS
                assertTrue(flow.expireIfHeldTooLong())
            } else {
                flow.cancel()
            }

            assertTrue("expires=$expires: the queued PIN must be wiped before the worker runs", retyped.gone)
            assertTrue(retyped.bytes.all { it == 0.toByte() })
            stopOf(queued)
            assertEquals(1, card.pinsHanded)
        }
    }

    @Test
    fun `the flow wipes the retry PIN when the app leaves during VERIFY`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val inner = VectorCard()
        val typed = typed()
        lateinit var flow: CardProof
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { connection ->
                use(object : CardConnection by connection {
                    override fun sign(message: ByteArray, pin: PinSource): ByteArray {
                        val copy = pin.take { it }
                        // The handoff is complete and the fake has not returned VERIFY's answer.
                        assertTrue(copy.all { it == 0.toByte() })
                        assertFalse(typed.gone)
                        flow.forgetPin()
                        assertTrue(cancel.isCancelled)
                        assertTrue(typed.gone)
                        assertTrue(copy.all { it == 0.toByte() })
                        throw CardException(CardException.Reason.CANCELLED)
                    }
                })
            }
        }
        flow = flow(server, card)
        flow.connected()
        flow.signBoth(typed, alice, events)
        flow.choose(mapOf("threads" to "bob"))
        assertEquals("CANCELLED", stopOf { flow.signAgain(null, events) }.values["reason"])
        assertFalse(flow.pinKept)
        assertTrue(flow.signed)
        flow.cancel()
    }

    @Test
    fun `the card has another account - another list is chosen, and only then the card signs once more`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        val signed = f.signBoth(typed(), alice, events)
        // What the list the card signed does is said: whether it is what was pressed is the screen's to say.
        assertEquals(listOf("switch"), signed.consequence?.rows?.map { it.kind })
        assertTrue(signed.sameList)
        assertFalse(f.needsTap)
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)

        // The account as the card has it: not the list the card signed.
        assertEquals(listOf("refresh"), f.choose(mapOf("threads" to "bob")).rows.map { it.kind })
        assertTrue(f.needsTap)
        // Only the list the card signed is sent.
        assertEquals("state", stopOf { f.declare(events) }.code)
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
        f.signAgain(null, events)
        assertEquals(listOf(2, 2), listOf(card.taps, card.pinsHanded))
        assertFalse(f.needsTap)
        // Back to the list of the first tap: that one is no longer what the card signed last.
        f.choose(alice)
        assertTrue(f.needsTap)
        assertEquals(listOf(1, 0), listOf(states, records).map { line -> server.lines.count { it == line } })
        f.cancel()
    }

    @Test
    fun `the PIN dropped before another list is chosen - another tap needs it typed again`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        f.signBoth(typed(), alice, events)
        f.pinDone()
        f.choose(mapOf("threads" to "bob"))
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)
        assertEquals(1, card.taps)
        f.signAgain(typed(), events)
        assertEquals(listOf(2, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `another tap stopped - a PIN typed again is the field's to correct, the one kept since the first stays the flow's`() {
        for (retyped in listOf(true, false)) for (reason in listOf(CardException.Reason.CANCELLED, CardException.Reason.NO_TAP, CardException.Reason.DROPPED)) {
            val what = "$reason, typed again $retyped"
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var refusal: CardException? = null
            val card = Answering { refusal }
            val f = flow(server, card)
            f.connected()
            f.signBoth(typed(), alice, events)
            if (retyped) f.pinDone()
            f.choose(mapOf("threads" to "bob"))
            val pin = if (retyped) typed("654321", typing = 2) else null
            refusal = CardException(reason)
            assertEquals(what, reason.name, stopOf { f.signAgain(pin, events) }.values["reason"])
            assertEquals("$what: kept by the flow", !retyped, f.pinKept)
            if (pin != null) assertTrue("$what: the flow's copy is overwritten", pin.bytes.all { it == 0.toByte() })
            // The signatures are still there: the tap again, with the PIN as the field has it now.
            refusal = null
            f.signAgain(if (retyped) typed("123456", typing = 3) else null, events)
            assertFalse(what, f.needsTap)
            f.cancel()
        }
    }

    @Test
    fun `another tap stopped before it began - the PIN typed again for it is overwritten`() {
        for (why in listOf("state", "idle")) {
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var clock = now
            val card = VectorCard()
            val f = flow(server, card, clock = { clock })
            f.connected()
            f.signBoth(typed(), alice, events)
            f.pinDone()
            f.choose(mapOf("threads" to if (why == "state") "alice" else "bob"))
            if (why == "idle") clock += CardProof.IDLE_MS
            val pin = typed()
            assertEquals(why, stopOf { f.signAgain(pin, events) }.code)
            assertTrue("$why: the PIN is overwritten", pin.bytes.all { it == 0.toByte() })
            assertEquals("$why: no tap", 1, card.taps)
            f.cancel()
        }
    }

    @Test
    fun `an unknown card answer at another tap ends the card proof and drops the PIN and signatures`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        var refusal: CardException? = null
        val f = flow(server, Answering { refusal })
        val pin = typed()
        f.connected()
        f.signBoth(pin, alice, events)
        f.choose(mapOf("threads" to "bob"))
        refusal = CardException(CardException.Reason.OTHER)
        assertEquals(CardException.Reason.OTHER.name, stopOf { f.signAgain(null, events) }.values["reason"])
        assertFalse(f.signed)
        assertFalse(f.pinKept)
        assertTrue(pin.bytes.all { it == 0.toByte() })
        assertEquals("state", stopOf { f.signAgain(typed(), events) }.code)
        assertEquals(0, server.lines.count { it == records })
    }

    @Test
    fun `a submission with no answer can send the same record again without the card`() {
        val server = server()
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        f.signBoth(typed(), alice, events)
        server.disconnectNext = records
        assertEquals("network", stopOf { f.declare(events) }.values["code"])
        assertFalse(f.pinKept)
        assertFalse(f.signed)
        assertEquals(listOf("threads" to "alice"), f.resubmit().accounts)
        val bodies = server.requests.filter { it.first == records }.map { it.second }
        assertEquals(2, bodies.size)
        assertEquals(bodies[0], bodies[1])
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
    }

    @Test
    fun `no secure channel at another tap - the card proof is over, the PIN and the signatures gone`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        var refusal: CardException? = null
        val card = Answering { refusal }
        val f = flow(server, card)
        f.connected()
        f.signBoth(typed(), alice, events)
        f.choose(mapOf("threads" to "bob"))
        refusal = CardException(CardException.Reason.CHANNEL)
        assertEquals(CardException.Reason.CHANNEL.name, stopOf { f.signAgain(null, events) }.values["reason"])
        assertFalse(f.pinKept)
        assertFalse(f.signed)
        refusal = null
        assertEquals("state", stopOf { f.signAgain(typed(), events) }.code)
        assertEquals(0, server.lines.count { it == records })
    }

    @Test
    fun `an account on a platform the app does not know goes back into the list - not the list the card signed`() {
        val server = server()
        // The server offers a platform this app does not know, and the card has an account there (ADR-0019).
        val offered = config.replace("""{"platform":"threads"""", """{"platform":"elsewhere","display_name":"Elsewhere","username_format":"[a-z0-9._]{1,30}"},{"platform":"threads"""")
        assertTrue(offered != config)
        val state = stateWith("alice", ""","elsewhere":{"current":"alice.e","last_declared":"alice.e","switch_count":0}""")
        server.answers = { request, _ ->
            when (request) {
                "GET /api/v1/config" -> Answer(200, offered)
                states -> Answer(200, state)
                else -> null
            }
        }
        val f = flow(server, VectorCard())
        f.connected()
        val signed = f.signBoth(typed(), alice, events)
        assertEquals(listOf("elsewhere" to "alice.e", "threads" to "alice"), signed.consequence?.accounts?.sorted())
        assertFalse(signed.sameList)
        assertTrue(f.needsTap)
        assertEquals("state", stopOf { f.declare(events) }.code)
        assertEquals(0, server.lines.count { it == records })
        f.cancel()
    }

    @Test
    fun `a card that withdrew its account - getting one goes on, changing it is not what was pressed`() {
        val server = server()
        // The card declared @bob once, and declares nothing now: the record rules count another account as a switch all the same.
        val withdrawn = stateWith("bob").replace(""""current":"bob"""", """"current":null""")
        assertTrue(withdrawn != stateWith("bob"))
        server.answers = { request, _ -> if (request == states) Answer(200, withdrawn) else null }
        val f = flow(server, VectorCard())
        f.connected()
        val rows = f.signBoth(typed(), alice, events).consequence!!.rows
        assertEquals(listOf("switch" to null), rows.map { it.kind to it.current })
        assertEquals(listOf(true, false, false), listOf(Purpose.Get, Purpose.Switch, Purpose.Update).map { asPressed(it, Ending.CHANGED, rows, "bob") })
        f.cancel()
    }

    @Test
    fun `another account when the card's switches are used up - the list cannot be sent, and nothing is`() {
        val server = server()
        val used = stateWith("bob").replace(""""switch_count":0""", """"switch_count":5""")
        assertTrue(used != stateWith("bob"))
        server.answers = { request, _ -> if (request == states) Answer(200, used) else null }
        val f = flow(server, VectorCard())
        f.connected()
        val signed = f.signBoth(typed(), alice, events)
        assertNull(signed.consequence)
        assertEquals("switch_limit", signed.blocked?.reason)
        assertEquals("state", stopOf { f.declare(events) }.code)
        assertEquals(0, server.lines.count { it == records })
        f.cancel()
    }

    private fun List<Pair<String, String>>.sorted() = sortedBy { it.first }

    @Test
    fun `the PIN has no clock - typed long before, it goes to the card all the same`() {
        var clock = now
        val card = VectorCard()
        val f = flow(server(), card, clock = { clock })
        f.connected()
        val pin = typed()
        clock = now + 20 * 60_000
        assertEquals("nothing is held that would be dropped", null, f.heldFor())
        f.signBoth(pin, alice, events)
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `half a minute before the signatures' 5 minutes are over - another tap does not begin, and the PIN goes with the signatures`() {
        // By either clock: the phone's, and the one that only goes forward; with the PIN kept since the first tap, and with one just typed.
        val last = CardProof.IDLE_MS - 30_000
        for ((wall, forward, goes) in listOf(Triple(last - 1, last - 1, true), Triple(last, last - 1, false), Triple(last - 1, last, false), Triple(-60_000L, last, false))) for (retyped in listOf(true, false)) {
            val what = "$wall, $forward, typed again $retyped"
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var clock = now
            var ahead = now
            val card = VectorCard()
            val f = flow(server, card, clock = { clock }, forward = { ahead })
            f.connected()
            f.signBoth(typed(), alice, events)
            f.choose(mapOf("threads" to "bob"))
            if (retyped) f.pinDone()
            clock = now + wall
            ahead = now + forward
            val again = if (retyped) typed(typing = 2) else null
            if (goes) {
                f.signAgain(again, events)
                assertEquals(what, listOf(2, 2), listOf(card.taps, card.pinsHanded))
            } else {
                assertEquals(what, "idle", stopOf { f.signAgain(again, events) }.code)
                assertEquals(what, listOf(1, 1), listOf(card.taps, card.pinsHanded))
                assertFalse("$what: the PIN and the signatures are gone", f.signed || f.pinKept)
                if (again != null) assertTrue(what, again.bytes.all { it == 0.toByte() })
            }
            assertEquals(0, server.lines.count { it == records })
            f.cancel()
        }
    }

    @Test
    fun `the signatures' time is over while the panel of another tap waits - the tap is given up, the PIN and the signatures overwritten at once`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val inner = VectorCard()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        var givenUp = false
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                if (inner.taps < 1) return inner.tap(cancel, use)
                cancel.onCancel { givenUp = true }
                // What the screen does when the time is over (HeldWatchTest says when).
                f.end(Stop("idle"))
                seen = pin.bytes.toList()
                throw CardException(CardException.Reason.CANCELLED)
            }
        }
        f = flow(server, card)
        f.connected()
        f.signBoth(pin, alice, events)
        f.choose(mapOf("threads" to "bob"))
        stopOf { f.signAgain(null, events) }
        assertTrue(givenUp)
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals(1, inner.pinsHanded)
        assertFalse(f.signed)
        assertNull(f.heldFor())
    }

    @Test
    fun `the card proof ended while the card's state is asked for - the PIN and the signatures are overwritten at once, and nothing is sent`() {
        val server = server()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        server.answers = { request, _ ->
            if (request == states) {
                f.end(Stop("idle"))
                seen = pin.bytes.toList()
            }
            null
        }
        f = flow(server, VectorCard())
        f.connected()
        stopOf { f.signBoth(pin, alice, events) }
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertFalse(f.signed)
        assertNull(f.heldFor())
        assertEquals(0, server.lines.count { it == records })
    }

    /**
     * The app was left ([CardProof.forgetPin]) at [place] of the tap, before the card had the PIN: overwritten at once, the tap ends as one
     * cancelled on its panel, and the card proof goes on with a PIN typed again.
     */
    private fun leftBeforeTheCard(place: String) {
        var clock = now
        val inner = VectorCard()
        val server = server()
        lateinit var f: CardProof
        val pin = typed()
        var left = false
        var seen: List<Byte>? = null
        var givenUp = false
        fun leave(at: String) {
            if (left || at != place) return
            left = true
            f.forgetPin()
            seen = pin.bytes.toList()
        }
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                givenUp = false
                cancel.onCancel { givenUp = true }
                leave("the panel")
                if (givenUp) throw CardException(CardException.Reason.CANCELLED)
                return inner.tap(cancel) { c ->
                    use(object : CardConnection by c {
                        override fun readCertificates() = c.readCertificates().also { leave("the card read") }
                    })
                }
            }
        }
        server.answers = { request, _ -> null.also { if (request == "POST /api/v1/challenges" && clock > now) leave("the challenge") } }
        f = flow(server, card, clock = { clock })
        f.connected()
        // The challenge of the start is too old by then: another is asked for.
        clock = now + CardProof.HELD_CHALLENGE_MS
        val stop = stopOf { f.signBoth(pin, alice, events) }
        assertEquals(place, listOf("card", "CANCELLED"), listOf(stop.code, stop.values["reason"]))
        assertEquals("$place: overwritten at once", List<Byte>(6) { 0 }, seen)
        assertEquals("$place: no card got it, and no panel opens after the app was left", listOf(if (place == "the card read") 1 else 0, 0), listOf(inner.taps, inner.pinsHanded))
        assertFalse("$place: nothing is held", f.pinKept)
        f.signBoth(typed(typing = 2), alice, events)
        assertEquals("$place: the same card proof goes on", 1, inner.pinsHanded)
        assertTrue(f.signed)
        f.cancel()
    }

    @Test
    fun `the app left while the challenge is asked for - the PIN is gone, and no panel opens`() = leftBeforeTheCard("the challenge")

    @Test
    fun `the app left before the flow has the PIN that was handed to it - no card is asked for, and the card proof goes on`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.connected()
        // What the screen does with the PIN it handed over, when the app is left.
        fun gone(typing: Int) = typed(typing = typing).also { it.wipe() }
        assertEquals("CANCELLED", stopOf { f.signBoth(gone(1), alice, events) }.values["reason"])
        f.signBoth(typed(typing = 2), alice, events)
        f.pinDone()
        f.choose(mapOf("threads" to "bob"))
        assertEquals("CANCELLED", stopOf { f.signAgain(gone(3), events) }.values["reason"])
        assertFalse(f.pinKept)
        assertEquals(listOf(1, 1), listOf(card.taps, card.pinsHanded))
        f.signAgain(typed(typing = 4), events)
        assertEquals(listOf(2, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `the app left while the panel waits - the PIN is gone, and the panel closes`() = leftBeforeTheCard("the panel")

    @Test
    fun `the app left once a card is there - it does not get the PIN`() = leftBeforeTheCard("the card read")

    @Test
    fun `the app left while the card's state is asked for - the PIN is gone, the signatures stay, and another list needs it typed again`() {
        val server = server()
        val card = VectorCard()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        server.answers = { request, _ ->
            if (request == states) {
                f.forgetPin()
                seen = pin.bytes.toList()
                Answer(200, stateWith("bob"))
            } else {
                null
            }
        }
        f = flow(server, card)
        f.connected()
        f.signBoth(pin, alice, events)
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals("the signatures stay, the PIN does not", listOf(true, false), listOf(f.signed, f.pinKept))
        f.choose(mapOf("threads" to "bob"))
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)
        f.signAgain(typed(typing = 2), events)
        assertEquals(listOf(2, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `the app left while another tap waits - the PIN kept since the first is gone, the signatures stay`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val inner = VectorCard()
        lateinit var f: CardProof
        var givenUp = false
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                if (inner.taps < 1 || givenUp) return inner.tap(cancel, use)
                cancel.onCancel { givenUp = true }
                f.forgetPin()
                throw CardException(if (givenUp) CardException.Reason.CANCELLED else CardException.Reason.NO_TAP)
            }
        }
        f = flow(server, card)
        f.connected()
        f.signBoth(typed(), alice, events)
        f.choose(mapOf("threads" to "bob"))
        assertEquals("CANCELLED", stopOf { f.signAgain(null, events) }.values["reason"])
        assertEquals(listOf(true, false), listOf(f.signed, f.pinKept))
        f.signAgain(typed(typing = 2), events)
        assertEquals(listOf(2, 2), listOf(inner.taps, inner.pinsHanded))
        f.cancel()
    }

    @Test
    fun `the confirmation pressed in time - nothing is held any more that the 5 minutes would end, and the record goes`() {
        val server = server()
        var clock = now
        lateinit var f: CardProof
        // What is held at each look at the clock from the confirmation on: the proof looks at it when it starts and ends.
        val held = mutableListOf<Long?>()
        var looking = true
        f = flow(server, VectorCard(), clock = { clock }, forward = {
            if (!looking) {
                looking = true
                held.add(f.heldFor())
                looking = false
            }
            clock
        })
        f.connected()
        f.signBoth(typed(), alice, events)
        clock = now + CardProof.IDLE_MS - 1
        looking = false
        f.declare(events)
        looking = true
        // Every look counts: the one as the proof starts would still find the signatures' last millisecond.
        assertEquals("as the button is pressed, then nothing", listOf(1L, null, null), held)
        assertEquals(1, server.lines.count { it == records })
    }

    @Test
    fun `given up while the challenge is asked for - the PIN is overwritten at once, and no card is asked for`() {
        val server = server()
        val card = VectorCard()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        // The challenge of the start is too old by then: another is asked for, and the card proof is given up meanwhile.
        var clock = now
        f = flow(server, card, clock = { clock })
        f.connected()
        clock = now + CardProof.HELD_CHALLENGE_MS
        server.answers = { request, _ ->
            if (request == "POST /api/v1/challenges") {
                f.cancel()
                seen = pin.bytes.toList()
            }
            null
        }
        stopOf { f.signBoth(pin, alice, events) }
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals(listOf(0, 0), listOf(card.taps, card.pinsHanded))
    }

    @Test
    fun `how long what the flow holds may be held - the signatures from the tap, with the PIN or without it`() {
        var clock = now
        val f = flow(server(), VectorCard(), clock = { clock })
        f.connected()
        assertEquals(null, f.heldFor())
        clock = now + 60_000
        f.signBoth(typed(), alice, events)
        clock = now + 2 * 60_000
        assertEquals(4 * 60_000L, f.heldFor())
        f.pinDone()
        assertEquals(4 * 60_000L, f.heldFor())
        f.cancel()
        assertEquals(null, f.heldFor())
    }

    @Test
    fun `5 minutes after the tap without the confirmation - the signatures are dropped, and nothing is sent`() {
        val server = server()
        var clock = now
        val f = flow(server, VectorCard(), clock = { clock })
        f.connected()
        f.signBoth(typed(), alice, events)
        clock += CardProof.IDLE_MS - 1
        assertFalse(f.idleExpired())
        clock += 1
        assertTrue(f.idleExpired())
        assertEquals("idle", stopOf { f.declare(events) }.code)
        assertFalse(f.signed)
        assertEquals(0, server.lines.count { it == records })
        assertTrue(recorded.events().contains("stop:idle"))
    }

    /** A card whose every tap fails for [reason]. */
    private class FailingCard(private val reason: CardException.Reason) : Card {
        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = throw CardException(reason)
    }

    @Test
    fun `the counts of the tap - what is tried again on the same card proof, what ends it, and a card that left`() {
        val server = server()
        val cases = mapOf(
            CardException.Reason.NO_TAP to "retry:no_tap",
            CardException.Reason.NFC_OFF to "retry:nfc_off",
            CardException.Reason.CANCELLED to "retry:tap_cancelled",
            CardException.Reason.DROPPED to "action:tap_dropped:1",
            CardException.Reason.NO_NFC to "stop:no_nfc",
            CardException.Reason.FIRST_GENERATION to "stop:first_generation",
            CardException.Reason.CHANNEL to "stop:channel",
            // It may be the card's answer to the PIN: typed again.
            CardException.Reason.OTHER to "retry:card_error",
            CardException.Reason.PIN_MAYBE_SENT to "retry:pin_maybe_received",
        )
        for ((reason, then) in cases) {
            val sent = recorded.events().size
            val f = flow(server, FailingCard(reason))
            f.connected()
            stopOf { f.signBoth(typed(), mapOf("threads" to "alice"), events) }
            val before = listOf("step:read", "step:config", "step:pin", "step:challenge")
            assertEquals(reason.name, before + then, recorded.events().drop(sent))
            // Tried again on the same card proof: the steps already sent are not sent again.
            if (!then.startsWith("stop")) {
                stopOf { f.signBoth(typed(), mapOf("threads" to "alice"), events) }
                assertEquals(reason.name, before + then + then, recorded.events().drop(sent))
            }
        }
    }
}
