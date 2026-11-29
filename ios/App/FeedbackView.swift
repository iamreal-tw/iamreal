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
            .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).stroke(Theme.ink.color, lineWidth: 1))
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
            .overlay(RoundedRectangle(cornerRadius: Theme.radius.value).stroke(Theme.ink.color, lineWidth: 1))
            .accessibilityLabel(appCopy("feedback.email"))
        small(appCopy("feedback.email_note"))

        label(appCopy("feedback.screenshots")).padding(.top, 28)
        Parts.button(appCopy("feedback.pick"), main: false) { picking = true }
            .disabled(!form.canPick)
            .opacity(form.canPick ? 1 : 0.4)
        small(appCopy("feedback.screenshots_note"))
        small(appCopy("feedback.screenshots_made"))
        ForEach(Array(form.shots.enumerated()), id: \.element.id) { index, shot in
            HStack(spacing: 12) {
                Text(form.label(of: index)).font(Theme.body(Theme.sizeBody)).foregroundColor(Theme.ink.color)
                Parts.link(appCopy("feedback.remove")) { form.remove(shot) }
                Spacer(minLength: 0)
            }
            .padding(.top, 4)
        }

        paragraph(form.deviceLine).padding(.top, 28)
        VStack(alignment: .leading, spacing: 0) {
            small(appCopy("feedback.who"))
            Parts.link(appCopy("feedback.privacy")) { form.openPrivacy() }
        }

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
