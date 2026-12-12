import StoreKit
import UIKit

/// Only app-owned, verified non-consumables unlock a face.
@MainActor
final class StoreKitFaceStore: FaceStore {
    private var products: [String: Product] = [:]

    func prices(for ids: Set<String>) async throws -> [String: String] {
        let listed = try await Product.products(for: ids).filter { $0.type == .nonConsumable }
        for product in listed { products[product.id] = product }
        return Dictionary(uniqueKeysWithValues: listed.map { ($0.id, $0.displayPrice) })
    }

    func entitlements() async -> [FaceStoreTransaction] {
        var owned: [FaceStoreTransaction] = []
        for await result in Transaction.currentEntitlements {
            if let transaction = Self.owned(result) { owned.append(transaction) }
        }
        guard !owned.isEmpty else { return [] }
        // Read unfinished after entitlements so a purchase that appears while
        // querying ownership cannot be mistaken for a previously finished one.
        var unfinished: Set<UInt64> = []
        for await result in Transaction.unfinished {
            if case .verified(let transaction) = result { unfinished.insert(transaction.id) }
        }
        for index in owned.indices {
            owned[index].needsRegistration = unfinished.contains(owned[index].id)
        }
        return owned
    }

    func observe(_ receive: @escaping @MainActor (FaceStoreUpdate) -> Void) async {
        for await result in Transaction.updates {
            if let transaction = Self.owned(result) {
                receive(.completed(transaction))
            } else if case .verified(let transaction) = result,
                      transaction.productType == .nonConsumable, transaction.ownershipType == .purchased,
                      transaction.revocationDate != nil {
                receive(.revoked(productID: transaction.productID, id: transaction.id))
                await transaction.finish()
            }
        }
    }

    func purchase(_ productID: String) async throws -> FaceStoreResult {
        guard let product = products[productID] else { throw StoreError.unavailable }
        switch try await product.purchase() {
        case .success(let verified):
            guard let transaction = Self.owned(verified), transaction.receipt.productID == productID else {
                return .unverified
            }
            return .completed(transaction)
        case .pending: return .pending
        case .userCancelled: return .cancelled
        @unknown default: throw StoreError.unavailable
        }
    }

    func restore() async throws { try await AppStore.sync() }

    func refund(_ id: UInt64) async throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive && $0.keyWindow != nil })
        else { throw StoreError.unavailable }
        _ = try await Transaction.beginRefundRequest(for: id, in: scene)
    }

    private enum StoreError: Error { case unavailable }

    private static func owned(_ result: VerificationResult<Transaction>) -> FaceStoreTransaction? {
        guard case .verified(let transaction) = result, transaction.productType == .nonConsumable,
              transaction.ownershipType == .purchased, transaction.revocationDate == nil
        else { return nil }
        let receipt = PurchaseReceipt(productID: transaction.productID, credential: result.jwsRepresentation)
        return FaceStoreTransaction(id: transaction.id, receipt: receipt, finish: { await transaction.finish() })
    }
}
