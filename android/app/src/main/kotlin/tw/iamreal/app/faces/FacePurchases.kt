package tw.iamreal.app.faces

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import tw.iamreal.app.backend.ServerException

/** The original Play token stays in memory and goes only in a request body to our server. */
class PlayReceipt(val productId: String, val token: String)

internal const val STORE_RETRY_MS = 60_000L

internal sealed interface StorePurchase {
    val productId: String

    data class Pending(override val productId: String) : StorePurchase
    class Completed(val receipt: PlayReceipt, val acknowledged: Boolean) : StorePurchase {
        override val productId: String get() = receipt.productId
    }
}

internal enum class StoreLaunch { STARTED, CANCELLED, FAILED }

internal sealed interface StoreUpdate {
    data class Purchases(val purchases: List<StorePurchase>) : StoreUpdate
    data object Cancelled : StoreUpdate
    data object Failed : StoreUpdate
}

/** The Google Play operations used for non-consumable, one-time products. A null query failed. */
internal interface FaceStore {
    val updates: Flow<StoreUpdate>
    suspend fun queryPrices(products: Set<String>): Map<String, String>?
    suspend fun queryPurchases(): List<StorePurchase>?
    suspend fun launch(productId: String): StoreLaunch
}

/** Installers have no store adapter until Google Play Billing is approved. */
internal object UnavailableFaceStore : FaceStore {
    override val updates = emptyFlow<StoreUpdate>()
    override suspend fun queryPrices(products: Set<String>) = null
    override suspend fun queryPurchases() = null
    override suspend fun launch(productId: String) = StoreLaunch.FAILED
}

internal enum class PurchaseStatus { PENDING, CONFIRMING, OWNED, RETRYING, REJECTED }

internal fun purchaseRefusal(code: String): PurchaseStatus? = when (code) {
    "purchase_pending" -> PurchaseStatus.PENDING
    "purchase_invalid", "product_mismatch", "purchase_revoked", "purchase_required" -> PurchaseStatus.REJECTED
    else -> null
}

internal data class PurchaseState(
    val prices: Map<String, String> = emptyMap(),
    val statuses: Map<String, PurchaseStatus> = emptyMap(),
    val inventoryChecked: Boolean = false,
    val pricesChecked: Boolean = false,
    val ready: Boolean = false,
    val launching: String? = null,
    val launchFailed: String? = null,
) {
    val checked: Boolean get() = inventoryChecked && pricesChecked
    fun status(productId: String?) = statuses[productId]
}

/** Owns the in-memory Play state. Store queries and listener events are applied in order. */
internal class FacePurchases(
    private val store: FaceStore,
    private val scope: CoroutineScope,
    private val register: suspend (PlayReceipt) -> Unit,
) {
    private val mutex = Mutex()
    private val shown = MutableStateFlow(PurchaseState())
    val state = shown.asStateFlow()

    private val owned = MutableStateFlow<Map<String, PlayReceipt>>(emptyMap())
    private val latest = mutableMapOf<String, StorePurchase>()
    private val retries = mutableMapOf<String, Job>()
    private val inventory = mutableSetOf<String>()
    private class Refused(val token: String, val status: PurchaseStatus)
    private val refusals = mutableMapOf<String, Refused>()
    private var priceQuery = 0L

    fun receipt(productId: String): PlayReceipt? = owned.value[productId]

    suspend fun observe() = store.updates.collect { update ->
        mutex.withLock {
            val launching = shown.value.launching
            shown.value = shown.value.copy(launching = null, launchFailed = launching.takeIf { update == StoreUpdate.Failed })
            if (update is StoreUpdate.Purchases) update.purchases.forEach { accept(it) }
        }
    }

    suspend fun refreshOwnership() = mutex.withLock {
        inventory.clear()
        owned.value = emptyMap()
        shown.value = shown.value.copy(
            inventoryChecked = false, ready = false,
            statuses = shown.value.statuses.filterValues { it != PurchaseStatus.OWNED },
        )
        val purchases = store.queryPurchases()
        if (purchases != null) {
            val present = purchases.map { it.productId }.toSet()
            (latest.keys - present).forEach { product ->
                latest.remove(product)
                retries.remove(product)?.cancel()
                refusals.remove(product)
            }
            shown.value = shown.value.copy(
                statuses = shown.value.statuses.filterKeys { it in present },
                launching = shown.value.launching?.takeUnless { it in present },
            )
            purchases.forEach { accept(it) }
        }
        shown.value = shown.value.copy(inventoryChecked = true, ready = purchases != null, launchFailed = null)
    }

    suspend fun refreshPrices(products: Set<String>) {
        val query = mutex.withLock {
            shown.value = shown.value.copy(prices = emptyMap(), pricesChecked = false)
            ++priceQuery
        }
        val prices = if (products.isEmpty()) emptyMap() else store.queryPrices(products).orEmpty().filterKeys { it in products }
        mutex.withLock {
            if (query == priceQuery) shown.value = shown.value.copy(prices = prices, pricesChecked = true)
        }
    }

    /** A refusal of the face change applies only to the token that was actually sent. */
    suspend fun refused(receipt: PlayReceipt, code: String) = mutex.withLock {
        val product = receipt.productId
        val current = latest[product] as? StorePurchase.Completed
        if (current?.receipt?.token != receipt.token) return@withLock
        val status = purchaseRefusal(code) ?: return@withLock
        rememberRefusal(receipt, status)
        retries.remove(product)?.cancel()
    }

    suspend fun buy(productId: String) = mutex.withLock {
        val before = shown.value
        if (!before.ready || before.launching != null || before.status(productId) != null || before.prices[productId] == null) return@withLock
        shown.value = before.copy(launching = productId, launchFailed = null)
        val launched = store.launch(productId)
        if (launched != StoreLaunch.STARTED) {
            shown.value = shown.value.copy(launching = null, launchFailed = productId.takeIf { launched == StoreLaunch.FAILED })
        }
    }

    private suspend fun accept(purchase: StorePurchase) {
        val product = purchase.productId
        val previous = latest.put(product, purchase) as? StorePurchase.Completed
        inventory += product
        when (purchase) {
            is StorePurchase.Pending -> {
                retries.remove(product)?.cancel()
                owned.value -= product
                status(product, PurchaseStatus.PENDING)
            }
            is StorePurchase.Completed -> {
                val receipt = purchase.receipt
                val refusal = refusals[product]?.takeIf { it.token == receipt.token }?.status
                if (refusal == PurchaseStatus.REJECTED) {
                    status(product, refusal)
                } else if (purchase.acknowledged && refusal == null) {
                    retries.remove(product)?.cancel()
                    confirmed(receipt)
                } else if (previous?.receipt?.token != receipt.token || product !in retries) {
                    retries.remove(product)?.cancel()
                    if (owned.value[product]?.token != receipt.token) {
                        owned.value -= product
                        status(product, PurchaseStatus.CONFIRMING)
                    }
                    confirm(receipt)
                }
            }
        }
    }

    private suspend fun confirm(receipt: PlayReceipt) {
        val product = receipt.productId
        try {
            register(receipt)
            confirmed(receipt)
        } catch (e: ServerException) {
            when {
                e.code == "purchase_pending" -> status(product, PurchaseStatus.PENDING)
                e.status == 0 || e.status == 429 || e.status >= 500 -> status(product, PurchaseStatus.RETRYING)
                else -> {
                    rememberRefusal(receipt, PurchaseStatus.REJECTED)
                    return
                }
            }
            owned.value -= product
            retries[product] = scope.launch {
                delay(e.retryAfterMillis ?: STORE_RETRY_MS)
                mutex.withLock {
                    retries.remove(product)
                    confirm(receipt)
                }
            }
        }
    }

    private fun confirmed(receipt: PlayReceipt) {
        val product = receipt.productId
        refusals.remove(product)
        if (product in inventory) {
            owned.value += product to receipt
            status(product, PurchaseStatus.OWNED)
        } else {
            shown.value = shown.value.copy(statuses = shown.value.statuses - product)
        }
    }

    private fun rememberRefusal(receipt: PlayReceipt, status: PurchaseStatus) {
        val product = receipt.productId
        refusals[product] = Refused(receipt.token, status)
        owned.value -= product
        status(product, status)
    }

    private fun status(product: String, status: PurchaseStatus) {
        shown.value = shown.value.copy(statuses = shown.value.statuses + (product to status))
    }
}
