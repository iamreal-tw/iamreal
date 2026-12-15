package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.Stop

/** The button of 用自然人憑證簽署 after each stop of its tap (design/copy/card-proof.md, "app 的來意和步數"). */
class ReadViewTest {
    private fun card(reason: CardException.Reason) = Stop("card", mapOf("reason" to reason.name))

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
        // A redacted account on a platform the app does not know: the same card proof again stops at the same, until a newer app (#1736).
        assertEquals(ReadButton.HOME, readButtonAfter(Stop("unknown_redacted_platform"), over = true, signed = false))
    }

    @Test
    fun `the card may have got the PIN - it is typed again, never sent again by itself`() {
        for (reason in CardException.Reason.entries) {
            assertEquals(reason.name, reason == CardException.Reason.PIN_MAYBE_SENT || reason == CardException.Reason.OTHER, typesAgain(card(reason)))
        }
        for (stop in listOf(Stop("other_card"), Stop("server", mapOf("code" to "network")))) assertEquals(false, typesAgain(stop))
    }
}
