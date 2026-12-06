package tw.iamreal.app.faces

import android.content.Intent
import tw.iamreal.app.Environment
import tw.iamreal.app.TestSite
import java.net.URI
import java.net.URISyntaxException

/** A request to reveal a face, including a new request for the same face. */
internal data class FaceLink(val request: Int, val code: String)

/** The only read of the activity's incoming address (#1050). It can reveal a face in the picker. */
internal fun linkedFace(intent: Intent): String? {
    if (intent.action != Intent.ACTION_VIEW) return null
    val appDomain = if (Environment.SITE == TestSite.SITE) "test-app.iamreal.tw" else "app.iamreal.tw"
    return intent.dataString?.let { linkedFace(it, appDomain) }
}

/** The one app-domain path that carries a face, using the same code as the public list. */
internal fun linkedFace(address: String, appDomain: String): String? {
    val uri = try {
        URI(address.substringBefore('#').substringBefore('?'))
    } catch (_: URISyntaxException) {
        return null
    }
    if (uri.scheme != "https" || uri.rawAuthority != appDomain) return null
    val path = uri.rawPath ?: return null
    if (!path.startsWith("/faces/")) return null
    return path.removePrefix("/faces/").takeIf(FaceList.CODE::matches)
}
