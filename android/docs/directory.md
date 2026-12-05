## 目錄

| 路徑 | 內容 |
|---|---|
| `app/src/main/kotlin/tw/iamreal/app/core/` | `DeviceCore`：Kotlin 呼叫核心的唯一入口，每個函式對應 `device-core/include/iamreal_device_core.h` 的一個 C 函式。失敗時丟 `DeviceCoreException`，裡面只有代碼 |
| `app/src/main/kotlin/tw/iamreal/app/flow/` | `CardProof`：一次過卡，沒有畫面，順序照 `web/src/flow.ts`；每一項檢查和計算都交給核心。`Counts`：使用統計和過卡裝置編號。`Platforms`：app 自己認得的平台（只有 Threads） |
| `app/src/main/kotlin/tw/iamreal/app/card/` | 「卡片」這一層：介面（`Card.kt`），和用 NFC 讀真卡片的三個檔（[讀卡](card-reading.md)） |
| `app/src/main/kotlin/tw/iamreal/app/backend/` | 送給後端和清冊鏡像的請求 |
| `app/src/main/kotlin/tw/iamreal/app/faces/` | 選卡面：讀卡面的清單（`FaceList.kt`），清單放在記憶體裡，5 分鐘內不重新取得（`FaceLists.kt`），預覽、換卡面和換卡面的許可（`FaceChoice.kt`；許可存在哪裡見[換卡面的許可](face-permit.md)）。畫面在 `ui/Faces.kt`、`ui/FacesView.kt` |
| `app/src/main/kotlin/tw/iamreal/app/feedback/` | 意見回饋送出的內容和規則（`Feedback.kt`），截圖在手機上重新編碼（`Screenshots.kt`）。[意見回饋](feedback.md) |
| `app/src/main/kotlin/tw/iamreal/app/reminder/` | 過卡提醒：下次提醒的日子怎麼算、存什麼（`Reminders.kt`），日子和時刻的寫法（`When.kt`），系統的鬧鐘、通知和接收器（`Phone.kt`） |
| `app/src/main/kotlin/tw/iamreal/app/ui/` | 啟動畫面和過卡的畫面（Compose）、每一種過卡走哪幾個畫面（`Route.kt`）、感應的面板、哪個情況顯示 `design/copy/` 的哪一句、主題的數值（`Theme.kt`）；提醒的畫面和設定頁（`Reminder.kt`）；意見回饋的表單（`Feedback.kt`） |
| `app/src/main/kotlin/tw/iamreal/app/TestSite.kt` | 測試網站的網址和測試的證明紀錄的編號，只寫在這裡 |
| `app/src/release/`、`app/src/trial/`、`app/src/debug/` | 正式 app、測試 app、開發用 build 各自的 `Environment.kt`（連哪個網站、簽哪一份證明紀錄、商店頁），測試 app 和開發用 build 各自的名稱（`res/`；正式 app 的在 `src/main/res/`）。[三種 app](three-apps.md) |
| `app/src/app-domain/` | 正式 app 和測試 app 宣告 app 網域的 `AndroidManifest.xml`，主機從 `app/build.gradle.kts` 的 `appDomains` 填。[app 網域](app-domain.md) |
| `app/src/real/` | 發出去的安裝檔和用線裝的建置接到什麼（`Target.kt`）：`Environment.kt` 的網站、NFC 讀的卡片、核心自己的 session |
| `app/src/fake/` | 只給模擬器測試的建置（build type `fake`）：假卡片、本機的後端、認測試金鑰的 session，和它自己的 `Environment.kt` |
| `app/src/testing/` | `TestingCore`：測試用的函式庫才有的那一個函式。只編進 `fake` 和單元測試 |
| `test/` | 模擬器上過卡的測試（Node），見[模擬器上過一次卡](build.md#模擬器上過一次卡)；它也拍商店頁的截圖（[商店頁的圖片](store-images.md)）。畫 app 的圖示、商店頁的圖示和主題圖片的 `AppIcon.java`（[圖示](icon.md)） |
| `jni/` | JNI 那一層（C）：把 `idc_` 的 C 函式包成 Kotlin 呼叫得到的函式。照 `device-core/README.md`「C 函式的慣例」釋放和清除；只呼叫 `idc_` 開頭的函式 |
| `build-native.sh` | 編 `device-core/` 的靜態函式庫，和 JNI 那一層連結成 `libiamreal_device_core_jni.so` |
| `fetch-zig.sh`、`zig.sha256` | 下載 Zig 0.15.1，核對 SHA-256 |
| `bundled.sha256` | 包進安裝檔的電路檔和驗證金鑰的 SHA-256。參數檔的在 `device-core/crs.sha256`，由 `device-core/fetch-crs.sh` 下載（和 iOS 共用） |
| `app/build.gradle.kts` | 識別碼、build 號碼、`minSdk`、函式庫和內建的檔案怎麼進安裝檔、建置時的檢查 |
| `gradle/verification-metadata.xml` | Gradle 下載的每個外掛和程式庫的 SHA-256 |
