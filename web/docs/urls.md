## 網址

過卡的頁面在 `/proof`，它的每個檔案在 `/proof/` 底下：程式和 worker（`/proof/assets/…`）、證明器和兩份見證 WASM（`/proof/spartan/…`）。網站的 `/` 是首頁，由後端產生（[頁面和檔案](../../worker/docs/pages-and-files.md)）。四種頁面的建置（production、testsite、localcard、test）的 `base` 是 `/proof/`（`vite.config.ts`）；頁面自己寫的路徑從 `src/base.ts` 的 `BASE` 接上去（`import.meta.env.BASE_URL`，建置時寫死；Node 裡的測試沒有建置，是 `/`）。引擎自己的測試頁（mode engine，`pnpm test:e2e`）照舊在 `/`。API（`/api/v1/…`）的路徑不變。

### 資料網域與證明金鑰網域

清冊存檔（`crl/index.jsonl`、`crl/<SHA-256>.crl`）和證明金鑰（`proving-keys/<SHA-256>.key.gz`）的來源在建置時固定，見 ADR-0027 與 `docs/api/card-proof.md`「Public files」。

| 建置 | 清冊（`DATA_ORIGIN`） | 證明金鑰（`PROVING_KEY_ORIGIN`） |
|---|---|---|
| 正式（production） | `https://data.iamreal.tw` | `https://keys.iamreal.tw` |
| 測試網站（testsite） | `https://test-data.iamreal.tw` | `https://test-keys.iamreal.tw` |
| 本機用真卡片（localcard） | 同來源，由本機 Worker 提供 | 同來源，由本機 Worker 從 `https://test-keys.iamreal.tw` 轉送 |
| 測試（test，無頭瀏覽器） | 同來源，由 Worker 前的小服務從模擬的 R2 讀取 | 同來源，由同一個小服務串流提供 |

`test/build.test.ts` 檢查三種用真元件的建置各自寫進去的清冊與金鑰來源。頁面用 `src/api.ts` 的 `dataOriginFetch` 讀檔。

CSP 由送標頭的一方設定。`worker/` 依證明紀錄的種類允許表中的資料網域和證明金鑰網域（`worker/src/headers.ts` 的 `proofPageHeaders`，寫進 `worker/site/_headers`）。`pnpm local` 使用測試網站的標頭，同來源讀檔。部署前的檢查核對測試網站建置內的兩個網域是否與標頭相符。 [Content-Security-Policy](page-headers.md#content-security-policy)

做完之後打開的網址，和第 4 步「今天已經到了一天的上限」時「打開你的島民證明」的連結，都是 `/p/<島民編號>`：只有路徑，不寫網域，因為過卡的頁面和島民證明在同一個網站。寫在畫面上的連結 `iamreal.tw/p/<島民編號>`、複製的 `https://iamreal.tw/p/<島民編號>` 和 QR code 的 `https://iamreal.tw/hang/<島民編號>` 是完整的網址，網域是建置的 `SITE_DOMAIN`。
