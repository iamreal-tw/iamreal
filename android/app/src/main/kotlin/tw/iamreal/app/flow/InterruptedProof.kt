package tw.iamreal.app.flow

import java.io.File
import java.io.IOException

/** A local marker for the native calculation. The directory is excluded from backups. */
class InterruptedProof(directory: File) {
    private val file = File(directory, "proof-in-progress")

    fun start(now: Long) {
        try {
            file.writeText("proving\n$now\n")
        } catch (_: IOException) {
            clear()
        }
    }

    fun clear() {
        file.delete()
    }

    /** Called once per process. Show the notice only if the marker was consumed. */
    fun consume(): Boolean {
        val lines = try {
            file.readText().split('\n')
        } catch (_: IOException) {
            return false
        }
        val removed = file.delete()
        return removed && lines.size == 3 && lines[0] == "proving" && lines[1].toLongOrNull() != null && lines[2].isEmpty()
    }
}
