package tw.iamreal.app.core

import java.io.File
import java.io.IOException
import java.nio.ByteBuffer

/** The two files the installer carries for one issuer, and where its public proving key may be unpacked. */
class ProofFiles(
    val witnessData: ByteBuffer,
    val compressedKey: ByteBuffer,
    val keySize: Int,
    val cacheDirectory: File,
) {
    companion object {
        fun load(issuer: String, cacheDirectory: File, bundled: (String) -> ByteBuffer): ProofFiles {
            val (bits, keySize) = when (issuer) {
                "G2" -> 2048 to 507_637_274
                "G3" -> 4096 to 618_502_234
                else -> throw DeviceCoreException(DeviceCoreException.INPUT)
            }
            val name = "card_proof_rs$bits"
            return try {
                ProofFiles(bundled("$name.dat"), bundled("$name.proving.key.gzip"), keySize, cacheDirectory)
            } catch (_: IOException) {
                throw DeviceCoreException(DeviceCoreException.INPUT)
            }
        }
    }
}

/** The core chooses its thread count from this estimate before making a proof. */
data class ProofBudget(val availableBytes: Long = 0, val availableCpus: Int = 0)
