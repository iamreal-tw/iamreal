package tw.iamreal.app.measure

import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/** The connection lives across Activity recreation, keeping a running measurement alive. */
internal class MeasurementApp : Application() {
    val log by lazy { MeasurementLog(this) }
    private val handler = Handler(Looper.getMainLooper())
    private var connection: RunConnection? = null
    val activeBatch: String? get() = connection?.id

    fun start(issuer: String, single: Boolean, count: Int) {
        check(connection == null)
        require(count > 0)
        val row = log.start(issuer, single, count)
        val binding = RunConnection(row.getString("id"))
        connection = binding
        val intent = Intent(this, ProofService::class.java).putExtra(ProofService.RUN_ID, binding.id)
        val bound = try {
            bindService(intent, binding, Context.BIND_AUTO_CREATE)
        } catch (_: RuntimeException) {
            false
        }
        if (!bound) {
            connection = null
            log.write(row.put("status", "failure").put("error", "start"))
            return
        }
        handler.postDelayed(binding.timeout, 30_000)
    }

    private inner class RunConnection(val id: String) : ServiceConnection {
        val timeout = Runnable { release() }

        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            handler.removeCallbacks(timeout)
        }

        override fun onServiceDisconnected(name: ComponentName) = release()
        override fun onBindingDied(name: ComponentName) = release()
        override fun onNullBinding(name: ComponentName) = release()

        private fun release() {
            if (connection !== this) return
            handler.removeCallbacks(timeout)
            connection = null
            unbindService(this)
        }
    }
}
