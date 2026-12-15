## 環境在建置時寫死

iPhone 有三種 app（ADR-0036），識別碼不同，可以同時裝在一支 iPhone 上。專案的三個組態各做一種：

| | 正式 app | 測試 app | 開發用 build |
|---|---|---|---|
| 組態 | Release | TestApp | Debug |
| 識別碼 | `tw.iamreal.app` | `tw.iamreal.app.test` | `tw.iamreal.app.dev` |
| 圖示下面的名稱（`design/copy/app.md`） | 島民證明 | 島民證明 測試 | 島民證明 dev |
| 連哪裡 | 正式網站：`https://iamreal.tw`、`https://data.iamreal.tw` | 測試網站：`https://test.iamreal.tw`、`https://test-data.iamreal.tw`（ADR-0028） | 測試網站 |
| app 網域（[app 網域](app-domain.md)） | `app.iamreal.tw` | `test-app.iamreal.tw` | 沒有 |
| 卡片簽的場合字串 | `iamreal:public:0`（核心的 `IDC_PROOF_LOG_PRODUCTION`） | `iamreal-test:public:0`（核心的 `IDC_PROOF_LOG_TEST`） | `iamreal-test:public:0` |
| build 號碼 | 1 到 999,999：`upload-ios.yml` 的執行編號 | 1,000,000 到 1,999,999：`upload-ios-test.yml` 的執行編號加 1,000,000 | 固定 2,000,000 |
| 怎麼裝 | TestFlight 和 App Store（從 GitHub Actions 上傳：[上傳到 TestFlight](upload-to-testflight.md)） | TestFlight，永遠不上 App Store（ADR-0036） | 用線裝（[怎麼用線裝到手機](install-by-cable.md)） |
| 「到 App Store 更新」的按鈕 | 有 | 沒有 | 沒有 |

Release 以 `Config/Production.xcconfig` 為底，Debug 和 TestApp 以 `Config/Test.xcconfig` 為底：設定檔定識別碼，並定一個編譯條件（`IAMREAL_ENV_PRODUCTION`、`IAMREAL_ENV_TEST`）；`App/AppEnvironment.swift` 照編譯條件給網址、app 網域、哪一份證明紀錄和畫不畫「測試網站」的標示，沒有條件就編不過。是哪一種 app 也由編譯條件定：Debug 有 `DEBUG`，TestApp 有 `IAMREAL_TEST_APP`（`AppEnvironment.app`）。名稱和專案檔裡的 build 號碼照組態寫在專案檔（`INFOPLIST_KEY_CFBundleDisplayName`、`CURRENT_PROJECT_VERSION`）。app 裡沒有切換環境的設定，後端也不能叫 app 換環境。
