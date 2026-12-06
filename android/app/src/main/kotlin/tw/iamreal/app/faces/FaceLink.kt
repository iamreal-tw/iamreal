package tw.iamreal.app.faces

import android.content.Intent
import tw.iamreal.app.Environment
import tw.iamreal.app.TestSite

/** A request to reveal a face, including a new request for the same face. */
internal data class FaceLink(val request: Int, val code: String)

/** The only read of the activity's incoming address (#1050). It can reveal a face in the picker. */
internal fun linkedFace(intent: Intent): String? {
    if (intent.action != Intent.ACTION_VIEW) return null
    val appDomain = if (Environment.SITE == TestSite.SITE) "test-app.iamreal.tw" else "app.iamreal.tw"
    return intent.dataString?.let { linkedFace(it, appDomain) }
}

/** Only the canonical app-domain address can preselect a face (#1050). */
internal fun linkedFace(address: String, appDomain: String): String? {
    val prefix = "https://$appDomain/faces/"
    if (!address.startsWith(prefix)) return null
    // Match the whole suffix so an escape, query or fragment cannot be part of a face link.
    return address.removePrefix(prefix).takeIf(FaceList.CODE::matches)
}
