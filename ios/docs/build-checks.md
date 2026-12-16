## 建置時的檢查（`check-app.sh`）

app 的最後一個建置階段跑 `check-app.sh`，不過就是建置失敗。它檢查建出來的 `.app` 和 `App/` 的原始碼：

- 識別碼是這個組態的那一種 app 的（Debug 是 `tw.iamreal.app.dev`，Release 是 `tw.iamreal.app`，TestApp 是 `tw.iamreal.app.test`；別的組態一律不過），圖示下面的名稱是 `design/copy/app.md` 給那一種 app 的；build 號碼在那一種 app 的範圍裡（[版本和 build](upload-to-testflight.md#版本和-build)）；環境是那個組態的（Release 是 `IAMREAL_ENV_PRODUCTION`，Debug、TestApp 是 `IAMREAL_ENV_TEST`），執行檔裡有自己網站的兩個網址、沒有另一個網站的（正式 app 也不能有 `test-app.iamreal.tw`）。卡片簽的是不是那一份證明紀錄的場合字串，它從執行檔看不出來（兩條場合字串都寫死在核心裡），由 `Tests/BuildTests.swift` 檢查
- `UIDeviceFamily` 只有 iPhone
- app 裡有 `PrivacyInfo.xcprivacy`，內容就是 `App/PrivacyInfo.xcprivacy` 的；它寫不追蹤、沒有追蹤的網域；它申報的 required reason API 和 app 用到的一樣，不多不少（[privacy manifest](privacy-manifest.md)；用到與否看 `App/` 原始碼裡的名稱和執行檔引用的函式）。看不到的：這些名稱看不出來的用法，和理由代碼寫得對不對
- 內建的見證資料及解開的兩代證明金鑰符合 `circuits/card-proof/artifacts.sha256`
- app 裡沒有任何執行檔連結 `AdSupport` 或 `AppTrackingTransparency`；沒有 `Frameworks/`；專案檔沒有 Swift 套件。這是「沒有第三方 SDK」能從建置看出來的部分
- 原始碼沒有 `identifierForVendor`
- entitlement 是那一種 app 的：讀卡只有 `TAG`；正式 app 的 app 網域只有 `app.iamreal.tw`，測試 app 只有 `test-app.iamreal.tw`，開發用 build 沒有（[app 網域](app-domain.md)）
- 只有 `App/FaceLink.swift` 可用 `onOpenURL` 接收[單張卡面連結](app-domain.md#app-網域)。`onContinueUserActivity`、`NSUserActivity`、app 或 scene 的 delegate 等接收網址的 API 仍會被擋下，`Info.plist` 沒有 `CFBundleURLTypes`
- `App/` 的原始碼沒有寫 log 或標準輸出的呼叫（`print`、`NSLog`、`os_log`、`Logger`、`FileHandle.standardError`、`fatalError` 等），Debug 也沒有；`device-core/` 兩個套件的 `src/` 沒有 `println!`、`eprintln!`、`dbg!`，也沒有拿 `stdout()`、`stderr()`。所以 release build 自己不輸出 log
- 模擬器的 Debug 以外的 app，執行檔裡沒有 `idc_testing_session_open` 和測試用函式庫的記號（[模擬器的函式庫認測試金鑰](build-and-test.md#模擬器的函式庫認測試金鑰)）
- Swift 經 `App/Bridge.h` 呼叫核心、公開證明金鑰的對映函式和 iOS 行程記憶體 API。測試另經 `Tests/Bridge.h` 開啟信任假發證金鑰的工作階段。

這些檢查照原始碼和執行檔的名稱找：
- **核心 panic 時 Rust 會印一行。** C 函式的邊界會接住 panic、回 `IDC_ERR_INTERNAL`，但 Rust 預設在接住之前先把 panic 的訊息和位置寫到標準錯誤。訊息是固定的字串（`device-core/README.md`「錯誤裡沒有值」），不含卡片、憑證、帳號的內容；要不要連這一行都不印，是 `device-core/` 的事

拉取請求的檢查另外建一次 Release 的組態，並 archive 正式 app 和測試 app 各一次，讓這些檢查也對三種 app 跑過。

`check-app-test.sh` 測的是 `check-app.sh` 自己：它把建好的 app、原始碼、兩個 `Bridge.h`、`Config/`、專案檔的副本各改壞一處，或換掉 Xcode 給的設定，確認每一種都被擋下、而且訊息說的是那個問題。拉取請求的檢查只在改到下面的檔時跑它（和 `check-archive-test.sh`）：`check-app.sh`、`check-app-test.sh`、`check-proving-key.py`、`check-archive.sh`、`check-archive-test.sh`、`archive.sh`、`Config/`、`IamrealApp.xcodeproj/`、`App/PrivacyInfo.xcprivacy`、`App/Bridge.h`、`Tests/Bridge.h`，`device-core/` 裡寫著 `idc_testing_session_open` 這個名稱的兩個檔（`prover/src/lib.rs`、`include/iamreal_device_core_testing.h`；測試有兩案靠模擬器 Debug 的執行檔裡有這個名稱），和工作流程自己的幾個檔。合併後 `main` 上的檢查照同一份清單決定要不要跑 `check-app-test.sh`（比對推送前的 `main`），`check-archive-test.sh` 每次都跑；每晚的 `ios-card-proof-nightly.yml` 完整跑一次 `check-app-test.sh`（[驗證 iOS 檢查能擋下不合格建置的測試](../../.github/docs/README.md)）。`check-app.sh` 讀的其他東西（`App/` 其他的原始碼、`device-core/` 其他的檔、app 包進去的檔）不在裡面，所以改了它們、`check-app.sh` 照樣通過、測試的某一案卻不成立時，拉取請求和合併後 `main` 上的檢查都看不出來，當晚的每晚執行才失敗。不想等到隔天才發現時，先在本機跑一次 `./check-app-test.sh`（[`build-and-test.md`](build-and-test.md)）；每晚的執行失敗時，另開一張拉取請求修 `check-app-test.sh` 或 `check-app.sh`（`.github/docs/README.md` 同一段寫了怎麼分辨）。
