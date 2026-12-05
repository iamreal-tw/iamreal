import XCTest
@testable import IamrealApp

// The tests of a server that does not answer.
extension CardProofTests {
    // The server does not answer --------------------------------------------------------------------

    /// The server does not answer when asked for its config: the home screen says so, before a PIN is asked for, and the
    /// card proof begins once it answers.
    func testAServerThatDoesNotAnswerIsSaidOnTheHomeScreen() async throws {
        try await onTheLastDay()
        let model = makeModel(opened: false)
        asked.configFails = true
        values["network"] = "`X`"
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .home)
        XCTAssertEqual(model.screen.warnings, [Notice(text: "伺服器的回應不正確，現在不能繼續。請稍後再試。（代碼 network）", button: nil, stop: true)])
        asked.configFails = false
        try await press("取得我的島民證明", in: model)
        XCTAssertEqual(model.screen.step, .card)
        XCTAssertEqual(card.taps, 0)
        try await press("取消", in: model)
        XCTAssertEqual(model.screen.warnings, [])
    }

    /// From the day, the screen in the place of step 1 is drawn again when the config says otherwise: back in
    /// the app after the server's lowest version was put back, step 1 is there again.
    func testTheScreenOfAnOlderBuildGoesWhenTheConfigSaysOtherwise() async throws {
        try await onTheLastDay()
        minApp = .stop("2027-03-01")
        let model = makeModel()
        while model.screen.step != .unavailable { await Task.yield() }
        minApp = .ok
        model.cameBack()
        while model.screen.step != .home { await Task.yield() }
        XCTAssertEqual(model.screen.buttons.map(\.label), ["取得我的島民證明"])
    }
}
