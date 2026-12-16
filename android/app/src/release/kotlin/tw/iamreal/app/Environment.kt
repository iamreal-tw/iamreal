package tw.iamreal.app

/**
 * The environment of the production app, tw.iamreal.app (ADR-0036): the production site and the public
 * proof log. The test app and the development build have files of their own and stay on the test site.
 * It is written here and nowhere else; nothing in the app or from the server changes it.
 */
internal object Environment {
    /** The site the app talks to. */
    const val SITE = "https://iamreal.tw"

    /** Where the public files of that site are. */
    const val DATA = "https://data.iamreal.tw"

    /** IDC_PROOF_LOG_PRODUCTION of device-core/include/iamreal_device_core.h: the core signs for `iamreal:public:0`. */
    const val PROOF_LOG = 0

    /** The production site's app domain, whose face links the app reads (faces/FaceLink.kt, #1050; docs/app-domain.md). */
    const val APP_DOMAIN = "app.iamreal.tw"

    /** Not on the test site: no screen has its mark (design/copy/app.md, "測試網站的標示"). */
    const val ON_TEST_SITE = false

    /** Its page on Google Play, which "到 Google Play 更新" opens. */
    val STORE_PAGE: String? = "https://play.google.com/store/apps/details?id=tw.iamreal.app"
}
