package tw.iamreal.app.fake

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getAllSemanticsNodes
import androidx.compose.ui.semantics.getOrNull
import org.json.JSONArray

/**
 * The emulator test's build writes the words of the first screen the app drew to the log, once for each
 * process: the splash stays for 1.2 seconds, and a busy machine takes longer to read the screen from outside
 * (#983). It looks at the activity from outside as well: the app's own code is the one every build has. In
 * the build type `fake` only, as everything here (checkApk).
 */
class FakeApplication : Application(), Application.ActivityLifecycleCallbacks {
    override fun onCreate() {
        super.onCreate()
        registerActivityLifecycleCallbacks(this)
    }

    override fun onActivityStarted(activity: Activity) {
        val window = activity.window.decorView
        window.viewTreeObserver.addOnDrawListener(object : ViewTreeObserver.OnDrawListener {
            private var done = false

            override fun onDraw() {
                if (done) return
                val words = wordsOf(window)
                if (words.isEmpty()) return
                done = true
                // Once this frame is drawn. A listener cannot be taken away while it is called.
                window.post {
                    Log.i(TAG, JSONArray(words).toString())
                    window.viewTreeObserver.removeOnDrawListener(this)
                }
            }
        })
        unregisterActivityLifecycleCallbacks(this)
    }

    /** What Compose has on the screen, text by text, of what has a place on it. */
    private fun wordsOf(view: View): List<String> = when (view) {
        is RootForTest -> view.semanticsOwner.getAllSemanticsNodes(mergingEnabled = false)
            .filter { !it.boundsInWindow.isEmpty }
            .flatMap { node -> node.config.getOrNull(SemanticsProperties.Text).orEmpty().map { it.text } }
        is ViewGroup -> (0 until view.childCount).flatMap { wordsOf(view.getChildAt(it)) }
        else -> emptyList()
    }

    override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit

    private companion object {
        /** android/test/emulator.ts reads it (firstScreen). */
        const val TAG = "iamreal.first"
    }
}
