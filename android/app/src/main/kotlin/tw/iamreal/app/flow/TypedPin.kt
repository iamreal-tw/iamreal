package tw.iamreal.app.flow

/**
 * A moment on two clocks, in milliseconds: the phone's ([wall], which the cardholder or the network can set) and one that only goes
 * forward ([elapsed]).
 */
class Moment(val wall: Long, val elapsed: Long) {
    /**
     * What is left at [now] of the [limit] milliseconds that began here: 0 when they are over by either clock. So a clock that is
     * set back makes nothing last longer.
     */
    fun left(limit: Long, now: Moment): Long = minOf(limit - (now.wall - wall), limit - (now.elapsed - elapsed)).coerceIn(0, limit)
}

/**
 * A PIN as it was typed, for one tap: whoever holds it last overwrites it ([wipe]). [typing] is another number as soon as one
 * character of the field was changed, so what a card did with a PIN is known of that PIN and of no other; [at]: when its first
 * character was typed.
 */
class TypedPin(val bytes: ByteArray, val typing: Int, val at: Moment) {
    /** Overwritten, or about to be: it goes to no card any more. Set before the first byte is overwritten: a copy made while it is still false is whole. */
    @Volatile
    var gone = false
        private set

    fun wipe() {
        gone = true
        bytes.fill(0)
    }
}
