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
    private val pin get() = "123456".toByteArray()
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

        val signed = f.signBoth(pin, alice, events)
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
        f.signBoth(pin, alice, events)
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
        assertEquals("state", stopOf { f.signBoth(pin, alice, events) }.code)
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
            val stop = stopOf { f.signBoth(pin, alice, events) }
            assertEquals(what, listOf("card", refusal.reason.name, left), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            // Over: the PIN is gone, the tap is not made again, and nothing that names the card went to the server.
            assertFalse(what, f.pinKept)
            assertFalse(what, f.signed)
            assertEquals(what, "state", stopOf { f.signBoth(pin, alice, events) }.code)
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
            val stop = stopOf { f.signBoth(pin, alice, events) }
            assertEquals("$reason", listOf("card", reason.name, null), listOf(stop.code, stop.values["reason"], stop.values["tries_left"]))
            assertFalse("$reason", f.signed)
            leaves = false
            val signed = f.signBoth(pin, alice, events)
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
        assertEquals(CardException.Reason.DROPPED.name, stopOf { f.signBoth(pin, alice, events) }.values["reason"])
        accepts = false
        refusal = CardException(CardException.Reason.PIN_MAYBE_SENT)
        // The same PIN: the card took it, so it only left.
        assertEquals(CardException.Reason.DROPPED.name, stopOf { f.signBoth(pin, alice, events) }.values["reason"])
        // 上一步, and another PIN typed: nothing is known of it.
        f.pinDone()
        assertEquals(CardException.Reason.PIN_MAYBE_SENT.name, stopOf { f.signBoth("654321".toByteArray(), alice, events) }.values["reason"])
        f.cancel()
    }

    @Test
    fun `the card has another account - another list is chosen, and only then the card signs a third time`() {
        val server = server()
        server.answers = { request, _ -> if (request == states) Answer(200, stateWith("bob")) else null }
        val card = VectorCard()
        val f = flow(server, card)
        f.readCard(events)
        val signed = f.signBoth(pin, alice, events)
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
        f.signBoth(pin, alice, events)
        f.pinDone()
        f.choose(mapOf("threads" to "bob"))
        assertEquals("state", stopOf { f.signAgain(null, events) }.code)
        assertEquals(2, card.taps)
        f.signAgain(pin, events)
        assertEquals(listOf(3, 2), listOf(card.taps, card.pinsHanded))
        f.cancel()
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
        val signed = f.signBoth(pin, alice, events)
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
        val rows = f.signBoth(pin, alice, events).consequence!!.rows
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
        val signed = f.signBoth(pin, alice, events)
        assertNull(signed.consequence)
        assertEquals("switch_limit", signed.blocked?.reason)
        assertEquals("state", stopOf { f.declare(events) }.code)
        assertEquals(0, server.lines.count { it == records })
        f.cancel()
    }

    private fun List<Pair<String, String>>.sorted() = sortedBy { it.first }

    @Test
    fun `5 minutes after tap 2 without the confirmation - the signatures are dropped, and nothing is sent`() {
        val server = server()
        var clock = now
        val f = flow(server, VectorCard(), clock = { clock })
        f.readCard(events)
        f.signBoth(pin, alice, events)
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
