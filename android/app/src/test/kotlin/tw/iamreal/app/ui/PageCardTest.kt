package tw.iamreal.app.ui

import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** How wide the card is on the page of faces and on 選一張卡面: a line and a half of faces show under it (design/copy/card-proof.md, app). */
class PageCardTest {
    private val height = CARD_IN_IMAGE.height / CARD_IN_IMAGE.width

    @Test
    fun `on a usual phone the card is 300 wide`() {
        val least = listHeight(411.dp, 18.dp)
        assertEquals(300f, pageCard(500.dp, least).value, 0f)
    }

    @Test
    fun `on a small phone, and with large type, the card is smaller and the list keeps its least height`() {
        for (name in listOf(18.dp, 32.dp)) {
            val least = listHeight(360.dp, name)
            val room = least + 120.dp
            val card = pageCard(room, least)
            assertTrue("$card", card < 300.dp)
            assertEquals(least.value, (room - card * height).value, 0.01f)
        }
    }

    @Test
    fun `the card is never too small to see`() = assertEquals(80f, pageCard(100.dp, listHeight(360.dp, 32.dp)).value, 0f)

    @Test
    fun `the first picker keeps a legible preview when the list can give up part of a row`() {
        val room = 245.dp
        val preview = pageCard(room, listHeight(360.dp, 24.dp), keepPreviewLegible = true)
        assertEquals(160f, preview.value, 0f)
        assertTrue((room - preview * height).value >= 44f)
    }
}
