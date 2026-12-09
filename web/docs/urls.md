## 網址

過卡的頁面在 `/proof`，它的每個檔案在 `/proof/` 底下：程式和 worker（`/proof/assets/…`）、證明器和兩份見證 WASM（`/proof/spartan/…`）。網站的 `/` 是首頁，由後端產生（[頁面和檔案](../../worker/docs/pages-and-files.md)）。四種頁面的建置（production、testsite、localcard、test）的 `base` 是 `/proof/`（`vite.config.ts`）；頁面自己寫的路徑從 `src/base.ts` 的 `BASE` 接上去（`import.meta.env.BASE_URL`，建置時寫死；Node 裡的測試沒有建置，是 `/`）。引擎自己的測試頁（mode engine，`pnpm test:e2e`）照舊在 `/`。API（`/api/v1/…`）的路徑不變。

### 資料網域

清冊存檔（`crl/index.jsonl`、`crl/<SHA-256>.crl`）和證明金鑰（`proving-keys/<SHA-256>.key.gz`）由資料網域提供（ADR-0027，`docs/api/card-proof.md`「Public files」）。資料網域是建置時定的一個值（`src/target.ts` 的 `DATA_ORIGIN`），不從伺服器的回應或網址來：

| 建置 | `DATA_ORIGIN` |
|---|---|
| 正式（production） | `https://data.iamreal.tw` |
| 測試網站（testsite） | `https://test-data.iamreal.tw` |
| 本機用真卡片（localcard） | `https://test-data.iamreal.tw`。證明金鑰向這個網域取；清冊由本機 Worker 在 `/crl/…` 提供（`worker/local-build/`） |
| 測試（test，無頭瀏覽器的測試） | 空字串：頁面自己的網域。本機和 CI 沒有資料網域，後端（`worker/`）也沒有把清冊送給人的路由，所以測試在 Worker 前面起一個小服務扮演它：`/crl/…`、`/proof-log/…` 從 R2 的模擬讀（只讀），證明金鑰用同一個小服務提供，其他請求原樣交給 Worker（`test/e2e/worker-site.ts`） |

`test/build.test.ts` 檢查正式的建置含 `https://data.iamreal.tw`、測試網站的建置含 `https://test-data.iamreal.tw` 而不含正式的那一個、本機用真卡片的建置含 `https://test-data.iamreal.tw`。頁面用 `src/api.ts` 的 `dataOriginFetch` 拿這個網域的檔案。

CSP 是送標頭的那一邊定的，不是建置定的：`worker/` 照證明紀錄的種類送各自的資料網域（`worker/src/headers.ts` 的 `proofPageHeaders`，寫進 `worker/site/_headers`），測試網站是 `https://test-data.iamreal.tw`，正式網站是 `https://data.iamreal.tw`（見[`Content-Security-Policy`](page-headers.md#content-security-policy)）；`pnpm local` 送的是測試網站的那一份。部署前的檢查核對放上測試網站的建置寫的資料網域就是標頭允許的那一個（`worker/scripts/proof-page.ts`）。

做完之後打開的網址，和第 4 步「今天已經到了一天的上限」時「打開你的島民證明」的連結，都是 `/p/<島民編號>`：只有路徑，不寫網域，因為過卡的頁面和島民證明在同一個網站。寫在畫面上的連結 `iamreal.tw/p/<島民編號>`、複製的 `https://iamreal.tw/p/<島民編號>` 和 QR code 的 `https://iamreal.tw/hang/<島民編號>` 是完整的網址，網域是建置的 `SITE_DOMAIN`。
