package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.flow.CardProof.Consequence
import tw.iamreal.app.flow.CardProof.Row
import tw.iamreal.app.flow.CardProof.Slot
import tw.iamreal.app.flow.CardProof.Status
import java.io.File

/**
 * What step 5 says of the list to be signed (design/copy/card-proof.md, "5. 確認"): its first sentence, the sentence
 * printed with one platform or the list with several, the points and the button: which sentences of the copy, with which values.
 */
class ConfirmViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private val messages = Messages(copy)

    private fun row(platform: String, kind: String, username: String, current: String? = null, previous: String? = null, switchesLeft: Int? = null, known: Boolean = true) =
        Row(platform, known, kind, username, current, previous, switchesLeft)

    private fun list(vararg rows: Row) =
        Consequence(rows.filter { it.kind != "withdraw" }.map { it.platform to it.username }, rows.toList(), false, "2026-11-16", ByteArray(0))

    private val one = Status("7K2Q9FM4XD", "2026-11-04", 12, listOf(Slot("threads", true, "alice", "alice", 0, 5)), listOf("threads"), false, 3, "2026-11-16")
    private val several = Status(
        "7K2Q9FM4XD", "2026-11-04", 12,
        listOf(Slot("test-example", false, "alice-b", "alice-b", 0, 5), Slot("threads", true, "alice", "alice", 0, 5)),
        listOf("threads"), false, 3, "2026-11-16",
    )

    private val cannotDelete = copy.say("confirm.cannot_delete")
    private val stays = copy.say("confirm.stays", "cannot_delete" to cannotDelete)
    private val private = copy.say("confirm.private")
    private val holder = copy.say("confirm.holder")
    private val kept = listOf(stays to cannotDelete, private to null, holder to null)
    private val withdrawn = listOf(
        copy.say("confirm.stays_withdraw", "cannot_delete" to cannotDelete) to cannotDelete,
        private to null,
        copy.say("confirm.holder_withdraw") to null,
    )

    private fun sentence(account: String) = copy.say("confirm.sentence", "platform" to "Threads", "account" to account)
    private val dated = copy.say("confirm.dated", "date" to "2026-11-16", "short_id" to "7K2Q9FM4XD")
    private val linked = copy.say("confirm.linked", "previous" to "@alice", "account" to "@carol.tw")

    private fun points(view: Messages.ConfirmView) = view.points.map { it.text to it.strong }

    /** One platform: no list, so none of a list's sentences. */
    private fun assertNoList(view: Messages.ConfirmView) {
        assertNull(view.withdrawStays)
        assertNull(view.listedTogether)
    }

    @Test
    fun `a first account, the sentence printed as it is, the three points and 取得島民證明`() {
        val view = messages.confirmView(list(row("threads", "first", "alice")), one)
        assertEquals(copy.say("confirm.intro_sentence"), view.intro)
        assertEquals(sentence("@alice"), view.printed!!.sentence)
        assertEquals(dated, view.printed!!.dated)
        assertNull(view.printed!!.unchanged)
        assertNull(view.linked)
        // The words that it cannot be deleted come first, and are the ones in bold.
        assertEquals(kept, points(view))
        assertEquals(copy.say("confirm.button_get"), view.button)
        assertNoList(view)
    }

    @Test
    fun `the account taken back after a withdrawal, the same as a first one`() {
        val view = messages.confirmView(list(row("threads", "refresh", "alice", current = null)), one)
        assertEquals(sentence("@alice"), view.printed!!.sentence)
        assertNull(view.printed!!.unchanged)
        assertEquals(copy.say("confirm.button_get"), view.button)
    }

    @Test
    fun `a card proof again, the line that only the date changes and 更新島民證明`() {
        val view = messages.confirmView(list(row("threads", "refresh", "alice", current = "alice")), one)
        assertEquals(copy.say("confirm.intro_sentence"), view.intro)
        assertEquals(sentence("@alice"), view.printed!!.sentence)
        assertEquals(dated, view.printed!!.dated)
        assertEquals(copy.say("confirm.unchanged"), view.printed!!.unchanged)
        assertNull(view.linked)
        assertEquals(kept, points(view))
        assertEquals(copy.say("confirm.button_refresh"), view.button)
        assertNoList(view)
    }

    @Test
    fun `a switch, the new account printed, what anyone sees after it with the switches left, and 改成 the new account`() {
        val view = messages.confirmView(list(row("threads", "switch", "carol.tw", current = "alice", previous = "alice", switchesLeft = 1)), one)
        assertEquals(copy.say("confirm.intro_sentence"), view.intro)
        assertEquals(sentence("@carol.tw"), view.printed!!.sentence)
        assertNull(view.printed!!.unchanged)
        assertEquals(linked + copy.say("confirm.uses_switch", "switches_left" to 1), view.linked)
        assertEquals(kept, points(view))
        assertEquals(copy.say("confirm.button_switch", "account" to "@carol.tw"), view.button)
        assertNoList(view)
    }

    @Test
    fun `the last switch, the sentence that none is left after it`() {
        val view = messages.confirmView(list(row("threads", "switch", "carol.tw", current = "alice", previous = "alice", switchesLeft = 0)), one)
        assertEquals(linked + copy.say("confirm.uses_final_switch"), view.linked)
    }

    @Test
    fun `the account withdrawn, the record printed, the three points of a withdrawal and the button that names it`() {
        val view = messages.confirmView(list(row("threads", "withdraw", "alice", current = "alice")), one)
        assertEquals(copy.say("confirm.intro_withdraw_all"), view.intro)
        assertEquals(copy.say("confirm.withdrawn", "platform" to "Threads", "account" to "@alice"), view.printed!!.sentence)
        assertEquals(dated, view.printed!!.dated)
        assertNull(view.printed!!.unchanged)
        assertNull(view.linked)
        assertEquals(withdrawn, points(view))
        assertEquals(copy.say("confirm.button_withdraw", "account" to "@alice"), view.button)
        assertNoList(view)
    }

    @Test
    fun `several platforms, the list's own sentences and no sentence printed`() {
        val kept = row("test-example", "refresh", "alice-b", current = "alice-b", known = false)
        val changed = messages.confirmView(list(kept, row("threads", "withdraw", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.intro"), changed.intro)
        assertNull(changed.printed)
        assertNull(changed.linked)
        assertEquals(copy.say("confirm.withdraw_stays"), changed.withdrawStays)
        assertEquals(copy.say("confirm.listed_together"), changed.listedTogether)
        assertEquals(this.kept, points(changed))
        assertEquals(copy.say("confirm.button_declare"), changed.button)

        val same = messages.confirmView(list(kept, row("threads", "refresh", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.button_refresh"), same.button)
        assertNull(same.withdrawStays)

        val none = messages.confirmView(list(row("test-example", "withdraw", "alice-b", current = "alice-b", known = false), row("threads", "withdraw", "alice", current = "alice")), several)
        assertEquals(copy.say("confirm.intro_withdraw_all"), none.intro)
        assertNull(none.printed)
        assertNull(none.withdrawStays)
        assertNull(none.listedTogether)
        assertEquals(withdrawn, points(none))
        assertEquals(copy.say("confirm.button_withdraw_all"), none.button)
    }
}
