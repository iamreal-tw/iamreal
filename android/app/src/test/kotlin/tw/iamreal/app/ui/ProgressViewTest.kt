package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ProgressViewTest {
    private val copy = Copy(File(System.getProperty("iamreal.copy"), "card-proof.json").readText())

    @Test
    fun `a recreated view shares the attempt announcement but a retry gets its own`() {
        val firstAttempt = SubmissionAnnouncement()
        assertTrue(firstAttempt.take())
        assertFalse(firstAttempt.take())

        val retry = SubmissionAnnouncement()
        assertTrue(retry.take())
        assertFalse(retry.take())
    }

    @Test
    fun `the server verification detail belongs only to an active submission`() {
        assertEquals(copy.say("progress.submit_detail"), submissionDetail(copy, ItemState.NOW, isSubmission = true))
        for ((said, key) in listOf(SubmissionNote.LONGER to "app_progress.longer", SubmissionNote.CHECKING to "app_progress.checking")) {
            assertEquals(copy.say(key), submissionDetail(copy, ItemState.NOW, isSubmission = true, note = said))
        }
        for (state in ItemState.entries) {
            assertNull(submissionDetail(copy, state, isSubmission = false))
            if (state != ItemState.NOW) assertNull(submissionDetail(copy, state, isSubmission = true))
        }
    }
}
