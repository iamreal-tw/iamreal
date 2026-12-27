# 貢獻規範

硬限制、語言、目錄的規矩在 `CLAUDE.md`；用詞在 `GLOSSARY.md`；決策在 `docs/adr/`。這一份是每個變更都要符合的規範，`/code-review` 照它檢查。

## 第一次來的人

維護者只有一個人。為了把時間留給真的能改善專案的事，請照下面的做法。

**回報問題、提建議：開 issue。** 一張 issue 講一件事，寫清楚你看到什麼、預期什麼。安全問題請照 [`SECURITY.md`](SECURITY.md) 私下回報，不要開公開的 issue。

**想改程式或文件：先開 issue 討論，維護者同意做法之後再開 PR。** 錯字、失效的連結這類小修正可以直接開 PR。

**這些改動不收外部的 PR，請開 issue 說明：**

- 電路、過卡的核心、匿名編號的算法
- 規格（`spec/`）、ADR、對使用者的隱私承諾
- 部署和發布用的工作流程
- 新增外部套件

**PR 要符合這份規範其餘的部分**，並在說明裡寫出你實際跑過哪些檢查、結果是什麼。可以用 AI 工具寫，但送出的人要自己看懂、自己負責。

**維護者可能直接關閉，不另外說明：** 沒有對應 issue 的 PR、看得出沒有實際跑過的 PR、同樣內容重複送出的 issue 或 PR、和這個專案無關的內容。

這個程式庫的 issue 同時是開發用的工作清單。請不要在進行中的工作底下留言要求改變範圍；有不同的想法，另外開一張 issue。

## 保持簡單（KISS）

主動找能拿掉的規則、機制和流程。每多一層保護，先想清楚它防什麼、發生的可能性、後果有多嚴重，以及長期維護要付出什麼代價。保護帶來的好處值得這些代價才加。後果輕微、容易挽回時，優先選簡單的做法。加嚴和放寬都要衡量。

衡量出錯的後果時，問兩個問題。

- **雙向門**　做錯了，能不能輕易恢復原狀？退回程式後，已經造成的影響也要算進去。
- **爆炸半徑**　做錯了，會影響多少人、多少系統、多少資料？

容易退回、影響小，就大膽簡化。越難退回、影響越廣，越值得事前把關。

審查新增的規則、機制和流程時，問「拿掉它會怎樣？有沒有更簡單的做法？」用雙向門和爆炸半徑衡量後果。複雜度超過它帶來的好處，也算審查發現的問題。

## 先停下來問的情況

在 issue 或 PR 上問，等回覆再做：

- 變更可能改變或違反 `CLAUDE.md` 的硬限制
- 票上沒定的設計選擇，會改變產品對外的承諾，或造成難以挽回的後果
- 畫面上要新增的文字涉及隱私承諾、產品定位或使用者權益，先把文字給維護者看，等同意再用
- 需要新增外部套件

除了上面列的情況，票上沒定、又有幾種合理做法時，由貢獻者選最簡單的一種，在 PR 說明裡交代理由。

## 改之前要先給維護者看文字的文件

ADR、`CLAUDE.md`、`GLOSSARY.md`、`docs/design/principles.md`、這一份。PR 的說明裡把改前和改後的句子並排列出來。

`spec/`、`docs/api/`、`design/copy/` 可以直接改，在 PR 的說明裡寫改了什麼。

## 畫面上的字

除了「先停下來問的情況」列出的文字，其餘新增的文字由貢獻者自行決定，照下列規定寫進 `design/copy/` 並做文字審查。

- 畫面上的每一句都寫在 `design/copy/`，畫面逐字照它。要改一句話，文字檔和畫面在同一個 PR 裡一起改
- 測試直接讀 `design/copy/` 來比對畫面
- 標題字型收的字是固定的字表 `design/fonts/charset.txt`，改字不必重做字型。用到字表裡沒有的字時，`worker/` 的字型測試會列出缺的字：把字加進字表，跑 `design/fonts/subset.sh`，字表和產生的字型檔一起提交（`design/fonts/README.md`）
- 寫任何給人看的句子之前，讀 `docs/design/principles.md`
- 改了對外的文字（`design/copy/`、根目錄的 `README.md`、商店頁的文字、教外人自己驗證的說明）之後，用 `/iamreal-writing-review` 審查：Editorial 看語體和搭配，照它改完之後，Fact Review 比對程式、ADR 和原稿，確認技術事實和隱私承諾沒有變。其餘各目錄的 `README.md` 和 `docs/` 是寫給貢獻者的，照 `CLAUDE.md`「目錄」寫

## 規則和算法只有一份

- 紀錄規則有三份實作：Go 的 `prooflog/`（獨立驗證的指令用）、TypeScript 的 `protocol/`（後端和網頁版共用）、Rust 的 `device-core/`（Android 和 iOS 共用，ADR-0034）。後端、裝置和指令呼叫它，自己不判斷一筆紀錄有效或無效
- 改紀錄規則時，`spec/record-rules.md`、`spec/vectors/`、Go、TypeScript、Rust 在同一個 PR 改好，紀錄規則的版本號加一號（ADR-0030）
- 改到紀錄規則的函式（`protocol/` 的 `applyRecord`、`applyList`，Go 的 `prooflog/rules.go`，Rust 的 `device-core/checks/src/record_rules.rs`）而版本號沒有加：PR 的說明寫明存著的卡片狀態為什麼不受影響。什麼樣的修改要加一號，寫在 `spec/record-rules.md`「The version number」
- 上線起，改紀錄規則的 PR 附上新舊兩版在最新的正式的證明紀錄裡逐筆比較的結果：全部相同才往回套用，否則寫明生效日（ADR-0031）
- 兩種以上語言都實作的算法，測試讀 `spec/vectors/` 裡同一份標準答案
- Go、TypeScript、Rust（`device-core/`，ADR-0034）的實作互不引用，只共用 `spec/`：不複製另一種語言的程式，也不從它產生。改 `spec/` 裡三種語言都有的算法時，規格、標準答案和三份實作在同一個 PR 改好

## 頁面

- 訪客看的頁面由後端產生，只載入自己網域的程式檔，沒有行內的程式：回 `200` 的每一頁載入使用統計的程式（ADR-0032），有幾頁另外載入自己的程式（例如複製按鈕、示範、「更多」）。要再加程式時用自己網域的檔案，並在 PR 的說明裡寫換到了什麼
- 頁面載入自己網域的資源。島民證明和查詢頁可以嵌入 Threads 個人檔案。過卡頁面從資料網域下載清冊存檔，從證明金鑰網域下載金鑰（ADR-0027）
- 每一種頁面送的安全標頭定義在一個地方，README 寫明每一項的理由

## 測試資料

- 範例和測試用假資料：帳號 `@alice`、短編號 `7K2Q9FM4XD`
- 測試、截圖、PR 裡出現的卡片、憑證、PIN 都是假的
- 測試或截圖需要真實的第三方帳號時，用大型機構或政府單位的官方帳號

## 套件

- 用精確的版本，lockfile 進版控
- 選發布滿 7 天的版本

## 部署會執行到的東西

合併到 `main` 會部署測試網站，推版本標籤會部署正式網站；部署的工作拿著部署的權杖（ADR-0029）。維護者手動觸發的工作流程把 app 建置、簽章，傳到商店的測試軌道（ADR-0036）。所以 PR 動到下面任何一項，要逐行看，PR 的說明寫出改了什麼、為什麼。

第一級的變更都要經維護者同意才合併。涉及正式發版、金鑰或權限的改動，由維護者親自逐行看。其餘由維護者指定的審查者逐行看，整理改動重點和影響，交給維護者確認。

- `.github/workflows/` 裡第二級沒有列的任何檔案：部署、上傳、每天獨立驗證、重跑 iOS 檢查的工作流程（`deploy-*.yml`、`upload-*.yml`、`reverify.yml`、`rerun-ios.yml`；後兩個拿不到金鑰，也在這一級）
- 這些工作流程呼叫的任何腳本，不論在哪個目錄；檢查也用的 `gradle-retry.sh` 在內
- 檢查部署建置的程式：`worker/scripts/`、`studio/scripts/` 的 `deploy-build-checks.ts`
- wrangler 的設定檔裡註解以外的部分，特別是 `build.command`：部署時會執行它（[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)）
- app 的建置設定和建置腳本：`android/` 的 Gradle 設定（`*.gradle.kts`、`gradle.properties`、`gradle/`）、`build-native.sh`、`fetch-zig.sh`、`zig.sha256`；`ios/` 的 Xcode 專案檔（`IamrealApp.xcodeproj/`）、`Config/`、`build-core.sh`、`archive.sh`、`check-archive.sh`、`check-app.sh`、`ExportOptions.plist`；`device-core/` 的 `Cargo.toml`、`Cargo.lock`、`.cargo/config.toml`、`rust-toolchain.toml`、下載的腳本和它們的雜湊檔。建置的工作拿不到上傳的金鑰，但它做出來的檔就是簽章後傳到商店的那一個（ADR-0036，`.github/docs/README.md`）
- `worker/site/` 裡 wrangler 上傳的檔：`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js` 會在訪客的瀏覽器裡執行（`count.js` 由 `worker/scripts/site-files.ts` 從 `protocol/src/families.ts`、`protocol/src/counts.ts` 的三個值和 `worker/count/visitor.js` 寫出；`demo.js` 從 `worker/src/teaching-animation.ts` 和 `worker/demo/player.js` 寫出；改的是來源的檔，和寫出來的一起看）；`_headers`、`_redirects` 不會被執行，但決定過卡頁面、樣式表和這六支程式帶什麼標頭、哪個網址送哪個檔（`worker/README.md`「Static Assets」）
- `studio/src/editor-script.ts` 由設計師後台以 `/editor.js` 提供，會在設計師的瀏覽器裡執行
- `package.json` 的 `scripts`，特別是 `preinstall`、`install`、`postinstall`、`prepare`：安裝套件時就會執行
- 新增的套件、lockfile 裡的變動：解析到的網址和雜湊要對得上公開的套件庫
- 安裝套件和 wrangler 啟動時會讀的檔：`.npmrc`、`.pnpmfile.cjs`（或 `.mjs`、`.js`）、`pnpm-workspace.yaml`、`worker/`、`studio/` 底下的 `.env*`

第二級，拿不到部署、上傳金鑰的工作流程和它們呼叫的腳本，維護者指定的審查者逐行看過、`/code-review` 找到的問題修完、符合「完成的定義」裡的合併條件就可以合併：

- `checks*.yml`、`android-flow.*`、`android-emulator.sh`、`cache.yml`、`changed-paths.sh`、`pr-description.yml`、`watch-test.yml`。它們的權杖只能讀
- wrangler 的設定檔裡的註解

兩級的工作流程都照這兩條：

- 用的 action 一律釘在完整的 commit SHA，不用標籤或分支
- 用 `pull_request_target` 觸發，或把 secrets 交給建置、測試的步驟：不接受

外人的 PR 不分級：`/code-review` 照這份清單列出動到哪幾項、每一項改了什麼；動到任何一項，維護者自己看過才合併。

## 工作時對外的請求

- 讀公開的頁面；被要求登入、註冊、送表單，或被擋下來時，停在那裡，把它當成結果寫下來
- 請求用一般的 `User-Agent`，內容不帶這個專案的名稱和任何人的個人資料
  - 例外：後端的清冊鏡像對內政部送的請求。照 Cloudflare 的文件，Worker 送出的每個請求會被加上 `CF-Worker` 標頭，值是 Worker 所在 zone 的名稱，在這裡會是 `iamreal.tw`（[Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)）；程式拿不掉它，維護者知道並接受。程式自己加的內容照上面那一句
- 本機的測試頁用 `http://127.0.0.1:<埠>` 開

## 寫進這個程式庫的字

- 程式、提交訊息、issue、PR、文件，都當作已經公開
- 關於具名公司、機關或個人的說法，附可以查的來源

## 完成的定義

PR 的說明要寫出它關的票（`Closes #N`、`Fixes #N`、`Resolves #N`）或只是相關的票（`Refs #N`）；一個都沒有，`pr-description` 檢查失敗，合併後票也不會自動關。

PR 的說明照 `/pr` 的格式。完成是這三件：

1. 合併前要等基本檢查（`checks.yml`）和票號檢查（`ticket`）通過。依路徑應跑的電路重建與標準答案比對（`circuits`）也要通過。

   一般 PR 不用等瀏覽器、iOS 和 Android 完整過卡流程這三項慢檢查。合併後追蹤 `main` 的結果，失敗就立刻修正或退回。改到過卡核心或這三個工作流程本身時，合併前要等三項中應跑的檢查全過。改到 iOS 建置或測試方式時，也要等 iOS 通過。

   哪些檢查應跑，照工作流程的路徑規則判斷。本機指令見各目錄 `README.md`。
2. CI 不跑、要自己做的只有兩件：動到過卡核心時，跑 iOS 的完整過卡流程（`ios/docs/build-and-test.md`「用假卡片過卡」）；動到 Android app 的畫面時，拍改到的那幾張截圖，放在 PR 的說明裡（GitHub Actions 不拍它們，`design/screens/README.md`「重拍」）。上線起改紀錄規則要附的逐筆比較另外算，見「規則和算法只有一份」
3. 「Evidence」附上各項檢查的執行連結和前一項的結果。網站和 iOS 的截圖從該次執行的 Artifacts 下載，檔名分別是 `screens-web` 和 `screens-ios`

過卡核心是讀卡、PIN、算證明、送出的程式：

- `device-core/`
- `android/jni/`、`android/build-native.sh`，和 `android/app/src/main/kotlin/tw/iamreal/app/` 的 `card/`、`core/`、`flow/`、`backend/`、`Wiring.kt`、`ui/Model.kt`
- `ios/App/` 的 `Card.swift`、`CardChannel.swift`、`GpkiCard.swift`、`NFCCard.swift`、`DeviceCore.swift`、`Bridge.h`、`CardProofFlow.swift`、`CardProofModel.swift`、`Backend.swift`、`CRLNumbers.swift`
