package tw.iamreal.app.faces

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.home.KeptFace
import tw.iamreal.app.home.KeptPermit

/**
 * Choosing a face (#736, 定了的, 19 to 23; #879; #1001; docs/api/card-proof.md): of the row, with a permit that is still good, a
 * face picked is the one chosen, shown at once and sent once; on the page of faces it is only previewed until 換成這一張. The server is a fake that answers as the API
 * says and notes what it was asked; [FakeFaces.onChoose] is what happens while a face is on its way.
 */
class FaceChoiceTest {
    private val server = FakeFaces()
    private var clock = 1_000_000L
    private val card = CardKey("iamreal.tw/threads/v1", "0123abcd")
    private val own = byteArrayOf(1)
    private val glass = KeptFace("glass-white", "海棠花玻璃・白", "島民證明提供")

    private fun choice(permit: Permit? = Permit("1795321800.6a6a", card, clock + 30 * 60_000L)) =
        FaceChoice(server, { clock }, "7K2Q9FM4XD", 128, glass, own, permit, FaceLists(server) { clock })

    /** Pressed, its preview asked for, as the screens do (ui/Model.kt, pickFace). */
    private fun FaceChoice.press(code: String, onPage: Boolean = false) {
        pick(code, onPage)
        preview(code)
    }

    /** On the page of faces: pressed, then 換成這一張. */
    private fun FaceChoice.useOnPage(code: String) {
        pick(code, onPage = true)
        use()
    }

    private fun chosen() = server.asked.filter { it.startsWith("card-face") }.map { JSONObject(it.substringAfter(' ')).getString("face") }

    @Test
    fun `a face picked is shown at once, before anything is asked, then the card drawn with it`() {
        val c = choice()
        c.pick("black-bear")
        assertEquals("black-bear", c.state.picked)
        assertNull("no other face's card under its name", c.state.shown)
        assertTrue(c.pending)
        assertTrue(server.asked.isEmpty())
        c.preview("black-bear")
        assertEquals(listOf("""face-preview {"short_id":"7K2Q9FM4XD","face":"black-bear"}"""), server.asked)
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
    }

    @Test
    fun `the row's faces are drawn before one is picked, but for the card's own, and not asked for again`() {
        server.row = listOf("black-bear", "glass-white", "leopard-cat")
        val c = choice()
        c.list()
        var came = 0
        c.previewRow(wanted = { true }) { came++ }
        val row = server.asked.filter { it.startsWith("face-preview") }.map { JSONObject(it.substringAfter(' ')).getString("face") }
        assertEquals(listOf("black-bear", "leopard-cat"), row)
        assertEquals(2, came)
        assertArrayEquals("the card is as it was", own, c.state.shown)
        c.pick("leopard-cat")
        assertArrayEquals("at once", server.previewOf("leopard-cat"), c.state.shown)
        c.preview("leopard-cat")
        assertEquals(2, server.asked.count { it.startsWith("face-preview") })
    }

    @Test
    fun `the row is not drawn on once one did not come, or the screen is gone`() {
        server.row = listOf("black-bear", "leopard-cat")
        server.previewFails = true
        choice().previewRow(wanted = { true }) {}
        assertEquals(1, server.asked.count { it.startsWith("face-preview") })
        server.previewFails = false
        choice().previewRow(wanted = { false }) {}
        assertEquals(1, server.asked.count { it.startsWith("face-preview") })
    }

    @Test
    fun `a list that could not be had is asked for again before the row, and is the one on the screen`() {
        val c = choice()
        server.listFails = true
        c.list()
        assertTrue(c.state.listFailed)
        c.previewRow(wanted = { true }) {}
        assertEquals("no row on the screen, none drawn", 0, server.asked.count { it.startsWith("face-preview") })
        server.listFails = false
        c.previewRow(wanted = { true }) {}
        assertEquals(1, c.state.list?.row?.size)
        assertFalse(c.state.listFailed)
        assertEquals(1, server.asked.count { it.startsWith("face-preview") })
    }

    @Test
    fun `a face chosen whose preview did not come is asked for again when it is pressed again`() {
        val c = choice()
        c.list()
        server.previewFails = true
        c.press("black-bear")
        c.send()
        assertTrue(c.state.chosen)
        assertNull(c.state.shown)
        server.previewFails = false
        c.press("black-bear")
        assertNull("it is the card's already", c.state.picked)
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
    }

    @Test
    fun `picked while the row's is on its way, it is asked for once, and shown when it comes`() {
        val c = choice()
        server.onPreview = {
            server.onPreview = {}
            c.pick("black-bear")
            c.preview("black-bear")
        }
        c.previewRow(wanted = { true }) {}
        assertEquals(1, server.asked.count { it.startsWith("face-preview") })
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
    }

    @Test
    fun `the list asked for before is the one shown, for as long as the server lets it be kept`() {
        var now = 1_000_000L
        val lists = FaceLists(server) { now }
        assertEquals(1, lists.get()?.row?.size)
        FaceChoice(server, { now }, "7K2Q9FM4XD", 128, null, null, null, lists).list()
        assertEquals(listOf("faces"), server.asked)
        now += FaceLists.FRESH_MS
        lists.get()
        assertEquals(listOf("faces", "faces"), server.asked)
        server.listFails = true
        now += FaceLists.FRESH_MS
        assertNull(lists.get())
        server.listFails = false
        assertEquals("not had: asked for again", 1, lists.get()?.row?.size)
    }

    @Test
    fun `nothing picked, nothing sent, and the card is as it was`() {
        val c = choice()
        assertEquals(Chosen.NothingPicked, c.send())
        assertTrue(c.settle(c.failures) {})
        assertTrue(server.asked.isEmpty())
        assertArrayEquals(own, c.state.shown)
        assertFalse(c.pending)
    }

    @Test
    fun `several picked, only the last is sent, once, with the permit and the card`() {
        val c = choice()
        c.press("blue-magpie")
        c.press("black-bear")
        val chosen = c.send()
        assertEquals(
            """card-face {"scope_string":"iamreal.tw/threads/v1","scoped_id":"0123abcd","face_permit":"1795321800.6a6a","face":"black-bear"}""",
            server.asked.last(),
        )
        assertEquals(listOf("black-bear"), chosen())
        chosen as Chosen.Face
        assertEquals("aaaaaaaaaaaa", chosen.card.cardImageVersion)
        assertEquals("black-bear", chosen.card.face?.code)
        assertArrayEquals(server.previewOf("black-bear"), chosen.card.image)
        // The card is the new face now, and nothing is left to send.
        assertEquals("black-bear", c.state.face?.code)
        assertNull(c.state.picked)
        assertFalse(c.pending)
        assertEquals(Chosen.NothingPicked, c.send())
        assertEquals(listOf("black-bear"), chosen())
    }

    @Test
    fun `the face can be changed again while the permit is good`() {
        val c = choice()
        c.press("black-bear")
        c.send()
        c.press("glass-white")
        assertTrue(c.send() is Chosen.Face)
        assertEquals(listOf("black-bear", "glass-white"), chosen())
    }

    @Test
    fun `picking the card's own face again is back to the card, with nothing asked`() {
        val c = choice()
        c.press("black-bear")
        c.press("glass-white")
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertEquals(1, server.asked.size)
        assertEquals(Chosen.NothingPicked, c.send())
    }

    @Test
    fun `another picked while one is on its way, it is the one shown, and sent after it`() {
        val c = choice()
        c.press("black-bear")
        server.onChoose = {
            server.onChoose = {}
            c.pick("blue-magpie")
        }
        val told = mutableListOf<String>()
        assertTrue(c.settle(c.failures) { told += it.face!!.code })
        assertEquals(listOf("black-bear", "blue-magpie"), chosen())
        assertEquals(listOf("black-bear", "blue-magpie"), told)
        assertEquals("blue-magpie", c.state.face?.code)
        assertNull(c.state.picked)
    }

    @Test
    fun `the card's face before picked while another is on its way, the server gets it back`() {
        val c = choice()
        c.press("black-bear")
        server.onChoose = {
            server.onChoose = {}
            c.pick("glass-white")
        }
        assertTrue(c.settle(c.failures) {})
        assertEquals(listOf("black-bear", "glass-white"), chosen())
        assertEquals("glass-white", c.state.face?.code)
    }

    @Test
    fun `the face on its way picked again, sent once`() {
        val c = choice()
        c.press("black-bear")
        server.onChoose = { c.pick("black-bear") }
        assertTrue(c.settle(c.failures) {})
        assertEquals(listOf("black-bear"), chosen())
        assertNull(c.state.failed)
    }

    @Test
    fun `a preview that does not come, the face picked all the same, and no card in its place`() {
        server.previewFails = true
        val c = choice()
        c.press("black-bear")
        assertEquals("black-bear", c.state.picked)
        assertNull("the card's place is empty, not the card as it was", c.state.shown)
        assertTrue(c.send() is Chosen.Face)
        assertNull("nor once it is chosen", c.state.shown)
        // It comes after all: the card chosen.
        server.previewFails = false
        c.preview("black-bear")
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
    }

    @Test
    fun `a preview that comes after another face was picked does not take its place`() {
        val c = choice()
        c.pick("black-bear")
        server.onPreview = {
            server.onPreview = {}
            c.pick("blue-magpie")
        }
        c.preview("black-bear")
        assertEquals("blue-magpie", c.state.picked)
        assertNull(c.state.shown)
        // Not asked for any more once another is shown; asked for once.
        c.preview("black-bear")
        c.preview("blue-magpie")
        c.pick("black-bear")
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
        c.preview("black-bear")
        assertEquals(2, server.asked.size)
    }

    @Test
    fun `without a permit, or once its 30 minutes are over, nothing is sent and the card proof is asked for`() {
        val none = choice(permit = null)
        none.pick("black-bear")
        assertEquals(Failed.Expired, none.state.failed)
        assertNull(none.state.picked)
        assertFalse(none.state.permitted(clock))

        val c = choice()
        assertTrue(c.state.permitted(clock))
        c.press("black-bear")
        clock += 30 * 60_000L
        assertFalse(c.state.permitted(clock))
        assertFalse(c.settle(c.failures) {})
        assertEquals(Failed.Expired, c.state.failed)
        assertEquals("the card as it was", null, c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertTrue(chosen().isEmpty())
    }

    @Test
    fun `on the page of faces without a permit, a face is only previewed, and let go of`() {
        val c = choice(permit = null)
        c.press("black-bear", onPage = true)
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
        assertFalse(c.pending)
        assertEquals(Chosen.NothingPicked, c.send())
        val before = server.asked.size
        c.letGo()
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertEquals(before, server.asked.size)
        assertTrue(chosen().isEmpty())
    }

    @Test
    fun `on the page of faces with a permit, three faces pressed and left, nothing is sent and the card is as it was`() {
        val c = choice()
        for (code in listOf("black-bear", "blue-magpie", "leopard-cat")) c.press(code, onPage = true)
        assertArrayEquals(server.previewOf("leopard-cat"), c.state.shown)
        assertFalse("the app leaving the front sends nothing either", c.pending)
        assertEquals(Chosen.NothingPicked, c.send())
        c.letGo()
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertEquals("glass-white", c.state.face?.code)
        assertTrue(chosen().isEmpty())
    }

    @Test
    fun `換成這一張 sends the face previewed, once, and the card has it`() {
        val c = choice()
        c.press("black-bear", onPage = true)
        c.press("leopard-cat", onPage = true)
        c.use()
        assertTrue(c.settle(c.failures) {})
        assertEquals(listOf("leopard-cat"), chosen())
        assertEquals("leopard-cat", c.state.face?.code)
        assertNull(c.state.picked)
    }

    @Test
    fun `換成這一張 not carried out, the card as it was and why, and the page can be left`() {
        server.chooseFails = ServerException("rate_limited", 429, "req-1")
        val c = choice()
        c.useOnPage("black-bear")
        assertFalse(c.settle(c.failures) {})
        assertEquals(Failed.Code("rate_limited", "req-1"), c.state.failed)
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertTrue("to be tried again", c.state.permitted(clock))
    }

    @Test
    fun `a face of the row not sent yet when the page of faces opens is sent, and stays as a preview there when the permit is not taken`() {
        val c = choice()
        c.press("black-bear")
        c.opened()
        assertTrue(c.settle(c.failures) {})
        assertEquals("the one 使用中", "black-bear", c.state.face?.code)
        server.chooseFails = ServerException("permit_expired", 400, null)
        c.press("leopard-cat")
        c.opened()
        assertFalse(c.settle(c.failures) {})
        assertEquals("leopard-cat", c.state.picked)
        assertTrue(c.state.previewOnly)
        assertNull(c.state.failed)
    }

    @Test
    fun `the card's own face pressed on the page of faces is the card again, though the server has not said which it has`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        c.send()
        c.press("blue-magpie", onPage = true)
        c.press("glass-white", onPage = true)
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertFalse("asked before going on", c.settled)
    }

    @Test
    fun `a permit the server no longer takes, the sentence of a permit expired, the card as it was, and the permit gone`() {
        for (code in listOf("permit_expired", "permit_unknown")) {
            server.chooseFails = ServerException(code, 400, "req-1")
            val c = choice()
            c.press("black-bear")
            assertFalse(c.settle(c.failures) {})
            assertEquals(Failed.Expired, c.state.failed)
            assertNull(c.state.picked)
            assertEquals("glass-white", c.state.face?.code)
            assertArrayEquals(own, c.state.shown)
            assertFalse(c.state.permitted(clock))
        }
    }

    // The permit the phone kept (#900, #902) -------------------------------------------------------------------------

    private val keptPermit = KeptPermit("2.138.1795327200.1803139200.6a6a", 1_803_139_200)

    /** The page of faces from the home screen: the kept permit, sent alone. */
    private fun fromHome() = choice(Permit(keptPermit.text, null, clock + 60_000L, keptPermit))

    @Test
    fun `the permit the phone kept chooses with nothing but itself and the face`() {
        val c = fromHome()
        c.useOnPage("black-bear")
        assertTrue(c.send() is Chosen.Face)
        assertEquals(listOf("""card-face {"face_permit":"2.138.1795327200.1803139200.6a6a","face":"black-bear"}"""), server.asked)
        assertNull("it is still the one kept", c.ended)
        assertTrue(c.state.permitted(clock))
    }

    @Test
    fun `a kept permit the server takes no more is to be deleted, and the face picked on the page stays as a preview for the update`() {
        for (code in listOf("permit_unknown", "malformed")) {
            server.chooseFails = ServerException(code, 400, "req-1")
            val c = fromHome()
            c.useOnPage("black-bear")
            assertFalse(c.settle(c.failures) {})
            assertEquals(code, keptPermit, c.ended)
            assertEquals("black-bear", c.state.picked)
            assertTrue(c.state.previewOnly)
            assertNull("the page offers the update: no sentence of an error", c.state.failed)
            assertFalse(c.state.permitted(clock))
            assertFalse("nothing more to send", c.pending)
            assertFalse(server.asked.any { it.startsWith("card-page") })
        }
    }

    @Test
    fun `a kept permit refused as expired before its moment (a political face, a slow clock) is not deleted, and this page goes by the update`() {
        server.chooseFails = ServerException("permit_expired", 400, null)
        val c = fromHome()
        c.useOnPage("black-bear")
        assertFalse(c.settle(c.failures) {})
        assertNull(c.ended)
        assertTrue(c.state.previewOnly)
        assertFalse(c.state.permitted(clock))
        // Its moment come by the phone's clock too: deleted.
        val late = fromHome()
        late.useOnPage("black-bear")
        server.onChoose = { clock += 120_000L }
        assertFalse(late.settle(late.failures) {})
        assertEquals(keptPermit, late.ended)
    }

    @Test
    fun `a kept permit whose moment comes while the page is up, the face pressed stays a preview, and nothing is sent`() {
        val c = fromHome()
        clock += 60_000L
        c.useOnPage("black-bear")
        assertFalse(c.settle(c.failures) {})
        assertEquals("black-bear", c.state.picked)
        assertTrue(c.state.previewOnly)
        assertNull(c.state.failed)
        assertTrue(server.asked.isEmpty())
    }

    @Test
    fun `malformed is of the permit only when the permit was sent alone`() {
        server.chooseFails = ServerException("malformed", 400, "req-2")
        val c = choice()
        c.press("black-bear")
        assertFalse(c.settle(c.failures) {})
        assertEquals(Failed.Code("malformed", "req-2"), c.state.failed)
        assertTrue(c.state.permitted(clock))
    }

    @Test
    fun `any other failure, its code and request ID, the card the server says it has, and the permit kept to pick again`() {
        server.chooseFails = ServerException("rate_limited", 429, "5d0b7e3a9c2f4e61")
        val c = choice()
        c.press("black-bear")
        assertFalse(c.settle(c.failures) {})
        assertEquals(Failed.Code("rate_limited", "5d0b7e3a9c2f4e61"), c.state.failed)
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertTrue(c.state.permitted(clock))
        assertTrue(c.settled)
        // Told already: going on from there sends nothing.
        assertTrue(c.settle(c.failures) {})
        server.chooseFails = null
        c.press("black-bear")
        assertTrue(c.send() is Chosen.Face)
        assertNull(c.state.failed)
        assertEquals("black-bear", c.state.face?.code)
    }

    @Test
    fun `no answer, but carried out, the card has the face with the version the server says, and nothing is told`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = card("black-bear", "bbbbbbbbbbbb")
        val told = mutableListOf<CardNow>()
        assertTrue(c.settle(c.failures) { told += it })
        assertEquals("bbbbbbbbbbbb", told.single().cardImageVersion)
        assertEquals("black-bear", c.state.face?.code)
        assertNull(c.state.failed)
    }

    @Test
    fun `no answer, nor which face the card has, the last one known, and it can be sent again`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        assertFalse(c.settle(c.failures) {})
        assertEquals("glass-white", c.state.face?.code)
        assertFalse("nothing is shared while the server has not said", c.settled)
        assertFalse(c.settle(c.failures) {})
        assertEquals(Failed.Code("network", null), c.state.failed)
        server.chooseFails = null
        c.press("glass-white")
        assertTrue(c.pending)
        assertTrue(c.send() is Chosen.Face)
        assertTrue(c.settled)
        assertEquals(listOf("black-bear", "glass-white"), chosen())
    }

    @Test
    fun `the server says later that it has another face, the card is that one, told and seen before going on`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        c.send()
        server.cardPage = card("black-bear", "bbbbbbbbbbbb")
        val told = mutableListOf<CardNow>()
        assertFalse(c.settle(c.failures) { told += it })
        assertEquals("bbbbbbbbbbbb", told.single().cardImageVersion)
        assertEquals("black-bear", c.state.face?.code)
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
        assertTrue(c.settle(c.failures) { told += it })
        assertEquals(1, told.size)
    }

    @Test
    fun `the server says later that it has the face shown, going on from there`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        c.send()
        server.cardPage = card("glass-white", "cccccccccccc")
        assertTrue(c.settle(c.failures) {})
        assertEquals("glass-white", c.state.face?.code)
    }

    @Test
    fun `one not chosen, but the one before it was after all, the phone is told of that one`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        c.send()
        c.press("blue-magpie")
        server.chooseFails = ServerException("rate_limited", 429, null)
        server.cardPage = card("black-bear", "bbbbbbbbbbbb")
        val told = mutableListOf<CardNow>()
        assertFalse(c.settle(c.failures) { told += it })
        assertEquals("black-bear", told.single().face?.code)
        assertEquals("bbbbbbbbbbbb", told.single().cardImageVersion)
        assertEquals("black-bear", c.state.face?.code)
        assertTrue(c.settled)
    }

    @Test
    fun `asked again with a face only previewed, the server still not saying, nothing goes on`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("network", 0, null)
        server.cardPage = null
        c.send()
        c.press("blue-magpie", onPage = true)
        assertFalse(c.settle(c.failures) {})
        server.cardPage = card("glass-white", "cccccccccccc")
        c.press("blue-magpie", onPage = true)
        assertTrue(c.settle(c.failures) {})
        assertEquals("the face for the card proof", "blue-magpie", c.state.picked)
    }

    @Test
    fun `the server has no such card any more, it is gone, and nothing waits for it`() {
        val none: List<() -> ByteArray> = listOf(
            { throw ServerException("proof_unknown", 404, null) },
            { """{"cards":[{"ordinal":7,"proofs_today":0,"face":null,"card_image_version":null}],"daily_limit":3}""".toByteArray() },
        )
        for (answer in none) {
            val c = choice()
            c.press("black-bear")
            server.chooseFails = ServerException("network", 0, null)
            server.onCardPage = answer
            assertFalse(c.settle(c.failures) {})
            assertTrue(c.gone)
            assertTrue(c.settle(c.failures) {})
        }
    }

    @Test
    fun `the face the phone learns after the card proof is the one to start from, not over one sent since`() {
        val c = choice()
        c.startsFrom(KeptFace("black-bear", "台灣黑熊", "島民證明提供"))
        c.press("glass-white")
        assertTrue("another than the card's now", c.pending)
        c.send()
        c.startsFrom(KeptFace("black-bear", "台灣黑熊", "島民證明提供"))
        assertEquals("glass-white", c.state.face?.code)

        val d = choice()
        d.press("black-bear")
        d.startsFrom(KeptFace("black-bear", "台灣黑熊", "島民證明提供"))
        assertFalse("the card's already", d.pending)
    }

    @Test
    fun `one not chosen, another picked since, the other is sent and nothing is told of the first`() {
        val c = choice()
        c.press("black-bear")
        server.chooseFails = ServerException("busy", 503, null)
        server.onChoose = {
            server.onChoose = { server.chooseFails = null }
            c.pick("blue-magpie")
        }
        assertTrue(c.settle(c.failures) {})
        assertEquals(listOf("black-bear", "blue-magpie"), chosen())
        assertNull(c.state.failed)
    }

    @Test
    fun `a failure before going on was pressed is not one of going on, one after it is`() {
        val c = choice()
        c.press("black-bear")
        val pressed = c.failures
        server.chooseFails = ServerException("busy", 503, null)
        c.send()
        assertFalse(c.settle(pressed) {})
        assertTrue(c.settle(c.failures) {})
    }

    @Test
    fun `a face picked clears the sentence of the last choosing`() {
        server.chooseFails = ServerException("network", 0, null)
        val c = choice()
        c.press("black-bear")
        c.send()
        c.press("blue-magpie")
        assertNull(c.state.failed)
    }

    @Test
    fun `the face named before a card proof not chosen, for whatever reason, is not changed, the card as it was`() {
        for (fails in listOf(ServerException("network", 0, null), ServerException("permit_expired", 400, null))) {
            server.chooseFails = fails
            val c = choice()
            assertTrue(c.chooseNow("black-bear") is Chosen.NotChanged)
            assertEquals(Failed.NotChanged, c.state.failed)
            assertNull(c.state.picked)
            assertEquals("glass-white", c.state.face?.code)
        }
        assertEquals(Failed.NotChanged, choice(permit = null).also { it.chooseNow("black-bear") }.state.failed)
    }

    @Test
    fun `a face named before a card proof is chosen right after it, without a preview`() {
        val c = choice()
        val chosen = c.chooseNow("black-bear")
        chosen as Chosen.Face
        assertNull(chosen.card.image)
        assertEquals(listOf("card-face"), server.asked.map { it.substringBefore(' ') })
    }

    @Test
    fun `the list of faces, or that it could not be had`() {
        val c = choice()
        c.list()
        assertEquals(listOf("black-bear"), c.state.list?.row?.map { it.code })
        server.listFails = true
        val d = choice()
        d.list()
        assertNull(d.state.list)
        assertTrue(d.state.listFailed)
    }

    @Test
    fun `the day's limit, from the card of the ordinal kept, before a card is read`() {
        server.cardPage = """{"cards":[{"ordinal":7,"proofs_today":0},{"ordinal":128,"proofs_today":3}],"daily_limit":3}"""
        val c = choice(permit = null)
        c.askLimit()
        assertEquals(3, c.state.limit)
        assertEquals("""card-page {"short_id":"7K2Q9FM4XD"}""", server.asked.single())

        server.cardPage = """{"cards":[{"ordinal":128,"proofs_today":2}],"daily_limit":3}"""
        val d = choice(permit = null)
        d.askLimit()
        assertNull(d.state.limit)
    }

    @Test
    fun `a limit that cannot be asked is no limit, the card proof goes on`() {
        server.cardPage = null
        val c = choice(permit = null)
        c.askLimit()
        assertNull(c.state.limit)
    }
}

/** `card-page` of the card, with the face [code]. */
private fun card(code: String, version: String) =
    """{"cards":[{"ordinal":128,"proofs_today":0,"face":{"code":"$code","name":"","credit":"","credit_url":null},"card_image_version":"$version"}],"daily_limit":3}"""

/** The server as docs/api/card-proof.md answers the four requests of choosing a face; it notes each request and its body. */
class FakeFaces : FaceServer {
    val asked = mutableListOf<String>()
    var row = listOf("black-bear")
    var previewFails = false
    var listFails = false
    var chooseFails: ServerException? = null
    var cardPage: String? = card("glass-white", "cccccccccccc")

    /** What happens while the request is on its way, once it was noted. */
    var onChoose: () -> Unit = {}
    var onPreview: () -> Unit = {}

    /** What `card-page` answers, in place of [cardPage]. */
    var onCardPage: (() -> ByteArray)? = null

    fun previewOf(code: String) = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte()) + code.toByteArray()

    override fun faces(): ByteArray {
        asked += "faces"
        if (listFails) throw ServerException("network", 0, null)
        val faces = row.joinToString(",") { """{"code":"$it","name":"${if (it == "black-bear") "台灣黑熊" else it}","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/$it.360.png"}""" }
        return """{"faces":[$faces],"categories":[],"row":[${row.joinToString(",") { "\"$it\"" }}]}""".toByteArray()
    }

    override fun facePreview(shortId: String, face: String): ByteArray {
        asked += """face-preview {"short_id":"$shortId","face":"$face"}"""
        onPreview()
        if (previewFails) throw ServerException("network", 0, null)
        return previewOf(face)
    }

    override fun cardFace(card: CardKey?, permit: String, face: String): ByteArray {
        asked += if (card == null) """card-face {"face_permit":"$permit","face":"$face"}"""
        else """card-face {"scope_string":"${card.scopeString}","scoped_id":"${card.scopedId}","face_permit":"$permit","face":"$face"}"""
        onChoose()
        chooseFails?.let { throw it }
        return """{"card_image_version":"aaaaaaaaaaaa"}""".toByteArray()
    }

    override fun cardPage(shortId: String): ByteArray {
        asked += """card-page {"short_id":"$shortId"}"""
        onCardPage?.let { return it() }
        return (cardPage ?: throw ServerException("network", 0, null)).toByteArray()
    }

    override fun cardImage(shortId: String, ordinal: Long): ByteArray = throw ServerException("network", 0, null)
}
