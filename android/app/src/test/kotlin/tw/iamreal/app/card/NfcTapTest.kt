package tw.iamreal.app.card

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class NfcTapTest {
    @Test
    fun `a tag without IsoDep has no channel to send commands to and the same tap can take a card`() {
        val tap = NfcTap<() -> Unit>()
        var commands = 0
        assertFalse(tap.discovered(null))
        val waiting = assertThrows(CardException::class.java) { tap.awaitChannel(0).invoke() }
        assertEquals(CardException.Reason.NO_TAP, waiting.reason)
        assertEquals(0, commands)

        assertTrue(tap.discovered { commands++ })
        tap.awaitChannel(0).invoke()
        assertEquals(1, commands)
    }

    @Test
    fun `the panel can be cancelled after a tag without IsoDep`() {
        val tap = NfcTap<Any>()
        assertFalse(tap.discovered(null))
        tap.cancel()
        val cancelled = assertThrows(CardException::class.java) { tap.awaitChannel(0) }
        assertEquals(CardException.Reason.CANCELLED, cancelled.reason)
    }
}
