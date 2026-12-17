package tw.iamreal.app.faces

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * A face of the list (docs/api/card-proof.md, `GET /api/v1/faces`): its code, its name and credit as the card page
 * writes them, the path on the site of its thumbnail, and the designer's public ID.
 */
data class Face(
    val code: String,
    val name: String,
    val credit: String,
    val thumbnail: String,
    val designerSeesUse: Boolean = false,
    val designer: String? = "official",
)

/**
 * A category of the page of faces: its name, and its faces in the order they are shown. The limited category has the
 * greatest [limit] of its faces' (`max_ordinal`), and the line under its name ([note]) that says it.
 */
data class Category(val code: String, val name: String, val faces: List<Face>, val limit: Long? = null, val note: String? = null)

internal data class LimitedFace(val face: Face, val maxOrdinal: Long) {
    fun appliesTo(ordinal: Long?): Boolean = ordinal != null && ordinal in 1..maxOrdinal
}

/** The faces, categories and recommendations in the server's order. */
class FaceList(val faces: List<Face>, val categories: List<Category>, val row: List<Face> = emptyList()) {
    fun face(code: String): Face? = faces.firstOrNull { it.code == code }

    /**
     * The recommendation page and the limited category are local to the picker: the limited one after 熱門 and 新上架, before the
     * others (#1918).
     */
    internal fun withLimited(eligible: List<LimitedFace>): FaceList {
        if (eligible.isEmpty()) return this
        val limited = eligible.map { it.face }
        val recommended = limited + row
        val (leading, rest) = categories.partition { it.code in LEADING }
        return FaceList(
            faces + limited,
            listOf(Category(RECOMMENDED, "", recommended)) + leading +
                Category(LIMITED, "", limited, limit = eligible.maxOf { it.maxOrdinal }) + rest,
            recommended,
        )
    }

    companion object {
        // The leading colon keeps the local keys distinct from server category codes.
        internal const val RECOMMENDED = ":recommended"
        internal const val LIMITED = ":limited"

        /** The server's 熱門 and 新上架 (design/copy/faces.md), which come before the limited category. */
        private val LEADING = setOf("popular", "new-listings")

        /** A face ID (spec/scope.md, "Face ID"). */
        internal val CODE = Regex("[a-z0-9](?:[a-z0-9-]{0,9}[a-z0-9])?")
        private val DESIGNER = Regex("official|ds-[a-z0-9]{8}")

        /**
         * The answer of `GET /api/v1/faces`; null when it cannot be read. A face whose code or thumbnail is not in its format is
         * left out, and so is a code of a category that names no face of the list, and a category left with none. A
         * field the app does not use is ignored.
         */
        fun read(body: ByteArray): FaceList? = try {
            val answer = JSONObject(String(body, Charsets.UTF_8))
            val faces = answer.getJSONArray("faces").objects().mapNotNull(::readFace)
            val byCode = faces.associateBy { it.code }
            val codes = { a: JSONArray -> (0 until a.length()).mapNotNull { byCode[a.getString(it)] } }
            val groups = answer.getJSONArray("categories")
            val categories = (0 until groups.length()).map { groups.getJSONObject(it) }
                .map { Category(it.getString("code"), it.getString("name"), codes(it.getJSONArray("faces"))) }
                .filter { it.faces.isNotEmpty() }
            FaceList(faces, categories, answer.optJSONArray("row")?.let(codes).orEmpty())
        } catch (e: JSONException) {
            null
        }

        internal fun readLimited(body: ByteArray): List<LimitedFace>? = try {
            JSONObject(String(body, Charsets.UTF_8)).getJSONArray("faces").objects().mapNotNull { entry ->
                val max = when (val value = entry.opt("max_ordinal")) {
                    is Int -> value.toLong()
                    is Long -> value
                    else -> null
                }
                val face = readFace(entry)
                if (max != null && max > 0 && face != null) LimitedFace(face, max) else null
            }
        } catch (e: JSONException) {
            null
        }

        private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }

        private fun readFace(entry: JSONObject): Face? {
            val code = entry.getString("code")
            val thumbnail = entry.getString("thumbnail")
            if (!CODE.matches(code) || !thumbnail.startsWith("/face-img/") || ".." in thumbnail) return null
            return Face(
                code, entry.getString("name"), entry.getString("credit"), thumbnail,
                designerSeesUse = entry.opt("designer_sees_use") == true,
                designer = if (entry.isNull("designer")) "official" else (entry.opt("designer") as? String)?.takeIf(DESIGNER::matches),
            )
        }
    }
}
