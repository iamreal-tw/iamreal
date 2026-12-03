package tw.iamreal.app.faces

import tw.iamreal.app.backend.ServerException

/**
 * The list of faces as the server last gave it (docs/api/card-proof.md, `faces`), the same for every card: asked for with
 * nothing of the card, kept in memory for [FRESH_MS], so that it can be asked for before 你的島民證明 is there (#880).
 */
class FaceLists(private val server: FaceServer, private val now: () -> Long) {
    private var list: FaceList? = null
    private var at = 0L

    /** The list, asked for unless it is fresh; null when it could not be had. Blocks on the server, and on another thread asking for it already. */
    @Synchronized
    fun get(): FaceList? {
        list?.let { if (now() - at in 0 until FRESH_MS) return it }
        list = try {
            FaceList.read(server.faces())
        } catch (e: ServerException) {
            null
        }
        at = now()
        return list
    }

    companion object {
        /** As long as the server lets a cache keep it (`Cache-Control: max-age`). */
        const val FRESH_MS = 5 * 60_000L
    }
}
