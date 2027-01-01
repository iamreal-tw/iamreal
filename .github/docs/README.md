# .github/：GitHub Actions 的工作流程

第一次看檢查結果，先讀[合併和發版分開](ci-overview.md#合併和發版分開)。這張 PR 能不能合、哪個提交驗過、測試站用哪一版，各有不同的查法。

**這個目錄讓人檢查的事：跑 PR 的程式的檢查拿不到任何能寫的權杖（只有重跑 iOS 檢查的工作能寫 Actions，它不跑 PR 的程式），部署測試網站的憑證只在各自的上傳與流量核對步驟（證明金鑰、後端和設計師後台各有自己的憑證），上傳 app 的金鑰只在上傳的那一個工作，那個工作不建置。**（ADR-0029、ADR-0036）

這份說明保留開頭（索引之前的內容）和索引；原本各個 `## ` 節的內容在 [`docs/`](.) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

**兩個測試站的部署。** 共用一個部署入口，收到主線驗證成功通知或手動觸發時，重新查證最新已驗提交，部署兩站後核對流量。判定方式見 [ADR-0029](../../docs/adr/0029-production-deploys-only-from-github-actions.md#兩站何時算部署過同一版) 和[兩站的部署紀錄](../../worker/docs/deploy-test.md#兩站的部署紀錄)。

| 檔案 | 什麼時候跑 | 做什麼 |
|---|---|---|
| [`workflows/checks.yml`](../workflows/checks.yml) | 每個 PR（`pull_request`）、合併佇列裡的每一組（`merge_group`），以及主線完整驗證（四項全跑） | Go、`protocol/`、`worker/`、`studio/`、`web/` 的型別檢查和 Node 裡的測試，`device-core/` 的 Rust，`android/` 的 app 的建置、JVM 上的單元測試和 lint：`go`、`typescript`、`device-core`、`android` 四個工作，加上決定 PR 要跑哪幾項的 `changes`（下面「PR 按路徑選必要檢查，合併佇列只跑 `changes`」）。`typescript-parts` 平行執行，`typescript` 等所有分片成功才通過。`android` 等 APK／lint 和 JVM 測試兩份都過才過。只能讀，不引用任何 secret；快取只能還原、不能存（`cache-mode: read`，[快取](./caches.md)） |
| [`workflows/checks-browser.yml`](../workflows/checks-browser.yml) | PR 改到它用到的檔時（`pull_request` 的 `paths`）；主線完整驗證；手動。不在合併佇列裡跑 | `web/` 的 `pnpm test:e2e`、`pnpm test:ui`、`pnpm test:worker`，和網站的截圖。`changes` 選出要跑的測試，`browser` 等選出的分片都過才整理截圖。測試和彙整工作都還原[中文字型的快取](./caches.md#瀏覽器截圖的中文字型998)，跑過卡的分片另還原[電路產物](./caches.md#電路產物1379)。權杖只能讀取程式庫內容，快取只能還原。不引用任何 secret |
| [`workflows/android-flow.yml`](../workflows/android-flow.yml) | PR 改到[模擬器流程清單](./android-flow.md)中的檔案時（`pull_request` 的 `paths`）；主線完整驗證。不在合併佇列裡跑 | Android 的完整過卡流程（`android/test/card-proof.ts`）由 `build-app`、`build-tools` 平行建置，再由八個 `part` 核對成品並在模擬器上同時測試，最後由 `android-flow` 彙總（[完整流程與實測耗時](./android-flow.md#耗時)）。不是必要檢查。App 的 `full-flow` 要同版正式驗證和本機 iOS 都通過。不引用任何 secret，權杖只能讀；快取只能還原、不能存（`cache-mode: read`） |
| [`workflows/checks-ios.yml`](../workflows/checks-ios.yml) | PR 改到 `ios/`、`device-core/`、電路、協定、app 的資源與測試向量、過卡 API、iOS 過卡測試工具、快取鍵的輸入，或這個工作流程檔自己時（`pull_request` 的 `paths`）；主線完整驗證；手動。不在合併佇列裡跑 | macOS 工作會平行執行一般測試、封存和過卡的建置。`ios-tests` 跑模擬器測試、上傳截圖，並在符合路徑時驗證 `check-app.sh` 會拒絕不合格的建置。`ios-builds` 建 Release、做正式 app 和測試 app 的 archive，並在符合路徑時驗證 `check-archive.sh` 會拒絕不合格的 archive。`ios-card-proof-build` 打包模擬器的測試產物，`ios-card-proof` 搬到同版 macOS runner 跑遮罩檢查和假卡的首筆送出。Ubuntu 的 `ios-card-proof-verify` 驗證送件、遮罩證明和公開紀錄。`ios` 要求電路輸入準備、一般測試、封存、過卡建置、首筆送出和 Linux 重驗都成功。兩個模擬器工作失敗時各保留 Xcode 和 macOS 診斷一週。都只能讀。不引用任何 secret；快取只能還原、不能存（`cache-mode: read`，[快取](./caches.md)） |
| [`workflows/ios-card-proof-nightly.yml`](../workflows/ios-card-proof-nightly.yml) | #1328 併回預設分支 `main` 後，才會每天台灣時間 02:23 排程執行，也從那時起才可手動觸發 | 跑遮罩檢查和假卡的完整九段流程，記錄記憶體用量，交給 Linux 重驗九筆公開紀錄。過卡的工作最後另外跑一次 `check-app-test.sh`（下面「驗證 iOS 檢查能擋下不合格建置的測試」，#1789）。診斷可從執行頁下載，排程結果獨立於 PR 檢查。合併後由維護者停用並重新啟用這個工作流程，讓排程失敗通知寄給維護者（[通知信寄給誰](outside-check.md#通知信寄給誰)）。切換前完整九段只在本機跑，由維護者在 #1328 切換前跑一次並把結果附在 #1328（[本機指令](../../ios/docs/build-and-test.md#用假卡片過卡)）。權杖只能讀，快取只能還原 |
| [`workflows/checks-old-apps.yml`](../workflows/checks-old-apps.yml) | 推到 `main`（只跑 Android）、每天台灣時間 02:41、手動，和 PR 改到 `.github/old-apps/` 或它自己時。上線前不在主線完整驗證裡 | 用商店裡 app 的提交建 app，對這個提交的後端過一次卡（[持卡人手上的 app 對新後端過卡](./old-apps.md)）：`plan` 依最低版本挑出要跑的 build，`android` 在模擬器跑舊的首次過卡那一份，`ios` 在模擬器跑舊的首筆送出，`ios-verify` 在 Ubuntu 用這個提交的金鑰驗。不是必要檢查。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/checks-stream-verifier.yml`](../workflows/checks-stream-verifier.yml) | PR 改到 `verifier/spartan-verify-stream/`、`verifier/spartan-verify/`、證明的標準答案、後端測試的假卡證明、重建金鑰用到的檔，或這個工作流程檔自己時（`pull_request` 的 `paths`）；每天台灣時間 03:17（改位元的位置每晚不同，種子會印出來）；手動。不在主線完整驗證裡 | 重建兩把驗證金鑰，產生「釘住的 Spartan2 加一個 patch」，跑[邊讀邊算的驗證套件](../../verifier/spartan-verify-stream/README.md)的測試、精簡金鑰和釘住的值的核對、wasm 建兩次比對位元組、wasm 的測試，最後把標準答案、假卡證明和它們的各種改動送給 `spartan-verify`、原生版、wasm 版，三個回覆要逐筆相同（套件的 README 列出的那一種已知不同，逐筆寫明三邊各自的預期）。不是必要檢查。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/rerun-ios.yml`](../workflows/rerun-ios.yml) | `checks-ios.yml` 的一次執行結束時（`workflow_run`），跑的是 `main` 上的版本 | GitHub 沒有 macOS 的機器給 `ios-tests`、`ios-builds`、`ios-card-proof-build` 或 `ios-card-proof`、把它取消時，自動重跑一次沒通過的：`rerun` 一個工作（[iOS 的檢查沒分到機器時自動重跑一次](./rerun-ios.md)）。那個工作的 `GITHUB_TOKEN` 有 `actions: write`，只有它有；不取出 PR 的程式，不引用任何 secret，碰不到快取（`cache-mode: none`） |
| [`workflows/checks-circuits.yml`](../workflows/checks-circuits.yml) | PR 改到電路的原始碼、編好的電路檔、驗證金鑰，或重建和電路的測試用到的其他檔時（`pull_request` 的 `paths`）；主線完整驗證。不在合併佇列裡跑 | 重建 G2、G3 的 circom 電路和 Spartan2 金鑰，核對見證來源並重播 circom 標準答案：`circuits` 一個工作（下面「`checks-circuits.yml`」）。只能讀，不引用任何 secret |
| [`workflows/pr-description.yml`](../workflows/pr-description.yml) | PR 開啟、說明被編輯、重新開啟，和每次推送（`pull_request` 的 `opened`、`edited`、`reopened`、`synchronize`）；不在合併佇列裡跑 | PR 的說明裡沒有 `Closes #N`、`Fixes #N`、`Resolves #N`、`Refs #N` 任何一個時失敗，說明要補什麼（#826）：`ticket` 一個工作。只讀說明，不取出程式庫、不跑 PR 的程式；說明用 env 交給指令，不寫進指令裡。不是 `main` 要求的必要檢查（ruleset 由維護者設）。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/deploy-verified-test.yml`](../workflows/deploy-verified-test.yml) | 主線完整驗證結束或手動觸發 | 只在驗證成功後配對部署。分站讀取目前承接流量的版本，不取出程式碼。只傳各站需要的設定 |
| [`workflows/deploy-test-build.yml`](../workflows/deploy-test-build.yml) | 推到 `main` | 和完整驗證同時建置兩個測試站，只留下成品，不部署。沒有部署的權杖，碰不到快取。[從 GitHub Actions 部署](../../worker/docs/deploy-test.md#從-github-actions-部署) |
| [`workflows/deploy-test.yml`](../workflows/deploy-test.yml) | 配對入口呼叫 | 沿用這個提交進 `main` 時的建置，沒有就當場建置並檢查過卡頁面和 Worker、重建兩把證明金鑰。部署工作使用 `test` environment，先用只限金鑰桶的憑證發布兩把金鑰，上傳 Worker 前後都檢查獨立網域的公開下載，核對從 R2 讀到的 gzip 雜湊和解壓後的內容。碰不到快取（`cache-mode: none`）。[部署測試環境](../../worker/docs/deploy-test.md) |
| [`workflows/deploy-production.yml`](../workflows/deploy-production.yml) | 推送日期版號標籤 | 建置和查證同時開始。查證要同一提交有完整驗證和兩站配對部署成功的 `Pair` 紀錄（[兩站的部署紀錄](../../worker/docs/deploy-test.md#兩站的部署紀錄)），還沒開始或還在跑就等，最多一小時。兩者都成功後，部署工作才等待 `production` environment 核准，並在上傳 Worker 前後檢查正式的證明金鑰下載。碰不到快取（`cache-mode: none`）。[部署正式網站](../../worker/docs/deploy-test.md#部署正式網站) |
| [`workflows/deploy-studio-test.yml`](../workflows/deploy-studio-test.yml) | 配對入口在後端成功後呼叫 | 沿用同版的建置，沒有就當場打包、檢查，再上傳設計師後台。缺少上傳收據就停止，不共用後端的權杖。不存取快取 |
| [`workflows/upload-android.yml`](../workflows/upload-android.yml) | 維護者手動觸發（`workflow_dispatch`），只在 `main` 上，要給一個提交 | 建置 Android 的正式 app（`tw.iamreal.app`）、用上傳金鑰簽章，傳到它在 Google Play 的內部測試：`tested`、`build`、`upload` 三個工作。`tested` 確認給的提交上傳過測試 app、`full-flow` 是成功的，`build` 建那個提交（[上傳 Android 的 app](./upload-android.md)、[正式 app 只建上傳過測試 app 的提交](./tested-commit.md)、[上傳的提交要有 `full-flow`](./full-flow.md)）。金鑰只在 `upload`，它在 environment `app-test` 裡；碰不到快取（`cache-mode: none`） |
| [`workflows/upload-android-test.yml`](../workflows/upload-android-test.yml) | 維護者手動觸發（`workflow_dispatch`），只在 `main` 上，不收輸入 | 同上，傳的是 Android 的測試 app（`tw.iamreal.app.test`），建最新的 `main`；沒有 `tested`，第一個工作是 `full-flow`：那個提交的 `full-flow` 不是成功的就停（[上傳 Android 的 app](./upload-android.md)、[上傳的提交要有 `full-flow`](./full-flow.md)） |
| [`workflows/upload-ios.yml`](../workflows/upload-ios.yml) | 只能手動觸發（`workflow_dispatch`），在 `main` 上，要給一個提交 | 建置 iPhone 的正式 app（`tw.iamreal.app`，ADR-0036）、檢查它，再簽章、上傳到 App Store Connect（TestFlight）：`tested`、`build`、`upload` 三個工作。`tested` 確認給的提交上傳過測試 app、`full-flow` 是成功的，`build` 建那個提交（[正式 app 只建上傳過測試 app 的提交](./tested-commit.md)、[上傳的提交要有 `full-flow`](./full-flow.md)）。`build` 沒有金鑰；`upload` 在 environment `app-test`，不取出程式庫、不跑程式庫的腳本；發布憑證和描述檔只在用到它們的兩步，App Store Connect 的 API 金鑰只在最後一步（[上傳到 TestFlight](../../ios/docs/upload-to-testflight.md#上傳到-testflight)）。碰不到快取（`cache-mode: none`） |
| [`workflows/upload-ios-test.yml`](../workflows/upload-ios-test.yml) | 只能手動觸發（`workflow_dispatch`），在 `main` 上，不收輸入 | 和 `upload-ios.yml` 相同的 `build`、`upload` 兩個工作，建最新的 `main`；沒有 `tested`，第一個工作是 `full-flow`：那個提交的 `full-flow` 不是成功的就停（[上傳的提交要有 `full-flow`](./full-flow.md)）；建置、上傳的是 iPhone 的測試 app（`tw.iamreal.app.test`，ADR-0036）：`ios/archive.sh --test-app`，build 號碼是這個工作流程的執行編號加 1,000,000。分成兩個工作流程，是因為執行編號各自數，兩個 app 的號碼不會交錯（[版本和 build](../../ios/docs/upload-to-testflight.md#版本和-build)）。用同一個 environment `app-test`、同一組金鑰和同一張發布憑證，描述檔是自己的。碰不到快取（`cache-mode: none`） |
| [`workflows/cache.yml`](../workflows/cache.yml) | 推到 `main` | 編譯 `device-core/`、建置 `android/`，在 macOS 上編 `device-core/` 給模擬器和 iPhone，把 cargo 的 registry、`device-core/target/`、Gradle 的依賴和 wrapper 存成快取，給 `checks.yml` 的 `device-core`、`android-apk` 和 `android-jvm`，`android-flow.yml` 的 `build-app`，以及 `checks-ios.yml` 的 `ios-tests`、`ios-builds`、`ios-card-proof-build` 與每天完整流程的建置工作還原：`cache-device-core`、`cache-android`、`cache-ios` 三個工作，要存的快取都已經有時不建置。`cache-browser-fonts` 另存瀏覽器測試和截圖用的 Ubuntu 字型套件。`cache-circuit-artifacts` 存 Linux x64 的 PK、VK 和 Witness（[電路產物](./caches.md#電路產物1379)）。不引用任何 secret，`GITHUB_TOKEN` 只能讀（`contents: read`）；唯一能存快取的工作流程（`cache-mode: write`） |
| [`workflows/reverify.yml`](../workflows/reverify.yml) | 每天台灣時間 00:30（排程，`schedule`），和手動觸發（`workflow_dispatch`） | 維護者每天的獨立驗證（ADR-0025）：用 Go 的 `iamreal-verify` 和 Rust 的 `spartan-verify`，從固定來源重建金鑰後讀公開的網址，把測試和正式的證明紀錄各從第 1 筆整份獨立驗證：`test`、`production` 兩個工作（[每天的獨立驗證](./reverify.md)）。不引用任何 secret，`GITHUB_TOKEN` 只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/offsite-copy.yml`](../workflows/offsite-copy.yml) | 每天台灣時間 00:45，或手動觸發 `main` | 把公開的紀錄目錄、清冊存檔和帳號擁有者的設定檔抄到 S3 的測試和正式儲存桶（ADR-0033）。正式的工作在 environment `offsite-copy-production` 裡。用 GitHub OIDC 向 AWS 換短期身分，與每天的獨立驗證分開跑。見[每天抄副本](#每天抄副本) |
| [`workflows/watch-test.yml`](../workflows/watch-test.yml) | 每小時一次（`schedule`，每小時的第 17 分），和維護者手動觸發（`workflow_dispatch`） | 從 Cloudflare 以外檢查測試網站公開的結果，有一項不對工作就失敗，GitHub 寄通知信（[從外面定時檢查](outside-check.md#從外面定時檢查53)）。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |

**主線完整驗證**（#1642、#1654）。推到 `main` 時，[`checks-verified-main.yml`](../workflows/checks-verified-main.yml) 用同一個提交呼叫上表五項檢查，全部執行，不按 PR 路徑篩選。這五個子流程都沒有自己的 `push` 入口。

**為什麼只在 PR 改到相關檔案時跑 `browser`**（#123）：這兩套測試在 GitHub 的 runner 上要約 16 分鐘（2026-11-20 在 #119 量的：`browser` 15 分 28 秒，`go` 1 分 56 秒，`typescript` 5 分 11 秒），是一次檢查的三分之二。只動文件、app 或 `server/` 的 PR 和它們無關，不必多等這 16 分鐘（那時這兩套測試配的是 Go 的舊後端，只動 `worker/` 的 PR 也不跑；#69 之後它們對 Worker 跑，`worker/` 有改就跑）。分開的時候程式庫還沒公開，Actions 的用量算在組織免費方案每月含的額度裡，用完就不能再跑；2026-11-21 公開之後，標準的 GitHub-hosted runner 在公開的程式庫不算用量（「The following usage remains free independently and does not reduce the included compute usage: Standard GitHub-hosted runners in public repositories」，[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)），所以現在分開是為了時間，不是額度。`checks.yml` 的四個必要檢查在 PR 和合併佇列都由工作自己的 `if` 決定，詳見下面「PR 按路徑選必要檢查，合併佇列只跑 `changes`」。

**草稿 PR**（#1590）。`checks-browser.yml`、`checks-ios.yml` 和 `android-flow.yml` 仍按路徑觸發。草稿時略過建置、測試和彙整。轉成可審會用 `ready_for_review` 重跑，轉回草稿會用 `converted_to_draft` 取消同一張 PR 還在跑的重工作。`checks.yml` 的必要檢查不看草稿狀態，草稿狀態也不影響合併佇列、主線完整驗證、手動和每晚的流程。

**瀏覽器測試依 PR 的檔案選擇**（#1034、#1590）。`changes` 取完整歷史，以 `git diff --name-only --no-renames -z BASE...HEAD` 列出整張 PR 的路徑，改名的兩端都算。[checks-browser.mjs](../workflows/checks-browser.mjs) 取各檔所需測試的聯集。只有用途明確的檔案才縮小範圍。

| 路徑與依據 | 測試 | 截圖組 |
| --- | --- | --- |
| `web/src/`、過卡測試入口及情境、訪客頁的個別呈現檔。過卡測試啟動本機後端，兩半 UI 合起來才有全套過卡截圖 | `test:ui:1`、`test:ui:2`、`test:e2e`、`test:worker:pages` | `pages`、`card-proof` |
| `studio/src/`、`studio/test/`、`studio/test-build/`、`studio/wrangler.jsonc`、`web/test/worker-studio*.ts`、`design/screens/studio.md` 和 `web/test/studio-widths.ts`。由 `withStudio` 啟動設計師後台 | `test:worker:studio` | `studio` |
| `worker/admin-ui/`、管理頁專用的呈現檔和 `web/test/worker-admin.ts`。管理後台的測試啟動後端，設計師後台的審核頁另外測 | `test:worker:admin` | `maintainer`，管理頁的截圖在分片的 artifact |
| 其他路徑、空清單、主線完整驗證或手動執行。設計師後台也用 `admin/frame.tsx`、`style.ts` 和 `time.ts`，過卡測試設定遮罩時也會經過 `admin/redactions.ts` 和 `admin/pages.ts` 的 `cardProofsOf`。這些檔案、共用測試工具、`design/` 內除設計師後台截圖清單以外的檔案、`protocol/`、鎖檔和瀏覽器工作流程都全跑 | 全部 | 全部 |

全跑時仍用三台。第一台跑 UI 前半，第二台跑 UI 後半，第三台跑端到端、過卡與訪客頁、管理後台和設計師後台。只改後台就只用一台，也不用重建電路、WASM 和驗證器。管理後台的測試透過 `pagesWorld` 和 `publishCrl` 建立假清冊，仍須建置 `iamreal-crl-root`。未選到的測試不進矩陣。`browser` 等 `changes` 和矩陣都成功才整理截圖。路徑判斷失敗、已選的工作失敗、取消或跳過都不能通過。新增或更改跨組相依時要核對選擇腳本，無法確認時保留全跑。

`checks-browser.yml` 的 `paths` 列出這三套測試用到的東西：頁面（`web/`、`protocol/`）、畫面上的字（`design/`）、規格和標準答案（`spec/`）、它們對著跑的後端（`worker/`，#69）和設計師後台（`studio/`，#767）、`pnpm test:ui` 建置來獨立驗證證明紀錄的 Go 程式 `iamreal-verify` 和它引用的套件（`cmd/`、`verifier/`、`prooflog/`、`crl/`、`go.mod`、`go.sum`）、套件（`pnpm-lock.yaml`、`pnpm-workspace.yaml`，和 `circuits/package.json`：它是 workspace 的套件，`pnpm install` 拿 lockfile 和它比對）、根目錄的七個設定檔（`ROOT_FILES_PATHS`）和這個工作流程檔自己。照 GitHub 的文件（[workflow syntax 的 `on.<event>.paths`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore)）：

- PR 改到的檔只要有一個符合其中一項，工作流程就跑。樣式要從根目錄比對整個路徑，`**` 包括 `/`；沒有 `/` 的樣式（例如 `go.mod`）只比對根目錄的那個檔。
- 改到哪些檔，看的是整個 PR 對基底分支的差異（「three-dot diffs for pull requests」），不是這一次推送改的。
- 被濾掉、沒有跑的工作流程，它的檢查停在「Pending」。

**清單的測試只是多一層提醒。** `worker/test/workflows.test.ts` 讀這三套測試的原始碼（`web/test/e2e/`、`web/test/worker-card-proof.ts`、`web/test/worker-admin.ts`、`web/test/worker-studio.ts`、`web/test/worker-proof-log.ts`，和它們引用的檔，包括 `worker/test/` 的測試工具），找出它們用到的最上層目錄和檔，確認每一個都在清單裡。找得到的寫法：

- 相對路徑的 import（含 JSON）、用 workspace 套件名稱的 import（`iamreal-protocol/…`，或 `pnpm-workspace.yaml` 裡其他套件的名稱）、頁面 HTML 的 `<script src>`
- `join(repo, "<目錄>"…)`、`join(web, "..", "<目錄>"…)`、`join(web, "../<目錄>"…)`，折行的也算
- `new URL("../…", import.meta.url)`
- 它們 `go build` 的套件（寫成 `"go", [… "./<套件>"`），和那些套件引用的這個模組裡的每個套件（`go list -deps`）

找不到的寫法（#123 的審查試過）：樣板字串（`` `${repo}/docs` ``）、用 `+` 接起來的路徑、帶 `?raw` 的 import、CSS 的 `@import`、套件名放在變數裡的 `go build`、它們啟動的程式在執行時讀的檔，以及執行時用其他方式拼出來的路徑。所以讓這幾套測試多用一個目錄的人，要自己把它加進清單。

**`worker/**` 在清單裡**（#69）。這三套測試對本機 workerd 裡的 Worker 跑：wrangler 從 `worker/` 打包、讀 `worker/wrangler.jsonc` 和 `worker/site/`，這些是執行時才讀的，上面的讀法看不到，所以整個 `worker/` 手動列進去。`workflows.test.ts` 確認它們建置的 Go 程式只有 `./cmd/iamreal-verify`。

改對 Worker 跑之後，還是一個工作的時候，它在 GitHub 的 runner 上跑完過一次：PR #235 的最後一次，11 分 50 秒（2026-11-21）。同一個 PR 的前一次跑了 14 分 43 秒還沒跑完，就因為分支有新的提交被取消了，所以花的時間不只這一個數字，還要再看幾次。在一台同時跑著別的測試的 M1 Max 上，三套依序是約 3 分、6 分、40 秒（同一天）。2026-12-04 一個工作要 17 分 26 秒；分三份之後，從第一份開始到 `browser` 結束 10 分鐘（#1034）。2026-12-14 前半、後半、第三份的工作各約 15、20、13 分鐘（五次的中位數），停止收過卡和人太多兩段（約 2.5 分鐘）因此從後半搬到前半（#1757）。`browser-tests` 每一份的上限是 60 分鐘，`browser` 是 25 分鐘。

一個限制：

- **被 `paths` 濾掉的工作流程不會回報檢查。** 它的檢查停在「Pending」，要求它通過的 PR 不能合併（同一節）。`main` 的 ruleset 要求的必要檢查是 `checks.yml` 的 `go`、`typescript`、`device-core`、`android`（`android` 和合併佇列一起加進 ruleset）；要把 `browser` 也設成必要的，`checks-browser.yml` 不能直接列進去，要照四個必要檢查的做法（同一個工作流程裡一個判斷的工作加 `if`，讓它每次都回報；見「PR 按路徑選必要檢查，合併佇列只跑 `changes`」），也要讓它在合併佇列裡跑（[合併佇列](./merge-queue.md)）。

**截圖**（#859）。`design/screens/` 裡由 GitHub Actions 拍得到的圖不在版控裡（`design/screens/README.md`「哪些圖在版控裡」）：

- 選出的測試都過之後，`browser` 跑 `pnpm screens <選出的組別> --last-run`，網站的截圖放成 artifact `screens-web`；`ios-tests` 的測試拍的放成 `screens-ios`。選出的組別少拍一張，`browser` 就失敗。runner 沒有中文字體，所以 `browser-tests`、`browser` 都先裝 `fonts-noto-cjk`
- 合併後的兩份截圖都在對應提交的 `checks-verified-main.yml` 執行頁面。合併佇列不跑這兩套測試
- PR 說明的 Evidence 附該次執行連結。在執行頁面下方的 Artifacts 下載 `screens-web` 或 `screens-ios`。也可以從 PR 的 Checks 選擇瀏覽器或 iOS 檢查進入執行頁面。過卡及 Linux 重驗的結果見 `ios` 的工作摘要。
- 沒有讓機器人開 PR 把截圖寫回 `main`：那要有 `contents: write` 的權杖，也要打開「Allow GitHub Actions to create and approve pull requests」

**`checks-ios.yml`：runner、Xcode、模擬器的來源。** 這三個值寫死在工作流程檔，來源是 GitHub 的 [actions/runner-images](https://github.com/actions/runner-images)（2026-12-03 讀）：

- `runs-on: xcode-27`：[README 的「Available Images」](https://github.com/actions/runner-images/blob/main/README.md#available-images)列的標籤，Apple 晶片，系統是 macOS 27。它是正式版：GitHub 2026-10-15 宣布 generally available（[changelog](https://github.blog/changelog/2026-10-15-xcode-27-runner-image-generally-available/)），標籤和映像的設定沒有變（[公告](https://github.com/actions/runner-images/issues/15397)）。GitHub 從這一版起用 Xcode 的版本命名映像，一個映像只有一個 Xcode 主版本
- `/Applications/Xcode_27.2.app`（build 27B52）和 iOS 27.2 的模擬器 `iPhone 17`：[這個映像的說明](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)的「Xcode」和「Installed Simulators」。映像上也有 Rust 和 rustup
- 選它是因為 `ios/` 是用同一版 Xcode（27.2，27B52）開發和測試的。另一個正式版 `macos-26` 上只有 Xcode 26.0.1 到 26.6，最新的 iOS SDK 是 26.5（[macos-26-arm64 的說明](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md)）；`ios/` 沒有在 26.6 上建置過，換過去等於用比較舊的 SDK 重建上傳給測試者的 app。它也一樣會沒有機器（[iOS 的檢查沒分到機器時自動重跑一次](./rerun-ios.md)），所以不換（#869）
- `upload-ios.yml`、`upload-ios-test.yml` 的 `build`、`upload` 用同一個 runner 和同一個 Xcode，`worker/test/workflows.ts` 用同一組常數寫；`cache.yml` 的 `cache-ios` 也用同一個 runner 和同一個 Xcode，換 Xcode 時快取的鍵會跟著換；正式 app 的 `tested` 不建置，跑在 `ubuntu-24.04`

**`upload-ios.yml`、`upload-ios-test.yml`：上傳的工作還信任什麼。** 它不取出程式庫、不跑程式庫的腳本。發布憑證（`.p12`）只在匯入它的那一步，匯入到這個工作自己的鑰匙圈、只有 `codesign` 能用私鑰，匯入後刪掉檔案；描述檔只在安裝它的那一步；App Store Connect 的金鑰只在最後一步（寫到 runner 的暫存目錄裡只有自己讀得到的檔，交給 `xcodebuild -exportArchive`）。runner 是 GitHub 的，工作結束就銷毀，所以沒有另外刪鑰匙圈的一步（[Installing an Apple certificate on macOS runners for Xcode development](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)：清理只在自架的 runner 上需要）。它信任的是：釘住的 `actions/download-artifact`、runner 映像上的 Xcode 和 `security`、`codesign`、`PlistBuddy` 這些系統工具，`build` 從同一個提交做出來、交下來的 archive 和 `ExportOptions.plist`，和 environment 的 variable `APPLE_TEAM_ID`（團隊代號，寫進 `ExportOptions.plist`）。`build` 跑程式庫的程式，所以上傳的是那個提交建出來的東西，這和部署測試網站相同；Xcode 匯出時不執行 archive 裡的程式。`worker/test/workflows.ts` 擋下：手動以外的觸發、`build` 拿到 environment、金鑰或發布憑證、`upload` 不在 `app-test`、`upload` 多了任何一步，和任何一個工作與寫死的不同。environment `app-test` 只讓 `main` 上的執行拿金鑰是 GitHub 上的設定，不在程式庫裡（#161）。

**三個 iOS 工作的時間上限都是 45 分鐘。** 這是還只有一個工作時定的：它 archive 正式 app 和測試 app 各一次之後（#496），跑了 26 分 21 秒（[這一次](https://github.com/iamreal-tw/iamreal/actions/runs/45970030103/job/140407942105)，2026-11-27），離原本的 30 分鐘太近：macOS 的 runner 慢一點就會被中斷。45 分鐘約是那一次的 1.7 倍。分成兩個之後（#1034）每個大多十幾分鐘，但同一個工作在慢的機器上量到過近 20 分鐘，所以上限沒有改。

**驗證 iOS 檢查能擋下不合格建置的測試，只有改到相關的檔才跑**（#1084、#1789）。`ios-tests` 和 `ios-builds` 合計有三個步驟測的是檢查本身：`check-app-test.sh` 把建好的 app、原始碼、兩個 `Bridge.h`、`Config/`、專案檔的副本各改壞一處，或換掉 Xcode 給的設定，確認 `check-app.sh` 每一種都擋下、而且說出是哪個問題；`check-archive-test.sh` 對正式 app 和測試 app 的 archive 各做一次同樣的事。2026-12-05 量的（[#1082](https://github.com/iamreal-tw/iamreal/issues/1082)）：`ios-builds` 八次的中位數是 699 秒，其中四次拆開來看，`check-app-test.sh` 占 200 到 339 秒，兩次 `check-archive-test.sh` 分別占 56 到 76 秒、54 到 97 秒。這些測試回答的是「檢查還擋不擋得下該擋的」，大部分的 PR 不會改變這件事。

- **什麼時候跑。** PR 改到下面任何一個檔時，三個步驟都跑：`ios/check-app.sh`、`ios/check-app-test.sh`、`ios/check-proving-key.py`、`ios/check-archive.sh`、`ios/check-archive-test.sh`、`ios/archive.sh`、`ios/Config/` 和 `ios/IamrealApp.xcodeproj/` 底下的檔、`ios/App/PrivacyInfo.xcprivacy`、`ios/App/Bridge.h`、`ios/Tests/Bridge.h`、`device-core/prover/src/lib.rs`、`device-core/include/iamreal_device_core_testing.h`（測試有兩案靠模擬器 Debug 的執行檔裡有 `idc_testing_session_open` 這個名稱，它寫在這兩個檔）、`checks-ios.yml`、`changed-paths.sh`、`worker/test/workflows.ts`、`worker/test/workflows.test.ts`。最後三個不在 `checks-ios.yml` 的 `paths` 裡，只改它們的 PR 不會觸發這個工作流程；PR 同時改到 `paths` 裡的檔時它們才算數。手動執行時三個步驟每次都跑；主線完整驗證見下一點
- **主線完整驗證上，`check-app-test.sh` 也照清單決定，每晚另外完整跑一次**（#1789）。主線的 `changes` 拿這次驗證的提交和推送前的 `main`（`github.event.before`）比對同一份清單，合併佇列一次推送的幾個合併都算；手動重驗沒有推送，三個步驟都跑。兩次 `check-archive-test.sh` 照舊每次都跑。`ios-card-proof-nightly.yml` 每晚跑完過卡流程之後，用同一份模擬器 Debug 版跑一次完整的 `check-app-test.sh`；放在最後，它失敗時過卡流程的證據照樣交給 Linux 重驗。2026-12-15 量的：`main` 最近 5 次成功的完整驗證（`checks-verified-main.yml` 的執行 49492005453、49484929351、49478830207、49471535848、49470632126），這一步的中位數是 5.6 分鐘（4.7 到 6.1），`ios-tests` 的中位數是 26.9 分鐘，是每一輪最後結束的工作之一。代價是有兩種情形最晚隔天才發現：清單以外的改變（例如 runner 的 Xcode 映像更新、`check-app.sh` 讀的其他原始碼）讓某一案不成立；完整驗證只有一個等待位置，在等待中被下一次推送取代的那次推送改到清單裡的檔時，`main` 上不另外跑，它的 PR 跑過，合併後的結果由每晚的執行涵蓋。完整驗證清單（`worker/test/verified-checklist.json`）因此不要求這一步
- **只跳過這三個步驟。** 模擬器的 Debug 和 Release 建置，以及手機的兩次 archive 每次都跑；`check-app.sh` 是建置的最後一個階段，`archive.sh` 做完 archive 會跑 `check-archive.sh`，所以這兩個檢查對實際建出來的 app 和 archive 每次都跑。步驟被跳過時工作的結果仍是成功，畫面上那三個步驟顯示被跳過
- **怎麼決定。** 判斷的工作和腳本與 `checks.yml` 相同（下面「PR 按路徑選必要檢查，合併佇列只跑 `changes`」）：`checks-ios.yml` 自己的 `changes` 工作在 Linux 上跑同一份 `changed-paths.sh`，清單（`worker/test/workflows.ts` 的 `IOS_REVERSE_TESTS_PATHS`）寫在它的 `env`，輸出是 `reverse-tests`。`ios-tests` 和 `ios-builds` 直接讀這項輸出，只有腳本明確輸出 `false` 才跳過三個反向測試；主線上 `ios-builds` 不看這項輸出。Linux 上的 `ios-circuits` 等 `changes` 成功才準備[電路產物](caches.md#電路產物1379)，完成後 `ios-tests`、`ios-builds` 和 `ios-card-proof-build` 同時排隊
- **`changes` 或 `ios-circuits` 失敗時，`ios` 也失敗。** 三個建置和後續過卡、Linux 重驗都會跳過。`ios` 要求 `ios-circuits` 和這五個工作都成功
- **清單沒有列兩個檢查讀的每一個檔，代價是有一種失敗要到合併後才看得到。** `check-app.sh` 還讀 `ios/App/` 其他的原始碼、`device-core/` 其他的檔和 app 包進去的檔；這些列進去的話，會觸發這個工作流程的 PR 大多都要跑，省不到時間。所以 PR 改了其中一個檔、`check-app.sh` 照樣通過、測試的某一案卻不成立時，PR 階段和合併後 `main` 上的 `checks-ios.yml` 都是綠的，當晚的 `ios-card-proof-nightly.yml` 才在 `check-app-test.sh` 那一步失敗。已經知道的兩種情形，清單都涵蓋了：把測試靠的 `idc_testing_session_open` 改名，要改清單裡 `device-core/` 的那兩個檔；改 app 用到哪些要申報理由的 API，因為 `check-app.sh` 要求申報的和用到的一樣，一定要改 `ios/App/PrivacyInfo.xcprivacy`。清單沒列的檔裡還有沒有這樣的情形，沒有逐一查過。每晚的執行在這一步失敗時，`main` 上的 app 仍然通過 `check-app.sh`，要修的是測試或檢查：從失敗的那一步找出是哪一案（它印 `not ok` 和那一案的名稱）。印的是檢查說的話和期待的不同，就把 `check-app-test.sh` 期待的訊息改成現在的訊息；印的是 `check-app.sh passed it`，表示那一案改壞的東西檢查已經擋不下，要修 `check-app.sh` 或那一案。修的 PR 改到這兩個檔之一，三個步驟會跑。改 `check-app.sh` 讀的東西、又不想等到隔天才發現時，可以先在本機跑 `./check-app-test.sh`（`ios/docs/build-and-test.md`）

`worker/test/workflows.ts` 的規則擋下 `changes` 拿到的清單和規則裡寫的不同（包括少一項）。`workflows.test.ts` 讀 `checks-ios.yml`，核對 `ios-tests` 和 `ios-builds` 都等 `changes`，三個反向測試在 PR 上依同一個條件決定是否執行、主線上只有 `check-app-test.sh` 依它，每晚的過卡工作跑完流程之後跑 `check-app-test.sh`，並用 `checks-ios.yml` 裡的清單實際跑 `changed-paths.sh`。

**`checks-ios.yml` 的 `paths`** 在 PR 使用白名單。範圍是 iOS、共用核心、電路、協定、標準答案、app 打包或測試讀取的資源、快取鍵的輸入和工作流程自己。Worker 的正式程式只列出 app 直接使用的 API 實作，從 `ios/App/Backend.swift`、`Faces.swift` 對照 `worker/src/api.ts` 的路由。網站的頁面和路由（`worker/src/visitor.ts`、`worker/src/pages/` 底下的卡片預覽圖、證明頁）和 API 背後的卡面資料（`worker/src/faces.ts`、`worker/src/face-list.ts`）不列（#1709）：這些檔大多在改管理後台、設計師後台或網站。2026-12-14 UTC 08:00–12:52，PR 觸發的 27 輪 iOS 檢查都只因這幾個檔和 `design/face-contract.json`（量法和每一輪見 #1709）。卡面清單 API 的形狀和 `/face-img/` 的卡面縮圖由必要檢查裡的 Worker 測試（`worker/test/face-api.test.ts` 等）核對。`design/face-contract.json` 保留，`ios/Tests/ThemeTests.swift` 直接讀它。新增端點或拆出實作時，要一起更新工作流程和 `worker/test/workflows.ts` 的 `IOS_PATHS`。

過卡測試工具保留 `web/test/app-backend.ts`、`web/test/verify-ios-proofs.ts` 和 `worker/test/ios-proof-recording.ts`，分別負責啟動假後端、重驗證明和記錄送出內容。只改後台、網站頁面、卡面資料、共用的 Worker 測試入口、`web/test/e2e/` 或 `web/test/fixtures/` 的 PR 不跑 iOS。Worker 的這些改動若弄壞 iOS 流程，要到合併後 `main` 的檢查才會發現，只在完整過卡出現的問題由每晚的測試發現。檢查失敗時修正或退回變更。`worker/test/workflows.test.ts` 核對 PR 涵蓋 app 測試、封存和快取讀取的檔案。主線完整驗證一律執行 iOS 檢查：它以 `workflow_call` 呼叫，不看 `paths`（#1709）。

**`checks-circuits.yml`**（#247，ADR-0038）在改電路的 PR 重建兩代 circom 電路和 Spartan2 金鑰。建置核對 R1CS、見證 WASM、見證資料和金鑰的 SHA-256，再用兩代各兩份假卡證明核對長度與公開輸入。CI 另核對 C++ 見證來源的雜湊，並用重建出的見證產生器執行 `circuits/` 的 `pnpm test`，逐案核對 circom 標準答案。手動重建和重播指令見 [circuits/README.md](../../circuits/README.md)。

觸發路徑見 `worker/test/workflows.ts` 的 `CIRCUITS_PATHS`。`workflows.test.ts` 掃描電路的 JavaScript 和 shell 腳本，確認相對匯入和字面路徑都在清單裡。Python 建置工具和電路工具鏈也會讀外部檔案，新增讀檔時要同步核對清單。

**PR 按路徑選必要檢查，合併佇列只跑 `changes`，合併後全跑**（#206、#1379、#1652）。只改文件的 PR 不必等 `android` 的 11 分鐘（2026-11-20 量的，[#203](https://github.com/iamreal-tw/iamreal/issues/203)）。必要檢查不能用 `paths`：被 `paths` 濾掉的工作流程不回報檢查，PR 會停在「Pending」（上面的限制）。所以 `checks.yml` 每次都跑，由裡面的 `changes` 工作決定四個必要檢查各自跑不跑：

- **只有 PR 要比對路徑。** `actions/checkout` 用 `fetch-depth: 0` 取完整歷史，再由 [`changed-paths.sh`](../workflows/changed-paths.sh) 比對 PR 的頭和共同祖先（`git diff BASE...HEAD`），改名的檔新舊名字都算。
- **合併佇列只跑 `changes`。** `merge_group` 直接對四項輸出 `false`，不重跑建置和測試。兩張 PR 合在一起才出現的錯誤，可能到合併後的完整驗證才會發現。完整驗證仍四項全跑。見[合併佇列](./merge-queue.md)。
- **四個必要檢查怎麼決定。** 工作的 `if` 以 `always()` 開頭，只有 `changes` 成功且該項輸出是 `false` 才跳過。GitHub 把被條件跳過的工作算作通過，PR 和合併佇列仍收到 ruleset 等的檢查結果。必要檢查分出去的工作（`GATED_JOBS` 裡其餘的）改用 `!cancelled()`：`changes` 失敗時照跑，整次執行被新的推送取消時就停，下一輪不必等它們（#1986）。它們停了，必要檢查是失敗。`device-core` 沒有分出去，自己就是必要檢查，所以取消時仍會跑完，下一輪要等它。checkout 失敗、PR 缺少任一端的 SHA 或 diff 失敗時，`changes` 失敗，四項都執行各自的檢查，即使先前已寫出部分結果。成功的 `changes` 若缺少某個輸出，該項也照跑。分類步驟不得設定 `continue-on-error`，讓腳本失敗會傳到下游。[Handling skipped but required checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks#handling-skipped-but-required-checks)
- **只改設計師後台或管理後台專用檔案（#1611）。** PR 至少改一個檔，而且每個檔都在 `STUDIO_FILES` 或 `ADMIN_FILES`（`worker/test/workflows.ts` 和 `checks.yml`），才只跑相關檢查。兩份清單逐檔列，新增的檔不自動算進去。改名的任一端、共用程式、套件設定或其他檔只要有一個在清單外，就照原來四份路徑清單判斷。所有改動都在兩份清單涵蓋的範圍內時，`go`、`device-core`、`android` 由工作自己的條件跳過，`typescript` 仍等所有分片都成功。這類改動若弄壞 Android、Go 或其他專案的測試，要到合併後推到 main 才會發現。
- **到哪裡看判斷結果。** 跑或跳過的原因印在 `changes` 的紀錄。檔名裡可印的 ASCII 以外的字元（包括換行）一律換成 `?`，避免檔名在紀錄中插入一行 workflow command。
- **清單在哪裡。** 四份清單寫在 `worker/test/workflows.ts`（`GO_PATHS`、`TYPESCRIPT_PATHS`、`DEVICE_CORE_PATHS`、`ANDROID_PATHS`），清單接受確切路徑、`<目錄>/**`、`**/<檔名>` 和 `**/*.go`。後兩種也涵蓋根目錄的檔。Go 用 `**/*.go` 涵蓋 `gofmt -l .` 掃的整棵樹，用 `**/go.mod` 涵蓋會改變套件搜尋範圍的模組檔。目錄沒寫 `/**` 的話腳本會把它當成一個檔名、永遠比對不到，所以 `workflows.test.ts` 另外確認清單裡沒有哪一項是程式庫裡的目錄卻沒寫 `/**`。`checks.yml` 把清單寫在 `changes` 的 `env`（一份清單一行，用空白隔開），要替哪幾項做決定，也寫在那裡（`CHECKS`），腳本從那裡讀；`worker/test/workflows.ts` 的規則要求 `env` 和清單一字不差，所以沒有第二份會走樣的清單。改清單要同時改 `workflows.ts` 和 `checks.yml` 的那一行。
- **四份清單共用的輸入**有 `checks.yml`、`changed-paths.sh`、`cache-summary.py`、各層的 `.gitattributes`（改變取出的內容）和根目錄的 `.cargo/config.toml`（cargo 會往上找）。`go`、`typescript`、`device-core` 另外保留 `pnpm-lock.yaml`、`pnpm-workspace.yaml`、`go.mod` 和 `go.sum`，以及根目錄可能新增的 `.npmrc`、`.pnpmfile.cjs`、`package.json`、`go.work`、`go.work.sum`。只改這些套件設定時，PR 會跳過 Android（#1665）。只改 `worker/test/workflows.ts` 或 `worker/test/workflows.test.ts` 時，PR 跑 `typescript` 和 `device-core`。這兩份契約由 TypeScript 測試執行，兩份 Go 工作都沒有讀取。混改命中 `GO_PATHS` 仍跑兩份 Go 工作，合併後的完整驗證每輪都跑（#1667）。
- **`typescript` 的清單幾乎是全部**：涵蓋四個套件和測試掃描的目錄，包括整個 `.github/`（文件索引會拒絕那裡新增的 README），以及 `docs/` 裡的 `docs/api/card-proof.md` 和 `docs/api/card-proof/`（三個客戶端的測試都用 `card-proof/face-preview.md` 核對縮圖顯示的位置，#880；`docs-index.test.ts` 核對索引和檔案一一對應）。`worker/` 的測試會建置、執行 Go 的程式，`workflows.test.ts` 會讀 `android/`、`ios/`、`device-core/`、`circuits/` 和工作流程。所以省下的主要是只改文件的 PR（四項都跳過），和只改 Go、Rust、app 的 PR 各自不相關的那幾項。

`worker/test/workflows.ts` 核對四個必要檢查的 id、名稱、`needs`、`if` 和路徑清單。`workflows.test.ts` 核對 workflow 傳的 SHA 和輸出，並拿這些清單在暫時的 git 程式庫執行腳本，核對 PR 的選片、缺少提交時的保底、佇列跳過四項及完整驗證全跑。

**`typescript` 的檢查分四份同時跑**（#1070、#1660）。原本 `studio/` 的檢查排在第一份 `worker/` 測試之前。截至 #1643，最近 40 張合併 PR 的最後一版和合併佇列共跑了 79 輪 TypeScript。這兩段的中位數分別是 2 分 55 秒和 3 分 14 秒，第一份有 22 輪最晚完成。多用一台 runner 讓兩段同時跑，代價是多一次環境準備，忙的時候可能多等一台 runner。

- **只改設計師後台或管理後台時怎麼分。** `changes` 成功而且明確選出 `studio`、`admin` 或 `both` 時，前三份分攤相關測試，第四份跑選出的型別檢查。設計師後台跑 studio 的型別檢查和全部測試，管理後台跑 worker 的型別檢查和管理測試（含遮蔽紀錄的 Go 重驗），兩邊都改或改到共用的頁框就兩邊都跑。兩個 Worker 的上架、下架、限制重新上架和文案等契約測試兩種改動都跑。改到兩者專用的瀏覽器測試也檢查 web 的型別。只改[設計師後台截圖清單](../../design/screens/studio.md)時，跑設計師後台的檢查。改到 `web/test/studio-widths.ts` 也要檢查 web 型別。共用的 `design/screens/README.md` 和 `web/test/screen-list.ts` 仍依四份路徑清單判斷。瀏覽器測試本身仍由 `checks-browser.yml` 決定。
- **其餘情況怎麼分。** `typescript-parts` 的前三份各跑 `worker/` 測試的三分之一，另依序分擔 worker 型別檢查、web 的型別檢查與測試、protocol 的型別檢查與測試。第四份執行 studio 的型別檢查與測試。分片使用 [Node 的 `--test-shard`](https://nodejs.org/docs/latest-v26.x/api/cli.html#--test-shard)，本機的 `pnpm test` 不變。
- **少一份就不算通過。** PR 上的 `typescript` 與 `typescript-parts` 依同一份路徑清單決定是否執行。合併佇列的 `changes` 成功時兩者一起跳過。`changes` 失敗時四份都跑。一份失敗，其餘照跑，必要檢查 `typescript` 等四份都成功才通過。主線完整驗證另核對四份各自的完成記錄。`worker/test/workflows.test.ts` 從 matrix 取出分工，核對四個套件的型別檢查和測試各一次，並實跑分片指令確認測試檔沒有重複或遺漏。

**`go` 的檢查分兩個工作同時跑**（#1379）。`go-tests` 跑 Go 的 build、vet、格式檢查與套件測試，以及 Spartan2 驗證器的向量測試。`go-worker` 每次產生並驗證測試用證明，再用真的金鑰跑 Worker 裡的驗證和建樹。三個工作沿用同一個 `changes.outputs.go` 判斷。需要執行時，必要檢查 `go` 等兩個工作結束，兩份均成功才通過。[兩份工作的電路快取](./caches.md#電路產物1379)

**`android` 的檢查分兩個工作同時跑**（#1379）。`android-apk` 跑 `build :app:lintRelease :app:lintTrial -x :app:test`，建置並檢查各版 APK，再跑 lint。`android-jvm` 跑 `:app:test`，建置 Host JNI 並跑 JVM 單元測試。兩份都讀同一個 `changes.outputs.android`。只要應執行，`android` 就等兩份結束，兩份均成功才通過。有一份失敗、取消或跳過時，彙總工作回報失敗。必要檢查仍以 `android` 回報。[兩份工作的快取](./caches.md)

**清單的涵蓋測試和它看不到的。** 和 `BROWSER_PATHS` 一樣，測試只是多一層提醒：它讀原始碼，找出寫得出來的路徑，確認都在清單裡。某個檔案若只列在部分相關檢查的清單，PR 可能略過漏列的那一項。`main` 合併後的完整檢查仍會執行這一項。檢查新增讀取的路徑時，要把它加進清單。

- **根目錄的設定檔**：清單裡的設定檔是手寫的，涵蓋測試不看。工具會自己往上層目錄找的其他設定檔（例如根目錄的 `rust-toolchain.toml`、`tsconfig.json`、`.tool-versions`），加的人要自己加進清單。子目錄裡的同類檔，只有整個目錄在清單裡的檢查才涵蓋：`typescript` 有 `protocol/**`、`worker/**`、`web/**`（例如 `web/.npmrc`），`device-core`、`android` 有 `device-core/**`（例如 `device-core/rust-toolchain.toml`）。`go` 的清單列入根目錄的 pnpm 設定與各 workspace 的 `package.json`。子目錄中其他會影響安裝的設定，需要依實際讀取的路徑另列。
- **`go`**：`go list` 列出的每個套件的目錄，加上 Go 原始碼裡以 `../` 開頭的字串和 `filepath.Join("..", …)` 指到的檔（測試讀的 `spec/`、`design/copy/`、一份 ADR）。Go 工作從根目錄以 `pnpm install --frozen-lockfile` 搭配套件篩選，為 Worker 的測試安裝 `iamreal-protocol`、`iamreal-studio`、`iamreal-web` 及 `iamreal-worker`。`workflows.test.ts` 仍從 `pnpm-workspace.yaml` 讀出五個 workspace，確認每個在根目錄跑 `pnpm install` 的檢查清單都涵蓋這五份 `package.json`，包括 `circuits/package.json`。`go-worker` 會啟動 Worker 測試版，因此清單也涵蓋 `worker/src/`、`worker/site/`、建置與測試輔助檔及它讀到的設計檔。契約測試從 `go-worker` 的 TypeScript 指令、`check-worker-verifier.sh` 的測試清單和 Worker 測試版入口，沿相對路徑的匯入核對 `GO_PATHS`，含路徑寫成字串的動態匯入。涵蓋測試看不到用其他方式拼出的路徑，以及測試從環境變數拿到的路徑。
- **`typescript`**：`protocol/`、`worker/`、`web/` 每個有進版本控制的原始碼，找得到的寫法和 `BROWSER_PATHS` 的相同（import、`join(…)`、`new URL(…)`、`"go", […]`），`join` 的第一個參數認 `REPO`、`repo`、`WORKER_DIR`、`web`、`here` 這幾個名字；它們用到的 Go 套件再照 `go` 的做法找。看不到的也相同，另外看不到 `new URL` 只寫到根目錄的（`` `../../${path}` ``）。
- **`device-core`**：Rust 裡的 `repo_file("…")`、`vectors("…")`、`.join("../…")`、`include_str!`、`include_bytes!`，和 `Cargo.toml` 的 `path = "…"`。測試在執行時讀檔。涵蓋測試找不到 `build.rs` 或相依套件的巨集在編譯時讀的檔案，也找不到用 `format!` 以外的方式拼出的路徑。`device-core/**` 涵蓋整個目錄。讀到外部檔案時，要把路徑加進清單。清單裡另外有 `workflows/cache.yml`：它的雜湊在這個工作還原的快取的鍵裡（[快取](./caches.md)），改它的 PR 會讓這個工作從零編一次。`android` 的清單也一樣，另外還有 `workflows/gradle-retry.sh`：它跑 Gradle 的那一步經過這個腳本（[Gradle 拿不到外掛或程式庫時重跑](./gradle-retry.md)）。這一項有規則看著：`worker/test/workflows.ts` 從每個工作的快取的鍵讀出 `hashFiles(…)` 列的檔，每一個都要在那個工作的清單裡。
- **`android`** 涵蓋整個 `android/` 和 `device-core/`、電路與原生建置輸入、`spec/vectors/` 和 Gradle 打包或 JVM 測試讀取的設計檔。文案逐檔列，打包用 `app.json` 和 `card-proof.json`，JVM 還讀 `app.md` 和 `card-proof/1-before.md`。`docs/api/card-proof/` 只列 JVM 核對卡片位置用的 `face-preview.md`。契約測試讀 Gradle 和 shell 腳本、動畫向量的時間軸路徑，以及Kotlin 單元測試裡能在專案根目錄、`design/copy/`、`design/`、`design/screens/` 找到的檔名字串。動態組出的路徑可能漏掉。若漏列，改動該檔的 PR 可能跳過 APK、lint 和 JVM 測試，合併後每輪 `checks-verified-main.yml` 仍透過 `checks.yml` 全跑。

四個 PR 的工作流程、`deploy-verified-test.yml`、`deploy-test.yml`、`deploy-studio-test.yml`、`upload-ios.yml`、`upload-ios-test.yml`、`cache.yml` 的 `concurrency` 群組名稱都不同：群組在所有工作流程之間共用，「concurrency group names must be unique across workflows to avoid canceling in-progress jobs or runs from other workflows」（[workflow syntax 的 `concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idconcurrency)）。

## 合併佇列（#180）

說明 `main` 的合併佇列如何運作。見 [`docs/merge-queue.md`](merge-queue.md)。

## 快取（#203、#838、#1380）

說明哪些工作還原快取、快取存什麼，以及快取的鍵是什麼。見 [`docs/caches.md`](caches.md)。

## Gradle 拿不到外掛或程式庫時重跑（#573、#825）

說明跑 Gradle 的工作在下載失敗時如何重跑。見 [`docs/gradle-retry.md`](gradle-retry.md)。

## 從外部抓取固定的建置來源（#825、#1409）

說明其他會下載的步驟在失敗時如何重試。見 [`docs/download-retries.md`](download-retries.md)。

## iOS 的檢查沒分到機器時自動重跑一次（#869）

說明 `rerun-ios.yml` 在什麼情況下重跑 iOS 的檢查。見 [`docs/rerun-ios.md`](rerun-ios.md)。

## 上傳 Android 的 app（#175）

說明上傳 Android app 的兩個工作流程。見 [`docs/upload-android.md`](upload-android.md)。

## 正式 app 只建上傳過測試 app 的提交（#641）

說明上傳正式 app 之前，工作流程如何檢查要建置的提交已經上傳過測試 app。見 [`docs/tested-commit.md`](tested-commit.md)。

## Android 的完整過卡流程（#911）

說明 `android-flow.yml` 如何在模擬器上跑 Android 的完整過卡流程。見 [`docs/android-flow.md`](android-flow.md)。

## 上傳的提交要有 `full-flow`（#837）

說明上傳的工作流程如何檢查要上傳的提交的 `full-flow` 是成功的。見 [`docs/full-flow.md`](full-flow.md)。

## 每天的獨立驗證（#421）

說明 `reverify.yml` 每天如何做獨立驗證。見 [`docs/reverify.md`](reverify.md)。

## 每天抄副本

說明 `offsite-copy.yml` 的手動執行和驗收。見 [`docs/offsite-copy.md`](offsite-copy.md)。

## 從外面定時檢查（#53）

說明 `watch-test.yml` 每小時從外面檢查測試網站的哪些項目、通知信寄給誰，以及已知的缺口。見 [`docs/outside-check.md`](outside-check.md)。

## 在本機檢查

說明如何在本機執行檢查工作流程的規則。見 [`docs/local-checks.md`](local-checks.md)。

## 主線完整驗證清單（#1597）

[主線完整驗證清單](verified-checklist.md) 列出同一提交必須通過的工作、情境和電路冷重建、如何再驗一次及回查已驗提交。

## 主線驗證失敗時怎麼處理（#1603）

[失敗處理手冊](verified-recovery.md) 說明何時再驗一次、何時退回變更，以及如何確認兩個測試站各用哪一版。

## 合併和發版分開

[工作流程總覽](ci-overview.md) 依用途列出各項檢查和部署流程，說明怎麼讀結果。

## 部署的建置沿用先前重建的電路金鑰（#2179）

說明部署的建置什麼時候取用先前在 `main` 上重建的金鑰和見證計算器、怎麼核對，以及什麼時候照舊重建。見 [`docs/circuit-keys.md`](circuit-keys.md)。

## 持卡人手上的 app 對新後端過卡（#1771）

說明 `checks-old-apps.yml` 什麼時候跑、上線前只當參考，以及上線那天怎麼接進主線完整驗證。見 [`docs/old-apps.md`](old-apps.md)。
