package tw.iamreal.app.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import tw.iamreal.app.backend.OwnerDisplay
import tw.iamreal.app.home.ProofDisplay

/** Results stay with the current proof so the confirmation can reuse the signing screen's lookup. */
internal class OwnerDisplayLookup(private val scope: CoroutineScope, private val load: (String) -> OwnerDisplay) {
    private val results = mutableStateMapOf<String, OwnerDisplay?>()

    fun result(account: String): OwnerDisplay? = results[account]

    fun pending(account: String?): Boolean = account != null && results[account] == null

    fun lookup(account: String, retry: Boolean = false) {
        if (results.containsKey(account) && !(retry && results[account] == OwnerDisplay.Unavailable)) return
        results[account] = null
        scope.launch { results[account] = withContext(Dispatchers.IO) { load(account) } }
    }
}

@Composable
internal fun rememberOwnerDisplay(m: Model): OwnerDisplayLookup {
    val scope = rememberCoroutineScope()
    return remember(m.displayAttempt) { OwnerDisplayLookup(scope, m::accountDisplay) }
}

internal fun beforeDisplayNotice(setting: OwnerDisplay?, scopedId: String?): String? = when (setting) {
    null, OwnerDisplay.Unset -> null
    OwnerDisplay.None -> "display_stop.before_hidden"
    OwnerDisplay.Unavailable -> "display_stop.before_unavailable"
    is OwnerDisplay.Only -> when {
        scopedId == null || setting.visibleCard == null -> "display_stop.before_selection_unknown"
        scopedId == setting.visibleCard -> null
        else -> "display_stop.before_hidden"
    }
}

@Composable
internal fun BeforeDisplayNotice(m: Model, lookup: OwnerDisplayLookup) {
    val account = m.displayAccount ?: return
    LaunchedEffect(lookup, account) { lookup.lookup(account) }
    val setting = lookup.result(account)
    val key = beforeDisplayNotice(setting, m.status?.card?.scopedId) ?: return
    val unavailable = setting == OwnerDisplay.Unavailable
    DisplayNotice(m.copy, key, "before-display-stop")
    if (unavailable) Button(m.copy.say("progress.retry"), Modifier.testTag("before-display-retry")) { lookup.lookup(account, retry = true) }
    else Small(m.copy.say("display_stop.replacement_card"))
}

internal val ProofDisplay.noticeKey: String?
    get() = when (this) {
        ProofDisplay.ACCOUNT_OWNER -> "display_stop.owner_hidden"
        ProofDisplay.REDACTED -> "display_stop.redacted"
        ProofDisplay.OTHER -> "display_stop.other_hidden"
        ProofDisplay.UNAVAILABLE -> "display_stop.after_unavailable"
        ProofDisplay.PENDING -> null
    }

@Composable
internal fun KeptDisplayNotice(m: Model, outside: Outside) {
    val key = m.keptDisplay?.noticeKey ?: return
    DisplayNotice(m.copy, key, "kept-display-stop")
    when (m.keptDisplay) {
        ProofDisplay.ACCOUNT_OWNER -> Small(m.copy.say("display_stop.replacement_card"))
        ProofDisplay.OTHER -> {
            val terms = m.copy.say("display_stop.terms")
            LinkInSentence(terms, terms, "display-terms", small = true) { outside.open("${m.site}/terms#display") }
        }
        ProofDisplay.UNAVAILABLE -> Button(m.copy.say("progress.retry"), Modifier.testTag("kept-display-retry"), enabled = !m.refreshing) { m.refreshKept() }
        null, ProofDisplay.PENDING, ProofDisplay.REDACTED -> {}
    }
}

@Composable
private fun DisplayNotice(copy: Copy, key: String, tag: String) {
    Problem(copy.say(key), Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }.testTag(tag))
}
