## 維護者在 Cloudflare 和 GitHub 上設的

部署的權杖做不到、由維護者在儀表板手動做的事（ADR-0029）。測試網站的這幾項是 2026-11-19 做的（[#58](https://github.com/iamreal-tw/iamreal/issues/58)，那裡有做的時候和原本計畫不同的地方）；之後加正式環境時照同一份做，名稱換成正式的。程式和部署靠的是右邊那一欄。

| 在哪裡 | 設了什麼 | 程式和部署靠它的地方 |
|---|---|---|
| Cloudflare 的 DNS | `iamreal.tw` 的名稱伺服器在 Cloudflare | 各個自訂網域要這個 zone 在 Cloudflare 上 |
| Cloudflare 的帳號 | Workers 的付費方案 | 驗一筆證明、建一棵樹的 CPU 時間（ADR-0023；[設定檔](config-file.md#設定檔)的 `limits.cpu_ms`） |
| Workers | Worker `iamreal-test`，從 Hello World 範本建的（儀表板不能建空的）；自訂網域 `test.iamreal.tw`，app 網域 `test-app.iamreal.tw`（2026-11-28，[#528](https://github.com/iamreal-tw/iamreal/issues/528)），和管理後台的網域 `test-admin.iamreal.tw`（2026-11-29，[#611](https://github.com/iamreal-tw/iamreal/issues/611)） | 部署的權杖建不了 Worker、改不了自訂網域。`workers.dev` 的網址由 `wrangler.jsonc` 的 `workers_dev: false` 關掉 |
| R2 | 儲存桶 `iamreal-test-data`，位置 Automatic、存放等級 Standard；自訂網域 `test-data.iamreal.tw` | `wrangler.jsonc` 的 `r2_buckets`；部署不建任何資源（`--experimental-provision=false`，[第一次部署量到的](first-deploy-measurements.md#第一次部署量到的)） |
| R2 儲存桶的 CORS | 任何來源都可以用 `GET`（Allowed Origins `*`，Allowed Methods `GET`；2026-11-30 之前只允許 `https://test.iamreal.tw`，[#664](https://github.com/iamreal-tw/iamreal/issues/664)）。**改了之後，快取裡改之前存的那幾份標頭照舊**：快取照 `Origin` 每個來源各存一份，過期時向儲存桶重新確認，檔沒變（`cf-cache-status: REVALIDATED`）就留著原本的標頭，檔換了才帶新的。2026-11-30 改完看到的：當天沒變的 `proof-log/fingerprints.jsonl`，帶 `Origin: https://example.com` 照樣沒有 `Access-Control-Allow-Origin`，帶沒問過的來源是 `*`；當天換過的 `crl/index.jsonl` 每個來源都是 `*` | 過卡的頁面從資料網域下載清冊存檔；別的網站的頁面在瀏覽器裡讀公開的檔（ADR-0027） |
| R2 儲存桶的生命週期規則 | `card-state-7-days`：前綴 `proof-log/card-state/`（[#277](https://github.com/iamreal-tw/iamreal/issues/277) 之前是改名之前的目錄），物件建立 7 天後刪除（[#185](https://github.com/iamreal-tw/iamreal/issues/185)） | 程式不刪卡片狀態檔（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「部署後要維護者做的」） |
| 連線紀錄的儲存桶 `iamreal-test-logs`（[#415](https://github.com/iamreal-tw/iamreal/issues/415)） | Public Access 關著，沒有網域、沒有 CORS。生命週期規則 `connection-31-days`：前綴 `connection/`，物件建立 31 天後刪除。使用統計的明細在同一個儲存桶：規則 `count-events-31-days`，前綴 `count-events/`，31 天後刪除（2026-11-26，[#54](https://github.com/iamreal-tw/iamreal/issues/54)）；`count-totals/` 不設規則（[使用統計](counts.md#使用統計)）。回饋也在同一個儲存桶：規則 `feedback-90-days`，前綴 `feedback/`，90 天後刪除（[回饋](feedback.md#回饋)，**#610 合併後由維護者設**）。不設 bucket lock | 後端存 IP 的地方，留 31 天（ADR-0022，[連線紀錄](connection-log.md#連線紀錄)）。規則沒有在刪時，公開的 `connection-log/oldest.json` 看得出來 |
| `test-data.iamreal.tw` 的快取規則 | 可以快取；Edge TTL 選「有 `Cache-Control` 就照它，沒有就不快取」，Browser TTL 照物件的標頭。儀表板沒有「沒有就用 60 秒」這個選項 | 所以後端寫進儲存桶的每個物件都自己設 `Cache-Control`：會變的 60 秒，不會變的一年（[排程做什麼](schedule.md#排程做什麼)、[寫滿的紀錄檔搬到 R2](submit-record.md#寫滿的紀錄檔搬到-r2)、[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）；沒設的物件不會被快取 |
| Real User Measurements（Web Analytics） | `iamreal.tw` → Speed → Real user monitoring 選 **Disable completely**（2026-11-21，[#240](https://github.com/iamreal-tw/iamreal/issues/240)）。沒設定過時是開著的：每個 HTML 頁面會被加一個 `static.cloudflareinsights.com` 的 `<script>`（[Static Assets](pages-and-files.md#static-assets)「Cloudflare 上看過的」最後一段）。正式的網域在第一次部署之前同樣關掉 | 頁面只載入自己網域的資源（`CONTRIBUTING.md`「頁面」）、沒有第三方的程式（ADR-0032）。`test/site-check.ts` 的「沒有一頁有不是自己網站的 script」檢查它 |
| WAF 的限流規則 | `Per IP: Worker paths (API and pages)`，開著：整個 zone 會跑到 Worker 的路徑，照 IP 每 10 秒 100 次，Block 10 秒（2026-11-27，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 每次開新連線的洪水只有它擋得住；什麼時候要改排除，見[維護者的說明](rate-limits.md#維護者的說明)「一」 |
| WAF 的自訂規則 | `Emergency: challenge visitor pages (keep off)`，Managed Challenge，關著：只套 `test.iamreal.tw` 的訪客頁面（2026-11-27，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 緊急時才打開；正式上線時要改的，見[維護者的說明](rate-limits.md#維護者的說明)「二」 |
| `iamreal.tw` 這個 zone | 新增網域時關掉「Bot Preference Sync」：它會在網站的 `robots.txt` 前面插入 Cloudflare 的設定；AI 爬蟲的政策留預設 | `robots.txt` 由程式決定 |
| Email Service | 寄件的子網域 `notify.iamreal.tw`（2026-12-01，[#616](https://github.com/iamreal-tw/iamreal/issues/616)，[回饋](feedback.md#回饋)「部署前維護者要在儀表板做的設定」）；收件信箱（維護者的 Gmail）在 Email Routing → Destination Addresses 是驗證過的，沒有打開 `iamreal.tw` 的 Email Routing。登記之後用 `dig` 查 `iamreal.tw` 本身：MX `0 .`、SPF `v=spf1 -all`、`_dmarc` `v=DMARC1; p=reject;`，和 2026-11-29 查到的結果相同 | 通知信的綁定 `FEEDBACK_MAIL` 的寄件地址要在登記過的網域上；收件人由綁定的 `destination_address` 限定（ADR-0041，[回饋](feedback.md#回饋)「通知信」） |
| Zero Trust（Access） | 方案 Zero Trust Free；應用程式 `iamreal-test-admin`、service token `iamreal-test-admin-ai`（2026-11-29，[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。設定、到期日和更換的做法見[管理後台](admin.md#管理後台) | 管理後台的登入（ADR-0041）；Worker 照設定 `ADMIN` 的團隊網域和 AUD 再驗一次 JWT（[網域和登入](admin.md#網域和登入)） |
| Cloudflare 的 API 權杖 | 兩把 Account API token：範圍「Specified Workers → `iamreal-test`」，權限「Individual Workers: Editor」。`iamreal-test-ci` 放在程式庫的 Actions secrets（`CLOUDFLARE_API_TOKEN_TEST`，帳號編號是 `CLOUDFLARE_ACCOUNT_ID`），`iamreal-test-local` 放在維護者電腦的 `.env.local`，同樣兩個名稱。`iamreal-test-ci` 在過渡期另有共用帳號的「Containers Edit」，用來推送驗證用的 Container 映像；`iamreal-test-local` 沒有（ADR-0029「金鑰分層」、#1352） | [部署測試環境](deploy-test.md#部署測試環境)。這把權杖做得到和做不到的事在[第一次部署量到的](first-deploy-measurements.md#第一次部署量到的) |
| GitHub 組織的 Actions 設定 | 所有外部貢獻者的工作流程都要先核准才跑 | ADR-0029「外人的 PR」 |

Cloudflare 以外的副本（ADR-0033）在 AWS，建了什麼見[副本的 AWS](offsite-copy.md#副本的-aws)。

**移動資料網域的路徑。** 給開發者的分級見 [開發者文件「承諾」](../../docs/developers.md#承諾)。跨來源讀檔碰到轉址時，轉址回應本身也要帶 `Access-Control-Allow-Origin`。Cloudflare 的 [Single Redirects](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/) 規則回的 301 會不會帶這個標頭還沒量過。真要搬時在測試網域量過再說，目前的承諾是新舊並存至少 6 個月。

量測和設定步驟可以改在這裡。要改成用轉址取代原有的並存承諾，先改 [ADR-0027](../../docs/adr/0027-public-files-on-data-subdomain.md#怎麼判斷一個修改有沒有越線)，同一個 PR 更新開發者文件。

平常要維護者動手的只有三件：看過並合併動到「部署會執行到的東西」的 PR（`CONTRIBUTING.md`）、清空測試的證明紀錄時清儲存桶和資料網域的快取（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)第 3、4 步）、用真卡片過卡。從維護者的電腦部署測試網站是 `pnpm run deploy:test`（[部署測試環境](deploy-test.md#部署測試環境)）。
