import SwiftUI

/// The border encloses more than the native editor. A tap in the padding or
/// on the prefix focuses it too, without replacing its own editing gestures.
struct FramedField<Editor: View>: View {
    enum Kind {
        case pin, account(String), message, email
    }

    let kind: Kind
    let editor: Editor
    @FocusState private var focused: Bool
    @Environment(\.isEnabled) private var enabled

    init(_ kind: Kind, @ViewBuilder editor: () -> Editor) {
        self.kind = kind
        self.editor = editor()
    }

    var body: some View {
        content
            .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).strokeBorder(Theme.mute.color, lineWidth: 1))
            .contentShape(Rectangle())
            .simultaneousGesture(TapGesture().onEnded {
                if enabled && !focused { focused = true }
            })
    }

    @ViewBuilder private var content: some View {
        let field = editor.focused($focused)
        switch kind {
        case .message:
            field.frame(minHeight: 200).keyboardStaysWhileScrollingIt().padding(8)
        case .account(let prefix):
            HStack(spacing: 6) {
                Text(prefix).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.mute.color)
                field
            }
            .padding(.horizontal, 14)
            .frame(height: Theme.buttonHeight.value)
        case .pin:
            field.padding(.horizontal, 16).frame(height: Theme.buttonHeight.value)
        case .email:
            field.padding(.horizontal, 14).frame(height: Theme.buttonHeight.value)
        }
    }
}
