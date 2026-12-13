package tw.iamreal.app.measure

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.util.AtomicFile
import org.json.JSONObject
import java.util.UUID

/** Each run is durable before the proof process starts and before it enters a new stage. */
internal class MeasurementLog(private val context: Context) {
    private val directory = context.filesDir.resolve("measurements").apply { mkdirs() }

    fun start(issuer: String, single: Boolean, count: Int): JSONObject =
        start(issuer, single, count, UUID.randomUUID().toString(), 1, null)

    fun next(first: JSONObject, attempt: Int): JSONObject = start(
        first.getString("issuer"), first.getBoolean("single"), first.getInt("attemptCount"),
        first.getString("batchId"), attempt, first.getInt("pid"),
    )

    private fun start(
        issuer: String, single: Boolean, count: Int, batchId: String, attempt: Int, pid: Int?,
    ): JSONObject {
        val memory = ActivityManager.MemoryInfo()
        checkNotNull(context.getSystemService(ActivityManager::class.java)).getMemoryInfo(memory)
        return JSONObject().apply {
            put("id", if (attempt == 1) batchId else UUID.randomUUID().toString())
            put("batchId", batchId)
            put("attempt", attempt)
            put("attemptCount", count)
            pid?.let { put("pid", it) }
            put("started", System.currentTimeMillis())
            put("model", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("android", "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            put("totalBytes", memory.totalMem)
            put("issuer", issuer)
            put("single", single)
            put("status", "running")
            put("times", JSONObject())
            write(this)
        }
    }

    // AtomicFile publishes a completed write by rename. Readers in the other process
    // only open the published file; AtomicFile.openRead() can remove a writer's .new file.
    fun read(id: String): JSONObject = JSONObject(file(id).baseFile.readText())

    fun history(): List<JSONObject> = directory.listFiles().orEmpty()
        .filter { it.extension == "json" }
        .mapNotNull { runCatching { read(it.nameWithoutExtension) }.getOrNull() }
        .sortedWith(compareByDescending<JSONObject> { it.getLong("started") }
            .thenByDescending { it.optInt("attempt", 1) })

    fun write(row: JSONObject) {
        val file = file(row.getString("id"))
        val output = file.startWrite()
        try {
            output.write(row.toString().encodeToByteArray())
            file.finishWrite(output)
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
    }

    private fun file(id: String): AtomicFile {
        require(UUID.fromString(id).toString() == id)
        return AtomicFile(directory.resolve("$id.json"))
    }
}

internal enum class Stage(val label: Int, val shortLabel: Int) {
    LOAD(R.string.load, R.string.time_load),
    CERTIFICATE(R.string.certificate, R.string.time_certificate),
    CRL(R.string.crl, R.string.time_crl),
    TREE(R.string.tree, R.string.tree),
    ARTIFACTS(R.string.artifacts, R.string.time_artifacts),
    CHALLENGE(R.string.challenge, R.string.time_challenge),
    PROOF(R.string.proof, R.string.time_proof),
    SUMMARY(R.string.summary, R.string.time_summary),
}

internal fun JSONObject.batchId(): String = optString("batchId", getString("id"))

internal fun List<JSONObject>.batchEnds(): Map<String, JSONObject> =
    groupBy { it.batchId() }.mapValues { (_, attempts) -> attempts.maxBy { it.optInt("attempt", 1) } }

internal fun JSONObject.displayStatus(activeBatch: String?): String {
    val status = getString("status")
    return if (status == "running" && batchId() != activeBatch) "interrupted" else status
}

/** A completed row can be the last durable checkpoint if the process dies between proofs. */
internal fun JSONObject.interruptedBetweenRuns(activeBatch: String?): Boolean =
    batchId() != activeBatch && getString("status") == "success" &&
        optInt("attempt", 1) < optInt("attemptCount", 1)

internal enum class ExitReason(val label: Int) {
    LOW_MEMORY(R.string.low_memory_exit),
    CRASH(R.string.crash_exit),
    SIGNALED(R.string.signaled_exit),
    USER_REQUESTED(R.string.user_exit),
    UNKNOWN(R.string.unknown_exit),
}
