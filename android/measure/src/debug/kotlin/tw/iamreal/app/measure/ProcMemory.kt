package tw.iamreal.app.measure

import java.io.File
import java.io.IOException

internal data class RssSample(
    val highWater: Long? = null,
    val anon: Long? = null,
    val file: Long? = null,
    val shmem: Long? = null,
) {
    fun peaksWith(sample: RssSample) = RssSample(
        peak(highWater, sample.highWater),
        peak(anon, sample.anon),
        peak(file, sample.file),
        peak(shmem, sample.shmem),
    )

    companion object {
        private fun peak(before: Long?, now: Long?): Long? =
            if (before == null || (now != null && now > before)) now else before

        fun parse(lines: Sequence<String>): RssSample {
            val fields = readKiB(lines, statusFields)
            return RssSample(fields["VmHWM"], fields["RssAnon"], fields["RssFile"], fields["RssShmem"])
        }

        fun read(): RssSample? =
            readProc("status", ::parse)?.takeUnless { it == RssSample() }
    }
}

internal val rssFields = listOf("RssAnon", "RssFile", "RssShmem")
private val statusFields = rssFields.toSet() + "VmHWM"
internal val rollupFields = listOf("Rss", "Pss", "Anonymous", "Pss_File")
private val rollupFieldSet = rollupFields.toSet()

internal fun readSmapsRollup(): Map<String, Long> =
    readProc("smaps_rollup") { readKiB(it, rollupFieldSet) }.orEmpty()

internal fun readKiB(lines: Sequence<String>, fields: Set<String>): Map<String, Long> = buildMap {
    for (line in lines) {
        val key = line.substringBefore(':')
        if (key !in fields) continue
        val field = line.substringAfter(':', "").trimEnd()
        if (!field.endsWith("kB")) continue
        val value = field.removeSuffix("kB").trim().toLongOrNull()
        if (value != null && value >= 0) put(key, value)
        if (size == fields.size) break
    }
}

private fun <T> readProc(name: String, read: (Sequence<String>) -> T): T? = try {
    File("/proc/self", name).useLines(block = read)
} catch (_: IOException) {
    null
} catch (_: SecurityException) {
    null
}
