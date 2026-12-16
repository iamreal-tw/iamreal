package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.flow.CardProof.Consequence
import tw.iamreal.app.flow.CardProof.Row
import tw.iamreal.app.flow.CardProof.Slot
import tw.iamreal.app.flow.CardProof.Status
import java.io.File

/**
 * What 用自然人憑證簽署 and the confirmation say of the list that is signed (design/copy/card-proof.md, "5. 確認"): all of what is
 * made public in the frame, and the notes, the line about 隱私權說明 and the button outside it. Written out here for one platform.
 */
class ConfirmViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    private fun row(platform: String, kind: String, username: String, current: String? = null, previous: String? = null, switchesLeft: Int? = null, known: Boolean = true) =
        Row(platform, known, kind, username, current, previous, switchesLeft)

    private fun list(vararg rows: Row) =
        Consequence(rows.filter { it.kind != "withdraw" }.map { it.platform to it.username }, rows.toList(), "2026-11-16", ByteArray(0))

    private val one = Status("7K2Q9FM4XD", "2026-11-04", 12, listOf(Slot("threads", true, "alice", "alice", 0, 5)), listOf("threads"), false, 3, "2026-11-16")
    private val several = Status(
        "7K2Q9FM4XD", "2026-11-04", 12,
        listOf(Slot("test-example", false, "alice-b", "alice-b", 0, 5), Slot("threads", true, "alice", "alice", 0, 5)),
        listOf("threads"), false, 3, "2026-11-16",
    )

    private val sentence = "有人用一張自然人憑證，表示這個 Threads 帳號是台灣人"
    private val private = copy.say("app_sign.private") to null
    private val cannotDelete = copy.say("app_sign.cannot_delete")
    private val kept = listOf(private, "公開之後無法刪除。即使之後改帳號或停用島民證明，已公開的紀錄也會永久保留。" to cannotDelete)
    private val withdrawn = listOf(private, copy.say("app_sign.withdraw_kept", "cannot_delete" to cannotDelete) to cannotDelete)
    private val dated = listOf("簽署日期" to "2026-11-16", "島民編號" to "7K2Q9FM4XD 開頭")

    private fun notes(view: List<Messages.Note>) = view.map { it.text to it.strong }
    private fun facts(framed: Messages.Framed?) = framed!!.facts.map { it.label to it.value }

    /** One platform: no list, so none of a list's sentences. */
    private fun assertNoList(view: Messages.ConfirmView) {
        assertNull(view.withdrawStays)
        assertNull(view.listedTogether)
    }

    // 用自然人憑證簽署 --------------------------------------------------------------------

    @Test
    fun `what is signed before a confirmation is the sentence and the account alone`() {
        val view = messages.signView(Signs.Declares("@alice"))
        assertEquals("你要簽署的是：", view.intro)
        assertEquals(sentence to "@alice", view.framed!!.sentence to view.framed!!.account)
        // The short ID is not known before the card signs.
        assertEquals(emptyList<Pair<String, String>>(), facts(view.framed))
        assertEquals(emptyList<Messages.Note>(), view.notes)
        assertNull(view.agree)
        assertEquals("感應卡片，開始簽署", view.button)
    }

    @Test
    fun `a withdrawal signed, what it does and the account`() {
        val view = messages.signView(Signs.Withdraws("@alice"))
        assertEquals("停用這個 Threads 帳號的島民證明" to "@alice", view.framed!!.sentence to view.framed!!.account)
        assertNull(view.agree)
        assertEquals("感應卡片，開始簽署", view.button)
    }

    @Test
    fun `an update says all that is made public, since no confirmation follows`() {
        val view = messages.signView(Signs.Publishes("@alice", Published("alice", "2026-11-16", "7K2Q9FM4XD")))
        assertEquals("簽署後，會公開下列資訊：", view.intro)
        assertEquals(sentence to "@alice", view.framed!!.sentence to view.framed!!.account)
        assertEquals(listOf("簽署日期" to "2026-11-16（今天）", "島民編號" to "7K2Q9FM4XD 開頭"), facts(view.framed))
        assertEquals(listOf(private, cannotDelete to cannotDelete), notes(view.notes))
        assertEquals(copy.say("app_sign.agree_sign"), view.agree)
        assertTrue(view.agree!!.contains("{terms_of_use}"))
        assertEquals("感應卡片，簽署並公開", view.button)
    }

    @Test
    fun `the list chosen on the accounts is not said again`() {
        val view = messages.signView(Signs.Chosen)
        assertNull(view.intro)
        assertNull(view.framed)
        assertEquals("感應卡片，開始簽署", view.button)
    }

    // The confirmation -------------------------------------------------------------------

    @Test
    fun `a first account, the sentence as on the island proof, the two notes and 公開島民證明`() {
        // The account taken back after a withdrawal is the same as a first one.
        for (view in listOf(messages.confirmView(list(row("threads", "first", "alice")), one), messages.confirmView(list(row("threads", "refresh", "alice", current = null)), one))) {
            assertEquals("確認公開", view.title)
            assertEquals("按下後，會公開下列資訊：", view.intro)
            assertEquals(sentence to "@alice", view.framed!!.sentence to view.framed!!.account)
            assertEquals(dated, facts(view.framed))
            assertEquals(kept, notes(view.notes))
            assertEquals(copy.say("app_sign.agree_publish"), view.agree)
            assertTrue(view.agree!!.contains("{terms_of_use}"))
            assertEquals("公開島民證明", view.button)
            assertNoList(view)
        }
    }

    @Test
    fun `the same account again, as any other`() {
        val view = messages.confirmView(list(row("threads", "refresh", "alice", current = "alice")), one)
        assertEquals(dated, facts(view.framed))
        assertEquals(kept, notes(view.notes))
        assertEquals("公開島民證明", view.button)
        assertNoList(view)
    }

    @Test
    fun `a switch, what anyone sees after it with the switches left first, and 改成 the new account`() {
        val linked = "改了之後，任何人都看得出 @alice 和 @carol.tw 用的是同一張自然人憑證。"
        for ((left, uses) in listOf(1 to "這次會用掉一次改帳號的機會，之後還可以改 1 次。", 0 to "這次會用掉最後一次改帳號的機會。之後這個平台不能再改成別的帳號。")) {
            val view = messages.confirmView(list(row("threads", "switch", "carol.tw", current = "alice", previous = "alice", switchesLeft = left)), one)
            assertEquals("確認公開", view.title)
            assertEquals(sentence to "@carol.tw", view.framed!!.sentence to view.framed!!.account)
            assertEquals(dated, facts(view.framed))
            assertEquals(listOf(linked + uses to null) + kept, notes(view.notes))
            assertEquals("改成 @carol.tw", view.button)
            assertNoList(view)
        }
    }

    @Test
    fun `the account withdrawn, what the search finds after it, and the button that names it`() {
        val view = messages.confirmView(list(row("threads", "withdraw", "alice", current = "alice")), one)
        assertEquals("確認停用", view.title)
        assertEquals("停用這個 Threads 帳號的島民證明" to "@alice", view.framed!!.sentence to view.framed!!.account)
        assertEquals(dated, facts(view.framed))
        assertEquals(listOf("停用後，在網站上搜尋 @alice，會找不到你的島民證明。之後想恢復，可以再簽署一次。" to null) + withdrawn, notes(view.notes))
        assertEquals("停用即表示你接受{privacy_statement}。", view.agree)
        assertEquals("停用 @alice 的島民證明", view.button)
        assertNoList(view)
    }

    @Test
    fun `several platforms, the list's own sentences and no frame`() {
        val same = row("test-example", "refresh", "alice-b", current = "alice-b", known = false)
        val changed = messages.confirmView(list(same, row("threads", "withdraw", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.intro"), changed.intro)
        assertNull(changed.framed)
        assertEquals(copy.say("confirm.withdraw_stays"), changed.withdrawStays)
        assertEquals(copy.say("confirm.listed_together"), changed.listedTogether)
        assertEquals(kept, notes(changed.notes))
        assertEquals(copy.say("confirm.button_declare"), changed.button)

        val refreshed = messages.confirmView(list(same, row("threads", "refresh", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.button_refresh"), refreshed.button)
        assertNull(refreshed.withdrawStays)

        val none = messages.confirmView(list(row("test-example", "withdraw", "alice-b", current = "alice-b", known = false), row("threads", "withdraw", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.intro_withdraw_all"), none.intro)
        assertNull(none.framed)
        assertNull(none.withdrawStays)
        assertNull(none.listedTogether)
        assertEquals(withdrawn, notes(none.notes))
        assertEquals(copy.say("confirm.button_withdraw_all"), none.button)
    }
}
