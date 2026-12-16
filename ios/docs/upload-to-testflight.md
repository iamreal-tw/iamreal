## 上傳到 TestFlight

正式 app（Release，`tw.iamreal.app`）和測試 app（TestApp，`tw.iamreal.app.test`）只從 GitHub Actions 上傳（ADR-0036），各一個工作流程：`.github/workflows/upload-ios.yml` 和 `upload-ios-test.yml`。兩個一樣只能手動觸發，維護者或維護者電腦上的 coding agent 在 `main` 上觸發：

```
gh workflow run upload-ios.yml --repo iamreal-tw/iamreal --ref main -f commit=<提交>   # 正式 app
gh workflow run upload-ios-test.yml --repo iamreal-tw/iamreal --ref main                # 測試 app
```

測試 app 建最新的 `main`；正式 app 建給的提交，那個提交要先上傳過測試 app，否則第一個工作 `tested` 在建置之前就停（[發正式版](release.md)，[正式 app 只建上傳過測試 app 的提交](../../.github/docs/tested-commit.md#正式-app-只建上傳過測試-app-的提交641)）。

兩個工作流程都只上傳 commit status `full-flow` 是成功的提交（兩個 app 的完整過卡流程在那個提交上通過，#837）：測試 app 的第一個工作 `full-flow` 檢查觸發時 `main` 最新的提交，正式 app 的 `tested` 檢查給的提交；不是成功的就在建置之前停下，訊息寫出原因（[上傳的提交要有 `full-flow`](../../.github/docs/full-flow.md#上傳的提交要有-full-flow837)）。`main` 剛合併了 PR 時，最新的提交要等合併後的測試跑完才能上傳。

合併到 `main` 不會上傳。上傳成功之後，App Store Connect 處理完那個 build，TestFlight 的內部群組「維護者」自動收到（[#161](https://github.com/iamreal-tw/iamreal/issues/161)；測試 app 的 App Store Connect 那一筆和它的群組是 #485）。兩個工作流程用同一個 environment `app-test`、同一把金鑰。`build` 除了取出的提交（正式 app 是 `tested` 交下來的，測試 app 是最新的 `main`），只差在 archive 的那一步（`archive.sh` 帶不帶 `--test-app`、build 號碼）；`upload` 只差在描述檔和核對的識別碼；正式 app 在它們前面多一個 `tested`（[發正式版](release.md)）。識別碼來自組態（`Config/Test.xcconfig`），工作流程和 `archive.sh` 都不給；檢查的腳本（`check-app.sh`、`check-archive.sh`）照組態核對它是不是那一個。

### 工作

正式 app 的 `upload-ios.yml` 在這兩個工作前面多一個 `tested`，在 Ubuntu 的 runner 上確認給的提交上傳過測試 app（[正式 app 只建上傳過測試 app 的提交](../../.github/docs/tested-commit.md#正式-app-只建上傳過測試-app-的提交641)）；測試 app 沒有。

| | `build` | `upload` |
|---|---|---|
| 拿得到金鑰 | 不能 | 能：environment `app-test` 的 App Store Connect API 金鑰（開發者角色的團隊金鑰，#161）、Apple Distribution 發布憑證和描述檔（#143），那個 environment 只讓 `main` 上的執行拿 |
| 跑什麼 | 這個程式庫的程式：`build-core.sh device`，再 `archive.sh`（測試 app 是 `archive.sh --test-app`） | 不取出程式庫、不跑它的任何腳本：解開 `build` 交下來的 tar 檔，把團隊代號寫進 `ExportOptions.plist`，把發布憑證放進自己的鑰匙圈、裝好描述檔，先簽一次檢查 entitlement，再用 Xcode 的 `xcodebuild -exportArchive` 簽章、上傳 |
| 交出去的 | archive 包成一個 tar 檔（artifact 不保留檔案的權限），加 `ExportOptions.plist` | 上傳到 App Store Connect |

- **`archive.sh`** 做 Release（帶 `--test-app` 時 TestApp）的 archive，不簽章（`CODE_SIGNING_ALLOWED=NO`；這個工作沒有能簽章的東西），最後跑 `check-archive.sh`。建置時 `check-app.sh` 照常當最後一個建置階段跑。
- **archive 之後用 entitlement 檔簽一個 ad hoc 的章。** 沒有簽章的 archive 裡沒有 entitlement，Xcode 匯出時只用它在 app 上找得到的：第一次手動簽章（[run 46001796708](https://github.com/iamreal-tw/iamreal/actions/runs/46001796708)，#143）簽出來的 app 沒有 NFC，`upload` 的檢查擋下了。所以 `build` 在 `archive.sh` 之後跑 `codesign --sign -`（ad hoc：不用金鑰、不用團隊）帶那個 app 的 entitlement 檔（正式 app 是 `Config/IamrealAppProduction.entitlements`，測試 app 是 `Config/IamrealApp.entitlements`），交下去的 app 就帶著 entitlement；`upload` 的匯出再用發布憑證重簽。
- **`check-archive.sh`** 確認要上傳的就是那一個 app：識別碼 `tw.iamreal.app`（帶 `--test-app` 時 `tw.iamreal.app.test`）；版本和 build 是給它的那兩個數字，app 裡和 archive 自己的紀錄都是；app 有圖示（App Store Connect 不收沒有圖示的 build）；app 裡只有執行檔、Xcode 放的 `Info.plist`、`PkgInfo`、編好的圖示（`Assets.car` 和給舊版 iOS、給 iPad 相容模式的兩張 PNG）和[包進 app 的檔案](bundled-files.md)那張表的每一個（privacy manifest 也在裡面），沒有測試（`PlugIns/`，假卡片在裡面）、沒有別的檔，執行檔裡沒有 `FakeCard`；再以那個組態跑一次 `check-app.sh`（build 號碼在那個 app 的範圍裡、連自己的網站、沒有另一個網站的網址、沒有測試用的函式庫 `idc_testing_session_open`、內建的檔和程式庫的相同）。卡片簽哪一份證明紀錄的場合字串，執行檔裡看不出來（兩條都寫死在核心）；它跟著網址走：`App/AppEnvironment.swift` 在同一個編譯條件底下定網址和證明紀錄，執行檔裡是哪個網站的網址，編進去的就是那一支；`Tests/BuildTests.swift` 確認測試那一支簽 `iamreal-test:public:0`，並讀原始碼確認正式那一支指定的是正式的證明紀錄。
- **簽章用維護者做的發布憑證，手動簽章**（[#143](https://github.com/iamreal-tw/iamreal/issues/143)）。開發者角色的 API 金鑰用不了 Apple 代管的發布憑證（第一次執行 [run 45933174888](https://github.com/iamreal-tw/iamreal/actions/runs/45933174888)：「You haven't been given access to cloud-managed distribution certificates」），API 金鑰也沒有地方另外給這個權限；它也不能建發布用的描述檔（[Roles](https://developer.apple.com/help/account/access/roles/)：「Create and delete distribution provisioning profiles」開發者那一欄是空的）。所以照 ADR-0036 的備案，維護者做一張 Apple Distribution 憑證和兩份 App Store 描述檔（兩個 app 各一份），放進 `app-test`，`ExportOptions.plist` 寫 `signingStyle` `manual`、`signingCertificate` `Apple Distribution`，描述檔在 `upload` 裡照識別碼寫進 `provisioningProfiles`。API 金鑰只用來上傳。不改用 App Manager 或 Admin 角色的金鑰：兩個都能送審（同一頁的「Submit apps」）。
- **`app-test` 裡簽章用的 secret**：

  | 名稱 | 內容 | 哪個工作流程用 |
  |---|---|---|
  | `IOS_DIST_P12_BASE64` | Apple Distribution 憑證和它的私鑰，`.p12`，base64 | 兩個 |
  | `IOS_DIST_P12_PASSWORD` | `.p12` 的密碼 | 兩個 |
  | `IOS_APPSTORE_PROFILE_BASE64` | `tw.iamreal.app` 的 App Store 描述檔，base64 | `upload-ios.yml` |
  | `IOS_TEST_APPSTORE_PROFILE_BASE64` | `tw.iamreal.app.test` 的 App Store 描述檔，base64 | `upload-ios-test.yml` |

  描述檔要包含 NFC Tag Reading 和 Associated Domains：`upload` 檢查描述檔是這個 app、這個團隊，允許 NFC 的 `TAG`，而且有 Associated Domains，不是就停。App ID 的能力改了，描述檔就失效要重做（[Enable app capabilities](https://developer.apple.com/help/account/identifiers/enable-app-capabilities/)：「Provisioning profiles that contain a modified App ID become invalid.」）。
- **憑證和描述檔有到期日，到期前要換。** 到期日在 Apple Developer 網站的 Certificates、Profiles 頁上看得到；換的時候維護者重做、換掉上面的 secret。`.p12` 用「鑰匙圈存取」匯出：OpenSSL 3 預設的加密方式做的 `.p12`，`security import` 可能讀不了。撤銷憑證時，App Store 上的 app 不受影響，但已經上傳、還沒送審的 build 可能變成無效（[Certificates overview](https://developer.apple.com/help/account/certificates/certificates-overview/)）。
- **先簽一次、不上傳，檢查 entitlement。** Xcode 簽出來的 entitlement 要到這裡才看得到；`upload` 先用 `destination` `export` 簽一次，從簽好的 app 讀出 entitlement，要和那個 app 的 entitlement 檔相同，不多不少：`com.apple.developer.nfc.readersession.formats` 剛好是 `TAG` 一個，`com.apple.developer.associated-domains` 剛好是一個（正式 app `applinks:app.iamreal.tw`，測試 app `applinks:test-app.iamreal.tw`）（[app 網域](app-domain.md)）；識別碼要對，才往下簽章上傳。
- **團隊代號**是 environment `app-test` 的 variable `APPLE_TEAM_ID`（不是 secret：每個簽過的 app 裡都看得到它）。archive 只有 ad hoc 的章、沒有團隊，匯出要知道用哪個團隊（`xcodebuild -help`：`teamID`「Defaults to the team used to build the archive」）。沒有設這個 variable，`upload` 在拿到金鑰之前就失敗。團隊代號不寫進程式庫（[怎麼用線裝到手機](install-by-cable.md)）。
- **`manageAppVersionAndBuildNumber` 是 `false`**：版本和 build 用 `archive.sh` 給的，Xcode 不另外改。`uploadSymbols` 是 `true`：Apple 收到當機報告時能還原成函式名稱（[#94](https://github.com/iamreal-tw/iamreal/issues/94)：當機只看商店自己的報告）。

### 版本和 build

- **版本是觸發那一天的台灣日期**，年.月.日、不補零，例如 `2026.11.5`、`2026.11.21`。App Store Connect 的版本只收三個整數（[`CFBundleShortVersionString`](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleshortversionstring)：「The required format is three period-separated integers」），所以同一天上傳第二次不加 `.1`（網站的標籤才加，ADR-0029），版本相同，靠 build 分（ADR-0036）。TestFlight 同一個版本可以有好幾個 build。
- **build 號碼，三種 app 各一段**（ADR-0036「測試網站的最低版本」）：
  - 正式 app：`upload-ios.yml` 的執行編號（`GITHUB_RUN_NUMBER`），1 到 999,999
  - 測試 app：`upload-ios-test.yml` 的執行編號加 1,000,000，1,000,000 到 1,999,999
  - 開發用 build：專案檔 Debug 的 `CURRENT_PROJECT_VERSION`，固定 2,000,000

  為什麼這樣編：測試網站的最低版本（ADR-0035）只分 Android 和 iOS，不分是哪一個 app。測試網站的最低版本調到 1,000,000，就擋下還連著測試網站的正式 app 舊 build（商店放行正式 app 那天由維護者調），而測試 app 和開發用 build 的號碼都比它大，照樣能過卡。測試 app 的上傳另外一個工作流程，是因為執行編號各自數，兩個 app 的號碼不會交錯。`check-app.sh` 在每次建置時擋住範圍外的號碼，archive 也一樣（`check-archive.sh` 再以那個組態跑它）。開發用 build 每次都是同一個號碼，裝新的會蓋掉舊的
- **執行編號每次觸發加一**，同一次執行重跑時不變。重跑一個已經傳上去的執行，App Store Connect 會拒收同一個 build；要再傳就重新觸發一次。
- **執行編號跟著工作流程走。** `upload-ios.yml` 或 `upload-ios-test.yml` 改名、或刪掉再加回來，GitHub 當成新的工作流程，編號從 1 重來，比 App Store Connect 上已有的小，上傳會被拒。到那時候在那個工作流程給 `archive.sh` 的 build 加上一個固定的數（上一次的 build），並寫在這裡；加了之後還是要在那個 app 的範圍裡。沒有改成從 App Store Connect 讀最新的 build 再加一：`build` 沒有金鑰，build 要在建置時寫進 app。

### 合併後才驗得到的

這個工作流程只在 `main` 上、手動觸發才跑，拉取請求的檢查跑不到上傳的那一半：

- `build` 交下去的 tar 檔、`upload` 解開它和把團隊代號寫進 `ExportOptions.plist`：第一次執行（run 45933174888）都跑過了，失敗在之後的簽章
- `build` 的指令：`checks-ios.yml` 每次用同樣的 `archive.sh` 做一次 archive（`check-archive-test.sh` 在拉取請求上只有改到相關的檔才跑，#1084），所以拉取請求時就看得到；它沒有包成 tar 檔交下去
- `upload` 的手動簽章：鑰匙圈、描述檔、Xcode 簽章在 run 46001796708 都跑過了；還沒跑到的是開發者角色的金鑰能不能上傳（[Roles](https://developer.apple.com/help/account/access/roles/) 的「Upload builds」開發者那一欄寫要有 Certificates, Identifiers & Profiles 的權限，API 金鑰算不算有，文件沒有寫）、App Store Connect 收不收這個 build
- app 網域的 entitlement（#532）：Xcode 用重發的描述檔重簽時帶不帶上那個 app 的 `applinks:`（正式 app 的 `app.iamreal.tw` 還沒上傳過），要等兩個工作流程各跑一次才看得到；`upload` 先簽一次的那一步會看
- 讀卡的 entitlement（`Config/IamrealAppProduction.entitlements`、`Config/IamrealApp.entitlements`，[#174](https://github.com/iamreal-tw/iamreal/issues/174)）：沒有 ad hoc 簽章時，Xcode 簽出來的 app 沒有 NFC（run 46001796708）。有了 ad hoc 簽章之後，Xcode 重簽時會不會照它帶上 NFC，`upload` 先簽一次的那一步會看；不會的話那一步失敗，不會上傳

### 上傳之後維護者做的

正式 app 的 TestFlight 連正式網站；要在測試網站上測，用測試 app 的 TestFlight。Apple 的 [App Review Guidelines 第 2.2 節](https://developer.apple.com/app-store/review/guidelines/#beta-testing) 說明，放上 TestFlight 的 app 應該是預定公開發布的。

- **第一次觸發之前**：在 environment `app-test` 加 variable `APPLE_TEAM_ID`（團隊代號，2026-11-27 加了），和上面「簽章用的 secret」那張表的 secret（測試 app 的描述檔要等它的 App ID 註冊，#485）。

- **出口管制的加密問題。** `Config/Info.plist` 的 `ITSAppUsesNonExemptEncryption` 為 `NO`，不用每個 build 回答。（[Apple 的申報欄位說明](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)）

  app 用來保密的功能都由 iOS 提供。

  - 卡片安全通道以 CommonCrypto 執行 AES-128。app 用同一個 AES 運算組成 AES-CMAC。（[CardChannel.swift](../App/CardChannel.swift)）
  - 連伺服器用 `URLSession` 的 HTTPS。（[Backend.swift](../App/Backend.swift)）
  - 保存島民證明和寫入中斷標記時，都指定 iOS 檔案保護類別 `.completeFileProtectionUntilFirstUserAuthentication`。（[KeptProof.swift](../App/KeptProof.swift)、[InterruptedProof.swift](../App/InterruptedProof.swift)）

  circom 和 Spartan2 版的證明核心用 SHA-256、Poseidon 做雜湊，驗證 RSA 簽章，以及用亂數產生零知識證明。從程式庫根目錄執行下列指令，可重現 iPhone 版的 Rust 依賴樹。這份依賴樹和 `device-core/Cargo.lock` 都沒有 `aes`、`cbc`、`cipher`、`chacha20`、Noir 求解器或 Barretenberg。

  ```sh
  cargo +1.99.1 tree --locked --manifest-path device-core/Cargo.toml \
    --target aarch64-apple-ios --package iamreal-device-core --edges normal
  ```

  核對的依據是 iPhone 版的建置與連結設定、依賴樹和鎖定檔。這次未比對實機版封存檔的連結結果。（[build-core.sh](../build-core.sh)、[Xcode 連結設定](../IamrealApp.xcodeproj/project.pbxproj)）

  app 改用別的加密、或電路用到 AES 時，回頭重看這一項。

- **歷史紀錄（2026-11-27，build 3）。**

  > **出口管制的加密問題：已經寫在 `Config/Info.plist`，不用每個 build 回答。** App Store Connect 問「App 會使用哪種加密演算法？」，維護者 2026-11-27 對 build 3 選「未使用上方提及的任一種演算法」：app 拿來保密的加密只有連伺服器的 HTTPS（`URLSession`）和卡片安全通道的 AES-128、AES-CMAC（`App/CardChannel.swift` 經由系統的 CommonCrypto），都是系統的加密；`device-core/` 執行的只有雜湊、驗簽章和零知識證明。連結進來的零知識證明程式庫裡有 AES 的實作（Noir 的求解器依賴的 `aes`、`cbc` 套件，Barretenberg 的 `AES128Constraint`），但我們的電路沒有用 AES，這段程式不會執行，也不拿來保護任何資料；維護者知道這一點，仍然選上面那個答案（2026-11-28）。所以 `ITSAppUsesNonExemptEncryption` 是 `NO`：Apple 寫 `NO` 表示 app「including any third-party libraries you link against—either uses no encryption, or only uses encryption that’s exempt from export compliance requirements」（[ITSAppUsesNonExemptEncryption](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)）。app 改用別的加密、或電路用到 AES 時，回頭重看這一項。

- **對外測試的群組**：第一個 build 上傳之後才能建，關掉截圖回饋（#161）。

- **記錄商店版本（#1771）。** 正式 app 上傳成功後，照[持卡人手上的 app 對新後端過卡](../../.github/old-apps/README.md)「記錄商店版本」把那個 build 寫進 `.github/old-apps/store-builds.json`。

### 比對從 App Store 裝的 app

App Store 會對執行檔加 DRM，見 [Apple 的建置說明](https://developer.apple.com/documentation/xcode/reducing-your-app-s-size)。[Telegram 的比對說明](https://core.telegram.org/reproducible-builds) 需要越獄的手機才能取得執行檔，而且仍有檔案比不了。iOS 用和 Android 相同的核心與電路原始碼（ADR-0036）。TestFlight 裝的執行檔有沒有加密（`otool -l` 的 `cryptid`，正式 app 和測試 app 各看一次），上線後視情況查。
