package tw.iamreal.app.ui

import androidx.compose.foundation.text.input.TextFieldBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.card.SecureChannel

/** The PIN's field: edits from the editor, and what it says of the PIN a tap is given. */
class PinFieldTest {
    private val field = PinField()
    private var open = true
    private val input = field.input { open }

    private fun edit(change: TextFieldBuffer.() -> Unit) {
        field.editor.edit {
            change()
            with(input) { transformInput() }
        }
        assertEquals(PinField.MARK.toString().repeat(field.length), field.editor.text.toString())
    }

    private fun type(text: String) = text.forEach { c -> edit { append(c) } }

    private fun setText(text: String) = edit { replace(0, length, text) }

    private fun bytes(): ByteArray = field.typed()?.bytes ?: ByteArray(0)

    private fun typing(): Int = field.typed()!!.typing

    private fun held() = String(bytes(), Charsets.US_ASCII)

    @Test
    fun `each change is another typing, left as it is it is the same`() {
        type("123456")
        val typings = mutableListOf(typing())
        edit { placeCursorBeforeCharAt(2) }
        edit { replace(5, 6, "6") }
        assertEquals("only read, or the caret moved", typings.last(), typing())
        type("7")
        typings += typing()
        edit { replace(6, 7, "") }
        typings += typing()
        field.clear()
        type("123456")
        typings += typing()
        assertEquals(typings.size, typings.toSet().size)
        edit { replace(5, 5, "6") }
        assertNotEquals(typings.last(), typing())
    }

    @Test
    fun `keys typed and deleted at the end`() {
        type("1234")
        assertEquals("1234", held())
        edit { replace(3, 4, "") }
        assertEquals("123", held())
        edit { append("456\n") }
        assertEquals("123456", held())
        setText("")
        assertNull(field.typed())
    }

    @Test
    fun `an insertion and a deletion in the same input callback leave three characters`() {
        type("123")

        // Two input transactions in one callback, with no recomposition in between.
        edit { append("4") }
        assertEquals("1234", held())
        edit { replace(3, 4, "") }
        assertEquals("123", held())

        // An IME can also submit both edits in a single transaction.
        edit {
            append("4")
            replace(3, 4, "")
        }
        assertEquals("123", held())
    }

    @Test
    fun `text set in the place of what was typed is the PIN`() {
        for (before in listOf("", "9", "999999", "99999999", "12", "56", "123456")) {
            setText(before)
            setText("123456")
            assertEquals("123456", held())
        }
    }

    @Test
    fun `the dots that are drawn, set again, are the characters that are here`() {
        setText("123")
        setText("•••4")
        assertEquals("1234", held())
        setText("••")
        assertEquals("12", held())

        setText("12345678")
        setText("••123456")
        assertNull(SecureChannel.pinBlock(bytes()))
        field.clear()
        setText("•123456")
        assertNull(SecureChannel.pinBlock(bytes()))
    }

    @Test
    fun `a full replacement with the existing dots followed by a space blocks the PIN until a new edit`() {
        setText("123456")
        setText("•••••• 789")
        assertEquals(6, field.length)
        assertNull(field.typed())
        edit { placeCursorBeforeCharAt(2) }
        assertNull(field.typed())
        edit { append('\n') }
        assertNull(field.typed())
        setText("••••••")
        assertNull(field.typed())

        edit { append("7") }
        assertEquals("1234567", held())

        setText("••••••• ")
        assertNull(field.typed())
        setText("1234567")
        assertEquals("1234567", held())
    }

    @Test
    fun `a complete PIN containing a space is accepted as input`() {
        setText("123 456")
        assertEquals("123 456", held())
        assertNotNull(SecureChannel.pinBlock(bytes()))

        setText("123")
        edit { append(" 456") }
        assertEquals("123 456", held())
        assertNotNull(SecureChannel.pinBlock(bytes()))
    }

    @Test
    fun `insertions, deletions and replacements use their positions`() {
        setText("123456")
        edit { replace(1, 3, "") }
        assertEquals("1456", held())
        edit { replace(1, 1, "99") }
        assertEquals("199456", held())
        edit { replace(2, 4, "4") }
        assertEquals("19456", held())
        edit {
            replace(0, 1, "2")
            replace(4, 5, "78")
        }
        assertEquals("294578", held())
    }

    /** A PIN goes as typed, or cannot form a PIN block (design/copy/card-proof.md, app; spec/card-channel.md). */
    @Test
    fun `a PIN goes as it was typed or not at all`() {
        type("12 3+56")
        assertEquals("12 3+56", held())
        assertNotNull(SecureChannel.pinBlock(bytes()))

        for (other in listOf("\uFF11", "\u0131", "\uD83D\uDE00", "\t", "\u2022", "\n")) {
            field.clear()
            setText("123" + other + "456")
            assertEquals(6 + other.length, field.length)
            assertNull(SecureChannel.pinBlock(bytes()))
            if (other != "\n") {
                setText("123")
                edit { append(other) }
                type("456")
                assertEquals(6 + other.length, field.length)
                assertNull(SecureChannel.pinBlock(bytes()))
            }
        }
        field.clear()
        type("123\n456")
        assertEquals("123456", held())
        setText("1".repeat(40))
        assertNull(SecureChannel.pinBlock(bytes()))
    }

    @Test
    fun `closing the field blocks later edits, and clearing removes all of its marks`() {
        type("123")
        open = false
        edit { append("4") }
        assertEquals("123", held())
        field.clear()
        edit { append("5") }
        assertNull(field.typed())
        open = true
        edit { append("78") }
        assertEquals("78", held())
    }

    @Test
    fun `what a tap is given is its own - the field's goes on when it is overwritten`() {
        type("123456")
        field.typed()!!.wipe()
        assertEquals("123456", held())
        field.clear()
        assertNull(field.typed())
    }
}
