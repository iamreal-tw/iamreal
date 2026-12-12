package tw.iamreal.app.measure

import org.json.JSONObject
import java.util.Locale

private data class CsvRow(
    val measurement: JSONObject,
    val status: String,
    val interruptedBetweenRuns: Boolean,
    val exitReason: String?,
)

private data class CsvColumn(val name: String, val value: (CsvRow) -> Any?)

private fun column(name: String, key: String = name, group: String? = null) = CsvColumn(name) {
    val source = if (group == null) it.measurement else it.measurement.optJSONObject(group)
    source?.opt(key)
}

private val columns = listOf(
    column("id"),
    CsvColumn("batch_id") { it.measurement.batchId() },
    CsvColumn("attempt") { it.measurement.optInt("attempt", 1) },
    CsvColumn("attempt_count") { it.measurement.optInt("attemptCount", 1) },
    column("started_unix_ms", "started"),
    column("model"),
    column("android"),
    column("total_bytes", "totalBytes"),
    column("issuer"),
    column("force_single_thread", "single"),
    column("pid"),
    CsvColumn("status") { it.status },
    column("stage"),
    CsvColumn("interrupted_between_runs") { it.interruptedBetweenRuns },
    CsvColumn("exit_reason") { it.exitReason },
    column("error"),
    column("error_code", "code"),
    column("detail"),
    column("threads"),
    column("available_bytes", "availableBytes"),
    column("VmHWM_KiB", "peakKiB"),
) + listOf("peak" to "rssPeakKiB", "last" to "rssLastKiB", "end" to "rssEndKiB").flatMap { (phase, group) ->
    rssFields.map { column("${it}_${phase}_KiB", it, group) }
} + rollupFields.map { column("smaps_${it}_KiB", it, "smapsRollupKiB") } +
    Stage.entries.map { column("${it.name.lowercase(Locale.ROOT)}_ns", it.name, "times") } +
    listOf(column("elapsed_ns", "elapsed"), column("mask_digest", "maskDigest"))

internal fun measurementCsv(
    rows: List<JSONObject>, activeBatch: String?, interruption: (JSONObject) -> ExitReason,
): String = buildString {
    appendLine(columns.joinToString(",") { it.name })
    val batchEnds = rows.batchEnds()
    for (row in rows) {
        val status = row.displayStatus(activeBatch)
        val batchInterrupted = batchEnds[row.batchId()] === row && row.interruptedBetweenRuns(activeBatch)
        val exit = if (status == "interrupted" || batchInterrupted) {
            interruption(row).name.lowercase(Locale.ROOT)
        } else null
        val record = CsvRow(row, status, batchInterrupted, exit)
        appendLine(columns.joinToString(",") { csvCell(it.value(record)) })
    }
}

private fun csvCell(value: Any?): String {
    if (value == null || value === JSONObject.NULL) return ""
    val text = value.toString().replace("\r\n", " ").replace('\r', ' ').replace('\n', ' ')
    return if (',' in text || '"' in text) "\"${text.replace("\"", "\"\"")}\"" else text
}
