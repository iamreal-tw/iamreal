package tw.iamreal.app.flow

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

/** The marker directory is the app's no-backup directory. */
class InterruptedProof(
    directory: File,
    private val remove: (File) -> Boolean = File::delete,
    private val invalidate: (RandomAccessFile) -> Boolean = ::truncate,
) {
    private val file = File(directory, "proof-in-progress")
    private var current: Attempt? = null
    private var handle: RandomAccessFile? = null
    private enum class Start { MARKED, UNAVAILABLE, CANCELLED }

    /** Identity lives only in memory. Cancelling an old attempt cannot touch a newer file. */
    inner class Attempt internal constructor() {
        internal var retired = false

        fun <T> calculating(calculate: () -> T): T {
            when (start(this)) {
                Start.CANCELLED -> throw Stop("cancelled")
                Start.UNAVAILABLE -> finish(this)
                Start.MARKED -> Unit
            }
            try {
                return calculate()
            } finally {
                finish(this)
            }
        }

        fun cancel() {
            if (!retire(this)) Thread({ finish(this) }, "retire-proof-marker").apply { isDaemon = true }.start()
        }
    }

    fun attempt() = Attempt()

    @Synchronized
    private fun start(attempt: Attempt): Start {
        if (attempt.retired) return Start.CANCELLED
        if (current != null) return Start.UNAVAILABLE
        return try {
            val opened = RandomAccessFile(file, "rws")
            handle = opened
            current = attempt
            opened.setLength(0)
            opened.write(STATE.toByteArray(Charsets.UTF_8))
            Start.MARKED
        } catch (_: IOException) {
            Start.UNAVAILABLE
        }
    }

    private fun finish(attempt: Attempt) {
        var interrupted = false
        // Calculation cannot report a result while its marker is still live. The
        // open descriptor also lets cancellation retire it without a writable directory.
        while (!retire(attempt)) {
            try {
                Thread.sleep(50)
            } catch (_: InterruptedException) {
                interrupted = true
            }
        }
        if (interrupted) Thread.currentThread().interrupt()
    }

    @Synchronized
    private fun retire(attempt: Attempt): Boolean {
        attempt.retired = true
        if (current !== attempt) return true
        val opened = checkNotNull(handle)
        if (!remove(file) && !invalidate(opened)) return false
        try {
            opened.close()
        } catch (_: IOException) {
            // The name or the marker contents are already gone.
        }
        current = null
        handle = null
        return true
    }

    /** Called once per process. Show the notice only if the marker was consumed. */
    @Synchronized
    fun consume(): Boolean {
        val text = try {
            RandomAccessFile(file, "rws").use { opened ->
                val bytes = ByteArray(opened.length().coerceAtMost(STATE.length + 1L).toInt())
                opened.readFully(bytes)
                if (!remove(file) && !invalidate(opened)) return false
                bytes.toString(Charsets.UTF_8)
            }
        } catch (_: IOException) {
            return false
        }
        return text == STATE
    }
}

private const val STATE = "proving\n"

private fun truncate(opened: RandomAccessFile): Boolean = try {
    opened.setLength(0)
    opened.fd.sync()
    true
} catch (_: IOException) {
    false
}
