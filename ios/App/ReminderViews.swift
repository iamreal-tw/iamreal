import SwiftUI

/// The top of every screen: the mark of the test site, then the mark and
/// the service's name, or the way back; on the right, a link.
struct AppHeader: View {
    /// The service's name, where there is no way back.
    var name: String
    /// "返回", in the place of the mark and the name.
    var back: (label: String, action: () -> Void)?
    var link: (label: String, action: () -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(ScreenCopy.testSite)
                .font(Theme.body(Theme.sizeSmall, Theme.weightHeading))
                .foregroundColor(Theme.ink.color)
                .padding(.horizontal, 8)
                .padding(.vertical, 2)
                .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).stroke(Theme.ink.color, lineWidth: 1))
            HStack(spacing: 8) {
                if let back {
                    SwiftUI.Button(action: back.action) {
                        HStack(spacing: 4) {
                            Image(systemName: "chevron.left").font(.system(size: 13, weight: .semibold))
                            Text(back.label).font(Theme.body(Theme.sizeBody))
                        }
                        .foregroundColor(Theme.ink.color)
                        .frame(minHeight: Theme.minTarget.value)
                    }
                } else {
                    Mark().frame(width: 26, height: 26)
                    Text(name)
                        .font(Theme.display(Theme.sizeBody))
                        .foregroundColor(Theme.ink.color)
                }
                Spacer(minLength: 8)
                if let link {
                    SwiftUI.Button(action: link.action) {
                        Text(link.label).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.ink.color)
                            .frame(minHeight: Theme.minTarget.value)
                    }
                }
            }
            .frame(minHeight: 30)
        }
        .padding(.horizontal, Theme.gutter.value)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(Rectangle().frame(height: 1).foregroundColor(Theme.line.color), alignment: .bottom)
    }
}

/// The parts the two reminder screens share with the card proof's.
enum Parts {
    static func label(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.mute.color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.bottom, 10)
    }

    static func link(_ text: String, action: @escaping () -> Void) -> some View {
        SwiftUI.Button(action: action) {
            Text(text).font(Theme.body(Theme.sizeBody)).underline().foregroundColor(Theme.you.color)
                .frame(minHeight: Theme.minTarget.value)
        }
    }

    /// A sentence with a link in it: only the link looks like one, as on
    /// Android; the words around it are the text's (design/DESIGN.md, the
    /// components: links). `small`: in small print, as a note.
    static func linkedSentence(_ before: String, _ link: String, _ after: String, small: Bool = false, action: @escaping () -> Void) -> some View {
        let size = small ? Theme.sizeSmall : Theme.sizeBody
        let colour = small ? Theme.mute.color : Theme.ink.color
        return SwiftUI.Button(action: action) {
            (Text(before).foregroundColor(colour)
                + Text(link).font(Theme.body(size, Theme.weightHeading)).underline().foregroundColor(Theme.you.color)
                + Text(after).foregroundColor(colour))
                .font(Theme.body(size))
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: Theme.minTarget.value, alignment: .leading)
        }
    }

    static func row<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 0) {
            content().frame(minHeight: 52)
            Divider().overlay(Theme.line.color)
        }
    }

    static func button(_ text: String, main: Bool, action: @escaping () -> Void) -> some View {
        SwiftUI.Button(action: action) {
            Text(text)
                .font(Theme.body(Theme.sizeBody, Theme.weightHeading))
                .foregroundColor(main ? Theme.bg.color : Theme.ink.color)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 12)
                .frame(maxWidth: .infinity, minHeight: Theme.buttonHeight.value)
                .background(main ? Theme.you.color : Theme.bg.color)
                .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).stroke(main ? Theme.you.color : Theme.ink.color, lineWidth: 1.5))
                .clipShape(RoundedRectangle(cornerRadius: Theme.radius.value))
        }
    }
}

extension Day {
    /// Noon of the day on the phone's calendar: for the system's date picker.
    var date: Date {
        Calendar.current.date(from: DateComponents(year: year, month: month, day: day, hour: 12)) ?? Date()
    }
}

/// The screen to choose the interval and time
/// (design/screens/app-reminder-2-schedule-phone.png).
struct ScheduleView: View {
    @ObservedObject var pages: ReminderPages
    /// The system's pickers, over the screen.
    @State private var pickingDay = false
    @State private var changingTime = false
    /// The whole screen, not scrolled: for pictures of it.
    var unscrolled = false

    var body: some View {
        let screen = pages.schedule
        VStack(spacing: 0) {
            AppHeader(name: pages.serviceName)
            if unscrolled {
                content(screen)
                Spacer(minLength: 0)
            } else {
                ScrollView { content(screen) }
            }
        }
        .background(Theme.bg.color.ignoresSafeArea())
        .foregroundColor(Theme.text.color)
        .environment(\.colorScheme, .light)
        // Drawn at once, as the card proof's screens (ScreenView).
        .transaction { $0.animation = nil }
        .sheet(isPresented: $pickingDay) {
            let range = pages.pickable
            DatePicker("", selection: Binding(get: { pages.next.date }, set: { pages.pick(Day($0)); pickingDay = false }), in: range.lowerBound.date...range.upperBound.date, displayedComponents: .date)
                .datePickerStyle(.graphical)
                .labelsHidden()
                .accentColor(Theme.ink.color)
                .padding(Theme.gutter.value)
        }
        .sheet(isPresented: $changingTime) {
            DatePicker("", selection: Binding(get: { time(pages.chosenTime) }, set: { pages.setTime(timeOfDay($0)) }), displayedComponents: .hourAndMinute)
                .datePickerStyle(.wheel)
                .labelsHidden()
                .padding(Theme.gutter.value)
        }
    }

    private func content(_ screen: ScheduleScreen) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(screen.title).font(Theme.display(Theme.sizeTitle)).foregroundColor(Theme.ink.color)
                .lineSpacing(Theme.spacing(Theme.leadingTitle, Theme.sizeTitle))
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 28)

            Parts.label(screen.howOften).padding(.top, 32)
            Divider().overlay(Theme.line.color)
            ForEach(Array(screen.options.enumerated()), id: \.offset) { _, option in
                Parts.row {
                    SwiftUI.Button {
                        pages.choose(option.choice)
                        if option.choice == .pick { pickingDay = true }
                    } label: {
                        HStack(spacing: 14) {
                            ZStack {
                                Circle().stroke(option.selected ? Theme.ink.color : Theme.mute.color, lineWidth: 1.5).frame(width: 20, height: 20)
                                if option.selected { Circle().fill(Theme.ink.color).frame(width: 10, height: 10) }
                            }
                            Text(option.label).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                            Spacer()
                            if let note = option.note {
                                Text(note).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .accessibilityAddTraits(option.selected ? .isSelected : [])
                }
            }

            Parts.label(screen.when).padding(.top, 32)
            Divider().overlay(Theme.line.color)
            Parts.row {
                HStack(spacing: 12) {
                    Text(screen.timeLabel).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                    Spacer()
                    Text(screen.time).font(Theme.body(Theme.sizeBody))
                    Parts.link(screen.change) { changingTime = true }
                }
            }

            Text(screen.next).font(Theme.body(Theme.sizeLead, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                .lineSpacing(Theme.spacing(Theme.leadingHeading, Theme.sizeLead))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 28)

            if let expires = screen.expires {
                Text(expires).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                    .lineSpacing(Theme.spacing(Theme.leadingBody, Theme.sizeBody))
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 12)
            }

            if let message = screen.message {
                Text(message).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.ink.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.soft.color)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.radius.value))
                    .padding(.top, 24)
            }
            // The way on on the right side by side, on top one under the other.
            ButtonRow(firstOnRight: true) {
                Parts.button(screen.confirm, main: true) { Task { await pages.confirm() } }
                Parts.button(screen.cancel, main: false) { pages.back() }
            }
            .padding(.top, 36)
            if let turnOff = screen.turnOff { Parts.link(turnOff) { pages.turnOff() }.padding(.top, 16) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter.value)
        .padding(.bottom, 48)
    }

    private func time(_ time: TimeOfDay) -> Date {
        Calendar.current.date(bySettingHour: time.hour, minute: time.minute, second: 0, of: Date()) ?? Date()
    }

    private func timeOfDay(_ date: Date) -> TimeOfDay {
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        return TimeOfDay(hour: parts.hour ?? 21, minute: parts.minute ?? 0)
    }
}

/// The settings (design/screens/app-settings-phone.png).
struct SettingsView: View {
    @ObservedObject var pages: ReminderPages
    var unscrolled = false
    /// 讓這支手機忘記這張島民證明 was pressed: its question is up.
    @State private var asking = false
    /// The file could not be deleted: the question is up again, saying so.
    @State private var forgetFailed = false

    var body: some View {
        let screen = pages.settings
        VStack(spacing: 0) {
            AppHeader(name: pages.serviceName, back: (screen.back, { pages.back() }))
            if unscrolled {
                content(screen)
                Spacer(minLength: 0)
            } else {
                ScrollView { content(screen) }
            }
        }
        .background(Theme.bg.color.ignoresSafeArea())
        .foregroundColor(Theme.text.color)
        .environment(\.colorScheme, .light)
        // Drawn at once, as the card proof's screens (ScreenView).
        .transaction { $0.animation = nil }
    }

    private func content(_ screen: SettingsScreen) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(screen.title).font(Theme.display(Theme.sizeTitle)).foregroundColor(Theme.ink.color)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 28)

            if let proof = screen.proof {
                // The island proof kept (#736, 定了的, 8): two card proofs, and forgetting it, which asks first.
                Parts.label(proof.title).padding(.top, 28)
                Divider().overlay(Theme.line.color)
                chevronRow(proof.switchAccount, note: proof.switchAccountNow) { pages.changeKeptProof(.switchAccount) }
                chevronRow(proof.newCard, note: proof.newCardMeans) { pages.newCard() }
                chevronRow(proof.withdraw, note: proof.withdrawMeans) { pages.changeKeptProof(.withdraw) }
                chevronRow(proof.forget) { forgetFailed = false; asking = true }
                    .alert(proof.forgetAsk, isPresented: $asking) {
                        SwiftUI.Button(proof.forgetConfirm, role: .destructive) {
                            guard !pages.forgetKeptProof() else { return }
                            forgetFailed = true
                            // Up again once this one is gone.
                            DispatchQueue.main.async { asking = true }
                        }
                        SwiftUI.Button(proof.forgetCancel, role: .cancel) {}
                    } message: {
                        Text(forgetFailed ? proof.forgetFailed : proof.forgetWhat)
                    }
            }

            Parts.label(screen.about).padding(.top, screen.proof == nil ? 28 : 36)
            Divider().overlay(Theme.line.color)
            Parts.row {
                HStack {
                    Text(screen.version.label).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                    Spacer()
                    Text(screen.version.value).font(Theme.body(Theme.sizeBody))
                }
            }
            ForEach(Array(screen.links.enumerated()), id: \.offset) { _, link in
                chevronRow(link.label) { pages.open(link.opens) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter.value)
        .padding(.bottom, 48)
    }

    /// A row that opens something: its words, what they come to under them if anything, and a chevron on the right.
    private func chevronRow(_ label: String, note: String? = nil, action: @escaping () -> Void) -> some View {
        Parts.row {
            SwiftUI.Button(action: action) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(label).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                        if let note { Text(note).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color) }
                    }
                    // Room over and under a row of two or three lines; one line has it from the row's height.
                    .padding(.vertical, 10)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.mute.color)
                }
                .contentShape(Rectangle())
            }
        }
    }
}
