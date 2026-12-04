package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.card.SecureChannel
import tw.iamreal.app.flow.Moment

/** The PIN's field: which PIN it holds after each change of its text, and what it says of the one a tap is given ([tw.iamreal.app.flow.TypedPin]). */
class PinFieldTest {
    private var firsts = 0
    private var clock = 0L
    private val field = PinField({ Moment(clock, clock) }) { firsts++ }

    /** The field's text in a test: '_' for a character that is here, drawn as its dot. */
    private fun edit(text: String) = field.edit(text.replace('_', PinField.MARK))

    /** A key at a time, each drawn before the next. */
    private fun type(text: String) = text.forEach { edit("_".repeat(field.length) + it) }

    /** What a tap is given; nothing while the field is empty. */
    private fun bytes(): ByteArray = field.typed()?.bytes ?: ByteArray(0)

    /** The number of this typing of the PIN. */
    private fun typing(): Int = field.typed()!!.typing

    /** What the field holds, as the card would be sent it. */
    private fun held() = String(bytes(), Charsets.US_ASCII)

    /** What the field holds when its text, with [before] typed and drawn, became each of [texts] before it was drawn again. */
    private fun after(before: String, vararg texts: String): String {
        field.clear()
        type(before)
        texts.forEach(::edit)
        return held()
    }

    /** Whether a card is asked to take what the field holds. */
    private fun sent(): Boolean = SecureChannel.pinBlock(bytes()) != null

    @Test
    fun `each change is another typing, left as it is it is the same`() {
        type("123456")
        val typings = mutableListOf(typing())
        typing()
        edit("______")
        edit("_____6")
        assertEquals("only read, or the caret moved", typings.last(), typing())
        // Each alone: one character more, one fewer, all gone.
        type("7")
        typings += typing()
        edit("______")
        typings += typing()
        field.clear()
        // The same characters, typed again.
        type("123456")
        typings += typing()
        assertEquals("$typings", typings.size, typings.toSet().size)
        // A character put before the last, the same as the one that was there.
        type("6")
        assertNotEquals(typings.last(), typing())
    }

    @Test
    fun `keys typed and deleted at the end`() {
        assertEquals("the first", "1", after("", "1"))
        assertEquals("one more", "123", after("12", "__3"))
        assertEquals("two more before the first is drawn", "1234", after("12", "__3", "__34"))
        assertEquals("a paste at the end", "123456", after("12", "__3456"))
        assertEquals("the last deleted", "12", after("123", "__"))
        assertEquals("all deleted", "", after("123", ""))
        assertEquals("left as it was", "123", after("123", "___"))
        assertEquals("the line break at the end of a paste is no part of it", "123456", after("", "123456\n"))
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
    }

    /** An accessibility service reads the dots that are drawn, and sets them again with a key more, or one fewer. */
    @Test
    fun `the dots that are drawn, set again, are the characters that are here`() {
        assertEquals("one more", "1234", after("123", "\u2022\u2022\u20224"))
        assertEquals("one fewer", "12", after("123", "\u2022\u2022"))
        // Not as many as there are characters, and something after them: not what was drawn.
        after("12345678", "\u2022\u2022123456")
        assertEquals(false, sent())
        after("", "\u2022123456")
        assertEquals(false, sent())
    }

    /** What is between the characters left at both ends is what came, also when it is a character that was there already. */
    @Test
    fun `a part marked and typed over, or a character put between others`() {
        assertEquals("another", "1294", after("1234", "__9_"))
        assertEquals("the same as the first of the two marked", "1345678", after("12345678", "1______"))
        assertEquals("the same as the one after it", "1223456", after("123456", "_2_____"))
        assertEquals("at the beginning", "9123456", after("123456", "9______"))
        // Two places at once: which characters are left cannot be told, and no card is asked.
        after("12345678", "_9__9__")
        assertEquals(false, sent())
    }

    /**
     * A PIN with a character no card takes is not sent, and not sent without that character either: the card would count it wrong
     * (design/copy/card-proof.md, "3. 輸入 PIN 碼", app; `pin_block` of spec/card-channel.md).
     */
    @Test
    fun `a PIN goes as it was typed or not at all`() {
        type("12 3456")
        assertEquals("a space is a character of a PIN", "12 3456", held())
        assertNotNull(SecureChannel.pinBlock(bytes()))
        // A full-width digit, a letter that is '1' in its lower byte, an emoji, a tab, what the dots look like, a line break.
        for (other in listOf("\uFF11", "\u0131", "\uD83D\uDE00", "\t", "\u2022", "\n")) {
            for (pasted in listOf(false, true)) {
                field.clear()
                if (pasted) edit("123" + other + "456") else type("123" + other + "456")
                val what = other.map { it.code } + listOf(pasted)
                // A line break alone, at the end of what was typed, is none of it: the Enter key.
                if (other == "\n" && !pasted) {
                    assertEquals("$what", "123456", held())
                } else {
                    assertEquals("it has its dots: $what", 6 + other.length, field.length)
                    assertNull("not sent: $what", SecureChannel.pinBlock(bytes()))
                }
            }
        }
        field.clear()
        edit("1".repeat(40))
        assertNull("longer than the field holds", SecureChannel.pinBlock(bytes()))
    }

    /** The app cleared the PIN, and a key comes before the field is drawn empty: its dots are of characters that are gone. */
    @Test
    fun `dots of a PIN that was cleared bring nothing back`() {
        type("123")
        field.clear()
        edit("___")
        assertEquals("", held())
        edit("___7")
        edit("___78")
        assertEquals("78", held())
    }

    /** The five minutes are those of the first character that is still here; of a PIN set in the place of another, its own. */
    @Test
    fun `the time of a PIN begins with its first character`() {
        type("1")
        assertEquals(1, firsts)
        val since = field.since
        clock = 5_000
        type("23456")
        edit("9______")
        assertEquals("characters that were here are here still", "9123456", held())
        edit("__")
        assertEquals(since, field.since)
        assertEquals(1, firsts)
        edit("777777")
        assertEquals("another PIN", 2, firsts)
        assertNotEquals(since, field.since)
        edit("")
        assertNull(field.since)
        clock = 9_000
        type("1")
        assertEquals(3, firsts)
        assertEquals(9_000L, field.typed()!!.at.wall)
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
