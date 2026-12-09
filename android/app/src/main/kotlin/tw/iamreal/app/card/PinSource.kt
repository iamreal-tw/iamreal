package tw.iamreal.app.card

/**
 * A single use on one tap. The PIN holder also uses [lock] when clearing its PIN, so clearing waits
 * for synchronous encoding and wiping to finish. The transport must be called outside [take].
 */
class PinSource internal constructor(private val lock: Any, read: () -> ByteArray) {
    private var read: (() -> ByteArray)? = read

    fun <T> take(use: (ByteArray) -> T): T = synchronized(lock) {
        val read = read ?: throw CardException(CardException.Reason.CANCELLED)
        this.read = null
        val pin = read()
        try {
            use(pin)
        } finally {
            pin.fill(0)
        }
    }
}
