package tw.iamreal.app.measure

import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.Process
import android.util.Base64
import org.json.JSONObject
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.DeviceCoreException
import tw.iamreal.app.core.TestingCore
import tw.iamreal.app.core.androidProofBudget
import tw.iamreal.app.core.androidProofFiles
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/** Each batch has its own process. Its attempts run serially and keep separate log rows. */
internal class ProofService : Service() {
    override fun onBind(intent: Intent): Binder {
        val id = checkNotNull(intent.getStringExtra(RUN_ID))
        thread(name = "measure-proof") {
            try {
                val log = MeasurementLog(this)
                runBatch(log, log.read(id))
            } finally {
                Process.killProcess(Process.myPid())
            }
        }
        return Binder()
    }

    override fun onDestroy() {
        super.onDestroy()
        Process.killProcess(Process.myPid())
    }

    private fun runBatch(log: MeasurementLog, first: JSONObject) {
        // Android may recreate a killed bound service before its client unbinds.
        if (first.getString("status") != "running" || first.has("pid")) return
        first.put("pid", Process.myPid())
        log.write(first)

        val sampler = Executors.newSingleThreadScheduledExecutor { Thread(it, "measure-rss") }
        try {
            for (attempt in 1..first.getInt("attemptCount")) {
                val row = if (attempt == 1) first else log.next(first, attempt)
                val progress = MeasurementProgress(log, row, sampler)
                val outcome = JSONObject()
                try {
                    val digest = runProof(progress, row.getString("issuer"), row.getBoolean("single"))
                    outcome.put("status", "success").put("maskDigest", digest)
                } catch (_: OutOfMemoryError) {
                    outcome.put("status", "failure").put("error", "out_of_memory")
                } catch (error: DeviceCoreException) {
                    outcome.put("status", "failure").put("error", "device_core").put("code", error.code)
                } catch (error: Exception) {
                    outcome.put("status", "failure").put("error", "exception")
                        .put("detail", error.message ?: error.javaClass.simpleName)
                } finally {
                    progress.finish(outcome)
                }
                if (row.getString("status") != "success") break
            }
        } finally {
            sampler.shutdown()
        }
    }

    private fun runProof(progress: MeasurementProgress, issuer: String, single: Boolean): String {
        val fixture = progress.stage(Stage.LOAD) {
            JSONObject(assets.open("$issuer.json").bufferedReader().use { it.readText() })
        }
        fun text(key: String) = fixture.getString(key).encodeToByteArray()
        fun bytes(key: String) = Base64.decode(fixture.getString(key), Base64.DEFAULT)
        fun accepted(response: ByteArray) {
            val answer = JSONObject(response.decodeToString())
            check(answer.optBoolean("ok")) { answer.optString("reason", "rejected") }
        }

        val now = fixture.getLong("now")
        var session = 0L
        val request = try {
            progress.stage(Stage.CERTIFICATE) {
                session = TestingCore.sessionOpen(text("issuers"))
                DeviceCore.sessionAddCertificate(session, bytes("certificate"))
                accepted(DeviceCore.sessionCheckCertificates(session, now))
            }
            progress.stage(Stage.CRL) {
                accepted(DeviceCore.sessionChooseCrl(session, text("index")))
                accepted(DeviceCore.sessionCheckCrl(session, bytes("crl"), text("config"), null))
            }
            progress.stage(Stage.TREE) { DeviceCore.sessionBuildTree(session) }
            val files = progress.stage(Stage.ARTIFACTS) {
                DeviceCore.cleanProofCache(cacheDir)
                androidProofFiles(this, issuer).also { DeviceCore.sessionCheckArtifacts(session, it) }
            }
            val challenge = text("challenge")
            progress.stage(Stage.CHALLENGE) { accepted(DeviceCore.sessionCheckChallenge(session, now, challenge)) }
            val available = androidProofBudget(this)
            val budget = if (single) available.copy(availableBytes = 0) else available
            progress.proofBudget(TestingCore.proofThreads(budget), available.availableBytes)
            progress.stage(Stage.PROOF) {
                DeviceCore.sessionRecordsRequest(session, files, budget, text("accounts"), challenge,
                    bytes("scope_signature"), bytes("declaration_code_signature"))
            }
        } finally {
            if (session != 0L) DeviceCore.sessionClose(session)
        }
        return progress.stage(Stage.SUMMARY) {
            val proof = JSONObject(request.decodeToString())
            check(proof.getString("issuer") == issuer)
            check(proof.getString("smt_root") == fixture.getString("root"))
            check(proof.getString("circuit") == fixture.getString("circuitID"))
            val encoded = Base64.decode(proof.getString("proof"), Base64.DEFAULT)
            check(encoded.size == fixture.getInt("size"))
            maskDigest(encoded)
        }
    }

    companion object {
        const val RUN_ID = "run_id"

        private fun maskDigest(proof: ByteArray): String {
            // ios/test-proof-randomness.mjs checks the same bincode vector (comm_W_rest).
            val offset = 10
            val commitmentBytes = 33 * 2048
            check(proof.size >= offset + commitmentBytes && proof[0] == 0.toByte() && proof[1] == 0.toByte())
            check(ByteBuffer.wrap(proof).order(ByteOrder.LITTLE_ENDIAN).getLong(2) == 2048L)
            val digest = MessageDigest.getInstance("SHA-256")
            digest.update(proof, offset, commitmentBytes)
            return digest.digest().take(8).joinToString("") { "%02x".format(it) }
        }
    }
}
