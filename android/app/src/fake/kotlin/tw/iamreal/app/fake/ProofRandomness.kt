package tw.iamreal.app.fake

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.os.Process
import android.util.Base64
import org.json.JSONObject
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.TestingCore
import tw.iamreal.app.core.androidProofBudget
import tw.iamreal.app.core.androidProofFiles

/** Runs one proof in the fake app's process, through its Android JNI library. */
class ProofRandomness : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    override fun onStart() {
        val result = Bundle()
        val code = try {
            val fixture = JSONObject(targetContext.filesDir.resolve("proof-randomness.json").readText())
            targetContext.filesDir.resolve("proof-randomness.proof").writeBytes(makeProof(fixture))
            result.putInt("pid", Process.myPid())
            Activity.RESULT_OK
        } catch (error: Exception) {
            result.putString("error", error.stackTraceToString())
            Activity.RESULT_CANCELED
        }
        finish(code, result)
    }

    private fun makeProof(fixture: JSONObject): ByteArray {
        fun text(key: String) = fixture.getString(key).encodeToByteArray()
        fun bytes(key: String) = Base64.decode(fixture.getString(key), Base64.DEFAULT)
        fun passed(result: ByteArray) {
            val json = result.decodeToString()
            check(JSONObject(json).optBoolean("ok")) { json }
        }

        val session = TestingCore.sessionOpen(text("issuers"))
        try {
            val now = fixture.getLong("now")
            DeviceCore.sessionAddCertificate(session, bytes("certificate"))
            passed(DeviceCore.sessionCheckCertificates(session, now))
            passed(DeviceCore.sessionChooseCrl(session, text("index")))
            passed(DeviceCore.sessionCheckCrl(session, bytes("crl"), text("config"), null))
            DeviceCore.sessionBuildTree(session)

            DeviceCore.cleanProofCache(targetContext.cacheDir)
            val files = androidProofFiles(targetContext, fixture.getString("issuer"))
            DeviceCore.sessionCheckArtifacts(session, files)
            val challenge = text("challenge")
            passed(DeviceCore.sessionCheckChallenge(session, now, challenge))
            val request = JSONObject(DeviceCore.sessionRecordsRequest(
                session, files, androidProofBudget(targetContext), text("accounts"), challenge,
                bytes("scope_signature"), bytes("declaration_code_signature"),
            ).decodeToString())
            check(request.getString("smt_root") == fixture.getString("root"))
            check(request.getString("circuit") == fixture.getString("circuit_id"))
            return Base64.decode(request.getString("proof"), Base64.DEFAULT)
        } finally {
            DeviceCore.sessionClose(session)
        }
    }
}
