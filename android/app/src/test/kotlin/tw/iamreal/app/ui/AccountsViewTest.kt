package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.flow.CardProof.Slot
import tw.iamreal.app.flow.CardProof.Status
import java.io.File

/**
 * What step 4 says of the card's status (design/copy/card-proof.md, "4. 你的帳號"): which of its screens, and
 * the sentences of each, spelled out here as the copy's examples write them.
 */
class AccountsViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    private fun slot(platform: String, current: String?, lastDeclared: String? = current, switchCount: Int = 0, known: Boolean = true) =
        Slot(platform, known, current, lastDeclared, switchCount, 5 - switchCount)

    private fun status(vararg slots: Slot, daysSince: Int? = null, dailyLimit: Boolean = false, table: List<String> = listOf("threads"), recordsPerDay: Int = 3) =
        Status("7K2Q9FM4XD", daysSince?.let { "2026-11-04" }, daysSince, slots.toList(), table, dailyLimit, recordsPerDay, "2026-11-16")

    /** Under the field of a row never declared: with the switches a typo costs. */
    private val preview = copy.say("accounts.preview_note_single", "platform" to "Threads")

    /** Where the screen already says how many switches are left. */
    private val previewCounted = "請預覽你的 Threads 個人檔案，避免打錯帳號。"

    @Test
    fun `a card that never declared, only the field to fill`() {
        val view = messages.accountsView(status(slot("threads", null))) as Messages.FillView
        assertEquals("你的 Threads 帳號", view.title)
        assertEquals(listOf(copy.say("accounts.none_yet"), copy.say("accounts.fill_one_single", "platform" to "Threads")), view.lead)
        assertEquals(listOf("threads"), view.rows.map { it.platform })
        val row = view.rows[0]
        assertEquals(listOf("Threads", "@", "", true), listOf(row.name, row.prefix, row.current, row.editable))
        // One platform, never declared: nothing under the row, and no rule of switching.
        assertEquals(emptyList<String>(), row.lines)
        assertEquals(listOf(preview), view.notes)
        assertNull(view.dailyLimit)
        assertEquals(false, view.editList)
    }

    @Test
    fun `a card that withdrew everything, the field again and what the row was`() {
        val view = messages.accountsView(status(slot("threads", null, lastDeclared = "bob", switchCount = 1), daysSince = 12)) as Messages.FillView
        assertEquals(listOf(copy.say("accounts.nothing_now"), copy.say("accounts.fill_one_single", "platform" to "Threads")), view.lead)
        assertEquals(listOf(copy.say("accounts.row_withdrawn", "last_declared" to "@bob"), copy.say("accounts.row_switches", "switches_used" to 1, "switches_left" to 4)), view.rows[0].lines)
        assertEquals(listOf(previewCounted), view.notes)
    }

    @Test
    fun `a card that declares an account, the account, when it last did, and the three actions`() {
        val view = messages.accountsView(status(slot("threads", "alice"), daysSince = 87)) as Messages.DeclaredView
        assertEquals("你的 Threads 帳號", view.title)
        assertEquals(copy.say("accounts.declared_now"), view.declaredNow)
        assertEquals(listOf(Triple("threads", null, "@alice")), view.current.map { Triple(it.platform, it.name, it.account) })
        assertEquals(copy.say("accounts.last_proof", "days_ago" to 87), view.last)
        assertEquals("更新島民證明", view.refresh)
        assertEquals(copy.say("accounts.refresh_note"), view.refreshNote)
        assertEquals("改成別的帳號", view.switchAccount)
        assertEquals(copy.say("accounts.withdraw", "account" to "@alice"), view.withdraw)
        assertNull(view.editList)
        assertNull(view.dailyLimit)
    }

    @Test
    fun `the last card proof the same day is today, not 0 days ago`() {
        val view = messages.accountsView(status(slot("threads", "alice"), daysSince = 0)) as Messages.DeclaredView
        assertEquals(copy.say("accounts.last_proof_today"), view.last)
    }

    @Test
    fun `3 records today, the account as it is and nothing to press but back to the beginning`() {
        val view = messages.accountsView(status(slot("threads", "alice"), daysSince = 0, dailyLimit = true)) as Messages.DeclaredView
        assertEquals(listOf("@alice"), view.current.map { it.account })
        assertEquals(copy.say("accounts.last_proof_today"), view.last)
        assertEquals(copy.say("stops.daily_limit", "daily_limit" to 3), view.dailyLimit)
        assertEquals(listOf<String?>(null, null, null), listOf(view.switchAccount, view.withdraw, view.editList))
    }

    @Test
    fun `3 records today, the whole of step 6 for the account declared now, with no record of today`() {
        val view = messages.hangFromLimit(status(slot("threads", "alice"), daysSince = 0, dailyLimit = true), "Threads")
        assertEquals(copy.say("hang.title_single", "platform" to "Threads"), view.title)
        assertEquals("把連結貼到個人檔案，大家就看得到。", view.why)
        assertEquals("到 Threads 貼上", view.pasteTitle)
        assertEquals(listOf(Messages.OpensProfile("打開 Threads", "打開 @alice 的 Threads 個人檔案", "https://www.threads.com/@alice")), view.profiles)
        assertEquals(listOf("按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了"), view.demoLines)
        assertEquals("@alice", view.account)
        // An account on a platform the app does not know: no button for its profile, and not the one the demonstration draws.
        val other = messages.hangFromLimit(status(slot("example", "a-b", known = false), slot("threads", "alice"), daysSince = 0, dailyLimit = true, table = listOf("example", "threads")), null)
        assertEquals(listOf("https://www.threads.com/@alice"), other.profiles.map { it.address })
        assertEquals("@alice", other.account)
    }

    @Test
    fun `3 records today, 重新放上連結 only for an account the app can hang`() {
        assertTrue(messages.canHangFromLimit(status(slot("threads", "alice"), daysSince = 0, dailyLimit = true)))
        // Everything withdrawn today: nothing to hang.
        assertEquals(false, messages.canHangFromLimit(status(slot("threads", null, lastDeclared = "alice"), daysSince = 0, dailyLimit = true)))
        // Only an account on a platform the app does not know: no profile to open, no demonstration.
        assertEquals(false, messages.canHangFromLimit(status(slot("example", "a-b", known = false), slot("threads", null), daysSince = 0, dailyLimit = true, table = listOf("example", "threads"))))
    }

    @Test
    fun `the sentence says the server's limit of a day, not 3`() {
        for (limit in listOf(1, 3, 20)) {
            val want = copy.say("stops.daily_limit", "daily_limit" to limit)
            val declared = messages.accountsView(status(slot("threads", "alice"), daysSince = 0, dailyLimit = true, recordsPerDay = limit)) as Messages.DeclaredView
            assertEquals("$limit", want, declared.dailyLimit)
            val none = messages.accountsView(status(slot("threads", null, lastDeclared = "alice"), daysSince = 0, dailyLimit = true, recordsPerDay = limit)) as Messages.FillView
            assertEquals("$limit", want, none.dailyLimit)
        }
    }

    @Test
    fun `3 records today and nothing declared, the row as it is`() {
        val view = messages.accountsView(status(slot("threads", null, lastDeclared = "alice"), daysSince = 0, dailyLimit = true)) as Messages.FillView
        assertEquals(copy.say("stops.daily_limit", "daily_limit" to 3), view.dailyLimit)
        assertEquals(false, view.rows[0].editable)
        assertEquals(emptyList<String>(), view.rows[0].lines)
        assertEquals(emptyList<String>(), view.notes)
    }

    @Test
    fun `another account, what it does and how many switches are left after it`() {
        val view = messages.switchView(status(slot("threads", "alice", switchCount = 1), daysSince = 87))
        assertEquals("你的 Threads 帳號", view.title)
        assertEquals(copy.say("accounts.declared_inline", "account" to "@alice"), view.intro)
        assertEquals("改成別的帳號", view.heading)
        // The field starts empty: the account is typed, not edited.
        assertEquals(listOf("threads", "", true), view.row!!.let { listOf(it.platform, it.current, it.editable) })
        assertEquals(emptyList<String>(), view.row!!.lines)
        assertEquals(copy.say("accounts.switch_effect", "account" to "@alice") + copy.say("accounts.switch_limit", "switches_left" to 3), view.cost)
        assertEquals(previewCounted, view.previewNote)
        assertEquals("上一步", view.back)
    }

    @Test
    fun `another account, the last switch`() {
        val view = messages.switchView(status(slot("threads", "alice", switchCount = 4), daysSince = 87))
        assertEquals(copy.say("accounts.switch_effect", "account" to "@alice") + copy.say("confirm.uses_final_switch"), view.cost)
    }

    @Test
    fun `no switch left, no field`() {
        val view = messages.switchView(status(slot("threads", "alice", switchCount = 5), daysSince = 87))
        assertEquals(copy.say("accounts.declared_inline", "account" to "@alice"), view.intro)
        assertNull(view.row)
        assertNull(view.heading)
        assertEquals(copy.say("accounts.row_used_up", "switches_used" to 5), view.cost)
        assertNull(view.previewNote)
        assertEquals("上一步", view.back)
    }

    @Test
    fun `the search handed to the map app is for the words of the copy, and nothing else goes with it`() {
        val office = java.net.URLEncoder.encode("戶政事務所", "UTF-8")
        // design/copy/card-proof.md, "1. 開始之前": the map app searches for 戶政事務所; no place is given, what is near is the map's to tell.
        assertTrue(File(System.getProperty("iamreal.copy"), "card-proof.md").readText().contains("搜尋「戶政事務所」"))
        assertEquals("geo:0,0?q=$office", FIND_OFFICE_MAP)
        assertEquals("https://www.google.com/maps/search/?api=1&query=$office", FIND_OFFICE_SITE)
    }

    // The server's table with a platform the app does not know, where the card has an account: the screens of several platforms.

    private val two = arrayOf(slot("test-example", "alice-b", known = false), slot("threads", "alice", switchCount = 1))

    @Test
    fun `accounts on several platforms, one button to change the list in place of the two`() {
        val view = messages.accountsView(status(*two, daysSince = 12)) as Messages.DeclaredView
        assertEquals("你的帳號", view.title)
        assertEquals(listOf(Triple("test-example", "test-example", "alice-b"), Triple("threads", "Threads", "@alice")), view.current.map { Triple(it.platform, it.name, it.account) })
        assertEquals(copy.say("accounts.last_proof", "days_ago" to 12), view.last)
        assertEquals("更新島民證明", view.refresh)
        assertEquals(listOf(null, null, "修改帳號清單"), listOf(view.switchAccount, view.withdraw, view.editList))
    }

    @Test
    fun `the list to change, a row for each platform`() {
        val view = messages.editListView(status(*two, daysSince = 12))
        assertEquals("你的帳號", view.title)
        assertEquals(listOf(copy.say("accounts.current")), view.lead)
        assertEquals(true, view.editList)
        val (other, threads) = view.rows
        // Kept as the server sent it: no field, no prefix, no preview.
        assertEquals(listOf("test-example", "", "alice-b", false), listOf(other.name, other.prefix, other.current, other.editable))
        assertEquals(listOf("Threads", "@", "alice", true), listOf(threads.name, threads.prefix, threads.current, threads.editable))
        assertEquals(listOf(copy.say("accounts.row_switches", "switches_used" to 1, "switches_left" to 4)), threads.lines)
        assertEquals(listOf(copy.say("accounts.how_change") + copy.say("accounts.switches_limited"), previewCounted), view.notes)
    }

    @Test
    fun `several platforms and nothing declared, the rules of the list under it`() {
        val never = messages.accountsView(status(slot("threads", null), table = listOf("threads", "x"))) as Messages.FillView
        assertEquals("你的帳號", never.title)
        assertEquals(listOf(copy.say("accounts.none_yet"), copy.say("accounts.fill_one")), never.lead)
        assertEquals(listOf(copy.say("accounts.row_unused")), never.rows[0].lines)
        assertEquals(copy.say("accounts.one_per_platform") + copy.say("accounts.switches_limited"), never.notes[0])
        val nothing = messages.accountsView(status(slot("threads", null, lastDeclared = "bob"), daysSince = 3, table = listOf("threads", "x"))) as Messages.FillView
        assertEquals(copy.say("accounts.how_change") + copy.say("accounts.switches_limited"), nothing.notes[0])
    }

    @Test
    fun `withdrawing from the settings, the account the card declares and that one thing to do`() {
        val view = messages.withdrawView(status(slot("threads", "alice"), daysSince = 12))!!
        assertEquals("你的 Threads 帳號", view.title)
        assertEquals("這張卡片現在對應：", view.declaredNow)
        assertEquals(listOf("@alice"), view.current.map { it.account })
        assertEquals("上次用自然人憑證簽署：12 天前", view.last)
        assertEquals("停用 @alice 的島民證明", view.withdraw)
        // Nothing to withdraw, and no record more of the card today.
        assertNull(messages.withdrawView(status(slot("threads", null))))
        assertNull(messages.withdrawView(status(slot("threads", "alice"), daysSince = 0, dailyLimit = true)))
    }
}
