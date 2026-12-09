package tw.iamreal.app.core

import java.io.File
import java.nio.channels.FileChannel

internal fun testProofFiles(issuer: String, cache: File): ProofFiles =
    ProofFiles.load(issuer, cache) { name ->
        File(System.getProperty("iamreal.bundled"), name).inputStream().use {
            it.channel.map(FileChannel.MapMode.READ_ONLY, 0, it.channel.size())
        }
    }
