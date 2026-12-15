import Foundation

/// The early-access code (#1759). While the server's config says
/// `early_access`, a card proof starts only with one of the maintainer's
/// codes, sent in the `Early-Access-Code` header of the challenge request
/// and of the submission; the server refuses a missing or unknown one with
/// 403 `early_access` (docs/api/card-proof.md). The code typed stays in
/// memory while the app runs, so it is not asked for again; it is written
/// nowhere (ADR-0016 lists what the phone keeps). One the server refused is
/// forgotten, and so is the code once the config no longer asks for one.
///
/// Read by HTTPBackend off the main actor, written by the model on it.
final class EarlyAccess: @unchecked Sendable {
    /// The header the code goes in.
    static let header = "Early-Access-Code"
    /// The error code of the server's 403.
    static let refusal = "early_access"

    private let lock = NSLock()
    private var current: String?

    /// What the requests carry: the code typed; nil: none.
    var code: String? { lock.withLock { current } }

    /// The code as typed, its full-width letters and digits made half-width (NFKC), without the spaces and line breaks
    /// around it; the server compares the rest as it is, capitals and all (as the site does,
    /// design/copy/card-proof/early-access.md).
    static func tidy(_ typed: String) -> String {
        typed.precomposedStringWithCompatibilityMapping.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Whether `code`, tidied, can go in a header: visible ASCII only (0x21 to 0x7E). Any other is no code of the
    /// maintainer's, and is not sent.
    static func sendable(_ code: String) -> Bool {
        !code.isEmpty && code.utf8.allSatisfy { (0x21...0x7E).contains($0) }
    }

    /// The code the cardholder typed, sent from now on: none if it cannot be sent.
    func typed(_ text: String) {
        let code = Self.tidy(text)
        lock.withLock { current = Self.sendable(code) ? code : nil }
    }

    /// Refused by the server, or no longer asked for.
    func forget() {
        lock.withLock { current = nil }
    }

    /// Whether `config`, the body of GET /api/v1/config, asks for a code: its `early_access` is true.
    static func asked(_ config: Data) -> Bool {
        guard let body = try? JSONSerialization.jsonObject(with: config) as? [String: Any] else { return false }
        return body["early_access"] as? Bool == true
    }

    /// Whether `stop` is the server's refusal of the code.
    static func refused(_ stop: CardProofFlow.Stop) -> Bool {
        if case .server(let failure) = stop { return failure.code == refusal }
        return false
    }
}
