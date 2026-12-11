package tw.iamreal.app.flow

import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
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
    fun aSuccessfulCalculationWritesOnlyTheStateAndRemovesItOnReturn() {
        val attempt = InterruptedProof(directory.root).attempt()
        assertEquals(42, attempt.calculating {
            assertEquals(listOf("proof-in-progress"), directory.root.list()!!.toList())
            assertEquals("proving\n", marker.readText())
            42
        })
        assertFalse(marker.exists())
    }

    @Test
    fun aNewProcessConsumesTheMarkerOnce() {
        marker.writeText("proving\n")
        assertTrue(InterruptedProof(directory.root).consume())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun anIncompleteMarkerDoesNotShowTheNotice() {
        marker.writeText("prov")
        assertFalse(InterruptedProof(directory.root).consume())
        assertFalse(marker.exists())
    }

    @Test
    fun aMarkerWithExtraBytesDoesNotShowTheNotice() {
        marker.writeText("proving\n1800000000000\n")
        assertFalse(InterruptedProof(directory.root).consume())
        assertFalse(marker.exists())
    }

    @Test
    fun aFailedDeleteInvalidatesTheMarkerBeforeReturning() {
        var attempts = 0
        val store = InterruptedProof(directory.root, remove = { false }, invalidate = {
            attempts++
            if (attempts == 1) {
                false
            } else {
                it.setLength(0)
                it.fd.sync()
                true
            }
        })
        store.attempt().calculating { assertTrue(marker.length() > 0) }
        assertEquals(2, attempts)
        assertEquals(0L, marker.length())
        assertFalse(InterruptedProof(directory.root).consume())
    }

    @Test
    fun cancellationInvalidatesImmediatelyAndAnOldReturnLeavesTheNewMarkerAlone() {
        val store = InterruptedProof(directory.root, remove = { false })
        val old = store.attempt()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val worker = thread {
            old.calculating {
                entered.countDown()
                release.await(5, TimeUnit.SECONDS)
            }
        }
        try {
            assertTrue(entered.await(5, TimeUnit.SECONDS))
            old.cancel()
            assertEquals(0L, marker.length())
            store.attempt().calculating {
                release.countDown()
                worker.join(5_000)
                assertFalse(worker.isAlive)
                assertEquals("proving\n", marker.readText())
            }
        } finally {
            release.countDown()
            worker.join(5_000)
        }
        assertFalse(InterruptedProof(directory.root).consume())
    }
}
