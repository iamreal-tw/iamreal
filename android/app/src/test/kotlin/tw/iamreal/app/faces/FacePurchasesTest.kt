package tw.iamreal.app.faces

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import tw.iamreal.app.backend.ServerException

class FacePurchasesTest {
    private val receipt = PlayReceipt("support.2027", "test-receipt")

    @Test
    fun `opening a screen restores completed purchases and registers those Play has not acknowledged`() = runBlocking {
        val store = FakeFaceStore()
        val sent = mutableListOf<PlayReceipt>()
        val purchases = FacePurchases(store, this) { sent += it }
        store.current = listOf(StorePurchase.Completed(receipt, acknowledged = false))

        purchases.refreshOwnership()

        assertEquals(PurchaseStatus.OWNED, purchases.state.value.status(receipt.productId))
        assertEquals(receipt, sent.single())
        assertEquals(receipt, purchases.receipt(receipt.productId))
    }

    @Test
    fun `pending payment cannot buy or apply again and completion registers without reopening the screen`() = runBlocking {
        val store = FakeFaceStore().apply { prices = mapOf(receipt.productId to "localized store price") }
        val sent = mutableListOf<PlayReceipt>()
        val purchases = FacePurchases(store, this) { sent += it }
        val updates = launch(start = CoroutineStart.UNDISPATCHED) { purchases.observe() }
        try {
            purchases.refreshOwnership()
            purchases.refreshPrices(setOf(receipt.productId))
            purchases.buy(receipt.productId)
            store.updates.emit(StoreUpdate.Purchases(listOf(StorePurchase.Pending(receipt.productId))))
            withTimeout(2_000) { purchases.state.first { it.status(receipt.productId) == PurchaseStatus.PENDING } }
            assertNull(purchases.receipt(receipt.productId))
            assertEquals(emptyList<PlayReceipt>(), sent)

            purchases.buy(receipt.productId)
            assertEquals(listOf(receipt.productId), store.launched)

            store.updates.emit(StoreUpdate.Purchases(listOf(StorePurchase.Completed(receipt, acknowledged = false))))
            withTimeout(2_000) { purchases.state.first { it.status(receipt.productId) == PurchaseStatus.OWNED } }
            assertEquals(listOf(receipt), sent)
        } finally {
            updates.cancelAndJoin()
        }
    }

    @Test
    fun `a revoked or missing purchase gives way to the store's next inventory`() = runBlocking {
        val store = FakeFaceStore().apply { current = listOf(StorePurchase.Completed(receipt, acknowledged = true)) }
        val purchases = FacePurchases(store, this) { error("Acknowledged receipts need no registration") }
        purchases.refreshOwnership()
        assertEquals(receipt, purchases.receipt(receipt.productId))

        store.current = emptyList()
        purchases.refreshOwnership()
        assertNull(purchases.state.value.status(receipt.productId))
        assertNull(purchases.receipt(receipt.productId))
    }

    @Test
    fun `query failure withholds the old Play account's purchase`() = runBlocking {
        val store = FakeFaceStore().apply { current = listOf(StorePurchase.Completed(receipt, acknowledged = true)) }
        val purchases = FacePurchases(store, this) { error("Acknowledged receipts need no registration") }
        purchases.refreshOwnership()
        assertEquals(receipt, purchases.receipt(receipt.productId))

        store.current = null
        purchases.refreshOwnership()
        assertNull(purchases.state.value.status(receipt.productId))
        assertNull(purchases.receipt(receipt.productId))
    }

    @Test
    fun `completed purchases are registered even while prices have not loaded`() = runBlocking {
        val store = FakeFaceStore().apply { current = listOf(StorePurchase.Completed(receipt, acknowledged = false)) }
        val pricesStarted = CompletableDeferred<Unit>()
        val pricesReady = CompletableDeferred<Unit>()
        store.beforePrices = {
            pricesStarted.complete(Unit)
            pricesReady.await()
        }
        val sent = mutableListOf<PlayReceipt>()
        val purchases = FacePurchases(store, this) { sent += it }
        val updates = launch(start = CoroutineStart.UNDISPATCHED) { purchases.observe() }
        val refresh = launch {
            purchases.refreshOwnership()
            purchases.refreshPrices(setOf(receipt.productId))
        }
        try {
            withTimeout(2_000) { pricesStarted.await() }
            assertEquals(listOf(receipt), sent)

            store.current = emptyList()
            withTimeout(2_000) { purchases.refreshOwnership() }
            assertNull(purchases.receipt(receipt.productId))

            val other = PlayReceipt("support.2028", "another-test-receipt")
            store.updates.emit(StoreUpdate.Purchases(listOf(StorePurchase.Completed(other, acknowledged = false))))
            withTimeout(2_000) { purchases.state.first { it.status(other.productId) == PurchaseStatus.OWNED } }
            assertEquals(listOf(receipt, other), sent)
        } finally {
            pricesReady.complete(Unit)
            refresh.join()
            updates.cancelAndJoin()
        }
    }

    @Test
    fun `a revoked token cannot be applied again and does not invalidate a newer purchase`() = runBlocking {
        val store = FakeFaceStore().apply { current = listOf(StorePurchase.Completed(receipt, acknowledged = true)) }
        val purchases = FacePurchases(store, this) { error("Acknowledged receipts need no registration") }
        purchases.refreshOwnership()
        purchases.refused(receipt, "purchase_revoked")
        purchases.refreshOwnership()
        assertNull(purchases.receipt(receipt.productId))
        assertEquals(PurchaseStatus.REJECTED, purchases.state.value.status(receipt.productId))

        val renewed = PlayReceipt(receipt.productId, "another-test-receipt")
        store.current = listOf(StorePurchase.Completed(renewed, acknowledged = true))
        purchases.refreshOwnership()
        purchases.refused(receipt, "purchase_revoked")
        assertEquals(renewed, purchases.receipt(receipt.productId))
    }

    @Test
    fun `a transient registration refusal retries before the purchase can be applied`() = runBlocking {
        val store = FakeFaceStore().apply { current = listOf(StorePurchase.Completed(receipt, acknowledged = false)) }
        var attempts = 0
        val purchases = FacePurchases(store, this) {
            if (++attempts == 1) throw ServerException("busy", 503, null, retryAfterMillis = 10)
        }

        purchases.refreshOwnership()
        assertEquals(PurchaseStatus.RETRYING, purchases.state.value.status(receipt.productId))
        assertNull(purchases.receipt(receipt.productId))
        withTimeout(2_000) { purchases.state.first { it.status(receipt.productId) == PurchaseStatus.OWNED } }
        assertEquals(2, attempts)
        assertEquals(receipt, purchases.receipt(receipt.productId))
    }
}

internal class FakeFaceStore : FaceStore {
    var current: List<StorePurchase>? = emptyList()
    var prices = emptyMap<String, String>()
    var beforePrices: suspend () -> Unit = {}
    var launchResult = StoreLaunch.STARTED
    val launched = mutableListOf<String>()
    override val updates = MutableSharedFlow<StoreUpdate>()

    override suspend fun queryPrices(products: Set<String>): Map<String, String> {
        beforePrices()
        return prices.filterKeys { it in products }
    }
    override suspend fun queryPurchases() = current
    override suspend fun launch(productId: String): StoreLaunch {
        launched += productId
        return launchResult
    }
}
