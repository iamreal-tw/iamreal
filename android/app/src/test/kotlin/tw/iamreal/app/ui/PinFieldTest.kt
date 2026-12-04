package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.card.SecureChannel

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

    /** What the field holds, as the card would be sent it. */
    private fun held() = String(field.bytes(), Charsets.US_ASCII)

    /** The field, with [before] typed and drawn as dots, after its text became [text]. */
    private fun after(before: String, text: String): String {
        field.clear()
        type(before)
        field.edit(text, '•')
        return held()
    }

    @Test
    fun `keys typed and deleted at the end`() {
        assertEquals("the first", "1", after("", "1"))
        assertEquals("one more", "123", after("12", "••3"))
        assertEquals("one more before the dot of the one before is drawn", "123", after("12", "•23"))
        assertEquals("a paste at the end", "123456", after("12", "••3456"))
        assertEquals("the last deleted", "12", after("123", "••"))
        assertEquals("all deleted", "", after("123", ""))
        assertEquals("left as it was", "123", after("123", "•••"))
        assertEquals("a line break pasted with it is no part of it", "123456", after("", "123456\n"))
    }

    /** A password manager, or a screen reader, sets the whole text at once: the PIN is that one, and nothing of what was there. */
    @Test
    fun `text set in the place of what was typed is the PIN`() {
        assertEquals("into an empty field", "123456", after("", "123456"))
        assertEquals("longer than what was there", "123456", after("9", "123456"))
        assertEquals("as long", "123456", after("999999", "123456"))
        assertEquals("shorter", "123456", after("99999999", "123456"))
        assertEquals("that begins as what was there", "123456", after("12", "123456"))
        assertEquals("that ends as what was there", "123456", after("56", "123456"))
        assertEquals("the same", "123456", after("123456", "123456"))
        assertEquals("a part marked and typed over", "1294", after("1234", "••9•"))
    }

    /**
     * A PIN with a character no card takes is not sent, and not sent without that character either: the card would count it wrong
     * (design/copy/card-proof.md, "3. 輸入 PIN 碼", app; `pin_block` of spec/card-channel.md).
     */
    @Test
    fun `a PIN goes as it was typed or not at all`() {
        type("12 3456")
        assertEquals("a space is a character of a PIN", "12 3456", held())
        assertNotNull(SecureChannel.pinBlock(field.bytes()))
        // A full-width digit, a letter that is '1' in its lower byte, an emoji, a tab.
        for (other in listOf("\uFF11", "\u0131", "\uD83D\uDE00", "\t")) {
            field.clear()
            type("123" + other + "456")
            assertEquals("it has its dots: $other", 6 + other.length, field.length)
            assertNull("not sent: $other", SecureChannel.pinBlock(field.bytes()))
        }
        field.clear()
        type("1".repeat(40))
        assertNull("longer than the field holds", SecureChannel.pinBlock(field.bytes()))
    }
}
