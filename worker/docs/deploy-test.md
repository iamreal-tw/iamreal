## 部署測試環境

```sh
pnpm run deploy:test
```

部署分三段，本機和 GitHub Actions 走同一段程式（[`scripts/deploy.ts`](../scripts/deploy.ts)）：

1. **過卡的頁面**（`buildSite`）：建置固定版本的 Spartan2 和見證計算器，再把 `web/` 測試網站的建置做到 `site/proof/`，檢查它（[Static Assets](pages-and-files.md#static-assets)）。這一步不用部署憑證。
2. **打包**（`buildDeploy`）打包並檢查 Worker。Worker 包進的驗證與建樹程式用重建的金鑰產生，並核對電路表每一列驗證金鑰的 SHA-256。 [金鑰重建](proof-verification.md#重跑)
3. **上傳**先發布兩把網頁版的證明金鑰。從公開網域以無憑證的請求驗過兩把金鑰，才以 `--no-bundle` 上傳已打包的 Worker。Worker 上傳成功後，再複查一次兩把金鑰。

打包和上傳這兩段的 wrangler 指令共用的參數：

- 打包和上傳都用 `--config wrangler.jsonc`。Wrangler 直接讀指定的設定檔。
- `--experimental-provision=false`：wrangler 不問 Cloudflare 儲存桶在不在；為什麼要帶，見[下一節](first-deploy-measurements.md#第一次部署量到的)。
- `--env-file=/dev/null`：wrangler 4.171.0 啟動時會把工作目錄的 `.env`、`.env.local`、`.env.test`、`.env.test.local` 讀進自己的環境變數，除非 `--env-file` 指定別的檔（`wrangler-dist/cli.js`：`args["env-file"] ?? getDefaultEnvFiles(args.env)`，再交給 `loadDotEnv`）。這樣的檔可以設 `CLOUDFLARE_API_BASE_URL`，把權杖送到別的主機（用假權杖和本機監聽的伺服器試過，請求帶著 `Authorization: Bearer <權杖>` 送到了那裡）。指到 `/dev/null` 就一個也不讀（`test/deploy.test.ts`）。

本機用 [`scripts/deploy-test.ts`](../scripts/deploy-test.ts)。建置頁面與 Worker 後，指令在新的暫存目錄從原始碼重建證明與驗證金鑰、封裝兩把證明金鑰。接著讀程式庫根目錄的 `.env.local`，先用 R2 憑證上傳金鑰，無憑證驗過公開下載才用 `CLOUDFLARE_API_TOKEN_TEST` 部署 Worker，成功後再驗一次。操作的兩組憑證和安裝步驟見[維護者的設定](#證明金鑰的儲存桶憑證)。

本機建置與 `.env.local` 使用同一個作業系統使用者。建置程序和檢查程序的子程序環境會過濾 shell 原有的 `CLOUDFLARE_*`、`CF_*`、`WRANGLER_*`、`R2_PROVING_KEYS_*`。部署腳本等建置好才讀 `.env.local`，但同一使用者的程式可自行讀取該檔。建置憑證隔離只在 GitHub Actions 的 `build` 工作成立。上傳腳本會讀 Wrangler 設定，核對金鑰桶與 `DATA` 分開。`--dry-run` 建置頁面，打包並檢查 Worker，在本機驗證上傳指令。這個模式不用憑證、也不用封裝證明金鑰，但會重建驗證金鑰，因為 Worker 裡的驗證程式要用。

### 從 GitHub Actions 部署

提交一進 `main`，[`deploy-test-build.yml`](../../.github/workflows/deploy-test-build.yml) 就建置兩個測試站，和完整驗證同時進行。它只由推到 `main` 觸發，沒有部署的權杖，也不上傳到 Cloudflare。每次推到 `main` 都建，不取消較舊的，因為下一個通過驗證的可能是其中任何一個。

[兩站配對入口](#兩站的部署紀錄)等完整驗證通過才選出已驗提交 S，再由唯讀的 [`test_build.py`](../../.github/workflows/test_build.py) 找 S 的那次建置。採用的條件和等待的上限見程式和 [`test/test-build.test.ts`](../test/test-build.test.ts)。有任何疑問就不採用，當場從 S 重新建置，執行紀錄會留一則警告和原因代碼。

入口把 S 和採用的那次建置（`build_run`）交給 [`.github/workflows/deploy-test.yml`](../../.github/workflows/deploy-test.yml) 的兩個工作。

1. `build`：有 `build_run` 時所有步驟都略過。沒有時做的事和 `deploy-test-build.yml` 的 `web` 工作逐字相同，只少了 `web` 最後留下重建的金鑰和見證計算器的兩步。沒有部署的權杖，`GITHUB_TOKEN` 只能讀。先取得兩組金鑰和見證計算器：先前在 `main` 上的建置留下的那一份，每個檔的 SHA-256 等於這個提交釘住的值才用，否則從原始碼重建（[部署的建置沿用先前重建的電路金鑰](../../.github/docs/circuit-keys.md)）。再跑 [`scripts/build-deploy.ts`](../scripts/build-deploy.ts)，就是上面的第 1 段和第 2 段：用金鑰建 Worker 裡的驗證程式，核對取得的見證計算器的 SHA-256，建置並檢查過卡的頁面，打包 Worker 並用包好的那一份驗兩代的標準答案。交給上傳工作的成品有 `worker-build`、`proof-page` 和 `proving-keys`。這三份成品都來自同一次執行。
2. `deploy`：在 `build` 之後，使用 GitHub 的 `test` environment。依序：裝 Node、用 npm 從 `https://registry.npmjs.org/` 裝 pnpm（這時還沒 checkout，程式庫裡的 `.npmrc` 不在）、checkout、用 pnpm 照 lockfile 裝 `worker/` 的套件（`--ignore-scripts`：不跑任何安裝腳本；`--ignore-pnpmfile`：不跑 `.pnpmfile.cjs`，`--ignore-scripts` 擋不住它，pnpm 10.16.1 試過；`--registry`：不照 `.npmrc` 換來源）、從 `build_run` 那次執行（沒有就是這次）拿回三份成品（頁面放到 `worker/site/proof/`），發布證明金鑰，公開下載驗過兩把金鑰後上傳 Worker，再檢查兩把金鑰，最後等部署的版本自己驗過標準答案（[部署後的檢查](proof-verification.md#部署後的檢查)）。

下載別次執行的成品要 `actions: read`，所以入口的選版工作和兩站的 `deploy` 工作多這一項唯讀權限。`build` 工作也有這一項，只交給取得金鑰的那一步，用來找和下載先前留下的金鑰。只有查詢和下載成品的步驟用到它。

Worker 上傳步驟使用 `test` environment 的 `CLOUDFLARE_API_TOKEN_TEST` 和共用的 `CLOUDFLARE_ACCOUNT_ID`，交給 Wrangler 時的名稱是 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。只限測試金鑰桶的 R2 憑證來自 `test` environment，只交給發布證明金鑰的步驟。部署後的檢查只讀公開網址。

**執行紀錄裡不印儀表板上的值。** Worker 的設定上一次是在儀表板改的，而且這次上傳會蓋掉或拿掉儀表板上的東西時，`wrangler deploy` 上傳前會印出儀表板上的設定和 `wrangler.jsonc` 差在哪裡；這次上傳會拿掉的變數，名稱和值都印。執行紀錄是公開的，誤設成一般變數的密鑰就這樣被印出來過（[#903](https://github.com/iamreal-tw/iamreal/issues/903)，[簽許可的密鑰](face-list.md#簽許可的密鑰)「類型選錯會怎樣」）。wrangler 4.171.0 沒有只關掉這一段的選項（`WRANGLER_LOG=error` 會連其他警告一起關掉），所以上傳的那一行把 wrangler 的輸出（標準輸出和錯誤輸出）接到一段 `awk`（[`scripts/deploy.ts`](../scripts/deploy.ts) 的 `hidingRemoteValues`）：

- `awk` 是執行環境內建的，不是程式庫的腳本；設計師後台的部署（`deploy-studio-test.yml`）用同一段
- 遮不到的地方：在自己的電腦上跑 `pnpm run deploy:test` 時，wrangler 照原樣印在終端機；這個修正之前的執行紀錄也不會回頭遮掉

**上傳的那一步還信任的東西**（改到它們的 PR 要逐行看，`CONTRIBUTING.md`「部署會執行到的東西」）。下面的 `build` 工作，沿用現成的建置時指 `deploy-test-build.yml` 的 `web` 工作：

- 釘在 commit 上的五個 action（清單在 [`test/workflows.ts`](../test/workflows.ts) 的 `ACTIONS`）
- npm 上的 pnpm 10.16.1：沒有核對雜湊
- `pnpm-lock.yaml` 裡的套件，包括 wrangler：pnpm 核對 lockfile 記的雜湊，所以換來源換不了內容，但 lockfile 本身就是提交的一部分
- 金鑰發布步驟會執行 `worker/scripts/proving-keys.ts` 及它匯入的模組，包括 `proving-key-buckets.ts`、`iamreal-protocol/circuits.ts`、`worker/src/site-hosts.ts`、Wrangler 的設定解析器和 Node 內建模組。它讀取同次建置的 `gzip.sha256` 和 gzip 檔，並呼叫執行環境的 curl、Python 3 和 `check-proving-key-gzip.py`（只用標準函式庫）。審查時一併看這些程式、設定及其依賴。R2 憑證由 stdin 交給 curl。
- `pnpm-workspace.yaml`：安裝時一定會讀，設定能改裝進來的套件（例如 `patchedDependencies` 加一個 `patches/` 的修補，在 `--ignore-scripts --ignore-pnpmfile` 之下照樣套到 wrangler 上，試過）。
- `worker/site/`：Static Assets 的檔案。`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 不在 `build` 工作交出來的東西裡，是 `deploy` 工作從自己的 checkout 上傳的；`_headers` 和 `_redirects` 決定這些檔案帶什麼標頭、哪些網址轉到哪裡。`build` 工作的檢查核對過同一個 commit 的這十二個檔（`checkSiteFiles`）。`proof/` 底下的過卡頁面是 `build` 工作建置、檢查過再交過來的（`checkProofPages`）
- `build` 工作從鎖檔安裝網頁的建置套件，編譯固定版本的 Spartan2，取用先前重建、或這次用固定版本的 Circom 重建的見證計算器並核對 SHA-256，再用 Vite 建置過卡頁面。`build` 工作無部署權杖，證明金鑰由獨立的網域提供。
- `wrangler.jsonc`：上傳時 wrangler 讀它。它不能有 `build.command`：wrangler 在上傳之前會執行它，加了 `--no-bundle` 也一樣（Cloudflare 的文件寫它「will be run as part of `wrangler dev` and `npx wrangler deploy`」，[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)；wrangler 4.171.0 的 `getEntry`（`src/deployment-bundle/entry.ts`）不看 `--no-bundle` 就呼叫 `runCustomBuild`；用 `--no-bundle --dry-run` 試過，指令跑了）。

[`test/workflows.ts`](../test/workflows.ts) 是工作流程的白名單，逐字只守部署、上傳和它們在 main 上重跑的那幾個檔；只跑檢查的檔守哪幾條，見 [`.github/docs/local-checks.md`](../../.github/docs/local-checks.md)。它防手誤和明顯的改動，不能代替逐行看；它看不到什麼，寫在那個檔的開頭。

### 兩站的部署紀錄

**查主線與實際部署版本。** 到[配對部署](https://github.com/iamreal-tw/iamreal/actions/workflows/deploy-verified-test.yml)看執行結果。收到 [Verify main 的成功通知](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)後，入口會核對通知來源及原輪，依當時主線的第一父系[回查最新已驗提交 S](../../.github/docs/verified-checklist.md#唯讀回查)。通知的預設 SHA 可能已是 T。取出程式碼、核對 `HEAD` 和傳送成品都只用 S，金鑰也是從 S 重建的。配對和驗證各自序列執行，新通知不打斷已開始的部署。測試部署不代表正式核准。

1. **查是否確實上傳。** 先後端、再後台。每站查同一輪的 `receipt-<站名>-<完整 SHA>-<run ID>-<attempt>` 成品裡的 `receipt.json`。核對站名、環境 `test`、提交、流程、執行連結、首次嘗試、時間、`upload=uploaded` 和該站上傳回傳的 `version_id`。建置、查到金鑰或未設定權杖均不能算上傳。收據只記上傳結果，當時的 `effective_version_id` 留空。
2. **查上傳後的流量。** 等兩站成功，依序查後端、後台、後端。每次都從 [Cloudflare 部署紀錄](https://developers.cloudflare.com/api/workers/deployments/methods/list/)讀第一筆。每站僅接受單一版本承接 100% 流量，版本 ID 必須對應該站這一輪的收據。兩站的版本 ID 不必相同。各次觀測的執行摘要記下站名、版本 ID、部署 ID 及 UTC 時間。
3. **查兩站生效時間是否重疊。** 後端兩次必須是同一筆部署，防止後端在讀取後台前被切走、之後又重新部署相同版本。只有整輪成功且 `Pair <S> <後端版本 ID> <後台版本 ID>` 工作成功，才留下同版紀錄。這是控制平面的紀錄，不能保證所有邊緣節點同時完成傳播。見 [ADR-0029](../../docs/adr/0029-production-deploys-only-from-github-actions.md#兩站何時算部署過同一版)。

**漏通知、單站失敗或被覆蓋。** 等下一個完整驗證成功的通知，或由有權限者執行 `gh workflow run deploy-verified-test.yml --ref main`。不接受指定 SHA，不重跑舊輪，不設排程。每次都重查最新有效版本，重新上傳兩站，即使同版也能修復單站失敗或人工覆蓋。任一步驟失敗或無法確認生效版本，當輪不得放行。查兩站的工作和收據定位失敗點，修正原因後再觸發。不自動回退資料。要暫停推進時先停用配對入口。

**指定版本的驗證。** [正式網站部署前](#部署正式網站)，`tested` 工作再次確認指定 S 的正式資格與兩站部署證據，還沒開始或還在跑的就等它結束。驗證首輪確定失敗時，才可依[人工再驗規則](../../.github/docs/verified-checklist.md#失敗後如何再驗)重新完整跑一次。若 S 的驗證證據缺失或相互矛盾，停止部署。

### 證明金鑰的儲存桶憑證

R2 憑證的範圍最小到一個桶。金鑰桶與 `DATA` 分開，讓部署的 R2 憑證無法覆寫公布的證明紀錄與清冊。金鑰檔若被換掉，瀏覽器核對雜湊後會拒絕使用。桶名設定在 [`worker/scripts/proving-key-buckets.ts`](../scripts/proving-key-buckets.ts)，網域設定在 [`protocol/src/circuits.ts`](../../protocol/src/circuits.ts)。若建立時改名，在第一次部署前更新對應設定。若網域有改，重產 `worker/site/_headers`，同步更新網址文件與建置測試。部署程式無法辨識誤發的跨桶憑證，直接 R2 權限靠維護者建立並核對每把憑證只限單一金鑰桶的 `Object Read & Write`。既有 Worker Editor 權杖仍可部署經 `DATA` binding 間接影響資料桶的程式。

部署以 `gzip -n` 封裝對過 `circuits/card-proof/artifacts.sha256` 的兩把金鑰：本機部署自己從原始碼重建，Actions 的建置在雜湊相符時沿用先前在 `main` 上重建的那一份（[部署的建置沿用先前重建的電路金鑰](../../.github/docs/circuit-keys.md)）。以未壓縮內容的 SHA-256 命名為 `proving-keys/<SHA-256>.key.gz`。建置把兩個壓縮檔的 SHA-256 寫進 `gzip.sha256`，隨 `proving-keys` artifact 交接。上傳前，再核對兩個壓縮檔的 SHA-256，嚴格解壓並核對未壓縮長度與 SHA-256。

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

#### 部署正式網站

每次發版只需核准一次 `deploy`。它要 `tested` 和 `build` 都成功才開始，在那之前不會請維護者核准。未設定 `DEPLOY_STUDIO` 時，只發布主站。設為 `true` 時，核准前先確認 `build` 已產出同一次建置的兩份 Worker 成品。主站上傳和第 5 步的公開金鑰複查都成功後，`deploy` 才會接著上傳設計師後台。啟用、核對兩個版本和中斷後的處理見[設計師後台的正式環境](../../studio/README.md#正式環境)。

在 GitHub 的 `production` environment 設定維護者核准，只允許 `v*` 的標籤部署。把正式 Worker 的權杖放在該 environment 的 `CLOUDFLARE_API_TOKEN`，並確認它能上傳正式 Worker。前一節的一組 R2 憑證只限 `iamreal-keys`。部署用的權杖都不需要共用帳號的 `Containers Edit`（ADR-0029「金鑰分層」、#1352）。

1. 維護者推送指向 S 的日期版號標籤（`vYYYY.MM.DD` 或 `vYYYY.MM.DD.N`）。合併後就可以推，不用等測試站部署完。`tested` 和 `build` 兩個工作同時開始。`tested` 取出 S 和 `main` 的完整歷史，用唯讀的 [`production_evidence.py`](../../.github/workflows/production_evidence.py) 依序查：
   - S 在 `main` 的第一父系上、在配對入口啟用之後，且 S 的[完整驗證](../../.github/docs/verified-checklist.md#唯讀回查)現在仍然成功。`main` 已前進到 T 不影響結果，只查 S 自己的驗證。
   - 在 S 的提交時間起 7 天內建立的[配對部署](#兩站的部署紀錄)執行裡（退回舊標籤時也找得到），找 S 最新的一筆 `Pair <S> <後端版本 ID> <後台版本 ID>`。它和整輪都要成功，而且整輪沒有重跑過。之後 S 又有一筆配對失敗或被重跑，就停下，等 S 重新配對成功。7 天後才建立的配對不讀，既不算證據也不會擋。哪些執行算數，見程式和 [`test/test-deploy-succeeded.test.ts`](../test/test-deploy-succeeded.test.ts)。

   S 的驗證或配對還沒開始、還在跑時，`tested` 每分鐘重查一次，最多等一小時，日誌寫出在等哪一項。找不到 S 的 `Pair` 工作時（例如部署的是後來的提交，或配對在選版本時就失敗），程式分不出它還會不會來，也會等到一小時才停下，可以先取消這次執行。同時只跑一次正式部署：等待時再推標籤，新的會排隊，而 GitHub 只留最新的一個在排。

   其他情況（S 的驗證或 `Pair` 失敗、被取消、逾時，或查詢失敗、缺頁、判斷不出狀態）都立刻停下，日誌寫出原因代碼。停下後 `deploy` 不會開始；`build` 會自己跑完，成品不會上傳到網站。標籤不改指別的提交：補齊證據後對同一個標籤重跑，要改程式就用新的版號。

   標籤指到這項查證（#1607）合併之前的提交時，跑的是那個提交裡較舊的查證，S 的完整驗證要由維護者自己核對。由維護者安排補驗 S，必要時重新部署並核對兩站。通過時，執行摘要列出 S、驗證和配對的執行、兩站的版本 ID 和查證時間 `checked_at`，維護者核准前照著回查。查證只在 `tested` 做一次：核准時離 `checked_at` 已久，或之後 S 有新的驗證或配對紀錄，就選 **Re-run all jobs** 重新查證。正式上傳工作使用 `production` environment，須由維護者核准。要重跑時選 **Re-run all jobs**：成品名稱帶執行次數，只重跑失敗的工作，核准後會找不到 `build` 的成品而停下，什麼都沒上傳。
2. 在無部署憑證的 `build` 工作，以 Vite `production` mode 建置過卡頁面，生成正式的 Static Assets `_headers`（`siteHeaders("production")`）。部署前驗證頁面使用正式資料網域和金鑰網域，CSP 的 `connect-src` 包含 `https://data.iamreal.tw` 和 `https://keys.iamreal.tw`。
3. 同一個建置工作取得金鑰（沿用先前在 `main` 上重建、雜湊相符的那一份，否則從原始碼重建），執行 `node --experimental-strip-types worker/scripts/proving-keys.ts pack <重建目錄> <輸出目錄>`，把兩個 gzip 和 `gzip.sha256` 交給同一次執行的上傳工作。
4. 正式工作核准後，僅在發布金鑰步驟讀取該環境的 R2 憑證與帳號編號，執行 `node --experimental-strip-types worker/scripts/proving-keys.ts upload production <封裝目錄>`。
5. 執行無憑證的 `node --experimental-strip-types worker/scripts/proving-keys.ts check production <封裝目錄>`，驗過兩把金鑰才上傳 Worker。上傳成功後用同一指令再複查一次。檢查帶 `https://iamreal.tw` 的 Origin 讀取正式金鑰網域，與上一步在同一目錄記下的 `r2-gzip.sha256` 核對。
