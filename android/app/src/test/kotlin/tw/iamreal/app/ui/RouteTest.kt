package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.CardProof.Recorded
import tw.iamreal.app.flow.CardProof.Row
import tw.iamreal.app.flow.CardProof.Slot
import tw.iamreal.app.flow.CardProof.Status
import tw.iamreal.app.home.KeptProof
import java.io.File
import java.time.LocalDate

/**
 * The screens of each way through a card proof, and what is written above them: "第 2 步，共 4 步". The expected ones are the
 * lists of design/copy/card-proof.md, "app 的來意和步數", written out.
 */
class RouteTest {
    private val messages = Messages(Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText()))

    private fun at(step: Step, purpose: Purpose, throughAccounts: Boolean = false, ending: Ending? = null, had: Boolean? = null, dailyLimit: Boolean = false) =
        place(step, purpose, throughAccounts, ending, had, dailyLimit)?.let { it.step to it.steps }

    private fun status(current: String?, dailyLimit: Boolean = false, switchesLeft: Int = 5) =
        Status("7K2Q9FM4XD", "2026-11-04", 12, listOf(Slot("threads", true, current, current, 5 - switchesLeft, switchesLeft)), listOf("threads"), dailyLimit, 3, "2026-11-16")

    private fun row(kind: String, username: String, current: String?) = Row("threads", true, kind, username, current, null, null)

    private fun done(expected: Row, recorded: List<Recorded>?, accounts: List<Pair<String, String>>) =
        CardProof.Done(listOf(expected), CardProof.Answer(138, "3f".repeat(32), 128, "5e3d92c8bbb9", recorded, emptyList()), "2026-11-16", "7K2Q9FM4XD", accounts, LocalDate.parse("2031-05-01"))

    @Test
    fun `a first island proof, six screens, the card first`() {
        for (purpose in listOf(Purpose.Get, Purpose.NewCard)) {
            assertEquals(listOf(1 to 6, 2 to 6, 3 to 6, 3 to 6), listOf(Step.CARD, Step.ACCOUNTS, Step.PIN, Step.READ).map { at(it, purpose) })
            assertEquals(
                listOf(4 to 6, 4 to 6, 5 to 6, 6 to 6),
                listOf(Step.CONFIRM, Step.PROGRESS, Step.FACES, Step.HANG).map { at(it, purpose, ending = Ending.CHANGED, had = false) },
            )
            // Back at the accounts, as the card has them: the same step 2, and the PIN after it the same step 3.
            assertEquals(listOf(2 to 6, 3 to 6), listOf(Step.ACCOUNTS, Step.PIN).map { at(it, purpose, throughAccounts = true, had = false) })
        }
    }

    @Test
    fun `another account, four screens - the card has a face already`() {
        assertEquals(listOf(1 to 4, 2 to 4, 2 to 4), listOf(Step.ACCOUNTS, Step.PIN, Step.READ).map { at(it, Purpose.Switch) })
        assertEquals(listOf(3 to 4, 3 to 4, 4 to 4), listOf(Step.CONFIRM, Step.PROGRESS, Step.HANG).map { at(it, Purpose.Switch, ending = Ending.CHANGED, had = true) })
    }

    @Test
    fun `an update and a face chosen without the card are one screen, with nothing to count`() {
        for (purpose in listOf(Purpose.Update, Purpose.Face("taiwan-blue-magpie"))) {
            for (step in listOf(Step.PIN, Step.READ, Step.CONFIRM, Step.PROGRESS)) assertNull(at(step, purpose, ending = Ending.UNCHANGED, had = true))
        }
    }

    @Test
    fun `an update that comes to the accounts counts the signing that was done`() {
        for (purpose in listOf(Purpose.Update, Purpose.Face("x"))) {
            // The card has another account: kept, or changed and hung.
            assertEquals(listOf(2 to 3, 2 to 3, 3 to 3), listOf(Step.ACCOUNTS, Step.PIN, Step.CONFIRM).map { at(it, purpose, throughAccounts = true, ending = Ending.UNCHANGED, had = true) })
            assertEquals(listOf(3 to 4, 4 to 4), listOf(Step.CONFIRM, Step.HANG).map { at(it, purpose, throughAccounts = true, ending = Ending.CHANGED, had = true) })
            // The card has none: the rest of a first island proof.
            assertEquals(2 to 5, at(Step.ACCOUNTS, purpose, throughAccounts = true, had = false))
            assertEquals(listOf(3 to 5, 4 to 5, 5 to 5), listOf(Step.CONFIRM, Step.FACES, Step.HANG).map { at(it, purpose, throughAccounts = true, ending = Ending.CHANGED, had = false) })
        }
    }

    @Test
    fun `a withdrawal, two screens - three when the accounts are shown`() {
        assertEquals(listOf(1 to 2, 1 to 2), listOf(Step.PIN, Step.READ).map { at(it, Purpose.Withdraw) })
        assertEquals(listOf(2 to 2, 2 to 2), listOf(Step.CONFIRM, Step.PROGRESS).map { at(it, Purpose.Withdraw, ending = Ending.WITHDRAWN, had = true) })
        // The card has another account than the phone remembers: the accounts, one step more.
        assertEquals(2 to 3, at(Step.ACCOUNTS, Purpose.Withdraw, throughAccounts = true, had = true))
        assertEquals(3 to 3, at(Step.CONFIRM, Purpose.Withdraw, throughAccounts = true, ending = Ending.WITHDRAWN, had = true))
    }

    @Test
    fun `the screens that are no step`() {
        for (step in listOf(Step.HOME, Step.NEW_CARD, Step.ANOTHER_CARD, Step.RECORDED, Step.WITHDRAWN)) {
            for (purpose in listOf(Purpose.Get, Purpose.NewCard, Purpose.Update, Purpose.Switch, Purpose.Withdraw)) assertNull("$step of $purpose", at(step, purpose, throughAccounts = true, had = true))
        }
    }

    /** #902: every step before the card signs says which face the update is for, the confirmation too, which says nothing of a face. */
    @Test
    fun `an update for another face says which face on every step up to the confirmation`() {
        val face = Purpose.Face("sika-deer", "梅花鹿・沙色", "/face-img/a.360.png")
        for (step in listOf(Step.PIN, Step.READ)) assertEquals(face, underWay(step, face, null))
        assertEquals(face, underWay(Step.CONFIRM, face, status("alice")))
        for (step in listOf(Step.HOME, Step.PROGRESS, Step.FACES, Step.HANG)) assertNull(underWay(step, face, status("alice")))
        // A card with no account goes the way of a first card proof, and one at the day's limit goes nowhere: no face is chosen.
        assertNull(underWay(Step.ACCOUNTS, face, status(null)))
        assertNull(underWay(Step.ACCOUNTS, face, status("alice", dailyLimit = true)))
        // A face the list did not name: nothing to say. Nor of any other card proof.
        assertNull(underWay(Step.READ, Purpose.Face("sika-deer"), null))
        for (purpose in listOf(Purpose.Get, Purpose.NewCard, Purpose.Update, Purpose.Switch, Purpose.Withdraw)) assertNull(underWay(Step.PIN, purpose, status("alice")))
    }

    @Test
    fun `at the day's limit the accounts are the last screen`() {
        assertEquals(
            listOf(2 to 6, 1 to 4, 2 to 2, 2 to 2, 2 to 2),
            listOf(Purpose.Get, Purpose.Switch, Purpose.Update, Purpose.Withdraw, Purpose.Face("x")).map { at(Step.ACCOUNTS, it, throughAccounts = true, had = it != Purpose.Get, dailyLimit = true) },
        )
    }

    private fun kept() = KeptProof("7K2Q9FM4XD", "alice", 1, LocalDate.parse("2026-11-04"), null, null)

    /** What is signed on 用自然人憑證簽署, and whether it is made public without a confirmation. */
    @Test
    fun `only an update is made public as the card signs`() {
        val today = "2026-12-04"
        val said = signsOf(Purpose.Update, kept(), "", again = false, today = today)
        assertEquals(Signs.Publishes("@alice", Published("alice", today, "7K2Q9FM4XD")), said)
        assertEquals(said, signsOf(Purpose.Face("x"), kept(), "", again = false, today = today))
        assertEquals(Signs.Declares("@bob"), signsOf(Purpose.Get, null, "bob", again = false, today = today))
        assertEquals(Signs.Declares("@bob"), signsOf(Purpose.NewCard, kept(), "bob", again = false, today = today))
        assertEquals(Signs.Declares("@bob"), signsOf(Purpose.Switch, kept(), "bob", again = false, today = today))
        assertEquals(Signs.Withdraws("@alice"), signsOf(Purpose.Withdraw, kept(), "", again = false, today = today))
        // The list chosen on the accounts as the card has them, whatever was pressed.
        for (purpose in listOf(Purpose.Get, Purpose.NewCard, Purpose.Update, Purpose.Switch, Purpose.Withdraw)) assertEquals(Signs.Chosen, signsOf(purpose, kept(), "bob", again = true, today = today))
    }

    /** An update is sent without a confirmation only when all of it is as the screen said. */
    @Test
    fun `anything not as the screen said is not made public`() {
        val said = Published("alice", "2026-12-04", "7K2Q9FM4XD")
        val same = row("refresh", "alice", "alice")
        fun as_(status: Status, row: Row = same, accounts: List<Pair<String, String>> = listOf("threads" to "alice"), rows: List<Row> = listOf(row)): Boolean {
            val q = CardProof.Consequence(accounts, rows, "2026-12-04", ByteArray(0))
            return asPublished(said, status, messages.ending(q), q)
        }
        assertEquals(true, as_(status("alice")))
        // Another card, whatever it declares; another account; none.
        val other = status("alice").let { Status("0000000000", it.lastCardProof, it.daysSince, it.slots, listOf("threads"), it.dailyLimit, it.recordsPerDay, it.today, it.card) }
        assertEquals(false, as_(other))
        assertEquals(false, as_(status("bob"), row("switch", "alice", "bob")))
        assertEquals(false, as_(status(null), row("refresh", "alice", null)))
        // Another list than the account alone, and one more row.
        assertEquals(false, as_(status("alice"), accounts = listOf("threads" to "bob")))
        assertEquals(false, as_(status("alice"), rows = listOf(same, Row("other", false, "refresh", "x", "x", null, null))))
    }

    /** design/copy/card-proof.md, "app 的來意和步數": straight to the confirmation only when the list the card signed does what was pressed. */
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
        assertEquals(Ending.CHANGED, ending(row("first", "alice", null), listOf("threads" to "alice")))
        assertEquals(Ending.CHANGED, ending(row("switch", "bob", "alice"), listOf("threads" to "bob")))
        // Declared again after a withdrawal: the account is new to the card's page.
        assertEquals(Ending.CHANGED, ending(row("refresh", "alice", null), listOf("threads" to "alice")))
        assertEquals(Ending.UNCHANGED, ending(row("refresh", "alice", "alice"), listOf("threads" to "alice")))
        assertEquals(Ending.WITHDRAWN, ending(row("withdraw", "alice", "alice"), emptyList()))
    }

    @Test
    fun `where a card proof ends, by what the server recorded`() {
        val alice = listOf("threads" to "alice")
        val unchanged = row("refresh", "alice", "alice")
        assertEquals(Ending.UNCHANGED, messages.ending(done(unchanged, listOf(Recorded("threads", "refresh", "alice", 1)), alice)))
        assertEquals(Ending.CHANGED, messages.ending(done(unchanged, listOf(Recorded("threads", "switch", "alice", 1)), alice)))
        // The answer's kinds cannot be read: as step 5 said.
        assertEquals(Ending.UNCHANGED, messages.ending(done(unchanged, null, alice)))
        assertEquals(Ending.CHANGED, messages.ending(done(row("first", "alice", null), null, alice)))
        assertEquals(Ending.WITHDRAWN, messages.ending(done(row("withdraw", "alice", "alice"), null, emptyList())))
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
