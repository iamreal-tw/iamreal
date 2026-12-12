package tw.iamreal.app.measure

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.ApplicationExitInfo
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.util.Locale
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
    private var single = false
    private var continuous = false
    private var count = 3
    private var selectedId: String? = null
    private lateinit var settings: Button
    private lateinit var start: Button
    private lateinit var older: Button
    private lateinit var newer: Button
    private lateinit var copy: Button
    private lateinit var scroll: ScrollView
    private lateinit var output: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        issuer = savedInstanceState?.getString("issuer") ?: issuer
        single = savedInstanceState?.getBoolean("single") ?: single
        continuous = savedInstanceState?.getBoolean("continuous") ?: continuous
        count = savedInstanceState?.getInt("count") ?: count
        selectedId = savedInstanceState?.getString("selectedId")
        val controls = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setOnApplyWindowInsetsListener { view, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    view.setPadding(bars.left + dp(12), bars.top, bars.right + dp(12), bars.bottom)
                }
                insets
            }
            setPadding(dp(12), 0, dp(12), 0)
        }
        settings = button(R.string.settings) { showSettings() }
        start = button(R.string.start) {
            try {
                runner.start(issuer, single, if (continuous) count else 1)
                select(null)
            } catch (_: Exception) {
                Toast.makeText(this, R.string.cannot_save, Toast.LENGTH_LONG).show()
            }
        }
        older = button(R.string.older) { move(1) }
        newer = button(R.string.newer) { move(-1) }
        copy = button(R.string.copy_results) { copyResults() }
        controls.addView(buttonRow(settings, start))
        controls.addView(buttonRow(older, newer, copy))
        output = TextView(this).apply {
            textSize = 18f
            typeface = Typeface.MONOSPACE
            setPadding(0, dp(4), 0, dp(8))
        }
        scroll = ScrollView(this).apply { addView(output) }
        controls.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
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
        outState.putBoolean("single", single)
        outState.putBoolean("continuous", continuous)
        outState.putInt("count", count)
        outState.putString("selectedId", selectedId)
    }

    private fun showSettings() {
        var generation = issuer
        val fields = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), 0, dp(20), 0)
        }
        fields.addView(button(issuerLabel(generation)) {
            generation = if (generation == "G2") "G3" else "G2"
            (it as Button).setText(issuerLabel(generation))
        })
        val forceSingle = Switch(this).apply {
            setText(R.string.force_single)
            minHeight = dp(48)
            isChecked = single
        }
        val sameProcess = Switch(this).apply {
            setText(R.string.same_process)
            minHeight = dp(48)
            isChecked = continuous
        }
        val repetitions = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            setHint(R.string.repetitions)
            contentDescription = getString(R.string.repetitions)
            setText(String.format(Locale.ROOT, "%d", count))
            isEnabled = continuous
        }
        sameProcess.setOnCheckedChangeListener { _, checked -> repetitions.isEnabled = checked }
        fields.addView(forceSingle)
        fields.addView(sameProcess)
        fields.addView(repetitions)
        val dialog = AlertDialog.Builder(this).setTitle(R.string.settings).setView(fields)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok, null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val requested = repetitions.text.toString().toIntOrNull()
                if (sameProcess.isChecked && (requested == null || requested < 2)) {
                    repetitions.error = getString(R.string.invalid_repetitions)
                } else {
                    if (requested != null && requested >= 2) count = requested
                    issuer = generation
                    single = forceSingle.isChecked
                    continuous = sameProcess.isChecked
                    dialog.dismiss()
                    render()
                }
            }
        }
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
        dialog.show()
    }

    private fun render() {
        val active = runner.activeBatch
        settings.isEnabled = active == null
        settings.text = if (continuous) getString(R.string.settings_continuous, issuer, count)
            else getString(R.string.settings_fresh, issuer)
        start.isEnabled = active == null
        if (active == null) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val history = runner.log.history()
        val index = selectedIndex(history)
        older.isEnabled = index < history.lastIndex
        newer.isEnabled = index > 0
        copy.isEnabled = history.isNotEmpty()
        val text = history.getOrNull(index)?.let { row ->
            val batchEnd = history.batchEnds()[row.batchId()]
            describe(history.size - index, row, active, row === batchEnd)
        }
            ?: getString(R.string.no_results)
        if (output.text.toString() != text) output.text = text
    }

    private fun selectedIndex(history: List<JSONObject>): Int =
        history.indexOfFirst { it.getString("id") == selectedId }.coerceAtLeast(0)

    private fun move(offset: Int) {
        val history = runner.log.history()
        val index = selectedIndex(history) + offset
        if (index in history.indices) select(if (index == 0) null else history[index].getString("id"))
    }

    private fun select(id: String?) {
        selectedId = id
        render()
        scroll.scrollTo(0, 0)
    }

    private fun copyResults() {
        val rows = runner.log.history().asReversed()
        val active = runner.activeBatch
        val csv = measurementCsv(rows, active, ::interruption)
        val clipboard = checkNotNull(getSystemService(ClipboardManager::class.java))
        clipboard.setPrimaryClip(ClipData.newPlainText(getString(R.string.copy_results), csv))
        if (Build.VERSION.SDK_INT < 33) {
            Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
        }
    }

    private fun describe(number: Int, row: JSONObject, active: String?, lastInBatch: Boolean): String = buildString {
        val count = row.optInt("attemptCount", 1)
        val mode = if (count == 1) getString(R.string.fresh_run)
            else getString(R.string.batch_attempt, row.optInt("attempt", 1), count)
        appendLine(getString(R.string.run_heading, number, row.getString("issuer"), mode))
        appendLine(getString(R.string.device, row.getString("model"), row.getString("android")))
        val total = getString(R.string.total_memory, mib(row.getLong("totalBytes")))
        appendLine(if (row.has("pid")) getString(R.string.memory_and_pid, total, row.getInt("pid")) else total)
        val stage = Stage.entries.find { it.name == row.optString("stage") }
        val stageName = getString(stage?.label ?: R.string.launch)
        val status = row.displayStatus(active)
        appendLine(when (status) {
            "success" -> getString(R.string.success)
            "failure" -> getString(R.string.failure, stageName, failure(row))
            "running" -> getString(R.string.running, stageName)
            else -> getString(R.string.interrupted, stageName, getString(interruption(row).label))
        })
        if (lastInBatch && row.interruptedBetweenRuns(active)) {
            appendLine(getString(R.string.batch_interrupted, getString(interruption(row).label)))
        }
        if (row.has("threads")) {
            appendLine(getString(R.string.threads, row.getInt("threads"), mib(row.getLong("availableBytes"))))
        }
        if (row.getBoolean("single")) appendLine(getString(R.string.force_single))
        val end = row.optJSONObject("rssEndKiB")
        appendLine(memoryLine("MiB", getString(R.string.sampled_peak),
            getString(if (end == null) R.string.last_sample else R.string.end_sample)))
        appendLine(memoryLine("VmHWM", memory(row, "peakKiB"), ""))
        val peaks = row.optJSONObject("rssPeakKiB")
        val remaining = end ?: row.optJSONObject("rssLastKiB")
        for (field in rssFields) {
            appendLine(memoryLine(field, memory(peaks, field), memory(remaining, field)))
        }
        appendLine(getString(R.string.rollup))
        val rollup = row.optJSONObject("smapsRollupKiB")
        for (field in rollupFields) appendLine("${field.padEnd(10)} ${memory(rollup, field)}")
        appendLine(getString(R.string.stage_times))
        val times = row.getJSONObject("times")
        for (pair in Stage.entries.chunked(2)) {
            appendLine(pair.joinToString("    ") { stageTime(it, times) })
        }
        appendLine(getString(R.string.stage_seconds, getString(R.string.total), seconds(row, "elapsed")))
        if (row.has("maskDigest")) appendLine(getString(R.string.mask, row.getString("maskDigest")))
    }.trimEnd()

    private fun stageTime(stage: Stage, times: JSONObject): String =
        getString(R.string.stage_seconds, getString(stage.shortLabel), seconds(times, stage.name))

    private fun failure(row: JSONObject): String = when (row.getString("error")) {
        "start" -> getString(R.string.start_failed)
        "out_of_memory" -> getString(R.string.out_of_memory)
        "device_core" -> getString(R.string.core_error, row.getInt("code"))
        else -> row.optString("detail")
    }

    private fun interruption(row: JSONObject): ExitReason {
        if (Build.VERSION.SDK_INT < 30 || !row.has("pid")) return ExitReason.UNKNOWN
        val activityManager = getSystemService(ActivityManager::class.java) ?: return ExitReason.UNKNOWN
        val exit = activityManager.getHistoricalProcessExitReasons(packageName, row.getInt("pid"), 1)
            .firstOrNull { it.processName == "$packageName:proof" && it.timestamp >= row.getLong("started") }
            ?: return ExitReason.UNKNOWN
        return when (exit.reason) {
            ApplicationExitInfo.REASON_LOW_MEMORY -> ExitReason.LOW_MEMORY
            ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> ExitReason.CRASH
            ApplicationExitInfo.REASON_SIGNALED -> ExitReason.SIGNALED
            ApplicationExitInfo.REASON_USER_REQUESTED -> ExitReason.USER_REQUESTED
            else -> ExitReason.UNKNOWN
        }
    }

    private fun button(label: Int, click: (View) -> Unit) = Button(this).apply {
        textSize = 16f
        setText(label)
        setOnClickListener(click)
    }

    private fun buttonRow(vararg buttons: Button) = LinearLayout(this).apply {
        for (button in buttons) addView(button, LinearLayout.LayoutParams(0, dp(48), 1f))
    }

    private fun issuerLabel(issuer: String): Int = if (issuer == "G2") R.string.g2 else R.string.g3
    private fun mib(bytes: Long): Double = bytes / 1_048_576.0
    private fun memory(row: JSONObject?, key: String): String =
        if (row == null || row.isNull(key)) "—" else String.format(Locale.ROOT, "%.1f", row.getLong(key) / 1024.0)
    private fun memoryLine(name: String, peak: String, remaining: String): String =
        String.format(Locale.ROOT, "%-8s %8s %8s", name, peak, remaining)
    private fun seconds(row: JSONObject, key: String): String =
        if (row.isNull(key)) "—" else String.format(Locale.ROOT, "%.3f", row.getLong(key) / 1_000_000_000.0)
    private fun dp(value: Int): Int = (resources.displayMetrics.density * value).roundToInt()
}
