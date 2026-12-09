package tw.iamreal.app.flow

/**
 * Ends the card proof ([end]) when the time of the card's signatures is over ([CardProof.over]), whatever is going on by then: looks at
 * it once a second as long as there are any, since a panel may open or close, and the phone's clock be set. [left]: how long they may
 * still wait, null for none; [waits]: whether a panel waits for a card; [after] calls back once after that many milliseconds, in the
 * place of what it was asked for before, or not at all for null.
 */
internal class HeldWatch(
    private val left: () -> Long?,
    private val waits: () -> Boolean,
    private val after: (Long, (() -> Unit)?) -> Unit,
    private val end: () -> Boolean,
) {
    fun start() = after(0, ::look)

    fun look() {
        val left = left()
        if (CardProof.over(left, waits()) && end()) {
            after(0, null)
            return
        }
        after(minOf(left ?: 0, EVERY_MS), if (left == null) null else ::look)
    }

    private companion object {
        const val EVERY_MS = 1_000L
    }
}
