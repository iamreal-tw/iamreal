## 限流

ADR-0026 的三層裡，這裡做的是第三層：Worker 裡照 IP 算的上限（[#418](https://github.com/iamreal-tw/iamreal/issues/418)）。第一層（Cloudflare 自動的防護）不用設定；第二層（WAF 的一條限流規則）和緊急時的挑戰頁由維護者在儀表板設，見下面「維護者的說明」。全站的總量上限和 Durable Object 撐不住時的 `busy` 在這一節的後面（[#32](https://github.com/iamreal-tw/iamreal/issues/32)）。

程式在 [`src/rate-limit.ts`](../src/rate-limit.ts) 和 [`src/network.ts`](../src/network.ts)，用的是 Workers 的 [Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)；測試在 [`test/rate-limit.test.ts`](../test/rate-limit.test.ts)。

**十類分開算**，一類一個綁定，上限寫在 [`wrangler.jsonc`](../wrangler.jsonc) 的 `ratelimits`（起始值，待維護者定）。全站的總量上限是整個網站一個數字，不是綁定，見[下面](#全站的總量上限)。

- **擋得住的是在同一條連線上連發的來源**：綁定的計數器在 Cloudflare 的每台機器各一份（下面「這個綁定的性質」）。每次開新連線的來源，請求散到很多台機器，每一台都沒到上限，這一層擋不住，要靠第二層的 WAF 規則（[維護者的說明](#維護者的說明)）。
- **`config` 放在公開的讀取**：規格說不帶記號的 `config` 只受照 IP 的上限，沒有說哪一類。它不問 Durable Object；和 `fingerprint`、`rebuild`、`faces` 放在一起是因為都是誰都能隨時問的讀取。一次過卡現在問 `config` 兩次（網頁版），app 在打開、回到主畫面和開始時各問一次。上限照一次過卡最多問 6 次算，所以是題目那一類的 6 倍：題目的上限還沒到之前，`config` 不會先被擋。卡面的清單客戶端在選卡面時才問，而且可以快取 5 分鐘，算在同一類不會讓 `config` 先被擋；客戶端開始問之後照量測再看要不要調。過卡途中問的 `config`（不帶記號）被限流時不停下，用開始時拿到的那一份；沒有那一份時才停在讀卡之前。

- **送出證明（`RATE_RECORDS`）每分鐘 10 次**：一般人一次過卡送一筆，一張卡一天最多 3 筆。代價是共用一個 IP 的地方（辦公室、活動會場、電信業者的 NAT）每分鐘最多 10 人送出，再來的人看到「現在人太多，送不出去」，過一分鐘再按「再試一次」，不必重新插卡。題目（`RATE_CHALLENGES`）維持每分鐘 30 次。

**這個綁定的性質**（[文件](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)，2026-11-26 讀的）：

- 期間只能是 10 或 60 秒（「Must be either 10 or 60」）
- 「Rate limits are approximate and apply separately in each Cloudflare location.」文件說每個機房各算各的，是近似值。**實際量到的是每台機器各一份**（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)，測試網站，連線都進 SJC）：同一條連線連送 50 次 `POST /api/v1/challenges`，29 次 `200`、21 次 `429`；每次開新連線平行送 100 次，3 秒內全部 `200`；緊接著再用新連線送 40 次，只有 4 次 `429`，是落到剛才那台機器的。文件寫的「Cloudflare updates shared counts in the background within the same Cloudflare location」在一分鐘內看不出效果
- 文件寫「It is not recommended to use IP addresses or locations (regions or countries)」當鍵，理由是很多人可能共用一個 IP。這裡照 ADR-0026 用 IP：上限訂成共用 IP 的家庭或辦公室平常用不完的量（送出證明訂得比較緊，見上面），擋的是單一來源的大量請求；之後查詢介面發金鑰時，帶金鑰的請求改用金鑰當鍵
- `namespace_id` 是帳號裡自己取的正整數，「unique within your Cloudflare account」：兩個綁定用同一個就會算在一起。測試環境用 1001 到 1007 和 1009 到 1011（1009 給預覽卡面、1010 給島民證明的現況、1011 給選卡面那一類用）；正式環境要另外十個。1008 用過（送票，之後是送出水啦，兩類都拿掉了），現在沒有綁定用它。1007 用過（2026-11-26 到 11-27 的全站總量上限），現在給回饋那一類用

**改上限**：改 `wrangler.jsonc` 那一行的 `limit`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。照 Cloudflare 的分析裡被擋的量調；被擋的請求後端自己不留紀錄。新開一個環境（正式的）時要在它底下另外寫 `ratelimits`：綁定不會從別的環境繼承。

**本機的 workerd 模擬得了這個綁定**（[bindings per environment](https://developers.cloudflare.com/workers/development-testing/bindings-per-env/) 的表：Rate Limiting，local simulations ✅），所以測試直接用它，沒有另外做假的計次。

### 全站的總量上限

ADR-0026 的「全站的總量上限」：整個網站一個數字，數的是**每分鐘開始過卡的次數**（`src/rate-limit.ts` 的 `withinStarts`，起始值寫在 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，上線後照被擋的量調整，[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。

現在做的事在 [`src/rate-limit.ts`](../src/rate-limit.ts) 的 `withinStarts` 和 [`src/starts.ts`](../src/starts.ts)，測試在 [`test/busy.test.ts`](../test/busy.test.ts)。

- **同一個網路每分鐘最多 3 次計入全站**（IPv4 照位址、IPv6 照 /64，`networkOf`）：不分來源的話，少數來源送得多時，其他人會先看到「現在人太多」。第 4 次起不佔全站的名額，照常回答：全站沒滿就放行，滿了和其他人一樣回 `busy`。所以共用 IP 的地方不會因為人多就開始不了；代價是全站實際開始的次數可能比上限多，多出來的只受照 IP 的各類上限和 WAF 的規則限制（各自擋得住什麼，見上面和[維護者的說明](#維護者的說明)）。3 寫在 `src/starts.ts`，和計數一起只放在物件的記憶體裡，不存檔
- **為什麼不用綁定**：原本用的是 Rate Limiting binding，整個網站一個鍵（綁定 `RATE_STARTS`）。綁定的計數器在每台機器各一份，實際的上限是 60 乘上收到請求的機器數：測試網站上 2 秒內 80 次 `config?start` 全部回 `200`（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。
- **為什麼是 60**：先撐不住的是驗證。上限在 2026-12-24 隨每一代 4 個驗證實例調到 120（[#2034](https://github.com/iamreal-tw/iamreal/issues/2034)）。2026-12-26 改成每一代一個主要、一個備用（[#2048](https://github.com/iamreal-tw/iamreal/issues/2048)），調回 60：一個實例、全部是 G3、每分鐘 60 筆時量到零錯誤，p95 是 2.7 秒（[驗證器的吞吐量](pre-launch-measurements.md)）。這是在容器裡、證明在同一個實例排隊的舊做法量的。現在在 Worker 裡驗，每代 4 個物件，2026-12-26 在試驗的 Worker 用 G3 的測試證明量到每分鐘約 35 筆，同時 8 筆最慢 14.0 秒（[在 Worker 裡驗](proof-verification.md#在-worker-裡驗)）。這比上限低，全部是 G3 的尖峰可能有人收到 `503 busy`。再調高之前要先加物件或實例，見[重新評估驗證用量](proof-verification.md#重新評估驗證用量)
- **改上限**：改 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。

### Durable Object 撐不住時

Durable Object 回 `overloaded`（錯誤帶著 `overloaded: true`，文件說不要馬上重試，[error handling](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)）時怎麼回答，在 [`src/api.ts`](../src/api.ts) 和 [`src/visitor.ts`](../src/visitor.ts)，測試在 [`test/busy.test.ts`](../test/busy.test.ts)。本機測不到真的 `overloaded`：測試用的建置有一個開關（`PUT /__test/proof-log-overloaded`），打開後每一次問證明紀錄的物件都照 Cloudflare 的樣子失敗。

### 維護者的說明

第二層和緊急時的挑戰頁都在 Cloudflare 的儀表板設（ADR-0029：後端以外的設定由維護者做）。測試網站的這兩樣 2026-11-27 設好、實際打過一次（[#423](https://github.com/iamreal-tw/iamreal/issues/423)，設定的原文在那張票）；下面寫的是設好的樣子、和原本的步驟不同的地方、量到的。zone `iamreal.tw` 是 Free 方案。

**一、WAF 的那一條限流規則（平時開著）**

- 在哪裡：zone `iamreal.tw` → Security → Security rules，規則的編輯頁網址是 `…/security/security-rules/rate-limiting-rules/<id>`（[rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)）。Free 方案只有 1 條、計算期間 10 秒。（原本寫的是 Security → WAF → Rate limiting rules；2026-12-02 開啟原本的位置時，會轉到 Security rules。）
- 名稱：`Per IP: Worker paths (API and pages)`
- 比對哪些請求：會跑到 Worker 的每個路徑（介面和頁面），也就是 Static Assets 直接送的檔和資料網域的目錄以外的：
  ```
  not (http.request.uri.path in {"/copy.js" "/count.js" "/deck.js" "/demo.js" "/favicon.ico" "/feedback.js" "/more.js" "/og-image.png" "/pages.css" "/proof"} or starts_with(http.request.uri.path, "/fonts/") or starts_with(http.request.uri.path, "/proof/") or starts_with(http.request.uri.path, "/proof-log/") or starts_with(http.request.uri.path, "/crl/") or starts_with(http.request.uri.path, "/connection-log/") or starts_with(http.request.uri.path, "/count-events/") or starts_with(http.request.uri.path, "/count-totals/") or starts_with(http.request.uri.path, "/feedback/") or starts_with(http.request.uri.path, "/summary/") or starts_with(http.request.uri.path, "/faces/"))
  ```
- **整個 zone 都算**：Free 方案的限流規則只能比對路徑，沒有主機名稱（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability) 的表：Free 只有 Path、Verified Bot，2026-11-27 讀的）。所以這條規則套在 `test.iamreal.tw`、`test-data.iamreal.tw`，和之後的 `iamreal.tw`、`data.iamreal.tw`：正式網站接上來時自動涵蓋，不用改規則。（原本的步驟寫「主機是 `test.iamreal.tw`（正式上線後加 `iamreal.tw`）」，這個方案做不到。）
- **資料網域的目錄排除**：`/proof-log/`、`/crl/`、`/connection-log/`、`/count-events/`、`/count-totals/`、`/feedback/`、`/summary/`、`/faces/`，免得獨立驗證的工具一次下載很多檔、外掛每天下載宣告總覽、任何人讀卡面的清單檔和圖檔時被擋。`/faces/` 是 2026-12-02 上架第一批卡面時加的（[卡面的清單](face-list.md#卡面的清單)）。原本還排除 `/likes/`（2026-12-02 每天公布水啦紀錄時加的）；水啦拿掉之後（[#913](https://github.com/iamreal-tw/iamreal/issues/913)）後端不再寫這個目錄，2026-12-16 從規則拿掉（[#992](https://github.com/iamreal-tw/iamreal/issues/992)）。**資料網域多一個目錄時，要加進這條規則的排除**
- **網站上跑 Worker 的路徑不能用和資料網域相同的前綴**：規則不分主機，排除了資料網域的目錄，網站上同一個前綴的路徑也不算進次數，只剩 Worker 裡照 IP 的那一層，而那一層擋不住每次開新連線的來源（上面「這個綁定的性質」）。所以島民證明頁的卡面圖、縮圖和小卡的圖在網站的 `/face-img/`，不在 `/faces/`（[#810](https://github.com/iamreal-tw/iamreal/issues/810)）。現在網站上有名字的路徑都不在這些前綴底下（「所有島民證明」頁是 `/proof-log`、意見回饋頁是 `/feedback`，都沒有斜線，照樣算）；網站上這些前綴底下的任何路徑，`GET` 和 `HEAD` 都是「找不到」的頁面（`404`）：跑 Worker、不讀證明紀錄的物件和儲存桶，只算在 Worker 裡照 IP 的「頁面」那一類（其他方法回 `405`，不算）。網站要加跑 Worker 的路徑時，先對照上面資料網域的目錄排除
- **同一個 zone 的其他網域也落在這些前綴底下**：app 網域除了 `/.well-known/` 和 `/store-badges/` 的兩個徽章以外的每個路徑都回沒裝 app 時的那一頁（[app 網域](app-domain.md#app-網域)），所以 `/faces/…`、`/crl/…` 這類路徑也跑 Worker；那一頁不讀證明紀錄的物件和儲存桶，但 app 網域沒有 Worker 裡照 IP 的那一層，落在這些前綴底下的請求兩層都不算。管理後台的網域先檢查 Cloudflare Access 的登入，沒有登入的請求回 `403`。之後同一個 zone 再加跑 Worker 的網域（例如 ADR-0043 的設計師後台）時，也先對照這份排除
- **Static Assets 的檔排除**：`/proof` 和它底下的檔、`/pages.css`、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、`/more.js`、`/fonts/`、`/favicon.ico`、`/og-image.png`。`site/` 多一個不跑 Worker 的檔時（[Static Assets](pages-and-files.md#static-assets)），也加進排除，不然那個檔的請求也算進這條規則的次數。`/more.js`（[#1027](https://github.com/iamreal-tw/iamreal/issues/1027)）2026-12-16 加進去（[#992](https://github.com/iamreal-tw/iamreal/issues/992)）
- 照什麼算：IP，完整的位址（Free 方案只能照 IP；IPv6 的 /64 由 Worker 那一層管）
- 上限：**每 10 秒 100 次**；動作 Block，擋 10 秒（Free 方案的選項）
- **為什麼是 100**：Worker 裡六類的上限合起來約每分鐘 670 次，約每 10 秒 112 次。這條規則是唯一擋得住每次開新連線的洪水的一層（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)），訂得比 Worker 寬很多就等於沒有作用；訂在 Worker 合起來的上限附近：在一分鐘裡平均送、照 Worker 的上限走的來源，不會先被它擋下；一下子送完一分鐘份量的（例如頁面那一類一分鐘 300 次的一半以上擠在 10 秒裡）會先被它擋 10 秒，因為 Worker 的上限是每 60 秒算的。代價：很多人共用一個 IPv4（電信業者的 NAT）時，一起被擋 10 秒；Worker 裡照 IP 的上限本來就有同樣的情形。上線後看 Security → Events 的量再調（[#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測也會給數字）。（原本寫的是「訂得比 Worker 裡各類的上限合起來寬很多」，那時以為 Worker 那一層擋得住單一來源的洪水。）
- 打開和關掉：在規則的編輯頁改 Status（Active、Disabled）再存檔。演練挑戰頁時，規則列表上的開關因為表格太寬看不到，改用這裡（下面「二」）。（原本寫的是「規則列表上的開關」。）關掉之後只剩 Worker 裡的那一層，而那一層擋不住每次開新連線的來源
- 被這一條擋下的請求不會跑到 Worker，後端什麼都不知道；看 Security → Events
- **實際打過一次**（2026-11-27 01:24 UTC，從一台電腦，每次新連線，30 個平行）：

  | 送什麼 | 結果 |
  |---|---|
  | 140 次 `POST /api/v1/challenges` | 104 次 `200`（JSON），36 次 `429`（`text/plain`，Cloudflare 的回應，不是 Worker 的 `rate_limited`） |
  | 被擋的 10 秒裡，`/pages.css`、`/count.js`、`/favicon.ico`、`test-data.iamreal.tw/connection-log/oldest.json` | 都是 `200`：排除的路徑不受影響 |
  | 被擋的 10 秒裡，`/` | `429`：被擋的是這個 IP 對所有算在內的路徑 |
  | 10 秒後，130 次 `GET /` | 約 111 次 `200`、19 次 `429` |

  每次開新連線的請求也算在一起，和 Worker 裡的綁定不同（文件：計數器是每個機房一份，「Each data center maintains its own counters」，[request rate calculation](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/)）。同一個部署上，全站的總量上限另外驗過：平行 80 次 `GET /api/v1/config?start`，60 次 `200`、20 次 `503`（`Retry-After: 60`）。
- 再驗一次的指令（`N` 比上限多，例如 140）：
  ```sh
  seq 1 N | xargs -P 30 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' --data '{}' https://test.iamreal.tw/api/v1/challenges | sort | uniq -c
  ```

**二、緊急時的挑戰頁（平時關著）**

- 在哪裡：Security → WAF → Custom rules（[custom rules](https://developers.cloudflare.com/waf/custom-rules/)），名稱 `Emergency: challenge visitor pages (keep off)`，動作 Managed Challenge，存成**關著**的
- 只套在訪客的頁面：首頁 `/`、島民證明 `/p/…`、查詢頁 `/threads/…`、「所有島民證明」頁 `/proof-log`：
  ```
  (http.host in {"test.iamreal.tw"} and (http.request.uri.path in {"/" "/proof-log"} or starts_with(http.request.uri.path, "/p/") or starts_with(http.request.uri.path, "/threads/")))
  ```
- 自訂規則可以比對主機名稱，所以只套測試網站。**正式上線時把 `iamreal.tw` 加進 `http.host` 的集合**
- **不套**在 `/api/`、`/proof` 和它底下的檔、資料網域（`data.iamreal.tw`、`test-data.iamreal.tw`）：挑戰頁回的是一整頁 HTML，頁面裡的 `fetch()` 會直接失敗，過卡和獨立驗證的工具都會壞（ADR-0026「緊急時的挑戰頁」）。`/proof-log` 照套：「更多」的 `fetch()` 拿到挑戰頁時（回應帶 `cf-mitigated: challenge`），`/more.js` 改成打開連結，訪客在那一頁通過挑戰
- 不用整站的 I'm Under Attack 模式
- 什麼時候打開：限流和總量上限都開著，頁面還是撐不住
- 打開、關掉：規則的編輯頁的 Status，存檔後約十幾秒生效（和上一條一樣，列表上的開關可能看不到；原本寫的是「規則列表上把那一條打開。關掉：同一個開關」）。事後公告開了多久
- 開著的期間：訪客要先過一次檢查，通過後 Cloudflare 放一個 `cf_clearance` cookie（預設 30 分鐘）；用程式讀頁面會被擋；平台抓連結預覽的程式過不了，那段時間貼出去的島民證明連結可能沒有預覽
- **演練過一次**（2026-11-27，01:26 UTC 打開、01:27 關掉），照上面做沒有卡住的地方：

  | 送什麼 | 打開時 | 關掉後 |
  |---|---|---|
  | `curl` 開 `/`、`/p/…`、`/threads/…`、`/proof-log` | `403`，`cf-mitigated: challenge`，一整頁 HTML | `/`、`/proof-log` 回 `200`；`/p/7K2Q9FM4XD` 回網站自己的「找不到這張島民證明」 |
  | `/faq` | `200`（不在規則裡） | |
  | `/api/v1/config`、`/proof`、`/pages.css` | `200`：不受影響 | |
  | 瀏覽器（Chrome）開 `/p/7K2Q9FM4XD` | 沒有要互動的檢查，自動通過，頁面正常 | |

**三、ADR-0026 列的三個問題**（Consequences「還沒查到」；文件都是 2026-11-27 讀的。原本這裡是「上線後要看、再補回這裡的」，一的上限寫著「起始值待定」，等第 1 題）

1. **WAF 的限流規則算不算快取命中的請求**：算。Free 方案的限流規則沒有「cache exclusion」（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability) 的表），文件寫這個選項沒有的方案「Cloudflare will also apply rate limiting to cached assets」（[Also apply rate limiting to cached assets](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/#also-apply-rate-limiting-to-cached-assets)）。對這個網站也不用分：會跑到 Worker 的路徑前面沒有快取（下一題），連送首頁會被這條規則擋下（上面的表），所以這些路徑的每一個請求都算；靜態檔由運算式排除，不算。
2. **Workers 的快取哪些方案能用**：
   - **Workers Cache**（[Workers Cache](https://developers.cloudflare.com/workers/cache/)：設定檔的 `cache.enabled`，Cloudflare 在跑 Worker 之前先查快取，命中就不跑 Worker）：文件沒有列方案的限制。[計價](https://developers.cloudflare.com/workers/platform/pricing/#workers)的請求那一欄（Free 和 Standard 兩列）的註腳寫，打開之後從快取回的請求「billed at the same per-request rate as requests that invoke the Worker」：不另外收費，但命中的也算請求數，只有 CPU 時間不算；註腳接著寫「This includes requests to static assets」：打開之後，平常免費、不限次數的 Static Assets 的請求（`/proof` 的檔、字型、樣式表）也照請求計費。
   - **Cache API**（[`caches.default`](https://developers.cloudflare.com/workers/runtime-apis/cache/)：程式自己存、自己讀，只在回答的那個機房）：Workers Free 和 Paid 都能用，差在每個請求能呼叫幾次，50 和 1,000（[Cache API limits](https://developers.cloudflare.com/workers/platform/limits/#cache-api-limits)）；要自訂網域（`test.iamreal.tw` 是）。
   - **這個 Worker 用 Cache API**：照 IP 的頁面限流先跑，才查同一資料中心的快取。Worker 前面仍沒有快取。見[訪客頁面的快取](pages-and-files.md#訪客頁面的快取)和[每一張島民證明的預覽圖](pages-and-files.md#每一張島民證明的預覽圖)。
   - 快取命中時 WAF 還跑不跑：文件寫 WAF 的各階段在請求進來時依序跑（[feature interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)），沒有直接寫它和 Workers Cache 誰先；這個網站沒有打開 Workers Cache，沒有量過。
3. **Rate Limiting binding 的計數器存在哪裡、留多久**：每台機器各一份，一分鐘內各台之間看不出同步（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。

**上線後要看的**：各類被擋的量（Security → Events、Cloudflare 的分析），WAF 和 Worker 的起始值要不要調（[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。

### 檢查頁和 cookie

預設網站不放 cookie。只有依 [ADR-0026](../../docs/adr/0026-rate-limiting-in-three-layers.md) 啟用緊急檢查頁時，Cloudflare 才放 `cf_clearance`，預設 30 分鐘。維護者啟用時應核對首頁、島民證明、查詢頁及「所有島民證明」頁會要求檢查，過卡與公開檔案下載照常，事後公告啟用期間。

維持無 cookie 的設定時，Bot Fight Mode、Bot Management、Waiting Room、Load Balancer 的 session affinity 和 Sequence rules 都不開，限流規則不用會放 `_cfuvid` 的 `cf.unique_visitor_id`。要開其中一項，先核對 [Cloudflare 的 cookie 文件](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/)及[隱私權說明](../../design/copy/privacy/07-cookies-and-counts.md)。
