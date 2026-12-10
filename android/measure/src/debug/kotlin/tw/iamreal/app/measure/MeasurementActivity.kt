package tw.iamreal.app.measure

import android.app.Activity
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import kotlin.math.roundToInt

class MeasurementActivity : Activity() {
    private val runner: MeasurementApp get() = application as MeasurementApp
    private val handler = Handler(Looper.getMainLooper())
    private val refresh = object : Runnable {
        override fun run() {
            render()
            handler.postDelayed(this, 500)
        }
    }
    private var issuer = "G2"
    private lateinit var generation: Button
    private lateinit var single: Switch
    private lateinit var start: Button
    private lateinit var output: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        issuer = savedInstanceState?.getString("issuer") ?: issuer
        val controls = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setOnApplyWindowInsetsListener { view, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    view.setPadding(bars.left + dp(16), bars.top + dp(8), bars.right + dp(16), bars.bottom)
                }
                insets
            }
            setPadding(dp(16), dp(8), dp(16), 0)
        }
        controls.addView(TextView(this).apply {
            text = getString(R.string.title)
            textSize = 25f
            isAccessibilityHeading = true
        })
        generation = Button(this).apply {
            textSize = 19f
            text = issuerLabel()
            setOnClickListener {
                issuer = if (issuer == "G2") "G3" else "G2"
                text = issuerLabel()
            }
        }
        controls.addView(generation)
        single = Switch(this).apply {
            setText(R.string.force_single)
            textSize = 19f
            minHeight = dp(48)
            isChecked = savedInstanceState?.getBoolean("single") == true
        }
        controls.addView(single)
        start = Button(this).apply {
            setText(R.string.start)
            textSize = 19f
            setOnClickListener {
                try {
                    runner.start(issuer, single.isChecked)
                    render()
                } catch (_: Exception) {
                    Toast.makeText(this@MeasurementActivity, R.string.cannot_save, Toast.LENGTH_LONG).show()
                }
            }
        }
        controls.addView(start)
        output = TextView(this).apply {
            textSize = 20f
            setPadding(0, dp(8), 0, dp(16))
        }
        controls.addView(ScrollView(this).apply { addView(output) },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(controls)
    }

    override fun onResume() {
        super.onResume()
        refresh.run()
    }

    override fun onPause() {
        handler.removeCallbacks(refresh)
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("issuer", issuer)
        outState.putBoolean("single", single.isChecked)
    }

    private fun render() {
        val active = runner.activeRun
        generation.isEnabled = active == null
        single.isEnabled = active == null
        start.isEnabled = active == null
        if (active == null) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val history = runner.log.history()
        val text = history.mapIndexed { index, row -> describe(history.size - index, row, row.getString("id") == active) }
            .joinToString("\n\n")
        if (output.text.toString() != text) output.text = text
    }

    private fun describe(number: Int, row: JSONObject, isActive: Boolean): String = buildString {
        val mode = if (row.getBoolean("single")) R.string.force_single else R.string.default_mode
        appendLine(getString(R.string.run_heading, number, row.getString("issuer"), getString(mode)))
        appendLine(getString(R.string.device, row.getString("model"), row.getString("android")))
        appendLine(getString(R.string.total_memory, mib(row.getLong("totalBytes"))))
        val stage = Stage.entries.find { it.name == row.optString("stage") }
        val stageName = getString(stage?.label ?: R.string.launch)
        val status = row.getString("status")
        appendLine(when (status) {
            "success" -> getString(R.string.success)
            "failure" -> getString(R.string.failure, stageName, failure(row))
            else -> if (isActive) getString(R.string.running, stageName)
            else getString(R.string.interrupted, stageName, interruption(row))
        })
        if (row.has("threads")) appendLine(getString(R.string.threads, row.getInt("threads"), mib(row.getLong("availableBytes"))))
        if (row.has("peakKiB")) {
            val peakLabel = if (status == "running") R.string.last_peak else R.string.peak
            appendLine(getString(peakLabel, mib(row.getLong("peakKiB") * 1024)))
        } else if (!isActive) {
            appendLine(getString(R.string.no_peak))
        }
        if (row.has("maskDigest")) appendLine(getString(R.string.mask, row.getString("maskDigest")))
        val times = row.getJSONObject("times")
        for (item in Stage.entries) {
            if (times.has(item.name)) appendLine(getString(R.string.stage_seconds, getString(item.label), seconds(times.getLong(item.name))))
        }
        if (row.has("elapsed")) appendLine(getString(R.string.stage_seconds, getString(R.string.total), seconds(row.getLong("elapsed"))))
    }.trimEnd()

    private fun failure(row: JSONObject): String = when (row.getString("error")) {
        "start" -> getString(R.string.start_failed)
        "out_of_memory" -> getString(R.string.out_of_memory)
        "device_core" -> getString(R.string.core_error, row.getInt("code"))
        else -> row.optString("detail")
    }

    private fun interruption(row: JSONObject): String {
        if (Build.VERSION.SDK_INT < 30 || !row.has("pid")) return getString(R.string.unknown_exit)
        val activityManager = getSystemService(ActivityManager::class.java) ?: return getString(R.string.unknown_exit)
        val exit = activityManager.getHistoricalProcessExitReasons(packageName, row.getInt("pid"), 1)
            .firstOrNull { it.processName == "$packageName:proof" && it.timestamp >= row.getLong("started") }
            ?: return getString(R.string.unknown_exit)
        return getString(when (exit.reason) {
            ApplicationExitInfo.REASON_LOW_MEMORY -> R.string.low_memory_exit
            ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> R.string.crash_exit
            ApplicationExitInfo.REASON_SIGNALED -> R.string.signaled_exit
            ApplicationExitInfo.REASON_USER_REQUESTED -> R.string.user_exit
            else -> R.string.unknown_exit
        })
    }

    private fun issuerLabel(): String = getString(if (issuer == "G2") R.string.g2 else R.string.g3)
    private fun mib(bytes: Long): Double = bytes / 1_048_576.0
    private fun seconds(nanos: Long): Double = nanos / 1_000_000_000.0
    private fun dp(value: Int): Int = (resources.displayMetrics.density * value).roundToInt()
}
