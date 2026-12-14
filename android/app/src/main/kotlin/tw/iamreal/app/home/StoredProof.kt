package tw.iamreal.app.home

import android.content.Context
import java.io.File

/**
 * The island proof the phone keeps ([KeptProofs]), in the app's own storage: its values in the preferences
 * `island_proof`, its image in the file `island_proof_card.png` of the app's files, and, only while the preferences
 * could not be written to hide the card, the reason alone in `island_proof_stop` (#1305). All are left out of the system's
 * backups with everything of the app (AndroidManifest.xml: `allowBackup="false"`, res/xml/data_extraction_rules.xml):
 * otherwise a backup made before the phone forgot it would bring it back. Forgotten, none is left.
 */
internal class StoredProof(private val context: Context) : KeptStorage {
    private val preferences get() = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
    private val file = File(context.filesDir, IMAGE)

    override fun read(): Map<String, String> = preferences.all.mapNotNull { (k, v) -> (v as? String)?.let { k to it } }.toMap()

    override fun write(values: Map<String, String>) {
        if (values.isEmpty()) {
            if (!context.deleteSharedPreferences(NAME)) throw java.io.IOException("the kept proof could not be removed")
            return
        }
        val edit = preferences.edit().clear()
        for ((k, v) in values) edit.putString(k, v)
        if (!edit.commit()) throw java.io.IOException("the kept proof could not be saved")
    }

    override fun readImage(): ByteArray? = if (file.isFile) file.readBytes() else null

    override fun writeImage(bytes: ByteArray?) {
        val part = File(context.filesDir, "$IMAGE.part")
        if (bytes == null) {
            for (old in listOf(part, file)) {
                if (old.exists() && !old.delete()) throw java.io.IOException("the kept image could not be removed")
            }
            return
        }
        // Written beside it and moved over it: an image cut short is never the one read.
        part.writeBytes(bytes)
        if (!part.renameTo(file)) {
            part.delete()
            throw java.io.IOException("the card's image was not moved into place")
        }
    }

    private val stop = File(context.filesDir, STOP)

    override fun readUnfinishedStop(): String? = try {
        if (stop.isFile) stop.readText() else null
    } catch (_: java.io.IOException) {
        null
    }

    override fun writeUnfinishedStop(stop: String?) {
        if (stop == null) {
            if (this.stop.exists() && !this.stop.delete()) throw java.io.IOException("the unfinished stop could not be removed")
            return
        }
        this.stop.writeText(stop)
    }

    private companion object {
        const val NAME = "island_proof"
        const val IMAGE = "island_proof_card.png"
        const val STOP = "island_proof_stop"
    }
}
