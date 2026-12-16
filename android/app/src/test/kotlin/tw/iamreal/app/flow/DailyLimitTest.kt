package tw.iamreal.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import tw.iamreal.app.ui.Copy
import tw.iamreal.app.ui.Messages
import tw.iamreal.app.home.FakePages
import tw.iamreal.app.home.Got
import tw.iamreal.app.home.KeptProofs
import tw.iamreal.app.home.KeptStorage
import tw.iamreal.app.home.MemoryKept
import java.io.File

/**
 * The limit of a day is the server's (`card-state`'s `daily_limit`, docs/api/card-proof.md; ADR-0018), and each site can have
 * its own: step 4's 今天已經到了一天的上限 and step 5's refusal under 送出 say the number the card's state had
 * (design/copy/card-proof.md, "今天已經到了一天的上限"). The sentence says the limit, not how many times the card went through.
 */
class DailyLimitTest : VectorCardProofFixture() {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    /** The day of the card's vector, in Taiwan: the date of a record made today. */
    private val today = declared.getString("challenge").substring(0, 10)

    private fun sentence(limit: Int) = copy.say("stops.daily_limit", "daily_limit" to limit)

    /** A server whose card state has [limit] and [today] records dated today (@alice declared when there are any). */
    private fun serverWith(limit: Int, today: Int, current: String = "\"alice\""): Server = server().also {
        val state = if (today == 0) {
            """{"last_card_proof":null,"proofs_on_last_date":0,"daily_limit":$limit,"platforms":{"threads":{"current":null,"last_declared":null,"switch_count":0}},"count":137}"""
        } else {
            """{"last_card_proof":"${this.today}","proofs_on_last_date":$today,"daily_limit":$limit,"platforms":{"threads":{"current":$current,"last_declared":$current,"switch_count":0}},"count":137}"""
        }
        it.answers = { request, _ -> if (request == "POST /api/v1/card-state") Answer(200, state) else null }
    }

    @Test
    fun `the daily limit releases the PIN and both signatures before cleaning a receipt`() {
        val hidden = """{"commitment":"${"ab".repeat(32)}"}"""
        val server = serverWith(3, 3, hidden)
        val first = flow(server, VectorCard())
        first.connected()
        val stop = assertThrows(Stop::class.java) { first.signBoth(typed(), mapOf("threads" to "alice"), events) }
        val cardID = stop.values.getValue("card")

        val card = VectorCard()
        val f = flow(server, card)
        val pin = typed()
        val memory = MemoryKept()
        var receiptWritten = false
        val storage = object : KeptStorage by memory {
            override fun write(values: Map<String, String>) {
                receiptWritten = true
                assertEquals(false, f.pinKept || f.signed)
                val (scope, declaration) = requireNotNull(card.signedBytes)
                for (bytes in listOf(scope, declaration, pin.bytes)) {
                    assertEquals(true, bytes.all { it == 0.toByte() })
                }
                memory.write(values)
            }
        }
        KeptProofs(memory, FakePages()).keep(Got(cardID.take(10), "alice", 128, today, null))
        val kept = KeptProofs(storage, FakePages())
        f.recoveringCard = cardID
        f.connected()
        val status = f.signBoth(pin, mapOf("threads" to "alice"), events).status
        assertEquals(true, status.dailyLimit)
        val slot = status.slots.single { it.currentRedacted }
        assertEquals(true, kept.hideAfterCardState(status.shortId, slot.switchesLeft))
        assertEquals(true, receiptWritten)
        f.cancel()
    }

    @Test
    fun `at the limit when the card's state is asked - step 4 says the server's number`() {
        for (limit in listOf(1, 3, 20)) {
            val f = flow(serverWith(limit, limit), VectorCard())
            f.connected()
            val signed = f.signBoth(typed(), mapOf("threads" to "alice"), events)
            val status = signed.status
            assertEquals("$limit", listOf(true, limit), listOf(status.dailyLimit, status.recordsPerDay))
            // The list the card signed cannot be sent today: no consequence, and why.
            assertEquals("$limit", listOf(null, "daily_limit"), listOf(signed.consequence, signed.blocked?.reason))
            val view = messages.accountsView(status) as Messages.DeclaredView
            assertEquals("$limit", sentence(limit), view.dailyLimit)
            assertEquals("$limit", sentence(limit), messages.dailyLimit(status))
            assertEquals("$limit", true, f.over)
            assertEquals("$limit", "state", assertThrows(Stop::class.java) { f.choose(mapOf("threads" to "alice")) }.code)
        }
    }

    @Test
    fun `under the limit when the card's state is asked, at it when the record is sent - step 5 says the state's number`() {
        for (limit in listOf(1, 3, 20)) {
            val server = serverWith(limit, limit - 1)
            server.away("POST /api/v1/records", 400, "daily_limit")
            val f = flow(server, VectorCard())
            f.connected()
            val status = f.signBoth(typed(), mapOf("threads" to "alice"), events).status
            assertEquals("$limit", listOf(false, limit), listOf(status.dailyLimit, status.recordsPerDay))
            val stop = assertThrows(Stop::class.java) { f.declare(events) }
            assertEquals("$limit", "$limit", stop.values["records_per_day"])
            assertEquals("$limit", sentence(limit), messages.stop(stop, Messages.At.DECLARE))
        }
    }

    @Test
    fun `a refusal of daily_limit without the state's number - no sentence, as for a code the app has none for`() {
        assertEquals(null, messages.stop(Stop("server", mapOf("code" to "daily_limit")), Messages.At.DECLARE))
    }
}
