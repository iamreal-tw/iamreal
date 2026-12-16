import SwiftUI
import XCTest
@testable import IamrealApp

extension CardProofTests {
    /// Store order differs from the order of the steps. Only the offline fake card is read.
    func testStoreScreens() async throws {
        guard let path = ProcessInfo.processInfo.environment["IAMREAL_STORE_SCREENS"] else {
            throw XCTSkip("Run store-images.sh on a dedicated iPhone Pro Max simulator")
        }
        let model = makeModel()
        XCTAssertEqual(model.copy("common.service_name"), "島民證明")
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true }

        func capture(_ name: String, _ screen: Screen) async throws {
            let view = ScreenView(screen: screen, copy: model.copy, pinText: .constant(screen.takesPIN ? backend.pin : ""),
                                  perform: { _ in }, type: { _, _ in }, onTestSite: false)
            window.rootViewController = UIHostingController(rootView: view.preferredColorScheme(.light))
            window.makeKeyAndVisible()
            try await Task.sleep(nanoseconds: 1_500_000_000)
            let shot = XCUIScreen.main.screenshot()
            let image = try XCTUnwrap(shot.image.cgImage)
            XCTAssertEqual(image.width, 1320)
            XCTAssertEqual(image.height, 2868)
            try shot.pngRepresentation.write(to: URL(fileURLWithPath: path).appendingPathComponent("phone-\(name).png"))
        }

        try await start(.get, in: model)
        model.perform(.stopDemo)
        try await capture("1-read", model.displayScreen)
        try await readsFirst(model, .get)
        model.type("alice", on: "threads")
        XCTAssertEqual(typed(in: model), "alice")
        try await capture("3-accounts", model.displayScreen)
        try await press("下一步", in: model)
        XCTAssertTrue(model.screen.takesPIN)
        XCTAssertTrue(model.screen.texts.contains("@alice"))
        try await capture("2-pin", model.displayScreen)

        // Reuse the finished example without submitting a declaration.
        let screens = Screens(copy: model.copy, appCopy: Copy.bundled("app"), host: "iamreal.tw")
        try await capture("4-home", ScreensTests.finishedHome(screens))
    }
}
