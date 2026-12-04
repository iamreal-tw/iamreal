---
status: accepted
---

# 限流分三層，被打時過卡先讓路

> 補充：Worker 裡分開算的請求多一種，使用統計（ADR-0032）。
>
> 補充（2026-11-26，[#418](https://github.com/iamreal-tw/iamreal/issues/418)）：再多一種，公開的讀取（`GET /api/v1/config`、`fingerprint`、`rebuild`），三個合起來算。後兩個每次都問 Durable Object；`config` 不問，放在這一類是因為它同樣是誰都能隨時問的讀取。
>
> 補充（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）：Rate Limiting binding 在 Cloudflare 上的計數器是每台機器各一份，不是每個機房一份。在測試網站量到：同一條連線送 50 次，從第 30 次起被擋；每次開新連線送 100 次，一次都沒擋。照 IP 的上限因此只擋得住在同一條連線上連發的來源，每次開新連線的來源要靠第二層的 WAF 規則；全站的總量上限改用一個 Durable Object 來數。
>
> 補充（2026-11-29）：再多一種，送出回饋（ADR-0041）。另外有全站每天收的份數上限，數的是存下來的回饋，不是請求。

會打到 Durable Object 的請求，由三層限流擋：Cloudflare 自動的 DDoS 防護、一條 WAF 的限流規則、Worker 裡的 Rate Limiting binding。請求多到撐不住時，先放掉過卡，留住訪客的頁面；全站的總量上限擋在「開始過卡」，持卡人在插卡之前就知道現在人太多。

ADR-0023 讓讀取和寫入擠在同一個 Durable Object：題目、卡片現況、送出不能快取，訪客的頁面在網址每個都不同時快取幫不上。（2026-11-27 補，[#423](https://github.com/iamreal-tw/iamreal/issues/423)：訪客的頁面現在在 Cloudflare 上沒有快取。這個 Worker 沒有打開 Workers Cache，會跑到 Worker 的路徑回應沒有 `cf-cache-status`，每個頁面請求都跑一次 Worker。要不要打開見 [#472](https://github.com/iamreal-tw/iamreal/issues/472)。）一個 Durable Object 的軟上限是每秒 1,000 個請求，做的事越多越低（[limits](https://developers.cloudflare.com/durable-objects/platform/limits/)、[rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)）；用量估計的頁面尖峰也是每秒 1,000 個（[用量估計](https://github.com/iamreal-tw/iamreal/issues/2)）。

## 誰先讓路

用量估計定的是：訪客看島民證明、查詢頁一個月停不超過 1 小時；過卡可以停，最長 24 小時。所以**頁面優先，過卡先讓路**。已經接受的紀錄不受影響：Durable Object 寫完才回應（ADR-0023）。

這裡的頁面優先，指的是過卡的負擔不拖垮頁面。攻擊者輪著打每一張真的島民證明時，頁面和過卡會一起倒：短編號從公開的證明紀錄就拿得到，每一頁都是一次快取沒命中，照 IP 的上限也擋不住很多 IP。那時的做法在下面「緊急時的挑戰頁」和 Consequences。

## 三層

1. **Cloudflare 自動的 DDoS 防護**：每個方案都開著，不用設定。
2. **一條 WAF 的限流規則**，當外層：整個 zone 裡，Static Assets 直接送的檔和資料網域的目錄以外的路徑（也就是會跑到 Worker 的）合起來，只照 IP 算，上限訂在 Worker 裡各類合起來的上限附近。（2026-11-27 改，[#423](https://github.com/iamreal-tw/iamreal/issues/423)：Free 方案的限流規則只能比對路徑，沒有主機名稱，所以規則套在整個 zone，資料網域的目錄要另外排除；每次開新連線的來源只有這一層擋得住（[#466](https://github.com/iamreal-tw/iamreal/issues/466)），上限寬鬆就擋不了什麼，測試網站的起始值是每 10 秒 100 次。原本寫的是「會打到 Durable Object 的路徑合起來，只照 IP 算，上限寬鬆」。）被 WAF 擋下的請求不再往下處理，Worker 的請求數也不算它（[feature interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)、[Workers metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)）。
3. **Worker 裡的 Rate Limiting binding**（[文件](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)），做 WAF 在這個方案做不到的兩件事：
   - **四種請求分開算**：題目、卡片現況、送出、頁面（每一個跑到 Worker 的；2026-11-27 改，[#423](https://github.com/iamreal-tw/iamreal/issues/423)：頁面現在沒有快取，見 [#472](https://github.com/iamreal-tw/iamreal/issues/472)；原本寫的是「只算沒命中快取、跑到 Worker 的」）。一次過卡只用約 4 個請求，看頁面的次數多得多，不放在同一個桶子裡。
   - **IPv4 照單一位址，IPv6 照 /64 前綴算。** 一台機器通常分到一整段 /64；WAF 的限流規則照完整的位址算（[`ip.src`](https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/ip.src/)），等於沒有上限。

   計次的鍵由一個函式產生，現在是請求的種類加上 IP。之後的查詢介面發金鑰時，帶金鑰的請求改用金鑰當鍵。

   binding 的計數器在每台機器各一份：擋得住在同一條連線上連發的來源，擋不住每次開新連線的來源，那種要靠第二層（2026-11-27 補，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。

每一種的上限是共用 IP 的家庭或辦公室也用不完的量：擋的是單一來源的大量請求，不是擋人。

## 全站的總量上限

照 IP 算的上限擋不住很多 IP 一起來，所以另外有一個不照 IP 的上限：**全站每分鐘開始過卡的次數**。

- **擋在 `GET /api/v1/config`。** 過卡的頁面在持卡人按下「開始」之後、讀卡之前先要設定（平台表、清冊可以多舊）；這個請求由 Worker 回答，不經過 Durable Object，擋在這裡不增加它的負擔。算的只有持卡人按下「開始」時送的那一次：它帶一個記號（`GET /api/v1/config?start`）。其他時候問的 `config`（頁面一打開、網頁讀卡時、app 的主畫面每次打開時）不帶記號，只受照 IP 的上限（2026-11-26 補，[#32](https://github.com/iamreal-tw/iamreal/issues/32)：寫這一段時一次過卡只問一次 `config`，現在網頁版問兩次，app 的主畫面也會問，不分開的話，總量算的就不是開始過卡的人數）。
- 被擋的人在插卡之前看到「現在人太多，請稍後再來」。
- 通過的人照常往下做。過卡途中 Durable Object 撐不住時，照下一節。
- 數開始過卡的是一個專用的 Durable Object，整個網站只有一份，不分機房。它只在開始過卡時被問一次，量小；它不是證明紀錄的物件，也不是收使用統計的物件，那兩個撐不住時，開始過卡不受影響。（2026-11-27 改，[#466](https://github.com/iamreal-tw/iamreal/issues/466)；原本寫的是「Rate Limiting binding 是每個 Cloudflare 機房分開算的近似值；台灣的連線大多進同一個機房，實際上接近全站的量。」binding 的計數器實際上是每台機器各一份，同一個機房裡的請求分散到很多台時，每一台都各自放行到上限。）

## Durable Object 撐不住時

Durable Object 回 `overloaded` 時（文件說這個錯誤不要重試，[error handling](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)）：

- 過卡的介面回 `503`，畫面和被限流的相同。
- 頁面回一頁「現在人太多」的 HTML，附 `Retry-After`。

## 不碰 Durable Object 就能回答的先回答

- **格式不對的網址直接 `404`**：短編號照 ADR-0020 的讀法換算之後（不分大小寫，`O` 讀成 `0`，`I` 和 `L` 讀成 `1`）不是 10 個 Crockford base32 字元、帳號不合平台的格式，Worker 不問 Durable Object。
- **查不到的頁面和查得到的一樣快取 60 秒。** 回應自己帶 `Cache-Control`；沒帶時，Workers 的快取把 `404` 放 3 分鐘（[Workers cache](https://developers.cloudflare.com/workers/cache/configuration/)）。（2026-11-27 補，[#423](https://github.com/iamreal-tw/iamreal/issues/423)：這個 Worker 沒有打開 Workers Cache，Cloudflare 上 Worker 的回應現在沒有快取，這個標頭只對瀏覽器和中間的代理有用；要不要打開見 [#472](https://github.com/iamreal-tw/iamreal/issues/472)。）

## 被擋的人看到什麼

- **介面**：`429` `rate_limited`，附 `Retry-After`。題目、卡片現況、送出被擋時，過卡的頁面都顯示「送不出去」和「再試一次」，重試不必重新插卡。
- **頁面**：一頁 `429` 的 HTML，一句不用技術用語的說明：這個網路送出的請求太多，請過一分鐘再試。不提 IP。
- 文字在 `design/copy/`。

## 緊急時的挑戰頁

限流和總量上限都開著，頁面還是撐不住時，維護者手動打開 Cloudflare 的挑戰頁，事後關掉，並公告開了多久。

- **事先做好**：一條 WAF 的自訂規則，動作是 Managed Challenge，平時關著。不用整站的 I'm Under Attack 模式。
- **只套在訪客的頁面**（首頁、島民證明、查詢頁、證明紀錄頁）。不套在 `/api/`、`/proof` 的檔案、證明紀錄和清冊的下載：挑戰頁回的是一整頁 HTML，頁面裡的 `fetch()` 會直接失敗（[challenge pages](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/)），過卡、獨立驗證的工具和之後的擴充功能都會壞。
- **對外照實寫**：通過檢查後 Cloudflare 放一個 `cf_clearance` cookie，預設 30 分鐘後失效，只用來記得通過了檢查（[challenge passage](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/challenge-passage/)、[Cloudflare cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/)）；這段時間用程式讀頁面會被擋，請改下載紀錄檔案。平常不放任何 cookie 的說法不變。

## 連線紀錄

被限流擋下的 `429` **不記連線紀錄**，什麼都不寫。連線紀錄只記被伺服器算了一次的送出一筆（ADR-0022）；被擋的請求在讀內文、問 Durable Object 之前就回答了，沒有被算，也不算進題目的 5 次。被打時量大的就是這一種，記了，紀錄的量就由送請求的人決定。Durable Object 撐不住時的 `503` 照同一條：還沒被算就撐不住的不記；算了一次之後才撐不住的那一筆，是沒有成功的送出，照 ADR-0022 記。被 WAF 擋下的請求不會跑到 Worker，只在 Cloudflare 的 Security Events。（2026-11-26 改，[#418](https://github.com/iamreal-tw/iamreal/issues/418)；原本寫的是「補充 ADR-0022：被限流擋下的 `429`、Durable Object 撐不住時的 `503` 不記內文，只記一般的欄位（請求編號、時間、介面、結果、錯誤代碼、IP、國家代碼、網路業者的編號）」，那是連線紀錄每個請求都記的時候。）

## 數字

每一種的上限、WAF 外層規則的上限、全站的總量上限都是推估的起始值，放在設定裡，照量測和 Cloudflare 的分析裡被擋的量調整（2026-11-26 改；原本寫的是「照連線紀錄裡被擋的量調整」，被擋的請求現在不進連線紀錄）。調整不寫 ADR。

理由：

- **能用 Cloudflare 的就用。** 擋大量的惡意流量是 Cloudflare 的專業；自己寫的只有它在這個方案做不到的部分（分種類、IPv6 的 /64、總量上限）。分種類和 IPv6 的 /64 用它的 binding；總量上限要整個網站只有一份計數器，binding 給不了，用一個 Durable Object（2026-11-27 改，[#466](https://github.com/iamreal-tw/iamreal/issues/466)；原本寫的是「而且用的也是它的 binding」）。
- **一條 WAF 規則就夠當外層。** Free 方案只有 1 條限流規則、計算期間 10 秒（[rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)）；細的分法放在 Worker，不必為了規則的數量換方案。
- **總量上限擋在開始，不擋在題目。** 題目在第一次簽章之後才要，擋在那裡，持卡人已經插卡、輸入過 PIN 才失敗。

## Considered Options

- **只用 WAF 的規則**：每個方案都只能照完整的 IP 算，IPv6 擋不住；Free 方案只有一條規則，分不了種類。
- **只在 Worker 裡做**：被擋的請求每個都跑一次 Worker；單一來源的大量請求，在 WAF 擋最省。
- **只照 IP，不分種類**：一個上限要同時容得下看很多頁面的人和偶爾過卡的人，對過卡的請求太鬆。
- **全站的總量上限擋在題目**：頁面不用改請求的順序；被擋的人已經插卡、輸入過 PIN。
- **不設總量上限，只靠 Durable Object 自己回 `overloaded`**：撐不住時頁面和過卡一起失敗，沒有誰先讓路。
- **總量上限用 Rate Limiting binding，整個網站一個鍵**（2026-11-26 到 11-27 用過）：binding 的計數器每台機器各一份，總量實際上是上限乘上收到請求的機器數；測試網站上 2 秒內 80 次開始過卡全部放行，上限是 60（[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。
- **總量上限放在收使用統計的物件**（ADR-0032；2026-11-27 補，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）：使用統計只受照 IP 的上限，很多網路一起送使用統計就可能讓那個物件撐不住，開始過卡不該跟著停。
- **照 IP 的上限也搬進 Durable Object**（2026-11-27 補，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）：算得準，IPv6 的 /64 也有，但每個 API 請求都多問一次 Durable Object，限流本來就是為了減少 Durable Object 的負擔。
- **整站的 I'm Under Attack 模式**：過卡的介面、下載、程式化的讀取全部一起擋。
- **被擋的請求也記內文**：被打時量大，內文對查問題沒有用。

## Consequences

- **過卡的頁面改請求的順序**：`GET /api/v1/config` 移到按下「開始」之後、讀卡之前；它的 `503` 在讀卡之前顯示「現在人太多」。`docs/api/card-proof.md` 在 `config`、`card-state` 加上 `429`、`503`，每個 `429` 附 `Retry-After`。
- **通過開始那一關的人，之後仍可能遇到 Durable Object 撐不住。** 那時已經插過卡；畫面讓他重試，不必重新開始。
- **隱私權說明加挑戰頁的那一段**，和平常不放 cookie 的說法放在一起。
- **查過的和還沒量的**（2026-11-27 改，[#423](https://github.com/iamreal-tw/iamreal/issues/423)；文件是那天讀的）：WAF 的限流規則連快取命中的請求一起算：Free 方案沒有排除快取的選項（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability)、[parameters](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/#also-apply-rate-limiting-to-cached-assets)），而這個網站會跑到 Worker 的路徑前面本來就沒有快取。Workers 的快取，Workers Cache 和 Cache API，Free 和付費的方案都能用：Workers Cache 文件沒有列方案的限制，Cache API 每個請求能呼叫的次數 Free 50、付費 1,000；Workers Cache 命中的請求也照請求計價，連平常免費的 Static Assets 的請求也算（[Workers Cache](https://developers.cloudflare.com/workers/cache/)、[pricing](https://developers.cloudflare.com/workers/platform/pricing/)、[limits](https://developers.cloudflare.com/workers/platform/limits/#cache-api-limits)）。快取命中時 WAF 還跑不跑，文件沒有直接寫；這個網站沒有打開 Workers Cache（要不要打開見 [#472](https://github.com/iamreal-tw/iamreal/issues/472)），沒有量過。原本寫的是「還沒查到、要在測試網站上看的：WAF 的限流規則會不會連快取命中的請求一起算（所以外層的上限訂得比 Worker 寬很多）；Workers 的快取哪些方案能用、快取命中時 WAF 還跑不跑。（2026-11-27 改，[#466](https://github.com/iamreal-tw/iamreal/issues/466)：原本還列了『Rate Limiting binding 的計數器存在哪裡、留多久』，量到的是每台機器各一份，見上面的補充。）」
- **每次開新連線的單一來源，只有 WAF 那一條規則擋得住**（2026-11-27 補，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）：那條規則上線前一定要設好，它的上限就是這種洪水能送多少（2026-11-27 改，[#423](https://github.com/iamreal-tw/iamreal/issues/423)：測試網站設好了，起始值見上面第 2 點；原本寫的是「上面寫的『上限寬鬆』也要重新定」）。它照完整的 IP 算，IPv6 換 /64 裡的位址又每次開新連線的來源，兩層都擋不住；被打時先看 Cloudflare 的分析，再決定要不要把照 IP 的上限也搬進 Durable Object。
- **頁面真的被輪著打時**，先打開挑戰頁，再把頁面的資料搬出 Durable Object；搬到 KV 還是 D1（ADR-0023 寫的是 D1），到時候再定，資料都從紀錄重建得出來。讀取量量出來撐不到尖峰時也一樣。為了改得快，施工時頁面讀資料經過一個換得掉的介面。這一份的三層不變。
- **挑戰頁開著的期間**，訪客要先過一次檢查；平台抓連結預覽的程式過不了，那段時間貼出去的島民證明連結可能沒有預覽。
- 查詢介面的金鑰怎麼申請、額度多少，跟查詢介面一起定。
