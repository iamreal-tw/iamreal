import Foundation
import UserNotifications

/// The screens over the card proof: the settings, the screen to choose
/// the reminder's interval and time (from the home screen), and the feedback (from the settings, or 回報問題 of a card
/// proof that stopped). What they show is `schedule`, `settings` and
/// `feedback`; what their buttons do is here.
@MainActor
final class ReminderPages: ObservableObject {
    enum Page: Equatable {
        case settings
        case schedule
        case feedback
    }

    struct Dependencies {
        var reminders: Reminders
        var appCopy: Copy
        /// The service's name, for the header (card-proof.json's).
        var serviceName: String
        /// The site of this build: the questions, the terms and the privacy notice are its pages.
        var site: URL
        /// This app's version, as the settings write it.
        var version: String
        /// Opens an address in the browser.
        var open: (URL) -> Void
        /// A new feedback form, the request ID of a card proof that stopped in its text if there was one.
        var feedback: ((String?) -> FeedbackForm)?
        /// The island proof the phone keeps, whose rows the settings show.
        var kept: KeptProofs?
    }

    /// Starts a card proof, the settings closed: 把島民證明改到別的 Threads 帳號 and 停用 @alice 的島民證明, each with what it is for.
    var startCardProof: (Intent) -> Void = { _ in }
    /// Shows 換了新的自然人憑證, the settings closed.
    var showNewCard: () -> Void = {}

    /// The screens on top of the card proof, the last one showing.
    @Published private(set) var pages: [Page] = []
    @Published private(set) var schedule: ScheduleScreen
    @Published private(set) var settings: SettingsScreen
    /// The feedback being written, while its screen is open: dropped when it is left.
    @Published private(set) var feedback: FeedbackForm?

    private let deps: Dependencies
    private let screens: ReminderScreens

    // What the schedule screen has chosen.
    private var choice: ScheduleScreen.Choice = .interval(.suggested)
    /// The interval kept when a day is picked: the next card proof goes back to it.
    private var interval = Interval.suggested
    private var picked: Day
    private var time = TimeOfDay.evening
    private var refused = false
    /// "開啟提醒" or "儲存" was pressed and the system is being asked.
    private var confirming = false

    init(_ deps: Dependencies) {
        self.deps = deps
        screens = ReminderScreens(appCopy: deps.appCopy)
        picked = deps.reminders.pickable.lowerBound
        let offered = deps.reminders.offered
        schedule = screens.schedule(choice: .interval(offered.interval), time: offered.time, next: offered.next, pickable: deps.reminders.pickable, on: false, refused: false)
        settings = screens.settings(version: deps.version, kept: deps.kept?.proof)
        deps.kept?.observe { [weak self] in self?.drawSettings() }
    }

    /// 改成別的帳號, 停用 @alice 的島民證明: a card proof, from the settings (#736, 定了的, 8 and 11).
    func changeKeptProof(_ intent: Intent) {
        guard deps.kept?.proof != nil else { return }
        close()
        startCardProof(intent)
    }

    /// 我換了新的自然人憑證: what that means, before its card proof.
    func newCard() {
        guard deps.kept?.proof != nil else { return }
        close()
        showNewCard()
    }

    /// 讓這支手機忘記這張島民證明, once its question was answered: nothing of the island proof is left on the phone.
    /// False when the file could not be deleted: the settings say so under its row, still there to press again (#1299).
    @discardableResult
    func forgetKeptProof() -> Bool {
        let forgotten = deps.kept?.forget() ?? true
        forgetFailed = !forgotten
        drawSettings()
        return forgotten
    }

    /// The last forgetting could not delete the file.
    private var forgetFailed = false

    var serviceName: String { deps.serviceName }

    /// The day the schedule screen has chosen.
    var next: Day {
        choice == .pick ? picked : interval.after(deps.reminders.today)
    }

    /// The days that may be picked.
    var pickable: ClosedRange<Day> { deps.reminders.pickable }

    var chosenTime: TimeOfDay { time }

    // The settings --------------------------------------------------------------------

    func openSettings() {
        forgetFailed = false
        drawSettings()
        pages = [.settings]
    }

    /// The feedback, on top of what is showing (the settings, or the card
    /// proof's screen that stopped, which is there again when it is left).
    func openFeedback(requestID: String? = nil) {
        guard let make = deps.feedback else { return }
        feedback = make(requestID)
        pages.append(.feedback)
    }

    /// A row under the version on the settings: what it opens.
    func open(_ page: SettingsScreen.Link.Opens) {
        switch page {
        case .feedback: openFeedback()
        case .faq: openFAQ()
        case .terms: openTerms()
        case .privacy: openPrivacy()
        }
    }

    func openFAQ() { deps.open(deps.site.appendingPathComponent("faq")) }
    func openTerms() { deps.open(deps.site.appendingPathComponent("terms")) }
    func openPrivacy() { deps.open(deps.site.appendingPathComponent("privacy")) }

    private func drawSettings() {
        settings = screens.settings(version: deps.version, kept: deps.kept?.proof, forgetFailed: forgetFailed)
    }

    // The schedule screen -----------------------------------------------------------------

    /// From what the phone keeps, or the default: three months, 9:00 in
    /// the evening. A day kept that is not its interval from today was
    /// picked, or put off a week: it is shown picked, so that "儲存" keeps it.
    func openSchedule() {
        let reminders = deps.reminders
        let kept = reminders.settings ?? reminders.offered
        interval = kept.interval
        time = kept.time
        picked = kept.next
        choice = reminders.settings != nil && !reminders.countedFromToday && pickable.contains(kept.next) ? .pick : .interval(interval)
        refused = false
        pages.append(.schedule)
        drawSchedule()
    }

    func choose(_ choice: ScheduleScreen.Choice) {
        self.choice = choice
        if case .interval(let interval) = choice { self.interval = interval }
        drawSchedule()
    }

    func pick(_ day: Day) {
        guard pickable.contains(day) else { return }
        picked = day
        drawSchedule()
    }

    func setTime(_ time: TimeOfDay) {
        self.time = time
        drawSchedule()
    }

    /// "開啟提醒" or "儲存": sets the reminder as chosen, and goes back. When
    /// the system does not let the app notify, nothing is kept and the
    /// screen says so.
    func confirm() async {
        guard !confirming else { return }
        confirming = true
        defer { confirming = false }
        let picked = choice == .pick ? self.picked : nil
        if await deps.reminders.turnOn(interval: interval, time: time, picked: picked) {
            back()
        } else {
            refused = true
            drawSchedule()
        }
    }

    /// 關閉提醒: the reminder is taken away, what was kept of it deleted, and the home screen is back.
    func turnOff() {
        deps.reminders.turnOff()
        back()
    }

    func back() {
        if pages.popLast() == .feedback { feedback = nil }
    }

    /// Back to the card proof, from any of the screens.
    func close() {
        pages = []
        feedback = nil
    }

    private func drawSchedule() {
        schedule = screens.schedule(
            choice: choice, time: time, next: next, certificateEnds: deps.reminders.certificateEnds(before: next), pickable: pickable,
            on: deps.reminders.settings != nil, refused: refused)
    }
}

/// The system's notifications: the one reminder, with "一週後再提醒我" on it.
final class SystemNotifier: NSObject, Notifier, UNUserNotificationCenterDelegate {
    private static let identifier = "reminder"
    private static let category = "reminder"
    private static let snooze = "snooze"

    private let center = UNUserNotificationCenter.current()
    private let appCopy: Copy
    /// "一週後再提醒我" was pressed on the notification.
    var snoozed: (() async -> Void)?
    /// The notification was pressed: the app opens at the home screen.
    var opened: (() -> Void)?

    init(appCopy: Copy) {
        self.appCopy = appCopy
        super.init()
        let snooze = UNNotificationAction(identifier: Self.snooze, title: appCopy("notification.snooze"), options: [])
        center.setNotificationCategories([UNNotificationCategory(identifier: Self.category, actions: [snooze], intentIdentifiers: [], options: [])])
        center.delegate = self
    }

    func authorize() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
    }

    func schedule(at moment: Moment) async {
        let content = UNMutableNotificationContent()
        content.title = appCopy("notification.title")
        content.body = appCopy("notification.body")
        content.categoryIdentifier = Self.category
        content.sound = .default
        // The phone's own time zone, whatever it is on that day.
        let request = UNNotificationRequest(identifier: Self.identifier, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: moment.components, repeats: false))
        try? await center.add(request)
    }

    func cancel() {
        center.removePendingNotificationRequests(withIdentifiers: [Self.identifier])
        center.removeDeliveredNotifications(withIdentifiers: [Self.identifier])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let action = response.actionIdentifier
        Task { @MainActor in
            if action == Self.snooze {
                await self.snoozed?()
            } else if action == UNNotificationDefaultActionIdentifier {
                self.opened?()
            }
            completionHandler()
        }
    }

    /// While the app is open, the notification shows all the same.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
