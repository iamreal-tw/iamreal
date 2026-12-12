package tw.iamreal.app.measure

import android.os.SystemClock
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/** The proof and sampler share one writer per row, including both sides of each stage. */
internal class MeasurementProgress(
    private val log: MeasurementLog,
    private val row: JSONObject,
    sampler: ScheduledExecutorService,
) {
    private val started = SystemClock.elapsedRealtimeNanos()
    private var peaks = RssSample()
    private var last: RssSample? = null
    private var finished = false
    private val sampling = sampler.scheduleWithFixedDelay({
        synchronized(this) {
            val previous = last
            if (!finished) sampleMemory()
            if (last != previous) {
                // A boundary write will retry if a periodic checkpoint fails.
                try {
                    log.write(row)
                } catch (_: IOException) {
                }
            }
        }
    }, 500, 500, TimeUnit.MILLISECONDS)

    fun <T> stage(stage: Stage, work: () -> T): T {
        checkpoint { row.put("stage", stage.name) }
        val start = SystemClock.elapsedRealtimeNanos()
        var elapsed: Long? = null
        return try {
            work().also { elapsed = SystemClock.elapsedRealtimeNanos() - start }
        } finally {
            checkpoint { elapsed?.let { row.getJSONObject("times").put(stage.name, it) } }
        }
    }

    @Synchronized
    fun proofBudget(threads: Int, availableBytes: Long) {
        row.put("threads", threads).put("availableBytes", availableBytes)
    }

    @Synchronized
    fun finish(outcome: JSONObject) {
        finished = true
        sampling.cancel(false)
        row.put("elapsed", SystemClock.elapsedRealtimeNanos() - started)
        sampleMemory()?.let { row.put("rssEndKiB", it.components()) }
        val rollup = readSmapsRollup()
        if (rollup.isNotEmpty()) row.put("smapsRollupKiB", JSONObject(rollup))
        for (key in outcome.keys()) row.put(key, outcome.get(key))
        log.write(row)
    }

    @Synchronized
    private fun checkpoint(update: () -> Unit) {
        update()
        sampleMemory()
        log.write(row)
    }

    private fun sampleMemory(): RssSample? {
        val sample = RssSample.read() ?: return null
        if (sample != last) {
            last = sample
            peaks = peaks.peaksWith(sample)
            row.put("peakKiB", peaks.highWater)
            row.put("rssPeakKiB", peaks.components())
            row.put("rssLastKiB", sample.components())
        }
        return sample
    }
}

private fun RssSample.components(): JSONObject = JSONObject()
    .put("RssAnon", anon)
    .put("RssFile", file)
    .put("RssShmem", shmem)
