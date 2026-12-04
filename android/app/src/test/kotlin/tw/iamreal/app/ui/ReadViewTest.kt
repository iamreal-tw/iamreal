package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.Stop

/**
 * Where the list of 感應卡片 is (design/copy/card-proof.md, "app：只感應一次"; #738): not on the screen before the button is pressed;
 * under the buttons while the card is read and checked; above them once it says where it stopped, and still there when the card is
 * tapped again. And its button after each stop.
 */
class ReadViewTest {
    private fun card(reason: CardException.Reason) = Stop("card", mapOf("reason" to reason.name))

    @Test
    fun `before 感應卡片 is pressed, no list`() {
        assertEquals(ReadList.NONE, readListPlace(ReadButton.TAP, busy = false, begun = false))
    }

    @Test
    fun `感應卡片 pressed, the list under the buttons`() {
        assertEquals(ReadList.UNDER, readListPlace(ReadButton.TAP, busy = true, begun = true))
    }

    @Test
    fun `stopped, the list stays, above the buttons, and when the card is tapped again`() {
        val again = listOf(card(CardException.Reason.NO_TAP), card(CardException.Reason.DROPPED), card(CardException.Reason.NFC_OFF), Stop("other_card")).map { it to false }
        for ((stop, over) in again + (Stop("server", mapOf("code" to "paused")) to true) + (Stop("revoked") to true)) {
            val button = readButtonAfter(stop, over, signed = false)
            assertEquals(stop.toString(), ReadList.ABOVE, readListPlace(button, busy = false, begun = true))
            assertEquals(stop.toString(), ReadList.ABOVE, readListPlace(button, busy = true, begun = true))
        }
    }

    @Test
    fun `重新輸入 PIN 碼 that could not connect - no list to hold the sentence, which stands by itself`() {
        for (stop in listOf(Stop("network"), Stop("server", mapOf("code" to "paused")))) {
            val button = readButtonAfter(stop, over = true, signed = false)
            assertEquals(stop.toString(), ReadList.NONE, readListPlace(button, busy = false, begun = false))
            assertEquals(stop.toString(), ReadList.NONE, readListPlace(button, busy = true, begun = false))
        }
    }

    @Test
    fun `the button after a stop - the same tap with the PIN still there, or from the PIN again`() {
        val many = Stop("server", mapOf("code" to "busy", "too_many" to "true"))
        for ((stop, want) in listOf(
            card(CardException.Reason.CANCELLED) to ReadButton.TAP,
            card(CardException.Reason.NO_TAP) to ReadButton.TAP_AGAIN,
            card(CardException.Reason.DROPPED) to ReadButton.TAP_AGAIN,
            card(CardException.Reason.NFC_OFF) to ReadButton.NFC,
            Stop("other_card") to ReadButton.TAP_AGAIN,
            many to ReadButton.TAP,
        )) assertEquals("${stop.values}", want, readButtonAfter(stop, over = false, signed = false))
        // The card signed: only its state is asked again.
        assertEquals(ReadButton.RETRY, readButtonAfter(many, over = false, signed = true))
        // The card proof is over: from the PIN again, also where the card left; or only back to the beginning.
        for (stop in listOf(card(CardException.Reason.LOCKED), card(CardException.Reason.CHANNEL), card(CardException.Reason.FIRST_GENERATION), Stop("certificate", mapOf("problem" to "expired")), Stop("revoked"), Stop("engine"), many)) {
            assertEquals("${stop.code} ${stop.values}", ReadButton.PIN_AGAIN, readButtonAfter(stop, over = true, signed = false))
        }
        assertEquals(ReadButton.HOME, readButtonAfter(Stop("server", mapOf("code" to "paused")), over = true, signed = false))
    }

    @Test
    fun `the card may have got the PIN - it is typed again, never sent again by itself`() {
        for (reason in CardException.Reason.entries) {
            assertEquals(reason.name, reason == CardException.Reason.PIN_MAYBE_SENT || reason == CardException.Reason.OTHER, typesAgain(card(reason)))
        }
        for (stop in listOf(Stop("other_card"), Stop("server", mapOf("code" to "network")))) assertEquals(false, typesAgain(stop))
    }
}
