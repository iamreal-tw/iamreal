import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// The feedback (design/copy/app.md, "意見回饋"): the same form as the web
/// page's (design/copy/feedback.md), top to bottom in its order. What it
/// holds and sends is FeedbackForm's; this draws it.
struct FeedbackView: View {
    @ObservedObject var pages: ReminderPages
    @ObservedObject var form: FeedbackForm
    @State private var picking = false
    /// On 選擇截圖 once a 移除 has taken its cell away (feedback.md, "選好的截圖").
    @AccessibilityFocusState private var onPick: Bool
    /// The whole screen, not scrolled: for pictures of it.
    var unscrolled = false

    var body: some View {
        let appCopy = form.appCopy
        VStack(spacing: 0) {
            AppHeader(name: pages.serviceName, back: (appCopy("settings.back"), { pages.back() }))
            if unscrolled {
                content
                Spacer(minLength: 0)
            } else {
                ScrollView { content }
            }
        }
        .background(Theme.bg.color.ignoresSafeArea())
        .foregroundColor(Theme.text.color)
        .environment(\.colorScheme, .light)
        .transaction { $0.animation = nil }
        .keyboardGoesAwayByDragOrTap()
        .sheet(isPresented: $picking) {
            PhotoPicker(limit: form.pickable) { chosen in
                picking = false
                Task { await form.take(chosen) }
            }
            .ignoresSafeArea()
        }
    }

    private var content: some View {
        let appCopy = form.appCopy
        return VStack(alignment: .leading, spacing: 0) {
            Text(appCopy("feedback.title")).font(Theme.display(Theme.sizeTitle)).foregroundColor(Theme.ink.color)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 28)
            if form.received {
                paragraph(appCopy("feedback.received")).padding(.top, 20)
            } else {
                fields
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter.value)
        .padding(.bottom, 48)
    }

    @ViewBuilder private var fields: some View {
        let appCopy = form.appCopy
        paragraph(appCopy("feedback.intro")).padding(.top, 20)

        label(appCopy("feedback.message")).padding(.top, 28)
        TextEditor(text: $form.text)
            .font(Theme.body(Theme.sizeBody))
            .foregroundColor(Theme.ink.color)
            .frame(minHeight: 200)
            .keyboardStaysWhileScrollingIt()
            .padding(8)
            .fieldFrame()
            .accessibilityLabel(appCopy("feedback.message"))
        Text(appCopy("feedback.count", ["count": String(form.count)]))
            .font(Theme.body(Theme.sizeSmall)).foregroundColor(form.tooLong ? Theme.you.color : Theme.mute.color)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.top, 6)
        small(appCopy("feedback.message_note"))
        if form.fromRequestID { small(appCopy("feedback.request_note")) }

        label(appCopy("feedback.email")).padding(.top, 28)
        // No content type: the system is not to offer to save what is typed (Tests/BuildTests.swift).
        TextField("", text: $form.email)
            .font(Theme.body(Theme.sizeBody))
            .foregroundColor(Theme.ink.color)
            .keyboardType(.emailAddress)
            .textInputAutocapitalization(.never)
            .disableAutocorrection(true)
            // The last field: its return key is the system's 完成, and puts the keyboard away. The text above keeps its return for a new line.
            .submitLabel(.done)
            .padding(.horizontal, 14)
            .frame(height: Theme.buttonHeight.value)
            .fieldFrame()
            .accessibilityLabel(appCopy("feedback.email"))
        small(appCopy("feedback.email_note"))

        label(appCopy("feedback.screenshots")).padding(.top, 28)
        Parts.button(appCopy("feedback.pick"), main: false) { picking = true }
            .disabled(!form.canPick)
            .opacity(form.canPick ? 1 : 0.4)
            .accessibilityFocused($onPick)
        small(appCopy("feedback.screenshots_note"))
        if !form.shots.isEmpty { shots.padding(.top, 12) }

        // Above 送出: the 90 days, and the line that opens to the letters and the AI company.
        small(appCopy("feedback.kept")).padding(.top, 20)
        DisclosureGroup(isExpanded: $form.keptOpen) {
            VStack(alignment: .leading, spacing: 0) {
                small(appCopy("feedback.kept_ai"))
                Parts.linkedSentence(form.keptYours.before, appCopy("feedback.privacy"), form.keptYours.after, small: true) { form.openPrivacy() }
            }
        } label: {
            Text(appCopy("feedback.kept_more")).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.ink.color)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: Theme.minTarget.value, alignment: .leading)
        }
        .accentColor(Theme.ink.color)

        if let sentence = form.sentence {
            Text(sentence).font(Theme.body(Theme.sizeKicker)).foregroundColor(Theme.ink.color)
                .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeKicker))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.soft.color)
                .clipShape(RoundedRectangle(cornerRadius: Theme.radius.value))
                .padding(.top, 24)
                .accessibilityAddTraits(.updatesFrequently)
        }
        Parts.button(form.sending ? appCopy("feedback.sending") : appCopy("feedback.send"), main: true) {
            Task { await form.send() }
        }
        .disabled(!form.canSend)
        .opacity(form.canSend || form.sending ? 1 : 0.4)
        .padding(.top, form.sentence == nil ? 28 : 12)
    }

    // The screenshots chosen (feedback.md, "選好的截圖") ---------------------------------------------

    static let gap: CGFloat = 12
    /// 移除's size: feedback.md's 15 pt, not a value of design/tokens.json.
    private static let removeSize = Length("remove-screenshot", 15)

    /// A cell's side, of a form `width` wide: three cells and their two gaps fill it.
    static func cellSide(width: CGFloat) -> CGFloat { (width - 2 * gap) / 3 }

    /// A thumbnail's long side: the inside of a cell's frame of one line.
    static func thumbnailSide(width: CGFloat) -> CGFloat { cellSide(width: width) - 2 }

    /// A thumbnail's long side in pixels, on a screen `screenWidth` points wide of `scale` pixels a point: the form is the screen less its gutters.
    static func thumbnailPixels(screenWidth: CGFloat, scale: CGFloat) -> Int {
        Int((thumbnailSide(width: screenWidth - 2 * Theme.gutter.value) * scale).rounded(.up))
    }

    /// A row of three cells of one size, left to right in the order chosen; the places not taken left empty.
    private var shots: some View {
        // Three columns of one width: the cells are as wide whatever is in them.
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Self.gap, alignment: .top), count: Feedback.screenshotsMost), alignment: .leading, spacing: 0) {
            ForEach(Array(form.shots.enumerated()), id: \.element.id) { index, shot in
                cell(shot, names: form.names(of: index))
            }
        }
    }

    /// A square on `--soft` in a frame of `--line`: 處理中 in its middle until the picture is made, then the
    /// picture whole, fitted in it, the background showing on two sides; 移除 under it. Tapping the picture does nothing.
    private func cell(_ shot: FeedbackForm.Shot, names: FeedbackForm.Names) -> some View {
        let appCopy = form.appCopy
        let shape = RoundedRectangle(cornerRadius: Theme.radius.value)
        return VStack(spacing: 0) {
            // The square is its background's, so that what is in it does not change its size.
            Theme.soft.color
                .aspectRatio(1, contentMode: .fit)
                .overlay(Group {
                    if let thumbnail = shot.thumbnail {
                        Image(decorative: thumbnail, scale: 1).resizable().scaledToFit().padding(1)
                    } else {
                        Text(appCopy("feedback.making")).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
                    }
                })
                .clipShape(shape)
                .overlay(shape.strokeBorder(Theme.line.color, lineWidth: 1))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(shot.isMade ? names.thumbnail : appCopy("feedback.making"))
                .accessibilityAddTraits(shot.isMade ? .isImage : [])
            if shot.isMade {
                SwiftUI.Button {
                    form.remove(shot)
                    onPick = true
                } label: {
                    Text(appCopy("feedback.remove"))
                        .font(Theme.body(Self.removeSize, Theme.weightHeading)).underline().foregroundColor(Theme.you.color)
                        .frame(maxWidth: .infinity, minHeight: Theme.minTarget.value)
                        // As wide as the cell to tap, not only its word.
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(names.remove)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func paragraph(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.text.color)
            .lineSpacing(Theme.spacing(Theme.leadingBody, Theme.sizeBody) / 2)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func label(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeBody, Theme.weightHeading)).foregroundColor(Theme.ink.color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.bottom, 10)
    }

    private func small(_ text: String) -> some View {
        Text(text).font(Theme.body(Theme.sizeSmall)).foregroundColor(Theme.mute.color)
            .lineSpacing(Theme.spacing(Theme.leadingSmall, Theme.sizeSmall) / 2)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 8)
    }
}

/// The system's photo picker: no permission to the photo library is asked
/// for, and only what is chosen comes to the app. `done` gets, in the
/// order chosen, each one's bytes as a PNG or a JPEG, or nil for one that is
/// another type (a HEIC photo) or could not be read.
struct PhotoPicker: UIViewControllerRepresentable {
    let limit: Int
    let done: ([Data?]) -> Void

    func makeUIViewController(context: Context) -> PHPickerViewController {
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = max(1, limit)
        // As the photo is, not turned into another type for the app.
        configuration.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: PHPickerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let done: ([Data?]) -> Void
        init(done: @escaping ([Data?]) -> Void) { self.done = done }

        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            Task { @MainActor in
                var chosen: [Data?] = []
                for result in results { chosen.append(await Self.bytes(of: result.itemProvider)) }
                done(chosen)
            }
        }

        /// The picture's bytes, if it is a PNG or a JPEG.
        private static func bytes(of provider: NSItemProvider) async -> Data? {
            let types = provider.registeredTypeIdentifiers.compactMap(UTType.init)
            guard let type = types.first(where: { $0.conforms(to: .png) || $0.conforms(to: .jpeg) }) else { return nil }
            return await withCheckedContinuation { done in
                provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in done.resume(returning: data) }
            }
        }
    }
}
