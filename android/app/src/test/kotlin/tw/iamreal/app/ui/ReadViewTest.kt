package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.Stop

/**
 * Where step 2's list is (design/copy/card-proof.md, "2. 讀取卡片", app; #738): not on the screen before 感應卡片 is pressed;
 * under the buttons while the card is read; above them once it says where it stopped or that all is done, and still there when
 * the card is tapped again.
 */
class ReadViewTest {
    private fun card(reason: CardException.Reason) = Stop("card", mapOf("reason" to reason.name))

    @Test
    fun `before 感應卡片 is pressed, no list`() {
        assertEquals(ReadList.NONE, readListPlace(ReadButton.TAP, busy = false))
    }

    @Test
    fun `感應卡片 pressed, the list under the buttons`() {
        assertEquals(ReadList.UNDER, readListPlace(ReadButton.TAP, busy = true))
    }

    @Test
    fun `stopped, the list stays, above the buttons, and when the card is tapped again`() {
        for (stop in listOf(card(CardException.Reason.NO_TAP), card(CardException.Reason.DROPPED), card(CardException.Reason.NFC_OFF), Stop("server", mapOf("code" to "paused")))) {
            val button = readButtonAfter(stop)
            assertEquals(stop.toString(), ReadList.ABOVE, readListPlace(button, busy = false))
            assertEquals(stop.toString(), ReadList.ABOVE, readListPlace(button, busy = true))
        }
    }

    @Test
    fun `all done, the list above 下一步`() {
        assertEquals(ReadList.ABOVE, readListPlace(ReadButton.NEXT, busy = false))
    }
}
