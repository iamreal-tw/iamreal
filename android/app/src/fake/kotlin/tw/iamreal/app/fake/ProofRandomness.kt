package tw.iamreal.app.fake

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.os.Process
import android.util.Base64
import org.json.JSONObject
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.TestingCore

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
        fun bundled(name: String) = targetContext.assets.open(name).use { it.readBytes() }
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

            val circuit = fixture.getString("circuit")
            val bytecode = bundled("$circuit.json")
            val key = bundled("$circuit.vk")
            val g1 = bundled("bn254_g1_compressed_2p18.dat")
            val g2 = bundled("bn254_g2.dat")
            DeviceCore.sessionCheckArtifacts(session, bytecode, key, g1, g2)
            val challenge = text("challenge")
            passed(DeviceCore.sessionCheckChallenge(session, now, challenge))
            val request = JSONObject(DeviceCore.sessionRecordsRequest(
                session, bytecode, key, g1, g2, text("accounts"), challenge,
                bytes("scope_signature"), bytes("declaration_code_signature"),
            ).decodeToString())
            check(request.getString("smt_root") == fixture.getString("root"))
            return Base64.decode(request.getString("proof"), Base64.DEFAULT)
        } finally {
            DeviceCore.sessionClose(session)
        }
    }
}
