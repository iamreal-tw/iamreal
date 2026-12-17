import SwiftUI
import UIKit

/// How the keyboard goes away on a screen with fields (design/copy/app.md,
/// "意見回饋"): a drag down the screen pulls it down, as in Messages (the
/// system's, from iOS 16), and a tap anywhere but in a field puts it away.
/// No bar of the app's own above the keyboard.
extension View {
    func keyboardGoesAwayByDragOrTap() -> some View {
        modifier(KeyboardGoesAway())
    }

    /// A field that scrolls its own text: a drag in it scrolls the text, and leaves the keyboard.
    @ViewBuilder func keyboardStaysWhileScrollingIt() -> some View {
        if #available(iOS 16, *) {
            scrollDismissesKeyboard(.never)
        } else {
            self
        }
    }
}

private struct KeyboardGoesAway: ViewModifier {
    func body(content: Content) -> some View {
        pulledDownByADrag(content).background(TapAway())
    }

    @ViewBuilder private func pulledDownByADrag(_ content: Content) -> some View {
        if #available(iOS 16, *) {
            content.scrollDismissesKeyboard(.interactively)
        } else {
            content
        }
    }
}

/// A tap on the screen but not in or by a field ends the editing. The tap
/// still goes on to what it was on: a button, the picker of screenshots, a
/// link work as they do without it.
private struct TapAway: UIViewRepresentable {
    func makeUIView(context: Context) -> TapAwayView { TapAwayView() }
    func updateUIView(_ view: TapAwayView, context: Context) {}
}

/// Watches the window it is in, only while it is in one.
final class TapAwayView: UIView, UIGestureRecognizerDelegate {
    /// Around a field, a tap is still one on it: its box drawn around it is larger than the field.
    static let margin: CGFloat = 16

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

    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard let window, let screen = window.rootViewController?.view, let view = touch.view else { return false }
        return Self.putsTheKeyboardAway(at: touch.location(in: window), on: view, screen: screen)
    }

    /// With every other gesture, never in place of one.
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    /// Only a tap on the screen itself: not on what the system draws over
    /// it (the menu of 貼上, a sheet), and not in a field or by one.
    static func putsTheKeyboardAway(at point: CGPoint, on view: UIView, screen: UIView) -> Bool {
        guard view.isDescendant(of: screen), let window = screen.window else { return false }
        return !fields(in: screen).contains { field in
            let box = field.convert(field.bounds, to: window)
            // At small text sizes the top and bottom of the frame can be
            // more than the usual margin away from the native editor.
            let vertical = max(margin, (Theme.buttonHeight.value - box.height) / 2)
            return box.insetBy(dx: -margin, dy: -vertical).contains(point)
        }
    }

    private static func fields(in view: UIView) -> [UIView] {
        if view is UITextView || view is UITextField { return [view] }
        return view.subviews.flatMap(fields)
    }
}
