package tw.iamreal.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The early-access code (#1759): while the config says `early_access`, a card proof starts only with a code, which goes in
 * the header `Early-Access-Code` of the challenge and the record, and of no other request. The server's answer to it is
 * known before anything touches the card; a refusal is the `server` stop `early_access`, which the screen takes back to
 * the code.
 */
class EarlyAccessTest : VectorCardProofFixture() {
    private val challenges = "POST /api/v1/challenges"
    private val records = "POST /api/v1/records"
    private val open = config.replaceFirst("{", """{"early_access":true,""")

    /** A back end whose config says [early]. */
    private fun server(early: Boolean) = server().also { s ->
        if (early) s.answers = { request, _ -> if (request.startsWith("GET /api/v1/config")) Answer(200, open) else null }
    }

    /** The code each request carried in its header, by its request line; null for none. */
    private fun Server.codes(): List<Pair<String, String?>> = heads.map { (request, head) ->
        request to Regex("(?im)^Early-Access-Code: *(.*?)\\r?$").find(head)?.groupValues?.get(1)
    }

    private fun CardProof.whole() {
        signBoth(typed(), mapOf("threads" to "alice"), events)
        declare(events)
    }

    @Test
    fun `off - nothing carries a code, also one typed before`() {
        val server = server(early = false)
        val f = flow(server, VectorCard(), earlyAccessCode = "INVITE-1")
        f.connected()
        f.whole()
        assertTrue(server.codes().all { it.second == null })
        assertFalse(f.earlyAccess)
    }

    @Test
    fun `on without a code - the start stops before the challenge, for the screen to ask`() {
        for (code in listOf(null, "", "   ")) {
            val server = server(early = true)
            val f = flow(server, VectorCard(), earlyAccessCode = code)
            val stop = runCatching { f.connect() }.exceptionOrNull() as Stop
            assertEquals(CardProof.EARLY_ACCESS, stop.code)
            assertEquals(listOf("GET /api/v1/config"), server.lines)
        }
    }

    @Test
    fun `on with a code - the challenge and the record carry it, trimmed, and nothing else does`() {
        val server = server(early = true)
        val f = flow(server, VectorCard(), earlyAccessCode = "  INVITE-1 ")
        f.connect()
        assertTrue(f.earlyAccess)
        // Known before the first screen: the challenge was answered within connect.
        assertEquals("POST /api/v1/challenges", server.answered.last())
        assertEquals(listOf(challenges to "INVITE-1"), server.codes().filter { it.second != null && it.first == challenges })
        f.whole()
        val carried = server.codes().filter { it.second != null }
        assertEquals(setOf(challenges, records), carried.map { it.first }.toSet())
        assertTrue(carried.all { it.second == "INVITE-1" })
        // Nor in any body: the count, the card's state, the record.
        assertTrue(server.requests.none { "INVITE-1" in it.second })
    }

    @Test
    fun `on with a code the server refuses - the start stops with early_access before any card`() {
        val server = server(early = true)
        server.away(challenges, 403, "early_access")
        val f = flow(server, VectorCard(), earlyAccessCode = "WRONG")
        val stop = runCatching { f.connect() }.exceptionOrNull() as Stop
        assertEquals("server", stop.code)
        assertEquals(CardProof.EARLY_ACCESS, stop.values["code"])
        assertTrue(f.over)
        assertEquals(listOf("GET /api/v1/config", challenges), server.lines)
    }

    @Test
    fun `on, the early challenge turned away for another reason - the start goes on, and the tap asks again with the code`() {
        val server = server(early = true)
        server.away(challenges, 429, "rate_limited")
        val f = flow(server, VectorCard(), earlyAccessCode = "INVITE-1")
        f.connect()
        f.whole()
        assertEquals(listOf("INVITE-1", "INVITE-1"), server.codes().filter { it.first == challenges }.map { it.second })
    }

    @Test
    fun `the code refused at the record - the stop is early_access, and the same record is not sent again`() {
        val server = server(early = true)
        server.away(records, 403, "early_access")
        val f = flow(server, VectorCard(), earlyAccessCode = "INVITE-1")
        f.connect()
        f.signBoth(typed(), mapOf("threads" to "alice"), events)
        val stop = runCatching { f.declare(events) }.exceptionOrNull() as Stop
        assertEquals(CardProof.EARLY_ACCESS, stop.values["code"])
        assertFalse(stop.canResubmit)
        assertTrue(f.over)
    }

    @Test
    fun `what was typed - made half-width and trimmed, and nothing but visible ASCII`() {
        assertEquals("INVITE-1", earlyAccessCodeOf(" INVITE-1\t"))
        assertEquals("aBc-1_2", earlyAccessCodeOf("aBc-1_2"))
        // Full-width, as a phone's keyboard may type it: the same code.
        assertEquals("INVITE-1", earlyAccessCodeOf("ＩＮＶＩＴＥ－１"))
        for (typed in listOf("", "   ", "邀請碼", "a b", "a\u00a0b")) assertNull(typed, earlyAccessCodeOf(typed))
    }

    @Test
    fun `a config that does not say true is off`() {
        assertFalse(CardProof.earlyAccessIn(config.toByteArray()))
        assertFalse(CardProof.earlyAccessIn(config.replaceFirst("{", """{"early_access":false,""").toByteArray()))
        assertFalse(CardProof.earlyAccessIn(config.replaceFirst("{", """{"early_access":"true",""").toByteArray()))
        assertTrue(CardProof.earlyAccessIn(open.toByteArray()))
    }
}
