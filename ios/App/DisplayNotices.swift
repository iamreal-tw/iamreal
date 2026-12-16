import Foundation

/// The account owner's selection from account-display. The visible card is compared on the device.
enum OwnerDisplay: Equatable {
    case unset
    case none
    case only(String?)
    case unavailable

    static func read(_ body: Data) -> Self {
        guard let answer = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else {
            return .unavailable
        }
        switch answer["selection"] {
        case is NSNull: return .unset
        case "none" as String: return .none
        case "only" as String:
            if answer["visible_card"] is NSNull { return .only(nil) }
            let alphabet = Set("0123456789ABCDEFGHJKMNPQRSTVWXYZ".utf8)
            guard let scopedID = answer["visible_card"] as? String, scopedID.utf8.count == 52,
                  scopedID.utf8.allSatisfy(alphabet.contains),
                  scopedID.last == "0" || scopedID.last == "G" else { return .unavailable }
            return .only(scopedID)
        default: return .unavailable
        }
    }

    func notice(scopedID: String?) -> String? {
        switch self {
        case .unset: return nil
        case .none: return "display_stop.before_hidden"
        case .only(let visible):
            guard let visible, let scopedID else { return "display_stop.before_selection_unknown" }
            return visible == scopedID ? nil : "display_stop.before_hidden"
        case .unavailable: return "display_stop.before_unavailable"
        }
    }
}

enum ProofDisplay: String, Codable {
    case pending
    case accountOwner
    case redacted
    case other
    case unavailable

    var hidesCard: Bool { hiddenNotice != nil }

    var hiddenNotice: String? {
        switch self {
        case .accountOwner: return "display_stop.owner_hidden"
        case .redacted: return "display_stop.redacted"
        case .other: return "display_stop.other_hidden"
        case .pending, .unavailable: return nil
        }
    }

    init?(flag: Any?) {
        switch flag {
        case nil: return nil
        case "redacted" as String: self = .redacted
        case "account_owner" as String: self = .accountOwner
        case "other" as String: self = .other
        default: self = .unavailable
        }
    }

    func blocks(_ copy: Copy) -> [Block] {
        let notice: [Block] = hiddenNotice.map { [.strong(copy($0))] } ?? []
        switch self {
        case .pending: return []
        case .redacted: return notice
        case .accountOwner:
            return notice + [.small(copy("display_stop.replacement_card"))]
        case .other:
            return notice + [
                .linked("", Button(label: copy("display_stop.terms"), action: .openDisplayTerms), "", small: true),
            ]
        case .unavailable:
            return [
                .strong(copy("display_stop.after_unavailable")),
                .buttons([Button(label: copy("progress.retry"), action: .retryKeptDisplay)]),
            ]
        }
    }
}
