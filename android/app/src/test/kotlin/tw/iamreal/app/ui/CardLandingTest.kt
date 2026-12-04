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
        assertAt(0f, 0.16f, 1.24f, -8f, 0f, 1f, 0f)
        assertAt(128f, 0.14f, 1.21f, -7f, 1f, 0.8976f, 0f)
        assertAt(400f, 0f, 0.985f, 0f, 1f, 0f, 0f)
        assertAt(640f, 0f, 1f, 0f, 1f, 0f, 1f)
        assertAt(5_000f, 0f, 1f, 0f, 1f, 0f, 1f)
    }

    @Test
    fun `nothing jumps on the way`() {
        var before = numbers(0f)
        for (ms in 1..640) {
            val now = numbers(ms.toFloat())
            // Of the turn, in degrees, a fifth of one; of the rest, a fiftieth.
            for (i in now.indices) assertTrue("number $i at $ms ms", kotlin.math.abs(now[i] - before[i]) < if (i == 2) 0.2f else 0.02f)
            before = now
        }
    }
}
