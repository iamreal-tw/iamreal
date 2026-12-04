package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.CardProof.Recorded
import tw.iamreal.app.flow.CardProof.Row
import java.io.File

/**
 * What the screens after the submission say of the server's answer
 * (design/copy/card-proof.md, "6. 掛上去" and the rare cases): the sentences
 * are read from design/copy/card-proof.json, and the expected ones are
 * spelled out here as the copy's examples write them.
 */
class DoneViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    private fun row(platform: String, kind: String, username: String, current: String? = null, previous: String? = null, switchesLeft: Int? = null, known: Boolean = true) =
        Row(platform, known, kind, username, current, previous, switchesLeft)

    private fun done(expected: List<Row>, kinds: List<Recorded>?, mismatches: List<String> = emptyList()): CardProof.Done =
        CardProof.Done(
            expected,
            CardProof.Answer(138, "3f".repeat(32), 128, "5e3d92c8bbb9", kinds, mismatches),
            "2026-11-16", "7K2Q9FM4XD",
            expected.filter { it.kind != "withdraw" }.map { it.platform to it.username },
            java.time.LocalDate.parse("2031-05-01"),
        )

    private fun lines(row: Messages.DoneRow) = listOf(row.platform, row.username, row.kind, row.expected, row.switchUsed)

    @Test
    fun `a first declaration, recorded as the screen said`() {
        val d = done(listOf(row("threads", "first", "alice")), listOf(Recorded("threads", "first", "alice", 1)))
        val view = messages.done(d, "Threads")
        assertNull(view.mismatch)
        assertEquals(copy.say("done.record_single"), view.record)
        assertNull(view.kindsUnreadable)
        assertEquals(listOf(listOf("threads", "alice", copy.say("kinds.first"), null, null)), view.rows.map(::lines))
        // The card's first record: nothing under the two things (a new card's new link is in the FAQ).
        assertEquals(emptyList<String>(), view.notes)
    }

    @Test
    fun `the card had an account before, by its state when step 5 asked (#1002)`() {
        val refresh = row("threads", "refresh", "alice", current = "alice")
        val switch = row("threads", "switch", "carol.tw", current = "alice", previous = "alice")
        // After 停用: the same account again, and another.
        val again = row("threads", "refresh", "alice")
        val another = row("threads", "switch", "carol.tw", previous = "alice")
        val first = row("threads", "first", "alice")
        for ((row, had) in listOf(refresh to true, switch to true, again to false, another to false, first to false)) {
            assertEquals(row.kind, had, messages.hadAccount(done(listOf(row), listOf(Recorded("threads", row.kind, row.username, 1)))))
            assertEquals("${row.kind}, not said", had, messages.hadAccount(done(listOf(row), null)))
        }
    }

    @Test
    fun `a first declaration, step 6 whole`() {
        val d = done(listOf(row("threads", "first", "alice")), listOf(Recorded("threads", "first", "alice", 1)))
        val view = messages.done(d, "Threads")
        // Step 6, as design/copy/card-proof.md's example writes it (app).
        assertEquals(copy.say("hang.title_single", "platform" to "Threads"), view.hangTitle)
        assertEquals("把連結貼到個人檔案，大家就看得到。", view.why)
        assertEquals("到 Threads 貼上", view.pasteTitle)
        assertEquals(listOf(Messages.OpensProfile("打開 Threads", "打開 @alice 的 Threads 個人檔案", "https://www.threads.com/@alice")), view.profiles)
        assertEquals(listOf("按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了"), view.demoLines)
        assertEquals(false, view.showRecord)
    }

    @Test
    fun `another account, the same two things of step 6 as a first one`() {
        val expected = listOf(row("threads", "switch", "carol.tw", current = "alice", previous = "alice", switchesLeft = 4))
        val view = messages.done(done(expected, listOf(Recorded("threads", "switch", "carol.tw", 1))), "Threads")
        val first = messages.done(done(listOf(row("threads", "first", "alice")), listOf(Recorded("threads", "first", "alice", 1))), "Threads")
        assertEquals(listOf(first.hangTitle, first.why, first.pasteTitle), listOf(view.hangTitle, view.why, view.pasteTitle))
        assertEquals(listOf("按「複製連結」，再按「打開 Threads」", "按「編輯個人檔案」", "按「連結」", "按「新增連結」", "在「網址」貼上剛才複製的連結，按右上角的「完成」", "個人檔案上多了一行連結，就放好了"), view.demoLines)
        assertEquals(emptyList<String>(), view.notes)
    }

    @Test
    fun `a card that declares on a platform the app does not know too, the sentences of several`() {
        val expected = listOf(row("test-example", "refresh", "a-b", current = "a-b", known = false), row("threads", "refresh", "alice", current = "alice"))
        val view = messages.done(done(expected, listOf(Recorded("test-example", "refresh", "a-b", 1), Recorded("threads", "refresh", "alice", 1))), null)
        assertEquals(copy.say("hang.title"), view.hangTitle)
        assertEquals(copy.say("done.anyone"), view.why)
        // No page of an account on a platform the app does not know.
        assertEquals(listOf(Messages.OpensProfile("打開 Threads", "打開 @alice 的 Threads 個人檔案", "https://www.threads.com/@alice")), view.profiles)
        assertEquals(emptyList<String>(), view.notes)
        assertEquals("到 Threads 貼上", view.pasteTitle)
    }

    @Test
    fun `the record is shown only where it is not what step 5 said`() {
        val shown = row("threads", "first", "alice")
        assertEquals(false, messages.done(done(listOf(shown), listOf(Recorded("threads", "first", "alice", 1))), "Threads").showRecord)
        assertEquals(true, messages.done(done(listOf(shown), listOf(Recorded("threads", "first", "bob", 1)), listOf("threads")), "Threads").showRecord)
    }

    @Test
    fun `kinds the app cannot read, only that the list was recorded`() {
        val view = messages.done(done(listOf(row("threads", "first", "alice")), null), "Threads")
        assertEquals(listOf(null, null), listOf(view.mismatch, view.record))
        assertEquals(copy.say("done.kinds_unreadable"), view.kindsUnreadable)
        assertEquals(0, view.rows.size)
        assertEquals(emptyList<String>(), view.notes)
    }

    @Test
    fun `other cards declare the account too, said once per such account and not of one withdrawn`() {
        val expected = listOf(row("test-example", "withdraw", "a-b", current = "a-b", known = false), row("threads", "refresh", "alice", current = "alice"))
        val view = messages.done(done(expected, listOf(Recorded("test-example", "withdraw", "a-b", 4), Recorded("threads", "refresh", "alice", 2))), null)
        // An account withdrawn and the list not empty: its link can be taken down. Then the other cards.
        assertEquals(listOf(copy.say("done.withdrawn_link"), copy.say("done.other_cards", "account" to "@alice")), view.notes)
        assertEquals(copy.say("done.record_list"), view.record)
        // One card, or a number the answer does not have: nothing said.
        for (cards in listOf(1L, 0L, null)) {
            assertEquals(emptyList<String>(), messages.done(done(listOf(expected[1]), listOf(Recorded("threads", "refresh", "alice", cards))), "Threads").notes)
        }
    }

    @Test
    fun `a switch recorded where the screen said the account stays`() {
        // A card's state that hid the switch: the screen took bob for the account declared now.
        val shown = row("threads", "refresh", "bob", current = "bob")
        val view = messages.done(done(listOf(shown), listOf(Recorded("threads", "switch", "bob", 1)), listOf("threads")), "Threads")
        assertEquals(copy.say("done.mismatch"), view.mismatch)
        assertEquals(
            listOf(
                listOf(
                    "threads", "bob", copy.say("kinds.switch", "previous" to "@bob"),
                    copy.say("done.mismatch_expected", "expected" to copy.say("kinds.unchanged")),
                    copy.say("done.mismatch_switch_used"),
                ),
            ),
            view.rows.map(::lines),
        )
    }

    @Test
    fun `another account, a platform more and a platform less`() {
        val expected = listOf(row("test-example", "refresh", "a-b", current = "a-b", known = false), row("threads", "refresh", "alice", current = "alice"))
        val kinds = listOf(Recorded("threads", "refresh", "carol", 1), Recorded("x-new", "switch", "zed", 1))
        val view = messages.done(done(expected, kinds, listOf("test-example", "threads", "x-new")), null)
        assertEquals(copy.say("done.mismatch"), view.mismatch)
        assertEquals(
            listOf(
                // Step 5 showed it, the answer has nothing: no sentence of what was recorded.
                listOf("test-example", "a-b", null, copy.say("done.mismatch_expected", "expected" to copy.say("kinds.unchanged")), null),
                listOf("threads", "carol", copy.say("kinds.again"), copy.say("done.mismatch_expected", "expected" to copy.say("kinds.unchanged")), null),
                // The answer has a platform step 5 did not show: a switch from an account the app does not have.
                listOf("x-new", "zed", null, copy.say("done.mismatch_expected", "expected" to copy.say("done.mismatch_no_platform")), copy.say("done.mismatch_switch_used")),
            ),
            view.rows.map(::lines),
        )
        assertEquals(listOf(false, true, false), view.rows.map { it.known })
    }

    @Test
    fun `every account withdrawn, that it was and that the link can be taken down`() {
        assertEquals(listOf("已停用島民證明", "你可以拿掉 Threads 個人檔案上的證明連結。"), messages.withdrawn("Threads"))
        // With several platforms, the sentence of an account withdrawn.
        assertEquals(listOf("已停用島民證明", "已經拿掉的帳號，個人檔案上的連結也可以刪掉。"), messages.withdrawn(null))
        // That sentence is step 6's only when the list still has an account.
        val d = done(listOf(row("threads", "withdraw", "alice", current = "alice")), listOf(Recorded("threads", "withdraw", "alice", 0)))
        assertEquals(emptyList<String>(), messages.done(d, "Threads").notes)
    }

    @Test
    fun `everything withdrawn and recorded otherwise, what was recorded`() {
        val d = done(listOf(row("threads", "withdraw", "alice", current = "alice")), listOf(Recorded("threads", "withdraw", "bob", 0)), listOf("threads"))
        val view = messages.done(d, "Threads")
        assertEquals(copy.say("done.mismatch"), view.mismatch)
        assertEquals(true, view.showRecord)
        assertEquals(copy.say("done.record_withdraw_all"), view.record)
    }
}
