import Foundation

/// How a reminder's day, time and interval are written
/// (design/copy/app.md, the section on days and times).
struct When {
    let appCopy: Copy

    /// `2027-02-08（星期一）`
    func day(_ day: Day) -> String {
        appCopy("when.day", ["date": day.iso, "weekday": weekday(day.weekday)])
    }

    private func weekday(_ number: Int) -> String {
        switch number {
        case 1: return appCopy("when.sunday")
        case 2: return appCopy("when.monday")
        case 3: return appCopy("when.tuesday")
        case 4: return appCopy("when.wednesday")
        case 5: return appCopy("when.thursday")
        case 6: return appCopy("when.friday")
        default: return appCopy("when.saturday")
        }
    }

    /// `晚上 9:00`: the part of the day, a space, the time on a 12-hour clock.
    func time(_ time: TimeOfDay) -> String {
        let part = time.hour < 12 ? appCopy("when.morning") : time.hour < 18 ? appCopy("when.afternoon") : appCopy("when.evening")
        let hour = time.hour % 12 == 0 ? 12 : time.hour % 12
        return part + " " + String(format: "%d:%02d", hour, time.minute)
    }

    /// `三個月`
    func interval(_ interval: Interval) -> String {
        switch interval {
        case .weeks4: return appCopy("interval.weeks_4")
        case .weeks12: return appCopy("interval.weeks_12")
        case .weeks26: return appCopy("interval.weeks_26")
        }
    }
}

/// Which of step 7's screens (design/copy/card-proof.md, step 7): what the
/// phone keeps of the reminder decides.
enum DoneReminder: Equatable {
    /// Nothing is kept: the question, with the day the default would set.
    case ask(ReminderSettings)
    /// The reminder is on, set again by this card proof. `counted`: its
    /// day is its interval from today, not a day picked.
    case on(ReminderSettings, counted: Bool)
}

/// What the screen to choose the interval and time shows
/// (design/copy/app.md, choosing the interval and time).
struct ScheduleScreen: Equatable {
    enum Choice: Equatable {
        case interval(Interval)
        case pick
    }

    struct Option: Equatable {
        var label: String
        /// "建議", on the right of the one suggested.
        var note: String?
        var choice: Choice
        var selected: Bool
    }

    var title: String
    var howOften: String
    var options: [Option]
    /// The days the picker offers, when a day is to be picked.
    var pickable: ClosedRange<Day>?
    var when: String
    var timeLabel: String
    var time: String
    var change: String
    var next: String
    /// Why nothing was set.
    var message: String?
    /// "開啟提醒", or "儲存" when the reminder is on.
    var confirm: String
    var cancel: String

    var texts: [String] {
        var texts = [title, howOften]
        for option in options {
            texts.append(option.label)
            if let note = option.note { texts.append(note) }
        }
        texts += [when, timeLabel, time, change, next]
        if let message { texts.append(message) }
        return texts + [confirm, cancel]
    }
}

/// What the settings show (design/copy/app.md, the settings).
struct SettingsScreen: Equatable {
    struct Row: Equatable {
        var label: String
        var value: String
        /// "更改", which opens the screen to choose the interval and time.
        var change: String?
    }

    var back: String
    var title: String
    /// The island proof the phone keeps, on top: none when it keeps none (#736, 定了的, 8).
    var proof: Proof?
    var reminder: String
    var toggle: String
    var on: Bool
    /// How often, the time, the next reminder: while it is on.
    var rows: [Row]
    var about: String
    var version: Row
    /// The rows under the version, each with what it opens: the feedback,
    /// and the pages the browser opens (the questions, the privacy notice).
    var links: [Link]

    /// The rows of the island proof kept: the card proofs that change its
    /// account or take it away, and having the phone forget it, which asks first.
    struct Proof: Equatable {
        /// The heading over the three rows.
        var title: String
        var switchAccount: String
        var withdraw: String
        var forget: String
        /// What forgetting asks before it does: the question, what it does, the two answers.
        var forgetAsk: String
        var forgetWhat: String
        var forgetConfirm: String
        var forgetCancel: String
    }

    struct Link: Equatable {
        enum Opens: Equatable { case feedback, faq, privacy }
        var label: String
        var opens: Opens
    }

    /// The version the settings write (app.md, "設定"): the date archive.sh
    /// gave the production app or the test app and the build number in
    /// brackets, `2026.11.30（1000042）`; `dev` for the development build,
    /// without its build number.
    static func version(appCopy: Copy, version: String, build: String, development: Bool) -> String {
        development ? "dev" : appCopy("settings.version_value", ["app_version": version, "app_build": build])
    }

    var texts: [String] {
        var texts = [back, title]
        if let proof { texts += [proof.title, proof.switchAccount, proof.withdraw, proof.forget] }
        texts += [reminder, toggle]
        for row in rows {
            texts += [row.label, row.value]
            if let change = row.change { texts.append(change) }
        }
        return texts + [about, version.label, version.value] + links.map(\.label)
    }
}

/// The reminder's screens, from what the phone keeps and what is being
/// chosen. Pure functions; the sentences come from design/copy/app.json.
struct ReminderScreens {
    let appCopy: Copy
    var when: When { When(appCopy: appCopy) }

    /// `choice`, `time`: what the screen has chosen; `next`: the day that
    /// makes; `pickable`: the days a picked one may be; `on`: the reminder
    /// is on already; `refused`: the system did not let the app notify.
    func schedule(choice: ScheduleScreen.Choice, time: TimeOfDay, next: Day, pickable: ClosedRange<Day>, on: Bool, refused: Bool) -> ScheduleScreen {
        let intervals: [(Interval, String)] = [
            (.weeks4, appCopy("reminder.weeks_4")),
            (.weeks12, appCopy("reminder.weeks_12")),
            (.weeks26, appCopy("reminder.weeks_26")),
        ]
        var options = intervals.map { interval, label in
            ScheduleScreen.Option(
                label: label, note: interval == .suggested ? appCopy("reminder.suggested") : nil,
                choice: .interval(interval), selected: choice == .interval(interval))
        }
        options.append(ScheduleScreen.Option(label: appCopy("reminder.pick_date"), note: nil, choice: .pick, selected: choice == .pick))
        return ScheduleScreen(
            title: appCopy("reminder.title"),
            howOften: appCopy("reminder.how_often"),
            options: options,
            pickable: choice == .pick ? pickable : nil,
            when: appCopy("reminder.when"),
            timeLabel: appCopy("reminder.time"),
            time: when.time(time),
            change: appCopy("reminder.change"),
            next: appCopy("reminder.next", ["day": when.day(next), "time": when.time(time)]),
            message: refused ? appCopy("reminder.denied") : nil,
            confirm: on ? appCopy("reminder.save") : appCopy("reminder.turn_on"),
            cancel: appCopy("reminder.cancel"))
    }

    /// `settings`: what the phone keeps; `notified`: its reminder came
    /// already; `version`: of this app; `kept`: the island proof the phone keeps, if any.
    func settings(_ settings: ReminderSettings?, notified: Bool, version: String, kept: KeptProof? = nil) -> SettingsScreen {
        var rows: [SettingsScreen.Row] = []
        if let settings {
            rows = [
                .init(label: appCopy("settings.interval"), value: when.interval(settings.interval), change: appCopy("reminder.change")),
                .init(label: appCopy("settings.time"), value: when.time(settings.time), change: appCopy("reminder.change")),
                .init(label: appCopy("settings.next"), value: notified ? appCopy("settings.next_none") : when.day(settings.next), change: nil),
            ]
        }
        var proof: SettingsScreen.Proof?
        if let kept {
            proof = SettingsScreen.Proof(
                title: appCopy("settings.proof"),
                switchAccount: appCopy("settings.switch_account"),
                withdraw: appCopy("settings.withdraw", ["account": Platform.handle(kept.platform, kept.account)]),
                forget: appCopy("settings.forget"),
                forgetAsk: appCopy("settings.forget_title"),
                forgetWhat: appCopy("settings.forget_body"),
                forgetConfirm: appCopy("settings.forget_confirm"),
                forgetCancel: appCopy("settings.forget_cancel"))
        }
        return SettingsScreen(
            back: appCopy("settings.back"),
            title: appCopy("settings.title"),
            proof: proof,
            reminder: appCopy("settings.reminder"),
            toggle: appCopy("settings.switch"),
            on: settings != nil,
            rows: rows,
            about: appCopy("settings.about"),
            version: .init(label: appCopy("settings.version"), value: version, change: nil),
            links: [
                .init(label: appCopy("settings.feedback"), opens: .feedback),
                .init(label: appCopy("settings.faq"), opens: .faq),
                .init(label: appCopy("settings.privacy"), opens: .privacy),
            ])
    }

    /// On top of step 1, opened from the notification: the note and its
    /// button, or once pressed when the reminder comes again.
    func fromNotification(snoozed: ReminderSettings?) -> Notice {
        if let snoozed {
            return Notice(text: appCopy("from_notification.snoozed", ["day": when.day(snoozed.next), "time": when.time(snoozed.time)]), button: nil)
        }
        return Notice(text: appCopy("from_notification.note"), button: Button(label: appCopy("notification.snooze"), action: .snoozeReminder))
    }
}
