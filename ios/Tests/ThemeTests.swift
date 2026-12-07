import CoreText
import XCTest
@testable import IamrealApp

/// The theme's values are design/tokens.json's (design/DESIGN.md, the
/// values): each value the app draws with, under the name it has there.
final class ThemeTests: XCTestCase {
    private func tokens() throws -> [String: String] {
        try XCTUnwrap(try JSONSerialization.jsonObject(with: Repository.data("design/tokens.json")) as? [String: String])
    }

    func testEveryValueOfTheThemeIsTheOneOfTokensJSON() throws {
        let tokens = try tokens()
        let values = Theme.values
        XCTAssertGreaterThan(values.count, 20)
        for (name, value) in values {
            XCTAssertEqual(value, tokens[name], name)
        }
        XCTAssertEqual(Set(values.map(\.name)).count, values.count, "each token once")
    }

    func testTheCardProportionsAndPreviewCropMatchTheSharedDesign() throws {
        struct FaceContract: Decodable {
            struct Card: Decodable {
                let widthUnits: CGFloat
                let heightUnits: CGFloat
                let cornerRadiusWidthPercent: CGFloat
            }
            struct LinkPreview: Decodable {
                let widthPx: CGFloat
                let heightPx: CGFloat
                let verticalInsetPx: CGFloat
            }
            let card: Card
            let linkPreview: LinkPreview
        }

        let contract = try JSONDecoder().decode(FaceContract.self, from: Repository.data("design/face-contract.json"))
        let aspect = contract.card.widthUnits / contract.card.heightUnits
        let image = contract.linkPreview
        let cardHeight = image.heightPx - 2 * image.verticalInsetPx
        let cardWidth = cardHeight * aspect

        XCTAssertEqual(FacesView.cardAspect, aspect, accuracy: 0.000001)
        XCTAssertEqual(IntroPictureView.image, CGSize(width: image.widthPx, height: image.heightPx))
        XCTAssertEqual(IntroPictureView.cardOrigin.x, (image.widthPx - cardWidth) / 2, accuracy: 0.000001)
        XCTAssertEqual(IntroPictureView.cardOrigin.y, image.verticalInsetPx)
        XCTAssertEqual(IntroPictureView.cardWidth, cardWidth, accuracy: 0.000001)
        XCTAssertEqual(IntroPictureView.cardHeight, cardHeight)
        XCTAssertEqual(IntroPictureView.corner, contract.card.cornerRadiusWidthPercent / 100, accuracy: 0.000001)

        for place in [InterimCard.Place.recent, .stale] {
            let crop = place.card
            XCTAssertEqual(crop.midX, image.widthPx / 2)
            XCTAssertEqual(crop.minY, image.verticalInsetPx)
            XCTAssertEqual(crop.width / crop.height, aspect, accuracy: 0.003)
        }
        let left = ((image.widthPx - cardWidth) / 2).rounded()
        let right = ((image.widthPx + cardWidth) / 2).rounded()
        XCTAssertEqual(InterimCard.Place.recent.card, CGRect(x: left, y: image.verticalInsetPx, width: right - left, height: cardHeight))
    }

    /// The headings' typeface is the first of --font-display, and it is the
    /// one the app carries: the subset of design/fonts/.
    func testTheHeadingsAreInTheTypefaceTheAppCarries() throws {
        let display = try XCTUnwrap(try tokens()["--font-display"])
        let first = try XCTUnwrap(display.split(separator: ",").first).trimmingCharacters(in: CharacterSet(charactersIn: "\" "))
        XCTAssertEqual(first, Theme.displayFamily)
        let url = try XCTUnwrap(Bundle.main.url(forResource: "GenRyuMin2TW-B", withExtension: "otf"))
        let descriptors = try XCTUnwrap(CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor])
        let name = try XCTUnwrap(descriptors.first.flatMap { CTFontDescriptorCopyAttribute($0, kCTFontNameAttribute) as? String })
        XCTAssertEqual(name, Theme.displayFontName)
        let family = try XCTUnwrap(descriptors.first.flatMap { CTFontDescriptorCopyAttribute($0, kCTFontFamilyNameAttribute) as? String })
        XCTAssertTrue(family.hasPrefix(Theme.displayFamily), family)
        XCTAssertTrue(Theme.registerDisplayFont())
    }
}
