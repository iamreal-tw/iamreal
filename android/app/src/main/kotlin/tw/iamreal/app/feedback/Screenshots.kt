package tw.iamreal.app.feedback

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream

/**
 * A screenshot the cardholder chose in the system's photo picker, made anew on the phone ([Remake]): the system's own
 * decoder and encoder, nothing added. What is sent is what was made here, never the file chosen, nor its name.
 */
object Screenshots {
    /** Why a file chosen is not listed, or what was made of it. */
    sealed class Made {
        class Shot(val shot: Feedback.Shot) : Made()

        /** Not a PNG or a JPEG by its first bytes, or one that cannot be read (`feedback.screenshot_type`). */
        object NotPicture : Made()

        /** Larger than [Feedback.SCREENSHOT_MOST_BYTES] even at its smallest, or not saved (`feedback.screenshot_too_large`). */
        object TooLarge : Made()
    }

    /** [uri] made anew. Off the main thread: it decodes and encodes a picture. */
    fun make(resolver: ContentResolver, uri: Uri): Made {
        val type = try {
            resolver.openInputStream(uri)?.use { Feedback.typeOf(head(it)) }
        } catch (e: IOException) {
            null
        } catch (e: SecurityException) {
            null
        } ?: return Made.NotPicture
        val bitmap = try {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                // In the phone's memory as plain pixels, to be drawn again; no larger than needs be: halved while its long side stays at the limit or above.
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                var sample = 1
                while (maxOf(info.size.width, info.size.height) / (sample * 2) >= Feedback.SCREENSHOT_LONG_SIDE) sample *= 2
                decoder.setTargetSampleSize(sample)
            }
        } catch (e: IOException) {
            return Made.NotPicture
        } catch (e: RuntimeException) {
            return Made.NotPicture
        } catch (e: OutOfMemoryError) {
            return Made.TooLarge
        }
        return try {
            Remake.anew(Picture(bitmap), type == "image/png")?.let { Made.Shot(it) } ?: Made.TooLarge
        } catch (e: OutOfMemoryError) {
            Made.TooLarge
        } finally {
            bitmap.recycle()
        }
    }

    /**
     * The thumbnail of [shot] (design/copy/feedback.md, "選好的截圖"): decoded from what is sent, not from the file chosen,
     * so that it is turned as that is; its long side [side] pixels at most. Null if it cannot be decoded. Off the main thread.
     */
    fun thumbnail(shot: Feedback.Shot, side: Int): Bitmap? = try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(shot.bytes, 0, shot.bytes.size, bounds)
        val long = maxOf(bounds.outWidth, bounds.outHeight)
        if (long <= 0 || side <= 0) {
            null
        } else {
            // Halved while it stays at [side] or above, then drawn down to it.
            var sample = 1
            while (long / (sample * 2) >= side) sample *= 2
            BitmapFactory.decodeByteArray(shot.bytes, 0, shot.bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })?.let { decoded ->
                val scale = side.toFloat() / maxOf(decoded.width, decoded.height)
                if (scale >= 1f) {
                    decoded
                } else {
                    Bitmap.createScaledBitmap(decoded, maxOf(1, Math.round(decoded.width * scale)), maxOf(1, Math.round(decoded.height * scale)), true)
                        .also { if (it !== decoded) decoded.recycle() }
                }
            }
        }
    } catch (e: OutOfMemoryError) {
        null
    }

    /** The first 16 bytes, or fewer if there are not as many. */
    private fun head(stream: InputStream): ByteArray {
        val head = ByteArray(16)
        var n = 0
        while (n < head.size) {
            val read = stream.read(head, n, head.size - n)
            if (read < 0) break
            n += read
        }
        return head.copyOf(n)
    }

    /**
     * The decoded picture, drawn again at a size: as a PNG from its pixels, with their transparency; as a JPEG on white,
     * which has none, as the page draws it. Neither has the EXIF of the file chosen: the encoder writes none.
     */
    private class Picture(private val bitmap: Bitmap) : Remake.Picture {
        override val width = bitmap.width
        override val height = bitmap.height

        override fun save(width: Int, height: Int, png: Boolean, quality: Int): ByteArray? {
            val drawn = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            try {
                val canvas = Canvas(drawn)
                if (!png) canvas.drawColor(Color.WHITE)
                canvas.drawBitmap(bitmap, null, android.graphics.Rect(0, 0, width, height), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
                val out = ByteArrayOutputStream()
                if (!drawn.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, quality, out)) return null
                return out.toByteArray()
            } finally {
                drawn.recycle()
            }
        }
    }
}
