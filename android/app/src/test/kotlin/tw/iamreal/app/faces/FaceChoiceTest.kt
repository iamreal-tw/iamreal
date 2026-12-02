package tw.iamreal.app.faces

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.home.KeptFace

/**
 * Choosing a face (#736, 定了的, 19 to 23; docs/api/card-proof.md): a face picked is only previewed, the face is chosen
 * when the cardholder presses on, once, and only with a permit that is still good; nothing picked, nothing sent. The
 * server is a fake that answers as the API says and notes what it was asked.
 */
class FaceChoiceTest {
    private val server = FakeFaces()
    private var clock = 1_000_000L
    private val card = CardKey("iamreal.tw/threads/v1", "0123abcd")
    private val own = byteArrayOf(1)
    private val glass = KeptFace("glass-white", "海棠花玻璃・白", "島民證明提供")

    private fun choice(permit: Permit? = Permit("1795321800.6a6a", card, clock + 30 * 60_000L)) =
        FaceChoice(server, { clock }, "7K2Q9FM4XD", 128, glass, own, permit)

    @Test
    fun `picking a face previews the card with it, and chooses nothing`() {
        val c = choice()
        c.pick("black-bear")
        assertEquals(listOf("""face-preview {"short_id":"7K2Q9FM4XD","face":"black-bear"}"""), server.asked)
        assertEquals("black-bear", c.state.picked)
        assertArrayEquals(server.previewOf("black-bear"), c.state.shown)
    }

    @Test
    fun `pressing on with nothing picked sends nothing, and the card is as it was`() {
        val c = choice()
        assertEquals(Chosen.NothingPicked, c.choose())
        assertTrue(server.asked.isEmpty())
        assertArrayEquals(own, c.state.shown)
    }

    @Test
    fun `pressing on with a face picked chooses it once, with the permit and the card`() {
        val c = choice()
        c.pick("blue-magpie")
        c.pick("black-bear")
        val chosen = c.choose()
        assertEquals(
            """card-face {"scope_string":"iamreal.tw/threads/v1","scoped_id":"0123abcd","face_permit":"1795321800.6a6a","face":"black-bear"}""",
            server.asked.last(),
        )
        assertEquals(1, server.asked.count { it.startsWith("card-face") })
        chosen as Chosen.Face
        assertEquals("aaaaaaaaaaaa", chosen.cardImageVersion)
        assertEquals("black-bear", chosen.code)
        assertArrayEquals(server.previewOf("black-bear"), chosen.image)
        // The card is the new face now, and nothing is picked: pressing on again sends nothing.
        assertEquals("black-bear", c.state.face?.code)
        assertNull(c.state.picked)
        assertEquals(Chosen.NothingPicked, c.choose())
        assertEquals(1, server.asked.count { it.startsWith("card-face") })
    }

    @Test
    fun `the face can be changed again while the permit is good`() {
        val c = choice()
        c.pick("black-bear")
        c.choose()
        c.pick("glass-white")
        assertTrue(c.choose() is Chosen.Face)
        assertEquals(2, server.asked.count { it.startsWith("card-face") })
    }

    @Test
    fun `picking the card's own face again is back to the card, with nothing asked`() {
        val c = choice()
        c.pick("black-bear")
        c.pick("glass-white")
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertEquals(1, server.asked.size)
        assertEquals(Chosen.NothingPicked, c.choose())
    }

    @Test
    fun `a preview that does not come, the face picked all the same, and no card in its place`() {
        server.previewFails = true
        val c = choice()
        c.pick("black-bear")
        assertEquals("black-bear", c.state.picked)
        assertNull("the card's place is empty, not the card as it was", c.state.shown)
        assertTrue("and 下一步 chooses it", c.choose() is Chosen.Face)
    }

    @Test
    fun `without a permit, or once its 30 minutes are over, nothing is sent and the card proof is asked for`() {
        val none = choice(permit = null)
        none.pick("black-bear")
        assertEquals(Chosen.NotChanged, none.choose())
        assertEquals(Failed.Expired, none.state.failed)
        assertFalse(none.state.permitted(clock))

        val c = choice()
        assertTrue(c.state.permitted(clock))
        clock += 30 * 60_000L
        assertFalse(c.state.permitted(clock))
        c.pick("black-bear")
        assertEquals(Chosen.NotChanged, c.choose())
        assertEquals("the card as it was", null, c.state.picked)
        assertTrue(server.asked.none { it.startsWith("card-face") })
    }

    @Test
    fun `a permit the server no longer takes, the sentence of a permit expired, the card as it was, and the permit gone`() {
        for (code in listOf("permit_expired", "permit_unknown")) {
            server.chooseFails = ServerException(code, 400, "req-1")
            val c = choice()
            c.pick("black-bear")
            assertEquals(Chosen.NotChanged, c.choose())
            assertEquals(Failed.Expired, c.state.failed)
            assertNull(c.state.picked)
            assertEquals("glass-white", c.state.face?.code)
            assertArrayEquals(own, c.state.shown)
            assertFalse(c.state.permitted(clock))
        }
    }

    @Test
    fun `any other failure, its code and request ID, the card as it was, and the permit kept to pick and press again`() {
        server.chooseFails = ServerException("rate_limited", 429, "5d0b7e3a9c2f4e61")
        val c = choice()
        c.pick("black-bear")
        assertEquals(Chosen.NotChanged, c.choose())
        assertEquals(Failed.Code("rate_limited", "5d0b7e3a9c2f4e61"), c.state.failed)
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertTrue(c.state.permitted(clock))
        server.chooseFails = null
        c.pick("black-bear")
        assertTrue(c.choose() is Chosen.Face)
        assertNull(c.state.failed)
        assertEquals("black-bear", c.state.face?.code)
    }

    @Test
    fun `letting go of the face picked, the card as it is, nothing asked and nothing chosen`() {
        val c = choice()
        c.pick("black-bear")
        val before = server.asked.size
        c.letGo()
        assertNull(c.state.picked)
        assertArrayEquals(own, c.state.shown)
        assertEquals(before, server.asked.size)
        assertEquals(Chosen.NothingPicked, c.choose())
    }

    @Test
    fun `a face picked clears the sentence of the last choosing`() {
        server.chooseFails = ServerException("network", 0, null)
        val c = choice()
        c.pick("black-bear")
        c.choose()
        c.pick("blue-magpie")
        assertNull(c.state.failed)
    }

    @Test
    fun `the face named before a card proof not chosen, for whatever reason, is not changed, the card as it was`() {
        for (fails in listOf(ServerException("network", 0, null), ServerException("permit_expired", 400, null))) {
            server.chooseFails = fails
            val c = choice()
            assertEquals(Chosen.NotChanged, c.chooseNow("black-bear"))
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
        assertNull(chosen.image)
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

/** The server as docs/api/card-proof.md answers the four requests of choosing a face; it notes each request and its body. */
class FakeFaces : FaceServer {
    val asked = mutableListOf<String>()
    var previewFails = false
    var listFails = false
    var chooseFails: ServerException? = null
    var cardPage: String? = """{"cards":[{"ordinal":128,"proofs_today":0}],"daily_limit":3}"""

    fun previewOf(code: String) = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte()) + code.toByteArray()

    override fun faces(): ByteArray {
        asked += "faces"
        if (listFails) throw ServerException("network", 0, null)
        return """{"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/b.360.png"}],"categories":[],"row":["black-bear"]}""".toByteArray()
    }

    override fun facePreview(shortId: String, face: String): ByteArray {
        asked += """face-preview {"short_id":"$shortId","face":"$face"}"""
        if (previewFails) throw ServerException("network", 0, null)
        return previewOf(face)
    }

    override fun cardFace(card: CardKey, permit: String, face: String): ByteArray {
        asked += """card-face {"scope_string":"${card.scopeString}","scoped_id":"${card.scopedId}","face_permit":"$permit","face":"$face"}"""
        chooseFails?.let { throw it }
        return """{"card_image_version":"aaaaaaaaaaaa"}""".toByteArray()
    }

    override fun cardPage(shortId: String): ByteArray {
        asked += """card-page {"short_id":"$shortId"}"""
        return (cardPage ?: throw ServerException("network", 0, null)).toByteArray()
    }

    override fun cardImage(shortId: String, ordinal: Long): ByteArray = throw ServerException("network", 0, null)
}
