## 部署測試環境

```sh
pnpm run deploy:test
```

部署分三段，本機和 GitHub Actions 走同一段程式（[`scripts/deploy.ts`](../scripts/deploy.ts)）：

1. **過卡的頁面**（`buildSite`）：建置固定版本的 Spartan2 和見證計算器，再把 `web/` 測試網站的建置做到 `site/proof/`，檢查它（[Static Assets](pages-and-files.md#static-assets)）。這一步不用部署憑證。
2. **打包**（`buildDeploy`）打包並檢查 Worker。建置映像時會編譯驗證與建樹的指令，並核對兩把驗證金鑰的 SHA-256。 [映像建置與金鑰重建](proof-verification.md#重跑)
3. **上傳**先發布兩把網頁版的證明金鑰，再推送已建置的 Container 映像。從 Docker 取得該儲存庫的 manifest 摘要。暫存的 Wrangler 設定以 `@sha256:…` 指定映像，`--no-bundle` 上傳已打包的 Worker。Worker 上傳成功後，再從資料網域下載兩把金鑰並核對。

打包和上傳這兩段的 wrangler 指令共用的參數：

- 打包用 `--config wrangler.jsonc`，上傳用 `--config` 指定已填入映像摘要的暫存設定。Wrangler 直接讀指定的設定檔。
- `--experimental-provision=false`：wrangler 不問 Cloudflare 儲存桶在不在；為什麼要帶，見[下一節](first-deploy-measurements.md#第一次部署量到的)。
- `--env-file=/dev/null`：wrangler 4.160.1 啟動時會把工作目錄的 `.env`、`.env.local`、`.env.test`、`.env.test.local` 讀進自己的環境變數，除非 `--env-file` 指定別的檔（`wrangler-dist/cli.js`：`args["env-file"] ?? getDefaultEnvFiles(args.env)`，再交給 `loadDotEnv`）。這樣的檔可以設 `CLOUDFLARE_API_BASE_URL`，把權杖送到別的主機（用假權杖和本機監聽的伺服器試過，請求帶著 `Authorization: Bearer <權杖>` 送到了那裡）。指到 `/dev/null` 就一個也不讀（`test/deploy.test.ts`）。

本機用 [`scripts/deploy-test.ts`](../scripts/deploy-test.ts)。建置頁面與 Worker 後，指令在新的暫存目錄從原始碼重建證明與驗證金鑰、封裝兩把證明金鑰、建好 Container 映像。接著讀程式庫根目錄的 `.env.local`，先用 R2 憑證上傳金鑰，再用 `CLOUDFLARE_API_TOKEN_TEST` 部署 Worker。操作的兩組憑證和安裝步驟見[維護者的設定](#證明金鑰的儲存桶憑證)。

本機部署把 Wrangler 的權杖和帳號編號放在上傳子程序的環境。指令會過濾 shell 原有的 `CLOUDFLARE_*`、`CF_*`、`WRANGLER_*`。讀設定檔在讀 `.env.local` 以前做完。`--dry-run` 建置頁面，打包並檢查 Worker，在本機驗證上傳指令。這個模式不用憑證、也不用建 Container 或封裝證明金鑰。

### 從 GitHub Actions 部署

合併到 `main` 時，[`.github/workflows/deploy-test.yml`](../../.github/workflows/deploy-test.yml) 部署測試環境（ADR-0029）。兩個工作：

1. `build`：沒有權杖。跑 [`scripts/build-deploy.ts`](../scripts/build-deploy.ts)，就是上面的第 1 段和第 2 段：核對見證計算器的 SHA-256，建置並檢查過卡的頁面、打包並檢查 Worker，另外從原始碼重建兩組金鑰和 Container 映像。交給上傳工作的成品有 `worker-build`、`proof-page`、`proof-container` 和 `proving-keys`。這四份成品都來自同一次執行。
2. `deploy`：在 `build` 之後。依序：裝 Node、用 npm 從 `https://registry.npmjs.org/` 裝 pnpm（這時還沒 checkout，程式庫裡的 `.npmrc` 不在）、checkout、用 pnpm 照 lockfile 裝 `worker/` 的套件（`--ignore-scripts`：不跑任何安裝腳本；`--ignore-pnpmfile`：不跑 `.pnpmfile.cjs`，`--ignore-scripts` 擋不住它，pnpm 10.16.1 試過；`--registry`：不照 `.npmrc` 換來源）、拿回四份成品（頁面放到 `worker/site/proof/`），載入映像，發布證明金鑰，按摘要上傳 Worker，最後檢查資料網域的兩把金鑰。

Worker 上傳步驟使用程式庫的 Actions secrets `CLOUDFLARE_API_TOKEN_TEST`、`CLOUDFLARE_ACCOUNT_ID`，交給 Wrangler 時的名稱是 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。R2 憑證只在發布證明金鑰的步驟。部署後的檢查只讀公開網址。

**執行紀錄裡不印儀表板上的值。** Worker 的設定上一次是在儀表板改的，而且這次上傳會蓋掉或拿掉儀表板上的東西時，`wrangler deploy` 上傳前會印出儀表板上的設定和 `wrangler.jsonc` 差在哪裡；這次上傳會拿掉的變數，名稱和值都印。執行紀錄是公開的，誤設成一般變數的密鑰就這樣被印出來過（[#903](https://github.com/iamreal-tw/iamreal/issues/903)，[簽許可的密鑰](face-list.md#簽許可的密鑰)「類型選錯會怎樣」）。wrangler 4.160.1 沒有只關掉這一段的選項（`WRANGLER_LOG=error` 會連其他警告一起關掉），所以上傳的那一行把 wrangler 的輸出（標準輸出和錯誤輸出）接到一段 `awk`（[`scripts/deploy.ts`](../scripts/deploy.ts) 的 `hidingRemoteValues`）：

- `awk` 是執行環境內建的，不是程式庫的腳本；設計師後台的部署（`deploy-studio-test.yml`）用同一段
- 遮不到的地方：在自己的電腦上跑 `pnpm run deploy:test` 時，wrangler 照原樣印在終端機；這個修正之前的執行紀錄也不會回頭遮掉

**上傳的那一步還信任的東西**（改到它們的 PR 要逐行看，`CONTRIBUTING.md`「部署會執行到的東西」）：

- 釘在 commit 上的五個 action（清單在 [`test/workflows.ts`](../test/workflows.ts) 的 `ACTIONS`）
- npm 上的 pnpm 10.16.1：沒有核對雜湊
- `pnpm-lock.yaml` 裡的套件，包括 wrangler：pnpm 核對 lockfile 記的雜湊，所以換來源換不了內容，但 lockfile 本身就是提交的一部分
- `pnpm-workspace.yaml`：安裝時一定會讀，設定能改裝進來的套件（例如 `patchedDependencies` 加一個 `patches/` 的修補，在 `--ignore-scripts --ignore-pnpmfile` 之下照樣套到 wrangler 上，試過）。
- `worker/site/`：Static Assets 的檔案。`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 不在 `build` 工作交出來的東西裡，是 `deploy` 工作從自己的 checkout 上傳的；`_headers` 和 `_redirects` 決定這些檔案帶什麼標頭、哪些網址轉到哪裡。`build` 工作的檢查核對過同一個 commit 的這十二個檔（`checkSiteFiles`）。`proof/` 底下的過卡頁面是 `build` 工作建置、檢查過再交過來的（`checkProofPages`）
- `build` 工作從鎖檔安裝網頁的建置套件，編譯固定版本的 Spartan2、Circom，核對見證計算器的 SHA-256，再用 Vite 建置過卡頁面。`build` 工作無部署權杖，證明金鑰由資料網域提供。
- `wrangler.jsonc`：上傳時 wrangler 讀它。它不能有 `build.command`：wrangler 在上傳之前會執行它，加了 `--no-bundle` 也一樣（Cloudflare 的文件寫它「will be run as part of `wrangler dev` and `npx wrangler deploy`」，[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)；wrangler 4.160.1 的 `getEntry`（`src/deployment-bundle/entry.ts`）不看 `--no-bundle` 就呼叫 `runCustomBuild`；用 `--no-bundle --dry-run` 試過，指令跑了）。

[`test/workflows.ts`](../test/workflows.ts) 是工作流程的白名單，逐字只守部署、上傳和它們在 main 上重跑的那幾個檔；只跑檢查的檔守哪幾條，見 [`.github/docs/local-checks.md`](../../.github/docs/local-checks.md)。它防手誤和明顯的改動，不能代替逐行看；它看不到什麼，寫在那個檔的開頭。


### 證明金鑰的儲存桶憑證

部署工作從自己重建並對過 `circuits/card-proof/artifacts.sha256` 的兩把金鑰，以 `gzip -n` 封裝。上傳前串流解壓，核對瀏覽器固定的長度和 SHA-256。以未壓縮內容的 SHA-256 為檔名，寫入 `DATA` 儲存桶的 `proving-keys/<SHA-256>.key.gz`，設 `Content-Type: application/gzip`，省略 `Content-Encoding`。已存在的物件會先下載，檢查標頭與解壓後的內容。相符就沿用，不相符就停下來。新檔用 S3 的條件式寫入（`If-None-Match: *`），同時發布也只會有一次寫入成功。換金鑰後舊檔繼續保留，供已載入的頁面和退回舊版使用。`proving-keys/` 不設到期規則。上傳需要支援 SigV4 和 `%header{}` 的 curl（7.84 以上）。

維護者在第一次部署前設定以下各項。

1. 在 Cloudflare 選專案帳號，開 **R2 Object Storage → Overview → Manage R2 API tokens → Create Account API token**。為 GitHub 和本機各建一把，方便分別撤銷。
2. 在 **Permissions** 選 **Object Read & Write**。在 **Specify bucket(s)** 選 **Apply to specific buckets only**，測試只選 `iamreal-test-data`，正式只選正式環境中 `DATA` 綁定的儲存桶。這項權限涵蓋選定儲存桶內的物件，包含讀取、寫入和刪除。部署程式只讀取與條件式建立 `proving-keys/` 的兩個物件。Worker 的部署權杖維持原有權限。 [Cloudflare R2 API token 文件](https://developers.cloudflare.com/r2/api/tokens/)
3. 按 **Create Account API Token**，保存畫面上的 **Access Key ID** 和 **Secret Access Key**。GitHub 的測試部署把它們分別存到 **Settings → Secrets and variables → Actions** 的 `R2_PROVING_KEYS_ACCESS_KEY_ID_TEST`、`R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST`。本機那一把分別存到程式庫根目錄 `.env.local` 的 `R2_PROVING_KEYS_ACCESS_KEY_ID`、`R2_PROVING_KEYS_SECRET_ACCESS_KEY`。R2 和 Worker 使用同一個 `CLOUDFLARE_ACCOUNT_ID`。
4. 在 **R2 Object Storage → 儲存桶 → Settings** 核對 **Custom Domains** 接到對應的資料網域、**CORS Policy** 允許來源 `*` 的 `GET`，以及 **Object Lifecycle Rules** 沒有會刪除 `proving-keys/` 的規則。 [資料網域的現有設定](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)

### 接上正式網站的部署

正式網站的部署工作流程與 Wrangler 環境尚未建好。加上時照 ADR-0029，讓標籤指向已通過測試網站部署的提交，並讓正式的上傳工作等 `production` environment 核准。在無憑證的建置工作從原始碼重建，執行 `proving-keys.ts pack <重建目錄> <輸出目錄>`，把封裝結果交給同一次執行的上傳工作。正式的 R2 憑證存於 `production` environment，名稱用 `R2_PROVING_KEYS_ACCESS_KEY_ID` 和 `R2_PROVING_KEYS_SECRET_ACCESS_KEY`（也需 `CLOUDFLARE_ACCOUNT_ID`）。在已核准的工作先執行 `proving-keys.ts upload production <封裝目錄>`，再上傳 Worker，隨後在無憑證的步驟執行 `proving-keys.ts check production`。每個指令都用 `node --experimental-strip-types worker/scripts/proving-keys.ts` 起頭。正式檢查會帶 `https://iamreal.tw` 的 Origin 讀 `https://data.iamreal.tw`。
