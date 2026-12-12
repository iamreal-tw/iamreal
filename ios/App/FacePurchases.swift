import Foundation

struct PurchaseReceipt: Equatable {
    let productID: String
    let credential: String

    var isValid: Bool {
        (1...8192).contains(credential.utf16.count) &&
            !credential.utf16.contains { $0 <= 0x20 || $0 == 0x7f }
    }
}

struct FaceStoreTransaction {
    let id: UInt64
    let receipt: PurchaseReceipt
    let finish: @MainActor () async -> Void
    var needsRegistration = true
}

enum FaceStoreResult {
    case completed(FaceStoreTransaction)
    case pending
    case cancelled
    case unverified
}

enum FaceStoreUpdate {
    case completed(FaceStoreTransaction)
    case revoked(productID: String, id: UInt64)
}

@MainActor
protocol FaceStore {
    func prices(for products: Set<String>) async throws -> [String: String]
    func entitlements() async -> [FaceStoreTransaction]
    func observe(_ receive: @escaping @MainActor (FaceStoreUpdate) -> Void) async
    func purchase(_ productID: String) async throws -> FaceStoreResult
    func restore() async throws
    func refund(_ id: UInt64) async throws
}

/// Store ownership and registration for the current app session. StoreKit
/// keeps unfinished transactions available across launches for registration.
@MainActor
final class FacePurchases {
    enum Status: String {
        case pending, confirming, owned, retrying, rejected
    }

    enum StoreAction { case restore, refund }

    private struct Purchase {
        var transaction: FaceStoreTransaction?
        var status: Status
    }

    private let store: FaceStore
    private let register: (PurchaseReceipt) async throws -> Void
    private var purchases: [String: Purchase] = [:]
    private var registrations: [String: Task<Void, Never>] = [:]
    private var applyWaits: [String: Task<Void, Never>] = [:]
    private var listener: Task<Void, Never>?
    private var inventoryRevision = 0
    private var inventoryQuery = 0
    private var priceQuery = 0

    private(set) var prices: [String: String] = [:]
    private(set) var pricesChecked = false
    private(set) var inventoryChecked = false
    private(set) var buying: String?
    private(set) var launchFailed: String?
    private(set) var storeAction: StoreAction?
    private(set) var storeActionFailed: StoreAction?
    var changed: () -> Void = {}

    init(store: FaceStore, register: @escaping (PurchaseReceipt) async throws -> Void) {
        self.store = store
        self.register = register
    }

    deinit {
        listener?.cancel()
        registrations.values.forEach { $0.cancel() }
        applyWaits.values.forEach { $0.cancel() }
    }

    func observe() {
        guard listener == nil else { return }
        listener = Task { [weak self, store] in
            await store.observe { [weak self] update in self?.accept(update) }
        }
    }

    var statuses: [String: Status] { purchases.mapValues(\.status) }
    var waitingToApply: Set<String> { Set(applyWaits.keys) }

    func owned(_ product: String) -> FaceStoreTransaction? {
        guard let purchase = purchases[product], purchase.status == .owned else { return nil }
        return purchase.transaction
    }

    func canApply(_ product: String) -> Bool {
        owned(product) != nil && applyWaits[product] == nil
    }

    func refreshOwnership() async {
        // A purchase or revocation observed while StoreKit is enumerating can
        // make its snapshot stale. Ask again before using it to remove entries.
        inventoryQuery += 1
        let query = inventoryQuery
        var revision: Int
        var owned: [FaceStoreTransaction]
        repeat {
            revision = inventoryRevision
            owned = await store.entitlements()
            guard query == inventoryQuery, !Task.isCancelled else { return }
        } while inventoryRevision != revision
        let present = Set(owned.map { $0.receipt.productID })
        for (product, purchase) in purchases where purchase.transaction != nil && !present.contains(product) {
            remove(product)
        }
        owned.forEach { accept($0) }
        inventoryChecked = true
        changed()
    }

    func refreshPrices(_ products: Set<String>) async {
        priceQuery += 1
        let query = priceQuery
        pricesChecked = false
        prices = prices.filter { products.contains($0.key) }
        changed()
        let found = products.isEmpty ? [:] : (try? await store.prices(for: products)) ?? [:]
        guard query == priceQuery else { return }
        prices = found.filter { products.contains($0.key) }
        pricesChecked = true
        changed()
    }

    func buy(_ product: String) async {
        guard inventoryChecked, prices[product] != nil, purchases[product] == nil,
              buying == nil, storeAction == nil else { return }
        buying = product
        launchFailed = nil
        changed()
        defer {
            buying = nil
            changed()
        }
        do {
            let result = try await store.purchase(product)
            switch result {
            case .completed(let transaction):
                accept(.completed(transaction))
            case .pending, .unverified:
                if purchases[product] == nil {
                    let status: Status
                    if case .pending = result { status = .pending } else { status = .rejected }
                    purchases[product] = Purchase(transaction: nil, status: status)
                }
            case .cancelled: break
            }
        } catch {
            launchFailed = product
        }
    }

    func restore() async {
        await withStoreAction(.restore) {
            try await store.restore()
            await refreshOwnership()
        }
    }

    func refund(_ product: String) async {
        guard let transaction = owned(product) else { return }
        await withStoreAction(.refund) { try await store.refund(transaction.id) }
    }

    private func withStoreAction(_ action: StoreAction, perform: () async throws -> Void) async {
        guard storeAction == nil, buying == nil else { return }
        storeAction = action
        storeActionFailed = nil
        changed()
        do {
            try await perform()
        } catch {
            storeActionFailed = action
        }
        storeAction = nil
        changed()
    }

    /// A refusal applies to the same entitlement that was sent, even if
    /// StoreKit supplied a newer signed representation of that transaction.
    func applyFailed(_ failure: BackendFailure, transactionID: UInt64, product: String) {
        guard purchases[product]?.transaction?.id == transactionID else { return }
        if failure.status == 429 || failure.status == 503 {
            applyWaits[product]?.cancel()
            applyWaits[product] = Task { [weak self] in
                guard await Self.wait(failure.retryDelay) else { return }
                self?.applyWaits[product] = nil
                self?.changed()
            }
        } else if let status = Self.refusal(failure) {
            purchases[product]?.status = status
            if status == .pending, let transaction = purchases[product]?.transaction {
                startRegistration(transaction)
            }
        }
        changed()
    }

    static func refusal(_ failure: BackendFailure) -> Status? {
        if failure.status == 503 || failure.status == 429 { return nil }
        switch failure.code {
        case "purchase_pending": return .pending
        case "purchase_invalid", "purchase_required", "product_mismatch", "purchase_revoked": return .rejected
        default: return nil
        }
    }

    private func accept(_ update: FaceStoreUpdate) {
        inventoryRevision += 1
        switch update {
        case .completed(let transaction):
            accept(transaction)
        case .revoked(let product, let id):
            if purchases[product]?.transaction?.id == id { remove(product) }
        }
        changed()
    }

    private func remove(_ product: String) {
        purchases[product] = nil
        registrations.removeValue(forKey: product)?.cancel()
        applyWaits.removeValue(forKey: product)?.cancel()
    }

    private func accept(_ transaction: FaceStoreTransaction) {
        let product = transaction.receipt.productID
        if purchases[product]?.transaction?.id == transaction.id {
            purchases[product]?.transaction = transaction
            return
        }
        remove(product)
        let status: Status = !transaction.receipt.isValid ? .rejected :
            transaction.needsRegistration ? .confirming : .owned
        purchases[product] = Purchase(transaction: transaction, status: status)
        if status == .confirming { startRegistration(transaction) }
    }

    private func startRegistration(_ transaction: FaceStoreTransaction) {
        let product = transaction.receipt.productID
        guard registrations[product] == nil else { return }
        registrations[product] = Task { [weak self, register] in
            while let latest = self?.purchases[product]?.transaction, !Task.isCancelled {
                do {
                    try await register(latest.receipt)
                    guard !Task.isCancelled else { return }
                    self?.registered(product, status: .owned)
                    await latest.finish()
                    return
                } catch {
                    guard !Task.isCancelled else { return }
                    let failure = error as? BackendFailure ?? BackendFailure(code: "network", requestID: nil)
                    let refusal = Self.refusal(failure)
                    let permanent = (400...499).contains(failure.status) && failure.status != 429 && refusal != .pending
                    if refusal == .rejected || permanent {
                        self?.registered(product, status: .rejected)
                        return
                    }
                    self?.purchases[product]?.status = refusal ?? .retrying
                    self?.changed()
                    guard await Self.wait(failure.retryDelay) else { return }
                }
            }
        }
    }

    private func registered(_ product: String, status: Status) {
        purchases[product]?.status = status
        registrations[product] = nil
        changed()
    }

    private static func wait(_ seconds: UInt64) async -> Bool {
        let (nanoseconds, overflow) = seconds.multipliedReportingOverflow(by: 1_000_000_000)
        do {
            try await Task.sleep(nanoseconds: overflow ? .max : nanoseconds)
            return true
        } catch {
            return false
        }
    }
}

extension BackendFailure {
    var retryDelay: UInt64 { max(1, retryAfter ?? 60) }
}
