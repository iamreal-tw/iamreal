import XCTest
@testable import IamrealApp

// The tests of the lowest version and of a phone without NFC.
extension CardProofTests {
    // The lowest version, a phone without NFC (ADR-0035) ---------------------------------------------

    /// A build older than the server's lowest, before the day it starts on: said above step 1, with the way
    /// to the store, and a card proof goes on as usual.
    func testBeforeTheDayAnOlderBuildSaysSoAndGoesOn() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .okUntil("2027-03-01"), storePage: store)
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Notice(
            text: "這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。",
            button: Button(label: "到 App Store 更新", action: .openStore))])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        model.perform(.openStore)
        XCTAssertEqual(opened.last, store)
        // Above the reminder's note too.
        model.openedFromReminder()
        while model.screen.warnings.isEmpty { await Task.yield() }
        XCTAssertNotNil(model.screen.notice)
        XCTAssertEqual(Array(model.screen.texts.prefix(3)), ["這一版的 app 從 2027-03-01 起不能取得或更新島民證明。請在那之前到 App Store 更新。", "到 App Store 更新", "這是更新島民證明的提醒。現在不方便的話，可以晚點再做。"])
        try await toConfirmation(model)
    }

    /// From that day on: the screen in the place of step 1, with nothing that leads to a card or a PIN.
    func testFromTheDayAnOlderBuildDoesNotReachTheCard() async throws {
        try await onTheLastDay()
        let store = URL(string: "https://apps.apple.com/app/id0000000000")!
        let model = makeModel(minApp: .stop("2027-03-01"), storePage: store)
        while model.screen.step != .unavailable { await Task.yield() }
        XCTAssertEqual(model.screen.texts, [
            "這一版需要更新",
            "從 2027-03-01 起，這一版的島民證明 app 不能取得或更新島民證明。請更新到最新的版本。",
            "卡片還沒有被讀取，沒有任何東西送出去。",
            "到 App Store 更新",
            "也可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        XCTAssertEqual(model.screen.settings?.label, "設定")
        // Pressed all the same, as no screen lets: nothing starts.
        model.perform(.start(.get))
        model.perform(.readFirst)
        while let work = model.work { await work.value }
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, 0)
        try await press("到 App Store 更新", in: model)
        XCTAssertEqual(opened.last, store)
    }

    /// The config said the build was new enough when the app opened, and says it must stop as a card proof starts, or the day
    /// comes by the time the card would be tapped: no PIN is asked for, no card is tapped.
    func testAnOlderBuildStopsBeforeTheTapWhenTheConfigSaysSoThen() async throws {
        try await onTheLastDay()
        for started in [false, true] {
            minApp = .ok
            let model = makeModel()
            if started {
                try await toPIN(model)
                model.pinText = backend.pin
            }
            minApp = .stop("2027-03-01")
            model.perform(started ? .toRead : .start(.get))
            while let work = model.work { await work.value }
            XCTAssertEqual(model.screen.step, .unavailable)
            XCTAssertTrue(model.screen.texts.contains("這一版需要更新"))
            XCTAssertEqual(card.taps, started ? 1 : 0)
            XCTAssertFalse(model.holdsPIN)
            // A build with no page in the store yet: the sentences without the button.
            XCTAssertFalse(model.screen.texts.contains("到 App Store 更新"))
        }
    }

    /// A lowest version the app cannot read: the card proof does not go on, as with a config it cannot read.
    func testALowestVersionThatCannotBeReadIsSaidOnTheHomeScreen() async throws {
        try await onTheLastDay()
        let model = makeModel(minApp: .unreadable)
        // The document writes the code as `X`.
        values["malformed_response"] = "`X`"
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertTrue(model.screen.texts.contains("伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 malformed_response）"))
        XCTAssertEqual(card.taps, 0)
    }

    /// A phone that cannot read a card: the screen in the place of step 1, and nothing leads to a tap.
    func testAPhoneThatCannotReadACardSaysSoInThePlaceOfStepOne() async throws {
        let model = makeModel(canReadCards: false)
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(model.screen.texts, [
            "這支手機不能感應卡片",
            "這支手機沒有 NFC，不能用 app 取得或更新島民證明。",
            "可以用電腦和讀卡機，打開 \(try XCTUnwrap(backend.origin.host)) 取得或更新島民證明。",
        ])
        checkAgainstTheCopy(model.screen, file: #filePath, line: #line)
        XCTAssertEqual(model.screen.buttons, [])
        model.perform(.start(.get))
        XCTAssertEqual(model.screen.step, .unavailable)
        XCTAssertEqual(card.taps, 0)
    }
}
