package tw.iamreal.app.flow

import org.junit.Assert.assertEquals
import org.junit.Test
import tw.iamreal.app.card.Card
import tw.iamreal.app.card.CardConnection
import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.CardException.Reason
import tw.iamreal.app.card.TapCancel

/**
 * A card that leaves while a PIN is on its way may have counted a wrong one. Only of a PIN the card has accepted is it known that it
 * did not, and then the screen offers the tap again with that PIN. One character changed, it is another PIN.
 */
class AcceptedPinTest : VectorCardProofFixture() {
    /** The card of the vectors, whose taps that sign end with [ends], having accepted the PIN or not. */
    private inner class LeavingCard(var ends: Reason, var accepts: Boolean) : Card {
        private val inner = VectorCard()

        override fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T = inner.tap(cancel) { c ->
            use(object : CardConnection by c {
                override val pinAccepted get() = accepts

                override fun sign(message: ByteArray, pin: ByteArray): ByteArray = throw CardException(ends)
            })
        }
    }

    private fun CardProof.reasonOf(pin: String, typing: Int) = stopOf { confirmCard(pin.toByteArray(), typing, events) }.values["reason"]

    @Test
    fun `a PIN changed after the card accepted the one before - a card that leaves may have counted it`() {
        // 取消 on the panel while the card signed: the PIN was accepted, and its field is open again.
        val card = LeavingCard(Reason.CANCELLED, accepts = true)
        val f = flow(server(), card)
        f.readCard(events)
        assertEquals(Reason.CANCELLED.name, f.reasonOf("123456", typing = 1))
        card.ends = Reason.PIN_MAYBE_SENT
        card.accepts = false
        assertEquals("the PIN the card accepted: it only left", Reason.DROPPED.name, f.reasonOf("123456", typing = 1))
        assertEquals("another PIN: nothing is known of it", Reason.PIN_MAYBE_SENT.name, f.reasonOf("123457", typing = 2))
        f.cancel()
    }
}
