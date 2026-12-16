import SwiftUI
import UIKit

/// The pieces of the home screen (Screen.home) that the card proof's screens
/// have none of: the picture of the introduction, the kept card, the rows.
/// ScreenView lays them out with the rest of the screen. No sentence and no
/// decision of their own.

/// The picture of the introduction (design/copy/app.md,
/// 還沒有島民證明時), as on the site's home page: a sketch of a profile on
/// Threads, the link under its bio framed in ink, and an island proof card as
/// wide, laid over the profile's lower edge and turned 3 degrees. The card is
/// the example of the card page's link preview
/// (design/screens/proof-og-image.png, drawn by the server's own code), which
/// the app carries. For VoiceOver it is one sentence.
struct IntroPictureView: View {
    let picture: IntroPicture

    /// The card in the example image (worker/src/pages/card-image.ts,
    /// `cardBox` with no amber line): 36 pixels from the image's top and
    /// bottom, in the middle, 856 by 540 in shape; the image is 1200 by 630.
    static let image = CGSize(width: 1200, height: 630)
    static let cardHeight: CGFloat = 630 - 2 * 36
    static let cardWidth: CGFloat = cardHeight * 856 / 540
    static let cardOrigin = CGPoint(x: (1200 - cardWidth) / 2, y: 36)

    /// The example card, from the app's bundle.
    static let card: UIImage? = Bundle.main.url(forResource: "proof-og-image", withExtension: "png").flatMap { UIImage(contentsOfFile: $0.path) }

    /// The picture is no wider than this, on a screen of any width.
    static let maxWidth: CGFloat = 360
    /// Of the picture's width: the sketch's title, the profile under it, how far the card lies over the profile, the card's height.
    private static let title: CGFloat = 0.075
    private static let profile: CGFloat = 0.56
    private static let over: CGFloat = 0.09
    private static let cardShare: CGFloat = cardHeight / cardWidth
    static let aspect: CGFloat = 1 / (title + profile - over + cardShare)
    /// The card's corners, of its width (design/tokens.json, --radius-card).
    static let corner: CGFloat = 0.042

    var body: some View {
        GeometryReader { geometry in
            let w = geometry.size.width
            ZStack(alignment: .topLeading) {
                Text(picture.profile).font(.system(size: w * 0.038)).foregroundColor(Theme.mute.color).lineLimit(1)
                profile(width: w).offset(y: Self.title * w)
                cardView(width: w).offset(y: (Self.title + Self.profile - Self.over) * w)
            }
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .frame(maxWidth: Self.maxWidth)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(picture.description)
    }

    /// A grey bar for the name, the account, the avatar on the right; two grey bars for the bio; the link, framed in ink.
    private func profile(width w: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: w * 0.02) {
                    bar(w * 0.32, w * 0.034)
                    Text(picture.account).font(.system(size: w * 0.043)).foregroundColor(Theme.ink.color).lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "person.crop.circle.fill").resizable()
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(Theme.mute.color.opacity(0.55), Theme.line.color)
                    .frame(width: w * 0.16, height: w * 0.16)
            }
            bar(w * 0.78, w * 0.028).padding(.top, w * 0.034)
            bar(w * 0.5, w * 0.028).padding(.top, w * 0.023)
            Text(picture.link).font(.system(size: w * 0.037, weight: .bold)).foregroundColor(Theme.ink.color)
                .lineLimit(1).minimumScaleFactor(0.5)
                .padding(.horizontal, w * 0.028)
                .frame(width: w * 0.78, height: w * 0.092, alignment: .leading)
                .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).strokeBorder(Theme.ink.color, lineWidth: 2))
                .padding(.top, w * 0.034)
        }
        .padding(.horizontal, w * 0.057)
        .padding(.top, w * 0.051)
        .frame(width: w, height: Self.profile * w, alignment: .topLeading)
        .overlay(RoundedRectangle(cornerRadius: Theme.radiusPanel.value).strokeBorder(Theme.line.color, lineWidth: 1))
    }

    private func bar(_ width: CGFloat, _ height: CGFloat) -> some View {
        Capsule().fill(Theme.line.color).frame(width: width, height: height)
    }

    /// The example card, cut out of its image at the card's edges, with the
    /// shadows of a card on top of something (--shadow-card-on-top).
    private func cardView(width w: CGFloat) -> some View {
        let scale = w / Self.cardWidth
        let shape = RoundedRectangle(cornerRadius: Self.corner * w)
        return Group {
            if let card = Self.card {
                Image(uiImage: card).resizable()
                    .frame(width: Self.image.width * scale, height: Self.image.height * scale)
                    .offset(x: -Self.cardOrigin.x * scale, y: -Self.cardOrigin.y * scale)
            } else {
                Theme.soft.color
            }
        }
        .frame(width: w, height: Self.cardShare * w, alignment: .topLeading)
        .clipShape(shape)
        .background(
            shape.fill(Theme.bg.color)
                .shadow(color: .black.opacity(0.18), radius: 1, y: 1)
                .shadow(color: .black.opacity(0.24), radius: 18, y: 16))
        .rotationEffect(.degrees(-3))
    }
}

/// The kept card on the home screen: the image the server drew of it
/// (KeptProof.cardImage), as the card page's link preview is. Pressed, the
/// card's page opens in the browser. Until the image came, a card of its
/// shape with only the mark, the service's name and the account (app.md,
/// 主畫面). For VoiceOver, the card's sentence, and an action that does
/// what pulling down does.
struct KeptCardView: View {
    let image: Data?
    let card: Button
    var name: String
    var refreshName: String
    /// The card is on its way down, drawn over the whole screen (ScreenView): its place is kept.
    var away = false
    var perform: (Action) -> Void
    var refresh: (() async -> Void)?

    var body: some View {
        SwiftUI.Button { perform(card.action) } label: {
            KeptCardPicture(image: image, account: card.label, name: name)
                .anchorPreference(key: CardPlace.self, value: .bounds) { $0 }
                .opacity(away ? 0 : 1)
                .frame(maxWidth: .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(card.spoken ?? card.label)
        .accessibilityAction(named: refreshName) {
            guard let refresh else { return }
            Task { await refresh() }
        }
    }
}

/// The kept card itself, in its place or, with `landing`, on its way down.
struct KeptCardPicture: View {
    let image: Data?
    let account: String
    let name: String
    var landing: Landing = .rest

    var body: some View {
        // Read once, not for each frame of the card coming down.
        let picture = image.flatMap(CardPicture.of)
        TimelineView(.animation(minimumInterval: nil, paused: !landing.moves)) { now in
            let frame = CardLanding.at(landing.ms(now.date))
            if let picture {
                LandingCardImage(picture: picture, frame: frame)
            } else {
                drawn.modifier(LandingCardImage.Coming(frame: frame, height: 220))
            }
        }
    }

    private var drawn: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Mark().frame(width: 26, height: 26)
                Text(name).font(Theme.display(Theme.sizeBody)).foregroundColor(Theme.ink.color)
            }
            Spacer(minLength: 0)
            // The account in the system's typeface: the headings' is a subset of the copy's words.
            Text(account).font(Theme.body(Theme.sizeHeading, Theme.weightAccount)).foregroundColor(Theme.ink.color)
                .lineLimit(1).minimumScaleFactor(0.5)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .aspectRatio(IntroPictureView.cardWidth / IntroPictureView.cardHeight, contentMode: .fit)
        .background(Theme.soft.color)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
    }
}

/// The rows under the home screen's buttons: each a line across, its words
/// on the left, what it is set to and a chevron on the right.
/// Under them the question of the reminder, until it is answered, or the
/// sentence of a certificate that ends before the reminder's day.
struct HomeRowsView: View {
    @Environment(\.sizeCategory) private var sizeCategory
    let rows: [HomeRow]
    var ask: HomeAsk?
    var expires: String?
    var perform: (Action) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Divider().overlay(Theme.line.color)
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                Parts.row {
                    SwiftUI.Button { perform(row.button.action) } label: {
                        rowLabel(row)
                            .contentShape(Rectangle())
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .disabled(!row.button.enabled)
                }
            }
            if let ask {
                VStack(alignment: .leading, spacing: 12) {
                    Text(ask.question).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                        .fixedSize(horizontal: false, vertical: true)
                    if let expires { small(expires) }
                    ButtonRow(firstOnRight: true) {
                        Parts.button(ask.yes.label, main: false) { perform(ask.yes.action) }
                        Parts.button(ask.no.label, main: false) { perform(ask.no.action) }
                    }
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.soft.color)
                .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
                .padding(.top, 14)
            } else if let expires {
                small(expires).padding(.top, 10)
            }
        }
        .padding(.top, 28)
    }

    @ViewBuilder
    private func rowLabel(_ row: HomeRow) -> some View {
        let label = Text(row.button.label).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
        let chevron = Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.mute.color)
        if let value = row.value {
            let detail = Text(value).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.mute.color)
            if #available(iOS 16.0, *) {
                HomeRowValueLayout {
                    label.multilineTextAlignment(.leading)
                    detail.multilineTextAlignment(.leading)
                    chevron
                }
            } else if sizeCategory.isAccessibilityCategory {
                stacked(label, detail, chevron)
            } else {
                inline(label.fixedSize(horizontal: false, vertical: true), detail.fixedSize(horizontal: false, vertical: true), chevron)
            }
        } else {
            HStack(spacing: HomeRowSpacing.horizontal) {
                label.fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: HomeRowSpacing.spacer)
                chevron
            }
        }
    }

    private func inline(_ label: some View, _ detail: some View, _ chevron: some View) -> some View {
        HStack(spacing: HomeRowSpacing.horizontal) {
            label
            Spacer(minLength: HomeRowSpacing.spacer)
            detail
            chevron
        }
    }

    private func stacked(_ label: Text, _ detail: Text, _ chevron: some View) -> some View {
        HStack(spacing: HomeRowSpacing.horizontal) {
            VStack(alignment: .leading, spacing: HomeRowSpacing.lineGap) {
                label
                detail
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: HomeRowSpacing.spacer)
            chevron
        }
        .padding(.vertical, HomeRowSpacing.stackedPadding)
    }

    private func small(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeSmall))
            .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeSmall))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private enum HomeRowSpacing {
    static let horizontal: CGFloat = 12
    static let spacer: CGFloat = 8
    static let lineGap: CGFloat = 4
    static let stackedPadding: CGFloat = 6
}

/// The value stays beside the label when both fit, and otherwise goes on its own line.
@available(iOS 16.0, *)
private struct HomeRowValueLayout: Layout {
    private func frames(width proposedWidth: CGFloat?, subviews: Subviews) -> (CGSize, [CGRect]) {
        let label = subviews[0].sizeThatFits(.unspecified)
        let value = subviews[1].sizeThatFits(.unspecified)
        let arrow = subviews[2].sizeThatFits(.unspecified)
        let spacing = HomeRowSpacing.horizontal
        let ideal = label.width + value.width + arrow.width + 3 * spacing + HomeRowSpacing.spacer
        let width = proposedWidth.flatMap { $0.isFinite ? $0 : nil } ?? ideal
        let arrowX = width - arrow.width
        if width >= ideal {
            let height = max(label.height, value.height, arrow.height)
            return (CGSize(width: width, height: height), [
                CGRect(origin: CGPoint(x: 0, y: (height - label.height) / 2), size: label),
                CGRect(origin: CGPoint(x: arrowX - spacing - value.width, y: (height - value.height) / 2), size: value),
                CGRect(origin: CGPoint(x: arrowX, y: (height - arrow.height) / 2), size: arrow),
            ])
        }
        let textWidth = ProposedViewSize(width: max(0, arrowX - 2 * spacing - HomeRowSpacing.spacer), height: nil)
        let wrappedLabel = subviews[0].sizeThatFits(textWidth)
        let wrappedValue = subviews[1].sizeThatFits(textWidth)
        let top = HomeRowSpacing.stackedPadding
        let valueY = top + wrappedLabel.height + HomeRowSpacing.lineGap
        let height = valueY + wrappedValue.height + top
        return (CGSize(width: width, height: height), [
            CGRect(origin: CGPoint(x: 0, y: top), size: wrappedLabel),
            CGRect(origin: CGPoint(x: 0, y: valueY), size: wrappedValue),
            CGRect(origin: CGPoint(x: arrowX, y: (height - arrow.height) / 2), size: arrow),
        ])
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        frames(width: proposal.width, subviews: subviews).0
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (view, frame) in zip(subviews, frames(width: bounds.width, subviews: subviews).1) {
            view.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                       anchor: .topLeading, proposal: ProposedViewSize(frame.size))
        }
    }
}

/// Pulling a scroll view down past its top to refresh, on iOS 15, where
/// `refreshable` works on a list only: pulled 72 points down, `refresh`
/// runs once, a spinner over the content until it ends. iOS 16 on has the
/// system's own (ScreenView).
struct PullToRefresh<Content: View>: View {
    var refresh: () async -> Void
    @ViewBuilder var content: () -> Content
    @State private var refreshing = false

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                GeometryReader { place in
                    Color.clear.preference(key: PulledDown.self, value: place.frame(in: .named("pull")).minY)
                }
                .frame(height: 0)
                if refreshing { ProgressView().frame(maxWidth: .infinity).padding(.top, 12) }
                content()
            }
        }
        .coordinateSpace(name: "pull")
        .onPreferenceChange(PulledDown.self) { pulled in
            guard pulled > 72, !refreshing else { return }
            refreshing = true
            Task {
                await refresh()
                refreshing = false
            }
        }
    }
}

/// How far the content of PullToRefresh is pulled below the top.
private struct PulledDown: PreferenceKey {
    static var defaultValue: CGFloat { 0 }
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}
