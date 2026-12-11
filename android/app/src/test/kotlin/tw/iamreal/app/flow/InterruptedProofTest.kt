package tw.iamreal.app.flow

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class InterruptedProofTest {
    @get:Rule
    val directory = TemporaryFolder()

    @Test
    fun aNewProcessConsumesOnlyTheStateAndTimeOnce() {
        val store = InterruptedProof(directory.root)
        store.start(1_800_000_000_000)
        val files = directory.root.listFiles()!!.toList()
        assertEquals(listOf("proof-in-progress"), files.map { it.name })
        assertEquals("proving\n1800000000000\n", files.single().readText())
        assertTrue(InterruptedProof(directory.root).consume())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun removingTheMarkerLeavesNothingForTheNextProcess() {
        val store = InterruptedProof(directory.root)
        store.start(1_800_000_000_000)
        store.clear()
        assertEquals(emptyList<String>(), directory.root.list()!!.toList())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun anIncompleteMarkerDoesNotShowTheNotice() {
        val file = File(directory.root, "proof-in-progress")
        file.writeText("proving\n1800")
        assertFalse(InterruptedProof(directory.root).consume())
        assertFalse(file.exists())
    }
}
