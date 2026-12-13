## 部署測試環境

```sh
pnpm run deploy:test
```

部署分三段，本機和 GitHub Actions 走同一段程式（[`scripts/deploy.ts`](../scripts/deploy.ts)）：

1. **過卡的頁面**（`buildSite`）：建置固定版本的 Spartan2 和見證計算器，再把 `web/` 測試網站的建置做到 `site/proof/`，檢查它（[Static Assets](pages-and-files.md#static-assets)）。這一步不用部署憑證。
2. **打包**（`buildDeploy`）打包並檢查 Worker。建置映像時會編譯驗證與建樹的指令，並核對兩把驗證金鑰的 SHA-256。 [映像建置與金鑰重建](proof-verification.md#重跑)
3. **上傳**先發布兩把網頁版的證明金鑰。從公開網域以無憑證的請求驗過兩把金鑰，才推送已建置的 Container 映像並部署 Worker。從 Docker 取得該儲存庫的 manifest 摘要。暫存的 Wrangler 設定以 `@sha256:…` 指定映像，`--no-bundle` 上傳已打包的 Worker。Worker 上傳成功後，再複查一次兩把金鑰。

打包和上傳這兩段的 wrangler 指令共用的參數：

- 打包用 `--config wrangler.jsonc`，上傳用 `--config` 指定已填入映像摘要的暫存設定。Wrangler 直接讀指定的設定檔。
- `--experimental-provision=false`：wrangler 不問 Cloudflare 儲存桶在不在；為什麼要帶，見[下一節](first-deploy-measurements.md#第一次部署量到的)。
- `--env-file=/dev/null`：wrangler 4.171.0 啟動時會把工作目錄的 `.env`、`.env.local`、`.env.test`、`.env.test.local` 讀進自己的環境變數，除非 `--env-file` 指定別的檔（`wrangler-dist/cli.js`：`args["env-file"] ?? getDefaultEnvFiles(args.env)`，再交給 `loadDotEnv`）。這樣的檔可以設 `CLOUDFLARE_API_BASE_URL`，把權杖送到別的主機（用假權杖和本機監聽的伺服器試過，請求帶著 `Authorization: Bearer <權杖>` 送到了那裡）。指到 `/dev/null` 就一個也不讀（`test/deploy.test.ts`）。

本機用 [`scripts/deploy-test.ts`](../scripts/deploy-test.ts)。建置頁面與 Worker 後，指令在新的暫存目錄從原始碼重建證明與驗證金鑰、封裝兩把證明金鑰、建好 Container 映像。接著讀程式庫根目錄的 `.env.local`，先用 R2 憑證上傳金鑰，無憑證驗過公開下載才用 `CLOUDFLARE_API_TOKEN_TEST` 部署 Worker，成功後再驗一次。操作的兩組憑證和安裝步驟見[維護者的設定](#證明金鑰的儲存桶憑證)。

本機建置與 `.env.local` 使用同一個作業系統使用者。建置程序和檢查程序的子程序環境會過濾 shell 原有的 `CLOUDFLARE_*`、`CF_*`、`WRANGLER_*`、`R2_PROVING_KEYS_*`。部署腳本等建置好才讀 `.env.local`，但同一使用者的程式可自行讀取該檔。建置憑證隔離只在 GitHub Actions 的 `build` 工作成立。上傳腳本會讀 Wrangler 設定，核對金鑰桶與 `DATA` 分開。`--dry-run` 建置頁面，打包並檢查 Worker，在本機驗證上傳指令。這個模式不用憑證、也不用建 Container 或封裝證明金鑰。

### 從 GitHub Actions 部署

目前合併到 `main` 時，[`.github/workflows/deploy-test.yml`](../../.github/workflows/deploy-test.yml) 部署測試網站。切換到[兩站共用的部署入口](#兩站的部署紀錄)前，這個流程有兩個工作。

1. `build`：沒有權杖。跑 [`scripts/build-deploy.ts`](../scripts/build-deploy.ts)，就是上面的第 1 段和第 2 段：核對見證計算器的 SHA-256，建置並檢查過卡的頁面、打包並檢查 Worker，另外從原始碼重建兩組金鑰和 Container 映像。交給上傳工作的成品有 `worker-build`、`proof-page`、`proof-container` 和 `proving-keys`。這四份成品都來自同一次執行。
2. `deploy`：在 `build` 之後，使用 GitHub 的 `test` environment。依序：裝 Node、用 npm 從 `https://registry.npmjs.org/` 裝 pnpm（這時還沒 checkout，程式庫裡的 `.npmrc` 不在）、checkout、用 pnpm 照 lockfile 裝 `worker/` 的套件（`--ignore-scripts`：不跑任何安裝腳本；`--ignore-pnpmfile`：不跑 `.pnpmfile.cjs`，`--ignore-scripts` 擋不住它，pnpm 10.16.1 試過；`--registry`：不照 `.npmrc` 換來源）、拿回四份成品（頁面放到 `worker/site/proof/`），載入映像，發布證明金鑰，公開下載驗過兩把金鑰後按摘要上傳 Worker，最後再檢查兩把金鑰。

Worker 上傳步驟使用 `test` environment 的 `CLOUDFLARE_API_TOKEN_TEST` 和共用的 `CLOUDFLARE_ACCOUNT_ID`，交給 Wrangler 時的名稱是 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。只限測試金鑰桶的 R2 憑證來自 `test` environment，只交給發布證明金鑰的步驟。部署後的檢查只讀公開網址。

**執行紀錄裡不印儀表板上的值。** Worker 的設定上一次是在儀表板改的，而且這次上傳會蓋掉或拿掉儀表板上的東西時，`wrangler deploy` 上傳前會印出儀表板上的設定和 `wrangler.jsonc` 差在哪裡；這次上傳會拿掉的變數，名稱和值都印。執行紀錄是公開的，誤設成一般變數的密鑰就這樣被印出來過（[#903](https://github.com/iamreal-tw/iamreal/issues/903)，[簽許可的密鑰](face-list.md#簽許可的密鑰)「類型選錯會怎樣」）。wrangler 4.171.0 沒有只關掉這一段的選項（`WRANGLER_LOG=error` 會連其他警告一起關掉），所以上傳的那一行把 wrangler 的輸出（標準輸出和錯誤輸出）接到一段 `awk`（[`scripts/deploy.ts`](../scripts/deploy.ts) 的 `hidingRemoteValues`）：

- `awk` 是執行環境內建的，不是程式庫的腳本；設計師後台的部署（`deploy-studio-test.yml`）用同一段
- 遮不到的地方：在自己的電腦上跑 `pnpm run deploy:test` 時，wrangler 照原樣印在終端機；這個修正之前的執行紀錄也不會回頭遮掉

**上傳的那一步還信任的東西**（改到它們的 PR 要逐行看，`CONTRIBUTING.md`「部署會執行到的東西」）：

- 釘在 commit 上的五個 action（清單在 [`test/workflows.ts`](../test/workflows.ts) 的 `ACTIONS`）
- npm 上的 pnpm 10.16.1：沒有核對雜湊
- `pnpm-lock.yaml` 裡的套件，包括 wrangler：pnpm 核對 lockfile 記的雜湊，所以換來源換不了內容，但 lockfile 本身就是提交的一部分
- 金鑰發布步驟會執行 `worker/scripts/proving-keys.ts` 及它匯入的模組，包括 `proving-key-buckets.ts`、`iamreal-protocol/circuits.ts`、`worker/src/site-hosts.ts`、Wrangler 的設定解析器和 Node 內建模組。它讀取同次建置的 `gzip.sha256` 和 gzip 檔，並呼叫執行環境的 curl、Python 3 和 `check-proving-key-gzip.py`（只用標準函式庫）。審查時一併看這些程式、設定及其依賴。R2 憑證由 stdin 交給 curl。
- `pnpm-workspace.yaml`：安裝時一定會讀，設定能改裝進來的套件（例如 `patchedDependencies` 加一個 `patches/` 的修補，在 `--ignore-scripts --ignore-pnpmfile` 之下照樣套到 wrangler 上，試過）。
- `worker/site/`：Static Assets 的檔案。`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 不在 `build` 工作交出來的東西裡，是 `deploy` 工作從自己的 checkout 上傳的；`_headers` 和 `_redirects` 決定這些檔案帶什麼標頭、哪些網址轉到哪裡。`build` 工作的檢查核對過同一個 commit 的這十二個檔（`checkSiteFiles`）。`proof/` 底下的過卡頁面是 `build` 工作建置、檢查過再交過來的（`checkProofPages`）
- `build` 工作從鎖檔安裝網頁的建置套件，編譯固定版本的 Spartan2、Circom，核對見證計算器的 SHA-256，再用 Vite 建置過卡頁面。`build` 工作無部署權杖，證明金鑰由獨立的網域提供。
- `wrangler.jsonc`：上傳時 wrangler 讀它。它不能有 `build.command`：wrangler 在上傳之前會執行它，加了 `--no-bundle` 也一樣（Cloudflare 的文件寫它「will be run as part of `wrangler dev` and `npx wrangler deploy`」，[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)；wrangler 4.171.0 的 `getEntry`（`src/deployment-bundle/entry.ts`）不看 `--no-bundle` 就呼叫 `runCustomBuild`；用 `--no-bundle --dry-run` 試過，指令跑了）。

[`test/workflows.ts`](../test/workflows.ts) 是工作流程的白名單，逐字只守部署、上傳和它們在 main 上重跑的那幾個檔；只跑檢查的檔守哪幾條，見 [`.github/docs/local-checks.md`](../../.github/docs/local-checks.md)。它防手誤和明顯的改動，不能代替逐行看；它看不到什麼，寫在那個檔的開頭。

### 兩站的部署紀錄

**切換前能查到什麼。** 目前兩站各自部署。在程式庫目錄執行 `gh run view <執行編號> --json headSha,databaseId,attempt,jobs`，可以查到這次推送的提交、執行編號、嘗試編號和各步驟的結果。

| 測試環境（`test`） | 核對上傳時要看什麼 |
|---|---|
| 測試網站 `iamreal-test` | 看 `Upload to iamreal-test` 裡 Wrangler 的上傳結果。推送 Container 映像、上傳前後驗過兩把公開的證明金鑰，都不能單獨證明哪一版 Worker 已生效。 |
| [設計師後台測試站](../../studio/README.md#部署) `iamreal-studio-test` | 看 `Upload to iamreal-studio-test` 裡 Wrangler 的上傳結果。缺少權杖時，這一步會留下提示並成功結束，應記為「未上傳」。 |

兩個 checkout 都要核對完整的 `DEPLOY_SHA` 與 `HEAD`。現行 push 只用該次推送的提交。上面列出的成品名稱都加上 `-<完整 SHA>-<run ID>-<attempt>`。只重跑部署工作時，先前嘗試的成品不能沿用。若需重做，先確認先前上傳的結果，再由維護者決定是否整輪重跑。

**切換前怎麼查。** 到 [測試網站](https://github.com/iamreal-tw/iamreal/actions/workflows/deploy-test.yml) 或[設計師後台](https://github.com/iamreal-tw/iamreal/actions/workflows/deploy-studio-test.yml) 的執行頁面，下載 `receipt-<站名>-<完整 SHA>-<run ID>-<attempt>`，讀取 `receipt.json`。兩站各自留下站名、環境、提交、流程路徑、執行連結、編號、嘗試編號、上傳結果、版本 ID 和 UTC 核對時間。原始 Wrangler 輸出只留在該次工作的暫存目錄。

- `uploaded` 要求上傳步驟成功，且鎖定版本的 Wrangler 只回傳一筆符合站名與環境的部署結果，含版本 ID。Studio 未設定權杖為 `not_configured`，步驟跳過為 `skipped`，中斷、失敗、缺少可辨識的回應均為 `unknown`。若整份收據缺失也無法採認。
- `checked_at` 是核對上傳結果的時間。切換前沒有經確認可用的獨立平台查詢，故 `effective_version_id` 留空、`state` 為 `unknown`。兩筆上傳成功也不能放行。

**無憑證演練（#1605）。** 在 `worker/` 執行 `node --experimental-strip-types --test --test-concurrency=1 test/test-deploy-evidence.test.ts test/deploy.test.ts test/workflows.test.ts`。測試用替身回答完整查證、GitHub 執行、成品和兩站流量，不接觸部署權杖。

[查證腳本](../../.github/workflows/test-deploy-evidence.sh) 的 `pin T S` 從受審查的同目錄呼叫 #1599 的 `exact`，只有同一主線上限 T 與指定 S 的完整成功才輸出 S。正式入口未登記（`unknown / unregistered_workflow`）、無法證明保存期或索引進度（`unknown / insufficient_evidence`）、缺少查證腳本時都停止。不要改用 Android 單項結果或自行補驗。切換前，核對[主站](../../.github/workflows/deploy-test.yml)和[後台](../../.github/workflows/deploy-studio-test.yml)的觸發條件都只有推送到 `main`，且只在上傳後呼叫 `record`。回查時以 S 當時的清單為準，由 `exact` 核對該版的工作和步驟。

`rehearse T S <主站 run ID> <attempt> <後台 run ID> <attempt>` 重新查證 S，按本庫兩個 push 流程的 ID、路徑、分支與 S，讀回各自的[執行與嘗試](https://docs.github.com/en/rest/actions/workflow-runs)、[工作與步驟](https://docs.github.com/en/rest/actions/workflow-jobs)及同次收據。T、S 均為完整 SHA。標準輸入只供替身模擬同一時刻的兩站觀測，以站名為鍵，值含 UTC 時間 `checked_at` 與[部署紀錄](https://developers.cloudflare.com/api/workers/deployments/methods/list/)中的 `versions`。只接受兩站完成後各自 100% 流量指向該站上傳版本的結果。這條路徑固定標為 `rehearsal: true` 和 `release_eligible: false`。即使演練配對成功，也不能作為發布證據。

**待維護者確認的查法。** 分別確認兩站用現有權限能否讀取 [Cloudflare 的部署紀錄](https://developers.cloudflare.com/workers/versions-and-deployments/)，將當時或目前承接流量的版本 ID，與該站這次上傳回傳的版本 ID 比對，再從建置紀錄查回完整提交編號。兩站各有自己的版本 ID，核對兩站時要比對完整提交編號。查不到、無法對應或流量分給不同提交時，生效版本記為「未知」，停止放行，不自行增加權限。

**切換後怎麼核對。** 依 [ADR-0029](../../docs/adr/0029-production-deploys-only-from-github-actions.md#兩站何時算部署過同一版)，兩站共用一個部署入口。

1. 收到完整驗證的[完成通知](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)後，重新查證已驗提交 S。通知的預設 SHA 可能已是 T。兩站都取出 S，核對 `HEAD`，各自從 S 打包。測試網站的 Container 標籤、證明金鑰的重建與下載核對、兩站上傳的成品都要對應 S。建置不拿部署憑證，兩站分開上傳，只用各自這輪的建置成品，維持 `cache-mode: none`。
2. 每站各記一筆部署結果，列出站名、環境、S 的完整 SHA、部署工作流程與執行連結（run ID）、嘗試編號（attempt）、實際上傳結果、生效版本 ID、可回查的依據和核對時間（含時區）。兩站都上傳成功後，再核對兩站是否同時使用 S。只記錄可公開的欄位，不附憑證、帳號資料或原始日誌。
3. 只完成建置、跳過或中斷上傳、只成功一站、版本不同或不明，都不算兩站部署成功，先停止放行。有人手動覆蓋或回退後，也要暫停放行。記下受影響的站、提交和原因，保留原來的歷史紀錄。由維護者決定補部署哪一站或恢復上一組已知可用的版本，再核對兩站。已核實仍在使用 S 的站不重複上傳 S。兩站都不自動重試或回退。

**如何補驗指定的提交。** [正式網站部署前](#接上正式網站的部署)，若 S 的驗證證據不全，由維護者安排補驗。先查明開始驗證 S 時，哪個提交是當時的已驗版本 V。依當時的驗證清單和從 V 到 S 的變更，核對 S 的驗證結果。若無法核對當時的 V，S 必須有一整套獨立的驗證證據，包括在不使用快取的情況下從 S 重建兩代電路與金鑰。若仍無法確認 S 的來源或驗證結果，就停止部署。

### 證明金鑰的儲存桶憑證

R2 憑證的範圍最小到一個桶。金鑰桶與 `DATA` 分開，讓部署的 R2 憑證無法覆寫公布的證明紀錄與清冊。金鑰檔若被換掉，瀏覽器核對雜湊後會拒絕使用。桶名設定在 [`worker/scripts/proving-key-buckets.ts`](../scripts/proving-key-buckets.ts)，網域設定在 [`protocol/src/circuits.ts`](../../protocol/src/circuits.ts)。若建立時改名，在第一次部署前更新對應設定。若網域有改，重產 `worker/site/_headers`，同步更新網址文件與建置測試。部署程式無法辨識誤發的跨桶憑證，直接 R2 權限靠維護者建立並核對每把憑證只限單一金鑰桶的 `Object Read & Write`。既有 Worker Editor 權杖仍可部署經 `DATA` binding 間接影響資料桶的程式。

部署以 `gzip -n` 封裝自己從原始碼重建、對過 `circuits/card-proof/artifacts.sha256` 的兩把金鑰。以未壓縮內容的 SHA-256 命名為 `proving-keys/<SHA-256>.key.gz`。建置把兩個壓縮檔的 SHA-256 寫進 `gzip.sha256`，隨 `proving-keys` artifact 交接。上傳前，再核對兩個壓縮檔的 SHA-256，嚴格解壓並核對未壓縮長度與 SHA-256。

已存在的物件只要嚴格解壓後符合固定長度和 SHA-256、標頭正確，就直接沿用。這允許 macOS 與 Linux 使用不同的 gzip 實作。嚴格檢查只接受一個完整的 gzip member，拒絕結尾多餘資料。缺檔才用 `If-None-Match: *` 新增。物件標頭為 `Content-Type: application/gzip`、`Cache-Control: public, max-age=31536000, immutable`，省略 `Content-Encoding`。金鑰桶不設到期規則，讓舊頁面和回退版本繼續下載。

發布程式從 R2 讀回既有或剛新增的物件，把讀到的 gzip 雜湊記在 `r2-gzip.sha256` 並印出兩行。Worker 上傳前後的公開檢查都以這份清單核對 R2 與公開下載的位元組，並再次嚴格解壓。部署工具使用 Python 3 標準函式庫的 zlib，以及支援 SigV4 和 `%header{}` 的 curl（7.84 以上）。

#### 維護者設定測試金鑰桶

1. 在 Cloudflare 選專案帳號，開 **R2 Object Storage → Overview → Create bucket**，建立 `iamreal-test-keys`。
2. 開該桶的 **Settings → Custom Domains → Add**，輸入 `test-keys.iamreal.tw`，確認 DNS 記錄並連接。等自訂網域顯示 **Active**。在 **Object Lifecycle Rules** 確認金鑰檔沒有到期規則。
3. 在同一設定頁的 **CORS Policy → Add CORS policy** 儲存 `[{"AllowedOrigins":["https://test.iamreal.tw"],"AllowedMethods":["GET"]}]`。本機真卡片模式由本機 Worker 轉送，所以這裡只填測試網站的來源。
4. 回 **R2 Object Storage → Overview → Manage R2 API tokens → Create Account API token**，分別為 GitHub 和本機各建一把。**Permissions** 選 **Object Read & Write**，在 **Specify bucket(s)** 選 **Apply to specific buckets only**，只選 `iamreal-test-keys`。建立後保存 **Access Key ID**、**Secret Access Key**。 [Cloudflare R2 憑證文件](https://developers.cloudflare.com/r2/api/tokens/)
5. 在 GitHub 程式庫 **Settings → Environments → test → Environment secrets** 新增 `R2_PROVING_KEYS_ACCESS_KEY_ID_TEST` 和 `R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST`。若 `test` 還未建立，新增該 environment。在 **Deployment branches and tags** 選 **Selected branches and tags**，只新增 **Branch** 類型的 `main` 規則。把 Worker 的 `CLOUDFLARE_API_TOKEN_TEST` 搬到同一個 `test` environment，確認可部署後刪掉同名的舊 repository secret。共用的 `CLOUDFLARE_ACCOUNT_ID` 可以留在程式庫的 Actions secrets。Worker 權杖維持原有權限。
6. 維護者電腦用另一把測試金鑰桶憑證，程式庫根目錄的 `.env.local` 使用以下變數。

   ```text
   CLOUDFLARE_ACCOUNT_ID
   CLOUDFLARE_API_TOKEN_TEST
   R2_PROVING_KEYS_ACCESS_KEY_ID
   R2_PROVING_KEYS_SECRET_ACCESS_KEY
   ```

如果先前替部署準備過可寫 `DATA` 的 R2 憑證，從部署的 secrets 和 `.env.local` 移除，並在 Cloudflare 撤銷該部署專用憑證。先前手動放在 `iamreal-test-data/proving-keys/` 的兩個物件可留可刪，新部署的頁面會讀金鑰網域。

#### 維護者設定正式金鑰桶

1. 在 Cloudflare 選正式網站的帳號，開 **R2 Object Storage → Overview → Create bucket**，建立 `iamreal-keys`。
2. 開該桶的 **Settings → Custom Domains → Add**，輸入 `keys.iamreal.tw`，確認 DNS 記錄並連接。等自訂網域顯示 **Active**。在 **Object Lifecycle Rules** 確認金鑰檔沒有到期規則。
3. 在 **CORS Policy → Add CORS policy** 儲存 `[{"AllowedOrigins":["https://iamreal.tw"],"AllowedMethods":["GET"]}]`。
4. 回 **R2 Object Storage → Overview → Manage R2 API tokens → Create Account API token**。**Permissions** 選 **Object Read & Write**，在 **Specify bucket(s)** 選 **Apply to specific buckets only**，只選 `iamreal-keys`。保存 **Access Key ID**、**Secret Access Key**。
5. 在 GitHub 程式庫 **Settings → Environments → production → Environment secrets** 新增 `R2_PROVING_KEYS_ACCESS_KEY_ID` 和 `R2_PROVING_KEYS_SECRET_ACCESS_KEY`，部署步驟也使用 `CLOUDFLARE_ACCOUNT_ID`。正式憑證只放 GitHub，本機 `.env.local` 只放上面列的測試憑證。

#### 接上正式網站的部署

整合分支目前沒有正式網站的部署工作流程或 Wrangler 環境。正式接線另開票處理。

1. 維護者推送指向 S 的版本標籤。逐項核對 S 的完整驗證仍有效、[兩站的部署紀錄](#兩站的部署紀錄)能證明兩站曾同時使用 S，且沒有待查的故障。任一項過期、缺漏、矛盾或查不到就停下。由維護者安排補驗 S，必要時重新部署並核對兩站。正式上傳工作使用 `production` environment，須由維護者核准。第一次部署正式 Container 前，按 #1352 移除兩把測試部署權杖對共用帳號的暫時 `Containers Edit`。
2. 在無部署憑證的 `build` 工作，以 Vite `production` mode 建置過卡頁面，生成正式的 Static Assets `_headers`（`siteHeaders("production")`）。部署前驗證頁面使用正式資料網域和金鑰網域，CSP 的 `connect-src` 包含 `https://data.iamreal.tw` 和 `https://keys.iamreal.tw`。
3. 同一個建置工作從原始碼重建金鑰，執行 `node --experimental-strip-types worker/scripts/proving-keys.ts pack <重建目錄> <輸出目錄>`，把兩個 gzip 和 `gzip.sha256` 交給同一次執行的上傳工作。
4. 正式工作核准後，僅在發布金鑰步驟讀取該環境的 R2 憑證與帳號編號，執行 `node --experimental-strip-types worker/scripts/proving-keys.ts upload production <封裝目錄>`。
5. 執行無憑證的 `node --experimental-strip-types worker/scripts/proving-keys.ts check production <封裝目錄>`，驗過兩把金鑰才上傳 Worker。上傳成功後用同一指令再複查一次。檢查帶 `https://iamreal.tw` 的 Origin 讀取正式金鑰網域，與上一步在同一目錄記下的 `r2-gzip.sha256` 核對。
