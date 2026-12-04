import SwiftUI
import UIKit

/// The kept card's picture, decoded before the home screen is drawn with it: what is put down there is whole from its first
/// frame. The last one only.
@MainActor
enum CardPicture {
    private static var last: (of: Data, picture: UIImage)?

    static func decode(_ image: Data) async {
        guard last?.of != image, let picture = await UIImage(data: image)?.byPreparingForDisplay() else { return }
        last = (image, picture)
    }

    static func isDecoded(_ image: Data) -> Bool { last?.of == image }

    /// Decoded as it is drawn, when it was not before.
    static func of(_ image: Data) -> UIImage? { last.flatMap { $0.of == image ? $0.picture : nil } ?? UIImage(data: image) }
}

/// The card put down on the table, once, as the home screen comes up after
/// a card proof or another face (design/DESIGN.md, 動態; #1003): from above
/// its place, larger than the screen and turned, down to it, and the whole
/// screen shakes as it touches. The words come up after it.
enum CardLanding {
    /// When the card touches the table, and the phone vibrates; when it is at rest; and when the last words are in their place.
    static let touches = 500.0
    static let rests = 860.0
    static let ends = 1120.0
    private static let seen = 120.0

    /// The card at one moment.
    struct Frame: Equatable {
        /// How far above its place, of its height.
        var above = 0.0
        var scale = 1.0
        /// In degrees, clockwise.
        var turn = 0.0
        var opacity = 1.0
        /// How high it still is above the table, 1 to 0: its shadow.
        var height = 0.0
        /// How far it has settled since it touched the table, 0 to 1.
        var settled = 1.0
        /// How far down the whole screen is, shaken, in points.
        var shake = 0.0
    }

    private static func between(_ a: Double, _ b: Double, _ p: Double) -> Double { a + (b - a) * p }

    static func at(_ ms: Double) -> Frame {
        let height = 1 - pow(min(1, max(0, ms / touches)), 2)
        if ms >= rests { return Frame() }
        if ms >= touches {
            let q = (ms - touches) / (rests - touches)
            let p = 1 - pow(1 - q, 2)
            return Frame(scale: between(0.965, 1, p), settled: p, shake: 5 * exp(-5 * q) * cos(5 * .pi * q))
        }
        // Where it is once it is wholly seen.
        let (above, scale, turn) = (0.1936, 1.396, -8.8)
        if ms >= seen {
            let p = pow((ms - seen) / (touches - seen), 2)
            return Frame(above: between(above, 0, p), scale: between(scale, 0.965, p), turn: between(turn, 0, p), height: height, settled: 0)
        }
        let p = 1 - pow(1 - max(0, ms) / seen, 2)
        return Frame(above: between(0.22, above, p), scale: between(1.45, scale, p), turn: between(-10, turn, p), opacity: p, height: height, settled: 0)
    }

    /// The words of the home screen, which come up once the card is on the table.
    enum Words {
        case title, rest

        /// How far they have come, 0 to 1, and how far under their place they begin, in points.
        func come(at ms: Double) -> Double {
            let q = min(1, max(0, (ms - touches - (self == .title ? 120 : 300)) / 320))
            return 1 - pow(1 - q, 3)
        }
        var under: CGFloat { self == .title ? 14 : 10 }
    }
}

/// When the card began to come down; nil: nothing moves.
enum Landing: Equatable {
    case rest
    /// The screen comes up: its first frame.
    case begins
    case since(Date)

    func ms(_ now: Date) -> Double {
        switch self {
        case .rest: return .infinity
        case .begins: return 0
        case .since(let began): return now.timeIntervalSince(began) * 1000
        }
    }

    var moves: Bool { if case .since = self { return true } else { return false } }
}

/// Words that come up after the card; in their place from the start for the layout, and for VoiceOver.
struct ComesUp: ViewModifier {
    let words: CardLanding.Words
    let landing: Landing

    func body(content: Content) -> some View {
        TimelineView(.animation(minimumInterval: nil, paused: !landing.moves)) { now in
            let p = UIAccessibility.isVoiceOverRunning ? 1 : words.come(at: landing.ms(now.date))
            content.opacity(p).offset(y: words.under * (1 - p))
        }
    }
}

/// The whole screen, as the card touches the table.
struct Shaken: ViewModifier {
    let landing: Landing

    func body(content: Content) -> some View {
        TimelineView(.animation(minimumInterval: nil, paused: !landing.moves)) { now in
            content.offset(y: CardLanding.at(landing.ms(now.date)).shake)
        }
    }
}

/// Where the card of the home screen is: it comes down over the whole screen, the header too.
struct CardPlace: PreferenceKey {
    static var defaultValue: Anchor<CGRect>?
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) { value = value ?? nextValue() }
}

/// The card of the server's image, cut out at its edges: as wide as it is
/// given, without the white the image has around it. With shadows of its
/// own, for the image's are cut off: from that of a card held above the
/// table to that of one lying on it.
struct LandingCardImage: View {
    let picture: UIImage
    let frame: CardLanding.Frame

    var body: some View {
        Color.clear
            .aspectRatio(IntroPictureView.cardWidth / IntroPictureView.cardHeight, contentMode: .fit)
            .overlay {
                GeometryReader { geometry in cut(width: geometry.size.width) }
            }
    }

    private func cut(width: CGFloat) -> some View {
        let scale = width / IntroPictureView.cardWidth
        let size = CGSize(width: width, height: IntroPictureView.cardHeight * scale)
        let shape = RoundedRectangle(cornerRadius: IntroPictureView.corner * width)
        return Image(uiImage: picture).resizable().interpolation(.high)
            .frame(width: IntroPictureView.image.width * scale, height: IntroPictureView.image.height * scale)
            .offset(x: -IntroPictureView.cardOrigin.x * scale, y: -IntroPictureView.cardOrigin.y * scale)
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            .clipShape(shape)
            .background(
                shape.fill(Theme.bg.color)
                    .shadow(color: .black.opacity(0.38 * (1 - frame.settled)), radius: 3 + 24 * frame.height, y: 3 + 40 * frame.height)
                    .shadow(color: .black.opacity(0.12 * frame.settled), radius: 1.5, y: 1)
                    .shadow(color: .black.opacity(0.18 * frame.settled), radius: 8, y: 6))
            .modifier(Coming(frame: frame, height: size.height))
    }

    /// Where `frame` has what it is on: above its place, larger, turned.
    struct Coming: ViewModifier {
        let frame: CardLanding.Frame
        let height: CGFloat

        func body(content: Content) -> some View {
            content
                .scaleEffect(frame.scale)
                .rotationEffect(.degrees(frame.turn))
                .offset(y: -frame.above * height)
                .opacity(frame.opacity)
        }
    }
}
