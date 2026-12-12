import SwiftUI
import UIKit

/// The iOS app: the splash screen (SplashView), then the home screen and
/// the card proof (CardProofView); over it the settings and the screen to choose
/// the reminder's interval and time (ReminderViews), and the feedback
/// (FeedbackView).
@main
struct IamrealApp: App {
    @StateObject private var model: CardProofModel
    @StateObject private var pages: ReminderPages
    @State private var opening = true
    @Environment(\.scenePhase) private var scenePhase
    /// The system's notifications. Made as the app starts, before the
    /// system hands it what was pressed on a notification.
    private let notifier: SystemNotifier

    init() {
        let appCopy = Copy.bundled("app")
        let copy = Copy.bundled()
        let notifier = SystemNotifier(appCopy: appCopy)
        // Feedback goes to the site of this build, on a session of its own made as the card proof's is.
        let feedbackBackend = HTTPBackend(site: AppEnvironment.site, publicFiles: AppEnvironment.publicFiles)
        let reminders = Reminders(store: StoredReminder(), notifier: notifier)
        // The island proof the phone keeps (ADR-0016), asked about (on a session of its own, as ephemeral as the card proof's) never when the app opens (KeptProofs).
        let kept = KeptProofs(store: FileKeptProofStore(), backend: HTTPBackend(site: AppEnvironment.site, publicFiles: AppEnvironment.publicFiles))
        let pages = ReminderPages(ReminderPages.Dependencies(
            reminders: reminders,
            appCopy: appCopy,
            serviceName: copy("common.service_name"),
            site: AppEnvironment.site,
            version: SettingsScreen.version(
                appCopy: appCopy,
                version: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                build: Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
                development: AppEnvironment.app == .development),
            open: { UIApplication.shared.open($0) },
            feedback: { requestID in
                FeedbackForm(FeedbackForm.Dependencies(
                    appCopy: appCopy,
                    device: .ofThisPhone(),
                    backend: feedbackBackend,
                    openPrivacy: { UIApplication.shared.open(AppEnvironment.privacyOnFeedback) }), requestID: requestID)
            },
            kept: kept))
        let model = CardProofModel.ofThisBuild(copy: copy, appCopy: appCopy, reminders: reminders, pages: pages, kept: kept)
        pages.startCardProof = { [weak model] in model?.perform(.start($0)) }
        pages.showNewCard = { [weak model] in model?.perform(.newCard) }
        notifier.snoozed = { [weak model] in await model?.snoozeReminder() }
        notifier.opened = { [weak model, weak pages] in
            pages?.close()
            model?.openedFromReminder()
        }
        self.notifier = notifier
        _model = StateObject(wrappedValue: model)
        _pages = StateObject(wrappedValue: pages)
    }

    var body: some Scene {
        WindowGroup {
            // Under the tests of Tests/, which run inside the app, the app
            // itself shows nothing and asks the test site for nothing: each
            // test makes its own model, against a back end of its own.
            if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil {
                Group {
                    if opening {
                        SplashView(appCopy: Copy.bundled("app"))
                    } else {
                        Group {
                            switch pages.pages.last {
                            case .schedule: ScheduleView(pages: pages)
                            case .settings: SettingsView(pages: pages)
                            case .feedback:
                                if let form = pages.feedback { FeedbackView(pages: pages, form: form) }
                            case nil: CardProofView(model: model)
                            }
                        }
                        // The card proof, the settings and the reminder's page take each other's place at once.
                        .transaction { $0.animation = nil }
                    }
                }
                .opensFaceLinks { code in
                    guard pages.pages.isEmpty else { return }
                    await model.openFaceLink(code)
                }
                // The colors are design/tokens.json's, whatever the phone's appearance.
                .preferredColorScheme(.light)
                // Back from the system's settings, where notifications may have been allowed.
                .onChange(of: scenePhase) { phase in
                    model.seen(CardProofModel.Seen(phase))
                }
                .task {
                    // The server is asked for its config while the splash screen is up.
                    model.open()
                    model.openPurchases()
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    withAnimation(.easeOut(duration: 0.2)) { opening = false }
                }
            }
        }
    }
}

extension CardProofModel {
    /// The card proof of this build: the site and the proof log of
    /// AppEnvironment, the core's own session (MOICA's keys), the files
    /// the app carries.
    static func ofThisBuild(copy: Copy, appCopy: Copy, reminders: Reminders, pages: ReminderPages, kept: KeptProofs) -> CardProofModel {
        let backend = HTTPBackend(site: AppEnvironment.site, publicFiles: AppEnvironment.publicFiles)
        let flow = CardProofFlow.Dependencies(
            proofLog: AppEnvironment.proofLog,
            backend: backend,
            card: NFCCard(copy: copy),
            clock: Date.init,
            crlNumbers: StoredCRLNumbers(),
            openSession: { try DeviceCore.Session(AppEnvironment.proofLog) },
            proofFiles: BundledFile.proofFiles(for:),
            counts: Counts.ofThisDevice(backend: backend),
            beginCRLDownload: beginCRLDownload,
            interruptedProof: InterruptedProof())
        return CardProofModel(CardProofModel.Dependencies(
            flow: flow,
            copy: copy,
            appCopy: appCopy,
            reminders: reminders,
            openSchedule: { [weak pages] in pages?.openSchedule() },
            openSettings: { [weak pages] in pages?.openSettings() },
            site: AppEnvironment.site,
            open: { UIApplication.shared.open($0) },
            copyText: { UIPasteboard.general.string = $0 },
            share: share,
            canReadCards: { NFCCard.available },
            minApp: { config, now in MinApp.read(config: config, build: Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String, now: now) },
            storePage: AppEnvironment.storePage,
            openFeedback: { [weak pages] requestID in pages?.openFeedback(requestID: requestID) },
            kept: kept,
            faces: backend,
            purchases: FacePurchases(store: StoreKitFaceStore(), register: backend.registerPurchase),
            accountDisplay: backend.accountDisplay,
            keepAwake: { UIApplication.shared.isIdleTimerDisabled = $0 }))
    }

    /// The system can give the request time to finish if the phone is locked. It can take that time
    /// back, and either way the request and the signatures still have their own deadlines.
    private static func beginCRLDownload() -> @MainActor () -> Void {
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let end: @MainActor () -> Void = {
            guard task != .invalid else { return }
            let finished = task
            task = .invalid
            app.endBackgroundTask(finished)
        }
        task = app.beginBackgroundTask(withName: "CRL download", expirationHandler: end)
        return end
    }

    /// The system's share sheet with `text`, over what the app shows.
    private static func share(_ text: String) {
        let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        UIApplication.shared.presentOverApp(sheet)
    }
}

extension UIApplication {
    /// Present a system view controller over the app's window.
    func presentOverApp(_ controller: UIViewController) {
        var top = connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        top?.present(controller, animated: true)
    }
}

/// The words on every screen that are not the card proof's, read once from
/// design/copy/app.json.
enum ScreenCopy {
    /// design/copy/app.md, "測試網站的標示": the mark of the test site.
    static let testSite: String = {
        let appCopy = Copy.bundled("app")
        return appCopy("test_site.mark")
    }()
}
