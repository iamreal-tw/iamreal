package tw.iamreal.app.backend

import org.json.JSONException
import org.json.JSONObject

/** The public setting returned by `account-display`. */
sealed interface OwnerDisplay {
    data object Unset : OwnerDisplay
    data object None : OwnerDisplay
    data class Only(val visibleCard: String?) : OwnerDisplay
    data object Unavailable : OwnerDisplay

    companion object {
        private val scopedId = Regex("[0-9A-HJKMNP-TV-Z]{51}[0G]")

        fun read(body: ByteArray): OwnerDisplay = try {
            val answer = JSONObject(body.toString(Charsets.UTF_8))
            when (answer.get("selection")) {
                JSONObject.NULL -> Unset
                "none" -> None
                "only" -> when (val card = answer.get("visible_card")) {
                    JSONObject.NULL -> Only(null)
                    is String -> if (scopedId.matches(card)) Only(card) else Unavailable
                    else -> Unavailable
                }
                else -> Unavailable
            }
        } catch (_: JSONException) {
            Unavailable
        }
    }
}
