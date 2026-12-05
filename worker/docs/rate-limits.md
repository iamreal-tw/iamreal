## 限流

ADR-0026 的三層裡，這裡做的是第三層：Worker 裡照 IP 算的上限（[#418](https://github.com/iamreal-tw/iamreal/issues/418)）。第一層（Cloudflare 自動的防護）不用設定；第二層（WAF 的一條限流規則）和緊急時的挑戰頁由維護者在儀表板設，見下面「維護者的說明」。全站的總量上限和 Durable Object 撐不住時的 `busy` 在這一節的後面（[#32](https://github.com/iamreal-tw/iamreal/issues/32)）。

程式在 [`src/rate-limit.ts`](../src/rate-limit.ts)，用的是 Workers 的 [Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)。一個位址算成哪一個網路（IPv4 照單一位址、IPv6 照 /64）在 [`src/network.ts`](../src/network.ts)，單獨一個檔、不碰任何綁定：設計師後台是另一個 Worker（[`studio/`](../../studio)），它的請求另算兩類，用自己的綁定和自己的計數，讀位址用的是這同一份（`studio/README.md`「限流」）。

**十類分開算**，一類一個綁定，上限寫在 [`wrangler.jsonc`](../wrangler.jsonc) 的 `ratelimits`：

| 類 | 綁定 | 哪些請求 | 每分鐘（起始值，待維護者定） |
|---|---|---|---|
| 題目 | `RATE_CHALLENGES` | `POST /api/v1/challenges` | 30 |
| 卡片現況 | `RATE_CARD_STATE` | `POST /api/v1/card-state` | 30 |
| 送出 | `RATE_RECORDS` | `POST /api/v1/records` | 30 |
| 選卡面 | `RATE_CARD_FACE` | `POST /api/v1/card-face`（[選卡面](face-list.md#選卡面)） | 30 |
| 公開的讀取 | `RATE_PUBLIC_READS` | `GET /api/v1/config`、`fingerprint`、`rebuild`、`faces`，四個合起來 | 180 |
| 使用統計 | `RATE_COUNTS` | `POST /api/v1/counts`（[使用統計](counts.md#使用統計)） | 120 |
| 回饋 | `RATE_FEEDBACK` | `POST /api/v1/feedback`（[回饋](feedback.md#回饋)） | 10 |
| 預覽卡面 | `RATE_FACE_PREVIEWS` | `POST /api/v1/face-preview`、`POST /api/v1/card-image`（[給客戶端的清單、預覽和現況](face-list.md#給客戶端的清單預覽和現況)） | 30 |
| 島民證明的現況 | `RATE_CARD_PAGES` | `POST /api/v1/card-page`（同上） | 30 |
| 頁面 | `RATE_PAGES` | 每一個跑到 Worker 的頁面請求（`GET`、`HEAD`），找不到的網址也算 | 300 |

全站的總量上限不照 IP，也不是綁定，見[下面](#全站的總量上限)。

- **擋得住的是在同一條連線上連發的來源**：綁定的計數器在 Cloudflare 的每台機器各一份（下面「這個綁定的性質」）。每次開新連線的來源，請求散到很多台機器，每一台都沒到上限，這一層擋不住，要靠第二層的 WAF 規則（[維護者的說明](#維護者的說明)）。

- **一類被擋不影響另一類**：看了很多頁面的網路，過卡的三個介面照樣回答。
- **不算的**：Static Assets 直接送的檔（過卡的頁面 `/proof`、樣式、字型，不跑 Worker）；方法不對的請求（`405`）；`/api/` 底下不是介面的路徑（`404`）。這幾種都不問 Durable Object。
- **`config` 放在公開的讀取**：規格說不帶記號的 `config` 只受照 IP 的上限，沒有說哪一類。它不問 Durable Object；和 `fingerprint`、`rebuild`、`faces` 放在一起是因為都是誰都能隨時問的讀取。一次過卡現在問 `config` 兩次（網頁版），app 在打開、回到主畫面和開始時各問一次。上限照一次過卡最多問 6 次算，所以是題目那一類的 6 倍：題目的上限還沒到之前，`config` 不會先被擋。卡面的清單客戶端在選卡面時才問，而且可以快取 5 分鐘，算在同一類不會讓 `config` 先被擋；客戶端開始問之後照量測再看要不要調。過卡途中問的 `config`（不帶記號）被限流時不停下，用開始時拿到的那一份；沒有那一份時才停在讀卡之前。

**計次的鍵**由一個函式產生（`rateKey`）：類別加上來源的網路。

- IPv4 照單一位址
- IPv6 照 /64：取前 64 個位元，不管位址怎麼寫（大小寫、補零、`::`、後面接 IPv4 的寫法）都算成同一個鍵
- 寫成 IPv6 的 IPv4（`::ffff:192.0.2.1`）就是那個 IPv4
- 來源是 Cloudflare 給的 `CF-Connecting-IP`。沒有這個標頭、或它不是一個位址的請求不算：不拿別人編得出來的字當鍵。在 Cloudflare 上每個請求都有
- **本機的位址（`127.0.0.0/8`、`::1`）不算**：本機的 workerd 會替沒帶標頭的請求補上它連進來的本機位址，所以 `pnpm dev`、`pnpm local`（用真卡片過卡）和其他測試都不受上限影響。Cloudflare 上不會出現這種來源

**被擋的請求**在讀內文、問 Durable Object 之前就回答：

- 介面：`429`，`{"error":"rate_limited"}`，`Retry-After: 60`
- 頁面：`429`，一頁 HTML（[`design/copy/too-many-requests.md`](../../design/copy/too-many-requests.md)），`Retry-After: 60`，`Cache-Control: no-store`。頁面上不寫位址，也不把訪客要的網址寫回來
- 不算進題目的 5 次，不寫連線紀錄（[連線紀錄](connection-log.md#連線紀錄)），即時的輸出也不寫任何一行
- `Retry-After` 固定是 60：綁定只回答過或不過，不說還剩幾次、什麼時候重新算（文件裡 `limit()` 的回應只有 `success`）；計次的期間是 60 秒，所以 60 秒是最長要等的時間
- 綁定本身出錯、或環境沒有那個綁定時放行（問不到上限，不能把所有人都擋下），即時的輸出寫一行 `{"event":"rate_limit_unavailable","class":"pages","error":"TypeError"}`，裡面沒有請求的內容。新開一個環境（正式的）時要在它底下另外寫 `ratelimits`：綁定不會從別的環境繼承

**這個綁定的性質**（[文件](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)，2026-11-26 讀的）：

- 期間只能是 10 或 60 秒（「Must be either 10 or 60」）
- 「Rate limits are approximate and apply separately in each Cloudflare location.」文件說每個機房各算各的，是近似值。**實際量到的是每台機器各一份**（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)，測試網站，連線都進 SJC）：同一條連線連送 50 次 `POST /api/v1/challenges`，29 次 `200`、21 次 `429`；每次開新連線平行送 100 次，3 秒內全部 `200`；緊接著再用新連線送 40 次，只有 4 次 `429`，是落到剛才那台機器的。文件寫的「Cloudflare updates shared counts in the background within the same Cloudflare location」在一分鐘內看不出效果
- 文件寫「It is not recommended to use IP addresses or locations (regions or countries)」當鍵，理由是很多人可能共用一個 IP。這裡照 ADR-0026 用 IP：上限訂成共用 IP 的家庭或辦公室也用不完的量，擋的是單一來源的大量請求；之後查詢介面發金鑰時，帶金鑰的請求改用金鑰當鍵
- `namespace_id` 是帳號裡自己取的正整數，「unique within your Cloudflare account」：兩個綁定用同一個就會算在一起。測試環境用 1001 到 1007 和 1009 到 1011（1009 給預覽卡面、1010 給島民證明的現況、1011 給選卡面那一類用）；正式環境要另外十個。1008 用過（送票，之後是送出水啦，兩類都拿掉了），現在沒有綁定用它。1007 用過（2026-11-26 到 11-27 的全站總量上限），現在給回饋那一類用

**改上限**：改 `wrangler.jsonc` 那一行的 `limit`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。照 Cloudflare 的分析裡被擋的量調；被擋的請求後端自己不留紀錄。

**本機的 workerd 模擬得了這個綁定**（[bindings per environment](https://developers.cloudflare.com/workers/development-testing/bindings-per-env/) 的表：Rate Limiting，local simulations ✅），所以測試直接用它，沒有另外做假的計次。[`test/rate-limit.test.ts`](../test/rate-limit.test.ts) 啟動一個上限只有幾次的 Worker（測試工具把設定檔的副本裡那幾個數字換掉，`startWorker` 的 `rateLimits`），來源用 `CF-Connecting-IP` 標頭給。

### 全站的總量上限

ADR-0026 的「全站的總量上限」：不照 IP，數的是**每分鐘開始過卡的次數**（`src/rate-limit.ts` 的 `withinStarts`，起始值每分鐘 60 次，設定是 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，正式上線前照量測重定，[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。

- **只算帶記號的那一次 `config`**：持卡人按下「開始過卡」時，客戶端問 `GET /api/v1/config?start`（`docs/api/card-proof.md`）。其他時候問的 `config` 不帶記號，不算進這裡，只受上面照 IP 的上限。
- **超過時**回 `503`，`{"error":"busy"}`，`Retry-After: 60`。網頁版在讀卡之前就停下，說現在人太多，不開內政部元件的視窗。
- 先過照 IP 的上限才算這裡：被照 IP 擋下的請求不佔全站的名額。被這裡擋下的也不算：一分鐘裡被擋的再多，下一分鐘照樣有 60 個名額。
- 沒有來源位址的請求（本機）也算：沒有網路可以不算。上限遠比一個人在本機過卡的次數大。
- **誰在數**：一個專用的 Durable Object（[`src/starts.ts`](../src/starts.ts)，綁定 `STARTS`，類別 `Starts`，名稱固定是 `starts`）。整個網站只有一份計數器，不分機房。分鐘照時鐘（UTC）算；計數器只放在記憶體，什麼都不存（每次開始過卡都寫一次，成本比計數器本身值得的多）。閒置 10 秒的物件會被移出記憶體，計時器還沒跑完的不會（[使用統計](counts.md#使用統計)也是這樣做）：有人開始過卡的那一分鐘，物件留一個到這一分鐘結束才跑完的計時器，所以一陣請求之後靜 10 秒，這一分鐘不會從零重算。物件還是被停下時（部署、Cloudflare 搬它），這一分鐘從零重算：只會多放人，不會多擋人。
- **為什麼是另一個物件**：不是證明紀錄的物件，也不是收使用統計的物件（[使用統計](counts.md#使用統計)）。使用統計只受照 IP 的上限，很多網路一起送使用統計時那個物件可能撐不住，開始過卡不該跟著停；證明紀錄的物件撐不住時，照下一節回 `busy`。
- **為什麼不用綁定**：原本用的是 Rate Limiting binding，整個網站一個鍵（綁定 `RATE_STARTS`）。綁定的計數器在每台機器各一份，實際的上限是 60 乘上收到請求的機器數：測試網站上 2 秒內 80 次 `config?start` 全部回 `200`（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。
- 物件出錯或不在、或設定不是 0 到 100000 的整數時放行，即時的輸出寫一行 `{"event":"rate_limit_unavailable","class":"starts",…}`，和每一類被綁定放行時相同。物件撐不住（`overloaded`）也一樣放行：接著問的證明紀錄的物件撐不住時，自己會回 `busy`。
- **改上限**：改 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。

### Durable Object 撐不住時

Durable Object 回 `overloaded`（錯誤帶著 `overloaded: true`，文件說不要馬上重試，[error handling](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)）時：

- **介面**回 `503`，`{"error":"busy"}`，`Retry-After: 60`，即時的輸出寫 `{"event":"proof_log_overloaded","id":…,"endpoint":…}`。客戶端的畫面和被限流時相同。已經被算了一次、之後才撐不住的那一筆送出，照連線紀錄的規則記下（`error` 是 `busy`）。
- **頁面**（要讀它的首頁、島民證明、查詢頁、「所有島民證明」頁、掛上去）回 `503`，一頁「現在人太多」（[`design/copy/too-many-requests.md`](../../design/copy/too-many-requests.md)「人太多的時候」），`Retry-After: 60`，`Cache-Control: no-store`。
- 不問 Durable Object 的（`config`、常見問題這類頁面）照常回答。
- 本機測不到真的 `overloaded`：測試用的建置有一個開關（`PUT /__test/proof-log-overloaded`），打開後每一次問證明紀錄的物件都照 Cloudflare 的樣子失敗（[`test/busy.test.ts`](../test/busy.test.ts)）。

### 維護者的說明

第二層和緊急時的挑戰頁都在 Cloudflare 的儀表板設（ADR-0029：後端以外的設定由維護者做）。測試網站的這兩樣 2026-11-27 設好、實際打過一次（[#423](https://github.com/iamreal-tw/iamreal/issues/423)，設定的原文在那張票）；下面寫的是設好的樣子、和原本的步驟不同的地方、量到的。zone `iamreal.tw` 是 Free 方案。

**一、WAF 的那一條限流規則（平時開著）**

- 在哪裡：zone `iamreal.tw` → Security → Security rules，規則的編輯頁網址是 `…/security/security-rules/rate-limiting-rules/<id>`（[rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)）。Free 方案只有 1 條、計算期間 10 秒。（原本寫的是 Security → WAF → Rate limiting rules；2026-12-02 開啟原本的位置時，會轉到 Security rules。）
- 名稱：`Per IP: Worker paths (API and pages)`
- 比對哪些請求：會跑到 Worker 的每個路徑（介面和頁面），也就是 Static Assets 直接送的檔和資料網域的目錄以外的：
  ```
  not (http.request.uri.path in {"/copy.js" "/count.js" "/deck.js" "/demo.js" "/favicon.ico" "/feedback.js" "/og-image.png" "/pages.css" "/proof"} or starts_with(http.request.uri.path, "/fonts/") or starts_with(http.request.uri.path, "/proof/") or starts_with(http.request.uri.path, "/proof-log/") or starts_with(http.request.uri.path, "/crl/") or starts_with(http.request.uri.path, "/connection-log/") or starts_with(http.request.uri.path, "/count-events/") or starts_with(http.request.uri.path, "/count-totals/") or starts_with(http.request.uri.path, "/feedback/") or starts_with(http.request.uri.path, "/summary/") or starts_with(http.request.uri.path, "/faces/") or starts_with(http.request.uri.path, "/likes/"))
  ```
- **整個 zone 都算**：Free 方案的限流規則只能比對路徑，沒有主機名稱（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability) 的表：Free 只有 Path、Verified Bot，2026-11-27 讀的）。所以這條規則套在 `test.iamreal.tw`、`test-data.iamreal.tw`，和之後的 `iamreal.tw`、`data.iamreal.tw`：正式網站接上來時自動涵蓋，不用改規則。（原本的步驟寫「主機是 `test.iamreal.tw`（正式上線後加 `iamreal.tw`）」，這個方案做不到。）
- **資料網域的目錄排除**：`/proof-log/`、`/crl/`、`/connection-log/`、`/count-events/`、`/count-totals/`、`/feedback/`、`/summary/`、`/faces/`、`/likes/`，免得獨立驗證的工具一次下載很多檔、外掛每天下載宣告總覽、任何人讀卡面的清單檔和圖檔時被擋。`/faces/` 是 2026-12-02 上架第一批卡面時加的（[卡面的清單](face-list.md#卡面的清單)）。`/likes/` 是 2026-12-02 每天公布水啦紀錄時加的；水啦拿掉之後（[#913](https://github.com/iamreal-tw/iamreal/issues/913)）後端不再寫這個目錄，儲存桶裡也沒有檔了；規則裡的這一項還在，等下次改規則時拿掉（[#992](https://github.com/iamreal-tw/iamreal/issues/992)）。**資料網域多一個目錄時，要加進這條規則的排除**
- **網站上跑 Worker 的路徑不能用和資料網域相同的前綴**：規則不分主機，排除了資料網域的目錄，網站上同一個前綴的路徑也不算進次數，只剩 Worker 裡照 IP 的那一層，而那一層擋不住每次開新連線的來源（上面「這個綁定的性質」）。所以島民證明頁的卡面圖、縮圖和小卡的圖在網站的 `/face-img/`，不在 `/faces/`（[#810](https://github.com/iamreal-tw/iamreal/issues/810)）。現在網站上有名字的路徑都不在這些前綴底下（「所有島民證明」頁是 `/proof-log`、意見回饋頁是 `/feedback`，都沒有斜線，照樣算）；網站上這些前綴底下的任何路徑，`GET` 和 `HEAD` 都是「找不到」的頁面（`404`）：跑 Worker、不讀證明紀錄的物件和儲存桶，只算在 Worker 裡照 IP 的「頁面」那一類（其他方法回 `405`，不算）。網站要加跑 Worker 的路徑時，先對照上面資料網域的目錄排除
- **同一個 zone 的其他網域也落在這些前綴底下**：app 網域除了 `/.well-known/` 以外的每個路徑都回同一頁（測試網站是沒裝 app 時的那一頁，正式網站是 `404`，[app 網域](app-domain.md#app-網域)），所以 `/faces/…`、`/crl/…` 這類路徑也跑 Worker；那一頁不讀證明紀錄的物件和儲存桶，但 app 網域沒有 Worker 裡照 IP 的那一層，落在這些前綴底下的請求兩層都不算。管理後台的網域先檢查 Cloudflare Access 的登入，沒有登入的請求回 `403`。之後同一個 zone 再加跑 Worker 的網域（例如 ADR-0043 的設計師後台）時，也先對照這份排除
- **Static Assets 的檔排除**：`/proof` 和它底下的檔、`/pages.css`、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、`/fonts/`、`/favicon.ico`、`/og-image.png`。`site/` 多一個不跑 Worker 的檔時（[Static Assets](pages-and-files.md#static-assets)），也加進排除，不然那個檔的請求也算進這條規則的次數。`/more.js`（[#1027](https://github.com/iamreal-tw/iamreal/issues/1027)）還沒加進去，等 [#992](https://github.com/iamreal-tw/iamreal/issues/992) 一起改
- 照什麼算：IP，完整的位址（Free 方案只能照 IP；IPv6 的 /64 由 Worker 那一層管）
- 上限：**每 10 秒 100 次**；動作 Block，擋 10 秒（Free 方案的選項）
- **為什麼是 100**：Worker 裡六類的上限合起來約每分鐘 690 次，約每 10 秒 115 次。這條規則是唯一擋得住每次開新連線的洪水的一層（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)），訂得比 Worker 寬很多就等於沒有作用；訂在 Worker 合起來的上限附近：在一分鐘裡平均送、照 Worker 的上限走的來源，不會先被它擋下；一下子送完一分鐘份量的（例如頁面那一類一分鐘 300 次的一半以上擠在 10 秒裡）會先被它擋 10 秒，因為 Worker 的上限是每 60 秒算的。代價：很多人共用一個 IPv4（電信業者的 NAT）時，一起被擋 10 秒；Worker 裡照 IP 的上限本來就有同樣的情形。上線後看 Security → Events 的量再調（[#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測也會給數字）。（原本寫的是「訂得比 Worker 裡各類的上限合起來寬很多」，那時以為 Worker 那一層擋得住單一來源的洪水。）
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
   - **這個 Worker 沒有用 Workers Cache**：`wrangler.jsonc` 沒有 `cache`。Cache API 只有每一張島民證明的預覽圖用到，存的是畫好的圖，不是頁面（[每一張島民證明的預覽圖](pages-and-files.md#每一張島民證明的預覽圖)，2026-12-01 補）。#423 量到會跑到 Worker 的路徑回應沒有 `cf-cache-status`；文件也寫「Cloudflare Workers runs before the Cloudflare cache」（[計價](https://developers.cloudflare.com/workers/platform/pricing/)）。所以頁面的 `Cache-Control: public, max-age=60`（[頁面和檔案](pages-and-files.md#頁面和檔案)「快取」）只對瀏覽器和中間的代理有用，每一個跑到 Worker 的頁面請求都跑一次 Worker。要不要打開 Workers Cache 在 [#472](https://github.com/iamreal-tw/iamreal/issues/472)。
   - 快取命中時 WAF 還跑不跑：文件寫 WAF 的各階段在請求進來時依序跑（[feature interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)），沒有直接寫它和 Workers Cache 誰先；這個網站沒有打開 Workers Cache，沒有量過。
3. **Rate Limiting binding 的計數器存在哪裡、留多久**：每台機器各一份，一分鐘內各台之間看不出同步（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。

**上線後要看的**：各類被擋的量（Security → Events、Cloudflare 的分析），WAF 和 Worker 的起始值要不要調（[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。
