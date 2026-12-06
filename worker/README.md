# worker/：後端

**這個目錄讓人檢查的事：規則有照做。** 這裡是 Cloudflare 上的後端（ADR-0023），一個 Worker 專案。紀錄規則、場合字串這些算法在 [`protocol/`](../protocol)，這裡只引用它，不引用這個程式庫的其他目錄。

這份說明只保留總覽、單獨執行的方式和索引；其餘各節的內容在 [`docs/`](docs) 底下，每一節各有一份檔案，只寫程式裡讀不出來的事：維護者照著做的步驟、量到的數字、為什麼這樣做。後端現在做了什麼，看 `src/` 各檔開頭的說明和 `test/`；介面在 [`docs/api/`](../docs/api)。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡附上連到那份檔案的連結；`test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

## 單獨執行

需要 Node 22 和 pnpm。不需要 Cloudflare 的帳號。有些測試另外要 Go：和原生 `bb` 逐案比對（`test/compare.test.ts`，另要 `IAMREAL_BB`，見[和原生的 `bb verify` 逐案比對](docs/proof-verification.md#和原生的-bb-verify-逐案比對)），`test/workflows.test.ts` 裡檢查 `web/` 瀏覽器測試的 `paths` 清單的那一項（`.github/docs/README.md`），紀錄規則跟 Go 的 `prooflog/` 逐筆比對（`test/sequence.test.ts`，見[紀錄規則和 Go 的 `prooflog/` 逐筆比對](docs/submit-record.md#紀錄規則和-go-的-prooflog-逐筆比對)），和 Go 的 `iamreal-verify` 讀 Worker 寫出來的紀錄目錄（`test/proof-log-files.test.ts`，見[寫滿的紀錄檔搬到 R2](docs/submit-record.md#寫滿的紀錄檔搬到-r2)）。第一項沒設 `IAMREAL_BB` 時跳過；後三項沒有 `go` 時跳過，但設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗（GitHub Actions 會設 `CI`），這樣 CI 上不會悄悄跳過。在程式庫的根目錄 `pnpm install`，然後在這個目錄：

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

記錄證明紀錄和 Durable Object 的名稱為什麼要對得上、兩個版本號、拿掉了哪幾張表，以及定時的工作失敗後多久再試和理由。見 [`docs/challenge-card-state-settings.md`](docs/challenge-card-state-settings.md)。

## 送出一筆

記錄送出一筆和每天換日公布證明紀錄為什麼這樣做、量到的數字、部署後要維護者做的，以及怎麼和 Go 的 `prooflog/` 逐筆比對。見 [`docs/submit-record.md`](docs/submit-record.md)。

## 頁面和檔案

記錄 `/api/` 以外的網址為什麼這樣做：預覽圖、衍生表沒跟上時怎麼辦、Static Assets 的文件怎麼寫和線上看到的，以及怎麼用假卡片走完一次。見 [`docs/pages-and-files.md`](docs/pages-and-files.md)。

## app 網域

記錄 app 網域為什麼照主機分流、`APP_DOMAIN` 怎麼填，以及部署後和上線那天要確認的。見 [`docs/app-domain.md`](docs/app-domain.md)。

## 三樣不是設定值的東西

說明發證金鑰、清冊網址和時間為什麼寫在程式裡，而不是設定值。見 [`docs/not-settings.md`](docs/not-settings.md)。

## 驗證證明

記錄 WASM 檔和驗證金鑰從哪裡來、怎麼和原生的 `bb verify` 逐案比對，以及量測的結果。見 [`docs/proof-verification.md`](docs/proof-verification.md)。

## 設定檔

記錄 `wrangler.jsonc` 裡幾項設定為什麼是現在的值，以及哪幾項由維護者在儀表板改。見 [`docs/config-file.md`](docs/config-file.md)。

## 排程做什麼

記錄清冊鏡像為什麼這樣做、怎麼和 Go 的 `crl/` 逐案比對、量測的結果，以及內政部看得到什麼。見 [`docs/schedule.md`](docs/schedule.md)。

## 測試的工具

記錄用測試的工具時要知道的幾件事：本機的 workerd 和 Cloudflare 上不同的地方。見 [`docs/test-tools.md`](docs/test-tools.md)。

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

記錄收使用統計的物件為什麼用計時器、31 天後怎麼刪，以及還沒在 Cloudflare 上看過的。見 [`docs/counts.md`](docs/counts.md)。

## 使用統計的加總

記錄使用統計的加總為什麼這樣算，以及我們在自己的電腦上用指令產生、用來查看這些數字的頁面。見 [`docs/count-totals.md`](docs/count-totals.md)。

## 回饋

記錄怎麼在自己的電腦上看回饋、通知信，以及部署前後要維護者做的。見 [`docs/feedback.md`](docs/feedback.md)。

## 停止和恢復收過卡

說明停止收過卡的兩個開關，以及停止和恢復的步驟。見 [`docs/pause-and-resume.md`](docs/pause-and-resume.md)。

## 卡面的清單

記錄卡面的清單為什麼這樣存、授權、量測的結果、簽許可的密鑰怎麼設，以及維護者怎麼上架。見 [`docs/face-list.md`](docs/face-list.md)。

## 一天的上限

說明一張卡片一天最多可以寫入幾筆，以及測試網站的上限如何設定。見 [`docs/daily-limit.md`](docs/daily-limit.md)。

## 從證明紀錄重建

說明維護者怎麼開始從證明紀錄重建、怎麼看進度，以及之後要做的。見 [`docs/rebuild.md`](docs/rebuild.md)。

## 清空測試的證明紀錄

說明清空測試的證明紀錄的時機和步驟。見 [`docs/clear-test-proof-log.md`](docs/clear-test-proof-log.md)。

## 部署之後不插卡的檢查

說明怎麼執行 `test/site-check.ts`、它檢查不到什麼，以及第一次執行的結果。見 [`docs/site-check.md`](docs/site-check.md)。

## 上線前的量測

記錄上線前要量測的數字、已量到的結果和量測的方式。見 [`docs/pre-launch-measurements.md`](docs/pre-launch-measurements.md)。

## Threads 回覆排程

啟用設定與本機測試見 [Threads 回覆排程](docs/owner-reply-poller.md)。

## 管理後台

記錄管理後台的登入和每個請求為什麼這樣檢查、AI 用 service token 進入的方式，以及在 Cloudflare 上設了什麼，以及如何檢查審核件數。見 [`docs/admin.md`](docs/admin.md)。

## 維護者在 Cloudflare 和 GitHub 上設的

列出我們在 Cloudflare 和 GitHub 的儀表板上手動設定的項目。見 [`docs/maintainer-setup.md`](docs/maintainer-setup.md)。

## 套件

記錄幾個套件為什麼釘在現在的版本。見 [`docs/packages.md`](docs/packages.md)。

## 副本的 AWS

列出副本（ADR-0033）在 AWS 上建了什麼、怎麼照著重建和核對，以及抄副本的工作流程要照的。見 [`docs/offsite-copy.md`](docs/offsite-copy.md)。
