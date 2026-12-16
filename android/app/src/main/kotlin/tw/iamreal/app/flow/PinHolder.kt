package tw.iamreal.app.flow

import tw.iamreal.app.card.CardException
import tw.iamreal.app.card.PinSource

/** Owns the PIN that may be used on a retry, and the time it shares with the signatures. */
internal class PinHolder(private val lifetime: Long, private val clock: () -> Moment) {
    private var signedAt: Moment? = null
    var pin: TypedPin? = null
        @Synchronized get
        private set

    @Synchronized
    fun put(pin: TypedPin) {
        if (this.pin !== pin) clear()
        this.pin = pin
    }

    @Synchronized
    fun signed() {
        signedAt = clock()
    }

    @Synchronized
    fun remaining(): Long? = signedAt?.left(lifetime, clock())

    class Expired : Exception()

    fun source(expected: TypedPin) = PinSource(this) {
        if (remaining() == 0L) {
            clear()
            throw Expired()
        }
        val pin = pin?.takeIf { it === expected }?.copy()
        pin ?: throw CardException(CardException.Reason.CANCELLED)
    }

    /** Clearing the PIN alone leaves the signatures' deadline. */
    @Synchronized
    fun clear() {
        pin?.wipe()
        pin = null
    }

    @Synchronized
    fun clear(expected: TypedPin) {
        if (pin === expected) clear()
        else expected.wipe()
    }

    @Synchronized
    fun reset() {
        clear()
        signedAt = null
    }
}
