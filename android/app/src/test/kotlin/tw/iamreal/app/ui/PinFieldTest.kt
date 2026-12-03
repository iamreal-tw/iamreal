package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test

/** The PIN's field: which typing of a PIN it holds. */
class PinFieldTest {
    private val field = PinField()

    private fun type(text: String) = text.forEach { field.append(it) }

    @Test
    fun `each change is another typing, left as it is it is the same`() {
        type("123456")
        val typings = mutableListOf(field.typing)
        field.bytes()
        assertEquals("only read", typings.last(), field.typing)
        // Each alone: one character more, one fewer, all gone.
        field.append('7')
        typings += field.typing
        field.removeLast()
        typings += field.typing
        field.clear()
        typings += field.typing
        // The same characters, typed again: the app does not compare PINs.
        type("123456")
        typings += field.typing
        assertEquals("$typings", typings.size, typings.toSet().size)
    }
}
