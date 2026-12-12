package tw.iamreal.app.ui

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate
import tw.iamreal.app.faces.Category
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FaceList
import tw.iamreal.app.faces.FacePurchases
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.faces.Failed
import tw.iamreal.app.faces.FakeFaceStore
import tw.iamreal.app.faces.PlayReceipt
import tw.iamreal.app.faces.PurchaseState
import tw.iamreal.app.faces.PurchaseStatus
import tw.iamreal.app.faces.StorePurchase
import tw.iamreal.app.faces.StoreUpdate

class SupportViewTest {
    private val copy = Copy(File(requireNotNull(System.getProperty("iamreal.copy")), "card-proof.json").readText())
    private val end = LocalDate.of(2027, 12, 31)
    private val supporter = Face("support-27", "2027 年度支持者卡面", "", "/face-img/support.png", productId = "support.2027", saleEndDate = end)
    private val free = Face("black-bear", "台灣黑熊", "", "/face-img/bear.png")
    private val product = requireNotNull(supporter.productId)
    private val list = FaceList(listOf(free, supporter), listOf(Category("support", "", listOf(supporter))), row = listOf(free))

    @Test
    fun `a visitor without a proof can open support and see that a purchase is theirs`() = runBlocking {
        assertEquals(copy.say("app_support.title"), supportEntry(copy))
        assertEquals(listOf(supporter), supportFaces(list, selected = null))
        val storePrice = "localized store price"
        val store = FakeFaceStore().apply { prices = mapOf(product to storePrice) }
        val registered = mutableListOf<PlayReceipt>()
        val purchases = FacePurchases(store, this) { registered += it }
        purchases.refreshOwnership()
        purchases.refreshPrices(setOf(product))
        val before = supportOffer(copy, supporter, purchases.state.value, end, hasProof = false, inUse = false)
        assertEquals(storePrice, before.price)
        assertEquals(copy.say("app_support.buy"), before.button)
        assertEquals(SupportAction.BUY, before.action)

        val updates = launch(start = CoroutineStart.UNDISPATCHED) { purchases.observe() }
        val receipt = PlayReceipt(product, "test-receipt")
        try {
            purchases.buy(product)
            assertEquals(listOf(product), store.launched)
            store.updates.emit(StoreUpdate.Purchases(listOf(StorePurchase.Completed(receipt, acknowledged = false))))
            val owned = withTimeout(2_000) { purchases.state.first { it.status(product) == PurchaseStatus.OWNED } }
            assertEquals(listOf(receipt), registered)
            val after = supportOffer(copy, supporter, owned, end, hasProof = false, inUse = false)
            assertEquals(copy.say("app_support.owned_without_proof"), after.status)
            assertNull(after.button)

            assertEquals(copy.say("app_support.use"), supportOffer(copy, supporter, owned, end, hasProof = true, inUse = false).button)
            assertEquals(listOf(free, supporter), homeFaceRow(list, owned))
            assertEquals(copy.say("app_support.owned"), purchaseLabel(copy, supporter, owned, end))
        } finally {
            updates.cancelAndJoin()
        }
    }

    @Test
    fun `an unowned face previews in the picker, then opens support even if the permit is expired`() {
        val picked = FacesState(list = list, face = null, image = null, picked = supporter.code, permitUntil = null, limit = 3)
        val page = facesPageView(copy, picked, 100, null)
        assertEquals(supporter.code, page.marked)
        assertEquals(copy.say("app_support.title"), page.categories.single().name)
        assertEquals(copy.say("app_support.title"), page.button)
        assertTrue(page.enabled)
        assertEquals(page.button, firstFaceView(copy, picked).button)
    }

    @Test
    fun `a paid face uses the same choice and renewal buttons as a free face once owned`() {
        val picked = FacesState(list = list, face = null, image = null, picked = supporter.code, permitUntil = 100)
        val owned = PurchaseState(statuses = mapOf(product to PurchaseStatus.OWNED))
        assertEquals(copy.say("faces.use"), facesPageView(copy, picked, 99, null, owned).button)
        assertEquals(copy.say("app_faces.use_after_check"), facesPageView(copy, picked, 100, null, owned).button)
        assertEquals(copy.say("app_faces.use_after_check"), firstFaceView(copy, picked, owned, now = 100).button)
        assertEquals(copy.say("app_faces.use_after_check"), supportOffer(copy, supporter, owned, end, hasProof = true, inUse = false, permitted = false).button)
    }

    @Test
    fun `the Taiwan sale date controls the price and purchase while a past purchase stays usable`() {
        val state = PurchaseState(prices = mapOf(product to "localized store price"), ready = true)
        val firstOfDecember = end.withDayOfMonth(1)
        fun offer(day: LocalDate, purchases: PurchaseState = state) = supportOffer(copy, supporter, purchases, day, hasProof = true, inUse = false)
        assertNull(offer(firstOfDecember.minusDays(1)).sale)
        assertEquals(copy.say("app_support.sale_ends", "month" to 12, "day" to 31), offer(firstOfDecember).sale)
        assertEquals(SupportAction.BUY, offer(end).action)
        assertEquals(copy.say("app_support.sold_out"), offer(end.plusDays(1)).sale)
        assertNull(offer(end.plusDays(1)).action)
        assertNull(offer(end.plusDays(1)).price)

        val owned = state.copy(statuses = mapOf(product to PurchaseStatus.OWNED))
        assertEquals(SupportAction.USE, offer(end.plusDays(1), owned).action)
        assertEquals(copy.say("app_support.owned"), purchaseLabel(copy, supporter, owned, end.plusDays(1)))
    }

    @Test
    fun `pending payment shows the shared text without a purchase or apply action`() {
        val state = PurchaseState(statuses = mapOf(product to PurchaseStatus.PENDING), prices = mapOf(product to "localized store price"), ready = true)
        val offer = supportOffer(copy, supporter, state, end, hasProof = true, inUse = false)
        assertEquals(copy.say("app_support.pending"), offer.status)
        assertEquals(offer.status, purchaseLabel(copy, supporter, state, end))
        assertNull(offer.price)
        assertNull(offer.button)
    }

    @Test
    fun `a busy paid face stays owned while the picker waits to let the user resend`() {
        val owned = PurchaseState(statuses = mapOf(product to PurchaseStatus.OWNED))
        val waiting = FacesState(list = list, face = null, image = null, picked = supporter.code, permitUntil = 200, failed = Failed.RetryAfter(100))

        val before = facesPageView(copy, waiting, 99, null, owned)
        assertEquals(copy.say("app_support.apply_busy"), before.stops)
        assertEquals(supporter.code, before.marked)
        assertEquals(false, before.enabled)
        assertTrue(facesPageView(copy, waiting, 100, null, owned).enabled)
        assertEquals(copy.say("app_support.owned"), purchaseLabel(copy, supporter, owned, end))
    }
}
