package tw.iamreal.app.flow

import java.io.File
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class InterruptedProofTest {
    @get:Rule
    val directory = TemporaryFolder()
    private val marker get() = File(directory.root, "proof-in-progress")

    @Test
    fun theMarkerContainsOnlyTheFixedStateAndIsRemoved() {
        val store = InterruptedProof(directory.root)
        val owner = Any()
        store.start(owner)
        assertEquals(listOf("proof-in-progress"), directory.root.list()!!.toList())
        assertEquals("proving\n", marker.readText())
        store.finish(owner)
        assertFalse(marker.exists())
    }

    @Test
    fun aNewProcessConsumesTheMarkerOnce() {
        marker.writeText("proving\n")
        assertTrue(InterruptedProof(directory.root).consume())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun partialOrExtraBytesDoNotShowTheNotice() {
        for (invalid in listOf("prov", "proving\n1800000000000\n")) {
            marker.writeText(invalid)
            assertFalse(InterruptedProof(directory.root).consume())
            assertFalse(marker.exists())
        }
    }

    @Test
    fun aFailedDeleteFallsBackToTruncation() {
        val store = InterruptedProof(directory.root, remove = { false })
        val owner = Any()
        store.start(owner)
        store.finish(owner)
        assertEquals(0L, marker.length())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun failedCancellationDoesNotLetAnOldReturnTouchTheNewMarker() {
        val operations = mutableListOf<String>()
        val store = InterruptedProof(directory.root, remove = {
            operations += "delete"
            false
        }, truncate = {
            operations += "truncate"
            throw IOException("test storage error")
        })
        val old = Any()
        store.start(old)
        store.finish(old)
        assertEquals(listOf("delete", "truncate"), operations)
        assertEquals("proving\n", marker.readText())

        marker.writeText("stale")
        val next = Any()
        store.start(next)
        assertEquals("proving\n", marker.readText())
        store.finish(old)
        assertEquals(listOf("delete", "truncate"), operations)
        assertEquals("proving\n", marker.readText())
    }

    @Test
    fun aCancelledWorkerCannotWriteAndFailedWritesDoNotOwnTheMarker() {
        val store = InterruptedProof(directory.root, remove = { throw AssertionError("no marker to delete") })
        val old = Any()
        store.start(old) { false }
        store.finish(old)
        assertFalse(marker.exists())

        assertTrue(marker.mkdir())
        val next = Any()
        store.start(next)
        store.finish(next)
        assertTrue(marker.isDirectory)
    }
}
