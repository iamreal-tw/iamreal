package tw.iamreal.app.ui

import android.animation.ValueAnimator
import android.graphics.Paint
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/**
 * The card put down on the table, once, as the home screen comes up after a card proof (design/DESIGN.md, "動態"; #1003):
 * from just above its place, larger and turned, down to it. The numbers are the same as iOS's (ios/App/CardLanding.swift).
 */
internal object CardLanding {
    /** When the card touches the table, and the phone vibrates; and when it is at rest. */
    const val TOUCHES_MS = 400f
    const val RESTS_MS = 640f
    private const val SEEN_MS = 128f

    /**
     * The card at one moment: how far it is above its place (of its height), how large, how far turned (degrees, clockwise),
     * how opaque; how high it still is above the table (1 to 0: its shadow); and how far it has settled since it touched it (0 to 1).
     */
    class Frame(val above: Float, val scale: Float, val turn: Float, val alpha: Float, val height: Float, val settled: Float)

    private fun between(a: Float, b: Float, p: Float) = a + (b - a) * p

    fun at(ms: Float): Frame {
        val height = (1 - ms / TOUCHES_MS).coerceIn(0f, 1f).let { 1 - (1 - it) * (1 - it) }
        return when {
            ms >= RESTS_MS -> Frame(0f, 1f, 0f, 1f, 0f, 1f)
            ms >= TOUCHES_MS -> {
                val left = 1 - (ms - TOUCHES_MS) / (RESTS_MS - TOUCHES_MS)
                val p = 1 - left * left
                Frame(0f, between(0.985f, 1f, p), 0f, 1f, 0f, p)
            }
            ms >= SEEN_MS -> {
                val t = (ms - SEEN_MS) / (TOUCHES_MS - SEEN_MS)
                val p = t * t
                Frame(between(0.14f, 0f, p), between(1.21f, 0.985f, p), between(-7f, 0f, p), 1f, height, 0f)
            }
            else -> {
                val left = 1 - ms.coerceAtLeast(0f) / SEEN_MS
                val p = 1 - left * left
                Frame(between(0.16f, 0.14f, p), between(1.24f, 1.21f, p), between(-8f, -7f, p), p, height, 0f)
            }
        }
    }
}

/**
 * How far into [CardLanding] the home screen's card is, in milliseconds. `lands`: the card is put down now; [onLands] is told
 * at once, so that it is not put down a second time. With the system's animations off the card is in its place, and the
 * phone vibrates all the same.
 */
@Composable
internal fun rememberCardLanding(lands: Boolean, onLands: () -> Unit): () -> Float {
    val view = LocalView.current
    val ms = remember { Animatable(if (lands && ValueAnimator.areAnimatorsEnabled()) 0f else CardLanding.RESTS_MS) }
    LaunchedEffect(Unit) {
        if (!lands) return@LaunchedEffect
        onLands()
        if (ms.value < CardLanding.TOUCHES_MS) ms.animateTo(CardLanding.TOUCHES_MS, tween(CardLanding.TOUCHES_MS.toInt(), easing = LinearEasing))
        view.vibrateForDone()
        ms.animateTo(CardLanding.RESTS_MS, tween((CardLanding.RESTS_MS - CardLanding.TOUCHES_MS).toInt(), easing = LinearEasing))
    }
    return { ms.value }
}

/** The system's feedback for something that succeeded: no permission, and nothing when the phone's touch feedback is off. */
private fun View.vibrateForDone() {
    performHapticFeedback(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK)
}

/**
 * The card of the server's [image] on its way down, over the place of the whole image: cut out at its edges ([card], in the
 * image's pixels), so that the white around it does not cover what is above, with a shadow of its own that gives way to the image's.
 */
internal fun DrawScope.drawLandingCard(image: ImageBitmap, card: Rect, frame: CardLanding.Frame) {
    val k = size.width / image.width
    val place = Rect(card.left * k, card.top * k, card.right * k, card.bottom * k)
    val corner = place.width * 0.042f
    withTransform({
        translate(0f, -frame.above * place.height)
        rotate(frame.turn, place.center)
        scale(frame.scale, frame.scale, place.center)
    }) {
        val shade = (0.38f * (1 - frame.settled) * frame.alpha * 255).roundToInt()
        if (shade > 0) {
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = android.graphics.Color.argb((frame.alpha * 255).roundToInt(), 255, 255, 255)
                setShadowLayer((6 + 30 * frame.height).dp.toPx(), 0f, (3 + 25 * frame.height).dp.toPx(), android.graphics.Color.argb(shade, 0, 0, 0))
            }
            drawIntoCanvas { it.nativeCanvas.drawRoundRect(place.left, place.top, place.right, place.bottom, corner, corner, paint) }
        }
        clipPath(Path().apply { addRoundRect(RoundRect(place, CornerRadius(corner))) }) {
            drawImage(
                image,
                srcOffset = IntOffset(card.left.roundToInt(), card.top.roundToInt()),
                srcSize = IntSize(card.width.roundToInt(), card.height.roundToInt()),
                dstOffset = IntOffset(place.left.roundToInt(), place.top.roundToInt()),
                dstSize = IntSize(place.width.roundToInt(), place.height.roundToInt()),
                alpha = frame.alpha,
                filterQuality = FilterQuality.High,
            )
        }
    }
}
