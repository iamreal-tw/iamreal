package tw.iamreal.app.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import tw.iamreal.app.backend.ServerException
import tw.iamreal.app.card.CardException
import tw.iamreal.app.flow.Stop

/**
 * Which stops of steps 2, 3 and 5 have stops.report under their sentence, which opens the feedback form
 * (design/copy/card-proof.md, "後端回錯誤時", app): every error, but not the server taking no card proof for now or too
 * many people, which are no fault, nor the 5 minutes of the PIN, nor a hint of a tap the cardholder can put right.
 */
class ReportViewTest {
    private fun card(reason: CardException.Reason) = Stop("card", mapOf("reason" to reason.name))

    @Test
    fun `hints of a tap, no card proof for now, too many people and the 5 minutes have none`() {
        val none = listOf(
            card(CardException.Reason.CANCELLED),
            card(CardException.Reason.NO_TAP),
            card(CardException.Reason.DROPPED),
            card(CardException.Reason.PIN_MAYBE_SENT),
            card(CardException.Reason.PIN_INCORRECT),
            card(CardException.Reason.NFC_OFF),
            Stop("other_card"),
            Stop("idle"),
            Stop.server(ServerException("paused", 503, "0123456789abcdef")),
            Stop.server(ServerException("rate_limited", 429, "0123456789abcdef")),
            Stop.server(ServerException("busy", 503, "0123456789abcdef")),
            Stop.server(ServerException("rate_limited", 429, null), "submitting" to "true"),
        )
        for (stop in none) assertFalse("${stop.code} ${stop.values}", Messages.reportable(stop))
    }

    @Test
    fun `every error has it`() {
        val errors = listOf(
            card(CardException.Reason.LOCKED),
            card(CardException.Reason.CHANNEL),
            card(CardException.Reason.FIRST_GENERATION),
            card(CardException.Reason.OTHER),
            Stop("certificate", mapOf("problem" to "expired", "date" to "2026-01-01")),
            Stop("crl", mapOf("code" to "crl_unavailable")),
            Stop("revoked"),
            Stop("date_mismatch"),
            Stop("card_signature"),
            Stop("engine"),
            Stop("state"),
            Stop.server(ServerException(tw.iamreal.app.backend.Backend.NETWORK, 0, null), "submitting" to "true"),
            Stop.server(ServerException("crl_stale", 409, "0123456789abcdef")),
            Stop.server(ServerException("daily_limit", 409, "0123456789abcdef")),
            Stop.server(ServerException("internal", 500, "0123456789abcdef")),
            Stop.server(ServerException("unavailable", 503, null)),
        )
        for (stop in errors) assertTrue("${stop.code} ${stop.values}", Messages.reportable(stop))
    }
}
