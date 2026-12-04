package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.Stop
import java.io.File

/**
 * Which sentence and which button a tap that did not go through gets (issue #171; design/copy/card-proof.md, the app's stops of
 * steps 2, 3 and 5). The sentences are read from design/copy/card-proof.json.
 */
class InterruptionsViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    private fun card(reason: CardException.Reason) = Stop("card", mapOf("reason" to reason.name))

    @Test
    fun `no card sensed - how to look for the place again, and nothing about holding the card still`() {
        val none = card(CardException.Reason.NO_TAP)
        assertEquals("沒有感應到卡片。請再感應一次：把卡片平貼在手機背面，沒有反應就慢慢上下移動卡片，畫面變成「讀取中」就停住。", messages.stop(none, Messages.At.READ))
        assertEquals(ReadButton.TAP_AGAIN, readButtonAfter(none))
    }

    @Test
    fun `where a card is looked for the app's sentences never say not to move it`() {
        // The rule (design/copy/card-proof.md, after step 2): moving the card is how its place is found; it is kept still once the
        // screen says it is being read. So "不要移動" only where the sentence is about that moment.
        val still = "不要移動"
        for (key in listOf("app_read.how_android", "app_panel.android_wait", "app_demo.sense_android", "app_stops.no_tap_android")) {
            assertEquals("$key says not to move the card", false, copy.say(key).contains(still))
        }
        val reading = copy.say("app_panel.android_busy_title")
        for (key in listOf("app_panel.reading", "app_panel.signing")) assertEquals(key, true, copy.say(key).contains(still))
        assertEquals("app_stops.read_dropped_android ties it to the screen saying so", true, copy.say("app_stops.read_dropped_android").contains("「$reading」之後$still"))
    }

    @Test
    fun `a card that left - each step's own sentence, and the tap again`() {
        val left = card(CardException.Reason.DROPPED)
        // Android's own: the card is kept still once the screen says it is being read, not while it is looked for.
        assertEquals("卡片在讀取途中離開了手機。請再感應一次；畫面變成「讀取中」之後不要移動卡片，直到畫面說可以拿開。", messages.stop(left, Messages.At.READ))
        assertEquals(copy.say("app_stops.dropped_pin_kept"), messages.stop(left, Messages.At.PIN))
        assertEquals(ReadButton.TAP_AGAIN, readButtonAfter(left))
    }

    @Test
    fun `NFC turned off - step 2 names its button, a later tap is made again`() {
        val off = card(CardException.Reason.NFC_OFF)
        assertEquals(copy.say("app_stops.nfc_off"), messages.stop(off, Messages.At.READ))
        assertEquals(copy.say("app_stops.nfc_off_tap"), messages.stop(off, Messages.At.PIN))
        assertEquals(ReadButton.NFC, readButtonAfter(off))
    }

    @Test
    fun `the PIN on its way, a wrong PIN, another card`() {
        assertEquals(copy.say("app_stops.pin_maybe_received"), messages.stop(card(CardException.Reason.PIN_MAYBE_SENT), Messages.At.PIN))
        assertEquals(copy.say("app_stops.other_card"), messages.stop(Stop("other_card"), Messages.At.PIN))
        // A PIN the card refused is not said where the PIN is typed: the card proof is over, and the home screen says it.
        assertEquals(null, messages.stop(card(CardException.Reason.PIN_INCORRECT), Messages.At.PIN))
    }

    @Test
    fun `the third tap, for another list than the one the card signed, says step 5's sentences`() {
        // design/copy/card-proof.md, "5. 確認", app, the rows of 感應卡片，卡片確認: written out.
        assertEquals("這不是一開始讀到的那張卡片，PIN 碼沒有送出。請換回那張卡片，再感應一次。", messages.stop(Stop("other_card"), Messages.At.AGAIN))
        assertEquals("卡片在感應途中離開了手機。請再感應一次。", messages.stop(card(CardException.Reason.DROPPED), Messages.At.AGAIN))
        assertEquals("已取消感應，沒有公開任何東西。", messages.stop(card(CardException.Reason.CANCELLED), Messages.At.AGAIN))
        assertEquals(copy.say("app_stops.nfc_off_tap"), messages.stop(card(CardException.Reason.NFC_OFF), Messages.At.AGAIN))
        // The second tap's panel given up says nothing.
        assertEquals(null, messages.stop(card(CardException.Reason.CANCELLED), Messages.At.PIN))
    }

    @Test
    fun `a stop that ends the card proof where the PIN is typed - the card read again, unless that would stop at the same thing`() {
        // design/copy/card-proof.md, "5. 確認", app: 安全通道建立不起來時……按鈕只有「回到開頭」.
        assertEquals(PinEnd.HOME, pinEndAfter(card(CardException.Reason.CHANNEL)))
        assertEquals(PinEnd.READ_AGAIN, pinEndAfter(card(CardException.Reason.LOCKED)))
        assertEquals(PinEnd.READ_AGAIN, pinEndAfter(Stop("date_mismatch")))
    }

    private fun refused(reason: CardException.Reason, left: Int?) = Stop("card", mapOf("reason" to reason.name) + (left?.let { mapOf("tries_left" to "$it") } ?: emptyMap()))

    /** design/copy/card-proof.md, "PIN 碼不正確之後": the sentences written out, so that a change of the copy's keys shows here. */
    @Test
    fun `a PIN the card refused - the home screen says nothing was made public and the tries the card says are left`() {
        val nothing = "PIN 碼不正確，這次沒有完成，也沒有公開任何東西。"
        val again = "請先確認 PIN 碼，再重新開始。"
        assertEquals(listOf(nothing, "卡片回報還剩 2 次輸入機會；累計輸入錯誤三次，卡片會被鎖住。", again), messages.pinRefused(refused(CardException.Reason.PIN_INCORRECT, 2)))
        assertEquals(listOf(nothing, "卡片回報只剩 1 次輸入機會：再輸入錯誤一次，卡片就會被鎖住。", again), messages.pinRefused(refused(CardException.Reason.PIN_INCORRECT, 1)))
        // A number that is neither, or none: no number is written.
        for (left in listOf(null, 3, 7)) {
            assertEquals("$left", listOf(nothing, "累計輸入錯誤三次，卡片會被鎖住。", again), messages.pinRefused(refused(CardException.Reason.PIN_INCORRECT, left)))
        }
        // This PIN locked the card.
        assertEquals(
            listOf("PIN 碼不正確，已經累計輸入錯誤三次，卡片被鎖住了。這次沒有完成，也沒有公開任何東西。", "請到內政部憑證管理中心的網站解鎖。"),
            messages.pinRefused(refused(CardException.Reason.LOCKED, 0)),
        )
        // A card that was locked before took no PIN: its own sentence, where the PIN is typed.
        assertEquals(null, messages.pinRefused(refused(CardException.Reason.LOCKED, null)))
        assertEquals(copy.say("stops.card_locked"), messages.stop(refused(CardException.Reason.LOCKED, null), Messages.At.PIN))
        for (stop in listOf(card(CardException.Reason.DROPPED), card(CardException.Reason.PIN_MAYBE_SENT), Stop("other_card"), Stop("idle"))) assertEquals(stop.code, null, messages.pinRefused(stop))
    }

    /** design/copy/card-proof.md, "app：感應兩次", 輸入 PIN 碼 and 確認和進行中. */
    @Test
    fun `a tap that stopped with the PIN still good - the PIN of the field can be corrected after 取消, at the third tap too`() {
        fun after(stop: Stop, thirdTap: Boolean, typed: Boolean, shut: Boolean = false) = afterTap(stop, thirdTap, typed, shut).let { messages.stop(stop, it.at) to it.shut }
        val cancelled = card(CardException.Reason.CANCELLED)
        // The PIN is the field's: back to the screen as it was, nothing said.
        for (thirdTap in listOf(false, true)) {
            assertEquals("third tap $thirdTap", null to false, after(cancelled, thirdTap, typed = true))
            assertEquals("third tap $thirdTap, the field shut before", null to true, after(cancelled, thirdTap, typed = true, shut = true))
        }
        // The one kept since tap 2 is in no field, and the card has taken it.
        assertEquals(copy.say("app_stops.tap_cancelled") to true, after(cancelled, thirdTap = true, typed = false))
        // Anything else shuts the field, with the sentences of the tap it was.
        for (typed in listOf(false, true)) {
            assertEquals(copy.say("app_stops.other_card_declare") to true, after(Stop("other_card"), thirdTap = true, typed = typed))
            assertEquals(copy.say("app_stops.dropped") to true, after(card(CardException.Reason.DROPPED), thirdTap = true, typed = typed))
        }
        assertEquals(copy.say("app_stops.other_card") to true, after(Stop("other_card"), thirdTap = false, typed = true))
    }

    @Test
    fun `換一張卡片 is there at the second tap, until the card signed or the card proof is over`() {
        assertEquals(true, offersOtherCard(thirdTap = false, busy = null, retry = false, ended = false))
        // The tap under way: there, and shut. The card signed, and its state asked for: gone.
        assertEquals(true, offersOtherCard(thirdTap = false, busy = "", retry = false, ended = false))
        assertEquals(false, offersOtherCard(thirdTap = false, busy = copy.say("app_pin.signed"), retry = false, ended = false))
        assertEquals(false, offersOtherCard(thirdTap = true, busy = null, retry = false, ended = false))
        assertEquals(false, offersOtherCard(thirdTap = false, busy = null, retry = true, ended = false))
        assertEquals(false, offersOtherCard(thirdTap = false, busy = null, retry = false, ended = true))
    }

    @Test
    fun `a config that cannot be read, a server that does not answer - the web page's sentence, and a new card proof`() {
        for (code in listOf("malformed_response", "network")) {
            val stop = Stop("server", mapOf("code" to code))
            assertEquals(copy.say("stops.server_unreadable", "code" to code), messages.stop(stop, Messages.At.READ))
            assertEquals(ReadButton.RESTART, readButtonAfter(stop))
        }
    }
}
