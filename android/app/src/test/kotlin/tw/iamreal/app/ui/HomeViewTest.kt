package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.home.KeptProof
import tw.iamreal.app.home.ProofDisplay
import java.io.File
import java.time.LocalDate

/**
 * What the home screen says of the island proof the phone keeps (design/copy/app.md, "主畫面", "有島民證明時"), on a day
 * the test gives: the days since the last card proof are the phone's to count, from the date kept.
 */
class HomeViewTest {
    private val dir = File(System.getProperty("iamreal.copy"))
    private val app = Copy(File(dir, "app.json").readText())
    private val card = Copy(File(dir, "card-proof.json").readText())
    private val alice = KeptProof("7K2Q9FM4XD", "alice", 1284, LocalDate.parse("2026-11-06"), null, "0123456789ab")

    private val off = HomeReminder(on = false, day = null, ask = false, expires = null)

    private fun on(today: String, kept: KeptProof = alice, reminder: HomeReminder = off, paused: Boolean = false, finished: JustFinished? = null) =
        homeView(app, card, kept, LocalDate.parse(today), reminder, "https://test.iamreal.tw", paused, finished)

    @Test
    fun `the offline home screen reads the stop notice and offers no sharing`() {
        val hidden = alice.copy(account = "", hiddenBy = ProofDisplay.ACCOUNT_OWNER, cardImageVersion = null)
        val view = on("2026-11-18", hidden, finished = JustFinished(Finished.SWITCHED, LocalDate.parse("2026-11-18")))
        assertEquals(card.say("display_stop.owner_hidden"), view.cardTold)
        assertEquals(HomeAction.UPDATE, view.main?.action)
        assertFalse(view.rows.any { it.action == HomeAction.HANG || it.action == HomeAction.SHARE || it.action == HomeAction.FACES })
        assertNull(on("2026-11-18", hidden, paused = true).main)
        assertEquals("", view.shared)
        assertNull(view.finishedTitle)
    }

    @Test
    fun `12 days on, the date line, and 分享到 Threads is the main button`() {
        val v = on("2026-11-18")
        assertEquals("上次用自然人憑證簽署：12 天前", v.checked)
        assertFalse(v.stale)
        assertEquals(HomeAction.SHARE, v.main?.action)
        assertEquals("分享到 Threads", v.main?.label)
        assertEquals(listOf("換一張卡面", "更新島民證明", "放到 Threads 個人檔案上", "提醒我更新"), v.rows.map { it.label })
        assertEquals(listOf(HomeAction.FACES, HomeAction.UPDATE, HomeAction.HANG, HomeAction.REMIND), v.rows.map { it.action })
    }

    @Test
    fun `right after a card proof, that it is done and to share it, and nothing of it otherwise`() {
        val share = "分享給朋友，讓更多人知道島民證明。"
        for ((did, title) in listOf(Finished.GOT to "你的島民證明完成了", Finished.UPDATED to "島民證明更新好了", Finished.SWITCHED to "島民證明改到 @alice 了")) {
            val v = on("2026-11-06", finished = JustFinished(did, LocalDate.parse("2026-11-06")))
            assertEquals(title to share, v.finishedTitle to v.finishedShare)
            assertEquals(HomeAction.SHARE, v.main?.action)
        }
        // The app still open the next day: no longer.
        val later = on("2026-11-07", finished = JustFinished(Finished.GOT, LocalDate.parse("2026-11-06")))
        assertNull(later.finishedTitle)
        assertNull(later.finishedShare)
        val usual = on("2026-11-06")
        assertNull(usual.finishedTitle)
        assertNull(usual.finishedShare)
    }

    @Test
    fun `on the day of the last card proof, today`() {
        assertEquals("上次用自然人憑證簽署：今天", on("2026-11-06").checked)
    }

    @Test
    fun `90 days on is not yet over three months`() {
        val v = on("2027-02-04")
        assertEquals("上次用自然人憑證簽署：90 天前", v.checked)
        assertFalse(v.stale)
    }

    @Test
    fun `100 days on, the amber line, 更新島民證明 is the main button and sharing moves to the rows`() {
        val v = on("2027-02-14")
        assertEquals("上次用自然人憑證簽署是 100 天前，超過建議的三個月", v.checked)
        assertTrue(v.stale)
        assertEquals(HomeAction.UPDATE, v.main?.action)
        assertEquals("更新島民證明", v.main?.label)
        assertEquals(listOf("分享到 Threads", "換一張卡面", "放到 Threads 個人檔案上", "提醒我更新"), v.rows.map { it.label })
        assertEquals(listOf(HomeAction.SHARE, HomeAction.FACES, HomeAction.HANG, HomeAction.REMIND), v.rows.map { it.action })
    }

    @Test
    fun `the reminder's row says the next day, or that it is off`() {
        assertEquals("沒開", on("2026-11-18").rows.last().value)
        assertEquals("2027-02-08", on("2026-11-18", reminder = off.copy(on = true, day = LocalDate.parse("2027-02-08"))).rows.last().value)
        assertEquals("on, and its day has come: nothing written", null, on("2026-11-18", reminder = off.copy(on = true)).rows.last().value)
    }

    @Test
    fun `not asked yet, the question is in the place of the reminder's row`() {
        val v = on("2026-11-18", reminder = off.copy(ask = true))
        assertEquals(listOf(HomeAction.FACES, HomeAction.UPDATE, HomeAction.HANG), v.rows.map { it.action })
        assertEquals(HomeAsk("三個月後提醒你更新島民證明？", yes = "開啟提醒", no = "不用"), v.ask)
        assertNull("answered, the row", on("2026-11-18").ask)
    }

    @Test
    fun `a certificate that ends before the reminder is said, asked about or on`() {
        assertNull(on("2026-11-18").expires)
        assertEquals("E", on("2026-11-18", reminder = off.copy(ask = true, expires = "E")).expires)
        assertEquals("E", on("2026-11-18", reminder = off.copy(on = true, expires = "E")).expires)
    }

    @Test
    fun `without an island proof, the reminder's row only while it is on`() {
        assertNull(remindRowWithoutProof(app, off))
        assertNull("nothing is asked without an island proof", remindRowWithoutProof(app, off.copy(ask = true)))
        assertEquals(HomeRow(HomeAction.REMIND, "提醒我更新", "2027-02-08"), remindRowWithoutProof(app, off.copy(on = true, day = LocalDate.parse("2027-02-08"))))
    }

    @Test
    fun `sharing posts the sentence with the ordinal and the account, and the card's page with its version`() {
        assertEquals(
            "我取得了第 1,284 張島民證明，表示 Threads 的 @alice 是台灣人。\nhttps://test.iamreal.tw/p/7K2Q9FM4XD?v=0123456789ab",
            on("2026-11-18").shared,
        )
        assertEquals(
            "我取得了一張島民證明，表示 Threads 的 @alice 是台灣人。\nhttps://test.iamreal.tw/p/7K2Q9FM4XD",
            on("2026-11-18", alice.copy(ordinal = null, cardImageVersion = null)).shared,
        )
    }

    @Test
    fun `the card is told with all it writes, the sentence, the ordinal and the day, and opens the card's page`() {
        val v = on("2026-11-18")
        assertEquals("島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 1,284 張。2026-11-06 簽署。", v.cardTold)
        assertEquals("島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。2026-11-06 簽署。", on("2026-11-18", alice.copy(ordinal = null)).cardTold)
        assertEquals("https://test.iamreal.tw/p/7K2Q9FM4XD", v.page)
    }

    @Test
    fun `card proofs stopped, 更新島民證明 is not there, the sentence is in its place`() {
        for (today in listOf("2026-11-18", "2027-03-01")) {
            val v = on(today, paused = true)
            assertEquals(HomeAction.SHARE, v.main?.action)
            assertEquals(listOf(HomeAction.FACES, HomeAction.HANG, HomeAction.REMIND), v.rows.map { it.action })
        }
    }
}
