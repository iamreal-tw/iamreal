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
    /** Overwritten: it goes to no card any more. */
    @Volatile
    var gone = false
        private set

    @Synchronized
    fun wipe() {
        gone = true
        bytes.fill(0)
    }

    /** The whole PIN, for one tap, or null once it is [gone]: never one half overwritten by another thread. */
    @Synchronized
    fun copy(): ByteArray? = if (gone) null else bytes.copyOf()
}
