import SwiftUI
import UIKit

/// The parts of "你的島民證明" and the page of faces (FacePicker): the card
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
                if let image = faces.image, let picture = UIImage(data: image) {
                    if faces.whole {
                        Image(uiImage: picture).resizable().scaledToFit()
                    } else {
                        LandingCardImage(picture: picture, frame: CardLanding.Frame())
                    }
                } else if let interim = faces.interim, !faces.whole, let picture = UIImage(data: interim.thumbnail) {
                    Color.clear.aspectRatio(FacesView.cardAspect, contentMode: .fit)
                        .overlay { GeometryReader { box in
                            Image(uiImage: picture).resizable().frame(width: box.size.width, height: box.size.height)
                                .clipShape(RoundedRectangle(cornerRadius: IntroPictureView.corner * box.size.width))
                        } }
                } else if let interim = faces.interim, let picture = UIImage(data: interim.thumbnail) {
                    Interim(picture: picture, place: interim.place)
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

    /// A thumbnail where the card is on the server's image, on white as it is there.
    private struct Interim: View {
        let picture: UIImage
        let place: InterimCard.Place

        var body: some View {
            let image = InterimCard.Place.image
            Color.white
                .aspectRatio(image.width / image.height, contentMode: .fit)
                .overlay(GeometryReader { box in
                    let scale = box.size.width / image.width
                    Image(uiImage: picture).resizable()
                        .frame(width: place.card.width * scale, height: place.card.height * scale)
                        .clipShape(RoundedRectangle(cornerRadius: place.radius * scale))
                        .offset(x: place.card.minX * scale, y: place.card.minY * scale)
                })
        }
    }

    /// The face's name and credit under the card, and that the face was not changed.
    struct Caption: View {
        let faces: FacePicker
        /// Under the middle of the card, close to it: the page of faces.
        var centred = false

        var body: some View {
            VStack(alignment: centred ? .center : .leading, spacing: 8) {
                if let caption = faces.caption {
                    Text(Self.linked(caption, faces.credit, faces.creditURL)).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                        .tint(Theme.ink.color)
                        .multilineTextAlignment(centred ? .center : .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let notChanged = faces.notChanged {
                    StopBox(lines: [notChanged])
                }
            }
            .frame(maxWidth: .infinity, alignment: centred ? .center : .leading)
            .padding(.top, centred ? 10 : 8)
        }

        /// The caption, its credit a link when the credit leads somewhere: opened by the system, in the browser.
        static func linked(_ caption: String, _ credit: String?, _ url: URL?) -> AttributedString {
            var text = AttributedString(caption)
            if let credit, let url, let range = text.range(of: credit, options: .backwards) {
                text[range].link = url
                text[range].underlineStyle = .single
            }
            return text
        }
    }

    /// One face: its thumbnail, framed in ink when it is the one shown, its name under it.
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
                            Text(badge).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.bg.color)
                                .padding(.horizontal, 6).padding(.vertical, 2)
                                .background(Theme.ink.color).clipShape(Capsule())
                                .padding(6)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .contentShape(Rectangle())
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(tile.picked ? Theme.ink.color : Theme.line.color, lineWidth: tile.picked ? 3 : 1))
                    Text(tile.name).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.text.color)
                        .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                }
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([tile.name, tile.badge].compactMap { $0 }.joined(separator: ", "))
            .accessibilityAddTraits(tile.picked ? [.isButton, .isSelected] : .isButton)
        }
    }

    /// 你的島民證明's row: "選一張卡面" and 看全部 above it, the faces across, scrolled sideways. CardProofView draws 換一張卡面 in its place.
    struct Row: View {
        let faces: FacePicker
        var perform: (Action) -> Void

        var body: some View {
            VStack(alignment: .leading, spacing: 12) {
                if let pick = faces.pick {
                    HStack(alignment: .firstTextBaseline) {
                        Text(pick).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
                        Spacer()
                        if let all = faces.all {
                            SwiftUI.Button { perform(all.action) } label: {
                                Text(all.label).font(Theme.body(Theme.sizeBody)).underline().foregroundColor(Theme.ink.color)
                                    .frame(minHeight: Theme.minTarget.value)
                            }
                        }
                    }
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(alignment: .top, spacing: 12) {
                            ForEach(faces.tiles, id: \.code) { tile in Tile(tile: tile, perform: perform).frame(width: 120) }
                        }
                        .padding(2)
                    }
                    // Room for the frame of the first, which the scroll view would cut.
                    .padding(.horizontal, -2)
                }
                if let unavailable = faces.unavailable {
                    Text(unavailable).font(Theme.body(Theme.sizeBody)).fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, 28)
        }
    }

    /// The page's categories, as tabs scrolled sideways, the one chosen in ink.
    struct Tabs: View {
        let faces: FacePicker
        var perform: (Action) -> Void

        var body: some View {
            ScrollViewReader { scroller in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(faces.categories.enumerated()), id: \.offset) { index, category in
                        let chosen = index == faces.category
                        SwiftUI.Button { perform(category.action) } label: {
                            Text(category.label)
                                .font(Theme.body(Theme.sizeSmall, chosen ? Theme.weightHeading : Theme.weightBody))
                                .foregroundColor(chosen ? Theme.bg.color : Theme.ink.color)
                                .padding(.horizontal, 14)
                                .frame(minHeight: Self.height)
                                .background(chosen ? Theme.ink.color : Theme.bg.color)
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(Theme.ink.color, lineWidth: 1))
                                // As tall to press as any button, drawn lower: the line takes less of the page.
                                .frame(minHeight: Theme.minTarget.value)
                                .contentShape(Rectangle())
                        }
                        .accessibilityAddTraits(chosen ? [.isButton, .isSelected] : .isButton)
                        .id(index)
                    }
                }
                .padding(.horizontal, 2)
            }
            // Chosen by sliding the list, it may be out of sight.
            .onChange(of: faces.category) { category in
                if let category { scroller.scrollTo(category, anchor: .center) }
            }
            }
            // Room for the line around the first, which the scroll view would cut.
            .padding(.horizontal, -2)
        }

        /// How tall a tab is drawn.
        static let height: CGFloat = 34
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
                if let unavailable = faces.unavailable {
                    Text(unavailable).font(Theme.body(Theme.sizeBody)).fixedSize(horizontal: false, vertical: true)
                }
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12, alignment: .top), GridItem(.flexible(), spacing: 12, alignment: .top)], spacing: 12) {
                    ForEach(tiles, id: \.code) { tile in Tile(tile: tile, perform: perform) }
                }
            }
        }
    }
}
