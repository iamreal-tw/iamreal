package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.flow.Moment

/** The PIN's field: what it says of the PIN a tap is given ([tw.iamreal.app.flow.TypedPin]). */
class PinFieldTest {
    private var clock = 0L
    private val field = PinField({ Moment(clock, clock) })

    private fun type(text: String) = text.forEach { field.append(it) }

    @Test
    fun `the same PIN twice is one typing, one character changed is another`() {
        type("123456")
        val first = field.typed()!!
        assertEquals(first.typing, field.typed()!!.typing)
        field.removeLast()
        type("6")
        // The same characters, typed again: the app does not compare PINs.
        assertNotEquals(first.typing, field.typed()!!.typing)
        field.clear()
        type("123456")
        assertNotEquals(first.typing, field.typed()!!.typing)
    }

    @Test
    fun `its time runs from the first character, until the field is empty`() {
        clock = 1_000
        type("12")
        clock = 2_000
        type("3456")
        field.removeLast()
        assertEquals(1_000L, field.typed()!!.at.wall)
        repeat(5) { field.removeLast() }
        assertNull(field.typed())
        clock = 3_000
        type("1")
        assertEquals(3_000L, field.typed()!!.at.wall)
    }

    @Test
    fun `what a tap is given is its own - the field's goes on when it is overwritten`() {
        type("123456")
        field.typed()!!.wipe()
        assertEquals("123456", String(field.typed()!!.bytes))
    }
}
