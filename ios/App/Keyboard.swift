import SwiftUI
import UIKit

/// The ways the system puts the keyboard away, for a screen with fields
/// (design/copy/app.md, "意見回饋"): a drag down the screen pulls it down,
/// as in Messages, and a tap anywhere but in a field puts it away. No bar of
/// the app's own above the keyboard.
extension View {
    func keyboardGoesAwayByDragOrTap() -> some View {
        modifier(KeyboardGoesAway())
    }
}

private struct KeyboardGoesAway: ViewModifier {
    func body(content: Content) -> some View {
        dragged(content).background(TapAway())
    }

    @ViewBuilder private func dragged(_ content: Content) -> some View {
        if #available(iOS 16, *) {
            content.scrollDismissesKeyboard(.interactively)
        } else {
            content
        }
    }
}

/// A tap anywhere in the window but in a field ends its editing. The tap
/// still goes on to what it was on: a button, the picker of screenshots, a
/// link work as they do without it.
private struct TapAway: UIViewRepresentable {
    func makeUIView(context: Context) -> TapAwayView { TapAwayView() }
    func updateUIView(_ view: TapAwayView, context: Context) {}
}

/// Watches the window it is in, only while it is in one.
final class TapAwayView: UIView, UIGestureRecognizerDelegate {
    private(set) lazy var tap: UITapGestureRecognizer = {
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        tap.delaysTouchesBegan = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        return tap
    }()

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) { nil }

    override func willMove(toWindow window: UIWindow?) {
        super.willMove(toWindow: window)
        self.window?.removeGestureRecognizer(tap)
        window?.addGestureRecognizer(tap)
    }

    @objc func tapped() {
        window?.endEditing(true)
    }

    /// Not a tap in a field: that one places the cursor, or brings the keyboard.
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        !Self.isInAField(touch.view)
    }

    /// With every other gesture, never in place of one.
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    static func isInAField(_ view: UIView?) -> Bool {
        var view = view
        while let next = view {
            if next is UITextView || next is UITextField { return true }
            view = next.superview
        }
        return false
    }
}
