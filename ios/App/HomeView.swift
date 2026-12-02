import SwiftUI
import UIKit

/// The pieces of the home screen (Screen.home) that the card proof's screens
/// have none of: the picture of the introduction, the kept card, the rows.
/// ScreenView lays them out with the rest of the screen. No sentence and no
/// decision of their own.

/// The picture of the introduction (design/copy/app.md,
/// 還沒有島民證明時): a sketch of a profile on Threads, the link under its
/// bio framed in ink, and two thin ink lines from the ends of the frame down
/// to the top corners of an island proof card under it, as wide. The card is the
/// example of the card page's link preview (design/screens/proof-og-image.png,
/// drawn by the server's own code), which the app carries. It fits whatever
/// height it is given: on a small phone it shrinks, so the button stays on
/// the first screen (#736, 定了的, 2). For VoiceOver it is one sentence.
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

    /// Of the picture's width: the profile's height, the space the lines cross, the card's height.
    private static let profile: CGFloat = 0.5
    private static let gap: CGFloat = 0.14
    private static let cardShare: CGFloat = cardHeight / cardWidth
    static let aspect: CGFloat = 1 / (profile + gap + cardShare)

    var body: some View {
        GeometryReader { geometry in
            let w = geometry.size.width
            ZStack(alignment: .topLeading) {
                profile(width: w)
                lines(width: w)
                cardView(width: w).offset(y: (Self.profile + Self.gap) * w)
            }
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(picture.description)
    }

    /// The link's frame in the profile, in fractions of the picture's width.
    private static let frameTop: CGFloat = 0.34
    private static let frameHeight: CGFloat = 0.075
    private static let frameInset: CGFloat = 0.05

    private func profile(width w: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(picture.profile).font(.system(size: max(9, w * 0.032))).foregroundColor(Theme.mute.color)
                .lineLimit(1)
                .frame(height: w * 0.06, alignment: .topLeading)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: w * 0.03).stroke(Theme.line.color, lineWidth: 1)
                // A grey bar for the name, the account, the avatar on the right; two grey bars for the bio.
                RoundedRectangle(cornerRadius: 2).fill(Theme.line.color)
                    .frame(width: w * 0.3, height: w * 0.025).offset(x: Self.frameInset * w, y: w * 0.06)
                Text(picture.account).font(.system(size: max(9, w * 0.034), weight: .semibold)).foregroundColor(Theme.ink.color)
                    .lineLimit(1)
                    .offset(x: Self.frameInset * w, y: w * 0.11)
                Circle().fill(Theme.line.color).frame(width: w * 0.12, height: w * 0.12).offset(x: w * 0.83, y: w * 0.05)
                RoundedRectangle(cornerRadius: 2).fill(Theme.soft.color)
                    .frame(width: w * 0.7, height: w * 0.022).offset(x: Self.frameInset * w, y: w * 0.2)
                RoundedRectangle(cornerRadius: 2).fill(Theme.soft.color)
                    .frame(width: w * 0.5, height: w * 0.022).offset(x: Self.frameInset * w, y: w * 0.24)
                // The link, framed in ink.
                HStack(spacing: w * 0.015) {
                    Image(systemName: "link").font(.system(size: max(8, w * 0.028)))
                    Text(picture.link).font(.system(size: max(8, w * 0.03))).lineLimit(1).minimumScaleFactor(0.5)
                }
                .foregroundColor(Theme.ink.color)
                .padding(.horizontal, w * 0.02)
                .frame(width: w * (1 - 2 * Self.frameInset), height: Self.frameHeight * w, alignment: .leading)
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(Theme.ink.color, lineWidth: 1.5))
                .offset(x: Self.frameInset * w, y: (Self.frameTop - 0.06) * w)
            }
            .frame(width: w, height: (Self.profile - 0.06) * w, alignment: .topLeading)
        }
    }

    /// From the ends of the link's frame down to the card's top corners; between them the profile shows.
    private func lines(width w: CGFloat) -> some View {
        Path { path in
            let bottom = (Self.frameTop + Self.frameHeight) * w
            let top = (Self.profile + Self.gap) * w
            path.move(to: CGPoint(x: Self.frameInset * w, y: bottom))
            path.addLine(to: CGPoint(x: 0, y: top))
            path.move(to: CGPoint(x: (1 - Self.frameInset) * w, y: bottom))
            path.addLine(to: CGPoint(x: w, y: top))
        }
        .stroke(Theme.ink.color, lineWidth: 1)
    }

    /// The example card, cut out of its image at the card's edges.
    private func cardView(width w: CGFloat) -> some View {
        let scale = w / Self.cardWidth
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
        .clipped()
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
    var perform: (Action) -> Void
    var refresh: (() async -> Void)?

    var body: some View {
        SwiftUI.Button { perform(card.action) } label: {
            Group {
                if let image, let picture = UIImage(data: image) {
                    Image(uiImage: picture).resizable().scaledToFit()
                } else {
                    drawn
                }
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(card.spoken ?? card.label)
        .accessibilityAction(named: refreshName) {
            guard let refresh else { return }
            Task { await refresh() }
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
            Text(card.label).font(Theme.body(Theme.sizeHeading, Theme.weightAccount)).foregroundColor(Theme.ink.color)
                .lineLimit(1).minimumScaleFactor(0.5)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .aspectRatio(IntroPictureView.image.width / IntroPictureView.image.height, contentMode: .fit)
        .background(Theme.soft.color)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
    }
}

/// The rows under the home screen's buttons: each a line across, its words
/// on the left, what it is set to and a chevron on the right.
/// Under them the question of the reminder, until it is answered, or the
/// sentence of a certificate that ends before the reminder's day.
struct HomeRowsView: View {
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
                        HStack(spacing: 12) {
                            Text(row.button.label).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                                .fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 8)
                            if let value = row.value { Text(value).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.mute.color) }
                            Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.mute.color)
                        }
                        .contentShape(Rectangle())
                    }
                    .disabled(!row.button.enabled)
                }
            }
            if let ask {
                VStack(alignment: .leading, spacing: 12) {
                    Text(ask.question).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                        .fixedSize(horizontal: false, vertical: true)
                    if let expires = ask.expires { small(expires) }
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

    private func small(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeSmall))
            .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeSmall))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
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
