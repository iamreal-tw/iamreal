package tw.iamreal.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.card.Card
import tw.iamreal.app.card.CardConnection
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.TapCancel
import tw.iamreal.app.ui.Ending
import tw.iamreal.app.ui.Purpose
import tw.iamreal.app.ui.asPressed
import java.time.LocalDate

/**
 * The card held to the phone twice (#949): tap 2 has it sign the scope string and the declaration code of a list decided
 * before it, the card's state is asked after it, and the confirmation sends the record without a card. Against the fake
 * back end of [VectorCardProofFixture], with the card of spec/vectors/.
 */
class TwoTapsTest : VectorCardProofFixture() {
    private val alice = mapOf("threads" to "alice")
    private val states = "POST /api/v1/card-state"
    private val records = "POST /api/v1/records"
    private val today = declared.getString("challenge").substring(0, 10)

    /** The card's state with [account] on Threads, last signed 10 days before the vectors' day. */
    private fun stateWith(account: String, more: String = "") =
        """{"last_card_proof":"${LocalDate.parse(today).minusDays(10)}","proofs_on_last_date":1,"daily_limit":3,"platforms":{"threads":{"current":"$account","last_declared":"$account","switch_count":0}$more},"count":137}"""

    /** The vectors' card, whose answer to the PIN at a tap that signs is [refusal]'s, when it gives one. [accepts]: whether it says it took a PIN. */
    private inner class Answering(private val accepts: Boolean = true, private val refusal: () -> CardException?) : Card {
        val inner = VectorCard()

        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { c ->
            use(object : CardConnection by c {
                override val pinAccepted get() = accepts

                override fun signTwo(first: ByteArray, second: ByteArray, pin: ByteArray): Pair<ByteArray, ByteArray> {
                    refusal()?.let { throw it }
                    return c.signTwo(first, second, pin)
                }

                override fun sign(message: ByteArray, pin: ByteArray): ByteArray {
                    refusal()?.let { throw it }
                    return c.sign(message, pin)
                }
            })
        }
    }

    @Test
    fun `the list the card signed is what is sent - two taps, one request for the card's state, one record, and no card after the confirmation`() {
        val server = server()
        val card = VectorCard()
        val f = flow(server, card)
        f.readCard(events)
        // Nothing is asked of the server for an account typed before the PIN.
        val before = server.lines.size
        assertEquals(listOf(true, false), listOf(f.inFormatBefore("threads", "alice"), f.inFormatBefore("threads", "Alice!")))
        assertEquals(before, server.lines.size)

        val signed = f.signBoth(typed(), alice, events)
        assertEquals(listOf(2, 1), listOf(card.taps, card.pinsHanded))
        assertEquals(listOf("first"), signed.consequence?.rows?.map { it.kind })
        assertTrue(signed.sameList)
        assertNull(signed.blocked)
        // The card signed, and nothing but its state was asked: no record before the confirmation.
        assertEquals(listOf(1, 0), listOf(states, records).map { line -> server.lines.count { it == line } })
        assertTrue(f.pinKept)
        f.pinDone()

        val done = f.declare(events)
        assertEquals(listOf("threads" to "alice"), done.accounts)
        assertEquals(listOf(2, 1), listOf(card.taps, card.pinsHanded))
        assertEquals(listOf(1, 1), listOf(states, records).map { line -> server.lines.count { it == line } })
    }

    @Test
    fun `the card proof given up at the confirmation - the signatures are gone, and no record is sent`() {
        val server = server()
        val f = flow(server, VectorCard())
        f.readCard(events)
        f.signBoth(typed(), alice, events)
        f.cancel()
        assertFalse(f.signed)
        assertFalse(f.pinKept)
        stopOf { f.declare(events) }
        assertEquals(0, server.lines.count { it == records })
    }

    @Test
    fun `tap 2 before the card was read and checked - no card is asked for`() {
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
            f.readCard(events)
            val stop = stopOf { f.signBoth(typed(), alice, events) }
            assertEquals(what, listOf("card", refusal.reason.name, left), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            // Over: the PIN is gone, the tap is not made again, and nothing that names the card went to the server.
            assertFalse(what, f.pinKept)
            assertFalse(what, f.signed)
            assertEquals(what, "state", stopOf { f.signBoth(typed(), alice, events) }.code)
            assertEquals(what, 2, card.inner.taps)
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
            f.readCard(events)
            val stop = stopOf { f.signBoth(typed(), alice, events) }
            assertEquals("$reason", listOf("card", reason.name, null), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            assertFalse("$reason", f.signed)
            leaves = false
            val signed = f.signBoth(typed(), alice, events)
            assertTrue("$reason", signed.sameList)
            assertEquals("$reason", 3, card.inner.taps)
            f.cancel()
        }
        assertTrue(recorded.events().none { it.startsWith("stop:") })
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

                    override fun signTwo(first: ByteArray, second: ByteArray, pin: ByteArray): Pair<ByteArray, ByteArray> {
                        refusal?.let { throw it }
                        return c.signTwo(first, second, pin)
                    }
                })
            }
        }
        val f = flow(server(), card)
        f.readCard(events)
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
    fun `the card has another account - another list is chosen, and only then the card signs a third time`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.readCard(events)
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
        assertEquals(listOf(2, 1), listOf(card.taps, card.pinsHanded))
        f.signAgain(null, events)
        assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
        assertFalse(f.needsTap)
        // Back to the list of tap 2: that one is no longer what the card signed last.
        f.choose(alice)
        assertTrue(f.needsTap)
        assertEquals(listOf(1, 0), listOf(states, records).map { line -> server.lines.count { it == line } })
        f.cancel()
    }

    @Test
    fun `the PIN dropped before another list is chosen - the third tap needs it typed again`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.readCard(events)
        f.signBoth(typed(), alice, events)
        f.pinDone()
        f.choose(mapOf("threads" to "bob"))
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)
        assertEquals(2, card.taps)
        f.signAgain(typed(), events)
        assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `the third tap stopped - a PIN typed again is the field's to correct, the one kept since tap 2 stays the flow's`() {
        for (retyped in listOf(true, false)) for (reason in listOf(CardException.Reason.CANCELLED, CardException.Reason.NO_TAP, CardException.Reason.DROPPED)) {
            val what = "$reason, typed again $retyped"
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var refusal: CardException? = null
            val card = Answering { refusal }
            val f = flow(server, card)
            f.readCard(events)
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
    fun `the third tap stopped before it began - the PIN typed again for it is overwritten`() {
        for (why in listOf("state", "idle")) {
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var clock = now
            val card = VectorCard()
            val f = flow(server, card, clock = { clock })
            f.readCard(events)
            f.signBoth(typed(), alice, events)
            f.pinDone()
            f.choose(mapOf("threads" to if (why == "state") "alice" else "bob"))
            if (why == "idle") clock += CardProof.IDLE_MS
            val pin = typed()
            assertEquals(why, stopOf { f.signAgain(pin, events) }.code)
            assertTrue("$why: the PIN is overwritten", pin.bytes.all { it == 0.toByte() })
            assertEquals("$why: no tap", 2, card.taps)
            f.cancel()
        }
    }

    @Test
    fun `no secure channel at the third tap - the card proof is over, the PIN and the signatures gone`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        var refusal: CardException? = null
        val card = Answering { refusal }
        val f = flow(server, card)
        f.readCard(events)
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
        f.readCard(events)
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
        f.readCard(events)
        val rows = f.signBoth(typed(), alice, events).consequence!!.rows
        assertEquals(listOf("switch" to null), rows.map { it.kind to it.current })
        assertEquals(listOf(true, false, false), listOf(Purpose.Get, Purpose.Switch, Purpose.Update).map { asPressed(it, Ending.HANG, rows, "bob") })
        f.cancel()
    }

    @Test
    fun `another account when the card's switches are used up - the list cannot be sent, and nothing is`() {
        val server = server()
        val used = stateWith("bob").replace(""""switch_count":0""", """"switch_count":5""")
        assertTrue(used != stateWith("bob"))
        server.answers = { request, _ -> if (request == states) Answer(200, used) else null }
        val f = flow(server, VectorCard())
        f.readCard(events)
        val signed = f.signBoth(typed(), alice, events)
        assertNull(signed.consequence)
        assertEquals("switch_limit", signed.blocked?.reason)
        assertEquals("state", stopOf { f.declare(events) }.code)
        assertEquals(0, server.lines.count { it == records })
        f.cancel()
    }

    private fun List<Pair<String, String>>.sorted() = sortedBy { it.first }

    @Test
    fun `a PIN typed 5 minutes ago - it does not go to the card again at the third tap, however lately the card signed`() {
        // From the first character typed; the card signs 3 minutes later. By the phone's clock and by the one that only goes
        // forward: just before the last tap may begin, half a minute before the 5 are over, and then with the phone's clock set back.
        val min = 60_000L
        for ((wall, forward, goes) in listOf(Triple(5 * min - 30_001, 5 * min - 30_001, true), Triple(5 * min - 30_000, 3 * min, false), Triple(1 * min, 5 * min - 30_000, false))) {
            val what = "$wall, $forward"
            val server = server()
            server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
            var clock = now
            var ahead = now
            val card = VectorCard()
            val f = flow(server, card, clock = { clock }, forward = { ahead })
            f.readCard(events)
            clock = now + 3 * min
            ahead = clock
            f.signBoth(typed(), alice, events)
            f.choose(mapOf("threads" to "bob"))
            clock = now + wall
            ahead = now + forward
            assertFalse("$what: the card signed less than 5 minutes ago", f.idleExpired())
            if (goes) {
                f.signAgain(null, events)
                assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
                f.cancel()
            } else {
                assertEquals(what, "idle", stopOf { f.signAgain(null, events) }.code)
                assertEquals("$what: no third tap, and no PIN handed over", listOf(2, 1), listOf(card.taps, card.pinsHanded))
                assertFalse("$what: the PIN and the signatures are gone", f.pinKept || f.signed)
            }
            assertEquals(0, server.lines.count { it == records })
        }
    }

    @Test
    fun `a PIN typed 5 minutes ago - it does not go to the card at the second tap either`() {
        val card = VectorCard()
        var clock = now
        val f = flow(server(), card, clock = { clock })
        f.readCard(events)
        clock = now + CardProof.IDLE_MS
        val pin = typed()
        assertEquals("idle", stopOf { f.signBoth(pin, alice, events) }.code)
        assertEquals(listOf(1, 0), listOf(card.taps, card.pinsHanded))
        assertTrue(pin.bytes.all { it == 0.toByte() })
    }

    @Test
    fun `half a minute before the PIN's 5 minutes are over - no tap begins that would have to be broken off`() {
        // By either clock: the phone's, and the one that only goes forward.
        val last = CardProof.IDLE_MS - 30_000
        for ((wall, forward, goes) in listOf(Triple(last - 1, last - 1, true), Triple(last, last - 1, false), Triple(last - 1, last, false))) {
            val what = "$wall, $forward"
            val card = VectorCard()
            var clock = now
            var ahead = now
            val f = flow(server(), card, clock = { clock }, forward = { ahead })
            f.readCard(events)
            clock = now + wall
            ahead = now + forward
            val pin = typed()
            if (goes) {
                f.signBoth(pin, alice, events)
                assertEquals(what, listOf(2, 1), listOf(card.taps, card.pinsHanded))
            } else {
                assertEquals(what, "idle", stopOf { f.signBoth(pin, alice, events) }.code)
                assertEquals(what, listOf(1, 0), listOf(card.taps, card.pinsHanded))
                assertTrue(what, pin.bytes.all { it == 0.toByte() })
            }
            f.cancel()
        }
    }

    @Test
    fun `half a minute before the signatures' 5 minutes are over - the third tap does not begin, with a PIN just typed neither`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        for ((after, goes) in listOf(CardProof.IDLE_MS - 30_001 to true, CardProof.IDLE_MS - 30_000 to false)) {
            var clock = now
            val card = VectorCard()
            val f = flow(server, card, clock = { clock })
            f.readCard(events)
            f.signBoth(typed(), alice, events)
            f.choose(mapOf("threads" to "bob"))
            f.pinDone()
            clock = now + after
            val again = typed(at = clock, typing = 2)
            if (goes) {
                f.signAgain(again, events)
                assertEquals(3, card.taps)
            } else {
                assertEquals("idle", stopOf { f.signAgain(again, events) }.code)
                assertEquals(2, card.taps)
                assertFalse(f.signed || f.pinKept)
            }
            f.cancel()
        }
    }

    /** The vectors' card, which comes [comes] after the card proof began, and whose certificates take until [read]. */
    private fun cardLate(clock: (Long) -> Unit, comes: Long, read: Long, inner: VectorCard) = object : Card {
        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
            if (inner.taps == 0) return inner.tap(cancel, use)
            clock(now + comes)
            return inner.tap(cancel) { c ->
                use(object : CardConnection by c {
                    override fun readCertificates() = c.readCertificates().also { clock(now + read) }
                })
            }
        }
    }

    @Test
    fun `a card that came in time signs to the end, though no tap would begin any more`() {
        var clock = now
        val inner = VectorCard()
        val f = flow(server(), cardLate({ clock = it }, CardProof.IDLE_MS - 31_000, CardProof.IDLE_MS - 11_000, inner), clock = { clock })
        f.readCard(events)
        clock = now + CardProof.IDLE_MS - 60_000
        f.signBoth(typed(), alice, events)
        assertEquals(listOf(2, 1), listOf(inner.taps, inner.pinsHanded))
        assertTrue(f.signed)
    }

    @Test
    fun `a card that might not have answered the PIN by the end of the 5 minutes does not get it`() {
        var clock = now
        val inner = VectorCard()
        val f = flow(server(), cardLate({ clock = it }, CardProof.IDLE_MS - 31_000, CardProof.IDLE_MS - 10_000, inner), clock = { clock })
        f.readCard(events)
        clock = now + CardProof.IDLE_MS - 60_000
        assertEquals("idle", stopOf { f.signBoth(typed(), alice, events) }.code)
        assertEquals(listOf(2, 0), listOf(inner.taps, inner.pinsHanded))
    }

    @Test
    fun `the time is over while the panel waits for a card - the tap is given up, and the PIN overwritten at once`() {
        val inner = VectorCard()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        var givenUp = false
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                if (inner.taps == 0) return inner.tap(cancel, use)
                cancel.onCancel { givenUp = true }
                // What the screen does when the time is over (HeldWatchTest says when).
                f.end(Stop("idle"))
                seen = pin.bytes.toList()
                throw CardException(CardException.Reason.CANCELLED)
            }
        }
        f = flow(server(), card)
        f.readCard(events)
        stopOf { f.signBoth(pin, alice, events) }
        assertTrue(givenUp)
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals(0, inner.pinsHanded)
        assertNull(f.heldFor())
    }

    @Test
    fun `the time is over while the card's state is asked for - the PIN and the signatures are overwritten at once, and nothing is sent`() {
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
        f.readCard(events)
        stopOf { f.signBoth(pin, alice, events) }
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertFalse(f.signed)
        assertNull(f.heldFor())
        assertEquals(0, server.lines.count { it == records })
    }

    /**
     * The app was left ([CardProof.forgetPin]) at [place] of tap 2, before the card had the PIN: overwritten at once, the tap ends as one
     * cancelled on its panel, and the card proof goes on with a PIN typed again; so too when the app was held by the system meanwhile, for [away],
     * and the 5 minutes of the PIN that went would be over.
     */
    private fun leftBeforeTheCard(place: String, away: Long = 0) {
        var clock = now
        val inner = VectorCard()
        val server = server()
        lateinit var f: CardProof
        val pin = TypedPin("123456".toByteArray(), 1, Moment(now + CardProof.HELD_CHALLENGE_MS, now + CardProof.HELD_CHALLENGE_MS))
        var left = false
        var seen: List<Byte>? = null
        var givenUp = false
        fun leave(at: String) {
            if (left || at != place) return
            left = true
            f.forgetPin()
            seen = pin.bytes.toList()
            clock += away
        }
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                if (inner.taps == 0) return inner.tap(cancel, use)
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
        server.answers = { request, _ -> null.also { if (request == "POST /api/v1/challenges" && inner.taps == 1 && clock > now) leave("the challenge") } }
        f = flow(server, card, clock = { clock })
        f.readCard(events)
        // The challenge of the reading is too old by then: another is asked for.
        clock = now + CardProof.HELD_CHALLENGE_MS
        val stop = stopOf { f.signBoth(pin, alice, events) }
        assertEquals(place, listOf("card", "CANCELLED"), listOf(stop.code, stop.values["reason"]))
        assertEquals("$place: overwritten at once", List<Byte>(6) { 0 }, seen)
        assertEquals("$place: no card got it, and no panel opens after the app was left", listOf(if (place == "the card read") 2 else 1, 0), listOf(inner.taps, inner.pinsHanded))
        assertNull("$place: nothing is held", f.heldFor())
        f.signBoth(typed(at = clock, typing = 2), alice, events)
        assertEquals("$place: the same card proof goes on", 1, inner.pinsHanded)
        assertTrue(f.signed)
        f.cancel()
    }

    @Test
    fun `the app left while the challenge is asked for - the PIN is gone, and no panel opens`() = leftBeforeTheCard("the challenge")

    @Test
    fun `the app left and back after the 5 minutes, a tap being prepared or a card there - no 5 minutes are over, the PIN went before`() {
        for (place in listOf("the challenge", "the card read")) leftBeforeTheCard(place, away = CardProof.IDLE_MS)
    }

    @Test
    fun `the app left before the flow has the PIN that was handed to it - no card is asked for, and the card proof goes on`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.readCard(events)
        // What the screen does with the PIN it handed over, when the app is left.
        fun gone(typing: Int) = typed(typing = typing).also { it.wipe() }
        assertEquals("CANCELLED", stopOf { f.signBoth(gone(1), alice, events) }.values["reason"])
        f.signBoth(typed(typing = 2), alice, events)
        f.pinDone()
        f.choose(mapOf("threads" to "bob"))
        assertEquals("CANCELLED", stopOf { f.signAgain(gone(3), events) }.values["reason"])
        assertFalse(f.pinKept)
        assertEquals(listOf(2, 1), listOf(card.taps, card.pinsHanded))
        f.signAgain(typed(typing = 4), events)
        assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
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
        f.readCard(events)
        f.signBoth(pin, alice, events)
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals("the signatures stay, the PIN does not", listOf(true, false), listOf(f.signed, f.pinKept))
        f.choose(mapOf("threads" to "bob"))
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)
        f.signAgain(typed(typing = 2), events)
        assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
    }

    @Test
    fun `the app left while the third tap waits - the PIN kept since tap 2 is gone, the signatures of tap 2 stay`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val inner = VectorCard()
        lateinit var f: CardProof
        var givenUp = false
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                if (inner.taps < 2 || givenUp) return inner.tap(cancel, use)
                cancel.onCancel { givenUp = true }
                f.forgetPin()
                throw CardException(if (givenUp) CardException.Reason.CANCELLED else CardException.Reason.NO_TAP)
            }
        }
        f = flow(server, card)
        f.readCard(events)
        f.signBoth(typed(), alice, events)
        f.choose(mapOf("threads" to "bob"))
        assertEquals("CANCELLED", stopOf { f.signAgain(null, events) }.values["reason"])
        assertEquals(listOf(true, false), listOf(f.signed, f.pinKept))
        f.signAgain(typed(typing = 2), events)
        assertEquals(listOf(3, 2), listOf(inner.taps, inner.pinsHanded))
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
        f.readCard(events)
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
    fun `the panel waits for the card past the PIN's 5 minutes - the card does not get it`() {
        var clock = now
        val inner = VectorCard()
        val card = object : Card {
            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                // The first tap is the reading's.
                if (inner.taps == 1) clock = now + CardProof.IDLE_MS
                return inner.tap(cancel, use)
            }
        }
        val f = flow(server(), card, clock = { clock })
        f.readCard(events)
        clock = now + CardProof.IDLE_MS - 60_000
        assertEquals("idle", stopOf { f.signBoth(typed(), alice, events) }.code)
        assertEquals(listOf(2, 0), listOf(inner.taps, inner.pinsHanded))
    }

    @Test
    fun `given up while the challenge is asked for - the PIN is overwritten at once, and no card is asked for`() {
        val server = server()
        val card = VectorCard()
        lateinit var f: CardProof
        val pin = typed()
        var seen: List<Byte>? = null
        // The challenge of the reading is too old by then: another is asked for, and the card proof is given up meanwhile.
        var clock = now
        f = flow(server, card, clock = { clock })
        f.readCard(events)
        clock = now + CardProof.HELD_CHALLENGE_MS
        server.answers = { request, _ ->
            if (request == "POST /api/v1/challenges") {
                f.cancel()
                seen = pin.bytes.toList()
            }
            null
        }
        stopOf { f.signBoth(TypedPin(pin.bytes, 1, Moment(clock, clock)), alice, events) }
        assertEquals(List<Byte>(6) { 0 }, seen)
        assertEquals(listOf(1, 0), listOf(card.taps, card.pinsHanded))
    }

    @Test
    fun `how long what the flow holds may be held - the PIN from its first character, then the signatures from tap 2`() {
        var clock = now
        val f = flow(server(), VectorCard(), clock = { clock })
        f.readCard(events)
        assertEquals(null, f.heldFor())
        clock = now + 60_000
        f.signBoth(typed(), alice, events)
        clock = now + 2 * 60_000
        assertEquals(3 * 60_000L, f.heldFor())
        f.pinDone()
        assertEquals(4 * 60_000L, f.heldFor())
        f.cancel()
        assertEquals(null, f.heldFor())
    }

    @Test
    fun `5 minutes after tap 2 without the confirmation - the signatures are dropped, and nothing is sent`() {
        val server = server()
        var clock = now
        val f = flow(server, VectorCard(), clock = { clock })
        f.readCard(events)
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
}
