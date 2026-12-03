package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/** The PIN's field: which typing of a PIN it holds. */
class PinFieldTest {
    private val field = PinField()

    private fun type(text: String) = text.forEach { field.append(it) }

    @Test
    fun `one character changed is another typing, left as it is it is the same`() {
        type("123456")
        val first = field.typing
        field.bytes()
        assertEquals(first, field.typing)
        field.removeLast()
        type("6")
        // The same characters, typed again: the app does not compare PINs.
        assertNotEquals(first, field.typing)
        val second = field.typing
        field.clear()
        type("123456")
        assertNotEquals(second, field.typing)
        assertNotEquals(first, field.typing)
    }
}
