package tw.iamreal.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A submission with no answer, and one sent again and answered `challenge_used` (#2049): the card's state, asked again, says
 * whether the record is in the proof log. For an island proof obtained and for one withdrawn; the record itself is not a proof here.
 */
class ConfirmSubmissionTest : VectorCardProofFixture() {
    private val records = "POST /api/v1/records"
    private val states = "POST /api/v1/card-state"
    private val day = declared.getString("challenge").substring(0, 10)
    private val dayBefore = java.time.LocalDate.parse(day).minusDays(1).toString()

    /** What the card is submitted for: the account typed ("" for none), its state before, and its state once the record is written. */
    private inner class Kind(val name: String, val typed: String, val before: String, val after: String) {
        val accounts = if (typed.isEmpty()) emptyList() else listOf("threads" to typed)
    }

    private fun state(current: String?, lastDeclared: String?, last: String?, proofs: Int): String {
        fun json(s: String?) = s?.let { "\"$it\"" } ?: "null"
        return """{"last_card_proof":${json(last)},"proofs_on_last_date":$proofs,"daily_limit":3,"platforms":{"threads":{"current":${json(current)},"last_declared":${json(lastDeclared)},"switch_count":0}},"count":137}"""
    }

    private val kinds = listOf(
        Kind("first", "alice", state(null, null, null, 0), state("alice", "alice", day, 1)),
        Kind("refresh", "alice", state("alice", "alice", dayBefore, 1), state("alice", "alice", day, 1)),
        // The same list was declared earlier today: only the number of records tells the two states apart.
        Kind("refresh again today", "alice", state("alice", "alice", day, 1), state("alice", "alice", day, 2)),
        Kind("withdraw", "", state("alice", "alice", dayBefore, 1), state(null, "alice", day, 1)),
        Kind("withdraw today", "", state("alice", "alice", day, 1), state(null, "alice", day, 2)),
    )

    /** A card proof of [kind] up to its confirmation, against a server whose card-state answers [current]. */
    private inner class Case(val kind: Kind) {
        @Volatile var current = kind.before
        val server = server().also { s -> s.answers = { request, _ -> if (request == states) Answer(200, current) else null } }
        val card = VectorCard()
        var checks = 0
        val events = object : CardProof.Events {
            override fun checking() {
                checks++
            }
        }
        val flow = flow(server, card, proofRequest = { """{"proof":"none"}""".toByteArray() })

        init {
            flow.connected()
            flow.signBoth(typed(), mapOf("threads" to kind.typed), events)
        }

        fun bodies(line: String) = server.requests.filter { it.first == line }.map { it.second }

        fun isDone(done: CardProof.Done) {
            assertEquals(kind.name, kind.accounts, done.accounts)
            assertEquals(kind.name, day, done.date)
            // What the server recorded is not known.
            assertNull(kind.name, done.answer.seq)
            assertNull(kind.name, done.answer.kinds)
            // The card's state was asked with the same request, and the card and the PIN with nothing more.
            assertEquals(kind.name, 1, bodies(states).toSet().size)
            assertEquals(kind.name, listOf(1, 1), listOf(card.taps, card.pinsHanded))
            assertEquals(kind.name, "state", stopOf { flow.resubmit(events) }.code)
        }
    }

    @Test
    fun `written and then no answer - the card's state says so, and the card proof is done without sending again`() {
        for (kind in kinds) Case(kind).run {
            server.disconnectNext = records
            current = kind.after
            isDone(flow.declare(events))
            assertEquals(kind.name, 1, checks)
            assertEquals(kind.name, 1, bodies(records).size)
        }
    }

    @Test
    fun `no answer and not written - the same record can be sent again`() {
        for (kind in kinds) Case(kind).run {
            server.disconnectNext = records
            val stop = stopOf { flow.declare(events) }
            assertEquals(kind.name, "network", stop.values["code"])
            assertTrue(kind.name, stop.canResubmit)
            assertEquals(kind.name, 1, checks)
            assertEquals(kind.name, kind.accounts, flow.resubmit(events).accounts)
            assertEquals(kind.name, 1, bodies(records).toSet().size)
            assertEquals(kind.name, 1, checks)
        }
    }

    @Test
    fun `written after the first look - sent again, challenge_used, and the card's state says so`() {
        for (kind in kinds) Case(kind).run {
            server.disconnectNext = records
            assertEquals(kind.name, "network", stopOf { flow.declare(events) }.values["code"])
            current = kind.after
            server.away(records, 400, "challenge_used")
            isDone(flow.resubmit(events))
            assertEquals(kind.name, 2, checks)
            assertEquals(kind.name, 2, bodies(records).size)
        }
    }

    @Test
    fun `challenge_used and another list in the card's state - refused, and the card proof is over`() {
        for (kind in kinds) Case(kind).run {
            server.disconnectNext = records
            stopOf { flow.declare(events) }
            current = state("bob", "bob", day, 2)
            server.away(records, 400, "challenge_used")
            val stop = stopOf { flow.resubmit(events) }
            assertEquals(kind.name, "challenge_used", stop.values["code"])
            assertEquals(kind.name, "state", stopOf { flow.resubmit(events) }.code)
        }
    }

    @Test
    fun `sent again after the challenge ran out - done when the card has the record, refused when it has not`() {
        for (kind in kinds) for (written in listOf(true, false)) Case(kind).run {
            server.disconnectNext = records
            stopOf { flow.declare(events) }
            if (written) current = kind.after
            server.away(records, 400, "challenge_unknown")
            if (written) isDone(flow.resubmit(events)) else assertEquals(kind.name, "challenge_unknown", stopOf { flow.resubmit(events) }.values["code"])
        }
    }

    @Test
    fun `no answer, and the card's state cannot be read - not known, and the same record can be sent again`() {
        Case(kinds.first()).run {
            server.disconnectNext = records
            server.away(states, 503, "busy")
            val stop = stopOf { flow.declare(events) }
            assertEquals("network", stop.values["code"])
            assertTrue(stop.canResubmit)
            // `challenge_used` alone does not say the record is this one: still not known.
            server.away(records, 400, "challenge_used")
            server.away(states, 503, "busy")
            val again = stopOf { flow.resubmit(events) }
            assertEquals("network", again.values["code"])
            assertTrue(again.canResubmit)
            current = kind.after
            server.away(records, 400, "challenge_used")
            isDone(flow.resubmit(events))
        }
    }

    @Test
    fun `challenge_used to a record sent once is a refusal - the card's state is not asked`() {
        Case(kinds.first()).run {
            current = kind.after
            server.away(records, 400, "challenge_used")
            assertEquals("challenge_used", stopOf { flow.declare(events) }.values["code"])
            assertEquals(0, checks)
            assertEquals(1, bodies(states).size)
        }
    }
}
