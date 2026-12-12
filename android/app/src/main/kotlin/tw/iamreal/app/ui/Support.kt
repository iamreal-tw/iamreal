package tw.iamreal.app.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.PurchaseState
import tw.iamreal.app.faces.PurchaseStatus

internal enum class SupportAction { BUY, USE }

internal data class SupportOffer(
    val price: String?,
    val sale: String?,
    val status: String?,
    val button: String?,
    val action: SupportAction?,
)

internal fun supportEntry(copy: Copy) = copy.say("app_support.title")

internal fun supportFaces(list: FaceList?, selected: String?): List<Face> {
    val paid = list?.faces.orEmpty().filter { it.productId != null }
    if (selected != null) paid.firstOrNull { it.code == selected }?.let { return listOf(it) }
    return paid.sortedByDescending { it.saleEndDate }
}

internal fun supportOffer(
    copy: Copy,
    face: Face,
    purchases: PurchaseState,
    today: LocalDate,
    hasProof: Boolean,
    inUse: Boolean,
    permitted: Boolean = true,
): SupportOffer {
    val product = face.productId
    val end = face.saleEndDate
    val onSale = end != null && !today.isAfter(end)
    val sale = when {
        end == null -> null
        !onSale -> copy.say("app_support.sold_out")
        !today.isBefore(end.withDayOfMonth(1)) -> copy.say("app_support.sale_ends", "month" to end.monthValue, "day" to end.dayOfMonth)
        else -> null
    }
    val ownership = purchases.status(product)
    val price = purchases.prices[product]?.takeIf { onSale && ownership == null && purchases.ready }
    val opening = product != null && purchases.launching == product
    val status = when (ownership) {
        PurchaseStatus.OWNED -> copy.say(if (!hasProof) "app_support.owned_without_proof" else if (inUse) "faces.in_use" else "app_support.owned")
        PurchaseStatus.PENDING -> copy.say("app_support.pending")
        PurchaseStatus.CONFIRMING -> copy.say("app_support.confirming")
        PurchaseStatus.RETRYING -> copy.say("app_support.retrying")
        PurchaseStatus.REJECTED -> copy.say("app_support.rejected")
        null -> when {
            product != null && purchases.launchFailed == product -> copy.say("app_support.launch_failed")
            opening -> copy.say("common.working")
            (onSale || end == null) && purchases.checked && (!purchases.ready || price == null) -> copy.say("app_support.store_unavailable")
            else -> null
        }
    }
    val action = when {
        ownership == PurchaseStatus.OWNED && hasProof && !inUse -> SupportAction.USE
        price != null && purchases.ready && purchases.launching == null -> SupportAction.BUY
        else -> null
    }
    val button = when (action) {
        SupportAction.USE -> copy.say(if (permitted) "app_support.use" else "app_faces.use_after_check")
        SupportAction.BUY -> copy.say("app_support.buy")
        null -> null
    }
    return SupportOffer(price, sale, status, button, action)
}

/** The price comes from Play unchanged. An owned face keeps its label after the sale ends. */
internal fun purchaseLabel(copy: Copy, face: Face, purchases: PurchaseState, today: LocalDate): String? {
    val product = face.productId ?: return null
    return when {
        purchases.status(product) == PurchaseStatus.OWNED -> copy.say("app_support.owned")
        purchases.status(product) == PurchaseStatus.PENDING -> copy.say("app_support.pending")
        face.saleEndDate?.let(today::isAfter) == true -> copy.say("app_support.sold_out")
        face.saleEndDate != null && purchases.ready && purchases.status(product) == null -> purchases.prices[product]
        else -> null
    }
}

@Composable
internal fun SupportScreen(model: Model, outside: Outside) {
    LaunchedEffect(Unit) { model.refreshPurchases() }
    val purchases by model.purchases.state.collectAsState()
    val copy = model.copy
    val faces = supportFaces(model.faceCatalog, model.supportFaceCode)
    val today = taiwanToday()
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Type.gutter)
            .padding(top = 20.dp, bottom = 48.dp).testTag("support-page"),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Title(supportEntry(copy))
        Body(copy.say("app_support.free"))
        Body(copy.say("app_support.appearance"))
        Body(copy.say("app_support.recipient"))
        SitePage(copy.say("app_support.learn_more"), "support-details") { outside.open("${model.site}/support") }
        Body(copy.say("app_support.same_store"))
        Body(copy.say("app_support.one_proof"))
        if (faces.isEmpty()) {
            Body(copy.say(when {
                !model.catalogChecked -> "app_support.loading"
                model.faceCatalog == null -> "faces.unavailable"
                else -> "app_support.no_faces"
            }))
        }
        for (face in faces) {
            val offer = supportOffer(
                copy, face, purchases, today,
                hasProof = model.facesShortId != null,
                inUse = face.code == (model.faces?.face ?: model.kept?.face)?.code,
                permitted = model.supportPermit(System.currentTimeMillis()),
            )
            Rule()
            Subhead(face.name)
            SupportCard(model, face)
            offer.sale?.let { Small(it) }
            offer.price?.let { Body(it, strong = true) }
            offer.status?.let { Body(it, Modifier.testTag("support-status-${face.code}")) }
            offer.button?.let { label ->
                Button(label, Modifier.fillMaxWidth().testTag("support-action-${face.code}"), primary = true) {
                    when (offer.action) {
                        SupportAction.BUY -> model.buyFace(face)
                        SupportAction.USE -> model.useSupportFace(face)
                        null -> Unit
                    }
                }
            }
        }
        Rule()
        Body(copy.say("app_support.refund"))
        Body(copy.say("app_support.refund_policy"))
        Body(copy.say("app_support.refund_result"))
        Button(copy.say("common.back"), Modifier.fillMaxWidth().testTag("support-back"), onClick = model::closeSupport)
    }
}

/** A public thumbnail in the card frame also works before the holder has an island proof. */
@Composable
private fun SupportCard(model: Model, face: Face) {
    LaunchedEffect(face.thumbnail) { model.thumbnail(face.thumbnail) }
    val png = model.thumbnails[face.thumbnail]
    val bitmap = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    val frame = RoundedCornerShape(12.dp)
    Box(Modifier.fillMaxWidth().aspectRatio(360f / 227).background(Colours.soft, frame).border(1.dp, Colours.line, frame).clip(frame)) {
        if (bitmap != null) Image(bitmap, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
    }
}
