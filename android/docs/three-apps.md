## 三種 app

Android 有三種 app（ADR-0036），識別碼不同，三個可以同時裝在一支手機上：

| | 正式 app | 測試 app | 開發用 build |
|---|---|---|---|
| build type | `release` | `trial`（AGP 不收 `test` 開頭的 build type 名稱） | `debug` |
| 識別碼 | `tw.iamreal.app` | `tw.iamreal.app.test`（`applicationIdSuffix = ".test"`） | `tw.iamreal.app.dev`（`applicationIdSuffix = ".dev"`） |
| 圖示下面的名稱（`design/copy/app.md`） | 島民證明（`src/main/res/`） | 島民證明 測試（`src/trial/res/`） | 島民證明 dev（`src/debug/res/`） |
| 連哪裡 | 正式網站：`https://iamreal.tw`、`https://data.iamreal.tw` | 測試網站：`https://test.iamreal.tw`、`https://test-data.iamreal.tw` | 測試網站 |
| 打開它的 app 網域（[app 網域](app-domain.md)） | `app.iamreal.tw` | `test-app.iamreal.tw` | 沒有 |
| 簽的場合字串 | `iamreal:public:0` | `iamreal-test:public:0` | `iamreal-test:public:0` |
| 「到 Google Play 更新」開的頁 | `tw.iamreal.app` 的商店頁 | `tw.iamreal.app.test` 的商店頁：從內部測試裝的人在那一頁更新 | 沒有這個按鈕（不在 Google Play 上，和 iOS 的開發用 build 相同），句子照舊 |
| 怎麼裝 | Google Play 的內部測試（維護者手動觸發 [`upload-android.yml`](../../.github/workflows/upload-android.yml)；[上傳到 Google Play](upload-to-google-play.md)） | Google Play 的內部測試（維護者手動觸發 [`upload-android-test.yml`](../../.github/workflows/upload-android-test.yml)） | 用線裝（[怎麼用線裝到手機](install-by-cable.md)） |
| 顯示的版本 | 上傳時給：台灣的日期（`2026.11.5`，同一天相同） | 同左 | `dev` |
| build 號碼（`versionCode`） | 上傳工作流程的執行編號，不到 1,000,000 | 它自己的上傳工作流程的執行編號加 1,000,000，1,000,000 以上、不到 2,000,000 | 固定 2,000,000 |

環境寫在每個 build type 自己的 `app/src/<build type>/kotlin/tw/iamreal/app/Environment.kt`：連哪個網站、簽哪一份證明紀錄、讀哪個 app 網域的單張卡面連結、畫不畫「測試網站」的標示、商店頁是哪一頁。測試網站的網址、app 網域和證明紀錄的編號只寫在 `app/src/main/kotlin/tw/iamreal/app/TestSite.kt` 一個地方，測試 app、開發用 build 和 `fake` 的 `Environment.kt` 引用它；正式網站的只寫在 `app/src/release/` 的那一個。app 裡沒有切換的設定，後端也不能叫它換。Kotlin 呼叫核心時指定的證明紀錄永遠是 `Environment.PROOF_LOG` 這一份（`core/DeviceCore.kt`），所以一個 build 的程式拿不到另一份證明紀錄的場合字串。`app/build.gradle.kts` 的 `onTestSite` 列出連測試網站的 build type（`trial`、`debug`、`fake`），正式 app 不在裡面：`checkApk` 要這一組連測試網站、不准出現正式網站，對正式 app 反過來（[建置時的檢查](build-checks.md)）；`BuildTest` 照它核對每個 build type 的網站、app 網域和場合字串。

**build 號碼為什麼這樣編**（ADR-0036「測試網站的最低版本」）：測試網站的最低版本（ADR-0035，比的是 `versionCode`）調到 1,000,000，就擋住正式 app 還連著測試網站的每一個舊 build（商店放行正式 app 那天由維護者調）；測試 app 和開發用 build 一律在 1,000,000 以上，擋不到。正式 app 的號碼是它的上傳工作流程的執行編號，到 1,000,000 還要上傳一百萬次。測試 app 的號碼是另一個工作流程自己數的執行編號加 1,000,000，兩個 app 的號碼不會交錯。開發用 build 固定 2,000,000，比正式 app 和測試 app 都大，所以裝了它的手機不會被最低版本擋。`app/build.gradle.kts` 的 `buildNumbers` 寫了每個 build type 的範圍，`checkManifest` 擋住範圍以外的（[建置時的檢查](build-checks.md)）。

第四種 build type `fake` 只給模擬器的測試（[模擬器上過一次卡](build.md#模擬器上過一次卡)）：它是開發用 build 換上假卡片和本機的後端，識別碼 `tw.iamreal.app.dev.fake`、名稱和 build 號碼和開發用 build 相同，不會上傳到任何地方。它的「到 Google Play 更新」開正式 app 的商店頁（`app/src/fake/` 的 `Environment.kt`），模擬器的測試照正式 app 和測試 app 的樣子走過這個按鈕。
