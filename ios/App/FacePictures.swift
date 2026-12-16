import Foundation

/// The pictures of the faces (#880; docs/api/card-proof.md, `faces` and
/// `face-preview`): the list of faces, their thumbnails, and the card as the
/// server draws it with a face. What is on the screen is asked for first,
/// a few at a time; nothing is asked twice while it is on its way. The list
/// and the thumbnails are the same for everyone, asked with nothing of the
/// card, and kept in memory while the app runs; a preview is a picture of the
/// card, asked with its short ID, and gone with the screens (`forgetPreviews`).
@MainActor
final class FacePictures {
    /// How long a list is fresh: as long as the server says (`Cache-Control: max-age`).
    static let listLifetime: TimeInterval = 5 * 60
    /// How many thumbnails are asked for at a time.
    static let atATime = 4

    private let backend: FaceBackend?
    private let clock: () -> Date
    /// Something came, or did not.
    var changed: () -> Void = {}

    private(set) var list: FaceList?
    var freshList: FaceList? {
        guard let listAt, clock().timeIntervalSince(listAt) < Self.listLifetime else { return nil }
        return list
    }
    private var limited: [FaceList.Face]?
    private var limitedAt: Date?
    private var listingLimited: Task<Void, Never>?

    func list(for ordinal: Int?) -> FaceList? {
        list?.includingLimited(limited ?? [], ordinal: ordinal)
    }

    /// An absent face is only known to have stopped once both public lists are known.
    func stoppedOffering(_ code: String) -> Bool {
        guard let list, let limited else { return false }
        return list.face(code) == nil && !limited.contains { $0.code == code }
    }

    private(set) var listFailed = false
    private var listAt: Date?
    private var listing: Task<Void, Never>?

    /// By the face's code.
    private(set) var thumbnails: [String: Data] = [:]
    /// The codes whose thumbnails are to be asked for, the first of them next; and those on their way.
    private var waiting: [String] = []
    private var fetching: Set<String> = []

    /// The card as the server drew it with each face, and the faces it did not draw.
    private(set) var previews: [String: Data] = [:]
    private(set) var previewsLost: Set<String> = []
    private var drawing: Set<String> = []
    /// Changed by `forgetPreviews`: one that comes later is not kept.
    private var generation = 0

    init(_ backend: FaceBackend?, clock: @escaping () -> Date) {
        self.backend = backend
        self.clock = clock
    }

    /// The list, asked for unless it is fresh; on its way, waited for.
    func loadList() async {
        if let listing { return await listing.value }
        guard let backend else { return }
        if freshList != nil { return }
        listFailed = false
        let asking = Task {
            let body = try? await backend.faces()
            if let came = body.flatMap({ FaceList($0) }) {
                list = came
                listAt = clock()
            } else {
                listFailed = list == nil
            }
            listing = nil
            changed()
        }
        listing = asking
        await asking.value
    }

    /// Loaded independently, so this optional list cannot delay the regular picker.
    func loadLimitedFaces() async {
        if let listingLimited { return await listingLimited.value }
        guard let backend else { return }
        if let limitedAt, clock().timeIntervalSince(limitedAt) < Self.listLifetime { return }
        let asking = Task {
            do {
                limited = FaceList(try await backend.limitedFaces(), limited: true)?.faces
            } catch let failure as BackendFailure where failure.status == 404 {
                // A site from before limited faces only has the regular list.
                limited = []
            } catch {
                limited = nil
            }
            limitedAt = clock()
            listingLimited = nil
            changed()
        }
        listingLimited = asking
        await asking.value
    }

    /// The list and the first category's thumbnails, before 選一張卡面 is there: there when it is.
    func prepare() async {
        await loadList()
        show(list?.categories.first?.faces ?? [])
    }

    /// `codes` are on the screen, from the top: their thumbnails before any other.
    func show(_ codes: [String]) {
        let missing = codes.filter { thumbnails[$0] == nil && !fetching.contains($0) && thumbnailPath($0) != nil }
        waiting = missing + waiting.filter { !missing.contains($0) }
        fetchMore()
    }

    private func thumbnailPath(_ code: String) -> String? {
        list?.face(code)?.thumbnail ?? limited?.first { $0.code == code }?.thumbnail
    }

    private func fetchMore() {
        guard let backend else { return }
        while fetching.count < Self.atATime, !waiting.isEmpty {
            let code = waiting.removeFirst()
            guard let path = thumbnailPath(code) else { continue }
            fetching.insert(code)
            Task {
                let image = try? await backend.thumbnail(path)
                fetching.remove(code)
                if let image {
                    thumbnails[code] = image
                    changed()
                }
                fetchMore()
            }
        }
    }

    /// The card of `shortID` drawn with `code`, asked of the server unless it is here or on its way. When it did not come, pressing the face asks again.
    func preview(shortID: String, _ code: String) async {
        guard let backend, previews[code] == nil, drawing.insert(code).inserted else { return }
        previewsLost.remove(code)
        let at = generation
        let image = try? await backend.facePreview(shortID: shortID, face: code)
        guard at == generation else { return }
        drawing.remove(code)
        if let image { previews[code] = image } else { previewsLost.insert(code) }
        changed()
    }

    /// The card's pictures go: left behind, they would outlive the island proof when it is forgotten in the settings (design/copy/privacy/).
    func forgetPreviews() {
        generation += 1
        previews = [:]
        previewsLost = []
        drawing = []
    }
}
