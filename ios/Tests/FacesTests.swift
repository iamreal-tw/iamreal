import Combine
import SwiftUI
import Vision
import XCTest
@testable import IamrealApp

/// 選一張卡面, the fifth step of a first island proof, and the page of faces
/// of the home screen (#729; #736, 定了的, 19 to 23; #1014, #1015;
/// design/copy/card-proof.md, 你的島民證明和卡面): the list as the server
/// gives it, what each screen says and offers, and from the home screen
/// what is asked of the server. The faces chosen in a card proof, through
/// the Worker, are CardProofTests'.
@MainActor
final class FacesTests: XCTestCase {
    private var copy: Copy!
    private var appCopy: Copy!
    private var screens: Screens!

    override func setUpWithError() throws {
        copy = Copy(json: try Repository.data("design/copy/card-proof.json"))
        appCopy = Copy(json: try Repository.data("design/copy/app.json"))
        screens = Screens(copy: copy, appCopy: appCopy, host: "iamreal.tw")
    }

    private static let thumb = { (n: Character) in "/face-img/\(String(repeating: n, count: 64)).360.png" }

    /// Three faces, two categories (one face in both), the row the app does not use (#2045); and what the app cannot show, left out.
    static let listBody = Data(#"""
    {"faces":[
      {"code":"black-bear","name":"台灣黑熊","credit":"島民證明","credit_url":null,"thumbnail":"\#(thumb("a"))","votes":3,"designer_sees_use":false},
      {"code":"glass-night","name":"海棠花玻璃・夜晚","credit":"島民證明","credit_url":"http://example.com/night","thumbnail":"\#(thumb("b"))"},
      {"code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明","credit_url":"https://example.com/glass","thumbnail":"\#(thumb("c"))","designer_sees_use":true},
      {"code":"Bad Code","name":"不收","credit":"","credit_url":null,"thumbnail":"\#(thumb("d"))"},
      {"code":"elsewhere","name":"別的網站","credit":"","credit_url":null,"thumbnail":"https://example.com/x.png"}
    ],
    "categories":[
      {"code":"glass","name":"海棠花玻璃","faces":["glass-white","glass-night","black-bear","elsewhere"]},
      {"code":"animals","name":"台灣的動物","faces":["black-bear"]},
      {"code":"empty","name":"沒有卡面","faces":["Bad Code"]}
    ],
    "row":["glass-night","nowhere","black-bear"]}
    """#.utf8)

    static let limitedListBody = Data(#"""
    {"faces":[
      {"code":"chishima","name":"千島醬","credit":"島民證明","thumbnail":"\#(thumb("e"))","max_ordinal":128},
      {"code":"earlier","name":"測試卡面","credit":"島民證明","thumbnail":"\#(thumb("f"))","max_ordinal":127}
    ]}
    """#.utf8)

    private static let bear = KeptProof.Face(code: "black-bear", name: "台灣黑熊", credit: "島民證明", creditURL: nil)
    /// A designer's face the list no longer has: its offering stopped, or it is banned. Which of the two the list does not say.
    private static let frog = KeptProof.Face(code: "rain-frog", name: "雨蛙", credit: "@alice", creditURL: nil)

    // MARK: The list

    func testTheListIsTheServersLessWhatCannotBeShown() throws {
        let list = try XCTUnwrap(FaceList(Self.listBody))
        XCTAssertEqual(list.faces.map(\.code), ["black-bear", "glass-night", "glass-white"])
        XCTAssertEqual(list.categories.map(\.name), ["海棠花玻璃", "台灣的動物"])
        XCTAssertEqual(list.categories.first?.faces, ["glass-white", "glass-night", "black-bear"])
        XCTAssertNil(FaceList(Data("[]".utf8)))
        XCTAssertFalse(FaceList.isThumbnail("/face-img/../api/v1/x.360.png"))
        XCTAssertFalse(FaceList.isThumbnail("/faces/\(String(repeating: "a", count: 64)).360.png"), "the path before #810")
        XCTAssertFalse(FaceList.isThumbnail("/face-img/\(String(repeating: "a", count: 64)).png"), "the face's picture, not its thumbnail")
        // A credit leads only to an https: address.
        XCTAssertEqual(list.face("glass-white")?.creditURL, URL(string: "https://example.com/glass"))
        XCTAssertNil(list.face("glass-night")?.creditURL)
        XCTAssertNil(list.face("black-bear")?.creditURL)
    }

    // MARK: 選一張卡面

    private func state(permit: Bool = true) throws -> Screens.FaceState {
        var state = Screens.FaceState(image: Data([1]), face: Self.bear, account: "@alice")
        state.list = try XCTUnwrap(FaceList(Self.listBody))
        state.permit = permit
        return state
    }

    func testTheFaceShownControlsTheDesignerNoticeOnBothScreens() throws {
        var state = try state(permit: false)
        XCTAssertNil(screens.firstFace(state).faces?.designerNotice)
        state.picked = "glass-night"
        XCTAssertNil(screens.facesPage(state).faces?.designerNotice)
        state.picked = "glass-white"
        XCTAssertEqual(screens.firstFace(state).faces?.designerNotice, copy("faces.designer_notice"))
        XCTAssertEqual(screens.facesPage(state).faces?.designerNotice, copy("faces.designer_notice"))
        state.picked = nil
        state.face = nil
        XCTAssertNil(screens.facesPage(state).faces?.designerNotice)
    }

    /// The fifth step is the page of faces with a title and one button: the card and its face, the categories, the faces of the first.
    func testTheFirstFaceIsThePageOfFacesWithOneButton() throws {
        let screen = screens.firstFace(try state())
        XCTAssertEqual(screen.step, .yours)
        let faces = try XCTUnwrap(screen.faces)
        XCTAssertEqual(faces.title, copy("app_sign.face_title"))
        XCTAssertEqual(faces.image, Data([1]))
        XCTAssertEqual(faces.caption, "台灣黑熊\u{3000}島民證明")
        XCTAssertEqual(faces.categories.map(\.label), ["海棠花玻璃", "台灣的動物"])
        XCTAssertEqual(faces.category, 0)
        XCTAssertEqual(faces.tiles.map(\.code), ["glass-white", "glass-night", "black-bear"])
        XCTAssertEqual(faces.tiles.map(\.picked), [false, false, true])
        XCTAssertEqual(faces.tiles.map(\.badge), [nil, nil, copy("faces.in_use")])
        // No way back, the record was sent, and nothing to cancel. With no other face pressed it goes on with the card's own.
        XCTAssertEqual(screen.buttons, [Button(label: copy("app_sign.face_use"), action: .useFirstFace)])
        XCTAssertTrue(screen.mainButton)
        XCTAssertNil(screen.cancel)
        XCTAssertNil(screen.top)
        // Everything else is the page's of the home screen.
        var page = try XCTUnwrap(screens.facesPage(try state()).faces)
        page.title = faces.title
        XCTAssertEqual(faces, page)
        // The document's examples are the categories' and the faces' names.
        for sentence in [faces.title, copy("app_sign.face_use"), copy("faces.in_use")] { XCTAssertTrue(try CopyDocument.load().contains(sentence), sentence) }
    }

    /// The card in words is the state's, as it came (#923); with no card there is none.
    func testTheCardIsToldInWords() throws {
        var told = try state()
        XCTAssertNil(screens.firstFace(told).faces?.told)
        told.told = screens.cardTold(platform: "Threads", account: "@alice", ordinal: 128, date: "2026-11-16")
        XCTAssertEqual(screens.firstFace(told).faces?.told, "島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 128 張。2026-11-16 簽署。")
        XCTAssertEqual(screens.cardTold(platform: "Threads", account: "@alice", ordinal: 1284, date: "2026-11-16"), "島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 1,284 張。2026-11-16 簽署。")
        XCTAssertEqual(screens.cardTold(platform: "Threads", account: "@alice", ordinal: nil, date: "2026-11-16"), "島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。2026-11-16 簽署。")
    }

    /// The step's two screens, for what is the same on both.
    private func both(_ state: Screens.FaceState) -> [Screen] { [screens.firstFace(state), screens.facesPage(state)] }

    func testAFacePickedIsShownAsTheServerDrawsItAndNamed() throws {
        var state = try state()
        state.picked = "glass-night"
        for screen in both(state) {
            let faces = try XCTUnwrap(screen.faces)
            // Not drawn yet: the spinner, not the card's own image as if it were the face picked.
            XCTAssertTrue(faces.loading)
            XCTAssertNil(faces.image)
            XCTAssertEqual(faces.caption, "海棠花玻璃・夜晚\u{3000}島民證明")
            XCTAssertEqual(faces.tiles.map(\.picked), [false, true, false])
            // 使用中 stays on the card's own.
            XCTAssertEqual(faces.tiles.map(\.badge), [nil, nil, copy("faces.in_use")])
        }
        state.preview = Data([2])
        for screen in both(state) {
            XCTAssertEqual(screen.faces?.loading, false)
            XCTAssertEqual(screen.faces?.image, Data([2]))
        }
    }

    func testACreditWithAnAddressIsALinkTheRestOfTheLineIsNot() throws {
        var state = try state()
        state.picked = "glass-white"
        let faces = try XCTUnwrap(screens.firstFace(state).faces)
        XCTAssertEqual(faces.caption, "海棠花玻璃・白\u{3000}島民證明")
        XCTAssertEqual(faces.credit, "島民證明")
        XCTAssertEqual(faces.creditURL, URL(string: "https://example.com/glass"))
        XCTAssertFalse(faces.creditOpensInApp)
        let line = FacesView.Caption.linked(try XCTUnwrap(faces.caption), faces.credit, faces.creditURL)
        let links = line.runs.compactMap { run in run.link.map { (String(line[run.range].characters), $0) } }
        XCTAssertEqual(links.map(\.0), ["島民證明"])
        XCTAssertEqual(links.map(\.1), [URL(string: "https://example.com/glass")!])
        let legacyURL = try XCTUnwrap(links.first?.1)
        _ = FacesView.Caption(faces: faces).openCredit(legacyURL) { _ in XCTFail("Legacy credit belongs in the system browser") }
        // No address: no link.
        XCTAssertNil(try XCTUnwrap(screens.firstFace(try self.state()).faces).creditURL)
    }

    func testTheCreditOpensTheDesignersPageOnBothFaceScreens() throws {
        let body = String(decoding: Self.listBody, as: UTF8.self)
            .replacingOccurrences(of: #""code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明""#, with: #""code":"glass-white","designer":"ds-x3p8d0qa","name":"海棠花玻璃・白","credit":"@alice""#)
            .replacingOccurrences(of: #""code":"black-bear","#, with: #""code":"black-bear","designer":"official","#)
            .replacingOccurrences(of: #""code":"glass-night","#, with: #""code":"glass-night","designer":null,"#)
        var state = try state()
        state.list = try XCTUnwrap(FaceList(Data(body.utf8)))
        for (code, designer, credit) in [("glass-white", "ds-x3p8d0qa", "@alice"),
                                        ("black-bear", "official", "島民證明"),
                                        ("glass-night", "official", "島民證明")] {
            state.picked = code
            let expected = try XCTUnwrap(URL(string: "https://iamreal.tw/designers/\(designer)"))
            for screen in both(state) {
                let faces = try XCTUnwrap(screen.faces)
                XCTAssertEqual(faces.credit, credit)
                XCTAssertTrue(faces.creditOpensInApp)
                let line = FacesView.Caption.linked(try XCTUnwrap(faces.caption), faces.credit, faces.creditURL)
                XCTAssertEqual(line.runs.compactMap(\.link), [expected])
                var presented: [URL] = []
                _ = FacesView.Caption(faces: faces).openCredit(try XCTUnwrap(line.runs.compactMap(\.link).first)) { presented.append($0) }
                XCTAssertEqual(presented, [expected])
            }
        }
        state.picked = nil
        state.face = KeptProof.Face(code: "glass-white", name: "海棠花玻璃・白", credit: "@alice.old", creditURL: nil)
        for screen in both(state) {
            XCTAssertEqual(screen.faces?.credit, "@alice")
        }
    }

    /// Not chosen: it stays and says why, and goes on with the card's own when it is pressed again.
    func testAFaceThatWasNotChosenIsSaidAboveTheButton() throws {
        let use = Button(label: copy("app_sign.face_use"), action: .useFirstFace)
        var state = try state()
        XCTAssertEqual(screens.firstFace(state).faces?.failed, [])
        state.expired = true
        var screen = screens.firstFace(state)
        XCTAssertEqual(screen.faces?.failed, [copy("faces.expired")])
        XCTAssertTrue(screen.texts.contains(copy("faces.expired")))
        XCTAssertEqual(screen.buttons, [use])
        // For any other reason: that it was not, the server's code, and the request's ID when it gave one.
        state.expired = false
        for (requestID, said) in [("5d0b7e3a9c2f4e61", [copy("stops.request_id", ["request_id": "5d0b7e3a9c2f4e61"])]), (nil, [])] as [(String?, [String])] {
            state.failure = ("rate_limited", requestID)
            screen = screens.firstFace(state)
            XCTAssertEqual(screen.faces?.failed, [copy("app_faces.not_changed"), "rate_limited"] + said)
            XCTAssertEqual(screen.buttons, [use])
            // The card its own again.
            XCTAssertEqual(screen.faces?.image, Data([1]))
            XCTAssertEqual(screen.faces?.tiles.map(\.picked), [false, false, true])
            // The page of faces of the home screen says the failure alone.
            XCTAssertEqual(screens.facesPage(state).faces?.failed, ["rate_limited"] + said)
        }
    }

    /// No list: the card, the one sentence, and the button all the same.
    func testWithoutAListTheFirstFaceGoesOnWithTheCardsOwn() throws {
        var state = try state()
        state.list = nil
        // Asked for and not here yet: nothing said.
        XCTAssertNil(screens.firstFace(state).faces?.unavailable)
        state.listFailed = true
        let screen = screens.firstFace(state)
        XCTAssertEqual(screen.faces?.unavailable, copy("faces.unavailable"))
        XCTAssertTrue(screen.texts.contains(copy("faces.unavailable")))
        XCTAssertEqual(screen.faces?.image, Data([1]))
        XCTAssertEqual(screen.faces?.categories, [])
        XCTAssertEqual(screen.faces?.pages, [])
        XCTAssertEqual(screen.faces?.tiles, [])
        XCTAssertEqual(screen.buttons, [Button(label: copy("app_sign.face_use"), action: .useFirstFace)])
    }

    /// The card's face is no longer in the list (its offering stopped, #1690): both screens say, before it is changed away, that
    /// it cannot be chosen back. Not before the list came, not when it could not be had, and not for the face the server draws.
    func testAFaceNoLongerListedIsSaidBeforeItIsChangedAway() throws {
        var state = try state()
        XCTAssertNil(screens.facesPage(state).faces?.currentStopped, "the card's face is listed")
        state.face = Self.frog
        state.currentStopped = true
        for screen in [screens.facesPage(state), screens.firstFace(state)] {
            XCTAssertEqual(screen.faces?.currentStopped, copy("faces.current_stopped"))
            XCTAssertTrue(screen.texts.contains(copy("faces.current_stopped")))
            // The card keeps it, with its own name; it is no tile, so marked as in use nowhere.
            XCTAssertEqual(screen.faces?.caption, "雨蛙\u{3000}@alice")
            XCTAssertFalse(screen.faces?.tiles.contains { $0.code == "rain-frog" || $0.badge != nil } ?? true)
        }
        // Pressing another face keeps the sentence: it is about the card's face, which the button would change.
        state.picked = "glass-night"
        XCTAssertEqual(screens.facesPage(state).faces?.currentStopped, copy("faces.current_stopped"))
        state.picked = nil
        state.list = nil
        state.currentStopped = false
        XCTAssertNil(screens.facesPage(state).faces?.currentStopped, "the list is still asked for")
        state.listFailed = true
        XCTAssertNil(screens.facesPage(state).faces?.currentStopped, "the list could not be had")
        XCTAssertEqual(screens.facesPage(state).faces?.unavailable, copy("faces.unavailable"))
        state = try self.state()
        state.face = nil
        XCTAssertNil(screens.facesPage(state).faces?.currentStopped, "the face the server draws itself")
    }

    /// The permit's time over with the screen up: the faces can be looked at still, and the button says why not once it is pressed.
    func testWithoutAPermitTheFirstFaceIsAsWithOne() throws {
        XCTAssertEqual(screens.firstFace(try state(permit: false)), screens.firstFace(try state()))
    }

    // MARK: The page of faces

    func testThePageIsTheServersCategoriesTheFirstChosen() throws {
        var state = try state()
        let screen = screens.facesPage(state)
        let faces = try XCTUnwrap(screen.faces)
        XCTAssertEqual(faces.title, "卡面")
        XCTAssertEqual(faces.categories.map(\.label), ["海棠花玻璃", "台灣的動物"])
        XCTAssertEqual(faces.categories.map(\.action), [.faceCategory("glass"), .faceCategory("animals")])
        XCTAssertEqual(faces.category, 0)
        XCTAssertEqual(faces.tiles.map(\.code), ["glass-white", "glass-night", "black-bear"])
        state.category = "animals"
        XCTAssertEqual(screens.facesPage(state).faces?.tiles.map(\.code), ["black-bear"])
        XCTAssertEqual(screens.facesPage(state).faces?.category, 1)
    }

    /// Slid sideways, the list is at the next category: the pages slid between have the faces that choosing each category gives, in
    /// the order of the tabs, and the card and the face pressed are the same on each (#1015).
    func testSlidingTheListGivesWhatChoosingACategoryGives() throws {
        var state = try state()
        state.picked = "black-bear"
        state.face = nil
        state.preview = Data([2])
        let first = try XCTUnwrap(screens.facesPage(state).faces)
        XCTAssertEqual(first.pages.count, first.categories.count)
        for (index, category) in first.categories.enumerated() {
            guard case .faceCategory(let code) = category.action else { return XCTFail("\(category)") }
            state.category = code
            for screen in both(state) {
                let faces = try XCTUnwrap(screen.faces)
                XCTAssertEqual(faces.category, index)
                XCTAssertEqual(faces.tiles, first.pages[index], code)
                XCTAssertEqual(faces.pages, first.pages, code)
                XCTAssertEqual(faces.image, Data([2]), code)
                XCTAssertEqual(faces.caption, first.caption, code)
                // In both categories: marked in both.
                XCTAssertEqual(faces.tiles.filter(\.picked).map(\.code), ["black-bear"], code)
            }
        }
    }

    func testWithAPermitTheFacePreviewedCanBeChosenOrNot() throws {
        var state = try state()
        var screen = screens.facesPage(state)
        XCTAssertEqual(screen.buttons.map(\.label), ["上一步", "換成這一張"])
        XCTAssertEqual(screen.buttons.map(\.action), [.back, .chooseFace])
        XCTAssertNil(screen.faces?.above)
        XCTAssertEqual(screen.buttons.map(\.enabled), [true, false], "nothing but the card's own")
        state.picked = "glass-white"
        screen = screens.facesPage(state)
        XCTAssertEqual(screen.buttons.map(\.enabled), [true, true])
        // 使用中 stays on the card's face while another is previewed.
        XCTAssertEqual(screen.faces?.tiles.map(\.badge), [nil, nil, "使用中"])
        XCTAssertEqual(screen.faces?.tiles.map(\.picked), [true, false, false])
        state.goingOn = true
        screen = screens.facesPage(state)
        XCTAssertEqual(screen.buttons.map(\.label), ["上一步", copy("common.working")])
        XCTAssertEqual(screen.buttons.map(\.enabled), [false, false])
        // The card's face not in the list: on none.
        state.face = nil
        XCTAssertEqual(screens.facesPage(state).faces?.tiles.compactMap(\.badge), [])
    }

    func testGoingOnBeforeTheServerHasTheFaceTheButtonSaysSo() throws {
        var state = try state()
        state.goingOn = true
        XCTAssertEqual(screens.firstFace(state).buttons, [Button(label: copy("common.working"), action: .useFirstFace, enabled: false)])
    }

    func testAPreviewThatDidNotComeIsNotWaitedFor() throws {
        var state = try state()
        state.picked = "glass-night"
        state.previewLost = true
        let faces = try XCTUnwrap(screens.firstFace(state).faces)
        XCTAssertFalse(faces.loading)
        XCTAssertNil(faces.image, "nor the card with another face")
    }

    func testWithoutAPermitTheButtonSaysTheIslandProofIsUpdatedFirst() throws {
        var state = try state(permit: false)
        var screen = screens.facesPage(state)
        XCTAssertNil(screen.faces?.above, "what else the update changes is said on its screens, not here (#902)")
        XCTAssertEqual(screen.buttons.map(\.label), [copy("common.back"), copy("app_faces.use_after_check")])
        // Nothing but the card's own face picked: nothing to read the card for.
        XCTAssertEqual(screen.buttons.last?.enabled, false)
        state.picked = "glass-white"
        screen = screens.facesPage(state)
        XCTAssertEqual(screen.buttons.last?.enabled, true)
        // Fewer records today than the limit: as before.
        state.today = (2, 3)
        XCTAssertNil(screens.facesPage(state).faces?.above)
    }

    /// The page of faces and 選一張卡面 with eight faces and four categories, another than the card's previewed.
    private func eightFaces(image: Data, permit: Bool) throws -> Screens.FaceState {
        // The card of the link preview: a thumbnail has the card's shape.
        let preview = try XCTUnwrap(UIImage(data: try Repository.data("design/screens/proof-og-image.png"))?.cgImage)
        let thumbnail = try XCTUnwrap(preview.cropping(to: InterimCard.Place.recent.card).flatMap { UIImage(cgImage: $0).pngData() })
        let codes = (1...8).map { "face-\($0)" }
        let faces = codes.enumerated().map { index, code in
            let designer = code == "face-2"
            let credit = designer ? "測試設計師" : "島民證明"
            return #"{"code":"\#(code)","name":"台灣百合・\#(index + 1)","credit":"\#(credit)","credit_url":null,"thumbnail":"\#(Self.thumb("a"))","designer_sees_use":\#(designer)}"#
        }
        let body = #"{"faces":[\#(faces.joined(separator: ","))],"categories":[{"code":"hot","name":"熱門","faces":[\#(codes.map { "\"\($0)\"" }.joined(separator: ","))]},{"code":"glass","name":"海棠花玻璃","faces":["face-1"]},{"code":"animals","name":"台灣的動物","faces":["face-2"]},{"code":"taiwan","name":"台灣","faces":["face-3"]}],"row":[]}"#
        var state = Screens.FaceState(image: image, face: KeptProof.Face(code: "face-1", name: "台灣百合・1", credit: "島民證明", creditURL: nil), account: "@alice")
        state.list = try XCTUnwrap(FaceList(Data(body.utf8)))
        state.thumbnails = Dictionary(uniqueKeysWithValues: codes.map { ($0, thumbnail) })
        state.permit = permit
        // Another face previewed: 使用中 stays on the card's.
        state.picked = "face-2"
        state.preview = state.image
        return state
    }

    /// 選一張卡面 with its place in the card proof, as the model puts it there.
    private func firstFace(_ state: Screens.FaceState) -> Screen {
        var route = Route(.get)
        (route.outcome, route.had) = (.changed, false)
        var screen = screens.firstFace(state)
        screen.place = route.place(of: screen.step)
        return screen
    }

    private func view(_ screen: Screen) -> ScreenView {
        ScreenView(screen: screen, copy: copy, pinText: .constant(""), perform: { _ in }, type: { _, _ in })
    }

    /// The page on a phone 390 points wide and 844 tall, less its status bar and home indicator (47 and 34 points): with a
    /// permit, and without one; and 選一張卡面, on the smallest phone too (375 by 667, less its status bar). Pictures for a person to
    /// look at (#902): how many faces the page shows when it opens.
    func testThePageOfFacesAsTheAppDrawsItOnAPhone390Wide() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let image = try Repository.data("design/screens/proof-og-image.png")
        let first = firstFace(try eightFaces(image: image, permit: true))
        XCTAssertEqual(first.place, Route.Place(step: 5, of: 6))
        for (name, screen, size) in [
            ("app-faces-phone", screens.facesPage(try eightFaces(image: image, permit: true)), CGSize(width: 390, height: 844 - 47 - 34)),
            ("app-faces-update-phone", screens.facesPage(try eightFaces(image: image, permit: false)), CGSize(width: 390, height: 844 - 47 - 34)),
            ("card-proof-app-6-faces-phone", first, CGSize(width: 390, height: 844 - 47 - 34)),
            ("card-proof-app-6-faces-small-phone", first, CGSize(width: 375, height: 667 - 20)),
        ] {
            XCTAssertTrue(screen.faces?.texts.contains(copy("faces.designer_notice")) == true)
            let drawn = await ScreensTests.draw(view(screen), width: size.width, height: size.height)
            try ScreensTests.save(try XCTUnwrap(drawn), as: name)
        }
    }

    /// The page of faces of a card whose face is no longer offered (#1692): the sentence where the list's failure would be,
    /// and no tile 使用中. A picture for a person to look at, as above.
    func testThePageOfAStoppedFaceAsTheAppDrawsIt() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        var state = try eightFaces(image: try Repository.data("design/screens/proof-og-image.png"), permit: true)
        state.face = Self.frog
        state.currentStopped = true
        state.picked = nil
        state.preview = nil
        let screen = screens.facesPage(state)
        XCTAssertEqual(screen.faces?.currentStopped, copy("faces.current_stopped"))
        XCTAssertFalse(screen.faces?.pages.joined().contains { $0.badge != nil } ?? true)
        let drawn = await ScreensTests.draw(view(screen), width: 390, height: 844 - 47 - 34)
        try ScreensTests.save(try XCTUnwrap(drawn), as: "app-faces-current-stopped-phone")
    }

    /// The card previewed is 300 points wide on both screens, whatever room the server's image has around it. On the smallest phone
    /// it may be smaller, for the list keeps a line of faces and half of the next (#1015).
    func testTheCardPreviewedIs300WideAndTheListKeepsALineAndAHalf() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        let state = try eightFaces(image: ScreensTests.onlyCard, permit: true)
        for (what, screen) in [("選一張卡面", firstFace(state)), ("卡面", screens.facesPage(state))] {
            for (size, smallest) in [(CGSize(width: 402, height: 874 - 62 - 34), false), (CGSize(width: 375, height: 667 - 20), true)] {
                var list = CGFloat(0)
                let drawn = await ScreensTests.draw(view(screen), width: size.width, height: size.height) { window in
                    list = Self.slidden(in: window)?.bounds.height ?? 0
                }
                let card = ScreensTests.cardWidth(in: try XCTUnwrap(drawn))
                // A face is half the width, less the margins and the room between two; its name under it, then half of the next.
                let tile = (size.width - 2 * 20 - 12) / 2 / FacesView.cardAspect
                XCTAssertGreaterThanOrEqual(list, 1.5 * tile, "\(what), \(size)")
                if smallest {
                    XCTAssertGreaterThan(card, 150, "\(what), \(size)")
                    XCTAssertLessThanOrEqual(card, 301, "\(what), \(size)")
                } else {
                    XCTAssertEqual(card, 300, accuracy: 2, "\(what), \(size)")
                }
            }
        }
    }

    /// The pages slid sideways in `view`.
    private static func slidden(in view: UIView) -> UIScrollView? {
        ScreensTests.scrollView(in: view) { $0.isPagingEnabled }
    }

    func testTheSmallPhonesPreviewIsLegibleAtAccessibilityLarge() async throws {
        guard #available(iOS 17.0, *) else { throw XCTSkip("requires hosted Dynamic Type overrides") }
        let screen = firstFace(try eightFaces(image: ScreensTests.onlyCard, permit: true))
        var listHeight: CGFloat = 0
        let drawn = await ScreensTests.draw(view(screen), width: 375, height: 647, settle: 300_000_000, textSize: .accessibilityLarge) { window in
            listHeight = Self.slidden(in: window)?.bounds.height ?? 0
        }
        XCTAssertGreaterThanOrEqual(ScreensTests.cardWidth(in: try XCTUnwrap(drawn)), 159)
        XCTAssertGreaterThanOrEqual(listHeight, 44)
    }

    func testAFaceChoiceCanStillBeRetriedOnTheSmallPhoneAtAccessibilityLarge() async throws {
        guard #available(iOS 17.0, *) else { throw XCTSkip("requires hosted Dynamic Type overrides") }
        var state = try eightFaces(image: ScreensTests.onlyCard, permit: true)
        state.failure = ("rate_limited", "5d0b7e3a9c2f4e61")
        let screen = firstFace(state)
        let drawn = await ScreensTests.draw(view(screen), width: 375, height: 647, settle: 300_000_000, textSize: .accessibilityLarge) { window in
            if let page = ScreensTests.scrollView(in: window, where: { $0.bounds.height > 320 && $0.contentSize.height > $0.bounds.height }) {
                page.contentOffset.y = page.contentSize.height - page.bounds.height
                window.layoutIfNeeded()
            }
        }
        let image = try XCTUnwrap(drawn?.cgImage)
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["zh-Hant"]
        try VNImageRequestHandler(cgImage: image).perform([request])
        let rendered = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        XCTAssertTrue(rendered.contains(copy("app_sign.face_use")), "\(rendered)")
    }

    /// A thumbnail of another shape than the card's does not stretch its tile: the columns stay where they are.
    @MainActor
    func testATileIsAsWideAsItsColumnWhateverThePicture() throws {
        func size(_ picture: CGSize?) -> CGSize {
            let data = picture.map { size in UIGraphicsImageRenderer(size: size).pngData { $0.fill(CGRect(origin: .zero, size: size)) } }
            let tile = FaceTile(code: "a", name: "甲", thumbnail: data, picked: false, action: .pickFace("a"))
            return UIHostingController(rootView: FacesView.Tile(tile: tile) { _ in }).sizeThatFits(in: CGSize(width: 170, height: 1000))
        }
        let empty = size(nil)
        XCTAssertEqual(empty.width, 170, accuracy: 0.5)
        for picture in [CGSize(width: 360, height: 227), CGSize(width: 1200, height: 630), CGSize(width: 200, height: 600)] {
            XCTAssertEqual(size(picture).width, empty.width, accuracy: 0.5, "\(picture)")
            XCTAssertEqual(size(picture).height, empty.height, accuracy: 0.5, "\(picture)")
        }
    }

    /// The face shown has a frame in --you with white between it and the picture, on a dark picture and a light one, and takes
    /// no more room than the others; 使用中 is dark on white on both (#2046).
    func testTheFrameOfTheFaceShownIsSeenOnAnyPictureAndMovesNothing() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        for (what, colour) in [("dark", UIColor.black), ("light", UIColor.white)] {
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let data = UIGraphicsImageRenderer(size: CGSize(width: 360, height: 227), format: format).pngData { context in
                colour.setFill()
                context.fill(CGRect(x: 0, y: 0, width: 360, height: 227))
            }
            func tile(_ picked: Bool) -> FacesView.Tile {
                FacesView.Tile(tile: FaceTile(code: "a", name: "甲", thumbnail: data, picked: picked, action: .pickFace("a"), badge: copy("faces.in_use"))) { _ in }
            }
            let room = CGSize(width: 170, height: 1000)
            XCTAssertEqual(UIHostingController(rootView: tile(true)).sizeThatFits(in: room), UIHostingController(rootView: tile(false)).sizeThatFits(in: room), what)
            let drawn = await ScreensTests.draw(tile(true).padding(10), width: 190, height: nil, settle: 300_000_000)
            let picture = try XCTUnwrap(drawn)
            // Across the left edge, below the badge, where the picture starts at 10: the frame, white, the picture.
            let edge = try Self.pixels(picture, y: 80)
            let frame = try XCTUnwrap(edge.prefix(10).firstIndex { $0[0] > 170 && $0[1] < 60 && $0[2] < 100 }, what)
            XCTAssertTrue(edge[(frame + 1)...10].contains { $0.allSatisfy { $0 > 225 } }, "\(what), white inside the frame")
            // The badge, 6 from the corner of the picture: ink words on white.
            let badge = try (18..<34).flatMap { try Self.pixels(picture, y: $0)[20..<60] }
            XCTAssertTrue(badge.contains { $0.allSatisfy { $0 > 240 } }, "\(what), the badge's ground")
            XCTAssertTrue(badge.contains { $0.allSatisfy { $0 < 90 } }, "\(what), the badge's words")
        }
    }

    /// The line `y` of a picture of one pixel a point: red, green and blue of each, in sRGB.
    private static func pixels(_ picture: UIImage, y: Int) throws -> [[UInt8]] {
        let image = try XCTUnwrap(picture.cgImage)
        var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
        let context = try XCTUnwrap(CGContext(
            data: &bytes, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return (0..<image.width).map { x in Array(bytes[((y * image.width + x) * 4)...].prefix(3)) }
    }

    /// A category out of sight that is chosen as the page opens, as by a link, is scrolled into sight (#2046).
    func testTheCategoryChosenAsThePageOpensIsInSight() async throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("pictures are drawn on iOS 16.4 or later") }
        var state = try eightFaces(image: ScreensTests.onlyCard, permit: true)
        for (category, scrolled) in [("hot", false), ("taiwan", true)] {
            state.category = category
            var offset: CGFloat?
            // Narrower than any phone: the four categories do not fit.
            _ = await ScreensTests.draw(view(firstFace(state)), width: 280, height: 760, settle: 500_000_000) { window in
                offset = ScreensTests.scrollView(in: window) { !$0.isPagingEnabled && $0.bounds.height < 60 && $0.contentSize.width > $0.bounds.width }?.contentOffset.x
            }
            XCTAssertEqual(try XCTUnwrap(offset) > 0, scrolled, category)
        }
    }

    /// The edge of the screen cuts a category's word when they do not all fit, so that the line is seen to go on (#2046).
    func testTheNextCategoryIsCutByTheEdgeOfTheScreen() {
        // 熱門, 新上架, 限定 and the designers' at 16 points; every word with 6 beside it, the first at the margin of 20.
        let words: [CGFloat] = [32, 48, 32, 32, 32, 32, 32, 80, 48]
        for width in [CGFloat(375), 390, 393, 402, 430, 440] {
            let gap = FacesView.Tabs.gap(words, across: width)
            var left: CGFloat = 20
            let cut = words.contains { word in
                defer { left += word + 12 + gap }
                return left + word * 0.25 <= width && width <= left + word * 0.75
            }
            XCTAssertTrue(cut, "\(width), \(gap)")
        }
        XCTAssertEqual(FacesView.Tabs.gap([32, 48], across: 390), 20, "they fit")
    }

    func testAtTheLimitOfADayThePageSaysTomorrowBeforeTheCardIsRead() throws {
        var state = try state(permit: false)
        state.picked = "glass-white"
        state.today = (3, 3)
        let screen = screens.facesPage(state)
        XCTAssertEqual(screen.faces?.above, "這張島民證明今天已經簽署 3 次，明天才能換卡面。")
        XCTAssertEqual(screen.faces?.aboveStops, true)
        XCTAssertEqual(screen.buttons.last?.enabled, false)
    }

    func testTheHomeScreensFirstRowOpensThePage() {
        let kept = KeptProof(shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06", face: Self.bear)
        let screen = screens.home(kept, Screens.HomeState(today: Day(iso: "2026-11-20")!))
        guard case .kept(let home) = screen.home else { return XCTFail("the kept card") }
        XCTAssertEqual(home.rows.first?.button, Button(label: "換一張卡面", action: .allFaces))
    }

    // MARK: From the home screen, with the model

    /// The faces' requests, answered from memory, and what was asked. On the main actor: the app asks for several
    /// thumbnails at a time, and `asked` written from several threads at once crashed the tests (#880).
    @MainActor
    final class Faces: FaceBackend {
        var asked: [String] = []
        var list = FacesTests.listBody
        var limitedList: Data?
        var askedForLimited = false
        var limitedFailure = BackendFailure(code: "http_404", requestID: nil, status: 404)
        /// A preview asked for waits until `held` is resumed.
        var holdsPreviews = false
        /// The card as the server draws it with a face; by default no picture at all, the face's code.
        var preview: (String) -> Data = { Data($0.utf8) }
        var held: CheckedContinuation<Void, Never>?
        var previewsAnswered = 0
        var thumbnailImage = Data([0x89, 0x50])

        func faces() async throws -> Data {
            asked.append("faces")
            return list
        }

        func limitedFaces() async throws -> Data {
            askedForLimited = true
            guard let limitedList else { throw limitedFailure }
            return limitedList
        }

        func thumbnail(_ path: String) async throws -> Data {
            asked.append("thumbnail")
            return thumbnailImage
        }

        func facePreview(shortID: String, face: String) async throws -> Data {
            asked.append("face-preview \(shortID) \(face)")
            if holdsPreviews { await withCheckedContinuation { held = $0 } }
            previewsAnswered += 1
            return preview(face)
        }

        /// How `card-face` fails, when it does.
        var chooseFails: BackendFailure?
        /// What happens while `card-face` is on its way.
        var onChoose: () -> Void = {}

        func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String? {
            // The body's keys, as HTTPBackend sends them.
            asked.append(card == nil ? "card-face permit=\(permit) face=\(face)" : "card-face \(face)")
            onChoose()
            if let chooseFails { throw chooseFails }
            return "fedcba987654"
        }
    }

    @MainActor
    final class Pages: CardPageBackend {
        var proofsToday: Int
        var asked: [String] = []

        /// The server has no such card any more.
        var gone = false
        /// What the server says the card's image is, and the image; asked for, it waits while `holdsImage`.
        var version = "0123456789ab"
        var image = Data([7])
        var holdsImage = false
        /// The face the server says the card is drawn with now (`NSNull`: the one it draws itself).
        var face: Any = FacesTests.bearAnswer
        /// The phone is offline: `card-page` fails; `card-image` too, or that alone.
        var offline = false
        var imageFails = false

        init(proofsToday: Int) { self.proofsToday = proofsToday }

        func cardPage(shortID: String) async throws -> Data {
            asked.append("card-page \(shortID)")
            if gone { throw BackendFailure(code: "proof_unknown", requestID: nil) }
            if offline { throw BackendFailure(code: "network", requestID: nil) }
            let card: [String: Any] = [
                "account": "alice", "ordinal": 128, "last_card_proof": "2026-11-20", "face": face,
                "card_image_version": version, "proofs_today": proofsToday]
            return try JSONSerialization.data(withJSONObject: ["cards": [card], "daily_limit": 3])
        }

        func cardImage(shortID: String, ordinal: Int) async throws -> Data {
            asked.append("card-image")
            if offline || imageFails { throw BackendFailure(code: "network", requestID: nil) }
            while holdsImage { try await Task.sleep(nanoseconds: 10_000_000) }
            return image
        }
    }

    private final class NoBackend: Backend {
        var failure = BackendFailure(code: "network", requestID: nil)

        func config(start: Bool) async throws -> Data { throw failure }
        func crlIndex() async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func crl(sha256: String) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func cardState(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func challenge() async throws -> String { throw BackendFailure(code: "network", requestID: nil) }
        func submit(_ body: Data) async throws -> Data { throw BackendFailure(code: "network", requestID: nil) }
        func count(_ body: Data) async {}
    }

    /// The phone's clock in the tests of the kept permit.
    @MainActor
    final class Clock {
        var now = Date(timeIntervalSince1970: 1_800_000_000)
    }

    static let permit = KeptProof.Permit(text: "2.138.1795327200.1803139200.6a6a", expires: 1_803_139_200)

    private func model(_ faces: FaceBackend, _ pages: Pages, _ backend: NoBackend = NoBackend(), store: MemoryKeptProofStore? = nil, clock: Clock? = nil, kept: KeptProofs? = nil) -> CardProofModel {
        let kept = kept ?? KeptProofs(
            store: store ?? MemoryKeptProofStore(KeptProof(
                shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06",
                face: Self.bear, cardImageVersion: "0123456789ab", cardImage: Data([7]), cardImageOf: "0123456789ab")),
            backend: pages)
        return CardProofModel(CardProofModel.Dependencies(
            flow: CardProofFlow.Dependencies(
                proofLog: .test, backend: backend,
                card: NoCardReader(), clock: { clock?.now ?? Date() }, crlNumbers: MemoryCRLNumbers(),
                openSession: { try DeviceCore.Session(.test) }, proofFiles: BundledFile.proofFiles(for:)),
            copy: copy, appCopy: appCopy,
            reminders: Reminders(store: MemoryReminderStore(), notifier: FakeNotifier(), clock: Date.init, calendar: .current),
            openSchedule: {}, openSettings: {}, site: URL(string: "https://test.invalid")!,
            open: { _ in }, copyText: { _ in }, share: { _ in },
            kept: kept, faces: faces))
    }

    private func until(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<300 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(condition(), what)
    }

    func testTheHomePickerShowsOnlyLimitedFacesTheKeptOrdinalCanChoose() async throws {
        for (ordinal, expected) in [(128, ["chishima"]), (129, []), (nil, [])] as [(Int?, [String])] {
            let faces = Faces()
            faces.limitedList = Self.limitedListBody
            let pages = Pages(proofsToday: 1)
            pages.offline = true
            let store = MemoryKeptProofStore(KeptProof(
                shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: ordinal,
                lastCardProof: "2026-11-06", face: Self.bear, facePermit: Self.permit))
            let model = model(faces, pages, store: store, clock: Clock())
            model.perform(.allFaces)
            // Both lists: the regular one's first page has the three faces, wherever 限定 sits among the tabs.
            try await until("both lists") {
                model.screen.faces?.pages.contains { $0.count == 3 } == true && faces.askedForLimited
            }
            if !expected.isEmpty {
                try await until("the limited category") { model.screen.faces?.categories.count == 3 }
            }
            let picker = try XCTUnwrap(model.screen.faces)
            let limited = picker.categories.firstIndex { $0.label == copy("faces.limited") }
            XCTAssertEqual(limited.map { picker.pages[$0].map(\.code) } ?? [], expected)
            XCTAssertEqual(picker.pages.flatMap { $0.map(\.code) }.filter { $0 == "chishima" }, expected)
        }
    }

    func testTheLimitedCategoryComesAfterPopularAndNewListingsAndBeforeTheRest() throws {
        let face = { (code: String) in FaceList.Face(code: code, name: code, credit: "島民證明", thumbnail: Self.thumb("a")) }
        let category = { (code: String) in FaceList.Category(code: code, name: code, faces: ["black-bear"]) }
        let limited = try XCTUnwrap(FaceList(Self.limitedListBody, limited: true)).faces
        for (codes, expected) in [
            (["popular", "new-listings", "glass"], ["popular", "new-listings", FaceList.limitedCategory, "glass"]),
            (["popular", "glass"], ["popular", FaceList.limitedCategory, "glass"]),
            (["new-listings", "glass"], ["new-listings", FaceList.limitedCategory, "glass"]),
            (["glass", "animals"], [FaceList.limitedCategory, "glass", "animals"]),
            (["popular", "new-listings"], ["popular", "new-listings", FaceList.limitedCategory]),
        ] {
            let list = FaceList(faces: [face("black-bear")], categories: codes.map(category))
            XCTAssertEqual(list.includingLimited(limited, ordinal: 1).categories.map(\.code), expected)
        }
    }

    /// The general list with the server's own categories first, as the site lists them.
    static let listWithServerCategories = Data(#"""
    {"faces":[
      {"code":"black-bear","name":"台灣黑熊","credit":"島民證明","thumbnail":"\#(thumb("a"))"},
      {"code":"glass-white","name":"海棠花玻璃・白","credit":"島民證明","thumbnail":"\#(thumb("c"))"}
    ],
    "categories":[
      {"code":"popular","name":"熱門","faces":["glass-white","black-bear"]},
      {"code":"new-listings","name":"新上架","faces":["black-bear"]},
      {"code":"glass","name":"海棠花玻璃","faces":["glass-white"]}
    ]}
    """#.utf8)

    func testEachLimitedFaceSaysUpToWhichOrdinalUnderItsName() async throws {
        let faces = Faces()
        faces.list = Self.listWithServerCategories
        faces.thumbnailImage = UIGraphicsImageRenderer(size: CGSize(width: 360, height: 227)).pngData { context in
            UIColor.systemTeal.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 360, height: 227))
        }
        faces.limitedList = Data(#"""
        {"faces":[
          {"code":"chishima","name":"千島醬","credit":"島民證明","thumbnail":"\#(Self.thumb("e"))","max_ordinal":1000},
          {"code":"earlier","name":"測試卡面","credit":"島民證明","thumbnail":"\#(Self.thumb("f"))","max_ordinal":128}
        ]}
        """#.utf8)
        let pages = Pages(proofsToday: 1)
        pages.offline = true
        let store = MemoryKeptProofStore(KeptProof(
            shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 7,
            lastCardProof: "2026-11-06", face: Self.bear, facePermit: Self.permit))
        let model = model(faces, pages, store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the limited category") { model.screen.faces?.categories.count == 4 }
        let picker = try XCTUnwrap(model.screen.faces)
        let limits = [copy("faces.limited_badge", ["limit": "1,000"]), copy("faces.limited_badge", ["limit": "128"])]
        XCTAssertEqual(limits.first, "前 1,000 張限定")
        XCTAssertEqual(picker.categories.map(\.label), ["熱門", "新上架", copy("faces.limited"), "海棠花玻璃"])
        XCTAssertEqual(picker.pages.map { $0.map(\.limit) }, [[nil, nil], [nil], limits, [nil]])
        let takesScreenshots = ProcessInfo.processInfo.environment["IAMREAL_LIMITED_FACE_SCREENSHOTS"] == "1"
        if takesScreenshots { await Snapshot.save(model, as: "limited-faces-order") }
        model.perform(picker.categories[2].action)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), ["chishima", "earlier"])
        XCTAssertEqual(model.screen.faces?.texts.filter(limits.contains), limits)
        if takesScreenshots {
            await Snapshot.save(model, as: "limited-faces-badge")
            Snapshot.clear()
        }
    }

    func testTheHomePickerCanChooseALimitedFaceAndKeepsTheCurrentFaceOnRejection() async throws {
        let faces = Faces()
        faces.limitedList = Self.limitedListBody
        let pages = Pages(proofsToday: 1)
        pages.offline = true
        let store = MemoryKeptProofStore(KeptProof(
            shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128,
            lastCardProof: "2026-11-06", face: Self.bear, facePermit: Self.permit))
        let model = model(faces, pages, store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the limited category") { model.screen.faces?.categories.count == 3 }
        model.perform(try XCTUnwrap(model.screen.faces?.categories.first { $0.label == copy("faces.limited") }?.action))
        let tile = try XCTUnwrap(model.screen.faces?.tiles.first)
        XCTAssertEqual(tile.code, "chishima")
        model.perform(tile.action)
        try await until("the limited preview") { model.screen.faces?.image == Data("chishima".utf8) }
        faces.chooseFails = BackendFailure(code: "not_eligible", requestID: nil, status: 400)
        model.perform(.chooseFace)
        try await until("the usual failure message") { model.screen.faces?.failed == [self.copy("app_faces.not_changed")] }
        XCTAssertEqual(store.proof?.face, Self.bear)
        XCTAssertEqual(model.screen.faces?.caption, "台灣黑熊\u{3000}島民證明")

        faces.chooseFails = nil
        model.perform(tile.action)
        model.perform(.chooseFace)
        try await until("returning home with the selected face") { model.screen.home != nil }
        XCTAssertEqual(store.proof?.face?.code, "chishima")
        XCTAssertEqual(faces.asked.filter { $0.hasPrefix("card-face") },
                       Array(repeating: "card-face permit=\(Self.permit.text) face=chishima", count: 2))
    }

    func testAnUnavailableLimitedListLeavesTheRegularPickerUsable() async throws {
        let faces = Faces()
        let model = model(faces, Pages(proofsToday: 1))
        model.perform(.allFaces)
        try await until("the regular list despite the missing limited list") {
            faces.askedForLimited && model.screen.faces?.tiles.count == 3
        }
        XCTAssertEqual(model.screen.faces?.categories.map(\.label), ["海棠花玻璃", "台灣的動物"])
        XCTAssertNil(model.screen.faces?.unavailable)
        model.perform(.pickFace("glass-white"))
        try await until("the regular preview") { model.screen.faces?.image == Data("glass-white".utf8) }
    }

    func testTheCurrentLimitedFaceIsNotReportedStoppedWhenItsOfferingIsUnknown() async throws {
        let faces = Faces()
        faces.limitedFailure = BackendFailure(code: "network", requestID: nil)
        let pages = Pages(proofsToday: 1)
        pages.offline = true
        let current = KeptProof.Face(code: "chishima", name: "千島醬", credit: "島民證明", creditURL: nil)
        let store = MemoryKeptProofStore(KeptProof(
            shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: nil,
            lastCardProof: "2026-11-06", face: current))
        let clock = Clock()
        let model = model(faces, pages, store: store, clock: clock)
        model.perform(.allFaces)
        try await until("the general catalog") { faces.askedForLimited && model.screen.faces?.tiles.count == 3 }
        XCTAssertNil(model.screen.faces?.currentStopped)
        model.perform(.back)

        clock.now.addTimeInterval(FacePictures.listLifetime + 1)
        faces.limitedList = Self.limitedListBody
        model.perform(.allFaces)
        try await until("the second catalog request") { faces.asked.filter { $0 == "faces" }.count == 2 }
        XCTAssertNil(model.screen.faces?.currentStopped)
        XCTAssertEqual(model.screen.faces?.categories.count, 2, "the ordinal is still unknown")
        model.perform(.back)

        clock.now.addTimeInterval(FacePictures.listLifetime + 1)
        faces.limitedList = Data(#"{"faces":[]}"#.utf8)
        model.perform(.allFaces)
        try await until("both lists confirm that it stopped being offered") {
            model.screen.faces?.currentStopped == self.copy("faces.current_stopped")
        }
    }

    func testFromTheHomeScreenThePageAsksTodayAndPreviewsWithoutChoosing() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let model = model(faces, pages)
        model.perform(.allFaces)
        XCTAssertNotNil(model.screen.faces)
        try await until("the list and the card's records today") { model.screen.faces?.tiles.count == 3 && pages.asked == ["card-page 7K2Q9FM4XD"] }
        XCTAssertNil(model.screen.faces?.above)
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
        model.perform(.pickFace("glass-white"))
        try await until("the preview") { model.screen.faces?.image == Data("glass-white".utf8) }
        XCTAssertEqual(model.screen.faces?.caption, "海棠花玻璃・白\u{3000}島民證明")
        XCTAssertEqual(model.screen.buttons.last?.enabled, true)
        // The short ID in the body of face-preview (HTTPBackend), never chosen without a card proof.
        XCTAssertTrue(faces.asked.contains("face-preview 7K2Q9FM4XD glass-white"))
        XCTAssertFalse(faces.asked.contains { $0.hasPrefix("card-face") })
        // The card's own face again: as it is, nothing to preview.
        model.perform(.pickFace("black-bear"))
        XCTAssertEqual(model.screen.faces?.image, Data([7]))
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
        // 上一步: the home screen, with nothing chosen, and its card is not put down.
        model.perform(.back)
        XCTAssertNotNil(model.screen.home)
        XCTAssertFalse(lands(model))
        XCTAssertNil(model.screen.faces)
        XCTAssertFalse(model.holdsFacePreviews)
    }

    func testAFaceLinkPreselectsTheListedFaceWithoutSendingProofData() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let model = model(faces, pages)
        let link = try XCTUnwrap(URL(string: "https://test-app.iamreal.tw/faces/glass-night"))
        await FaceLink.deliver(link, to: model.openFaceLink)
        let picker = try XCTUnwrap(model.screen.faces)
        XCTAssertEqual(picker.tiles.filter(\.picked).map(\.code), ["glass-night"])
        XCTAssertEqual(picker.caption, "海棠花玻璃・夜晚\u{3000}島民證明")
        XCTAssertEqual(picker.account, "@alice")
        XCTAssertTrue(pages.asked.isEmpty)
        XCTAssertFalse(faces.asked.contains { $0.hasPrefix("face-preview") || $0.hasPrefix("card-face") })
    }

    func testOtherLinksDoNotChangeTheScreenOrTheSelectedFace() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let model = model(faces, pages)
        let host = "https://test-app.iamreal.tw"
        let ignored = [
            "\(host)/threads/@alice", "\(host)/faces/@alice", "\(host)/faces/glass-night?account=alice",
            "\(host)/faces/glass-night?", "\(host)/faces/glass-night#alice", "\(host)/faces/glass-night/",
            "\(host)/faces/%67lass-night", "\(host)/faces/-glass", "\(host)/faces/glass-",
            "\(host)/faces/glass-nights", "\(host)/faces/GLASS", "\(host)/faces/none",
            "https://test.iamreal.tw/faces/glass-night", "https://test-app.iamreal.tw.example.com/faces/glass-night",
            "https://alice@test-app.iamreal.tw/faces/glass-night", "https://test-app.iamreal.tw:443/faces/glass-night",
            "http://test-app.iamreal.tw/faces/glass-night",
        ]
        let home = model.screen
        for address in ignored {
            await FaceLink.deliver(try XCTUnwrap(URL(string: address)), to: model.openFaceLink)
            XCTAssertEqual(model.screen, home, address)
        }
        await FaceLink.deliver(try XCTUnwrap(URL(string: "\(host)/faces/glass-night")), to: model.openFaceLink)
        let picker = try XCTUnwrap(model.screen.faces)
        for address in ignored {
            await FaceLink.deliver(try XCTUnwrap(URL(string: address)), to: model.openFaceLink)
            XCTAssertEqual(model.screen.faces?.caption, picker.caption, address)
            XCTAssertEqual(model.screen.faces?.account, picker.account, address)
            XCTAssertEqual(model.screen.faces?.tiles.filter(\.picked).map(\.code), ["glass-night"], address)
        }
        XCTAssertTrue(pages.asked.isEmpty)
    }

    func testADelistedFaceFromAnOlderListDoesNotOpenThePicker() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let clock = Clock()
        let model = model(faces, pages, clock: clock)
        let link = try XCTUnwrap(URL(string: "https://test-app.iamreal.tw/faces/glass-night"))
        await FaceLink.deliver(link, to: model.openFaceLink)
        XCTAssertEqual(model.screen.faces?.tiles.filter(\.picked).map(\.code), ["glass-night"])
        model.perform(.back)
        let home = model.screen
        clock.now.addTimeInterval(FacePictures.listLifetime + 1)
        faces.list = Data(#"{"faces":[]}"#.utf8)
        await FaceLink.deliver(link, to: model.openFaceLink)
        XCTAssertEqual(model.screen, home)
        XCTAssertTrue(pages.asked.isEmpty)
    }

    func testTheLimitIsCheckedOnlyWhenTheHolderTriesToUseTheLinkedFace() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 3)
        let model = model(faces, pages)
        let link = try XCTUnwrap(URL(string: "https://test-app.iamreal.tw/faces/glass-night"))
        await FaceLink.deliver(link, to: model.openFaceLink)
        XCTAssertTrue(pages.asked.isEmpty)
        model.perform(.useFace)
        try await until("the existing daily limit appears") { model.screen.faces?.aboveStops == true }
        XCTAssertEqual(pages.asked, ["card-page 7K2Q9FM4XD"])
        XCTAssertEqual(model.screen.step, .faces)
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
    }

    func testAFaceLinkCannotInterruptAProofThatIsStarting() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let model = model(faces, pages)
        let link = try XCTUnwrap(URL(string: "https://test-app.iamreal.tw/faces/glass-night"))
        model.perform(.start(.update))
        XCTAssertNotNil(model.work)
        await FaceLink.deliver(link, to: model.openFaceLink)
        XCTAssertTrue(faces.asked.isEmpty)
        XCTAssertNil(model.screen.faces)
    }

    /// The card of the home screen is put down as it comes up.
    private func lands(_ model: CardProofModel) -> Bool {
        if case .kept(let kept) = model.screen.home { return kept.lands } else { return false }
    }

    /// Another category, chosen or slid to: its faces, and the face pressed stays as it was, its preview too.
    func testAnotherCategoryLeavesThePreviewAsItIs() async throws {
        let faces = Faces()
        let model = model(faces, Pages(proofsToday: 1))
        // As the app opens the home screen.
        XCTAssertFalse(lands(model))
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        try await until("the preview") { model.screen.faces?.image == Data("glass-white".utf8) }
        let (caption, buttons) = (model.screen.faces?.caption, model.screen.buttons)
        let asked = faces.asked.filter { $0.hasPrefix("face-preview") }
        model.perform(.faceCategory("animals"))
        XCTAssertEqual(model.screen.faces?.category, 1)
        XCTAssertEqual(model.screen.faces?.tiles.map(\.code), ["black-bear"])
        XCTAssertEqual(model.screen.faces?.image, Data("glass-white".utf8))
        XCTAssertEqual(model.screen.faces?.caption, caption)
        XCTAssertEqual(model.screen.buttons, buttons)
        model.perform(.faceCategory("glass"))
        XCTAssertEqual(model.screen.faces?.tiles.map(\.picked), [true, false, false])
        XCTAssertEqual(faces.asked.filter { $0.hasPrefix("face-preview") }, asked, "nothing asked for again")
    }

    // MARK: With the permit the phone kept (#900, #902)

    private func keptWithPermit() -> MemoryKeptProofStore {
        MemoryKeptProofStore(KeptProof(
            shortID: "7K2Q9FM4XD", platform: "threads", account: "alice", ordinal: 128, lastCardProof: "2026-11-06",
            face: Self.bear, cardImageVersion: "0123456789ab", cardImage: Data([7]), cardImageOf: "0123456789ab", facePermit: Self.permit))
    }

    /// Three faces pressed, and 上一步: nothing is sent, not by the app leaving the front either, and the card is as it was (#1001).
    func testWithTheKeptPermitFacesArePreviewedAndLeft() async throws {
        let faces = Faces()
        let store = keptWithPermit()
        let model = model(faces, Pages(proofsToday: 1), store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        for code in ["glass-night", "glass-white", "glass-night"] { model.perform(.pickFace(code)) }
        try await until("the preview") { model.screen.faces?.image == Data("glass-night".utf8) }
        model.seen(.gone)
        model.seen(.front)
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [true, true])
        // Back to the one 使用中: the card, and nothing to choose.
        model.perform(.pickFace("black-bear"))
        XCTAssertEqual(model.screen.faces?.image, Data([7]))
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [true, false])
        model.perform(.chooseFace)
        model.perform(.pickFace("glass-white"))
        model.perform(.back)
        XCTAssertNotNil(model.screen.home)
        XCTAssertFalse(lands(model))
        XCTAssertFalse(faces.asked.contains { $0.hasPrefix("card-face") }, "\(faces.asked)")
        XCTAssertEqual(store.proof?.face?.code, "black-bear")
        XCTAssertEqual(store.proof?.cardImageVersion, "0123456789ab")
    }

    /// No card, no PIN: the permit and the face are all that is sent, and 換成這一張 is the home screen with the face.
    func testWithTheKeptPermitTheFacePreviewedIsChosenWithNoCard() async throws {
        let faces = Faces()
        let drawn = ScreensTests.onlyCard
        faces.preview = { _ in drawn }
        let pages = Pages(proofsToday: 3)
        let store = keptWithPermit()
        let model = model(faces, pages, store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
        XCTAssertNil(model.screen.faces?.above, "today's records are not asked for: no card is read")
        XCTAssertFalse(pages.asked.contains { $0.hasPrefix("card-page") })
        model.perform(.pickFace("glass-white"))
        XCTAssertEqual(model.screen.faces?.tiles.first { $0.code == "glass-white" }?.picked, true)
        try await until("the preview") { model.screen.faces?.image == drawn }
        model.perform(.chooseFace)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "進行中……"])
        try await until("the home screen") { model.screen.home != nil }
        XCTAssertEqual(faces.asked.filter { $0.hasPrefix("card-face") }, ["card-face permit=2.138.1795327200.1803139200.6a6a face=glass-white"])
        XCTAssertEqual(store.proof?.face?.code, "glass-white")
        XCTAssertEqual(store.proof?.cardImageVersion, "fedcba987654")
        XCTAssertEqual(store.proof?.facePermit, Self.permit, "good for the next face too")
        // The card is put down with its new face, once, as after a card proof (#1015); nothing else is said of it.
        guard case .kept(let home) = model.screen.home else { return XCTFail("the kept card") }
        XCTAssertTrue(home.lands)
        XCTAssertNil(home.finished)
        XCTAssertEqual(home.image, drawn)
        model.perform(.cardLanded)
        XCTAssertFalse(lands(model))
        model.perform(.allFaces)
        model.perform(.back)
        XCTAssertFalse(lands(model))
    }

    /// The card with its new face does not come: the home screen after 5 seconds, with no card put down, and not the one
    /// with the face before, which the phone still had. The image is shown once it is here, and nothing lands then (#1015).
    func testTheCardsImageDoesNotComeTheHomeScreenIsThereAfterFiveSeconds() async throws {
        let faces = Faces()
        // No preview to keep the card with, and no image of it.
        faces.holdsPreviews = true
        let pages = Pages(proofsToday: 1)
        (pages.version, pages.image, pages.holdsImage) = ("fedcba987654", ScreensTests.onlyCard, true)
        let store = keptWithPermit()
        // What the phone has can be put down: that it is not is for its version, not for its bytes.
        store.proof?.cardImage = ScreensTests.onlyCard + Data([0])
        let model = model(faces, pages, store: store, clock: Clock())
        guard case .kept(let before) = model.screen.home else { return XCTFail("the kept card") }
        XCTAssertNotNil(before.image)
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        let pressed = ProcessInfo.processInfo.systemUptime
        model.perform(.chooseFace)
        try await until("the image asked for") { pages.asked.contains("card-image") }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "進行中……"])
        for _ in 0..<800 where model.screen.home == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        let waited = ProcessInfo.processInfo.systemUptime - pressed
        XCTAssertGreaterThan(waited, 4.5)
        XCTAssertLessThan(waited, 7)
        guard case .kept(let home) = model.screen.home else { return XCTFail("the kept card") }
        XCTAssertFalse(home.lands)
        XCTAssertNil(home.image, "not the card with the face before")
        XCTAssertEqual(store.proof?.face?.code, "glass-white")
        pages.holdsImage = false
        try await until("the image") { if case .kept(let home) = model.screen.home { return home.image == pages.image } else { return false } }
        XCTAssertFalse(lands(model), "it came too late to be put down")
        faces.held?.resume()
        faces.held = nil
    }

    /// The card's image is of before the last record (kept so by an app closed before the new one came): not shown, not put down.
    func testAnImageOfAnEarlierVersionIsNotTheCards() {
        let store = keptWithPermit()
        store.proof?.cardImage = ScreensTests.onlyCard
        store.proof?.cardImageVersion = "fedcba987654"
        guard case .kept(let home) = model(Faces(), Pages(proofsToday: 1), store: store, clock: Clock()).screen.home else { return XCTFail("the kept card") }
        XCTAssertNil(home.image)
        XCTAssertFalse(home.lands)
    }

    /// The island proof forgotten in the settings, or gone from the server: its picture is not left in memory either (design/copy/privacy/).
    func testNoPictureOfAForgottenProofIsKept() async throws {
        for forgets in [true, false] {
            let pages = Pages(proofsToday: 1)
            pages.gone = true
            let store = keptWithPermit()
            store.proof?.cardImage = ScreensTests.onlyCard
            let kept = KeptProofs(store: store, backend: pages)
            let model = model(Faces(), pages, clock: Clock(), kept: kept)
            // As the home screen draws it.
            XCTAssertNotNil(CardPicture.of(ScreensTests.onlyCard))
            XCTAssertTrue(CardPicture.isDecoded(ScreensTests.onlyCard))
            if forgets { kept.forget() } else { await model.refreshKept() }
            XCTAssertNil(store.proof)
            XCTAssertFalse(CardPicture.isDecoded(ScreensTests.onlyCard), "forgotten: \(forgets)")
            guard case .kept = model.screen.home else { continue }
            XCTFail("the kept card")
        }
    }

    /// The record was replaced from another phone, or the site signs no more: the permit is deleted and the page
    /// offers the update, the face pressed as its preview. Nothing says an error.
    func testAKeptPermitTheServerTakesNoMoreIsDeletedAndThePageOffersTheUpdate() async throws {
        for code in ["permit_unknown", "malformed"] {
            let faces = Faces()
            faces.chooseFails = BackendFailure(code: code, requestID: "req-1")
            let pages = Pages(proofsToday: 1)
            let store = keptWithPermit()
            let model = model(faces, pages, store: store, clock: Clock())
            model.perform(.allFaces)
            try await until("the list") { model.screen.faces?.tiles.count == 3 }
            model.perform(.pickFace("glass-white"))
            model.perform(.chooseFace)
            try await until("\(code): the update offered") { model.screen.buttons.map(\.label) == ["上一步", "更新島民證明後換上"] }
            XCTAssertNil(store.proof?.facePermit, code)
            XCTAssertEqual(store.proof?.face?.code, "black-bear")
            XCTAssertEqual(model.screen.faces?.tiles.first { $0.code == "glass-white" }?.picked, true, "kept as the preview")
            XCTAssertEqual(model.screen.buttons.last?.enabled, true)
            XCTAssertFalse(model.screen.texts.contains { $0.contains("req-1") || $0.contains("過期") }, "\(model.screen.texts)")
            try await until("today's records, asked now") { pages.asked.contains("card-page 7K2Q9FM4XD") }
            // 上一步 now leaves.
            model.perform(.back)
            XCTAssertNotNil(model.screen.home)
        }
    }

    /// Refused as expired before its moment by the phone's clock: this page goes by the update, and the permit stays.
    func testAKeptPermitRefusedAsExpiredBeforeItsMomentIsNotDeleted() async throws {
        let faces = Faces()
        faces.chooseFails = BackendFailure(code: "permit_expired", requestID: nil)
        let store = keptWithPermit()
        let clock = Clock()
        let model = model(faces, Pages(proofsToday: 1), store: store, clock: clock)
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        model.perform(.chooseFace)
        try await until("the update offered") { model.screen.buttons.map(\.label) == ["上一步", "更新島民證明後換上"] }
        XCTAssertEqual(store.proof?.facePermit, Self.permit)
        // Its moment come by the phone's clock while the request was on its way: deleted.
        model.perform(.back)
        model.perform(.allFaces)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
        model.perform(.pickFace("glass-white"))
        faces.onChoose = { clock.now = Date(timeIntervalSince1970: 1_803_139_200) }
        model.perform(.chooseFace)
        try await until("the update offered") { model.screen.buttons.map(\.label) == ["上一步", "更新島民證明後換上"] }
        XCTAssertNil(store.proof?.facePermit)
    }

    /// Three months on by the phone's clock: the permit is deleted when the page opens, and the page is the one without.
    func testAKeptPermitPastItsMomentIsDeletedWhenThePageOpens() async throws {
        let faces = Faces()
        let pages = Pages(proofsToday: 1)
        let store = keptWithPermit()
        let clock = Clock()
        clock.now = Date(timeIntervalSince1970: 1_803_139_200)
        let model = model(faces, pages, store: store, clock: clock)
        model.perform(.allFaces)
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "更新島民證明後換上"])
        XCTAssertNil(store.proof?.facePermit)
        XCTAssertEqual(store.proof?.shortID, "7K2Q9FM4XD")
        try await until("today's records") { pages.asked.contains("card-page 7K2Q9FM4XD") }
        model.perform(.pickFace("glass-white"))
        try await until("the preview") { model.screen.faces?.image == Data("glass-white".utf8) }
        XCTAssertFalse(faces.asked.contains { $0.hasPrefix("card-face") })
    }

    /// Any other failure: the permit stays, the page stays with the card as it was, and says the failure.
    func testAnyOtherFailureWithTheKeptPermitKeepsItAndSaysSo() async throws {
        let faces = Faces()
        faces.chooseFails = BackendFailure(code: "rate_limited", requestID: "5d0b7e3a9c2f4e61")
        let store = keptWithPermit()
        let model = model(faces, Pages(proofsToday: 1), store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        model.perform(.chooseFace)
        try await until("the failure said") { model.screen.texts.contains { $0.contains("5d0b7e3a9c2f4e61") } }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["上一步", "換成這一張"])
        XCTAssertEqual(store.proof?.facePermit, Self.permit)
        XCTAssertNil(model.screen.home)
        XCTAssertEqual(model.screen.faces?.image, Data([7]))
        XCTAssertEqual(model.screen.buttons.map(\.enabled), [true, false])
        // 上一步 leaves, the card as the phone keeps it.
        let asked = faces.asked.count
        model.perform(.back)
        XCTAssertNotNil(model.screen.home)
        XCTAssertFalse(lands(model), "not chosen")
        XCTAssertEqual(faces.asked.count, asked, "nothing more is sent")
        XCTAssertEqual(store.proof?.face?.code, "black-bear")
    }

    func testAFaceFailureIsNeverShownWhileChoosingIsInProgress() async throws {
        let requestID = "5d0b7e3a9c2f4e61"
        let faces = Faces()
        faces.chooseFails = BackendFailure(code: "rate_limited", requestID: requestID)
        let model = model(faces, Pages(proofsToday: 1), store: keptWithPermit(), clock: Clock())
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))

        var published: [Screen] = []
        // Combine calls this before replacing the screen, so also record the last screen after choosing finishes.
        let changes = model.objectWillChange.sink { _ in published.append(model.screen) }
        defer { changes.cancel() }
        model.perform(.chooseFace)
        try await until("the failure is shown and Back is available") {
            model.screen.texts.contains { $0.contains(requestID) } &&
                model.screen.buttons.contains { $0.action == .back && $0.enabled }
        }
        published.append(model.screen)

        let working = copy("common.working")
        XCTAssertTrue(published.contains { $0.buttons.contains { $0.label == working } })
        XCTAssertFalse(published.contains { screen in
            screen.texts.contains { $0.contains(requestID) } && screen.buttons.contains { $0.label == working }
        }, "The failure and the in-progress button must never be published together")
    }

    /// 上一步 before the server has drawn the preview: the home screen, and the picture that comes late is not kept
    /// either. Once the island proof is forgotten, nothing of it is left in the app (design/copy/privacy/).
    func testAPreviewThatComesAfterThePageIsLeftIsNotKept() async throws {
        let faces = Faces()
        faces.holdsPreviews = true
        let model = model(faces, Pages(proofsToday: 1))
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        try await until("the preview asked for") { faces.held != nil }
        model.perform(.back)
        XCTAssertNotNil(model.screen.home)
        faces.held?.resume()
        try await until("the preview answered") { faces.previewsAnswered == 1 }
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertFalse(model.holdsFacePreviews)
        XCTAssertNotNil(model.screen.home)
    }

    /// 放到 Threads 個人檔案 opened from the home screen, and the server has no such card any more: the introduction.
    func testTheHangingOfAProofThatIsGoneIsLeft() async throws {
        let pages = Pages(proofsToday: 1)
        let model = model(Faces(), pages)
        model.perform(.hangKept)
        XCTAssertEqual(model.screen.step, .hang)
        pages.gone = true
        await model.refreshKept()
        guard case .intro = model.screen.home else { return XCTFail("not the introduction: \(model.screen.texts)") }
    }

    /// 放到 Threads 個人檔案 opened while a card proof waits for the server, which then turns it away: the home screen says
    /// so, and stays when it is drawn again.
    func testAStartTurnedAwayLeavesWhatWasOpenedMeanwhile() async throws {
        let backend = NoBackend()
        backend.failure = BackendFailure(code: "busy", requestID: nil, status: 503)
        let pages = Pages(proofsToday: 1)
        let model = model(Faces(), pages, backend)
        model.perform(.start(.update))
        model.perform(.hangKept)
        XCTAssertEqual(model.screen.step, .hang)
        while let work = model.work { await work.value }
        XCTAssertTrue(model.screen.texts.contains(Copy.bundled()("before.busy")), "\(model.screen.texts)")
        await model.refreshKept()
        XCTAssertEqual(model.screen.step, .home)
    }

    func testFromTheHomeScreenAtTheLimitThePageSaysTomorrow() async throws {
        let model = model(Faces(), Pages(proofsToday: 3))
        model.perform(.allFaces)
        try await until("today's records") { model.screen.faces?.above == "這張島民證明今天已經簽署 3 次，明天才能換卡面。" }
        model.perform(.pickFace("glass-white"))
        XCTAssertEqual(model.screen.buttons.last?.enabled, false)
        // Pressed all the same: nothing starts.
        model.perform(.useFace)
        XCTAssertNotNil(model.screen.faces)
    }

    // MARK: A face no longer offered, or banned (#1675, #1692)

    private static let frogAnswer: [String: Any] = ["code": "rain-frog", "name": "雨蛙", "credit": "@alice", "credit_url": NSNull()]
    private static let bearAnswer: [String: Any] = ["code": "black-bear", "name": "台灣黑熊", "credit": "島民證明", "credit_url": NSNull()]

    /// The server's image of a card in one colour: each state of the face its own.
    private static func drawn(_ colour: UIColor) -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: InterimCard.Place.image, format: format).pngData { context in
            colour.setFill()
            context.fill(CGRect(origin: .zero, size: InterimCard.Place.image))
        }
    }

    private func homeImage(_ model: CardProofModel) -> Data? {
        guard case .kept(let home) = model.screen.home else { return nil }
        return home.image
    }

    /// The page of faces opened from the home screen and left: what it said of the card's face, and the badge's face.
    /// The page is drawn with the list it had while a newer one is asked for: read once the list `has` the frog or not.
    private func visitFacesPage(_ model: CardProofModel, listHasFrog: Bool) async throws -> (stopped: String?, inUse: Set<String>, tiles: Set<String>) {
        model.perform(.allFaces)
        try await until("the list") {
            let tiles = model.screen.faces?.pages.joined().map(\.code) ?? []
            return !tiles.isEmpty && tiles.contains("rain-frog") == listHasFrog
        }
        let picker = try XCTUnwrap(model.screen.faces)
        let tiles = picker.pages.joined()
        model.perform(.back)
        return (picker.currentStopped, Set(tiles.filter { $0.badge != nil }.map(\.code)), Set(tiles.map(\.code)))
    }

    /// The four states of #1675 for a card that chose the face and did not change: the card is drawn as the server says,
    /// the face kept on a stop, the default on a ban, the face again once the ban is lifted. The phone decides nothing of
    /// it; it says, before the card changes away from a face the list no longer has, that the face cannot be chosen back.
    func testTheCardIsTheServersFaceThroughAStopABanAndItsLifting() async throws {
        let (green, grey, blue) = (Self.drawn(.green), Self.drawn(.gray), Self.drawn(.blue))
        let store = keptWithPermit()
        store.proof?.face = Self.frog
        store.proof?.cardImage = green
        let pages = Pages(proofsToday: 1)
        pages.face = Self.frogAnswer
        pages.image = green
        let faces = Faces()
        faces.preview = { _ in Self.drawn(.red) }
        let clock = Clock()
        let model = model(faces, pages, store: store, clock: clock)
        XCTAssertEqual(homeImage(model), green)

        // Offered: the face is in the list, 使用中, and nothing more is said.
        let offered = String(decoding: FacesTests.listBody, as: UTF8.self).replacingOccurrences(of: #"{"code":"black-bear""#, with:
            #"{"code":"rain-frog","name":"雨蛙","credit":"@alice","credit_url":null,"thumbnail":"/face-img/\#(String(repeating: "e", count: 64)).360.png","designer":"ds-a1b2c3d4"},{"code":"black-bear""#)
            .replacingOccurrences(of: #""faces":["black-bear"]}"#, with: #""faces":["black-bear","rain-frog"]}"#)
        faces.list = Data(offered.utf8)
        var page = try await visitFacesPage(model, listHasFrog: true)
        XCTAssertNil(page.stopped)
        XCTAssertEqual(page.inUse, ["rain-frog"] as Set)

        // Its offering stopped: still the card's face and picture; the list has it no more.
        faces.list = FacesTests.listBody
        clock.now.addTimeInterval(FacePictures.listLifetime + 1)
        await model.refreshKept()
        XCTAssertEqual(store.proof?.face, Self.frog)
        XCTAssertEqual(homeImage(model), green)
        page = try await visitFacesPage(model, listHasFrog: false)
        XCTAssertEqual(page.stopped, copy("faces.current_stopped"))
        XCTAssertFalse(page.tiles.contains("rain-frog"))
        XCTAssertEqual(page.inUse, [] as Set)

        // Banned, whether or not its offering is stopped: the server draws the card with the default face. The choice is the
        // server's to keep; the phone keeps what it is told.
        pages.face = Self.bearAnswer
        pages.version = "b0b0b0b0b0b0"
        pages.image = grey
        await model.refreshKept()
        XCTAssertEqual(store.proof?.face, Self.bear)
        XCTAssertEqual(homeImage(model), grey)
        page = try await visitFacesPage(model, listHasFrog: false)
        XCTAssertNil(page.stopped)
        XCTAssertEqual(page.inUse, ["black-bear"] as Set)

        // The ban lifted, the offering still stopped: the face is back on the card, and still not to be chosen by others.
        pages.face = Self.frogAnswer
        pages.version = "c0c0c0c0c0c0"
        pages.image = blue
        await model.refreshKept()
        XCTAssertEqual(store.proof?.face, Self.frog)
        XCTAssertEqual(homeImage(model), blue)
        page = try await visitFacesPage(model, listHasFrog: false)
        XCTAssertEqual(page.stopped, copy("faces.current_stopped"))
        XCTAssertFalse(page.tiles.contains("rain-frog"))

        // Its offering resumed: in the list again, 使用中, nothing said; any card may choose it. Then stopped again.
        faces.list = Data(offered.utf8)
        clock.now.addTimeInterval(FacePictures.listLifetime + 1)
        page = try await visitFacesPage(model, listHasFrog: true)
        XCTAssertNil(page.stopped)
        XCTAssertEqual(page.inUse, ["rain-frog"] as Set)
        faces.list = FacesTests.listBody
        clock.now.addTimeInterval(FacePictures.listLifetime + 1)

        // Changed away, with the permit: the card has the new face, and the stopped one is nowhere to choose back.
        model.perform(.allFaces)
        try await until("the list without it") {
            let tiles = model.screen.faces?.pages.joined().map(\.code) ?? []
            return !tiles.isEmpty && !tiles.contains("rain-frog")
        }
        model.perform(.pickFace("glass-white"))
        XCTAssertEqual(model.screen.faces?.currentStopped, copy("faces.current_stopped"), "said until the card changed")
        model.perform(.chooseFace)
        try await until("the home screen") { model.screen.home != nil }
        model.perform(.cardLanded)
        XCTAssertEqual(store.proof?.face?.code, "glass-white")
        page = try await visitFacesPage(model, listHasFrog: false)
        XCTAssertNil(page.stopped)
        XCTAssertEqual(page.inUse, ["glass-white"] as Set)
        XCTAssertFalse(page.tiles.contains("rain-frog"))
    }

    /// A link to a face the list does not have, the card's own stopped face included: nothing opens, as on the web page
    /// for a face taken off the list (your-proof-and-faces.md).
    func testALinkToAFaceNoLongerOfferedOpensNothing() async throws {
        // The card that has it, and one that never chose it.
        for face in [Self.frog, Self.bear] {
            let store = keptWithPermit()
            store.proof?.face = face
            let pages = Pages(proofsToday: 1)
            let faces = Faces()
            let model = model(faces, pages, store: store, clock: Clock())
            let home = model.screen
            await FaceLink.deliver(try XCTUnwrap(URL(string: "https://test-app.iamreal.tw/faces/rain-frog")), to: model.openFaceLink)
            XCTAssertEqual(model.screen, home, face.code)
            XCTAssertTrue(pages.asked.isEmpty)
            XCTAssertFalse(faces.asked.contains { $0.hasPrefix("face-preview") || $0.hasPrefix("card-face") })
        }
    }

    /// Stopped or banned after the list was had: the server refuses the face (`face_unknown`), the page says so as any
    /// other refusal, and the card is the one the server has.
    func testAFaceStoppedSinceTheListCameIsRefusedAndTheCardStays() async throws {
        let faces = Faces()
        faces.chooseFails = BackendFailure(code: "face_unknown", requestID: "5d0b7e3a9c2f4e61")
        let store = keptWithPermit()
        let model = model(faces, Pages(proofsToday: 1), store: store, clock: Clock())
        model.perform(.allFaces)
        try await until("the list") { model.screen.faces?.tiles.count == 3 }
        model.perform(.pickFace("glass-white"))
        model.perform(.chooseFace)
        try await until("the refusal said") { model.screen.faces?.failed.first == "face_unknown" }
        XCTAssertTrue(model.screen.texts.contains { $0.contains("5d0b7e3a9c2f4e61") })
        XCTAssertEqual(model.screen.faces?.image, Data([7]))
        XCTAssertEqual(store.proof?.face?.code, "black-bear")
        XCTAssertEqual(store.proof?.facePermit, Self.permit)
    }

    /// Offline, the phone shows what it kept: the picture it had is not promised to go (the card was banned meanwhile).
    /// Back online, the server's face; a new picture that does not come is not replaced by the one of the face before.
    func testOfflineTheKeptCardStaysAndOnlineItIsTheServers() async throws {
        let (green, grey) = (Self.drawn(.green), Self.drawn(.gray))
        let store = keptWithPermit()
        store.proof?.face = Self.frog
        store.proof?.cardImage = green
        let pages = Pages(proofsToday: 1)
        pages.face = Self.bearAnswer
        pages.version = "b0b0b0b0b0b0"
        pages.image = grey
        pages.offline = true
        let model = model(Faces(), pages, store: store, clock: Clock())
        await model.refreshKept()
        XCTAssertEqual(store.proof?.face, Self.frog)
        XCTAssertEqual(homeImage(model), green)
        // Online, but the card's picture does not come: the face is the server's, and no picture is shown in its place.
        pages.offline = false
        pages.imageFails = true
        await model.refreshKept()
        XCTAssertEqual(store.proof?.face, Self.bear)
        XCTAssertNil(homeImage(model))
        pages.imageFails = false
        await model.refreshKept()
        XCTAssertEqual(homeImage(model), grey)
    }

    // MARK: How soon the pictures come (#880)

    /// The server about as fast as the test site answered on 2026-12-03 (the delays are rounded): 26 faces.
    private final class SlowFaces: FaceBackend {
        static let first = ["lily", "black-bear", "glass-night", "leopard-cat"]
        /// The list is in the order of the codes; what the screen shows first is at its 5th, 11th, 16th and 17th place.
        static let codes: [String] = (1...26).map { i in
            [5: "black-bear", 11: "glass-night", 16: "leopard-cat", 17: "lily"][i] ?? "face-\(i)"
        }

        func faces() async throws -> Data {
            try await Task.sleep(nanoseconds: 900_000_000)
            let faces = Self.codes.enumerated().map { i, code -> [String: Any] in
                ["code": code, "name": code, "credit": "島民證明", "credit_url": NSNull(), "thumbnail": "/face-img/\(String(format: "%064x", i)).360.png"]
            }
            let order = Self.first + Self.codes.filter { !Self.first.contains($0) }
            return try JSONSerialization.data(withJSONObject: ["faces": faces, "categories": [["code": "popular", "name": "熱門", "faces": order]], "row": Self.first])
        }

        func thumbnail(_ path: String) async throws -> Data {
            try await Task.sleep(nanoseconds: 230_000_000)
            let place = Int(path.dropFirst("/face-img/".count).prefix(64), radix: 16) ?? 0
            return Data(Self.codes[place].utf8)
        }

        func facePreview(shortID: String, face: String) async throws -> Data {
            try await Task.sleep(nanoseconds: 1_000_000_000)
            return Data(face.utf8)
        }

        func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String? { "0123456789ab" }
    }

    private func seconds(until condition: () -> Bool) async throws -> Double {
        let from = Date()
        while !condition(), Date().timeIntervalSince(from) < 20 { try await Task.sleep(nanoseconds: 5_000_000) }
        return Date().timeIntervalSince(from)
    }

    func testWhatIsOnTheScreenIsFetchedFirst() async throws {
        let model = model(SlowFaces(), Pages(proofsToday: 1))
        model.perform(.allFaces)
        let shown = try await seconds { SlowFaces.first.allSatisfy { code in model.screen.faces?.tiles.contains { $0.code == code && $0.thumbnail != nil } ?? false } }
        print("#880 iOS: the first four faces on the screen after \(String(format: "%.2f", shown)) s")
        XCTAssertLessThan(shown, 2, "the list, and one round of thumbnails")
        model.perform(.pickFace("lily"))
        let changed = try await seconds { Self.drawn(model.screen.faces) == "lily" }
        print("#880 iOS: the card is the face pressed after \(String(format: "%.3f", changed)) s")
        XCTAssertLessThan(changed, 0.1)
    }

    /// The face the big card is drawn with.
    private static func drawn(_ faces: FacePicker?) -> String? {
        if let image = faces?.image { return String(data: image, encoding: .utf8) }
        return faces?.interim.flatMap { String(data: $0.thumbnail, encoding: .utf8) }
    }
}

extension FaceBackend {
    func limitedFaces() async throws -> Data {
        throw BackendFailure(code: "http_404", requestID: nil, status: 404)
    }
}
