import Foundation
@testable import IamrealApp

extension CopyDocument {
    /// The documents, and with them the sentences of the signing screens and
    /// of a new card, which so far are only in design/copy/card-proof.json
    /// (`app_sign`, `app_new_card`) and the two new rows of the settings in
    /// app.json: each with the document's example in the place of what is
    /// filled in. Once card-proof.md and app.md have them, `load` is enough.
    static func loadWithTheSignFlow() throws -> CopyDocument {
        let card = try entries("design/copy/card-proof.json")
        let app = try entries("design/copy/app.json")
        let sign = card["app_sign"] ?? [:]
        let examples = [
            "platform": "Threads", "account": "@alice", "date": "2026-11-16",
            "spot": card["app_read"]?["spot_iphone"] ?? "",
            "cannot_delete": sign["cannot_delete"] ?? "",
            "privacy_statement": card["confirm"]?["privacy_statement"] ?? "",
            "change_card": sign["change_card"] ?? "",
        ]
        let settings = ["new_card", "new_card_means"].compactMap { app["settings"]?[$0] }
        let sentences = Array(sign.values) + Array((card["app_new_card"] ?? [:]).values) + settings
        let filled = sentences.map { sentence in
            examples.reduce(sentence) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
        }
        return CopyDocument(text: ([try load().text] + filled).joined(separator: "\n"))
    }

    private static func entries(_ path: String) throws -> [String: [String: String]] {
        let sections = try JSONSerialization.jsonObject(with: Repository.data(path)) as? [String: Any] ?? [:]
        return sections.compactMapValues { $0 as? [String: String] }
    }
}

/// The app's `Button`, for a test file that has SwiftUI's too: the module's
/// name, which would tell them apart, is also the name of a type in it.
typealias ScreenButton = Button
