package tw.iamreal.app.ui

import androidx.compose.ui.unit.dp
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.roundToInt

/** How wide the card is on the page of faces and on 選一張卡面: a line and a half of faces show under it (design/copy/card-proof.md, app). */
class PageCardTest {
    private val height = CARD_IN_IMAGE.height / CARD_IN_IMAGE.width

    @Test
    fun `the preview uses the card proportions and crop from the shared design`() {
        val design = File(System.getProperty("iamreal.copy")).parentFile
        val contract = JSONObject(File(design, "face-contract.json").readText())
        val card = contract.getJSONObject("card")
        val preview = contract.getJSONObject("linkPreview")
        val ratio = card.getDouble("widthUnits") / card.getDouble("heightUnits")
        val imageWidth = preview.getInt("widthPx")
        val imageHeight = preview.getInt("heightPx")
        val inset = preview.getInt("verticalInsetPx")
        val cardHeight = imageHeight - 2 * inset
        val width = cardHeight * ratio
        val left = ((imageWidth - width) / 2).roundToInt()
        val right = ((imageWidth + width) / 2).roundToInt()
        val cardWidth = right - left

        assertEquals(imageWidth.toFloat(), CardPlace.IMAGE_WIDTH, 0f)
        assertEquals(imageHeight.toFloat(), CardPlace.IMAGE_HEIGHT, 0f)
        assertEquals(inset, CardPlace.RECENT.y)
        assertEquals(left, CardPlace.RECENT.x)
        assertEquals(cardWidth, CardPlace.RECENT.width)
        assertEquals(cardHeight, CardPlace.RECENT.height)
        assertEquals(left.toFloat(), CARD_IN_IMAGE.left, 0f)
        assertEquals(right.toFloat(), CARD_IN_IMAGE.right, 0f)
        assertEquals(inset.toFloat(), CARD_IN_IMAGE.top, 0f)
        assertEquals((inset + cardHeight).toFloat(), CARD_IN_IMAGE.bottom, 0f)
        assertEquals(card.getDouble("cornerRadiusWidthPercent") / 100, CARD_CORNER.toDouble(), 0.000001)
        assertEquals(ratio, CardPlace.STALE.width.toDouble() / CardPlace.STALE.height, 0.003)
        assertEquals(inset, CardPlace.STALE.y)
        assertEquals((imageWidth - CardPlace.STALE.width) / 2, CardPlace.STALE.x)
    }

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
