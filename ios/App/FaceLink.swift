import SwiftUI

enum FaceLink {
    /// The only accepted incoming URL is a canonical face link (#1050).
    @MainActor
    static func deliver(_ url: URL, to choose: (String) async -> Void) async {
        let prefix = "https://\(AppEnvironment.appLinkHost)/faces/"
        let address = url.absoluteString
        guard address.hasPrefix(prefix) else { return }
        let code = address.dropFirst(prefix.count)
        // Face ID in spec/scope.md. The raw spelling also rejects encoded paths and URL suffixes.
        let bytes = code.utf8
        let alphanumeric: (UInt8) -> Bool = { (97...122).contains($0) || (48...57).contains($0) }
        guard (1...11).contains(bytes.count),
              let first = bytes.first, alphanumeric(first),
              let last = bytes.last, alphanumeric(last),
              bytes.allSatisfy({ alphanumeric($0) || $0 == 45 })
        else { return }
        await choose(String(code))
    }
}

extension View {
    func opensFaceLinks(_ choose: @escaping @MainActor (String) async -> Void) -> some View {
        onOpenURL { url in
            Task { @MainActor in await FaceLink.deliver(url, to: choose) }
        }
    }
}
