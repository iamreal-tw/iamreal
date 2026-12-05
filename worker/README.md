# worker/：後端

**這個目錄讓人檢查的事：規則有照做。** 這裡是 Cloudflare 上的後端（ADR-0023），一個 Worker 專案。紀錄規則、場合字串這些算法在 [`protocol/`](../protocol)，這裡只引用它，不引用這個程式庫的其他目錄。

這份說明只保留總覽、單獨執行的方式和索引；其餘各節的內容在 [`docs/`](docs) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡附上連到那份檔案的連結；`test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

## 現在有什麼

還沒做完：清冊鏡像、過卡的四個介面（發題目、卡片現況、送出一筆、設定）、每一種訪客頁面、過卡的頁面有了，寫滿的紀錄檔會搬到 R2，證明紀錄每天換日公布一次；限流有了照 IP 的那一層、全站的總量上限和 Durable Object 撐不住時的 `busy`。Go 的舊後端 `server/` 逐案比對完，2026-11-22 刪掉了（[#74](https://github.com/iamreal-tw/iamreal/issues/74)）；它的每個測試檔的案例在這裡的哪一組測試，列在那張票的 PR 說明。

| 有 | 還沒有 |
|---|---|
| 清冊鏡像（[排程做什麼](docs/schedule.md#排程做什麼)）：每小時抓內政部的兩份廢止清冊，原始位元組存進 R2 的 `crl/<SHA-256>.crl`，驗章、建樹，寫清冊存檔的索引 `crl/index.jsonl`，寫清冊差異檔 `crl/patches/`。`crl/testdata/` 的每一案和 Go 的 `crl/` 比對過 | |
| 證明紀錄的 Durable Object：題目表、紀錄、卡片狀態表、證明紀錄的一列（[題目、卡片現況、設定](docs/challenge-card-state-settings.md#題目卡片現況設定)、[送出一筆](docs/submit-record.md#送出一筆)），和每把發證金鑰最新兩份可用清冊的樹根、編號、日期，以及每份第一次交來的時間 | |
| 限流（[限流](docs/rate-limits.md#限流)）：照 IP 的上限，題目、卡片現況、送出、選卡面、公開的讀取、使用統計、回饋、預覽卡面、島民證明的現況、頁面十類分開算，IPv4 照單一位址、IPv6 照 /64，超過回 `429` 和 `Retry-After`，訪客頁面回一頁說明；全站的總量上限，只數開始過卡的那一次 `config?start`；Durable Object 撐不住時介面回 `503` `busy`、頁面回人太多的那一頁。第二層的 WAF 限流規則（整個 zone，照 IP 每 10 秒 100 次）開著，緊急時的挑戰頁做好、關著，2026-11-27 在測試網站設好、實際打過一次（[維護者的說明](docs/rate-limits.md#維護者的說明)，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 正式上線時挑戰頁的規則要加 `iamreal.tw`；資料網域多一個目錄時，WAF 的規則要加進排除；兩層的上限照量測再調（[#52](https://github.com/iamreal-tw/iamreal/issues/52)） |
| 收使用統計（[使用統計](docs/counts.md#使用統計)，ADR-0032、ADR-0039）：`POST /api/v1/counts` 照 `spec/counts.md` 的表收，不合的整筆丟掉；收下的交給專門收使用統計的 Durable Object，每分鐘寫成不公開的儲存桶裡 `count-events/` 底下的一個檔，裡面沒有 IP，留 31 天；每分鐘的明細有上限；每小時公布最舊一檔的日期。送使用統計的客戶端有網頁版的過卡和訪客頁面（[頁面和檔案](docs/pages-and-files.md#頁面和檔案)「訪客頁面送使用統計」）。加總（[使用統計的加總](docs/count-totals.md#使用統計的加總)）：每天的、每月的、每張島民證明每月一筆、每月送出好幾張卡片的裝置，永久存在 `count-totals/`，裡面沒有 IP 和編號；每小時公布最早一天的加總的日期，外部檢查每小時讀它（[#435](https://github.com/iamreal-tw/iamreal/issues/435)，2026-11-27 打開）。維護者在自己的電腦上產生看數字的那一頁（[維護者看數字的那一頁](docs/count-totals.md#維護者看數字的那一頁)） | 兩個 app 送使用統計（[#433](https://github.com/iamreal-tw/iamreal/issues/433)、[#434](https://github.com/iamreal-tw/iamreal/issues/434)）；島民證明的「下載 app」和商店的來源參數（[#457](https://github.com/iamreal-tw/iamreal/issues/457)）；這個物件一秒收得了多少還沒量；手機型號的加總（表上還沒有這個欄位） |
| 連線紀錄（[連線紀錄](docs/connection-log.md#連線紀錄)）：被算了一次的送出一筆各記一個 R2 物件（請求編號、時間、結果、IP、國家代碼、網路業者的編號、過卡裝置編號；成功的加第幾筆，沒成功的加錯誤代碼和內文）；留 31 天，靠儲存桶的生命週期規則；每小時公布最舊一筆的日期，讓外面看得出規則有沒有在刪；外部檢查每小時讀它（[#53](https://github.com/iamreal-tw/iamreal/issues/53)，2026-11-27 打開）。其他的請求不記。維護者查詢的指令和收到查詢、刪除請求時的做法（[查連線紀錄](docs/connection-log.md#查連線紀錄)） | 帶過卡裝置編號的客戶端現在只有網頁版，兩個 app 還沒有 |
| 收回饋（[回饋](docs/feedback.md#回饋)，ADR-0041）：`POST /api/v1/feedback` 收內文（4,000 字內）、選填的 email、裝置欄位和最多三張截圖（PNG 或 JPEG，每張 1 MiB 內，[#613](https://github.com/iamreal-tw/iamreal/issues/613)），存進不公開的儲存桶 `feedback/` 底下，一份一個物件、一張截圖一個物件，沒有 IP、不進連線紀錄；照 IP 的上限另算一類，全站每天存下的份數有上限；每小時公布最舊一份的日期。網頁的表單頁 `/feedback`，每一頁的頁尾連到它（[#610](https://github.com/iamreal-tw/iamreal/issues/610)）；截圖在瀏覽器裡重新存檔再送，EXIF 跟著拿掉，長邊縮到 2,000 像素。網頁版過卡停在錯誤時（暫停受理、人太多除外），「回報問題」連到表單頁；有請求編號時連到 `/feedback#<請求編號>`，表單頁把它填成內文的第一行，由送的人決定留不留（[#617](https://github.com/iamreal-tw/iamreal/issues/617)）。管理後台（[管理後台](docs/admin.md#管理後台)）：在 `test-admin.iamreal.tw` 上，Worker 自己再驗一次 Access 的 JWT；維護者在這裡看回饋的清單和每一份的內容，標記處理狀態、記錄 issue 編號和是否已回覆，也可以提早刪除回饋（[#612](https://github.com/iamreal-tw/iamreal/issues/612)），看得到截圖（#613）；維護者電腦上的 AI 用 service token 讀回饋的文字、改處理狀態，不能看截圖，也不能提早刪除回饋（[#614](https://github.com/iamreal-tw/iamreal/issues/614)）；維護者也在這裡停止和恢復收過卡，每改一次，資料網域的公開檔多一行（[停止和恢復收過卡](docs/pause-and-resume.md#停止和恢復收過卡)，[#615](https://github.com/iamreal-tw/iamreal/issues/615)）。有新的回饋時，排程每小時最多寄一封通知信給維護者，信裡只寫是哪個網站、有幾份新的回饋，以及管理後台的連結（[回饋](docs/feedback.md#回饋)「通知信」，[#616](https://github.com/iamreal-tw/iamreal/issues/616)） | 兩個 app 的表單（ADR-0041，[#608](https://github.com/iamreal-tw/iamreal/issues/608) 的其他子票）；部署後確認 Gmail 收到第一封通知信（[回饋](docs/feedback.md#回饋)「通知信」）；儲存桶 `feedback/` 的 90 天生命週期規則由維護者設 |
| API 的十三個介面：`POST /api/v1/challenges`、`POST /api/v1/card-state`、`POST /api/v1/records`、`GET /api/v1/config`、`GET /api/v1/fingerprint`、`GET /api/v1/rebuild`、`POST /api/v1/counts`、`POST /api/v1/feedback`（[回饋](docs/feedback.md#回饋)）、`GET /api/v1/faces`、`POST /api/v1/face-preview`、`POST /api/v1/card-page`、`POST /api/v1/card-image`（[給客戶端的清單、預覽和現況](docs/face-list.md#給客戶端的清單預覽和現況)）、`POST /api/v1/card-face`（[選卡面](docs/face-list.md#選卡面)）；存著的規則版本和程式不同時、維護者停止收過卡時（[停止和恢復收過卡](docs/pause-and-resume.md#停止和恢復收過卡)），`challenges` 和 `records` 回 `paused` | 限流見上面那一列 |
| 寫滿 1,000 筆的紀錄檔和它的雜湊清單搬到 R2，讀回來核對過才刪掉 Durable Object 裡的那 1,000 筆（[寫滿的紀錄檔搬到 R2](docs/submit-record.md#寫滿的紀錄檔搬到-r2)） | |
| 每天台灣時間換日公布證明紀錄：還沒寫滿的最後一檔和它的雜湊清單、當天的卡片狀態檔、指紋檔多一行；那一行寫好之後另外寫當天的宣告總覽（`summary/<日期>.jsonl` 和固定網址的 `summary/latest.jsonl`，有日期的留 7 天，寫不成不擋那一行，`spec/declaration-summary.md`）（[每天換日公布證明紀錄](docs/submit-record.md#每天換日公布證明紀錄)）。Go 的 `iamreal-verify` 用預設的讀法獨立驗證寫出來的整個資料網域，通過。測試網站第一次公布是 2026-11-21（空的證明紀錄），獨立驗證通過（[部署後要維護者做的](docs/submit-record.md#每天換日公布證明紀錄)）；清空之後，2026-11-22 公布了維護者用真卡片過卡的那一筆，獨立驗證通過（[#71](https://github.com/iamreal-tw/iamreal/issues/71)） | |
| 驗證證明和 Poseidon2 的雜湊（[驗證證明](docs/proof-verification.md#驗證證明)），在本機的 workerd 裡逐案和原生的 `bb verify` 比對過；送出一筆時用它驗證 | |
| 每一種訪客頁面：首頁 `/`、島民證明 `/p/<短編號>`、查詢頁、「所有島民證明」頁、常見問題、如何驗證證明紀錄、用電腦和讀卡機要準備什麼、掛上去、複製按鈕的程式、使用統計的程式，過卡的頁面 `/proof`，和頁面用的衍生表（[頁面和檔案](docs/pages-and-files.md#頁面和檔案)） | |
| app 網域 `test-app.iamreal.tw`（[app 網域](docs/app-domain.md#app-網域)，ADR-0040）：照主機分流，送 `assetlinks.json`、`apple-app-site-association` 和沒裝 app 時的那一頁，兩個檔從環境設定產生；部署前的檢查核對它認的 app（[#530](https://github.com/iamreal-tw/iamreal/issues/530)） | 測試 app 的 Android 簽章金鑰（測試 app 還沒建在 Play Console，[#479](https://github.com/iamreal-tw/iamreal/issues/479)）；iPhone 的 TestFlight 連結（[#535](https://github.com/iamreal-tw/iamreal/issues/535)）；正式網站的 app 網域 `app.iamreal.tw`，上線時做 |
| 卡面的清單（[卡面的清單](docs/face-list.md#卡面的清單)，#687、[#723](https://github.com/iamreal-tw/iamreal/issues/723)）：清單存在自己的 Durable Object，維護者在管理後台上架圖檔的卡面（檢查格式、尺寸和字的對比）、下架、重新上架，在「分類和排列」改分類、「你的島民證明」那一排和預設的卡面；圖檔存在資料網域的 `faces/<SHA-256>.png`，每一次上架和下架在 `faces/index.jsonl` 加一行；島民證明頁和每一張島民證明的預覽圖畫得出圖檔的卡面；給客戶端的清單、預覽卡面和島民證明的現況三個介面（[給客戶端的清單、預覽和現況](docs/face-list.md#給客戶端的清單預覽和現況)，[#726](https://github.com/iamreal-tw/iamreal/issues/726)）。持卡人選卡面（[選卡面](docs/face-list.md#選卡面)，[#725](https://github.com/iamreal-tw/iamreal/issues/725)）：島民證明頁畫得出這張卡時（有 Threads 帳號），送出成功的回應帶一張許可，客戶端用它呼叫 `POST /api/v1/card-face` 選卡面；有簽許可的密鑰時許可是後端簽的、三個月內有效，沒有時 30 分鐘（[#901](https://github.com/iamreal-tw/iamreal/issues/901)） | 頁面上的圖是 PNG，偏大（[圖檔的卡面量到的](docs/face-list.md#圖檔的卡面量到的)）；第一批十張還沒有上架 |
| 測試專用的建置和測試的工具；本機用真卡片過卡的指令（[在本機用真卡片過卡](docs/local-real-card.md#在本機用真卡片過卡)） | |
| 設計師後台不在這裡：它是另一個 Worker（[`studio/`](../studio)，[#767](https://github.com/iamreal-tw/iamreal/issues/767)），有自己的設定檔、儲存、寄信綁定和部署。這個 Worker 的設定檔沒有它的任何綁定；它請這裡做的只有上架一張卡面（[設計師後台要求的上架](docs/face-list.md#設計師後台要求的上架)）；它的路徑在這個 Worker 的三個網域上都不存在（`studio/test/config.test.ts`、`studio/test/apart.test.ts`） | 設計師後台問「這張卡面有哪些島民證明在用」的介面（[#772](https://github.com/iamreal-tw/iamreal/issues/772)） |
| 部署測試環境的指令。2026-11-19 用它第一次部署到 `test.iamreal.tw`（[第一次部署量到的](docs/first-deploy-measurements.md#第一次部署量到的)） | 推版本標籤時部署正式環境的工作流程 |
| 合併到 `main` 時部署測試環境的工作流程（[從 GitHub Actions 部署](docs/deploy-test.md#從-github-actions-部署)） | |
| 清空測試的證明紀錄的步驟（[清空測試的證明紀錄](docs/clear-test-proof-log.md#清空測試的證明紀錄)），在本機照著做過；部署之後不插卡的檢查（[部署之後不插卡的檢查](docs/site-check.md#部署之後不插卡的檢查)）；維護者手動設的東西的清單（[維護者在 Cloudflare 和 GitHub 上設的](docs/maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）。2026-11-21 在測試網站上清空過一次（[#37](https://github.com/iamreal-tw/iamreal/issues/37)） | |

## 單獨執行

需要 Node 22 和 pnpm。不需要 Cloudflare 的帳號。有些測試另外要 Go：和原生 `bb` 逐案比對（`test/compare.test.ts`，另要 `IAMREAL_BB`，見「和原生的 `bb verify` 逐案比對」），`test/workflows.test.ts` 裡檢查 `web/` 瀏覽器測試的 `paths` 清單的那一項（`.github/docs/README.md`），紀錄規則跟 Go 的 `prooflog/` 逐筆比對（`test/sequence.test.ts`，見「紀錄規則和 Go 的 `prooflog/` 逐筆比對」），和 Go 的 `iamreal-verify` 讀 Worker 寫出來的紀錄目錄（`test/proof-log-files.test.ts`，見「寫滿的紀錄檔搬到 R2」）。第一項沒設 `IAMREAL_BB` 時跳過；後三項沒有 `go` 時跳過，但設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗（GitHub Actions 會設 `CI`），這樣 CI 上不會悄悄跳過。在程式庫的根目錄 `pnpm install`，然後在這個目錄：

```sh
pnpm dev         # 在本機的 workerd 啟動 Worker
pnpm test        # 測試
pnpm typecheck   # 型別檢查
```

`pnpm dev` 啟動的是測試專用的建置，旁邊有一個假的內政部（本機的伺服器），所以不會對內政部送請求。它印出 Worker 的網址；按 Enter 跑一次排程，印出排程寫的紀錄和 R2 的模擬裡的檔案。R2 的模擬每次啟動都是空的。

## 在本機用真卡片過卡

說明 `pnpm local` 如何在本機啟動 Worker，用讀卡機和真的卡片過卡。見 [`docs/local-real-card.md`](docs/local-real-card.md)。

## 卡面工作台

說明挑選卡面用的本機工具 `pnpm face-bench`。見 [`docs/face-bench.md`](docs/face-bench.md)。

## 題目、卡片現況、設定

說明後端如何實作題目、卡片現況和設定的介面，以及 Durable Object 儲存的資料。見 [`docs/challenge-card-state-settings.md`](docs/challenge-card-state-settings.md)。

## 送出一筆

說明 `POST /api/v1/records` 的檢查順序、寫入的方式，以及每天換日公布證明紀錄的做法。見 [`docs/submit-record.md`](docs/submit-record.md)。

## 頁面和檔案

說明 `/api/` 以外的網址：Worker 產生的頁面、Static Assets 送出的檔案，以及頁面送出的標頭。見 [`docs/pages-and-files.md`](docs/pages-and-files.md)。

## app 網域

說明 app 網域的請求如何分流、`APP_DOMAIN` 的設定、部署前的檢查，以及部署後的確認。見 [`docs/app-domain.md`](docs/app-domain.md)。

## 三樣不是設定值的東西

說明發證金鑰、清冊網址和時間為什麼寫在程式裡，而不是設定值。見 [`docs/not-settings.md`](docs/not-settings.md)。

## 驗證證明

說明後端如何在 Worker 裡用 Barretenberg 的 WASM 驗證證明，以及量測的結果。見 [`docs/proof-verification.md`](docs/proof-verification.md)。

## 設定檔

說明 `wrangler.jsonc` 各項設定的用途。見 [`docs/config-file.md`](docs/config-file.md)。

## 排程做什麼

說明每小時的排程執行哪些工作（包括清冊鏡像），以及量測的結果。見 [`docs/schedule.md`](docs/schedule.md)。

## 測試的工具

說明測試使用的工具，例如在本機的 workerd 啟動整個 Worker 的 `startWorker()`。見 [`docs/test-tools.md`](docs/test-tools.md)。

## 型別檢查

說明型別如何產生，以及型別檢查為什麼分成兩份設定。見 [`docs/typecheck.md`](docs/typecheck.md)。

## 部署測試環境

說明 `pnpm run deploy:test` 的三個階段，以及如何從 GitHub Actions 部署。見 [`docs/deploy-test.md`](docs/deploy-test.md)。

## 第一次部署量到的

記錄 2026-11-19 第一次部署到測試網站時量測和確認的事項。見 [`docs/first-deploy-measurements.md`](docs/first-deploy-measurements.md)。

## 限流

說明 Worker 裡依 IP 計算的上限、全站的總量上限，以及在 Cloudflare 的儀表板上設定的限流規則和緊急時的挑戰頁。見 [`docs/rate-limits.md`](docs/rate-limits.md)。

## 連線紀錄

說明後端替哪些請求寫入連線紀錄，以及我們如何查詢連線紀錄、收到查詢或刪除的請求時如何處理。見 [`docs/connection-log.md`](docs/connection-log.md)。

## 使用統計

說明後端如何接收和保存客戶端回報的使用統計。見 [`docs/counts.md`](docs/counts.md)。

## 使用統計的加總

說明每小時的排程如何算出使用統計的加總，以及我們在自己的電腦上用指令產生、用來查看這些數字的頁面。見 [`docs/count-totals.md`](docs/count-totals.md)。

## 回饋

說明後端如何接收和保存網站送來的回饋。見 [`docs/feedback.md`](docs/feedback.md)。

## 停止和恢復收過卡

說明停止收過卡的兩個開關，以及停止和恢復的步驟。見 [`docs/pause-and-resume.md`](docs/pause-and-resume.md)。

## 卡面的清單

說明卡面的清單儲存在哪裡、如何上架和下架，以及選卡面的做法。見 [`docs/face-list.md`](docs/face-list.md)。

## 一天的上限

說明一張卡片一天最多可以寫入幾筆，以及測試網站的上限如何設定。見 [`docs/daily-limit.md`](docs/daily-limit.md)。

## 從證明紀錄重建

說明如何從證明紀錄重新計算 Durable Object 裡的資料。見 [`docs/rebuild.md`](docs/rebuild.md)。

## 清空測試的證明紀錄

說明清空測試的證明紀錄的時機和步驟。見 [`docs/clear-test-proof-log.md`](docs/clear-test-proof-log.md)。

## 部署之後不插卡的檢查

說明 `test/site-check.ts` 不需要卡片，就能對部署好的網站檢查哪些項目。見 [`docs/site-check.md`](docs/site-check.md)。

## 上線前的量測

記錄上線前要量測的數字、已量到的結果和量測的方式。見 [`docs/pre-launch-measurements.md`](docs/pre-launch-measurements.md)。

## 管理後台

說明管理後台的頁面、登入和每個請求的檢查，以及 AI 用 service token 進入的方式。見 [`docs/admin.md`](docs/admin.md)。

## 維護者在 Cloudflare 和 GitHub 上設的

列出我們在 Cloudflare 和 GitHub 的儀表板上手動設定的項目。見 [`docs/maintainer-setup.md`](docs/maintainer-setup.md)。

## 套件

列出這個目錄使用的套件和版本。見 [`docs/packages.md`](docs/packages.md)。

## 檔案

列出這個目錄的檔案和各自的內容。見 [`docs/files.md`](docs/files.md)。
