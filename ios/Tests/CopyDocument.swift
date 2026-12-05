import Foundation
import XCTest
@testable import IamrealApp

/// design/copy/card-proof.md and the files of design/copy/card-proof/ its index
/// lists (`Repository.cardProofCopy`), against which a screen's sentences are held;
/// with app.md and home.md, whose sentences the home screen in the place of
/// step 1 has (app.md, 主畫面).
struct CopyDocument {
    let text: String

    static func load() throws -> CopyDocument {
        CopyDocument(text: try ([Repository.cardProofCopy()] + ["app.md", "home.md"].map { try Repository.text("design/copy/\($0)") }).joined(separator: "\n"))
    }

    /// Every sentence on the screen is one of the document's: with the
    /// document's example in the place of each of `values` and any number
    /// for a number, it is in the document word for word.
    func check(_ screen: Screen, values: [String: String] = [:], file: StaticString = #filePath, line: UInt = #line) {
        // A note above the home screen has a line for each of its sentences.
        for sentence in screen.texts.flatMap({ $0.components(separatedBy: "\n") }) where !sentence.isEmpty {
            XCTAssertTrue(contains(sentence, values: values), "not in design/copy/card-proof.md, app.md, home.md: \(sentence)", file: file, line: line)
        }
    }

    func contains(_ text: String, values: [String: String] = [:]) -> Bool {
        var sentence = text
        for (value, example) in values where !value.isEmpty { sentence = sentence.replacingOccurrences(of: value, with: example) }
        // A short ID is the document's example.
        sentence = sentence.replacingOccurrences(of: #"(?<![0-9A-Za-z])[0-9A-HJKMNP-TV-Z]{10}(?![0-9A-Za-z])"#, with: "7K2Q9FM4XD", options: .regularExpression)
        // A date: the document's example of a record, or of the reminder's
        // day with its weekday (2027-02-08（星期一）, the
        // reminder), whose weekday is a word.
        let dated = [
            sentence.replacingOccurrences(of: #"\d{4}-\d{2}-\d{2}"#, with: "2026-11-16", options: .regularExpression),
            sentence.replacingOccurrences(of: #"\d{4}-\d{2}-\d{2}（星期.）"#, with: "2027-02-08（星期一）", options: .regularExpression),
        ]
        // An account: as it is, or the document's example in that sentence (`@alice`, `@bob`, `@carol.tw`), each account
        // of a sentence that names more than one (改了之後，任何人都看得出 @alice 和 @carol.tw……) by an example of its own.
        // Or app.json's placeholder, which app.md writes as it is (停用 {account} 的島民證明).
        let candidates = dated.flatMap { sentence in [sentence] + Self.examples(sentence) }
        return candidates.contains { candidate in
            let pattern = NSRegularExpression.escapedPattern(for: candidate).replacingOccurrences(of: #"\d+"#, with: #"\\d+"#, options: .regularExpression)
            return self.text.range(of: pattern, options: .regularExpression) != nil
        }
    }

    /// `sentence` with each account in it replaced by one of the document's examples, in every way.
    private static func examples(_ sentence: String) -> [String] {
        let handle = try! NSRegularExpression(pattern: #"@[a-z0-9._]+"#)
        let ranges = handle.matches(in: sentence, range: NSRange(sentence.startIndex..., in: sentence)).map(\.range)
        // From the last account back: the ranges before it stay where they were.
        var made = [sentence]
        for range in ranges.reversed() {
            made = made.flatMap { partial in ["@alice", "@bob", "@carol.tw", "{account}"].map { (partial as NSString).replacingCharacters(in: range, with: $0) } }
        }
        return ranges.isEmpty ? [] : made
    }
}
