import SwiftUI
import UIKit

/// The card proof as the app shows it: the model's screen, drawn by
/// ScreenView, with what its buttons and fields do.
struct CardProofView: View {
    @ObservedObject var model: CardProofModel

    var body: some View {
        ScreenView(
            screen: model.displayScreen,
            copy: model.copy,
            pinText: $model.pinText,
            perform: model.perform,
            type: model.type,
            refresh: { await model.refreshKept() })
            .task { model.open() }
            .task(id: model.displayTarget) { model.lookupOwnerDisplay() }
    }
}

/// Draws a Screen after design/screens/card-proof-app-*: the mark of the
/// test site, the mark and the name of the service, which step it is, the
/// blocks from top to bottom, the buttons. It has no sentence and no
/// decision of its own; what a button does is `perform`'s.
///
/// The values are design/tokens.json's (Theme); white, ink, and the
/// cardholder's red for the way on. No green, no tick outside the two
/// progress lists, no illustration (design/DESIGN.md).
struct ScreenView: View {
    let screen: Screen
    let copy: Copy
    @Binding var pinText: String
    var perform: (Action) -> Void
    /// What the cardholder typed in the field of a platform.
    var type: (String, String) -> Void
    /// The home screen pulled down, with a kept island proof: what the server says of it now.
    var refresh: (() async -> Void)?
    /// The whole screen, not scrolled: for pictures of it.
    var unscrolled = false
    var onTestSite = AppEnvironment.onTestSite
    /// Told where the home screen's main button is, in the screen's content: for tests.
    var mainButtonFrame: ((CGRect) -> Void)?
    /// Drawn again when the phone's text size changes (Theme's sizes follow it).
    @Environment(\.sizeCategory) private var sizeCategory
    /// Which part the demonstration of hanging the link is at (design/motion/README.md, the `step` events): 0 the two buttons, 1 to 4 the steps, 5 the result.
    @State private var demoStep = 0
    /// The height of the face picker's text, tabs and buttons.
    @State private var faceControlsHeight: CGFloat = 0
    /// The sentence that VoiceOver is moved to: the reminder's note once its button is gone, the headline right after a card proof.
    @AccessibilityFocusState private var readOut: String?
    /// When the card of the home screen began to come down; nil when none does.
    @State private var landingSince: Date?
    private static let noticeID = "notice"

    /// The card of the home screen put down now, and the words after it. With the system's Reduce Motion on, nothing moves.
    private var landing: Landing {
        guard case .kept(let kept) = screen.home else { return .rest }
        if let landingSince { return .since(landingSince) }
        return kept.lands && !UIAccessibility.isReduceMotionEnabled ? .begins : .rest
    }

    /// The home screen came up with its card to put down: once.
    private func land() {
        guard case .kept(let kept) = screen.home, kept.lands else { return }
        let still = UIAccessibility.isReduceMotionEnabled
        let began = Date()
        if !still { landingSince = began }
        perform(.cardLanded)
        let heavy = UIImpactFeedbackGenerator(style: .heavy)
        heavy.prepare()
        Task { @MainActor in
            if !still { try? await Task.sleep(nanoseconds: UInt64(CardLanding.touches * 1_000_000)) }
            // Nothing when the phone's haptics are off.
            heavy.impactOccurred()
            if !still { try? await Task.sleep(nanoseconds: UInt64((CardLanding.ends - CardLanding.touches) * 1_000_000)) }
            if landingSince == began { landingSince = nil }
        }
    }

    var body: some View {
        // The type of all the screens in one is more than the compiler takes (Swift 6.4).
        AnyView(page)
            // The card comes down over the header too.
            .overlayPreferenceValue(CardPlace.self) { place in
                if landing != .rest, let place, case .kept(let kept) = screen.home {
                    GeometryReader { geometry in
                        let box = geometry[place]
                        KeptCardPicture(image: kept.image, account: kept.card.label, name: kept.name, landing: landing)
                            .frame(width: box.width, height: box.height)
                            .offset(x: box.minX, y: box.minY)
                    }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }
            }
            .modifier(Shaken(landing: landing))
            .background(Theme.bg.color.ignoresSafeArea())
    }

    private var page: some View {
        VStack(spacing: 0) {
            header
            // Another page is another view, from its top: nothing of the page before (a button at the same
            // place, how far it was scrolled) carries over to it.
            if let faces = screen.faces {
                GeometryReader { viewport in
                    let minimumHeight = faceControlsHeight + minimumFaceCardHeight + Theme.minTarget.value + 2
                    if keepsFacePreviewLegible && faceControlsHeight > 0 && minimumHeight > viewport.size.height {
                        // On a very short screen, the controls (including a possible error) can need scrolling too.
                        ScrollView {
                            facesPage(faces, size: CGSize(width: viewport.size.width, height: minimumHeight))
                                .frame(height: minimumHeight)
                        }
                    } else {
                        facesPage(faces, size: viewport.size)
                    }
                }
                .id(screen.page)
            } else if unscrolled {
                content.id(screen.page)
                Spacer(minLength: 0)
            } else {
                // The reminder's note gets shorter as its button goes, which would leave what it says then above a screen
                // scrolled down to the button: it is brought into sight, and a screen that shows all of it does not move.
                ScrollViewReader { scroller in
                    scroll.id(screen.page).onChange(of: screen.notice) { [before = screen.notice] notice in
                        guard let notice, notice.button == nil, before?.button != nil else { return }
                        scroller.scrollTo(Self.noticeID)
                        // Once the button VoiceOver may be on is gone: not in the update that takes it away.
                        Task { readOut = notice.text }
                    }
                }
            }
        }
        .background(Theme.bg.color.ignoresSafeArea())
        .foregroundColor(Theme.text.color)
        .environment(\.colorScheme, .light)
        // Where the demonstration of hanging the link is at is set by the demonstration itself as it appears (HangDemoView.follow): not
        // reset here as the page changes, which SwiftUI may do after the demonstration has set it.
        // One page to the next, or a change on the page, is drawn at once: nothing on the screen slides, fades or
        // grows into something else, whatever the system animates a button's action with. What moves on purpose
        // (the mark, the demonstrations) sets its own animation.
        .transaction { $0.animation = nil }
    }

    private var header: some View {
        AppHeader(name: copy("common.service_name"), link: screen.settings.map { button in (button.label, { perform(button.action) }) }, onTestSite: onTestSite)
    }

    /// The content in a scroll view; the home screen with a kept island
    /// proof is pulled down to ask the server what it says now (#736, 定了的, 6).
    @ViewBuilder
    private var scroll: some View {
        if case .kept = screen.home, let refresh {
            if #available(iOS 16.0, *) {
                ScrollView { content }.refreshable { await refresh() }
            } else {
                PullToRefresh(refresh: refresh) { content }
            }
        } else {
            ScrollView { content }
        }
    }

    /// Where the content starts under the header, and the room under it.
    private static let contentTop: CGFloat = 24
    private static let contentBottom: CGFloat = 48

    private var content: some View {
        VStack(alignment: .leading, spacing: 0) {
            if case .intro(let intro) = screen.home {
                // As the site's home page on a phone: the words and the button, which are on the first screen without
                // scrolling, then the picture, its top showing under them.
                warningsAndNotice
                display(intro.title.joined(separator: "\n"), Theme.sizeTitle, Theme.leadingTitle)
                paragraph(intro.lead).padding(.top, 12)
                ForEach(Array(screen.blocks.enumerated()), id: \.offset) { _, block in self.block(block, first: false) }
                buttonRows
                small(intro.need, color: Theme.text, centred: true).padding(.top, 12)
                small(intro.citizensOnly, centred: true).padding(.top, 10)
                // Turned, the card is a little wider than the profile: it stays clear of the screen's edges.
                IntroPictureView(picture: intro.picture)
                    .padding(.horizontal, 8)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 28)
                    .padding(.bottom, 36)
            } else {
                warningsAndNotice
                // The home screen and the screens shown from it are none of the card proof's steps.
                if let place = screen.place { stepBars(place) }
                if case .kept(let kept) = screen.home {
                    if let finished = kept.finished {
                        display(finished.title, Theme.sizeTitle, Theme.leadingTitle).padding(.top, 8)
                            .modifier(ComesUp(words: .title, landing: landing))
                            .accessibilityFocused($readOut, equals: finished.title)
                            // VoiceOver begins here as the card is put down: not every time the screen comes up.
                            .onAppear { if finished.cardLands { Task { readOut = finished.title } } }
                    }
                    KeptCardView(image: kept.image, card: kept.card, name: kept.name, refreshName: kept.refresh, away: landing != .rest, perform: perform, refresh: refresh).padding(.top, kept.finished == nil ? 0 : 16)
                        .onAppear { land() }
                    afterCard(checked(kept))
                }
                afterCard(AnyView(underCard))
            }
            afterCard(VStack(alignment: .leading, spacing: 0) { restOfContent })
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter.value)
        .padding(.top, Self.contentTop)
        .padding(.bottom, Self.contentBottom)
        .coordinateSpace(name: "content")
        .onPreferenceChange(MainButtonFrame.self) { frame in mainButtonFrame?(frame) }
    }

    /// What is under the card of the home screen comes up after it; on any other screen it is there.
    @ViewBuilder
    private func afterCard<Words: View>(_ words: Words) -> some View {
        if case .kept = screen.home { words.modifier(ComesUp(words: .rest, landing: landing)) } else { words }
    }

    /// Under the kept card: how long ago, and what others of it there are.
    private func checked(_ kept: HomeKept) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            // As on the island proof's page: a small heading, or after three months the amber line.
            Text(kept.checked)
                .font(kept.stale ? Theme.body(Theme.sizeBody, Theme.weightHeading) : Theme.display(Theme.sizeHeading))
                .foregroundColor(kept.stale ? Theme.stale.color : Theme.ink.color)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 18)
            ForEach(kept.finished?.others ?? [], id: \.self) { other in small(other).padding(.top, 8) }
        }
    }

    /// The blocks of the screen and its buttons; on the home screen, what is under its card.
    private var underCard: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(screen.blocks.enumerated()), id: \.offset) { index, block in
                self.block(block, first: index == 0)
            }
            if case .kept(let kept) = screen.home, let share = kept.finished?.share {
                Text(share).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 20)
            }
            buttonRows
            if case .kept(let kept) = screen.home { HomeRowsView(rows: kept.rows, ask: kept.ask, expires: kept.expires, perform: perform) }
        }
    }

    /// The page of faces (#736, 定了的, 19; #900, 5): the card fixed on
    /// top, which does not move as the faces under it are scrolled, small
    /// enough that the faces have most of the page; the categories in one
    /// line; and at the bottom one line of buttons, with only what stops
    /// them above it. The page has no title: the card says what it is.
    private var keepsFacePreviewLegible: Bool { screen.place != nil && sizeCategory.isAccessibilityCategory }
    private var minimumFaceCardHeight: CGFloat { 160 / FacesView.cardAspect }

    private func facesPage(_ faces: FacePicker, size: CGSize) -> some View {
        let keepPreviewLegible = keepsFacePreviewLegible
        let preferredListHeight = FacesView.listHeight(width: size.width)
        let available = max(0, size.height - faceControlsHeight - 2)
        let minimumCardHeight = keepPreviewLegible && faceControlsHeight > 0
            ? minimumFaceCardHeight : nil
        let listHeight = minimumCardHeight.map { min(preferredListHeight, available - $0) } ?? preferredListHeight
        return VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    warningsAndNotice
                    if let place = screen.place {
                        stepBars(place, title: faces.title)
                            .padding(.top, 12)
                            .padding(.bottom, faces.designerNotice == nil ? 18 : 6)
                    }
                }
                .padding(.top, 8)
                .fixedSize(horizontal: false, vertical: keepPreviewLegible)
                .background(faceControlsSpace(keepPreviewLegible))
                FacesView.Card(faces: faces)
                    .frame(maxWidth: FacesView.pageCard, minHeight: minimumCardHeight)
                    .frame(maxWidth: .infinity)
                    .accessibilityAddTraits(screen.place == nil ? .isHeader : [])
                VStack(alignment: .leading, spacing: 0) {
                    FacesView.Caption(faces: faces)
                    if !faces.recommendations.isEmpty {
                        FacesView.Recommendations(tiles: faces.recommendations, perform: perform)
                            .padding(.top, 6)
                    }
                    FacesView.Tabs(faces: faces, perform: perform).padding(.top, 6)
                }
                .padding(.bottom, 4)
                .fixedSize(horizontal: false, vertical: keepPreviewLegible)
                .background(faceControlsSpace(keepPreviewLegible))
            }
            .padding(.horizontal, Theme.gutter.value)
            // The card gets smaller only on a phone that would not leave the list its least height.
            .layoutPriority(1)
            Divider().overlay(Theme.line.color)
            FacesView.Pages(faces: faces, perform: perform).frame(minHeight: listHeight)
            Divider().overlay(Theme.line.color)
            VStack(alignment: .leading, spacing: 0) {
                if !faces.failed.isEmpty {
                    StopBox(lines: faces.failed)
                } else if let above = faces.above, faces.aboveStops {
                    StopBox(lines: [above])
                } else if let above = faces.above {
                    Text(above).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.ink.color)
                        .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeSmall))
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                pageButtons(aboveThem: faces.above != nil || !faces.failed.isEmpty)
            }
            .padding(.horizontal, Theme.gutter.value)
            .padding(.vertical, 8)
            .fixedSize(horizontal: false, vertical: keepPreviewLegible)
            .background(faceControlsSpace(keepPreviewLegible))
        }
        .onPreferenceChange(FaceControlsSpace.self) { faceControlsHeight = $0.rounded(.up) }
    }

    @ViewBuilder
    private func faceControlsSpace(_ enabled: Bool) -> some View {
        if enabled {
            GeometryReader { box in
                Color.clear.preference(key: FaceControlsSpace.self, value: box.size.height)
            }
        }
    }

    private struct FaceControlsSpace: PreferenceKey {
        static let defaultValue: CGFloat = 0
        static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value += nextValue() }
    }

    /// The buttons of the page of faces, in one line whatever their words: the way back as wide as its word, the way on the rest.
    private func pageButtons(aboveThem: Bool) -> some View {
        HStack(spacing: SideBySide.spacing) {
            ForEach(Array(screen.buttons.enumerated()), id: \.element.label) { index, button in
                let last = index == screen.buttons.count - 1
                self.button(button, main: screen.mainButton && last)
                    .fixedSize(horizontal: !last, vertical: false)
            }
        }
        .padding(.top, aboveThem ? 10 : 0)
    }

    @ViewBuilder
    private var warningsAndNotice: some View {
        ForEach(Array(screen.warnings.enumerated()), id: \.offset) { _, warning in self.notice(warning) }
        if let notice = screen.notice { self.notice(notice).id(Self.noticeID) }
        if let underWay = screen.underWay { self.underWay(underWay) }
    }

    @ViewBuilder
    private var buttonRows: some View {
        Group {
            if let top = screen.top {
                HStack(spacing: SideBySide.spacing) {
                    self.button(top, main: true)
                    if let beside = screen.beside { self.shareSymbol(beside) }
                }
                // Close under the sentence to share, when it is there.
                .padding(.top, screen.saysFinished ? 12 : 36)
            }
            if let agree = screen.agree { self.block(agree, first: false).padding(.top, -4) }
            if !screen.buttons.isEmpty {
                // The way on, the last of them, first: on the right side by side, on top one under the other. Each
                // button is known by its words, not its place: another step's button at the same place is another
                // button, not this one changed.
                ButtonRow(firstOnRight: true, narrow: screen.buttons.first?.label == copy("common.back") ? SideBySide.back : nil) {
                    ForEach(Array(screen.buttons.enumerated().reversed()), id: \.element.label) { index, button in
                        self.button(button, main: screen.mainButton && index == screen.buttons.count - 1)
                    }
                }
                // Close under what pressing them accepts.
                .padding(.top, screen.top != nil ? SideBySide.spacing : screen.agree != nil ? 0 : 36)
                .background(GeometryReader { place in
                    Color.clear.preference(key: MainButtonFrame.self, value: place.frame(in: .named("content")))
                })
            }
        }
    }

    @ViewBuilder
    private var restOfContent: some View {
        Group {
            ForEach(Array(screen.under.enumerated()), id: \.offset) { index, block in
                // Questions next to each other are one list, as the home screen's rows: a line over the first, one under each.
                if Self.opensQuestions(screen.under, at: index) {
                    Divider().overlay(Theme.line.color).padding(.top, 8)
                }
                self.block(block, first: false)
            }
            if case .intro(let intro) = screen.home {
                if let remind = intro.remind { HomeRowsView(rows: [remind], perform: perform) }
                small(intro.notOfficial, centred: true).padding(.top, 24)
                HStack(spacing: 28) {
                    ForEach(Array(intro.pages.enumerated()), id: \.offset) { _, page in
                        SwiftUI.Button { perform(page.action) } label: {
                            Text(page.label).font(Theme.body(Theme.sizeSmall)).underline().foregroundColor(Theme.text.color)
                                .frame(minHeight: Theme.minTarget.value)
                        }
                    }
                }
                .frame(maxWidth: .infinity)
            }
            // The way out of the card proof, as a link.
            if let cancel = screen.cancel {
                SwiftUI.Button { perform(cancel.action) } label: {
                    Text(cancel.label)
                        .font(Theme.body(Theme.sizeBody))
                        .underline()
                        .foregroundColor(Theme.text.color)
                        .padding(.horizontal, 24)
                        .frame(minHeight: Theme.minTarget.value)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 4)
            }
        }
    }

    /// A box above the step: the note of the reminder the app was opened from, or a warning (why the last card proof stopped, on its own ground).
    private func notice(_ notice: Notice) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if let title = notice.title {
                Text(title).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                    .accessibilityAddTraits(.isHeader)
            }
            Text(notice.text).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.ink.color)
                .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeKicker))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityFocused($readOut, equals: notice.text)
            if let button = notice.button { self.button(button, main: false) }
        }
        .padding(16)
        .background(notice.stop ? Theme.stop.color : Theme.soft.color)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
        .padding(.bottom, 24)
    }

    /// What the card proof is for, above its steps, in the frame of the reminder's note.
    private func underWay(_ underWay: UnderWay) -> some View {
        HStack(alignment: .center, spacing: 12) {
            if let data = underWay.picture, let picture = UIImage(data: data) {
                Image(uiImage: picture).resizable().aspectRatio(FacesView.cardAspect, contentMode: .fit)
                    .frame(width: 56)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.line.color, lineWidth: 1))
                    .accessibilityHidden(true)
            }
            Text(underWay.title).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Theme.soft.color)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
        .padding(.bottom, 16)
    }

    /// Which of the card proof's steps: the line, then a bar for each, those done in ink. `title`: the step's, smaller and on the
    /// same line, where the page has much to show under it.
    private func stepBars(_ place: Route.Place, title: String? = nil) -> some View {
        let step = Text(copy("common.step", ["step": String(place.step), "steps": String(place.of)]))
            .font(Theme.body(Theme.sizeKicker))
            .lineSpacing(Theme.spacing(Theme.leadingKicker, Theme.sizeKicker))
            .foregroundColor(Theme.mute.color)
        return VStack(alignment: .leading, spacing: title == nil ? 12 : 8) {
            if let title, !sizeCategory.isAccessibilityCategory {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    display(title, Theme.sizeHeading, Theme.leadingHeading)
                    step.fixedSize()
                }
            } else {
                step
                if let title { display(title, Theme.sizeHeading, Theme.leadingHeading) }
            }
            HStack(spacing: 6) {
                ForEach(1...place.of, id: \.self) { step in
                    Rectangle()
                        .fill(step <= place.step ? Theme.ink.color : Theme.line.color)
                        .frame(height: 4)
                }
            }
            .accessibilityHidden(true)
        }
    }

    // The words ------------------------------------------------------------------------

    private func paragraph(_ text: String) -> some View {
        Text(text)
            .font(Theme.body(Theme.sizeBody))
            .lineSpacing(Theme.spacing(Theme.leadingBody, Theme.sizeBody))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func small(_ text: String, color: RGB = Theme.mute, centred: Bool = false) -> some View {
        Text(text)
            .font(Theme.body(Theme.sizeSmall))
            .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeSmall))
            .foregroundColor(color.color)
            .fixedSize(horizontal: false, vertical: true)
            .multilineTextAlignment(centred ? .center : .leading)
            .frame(maxWidth: .infinity, alignment: centred ? .center : .leading)
    }

    private func display(_ text: String, _ size: Length, _ leading: Number) -> some View {
        Text(text)
            .font(Theme.display(size))
            .lineSpacing(Theme.spacing(leading, size))
            .foregroundColor(Theme.ink.color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }

    private func agreement(_ before: String, terms: Button, between: String, privacy: Button, after: String) -> some View {
        // These URLs identify local actions. The model opens the corresponding site for this build.
        let termsAction = URL(string: "iamreal-agreement:terms")!
        let privacyAction = URL(string: "iamreal-agreement:privacy")!
        func linked(_ button: Button, to url: URL) -> AttributedString {
            var text = AttributedString(button.label)
            text.link = url
            text.font = Theme.body(Theme.sizeSmall, Theme.weightHeading)
            text.foregroundColor = Theme.you.color
            text.underlineStyle = .single
            return text
        }
        let text = AttributedString(before) + linked(terms, to: termsAction) + AttributedString(between)
            + linked(privacy, to: privacyAction) + AttributedString(after)
        return Text(text)
            .font(Theme.body(Theme.sizeSmall))
            .foregroundStyle(Theme.mute.color)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: Theme.minTarget.value, alignment: .leading)
            .environment(\.openURL, OpenURLAction { url in
                if url == termsAction { perform(terms.action) }
                else if url == privacyAction { perform(privacy.action) }
                else { return .discarded }
                return .handled
            })
            .padding(.top, 12)
    }

    /// Whether the block at `index` is a question with none right before it: the first of a list of questions.
    private static func opensQuestions(_ blocks: [Block], at index: Int) -> Bool {
        guard case .question = blocks[index] else { return false }
        guard index > 0, case .question = blocks[index - 1] else { return true }
        return false
    }

    @ViewBuilder
    private func block(_ block: Block, first: Bool) -> some View {
        switch block {
        case .title(let text):
            // Under the steps; with none to count, right where the steps would be.
            display(text, Theme.sizeTitle, Theme.leadingTitle).padding(.top, !first ? 20 : screen.place == nil && [.pin, .read, .newCard, .anotherCard].contains(screen.step) ? 0 : 28)
        case .heading(let text):
            display(text, Theme.sizeTitle, Theme.leadingTitle).padding(.top, 40)
        case .subheading(let text):
            Text(text).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 20)
        case .text(let text):
            paragraph(text).padding(.top, 12)
        case .sentences(let sentences):
            paragraph(sentences.joined()).padding(.top, 12)
        case .declared(let account):
            Text(account).font(Theme.body(Theme.sizeHeading, Theme.weightAccount)).foregroundColor(Theme.ink.color)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 8)
        case .strong(let text):
            Text(text).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                .lineSpacing(Theme.spacing(Theme.leadingBody, Theme.sizeBody))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 12)
        case .lead(let text):
            display(text, Theme.sizeLead, Theme.leadingHeading).padding(.top, 28)
        case .small(let text):
            small(text).padding(.top, 12)
        case .signed(let sentence, let account, let facts):
            // All of what is signed or made public, and nothing else, in one frame: written as on the island proof, the account
            // large on a line of its own, smaller when it is long.
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(sentence.replacingOccurrences(of: "\u{FF0C}", with: "\u{FF0C}\n"))
                        .font(Theme.body(Theme.sizeSigned, Theme.weightSigned))
                        .lineSpacing(Theme.spacing(Theme.leadingSigned, Theme.sizeSigned) - 3)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel(sentence)
                    // The typeface's own line is lower than its letters need: more room over and under them.
                    Text(account).font(Theme.display(Theme.sizeSignedAccount)).lineLimit(1).minimumScaleFactor(0.1).padding(.top, 5).padding(.bottom, 3)
                }
                .foregroundColor(Theme.ink.color)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                if !facts.isEmpty {
                    Rectangle().fill(Theme.line.color).frame(height: 1).padding(.top, 14).padding(.bottom, 12)
                    VStack(alignment: .leading, spacing: 4 + Theme.spacing(Theme.leadingSmall, Theme.sizeSmall) - 3) {
                        ForEach(facts, id: \.label) { fact in
                            HStack(alignment: .firstTextBaseline, spacing: 16) {
                                Text(fact.label).foregroundColor(Theme.mute.color).fixedSize()
                                Text(fact.value).foregroundColor(Theme.ink.color).fixedSize(horizontal: false, vertical: true)
                            }
                            .font(Theme.body(Theme.sizeSmall))
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 21)
            .padding(.bottom, 18)
            .overlay(RoundedRectangle(cornerRadius: Theme.radiusPanel.value).stroke(Theme.frame.color, lineWidth: 1))
            .padding(.top, 12)
        case .notes(let notes, let bold):
            // Between two notes more than between the lines of one.
            VStack(alignment: .leading, spacing: Theme.spacing(Theme.leadingKicker, Theme.sizeSmall) - 2.5 + 6) {
                ForEach(notes, id: \.self) { note in
                    Self.emphasised(note, bold).font(Theme.body(Theme.sizeSmall))
                        .lineSpacing(Theme.spacing(Theme.leadingKicker, Theme.sizeSmall) - 2.5)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 16)
                        // In the middle of the first line.
                        .overlay(alignment: .topLeading) {
                            Text(" ").font(Theme.body(Theme.sizeSmall))
                                .overlay { Circle().fill(Theme.ink.color).frame(width: 5, height: 5) }
                                .padding(.leading, 3)
                                .accessibilityHidden(true)
                        }
                }
            }
            .padding(.top, 12)
        case .demoLine(let lines):
            // The part the demonstration is at; hidden from VoiceOver, which reads the demonstration's whole sentence.
            // No timeline, no picture: no line either.
            if HangTimeline.bundled != nil {
                Text(lines.indices.contains(demoStep) ? lines[demoStep] : lines.first ?? "")
                    .font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityHidden(true)
                    .padding(.top, 12)
            }
        case .linked(let before, let link, let after, let small):
            // Its height to press is more than its words take: less room over them.
            Parts.linkedSentence(before, link.label, after, small: small) { perform(link.action) }
                .padding(.top, 12)
        case .agreement(let before, let terms, let between, let privacy, let after):
            agreement(before, terms: terms, between: between, privacy: privacy, after: after)
        case .points(let points, let bold):
            VStack(alignment: .leading, spacing: Theme.spacing(Theme.leadingKicker, Theme.sizeBody) - 2.5 + 10) {
                ForEach(Array(points.enumerated()), id: \.offset) { _, point in
                    Self.emphasised(point, bold).font(Theme.body(Theme.sizeBody))
                        .lineSpacing(Theme.spacing(Theme.leadingKicker, Theme.sizeBody) - 2.5)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 20)
                        // In the middle of the first line.
                        .overlay(alignment: .topLeading) {
                            Text(" ").font(Theme.body(Theme.sizeBody))
                                .overlay { Circle().fill(Theme.ink.color).frame(width: 6, height: 6) }
                                .padding(.leading, 3)
                                .accessibilityHidden(true)
                        }
                }
            }
            .padding(.top, 20)
        case .question(let question, let answer):
            // The line over it is the list's (`restOfContent`), or the one under the question before.
            VStack(spacing: 0) {
                DisclosureGroup {
                    VStack(alignment: .leading, spacing: 8) {
                        // An answer holds a paragraph, a button or a link: drawn as on the screen itself.
                        ForEach(Array(answer.enumerated()), id: \.offset) { _, part in AnyView(self.block(part, first: false)) }
                    }
                    .padding(.bottom, 12)
                } label: {
                    Text(question).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, minHeight: Theme.buttonHeight.value, alignment: .leading)
                }
                .accentColor(Theme.ink.color)
                Divider().overlay(Theme.line.color)
            }
        case .items(let items):
            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    Divider().overlay(Theme.line.color)
                    self.item(item)
                }
                Divider().overlay(Theme.line.color)
            }
            .padding(.top, 24)
        case .proofElapsed(let template, let time):
            if time.startedAt != nil {
                TimelineView(.periodic(from: .now, by: 1)) { _ in
                    small(time.text(template, at: HeldSince.sinceStart()))
                }
            } else {
                small(time.text(template, at: 0))
            }
        case .pinField(let label, let open):
            VStack(alignment: .leading, spacing: 10) {
                Text(label).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                // No content type: the system is not to offer to fill the PIN in, or to save it.
                SecureField("", text: $pinText)
                    .keyboardType(.asciiCapable)
                    // The keyboard's own return key is 完成, and puts the keyboard away (card-proof.md, "app：鍵盤").
                    .submitLabel(.done)
                    .font(Theme.body(Theme.sizeBody))
                    .padding(.horizontal, 16)
                    .frame(height: Theme.buttonHeight.value)
                    .fieldFrame()
                    .accessibilityLabel(label)
                    .disabled(!open)
                    .opacity(open ? 1 : 0.5)
            }
            .padding(.top, 28)
        case .message(let text):
            StopBox(lines: [text]).padding(.top, 16)
        case .account(let row):
            account(row).padding(.top, 24)
        case .row(let name, let account, let lines):
            VStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(name).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.mute.color).frame(width: 80, alignment: .leading)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(account).font(Theme.body(Theme.sizeBody, Theme.weightAccount)).foregroundColor(Theme.ink.color)
                        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in small(line, color: Theme.text) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, 14)
                Divider().overlay(Theme.line.color)
            }
            .padding(.top, first ? 0 : 4)
        case .pair(let label, let value):
            VStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(label).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.mute.color).frame(width: 80, alignment: .leading)
                    Text(value).font(Theme.mono(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, 14)
                Divider().overlay(Theme.line.color)
            }
        case .link(let text):
            Text(text).font(Theme.mono(Theme.sizeKicker)).foregroundColor(Theme.ink.color).textSelection(.enabled)
                .padding(.horizontal, 12).padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.soft.color)
                .padding(.top, 20)
        case .button(let button, let main):
            self.button(button, main: main).padding(.top, 12)
        case .buttons(let buttons):
            // Each known by its place: 複製連結 that turned into 已複製 is the same button, and VoiceOver stays on it.
            ButtonRow(firstOnRight: false) {
                ForEach(Array(buttons.enumerated()), id: \.offset) { _, button in self.button(button, main: button.main) }
            }
            .padding(.top, 12)
        case .demo(let demo):
            // Without the timeline there is no picture, and no line under it.
            if let timeline = HangTimeline.bundled {
                demoFrame(demo.control, start: !demo.played) { HangDemoView(demo: demo, timeline: timeline, perform: perform, step: $demoStep) }
                    .padding(.top, 24)
            }
        case .action(let button):
            SwiftUI.Button { perform(button.action) } label: {
                // A button's label is centred unless told: a link of two lines starts each at the left, as Android's and the web's do.
                Text(button.label).font(Theme.body(Theme.sizeBody)).underline().foregroundColor(Theme.you.color)
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: Theme.minTarget.value, alignment: .leading)
            }
            .padding(.top, 4)
        case .senseDemo(let demo):
            // Without the timeline there is no picture; the sentence above it says where the card goes.
            if let timeline = SenseTimeline.bundled {
                demoFrame(demo.control) { SenseDemoView(demo: demo, timeline: timeline, perform: perform) }
                    .padding(.top, demo.control.enabled ? 12 : 20)
            }
        case .numbered(let number, let text):
            HStack(spacing: 10) {
                Text(String(number)).font(Theme.body(Theme.sizeSmall, Theme.weightHeading)).foregroundColor(Theme.bg.color)
                    .frame(width: 26, height: 26)
                    .background(Circle().fill(Theme.ink.color))
                Text(text).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            .padding(.top, 22)
        }
    }

    /// `text` with the words `bold` among it in ink and bold.
    private static func emphasised(_ text: String, _ bold: String?) -> Text {
        guard let bold, let range = text.range(of: bold) else { return Text(text) }
        return Text(text[..<range.lowerBound])
            + Text(bold).fontWeight(Font.Weight(css: Theme.weightHeading.value)).foregroundColor(Theme.ink.color)
            + Text(text[range.upperBound...])
    }

    // The parts -----------------------------------------------------------------------

    /// A demonstration and its one control (design/copy/card-proof.md,
    /// "示範"): small words in the picture's bottom right corner, in ink and
    /// underlined, "停止播放" while it plays and "再看一次" otherwise, and
    /// pressing the picture does the same. Small, so that the step's own
    /// button is the one that stands out. VoiceOver presses the words: the
    /// picture reads as its one sentence. Neither while the control cannot
    /// be pressed (a tap is under way).
    ///
    /// `start`: it has not played, and does not start by itself (放到 Threads
    /// 個人檔案's): its control is a button in the middle of its first frame.
    private func demoFrame<Picture: View>(_ control: Button, start: Bool = false, @ViewBuilder picture: () -> Picture) -> some View {
        picture()
            // Pressing the picture: a layer over it that VoiceOver does not see, so that the picture stays its one sentence.
            .overlay {
                Color.clear.contentShape(Rectangle())
                    .onTapGesture { if control.enabled { perform(control.action) } }
                    .accessibilityHidden(true)
            }
            .overlay(alignment: .bottomTrailing) {
                if !start {
                    SwiftUI.Button { perform(control.action) } label: {
                        Text(control.label).font(Theme.body(Theme.sizeSmall)).underline().foregroundColor(Theme.ink.color)
                            .padding(.horizontal, 12)
                            .frame(minHeight: Theme.minTarget.value)
                    }
                    .disabled(!control.enabled)
                    .opacity(control.enabled ? 1 : 0.45)
                    .padding(4)
                }
            }
            .overlay {
                if start {
                    SwiftUI.Button { perform(control.action) } label: { Text(control.label) }
                        .buttonStyle(Start())
                }
            }
    }

    /// What plays a demonstration the first time: the whole of its first
    /// frame is pressed. The panel's grey over the picture, so that the
    /// buttons drawn in it are not taken for the screen's, and in the
    /// middle what looks like a button, a triangle before its words.
    private struct Start: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            HStack(spacing: 12) {
                Image(systemName: "play.fill").font(.system(size: 14)).accessibilityHidden(true)
                configuration.label.font(Theme.body(Theme.sizeBody, Theme.weightHeading))
            }
            .padding(.horizontal, 24)
            .frame(minHeight: Theme.buttonHeight.value)
            .modifier(ButtonLook(main: false, pressed: configuration.isPressed))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.soft.color.opacity(0.8))
            .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
            .contentShape(Rectangle())
        }
    }

    /// A button (design/DESIGN.md, the components): the main one red with
    /// white words, the others framed in grey (ButtonLook). As wide as it is given: the
    /// screen, or half of it beside another (ButtonRow).
    private func button(_ button: Button, main: Bool) -> some View {
        SwiftUI.Button { perform(button.action) } label: {
            Text(button.label)
                .font(ButtonLook.words())
                .multilineTextAlignment(.center)
                // Words of several lines, with a long account, stay off its edges.
                .padding(.horizontal, 12).padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: Theme.buttonHeight.value)
        }
        .buttonStyle(Framed(main: main))
        .accessibilityLabel(button.spoken ?? button.label)
        .disabled(!button.enabled)
        .opacity(button.enabled ? 1 : 0.45)
    }

    /// A square button of the system's share symbol, as tall as a
    /// button; its label is only spoken.
    private func shareSymbol(_ button: Button) -> some View {
        SwiftUI.Button { perform(button.action) } label: {
            Image(systemName: "square.and.arrow.up")
                .font(Theme.body(Theme.sizeBody, Theme.weightHeading))
                .frame(width: Theme.buttonHeight.value, height: Theme.buttonHeight.value)
        }
        .buttonStyle(Framed(main: false))
        .accessibilityLabel(button.label)
    }

    /// One item of a progress list: done in ink with a tick, in progress
    /// with a spinner, the rest an empty circle; its status at the end.
    /// Under the one that stopped, why, as wide as from its words to the end.
    private func item(_ item: Item) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .center, spacing: 14) {
                Group {
                    switch item.state {
                    case .done: Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundColor(Theme.ink.color)
                    case .working: ProgressView().scaleEffect(0.8)
                    case .pending, .halted: Circle().stroke(Theme.line.color, lineWidth: 1.5).frame(width: 18, height: 18)
                    }
                }
                .frame(width: 22)
                Text(item.label).font(Theme.body(Theme.sizeBody))
                    .foregroundColor(item.state == .pending ? Theme.mute.color : Theme.text.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !item.status.isEmpty {
                    Text(item.status)
                        .font(Theme.body(Theme.sizeKicker, item.state == .done ? Theme.weightBody : Theme.weightHeading))
                        .foregroundColor(item.state == .done ? Theme.mute.color : Theme.ink.color)
                }
            }
            if let detail = item.workingDetail {
                small(detail)
                    .padding(.leading, 36)
                    .onAppear { UIAccessibility.post(notification: .announcement, argument: detail) }
            }
            if !item.why.isEmpty || item.report != nil {
                StopBox(lines: item.why, report: item.report, perform: perform).padding(.leading, 36)
            }
        }
        .padding(.vertical, 14)
    }

    private func account(_ row: AccountRow) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Divider().overlay(Theme.line.color)
            Text(row.name).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                .padding(.top, 10)
            HStack(spacing: 12) {
                HStack(spacing: 6) {
                    Text(row.prefix).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.mute.color)
                    TextField("", text: Binding(get: { row.text }, set: { type($0, row.platform) }))
                        .font(Theme.body(Theme.sizeBody))
                        .foregroundColor(Theme.ink.color)
                        .textInputAutocapitalization(.never)
                        .disableAutocorrection(true)
                        .keyboardType(.asciiCapable)
                        .submitLabel(.done)
                        .accessibilityLabel(row.name)
                }
                .padding(.horizontal, 14)
                .frame(height: Theme.buttonHeight.value)
                .fieldFrame()
                if let preview = row.preview {
                    SwiftUI.Button { perform(preview.action) } label: {
                        Text(preview.label)
                            .font(Theme.body(Theme.sizeKicker, Theme.weightHeading))
                            .padding(.horizontal, 14)
                            .frame(height: Theme.buttonHeight.value)
                    }
                    .buttonStyle(Framed(main: false))
                }
            }
            ForEach(Array(row.lines.enumerated()), id: \.offset) { _, line in small(line) }
            if let error = row.error { StopBox(lines: [error]) }
        }
    }
}

/// Why a card proof stopped, or what went wrong in it: the sentences, and
/// 回報問題 under them where it is there, on the ground that is only theirs
/// (design/DESIGN.md, the colors: --stop).
struct StopBox: View {
    let lines: [String]
    var report: Button?
    var perform: (Action) -> Void = { _ in }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                Text(line).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.ink.color)
                    .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeKicker))
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let report {
                SwiftUI.Button { perform(report.action) } label: {
                    Text(report.label).font(Theme.body(Theme.sizeKicker)).underline().foregroundColor(Theme.you.color)
                        .frame(minHeight: Theme.minTarget.value, alignment: .leading)
                }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.stop.color)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radius.value))
    }
}

/// What a button looks like (design/DESIGN.md, the components: buttons):
/// the main one red with white words, darker while pressed; the others
/// white in a 1pt frame of the fields' grey (--mute), the soft grey while
/// pressed. The buttons of a step are drawn with it, and so
/// are the two in the first frame of the demonstration of hanging the link
/// (HangDemoView), which look like the step's own.
struct ButtonLook: ViewModifier {
    let main: Bool
    var pressed = false

    /// A button's words. `scaled`: they follow the phone's text size; the
    /// demonstration's, a picture, do not.
    static func words(scaled: Bool = true) -> Font {
        Theme.body(Theme.sizeBody, Theme.weightHeading, scaled: scaled)
    }

    func body(content: Content) -> some View {
        let fill = main ? (pressed ? Theme.youHover : Theme.you) : (pressed ? Theme.soft : Theme.bg)
        let shape = RoundedRectangle(cornerRadius: Theme.radius.value)
        // The frame inside the edge (strokeBorder), so that the clip does not halve it.
        return content
            .foregroundColor(main ? Theme.bg.color : Theme.ink.color)
            .background(fill.color)
            .overlay(shape.strokeBorder(main ? fill.color : Theme.mute.color, lineWidth: 1))
            .clipShape(shape)
    }
}

/// A button drawn as ButtonLook, darker while pressed.
struct Framed: ButtonStyle {
    let main: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.modifier(ButtonLook(main: main, pressed: configuration.isPressed))
    }
}

extension View {
    /// A text field's frame (design/DESIGN.md, 無障礙): 1pt of --mute
    /// inside the edge, the grey of a second button's (ButtonLook).
    func fieldFrame() -> some View {
        overlay(RoundedRectangle(cornerRadius: Theme.radius.value).strokeBorder(Theme.mute.color, lineWidth: 1))
    }
}

/// Two buttons side by side, each half the width, where the words of both
/// fit on one line so; one under the other, each as wide as the screen,
/// where either's would not (a long account, the phone's text made large),
/// and where there are more than two (design/DESIGN.md, the components:
/// buttons). One button alone is as wide as the screen. `firstOnRight`:
/// side by side, the first is on the right (a step's way on); otherwise on
/// the left. One under the other, the first is on top.
/// Before iOS 16 the system cannot be asked how wide a button would be:
/// one under the other.
struct ButtonRow<Content: View>: View {
    var firstOnRight: Bool
    /// The second button is the way back: this wide, and the first has the rest.
    var narrow: CGFloat?
    @ViewBuilder var content: Content

    var body: some View {
        if #available(iOS 16.0, *) {
            Halves(firstOnRight: firstOnRight, narrow: narrow) { content }
        } else {
            VStack(spacing: SideBySide.spacing) { content }
        }
    }

    @available(iOS 16.0, *)
    private struct Halves: Layout {
        var firstOnRight: Bool
        var narrow: CGFloat?

        private func beside(_ subviews: Subviews, width: CGFloat) -> SideBySide.Places? {
            SideBySide.places(ideal: subviews.map { $0.sizeThatFits(.unspecified).width }, width: width, firstOnRight: firstOnRight, narrow: narrow)
        }

        /// How wide the button `index` is, side by side with the other.
        private func across(_ index: Int, _ width: CGFloat) -> CGFloat {
            guard let narrow else { return SideBySide.half(width) }
            return index == 0 ? width - SideBySide.spacing - narrow : narrow
        }

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            // No width, or no end to it: as wide as the buttons side by side would be.
            let width = proposal.width.flatMap { $0.isFinite ? $0 : nil }
                ?? subviews.map { $0.sizeThatFits(.unspecified).width }.reduce(0, +) + SideBySide.spacing * CGFloat(max(subviews.count - 1, 0))
            if beside(subviews, width: width) != nil {
                return CGSize(width: width, height: subviews.indices.map { subviews[$0].sizeThatFits(ProposedViewSize(width: across($0, width), height: nil)).height }.max() ?? 0)
            }
            let whole = ProposedViewSize(width: width, height: nil)
            let heights = subviews.map { $0.sizeThatFits(whole).height }
            return CGSize(width: width, height: heights.reduce(0, +) + SideBySide.spacing * CGFloat(max(subviews.count - 1, 0)))
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            if let places = beside(subviews, width: bounds.width) {
                let (left, right) = (across(places.left, bounds.width), across(places.right, bounds.width))
                subviews[places.left].place(at: bounds.origin, proposal: ProposedViewSize(width: left, height: nil))
                subviews[places.right].place(at: CGPoint(x: bounds.maxX - right, y: bounds.minY), proposal: ProposedViewSize(width: right, height: nil))
                return
            }
            let whole = ProposedViewSize(width: bounds.width, height: nil)
            var y = bounds.minY
            for subview in subviews {
                subview.place(at: CGPoint(x: bounds.minX, y: y), proposal: whole)
                y += subview.sizeThatFits(whole).height + SideBySide.spacing
            }
        }
    }
}

/// Whether two buttons go side by side, and which on which side (ButtonRow).
enum SideBySide {
    static let spacing: CGFloat = 12
    /// How wide 上一步 is beside the way on.
    static let back: CGFloat = 104

    struct Places: Equatable {
        var left: Int
        var right: Int
    }

    /// Half of `width`, less half the space between.
    static func half(_ width: CGFloat) -> CGFloat { (width - spacing) / 2 }

    /// By how wide each button would be with its words on one line
    /// (`ideal`): which goes on the left and which on the right, or nil for
    /// one under the other.
    /// `narrow`: the second is this wide, and the first has the rest.
    static func places(ideal: [CGFloat], width: CGFloat, firstOnRight: Bool, narrow: CGFloat? = nil) -> Places? {
        guard ideal.count == 2 else { return nil }
        if let narrow {
            guard ideal[0] <= width - spacing - narrow, ideal[1] <= narrow else { return nil }
        } else {
            guard ideal.allSatisfy({ $0 <= half(width) }) else { return nil }
        }
        return firstOnRight ? Places(left: 1, right: 0) : Places(left: 0, right: 1)
    }
}

/// Where the buttons under a screen's blocks are, in its content (ScreenView.mainButtonFrame).
private struct MainButtonFrame: PreferenceKey {
    static var defaultValue: CGRect { .zero }
    static func reduce(value: inout CGRect, nextValue: () -> CGRect) {
        let next = nextValue()
        if next != .zero { value = next }
    }
}
