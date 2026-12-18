package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.LimitedFace
import tw.iamreal.app.home.KeptFace
import tw.iamreal.app.flow.CardProof
import java.io.File

/**
 * What the two screens of choosing a face say (design/copy/card-proof.md, "選一張卡面"): the step of a first island proof, and the
 * page of faces from the home screen, whose button alone changes its words with the state. Every sentence is read from
 * design/copy/card-proof.json.
 */
class FacesViewTest {
    private val card = Copy(File(File(System.getProperty("iamreal.copy")), "card-proof.json").readText())
    private val list = FaceList.read(
        ("""{"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"@alice","credit_url":"https://www.threads.com/@alice","designer":"ds-7k2q9fm4","thumbnail":"/face-img/b.png","designer_sees_use":true},""" +
            """{"code":"blue-magpie","name":"台灣藍鵲","credit":"島民證明","credit_url":null,"designer":"official","thumbnail":"/face-img/m.png"},""" +
            """{"code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明","credit_url":null,"thumbnail":"/face-img/g.png","designer_sees_use":false}],""" +
            """"categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["black-bear","blue-magpie"]}],""" +
            """"row":["glass-white","black-bear"]}""").toByteArray(),
    )
    private val glass = KeptFace("glass-white", "海棠花玻璃・白", "島民證明")
    private val now = 1_000_000L

    private fun state(picked: String? = null, permit: Boolean = true, limit: Int? = null, failed: Failed? = null, listed: Boolean = true, face: KeptFace? = glass) =
        FacesState(
            list = if (listed) list else null, listFailed = !listed, offeredLimitedCodes = emptySet(), face = face, image = null,
            picked = picked, pickedImage = picked?.let { byteArrayOf(1) }, permitUntil = if (permit) now + 1 else null, limit = limit, failed = failed,
        )

    private fun page(s: FacesState, at: Long = now, pauseReason: CardProof.PauseReason? = null) = facesPageView(card, s, at, pauseReason)

    @Test
    fun `the limited category comes after 熱門 and 新上架, and each limited face says its own limit`() {
        fun face(code: String) = list!!.face(code)!!.copy(code = "$code-limited")
        val ordered = FaceList.read(
            ("""{"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"@alice","thumbnail":"/face-img/b.png"}],""" +
                """"categories":[{"code":"popular","name":"熱門","faces":["black-bear"]},{"code":"new-listings","name":"新上架","faces":["black-bear"]},""" +
                """{"code":"animals","name":"台灣的動物","faces":["black-bear"]}]}""").toByteArray(),
        )!!.withLimited(listOf(LimitedFace(face("glass-white"), 1000), LimitedFace(face("blue-magpie"), 2500)))
        val v = page(state().copy(list = ordered))
        assertEquals(listOf(FaceList.RECOMMENDED, "popular", "new-listings", FaceList.LIMITED, "animals"), v.categories.map { it.code })
        assertEquals(card.say("faces.limited"), v.categories.single { it.code == FaceList.LIMITED }.name)
        assertEquals(
            mapOf(
                "glass-white-limited" to card.say("faces.limited_badge", "limit" to "1,000"),
                "blue-magpie-limited" to card.say("faces.limited_badge", "limit" to "2,500"),
            ),
            v.badges,
        )
        assertTrue("2,500" in v.badges.getValue("blue-magpie-limited"))
    }

    @Test
    fun `an eligibility refusal uses the same general failure on both pickers`() {
        val s = state(failed = Failed.NotChanged)
        val message = card.say("app_faces.not_changed")
        assertEquals(message, firstFaceView(card, s).stops)
        assertEquals(message, page(s).stops)
    }

    @Test
    fun `every face says its use is public, a designer's also that the designer sees it`() {
        val designers = card.say("faces.designer_notice")
        val public = card.say("faces.public_notice")
        assertEquals(designers, firstFaceView(card, state(picked = "black-bear")).notice)
        assertEquals(designers, page(state(picked = "black-bear", permit = false)).notice)
        assertEquals(public, page(state()).notice)
        assertEquals(public, page(state(picked = "blue-magpie")).notice)
        assertEquals(public, firstFaceView(card, state(face = null)).notice)
    }

    @Test
    fun `選一張卡面, the title, every category, one button that can be pressed as it is`() {
        val v = firstFaceView(card, state())
        assertEquals("選一張卡面", v.title)
        assertEquals("選這張卡面", v.button)
        assertTrue("the card's own face is as good", v.enabled)
        assertNull("the record is sent: no way back", v.back)
        assertEquals(listOf("海棠花玻璃", "台灣的動物"), v.categories.map { it.name })
        assertEquals("the card's face is the one marked", "glass-white", v.marked)
        assertEquals("海棠花玻璃・白　島民證明", v.credit)
        assertEquals("/designers/official", v.designerPath)
        assertNull(v.stops)
        assertNull(v.unavailable)
    }

    @Test
    fun `a face picked is named under the card and marked`() {
        val v = firstFaceView(card, state(picked = "black-bear"))
        assertEquals("台灣黑熊　@alice", v.credit)
        assertEquals("black-bear", v.marked)
        assertEquals("@alice", v.creditLinked)
        assertEquals("/designers/ds-7k2q9fm4", v.designerPath)
    }

    @Test
    fun `the face the server draws itself has no line of name and credit`() {
        assertNull(firstFaceView(card, state(face = null)).credit)
    }

    @Test
    fun `the official credit opens the project's designer page`() {
        assertEquals("/designers/official", page(state(picked = "blue-magpie")).designerPath)
    }

    @Test
    fun `選一張卡面 without the list, or a face not chosen, still goes on`() {
        val none = firstFaceView(card, state(listed = false))
        assertEquals("現在無法載入卡面的清單。", none.unavailable)
        assertTrue(none.categories.isEmpty())
        assertTrue(none.enabled)
        val not = "沒有換成你選的卡面，可以再選一次。"
        assertEquals(not, firstFaceView(card, state(failed = Failed.NotChanged)).stops)
        val v = firstFaceView(card, state(failed = Failed.Code("rate_limited", "5d0b7e3a9c2f4e61")))
        assertEquals("$not\nrate_limited", v.stops)
        assertEquals(card.say("stops.request_id", "request_id" to "5d0b7e3a9c2f4e61"), v.stopsRequest)
        assertEquals("要換卡面，請再用自然人憑證簽署一次。", firstFaceView(card, state(failed = Failed.Expired, permit = false)).stops)
        for (s in listOf(state(failed = Failed.NotChanged), state(failed = Failed.Expired, permit = false))) assertTrue(firstFaceView(card, s).enabled)
    }

    @Test
    fun `a permit expired on the page of faces, its sentence, and the update first`() {
        val v = page(state(failed = Failed.Expired, permit = false))
        assertEquals("要換卡面，請再用自然人憑證簽署一次。", v.stops)
        assertEquals("更新島民證明後換上", v.button)
    }

    @Test
    fun `any other reason not changed, only its code, and the button pressed again`() {
        val v = page(state(failed = Failed.Code("network", null)))
        assertEquals("network", v.stops)
        assertNull(v.stopsRequest)
        assertEquals("換成這一張", v.button)
        assertFalse("the card is as it was: another face first", v.enabled)
    }

    @Test
    fun `the page of faces, its categories in the server's order, the first one open`() {
        val v = facesPageView(card, state(), now, pauseReason = null)
        assertEquals(listOf("海棠花玻璃", "台灣的動物"), v.categories.map { it.name })
        assertEquals("海棠花玻璃・白　島民證明", v.credit)
    }

    @Test
    fun `with a permit, 上一步 and 換成這一張, which can be pressed once another face is previewed`() {
        val none = facesPageView(card, state(), now, pauseReason = null)
        assertNull("no title: the card says what it is", none.title)
        assertEquals("上一步", none.back)
        assertEquals("換成這一張", none.button)
        assertTrue(none.chooses)
        assertNull(none.stops)
        assertFalse(none.enabled)
        assertTrue(facesPageView(card, state(picked = "black-bear"), now, pauseReason = null).enabled)
        assertFalse("the card's own", facesPageView(card, state(picked = "glass-white"), now, pauseReason = null).enabled)
    }

    @Test
    fun `使用中 stays on the card's face while another is previewed, and is on none when the card's is not in the list`() {
        val v = facesPageView(card, state(picked = "black-bear"), now, pauseReason = null)
        assertEquals("glass-white", v.inUse)
        assertEquals("使用中", v.inUseLabel)
        assertEquals("black-bear", v.marked)
        assertNull(facesPageView(card, state(face = null), now, pauseReason = null).inUse)
    }

    @Test
    fun `without a permit, or with one whose time is over, 更新島民證明後換上 and nothing above it`() {
        for (v in listOf(facesPageView(card, state(picked = "black-bear", permit = false), now, pauseReason = null), facesPageView(card, state(picked = "black-bear"), now + 1, pauseReason = null))) {
            // What else the update changes is said on its screens (RouteTest), not here (#902).
            assertNull(v.stops)
            assertEquals("上一步", v.back)
            assertEquals("更新島民證明後換上", v.button)
            assertFalse(v.chooses)
            assertTrue(v.enabled)
        }
    }

    @Test
    fun `at the day's limit, said before a card is read, with the server's number, and the button cannot be pressed`() {
        val v = facesPageView(card, state(picked = "black-bear", permit = false, limit = 3), now, pauseReason = null)
        assertEquals("這張島民證明今天已經簽署 3 次，明天才能換卡面。", v.stops)
        assertEquals("更新島民證明後換上", v.button)
        assertFalse(v.enabled)
    }

    @Test
    fun `with a permit, the day's limit is nothing to the page, choosing makes no record`() {
        val v = facesPageView(card, state(picked = "black-bear", limit = 3), now, pauseReason = null)
        assertEquals("換成這一張", v.button)
        assertNull(v.stops)
        assertTrue(v.enabled)
    }

    @Test
    fun `card proofs stopped, without a permit, the sentence that says so and the button cannot be pressed`() {
        val markdown = File(System.getProperty("iamreal.copy"), "card-proof/1-before.md").readText()
        val pauseCopy = markdown.substringAfter("### 停止收過卡時").substringBefore("### 人太多的時候")
        val sentences = Regex("```\\n([^\\n]+)\\n```").findAll(pauseCopy).map { it.groupValues[1] }.toList()
        val reasons = listOf("maintenance", "proof_untrusted", "future")
        assertEquals(reasons.size, sentences.size)
        for ((reason, sentence) in reasons.zip(sentences)) {
            val config = """{"paused":true,"pause_reason":"$reason"}""".toByteArray()
            val v = page(state(picked = "black-bear", permit = false), pauseReason = CardProof.pauseReasonIn(config))
            assertEquals(reason, sentence, v.stops)
            assertFalse(reason, v.enabled)
        }
    }

    @Test
    fun `no list on the page of faces, the sentence in place of the categories`() {
        val v = facesPageView(card, state(listed = false), now, pauseReason = null)
        assertEquals("現在無法載入卡面的清單。", v.unavailable)
        assertTrue(v.categories.isEmpty())
    }

    @Test
    fun `a card whose face the list leaves out is told it cannot choose it back, on both screens, in the place of the list's failure`() {
        val stopped = KeptFace("old-temple", "舊廟", "@alice")
        val said = "你目前使用的卡面已停止提供。換成其他卡面後，就無法再選回這張卡面。"
        assertEquals(said, page(state(face = stopped)).currentStopped)
        assertEquals("while another is previewed too", said, page(state(face = stopped, picked = "black-bear")).currentStopped)
        assertEquals(said, firstFaceView(card, state(face = stopped)).currentStopped)
        // Its line of name and credit is the server's, as card-page named it.
        assertEquals("舊廟　@alice", page(state(face = stopped)).credit)
        assertNull("a face of the list", page(state()).currentStopped)
        assertNull("the face the server draws itself", page(state(face = null)).currentStopped)
        val failed = page(state(face = stopped, listed = false))
        assertNull("without the list, it cannot be told", failed.currentStopped)
        assertEquals("現在無法載入卡面的清單。", failed.unavailable)
        assertNull("before the list came", facesPageView(card, state(face = stopped, listed = false).copy(listFailed = false), now, pauseReason = null).currentStopped)
    }

    @Test
    fun `a thumbnail is laid where the card is on the server's image, as docs_api_card-proof_md says`() {
        val doc = File(File(System.getProperty("iamreal.copy")), "../../docs/api/card-proof/face-preview.md").readText().replace(Regex("\\s+"), " ")
        val place = { p: CardPlace -> "is at ${p.x}, ${p.y}, ${p.width} by ${p.height}" }
        assertTrue(doc.contains("The card ${place(CardPlace.RECENT)} pixels, its corners rounded by ${CardPlace.RECENT.radius}, on white."))
        assertTrue(doc.contains("it ${place(CardPlace.STALE)}, its corners rounded by ${CardPlace.STALE.radius}, with a line of words under it."))
    }

    @Test
    fun `where the card is on an image is told by the image`() {
        val screens = File(File(System.getProperty("iamreal.copy")), "../screens")
        val place = { name: String -> javax.imageio.ImageIO.read(File(screens, name)).let { CardPlace.of(it.width, it.height, it::getRGB) } }
        assertEquals(CardPlace.RECENT, place("proof-og-image.png"))
        assertEquals(CardPlace.STALE, place("proof-og-image-over.png"))
        // A card as large as ever with that very colour at its bottom, and a white one.
        val painted = { colour: Int -> CardPlace.of(1200, 630) { x, y -> if (x in 158 until 1042 && y in 36 until 594) colour else 0xFFFFFF } }
        assertEquals(CardPlace.RECENT, painted(0x8A5A00))
        assertEquals(CardPlace.RECENT, painted(0xFFFFFF))
    }

    @Test
    fun `the card has a line under it from the day after the ninetieth, as on the home screen`() {
        val day = java.time.LocalDate.parse("2026-11-06")
        assertFalse(isStale(day, day.plusDays(90)))
        assertTrue(isStale(day, day.plusDays(91)))
        assertFalse("a clock set back", isStale(day, day.minusDays(1)))
    }
}
