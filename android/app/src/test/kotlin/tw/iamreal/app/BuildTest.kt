package tw.iamreal.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.core.DeviceCore
import java.io.File

/**
 * What each app is built for (ADR-0036), in the unit tests of its own build type: `iamreal.app` is the
 * identifier of the build type under test and `iamreal.onTestSite` whether it is on the test site
 * (app/build.gradle.kts, onTestSite), so `testReleaseUnitTest` checks the production app, `testTrialUnitTest`
 * the test app, `testDebugUnitTest` the development build.
 */
class BuildTest {
    private val app = System.getProperty("iamreal.app")!!
    private val onTestSite = System.getProperty("iamreal.onTestSite").toBooleanStrict()

    @Test
    fun `the test app and the development build are on the test site for good, and the production app is not`() {
        assertEquals("whether $app is in onTestSite", app != "tw.iamreal.app", onTestSite)
        assertEquals("whether $app draws the mark of the test site", onTestSite, Environment.ON_TEST_SITE)
    }

    @Test
    fun `an app talks to its site, reads the face links of its app domain and signs for its proof log`() {
        val (site, data, appDomain, proofLog) = if (onTestSite) {
            listOf("https://test.iamreal.tw", "https://test-data.iamreal.tw", "test-app.iamreal.tw", "test")
        } else {
            listOf("https://iamreal.tw", "https://data.iamreal.tw", "app.iamreal.tw", "production")
        }
        assertEquals(app, site, Environment.SITE)
        assertEquals(app, data, Environment.DATA)
        assertEquals(app, appDomain, Environment.APP_DOMAIN)
        val scopes = JSONObject(File(System.getProperty("iamreal.vectors"), "scope.json").readText()).getJSONArray("scopes")
        val scope = (0 until scopes.length()).map { scopes.getJSONObject(it) }.single { it.getString("proof_log") == proofLog && it.getBoolean("accepted") }
        assertEquals(app, scope.getString("scope_string"), String(DeviceCore.scopeString(), Charsets.US_ASCII))
    }

    @Test
    fun `the update button opens the app's own page on Google Play, and the development build has none`() {
        when (app) {
            "tw.iamreal.app", "tw.iamreal.app.test" -> assertEquals("https://play.google.com/store/apps/details?id=$app", Environment.STORE_PAGE)
            "tw.iamreal.app.dev" -> assertNull(Environment.STORE_PAGE)
            else -> throw AssertionError("no unit tests for $app")
        }
    }
}
