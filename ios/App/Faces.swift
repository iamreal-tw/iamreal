import CoreFoundation
import Foundation

/// The faces, categories and recommended row from the public lists.
/// Limited faces enter the picker's list only for an eligible ordinal (#1904).
struct FaceList: Equatable {
    struct Face: Equatable {
        /// A face ID (spec/scope.md, "Face ID"): what `face-preview` and `card-face` take.
        var code: String
        var name: String
        var credit: String
        /// Where the credit leads, an `https:` address; nil when it leads nowhere.
        var creditURL: URL?
        /// The path on the site of the face's thumbnail, `/face-img/<SHA-256>.360.png`.
        var thumbnail: String
        var designerSeesUse = false
        /// The public designer number, or "official" for project-provided faces.
        var designer: String?
        var maxOrdinal: Int?
    }

    struct Category: Equatable {
        var code: String
        var name: String
        /// The codes of its faces, in the order they are shown; each one of `faces`.
        var faces: [String]
    }

    /// In ascending order of code.
    var faces: [Face]
    var categories: [Category]
    var row: [String] = []
    static let limitedCategory = ":limited"

    func includingLimited(_ limited: [Face], ordinal: Int?) -> FaceList {
        guard let ordinal, ordinal > 0 else { return self }
        let eligible = limited.filter { face in
            face.maxOrdinal.map { ordinal <= $0 } ?? false
        }
        guard !eligible.isEmpty else { return self }
        let codes = eligible.map(\.code)
        // After 熱門 and 新上架, before the designers' categories (#1918).
        let afterServers = categories.prefix { Self.leadingCategories.contains($0.code) }.count
        var ordered = categories
        ordered.insert(Category(code: Self.limitedCategory, name: "", faces: codes), at: afterServers)
        return FaceList(
            faces: (faces + eligible).sorted { $0.code < $1.code },
            categories: ordered,
            row: codes + row)
    }

    /// The server's own categories, which it lists first: 熱門 and 新上架 (worker/src/face-list.ts).
    static let leadingCategories: Set<String> = ["popular", "new-listings"]

    /// The highest ordinal the limited faces of `category` are for: the number its note says; nil for a category not limited.
    func limit(of category: Category) -> Int? {
        guard category.code == Self.limitedCategory else { return nil }
        return category.faces.compactMap { face($0)?.maxOrdinal }.max()
    }

    var limitedRecommendations: [String] {
        categories.contains { $0.code == Self.limitedCategory } ? row : []
    }

    func face(_ code: String) -> Face? {
        faces.first { $0.code == code }
    }

    /// Only the characters of a face ID and a length no code is over: which
    /// codes there are is the server's to say (spec/scope.md, "Face ID").
    static func isCode(_ code: String) -> Bool {
        (1...40).contains(code.utf8.count) && code.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }
    }

    /// A thumbnail's path as the server gives one: `/face-img/`, a SHA-256 in
    /// lowercase hex, `.360.png`. Nothing else is fetched from the site.
    static func isThumbnail(_ path: String) -> Bool {
        guard path.hasPrefix("/face-img/"), path.hasSuffix(".360.png") else { return false }
        let hash = path.dropFirst("/face-img/".count).dropLast(".360.png".count)
        return hash.utf8.count == 64 && hash.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    /// A credit's address as the server gives one: `https:`, or nothing.
    static func creditURL(_ value: Any?) -> URL? {
        guard let text = value as? String, let url = URL(string: text), url.scheme == "https", url.host?.isEmpty == false else { return nil }
        return url
    }

    private static func designer(_ value: Any?) -> String? {
        // Explicit null is a project-provided face listed before designer numbers.
        if value is NSNull { return "official" }
        guard let code = value as? String else { return nil }
        if code == "official" { return code }
        guard code.hasPrefix("ds-"), code.utf8.count == 11,
              code.utf8.dropFirst(3).allSatisfy({ (97...122).contains($0) || (48...57).contains($0) })
        else { return nil }
        return code
    }

    /// The list in `body`; nil when it cannot be read. A face that is not
    /// one the app can show is left out, and with it its place in the
    /// categories, as a code that is in no face; a category
    /// left with no face is left out too. A field it does not use is
    /// ignored (docs/api/card-proof.md, `faces`).
    init?(_ body: Data, limited: Bool = false) {
        guard let answer = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              let faces = answer["faces"] as? [[String: Any]]
        else { return nil }
        self.faces = faces.compactMap { face in
            guard let code = face["code"] as? String, Self.isCode(code),
                  let name = face["name"] as? String, !name.isEmpty,
                  let credit = face["credit"] as? String,
                  let thumbnail = face["thumbnail"] as? String, Self.isThumbnail(thumbnail)
            else { return nil }
            let maximum = face["max_ordinal"]
            let maxOrdinal = (maximum as? NSNumber).flatMap { number in
                CFGetTypeID(number) != CFBooleanGetTypeID() ? number as? Int : nil
            }
            if limited {
                guard let maxOrdinal, maxOrdinal > 0 else { return nil }
            } else if maximum != nil {
                return nil
            }
            let flag = face["designer_sees_use"] as? NSNumber
            let designerSeesUse = flag.map { CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue } ?? false
            return Face(code: code, name: name, credit: credit, creditURL: Self.creditURL(face["credit_url"]), thumbnail: thumbnail, designerSeesUse: designerSeesUse, designer: Self.designer(face["designer"]), maxOrdinal: maxOrdinal)
        }
        let known = Set(self.faces.map(\.code))
        categories = (answer["categories"] as? [[String: Any]] ?? []).compactMap { category in
            guard let code = category["code"] as? String, let name = category["name"] as? String, !name.isEmpty else { return nil }
            let faces = (category["faces"] as? [Any] ?? []).compactMap { $0 as? String }.filter(known.contains)
            return faces.isEmpty ? nil : Category(code: code, name: name, faces: faces)
        }
        row = (answer["row"] as? [String] ?? []).filter(known.contains)
    }

    init(faces: [Face], categories: [Category], row: [String] = []) {
        self.faces = faces
        self.categories = categories
        self.row = row
    }
}

/// The server's requests of choosing a face (docs/api/card-proof.md): the
/// list, a thumbnail, a preview of the card with another face, and the
/// choice itself with the permit. The short ID and the scoped ID go in the
/// body, never in the address (ADR-0016, ADR-0039).
protocol FaceBackend {
    /// `GET /api/v1/faces`: the body.
    func faces() async throws -> Data
    /// The same public list for everyone.
    func limitedFaces() async throws -> Data
    /// A thumbnail, at a path of the list (`FaceList.isThumbnail`): a PNG.
    func thumbnail(_ path: String) async throws -> Data
    /// `POST /api/v1/face-preview`: the PNG.
    func facePreview(shortID: String, face: String) async throws -> Data
    /// `POST /api/v1/card-face`: the new `card_image_version`, nil when the server gave none.
    func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String?
}

extension HTTPBackend: FaceBackend {
    func faces() async throws -> Data {
        try await get(site.appendingPathComponent("api/v1/faces"))
    }

    func limitedFaces() async throws -> Data {
        try await get(site.appendingPathComponent("api/v1/limited-faces"))
    }

    func thumbnail(_ path: String) async throws -> Data {
        guard FaceList.isThumbnail(path) else { throw BackendFailure(code: "malformed_response", requestID: nil) }
        return try Self.png(try await get(site.appendingPathComponent(String(path.dropFirst()))))
    }

    func facePreview(shortID: String, face: String) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: ["short_id": shortID, "face": face])
        return try Self.png(try await post("api/v1/face-preview", body))
    }

    func chooseFace(_ card: CardProofFlow.FaceCard?, permit: String, face: String) async throws -> String? {
        // The permit the phone kept is sent alone (#907): the phone keeps no scoped ID to name the card with.
        var fields = ["face_permit": permit, "face": face]
        if let card {
            fields["scope_string"] = card.scopeString
            fields["scoped_id"] = card.scopedID
        }
        let body = try JSONSerialization.data(withJSONObject: fields)
        let answer = try await post("api/v1/card-face", body)
        return (try? JSONSerialization.jsonObject(with: answer) as? [String: Any])?["card_image_version"] as? String
    }
}
