import Foundation

/// 選一張卡面 of a card proof and the page of faces (#736, 定了的, 19 to 23;
/// design/copy/card-proof.md, 你的島民證明和卡面): one set of parts, the
/// card, the faces to pick, the buttons at the bottom.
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
        /// The server did not take the permit, or its time was over: the card is as it was.
        var expired = false
        /// A face pressed was not chosen for any other reason: the server's code, and the request's ID when it gave one.
        var failure: (code: String, requestID: String?)?
        /// There is a permit to choose a face, still good: no card is needed.
        var permit = false
        /// The card's records today and the limit of a day, as the server last said them.
        var today: (proofs: Int, limit: Int)?
        /// The category of the page that is chosen; none: the first.
        var category: String?
        /// 下一步 or 換成這一張 waits until the server has the face.
        var goingOn = false
        var store = FacePurchases.Display()
        var todayInTaiwan = Day(1970, 1, 1)

        var pickedProduct: String?
    }

    /// The parts both screens have: the card and its line, the faces with the one shown marked.
    private func picker(_ state: FaceState, codes: [String]) -> FacePicker {
        let picked = state.picked.flatMap { state.list?.face($0) }
        let listed = picked ?? state.face.flatMap { state.list?.face($0.code) }
        let shownCode = listed?.code ?? state.face?.code
        let shownName = listed?.name ?? state.face?.name
        let shownCredit = listed?.credit ?? state.face?.credit
        let creditURL = listed.map(\.creditURL) ?? FaceList.creditURL(state.face?.creditURL)
        let designerPage = listed?.designer.flatMap { URL(string: "https://\(host)/designers/\($0)") }
        let caption = shownName.map { name in [name, shownCredit ?? ""].filter { !$0.isEmpty }.joined(separator: "\u{3000}") }
        let tiles: [FaceTile] = codes.compactMap { code in
            guard let face = state.list?.face(code) else { return nil }
            let inUse = code == state.face?.code
            return FaceTile(code: code, name: face.name, thumbnail: state.thumbnails[code], picked: code == shownCode,
                            action: .pickFace(code), badge: inUse ? copy("faces.in_use") : nil,
                            purchaseLabel: purchaseLabel(face, state.store, today: state.todayInTaiwan))
        }
        let image = state.picked == nil ? state.image : state.preview
        return FacePicker(
            title: copy("faces.page_title"),
            image: image,
            interim: image == nil ? shownCode.flatMap { state.thumbnails[$0] }.map { InterimCard(thumbnail: $0) } : nil,
            account: state.account,
            told: state.told,
            name: copy("common.service_name"),
            loading: state.picked != nil && state.preview == nil && !state.previewLost,
            caption: caption,
            credit: shownCredit.flatMap { $0.isEmpty ? nil : $0 },
            creditURL: designerPage ?? creditURL,
            creditOpensInApp: designerPage != nil,
            designerNotice: listed?.designerSeesUse == true ? copy("faces.designer_notice") : nil,
            unavailable: state.listFailed ? copy("faces.unavailable") : nil,
            categories: [],
            tiles: tiles,
            failed: state.failure.map { failure in
                let key: String?
                switch failure.code {
                case "purchase_retry": key = "app_support.apply_busy"
                case "purchase_pending": key = "app_support.pending"
                case "purchase_required", "purchase_invalid", "product_mismatch", "purchase_revoked": key = "app_support.rejected"
                default: key = nil
                }
                return [key.map { copy($0) } ?? failure.code] + (failure.requestID.map { [copy("stops.request_id", ["request_id": $0])] } ?? []) } ?? [])
    }

    /// 選一張卡面, after a record of a card that had no account before: the page of faces, with a title and one button. A face
    /// pressed is only previewed; the button chooses it, and goes on with the card's own when it is the one shown. Not chosen,
    /// or without the list, it still goes on.
    func firstFace(_ state: FaceState) -> Screen {
        var picker = facePage(state)
        picker.title = copy("app_sign.face_title")
        if state.expired { picker.failed = [copy("faces.expired")] }
        if state.failure != nil { picker.failed.insert(copy("app_faces.not_changed"), at: 0) }
        if let support = supportButton(state) {
            return Screen(step: .yours, blocks: [], buttons: [support], faces: picker)
        }
        let product = state.pickedProduct
        let update = product != nil && !state.permit
        let key = state.goingOn ? "common.working" : update ? "app_faces.use_after_check" : "app_sign.face_use"
        if update { showDailyLimit(state.today, in: &picker) }
        let enabled = !picker.aboveStops && !state.goingOn && (product.map(state.store.canApply) ?? true)
        let use = Button(label: copy(key), action: update ? .useFace : .useFirstFace, enabled: enabled)
        return Screen(step: .yours, blocks: [], buttons: [use], faces: picker)
    }

    private func supportButton(_ state: FaceState) -> Button? {
        guard let code = state.picked, let product = state.pickedProduct, state.store.statuses[product] != .owned else { return nil }
        return Button(label: supportEntry.label, action: .openSupport(code), enabled: !state.goingOn)
    }

    /// The parts of the page of faces besides its buttons.
    private func facePage(_ state: FaceState) -> FacePicker {
        let categories = state.list?.categories ?? []
        let chosen = categories.firstIndex { $0.code == state.category } ?? (categories.isEmpty ? nil : 0)
        let pages = categories.map { self.picker(state, codes: $0.faces).tiles }
        var picker = picker(state, codes: chosen.map { categories[$0].faces } ?? [])
        picker.pages = pages
        picker.categories = categories.map { Button(label: $0.code == "support" ? supportEntry.label : $0.name, action: .faceCategory($0.code)) }
        picker.category = chosen
        return picker
    }

    /// The page of faces: the card on top, the categories and the faces of
    /// the one chosen. A face pressed is only previewed. At the bottom, in
    /// one row, 上一步 and 換成這一張 (#1001), or, without a permit,
    /// 更新島民證明後換上, and above them only that the card cannot be read
    /// again today (#900, 5).
    func facesPage(_ state: FaceState) -> Screen {
        var picker = facePage(state)
        // The failure can arrive before choosing finishes. Show it when Back is available again.
        if state.goingOn { picker.failed = [] }
        // Nothing other than the card's face picked: nothing to choose, nor to read the card for.
        let other = state.picked != nil && state.picked != state.face?.code && !state.goingOn &&
            (state.pickedProduct.map(state.store.canApply) ?? true)
        let back = Button(label: copy("common.back"), action: .back, enabled: !state.goingOn)
        if let support = supportButton(state) {
            return Screen(step: .faces, blocks: [], buttons: [back, support], faces: picker)
        }
        if state.permit {
            let choose = Button(label: copy(state.goingOn ? "common.working" : "faces.use"), action: .chooseFace, enabled: other)
            return Screen(step: .faces, blocks: [], buttons: [back, choose], faces: picker)
        }
        showDailyLimit(state.today, in: &picker)
        let use = Button(label: copy("app_faces.use_after_check"), action: .useFace, enabled: !picker.aboveStops && other)
        return Screen(step: .faces, blocks: [], buttons: [back, use], faces: picker)
    }

    private func showDailyLimit(_ today: (proofs: Int, limit: Int)?, in picker: inout FacePicker) {
        guard let today, today.proofs >= today.limit else { return }
        picker.aboveStops = true
        picker.above = copy("app_faces.daily_limit", ["count": String(today.limit)])
    }
}
