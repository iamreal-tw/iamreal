package tw.iamreal.app.measure

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Each run is durable before the proof process starts and before it enters a new stage. */
internal class MeasurementLog(private val context: Context) {
    private val directory = context.filesDir.resolve("measurements").apply { mkdirs() }

    fun start(issuer: String, single: Boolean): JSONObject {
        val memory = ActivityManager.MemoryInfo()
        checkNotNull(context.getSystemService(ActivityManager::class.java)).getMemoryInfo(memory)
        return JSONObject().apply {
            put("id", UUID.randomUUID().toString())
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
        .sortedByDescending { it.getLong("started") }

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

internal enum class Stage(val label: Int) {
    LOAD(R.string.load),
    CERTIFICATE(R.string.certificate),
    CRL(R.string.crl),
    TREE(R.string.tree),
    ARTIFACTS(R.string.artifacts),
    CHALLENGE(R.string.challenge),
    PROOF(R.string.proof),
    SUMMARY(R.string.summary),
}

/** Linux's lifetime high-water mark for this process's RSS; the value is in KiB. */
internal fun peakResidentKiB(): Long? = runCatching {
    File("/proc/self/status").useLines { lines ->
        lines.firstOrNull { it.startsWith("VmHWM:") }?.removePrefix("VmHWM:")
            ?.trimStart()?.takeWhile(Char::isDigit)?.toLongOrNull()
    }
}.getOrNull()
