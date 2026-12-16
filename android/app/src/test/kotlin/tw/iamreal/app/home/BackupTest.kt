package tw.iamreal.app.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The island proof and calculation marker are left out of the system's backups and of a move to another phone (ADR-0016, "app
 * 在手機上留下什麼"): otherwise a backup made before the phone forgot it would bring it back. Its preferences and its file
 * are in the app's own storage, which the manifest and the rules of Android 12 on leave out whole.
 */
class BackupTest {
    private val res = File(System.getProperty("iamreal.strings.production")).parentFile.parentFile
    private val manifest = File(res.parentFile, "AndroidManifest.xml").readText()

    @Test
    fun `the app makes no backup before Android 12`() {
        assertTrue(Regex("<application[^>]*android:allowBackup=\"false\"").containsMatchIn(manifest))
    }

    @Test
    fun `from Android 12 on, nothing of the app goes into a cloud backup or onto another phone`() {
        assertTrue(Regex("<application[^>]*android:dataExtractionRules=\"@xml/data_extraction_rules\"").containsMatchIn(manifest))
        val rules = File(res, "xml/data_extraction_rules.xml").readText()
        for (kind in listOf("cloud-backup", "device-transfer")) {
            val block = Regex("<$kind>([\\s\\S]*?)</$kind>").find(rules)!!.groupValues[1]
            assertEquals(kind, listOf("database", "external", "file", "root", "sharedpref"), Regex("<exclude domain=\"(\\w+)\" />").findAll(block).map { it.groupValues[1] }.sorted().toList())
            assertTrue(kind, !block.contains("<include"))
        }
    }
}
