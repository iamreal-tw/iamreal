package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.reminder.FakeAlarm
import tw.iamreal.app.reminder.Interval
import tw.iamreal.app.reminder.MemoryStorage
import tw.iamreal.app.reminder.Reminders
import java.io.File
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** The reminder on the home screen (design/copy/app.md, "主畫面", "過卡提醒"): asked about once, then a row that opens its interval and time. */
class ReminderModelTest {
    private val app = Copy(File(System.getProperty("iamreal.copy"), "app.json").readText())
    private val storage = MemoryStorage()
    private val alarm = FakeAlarm()

    /** A Monday: the example of design/copy/app.md. */
    private var now = LocalDateTime.parse("2026-11-16T12:00")

    private fun opened() = ReminderModel(Reminders(storage, alarm), app, today = { now.toLocalDate() }, now = { now })

    /** The system lets the app notify, or not; [asked] how many times it was asked. */
    private var asked = 0

    private fun ReminderModel.system(allows: Boolean) = apply {
        askPermission = { told ->
            asked++
            told(allows)
        }
    }

    @Test
    fun `不用, and it is not asked again, the app opened again and another card proof done too`() {
        val r = opened()
        assertTrue(r.home.ask)
        r.answerAsk(open = false)
        assertEquals(HomeReminder(on = false, day = null, ask = false, expires = null), r.home)
        assertEquals(Screen.CARD_PROOF, r.screen)
        val again = opened()
        again.cardProofDone(null)
        assertFalse(again.home.ask)
        assertEquals(mapOf("asked" to "true"), storage.values)
        assertNull(alarm.at)
    }

    @Test
    fun `not answered, it is still asked when the app opens again`() {
        opened().cardProofDone(null)
        assertTrue(opened().home.ask)
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun `開啟提醒 opens the interval and time, and the system is asked only by the button there`() {
        val r = opened().system(allows = true)
        r.answerAsk(open = true)
        assertEquals(Screen.SCHEDULE, r.screen)
        assertEquals(LocalDate.parse("2027-02-08"), r.draftDay)
        assertEquals(LocalTime.of(21, 0), r.draftTime)
        assertEquals(0, asked)
        r.saveSchedule()
        assertEquals(1, asked)
        assertEquals(Screen.CARD_PROOF, r.screen)
        assertEquals(HomeReminder(on = true, day = LocalDate.parse("2027-02-08"), ask = false, expires = null), r.home)
        assertEquals(LocalDateTime.parse("2027-02-08T21:00"), alarm.at)
    }

    @Test
    fun `開啟提醒 and then 取消, or the system says no, it is off and not asked again`() {
        val r = opened().system(allows = false)
        r.answerAsk(open = true)
        r.saveSchedule()
        assertTrue(r.scheduleDenied)
        assertEquals(Screen.SCHEDULE, r.screen)
        r.closeSchedule()
        assertEquals(HomeReminder(on = false, day = null, ask = false, expires = null), r.home)
        assertEquals(mapOf("asked" to "true"), storage.values)
    }

    @Test
    fun `關閉提醒 goes back to the home screen, the alarm cancelled and the four things gone`() {
        val r = opened().system(allows = true)
        r.openSchedule()
        r.saveSchedule()
        r.openSchedule()
        r.turnOff()
        assertEquals(Screen.CARD_PROOF, r.screen)
        assertEquals(HomeReminder(on = false, day = null, ask = false, expires = null), r.home)
        assertEquals(mapOf("asked" to "true"), storage.values)
        assertNull(alarm.at)
    }

    @Test
    fun `a card proof done with the reminder on, its day is counted from that day`() {
        val r = opened().system(allows = true)
        r.openSchedule()
        r.saveSchedule()
        now = LocalDateTime.parse("2027-01-04T12:00")
        r.cardProofDone(null)
        assertEquals(LocalDate.parse("2027-03-29"), r.home.day)
        // Its day came: nothing written until the next card proof.
        now = LocalDateTime.parse("2027-03-29T21:00")
        assertNull(r.home.day)
        assertTrue(r.home.on)
    }

    @Test
    fun `a certificate that ends before the reminder's day is told, asked about, on, and while choosing`() {
        val sentence = "這張自然人憑證在 2027-01-15 到期，比下次提醒早。到期之後要展期或換新卡，才能再更新島民證明。"
        val r = opened().system(allows = true)
        r.cardProofDone(LocalDate.parse("2027-01-15"))
        assertEquals(sentence, r.home.expires)
        r.answerAsk(open = true)
        assertEquals(sentence, r.draftExpires)
        r.chooseInterval(Interval.WEEKS_4)
        assertNull("a month on is before the end", r.draftExpires)
        r.chooseInterval(Interval.WEEKS_12)
        r.saveSchedule()
        assertEquals(sentence, r.home.expires)
        // In memory only: the app opened again does not know it.
        assertFalse(storage.values.values.any { "2027-01-15" in it })
        assertNull(opened().home.expires)
        // The card proof of another card, or one that withdrew everything: not this certificate any more.
        r.forgetCertificate()
        assertNull("the phone forgot the island proof", r.home.expires)
        r.cardProofDone(LocalDate.parse("2029-01-15"))
        assertNull(r.home.expires)
    }

    @Test
    fun `off and answered, nothing is said of the certificate on the home screen`() {
        val r = opened()
        r.cardProofDone(LocalDate.parse("2027-01-15"))
        r.answerAsk(open = false)
        assertNull(r.home.expires)
    }

    @Test
    fun `the last day the certificate is valid may be the reminder's day`() {
        val r = opened()
        r.cardProofDone(LocalDate.parse("2027-02-08"))
        assertNull(r.home.expires)
        r.cardProofDone(LocalDate.parse("2027-02-07"))
        assertTrue(r.home.expires != null)
    }
}
