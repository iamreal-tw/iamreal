## 三種用真元件的建置

用內政部的發證金鑰和真的元件（`http://localhost:61161`）的建置有三種，都不含假卡片和測試金鑰（`test/build.test.ts` 逐一檢查）。差在簽哪一份證明紀錄的場合字串、清冊存檔和證明金鑰從哪裡下載、第 7 步的連結寫哪個網域、頁面上有沒有測試的證明紀錄的標示：

| | 正式 | 測試網站 | 本機真卡片 |
|---|---|---|---|
| 指令 | `pnpm build` | `pnpm build:test-site` | `pnpm local` |
| Vite 的 mode、換上的 `src/target.ts` | `production`，`src/target.ts` 本身 | `testsite`，`src/target-test-site.ts` | `localcard`，`src/target-local.ts` |
| 用在哪裡 | 正式網站 `iamreal.tw` | 測試網站 `test.iamreal.tw`（ADR-0028）：部署時由 `worker/` 建置、放進 Static Assets（[Static Assets](../../worker/docs/pages-and-files.md#static-assets)） | 這台電腦，`http://localhost:8080/proof` |
| 卡片簽的場合字串 | 公開的證明紀錄的 `iamreal:public:0_______________` | 測試的證明紀錄的 `iamreal-test:public:0__________` | 測試的證明紀錄的 `iamreal-test:public:0__________` |
| 裝置認得的平台 | `threads` | `threads`（#309） | `threads`（#309） |
| 資料網域（`DATA_ORIGIN`） | `https://data.iamreal.tw` | `https://test-data.iamreal.tw` | 空字串：頁面自己的網域，本機的 Worker 在 `/crl/…` 提供清冊（`worker/local-build/`） |
| 證明金鑰網域（`PROVING_KEY_ORIGIN`） | `https://keys.iamreal.tw` | `https://test-keys.iamreal.tw` | 空字串。由本機 Worker 從測試金鑰網域轉送 |
| 伺服器送的 CSP `connect-src` | `'self' https://data.iamreal.tw https://keys.iamreal.tw` | `'self' https://test-data.iamreal.tw https://test-keys.iamreal.tw` | 使用測試網站的標頭，頁面從同來源讀檔 |
| 第 7 步的連結（`SITE_DOMAIN`） | `iamreal.tw/p/<短編號>` | `test.iamreal.tw/p/<短編號>` | `iamreal.tw/p/<短編號>`（本機的網址不寫進連結，照正式的） |
| app 網域的連結（`APP_LINK`）和第 1 步之前的分路頁 | 沒有（`app.iamreal.tw` 上線時才有），過卡從第 1 步開始 | `https://test-app.iamreal.tw/`（ADR-0036、`design/copy/app-domain.md`）：過卡從分路頁開始 | 沒有：兩個 app 連的是測試網站，不是這台電腦（ADR-0036「app 網域跟著連的網站」），過卡從第 1 步開始 |
| 測試的證明紀錄的標示 | 沒有 | 每一頁最上面：`測試的證明紀錄　不定期清空，上次清空：<日期>`（`design/copy/test-site.md`） | 沒有 |
| 後端 | `worker/` 的正式環境（還沒有） | `worker/` 的測試環境 | `worker/` 的測試環境，跑在本機的 workerd |

其他都相同：發證金鑰、元件的網址、PIN 等第二次簽章的 5 分鐘、每一項檢查。在測試網站或本機試真卡片算出的匿名編號和公開的證明紀錄裡的無關（`spec/scope.md`）。

測試網站的建置要給它一個日期，環境變數 `IAMREAL_TEST_PROOF_LOG_CLEARED_ON`（`YYYY-MM-DD`）：測試的證明紀錄上次清空的日期，寫在標示旁。沒給、或不是日曆上有的日期，不建置（`vite.config.ts`）。部署時由 `worker/scripts/deploy.ts` 的 `buildSite` 從 `worker/wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON` 帶進來，建置完再核對頁面裡的日期就是那一個；自己建置時：

```
IAMREAL_TEST_PROOF_LOG_CLEARED_ON=2026-11-19 pnpm build:test-site
```

**標示只在測試網站的建置裡。** 它是一支自己的進入點 `src/ui/test-proof-log.ts`（和它的樣式 `test-proof-log.css`），`vite.config.ts` 只在 `testsite` 模式把它加進頁面的 HTML，其他建置的模組圖裡沒有它：`src/target.ts`、`main.ts`、`style.css` 都不知道有標示。句子在建置時從 `design/copy/test-site.md` 讀進來（`src/ui/` 沒有自己的句子），和日期、這份建置的 target 讓卡片簽的場合字串寫成一段 JSON 放在那支程式裡；頁面最上面的那一行由它畫，樣式和後端產生的頁面相同。`vite.config.ts` 建置前讀 `src/target-test-site.ts`：它簽的不是測試的證明紀錄的場合字串就不建置。部署前的檢查再從建置出來的程式讀那段 JSON，核對日期和場合字串（`worker/scripts/proof-page.ts`）。

`test/build.test.ts` 釘住正式的建置沒有標示的任何檔案和字，而且只有過卡的頁面一個 HTML。

**第 7 步的連結跟著建置的網站。** `SITE_DOMAIN` 在 target 裡：測試網站的建置寫 `test.iamreal.tw/p/<短編號>`，「複製連結」複製的是 `https://test.iamreal.tw/p/<短編號>`，就是測試的證明紀錄裡這張島民證明的網址（後端在測試網站的島民證明和掛上去那一頁寫的也是這個網域，`design/copy/test-site.md`「寫出島民證明網址的地方」）。

無頭瀏覽器的測試另外有兩種建置，都不用真元件：`test`（`test/e2e/target.ts`：測試的發證金鑰、假元件）和 `engine`（引擎自己的測試頁）。
