package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The card put down on the home screen after a card proof (design/DESIGN.md, "動態"; the same numbers as ios/Tests/CardLandingTests.swift). */
class CardLandingTest {
    private fun numbers(ms: Float) = CardLanding.at(ms).let { listOf(it.above, it.scale, it.turn, it.alpha, it.height, it.settled) }

    private fun assertAt(ms: Float, vararg expected: Float) {
        for ((e, n) in expected.toList().zip(numbers(ms))) assertEquals("at $ms ms", e, n, 0.0001f)
    }

    @Test
    fun `above its place and turned, down to the table, then at rest`() {
        assertAt(0f, 0.22f, 1.45f, -10f, 0f, 1f, 0f)
        assertAt(120f, 0.1936f, 1.396f, -8.8f, 1f, 0.9424f, 0f)
        assertAt(500f, 0f, 0.965f, 0f, 1f, 0f, 0f)
        assertAt(860f, 0f, 1f, 0f, 1f, 0f, 1f)
        assertAt(5_000f, 0f, 1f, 0f, 1f, 0f, 1f)
    }

    @Test
    fun `the screen shakes as the card touches the table, and comes to rest`() {
        assertEquals(0f, CardLanding.at(499f).shake)
        assertEquals(5f, CardLanding.at(500f).shake)
        assertEquals(0f, CardLanding.at(859.9f).shake, 0.05f)
        assertEquals(0f, CardLanding.at(860f).shake)
    }

    @Test
    fun `the words come up after it`() {
        for ((words, from) in listOf(CardLanding.Words.TITLE to 620f, CardLanding.Words.REST to 800f)) {
            assertEquals(0f, words.at(0f))
            assertEquals(0f, words.at(from))
            assertEquals(1f, words.at(from + 320f))
        }
        assertEquals(1120f, CardLanding.ENDS_MS)
    }

    @Test
    fun `nothing jumps on the way`() {
        var before = numbers(0f)
        for (ms in 1..860) {
            val now = numbers(ms.toFloat())
            // Of the turn, in degrees, a fifth of one; of the rest, a fiftieth.
            for (i in now.indices) assertTrue("number $i at $ms ms", kotlin.math.abs(now[i] - before[i]) < if (i == 2) 0.2f else 0.02f)
            before = now
        }
    }
}
