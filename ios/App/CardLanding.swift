import SwiftUI
import UIKit

/// The card put down on the table, once, as the home screen comes up after
/// a card proof (design/DESIGN.md, 動態; #1003): from just above its place,
/// larger and turned, down to it. The numbers are the same as Android's
/// (android/app/src/main/kotlin/tw/iamreal/app/ui/CardLanding.kt).
enum CardLanding {
    /// When the card touches the table, and the phone vibrates; and when it is at rest.
    static let touches = 400.0
    static let rests = 640.0
    private static let seen = 128.0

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
    }

    private static func between(_ a: Double, _ b: Double, _ p: Double) -> Double { a + (b - a) * p }

    static func at(_ ms: Double) -> Frame {
        let height = 1 - pow(min(1, max(0, ms / touches)), 2)
        if ms >= rests { return Frame() }
        if ms >= touches {
            let p = 1 - pow(1 - (ms - touches) / (rests - touches), 2)
            return Frame(scale: between(0.985, 1, p), settled: p)
        }
        if ms >= seen {
            let p = pow((ms - seen) / (touches - seen), 2)
            return Frame(above: between(0.05, 0, p), scale: between(1.07, 0.985, p), turn: between(-4.4, 0, p), height: height, settled: 0)
        }
        let p = 1 - pow(1 - max(0, ms) / seen, 2)
        return Frame(above: between(0.06, 0.05, p), scale: between(1.08, 1.07, p), turn: between(-5, -4.4, p), opacity: p, height: height, settled: 0)
    }
}

/// `card` in its place, put down there once while `lands`. `onLands` is told
/// at once, so that it is not put down a second time. With the system's
/// Reduce Motion on, the card is in its place, and the phone vibrates all the same.
struct LandingCard<Card: View>: View {
    let lands: Bool
    var onLands: () -> Void
    @ViewBuilder var card: (CardLanding.Frame) -> Card
    /// When the card began to come down; nil: it is at rest, or has yet to begin.
    @State private var began: Date?
    /// It was put down: in its place from then on, whatever `lands` says.
    @State private var landed = false

    var body: some View {
        Group {
            if let began {
                TimelineView(.animation) { now in card(CardLanding.at(now.date.timeIntervalSince(began) * 1000)) }
            } else {
                card(lands && !landed && !UIAccessibility.isReduceMotionEnabled ? CardLanding.at(0) : CardLanding.Frame())
            }
        }
        .onAppear {
            guard lands, !landed else { return }
            landed = true
            let still = UIAccessibility.isReduceMotionEnabled
            if !still { began = Date() }
            onLands()
            Task { @MainActor in
                if !still { try? await Task.sleep(nanoseconds: UInt64(CardLanding.touches * 1_000_000)) }
                // The system's feedback for something that succeeded: nothing when the phone's haptics are off.
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                if !still { try? await Task.sleep(nanoseconds: UInt64((CardLanding.rests - CardLanding.touches) * 1_000_000)) }
                began = nil
            }
        }
    }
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
                    .shadow(color: .black.opacity(0.38 * (1 - frame.settled)), radius: 3 + 15 * frame.height, y: 3 + 25 * frame.height)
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
