package tw.iamreal.app.ui

import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.flow.Stop

/** The note beneath the submission row while it is in progress. */
internal fun submissionDetail(copy: Copy, state: ItemState, isSubmission: Boolean, note: SubmissionNote = SubmissionNote.VERIFYING): String? =
    if (isSubmission && state == ItemState.NOW) copy.say(note.key) else null

/**
 * Which sentence of the copy a screen shows (design/copy/card-proof.md,
 * the parts marked app and the shared ones): for each reason a card proof
 * stopped, for each row of the card's list, for the list to be signed and
 * for what was recorded. The same choices as web/src/ui/messages.ts, with
 * the app's sentences where the copy has them.
 *
 * Where the copy says the app's sentence is not written yet, there is none
 * here: the screen shows that it stopped (common.halted) and nothing more.
 */
internal class Messages(private val c: Copy) {
    /**
     * Where a stop is shown: the sentences differ by the step. [READ] is before the card has signed
     * (感應卡片, and the start); [PIN] another tap with a PIN typed again that was cancelled; [AGAIN] another tap, for another list than the
     * one the card signed: its sentences are step 5's (design/copy/card-proof.md, "app：每個畫面").
     */
    enum class At { READ, PIN, AGAIN, DECLARE }

    /**
     * The sentence for a stop, or null where the copy has none for the app. [newCardInSettings]: the settings have 我換了新的自然人憑證,
     * and what is going on is not that: an expired card says to go there.
     */
    fun stop(stop: Stop, at: At, newCardInSettings: Boolean = false): String? = when (stop.code) {
        "unknown_redacted_platform" -> c.say("accounts.redacted_unknown")
        "card" -> when (stop.values["reason"]) {
            // Android's own sentences where a card is looked for on the phone's back: moving it is how it is found, and it is kept
            // still only once the screen says it is being read (design/copy/card-proof.md, the rule for Android, "app：感應的面板").
            CardException.Reason.NO_TAP.name ->
                listOf("app_stops.no_tap_android", "app_stops.no_tap_expired", "app_stops.no_tap_before_2017_08", "app_stops.no_tap_from_2020_12")
                    .joinToString("\n") { c.say(it) }
            // The confirmation has no tap (#949).
            CardException.Reason.DROPPED.name -> when (at) {
                At.READ -> if (stop.values["pin_accepted"] == "true") c.say("app_stops.dropped_pin_kept") else c.say("app_stops.read_dropped_android")
                At.AGAIN -> c.say("app_stops.dropped")
                else -> c.say("app_stops.dropped_pin_kept")
            }
            CardException.Reason.PIN_MAYBE_SENT.name -> c.say("app_stops.pin_maybe_received")
            // A PIN the card refused is said on the home screen ([pinRefused]).
            CardException.Reason.PIN_INCORRECT.name -> null
            CardException.Reason.LOCKED.name -> c.say("stops.card_locked")
            CardException.Reason.NFC_OFF.name -> c.say("app_stops.nfc_off_tap")
            CardException.Reason.CHANNEL.name -> c.say("app_stops.channel")
            CardException.Reason.FIRST_GENERATION.name -> c.say("app_stops.first_generation")
            // Cancelling a panel says nothing, but that of another tap.
            CardException.Reason.CANCELLED.name -> if (at == At.AGAIN) c.say("app_stops.tap_cancelled") else null
            else -> null
        }
        "other_card" -> if (at == At.AGAIN) c.say("app_stops.other_card_declare") else c.say("app_stops.other_card")
        "certificate" -> when (stop.values["problem"]) {
            "expired" -> stop.values["date"]?.let { c.say("stops.expired", "expiry_date" to it) + if (newCardInSettings) "\n" + c.say("app_new_card.expired") else "" }
            "not_yet_valid" -> stop.values["date"]?.let { c.say("stops.not_yet_valid", "valid_from" to it) }
            "not_citizen_primary" -> c.say("stops.not_citizen_primary")
            "unsupported_format" -> c.say("stops.unsupported_format")
            "unknown_issuer" -> c.say("stops.unknown_issuer")
            "no_certificate" -> c.say("app_stops.no_certificate")
            else -> null
        }
        "crl" -> when (stop.values["code"]) {
            "crl_stale" -> c.say("stops.crl_stale", "crl_days" to stop.values.getValue("days"))
            "crl_rollback" -> c.say("app_stops.crl_rollback")
            else -> c.say("stops.crl_unavailable", "code" to stop.values.getValue("code"))
        }
        "revoked" -> c.say("stops.revoked")
        "server" -> if (stop.tooMany) {
            // Too many people (429, or 503 `busy`; ADR-0026): the same request can be sent again, the card not held to the phone again.
            c.say("stops.too_many")
        } else when (val code = stop.values.getValue("code")) {
            "network" -> if (at == At.DECLARE && stop.values["submitting"] == "true") c.say("stops.submit_failed") else c.say("stops.server_unreadable", "code" to code)
            "crl_stale" -> c.say("stops.server_crl_stale")
            // The server's limit as the card's state had it; without it, no sentence.
            "daily_limit" -> stop.values["records_per_day"]?.let { c.say("stops.daily_limit", "daily_limit" to it) }
            // The server takes no card proof for now (docs/api/card-proof.md, `paused`): not a failure to send again.
            "account_redacted" -> c.say("stops.account_redacted")
            "paused" -> c.say(if (stop.values["pause_reason"] == "proof_untrusted") "stops.paused_proof_untrusted" else "stops.paused")
            // The app's sentences for these three are not written yet.
            "challenge_unknown", "switch_limit", "empty" -> null
            // A record was accepted for this card proof's challenge: it may be public.
            "challenge_used" -> c.say("stops.challenge_used", "code" to code)
            in REJECTED -> c.say("stops.rejected", "code" to code)
            else -> c.say("stops.server_unreadable", "code" to code)
        }
        "date_mismatch" -> c.say("app_stops.date_mismatch")
        else -> null
    }

    /**
     * Above the home screen after a PIN the card refused, which ended the card proof (design/copy/card-proof.md, "PIN 碼不正確之後"):
     * that nothing was made public, whose card it is, the tries the card says are left, and what to do. [name]: the card's, masked
     * ([CardProof.maskedName]); no line of it when it is empty. A card this PIN locked says so; null for any other stop, a card
     * that was locked before among them.
     */
    fun pinRefused(stop: Stop, name: String): List<String>? {
        if (stop.code != "card") return null
        val whose = if (name.isEmpty()) null else c.say("app_before.whose_card", "name" to name)
        val left = stop.values["tries_left"]
        return when (stop.values["reason"]) {
            CardException.Reason.PIN_INCORRECT.name -> listOfNotNull(
                c.say("read.pin_incorrect"),
                whose,
                c.say(
                    when (left) {
                        "2" -> "read.pin_tries_2"
                        "1" -> "read.pin_tries_1"
                        else -> "read.pin_tries_unknown"
                    },
                ),
                c.say("app_before.pin_restart"),
            )
            CardException.Reason.LOCKED.name -> if (left == "0") listOfNotNull(c.say("app_before.pin_locked"), whose, c.say("app_before.pin_unlock")) else null
            else -> null
        }
    }

    /** The format hint of a platform (card-proof.json, `formats`), or the general sentence. */
    fun formatHint(platform: String): String =
        Platforms.of(platform)?.formatHint?.takeIf { c.has("formats.$it") }?.let { c.say("formats.$it") } ?: c.say("accounts.format_no_hint")

    /** The one platform's name when the screens speak of one platform (card-proof.md, "只有一個平台時"); null otherwise. */
    fun onePlatform(status: CardProof.Status): String? =
        if (status.tablePlatforms.size == 1 && status.slots.all { it.known }) Platforms.of(status.tablePlatforms[0])?.name else null

    /** Step 1's sentences of a proof that lists several accounts (before.one_proof, before.listed_together): only when the app knows more than one platform. */
    fun beforeSeveral(): List<String> = if (Platforms.known.size == 1) emptyList() else listOf(c.say("before.one_proof"), c.say("before.listed_together"))

    // Step 4 ---------------------------------------------------------------------------

    /** A row of step 4 with a field, or shown as it is. */
    class AccountRow(
        val platform: String,
        /** The app's name for the platform; its ID for one the app does not know. */
        val name: String,
        /** What the screen writes before the account (`@`); "" for a platform the app does not know. */
        val prefix: String,
        /** What the field starts with: the account the row holds now, or "". */
        val current: String,
        /** A field to type in, with app_accounts.preview beside it; false for a platform the app does not know (kept as it is), and on a day with 3 records. */
        val editable: Boolean,
        /** The lines under the row ("每一列下面的那一行"). */
        val lines: List<String>,
    )

    /** Step 4 as it opens: [FillView] or [DeclaredView]. */
    sealed class AccountsView {
        abstract val title: String
    }

    /** Rows to fill: the card declares nothing, or (several platforms) the list opened with accounts.edit_list. */
    class FillView(
        override val title: String,
        /** The lines above the rows. */
        val lead: List<String>,
        val rows: List<AccountRow>,
        /** The lines below the rows, before the button. */
        val notes: List<String>,
        /** 3 records of the card today: the rows as they are, this sentence, and accounts.restart only. */
        val dailyLimit: String?,
        /** Opened with accounts.edit_list: 上一步 goes back to what the card declares. */
        val editList: Boolean,
    ) : AccountsView()

    /** An account the card declares now: `name` null where the screens speak of one platform. */
    class Declared(val platform: String, val name: String?, val account: String)

    /** The card declares accounts: what it declares, accounts.refresh, and the other actions. */
    class DeclaredView(
        override val title: String,
        val declaredNow: String,
        val current: List<Declared>,
        /** accounts.last_proof, or accounts.last_proof_today. */
        val last: String?,
        val refresh: String,
        val refreshNote: String,
        /** accounts.switch: one platform, not on a day with 3 records. */
        val switchAccount: String?,
        /** accounts.withdraw, naming the account: one platform, not on a day with 3 records. */
        val withdraw: String?,
        /** accounts.edit_list in place of the two: several platforms, not on a day with 3 records. */
        val editList: String?,
        /** 3 records of the card today: the accounts as they are, this sentence, and accounts.restart only. */
        val dailyLimit: String?,
    ) : AccountsView()

    /** Step 4 opened with 停用 @alice 的島民證明 of the settings (one platform, the card declares an account): what it declares, as [DeclaredView], and that action only. */
    class WithdrawView(
        val title: String,
        val declaredNow: String,
        val current: List<Declared>,
        val last: String?,
        /** accounts.withdraw, naming the account the card declares: not the one the phone keeps. */
        val withdraw: String,
    )

    /** Step 4 after accounts.switch (one platform, the card declares an account). */
    class SwitchView(
        val title: String,
        /** accounts.declared_inline, unless a refused submission led to the switch. */
        val intro: String?,
        /** accounts.switch above the field; null without a field. */
        val heading: String?,
        /** The field, empty; null when no switch is left. */
        val row: AccountRow?,
        /** Below the field: what changing it does and what it uses up; or that no switch is left. */
        val cost: String,
        /** accounts.preview_note_single_counted; null without a field. */
        val previewNote: String?,
        /** 上一步: back to what the card declares. */
        val back: String,
    )

    /** The account typed before the PIN ("你的帳號（輸入 PIN 之前）"): nothing of the card's state, which is not known yet. */
    class BeforeView(
        val title: String,
        /** accounts.fill_one_single of a first island proof; for another account, the one now (app_sign.switch_now). */
        val lead: String?,
        /** accounts.switch above the field, for another account when the one now is not known. */
        val heading: String?,
        val row: AccountRow,
        val notes: List<String>,
    )

    /** [switch]: opened for another account (改成別的帳號) than [now], as the screens write it; otherwise for a first island proof. */
    fun beforeView(switch: Boolean, now: String?): BeforeView {
        val p = Platforms.THREADS
        return BeforeView(
            title = accountsTitle(p.name),
            lead = if (switch) now?.let { c.say("app_sign.switch_now", "account" to it) } else c.say("accounts.fill_one_single", "platform" to p.name),
            heading = if (switch && now == null) c.say("accounts.switch") else null,
            row = AccountRow(p.platform, p.name, p.prefix, "", editable = true, lines = emptyList()),
            notes = listOf(previewNote(p.name, counted = false)) + if (switch) listOf(c.say("app_accounts.switches_later")) else emptyList(),
        )
    }

    private fun accountsTitle(single: String?): String = if (single != null) c.say("accounts.title_single", "platform" to single) else c.say("accounts.title")

    /**
     * The sentence under the fields about the preview, naming the platform (the app knows Threads alone). With the switches a typo
     * costs, unless the screen already says how many are left (`counted`; card-proof.md, step 4).
     */
    private fun previewNote(single: String?, counted: Boolean): String =
        c.say(if (counted) "accounts.preview_note_single_counted" else "accounts.preview_note_single", "platform" to (single ?: Platforms.THREADS.name))

    private fun row(slot: CardProof.Slot, daily: Boolean, lines: Boolean, current: String = slot.current ?: ""): AccountRow {
        val p = if (slot.known) Platforms.of(slot.platform) else null
        return AccountRow(
            platform = slot.platform,
            name = p?.name ?: slot.platform,
            prefix = p?.prefix ?: "",
            current = current,
            editable = p != null && !daily,
            lines = if (daily || !lines) emptyList() else rowLines(slot),
        )
    }

    private fun previewNotes(rows: List<AccountRow>, single: String?, counted: Boolean): List<String> =
        if (rows.any { it.editable }) listOf(previewNote(single, counted)) else emptyList()

    /** The card is at the server's limit of a day ("今天已經到了一天的上限"): the sentence, with that limit. */
    fun dailyLimit(status: CardProof.Status): String = c.say("stops.daily_limit", "daily_limit" to status.recordsPerDay)

    /** Step 4 as it opens ("4. 你的帳號"): rows to fill when the card declares nothing; what it declares and the actions when it does. */
    fun accountsView(status: CardProof.Status): AccountsView {
        val daily = status.dailyLimit
        val single = onePlatform(status)
        val dailyLimit = if (daily) dailyLimit(status) else null
        val declared = status.slots.filter { it.current != null }
        if (declared.isNotEmpty()) {
            val current = declared.map {
                val name = if (it.known) Platforms.of(it.platform)?.name ?: it.platform else it.platform
                Declared(it.platform, if (single != null) null else name, if (it.known) Platforms.handle(it.platform, it.current!!) else it.current!!)
            }
            val days = status.daysSince
            val only = if (single != null && !daily) current[0] else null
            return DeclaredView(
                title = accountsTitle(single),
                declaredNow = c.say("accounts.declared_now"),
                current = current,
                last = days?.let { if (it == 0) c.say("accounts.last_proof_today") else c.say("accounts.last_proof", "days_ago" to it) },
                refresh = c.say("accounts.refresh"),
                refreshNote = c.say("accounts.refresh_note"),
                switchAccount = only?.let { c.say("accounts.switch") },
                withdraw = only?.let { c.say("accounts.withdraw", "account" to it.account) },
                editList = if (single == null && !daily) c.say("accounts.edit_list") else null,
                dailyLimit = dailyLimit,
            )
        }
        // Nothing declared now. One platform: no line under a row never declared, and no rules of switching.
        val never = status.lastCardProof == null
        val rows = status.slots.map { row(it, daily, lines = single == null || !never) }
        val rules = when {
            single != null -> emptyList()
            never -> listOf(c.say("accounts.one_per_platform") + c.say("accounts.switches_limited"))
            else -> listOf(c.say("accounts.how_change") + c.say("accounts.switches_limited"))
        }
        return FillView(
            title = accountsTitle(single),
            lead = listOf(if (never) c.say("accounts.none_yet") else c.say("accounts.nothing_now"), if (single != null) c.say("accounts.fill_one_single", "platform" to single) else c.say("accounts.fill_one")),
            rows = rows,
            // A row never declared on one platform says no count: the full sentence.
            notes = if (daily) emptyList() else rules + previewNotes(rows, single, counted = single == null || !never),
            dailyLimit = dailyLimit,
            editList = false,
        )
    }

    /** Step 4 after accounts.edit_list (several platforms): one row per platform, each changed on its own. */
    fun editListView(status: CardProof.Status): FillView {
        val single = onePlatform(status)
        val rows = status.slots.map { row(it, daily = false, lines = true) }
        return FillView(
            title = accountsTitle(single),
            lead = listOf(c.say("accounts.current")),
            rows = rows,
            notes = listOf(c.say("accounts.how_change") + c.say("accounts.switches_limited")) + previewNotes(rows, single, counted = true),
            dailyLimit = null,
            editList = true,
        )
    }

    /** The row accounts.switch changes: the one account of a card on one platform; null when it declares none. */
    fun switchSlot(status: CardProof.Status): CardProof.Slot? = status.slots.firstOrNull { it.known && it.current != null }

    /** Step 4 opened with 停用 @alice 的島民證明 of the settings; null where the card's screen does not offer it (no account, several platforms, 3 records today). */
    fun withdrawView(status: CardProof.Status): WithdrawView? {
        val view = accountsView(status) as? DeclaredView ?: return null
        return WithdrawView(view.title, view.declaredNow, view.current, view.last, view.withdraw ?: return null)
    }

    /** Step 4 after accounts.switch (one platform): the account now, a field for another, and what it costs. Only for a card [switchSlot] has a row of. */
    fun switchView(status: CardProof.Status, hideCurrent: Boolean = false): SwitchView {
        val single = onePlatform(status)
        val slot = switchSlot(status)!!
        val now = Platforms.handle(slot.platform, slot.current!!)
        val title = accountsTitle(single)
        val intro = if (hideCurrent) null else c.say("accounts.declared_inline", "account" to now)
        val back = c.say("common.back")
        // Used up: no other account can be declared.
        if (slot.switchesLeft == 0) {
            return SwitchView(title, intro, null, null, c.say("accounts.row_used_up", "switches_used" to slot.switchCount), null, back)
        }
        val cost = when {
            slot.switchesLeft == 1 -> c.say("confirm.uses_final_switch")
            else -> c.say("accounts.switch_limit", "switches_left" to slot.switchesLeft - 1)
        }
        val effect = if (hideCurrent) "" else c.say("accounts.switch_effect", "account" to now)
        return SwitchView(title, intro, c.say("accounts.switch"), row(slot, daily = false, lines = false, current = ""), effect + cost, previewNote(single, counted = true), back)
    }

    /** The lines under one row of step 4 (card-proof.md, "每一列下面的那一行"). None for a platform the app does not know: that sentence is not written yet. */
    fun rowLines(slot: CardProof.Slot): List<String> {
        if (!slot.known) return emptyList()
        if (slot.lastDeclared == null && !slot.lastRedacted) return listOf(c.say("accounts.row_unused"))
        val last = slot.lastDeclared?.let { Platforms.handle(slot.platform, it) }
        val lines = mutableListOf<String>()
        if (slot.current == null && last != null) lines += c.say("accounts.row_withdrawn", "last_declared" to last)
        lines += when {
            slot.switchCount == 0 -> c.say("accounts.row_no_switches_yet", "switches_left" to slot.switchesLeft)
            slot.switchesLeft > 0 -> c.say("accounts.row_switches", "switches_used" to slot.switchCount, "switches_left" to slot.switchesLeft)
            else -> c.say("accounts.row_used_up", "switches_used" to slot.switchCount)
        }
        if (slot.switchesLeft == 0 && last != null) {
            lines += if (slot.current != null) c.say("accounts.row_can_clear") else c.say("accounts.row_only_back", "last_declared" to last)
        }
        return lines
    }

    /** What a row does (step 5, "每一列下面寫會發生什麼"; step 6 uses the same). */
    fun kind(platform: String, kind: String, username: String?, current: String?, previous: String?): String = when (kind) {
        "first" -> c.say("kinds.first")
        "refresh" -> if (current == username) c.say("kinds.unchanged") else c.say("kinds.again")
        "withdraw" -> c.say("kinds.withdraw")
        else -> previous?.let { c.say("kinds.switch", "previous" to Platforms.handle(platform, it)) } ?: c.say("confirm.linked_redacted", "account" to Platforms.handle(platform, requireNotNull(username)))
    }

    /** What step 5 writes under a row: what it does, and for a switch what it uses up. */
    fun rowSentences(row: CardProof.Row): String = kind(row.platform, row.kind, row.username, row.current, row.previous) + (switchSentence(row) ?: "")

    /** For a switch, what it uses up (confirm.uses_switch, confirm.uses_final_switch); null for any other row. */
    private fun switchSentence(row: CardProof.Row): String? = when {
        row.kind != "switch" -> null
        row.switchesLeft == 0 -> c.say("confirm.uses_final_switch")
        else -> c.say("confirm.uses_switch", "switches_left" to row.switchesLeft!!)
    }

    private fun allUnchanged(rows: List<Triple<String, String?, String?>>): Boolean = rows.all { (kind, username, current) -> kind == "refresh" && current == username }

    /** One of the notes under what is signed or made public; `strong`: the words of it in bold ink (app_sign.cannot_delete). */
    class Note(val text: String, val strong: String? = null)

    /** What is known of a record besides its sentence. */
    class Fact(val label: String, val value: String)

    /** In the frame: the [sentence], as the island proof has it, the [account] on a line of its own under it, and the [facts]. */
    class Framed(val sentence: String, val account: String, val facts: List<Fact> = emptyList())

    private fun facts(date: String, today: Boolean, shortId: String) = listOf(
        Fact(c.say("app_sign.date"), if (today) c.say("app_sign.date_today", "date" to date) else date),
        Fact(c.say("confirm.short_id_label"), c.say("confirm.short_id", "short_id" to shortId)),
    )

    private val platform = "platform" to Platforms.THREADS.name
    private val sentence get() = c.say("app_sign.sentence", platform)
    private val withdraws get() = c.say("app_sign.withdraw", platform)

    /** What 用自然人憑證簽署 says around the PIN. [framed] null: the accounts as the card has them said it. */
    class SignView(
        val intro: String?,
        val framed: Framed?,
        val notes: List<Note>,
        /** The line above the buttons, with the placeholders for the agreement links. */
        val agree: String?,
        val button: String,
    )

    fun signView(signs: Signs): SignView {
        val sign = c.say("app_sign.button_sign")
        return when (signs) {
            Signs.Chosen -> SignView(null, null, emptyList(), null, sign)
            is Signs.Declares -> SignView(c.say("app_sign.intro_sign"), Framed(sentence, signs.account), emptyList(), null, sign)
            is Signs.Withdraws -> SignView(c.say("app_sign.intro_sign"), Framed(withdraws, signs.account), emptyList(), null, sign)
            is Signs.Publishes -> {
                val cannotDelete = c.say("app_sign.cannot_delete")
                SignView(
                    c.say("app_sign.intro_publish"),
                    Framed(sentence, signs.account, facts(signs.said.date, today = true, signs.said.shortId)),
                    listOf(Note(c.say("app_sign.private")), Note(cannotDelete, cannotDelete)),
                    c.say("app_sign.agree_sign"),
                    c.say("app_sign.button_publish"),
                )
            }
        }
    }

    /** What the confirmation says ("5. 確認"). */
    class ConfirmView(
        val title: String,
        val intro: String,
        /** One platform: the sentence the record makes public, or the account withdrawn, with the date and the short ID; null with several: the list. */
        val framed: Framed?,
        /** confirm.withdraw_stays: several platforms, an account withdrawn, the list not empty. */
        val withdrawStays: String?,
        /** confirm.listed_together: several platforms, the list not empty. */
        val listedTogether: String?,
        /** First what this one does, then what is so of every record. */
        val notes: List<Note>,
        /** The line above the buttons, with the placeholders for the agreement links. */
        val agree: String,
        val button: String,
    )

    fun confirmView(q: CardProof.Consequence, status: CardProof.Status): ConfirmView {
        val single = onePlatform(status)
        val empty = q.accounts.isEmpty()
        val unchanged = allUnchanged(shown(q.rows))
        val title = c.say(if (empty) "app_sign.confirm_title_withdraw" else "app_sign.confirm_title")
        val agree = c.say(if (empty) "app_sign.agree_withdraw" else "app_sign.agree_publish")
        val cannotDelete = c.say("app_sign.cannot_delete")
        val kept = when {
            q.rows.any { it.kind == "withdraw" && it.username.isEmpty() } -> "accounts.redacted_withdraw_kept"
            empty -> "app_sign.withdraw_kept"
            else -> "app_sign.kept_forever"
        }
        val notes = listOf(Note(c.say("app_sign.private")), Note(c.say(kept, "cannot_delete" to cannotDelete), cannotDelete))
        val only = if (single != null && q.rows.size == 1 && q.rows[0].username.isNotEmpty()) q.rows[0] else null
        if (only != null) {
            val account = Platforms.handle(only.platform, only.username)
            // A switch: what anyone can tell afterwards, and what it uses up. A withdrawal: the account's search finds the card no more.
            val does = when {
                empty -> listOf(Note(c.say("app_sign.withdraw_search", "account" to account)))
                only.kind == "switch" && only.previous == null -> listOf(Note(c.say("confirm.linked_redacted", "account" to account) + switchSentence(only)))
                only.kind == "switch" -> listOf(Note(c.say("confirm.linked", "previous" to Platforms.handle(only.platform, only.previous ?: ""), "account" to account) + switchSentence(only)))
                else -> emptyList()
            }
            return ConfirmView(
                title = title,
                intro = c.say(if (empty) "confirm.intro_withdraw_all" else "app_sign.confirm_intro"),
                framed = Framed(
                    if (empty) withdraws else c.say("app_sign.sentence", "platform" to single!!),
                    account,
                    facts(q.today, today = false, status.shortId),
                ),
                withdrawStays = null,
                listedTogether = null,
                notes = does + notes,
                agree = agree,
                button = when {
                    empty -> c.say("confirm.button_withdraw", "account" to account)
                    only.kind == "switch" -> c.say("confirm.button_switch", "account" to account)
                    else -> c.say("app_sign.button_publish_proof")
                },
            )
        }
        return ConfirmView(
            title = title,
            intro = if (empty) c.say("confirm.intro_withdraw_all") else c.say("confirm.intro"),
            framed = null,
            withdrawStays = if (!empty && q.rows.any { it.kind == "withdraw" && it.username.isNotEmpty() }) c.say("confirm.withdraw_stays") else null,
            listedTogether = if (!empty) c.say("confirm.listed_together") else null,
            notes = notes,
            agree = agree,
            button = when {
                empty -> c.say("confirm.button_withdraw_all")
                unchanged -> c.say("confirm.button_refresh")
                else -> c.say("confirm.button_declare")
            },
        )
    }

    // After the submission: 你的島民證明, then hang it --------------------------------------

    /** Where a card proof ends: the link goes on a profile only when an account is new or changed (a withdrawal too). The same rule as web/src/ui/messages.ts's. */
    private fun ending(accounts: List<Pair<String, String>>, rows: List<Triple<String, String?, String?>>): Ending = when {
        accounts.isEmpty() -> Ending.WITHDRAWN
        allUnchanged(rows) -> Ending.UNCHANGED
        else -> Ending.CHANGED
    }

    private fun shown(rows: List<CardProof.Row>) = rows.map { Triple(it.kind, it.username, it.current) }

    /** By the list to be signed. */
    fun ending(q: CardProof.Consequence): Ending = ending(q.accounts, shown(q.rows))

    /** By what the server says it recorded; as step 5 said when its kinds could not be read. */
    fun ending(d: CardProof.Done): Ending {
        val current = d.expected.associate { it.platform to it.current }
        return ending(d.accounts, d.answer.kinds?.map { Triple(it.kind, it.username, current[it.platform]) } ?: shown(d.expected))
    }

    /**
     * What the record did, for the home screen right after it (#1003): the card's first account, also after a withdrawal; the
     * same account again; or another in its place. Null when no account is left.
     */
    fun finished(d: CardProof.Done): Finished? = when (ending(d)) {
        Ending.WITHDRAWN -> null
        Ending.UNCHANGED -> Finished.UPDATED
        Ending.CHANGED -> if (hadAccount(d)) Finished.SWITCHED else Finished.GOT
    }

    /**
     * The card declared an account before this record (更新, 改成別的帳號): it has a face, and is not asked for one (#1002). By the
     * card's state as the confirmation had it: what the server recorded does not tell an update from the same account again after 停用島民證明,
     * both `refresh` (spec/record-rules.md).
     */
    fun hadAccount(d: CardProof.Done): Boolean = d.expected.any { it.current != null }

    /**
     * Before the way goes on: that what the server recorded is not what the confirmation said, or cannot be read. Empty: nothing to say.
     */
    fun recorded(d: CardProof.Done): List<String> = done(d, null).let { listOfNotNull(it.mismatch, it.kindsUnreadable) }

    /** The other cards that declare the account, on the home screen after an update: no 放到 Threads 個人檔案 says it. */
    fun othersOnHome(d: CardProof.Done): List<String> =
        if (hadAccount(d) && ending(d) == Ending.UNCHANGED) done(d, null).otherCards else emptyList()

    /** Above the home screen once everything was withdrawn: that it was, and that the link on the profile can be taken down. */
    fun withdrawn(single: String?): List<String> =
        listOf(c.say("done.withdraw_all"), if (single != null) c.say("finish.unlink_single", "platform" to single) else c.say("done.withdrawn_link"))

    /** A row of "公開的是這一筆": one platform of the record, as the server says it recorded it. */
    class DoneRow(
        val platform: String,
        /** False for a platform the app does not know: its account is shown as it is. */
        val known: Boolean,
        val username: String?,
        /** What was recorded there; null where the server has nothing for a platform step 5 showed, or the sentence would name an account the app does not have. */
        val kind: String?,
        /** Where the answer differs from step 5: what step 5 said (done.mismatch_expected). */
        val expected: String?,
        /** Where it differs and the server recorded a switch that step 5 did not call one (done.mismatch_switch_used). */
        val switchUsed: String?,
    )

    /**
     * A button of step 6 that opens an account's profile: it says the short [label] ("打開 Threads"), so that it fits beside
     * "複製連結"; a screen reader is [told] the whole of it ("打開 @alice 的 Threads 個人檔案"). [address] is the profile's.
     */
    data class OpensProfile(val label: String, val told: String, val address: String)

    /** The button that opens the profile of an account on a platform the app knows; null for one it does not. */
    private fun opensProfile(platform: String, username: String, known: Boolean): OpensProfile? {
        val p = if (known) Platforms.of(platform) else null
        return p?.let { OpensProfile(c.say("hang.open_threads", "platform" to it.name), c.say("done.open_profile", "account" to Platforms.handle(platform, username), "platform" to it.name), it.profileUrl(username)) }
    }

    private fun hangTitle(single: String?): String = if (single != null) c.say("hang.title_single", "platform" to single) else c.say("hang.title")

    private fun hangWhy(single: String?): String = if (single != null) c.say("hang.why_single") else c.say("done.anyone")

    /**
     * The line under the demonstration, for each of its parts (design/motion/README.md, the `step` events): the two buttons,
     * the four steps, the result (card-proof.md, "6. 掛上去", app). The demonstration is of Threads.
     */
    private fun demoLines(): List<String> {
        val threads = Platforms.THREADS.name
        return listOf(
            c.say("hang.demo_buttons", "platform" to threads),
            c.say("done.step_edit"), c.say("done.step_link"), c.say("done.step_add"), c.say("done.step_paste"),
            c.say("hang.demo_result"),
        )
    }

    /**
     * The whole of step 6 for the accounts the card declares now, from step 4 where the card has had its 3 card proofs today
     * (design/copy/card-proof.md, "今天已經到了一天的上限"): no record this time, so no date and no notes of one.
     */
    class HangFromLimitView(val title: String, val why: String, val profiles: List<OpensProfile>, val demoLines: List<String>, val account: String?)

    /**
     * Whether step 4's 今天已經到了一天的上限 offers 重新放上連結: the card declares an account on a platform the app knows. Not when
     * it declares nothing now (everything withdrawn today), nor only accounts on platforms the app does not know: no profile
     * to open, no demonstration.
     */
    fun canHangFromLimit(status: CardProof.Status): Boolean = status.slots.any { it.current != null && it.known && Platforms.of(it.platform) != null }

    fun hangFromLimit(status: CardProof.Status, single: String?): HangFromLimitView =
        hangOf(status.slots.mapNotNull { s -> s.current?.let { Triple(s.platform, it, s.known) } }, single)

    /** Step 6 from the home screen, for the account on Threads of the island proof the phone keeps (design/copy/app.md, "主畫面"). */
    fun hangFromHome(account: String, single: String?): HangFromLimitView = hangOf(listOf(Triple(Platforms.THREADS.platform, account, true)), single)

    private fun hangOf(declared: List<Triple<String, String, Boolean>>, single: String?): HangFromLimitView {
        return HangFromLimitView(
            title = hangTitle(single),
            why = hangWhy(single),
            profiles = declared.mapNotNull { (platform, username, known) -> opensProfile(platform, username, known) },
            demoLines = demoLines(),
            account = declared.firstOrNull { (platform, _, known) -> known && Platforms.of(platform) != null }?.let { (platform, username) -> Platforms.handle(platform, username) },
        )
    }

    /**
     * What the screens after the submission say of the record (design/copy/card-proof.md, "6. 掛上去" and the rare cases). The
     * first of them is 你的島民證明: an update ends there. The same choices as doneView of web/src/ui/messages.ts.
     */
    class DoneView(
        /** hang.title, or with one platform hang.title_single. */
        val hangTitle: String,
        /** Why to hang it: done.anyone, or with one platform hang.why_single. */
        val why: String,
        /** The buttons that open a profile: one per account on a platform the app knows. */
        val profiles: List<OpensProfile>,
        /** The line under the demonstration, for each of its parts: the two buttons, the four steps, the result. */
        val demoLines: List<String>,
        /** The rare cases, under step 6's demonstration: a withdrawn account's link (the list not empty), and [otherCards]. */
        val notes: List<String>,
        /** A sentence for each account that another card declares too. */
        val otherCards: List<String>,
        /** done.mismatch, above everything: what the server recorded differs from what step 5 said. */
        val mismatch: String?,
        /** The record as the server says it recorded it: only where that differs from what step 5 said. */
        val showRecord: Boolean,
        /** The proof log's line; null when the answer's kinds could not be read. */
        val record: String?,
        /**
         * Where the answer's kinds could not be read, the sentence that says so above the title. The app's
         * wording is not written yet (card-proof.md, "6. 掛上去", app); until it is, the web's (ios/ does the same).
         */
        val kindsUnreadable: String?,
        val rows: List<DoneRow>,
    )

    fun done(d: CardProof.Done, single: String?): DoneView {
        val expected = d.expected.associateBy { it.platform }
        val kinds = d.answer.kinds
        val withdrawAll = d.accounts.isEmpty()
        val mismatched = d.answer.mismatches.isNotEmpty()
        // A platform step 5 did not show (the server's answer differs) is named as the app knows it.
        val knownOf = { platform: String -> expected[platform]?.known ?: (Platforms.of(platform) != null) }
        val account = { platform: String, username: String -> if (knownOf(platform)) Platforms.handle(platform, username) else username }
        val expectedOf = { platform: String ->
            c.say("done.mismatch_expected", "expected" to (expected[platform]?.let { rowSentences(it) } ?: c.say("done.mismatch_no_platform")))
        }
        val rows = mutableListOf<DoneRow>()
        if (kinds != null) {
            for (k in kinds) {
                val e = expected[k.platform]
                // kinds.switch names the account the screen knew was replaced.
                val previous = e?.previous ?: e?.current
                val sentence = if (k.kind == "switch" && previous == null) null else kind(k.platform, k.kind, k.username, e?.current, previous)
                val mismatch = k.platform in d.answer.mismatches
                rows += DoneRow(
                    k.platform, knownOf(k.platform), k.username, sentence,
                    if (mismatch) expectedOf(k.platform) else null,
                    if (mismatch && k.kind == "switch" && e?.kind != "switch") c.say("done.mismatch_switch_used") else null,
                )
            }
            for (e in d.expected) {
                if (kinds.none { it.platform == e.platform }) rows += DoneRow(e.platform, e.known, e.username, null, expectedOf(e.platform), null)
            }
            rows.sortBy { it.platform }
        }
        val others = (kinds ?: emptyList()).filter { it.kind != "withdraw" && (it.accountCards ?: 0) > 1 }.mapNotNull { k -> k.username?.let { c.say("done.other_cards", "account" to account(k.platform, it)) } }
        val withdrew = kinds?.any { it.kind == "withdraw" } ?: d.expected.any { it.kind == "withdraw" }
        return DoneView(
            hangTitle = hangTitle(single),
            why = hangWhy(single),
            profiles = d.accounts.mapNotNull { (platform, username) -> opensProfile(platform, username, knownOf(platform)) },
            demoLines = demoLines(),
            notes = listOfNotNull(
                if (withdrew && !withdrawAll) c.say("done.withdrawn_link") else null,
            ) + others,
            otherCards = others,
            mismatch = if (mismatched) c.say("done.mismatch") else null,
            showRecord = mismatched,
            record = if (kinds == null) null else if (withdrawAll) c.say("done.record_withdraw_all") else if (single != null) c.say("done.record_single") else c.say("done.record_list"),
            kindsUnreadable = if (kinds == null) c.say("done.kinds_unreadable") else null,
            rows = rows,
        )
    }

    companion object {
        /**
         * Whether a stop of steps 2, 3 and 5 is an error the cardholder can report: stops.report under its sentence opens the
         * feedback form (design/copy/card-proof.md, "後端回錯誤時", app). Every stop is, but the server taking no card proof
         * for now (`paused`) or too many people, which are no fault; the PIN's 5 minutes running out; and a hint of a tap
         * the cardholder can put right: cancelled, no card, the card that left (sending the PIN too), NFC off, a wrong PIN,
         * another card. The same rule as web/src/ui/messages.ts's `reportable`, with the app's taps.
         */
        fun reportable(stop: Stop): Boolean = when (stop.code) {
            "card" -> stop.values["reason"] !in HINTS
            "server" -> !stop.tooMany && stop.values["code"] != "paused"
            "other_card", "idle", "cancelled" -> false
            else -> true
        }

        /** The taps whose sentence says how to put them right. */
        private val HINTS = setOf(
            CardException.Reason.CANCELLED.name,
            CardException.Reason.NO_TAP.name,
            CardException.Reason.DROPPED.name,
            CardException.Reason.PIN_MAYBE_SENT.name,
            CardException.Reason.PIN_INCORRECT.name,
            CardException.Reason.NFC_OFF.name,
        )

        /** A whole number with a comma between groups of three digits, as the card's page writes the ordinal. */
        fun thousands(n: Long): String = n.toString().reversed().chunked(3).joinToString(",").reversed()

        /**
         * The sentence that is shared (card-proof.md, "分享到 Threads"): the card's [ordinal] when the server gave one, and
         * its [account] on the platform named [platform], as the card writes it. `c` is card-proof.json.
         */
        fun shareText(c: Copy, platform: String, account: String, ordinal: Long?): String {
            val named = arrayOf("platform" to platform, "account" to account)
            return ordinal?.let { c.say("done.share_text", "ordinal" to thousands(it), *named) } ?: c.say("done.share_text_unnumbered", *named)
        }

        /**
         * The card the server draws, in words for a screen reader: all the card writes, as the alt text of its link preview
         * has it (card-proof.md, "你的島民證明和卡面"; #923). The words on the card's picture need only come to 3:1
         * (design/DESIGN.md, "無障礙"), so the [ordinal] and the [date] (`YYYY-MM-DD`) are told too; without an ordinal, the
         * sentence without one. `c` is card-proof.json.
         */
        fun cardTold(c: Copy, platform: String, account: String, ordinal: Long?, date: String): String {
            val named = arrayOf("platform" to platform, "account" to account, "date" to date)
            return ordinal?.let { c.say("done.card_told", "ordinal" to thousands(it), *named) } ?: c.say("done.card_told_unnumbered", *named)
        }

        /** [text], and on the line under it the card's page [url] with the version of its link preview, when there is one (`?v=`). */
        fun sharedWith(text: String, url: String, version: String?): String = "$text\n" + if (version == null) url else "$url?v=$version"

        /** Codes of a submission the server did not accept that have no sentence of their own (card-proof.md, step 5). */
        private val REJECTED = setOf("scope", "platform", "malformed", "challenge_attempts", "proof", "root", "date_order")
    }
}
