package tw.iamreal.app.ui

import android.animation.ValueAnimator
import android.graphics.BitmapFactory
import android.graphics.Paint
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.accessibility.AccessibilityManager
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.roundToInt
import tw.iamreal.app.flow.Platforms

/**
 * The card put down on the table, once, as the home screen comes up after a card proof or another face (design/DESIGN.md, "動態";
 * #1003): from above its place, larger than the screen and turned, down to it, and the whole screen shakes as it touches. The
 * words come up after it. The numbers are the same as iOS's (ios/App/CardLanding.swift).
 */
internal object CardLanding {
    /** When the card touches the table, and the phone vibrates; when it is at rest; and when the last words are in their place. */
    const val TOUCHES_MS = 500f
    const val RESTS_MS = 860f
    const val ENDS_MS = 1120f
    private const val SEEN_MS = 120f

    /**
     * The card at one moment: how far it is above its place (of its height), how large, how far turned (degrees, clockwise),
     * how opaque; how high it still is above the table (1 to 0: its shadow); how far it has settled since it touched it (0 to 1);
     * and how far down the whole screen is, shaken, in dp.
     */
    class Frame(val above: Float = 0f, val scale: Float = 1f, val turn: Float = 0f, val alpha: Float = 1f, val height: Float = 0f, val settled: Float = 1f, val shake: Float = 0f)

    private fun between(a: Float, b: Float, p: Float) = a + (b - a) * p

    fun at(ms: Float): Frame {
        val height = (ms / TOUCHES_MS).coerceIn(0f, 1f).let { 1 - it * it }
        return when {
            ms >= RESTS_MS -> Frame()
            ms >= TOUCHES_MS -> {
                val q = (ms - TOUCHES_MS) / (RESTS_MS - TOUCHES_MS)
                val p = 1 - (1 - q) * (1 - q)
                Frame(scale = between(0.965f, 1f, p), settled = p, shake = 5 * exp(-5 * q) * cos(5 * PI.toFloat() * q))
            }
            ms >= SEEN_MS -> {
                val t = (ms - SEEN_MS) / (TOUCHES_MS - SEEN_MS)
                val p = t * t
                Frame(between(ABOVE, 0f, p), between(SCALE, 0.965f, p), between(TURN, 0f, p), 1f, height, 0f)
            }
            else -> {
                val left = 1 - ms.coerceAtLeast(0f) / SEEN_MS
                val p = 1 - left * left
                Frame(between(0.22f, ABOVE, p), between(1.45f, SCALE, p), between(-10f, TURN, p), p, height, 0f)
            }
        }
    }

    // Where it is once it is wholly seen.
    private const val ABOVE = 0.1936f
    private const val SCALE = 1.396f
    private const val TURN = -8.8f

    /** The words of the home screen, which come up once the card is on the table: from when, and from how far under their place (dp). */
    enum class Words(private val from: Float, val under: Float) {
        TITLE(120f, 14f),
        REST(300f, 10f);

        /** How far they have come, 0 to 1. */
        fun at(ms: Float): Float {
            val left = 1 - ((ms - TOUCHES_MS - from) / 320f).coerceIn(0f, 1f)
            return 1 - left * left * left
        }
    }
}

/** The card coming down over the whole screen, the header too: how far it is, and the place it comes down to. */
@Stable
internal class Landing {
    /** How far into [CardLanding], in milliseconds. */
    var ms by mutableFloatStateOf(CardLanding.ENDS_MS)

    /** The whole screen, and the card's place in it. */
    var within by mutableStateOf<LayoutCoordinates?>(null)
    var place by mutableStateOf<Rect?>(null)

    /** The words are in their place from the start: a screen reader reads them now. */
    var told = false

    val frame: CardLanding.Frame get() = CardLanding.at(ms)
    val comesDown: Boolean get() = ms < CardLanding.RESTS_MS
}

/**
 * The card is put down each time the home screen says so ([Model.cardLands]), which is told at once, so that it is not put down a second
 * time. With the system's animations off nothing moves, and the phone vibrates all the same.
 */
@Composable
internal fun rememberCardLanding(m: Model): Landing {
    val view = LocalView.current
    val context = LocalContext.current
    val landing = remember { Landing() }
    LaunchedEffect(landing) {
        snapshotFlow { m.cardLands && m.step == Step.HOME && m.kept != null }.collect { lands ->
            if (!lands) return@collect
            landing.told = context.getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true
            val moves = ValueAnimator.areAnimatorsEnabled()
            if (moves) landing.ms = 0f
            m.cardLanded()
            if (!moves) {
                view.vibrateForLanding()
                return@collect
            }
            val began = withFrameMillis { it }
            var touched = false
            while (landing.ms < CardLanding.ENDS_MS) withFrameMillis { now ->
                landing.ms = (now - began).toFloat()
                if (!touched && landing.ms >= CardLanding.TOUCHES_MS) {
                    touched = true
                    view.vibrateForLanding()
                }
            }
        }
    }
    return landing
}

/** The heaviest of the system's touch feedbacks: no permission, and nothing when the phone's touch feedback is off. */
private fun View.vibrateForLanding() {
    performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
}

/** Words that come up after the card. */
internal fun Modifier.comesUp(words: CardLanding.Words, landing: Landing): Modifier = graphicsLayer {
    val p = if (landing.told) 1f else words.at(landing.ms)
    alpha = p
    translationY = words.under.dp.toPx() * (1 - p)
}

/** The card on its way down, over [Landing.place]; nothing once it is there. */
@Composable
internal fun LandingCard(c: Copy, account: String, image: ByteArray?, landing: Landing) {
    val place = landing.place ?: return
    if (!landing.comesDown) return
    val density = LocalDensity.current
    Box(Modifier.offset { IntOffset(place.left.roundToInt(), place.top.roundToInt()) }.width(with(density) { place.width.toDp() }).clearAndSetSemantics {}) {
        CardPicture(c, account, image) { landing.frame }
    }
}

/** The card's own edges within the server's image of it, in the image's pixels (proof-page.md, section 7). */
internal val CARD_IN_IMAGE = Rect(158f, 36f, 1042f, 594f)

/** A card's corners, of its width. */
internal const val CARD_CORNER = 0.042f

/**
 * The card of the server's [image], cut out at its edges: as wide as it is given, without the white the image has around it, with
 * shadows of its own, from that of a card held above the table to that of one lying on it. Until there is an image, its
 * [account] (without the @) under the mark.
 */
@Composable
internal fun CardPicture(c: Copy, account: String, image: ByteArray?, frame: () -> CardLanding.Frame = { CardLanding.Frame() }) {
    val bitmap = remember(image) { image?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    val shape = Modifier.fillMaxWidth().aspectRatio(CARD_IN_IMAGE.width / CARD_IN_IMAGE.height).graphicsLayer {
        val f = frame()
        translationY = -f.above * size.height
        scaleX = f.scale
        scaleY = f.scale
        rotationZ = f.turn
        alpha = f.alpha
        // The shadow is outside the card: not cut off while the card is not wholly seen.
        compositingStrategy = CompositingStrategy.ModulateAlpha
    }
    if (bitmap != null) return Canvas(shape) { drawCard(bitmap, frame()) }
    Column(
        shape.background(Colours.soft, RoundedCornerShape(Type.radiusPanel)).border(1.dp, Colours.line, RoundedCornerShape(Type.radiusPanel)).padding(20.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Logo(Modifier.size(24.dp))
            BasicText(c.say("done.proof"), style = TextStyle(color = Colours.ink, fontSize = 15.sp, fontWeight = Type.weightHeading))
        }
        OneLine(Platforms.handle(Platforms.THREADS.platform, account), TextStyle(color = Colours.ink, fontSize = 32.sp, lineHeight = 1.2.em, fontFamily = Type.display))
    }
}

private fun DrawScope.drawCard(image: ImageBitmap, frame: CardLanding.Frame) {
    val corner = size.width * CARD_CORNER
    fun shadow(opacity: Float, blur: Float, down: Float) {
        if (opacity <= 0.01f) return
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            setShadowLayer(blur.dp.toPx(), 0f, down.dp.toPx(), android.graphics.Color.argb((opacity * 255).roundToInt(), 0, 0, 0))
        }
        drawIntoCanvas { it.nativeCanvas.drawRoundRect(0f, 0f, size.width, size.height, corner, corner, paint) }
    }
    shadow(0.38f * (1 - frame.settled), 6 + 48 * frame.height, 3 + 40 * frame.height)
    shadow(0.18f * frame.settled, 16f, 6f)
    shadow(0.12f * frame.settled, 3f, 1f)
    clipPath(Path().apply { addRoundRect(RoundRect(Rect(Offset.Zero, size), CornerRadius(corner))) }) {
        drawImage(
            image,
            srcOffset = IntOffset(CARD_IN_IMAGE.left.roundToInt(), CARD_IN_IMAGE.top.roundToInt()),
            srcSize = IntSize(CARD_IN_IMAGE.width.roundToInt(), CARD_IN_IMAGE.height.roundToInt()),
            dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
            filterQuality = FilterQuality.High,
        )
    }
}
