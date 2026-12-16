package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.backend.OwnerDisplay
import java.io.File

class DisplayNoticesTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())
    private fun notice(body: String, scopedId: String? = null) =
        beforeDisplayNotice(OwnerDisplay.read(body.toByteArray()), scopedId)?.let { copy.say(it) }

    @Test
    fun `only an applicable owner setting is shown before signing`() {
        val visibleCard = "0".repeat(51) + "G"
        val only = """{"selection":"only","visible_card":"$visibleCard"}"""
        assertNull(notice("""{"selection":null}"""))
        assertNull(notice(only, visibleCard))
        assertEquals(copy.say("display_stop.before_hidden"), notice(only, "0".repeat(52)))
        assertEquals(copy.say("display_stop.before_hidden"), notice("""{"selection":"none"}"""))
        assertEquals(copy.say("display_stop.before_selection_unknown"), notice(only))
        assertEquals(copy.say("display_stop.before_selection_unknown"), notice("""{"selection":"only","visible_card":null}"""))
        assertEquals(copy.say("display_stop.before_unavailable"), notice("""{"selection":"only"}"""))
    }
}
