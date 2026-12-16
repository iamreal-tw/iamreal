import SwiftUI
import XCTest
@testable import IamrealApp

/// The reminder to come back for a card proof (#93): which day it is set
/// for, and what the phone keeps of it. No notification is sent: the
/// system's is replaced by a notifier that writes down what it was asked.
@MainActor
final class ReminderTests: XCTestCase {
    private var store: MemoryReminderStore!
    private var notifier: FakeNotifier!
    private var now = at(2026, 11, 16) // a Monday

    /// Noon of a day in Taiwan.
    private static func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 12, _ minute: Int = 0) -> Date {
        taipei.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private static let taipei: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return calendar
    }()

    override func setUp() {
        store = MemoryReminderStore()
        notifier = FakeNotifier()
    }

    private func reminders() -> Reminders {
        Reminders(store: store, notifier: notifier, clock: { [unowned self] in self.now }, calendar: Self.taipei)
    }

    func testThreeMonthsIsTwelveWeeksOnTheSameWeekday() async {
        let reminders = reminders()
        let on = await reminders.turnOn(interval: .weeks12, time: .evening)
        XCTAssertTrue(on)
        XCTAssertTrue(reminders.countedFromToday)
        XCTAssertEqual(reminders.settings?.next, Day(2027, 2, 8))
        XCTAssertEqual(reminders.settings?.next.weekday, 2) // Monday, as today
        XCTAssertEqual(notifier.scheduled, [Moment(day: Day(2027, 2, 8), time: TimeOfDay(hour: 21, minute: 0))])
    }

    func testOneMonthIsFourWeeksAndSixMonthsTwentySix() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks4, time: .evening)
        XCTAssertEqual(store.kept?.next, Day(2026, 12, 14))
        await reminders.turnOn(interval: .weeks26, time: TimeOfDay(hour: 7, minute: 30))
        XCTAssertEqual(store.kept, ReminderSettings(interval: .weeks26, time: TimeOfDay(hour: 7, minute: 30), next: Day(2027, 5, 17)))
        XCTAssertEqual(notifier.scheduled.last, Moment(day: Day(2027, 5, 17), time: TimeOfDay(hour: 7, minute: 30)))
        XCTAssertEqual(Day(2027, 5, 17).weekday, Day(2026, 11, 16).weekday)
    }

    /// Across the end of February and of a year, and from another weekday.
    func testTheWeeksAreCountedAcrossMonthsAndYears() async {
        now = Self.at(2027, 12, 30) // a Thursday
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: .evening)
        XCTAssertEqual(reminders.settings?.next, Day(2028, 3, 23))
        XCTAssertEqual(reminders.settings?.next.weekday, 5)
    }

    func testAPickedDayIsForThisTimeOnly() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: .evening, picked: Day(2027, 1, 1))
        XCTAssertEqual(store.kept, ReminderSettings(interval: .weeks12, time: .evening, next: Day(2027, 1, 1)))
        // The next card proof goes back to the interval.
        now = Self.at(2026, 12, 31)
        await reminders.cardProofDone(validUntil: nil)
        XCTAssertEqual(store.kept?.next, Day(2027, 3, 25))
        XCTAssertEqual(notifier.scheduled.last, Moment(day: Day(2027, 3, 25), time: .evening))
    }

    func testADayFromTomorrowToAYearFromTodayCanBePicked() async {
        let reminders = reminders()
        XCTAssertEqual(reminders.pickable, Day(2026, 11, 17)...Day(2027, 11, 16))
        // Outside: the interval, as if no day was picked.
        await reminders.turnOn(interval: .weeks4, time: .evening, picked: Day(2026, 11, 16))
        XCTAssertEqual(store.kept?.next, Day(2026, 12, 14))
        await reminders.turnOn(interval: .weeks4, time: .evening, picked: Day(2027, 11, 17))
        XCTAssertEqual(store.kept?.next, Day(2026, 12, 14))
        await reminders.turnOn(interval: .weeks4, time: .evening, picked: Day(2027, 11, 16))
        XCTAssertEqual(store.kept?.next, Day(2027, 11, 16))
    }

    func testEveryCardProofSetsTheReminderAgainAsLastChosen() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks4, time: TimeOfDay(hour: 20, minute: 15))
        now = Self.at(2026, 12, 3)
        await reminders.cardProofDone(validUntil: nil)
        XCTAssertEqual(store.kept, ReminderSettings(interval: .weeks4, time: TimeOfDay(hour: 20, minute: 15), next: Day(2026, 12, 31)))
        XCTAssertEqual(notifier.scheduled.last, Moment(day: Day(2026, 12, 31), time: TimeOfDay(hour: 20, minute: 15)))
        // Not asked again.
        XCTAssertEqual(notifier.asked, 1)
    }

    func testACardProofSetsNothingWhileTheReminderIsOff() async {
        let reminders = reminders()
        await reminders.cardProofDone(validUntil: nil)
        XCTAssertNil(store.kept)
        XCTAssertEqual(notifier.scheduled, [])
        XCTAssertEqual(notifier.asked, 0)
    }

    func testAWeekLaterComesSevenDaysFromTodayAtTheSameTime() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: TimeOfDay(hour: 21, minute: 30))
        now = Self.at(2027, 2, 8)
        await reminders.snooze()
        XCTAssertEqual(store.kept, ReminderSettings(interval: .weeks12, time: TimeOfDay(hour: 21, minute: 30), next: Day(2027, 2, 15)))
        XCTAssertEqual(notifier.scheduled.last, Moment(day: Day(2027, 2, 15), time: TimeOfDay(hour: 21, minute: 30)))
        // As many times as the cardholder asks.
        now = Self.at(2027, 2, 16)
        await reminders.snooze()
        XCTAssertEqual(store.kept?.next, Day(2027, 2, 23))
        XCTAssertEqual(reminders.settings?.next, Day(2027, 2, 23))
    }

    func testAWeekLaterDoesNothingWhileTheReminderIsOff() async {
        let reminders = reminders()
        await reminders.snooze()
        XCTAssertNil(store.kept)
        XCTAssertEqual(notifier.scheduled, [])
    }

    func testTurningTheReminderOffLeavesOnlyThatItWasAskedAbout() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: .evening)
        reminders.turnOff()
        XCTAssertNil(store.kept)
        XCTAssertTrue(store.asked)
        XCTAssertFalse(reminders.ask)
        XCTAssertNil(reminders.settings)
        XCTAssertEqual(notifier.cancelled, 1)
        XCTAssertEqual(notifier.scheduled, [])
    }

    /// The home screen asks until it is answered, and never again: not in the app opened again either.
    func testTheReminderIsAskedAboutUntilAnswered() async {
        let first = reminders()
        XCTAssertTrue(first.ask)
        await first.cardProofDone(validUntil: nil)
        XCTAssertTrue(first.ask, "a card proof answers nothing")
        XCTAssertTrue(reminders().ask)
        var told = 0
        first.observe { told += 1 }
        first.answered()
        first.answered()
        XCTAssertEqual(told, 1)
        XCTAssertFalse(first.ask)
        XCTAssertFalse(reminders().ask)
        XCTAssertNil(store.kept)
        XCTAssertEqual(notifier.asked, 0)
    }

    /// Asked about, the certificate is held against three months from today; on, against the next reminder; off, against nothing.
    func testACertificateThatEndsBeforeTheReminder() async {
        let reminders = reminders()
        let screens = ReminderScreens(appCopy: Copy.bundled("app"))
        let sentence = Copy.bundled("app")("reminder.expires", ["valid_until": "2027-02-07"])
        XCTAssertNil(screens.home(reminders).expires, "no card proof done: not known")
        await reminders.cardProofDone(validUntil: Day(2027, 2, 8))
        XCTAssertNil(screens.home(reminders).expires, "valid on the reminder's day")
        await reminders.cardProofDone(validUntil: Day(2027, 2, 7))
        XCTAssertEqual(screens.home(reminders), HomeReminder(on: false, day: nil, ask: true, expires: sentence))
        reminders.answered()
        XCTAssertEqual(screens.home(reminders), HomeReminder(on: false, day: nil, ask: false, expires: nil))
        // The screen of the interval and the time, with the day it would set.
        let pages = pages(reminders)
        pages.openSchedule()
        XCTAssertEqual(pages.schedule.expires, sentence)
        pages.choose(.interval(.weeks4))
        XCTAssertNil(pages.schedule.expires)
        await reminders.turnOn(interval: .weeks12, time: .evening)
        XCTAssertEqual(screens.home(reminders), HomeReminder(on: true, day: Day(2027, 2, 8), ask: false, expires: sentence))
        // Its day came: no day, and nothing to hold the certificate against.
        now = Self.at(2027, 2, 9)
        XCTAssertEqual(screens.home(reminders), HomeReminder(on: true, day: nil, ask: false, expires: nil))
        now = Self.at(2026, 11, 16)
        // Withdrawn from every account: the card is not told of any more.
        await reminders.cardProofDone(validUntil: nil)
        XCTAssertNil(screens.home(reminders).expires)
    }

    /// 關閉提醒 of the screen of the interval and the time, there only while the reminder is on.
    func testTheReminderIsTurnedOffWhereItIsChanged() async {
        let reminders = reminders()
        let pages = pages(reminders)
        pages.openSchedule()
        XCTAssertNil(pages.schedule.turnOff)
        await pages.confirm()
        XCTAssertEqual(pages.pages, [])
        pages.openSchedule()
        XCTAssertEqual(pages.schedule.turnOff, "關閉提醒")
        pages.turnOff()
        XCTAssertEqual(pages.pages, [])
        XCTAssertNil(store.kept)
        XCTAssertFalse(reminders.ask)
    }

    func testWhenTheSystemSaysNoNothingIsKept() async {
        notifier.allows = false
        let reminders = reminders()
        let on = await reminders.turnOn(interval: .weeks12, time: .evening)
        XCTAssertFalse(on)
        XCTAssertNil(store.kept)
        XCTAssertEqual(notifier.scheduled, [])
    }

    func testAPickedOrPutOffDayIsNotCountedFromToday() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: .evening, picked: Day(2027, 1, 1))
        XCTAssertFalse(reminders.countedFromToday)
        await reminders.turnOn(interval: .weeks12, time: .evening)
        await reminders.snooze()
        XCTAssertFalse(reminders.countedFromToday)
    }

    /// Once its day and time have come, the reminder was notified.
    func testTheReminderWasNotifiedOnceItsTimeCame() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks4, time: TimeOfDay(hour: 21, minute: 0))
        now = Self.at(2026, 12, 14, 20, 59)
        XCTAssertFalse(reminders.notified)
        now = Self.at(2026, 12, 14, 21, 0)
        XCTAssertTrue(reminders.notified)
    }

    func testTheScreensAreToldOfEveryChange() async {
        let reminders = reminders()
        var told = 0
        reminders.observe { told += 1 }
        await reminders.turnOn(interval: .weeks12, time: .evening)
        reminders.turnOff()
        XCTAssertEqual(told, 2)
    }

    // The screens ----------------------------------------------------------------------

    private func pages(_ reminders: Reminders) -> ReminderPages {
        ReminderPages(ReminderPages.Dependencies(
            reminders: reminders, appCopy: Copy.bundled("app"), serviceName: "", site: URL(string: "https://iamreal.tw")!,
            version: "dev", open: { _ in }))
    }

    /// A day picked, or put off a week, is kept when the schedule is opened
    /// again and saved as it is.
    func testAPickedDayStaysPickedWhenTheScheduleIsSavedAgain() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks26, time: .evening, picked: Day(2027, 1, 1))
        let pages = pages(reminders)
        pages.openSchedule()
        XCTAssertEqual(pages.schedule.options.map(\.selected), [false, false, false, true])
        await pages.confirm()
        XCTAssertEqual(store.kept, ReminderSettings(interval: .weeks26, time: .evening, next: Day(2027, 1, 1)))
        // Counted from today: the interval is shown chosen.
        await reminders.turnOn(interval: .weeks4, time: .evening)
        pages.openSchedule()
        XCTAssertEqual(pages.schedule.options.map(\.selected), [true, false, false, false])
    }

    /// A server that lets a card proof start, and nothing more.
    private final class StartingBackend: Backend {
        func config(start: Bool) async throws -> Data {
            Data(#"{"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}]}"#.utf8)
        }
        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func challenge() async throws -> String { "\(CardProofFlow.dateInTaiwan(Date())).\(String(repeating: "0", count: 26))" }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func count(_ body: Data) async {}
    }

    /// Opened from the notification, step 1 says so until a card proof is
    /// done; "一週後再提醒我", there or on the notification, says when it comes now.
    func testStepOneFromTheReminderUntilACardProofIsDone() async {
        let reminders = reminders()
        await reminders.turnOn(interval: .weeks12, time: .evening)
        let model = CardProofModel(CardProofModel.Dependencies(
            flow: CardProofFlow.Dependencies(
                proofLog: .test,
                backend: StartingBackend(),
                card: NoCardReader(), clock: Date.init, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: Copy.bundled(), appCopy: Copy.bundled("app"), reminders: reminders,
            openSchedule: {}, openSettings: {}, site: URL(string: "https://test.invalid")!,
            open: { _ in }, copyText: { _ in }, share: { _ in }))
        XCTAssertNil(model.screen.notice)
        let before = model.screen.page
        model.openedFromReminder()
        XCTAssertEqual(model.screen.notice?.button?.label, "一週後再提醒我")
        // Drawn from its top, where the note is, though it was scrolled down; again when pressed again.
        let opened = model.screen.page
        XCTAssertNotEqual(opened, before)
        model.openedFromReminder()
        XCTAssertNotEqual(model.screen.page, opened)
        // A card proof begun and given up: still there.
        model.perform(.start(.get))
        await model.work?.value
        XCTAssertEqual(model.screen.step, .card)
        model.perform(.restart)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertNotNil(model.screen.notice?.button)
        // Pressed on the notification while step 1 is up.
        now = Self.at(2026, 11, 20)
        await model.snoozeReminder()
        XCTAssertEqual(model.screen.notice, Notice(text: "會在 2026-11-27（星期五）晚上 9:00 再提醒你。", button: nil))
        XCTAssertEqual(store.kept?.next, Day(2026, 11, 27))
    }

    /// "一週後再提醒我" pressed with the screen scrolled down to it: the note gets shorter, and what it says then is
    /// wholly on the screen, with an island proof and without. A screen that shows all of the note does not move.
    func testWhatTheNoteSaysOnceTheReminderIsPutOffIsOnTheScreen() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let copy = Copy.bundled()
        let appCopy = Copy.bundled("app")
        let screens = Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw")
        let notes = ReminderScreens(appCopy: appCopy)
        let snoozed = notes.fromNotification(snoozed: ReminderSettings(interval: .weeks12, time: .evening, next: Day(2027, 2, 15)))
        // Where the note starts in the content (ScreenView.contentTop).
        let top: CGFloat = 24
        for kept in [nil, try ScreensTests.keptAlice()] {
            // Not scrolled; a little, the whole note still there; the note's sentence gone, the button still there.
            for (scrolled, after) in [(CGFloat(0), CGFloat(0)), (10, 10), (110, top)] {
                func view(_ notice: Notice) -> ScreenView {
                    ScreenView(
                        screen: screens.home(kept, ScreensTests.homeState(notice: notice)), copy: copy, pinText: .constant(""),
                        perform: { _ in }, type: { _, _ in }, refresh: {})
                }
                let host = UIHostingController(rootView: view(notes.fromNotification(snoozed: nil)))
                let window = UIWindow(windowScene: scene)
                // An iPhone SE's: the home screen is longer than it.
                window.frame = CGRect(x: 0, y: 0, width: 375, height: 667)
                window.rootViewController = host
                window.makeKeyAndVisible()
                defer { window.isHidden = true }
                try await Task.sleep(nanoseconds: 500_000_000)
                func all(_ view: UIView) -> [UIView] { [view] + view.subviews.flatMap(all) }
                let scroll = try XCTUnwrap(all(host.view).compactMap { $0 as? UIScrollView }.first)
                let height = scroll.contentSize.height
                let rest = -scroll.adjustedContentInset.top
                scroll.setContentOffset(CGPoint(x: 0, y: rest + scrolled), animated: false)
                try await Task.sleep(nanoseconds: 300_000_000)
                host.rootView = view(snoozed)
                try await Task.sleep(nanoseconds: 500_000_000)
                XCTAssertLessThan(scroll.contentSize.height, height - 44, "the button is gone")
                XCTAssertEqual(scroll.contentOffset.y - rest, after, accuracy: 1, "scrolled \(scrolled), \(kept == nil ? "the introduction" : "the island proof")")
            }
        }
    }

    /// The settings as the phone keeps them: turned off, none of them is left, only that it was asked about.
    func testThePhoneKeepsNoSettingOnceTheReminderIsOff() async throws {
        let name = "reminder-tests"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let stored = StoredReminder(defaults: defaults)
        let reminders = Reminders(store: stored, notifier: notifier, clock: { Self.at(2026, 11, 16) }, calendar: Self.taipei)
        await reminders.turnOn(interval: .weeks26, time: TimeOfDay(hour: 8, minute: 5))
        XCTAssertEqual(defaults.persistentDomain(forName: name)?.count, 4, "on, interval, time, next")
        // Read back as kept.
        XCTAssertEqual(StoredReminder(defaults: defaults).load(), ReminderSettings(interval: .weeks26, time: TimeOfDay(hour: 8, minute: 5), next: Day(2027, 5, 17)))
        reminders.turnOff()
        XCTAssertEqual(defaults.persistentDomain(forName: name) as? [String: Bool], ["reminder-asked": true])
        XCTAssertTrue(StoredReminder(defaults: defaults).asked)
        XCTAssertNil(StoredReminder(defaults: defaults).load())
    }
}

/// The settings in memory, as the phone would keep them.
final class MemoryReminderStore: ReminderStore {
    var kept: ReminderSettings?
    func load() -> ReminderSettings? { kept }
    func save(_ settings: ReminderSettings) { kept = settings }
    func clear() { kept = nil }
    private(set) var asked = false
    func markAsked() { asked = true }
}

/// A notifier that sends nothing: it writes down what it was asked.
final class FakeNotifier: Notifier {
    /// What the system answers when asked for notifications.
    var allows = true
    private(set) var asked = 0
    private(set) var scheduled: [Moment] = []
    private(set) var cancelled = 0
    var beforeScheduleReturns: (() async -> Void)?

    func authorize() async -> Bool {
        asked += 1
        return allows
    }

    func schedule(at moment: Moment) async {
        scheduled.append(moment)
        await beforeScheduleReturns?()
    }

    func cancel() {
        cancelled += 1
        scheduled = []
    }
}
