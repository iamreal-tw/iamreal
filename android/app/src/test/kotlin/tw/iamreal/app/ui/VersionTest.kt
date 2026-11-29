package tw.iamreal.app.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** The version the settings write (design/copy/app.md, "設定"): the date and the build number; `dev` alone for the development build. */
class VersionTest {
    private val app = Copy(File(System.getProperty("iamreal.copy"), "app.json").readText())

    @Test
    fun `an upload's is its date with the build number in brackets`() {
        assertEquals("2026.11.30（1000042）", versionWritten(app, "2026.11.30", 1_000_042))
        assertEquals("2026.11.5（42）", versionWritten(app, "2026.11.5", 42))
    }

    @Test
    fun `the development build's is dev, without its build number`() {
        assertEquals("dev", versionWritten(app, "dev", 2_000_000))
    }
}
