package tw.iamreal.app.faces

import org.json.JSONException
import org.json.JSONObject

/**
 * A face of the list (docs/api/card-proof.md, `GET /api/v1/faces`): its code, its name and credit as the card page
 * writes them, where the credit leads (an `https:` address, or null), and the path on the site of its thumbnail.
 */
data class Face(
    val code: String,
    val name: String,
    val credit: String,
    val creditUrl: String?,
    val thumbnail: String,
    val designerSeesUse: Boolean = false,
    val designer: String? = null,
)

/** A category of the page of faces: its name, and its faces in the order they are shown. */
data class Category(val code: String, val name: String, val faces: List<Face>)

/**
 * The list of faces as the server gives it, for the two screens of choosing one (design/copy/card-proof.md, "你的島民證明和卡面"):
 * its categories, in the server's order. Which faces and categories there
 * are is the server's to say (#736, 定了的, 20): the app decides nothing with it.
 */
class FaceList(val faces: List<Face>, val categories: List<Category>) {
    fun face(code: String): Face? = faces.firstOrNull { it.code == code }

    companion object {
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
            val list = answer.getJSONArray("faces")
            val faces = (0 until list.length()).mapNotNull { i ->
                val f = list.getJSONObject(i)
                val code = f.getString("code")
                val thumbnail = f.getString("thumbnail")
                val url = if (f.isNull("credit_url")) null else f.getString("credit_url").takeIf { it.startsWith("https://") }
                if (!CODE.matches(code) || !thumbnail.startsWith("/face-img/") || ".." in thumbnail) null
                else Face(
                    code, f.getString("name"), f.getString("credit"), url, thumbnail,
                    designerSeesUse = f.opt("designer_sees_use") == true,
                    designer = (f.opt("designer") as? String)?.takeIf(DESIGNER::matches),
                )
            }
            val byCode = faces.associateBy { it.code }
            val codes = { a: org.json.JSONArray -> (0 until a.length()).mapNotNull { byCode[a.getString(it)] } }
            val groups = answer.getJSONArray("categories")
            val categories = (0 until groups.length()).map { groups.getJSONObject(it) }
                .map { Category(it.getString("code"), it.getString("name"), codes(it.getJSONArray("faces"))) }
                .filter { it.faces.isNotEmpty() }
            FaceList(faces, categories)
        } catch (e: JSONException) {
            null
        }
    }
}
