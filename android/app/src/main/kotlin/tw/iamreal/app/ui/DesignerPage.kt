package tw.iamreal.app.ui

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.viewinterop.AndroidView

/** The site's public page, opened over the face picker. */
@Composable
internal fun DesignerPage(site: String, path: String, back: String, outside: Outside, close: () -> Unit) {
    val origin = Uri.parse(site)
    Column {
        Button(back, Modifier.padding(horizontal = Type.gutter).testTag("designer-back"), onClick = close)
        AndroidView(
            factory = { context ->
                WebView(context).apply {
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            val url = request.url
                            if (url.scheme == origin.scheme && url.encodedAuthority == origin.encodedAuthority) return false
                            if (request.isForMainFrame && request.hasGesture() && url.scheme == "https") outside.open(url.toString())
                            return true
                        }
                    }
                    loadUrl(site + path)
                }
            },
            modifier = Modifier.fillMaxWidth().weight(1f).testTag("designer-page"),
            onRelease = { it.destroy() },
        )
    }
}
