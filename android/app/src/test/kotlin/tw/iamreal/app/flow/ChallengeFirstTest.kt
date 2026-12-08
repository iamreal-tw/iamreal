package tw.iamreal.app.flow

import tw.iamreal.app.core.requireScopedIdProof
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.card.Card
import tw.iamreal.app.card.CardConnection
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.TapCancel

/**
 * The challenge is asked for before the CRL's index (#553): the server takes the root of the second newest CRL only for a
 * challenge issued before it learned of the newest, or at most 2 minutes after (spec/revocation-tree.md, "Who checks what").
 * The PIN is typed and the card held to the phone after it (#1004): the card signs that challenge if the tap comes within [CardProof.HELD_CHALLENGE_MS] of asking for it and the date
 * in Taiwan is the same; otherwise a new one is asked for before the tap. The confirmation asks for none (#949).
 */
class ChallengeFirstTest : VectorCardProofFixture() {
    private val challenges = "POST /api/v1/challenges"

    /** The tap, with the list decided before it: @alice on Threads. */
    private fun toChosen(f: CardProof) = f.signBoth(typed(), mapOf("threads" to "alice"), events)

    @Test
    fun `the challenge is asked for after the server's config, before the CRL's index`() {
        val server = server()
        val f = flow(server, VectorCard())
        f.connected()
        assertEquals(listOf("GET /api/v1/config", challenges), server.lines)
        toChosen(f)
        assertEquals(listOf("GET /crl/index.jsonl", "GET /crl/$crlSha256.crl", "POST /api/v1/card-state"), server.lines.drop(2))
        f.cancel()
    }

    @Test
    fun `the CRL changes after the phone downloaded it - the card signs the challenge of before, and the record is taken`() {
        val server = server()
        var changed = false
        var issuedAfterChange = false
        // Like the Worker's, the server takes the root the phone has, now the second newest, only for a challenge issued before
        // the change (the 2 minutes after it are past here); otherwise `root`. Every challenge it issues is the vectors' one, so
        // the record's is taken as the last one issued.
        server.answers = { request, _ ->
            when (request) {
                challenges -> {
                    issuedAfterChange = changed
                    null
                }
                "POST /api/v1/records" -> if (issuedAfterChange) Answer(400, """{"error":"root"}""") else null
                else -> null
            }
        }
        var clock = now
        val f = flow(server, VectorCard(), clock = { clock })
        f.connected()
        // The cardholder takes 2 minutes over the PIN; the mirror hands the server a newer CRL, and they take 3 more over the confirmation.
        clock += 2 * 60_000
        toChosen(f)
        changed = true
        clock += 3 * 60_000
        requireScopedIdProof()
        val done = f.declare(events)
        assertEquals(listOf("threads" to "alice"), done.accounts)
        assertEquals(1, server.lines.count { it == challenges })
    }

    @Test
    fun `the tap just under HELD_CHALLENGE_MS after it was asked for - the same challenge, and at it or with the clock gone back a new one`() {
        for ((after, requests) in listOf(CardProof.HELD_CHALLENGE_MS - 1 to 1, CardProof.HELD_CHALLENGE_MS to 2, -1L to 2)) {
            val server = server()
            var clock = now
            val f = flow(server, VectorCard(), clock = { clock })
            f.connected()
            clock += after
            toChosen(f)
            requireScopedIdProof()
            f.declare(events)
            assertEquals("$after", requests, server.lines.count { it == challenges })
        }
    }

    @Test
    fun `the tap in time, the confirmation almost 5 minutes after it - still the start's challenge`() {
        val server = server()
        var clock = now
        val f = flow(server, VectorCard(), clock = { clock })
        f.connected()
        clock += CardProof.HELD_CHALLENGE_MS - 1
        toChosen(f)
        clock += CardProof.IDLE_MS - 1
        requireScopedIdProof()
        f.declare(events)
        assertEquals(1, server.lines.count { it == challenges })
    }

    @Test
    fun `the tap made again - the start's challenge again`() {
        val server = server()
        val card = object : Card {
            val inner = VectorCard()
            var left = false

            override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T {
                // The first time, no card came.
                if (!left) {
                    left = true
                    throw CardException(CardException.Reason.NO_TAP)
                }
                return inner.tap(cancel, use)
            }
        }
        val f = flow(server, card)
        f.connected()
        assertEquals("card", stopOf { toChosen(f) }.code)
        toChosen(f)
        requireScopedIdProof()
        f.declare(events)
        assertEquals(1, card.inner.taps)
        assertEquals(1, server.lines.count { it == challenges })
    }

    @Test
    fun `the start's challenge turned away - the card proof goes on, nothing of it is counted, and one is asked for before the tap`() {
        for ((status, code) in listOf(429 to "rate_limited", 503 to "busy", 503 to "paused", 500 to "internal")) {
            val server = server()
            server.away(challenges, status, code)
            val card = VectorCard()
            val f = flow(server, card)
            f.connected()
            toChosen(f)
            requireScopedIdProof()
            val done = f.declare(events)
            assertEquals("$status $code", listOf("threads" to "alice"), done.accounts)
            assertEquals("$status $code", 2, server.lines.count { it == challenges })
            assertEquals("$status $code", 1, card.taps)
        }
        val said = recorded.events()
        assertTrue(said.toString(), said.none { it.startsWith("retry:") || it.startsWith("stop:") })
    }

    @Test
    fun `midnight between the start and the tap - a challenge of the new day is asked for, and the card is not asked for`() {
        val server = server()
        // Begun at 23:57 in Taiwan on the vectors' day, the tap at 00:01 the day after.
        var clock = now + 11 * 3_600_000 + 57 * 60_000
        val card = VectorCard()
        val f = flow(server, card, clock = { clock })
        f.connected()
        clock += 4 * 60_000
        // The vectors' challenge is of the day before, so the new one stops too: what this looks at is that it was asked for.
        assertEquals("date_mismatch", stopOf { toChosen(f) }.code)
        assertEquals(2, server.lines.count { it == challenges })
        assertEquals(0, card.taps)
    }

    @Test
    fun `midnight between the tap and the confirmation - the challenge the card signed is of yesterday, and nothing is sent`() {
        val server = server()
        // Begun at 23:57 in Taiwan on the vectors' day, the tap at 23:59, the confirmation at 00:01 the day after.
        var clock = now + 11 * 3_600_000 + 57 * 60_000
        val f = flow(server, VectorCard(), clock = { clock })
        f.connected()
        clock += 2 * 60_000
        toChosen(f)
        clock += 2 * 60_000
        assertEquals("date_mismatch", stopOf { f.declare(events) }.code)
        // No challenge is asked for at the confirmation, and no record went.
        assertEquals(1, server.lines.count { it == challenges })
        assertEquals(0, server.lines.count { it == "POST /api/v1/records" })
    }
}
