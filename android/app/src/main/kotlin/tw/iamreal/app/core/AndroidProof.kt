package tw.iamreal.app.core

import android.app.ActivityManager
import android.content.Context
import java.nio.channels.FileChannel

internal fun androidProofBudget(context: Context): ProofBudget {
    val manager = context.getSystemService(ActivityManager::class.java) ?: return ProofBudget()
    val memory = ActivityManager.MemoryInfo()
    manager.getMemoryInfo(memory)
    // Reserve the system's low-memory threshold. This is an estimate of native
    // memory headroom, separate from the runtime's Java heap limit.
    val available = if (memory.lowMemory) 0 else (memory.availMem - memory.threshold).coerceAtLeast(0)
    return ProofBudget(available, Runtime.getRuntime().availableProcessors())
}


internal fun androidProofFiles(context: Context, issuer: String): ProofFiles =
    ProofFiles.load(issuer, context.cacheDir) { name ->
        context.assets.openFd(name).use { asset ->
            asset.createInputStream().use { stream ->
                stream.channel.map(FileChannel.MapMode.READ_ONLY, asset.startOffset, asset.length)
            }
        }
    }
