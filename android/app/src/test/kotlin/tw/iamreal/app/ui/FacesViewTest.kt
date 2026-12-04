package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.home.KeptFace
import java.io.File

/**
 * What the two screens of choosing a face say (design/copy/card-proof.md, "你的島民證明和卡面", and its "app"): 你的島民證明 in
 * the card proof, and the page of faces, whose button alone changes its words with the state. Every sentence is read from
 * design/copy/card-proof.json.
 */
class FacesViewTest {
    private val card = Copy(File(File(System.getProperty("iamreal.copy")), "card-proof.json").readText())
    private val list = FaceList.read(
        ("""{"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"島民證明提供","credit_url":"https://example.com/black-bear","thumbnail":"/face-img/b.png"},""" +
            """{"code":"blue-magpie","name":"台灣藍鵲","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/m.png"},""" +
            """{"code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/g.png"}],""" +
            """"categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["black-bear","blue-magpie"]}],""" +
            """"row":["glass-white","black-bear"]}""").toByteArray(),
    )
    private val glass = KeptFace("glass-white", "海棠花玻璃・白", "島民證明提供")
    private val now = 1_000_000L

    private fun state(picked: String? = null, permit: Boolean = true, limit: Int? = null, failed: Failed? = null, listed: Boolean = true, face: KeptFace? = glass) =
        FacesState(
            list = if (listed) list else null, listFailed = !listed, face = face, image = null,
            picked = picked, pickedImage = picked?.let { byteArrayOf(1) }, permitUntil = if (permit) now + 1 else null, limit = limit, failed = failed,
        )

    /** Of a first island proof, unless [hadAccount]; [ends]: nothing comes after. */
    private fun yourView(s: FacesState, hadAccount: Boolean = false, ends: Boolean = false) = yourProofView(card, s, hadAccount, ends)

    @Test
    fun `after an update, 換一張卡面 in place of the row, and 完成 (#1002)`() {
        for (s in listOf(state(), state(listed = false), state(failed = Failed.NotChanged))) {
            val v = yourView(s, hadAccount = true, ends = true)
            assertEquals("換一張卡面", v.change)
            assertEquals("完成", v.next)
            assertNull(v.pick)
            assertNull(v.all)
            assertNull(v.unavailable)
            assertTrue(v.row.isEmpty())
            assertEquals(if (s.failed != null) "沒有換成你選的卡面，可以再選一次。" else null, v.notChanged)
            assertEquals("海棠花玻璃・白　島民證明提供", v.credit)
        }
        assertEquals("another account: the link on the profile comes after", "下一步", yourView(state(), hadAccount = true).next)
        assertNull("a first island proof has the row", yourView(state()).change)
    }

    @Test
    fun `你的島民證明, the card's face named under it, the row as the server gives it, and 下一步`() {
        val v = yourView(state())
        assertEquals("你的島民證明", v.title)
        assertEquals("海棠花玻璃・白　島民證明提供", v.credit)
        assertEquals("選一張卡面", v.pick)
        assertEquals("看全部", v.all)
        assertEquals(listOf("glass-white", "black-bear"), v.row.map { it.code })
        assertEquals("the card's face is the one marked", "glass-white", v.marked)
        assertEquals("下一步", v.next)
        assertNull(v.unavailable)
        assertNull(v.notChanged)
        assertNull(v.failure)
        assertNull("no link for a credit without one", v.creditUrl)
    }

    @Test
    fun `a face picked is named under the card and marked`() {
        val v = yourView(state(picked = "black-bear"))
        assertEquals("台灣黑熊　島民證明提供", v.credit)
        assertEquals("black-bear", v.marked)
        assertEquals("the credit with a link is the link (proof-page.md, 署名)", "島民證明提供", v.creditLinked)
        assertEquals("https://example.com/black-bear", v.creditUrl)
    }

    @Test
    fun `the face the server draws itself has no line of name and credit`() {
        assertNull(yourView(state(face = null)).credit)
    }

    @Test
    fun `no list, no row and no 看全部, the sentence in their place, and 下一步 as ever`() {
        val v = yourView(state(listed = false))
        assertEquals("現在無法載入卡面的清單。", v.unavailable)
        assertTrue(v.row.isEmpty())
        assertNull(v.pick)
        assertNull(v.all)
        assertEquals("下一步", v.next)
    }

    @Test
    fun `the face named before a card proof not chosen, the sentence under the card`() {
        val v = yourView(state(failed = Failed.NotChanged))
        assertEquals("沒有換成你選的卡面，可以再選一次。", v.notChanged)
        assertNull(v.failure)
    }

    @Test
    fun `a permit expired, its sentence above the button, and 下一步 goes on`() {
        val v = yourView(state(failed = Failed.Expired, permit = false))
        assertEquals("要換卡面，請再用自然人憑證簽署一次。", v.failure)
        assertNull(v.notChanged)
        val page = facesPageView(card, state(failed = Failed.Expired, permit = false), now, paused = false)
        assertEquals("要換卡面，請再用自然人憑證簽署一次。", page.above)
        assertTrue(page.aboveStops)
        assertEquals("更新島民證明後換上", page.button)
    }

    @Test
    fun `any other reason not changed, only its code in that place, and the button pressed again`() {
        val v = yourView(state(failed = Failed.Code("rate_limited", "5d0b7e3a9c2f4e61")))
        assertEquals("rate_limited", v.failure)
        assertEquals(card.say("stops.request_id", "request_id" to "5d0b7e3a9c2f4e61"), v.failureRequest)
        assertNull(yourView(state(failed = Failed.Code("network", null))).failureRequest)
        val page = facesPageView(card, state(failed = Failed.Code("network", null)), now, paused = false)
        assertEquals("network", page.above)
        assertEquals("換成這一張", page.button)
        assertFalse("the card is as it was: another face first", page.enabled)
    }

    @Test
    fun `the page of faces, its categories in the server's order, the first one open`() {
        val v = facesPageView(card, state(), now, paused = false)
        assertEquals(listOf("海棠花玻璃", "台灣的動物"), v.categories.map { it.name })
        assertEquals("海棠花玻璃・白　島民證明提供", v.credit)
    }

    @Test
    fun `with a permit, 上一步 and 換成這一張, which can be pressed once another face is previewed`() {
        val none = facesPageView(card, state(), now, paused = false)
        assertEquals("上一步", none.back)
        assertEquals("換成這一張", none.button)
        assertTrue(none.chooses)
        assertNull(none.above)
        assertFalse(none.enabled)
        assertTrue(facesPageView(card, state(picked = "black-bear"), now, paused = false).enabled)
        assertFalse("the card's own", facesPageView(card, state(picked = "glass-white"), now, paused = false).enabled)
    }

    @Test
    fun `使用中 stays on the card's face while another is previewed, and is on none when the card's is not in the list`() {
        val v = facesPageView(card, state(picked = "black-bear"), now, paused = false)
        assertEquals("glass-white", v.inUse)
        assertEquals("使用中", v.inUseLabel)
        assertEquals("black-bear", v.marked)
        assertNull(facesPageView(card, state(face = null), now, paused = false).inUse)
    }

    @Test
    fun `without a permit, or with one whose time is over, 更新島民證明後換上 and nothing above it`() {
        for (v in listOf(facesPageView(card, state(picked = "black-bear", permit = false), now, paused = false), facesPageView(card, state(picked = "black-bear"), now + 1, paused = false))) {
            // What else the update changes is said on its screens (RouteTest), not here (#902).
            assertNull(v.above)
            assertEquals("上一步", v.back)
            assertEquals("更新島民證明後換上", v.button)
            assertFalse(v.chooses)
            assertTrue(v.enabled)
        }
    }

    @Test
    fun `at the day's limit, said before a card is read, with the server's number, and the button cannot be pressed`() {
        val v = facesPageView(card, state(picked = "black-bear", permit = false, limit = 3), now, paused = false)
        assertEquals("這張島民證明今天已經簽署 3 次，明天才能換卡面。", v.above)
        assertTrue(v.aboveStops)
        assertEquals("更新島民證明後換上", v.button)
        assertFalse(v.enabled)
    }

    @Test
    fun `with a permit, the day's limit is nothing to the page, choosing makes no record`() {
        val v = facesPageView(card, state(picked = "black-bear", limit = 3), now, paused = false)
        assertEquals("換成這一張", v.button)
        assertNull(v.above)
        assertTrue(v.enabled)
    }

    @Test
    fun `card proofs stopped, without a permit, the sentence that says so and the button cannot be pressed`() {
        val v = facesPageView(card, state(picked = "black-bear", permit = false), now, paused = true)
        assertEquals(card.say("before.paused"), v.above)
        assertTrue(v.aboveStops)
        assertFalse(v.enabled)
    }

    @Test
    fun `no list on the page of faces, the sentence in place of the categories`() {
        val v = facesPageView(card, state(listed = false), now, paused = false)
        assertEquals("現在無法載入卡面的清單。", v.unavailable)
        assertTrue(v.categories.isEmpty())
    }

    @Test
    fun `a thumbnail is laid where the card is on the server's image, as docs_api_card-proof_md says`() {
        val doc = File(File(System.getProperty("iamreal.copy")), "../../docs/api/card-proof.md").readText().replace(Regex("\\s+"), " ")
        val place = { p: CardPlace -> "is at ${p.x}, ${p.y}, ${p.width} by ${p.height}" }
        assertTrue(doc.contains("The card ${place(CardPlace.RECENT)} pixels, its corners rounded by ${CardPlace.RECENT.radius}, on white."))
        assertTrue(doc.contains("it ${place(CardPlace.STALE)}, its corners rounded by ${CardPlace.STALE.radius}, with a line of words under it."))
    }

    @Test
    fun `the card has a line under it from the day after the ninetieth, as on the home screen`() {
        val day = java.time.LocalDate.parse("2026-11-06")
        assertFalse(isStale(day, day.plusDays(90)))
        assertTrue(isStale(day, day.plusDays(91)))
        assertFalse("a clock set back", isStale(day, day.minusDays(1)))
    }
}
