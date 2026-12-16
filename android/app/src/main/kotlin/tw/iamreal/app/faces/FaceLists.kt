package tw.iamreal.app.faces

import tw.iamreal.app.backend.ServerException

/**
 * The public catalogs (docs/api/card-proof.md), asked for without card data and kept in memory for [FRESH_MS].
 * Each has its own lock, so waiting for the optional catalog cannot hold up the ordinary list.
 */
class FaceLists(server: FaceServer, now: () -> Long) {
    private val ordinary = Catalog(now) { FaceList.read(server.faces()) }
    private val limited = Catalog(now) {
        try {
            FaceList.readLimited(server.limitedFaces())
        } catch (e: ServerException) {
            // Sites from before the limited catalog have no such faces.
            if (e.status == 404) emptyList() else throw e
        }
    }

    /** The ordinary list, asked for unless it is fresh; null when it could not be had. */
    fun get(): FaceList? = ordinary.get()

    internal fun limited(): List<LimitedFace>? = limited.get()

    private class Catalog<T>(private val now: () -> Long, private val load: () -> T?) {
        private var value: T? = null
        private var at = 0L

        @Synchronized
        fun get(): T? {
            value?.let { if (now() - at in 0 until FRESH_MS) return it }
            value = try {
                load()
            } catch (e: ServerException) {
                null
            }
            at = now()
            return value
        }
    }

    companion object {
        /** As long as the server lets a cache keep it (`Cache-Control: max-age`). */
        const val FRESH_MS = 5 * 60_000L
    }
}
