# 貢獻規範

硬限制、語言、目錄的規矩在 `CLAUDE.md`；用詞在 `GLOSSARY.md`；決策在 `docs/adr/`。這一份是每個變更都要符合的規範，`/code-review` 照它檢查。

## 先停下來問的情況

在 issue 或 PR 上問，等回覆再做：

- 變更會碰到 `CLAUDE.md` 的硬限制
- 票沒有講、而且不只一種合理做法的設計判斷
- 畫面上需要一句 `design/copy/` 裡沒有的話
- 需要新增外部套件

## 改之前要先給維護者看文字的文件

ADR、`CLAUDE.md`、`GLOSSARY.md`、`docs/design/principles.md`、這一份。PR 的說明裡把改前和改後的句子並排列出來。

`spec/`、`docs/api/`、`design/copy/` 可以直接改，在 PR 的說明裡寫改了什麼。

## 畫面上的字

- 畫面上的每一句都寫在 `design/copy/`，畫面逐字照它。要改一句話，文字檔和畫面在同一個 PR 裡一起改
- 測試直接讀 `design/copy/` 來比對畫面
- 標題字型收的字是固定的字表 `design/fonts/charset.txt`，改字不必重做字型。用到字表裡沒有的字時，`worker/` 的字型測試會列出缺的字：把字加進字表，跑 `design/fonts/subset.sh`，字表和產生的字型檔一起提交（`design/fonts/README.md`）
- 寫任何給人看的句子之前，讀 `docs/design/principles.md`
- 改了對外的文字（`design/copy/`、README、商店頁的文字）之後，用 `/iamreal-writing-review` 審查：Editorial 看語體和搭配，照它改完之後，Fact Review 比對程式、ADR 和原稿，確認技術事實和隱私承諾沒有變

## 規則和算法只有一份

- 紀錄規則有三份實作：Go 的 `prooflog/`（獨立驗證的指令用）、TypeScript 的 `protocol/`（後端和網頁版共用）、Rust 的 `device-core/`（Android 和 iOS 共用，ADR-0034）。後端、裝置和指令呼叫它，自己不判斷一筆紀錄有效或無效
- 改紀錄規則時，`spec/record-rules.md`、`spec/vectors/`、Go、TypeScript、Rust 在同一個 PR 改好，紀錄規則的版本號加一號（ADR-0030）
- 改到紀錄規則的函式（`protocol/` 的 `applyRecord`、`applyList`，Go 的 `prooflog/rules.go`，Rust 的 `device-core/checks/src/record_rules.rs`）而版本號沒有加：PR 的說明寫明存著的卡片狀態為什麼不受影響。什麼樣的修改要加一號，寫在 `spec/record-rules.md`「The version number」
- 改紀錄規則的 PR 附上新舊兩版在最新的正式的證明紀錄裡逐筆比較的結果：全部相同才往回套用，否則寫明生效日（ADR-0031）
- 兩種以上語言都實作的算法，測試讀 `spec/vectors/` 裡同一份標準答案
- Go、TypeScript、Rust（`device-core/`，ADR-0034）的實作互不引用，只共用 `spec/`：不複製另一種語言的程式，也不從它產生。改 `spec/` 裡三種語言都有的算法時，規格、標準答案和三份實作在同一個 PR 改好

## 頁面

- 訪客看的頁面由後端產生，只載入自己網域的程式檔，沒有行內的程式：回 `200` 的每一頁載入使用統計的程式（ADR-0032），有幾頁另外載入自己的程式（例如複製按鈕、示範、「更多」）。要再加程式時用自己網域的檔案，並在 PR 的說明裡寫換到了什麼
- 頁面只載入自己網域的資源；例外有兩個：島民證明和查詢頁嵌入的 Threads 個人檔案，和過卡的頁面從資料網域下載的清冊存檔（ADR-0027）
- 每一種頁面送的安全標頭定義在一個地方，README 寫明每一項的理由

## 測試資料

- 範例和測試用假資料：帳號 `@alice`、短編號 `7K2Q9FM4XD`
- 測試、截圖、PR 裡出現的卡片、憑證、PIN 都是假的
- 測試或截圖需要真實的第三方帳號時，用大型機構或政府單位的官方帳號

## 套件

- 用精確的版本，lockfile 進版控
- 選發布滿 7 天的版本

## 部署會執行到的東西

合併到 `main` 會部署測試網站，推版本標籤會部署正式網站；部署的工作拿著部署的權杖（ADR-0029）。維護者手動觸發的工作流程把 app 建置、簽章，傳到商店的測試軌道（ADR-0036）。所以 PR 動到下面任何一項，要逐行看，PR 的說明寫出改了什麼、為什麼：

- `.github/workflows/` 裡的任何檔案
- 工作流程用的 action：一律釘在完整的 commit SHA，不用標籤或分支
- 工作流程用 `pull_request_target` 觸發，或把 secrets 交給建置、測試的步驟：不接受
- wrangler 的設定檔，特別是 `build.command`：部署時會執行它（[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)）
- app 的建置設定和建置腳本：`android/` 的 Gradle 設定（`*.gradle.kts`、`gradle.properties`、`gradle/`）、`build-native.sh`、`fetch-zig.sh`、`zig.sha256`；`ios/` 的 Xcode 專案檔（`IamrealApp.xcodeproj/`）、`Config/`、`build-core.sh`、`archive.sh`、`check-archive.sh`、`check-app.sh`、`ExportOptions.plist`；`device-core/` 的 `Cargo.toml`、`Cargo.lock`、`.cargo/config.toml`、`rust-toolchain.toml`、下載的腳本和它們的雜湊檔。建置的工作拿不到上傳的金鑰，但它做出來的檔就是簽章後傳到商店的那一個（ADR-0036，`.github/docs/README.md`）
- `worker/site/` 裡 wrangler 上傳的檔：`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js` 會在訪客的瀏覽器裡執行（`count.js` 由 `worker/scripts/site-files.ts` 從 `protocol/src/families.ts`、`protocol/src/counts.ts` 的三個值和 `worker/count/visitor.js` 寫出；`demo.js` 從 `worker/src/teaching-animation.ts` 和 `worker/demo/player.js` 寫出；改的是來源的檔，和寫出來的一起看）；`_headers`、`_redirects` 不會被執行，但決定過卡頁面、樣式表和這六支程式帶什麼標頭、哪個網址送哪個檔（`worker/README.md`「Static Assets」）
- `package.json` 的 `scripts`，特別是 `preinstall`、`install`、`postinstall`、`prepare`：安裝套件時就會執行
- 新增的套件、lockfile 裡的變動：解析到的網址和雜湊要對得上公開的套件庫
- 安裝套件和 wrangler 啟動時會讀的檔：`.npmrc`、`.pnpmfile.cjs`（或 `.mjs`、`.js`）、`pnpm-workspace.yaml`、`worker/`、`studio/` 底下的 `.env*`
- 部署的工作會呼叫的任何腳本

審外人的 PR 時，`/code-review` 照這份清單列出動到哪幾項、每一項改了什麼；動到任何一項，維護者自己看過才合併。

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

PR 的說明照 `/pr` 的格式，「Evidence」列出下面每一項的結果：

- `go build ./...`、`go vet -tags iamrealtest ./...`、`gofmt -l .`
- `go test -count=1 -tags iamrealtest ./...`（要設 `IAMREAL_BB` 指到 `bb`）
- 動到 `protocol/` 時：在 `protocol/` 跑 `pnpm typecheck`、`pnpm test`，再跑下面 `web/` 和 `worker/` 的那幾項（兩邊都引用它）
- 動到 `web/` 時：在 `web/` 跑 `pnpm typecheck`、`pnpm test`、`pnpm test:e2e`、`pnpm test:ui`
- 動到 `worker/` 或 `.github/workflows/` 時：在 `worker/` 跑 `pnpm typecheck`、`pnpm test`（工作流程的檢查在 `worker/test/workflows.test.ts`）；動到 `studio/` 引用的那七個檔（`worker/src/network.ts`、`worker/src/pages/html.ts`、`worker/src/access-jwt.ts`、`worker/src/generated-id.ts`、`worker/src/studio-listing.ts`、`worker/scripts/deploy.ts`、`worker/scripts/deploy-build-checks.ts`）時也跑下面 `studio/` 的那幾項
- 動到 `studio/` 時：在 `studio/` 跑 `pnpm typecheck`、`pnpm test`，在 `web/` 跑 `pnpm test:worker`（瀏覽器裡走一次註冊、登入和審核頁）
- 動到 `device-core/` 或 `spec/vectors/` 時：在 `device-core/` 跑 `cargo fmt --check`、`cargo clippy --locked --release --all-targets -- -D warnings`、`cargo test --locked --release`（要設 `BB_LIB_DIR`，見 `device-core/README.md`）
- 動到 `ios/`、`device-core/`、`design/copy/app.json` 或 `design/fonts/GenRyuMin2TW-B.otf` 時：在 `ios/` 跑 `./build-core.sh simulator`、`xcodebuild test`、`./check-app-test.sh`，和上傳用的 `./build-core.sh device`、`./archive.sh`、`./check-archive-test.sh`（要 Apple 晶片的 Mac，指令見 `ios/README.md`；和別的工作樹同時跑時，`-destination` 用 `id=` 指定自己的模擬器）
- 動到 `android/`、`device-core/`、`spec/vectors/`、`design/copy/app.md`、`design/copy/app.json`、`design/copy/card-proof.json` 或 `design/fonts/GenRyuMin2TW-B.otf` 時：在 `android/` 跑 `./gradlew build`（要先在 `device-core/` 跑 `./fetch-crs.sh`，見 `android/README.md`）
- 兩個 app 在模擬器上的完整過卡流程（Android 的 `android/test/card-proof.ts`、iOS 的 `CardProofTests`，都由 `web/test/app-backend.ts` 帶起來）在合併之後跑（#837）：Android 的測試由 GitHub Actions 在合併後跑（`android-flow`，#911；連續合併時，排隊的只跑最後一個），iOS 的測試由維護者的電腦定時在最新的 `main` 上跑；那台電腦把同一個提交的兩個結果合起來，寫成那個提交的 commit status `full-flow`，失敗時開一張 issue。上傳 app 的工作流程只上傳 `full-flow` 成功的提交（`.github/full-flow/README.md`）。`android-flow` 也在動到 Android app、app 包進去的檔（例如 `design/copy/card-proof.json`）、`device-core/` 或這套測試的 PR 上自動跑，分成八份同時跑，約 14 到 16 分鐘，不是必要檢查
- 動到過卡核心的 PR 在合併之前要跑過這兩套測試，結果列在「Evidence」：Android 的測試等 PR 上的 `android-flow` 通過，附上那次執行的連結（PR 改的檔不在它的路徑裡、它沒有跑時，在自己的電腦上跑）；iOS 的測試在自己的電腦上跑（要開著的模擬器和 `IAMREAL_BB`；指令見 `ios/README.md`「用假卡片過卡」、`android/README.md`「模擬器上過一次卡」）。過卡核心是讀卡、PIN、算證明、送出的程式：
  - `device-core/`
  - `android/jni/`、`android/build-native.sh`，和 `android/app/src/main/kotlin/tw/iamreal/app/` 的 `card/`、`core/`、`flow/`、`backend/`、`Wiring.kt`、`ui/Model.kt`
  - `ios/App/` 的 `Card.swift`、`CardChannel.swift`、`GpkiCard.swift`、`NFCCard.swift`、`DeviceCore.swift`、`Bridge.h`、`CardProofFlow.swift`、`CardProofModel.swift`、`Backend.swift`、`CRLNumbers.swift`
- 動到畫面時：截圖由 GitHub Actions 在 PR 上拍，PR 上有一則留言連過去，維護者從那裡看；PR 不提交截圖。多了或少了一個畫面，改 `design/screens/README.md` 的表，和拍它的測試或 `web/test/screens.ts`。`design/screens/` 裡 Android app 的那幾張，GitHub Actions 不拍：把改到的那幾張放在 PR 的說明裡（`design/screens/README.md`「重拍」）
