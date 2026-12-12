package tw.iamreal.app.flow

import java.io.File
import java.io.IOException

/** Best-effort notice stored in the app's no-backup directory. */
class InterruptedProof(
    directory: File,
    private val remove: (File) -> Boolean = File::delete,
    private val truncate: (File) -> Unit = { it.writeText("") },
) {
    private val file = File(directory, "proof-in-progress")
    private var current: Any? = null

    @Synchronized
    fun start(owner: Any, stillRunning: () -> Boolean = { true }) {
        if (!stillRunning()) return
        current = null
        try {
            file.writeText(STATE)
            current = owner
        } catch (_: IOException) {
            // Calculation goes ahead even when the marker cannot be written.
        }
    }

    @Synchronized
    fun finish(owner: Any) {
        if (current !== owner) return
        current = null
        clear()
    }

    /** Called once per process. Show the notice only if the marker was consumed. */
    @Synchronized
    fun consume(): Boolean = try {
        if (!file.exists()) false else {
            val valid = file.length() == STATE.length.toLong() && file.readText() == STATE
            clear() && valid
        }
    } catch (_: IOException) {
        false
    }

    private fun clear(): Boolean = try {
        if (!remove(file)) truncate(file)
        true
    } catch (_: IOException) {
        false
    }

    private companion object {
        const val STATE = "proving\n"
    }
}
