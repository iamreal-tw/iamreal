package tw.iamreal.app.home

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.backend.Backend
import tw.iamreal.app.backend.ServerException
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * What the phone keeps of the island proof it last got (ADR-0016, "app 在手機上留下什麼"; #736, 定了的, 6 and 7): kept
 * when a card proof is done, replaced by what `card-page` says when the cardholder pulls down, deleted when the server
 * has no such card any more or the cardholder makes the phone forget it. The server is a fake that answers as
 * docs/api/card-proof.md says and notes what it was asked.
 */
class KeptProofsTest {
    private val storage = MemoryKept()
    private val server = FakePages()
    private val proofs = KeptProofs(storage, server)
    private val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10, 1, 2, 3)

    private fun keepAlice() = proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", "0123456789ab"))

    private fun card(account: String? = "alice", ordinal: Long = 128, date: String = "2026-12-01", version: String = "0123456789ab", face: String? = null) =
        """{"account":${account?.let { "\"$it\"" } ?: "null"},"ordinal":$ordinal,"last_card_proof":"$date",""" +
            """"face":${face ?: "null"},"card_image_version":"$version","proofs_today":0}"""

    private fun cards(vararg cards: String) = """{"cards":[${cards.joinToString(",")}],"daily_limit":3}"""

    @Test
    fun `forget retries both the image deletion and the preference write`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        storage.failDelete = true
        assertEquals(false, proofs.forget())
        assertArrayEquals(png, storage.image)
        assertEquals("alice", proofs.kept?.account)
        storage.failDelete = false
        storage.failSave = true
        assertEquals(false, proofs.forget())
        assertEquals("alice", storage.values["account"])
        storage.failSave = false
        assertEquals(true, proofs.forget())
        assertNull(storage.image)
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun `a failed replacement or withdrawal never starts the old cards refresh`() {
        keepAlice()
        storage.failDelete = true
        for (account in listOf("bob", null)) {
            assertFalse(proofs.keep(Got("7K2Q9FM4XE", account, 129, "2026-12-01", null)))
            assertEquals(ProofDisplay.UNAVAILABLE, proofs.display)
        }
        storage.failDelete = false
        assertTrue(proofs.keep(Got("7K2Q9FM4XE", "bob", 129, "2026-12-01", null)))
        assertEquals("bob", proofs.kept?.account)
    }

    @Test
    fun `pull reports a failed save and can be retried`() {
        keepAlice()
        server.page = cards(card(account = "bob"))
        storage.failSave = true
        assertEquals(Refreshed.FAILED, proofs.refresh())
        assertEquals("alice", storage.values["account"])
        storage.failSave = false
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertEquals("bob", storage.values["account"])
    }

    @Test
    fun `only the exact redacted receipt identifies the old name and no name or image survives restart`() {
        for (seq in listOf(17L, 18L)) {
            proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", "0123456789ab", recordSeq = 17))
            server.image = png
            proofs.fillImage()
            server.page = cards(card(account = null).dropLast(1) + ""","display_stop":"redacted","redacted_seq":$seq}""")
            assertEquals(Refreshed.KEPT, proofs.refresh())
            assertEquals(if (seq == 17L) "alice" else null, proofs.redactedName)
            assertFalse(storage.values.containsKey("account"))
            assertNull(storage.image)
            val reopened = KeptProofs(storage, server)
            assertEquals("7K2Q9FM4XD", reopened.kept?.shortId)
            assertEquals(ProofDisplay.REDACTED, reopened.display)
            assertNull(reopened.redactedName)
        }
    }

    @Test
    fun `redaction rejects a visible account and retries a failed image deletion`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        server.page = cards(card().dropLast(1) + ""","display_stop":"redacted"}""")
        assertEquals(Refreshed.FAILED, proofs.refresh())
        assertEquals("alice", storage.values["account"])
        server.page = cards(card(account = null).dropLast(1) + ""","display_stop":"redacted"}""")
        storage.failDelete = true
        assertEquals(Refreshed.FAILED, proofs.refresh())
        assertArrayEquals(png, storage.image)
        storage.failDelete = false
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertNull(storage.image)
        assertFalse(storage.values.containsKey("account"))
    }

    @Test
    fun `card state cleanup survives an offline restart and retries either failed write`() {
        for (failImage in listOf(true, false)) {
            keepAlice()
            server.image = png
            proofs.fillImage()
            storage.failDelete = failImage
            storage.failReceiptReplacement = !failImage
            assertEquals(false, proofs.hideAfterCardState("7K2Q9FM4XD", 4))
            storage.discardProcessCache()
            val offline = KeptProofs(storage, server)
            assertTrue(offline.kept?.account.isNullOrEmpty())
            assertNull(offline.image)
            storage.failDelete = false
            storage.failReceiptReplacement = false
            val retry = if (failImage) offline else proofs
            assertEquals(true, retry.hideAfterCardState("7K2Q9FM4XD", 4))
            assertNull(storage.image)
            assertEquals(true, KeptProofs(storage, server).kept?.redacted)
        }
    }

    // #1301: a later card state of the card already hidden updates what is left, and nothing else of the receipt.
    @Test
    fun `a later card state updates the switches left of a receipt already hidden`() {
        proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", "0123456789ab", recordSeq = 17))
        server.image = png
        proofs.fillImage()
        server.page = cards(card(account = null).dropLast(1) + ""","display_stop":"redacted","redacted_seq":17,"switches_left":2}""")
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertEquals(2, KeptProofs(storage, server).kept?.switchesLeft)
        assertTrue(proofs.hideAfterCardState("7K2Q9FM4XD", 0))
        assertEquals("alice", proofs.redactedName)
        storage.discardProcessCache()
        val reopened = KeptProofs(storage, server).kept
        assertEquals(0, reopened?.switchesLeft)
        assertEquals(true, reopened?.redacted)
        assertEquals("", reopened?.account)
        assertEquals(17L, reopened?.recordSeq)
        assertNull(storage.image)
        assertFalse(storage.values.containsKey("account"))
        // Not written: the receipt stays hidden as it was, and the card proof goes on.
        storage.failSave = true
        assertTrue(proofs.hideAfterCardState("7K2Q9FM4XD", 1))
        storage.discardProcessCache()
        assertEquals(0, KeptProofs(storage, server).kept?.switchesLeft)
        assertEquals(true, KeptProofs(storage, server).kept?.redacted)
    }

    // #1305: the replacement, its fallback removal and the image deletion all fail, from each entry point.
    @Test
    fun `a redaction the storage could not write is not shown after an offline restart and is finished later`() {
        for (entry in listOf("pull", "face page", "card state")) {
            val storage = MemoryKept()
            val proofs = KeptProofs(storage, server)
            proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", "0123456789ab"))
            server.image = png
            proofs.fillImage()
            server.page = cards(card(account = null).dropLast(1) + ""","display_stop":"redacted","switches_left":4}""")
            storage.failReceiptReplacement = true
            storage.failSave = true
            storage.failDelete = true
            when (entry) {
                "pull" -> assertEquals(Refreshed.FAILED, proofs.refresh())
                "face page" -> assertTrue(runCatching { proofs.facePage("7K2Q9FM4XD", 128) }.isFailure)
                else -> assertFalse(proofs.hideAfterCardState("7K2Q9FM4XD", 4))
            }
            assertEquals(entry, "alice", storage.values["account"])
            storage.discardProcessCache()
            val offline = KeptProofs(storage, server)
            assertEquals(entry, "", offline.kept?.account)
            assertEquals(entry, ProofDisplay.REDACTED, offline.display)
            assertNull(entry, offline.image)
            assertFalse(entry, offline.hideAfterCardState("7K2Q9FM4XD", 4))
            storage.failReceiptReplacement = false
            storage.failSave = false
            storage.failDelete = false
            assertTrue(entry, offline.hideAfterCardState("7K2Q9FM4XD", 4))
            assertFalse(entry, storage.values.containsKey("account"))
            assertNull(entry, storage.image)
            assertEquals(entry, true, KeptProofs(storage, server).kept?.redacted)
            assertNull(entry, storage.pendingHide)
            // Finished: a later island proof of the card is shown again after a restart.
            assertTrue(offline.keep(Got("7K2Q9FM4XD", "bob", 128, "2026-12-02", "0123456789ab")))
            assertEquals(entry, "bob", KeptProofs(storage, server).kept?.account)
        }
    }

    @Test
    fun `a pending hiding hides only its own card, and forgetting fails while it stays`() {
        keepAlice()
        storage.pendingHide = PendingHide("AB3CD4EF5G", ProofDisplay.REDACTED)
        assertEquals("alice", KeptProofs(storage, server).kept?.account)
        storage.pendingHide = PendingHide("7K2Q9FM4XD", ProofDisplay.ACCOUNT_OWNER)
        assertEquals(ProofDisplay.ACCOUNT_OWNER, KeptProofs(storage, server).kept?.hiddenBy)
        storage.failPendingHideDelete = true
        assertFalse(proofs.forget())
        storage.failPendingHideDelete = false
        assertTrue(proofs.forget())
        assertNull(storage.pendingHide)
        assertNull(KeptProofs(storage, server).kept)
    }

    @Test
    fun `the face page retries a failed replacement of the saved account`() {
        keepAlice()
        server.page = cards(card(account = null).dropLast(1) + ""","display_stop":"redacted"}""")
        storage.failSave = true
        assertTrue(runCatching { proofs.facePage("7K2Q9FM4XD", 128) }.isFailure)
        assertEquals("alice", storage.values["account"])
        assertEquals(true, proofs.kept?.redacted)
        storage.failSave = false
        proofs.facePage("7K2Q9FM4XD", 128)
        assertFalse(storage.values.containsKey("account"))
        assertEquals(true, KeptProofs(storage, server).kept?.redacted)
    }

    @Test
    fun `a card proof done keeps the island proof's public content`() {
        keepAlice()
        assertEquals(KeptProof("7K2Q9FM4XD", "alice", 128, LocalDate.parse("2026-11-06"), null, "0123456789ab"), proofs.kept)
        assertEquals(KeptProofs(storage, server).kept, proofs.kept)
        assertTrue("nothing is asked of the server", server.asked.isEmpty())
    }

    @Test
    fun `a card proof that leaves no account on Threads deletes everything kept`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        proofs.keep(Got("7K2Q9FM4XD", null, 128, "2026-11-07", null))
        assertNull(proofs.kept)
        assertTrue(storage.values.isEmpty())
        assertNull(storage.image)
    }

    // The permit to choose a face (ADR-0016, "app 在手機上留下什麼"; #900, #902) ----------------------------------------

    private val permit = KeptPermit("2.138.1795327200.1803139200.6a6a", 1_803_139_200)
    private val before = 1_803_139_200_000L - 1

    private fun keepAliceWithPermit(p: KeptPermit? = permit) = proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", "0123456789ab", p))

    @Test
    fun `the permit of the card proof is kept with the island proof, and is there when the app starts again`() {
        keepAliceWithPermit()
        assertEquals(permit.text, proofs.permit(before)?.text)
        val again = KeptProofs(storage, server).permit(before)
        assertEquals(permit.text, again?.text)
        assertEquals(permit.expires, again?.expires)
        assertEquals("only the permit and its moment more than the island proof", setOf("face_permit", "face_permit_expires"), storage.values.keys - setOf("short_id", "account", "ordinal", "last_card_proof", "card_image_version"))
    }

    @Test
    fun `what the server says of the card, and a face chosen, leave the permit as it is`() {
        keepAliceWithPermit()
        server.page = cards(card(date = "2026-12-01"))
        assertEquals(Refreshed.KEPT, proofs.refresh())
        proofs.chose("7K2Q9FM4XD", 128, KeptFace("black-bear", "台灣黑熊", "島民證明"), "fedcba987654", png)
        assertEquals(permit.text, KeptProofs(storage, server).permit(before)?.text)
    }

    @Test
    fun `the next card proof replaces the permit, another card's too, and one that gives none leaves none`() {
        keepAliceWithPermit()
        val next = KeptPermit("2.139.1795330000.1803141000.7b7b", 1_803_141_000)
        proofs.keep(Got("AB3CD4EF5G", "bob", 7, "2026-11-07", "fedcba987654", next))
        assertEquals(next.text, proofs.permit(before)?.text)
        // The same card again, the answer with no permit it could keep: the record ended the one before.
        proofs.keep(Got("AB3CD4EF5G", "bob", 7, "2026-11-08", "fedcba987654"))
        assertNull(proofs.permit(before))
        assertFalse(storage.values.keys.any { it.startsWith("face_permit") })
        // Everything withdrawn: nothing kept, no permit.
        keepAliceWithPermit()
        proofs.keep(Got("7K2Q9FM4XD", null, 128, "2026-11-09", null, permit))
        assertNull(proofs.permit(before))
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun `forgetting the island proof, or the server having no such card, leaves no permit`() {
        keepAliceWithPermit()
        proofs.forget()
        assertNull(proofs.permit(before))
        assertTrue(storage.values.isEmpty())
        keepAliceWithPermit()
        server.fail = ServerException("proof_unknown", 404, null)
        assertEquals(Refreshed.GONE, proofs.refresh())
        assertNull(proofs.permit(before))
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun `a permit whose moment has come is deleted when it is asked for, the island proof stays`() {
        keepAliceWithPermit()
        assertNull(proofs.permit(before + 1))
        assertFalse(storage.values.keys.any { it.startsWith("face_permit") })
        assertEquals("7K2Q9FM4XD", proofs.kept?.shortId)
        assertNull("not back a moment earlier", proofs.permit(before))
    }

    @Test
    fun `a permit the server takes no more is deleted, but not the one a later card proof gave`() {
        keepAliceWithPermit()
        val next = KeptPermit("2.139.1795330000.1803141000.7b7b", 1_803_141_000)
        keepAliceWithPermit(next)
        proofs.dropPermit(permit)
        assertEquals(next.text, proofs.permit(before)?.text)
        proofs.dropPermit(next)
        assertNull(proofs.permit(before))
        assertEquals("7K2Q9FM4XD", proofs.kept?.shortId)
    }

    @Test
    fun `a permit without its moment in the storage is no permit, and nothing written of the permit names its text`() {
        keepAliceWithPermit()
        storage.values.remove("face_permit_expires")
        assertNull(KeptProofs(storage, server).permit(before))
        assertFalse(permit.toString().contains(permit.text))
        assertFalse(Got("7K2Q9FM4XD", "alice", 128, "2026-11-06", null, permit).toString().contains(permit.text))
    }

    @Test
    fun `another card's island proof replaces the one kept, its image too`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        proofs.keep(Got("AB3CD4EF5G", "bob", 7, "2026-11-07", "fedcba987654"))
        assertEquals("AB3CD4EF5G", proofs.kept?.shortId)
        assertNull(proofs.image)
    }

    @Test
    fun `the card's image is asked by the short ID and the ordinal in the body, once for each version`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        assertArrayEquals(png, proofs.image)
        assertEquals(listOf("card-image 7K2Q9FM4XD 128"), server.asked)
        proofs.fillImage()
        assertEquals("the same version is not asked again", 1, server.asked.size)
        proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-07", "222222222222"))
        assertArrayEquals("the old image stays until the new one comes", png, proofs.image)
        proofs.fillImage()
        assertEquals(2, server.asked.size)
    }

    @Test
    fun `after a card proof, what the server says of the card now, and its image at the same time`() {
        keepAlice()
        server.page = cards(card(date = "2026-11-06", face = """{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null}"""))
        server.image = png
        // card-page is not answered before the image was asked for (#880).
        server.duringPage = { server.waitFor("card-image 7K2Q9FM4XD 128") }
        var came = 0
        assertEquals(Refreshed.KEPT, proofs.afterCardProof { came++ })
        assertEquals(1, came)
        assertEquals(setOf("card-page 7K2Q9FM4XD", "card-image 7K2Q9FM4XD 128"), server.asked.toSet())
        assertEquals("each once", 2, server.asked.size)
        assertEquals(KeptFace("black-bear", "台灣黑熊", "以 AI 繪製"), proofs.kept?.face)
        assertArrayEquals(png, proofs.image)
    }

    @Test
    fun `after a card proof, without an answer of card-page, the image of the version kept`() {
        keepAlice()
        server.page = "{}"
        server.image = png
        assertEquals(Refreshed.FAILED, proofs.afterCardProof())
        assertEquals(setOf("card-page 7K2Q9FM4XD", "card-image 7K2Q9FM4XD 128"), server.asked.toSet())
        assertEquals("each once", 2, server.asked.size)
        assertArrayEquals(png, proofs.image)
    }

    @Test
    fun `after a card proof, the server saying another version by then, the image of that one`() {
        keepAlice()
        server.page = cards(card(version = "333333333333"))
        server.image = png
        server.duringPage = { server.waitFor("card-image 7K2Q9FM4XD 128") }
        assertEquals(Refreshed.KEPT, proofs.afterCardProof())
        assertEquals("333333333333", proofs.kept?.cardImageVersion)
        assertEquals("the image of each", 2, server.asked.count { it.startsWith("card-image") })
        proofs.fillImage()
        assertEquals("the one kept is the second", 2, server.asked.count { it.startsWith("card-image") })
    }

    @Test
    fun `after a card proof, an image that did not come is not asked for again at once`() {
        keepAlice()
        server.page = cards(card())
        server.image = "<html>".toByteArray()
        assertEquals(Refreshed.KEPT, proofs.afterCardProof())
        assertEquals(1, server.asked.count { it.startsWith("card-image") })
    }

    @Test
    fun `the image is the card's as it is now only for the version kept`() {
        keepAlice()
        assertNull(proofs.imageNow)
        server.image = png
        proofs.fillImage()
        assertArrayEquals(png, proofs.imageNow)
        proofs.keep(Got("7K2Q9FM4XD", "alice", 128, "2026-11-07", "222222222222"))
        assertArrayEquals("the one of before stays kept", png, proofs.image)
        assertNull("but it is not the one put down on the home screen", proofs.imageNow)
        proofs.fillImage()
        assertArrayEquals(png, proofs.imageNow)
        proofs.chose("7K2Q9FM4XD", 128, KeptFace("black-bear", "台灣黑熊", "島民證明"), "333333333333", null)
        assertNull("nor the one with the face before", proofs.imageNow)
    }

    @Test
    fun `an answer that is not a PNG is not kept`() {
        keepAlice()
        server.image = "<html>".toByteArray()
        proofs.fillImage()
        assertNull(proofs.image)
    }

    private fun hiddenCard(reason: String, ordinal: Long = 128) =
        """{"account":null,"ordinal":$ordinal,"last_card_proof":"2026-12-01","face":null,"card_image_version":null,"proofs_today":0,"display_stop":"$reason"}"""

    private fun stopped(reason: String) = cards(hiddenCard(reason))

    @Test
    fun `only the selected card of two with the same short ID shows the account`() {
        keepAlice()
        server.image = png
        server.page = cards(card(ordinal = 7), hiddenCard("account_owner"))
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertEquals(ProofDisplay.ACCOUNT_OWNER, proofs.display)
        assertEquals("", proofs.kept?.account)
        assertNull(proofs.imageNow)
        server.page = cards(hiddenCard("account_owner", 7), card())
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertNull(proofs.display)
        assertEquals("alice", proofs.kept?.account)
        assertArrayEquals(png, proofs.imageNow)
    }

    @Test
    fun `the stop reaches the home screen before a late image and the image is discarded`() {
        keepAlice()
        server.image = png
        server.page = stopped("account_owner")
        val release = CountDownLatch(1)
        val finished = CountDownLatch(1)
        server.duringPage = { server.waitFor("card-image 7K2Q9FM4XD 128") }
        server.duringImage = { release.await(5, TimeUnit.SECONDS) }
        try {
            assertEquals(Refreshed.KEPT, proofs.afterCardProof { finished.countDown() })
            assertEquals(ProofDisplay.ACCOUNT_OWNER, proofs.display)
            assertEquals(1L, finished.count)
        } finally {
            release.countDown()
        }
        assertTrue(finished.await(5, TimeUnit.SECONDS))
        assertNull(storage.image)
        assertNull(proofs.imageNow)
    }

    @Test
    fun `a stopped card loses its name and image across restarts until it is visible again`() {
        for ((reason, status) in listOf("account_owner" to ProofDisplay.ACCOUNT_OWNER, "redacted" to ProofDisplay.REDACTED)) {
            keepAlice()
            server.image = png
            proofs.fillImage()
            server.page = stopped(reason)
            assertEquals(Refreshed.KEPT, proofs.refresh())
            assertEquals(status, proofs.display)
            assertNull(storage.values["account"])
            assertNull(storage.image)
            val reopened = KeptProofs(storage, server)
            assertEquals(status, reopened.display)
            assertEquals(128L, reopened.kept?.ordinal)
            assertEquals("", reopened.kept?.account)
            assertNull(reopened.image)
            for (unreadable in listOf("{}", stopped("unknown"), cards(card(account = null)))) {
                server.page = unreadable
                assertEquals(Refreshed.FAILED, reopened.refresh())
                assertEquals(status, reopened.display)
                assertEquals("", reopened.kept?.account)
                assertNull(reopened.image)
            }
            server.page = cards(card())
            assertEquals(Refreshed.KEPT, reopened.refresh())
            assertNull(reopened.display)
            assertEquals("alice", reopened.kept?.account)
            assertArrayEquals(png, reopened.imageNow)
        }
    }

    @Test
    fun `a display stop from the face page overrides both earlier and later face choices`() {
        keepAlice()
        val face = KeptFace("black-bear", "台灣黑熊", "島民證明")
        server.page = stopped("account_owner")
        server.duringPage = { proofs.chose("7K2Q9FM4XD", 128, face, "fedcba987654", png) }
        proofs.facePage("7K2Q9FM4XD", 128)
        proofs.chose("7K2Q9FM4XD", 128, face, "fedcba987654", png)
        assertEquals(ProofDisplay.ACCOUNT_OWNER, proofs.display)
        assertNull(proofs.kept?.face)
        assertNull(proofs.kept?.cardImageVersion)
        assertNull(storage.image)
    }

    @Test
    fun `pulling down replaces what is kept with the server's card of the same ordinal`() {
        keepAlice()
        server.page = cards(
            card(account = "bob", ordinal = 9, version = "999999999999"),
            card(account = "alice.tw", ordinal = 128, date = "2026-12-01", version = "333333333333", face = """{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null}"""),
        )
        server.image = png
        assertEquals(Refreshed.KEPT, proofs.refresh())
        assertEquals(KeptProof("7K2Q9FM4XD", "alice.tw", 128, LocalDate.parse("2026-12-01"), KeptFace("black-bear", "台灣黑熊", "以 AI 繪製"), "333333333333"), proofs.kept)
        assertEquals(listOf("card-page 7K2Q9FM4XD", "card-image 7K2Q9FM4XD 128"), server.asked)
        assertArrayEquals(png, proofs.image)
    }

    @Test
    fun `pulling down with nothing changed asks for no image`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        server.asked.clear()
        server.page = cards(card())
        proofs.refresh()
        assertEquals(listOf("card-page 7K2Q9FM4XD"), server.asked)
    }

    @Test
    fun `no card of the same ordinal, it is no longer there, and everything kept is deleted`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        server.page = cards(card(ordinal = 9))
        assertEquals(Refreshed.GONE, proofs.refresh())
        assertNull(proofs.kept)
        assertTrue(storage.values.isEmpty())
        assertNull(storage.image)
    }

    @Test
    fun `only a missing proof confirms withdrawal, a missing name alone does not`() {
        keepAlice()
        server.fail = ServerException("proof_unknown", 404, null)
        assertEquals(Refreshed.GONE, proofs.refresh())
        assertNull(proofs.kept)
        keepAlice()
        server.fail = null
        server.page = cards(card(account = null))
        assertEquals(Refreshed.FAILED, proofs.refresh())
        assertEquals(ProofDisplay.UNAVAILABLE, proofs.display)
        assertEquals("alice", proofs.kept?.account)
    }

    @Test
    fun `without an ordinal kept, several cards for the short ID cannot be told apart, and what is kept stays`() {
        proofs.keep(Got("7K2Q9FM4XD", "alice", null, "2026-11-06", null))
        server.page = cards(card(ordinal = 9), card(ordinal = 128))
        assertEquals(Refreshed.FAILED, proofs.refresh())
        assertEquals("alice", proofs.kept?.account)
        server.page = cards()
        assertEquals(Refreshed.GONE, proofs.refresh())
    }

    @Test
    fun `an image that could not be written is not taken for the version kept`() {
        keepAlice()
        server.image = png
        storage.failImage = true
        proofs.fillImage()
        assertNull(proofs.image)
        storage.failImage = false
        proofs.fillImage()
        assertEquals("asked again", 2, server.asked.size)
        assertArrayEquals(png, proofs.image)
    }

    @Test
    fun `no answer, too many, or an answer that cannot be read, what is kept stays`() {
        keepAlice()
        val before = proofs.kept
        for (fail in listOf(ServerException(Backend.NETWORK, 0, null), ServerException("rate_limited", 429, null), ServerException("busy", 503, null))) {
            server.fail = fail
            assertEquals(Refreshed.FAILED, proofs.refresh())
            assertEquals(before, proofs.kept)
        }
        server.fail = null
        for (page in listOf("{}", "not json", cards(card(date = "2026-13-40")), cards(card(account = "a b")), """{"account":"alice","ordinal":128}""")) {
            server.page = page
            assertEquals(page, Refreshed.FAILED, proofs.refresh())
            assertEquals(before, proofs.kept)
        }
    }

    @Test
    fun `forgetting leaves nothing of the island proof on the phone`() {
        keepAlice()
        server.image = png
        proofs.fillImage()
        proofs.forget()
        assertNull(proofs.kept)
        assertNull(proofs.image)
        assertTrue(storage.values.isEmpty())
        assertNull(storage.image)
        assertNull(KeptProofs(storage, server).kept)
    }

    @Test
    fun `an answer that comes after the phone forgot does not bring it back`() {
        keepAlice()
        server.page = cards(card())
        server.image = png
        server.during = { proofs.forget() }
        proofs.refresh()
        assertNull(proofs.kept)
        assertTrue(storage.values.isEmpty())
        assertNull(storage.image)
    }

    @Test
    fun `nothing kept, nothing asked`() {
        assertEquals(Refreshed.GONE, proofs.refresh())
        proofs.fillImage()
        assertTrue(server.asked.isEmpty())
    }

    @Test
    fun `a face chosen for the card kept, its face, the version and the image are the chosen one's, asked of no one`() {
        keepAlice()
        val bear = KeptFace("black-bear", "台灣黑熊", "島民證明")
        proofs.chose("7K2Q9FM4XD", 128, bear, "bbbbbbbbbbbb", png)
        assertEquals(bear, proofs.kept?.face)
        assertEquals("bbbbbbbbbbbb", proofs.kept?.cardImageVersion)
        assertArrayEquals(png, proofs.image)
        assertEquals(KeptProofs(storage, server).kept, proofs.kept)
        assertArrayEquals(png, storage.image)
        assertTrue(server.asked.isEmpty())
    }

    @Test
    fun `a face chosen without its preview, the image of the new version is asked for`() {
        keepAlice()
        server.image = png
        proofs.chose("7K2Q9FM4XD", 128, KeptFace("black-bear", "台灣黑熊", "島民證明"), "bbbbbbbbbbbb", null)
        assertTrue("the version is there before anything is asked", server.asked.isEmpty())
        assertEquals("bbbbbbbbbbbb", proofs.kept?.cardImageVersion)
        proofs.fillImage()
        assertEquals(listOf("card-image 7K2Q9FM4XD 128"), server.asked)
        assertArrayEquals(png, proofs.image)
    }

    @Test
    fun `a face chosen for another card changes nothing kept`() {
        keepAlice()
        val before = proofs.kept
        proofs.chose("7K2Q9FM4XD", 7, KeptFace("black-bear", "台灣黑熊", "島民證明"), "bbbbbbbbbbbb", png)
        proofs.chose("AAAAAAAAAA", 128, KeptFace("black-bear", "台灣黑熊", "島民證明"), "bbbbbbbbbbbb", png)
        assertEquals(before, proofs.kept)
        assertNull(storage.image)
    }
}

/** What the phone's storage would hold, in memory. */
internal class MemoryKept : KeptStorage {
    val values = linkedMapOf<String, String>()
    var image: ByteArray? = null

    // SharedPreferences updates its in-process view before its disk commit.
    private var cached: Map<String, String>? = null
    fun discardProcessCache() { cached = null }
    override fun read(): Map<String, String> = cached ?: values.toMap()

    var failSave = false
    var failReceiptReplacement = false
    override fun write(values: Map<String, String>) {
        if (failReceiptReplacement && values.isNotEmpty()) {
            cached = values.toMap()
            throw java.io.IOException("no room")
        }
        if (failSave) throw java.io.IOException("no room")
        cached = null
        this.values.clear()
        this.values.putAll(values)
    }

    override fun readImage(): ByteArray? = image

    /** The phone's storage refuses to write the image. */
    var failDelete = false
    var failImage = false

    override fun writeImage(bytes: ByteArray?) {
        if (failDelete && bytes == null || failImage && bytes != null) throw java.io.IOException("no room")
        image = bytes
    }

    var pendingHide: PendingHide? = null
    var failPendingHideDelete = false
    override fun readPendingHide(): PendingHide? = pendingHide
    override fun writePendingHide(hide: PendingHide?) {
        if (hide == null && failPendingHideDelete) throw java.io.IOException("no room")
        pendingHide = hide
    }
}

/** A server that answers `card-page` and `card-image` with what it is given, and notes what it was asked. */
internal class FakePages : CardPages {
    val asked: MutableList<String> = java.util.Collections.synchronizedList(mutableListOf())
    var page: String = "{}"
    var image: ByteArray = ByteArray(0)
    var fail: ServerException? = null

    /** Done while the server answers: as if the cardholder did it meanwhile. */
    var during: () -> Unit = {}

    /** Done while `card-page` is on its way. */
    var duringPage: () -> Unit = {}
    var duringImage: () -> Unit = {}

    fun waitFor(request: String) {
        for (i in 0 until 500) if (request in asked) return else Thread.sleep(10)
        throw AssertionError("$request was not asked")
    }

    override fun cardPage(shortId: String): ByteArray {
        asked += "card-page $shortId"
        duringPage()
        fail?.let { throw it }
        during()
        return page.toByteArray()
    }

    override fun cardImage(shortId: String, ordinal: Long): ByteArray {
        asked += "card-image $shortId $ordinal"
        duringImage()
        fail?.let { throw it }
        during()
        return image
    }
}
