import SwiftUI
import UIKit
@testable import IamrealApp

/// Pictures of the screens as the app draws them, for people to look at:
/// CardProofView with a test's model, in the app's own window, written as
/// PNG files next to the back end's files (web/test-output/app/screens-ios).
@MainActor
enum Snapshot {
    private static var window: UIWindow?

    /// Nothing draws the model any more, until the next picture: what the screen does as it comes up has yet to happen.
    static func clear() { window?.rootViewController = nil }

    /// The pages slid sideways on the screen of the last picture, if it has any.
    static var pages: UIScrollView? {
        func find(_ view: UIView) -> UIScrollView? {
            if let scroll = view as? UIScrollView, scroll.isPagingEnabled { return scroll }
            return view.subviews.lazy.compactMap(find).first
        }
        return window.flatMap(find)
    }

    /// The last picture's screen as it is now.
    static func again(_ name: String) {
        guard let window else { return }
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
        try? image.pngData()?.write(to: Repository.root.appendingPathComponent("web/test-output/app/screens-ios/\(name).png"))
    }

    static func save(_ model: CardProofModel, as name: String, after: UInt64? = nil) async {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
        let window = self.window ?? UIWindow(windowScene: scene)
        self.window = window
        window.rootViewController = UIHostingController(rootView: CardProofView(model: model))
        window.makeKeyAndVisible()
        // One turn of the run loop, for SwiftUI to lay the screen out.
        // Right after a card proof, for the card to be put down as well (CardLanding).
        try? await Task.sleep(nanoseconds: after.map { $0 * 1_000_000 } ?? (model.screen.saysFinished ? 1_200_000_000 : 300_000_000))
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        let directory = Repository.root.appendingPathComponent("web/test-output/app/screens-ios")
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? image.pngData()?.write(to: directory.appendingPathComponent("\(name).png"))
    }
}
