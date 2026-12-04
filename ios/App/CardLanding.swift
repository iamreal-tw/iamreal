import SwiftUI
import UIKit

/// The server's image of a card, and where the card is on it. The last few are kept decoded, the kept card's from before the home
/// screen is drawn with it: what is put down there is whole from its first frame.
@MainActor
struct CardPicture {
    let image: UIImage
    let place: InterimCard.Place

    private static var decoded: [(of: Data, picture: CardPicture)] = []

    static func decode(_ image: Data) async {
        guard !isDecoded(image), let picture = await UIImage(data: image)?.byPreparingForDisplay() else { return }
        keep(image, picture)
    }

    static func isDecoded(_ image: Data) -> Bool { decoded.contains { $0.of == image } }

    /// Decoded as it is drawn, when it was not before.
    static func of(_ image: Data) -> CardPicture? {
        decoded.first { $0.of == image }?.picture ?? UIImage(data: image).map { keep(image, $0) }
    }

    /// The island proof was forgotten: no picture of it is left in memory (design/copy/privacy/).
    static func forget() { decoded = [] }

    @discardableResult
    private static func keep(_ image: Data, _ picture: UIImage) -> CardPicture {
        let made = CardPicture(image: picture, place: InterimCard.Place.of(picture))
        decoded = Array(([(image, made)] + decoded.filter { $0.of != image }).prefix(3))
        return made
    }
}

extension InterimCard.Place {
    /// Where the card is on the server's image, by the image itself: the one the phone keeps may be from before the 90 days were
    /// over, or the card may have had another card proof since. `stale` has the colour of its line under the card
    /// (design/tokens.json, --stale), and on both sides of it only white and its shadow, where `recent` has the card.
    static func of(_ picture: UIImage) -> InterimCard.Place {
        let width = Int(image.width), height = Int(image.height)
        guard let drawn = picture.cgImage, drawn.width == width, drawn.height == height else { return recent }
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        let there = pixels.withUnsafeMutableBytes { bytes in
            // The image's own colours, not converted.
            guard let space = drawn.colorSpace?.model == .rgb ? drawn.colorSpace : CGColorSpace(name: CGColorSpace.sRGB),
                  let context = CGContext(
                      data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            context.draw(drawn, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard there else { return recent }
        func at(_ x: Int, _ y: Int) -> (UInt8, UInt8, UInt8) {
            let i = (y * width + x) * 4
            return (pixels[i], pixels[i + 1], pixels[i + 2])
        }
        let small = stale.card, large = recent.card
        let line = (Int(small.maxY)..<Int(large.maxY)).contains { y in (Int(small.minX)..<Int(small.maxX)).contains { at($0, y) == (0x8A, 0x5A, 0x00) } }
        guard line else { return recent }
        let sides = Array(stride(from: Int(large.minX) + 8, to: Int(small.minX), by: 8)) + Array(stride(from: Int(small.maxX) + 8, to: Int(large.maxX), by: 8))
        let bare = sides.allSatisfy { x in
            stride(from: Int(large.minY) + 40, to: Int(small.maxY), by: 20).allSatisfy { y in
                let (red, green, blue) = at(x, y)
                return red == green && green == blue
            }
        }
        return bare ? stale : recent
    }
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
    let picture: CardPicture
    let frame: CardLanding.Frame

    var body: some View {
        Color.clear
            .aspectRatio(IntroPictureView.cardWidth / IntroPictureView.cardHeight, contentMode: .fit)
            .overlay {
                GeometryReader { geometry in cut(width: geometry.size.width) }
            }
    }

    private func cut(width: CGFloat) -> some View {
        let place = picture.place.card
        let scale = width / place.width
        let size = CGSize(width: width, height: width * IntroPictureView.cardHeight / IntroPictureView.cardWidth)
        let shape = RoundedRectangle(cornerRadius: IntroPictureView.corner * width)
        return Image(uiImage: picture.image).resizable().interpolation(.high)
            .frame(width: IntroPictureView.image.width * scale, height: IntroPictureView.image.height * scale)
            .offset(x: -place.minX * scale, y: -place.minY * scale)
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
