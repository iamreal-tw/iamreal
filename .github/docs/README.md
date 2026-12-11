# .github/：GitHub Actions 的工作流程

**這個目錄讓人檢查的事：跑 PR 的程式的檢查拿不到任何能寫的權杖（能寫的只有三個工作，都不跑 PR 的程式：在 PR 上留截圖連結的兩個只能寫 PR，重跑 iOS 檢查的一個只能寫 Actions），部署測試網站的權杖只在上傳的那一步（後端和設計師後台各一把、各在自己的工作流程），上傳 app 的金鑰只在上傳的那一個工作，那個工作不建置。**（ADR-0029、ADR-0036）

這份說明保留開頭（索引之前的內容）和索引；原本各個 `## ` 節的內容在 [`docs/`](.) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

| 檔案 | 什麼時候跑 | 做什麼 |
|---|---|---|
| [`workflows/checks.yml`](../workflows/checks.yml) | 每個 PR（`pull_request`），和合併佇列裡的每一組（`merge_group`） | Go、`protocol/`、`worker/`、`studio/`、`web/` 的型別檢查和 Node 裡的測試，`device-core/` 的 Rust，`android/` 的 app 的建置、JVM 上的單元測試和 lint：`go`、`typescript`、`device-core`、`android` 四個工作，加上決定 PR 階段跑哪幾個的 `changes`（下面「必要檢查在 PR 階段照路徑跳過」）。`typescript` 的檢查分三份在 `typescript-parts` 同時跑，`typescript` 等三份都過才過（下面「`typescript` 的檢查分三份同時跑」）。只能讀，不引用任何 secret；快取只能還原、不能存（`cache-mode: read`，[快取](./caches.md)） |
| [`workflows/checks-browser.yml`](../workflows/checks-browser.yml) | PR 改到它用到的檔時（`pull_request` 的 `paths`）；改到同樣的檔的提交進 `main` 時（`push`）；手動。不在合併佇列裡跑 | `web/` 的 `pnpm test:e2e`、`pnpm test:ui`、`pnpm test:worker`，和網站的截圖（`pnpm screens web`）：`browser-tests` 分三份同時跑，`browser` 等三份都過才過、把截圖放在一起。兩個工作只還原[中文字型的快取](./caches.md#瀏覽器截圖的中文字型998)，權杖只能讀。`comment-web` 在 PR 上留截圖的連結（下面「截圖」）。不引用任何 secret |
| [`workflows/android-flow.yml`](../workflows/android-flow.yml) | PR 改到 `android/`、`device-core/`、app 包進去或單元測試讀的檔（`design/copy/` 只有 `app.json`、`card-proof.json`）、`cache.yml`、`gradle-retry.sh`、啟動這套測試的檔，或這個工作流程和它的腳本時（`pull_request` 的 `paths`）；`main` 每次合併後，不看改了什麼（`push`）。不在合併佇列裡跑 | Android 的完整過卡流程（`android/test/card-proof.ts`）由 `build-app`、`build-tools` 平行建置，再由八個 `part` 核對成品並在模擬器上同時測試，最後由 `android-flow` 彙總（[完整流程與實測耗時](./android-flow.md#耗時)）。不是必要檢查；`main` 上的結果和 iOS 的結果合起來，才是 `full-flow`。不引用任何 secret，權杖只能讀；快取只能還原、不能存（`cache-mode: read`） |
| [`workflows/checks-ios.yml`](../workflows/checks-ios.yml) | PR 改到 `ios/`、`device-core/`、app 包進去或測試讀的檔、假後端、獨立驗證器、`cache.yml`，或這個工作流程檔自己時（`pull_request` 的 `paths`）；推到 `main` 時仍涵蓋整個 `design/copy/` 和 `worker/`（`push`）；手動。不在合併佇列裡跑 | macOS 工作會平行執行一般測試、封存和過卡的建置。`ios-tests` 跑模擬器測試、上傳截圖，並在符合路徑時驗證 `check-app.sh` 會拒絕不合格的建置。`ios-builds` 建 Release、做正式 app 和測試 app 的 archive，並在符合路徑時驗證 `check-archive.sh` 會拒絕不合格的 archive。`ios-card-proof-build` 打包模擬器的測試產物，`ios-card-proof` 搬到同版 macOS runner 跑遮罩檢查和假卡的首筆送出。Ubuntu 的 `ios-card-proof-verify` 驗證送件、遮罩證明和公開紀錄。`ios` 要求一般測試、封存、過卡建置、首筆送出和 Linux 重驗都成功。兩個模擬器工作失敗時各保留 Xcode 和 macOS 診斷一週。都只能讀。`comment-ios` 也在 PR 上留截圖的連結（下面「截圖」）。不引用任何 secret；快取只能還原、不能存（`cache-mode: read`，[快取](./caches.md)） |
| [`workflows/ios-card-proof-nightly.yml`](../workflows/ios-card-proof-nightly.yml) | #1328 併回預設分支 `main` 後，才會每天台灣時間 02:23 排程執行，也從那時起才可手動觸發 | 跑遮罩檢查和假卡的完整九段流程，記錄記憶體用量，交給 Linux 重驗九筆公開紀錄。診斷可從執行頁下載，排程結果獨立於 PR 檢查。合併後由維護者停用並重新啟用這個工作流程，讓排程失敗通知寄給維護者（[通知信寄給誰](outside-check.md#通知信寄給誰)）。切換前完整九段只在本機跑，由維護者在 #1328 切換前跑一次並把結果附在 #1328（[本機指令](../../ios/docs/build-and-test.md#用假卡片過卡)）。權杖只能讀，快取只能還原 |
| [`workflows/rerun-ios.yml`](../workflows/rerun-ios.yml) | `checks-ios.yml` 的一次執行結束時（`workflow_run`），跑的是 `main` 上的版本 | GitHub 沒有 macOS 的機器給 `ios-tests`、`ios-builds`、`ios-card-proof-build` 或 `ios-card-proof`、把它取消時，自動重跑一次沒通過的：`rerun` 一個工作（[iOS 的檢查沒分到機器時自動重跑一次](./rerun-ios.md)）。那個工作的 `GITHUB_TOKEN` 有 `actions: write`，只有它有；不取出 PR 的程式，不引用任何 secret，碰不到快取（`cache-mode: none`） |
| [`workflows/checks-circuits.yml`](../workflows/checks-circuits.yml) | PR 改到電路的原始碼、編好的電路檔、驗證金鑰，或重建和電路的測試用到的其他檔時（`pull_request` 的 `paths`）；不在合併佇列裡跑 | 從 `circuits/` 重編兩份電路和驗證金鑰，和 `web/circuits/`、`verifier/vk/` 逐位元組比對；`nargo test`；`circuits/` 的 JavaScript 測試，含和 circom 電路的逐案比對：`circuits` 一個工作（下面「`checks-circuits.yml`」）。只能讀，不引用任何 secret |
| [`workflows/pr-description.yml`](../workflows/pr-description.yml) | PR 開啟、說明被編輯、重新開啟，和每次推送（`pull_request` 的 `opened`、`edited`、`reopened`、`synchronize`）；不在合併佇列裡跑 | PR 的說明裡沒有 `Closes #N`、`Fixes #N`、`Resolves #N`、`Refs #N` 任何一個時失敗，說明要補什麼（#826）：`ticket` 一個工作。只讀說明，不取出程式庫、不跑 PR 的程式；說明用 env 交給指令，不寫進指令裡。不是 `main` 要求的必要檢查（ruleset 由維護者設）。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/deploy-test.yml`](../workflows/deploy-test.yml) | 推到 `main` | 建置過卡的頁面、打包 Worker、檢查兩者，再把它們上傳到測試網站。碰不到快取（`cache-mode: none`） |
| [`workflows/deploy-studio-test.yml`](../workflows/deploy-studio-test.yml) | 推到 `main` | 打包設計師後台的 Worker（`studio/`）、檢查它，再上傳到測試網站的設計師後台：`build`、`deploy` 兩個工作，和 `deploy-test.yml` 同一種分法。權杖是它自己的一把（`CLOUDFLARE_API_TOKEN_STUDIO_TEST`），只在上傳的那一步，程式庫還沒有這一把時那一步不上傳、留一行提示；後端的權杖不在這裡，這一把也不在 `deploy-test.yml`（`studio/README.md`「部署」）。碰不到快取（`cache-mode: none`） |
| [`workflows/upload-android.yml`](../workflows/upload-android.yml) | 維護者手動觸發（`workflow_dispatch`），只在 `main` 上，要給一個提交 | 建置 Android 的正式 app（`tw.iamreal.app`）、用上傳金鑰簽章，傳到它在 Google Play 的內部測試：`tested`、`build`、`upload` 三個工作。`tested` 確認給的提交上傳過測試 app、`full-flow` 是成功的，`build` 建那個提交（[上傳 Android 的 app](./upload-android.md)、[正式 app 只建上傳過測試 app 的提交](./tested-commit.md)、[上傳的提交要有 `full-flow`](./full-flow.md)）。金鑰只在 `upload`，它在 environment `app-test` 裡；碰不到快取（`cache-mode: none`） |
| [`workflows/upload-android-test.yml`](../workflows/upload-android-test.yml) | 維護者手動觸發（`workflow_dispatch`），只在 `main` 上，不收輸入 | 同上，傳的是 Android 的測試 app（`tw.iamreal.app.test`），建最新的 `main`；沒有 `tested`，第一個工作是 `full-flow`：那個提交的 `full-flow` 不是成功的就停（[上傳 Android 的 app](./upload-android.md)、[上傳的提交要有 `full-flow`](./full-flow.md)） |
| [`workflows/upload-ios.yml`](../workflows/upload-ios.yml) | 只能手動觸發（`workflow_dispatch`），在 `main` 上，要給一個提交 | 建置 iPhone 的正式 app（`tw.iamreal.app`，ADR-0036）、檢查它，再簽章、上傳到 App Store Connect（TestFlight）：`tested`、`build`、`upload` 三個工作。`tested` 確認給的提交上傳過測試 app、`full-flow` 是成功的，`build` 建那個提交（[正式 app 只建上傳過測試 app 的提交](./tested-commit.md)、[上傳的提交要有 `full-flow`](./full-flow.md)）。`build` 沒有金鑰；`upload` 在 environment `app-test`，不取出程式庫、不跑程式庫的腳本；發布憑證和描述檔只在用到它們的兩步，App Store Connect 的 API 金鑰只在最後一步（[上傳到 TestFlight](../../ios/docs/upload-to-testflight.md#上傳到-testflight)）。碰不到快取（`cache-mode: none`） |
| [`workflows/upload-ios-test.yml`](../workflows/upload-ios-test.yml) | 只能手動觸發（`workflow_dispatch`），在 `main` 上，不收輸入 | 和 `upload-ios.yml` 相同的 `build`、`upload` 兩個工作，建最新的 `main`；沒有 `tested`，第一個工作是 `full-flow`：那個提交的 `full-flow` 不是成功的就停（[上傳的提交要有 `full-flow`](./full-flow.md)）；建置、上傳的是 iPhone 的測試 app（`tw.iamreal.app.test`，ADR-0036）：`ios/archive.sh --test-app`，build 號碼是這個工作流程的執行編號加 1,000,000。分成兩個工作流程，是因為執行編號各自數，兩個 app 的號碼不會交錯（[版本和 build](../../ios/docs/upload-to-testflight.md#版本和-build)）。用同一個 environment `app-test`、同一組金鑰和同一張發布憑證，描述檔是自己的。碰不到快取（`cache-mode: none`） |
| [`workflows/cache.yml`](../workflows/cache.yml) | 推到 `main`，遷移期間也在推到 `integration/proof-migration` 時跑 | 編譯 `device-core/`、建置 `android/`，在 macOS 上編 `device-core/` 給模擬器和 iPhone，把 cargo 的 registry、`device-core/target/`、Gradle 的依賴和 wrapper 存成快取，給 `checks.yml` 的 `device-core` 和 `android`，`android-flow.yml` 的 `build-app`，以及 `checks-ios.yml` 的 `ios-tests`、`ios-builds`、`ios-card-proof-build` 與每天完整流程的建置工作還原：`cache-device-core`、`cache-android`、`cache-ios` 三個工作。`cache-browser-fonts` 另存瀏覽器測試和截圖用的 Ubuntu 字型套件。`cache-circuit-artifacts` 存 Linux x64 的 PK、VK 和 Witness（[電路產物](./caches.md#電路產物1379)）。不引用任何 secret，`GITHUB_TOKEN` 只能讀（`contents: read`）；唯一能存快取的工作流程（`cache-mode: write`） |
| [`workflows/reverify.yml`](../workflows/reverify.yml) | 每天台灣時間 00:30（排程，`schedule`），和手動觸發（`workflow_dispatch`） | 維護者每天的獨立驗證（ADR-0025）：用 Go 的 `iamreal-verify` 和 Rust 的 `spartan-verify`，從固定來源重建金鑰後讀公開的網址，把測試的證明紀錄從第 1 筆整份獨立驗證：`test` 一個工作；正式的那一份 `production` 寫好了、還不跑（[每天的獨立驗證](./reverify.md)）。不引用任何 secret，`GITHUB_TOKEN` 只能讀，碰不到快取（`cache-mode: none`） |
| [`workflows/offsite-copy.yml`](../workflows/offsite-copy.yml) | 每天台灣時間 00:45，或手動觸發 `main` | 把公開的紀錄目錄、清冊存檔和帳號主人的設定檔抄到測試的 S3 儲存桶（ADR-0033）。正式設定留待開張。用 GitHub OIDC 向 AWS 換短期身分，與每天的獨立驗證分開跑。見[每天抄副本](#每天抄副本) |
| [`workflows/watch-test.yml`](../workflows/watch-test.yml) | 每小時一次（`schedule`，每小時的第 17 分），和維護者手動觸發（`workflow_dispatch`） | 從 Cloudflare 以外檢查測試網站公開的結果，有一項不對工作就失敗，GitHub 寄通知信（[從外面定時檢查](outside-check.md#從外面定時檢查53)）。不引用任何 secret，權杖只能讀，碰不到快取（`cache-mode: none`） |

**為什麼 `browser` 分開、只在有關的檔改了才跑**（#123）：這兩套測試在 GitHub 的 runner 上要約 16 分鐘（2026-11-20 在 #119 量的：`browser` 15 分 28 秒，`go` 1 分 56 秒，`typescript` 5 分 11 秒），是一次檢查的三分之二。只動文件、app 或 `server/` 的 PR 和它們無關，不必多等這 16 分鐘（那時這兩套測試配的是 Go 的舊後端，只動 `worker/` 的 PR 也不跑；#69 之後它們對 Worker 跑，`worker/` 有改就跑）。分開的時候程式庫還沒公開，Actions 的用量算在組織免費方案每月含的額度裡，用完就不能再跑；2026-11-21 公開之後，標準的 GitHub-hosted runner 在公開的程式庫不算用量（「The following usage remains free independently and does not reduce the included compute usage: Standard GitHub-hosted runners in public repositories」，[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)），所以現在分開是為了時間，不是額度。`checks.yml` 的四個必要檢查在 PR 階段也照路徑跳過（#206），但做法不同、在合併佇列裡四項全跑：見下面「必要檢查在 PR 階段照路徑跳過」。

**`browser` 的測試分三份同時跑**（#1034）：一台依序跑完三套要約 17 分鐘，其中 `pnpm test:ui` 占 10 分鐘，所以它分成兩半（`pnpm test:ui:1`、`pnpm test:ui:2`，[畫面、橋接和後端](../../web/docs/run-and-test.md#畫面橋接和後端pnpm-testui)），各用一台，`pnpm test:e2e` 和 `pnpm test:worker` 用第三台。`browser` 等這三份：有一份失敗、被取消或沒跑，它就失敗（`if: always()`；沒有它的話，前面失敗時它會被跳過，跳過不算失敗）。三份寫在 `checks-browser.yml` 的 matrix，`worker/test/workflows.test.ts` 讀它，核對它們合起來是 `web/package.json` 的每一個 `test:` 指令，各一次（`test:ui` 是它的兩半）。

`checks-browser.yml` 的 `paths` 列出這三套測試用到的東西：頁面（`web/`、`protocol/`）、畫面上的字（`design/`）、規格和標準答案（`spec/`）、它們對著跑的後端（`worker/`，#69）和設計師後台（`studio/`，#767）、`pnpm test:ui` 建置來獨立驗證證明紀錄的 Go 程式 `iamreal-verify` 和它引用的套件（`cmd/`、`verifier/`、`prooflog/`、`crl/`、`go.mod`、`go.sum`）、套件（`pnpm-lock.yaml`、`pnpm-workspace.yaml`，和 `circuits/package.json`：它是 workspace 的套件，`pnpm install` 拿 lockfile 和它比對）、根目錄那七個現在不存在、加了就改變每個檢查怎麼安裝、建置或取出檔案的檔（`ROOT_FILES_PATHS`，下面「每一份清單都有的」那一點；這個工作也跑 `pnpm install` 和 `go build`）和這個工作流程檔自己。照 GitHub 的文件（[workflow syntax 的 `on.<event>.paths`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore)）：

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

改對 Worker 跑之後，還是一個工作的時候，它在 GitHub 的 runner 上跑完過一次：PR #235 的最後一次，11 分 50 秒（2026-11-21）。同一個 PR 的前一次跑了 14 分 43 秒還沒跑完，就因為分支有新的提交被取消了，所以花的時間不只這一個數字，還要再看幾次。在一台同時跑著別的測試的 M1 Max 上，三套依序是約 3 分、6 分、40 秒（同一天）。2026-12-04 一個工作要 17 分 26 秒；分三份之後，從第一份開始到 `browser` 結束 10 分鐘（#1034）。`browser-tests` 每一份的上限是 30 分鐘，`browser` 是 15 分鐘。

一個限制：

- **被 `paths` 濾掉的工作流程不會回報檢查。** 它的檢查停在「Pending」，要求它通過的 PR 不能合併（同一節）。`main` 的 ruleset 要求的必要檢查是 `checks.yml` 的 `go`、`typescript`、`device-core`、`android`（`android` 和合併佇列一起加進 ruleset）；要把 `browser` 也設成必要的，`checks-browser.yml` 不能直接列進去，要照四個必要檢查的做法（同一個工作流程裡一個判斷的工作加 `if`，讓它每次都回報；見「必要檢查在 PR 階段照路徑跳過」），也要讓它在合併佇列裡跑（[合併佇列](./merge-queue.md)）。

**截圖**（#859）。`design/screens/` 裡由 GitHub Actions 拍得到的圖不在版控裡（`design/screens/README.md`「哪些圖在版控裡」）：

- 三份測試都過之後，`browser` 把它們拍的放在一起，跑 `pnpm screens web --last-run`，網站的截圖放成 artifact `screens-web`；`ios-tests` 的測試拍的放成 `screens-ios`。網站的少拍一張，`browser` 就失敗。runner 沒有中文字體，所以 `browser-tests`、`browser` 都先裝 `fonts-noto-cjk`
- 合併之後在 `main` 上再跑一次，放的是 `main` 現在的樣子。這一次不取消正在跑的，排隊的只留最新的一個。它也是這兩套測試唯一在合併之後跑的一次：合併佇列不跑它們
- `comment-web`、`comment-ios` 在 PR 上各留一則留言，連到那次執行的 artifact；之後的推送改同一則。`comment-web` 在檢查失敗時保留前一次的留言。`comment-ios` 在 #1377 期間會用同一則留言標出過卡或 Linux 驗證失敗。一般模擬器測試失敗時，警示連到工作流程的結果。這兩個工作是 PR 的檢查裡僅有的、權杖能寫的：只有 `pull-requests: write`，不取出程式庫、不用任何 action、只讀 GitHub 的工作結果，不拿其他工作的輸出，留言指令寫在工作流程檔裡。fork 來的 PR 權杖本來就只能讀，所以不跑；截圖在那次執行的頁面上
- 沒有讓機器人開 PR 把截圖寫回 `main`：那要有 `contents: write` 的權杖，也要打開「Allow GitHub Actions to create and approve pull requests」
- `worker/test/workflows.ts` 逐字寫著留言的整個工作（檢查的工作流程裡，只有這兩個工作的權杖能寫）；`worker/test/screens-comment.test.ts` 跑那一行 `gh api`（`gh` 換成假的）

**`checks-ios.yml`：runner、Xcode、模擬器的來源。** 這三個值寫死在工作流程檔，來源是 GitHub 的 [actions/runner-images](https://github.com/actions/runner-images)（2026-12-03 讀）：

- `runs-on: xcode-27`：[README 的「Available Images」](https://github.com/actions/runner-images/blob/main/README.md#available-images)列的標籤，Apple 晶片，系統是 macOS 27。它是正式版：GitHub 2026-10-15 宣布 generally available（[changelog](https://github.blog/changelog/2026-10-15-xcode-27-runner-image-generally-available/)），標籤和映像的設定沒有變（[公告](https://github.com/actions/runner-images/issues/15397)）。GitHub 從這一版起用 Xcode 的版本命名映像，一個映像只有一個 Xcode 主版本
- `/Applications/Xcode_27.2.app`（build 27B52）和 iOS 27.2 的模擬器 `iPhone 17`：[這個映像的說明](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)的「Xcode」和「Installed Simulators」。映像上也有 Rust 和 rustup
- 選它是因為 `ios/` 是用同一版 Xcode（27.2，27B52）開發和測試的。另一個正式版 `macos-26` 上只有 Xcode 26.0.1 到 26.6，最新的 iOS SDK 是 26.5（[macos-26-arm64 的說明](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md)）；`ios/` 沒有在 26.6 上建置過，換過去等於用比較舊的 SDK 重建上傳給測試者的 app。它也一樣會沒有機器（[iOS 的檢查沒分到機器時自動重跑一次](./rerun-ios.md)），所以不換（#869）
- `upload-ios.yml`、`upload-ios-test.yml` 的 `build`、`upload` 用同一個 runner 和同一個 Xcode，`worker/test/workflows.ts` 用同一組常數寫；`cache.yml` 的 `cache-ios` 也用同一個 runner 和同一個 Xcode，換 Xcode 時快取的鍵會跟著換；正式 app 的 `tested` 不建置，跑在 `ubuntu-24.04`

**`upload-ios.yml`、`upload-ios-test.yml`：上傳的工作還信任什麼。** 它不取出程式庫、不跑程式庫的腳本。發布憑證（`.p12`）只在匯入它的那一步，匯入到這個工作自己的鑰匙圈、只有 `codesign` 能用私鑰，匯入後刪掉檔案；描述檔只在安裝它的那一步；App Store Connect 的金鑰只在最後一步（寫到 runner 的暫存目錄裡只有自己讀得到的檔，交給 `xcodebuild -exportArchive`）。runner 是 GitHub 的，工作結束就銷毀，所以沒有另外刪鑰匙圈的一步（[Installing an Apple certificate on macOS runners for Xcode development](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)：清理只在自架的 runner 上需要）。它信任的是：釘住的 `actions/download-artifact`、runner 映像上的 Xcode 和 `security`、`codesign`、`PlistBuddy` 這些系統工具，`build` 從同一個提交做出來、交下來的 archive 和 `ExportOptions.plist`，和 environment 的 variable `APPLE_TEAM_ID`（團隊代號，寫進 `ExportOptions.plist`）。`build` 跑程式庫的程式，所以上傳的是那個提交建出來的東西，這和部署測試網站相同；Xcode 匯出時不執行 archive 裡的程式。`worker/test/workflows.ts` 擋下：手動以外的觸發、`build` 拿到 environment、金鑰或發布憑證、`upload` 不在 `app-test`、`upload` 多了任何一步，和任何一個工作與寫死的不同。environment `app-test` 只讓 `main` 上的執行拿金鑰是 GitHub 上的設定，不在程式庫裡（#161）。

**三個 iOS 工作的時間上限都是 45 分鐘。** 這是還只有一個工作時定的：它 archive 正式 app 和測試 app 各一次之後（#496），跑了 26 分 21 秒（[這一次](https://github.com/iamreal-tw/iamreal/actions/runs/45970030103/job/140407942105)，2026-11-27），離原本的 30 分鐘太近：macOS 的 runner 慢一點就會被中斷。45 分鐘約是那一次的 1.7 倍。分成兩個之後（#1034）每個大多十幾分鐘，但同一個工作在慢的機器上量到過近 20 分鐘，所以上限沒有改。

**驗證 iOS 檢查能擋下不合格建置的測試，在 PR 上只有改到相關的檔才跑**（#1084）。`ios-tests` 和 `ios-builds` 合計有三個步驟測的是檢查本身：`check-app-test.sh` 把建好的 app、原始碼、兩個 `Bridge.h`、`Config/`、專案檔的副本各改壞一處，或換掉 Xcode 給的設定，確認 `check-app.sh` 每一種都擋下、而且說出是哪個問題；`check-archive-test.sh` 對正式 app 和測試 app 的 archive 各做一次同樣的事。2026-12-05 量的（[#1082](https://github.com/iamreal-tw/iamreal/issues/1082)）：`ios-builds` 八次的中位數是 699 秒，其中四次拆開來看，`check-app-test.sh` 占 200 到 339 秒，兩次 `check-archive-test.sh` 分別占 56 到 76 秒、54 到 97 秒。這些測試回答的是「檢查還擋不擋得下該擋的」，大部分的 PR 不會改變這件事。

- **什麼時候跑。** PR 改到下面任何一個檔時，三個步驟都跑：`ios/check-app.sh`、`ios/check-app-test.sh`、`ios/check-proving-key.py`、`ios/check-archive.sh`、`ios/check-archive-test.sh`、`ios/archive.sh`、`ios/Config/` 和 `ios/IamrealApp.xcodeproj/` 底下的檔、`ios/App/PrivacyInfo.xcprivacy`、`ios/App/Bridge.h`、`ios/Tests/Bridge.h`、`device-core/prover/src/lib.rs`、`device-core/include/iamreal_device_core_testing.h`（測試有兩案靠模擬器 Debug 的執行檔裡有 `idc_testing_session_open` 這個名稱，它寫在這兩個檔）、`checks-ios.yml`、`changed-paths.sh`、`worker/test/workflows.ts`、`worker/test/workflows.test.ts`。最後三個不在 `checks-ios.yml` 的 `paths` 裡，只改它們的 PR 不會觸發這個工作流程；PR 同時改到 `paths` 裡的檔時它們才算數。這個工作流程因為推到 `main` 或手動觸發而跑的時候，三個步驟每次都跑
- **只跳過這三個步驟。** 模擬器的 Debug 和 Release 建置，以及手機的兩次 archive 每次都跑；`check-app.sh` 是建置的最後一個階段，`archive.sh` 做完 archive 會跑 `check-archive.sh`，所以這兩個檢查對實際建出來的 app 和 archive 每次都跑。步驟被跳過時工作的結果仍是成功，畫面上那三個步驟顯示被跳過
- **怎麼決定。** 判斷的工作和腳本與 `checks.yml` 相同（下面「必要檢查在 PR 階段照路徑跳過」）：`checks-ios.yml` 自己的 `changes` 工作在 Linux 上跑同一份 `changed-paths.sh`，清單（`worker/test/workflows.ts` 的 `IOS_REVERSE_TESTS_PATHS`）寫在它的 `env`，輸出是 `reverse-tests`。`ios-tests` 和 `ios-builds` 等它（`needs: changes`），三個步驟的 `if` 是「輸出不是 `false`」，所以只有腳本明確說不用跑時才跳過。`changes` 約十幾秒，`ios-card-proof-build` 可以同時開始
- **`changes` 失敗時，`ios` 是失敗。** `ios-tests` 和 `ios-builds` 會被跳過。`ios` 要求三個 macOS 工作的結果都是 `success`（#1034）
- **清單沒有列兩個檢查讀的每一個檔，代價是有一種失敗要到合併後才看得到。** `check-app.sh` 還讀 `ios/App/` 其他的原始碼、`device-core/` 其他的檔和 app 包進去的檔；這些列進去的話，會觸發這個工作流程的 PR 大多都要跑，省不到時間。所以 PR 改了其中一個檔、`check-app.sh` 照樣通過、測試的某一案卻不成立時，PR 階段是綠的，合併後 `main` 上那一次 `checks-ios.yml` 才在 `check-app-test.sh` 那一步失敗。已經知道的兩種情形，清單都涵蓋了：把測試靠的 `idc_testing_session_open` 改名，要改清單裡 `device-core/` 的那兩個檔；改 app 用到哪些要申報理由的 API，因為 `check-app.sh` 要求申報的和用到的一樣，一定要改 `ios/App/PrivacyInfo.xcprivacy`。清單沒列的檔裡還有沒有這樣的情形，沒有逐一查過。合併後才失敗時，`main` 上的 app 仍然通過 `check-app.sh`，要修的是測試或檢查：從失敗的那一步找出是哪一案（它印 `not ok` 和那一案的名稱）。印的是檢查說的話和期待的不同，就把 `check-app-test.sh` 期待的訊息改成現在的訊息；印的是 `check-app.sh passed it`，表示那一案改壞的東西檢查已經擋不下，要修 `check-app.sh` 或那一案。修的 PR 改到這兩個檔之一，三個步驟會跑。改 `check-app.sh` 讀的東西、又不想等到合併後才發現時，可以先在本機跑 `./check-app-test.sh`（`ios/docs/build-and-test.md`）

`worker/test/workflows.ts` 的規則擋下 `changes` 拿到的清單和規則裡寫的不同（包括少一項）。`workflows.test.ts` 讀 `checks-ios.yml`，核對 `ios-tests` 和 `ios-builds` 都等 `changes`，三個反向測試依同一個條件決定是否執行，並用 `checks-ios.yml` 裡的清單實際跑 `changed-paths.sh`。

**`checks-ios.yml` 的 `paths`** 涵蓋 app、核心、模擬器測試用的資源、同一份工作目錄的 Worker、假卡片工具、Go 獨立驗證器，以及套件安裝和快取用的檔。只改後端（例如島民證明頁的卡面連結）也會觸發 iOS 過卡測試。這會增加後端 PR 使用的 macOS 分鐘數（[#155](https://github.com/iamreal-tw/iamreal/issues/155)）。`worker/test/workflows.test.ts` 核對 `ios/Tests/` 和 `ios/check-app.sh` 原始碼寫明的路徑，並確認 `ios-card-proof` 透過 `app-backend.ts` 跑首筆送出並比對證明紀錄。遮罩與過卡共用建置工作產出的 App。macOS 測試後端把證明和公開輸入留給 Ubuntu，驗證完成後才算 iOS 過卡通過。

PR 的 iOS 篩選排除已確認只供訪客頁面或管理介面使用的呈現程式、Worker 本身的測試及維護文件。首筆過卡會核對卡圖的請求與顯示順序，Linux 會驗證公開證明紀錄，因此共用呈現程式、API、路由和假後端工具都在清單中。iOS 打包 `design/copy/app.json`、`card-proof.json`，建置或 XCTest 也會讀 `app.md`、`card-proof.md` 和後者連結的章節。推到 `main` 時仍用原來的廣泛清單。首頁在 Worker 啟動時就會核對 FAQ 的問題代號，因此兩頁的 TypeScript 仍會觸發 iOS。若新增測試會直接讀的檔案或 HTTP 路徑，請一併核對 `checks-ios.yml` 的 PR 清單。

**`checks-circuits.yml`**（#247，ADR-0038）：改電路的 PR 自動確認四件事。手動重建的指令見 `circuits/README.md`：

- **凍結的 Noir 電路重編的結果就是提交和凍結的檔。** `circuits/noir/rebuild.sh` 用凍結的 `nargo` 重編兩份電路、用 `bb` 寫出驗證金鑰，和 `web/circuits/`、`verifier/vk/` 逐位元組比對，SHA-256 和 `circuits/noir/frozen.sha256` 比對；對不上的印出檔名和兩邊的 SHA-256，工作失敗。
- **電路的測試通過。** `circuits/noir/` 的 `nargo test --workspace`，和 `circuits/` 的 `pnpm test`。
- **circom 過卡電路與 Spartan2 金鑰可以重建。** `circuits/card-proof/rebuild.sh` 從固定提交編譯兩代電路，核對 R1CS、見證 WASM、見證資料和兩把金鑰的 SHA-256，並用兩代各兩份假卡證明查驗長度與公開輸入。CI 另外核對 `circuits/card-proof/witness-cpp.sha256` 中每代的六個 C++ 來源檔。
- **circom 和凍結的 Noir 電路逐案比對沒有新的差異。** circom 的見證產生器是上一點的 `circuits/card-proof/rebuild.sh` 建出來的。這一步要求 `pnpm test` 寫出的比對表 `circuits/out/equivalence.md` 和提交的 `circuits/results/equivalence.md` 逐位元組相同（`diff -u`），再把整張表印在紀錄裡。提交的表每一案都有 circom 的結果（`workflows.test.ts` 檢查），所以 circom 沒建起來、那一欄變成 `not run` 時，這一步失敗；有意改變電路接受什麼的 PR，要在同一個 PR 更新那張表。

Noir 對照使用的預編工具先核對 SHA-256，雜湊都在 `circuits/noir/` 裡、只寫一次：`nargo` 1.0.0（`circuits/noir/fetch-nargo.sh`，照 `circuits/noir/nargo.sha256`）。`bb` 是 `@aztec-foundation/bb.js` 6.0.0 附的，由 `circuits/noir/find-bb.sh` 照 `circuits/noir/bb.sha256` 核對。另外兩樣是下載了不核對雜湊、但錯了會被比對抓到的：`nargo` 照 `circuits/noir/lib/Nargo.toml` 的標籤抓 Noir 的函式庫（標籤被移到內容不同的提交時，重編的電路檔就不同），`bb` 下載它的通用參數（不同時，寫出的驗證金鑰就不同）。CI 步驟見 [checks-circuits.yml](../workflows/checks-circuits.yml)。

**`checks-circuits.yml` 的 `paths`**：`circuits/`；重建比對的對象 `web/circuits/`、`verifier/vk/`；電路的測試讀的 `spec/vectors/` 裡的標準答案（`poseidon2.json`、`declaration-code.json`、`scoped-id.json`、`poseidon7.json`、`poseidon7-t3.txt`、`poseidon7-t4.txt` 等，`worker/test/workflows.ts` 的 `CIRCUITS_PATHS` 列全）；套件（`pnpm-lock.yaml`、`pnpm-workspace.yaml`，和 workspace 其他三個套件的 `package.json`：這個工作在根目錄跑 `pnpm install --frozen-lockfile`，pnpm 拿 lockfile 和每個套件的 `package.json` 比對）；根目錄那七個檔（`ROOT_FILES_PATHS`，和必要檢查的清單同一份）：例如加一個 `.pnpmfile.cjs` 就能改變 `@aztec-foundation/bb.js` 解析到什麼，`bb` 正是從那裡來的，加一個 `.gitattributes` 就能改變取出來的 `web/circuits/`、`verifier/vk/`，也就是 `rebuild.sh` 逐位元組比對的檔；和這個工作流程檔自己。`workflows.test.ts` 讀 `circuits/` 每個進版本控制的檔，找出寫到 `circuits/` 以外的路徑，確認都在清單裡：JavaScript 的 `join(ROOT, …)`（`ROOT` 是 `circuits/`）、`join(dirname(fileURLToPath(import.meta.url)), …)`、相對路徑的 import，shell 腳本的 `$root/…` 和 `rebuild.sh` 的 `compare "…"`，`Nargo.toml` 的 `path = "…"`。看不到的：用其他方式拼出來的路徑，`nargo`、`bb`、circom 自己讀的東西，和 zkID 那個提交裡的檔。

Spartan2 的重建另外讀七個檔案：`spec/proof-verification.md` 及 `spec/vectors/` 下的 `circuit-inputs.json`、`circuit-inputs-circom.json`、`scoped-id.json`、`revocation-tree-poseidon7.json`、`poseidon7-t3.txt`、`poseidon7-t4.txt`。改其中任何一個也會觸發檢查。Python 建置工具新增讀檔時，要同步核對工作流程與 `CIRCUITS_PATHS`，目前的路徑蒐集器只辨識上段列出的寫法。

時間：2026-11-21 第一次在 GitHub 上跑（[#262 的這一次](https://github.com/iamreal-tw/iamreal/actions/runs/44914901525/job/136878301995)）：建 circom 約 4 分鐘、含 circom 的 `pnpm test` 約 3 分半，重建並比對、編全部電路、`nargo test` 加起來約 40 秒，整個工作約 8 分半。這是加入 Spartan2 以前的量測。包含兩代 Spartan2 重建與驗證的工作上限為 60 分鐘；circom 的建置如果慢到接近上限，照 #243 停下來談要不要改放編好的見證產生器。

**必要檢查在 PR 階段照路徑跳過，合併佇列四項全跑**（#206）。只改文件的 PR 不必等 `android` 的 11 分鐘（2026-11-20 量的，[#203](https://github.com/iamreal-tw/iamreal/issues/203)）。必要檢查不能用 `paths`：被 `paths` 濾掉的工作流程不回報檢查，PR 會停在「Pending」（上面的限制）。所以 `checks.yml` 每次都跑，由裡面的 `changes` 工作決定四個必要檢查各自跑不跑：

- **`changes` 做什麼。** 它只用 GitHub 自己的 `actions/checkout`（取完整的歷史，`fetch-depth: 0`），再跑 [`workflows/changed-paths.sh`](../workflows/changed-paths.sh)，一份只用 bash 和 git 的腳本，不用第三方的 action。在 `pull_request` 上，腳本用 `git diff 基底...PR 的頭` 列出 PR 改到的檔，也就是 PR 的頭對它和基底分支的共同祖先的差異，和 `paths` 看的一樣（「three-dot diffs for pull requests」，上面那一節）；改名的檔，新舊兩個名字都算。某個必要檢查的清單裡有一項符合其中一個檔，它就輸出那個檢查要跑。在 `pull_request` 以外的事件（合併佇列的 `merge_group`）上，它不看差異，四項都輸出要跑。每一項跑或跳過的原因印在 `changes` 的紀錄裡；檔名是 PR 決定的，印出來時可印的 ASCII 以外的字元（包括換行）一律換成 `?`，所以中文檔名在紀錄裡是一串 `?`，檔名也不能在紀錄裡多出一行讓 runner 當成 workflow command。
- **四個必要檢查怎麼依它決定。** 每個工作有 `needs: changes` 和同一個樣子的 `if`：`changes` 沒有成功、或事件不是 `pull_request`、或 `changes` 說它要跑，三者有一個成立就跑。被 `if` 跳過的工作回報成功（「A job is skipped by a conditional」：「The job reports "Success"」，[Troubleshooting required status checks 的 Handling skipped but required checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks#handling-skipped-but-required-checks)），所以 PR 可以合併、可以排進佇列，畫面上那一項顯示「Skipped」。
- **合併佇列四項全跑。** `if` 裡直接寫了事件不是 `pull_request` 就跑，不經過 `changes` 的輸出；腳本在 `merge_group` 上也輸出全跑。所以清單漏了東西，最壞是 PR 階段少跑一項，進 `main` 之前佇列會補跑，`main` 不會因此變紅。
- **`changes` 失敗時，四個必要檢查是失敗，不是跳過。** 同一頁說「A job depends on a failed job」時「The dependent job is skipped and may not block merging」，要「Use `always()` with `needs` for required checks that depend on other jobs」。所以 `if` 以 `always()` 開頭，`changes` 沒有成功時四個工作照樣開始；它們的第一步檢查 `changes` 的結果（經 `env` 拿到），不是 `success` 就失敗。腳本遇到任何問題（找不到基底的提交、清單裡有它不認得的樣式）就以失敗結束，`changes` 跟著失敗；那之前它可能已經替前面幾項寫了輸出，但 `changes` 沒有成功時 `if` 不看輸出，四項都會開始、在第一步失敗。用 `always()` 而不是 `!cancelled()`：`cancelled()` 在執行被取消時是真（「Returns `true` if the workflow was canceled」，[Expressions 的 Status check functions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions)），那時 `!cancelled()` 開頭的 `if` 是假，還沒開始的必要檢查會是被條件跳過、回報成功。`always()` 在被取消時也是真（「Causes the step to always execute, and returns `true`, even when canceled」，同一節），代價是取消一次執行時，還沒開始的必要檢查可能會開始，`changes` 沒成功的話在第一步失敗。這一段是照文件推的，還沒有在 GitHub 上看過取消時的實際結果。
- **清單在哪裡。** 四份清單寫在 `worker/test/workflows.ts`（`GO_PATHS`、`TYPESCRIPT_PATHS`、`DEVICE_CORE_PATHS`、`ANDROID_PATHS`），格式和比對規則同 `BROWSER_PATHS`、`IOS_PATHS`：從根目錄比對整個路徑，`**` 包括 `/`。只用兩種樣式：沒有萬用字元的路徑（就那一個檔），和 `<目錄>/**`（底下所有的檔）；其他樣式規則和腳本都不接受。目錄沒寫 `/**` 的話腳本會把它當成一個檔名、永遠比對不到，所以 `workflows.test.ts` 另外確認清單裡沒有哪一項是程式庫裡的目錄卻沒寫 `/**`。`checks.yml` 把清單寫在 `changes` 的 `env`（一份清單一行，用空白隔開），要替哪幾項做決定，也寫在那裡（`CHECKS`），腳本從那裡讀；`worker/test/workflows.ts` 的規則要求 `env` 和清單一字不差，所以沒有第二份會走樣的清單。改清單要同時改 `workflows.ts` 和 `checks.yml` 的那一行。
- **每一份清單都有的**：`checks.yml` 和 `changed-paths.sh`、`worker/test/workflows.ts` 和 `workflows.test.ts`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`go.mod`、`go.sum`。改 CI 或套件的 PR 四項都跑。另外有七個現在不存在的根目錄檔：`.npmrc`、`.pnpmfile.cjs`、`package.json`（改變 pnpm 從哪裡裝、怎麼裝）、`go.work`、`go.work.sum`（Go 的 workspace）、`.cargo/config.toml`（cargo 會從 `device-core/` 往上找到它）、`.gitattributes`（改變檔案取出來的樣子）。沒有萬用字元的樣式比對的是檔名，所以哪個 PR 加了其中一個，四項都跑。
- **`typescript` 的清單幾乎是全部**：除了 `docs/` 和根目錄的文件以外的每個目錄，再加上 `docs/` 裡的 `docs/api/card-proof.md` 和 `docs/api/card-proof/`（三個客戶端的測試都用 `card-proof/face-preview.md` 核對縮圖顯示的位置，#880；`docs-index.test.ts` 核對索引和檔案一一對應）。`worker/` 的測試會建置、執行 Go 的程式，`workflows.test.ts` 會讀 `android/`、`ios/`、`device-core/`、`circuits/` 和工作流程。所以 PR 階段省下的主要是只改文件的 PR（四項都跳過），和只改 Go、Rust、app 的 PR 各自不相關的那幾項。

`worker/test/workflows.ts` 的規則擋下：四個必要檢查少一個、改了 id 或設了 `name`，`changes` 拿到的清單和規則裡寫的不同。必要檢查怎麼接 `changes`（`needs`、`if`、第一個步驟）規則不檢查，由改它的人和審查的人逐行看：`changes` 沒成功時必要檢查要失敗、不是被跳過；合併佇列裡四項都要跑。`workflows.test.ts` 另外在一個暫時的 git 程式庫裡實際跑 `changed-paths.sh`，餵它 `checks.yml` 裡的清單。

**`typescript` 的檢查分三份同時跑**（#1070）。還是一個工作的時候，它是四個必要檢查裡最久的：以 2026-12-05 最近 20 次 PR 上的執行計算，它的中位數是 614 秒，`android` 是 444 秒；其中 `worker/` 的測試一步占大半：較慢的[這一次](https://github.com/iamreal-tw/iamreal/actions/runs/47500481871/job/145614347042)整個工作 14 分 59 秒，這一步就占 717 秒（89 個測試檔）。合併佇列每次都重跑整份 `checks.yml`，所以每個 PR 合併前至少要等 `typescript` 跑完一次。

- **怎麼分。** `typescript-parts` 分成三份，各在一台 runner 上跑。每一份跑 `worker/` 測試檔的三分之一：指令是 `worker/package.json` 的 `test` 加上參數 `--test-shard=<第幾份>/3`，Node 把測試檔照檔名排序，第 i 份分到排在第 i、i+3、i+6… 個的檔，所以每個檔恰好由一份跑（[Node 的 `--test-shard`](https://nodejs.org/docs/latest-v22.x/api/cli.html#--test-shard)）。原本同一個工作裡的其他檢查（四個套件的型別檢查，`protocol/`、`studio/`、`web/` 的測試）各寫在其中一份，在那一份的 `worker/` 測試之前跑。本機的 `pnpm test` 不變，還是一次跑全部
- **少一份就不算通過。** `typescript` 是 `main` 要求的那個檢查，名稱不變。它等 `typescript-parts` 結束才跑，有一份失敗、被取消或被跳過，它就失敗，不會跟著被跳過。一份失敗時其他兩份照樣跑完（`fail-fast: false`），重跑時可以只重跑失敗的那一份
- **照路徑跳過的規則不變。** `typescript-parts` 和 `typescript` 的 `if`、第一步都和其他必要檢查相同，讀的都是 `changes` 替 `typescript` 寫的輸出：PR 沒改到 `typescript` 清單裡的檔時兩個一起跳過，合併佇列裡兩個都跑，`changes` 失敗時兩個都在第一步失敗
- **份數和每一份跑什麼寫在 `checks.yml` 的 matrix。** `worker/test/workflows.test.ts` 讀它和那兩個工作的指令，確認三件事：其他檢查合起來是四個套件的型別檢查和測試各一次（`worker/` 的測試除外）；指令是 `worker/package.json` 的 `test` 加上 `--test-shard` 這個參數；用這個指令，每一份各對測試自己建的幾個檔跑一次，每一份跑到的正是照檔名排序後輪到它的檔，每個檔恰好被跑一次
- **為什麼是三份。** 這個組織的所有工作同時最多用 20 台 runner（GitHub Free，[Actions limits](https://docs.github.com/en/actions/reference/limits)），同時開著好幾個 PR 時，多一份就多一個要排隊的工作，所以取夠用的最少份數，也就是最慢的一份不比 `android` 久的份數。用上面 717 秒那一次執行裡每個測試的時間估算，分兩份時較慢的一份約 7 分 10 秒，和 `android` 的中位數只差十幾秒，runner 慢一點就會超過；分三份時約 5 分鐘。分開後第一次在 PR 上跑（[這一次](https://github.com/iamreal-tw/iamreal/actions/runs/47504284779)，2026-12-05）：三份各 5 分 39 秒、5 分 4 秒、4 分 21 秒，從第一份開始到 `typescript` 結束 6 分 7 秒，同一次的 `android` 是 7 分 4 秒。其他檢查沒有自己的一份，也是為了少占一台 runner：其中最久的是 `studio/` 的測試（約 100 秒），排在 `worker/` 測試時間最短的第一份。測試檔增減之後各份的時間會變，最慢的一份又接近 `android` 時再調整 `TYPESCRIPT_PARTS`

**清單的涵蓋測試和它看不到的。** 和 `BROWSER_PATHS` 一樣，測試只是多一層提醒：它讀原始碼，找出寫得出來的路徑，確認都在清單裡。漏掉的不會讓 `main` 變紅（佇列全跑），但 PR 階段會少跑那一項，所以讓某個檢查多讀一個目錄的人，要自己把它加進清單。

- **根目錄的設定檔**：上面那七個是手寫的，涵蓋測試不看。工具會自己往上層目錄找的其他設定檔（例如根目錄的 `rust-toolchain.toml`、`tsconfig.json`、`.tool-versions`），加的人要自己加進清單。子目錄裡的同類檔，只有整個目錄在清單裡的檢查才涵蓋：`typescript` 有 `protocol/**`、`worker/**`、`web/**`（例如 `web/.npmrc`），`device-core`、`android` 有 `device-core/**`（例如 `device-core/rust-toolchain.toml`）。`go` 的清單列入根目錄的 pnpm 設定與各 workspace 的 `package.json`。子目錄中其他會影響安裝的設定，需要依實際讀取的路徑另列。
- **`go`**：`go list` 列出的每個套件的目錄，加上 Go 原始碼裡以 `../` 開頭的字串和 `filepath.Join("..", …)` 指到的檔（測試讀的 `spec/`、`design/copy/`、一份 ADR）。Go 工作從根目錄以 `pnpm install --frozen-lockfile` 搭配套件篩選，為 Container 測試安裝 `iamreal-protocol`、`iamreal-studio`、`iamreal-web` 及 `iamreal-worker`。`workflows.test.ts` 仍從 `pnpm-workspace.yaml` 讀出五個 workspace，確認每個在根目錄跑 `pnpm install` 的檢查清單都涵蓋這五份 `package.json`，包括 `circuits/package.json`。看不到：用其他方式拼出來的路徑、測試從環境變數拿到的路徑、清單以外的目錄裡新增的 Go 檔（`go build ./...`、`gofmt -l .` 會掃到）。
- **`typescript`**：`protocol/`、`worker/`、`web/` 每個有進版本控制的原始碼，找得到的寫法和 `BROWSER_PATHS` 的相同（import、`join(…)`、`new URL(…)`、`"go", […]`），`join` 的第一個參數認 `REPO`、`repo`、`WORKER_DIR`、`web`、`here` 這幾個名字；它們用到的 Go 套件再照 `go` 的做法找。看不到的也相同，另外看不到 `new URL` 只寫到根目錄的（`` `../../${path}` ``）。
- **`device-core`**：Rust 裡的 `repo_file("…")`、`vectors("…")`、`.join("../…")`、`include_str!`、`include_bytes!`，和 `Cargo.toml` 的 `path = "…"`。測試在執行時讀檔。涵蓋測試找不到 `build.rs` 或相依套件的巨集在編譯時讀的檔案，也找不到用 `format!` 以外的方式拼出的路徑。`device-core/**` 涵蓋整個目錄。讀到外部檔案時，要把路徑加進清單。清單裡另外有 `workflows/cache.yml`：它的雜湊在這個工作還原的快取的鍵裡（[快取](./caches.md)），改它的 PR 會讓這個工作從零編一次。`android` 的清單也一樣，另外還有 `workflows/gradle-retry.sh`：它跑 Gradle 的那一步經過這個腳本（[Gradle 拿不到外掛或程式庫時重跑](./gradle-retry.md)）。這一項有規則看著：`worker/test/workflows.ts` 從每個工作的快取的鍵讀出 `hashFiles(…)` 列的檔，每一個都要在那個工作的清單裡。
- **`android`** 由 `circuits/card-proof/` 重建兩代電路和金鑰，Gradle 核對打包的見證資料和未壓縮金鑰。建置還會讀 `android/`、`device-core/`、`circuits/sha256.sh`、電路的驗證規格和共用設計檔。單元測試讀 `spec/vectors/` 的標準答案。

四個 PR 的工作流程、`deploy-test.yml`、`deploy-studio-test.yml`、`upload-ios.yml`、`upload-ios-test.yml`、`cache.yml` 的 `concurrency` 群組名稱都不同：群組在所有工作流程之間共用，「concurrency group names must be unique across workflows to avoid canceling in-progress jobs or runs from other workflows」（[workflow syntax 的 `concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idconcurrency)）。

## 合併佇列（#180）

說明 `main` 的合併佇列如何運作。見 [`docs/merge-queue.md`](merge-queue.md)。

## 快取（#203、#838、#1380）

說明哪些工作還原快取、快取存什麼，以及快取的鍵是什麼。見 [`docs/caches.md`](caches.md)。

## Gradle 拿不到外掛或程式庫時重跑（#573、#825）

說明跑 Gradle 的工作在下載失敗時如何重跑。見 [`docs/gradle-retry.md`](gradle-retry.md)。

## 其他下載失敗時重試（#825）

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
