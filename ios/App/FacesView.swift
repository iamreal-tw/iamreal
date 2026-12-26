import SafariServices
import SwiftUI
import UIKit

/// The parts of 選一張卡面 and the page of faces (FacePicker): the card
/// as the server drew it, the faces to pick. What a part does is `perform`'s.
enum FacesView {
    /// A thumbnail's shape: the card's, 85.6 : 54 (design/DESIGN.md, 島民證明卡).
    static let cardAspect: CGFloat = 85.6 / 54

    /// How wide the card is on the page of faces, where the list under it has its least height all the same.
    static let pageCard: CGFloat = 300

    /// The least height of the list: a line of faces and half of the next.
    static func listHeight(width: CGFloat) -> CGFloat {
        let tile = (width - 2 * Theme.gutter.value - 12) / 2 / cardAspect
        return 8 + tile + 6 + Theme.scaled(Theme.sizeSmall) * 1.25 + 12 + tile / 2
    }

    /// The card: the server's image; until it came, the face's thumbnail in
    /// its place, or without one a card drawn with the mark, the service's
    /// name and the account, a spinner over it while the face picked is
    /// being drawn.
    struct Card: View {
        let faces: FacePicker

        var body: some View {
            Group {
                if let image = faces.image, let picture = CardPicture.of(image) {
                    LandingCardImage(picture: picture, frame: CardLanding.Frame())
                } else if let interim = faces.interim, let picture = UIImage(data: interim.thumbnail) {
                    Color.clear.aspectRatio(FacesView.cardAspect, contentMode: .fit)
                        .overlay { GeometryReader { box in
                            Image(uiImage: picture).resizable().frame(width: box.size.width, height: box.size.height)
                                .clipShape(RoundedRectangle(cornerRadius: IntroPictureView.corner * box.size.width))
                        } }
                } else {
                    drawn
                }
            }
            .frame(maxWidth: .infinity)
            .overlay {
                if faces.loading, faces.interim == nil {
                    ProgressView().progressViewStyle(.circular).tint(Theme.ink.color)
                        .padding(12)
                        .background(Theme.bg.color.opacity(0.85))
                        .clipShape(Circle())
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(faces.told ?? faces.account)
        }

        private var drawn: some View {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    Mark().frame(width: 26, height: 26)
                    Text(faces.name).font(Theme.display(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                }
                Spacer(minLength: 0)
                // The account in the system's typeface: the headings' is a subset of the copy's words.
                Text(faces.account).font(Theme.body(Theme.sizeHeading, Theme.weightAccount)).foregroundColor(Theme.ink.color)
                    .lineLimit(1).minimumScaleFactor(0.5)
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .aspectRatio(FacesView.cardAspect, contentMode: .fit)
            .background(Theme.soft.color)
            .clipShape(RoundedRectangle(cornerRadius: Theme.radiusPanel.value))
        }
    }

    /// The face's name, credit and any notice under the middle of the card.
    struct Caption: View {
        let faces: FacePicker

        var body: some View {
            VStack(spacing: 4) {
                if let caption = faces.caption {
                    Text(Self.linked(caption, faces.credit, faces.creditURL)).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                        .tint(Theme.ink.color)
                        .environment(\.openURL, OpenURLAction { url in
                            openCredit(url) { UIApplication.shared.presentOverApp(SFSafariViewController(url: $0)) }
                        })
                }
                if let notice = faces.designerNotice {
                    Text(notice).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                }
            }
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
            .padding(.top, 10)
        }

        func openCredit(_ url: URL, present: (URL) -> Void) -> OpenURLAction.Result {
            guard faces.creditOpensInApp, url == faces.creditURL else { return .systemAction }
            present(url)
            return .handled
        }

        /// The caption, with a link on the credit when it has a destination.
        static func linked(_ caption: String, _ credit: String?, _ url: URL?) -> AttributedString {
            var text = AttributedString(caption)
            if let credit, let url, let range = text.range(of: credit, options: .backwards) {
                text[range].link = url
                text[range].underlineStyle = .single
            }
            return text
        }
    }

    /// One face: its thumbnail, framed in --you when it is the one shown, its name under it.
    struct Tile: View {
        let tile: FaceTile
        var perform: (Action) -> Void

        var body: some View {
            SwiftUI.Button { perform(tile.action) } label: {
                VStack(alignment: .leading, spacing: 6) {
                    // As wide as its column and of the card's shape, whatever the picture's: an overlay does not stretch what it
                    // is over, and what is outside is cut off.
                    Theme.soft.color
                    .aspectRatio(FacesView.cardAspect, contentMode: .fit)
                    .overlay {
                        if let data = tile.thumbnail, let picture = UIImage(data: data) {
                            Image(uiImage: picture).resizable().scaledToFill()
                        }
                    }
                    .overlay(alignment: .topLeading) {
                        if let badge = tile.badge {
                            Text(badge).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.ink.color)
                                .padding(.horizontal, 6).padding(.vertical, 2)
                                .background(Theme.bg.color).clipShape(Capsule())
                                .padding(6)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .contentShape(Rectangle())
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Theme.line.color, lineWidth: 1))
                    // The frame of the one shown: 2 points, 2 off the picture, so that it is seen on dark and light ones
                    // alike. It is drawn in the room there is around every picture: nothing moves (#2046).
                    .overlay {
                        if tile.picked {
                            RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.you.color, lineWidth: 2).padding(-4)
                        }
                    }
                    Text(tile.name).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.text.color)
                        .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                    if let limit = tile.limit {
                        Text(limit).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([tile.name, tile.limit, tile.badge].compactMap { $0 }.joined(separator: ", "))
            .accessibilityAddTraits(tile.picked ? [.isButton, .isSelected] : .isButton)
        }
    }

    /// The page's categories in one line scrolled sideways, as the topics of the site's /faces: words without a frame, the one
    /// chosen in --you over a line (#2046). The line under them all is the page's, right below.
    struct Tabs: View {
        let faces: FacePicker
        /// The width of the screen, which the line goes across.
        let width: CGFloat
        var perform: (Action) -> Void

        var body: some View {
            ScrollViewReader { scroller in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: Self.gap(faces.categories.map { Self.wordWidth($0.label) }, across: width)) {
                    ForEach(Array(faces.categories.enumerated()), id: \.offset) { index, category in
                        let chosen = index == faces.category
                        SwiftUI.Button { perform(category.action) } label: {
                            Text(category.label)
                                .font(Theme.body(Theme.sizeBody, chosen ? Theme.weightHeading : Theme.weightBody))
                                .foregroundColor(chosen ? Theme.you.color : Theme.ink.color)
                                .padding(.horizontal, Self.beside)
                                .frame(minWidth: Theme.minTarget.value, minHeight: Theme.minTarget.value)
                                .overlay(alignment: .bottom) {
                                    if chosen { Theme.you.color.frame(height: 3) }
                                }
                                .contentShape(Rectangle())
                        }
                        .accessibilityAddTraits(chosen ? [.isButton, .isSelected] : .isButton)
                        .id(index)
                    }
                }
                // The words, not the room around them, start at the page's margin.
                .padding(.horizontal, Theme.gutter.value - Self.beside)
            }
            // Chosen by sliding the list, or by a link, it may be out of sight.
            .onChange(of: faces.category) { category in
                if let category { scroller.scrollTo(category, anchor: .center) }
            }
            .onAppear {
                if let category = faces.category { scroller.scrollTo(category, anchor: .center) }
            }
            }
            // To the edges of the screen, where the next category is cut.
            .padding(.horizontal, -Theme.gutter.value)
        }

        /// The room on each side of a category's word, over the line too.
        private static let beside: CGFloat = 6

        private static func wordWidth(_ word: String) -> CGFloat {
            (word as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: Theme.scaled(Theme.sizeBody))]).width
        }

        /// The room between the categories, whose words are `words` wide: the 20 of /faces, or as near to it as has the edge of
        /// the screen cut a word, which says that there are more.
        static func gap(_ words: [CGFloat], across width: CGFloat) -> CGFloat {
            let tabs = words.map { max($0 + 2 * beside, Theme.minTarget.value) }
            let ends = Theme.gutter.value - beside
            let usual: CGFloat = 20
            // They all fit.
            if 2 * ends + tabs.reduce(0, +) + usual * CGFloat(max(0, words.count - 1)) <= width { return usual }
            let gaps = (0...12).flatMap { [usual + CGFloat($0), usual - CGFloat($0)] }
            return gaps.first { gap in
                var left = ends
                return zip(words, tabs).contains { word, tab in
                    let shown = (width - left - (tab - word) / 2) / word
                    left += tab + gap
                    return (0.25...0.75).contains(shown)
                }
            } ?? usual
        }
    }

    /// The categories side by side, a page each, as the system slides pages: to the next one, not round from the last to the first.
    struct Pages: View {
        let faces: FacePicker
        var perform: (Action) -> Void

        var body: some View {
            if faces.pages.isEmpty {
                page(faces.tiles)
            } else {
                TabView(selection: Binding(
                    get: { faces.category ?? 0 },
                    set: { if $0 != faces.category, faces.categories.indices.contains($0) { perform(faces.categories[$0].action) } }
                )) {
                    ForEach(Array(faces.pages.enumerated()), id: \.offset) { index, tiles in page(tiles).tag(index) }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
            }
        }

        private func page(_ tiles: [FaceTile]) -> some View {
            ScrollView {
                Grid(faces: faces, tiles: tiles, perform: perform)
                    .padding(.horizontal, Theme.gutter.value)
                    .padding(.vertical, 8)
            }
        }
    }

    /// The faces of a category, two to a line.
    struct Grid: View {
        let faces: FacePicker
        let tiles: [FaceTile]
        var perform: (Action) -> Void

        var body: some View {
            VStack(alignment: .leading, spacing: 16) {
                if let said = faces.unavailable ?? faces.currentStopped {
                    Text(said).font(Theme.body(Theme.sizeBody)).fixedSize(horizontal: false, vertical: true)
                }
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12, alignment: .top), GridItem(.flexible(), spacing: 12, alignment: .top)], spacing: 12) {
                    ForEach(tiles, id: \.code) { tile in Tile(tile: tile, perform: perform) }
                }
            }
        }
    }
}
