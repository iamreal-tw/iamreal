package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.CardProof.Recorded
import tw.iamreal.app.flow.CardProof.Row
import tw.iamreal.app.flow.CardProof.Slot
import tw.iamreal.app.flow.CardProof.Status
import java.io.File
import java.time.LocalDate

/**
 * The screens of each way through a card proof (#736, 定了的, 9 to 14; the card held to the phone twice, #949), and what is
 * written above them: "第 2 步，共 4 步". The expected ones are the lists of design/copy/card-proof.md, "app：感應兩次", written out.
 */
class RouteTest {
    private val messages = Messages(Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText()))

    private fun at(step: Step, purpose: Purpose, throughAccounts: Boolean = true, ending: Ending? = null, declares: Boolean = true, dailyLimit: Boolean = false, thirdTap: Boolean = false) =
        place(step, purpose, throughAccounts, ending, declares, dailyLimit, thirdTap)?.let { it.step to it.steps }

    private fun status(current: String?, dailyLimit: Boolean = false, switchesLeft: Int = 5) =
        Status("7K2Q9FM4XD", "2026-11-04", 12, listOf(Slot("threads", true, current, current, 5 - switchesLeft, switchesLeft)), listOf("threads"), dailyLimit, 3, "2026-11-16")

    private fun row(kind: String, username: String, current: String?) = Row("threads", true, kind, username, current, null, null)

    private fun done(expected: Row, recorded: List<Recorded>?, accounts: List<Pair<String, String>>) =
        CardProof.Done(listOf(expected), CardProof.Answer(138, "3f".repeat(32), 128, "5e3d92c8bbb9", recorded, emptyList()), "2026-11-16", "7K2Q9FM4XD", accounts, LocalDate.parse("2031-05-01"))

    @Test
    fun `a first island proof and another account, six screens, the account before the PIN`() {
        for (purpose in listOf(Purpose.Get, Purpose.Switch)) {
            assertEquals(
                listOf(1 to 6, 2 to 6, 3 to 6, 4 to 6, 4 to 6, 5 to 6, 6 to 6),
                listOf(at(Step.READ, purpose), at(Step.ACCOUNTS, purpose), at(Step.PIN, purpose)) +
                    // The accounts as the card has them were no screen of it.
                    listOf(Step.CONFIRM, Step.PROGRESS, Step.FACES, Step.HANG).map { at(it, purpose, throughAccounts = false, ending = Ending.HANG) },
            )
            // Back at the accounts, as the card has them: the same step 2, and the PIN after it the same step 3.
            assertEquals(listOf(2 to 6, 3 to 6), listOf(at(Step.ACCOUNTS, purpose), at(Step.PIN, purpose)))
        }
    }

    @Test
    fun `an update and a face chosen without the card, four screens without the accounts`() {
        for (purpose in listOf(Purpose.Update, Purpose.Face("taiwan-blue-magpie"))) {
            assertEquals(
                listOf(1 to 4, 2 to 4, 3 to 4, 3 to 4, 4 to 4),
                listOf(at(Step.READ, purpose), at(Step.PIN, purpose)) +
                    listOf(Step.CONFIRM, Step.PROGRESS, Step.FACES).map { at(it, purpose, throughAccounts = false, ending = Ending.FACES) },
            )
        }
    }

    @Test
    fun `a withdrawal, three screens, the last one step 5's - four when the accounts are shown`() {
        assertEquals(
            listOf(1 to 3, 2 to 3, 3 to 3, 3 to 3),
            listOf(at(Step.READ, Purpose.Withdraw), at(Step.PIN, Purpose.Withdraw)) +
                listOf(Step.CONFIRM, Step.PROGRESS).map { at(it, Purpose.Withdraw, throughAccounts = false, ending = Ending.CONFIRM) },
        )
        // The card has another account than the phone remembers: the accounts, one step more.
        assertEquals(
            listOf(3 to 4, 4 to 4, 4 to 4),
            listOf(at(Step.ACCOUNTS, Purpose.Withdraw)) + listOf(Step.CONFIRM, Step.PROGRESS).map { at(it, Purpose.Withdraw, ending = Ending.CONFIRM) },
        )
        // The server recorded otherwise than step 5 said: one screen more, outside the count; so is the home screen.
        assertNull(at(Step.WITHDRAWN, Purpose.Withdraw))
        assertNull(at(Step.HOME, Purpose.Get))
    }

    @Test
    fun `the PIN after the accounts as the card has them - the steps do not go back`() {
        // The third step, of as many as the accounts said; then the confirmation, the fourth.
        for (purpose in listOf(Purpose.Update, Purpose.Face("taiwan-blue-magpie"))) assertEquals(3 to 6, at(Step.PIN, purpose, thirdTap = true))
        assertEquals(3 to 4, at(Step.PIN, Purpose.Withdraw, thirdTap = true))
        assertEquals(3 to 6, at(Step.PIN, Purpose.Withdraw, declares = false, thirdTap = true))
        for (purpose in listOf(Purpose.Get, Purpose.Switch)) assertEquals(3 to 6, at(Step.PIN, purpose, thirdTap = true))
    }

    @Test
    fun `an update pressed and a card with no account, the rest of the first way`() {
        assertEquals(3 to 6, at(Step.ACCOUNTS, Purpose.Update, declares = false))
        assertEquals(3 to 6, at(Step.ACCOUNTS, Purpose.Withdraw, declares = false))
        assertEquals(6 to 6, at(Step.HANG, Purpose.Update, ending = Ending.HANG))
        // 上一步 of step 5: the accounts after all.
        assertEquals(3 to 6, at(Step.ACCOUNTS, Purpose.Update))
    }

    @Test
    fun `an update the server recorded as another account, the two screens left of six`() {
        assertEquals(listOf(5 to 6, 6 to 6), listOf(Step.FACES, Step.HANG).map { at(it, Purpose.Update, throughAccounts = false, ending = Ending.HANG) })
    }

    /** Above the steps until the confirmation, only for what is begun in the settings (design/copy/app.md, "設定"). */
    @Test
    fun `a card proof begun in the settings says what it is for until the confirmation`() {
        for (purpose in listOf(Purpose.Switch, Purpose.Withdraw)) {
            for (step in listOf(Step.READ, Step.PIN)) assertEquals(UnderWay(purpose, "@alice"), underWay(step, purpose, "alice", null))
            // The card's own account once it is read, whatever the phone keeps.
            assertEquals(UnderWay(purpose, "@bob"), underWay(Step.ACCOUNTS, purpose, "alice", status("bob")))
            assertNull(underWay(Step.ACCOUNTS, purpose, "alice", status(null)))
            assertNull(underWay(Step.ACCOUNTS, purpose, "alice", status("alice", dailyLimit = true)))
            for (step in listOf(Step.HOME, Step.CONFIRM, Step.PROGRESS, Step.FACES, Step.HANG)) assertNull(underWay(step, purpose, "alice", status("alice")))
        }
        // All 5 changes used: the card cannot be changed to another account, and can still be withdrawn.
        assertNull(underWay(Step.ACCOUNTS, Purpose.Switch, "alice", status("alice", switchesLeft = 0)))
        assertEquals(UnderWay(Purpose.Withdraw, "@alice"), underWay(Step.ACCOUNTS, Purpose.Withdraw, "alice", status("alice", switchesLeft = 0)))
        for (purpose in listOf(Purpose.Get, Purpose.Update)) assertNull(underWay(Step.READ, purpose, "alice", null))
    }

    /** #902: every step before the card signs says which face the update is for, the confirmation too, which says nothing of a face. */
    @Test
    fun `an update for another face says which face on every step up to the confirmation`() {
        val face = Purpose.Face("sika-deer", "梅花鹿・沙色", "/face-img/a.360.png")
        for (step in listOf(Step.READ, Step.PIN)) assertEquals(UnderWay(face, ""), underWay(step, face, "alice", null))
        assertEquals(UnderWay(face, ""), underWay(Step.CONFIRM, face, "alice", status("alice")))
        for (step in listOf(Step.HOME, Step.PROGRESS, Step.FACES, Step.HANG)) assertNull(underWay(step, face, "alice", status("alice")))
        // A card with no account goes the way of a first card proof, and one at the day's limit goes nowhere: no face is chosen.
        assertNull(underWay(Step.ACCOUNTS, face, "alice", status(null)))
        assertNull(underWay(Step.ACCOUNTS, face, "alice", status("alice", dailyLimit = true)))
        // A face the list did not name: nothing to say.
        assertNull(underWay(Step.READ, Purpose.Face("sika-deer"), "alice", null))
    }

    @Test
    fun `updated or withdrawn from the three choices, the count says what is left`() {
        assertEquals(listOf(4 to 5, 5 to 5), listOf(Step.CONFIRM, Step.FACES).map { at(it, Purpose.Get, ending = Ending.FACES) })
        assertEquals(4 to 4, at(Step.CONFIRM, Purpose.Get, ending = Ending.CONFIRM))
        // An update shown the accounts, the account as it is after all: five.
        assertEquals(listOf(4 to 5, 5 to 5), listOf(Step.CONFIRM, Step.FACES).map { at(it, Purpose.Update, ending = Ending.FACES) })
    }

    @Test
    fun `the day's limit, the length of the way that met it`() {
        assertEquals(
            listOf(2 to 6, 2 to 6, 3 to 4, 3 to 4, 3 to 4),
            listOf(Purpose.Get, Purpose.Switch, Purpose.Update, Purpose.Withdraw, Purpose.Face("x")).map { at(Step.ACCOUNTS, it, dailyLimit = true) },
        )
    }

    /** design/copy/card-proof.md, "app：感應兩次", 來意和步數: straight to the confirmation only when the list the card signed does what was pressed. */
    @Test
    fun `the confirmation is next only when the list the card signed does what was pressed`() {
        val pressed = { purpose: Purpose, kind: String, current: String?, accounts: List<Pair<String, String>> ->
            val rows = listOf(row(kind, "alice", current))
            asPressed(purpose, messages.ending(CardProof.Consequence(accounts, rows, "2026-11-16", ByteArray(0))), rows, "alice")
        }
        val alice = listOf("threads" to "alice")
        val all = listOf(Purpose.Get, Purpose.Update, Purpose.Face("x"), Purpose.Switch, Purpose.Withdraw)
        // The account as it is: a first island proof typed with the account the card has, an update, a face. Not another account, nor a withdrawal.
        assertEquals(listOf(true, true, true, false, false), all.map { pressed(it, "refresh", "alice", alice) })
        // The card has another account than was typed, or than the phone remembers.
        assertEquals(listOf(false, false, false, true, false), all.map { pressed(it, "switch", "bob", alice) })
        // The card never had an account; it withdrew another one, which the record rules count as a switch; it withdrew this one.
        for (kind in listOf("first", "switch", "refresh")) assertEquals(kind, listOf(true, false, false, false, false), all.map { pressed(it, kind, null, alice) })
        // A withdrawal, of the account that was named, and of another one.
        assertEquals(listOf(false, false, false, false, true), all.map { pressed(it, "withdraw", "alice", emptyList()) })
        assertEquals(listOf(false, false, false, false, false), all.map { pressed(it, "withdraw", "bob", emptyList()) })
    }

    @Test
    fun `what the accounts open as, by what the cardholder came for`() {
        val mode = { purpose: Purpose, status: Status -> accountsModeOf(purpose, messages.accountsView(status)) }
        assertEquals(
            listOf(AccountsMode.OPEN, AccountsMode.OPEN, AccountsMode.SWITCH, AccountsMode.WITHDRAW),
            listOf(Purpose.Get, Purpose.Update, Purpose.Switch, Purpose.Withdraw).map { mode(it, status("alice")) },
        )
        // A card with no account: its field, whatever was pressed. The day's limit: its own screen.
        for (purpose in listOf(Purpose.Switch, Purpose.Withdraw)) {
            assertEquals(AccountsMode.OPEN, mode(purpose, status(null)))
            assertEquals(AccountsMode.OPEN, mode(purpose, status("alice", dailyLimit = true)))
        }
    }

    @Test
    fun `where a card proof ends, by the list that is signed`() {
        val ending = { row: Row, accounts: List<Pair<String, String>> -> messages.ending(CardProof.Consequence(accounts, listOf(row), "2026-11-16", ByteArray(0))) }
        assertEquals(Ending.HANG, ending(row("first", "alice", null), listOf("threads" to "alice")))
        assertEquals(Ending.HANG, ending(row("switch", "bob", "alice"), listOf("threads" to "bob")))
        // Declared again after a withdrawal: the account is new to the card's page.
        assertEquals(Ending.HANG, ending(row("refresh", "alice", null), listOf("threads" to "alice")))
        assertEquals(Ending.FACES, ending(row("refresh", "alice", "alice"), listOf("threads" to "alice")))
        assertEquals(Ending.CONFIRM, ending(row("withdraw", "alice", "alice"), emptyList()))
    }

    @Test
    fun `where a card proof ends, by what the server recorded`() {
        val alice = listOf("threads" to "alice")
        val unchanged = row("refresh", "alice", "alice")
        assertEquals(Ending.FACES, messages.ending(done(unchanged, listOf(Recorded("threads", "refresh", "alice", 1)), alice)))
        assertEquals(Ending.HANG, messages.ending(done(unchanged, listOf(Recorded("threads", "switch", "alice", 1)), alice)))
        // The answer's kinds cannot be read: as step 5 said.
        assertEquals(Ending.FACES, messages.ending(done(unchanged, null, alice)))
        assertEquals(Ending.HANG, messages.ending(done(row("first", "alice", null), null, alice)))
        assertEquals(Ending.CONFIRM, messages.ending(done(row("withdraw", "alice", "alice"), null, emptyList())))
    }

    @Test
    fun `what the home screen says right after a card proof`() {
        val alice = listOf("threads" to "alice")
        val bob = listOf("threads" to "bob")
        assertEquals(Finished.GOT, messages.finished(done(row("first", "alice", null), listOf(Recorded("threads", "first", "alice", 1)), alice)))
        // Got again after a withdrawal, with the account it had and with another: the card has no account when it begins.
        assertEquals(Finished.GOT, messages.finished(done(row("refresh", "alice", null), listOf(Recorded("threads", "refresh", "alice", 1)), alice)))
        assertEquals(Finished.GOT, messages.finished(done(row("switch", "bob", null), listOf(Recorded("threads", "switch", "bob", 1)), bob)))
        assertEquals(Finished.UPDATED, messages.finished(done(row("refresh", "alice", "alice"), listOf(Recorded("threads", "refresh", "alice", 1)), alice)))
        assertEquals(Finished.SWITCHED, messages.finished(done(row("switch", "bob", "alice"), listOf(Recorded("threads", "switch", "bob", 1)), bob)))
        // The answer's kinds cannot be read: as step 5 said.
        assertEquals(Finished.UPDATED, messages.finished(done(row("refresh", "alice", "alice"), null, alice)))
        assertEquals(null, messages.finished(done(row("withdraw", "alice", "alice"), null, emptyList())))
    }
}
