import Foundation

extension FacePurchases {
    /// Store state shown on screen, with no transaction credentials.
    struct Display {
        var prices: [String: String] = [:]
        var statuses: [String: Status] = [:]
        var waitingToApply: Set<String> = []
        var checked = false
        var buying: String?
        var launchFailed: String?
        var storeAction: StoreAction?
        var storeActionFailed: StoreAction?

        var working: Bool { buying != nil || storeAction != nil }

        func canApply(_ product: String) -> Bool {
            statuses[product] == .owned && !waitingToApply.contains(product)
        }
    }

    var display: Display {
        Display(prices: prices, statuses: statuses, waitingToApply: waitingToApply,
                checked: pricesChecked && inventoryChecked, buying: buying, launchFailed: launchFailed,
                storeAction: storeAction, storeActionFailed: storeActionFailed)
    }
}

extension Screens {
    struct SupportState {
        var list: FaceList?
        var selected: String?
        var thumbnails: [String: Data]
        var listFailed: Bool
        var store: FacePurchases.Display
        var today: Day
        var hasProof: Bool
        var inUse: String?
        var permitted: Bool
    }

    static func supporterFaces(_ list: FaceList?, selected: String?) -> [FaceList.Face] {
        let paid = list?.faces.filter { $0.productID != nil } ?? []
        if let one = paid.first(where: { $0.code == selected }) { return [one] }
        return paid.sorted { ($0.saleEnd ?? Day(0, 1, 1)) > ($1.saleEnd ?? Day(0, 1, 1)) }
    }

    var supportEntry: Button { Button(label: copy("app_support.title"), action: .openSupport(nil)) }

    func purchaseLabel(_ face: FaceList.Face, _ store: FacePurchases.Display, today: Day) -> String? {
        guard let product = face.productID else { return nil }
        switch store.statuses[product] {
        case .owned: return copy("app_support.owned")
        case .pending: return copy("app_support.pending")
        default:
            guard let end = face.saleEnd else { return nil }
            if today > end { return copy("app_support.sold_out") }
            return store.statuses[product] == nil && store.checked ? store.prices[product] : nil
        }
    }

    func support(_ state: SupportState) -> Screen {
        var blocks: [Block] = [
            .title(supportEntry.label),
            .text(copy("app_support.free")),
            .text(copy("app_support.appearance")),
            .text(copy("app_support.recipient")),
            .action(Button(label: copy("app_support.learn_more"), action: .supportDetails)),
            .text(copy("app_support.apple_same_store")),
            .text(copy("app_support.one_proof"))
        ]
        let faces = Self.supporterFaces(state.list, selected: state.selected)
        if faces.isEmpty {
            let key = state.listFailed ? "faces.unavailable" :
                state.list == nil ? "app_support.loading" : "app_support.no_faces"
            blocks.append(.text(copy(key)))
        }
        for face in faces {
            guard let product = face.productID else { continue }
            blocks += supportOffer(face, product: product, state: state)
        }
        blocks += [
            .sectionRule,
            .text(copy("app_support.apple_refund_policy")),
            .text(copy("app_support.refund_result"))
        ]
        if state.store.storeActionFailed == .refund { blocks.append(.text(copy("app_support.apple_refund_failed"))) }
        if state.store.storeActionFailed == .restore { blocks.append(.text(copy("app_support.apple_restore_failed"))) }
        blocks.append(.button(Button(label: copy(state.store.storeAction == .restore ? "common.working" : "app_support.apple_restore"),
                                     action: .restorePurchases, enabled: !state.store.working), main: false))
        return Screen(step: .support, blocks: blocks,
                      buttons: [Button(label: copy("common.back"), action: .back, enabled: !state.store.working)],
                      mainButton: false)
    }

    private func supportOffer(_ face: FaceList.Face, product: String, state: SupportState) -> [Block] {
        let store = state.store
        var blocks: [Block] = [.sectionRule, .subheading(face.name), .faceThumbnail(state.thumbnails[face.code])]
        let onSale = face.saleEnd.map { state.today <= $0 } ?? false
        if let end = face.saleEnd {
            if !onSale {
                blocks.append(.small(copy("app_support.sold_out")))
            } else if state.today >= Day(end.year, end.month, 1) {
                blocks.append(.small(copy("app_support.sale_ends", ["month": String(end.month), "day": String(end.day)])))
            }
        }
        switch store.statuses[product] {
        case .owned:
            let key = !state.hasProof ? "app_support.owned_without_proof" :
                state.inUse == face.code ? "faces.in_use" : "app_support.owned"
            blocks.append(.text(copy(key)))
            if state.hasProof, state.inUse != face.code {
                blocks.append(.button(Button(label: copy(state.permitted ? "app_support.use" : "app_faces.use_after_check"),
                                             action: .useSupportFace(face.code),
                                             enabled: store.canApply(product) && !store.working), main: true))
            }
            blocks.append(.button(Button(label: copy("app_support.apple_refund"), action: .refundFace(face.code),
                                         enabled: !store.working), main: false))
        case let status?:
            blocks.append(.text(copy("app_support.\(status.rawValue)")))
        case nil:
            let price = onSale && store.checked ? store.prices[product] : nil
            if let price { blocks.append(.strong(price)) }
            if store.buying == product {
                blocks.append(.text(copy("common.working")))
            } else if store.launchFailed == product {
                blocks.append(.text(copy("app_support.apple_launch_failed")))
            } else if store.checked, price == nil, onSale || face.saleEnd == nil {
                blocks.append(.text(copy("app_support.apple_store_unavailable")))
            }
            if price != nil {
                blocks.append(.button(Button(label: copy("app_support.buy"), action: .buyFace(face.code),
                                             enabled: !store.working), main: true))
            }
        }
        return blocks
    }
}
