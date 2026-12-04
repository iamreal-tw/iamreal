package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.flow.CardProof

/**
 * What ends a card proof when its PIN, or the card's signatures, have been on the phone for 5 minutes (issue #947), whatever is
 * going on by then; and the press of the confirmation that is none. Time is this test's: [pass] lets it go by, and runs what was
 * asked for on the way.
 */
class HeldWatchTest {
    private val min = 60_000L
    private var now = 0L

    /** The moment the time of what is held is over; null when nothing is held. */
    private var until: Long? = null
    private var waits = false
    private val ended = mutableListOf<Long>()
    private var next: Pair<Long, () -> Unit>? = null

    private val watch = HeldWatch({ until?.let { (it - now).coerceAtLeast(0) } }, { waits }, { ms, f -> next = f?.let { now + ms to it } }) {
        ended.add(now)
        until = null
    }

    private fun pass(ms: Long) {
        val to = now + ms
        while (true) {
            val (at, f) = next?.takeIf { it.first <= to } ?: break
            next = null
            now = maxOf(now, at)
            f()
        }
        now = to
    }

    private fun typed() {
        until = now + CardProof.IDLE_MS
        watch.look()
    }

    @Test
    fun `nothing pressed for 5 minutes - the card proof ends then, not before, and once`() {
        typed()
        pass(5 * min - 1)
        assertEquals(emptyList<Long>(), ended)
        pass(10 * min)
        assertEquals(listOf(5 * min), ended)
        assertEquals("nothing is held: nothing is looked at any more", null, next)
    }

    @Test
    fun `a panel that waits for a card - closed half a minute before, whenever it opened`() {
        for (opened in listOf(min, 4 * min + 29_000)) {
            now = 0
            ended.clear()
            waits = false
            typed()
            pass(opened)
            waits = true
            pass(4 * min + 30_000 - opened - 1)
            assertEquals("$opened", emptyList<Long>(), ended)
            // Looked at once a second: the panel opened between two looks.
            pass(1_000)
            assertEquals("$opened", 1, ended.size)
        }
    }

    @Test
    fun `a card that is there - it has until the 5 minutes, and no longer`() {
        typed()
        pass(4 * min + 29_000)
        waits = true
        pass(500)
        // The card came.
        waits = false
        pass(30_499)
        assertEquals(emptyList<Long>(), ended)
        pass(1)
        assertEquals(listOf(5 * min), ended)
    }

    @Test
    fun `a panel closed without a card - the PIN in its field is still looked at`() {
        // The way a PIN stayed on the phone with nothing to clear it: the one look came while the panel was up (#947).
        typed()
        pass(4 * min)
        waits = true
        pass(20_000)
        waits = false
        pass(10 * min)
        assertEquals(listOf(5 * min), ended)
    }

    @Test
    fun `the time grows shorter or longer meanwhile - seen at the next look`() {
        // The phone's clock set forward.
        typed()
        pass(min)
        until = now
        pass(1_000)
        assertEquals(1, ended.size)
        // The PIN is gone, the signatures have until later.
        typed()
        pass(min)
        until = until!! + 2 * min
        val end = until!!
        pass(10 * min)
        assertEquals(end, ended.last())
    }

    @Test
    fun `a press as the confirmation comes up is none - the second press of 感應卡片 would send before what becomes public was seen`() {
        assertFalse(confirmationPressed(shownAt = 10_000, now = 10_000))
        assertFalse(confirmationPressed(shownAt = 10_000, now = 10_599))
        assertTrue(confirmationPressed(shownAt = 10_000, now = 10_600))
    }
}
