package tw.iamreal.app.measure

import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.Process
import android.os.SystemClock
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
import kotlin.concurrent.thread

/** A new process for each sample. Its RSS and any native abort concern only one proof. */
internal class ProofService : Service() {
    override fun onBind(intent: Intent): Binder {
        val id = checkNotNull(intent.getStringExtra(RUN_ID))
        thread(name = "measure-proof") {
            try {
                val log = MeasurementLog(this)
                val result = log.read(id)
                // A killed bound service may be recreated before its client unbinds.
                if (result.getString("status") == "running" && !result.has("pid")) {
                    result.put("pid", Process.myPid())
                    log.write(result)
                    measure(log, result)
                }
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

    private fun measure(log: MeasurementLog, result: JSONObject) {
        val started = SystemClock.elapsedRealtimeNanos()
        fun sampleMemory() {
            peakResidentKiB()?.let { result.put("peakKiB", it) }
        }
        fun <T> stage(stage: Stage, work: () -> T): T {
            result.put("stage", stage.name)
            sampleMemory()
            log.write(result)
            val start = SystemClock.elapsedRealtimeNanos()
            val value = work()
            val elapsed = SystemClock.elapsedRealtimeNanos() - start
            result.getJSONObject("times").put(stage.name, elapsed)
            sampleMemory()
            log.write(result)
            return value
        }

        try {
            val issuer = result.getString("issuer")
            val fixture = stage(Stage.LOAD) {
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
                stage(Stage.CERTIFICATE) {
                    session = TestingCore.sessionOpen(text("issuers"))
                    DeviceCore.sessionAddCertificate(session, bytes("certificate"))
                    accepted(DeviceCore.sessionCheckCertificates(session, now))
                }
                stage(Stage.CRL) {
                    accepted(DeviceCore.sessionChooseCrl(session, text("index")))
                    accepted(DeviceCore.sessionCheckCrl(session, bytes("crl"), text("config"), null))
                }
                stage(Stage.TREE) { DeviceCore.sessionBuildTree(session) }
                val files = stage(Stage.ARTIFACTS) {
                    DeviceCore.cleanProofCache(cacheDir)
                    androidProofFiles(this, issuer).also { DeviceCore.sessionCheckArtifacts(session, it) }
                }
                val challenge = text("challenge")
                stage(Stage.CHALLENGE) { accepted(DeviceCore.sessionCheckChallenge(session, now, challenge)) }
                val available = androidProofBudget(this)
                val budget = if (result.getBoolean("single")) available.copy(availableBytes = 0) else available
                result.put("threads", TestingCore.proofThreads(budget))
                result.put("availableBytes", available.availableBytes)
                stage(Stage.PROOF) {
                    DeviceCore.sessionRecordsRequest(session, files, budget, text("accounts"), challenge,
                        bytes("scope_signature"), bytes("declaration_code_signature"))
                }
            } finally {
                if (session != 0L) DeviceCore.sessionClose(session)
            }
            stage(Stage.SUMMARY) {
                val proof = JSONObject(request.decodeToString())
                check(proof.getString("issuer") == issuer)
                check(proof.getString("smt_root") == fixture.getString("root"))
                check(proof.getString("circuit") == fixture.getString("circuitID"))
                val encoded = Base64.decode(proof.getString("proof"), Base64.DEFAULT)
                check(encoded.size == fixture.getInt("size"))
                result.put("maskDigest", maskDigest(encoded))
            }
            result.put("status", "success")
        } catch (_: OutOfMemoryError) {
            result.put("status", "failure").put("error", "out_of_memory")
        } catch (error: DeviceCoreException) {
            result.put("status", "failure").put("error", "device_core").put("code", error.code)
        } catch (error: Exception) {
            result.put("status", "failure").put("error", "exception")
                .put("detail", error.message ?: error.javaClass.simpleName)
        } finally {
            result.put("elapsed", SystemClock.elapsedRealtimeNanos() - started)
            sampleMemory()
            log.write(result)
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
