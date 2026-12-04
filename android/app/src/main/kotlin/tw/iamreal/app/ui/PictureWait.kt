package tw.iamreal.app.ui

/**
 * What waits for the picture of the card the home screen puts down (#1015): it goes on as soon as the picture is here, when there is
 * nothing more to wait for, and after [LIMIT_MS] at the latest. Without the picture the home screen puts no card down, and has the
 * picture when it comes. On one thread; `later` runs something on it after so many milliseconds.
 */
internal class PictureWait(private val later: (Long, () -> Unit) -> Unit) {
    private var waits: (() -> Unit)? = null

    /**
     * [then], at once when the picture is [here]. What waited before waits no more, and does not go on. What it returns is to be called
     * once everything there was to ask was answered, or failed.
     */
    fun start(here: Boolean, then: () -> Unit): () -> Unit {
        waits = then
        val nothingMore = { if (waits === then) goOn() }
        if (here) goOn() else later(LIMIT_MS, nothingMore)
        return nothingMore
    }

    fun came() = goOn()

    private fun goOn() {
        val then = waits
        waits = null
        then?.invoke()
    }

    companion object {
        /** The test site takes about 2 seconds. */
        const val LIMIT_MS = 5_000L
    }
}
