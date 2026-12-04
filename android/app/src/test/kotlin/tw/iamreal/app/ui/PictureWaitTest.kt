package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test

/** The home screen waits for the picture of the card it puts down, 5 seconds at most (#1015). */
class PictureWaitTest {
    private var now = 0L
    private val due = mutableListOf<Pair<Long, () -> Unit>>()
    private val wait = PictureWait { ms, run -> due += now + ms to run }
    private val went = mutableListOf<Long>()

    private fun until(ms: Long) {
        while (true) {
            val next = due.filter { it.first <= ms }.minByOrNull { it.first } ?: break
            due.remove(next)
            now = next.first
            next.second()
        }
        now = ms
    }

    /** When the home screen came up, the picture coming after [picture] ms (null: never). */
    private fun home(picture: Long?): List<Long> {
        picture?.let { due += it to wait::came }
        wait.start(here = false) { went += now }
        until(20_000)
        return went
    }

    @Test
    fun `the picture after 1 second`() = assertEquals(listOf(1_000L), home(1_000))

    @Test
    fun `the picture after 4 seconds`() = assertEquals(listOf(4_000L), home(4_000))

    @Test
    fun `the picture after 8 seconds - without it after 5, once`() = assertEquals(listOf(5_000L), home(8_000))

    @Test
    fun `no picture at all - after 5 seconds`() = assertEquals(listOf(5_000L), home(null))

    @Test
    fun `here already - at once, and not again`() {
        wait.start(here = true) { went += now }
        until(20_000)
        assertEquals(listOf(0L), went)
    }

    @Test
    fun `nothing more to wait for - at once`() {
        val nothingMore = wait.start(here = false) { went += now }
        until(300)
        nothingMore()
        until(20_000)
        assertEquals(listOf(300L), went)
    }

    @Test
    fun `another wait - only that one goes on, with its own 5 seconds`() {
        val nothingMore = wait.start(here = false) { went += -1 }
        until(2_000)
        wait.start(here = false) { went += now }
        nothingMore()
        until(20_000)
        assertEquals(listOf(7_000L), went)
    }
}
