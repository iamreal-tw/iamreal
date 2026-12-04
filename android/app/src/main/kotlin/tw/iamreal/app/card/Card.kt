package tw.iamreal.app.card

/**
 * The card, as the card proof sees it (issues #133, #949): a card is held to
 * the phone twice, and each time the app first reads its certificates,
 * then, the second time, has it sign both messages of the card proof with
 * the PIN sent once ([CardConnection.signTwo], issue #952). The card proof
 * compares the certificates with the first tap's before it hands over the
 * PIN, so the two are separate calls on one connection. A third tap, for a
 * list of accounts that is not the one the card signed, signs one message
 * ([CardConnection.sign]).
 *
 * The app that goes out reads a real card over NFC; the emulator test puts
 * a fake card here (src/fake/). Nothing else in the app talks to a card.
 */
interface Card {
    /**
     * One tap: waits until a card is held to the phone, runs [use] with the connection to it, and returns
     * what [use] returned. It blocks: for a background thread. The connection is of no use after [use]
     * returns. Throws [CardException] when no card came, or the card left before [use] was done; with
     * [CardException.Reason.CANCELLED] when [cancel] was cancelled while it waited for a card, or before.
     */
    fun <T> tap(cancel: TapCancel, use: (CardConnection) -> T): T

    /**
     * Whether this phone can read a card at all: false for a phone without NFC, which is told so in place of
     * step 1 (design/copy/card-proof.md, "1. 開始之前", app). NFC that is turned off is not this: the tap says so
     * ([CardException.Reason.NFC_OFF]). It may ask something that takes a moment: not for the main thread.
     */
    val hasNfc: Boolean get() = true

    /** Whether the phone's NFC is on now, to say so before a PIN is typed. A tap finds out by itself ([CardException.Reason.NFC_OFF]). */
    val nfcOn: Boolean get() = true
}

/**
 * How one tap is given up from another thread (the panel's 取消, a card proof that ended). It is of one
 * tap only, and it stays cancelled: a tap that begins after [cancel] ends at once.
 */
class TapCancel {
    private var cancelled = false
    private var listener: (() -> Unit)? = null

    val isCancelled: Boolean @Synchronized get() = cancelled

    fun cancel() {
        val tell = synchronized(this) {
            if (cancelled) return
            cancelled = true
            listener
        }
        tell?.invoke()
    }

    /** [f] is called once when the tap is cancelled, on the thread that cancels it; at once if it already is. For the card's own use. */
    fun onCancel(f: () -> Unit) {
        val now = synchronized(this) {
            listener = f
            cancelled
        }
        if (now) f()
    }
}

/**
 * A card that reads only while the app's screen is in front: told when the screen comes to the front and
 * when it leaves (MainActivity).
 */
interface ReadsInFront {
    fun resumed(activity: android.app.Activity)

    fun paused(activity: android.app.Activity)
}

/** A card held to the phone, for the length of one tap. */
interface CardConnection {
    /** The certificates on the card (DER), in the card's order. No PIN. */
    fun readCertificates(): List<ByteArray>

    /**
     * Verifies [pin] with the card, then has the card's signing key sign [message] (RSASSA-PKCS1-v1_5 with
     * SHA-256): 256 bytes. [pin] is a copy for this call: overwritten as soon as the card answered it, before the card
     * signs, and no other is kept. Only
     * after [readCertificates] on this connection, whose certificates the caller compares first.
     */
    fun sign(message: ByteArray, pin: ByteArray): ByteArray

    /**
     * Verifies [pin] with the card once, then has the card's signing key sign [first] and then [second], on
     * this one connection (spec/card-channel.md, `sign_two`): the two signatures, in that order. Both or
     * neither: a card that left, or refused, after the first signature leaves nothing to use, and the PIN is
     * not sent a second time whatever the card answers. [pin] and [readCertificates] as for [sign].
     *
     * A connection takes one PIN: after [sign] or [signTwo] sent one, neither sends another.
     */
    fun signTwo(first: ByteArray, second: ByteArray, pin: ByteArray): Pair<ByteArray, ByteArray>

    /**
     * Whether the card took the PIN of [sign] or [signTwo] on this connection, also when the call then failed: a card that left
     * while it signed had accepted the PIN before. A PIN a card has accepted can be sent again without being typed again, when
     * the cardholder makes the tap again; one no card has accepted is typed again (issue #133).
     */
    val pinAccepted: Boolean get() = false
}

/**
 * A tap that did not do what it was for. It carries the reason and nothing read from the card.
 *
 * [triesLeft]: what the card answered to a PIN it refused, the wrong PINs it still takes before it locks.
 * With [Reason.PIN_INCORRECT] it is 1 or more. With [Reason.LOCKED], 0 says this PIN was the one that locked
 * the card, and null that the card was locked before and did not take this PIN. Null with every other reason,
 * and when the card was not asked (a fake card may not say).
 *
 * [statusWord]: the card's answer (SW1 SW2) when it refused a command after it had accepted the PIN, for the
 * screen's code; null otherwise.
 */
class CardException(val reason: Reason, val triesLeft: Int? = null, val statusWord: Int? = null) : Exception(reason.name) {
    enum class Reason {
        /** The tap was given up ([TapCancel]). */
        CANCELLED,

        /** No card was held to the phone. */
        NO_TAP,

        /** The card left the phone before the tap was done. */
        DROPPED,

        /**
         * The card left the phone while the PIN was on its way to it: whether the card took it, and counted a
         * wrong one, is not known. The PIN is not sent again by itself.
         */
        PIN_MAYBE_SENT,

        /** The card says the PIN is not its PIN. */
        PIN_INCORRECT,

        /** The card's PIN is locked. */
        LOCKED,

        /** The phone has no NFC. */
        NO_NFC,

        /** The phone's NFC is turned off. */
        NFC_OFF,

        /** The secure channel the card requires could not be made. No PIN was sent. */
        CHANNEL,

        /** A first-generation card, which the app does not read. Nothing was sent to it but the commands that tell. */
        FIRST_GENERATION,

        /** Anything else the card answered. */
        OTHER,
    }
}
