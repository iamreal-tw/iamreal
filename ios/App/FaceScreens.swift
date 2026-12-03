import Foundation

/// "你的島民證明" and the page of faces (#736, 定了的, 19 to 23;
/// design/copy/card-proof.md, 你的島民證明和卡面): one set of parts, the
/// card, the faces to pick, the button at the bottom, in two arrangements.
/// Pure functions, as the rest of Screens.
extension Screens {
    /// What the two screens are drawn from.
    struct FaceState {
        /// The card as the server drew it with its face now, and that face; none until they came.
        var image: Data?
        var face: KeptProof.Face?
        /// The card's account as the screens write it (`@alice`), for the card drawn until the image came.
        var account: String
        /// The card in words for VoiceOver (cardTold): the sentence, the ordinal and the day; none when there is no card.
        var told: String?
        /// The list of faces; nil while it is asked for, or when it could not be had (`listFailed`).
        var list: FaceList?
        var listFailed = false
        var thumbnails: [String: Data] = [:]
        /// The face pressed, other than the card's now, and the card as the server drew it with that face, once it came; `previewLost`: it did not.
        var picked: String?
        var preview: Data?
        var previewLost = false
        /// The last card proof is more than 90 days ago: the card on the server's image is smaller, with a line under it.
        var stale = false
        /// The face named before the card proof was not chosen: the card is as it was.
        var notChanged = false
        /// The server did not take the permit, or its 30 minutes were over: the card is as it was.
        var expired = false
        /// A face pressed was not chosen for any other reason: the server's code, and the request's ID when it gave one.
        var failure: (code: String, requestID: String?)?
        /// A permit to choose a face is in memory: the page's button chooses at once.
        var permit = false
        /// The card's records today and the limit of a day, as the server last said them.
        var today: (proofs: Int, limit: Int)?
        /// The category of the page that is chosen; none: the first.
        var category: String?
        /// 下一步 waits until the server has the face pressed.
        var goingOn = false
        /// 你的島民證明 only: what to say of the record above the title (yoursNotes) and above 下一步 (yoursRecord).
        var notes: [Block] = []
        var record: [Block] = []
    }

    /// The face shown: the one picked, or the card's.
    private func shownFace(_ state: FaceState) -> (code: String?, name: String?, credit: String?, creditURL: URL?) {
        if let picked = state.picked, let face = state.list?.face(picked) { return (picked, face.name, face.credit, face.creditURL) }
        return (state.face?.code, state.face?.name, state.face?.credit, FaceList.creditURL(state.face?.creditURL))
    }

    /// The parts both screens have: the card and its line, the faces with the one shown marked.
    private func picker(_ kind: FacePicker.Kind, _ state: FaceState, codes: [String]) -> FacePicker {
        let shown = shownFace(state)
        let caption = shown.name.map { name in [name, shown.credit ?? ""].filter { !$0.isEmpty }.joined(separator: "\u{3000}") }
        let tiles: [FaceTile] = codes.compactMap { code in
            guard let face = state.list?.face(code) else { return nil }
            return FaceTile(code: code, name: face.name, thumbnail: state.thumbnails[code], picked: code == shown.code, action: .pickFace(code))
        }
        let image = state.picked == nil ? state.image : state.preview
        return FacePicker(
            kind: kind,
            title: copy(kind == .yours ? "faces.title" : "faces.page_title"),
            image: image,
            interim: image == nil ? shown.code.flatMap { state.thumbnails[$0] }.map { InterimCard(thumbnail: $0, place: state.stale ? .stale : .recent) } : nil,
            account: state.account,
            told: state.told,
            name: copy("common.service_name"),
            loading: state.picked != nil && state.preview == nil && !state.previewLost,
            caption: caption,
            credit: shown.credit.flatMap { $0.isEmpty ? nil : $0 },
            creditURL: shown.creditURL,
            notChanged: state.notChanged ? copy("app_faces.not_changed") : nil,
            unavailable: state.listFailed ? copy("faces.unavailable") : nil,
            categories: [],
            tiles: tiles,
            failed: state.failure.map { [$0.code] + ($0.requestID.map { [copy("stops.request_id", ["request_id": $0])] } ?? []) } ?? [])
    }

    /// "你的島民證明", after the record was sent: the card, a row of faces
    /// and 看全部, 下一步. With the permit's 30 minutes over the row stays:
    /// the page of faces then says what changing the face takes.
    func yours(_ state: FaceState) -> Screen {
        var picker = picker(.yours, state, codes: state.list?.row ?? [])
        if state.list != nil {
            picker.pick = copy("faces.pick")
            picker.all = Button(label: copy("faces.all"), action: .allFaces)
        }
        if state.expired { picker.failed = [copy("faces.expired")] }
        picker.notes = state.notes
        let next = Button(label: copy(state.goingOn ? "common.working" : "common.next"), action: .afterYours, enabled: !state.goingOn)
        return Screen(step: .yours, blocks: state.record, buttons: [next], faces: picker)
    }

    /// The page of faces: the card on top, the categories and the faces of
    /// the one chosen. With a permit a face pressed is chosen, and the one
    /// button is 選好了, back (#879); without one, 上一步 and
    /// 更新島民證明後換上 in one row, and above them only that the card
    /// cannot be read again today (#900, 5).
    func facesPage(_ state: FaceState) -> Screen {
        let categories = state.list?.categories ?? []
        let chosen = categories.firstIndex { $0.code == state.category } ?? (categories.isEmpty ? nil : 0)
        var picker = picker(.page, state, codes: chosen.map { categories[$0].faces } ?? [])
        picker.categories = categories.map { Button(label: $0.name, action: .faceCategory($0.code)) }
        picker.category = chosen
        if state.permit {
            // From the home screen, 選好了 waits until the server has the face pressed (CardProofModel.back).
            return Screen(step: .faces, blocks: [], buttons: [Button(label: copy(state.goingOn ? "common.working" : "faces.back"), action: .back, enabled: !state.goingOn)], faces: picker)
        }
        let full = state.today.map { $0.proofs >= $0.limit } ?? false
        picker.aboveStops = full
        // What the card proof changes besides the face is said on its screens (ReminderScreens.underWay): here, only what stops it.
        picker.above = full ? copy("app_faces.daily_limit", ["count": String(state.today?.limit ?? 0)]) : nil
        // Nothing other than the card's face picked: nothing to read the card for.
        let use = Button(label: copy("app_faces.use_after_check"), action: .useFace, enabled: !full && state.picked != nil && !state.goingOn)
        let back = Button(label: copy("common.back"), action: .back)
        return Screen(step: .faces, blocks: [], buttons: [back, use], faces: picker)
    }
}
