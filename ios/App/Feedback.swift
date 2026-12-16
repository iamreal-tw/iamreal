import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// A feedback: what someone writes to the maintainers from the app
/// (ADR-0041; design/copy/app.md, "意見回饋", the same form as the web
/// page's, design/copy/feedback.md), sent to `POST /api/v1/feedback` of the
/// site of this build (docs/api/feedback.md). What it holds and how it is
/// sent is here; FeedbackView draws it.
///
/// One request, when "送出" is pressed: the text, the email if one was
/// written, the device's fields shown above the button, as JSON; with the
/// screenshots made anew here, if any, in a form of the two. No ID of any
/// kind: no card proof device ID, no attempt ID; a request ID only as a line
/// of the text, where a card proof that stopped puts it and the sender sees
/// it and may delete it (ADR-0041, "不和過卡連起來"). Nothing of it is kept
/// on the phone: the form is dropped when it is left.
@MainActor
final class FeedbackForm: ObservableObject {
    struct Dependencies {
        var appCopy: Copy
        var device: FeedbackDevice
        var backend: FeedbackBackend
        /// A picture made anew (Screenshot.makeAnew), off the main thread.
        var makeAnew: (Data) async -> Screenshot.Made? = { data in await Task.detached { Screenshot.makeAnew(data) }.value }
        /// The long side, in pixels, of a thumbnail; nil for the inside of a cell at this screen's density.
        var thumbnailPixels: Int?
        /// The privacy notice's part on feedback, in the browser.
        var openPrivacy: () -> Void = {}
    }

    /// Why a picture is not taken: the copy's sentence for it (app.md, "送出之後"; feedback.md, "附上截圖時").
    enum Problem: Equatable {
        case screenshotsMost, screenshotType, screenshotTooLarge
        case tooLong, email, network, rateLimited, fullToday, other
    }

    /// One screenshot chosen, a cell of the row in the order chosen
    /// (feedback.md, "選好的截圖"): being made anew (處理中) until it is,
    /// then what is sent and its thumbnail. `id` keeps the cells apart, so
    /// that one made or taken away leaves the others as they are.
    struct Shot: Identifiable {
        let id: Int
        private(set) var made: Screenshot.Made?
        /// What the cell shows of `made`: all of it, its long side the cell's inside, in the screen's pixels.
        private(set) var thumbnail: CGImage?

        init(id: Int) { self.id = id }

        var isMade: Bool { made != nil }

        mutating func fill(_ made: Screenshot.Made, _ thumbnail: CGImage) {
            self.made = made
            self.thumbnail = thumbnail
        }
    }

    /// What a screen reader reads of a cell's thumbnail and of its 移除.
    struct Names: Equatable {
        let thumbnail: String
        let remove: String
    }

    @Published var text: String {
        // Over the limit, its sentence takes the place of what was said before, which does not come back under it
        // (feedback.md, 送出之後: that sentence goes once the text is within the limit).
        didSet { if tooLong { problem = nil } }
    }
    @Published var email = ""
    @Published private(set) var shots: [Shot] = []
    @Published private(set) var sending = false
    @Published private(set) var received = false
    /// The sentence above the button, or none.
    @Published private(set) var problem: Problem?
    /// Whether 往來信件和 AI 業者的保存期限 is open to its two paragraphs: closed at first (feedback.md, "頁面").
    @Published var keptOpen = false
    /// The text started with the request ID's line (opened from a card proof that stopped with one).
    let fromRequestID: Bool

    private let deps: Dependencies
    private let thumbnailPixels: Int
    private var nextID = 0

    /// `requestID`: the one a card proof that stopped showed, put as the
    /// text's first line when it is of a request ID's form (1 to 64 of
    /// 0–9, a–f; feedback.md, "從過卡出錯的畫面打開時"); otherwise as if none.
    init(_ deps: Dependencies, requestID: String? = nil) {
        self.deps = deps
        thumbnailPixels = deps.thumbnailPixels ?? FeedbackView.thumbnailPixels(screenWidth: UIScreen.main.bounds.width, scale: UIScreen.main.scale)
        if let requestID, Self.isRequestID(requestID) {
            text = deps.appCopy("feedback.request_line", ["request_id": requestID]) + "\n\n"
            fromRequestID = true
        } else {
            text = ""
            fromRequestID = false
        }
    }

    static func isRequestID(_ id: String) -> Bool { BackendFailure.isRequestID(id) }

    // What the screen shows ---------------------------------------------------------------

    var appCopy: Copy { deps.appCopy }

    /// The text's length as the back end counts it: Unicode code points.
    var count: Int { text.unicodeScalars.count }

    var tooLong: Bool { count > Feedback.messageMost }

    /// How many chosen pictures are being made anew: until they are, the feedback is not sent.
    var making: Int { shots.filter { !$0.isMade }.count }

    var canSend: Bool {
        !sending && making == 0 && !tooLong && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// A cell being made is one of the three.
    var canPick: Bool { !sending && shots.count < Feedback.screenshotsMost }

    /// How many more may be chosen.
    var pickable: Int { max(0, Feedback.screenshotsMost - shots.count) }

    /// The sentence above the button: the text over its limit as soon as it is, else what went wrong last.
    var sentence: String? {
        if tooLong { return appCopy("feedback.too_long") }
        return problem.map(sentence(of:))
    }

    /// The last paragraph under 往來信件和 AI 業者的保存期限, around its link
    /// 隱私權說明 (app.md, "意見回饋"): what is sent of the device is not
    /// listed on the form; the privacy page says it.
    var keptYours: (before: String, after: String) { Copy.around(appCopy("feedback.kept_yours"), "privacy") }

    /// What a screen reader reads of the cell at `index`: its place in the row, from 1, a cell being made counted.
    func names(of index: Int) -> Names {
        let number = ["number": String(index + 1)]
        return Names(thumbnail: appCopy("feedback.screenshot", number), remove: appCopy("feedback.remove_screenshot", number))
    }

    /// Every sentence the screen shows now, in its order: for tests.
    var texts: [String] {
        var texts = [appCopy("settings.back"), appCopy("feedback.title")]
        if received { return texts + [appCopy("feedback.received")] }
        texts += [appCopy("feedback.intro"), appCopy("feedback.message"), appCopy("feedback.count", ["count": String(count)]), appCopy("feedback.message_note")]
        if fromRequestID { texts.append(appCopy("feedback.request_note")) }
        texts += [appCopy("feedback.email"), appCopy("feedback.email_note"), appCopy("feedback.screenshots"), appCopy("feedback.pick"), appCopy("feedback.screenshots_note")]
        // A cell says 處理中 until it is made; then it is its thumbnail, with 移除 under it.
        for shot in shots { texts.append(shot.isMade ? appCopy("feedback.remove") : appCopy("feedback.making")) }
        texts += [appCopy("feedback.kept"), appCopy("feedback.kept_more")]
        if keptOpen { texts += [appCopy("feedback.kept_ai"), keptYours.before + appCopy("feedback.privacy") + keptYours.after] }
        if let sentence { texts.append(sentence) }
        texts.append(sending ? appCopy("feedback.sending") : appCopy("feedback.send"))
        return texts
    }

    func sentence(of problem: Problem) -> String {
        switch problem {
        case .screenshotsMost: return appCopy("feedback.screenshots_most")
        case .screenshotType: return appCopy("feedback.screenshot_type")
        case .screenshotTooLarge: return appCopy("feedback.screenshot_too_large")
        case .tooLong: return appCopy("feedback.too_long")
        case .email: return appCopy("feedback.email_invalid")
        case .network: return appCopy("feedback.network")
        case .rateLimited: return appCopy("feedback.rate_limited")
        case .fullToday: return appCopy("feedback.full_today")
        // `malformed` too: the web page's sentence asks to reload the page, which an app has not (app.md, "送出之後").
        case .other: return appCopy("feedback.other")
        }
    }

    // What its buttons do --------------------------------------------------------------------

    func openPrivacy() { deps.openPrivacy() }

    /// Pictures chosen, in their order: each the bytes the photo library
    /// gave, or nil for one it gave in another type than PNG or JPEG. Each
    /// takes a cell at once, saying 處理中, and is made anew in it, one
    /// after another; one that is not made takes its cell away, and of
    /// those, the first one's reason is said (feedback.md, "選好的截圖",
    /// "附上截圖時").
    func take(_ chosen: [Data?]) async {
        problem = nil
        var first: Problem?
        var pending: [(id: Int, data: Data)] = []
        for data in chosen {
            guard let data else { first = first ?? .screenshotType; continue }
            if shots.count >= Feedback.screenshotsMost { first = first ?? .screenshotsMost; continue }
            nextID += 1
            shots.append(Shot(id: nextID))
            pending.append((nextID, data))
        }
        for (id, data) in pending {
            let isPicture = Screenshot.typeOf(data) != nil
            let made = isPicture ? await deps.makeAnew(data) : nil
            var thumbnail: CGImage?
            if let bytes = made?.bytes {
                let side = thumbnailPixels
                thumbnail = await Task.detached { Screenshot.thumbnail(of: bytes, longSide: side) }.value
            }
            // A cell being made has no 移除; still, one no longer there has nothing to put back.
            guard let index = shots.firstIndex(where: { $0.id == id }) else { continue }
            if let made, let thumbnail {
                shots[index].fill(made, thumbnail)
            } else {
                // One made that could not be read back for its thumbnail: as if it could not be made, as on the web page.
                shots.remove(at: index)
                first = first ?? (isPicture ? .screenshotTooLarge : .screenshotType)
            }
        }
        // Another choice made meanwhile may have said its own: only a reason of these takes its place.
        if let first { problem = first }
    }

    func remove(_ shot: Shot) {
        shots.removeAll { $0.id == shot.id }
        problem = nil
    }

    func send() async {
        guard canSend else { return }
        guard email.isEmpty || Feedback.isEmail(email) else {
            problem = .email
            return
        }
        problem = nil
        sending = true
        defer { sending = false }
        let (body, type) = Feedback.body(message: text, email: email.isEmpty ? nil : email, device: deps.device, screenshots: shots.compactMap(\.made))
        do {
            try await deps.backend.feedback(body, contentType: type)
            received = true
        } catch let failure as BackendFailure {
            switch failure.code {
            case "network": problem = .network
            // Too large: the text, when it is over the limit; else a screenshot.
            case "too_large": problem = tooLong ? .tooLong : .screenshotTooLarge
            case "rate_limited": problem = .rateLimited
            case "full_today": problem = .fullToday
            default: problem = .other
            }
        } catch {
            problem = .other
        }
    }
}

/// Sends a feedback: HTTPBackend's.
protocol FeedbackBackend {
    /// POST /api/v1/feedback with `body` of `contentType`. Returns when the
    /// server answered 204; else throws a BackendFailure with its error code
    /// (`network` when there was no answer).
    func feedback(_ body: Data, contentType: String) async throws
}

/// The device's fields of a feedback: the same as the counts send
/// (spec/counts.md; Counts.ofThisDevice), each left out when it is not in
/// its form, by the core's rule (`idc_feedback_device`, the one the counts
/// are sent by). No `os`: an app's counts have none (spec/counts.md); its
/// system is its client's. One more than the counts: the build number
/// (`CFBundleVersion`), which tells apart two uploads of one day
/// (docs/api/feedback.md, "A build number").
struct FeedbackDevice: Equatable {
    static let client = "ios"
    let appVersion: String?
    let appBuild: String?
    let osVersion: String?
    let model: String?

    init(appVersion: String, appBuild: String, osVersion: String, model: String) {
        let given = ["client": Self.client, "app_version": appVersion, "app_build": appBuild, "os_version": osVersion, "model": model]
        let kept = (try? JSONSerialization.data(withJSONObject: given))
            .flatMap { try? DeviceCore.feedbackDevice($0) }
            .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] } ?? [:]
        self.appVersion = kept["app_version"]
        self.appBuild = kept["app_build"]
        self.osVersion = kept["os_version"]
        self.model = kept["model"]
    }

    /// This phone's, as its counts have them, and the build number.
    static func ofThisPhone() -> FeedbackDevice {
        FeedbackDevice(
            appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            appBuild: Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
            osVersion: UIDevice.current.systemVersion,
            model: Counts.machine())
    }

    /// The members it adds to the feedback's JSON.
    var fields: [String: String] {
        var fields = ["client": Self.client]
        fields["app_version"] = appVersion
        fields["app_build"] = appBuild
        fields["os_version"] = osVersion
        fields["model"] = model
        return fields
    }
}

/// The limits and the body of a feedback (docs/api/feedback.md).
enum Feedback {
    /// The longest text, in Unicode code points.
    static let messageMost = 4000
    static let screenshotsMost = 3
    /// The longest email, in Unicode code points.
    static let emailMost = 254

    /// An email as the back end takes one: at most 254 characters,
    /// something before an @ and something after it, no space, no other @,
    /// no control or format character (`controlCharacters` is both). The
    /// server refuses a few more that cannot be seen (docs/api/feedback.md).
    static func isEmail(_ email: String) -> Bool {
        guard email.unicodeScalars.count <= emailMost else { return false }
        let parts = email.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty else { return false }
        return !email.unicodeScalars.contains { CharacterSet.whitespacesAndNewlines.contains($0) || CharacterSet.controlCharacters.contains($0) }
    }

    /// The request's body and its type: the JSON alone, or with the
    /// screenshots a form of the two (RFC 7578), the JSON in the part
    /// `feedback` and each screenshot in a part `screenshot`, in their order.
    static func body(message: String, email: String?, device: FeedbackDevice, screenshots: [Screenshot.Made], boundary: String = UUID().uuidString) -> (Data, String) {
        var object: [String: String] = device.fields
        object["message"] = message
        if let email { object["email"] = email }
        let json = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
        guard !screenshots.isEmpty else { return (json, "application/json") }
        var form = Data()
        let line = { (text: String) in form.append(Data((text + "\r\n").utf8)) }
        line("--\(boundary)")
        line("Content-Disposition: form-data; name=\"feedback\"")
        line("")
        form.append(json)
        line("")
        for (index, shot) in screenshots.enumerated() {
            line("--\(boundary)")
            // A name of no meaning: the back end reads none, and the picture's own is not sent.
            line("Content-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot-\(index + 1).\(shot.type == .png ? "png" : "jpg")\"")
            line("Content-Type: \(shot.type.rawValue)")
            line("")
            form.append(shot.bytes)
            line("")
        }
        line("--\(boundary)--")
        return (form, "multipart/form-data; boundary=\(boundary)")
    }
}

/// A screenshot made anew on the phone before it is sent (ADR-0041, "回饋收什麼";
/// docs/api/feedback.md): drawn again from its pixels alone, turned as its
/// EXIF says it is to be seen, so that nothing of its EXIF (the place, the
/// camera) or of any other metadata is in what is sent; its long side at
/// most 2,000 pixels, and at most 1 MiB. A PNG stays a PNG if it fits; else,
/// and for a JPEG, it is a JPEG of a lower quality, then smaller, until it
/// fits: as the web page does it (worker/feedback/form.js, `makeAnew`).
enum Screenshot {
    enum Kind: String, Equatable {
        case png = "image/png"
        case jpeg = "image/jpeg"
    }

    struct Made: Equatable {
        let bytes: Data
        let type: Kind
    }

    static let longSide = 2000
    static let mostBytes = 1024 * 1024

    /// The type the bytes are by their first bytes, as the back end reads
    /// them: a PNG's signature, a JPEG's start; nil for anything else.
    static func typeOf(_ data: Data) -> Kind? {
        let head = [UInt8](data.prefix(16))
        let begins = { (bytes: [UInt8]) in head.count > bytes.count && head.starts(with: bytes) }
        if begins([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return .png }
        if begins([0xFF, 0xD8, 0xFF]) { return .jpeg }
        return nil
    }

    /// What a cell shows of a picture made anew (feedback.md, "選好的截圖"):
    /// `data` drawn whole, its long side `longSide` pixels; only on the
    /// phone, never sent.
    static func thumbnail(of data: Data, longSide: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(1, longSide),
            kCGImageSourceShouldCacheImmediately: true,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    /// `data` made anew; nil when it is not a PNG or a JPEG that can be
    /// read, or does not fit in 1 MiB even at its smallest.
    static func makeAnew(_ data: Data) -> Made? {
        guard let type = typeOf(data),
              let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              var width = properties[kCGImagePropertyPixelWidth] as? Int,
              var height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0
        else { return nil }
        // Turned a quarter, the picture's sides change places.
        if let orientation = properties[kCGImagePropertyOrientation] as? UInt32, (5...8).contains(orientation) { swap(&width, &height) }
        var scale = min(1, Double(longSide) / Double(max(width, height)))
        for round in 0..<6 {
            defer { scale *= 0.7 }
            let side = max(1, Int((Double(max(width, height)) * scale).rounded()))
            if round == 0, type == .png, let picture = drawn(source, longSide: side, opaque: false),
               let made = encoded(picture, as: .png), made.count <= mostBytes {
                return Made(bytes: made, type: .png)
            }
            // A JPEG has no transparency: what is transparent is white, as on the web page.
            guard let flat = drawn(source, longSide: side, opaque: true) else { return nil }
            for quality in [0.92, 0.85, 0.75, 0.6] {
                if let made = encoded(flat, as: .jpeg, quality: quality), made.count <= mostBytes { return Made(bytes: made, type: .jpeg) }
            }
        }
        return nil
    }

    /// The picture of `source`, turned as its EXIF says, no longer than
    /// `longSide`, drawn on a canvas of its own: its pixels and nothing
    /// else. `opaque`: on white, with no transparency.
    private static func drawn(_ source: CGImageSource, longSide: Int, opaque: Bool) -> CGImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: longSide,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                bitmapInfo: opaque ? CGImageAlphaInfo.noneSkipLast.rawValue : CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        let all = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        if opaque {
            context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            context.fill(all)
        }
        context.draw(image, in: all)
        return context.makeImage()
    }

    /// `image` saved as `type`, with no metadata.
    private static func encoded(_ image: CGImage, as type: Kind, quality: Double = 1) -> Data? {
        let out = NSMutableData()
        let uti = (type == .png ? UTType.png : UTType.jpeg).identifier as CFString
        guard let destination = CGImageDestinationCreateWithData(out, uti, 1, nil) else { return nil }
        let options: [CFString: Any] = type == .jpeg ? [kCGImageDestinationLossyCompressionQuality: quality] : [:]
        CGImageDestinationAddImage(destination, image, options as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return type == .png ? pngWithoutMetadata(out as Data) : jpegWithoutMetadata(out as Data)
    }

    /// A JPEG with its application segments taken off but the JFIF one
    /// (APP0) and the colour profile (APP2): no EXIF (APP1) or other
    /// metadata, whatever the encoder wrote of its own. Adobe's (APP14),
    /// which says how a CMYK picture's colours are stored, goes too: the
    /// picture drawn here is RGB, which needs none.
    static func jpegWithoutMetadata(_ data: Data) -> Data? {
        let bytes = [UInt8](data)
        guard bytes.count > 4, bytes[0] == 0xFF, bytes[1] == 0xD8 else { return nil }
        var out: [UInt8] = [0xFF, 0xD8]
        var at = 2
        while at + 4 <= bytes.count, bytes[at] == 0xFF {
            let marker = bytes[at + 1]
            // From the start of the scan, the rest is the picture.
            if marker == 0xDA { break }
            let length = Int(bytes[at + 2]) << 8 | Int(bytes[at + 3])
            guard length >= 2, at + 2 + length <= bytes.count else { return nil }
            let application = (0xE0...0xEF).contains(marker)
            let comment = marker == 0xFE
            if !(application && marker != 0xE0 && marker != 0xE2) && !comment { out += bytes[at..<(at + 2 + length)] }
            at += 2 + length
        }
        guard at < bytes.count else { return nil }
        out += bytes[at...]
        return Data(out)
    }

    /// A PNG with only the chunks of its picture: the critical ones, and
    /// those of its transparency and colours. No `eXIf`, no text, no time.
    static func pngWithoutMetadata(_ data: Data) -> Data? {
        let bytes = [UInt8](data)
        guard bytes.count > 8 else { return nil }
        var out = Array(bytes[0..<8])
        var at = 8
        let kept: Set<String> = ["tRNS", "sRGB", "gAMA", "cHRM", "iCCP", "pHYs"]
        while at + 12 <= bytes.count {
            let length = Int(bytes[at]) << 24 | Int(bytes[at + 1]) << 16 | Int(bytes[at + 2]) << 8 | Int(bytes[at + 3])
            guard length >= 0, at + 12 + length <= bytes.count else { return nil }
            let name = String(decoding: bytes[(at + 4)..<(at + 8)], as: UTF8.self)
            // A critical chunk's name begins with a capital.
            if let first = name.utf8.first, (65...90).contains(first) || kept.contains(name) { out += bytes[at..<(at + 12 + length)] }
            at += 12 + length
        }
        return Data(out)
    }
}
