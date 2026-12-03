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
        /// The list of faces; nil while it is asked for, or when it could not be had (`listFailed`).
        var list: FaceList?
        var listFailed = false
        var thumbnails: [String: Data] = [:]
        /// The face picked, other than the card's now, and the card as the server drew it with that face, once it came.
        var picked: String?
        var preview: Data?
        /// Choosing the face picked did not go through: the card is as it was.
        var notChanged = false
        /// The server did not take the permit, or its 30 minutes were over: the card is as it was.
        var expired = false
        /// A permit to choose a face is in memory: the page's button chooses at once.
        var permit = false
        /// The card's records today and the limit of a day, as the server last said them.
        var today: (proofs: Int, limit: Int)?
        /// The category of the page that is chosen; none: the first.
        var category: String?
        /// The face is being chosen: the buttons wait.
        var choosing = false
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
        return FacePicker(
            kind: kind,
            title: copy(kind == .yours ? "faces.title" : "faces.page_title"),
            image: state.picked == nil ? state.image : state.preview,
            account: state.account,
            name: copy("common.service_name"),
            loading: state.picked != nil && state.preview == nil,
            caption: caption,
            credit: shown.credit.flatMap { $0.isEmpty ? nil : $0 },
            creditURL: shown.creditURL,
            notChanged: state.notChanged ? copy("app_faces.not_changed") : nil,
            unavailable: state.listFailed ? copy("faces.unavailable") : nil,
            categories: [],
            tiles: tiles)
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
        if state.expired { picker.expired = copy("faces.expired") }
        picker.notes = state.notes
        let next = Button(label: copy("common.next"), action: .afterYours, enabled: !state.choosing)
        return Screen(step: .yours, blocks: state.record, buttons: [next], faces: picker)
    }

    /// The page of faces: the card on top, the categories and the faces of
    /// the one chosen, 上一步 and the button whose words follow the state:
    /// with a permit 用這一張, without one 用自然人憑證簽署後換上 and what it
    /// takes above it, or that the card cannot be read again today.
    func facesPage(_ state: FaceState) -> Screen {
        let categories = state.list?.categories ?? []
        let chosen = categories.firstIndex { $0.code == state.category } ?? (categories.isEmpty ? nil : 0)
        var picker = picker(.page, state, codes: chosen.map { categories[$0].faces } ?? [])
        picker.categories = categories.map { Button(label: $0.name, action: .faceCategory($0.code)) }
        picker.category = chosen
        let use: Button
        if state.permit {
            use = Button(label: copy("faces.use"), action: .useFace, enabled: !state.choosing)
        } else {
            let full = state.today.map { $0.proofs >= $0.limit } ?? false
            picker.aboveStops = full
            picker.above = full
                ? copy("app_faces.daily_limit", ["count": String(state.today?.limit ?? 0)])
                : copy("app_faces.confirm_first")
            // Nothing other than the card's face picked: nothing to read the card for.
            use = Button(label: copy("app_faces.use_after_check"), action: .useFace, enabled: !full && state.picked != nil)
        }
        let back = Button(label: copy("common.back"), action: .back, enabled: !state.choosing)
        return Screen(step: .faces, blocks: [], buttons: [back, use], faces: picker)
    }
}
