package tw.iamreal.app

/**
 * The test site and the test log (ADR-0028, ADR-0036): what the test app and the development build always
 * talk to and sign for. Each build type's Environment.kt says which site its app has; this is the one place
 * the test site's are written. The production app names none of it: R8 leaves this object out of its dex,
 * and checkApk turns away a production build that holds any of these (app/build.gradle.kts).
 */
internal object TestSite {
    /** The site (ADR-0028). */
    const val SITE = "https://test.iamreal.tw"

    /** Where the public files of that site are. */
    const val DATA = "https://test-data.iamreal.tw"

    /** IDC_PROOF_LOG_TEST of device-core/include/iamreal_device_core.h: the core signs for `iamreal-test:public:0`. */
    const val PROOF_LOG = 1

    /** The test site's app domain (ADR-0036, docs/app-domain.md). */
    const val APP_DOMAIN = "test-app.iamreal.tw"
}
