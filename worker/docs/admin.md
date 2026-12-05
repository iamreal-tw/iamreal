## 管理後台

管理後台是維護者看回饋、標記處理狀態的地方（ADR-0041「管理後台」，[#612](https://github.com/iamreal-tw/iamreal/issues/612)）。程式在 [`src/admin/`](../src/admin)，測試在 [`test/admin.test.ts`](../test/admin.test.ts)。能進入管理後台的身分有兩種：維護者用一次性密碼登入，維護者電腦上的 AI 用 service token 進入（[AI 用 service token 進來](#ai-用-service-token-進來)，[#614](https://github.com/iamreal-tw/iamreal/issues/614)）；AI 能做的事比維護者少。它現在管回饋、卡面和停止、恢復收過卡，首頁是總覽（[#931](https://github.com/iamreal-tw/iamreal/issues/931)）。Cloudflare 上先設好的項目和施工前查清楚的事，寫在下面從[Cloudflare 上設了什麼](#cloudflare-上設了什麼)起的幾節（[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。

### 外框

每一頁都在同一個外框裡（[`src/admin/frame.ts`](../src/admin/frame.ts)，[#932](https://github.com/iamreal-tw/iamreal/issues/932)）：側欄和內容。「找不到」和操作被拒絕的頁也是。視窗窄於 760 像素時，側欄變成頁面上方的一排，放不下時那一排自己左右捲。側欄標出現在這一頁屬於哪一項，依路徑決定。六項是：

| 項目 | 連到 | 帶的東西 |
|---|---|---|
| 總覽 | `/admin/` | |
| 回饋 | `/admin/feedback` | 「新的」有幾份；沒有時不顯示 |
| 審核 | 設計師後台自己網域上的 `/admin/`（測試網站是 `https://test-studio.iamreal.tw/admin/`；ADR-0043「審核頁」） | 還沒有數字（[#937](https://github.com/iamreal-tw/iamreal/issues/937)） |
| 卡面 | `/admin/faces` | |
| 分類和排列 | `/admin/face-settings` | |
| 過卡 | `/admin/card-proofs` | 管理後台的開關或設定值停止收過卡時，寫「停止中」 |

「審核」只是一個連結：審核頁在另一個 Worker、另一個 Access 應用程式後面，這個 Worker 不向它要任何東西，也讀不到那裡的資料（`studio/README.md`「審核頁」）。

每一頁都要列一次回饋的前綴、問一次開關的物件，才寫得出側欄上的兩樣。其中一樣讀不到時，那一項寫「讀不到」，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"feedback_list",…}` 或 `"where":"card_proofs_switch"`，頁面照常，總覽也是：儲存桶壞掉時，維護者仍然停得了收過卡。回饋的清單和單一份回饋讀不到時回 `500`，也是同一個外框裡的一頁。

總覽（`GET /admin/`）有四格和一張表。四格是新的回饋幾份、待審的作品、待核准的註冊（這兩格先只連到審核頁），和收過卡是照常還是停止。停止時那一格是紅色，寫出理由：管理後台的開關停止時，寫維護者當時寫的那一句，它和開關的狀態一起存在 Durable Object 裡；從設定值停止的沒有理由，寫明是設定值。開關如果是在 #932 部署之前停止的，物件裡沒有理由，那一格請人看公開檔的最後一行。表列出「新的」和「待處理」的回饋，「新的」全部在前、「待處理」在後，各自最近收到的在前，最多 50 份；超過時下面有連到清單的連結。每一列和清單的相同（[清單和單一則](#清單和單一則)），只是沒有勾選框。

### 清單和單一則

維護者在清單和總覽上直接處理回饋（[#933](https://github.com/iamreal-tw/iamreal/issues/933)）。

- **每一列**：處理狀態、內文的前 80 個字、收到的時間、客戶端、截圖幾張、有沒有留 email（地址只在單一則的頁面）、issue 編號、已回覆、還有幾天刪除
- **標狀態**：每一列有「不處理」「待處理」「處理完」三個按鈕，現在的狀態那一個按不下去。按了只改狀態，issue 編號和已回覆照原樣；回到原來的篩選和那一頁，從總覽標的回到總覽，上面寫剛才標了幾份
- **勾選多份**：清單的每一列有一個勾選框，「把勾選的標成不處理」一次全部標。一次最多 50 份，就是清單的一頁。已經不在的跳過，其餘照做，回到清單時寫幾份標了、幾份找不到
- **單一則**：從哪個篩選（或總覽）點進來，網址就帶著它（`?show=`），「上一則」「下一則」照那裡的順序。存下處理狀態之後到下一則，沒有下一則就回到那個篩選。順序寫在 [`src/admin/views.ts`](../src/admin/views.ts)
- **名稱**：單一則的頁面寫出這一份的名稱，點一下全選，複製給電腦上的 AI。全選是樣式表的 `user-select: all`，頁面上沒有程式

管理後台的頁面上，時間都是台灣時間，頁面上寫明（[`src/admin/time.ts`](../src/admin/time.ts)）。回饋的名稱、路徑、公開檔和給 AI 的 JSON 照舊是 UTC。

### 網域和登入

- **網域**：測試網站的管理後台在 `test-admin.iamreal.tw`，寫在 `wrangler.jsonc` 的 `vars.ADMIN.host`。請求的主機是它時，Worker 在看路徑之前就把請求交給 `src/admin/`，`/api/` 也一樣：Worker 在這個網域上只回答管理後台。Static Assets 的檔案（`wrangler.jsonc` 的 `run_worker_first` 排除的那些：`/pages.css`、`/fonts/…`、`/proof` 等）在這個網域上照樣由 Cloudflare 直接送、不跑 Worker，前面只有 Access 擋著，和 [app 網域](app-domain.md#照主機分流)的情形相同。所以 `site/_headers` 有一條只套用在這個網域的規則（`https://test-admin.iamreal.tw/*`，`src/headers.ts` 的 `ADMIN_SITE_FILE_HEADERS`）：這些檔案在這裡多帶一個 `Content-Security-Policy: sandbox`；檔案原本帶的 `Content-Security-Policy` 和這個 `sandbox`，瀏覽器會同時套用。在這個網域上打開過卡頁面這類帶程式的頁面時，頁面裡的程式不會執行，頁面的來源也不是管理後台的來源。所以在管理後台的網域上，Worker 和 Static Assets 送出的頁面都不執行程式，這些頁面不能借用維護者的登入讀取回饋或執行管理後台的操作；Cloudflare 自己的 `/cdn-cgi/` 頁面和瀏覽器的擴充功能不在這個範圍內。這條規則的效果是在本機的 workerd 裡看到的（`test/admin.test.ts`）；Cloudflare 上還沒看過，第一次部署後要看（[部署後的確認](app-domain.md#部署後的確認)）。部署前的檢查（`scripts/deploy-build-checks.ts` 的 `checkAdmins`）核對 `vars.ADMIN.host` 是 `src/headers.ts` 的 `ADMIN_HOSTS`，也就是這條規則寫的網域。其他網域（`test.iamreal.tw`、app 網域、本機的 `localhost`）上，`/admin` 和 `/admin/` 底下的每一條路徑都回 `404`，帶維護者的 JWT 也一樣；`/` 照舊是那個網域自己的頁面。
- **登入**：Cloudflare Access 擋在前面，維護者用 email 收一次性密碼登入，AI 帶上 service token 的兩個標頭通過驗證（下面[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過之後，以 `Cf-Access-Jwt-Assertion` 標頭把 JWT 傳給 Worker；AI 的請求是不是也這樣，要部署 #614 之後才看得到（[AI 用 service token 進來](#ai-用-service-token-進來)「部署後的確認」）。
- **Worker 自己再驗一次 JWT**（[`src/access-jwt.ts`](../src/access-jwt.ts)，由 [`src/admin/access.ts`](../src/admin/access.ts) 接上這個 Worker 的時鐘和拿金鑰的方法；設計師後台的審核頁用同一個檔驗它自己的 Access 應用程式，`studio/README.md`「審核頁」；照 [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)，2026-11-29 讀的）：
  - 標頭的 `alg` 是 `RS256`，有 `kid`；簽章用團隊網域公布的、和 `kid` 對應的金鑰驗證得過
  - `iss` 是團隊網域，`aud` 含應用程式的 AUD，`exp` 在現在之後；有 `nbf` 的話，`nbf` 不在現在之後
  - JWT 屬於兩種身分之一（[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)）：維護者的 JWT 有 `email` 和 `sub`，兩者都不是空的，而且沒有 `common_name`；AI 的 JWT 有不是空的 `common_name`（service token 的 Client ID），`sub` 是空字串，而且沒有 `email`。兩種都不是，或同時帶有兩種身分的欄位時，都回 `403`
- **金鑰不寫在程式裡**：Worker 從 `<團隊網域>/cdn-cgi/access/certs` 讀，照 `kid` 找出對應的金鑰；讀到的金鑰保存在記憶體裡一小時。JWT 的 `kid` 不在記憶體裡的金鑰之中時重讀一次，但一分鐘內最多重讀一次：亂填 `kid` 的請求不能讓 Worker 每次都向團隊網域重讀金鑰。重讀失敗時沿用記憶體裡的金鑰，但從讀到起最多沿用一天，超過一天就當作一把都沒有；一把都沒有時回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"access_keys",…}`。
- **團隊網域和 AUD 寫在設定裡**：`vars.ADMIN.team_domain`、`vars.ADMIN.aud`，值見下面[設定 `ADMIN` 裡的團隊網域和 AUD](#設定-admin-裡的團隊網域和-aud)。團隊網域只能是 `https://<名稱>.cloudflareaccess.com` 這種形式。設定格式不對時，管理後台的每個請求回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"settings"}`；網站照常。

### 每個請求怎麼檢查

Worker 收到的每個請求，不論路徑是什麼，都照這個順序檢查：

1. 設定 `ADMIN` 的格式對，否則回 `500`
2. JWT 驗證得過，是維護者或 AI 的，否則回 `403`
3. 方法和路徑在下面的表上，否則回 `404`
4. 請求的身分列在表上這一條的「誰可以」裡，否則回 `403`
5. 會改動資料的動作（表上的 `POST`），Worker 不接受別的網站送來的請求，回 `403`：瀏覽器送了 `Sec-Fetch-Site` 的話要是 `same-origin`，送了 `Origin` 的話要是請求自己的來源（主機就是管理後台的網域），帶 `Origin: null` 的請求也不接受。維護者的請求兩個標頭都沒帶時，Worker 也不接受：別的網站不能借維護者瀏覽器裡的登入替他按按鈕。這兩個標頭由送出請求的一方填寫，這道檢查擋的是別的網站讓瀏覽器送出的請求；手上有維護者 `CF_Authorization` cookie 的命令列程式自己填上管理後台的 `Origin`，Worker 一樣接受。AI 的請求兩個標頭都沒帶時，Worker 接受，理由見[為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin](#為什麼-ai-的請求可以不帶-sec-fetch-site-和-origin)。`test/admin.test.ts` 自己填這兩個標頭送出請求；瀏覽器自己填這兩個標頭時 Worker 是否接受，由 `web/` 的 `pnpm test:worker` 在無頭的 Chrome 裡按「存下」和「刪除」檢查（[`web/test/worker-admin.ts`](../../web/test/worker-admin.ts)）。

Worker 不替管理後台的請求寫連線紀錄，管理後台的頁面不送使用統計，這些請求也不計入 Worker 裡照 IP 的上限：前面有 Access，Worker 只回答驗得過的維護者和 AI。整個 zone 的 WAF 限流規則照樣算（[維護者的說明](rate-limits.md#維護者的說明)）。

### 路徑

[`src/admin/routes.ts`](../src/admin/routes.ts) 的 `ADMIN_ROUTES` 是唯一的一張表，Worker 只照它回答；每一條標了誰可以用（`who`），回答在 [`src/admin/index.ts`](../src/admin/index.ts) 的 `ANSWERS`，一條一個。測試照這張表逐條檢查：沒有有效的 JWT、送到其他網域時都被拒絕，會改動資料的路徑從別的網站送來時也被拒絕，AI 不能用的路徑由 AI 送出時也被拒絕。表上多一條、測試沒有跟著列，測試就失敗。

下表的「回什麼」是給維護者的回答。對維護者，`404`、`400`、`403`（別的網站送來的表單）、`500` 也是一頁，在同一個外框裡，寫出了什麼事；JWT 驗不過的 `403` 和設定不對的 `500` 還不知道是誰，是一行文字。AI 收到的回答見[AI 用 service token 進來](#ai-用-service-token-進來)。

| 方法和路徑 | 誰可以 | 回什麼 |
|---|---|---|
| `GET /` | 維護者、AI | `303`，轉到 `/admin/` |
| `GET /admin/` | 維護者、AI | 總覽（[外框](#外框)）。回饋的清單原本在這裡：帶 `?show=` 或 `?after=` 的網址 `303` 轉到 `/admin/feedback`，帶同樣的參數。AI 一律轉到 `/admin/feedback`：總覽是給人看的一頁，AI 讀的是清單 |
| `GET /admin/admin.css` | 維護者、AI | 管理後台的樣式表 |
| `GET /admin/feedback` | 維護者、AI | 回饋的清單。預設列「新的」和「待處理」（`open`），`?show=` 換篩選：`open`、`new`、`pending`、`wontfix`、`done`、`all`。較舊的回饋排在前面，一頁 50 份，`?after=<名稱>` 是下一頁。每一列寫什麼、有哪些按鈕，見[清單和單一則](#清單和單一則)。`state`、`marked`、`missing` 是剛才標了什麼，標狀態的路徑轉回來時帶的 |
| `GET /admin/feedback/<名稱>` | 維護者、AI | 一份回饋：內文、email、裝置欄位、截圖、處理狀態，改處理狀態的表單，提早刪除的按鈕；寫明哪一天刪除、還有幾天。`?show=` 是從哪裡點進來的：清單的篩選，或總覽（`overview`）；「上一則」「下一則」照它的順序。回饋已經不在、`show` 不是其中一個時回 `404` |
| `GET /admin/feedback/<名稱>/screenshots/<n>` | 維護者 | 那一份回饋的第 `n` 張截圖（1 到 3），收到時的位元組。`Content-Type` 照物件的名稱是 `image/png` 或 `image/jpeg`，不看物件自己寫的型別；加上每個回應都有的 `X-Content-Type-Options: nosniff`，瀏覽器只會把它當成圖片。回饋或那一張不在時回 `404`。AI 無法取得截圖：截圖裡可以放人看不出來、模型讀得到的字（ADR-0041） |
| `POST /admin/feedback/<名稱>/state` | 維護者、AI | 改處理狀態：`state`（`new`、`pending`、`wontfix`、`done`）、`issues`（用逗號或空白隔開的 issue 編號，可以加 `#`，最多 20 個）、`replied`（勾了是 `yes`）；`show` 和上一頁的 `?show=` 相同。存下之後 `303` 到那裡的下一則，沒有下一則就回到那裡；格式不對回 `400`，什麼都不寫 |
| `POST /admin/feedback/<名稱>/delete` | 維護者 | 提早刪除：`confirm` 要是 `yes`（頁面上要先勾選）。刪掉回饋、它的處理狀態和截圖之後 `303` 回到清單 |
| `POST /admin/feedback/state` | 維護者、AI | 改一份或多份的處理狀態，別的都不動：`name`（一個或多個，最多 50 個）、`state`（`new`、`pending`、`wontfix`、`done`）；`show`、`after` 是從哪個篩選的哪一頁送出的，或總覽（`overview`）。不在的名稱跳過，其餘照做，`303` 回到那裡，網址帶標了幾份、幾份找不到。沒有名稱、超過 50 個、其他欄位格式不對回 `400`，什麼都不寫 |
| `GET /admin/card-proofs` | 維護者 | 過卡：管理後台的開關和設定值 `CARD_PROOFS_PAUSED` 現在的狀態、公開檔的檔名，和改管理後台開關的表單（[管理後台的開關和公開檔](pause-and-resume.md#管理後台的開關和公開檔)）。AI 不能停止、恢復收過卡（ADR-0041 的權限表），這一頁也只給維護者 |
| `POST /admin/card-proofs/pause` | 維護者 | 停止收過卡：`reason`（1 到 200 個字元，不能只有空白）、`pause_reason`（`maintenance` 或 `proof_untrusted`，省略時是 `maintenance`）。先在公開檔加一行，再改開關，`303` 回到開關的頁面；欄位無效回 `400`、已經停止回 `409`，這兩種都不寫公開檔、不改開關；公開檔寫不進去回 `503`，開關不改（寫入逾時的情形見[管理後台的開關和公開檔](pause-and-resume.md#管理後台的開關和公開檔)） |
| `POST /admin/card-proofs/resume` | 維護者 | 恢復收過卡：和上一條相同，方向相反；已經是照常收過卡的時候回 `409` |
| `GET /admin/faces` | 維護者 | 卡面的清單（[卡面的清單](face-list.md#卡面的清單)）：上架過的每一張，寫名稱、代號、上架中或已下架、屬於哪些分類、設計師和系列，和上架時填的其他欄位；上架中的有到確認頁的「下架」，已下架的有「重新上架」。卡面的每一條路徑都只給維護者，AI 不能上架、下架或改設定 |
| `GET /admin/faces/list` | 維護者 | 上架一張卡面的表單。分成「上架後還能改」（只有分類）和「上架後不能改」（其他每一項和圖檔）兩段。授權預設選「只供島民證明使用」，選了別的，頁面再提醒一次上架後不能改 |
| `GET /admin/faces/<代號>/picture` | 維護者 | 那一張卡面的圖，寬 1200 像素的那一份，`image/png`。沒有這張卡面、或儲存桶裡沒有那一份時回 `404` |
| `GET /admin/faces/<代號>/thumbnail` | 維護者 | 同一張圖，寬 360 像素，每次從寬 1200 像素的那一份縮小。管理後台的頁面上放的是這一份。只回清單裡的卡面，其他回 `404`。它是管理後台唯一讓瀏覽器自己留著的回應（下面的標頭表） |
| `POST /admin/faces/list` | 維護者 | 上架一張卡面（`multipart/form-data`）：`picture`（圖檔）、`code`（留空時後端產生一個）、`name`、`credit`、`credit_url`、`ink`（`light`、`dark`）、`shade`（`yes`、`no`）、`licence`（`iamreal-only`、`repository`、`face-terms`）、`political`（`yes`、`no`）、`series`（系列的代號，留空是沒有系列）、`category`（一個以上）。`designer` 固定是 `official`。檢查通過、圖存好、公開的清單檔加了一行之後 `303` 回到清單；不合格回 `400`（代號用過回 `409`，圖檔太大回 `413`，儲存桶寫不進去回 `503`），什麼都不上架，回應是同一個表單：寫出是哪一項，文字、單選、勾選的欄位留著填過的值，圖檔要重新選（瀏覽器不讓頁面預先填檔案欄位）。圖檔在表單的最後一欄，所以圖檔大到整份表單不讀完時，前面的欄位還是讀得到 |
| `GET /admin/faces/<代號>/unlist` | 維護者 | 下架前的確認（[下架和預設的卡面](face-list.md#下架和預設的卡面)）：不改任何東西，頁面上的按鈕才下架。已經下架時 `303` 回到清單，沒有這張卡面回 `404` |
| `POST /admin/faces/<代號>/unlist` | 維護者 | 下架：先在公開的清單檔加一行，再改清單，`303` 回到清單。已經下架回 `409`，沒有這張卡面回 `404`，清單檔寫不進去回 `503` |
| `GET /admin/faces/<代號>/relist` | 維護者 | 重新上架前選分類，給不屬於任何分類的卡面：不改任何東西，頁面上的按鈕才上架。已經在架上、或還在某個分類裡時 `303` 回到清單，沒有這張卡面回 `404` |
| `POST /admin/faces/<代號>/relist` | 維護者 | 重新上架一張下架的卡面，欄位和圖照原來的：`category`（另外加進哪些分類，可以沒有；不屬於任何分類的卡面至少要一個）。先在公開的清單檔加一行，再改清單，`303` 回到清單。沒有分類、分類不在、或設計師的卡面帶「島民證明提供」回 `400`，已經在架上回 `409`，沒有這張卡面回 `404`，清單檔寫不進去回 `503` |
| `GET /admin/face-settings` | 維護者 | 分類和排列：每個分類一段，和「你的島民證明」那一排，各照順序列出裡面上架中的卡面（縮圖、名稱、代號），每一張有「往上」「往下」「拿掉」；下架的另外收在一處，只有「拿掉」；另有一份勾選清單把上架中、不在裡面的加進來；預設的卡面用單選；系列。除了新分類的代號，沒有要手打代號的欄位 |
| `POST /admin/face-settings/series` | 維護者 | 建立一個系列，或替系列改名（[設計師和系列](face-list.md#設計師和系列)）：`name`（1 到 40 個字）；`code` 留空是建立一個島民證明提供的系列（`designer` 是 `official`），代號由後端產生，已經有同名的就不再建立；帶現有系列的代號是替它改名。先在公開的清單檔加一行，再存進清單，`303` 回到「分類和排列」；名稱不對回 `400`，沒有這個系列回 `404`，清單檔寫不進去回 `503` |
| `POST /admin/face-settings/category/new` | 維護者 | 新增一個分類，排在最後：`code`（1 到 40 個小寫英文、數字、連字號，不能是 `popular`）、`name`（1 到 20 個字）。`303` 回到「分類和排列」的那一段；格式不對、代號已經有另一個名稱的分類用了，回 `400`，不存。以下各條都一樣：存下之後回到剛才按的那一段，不存時回 `400` 並說明原因 |
| `POST /admin/face-settings/category/name` | 維護者 | 替一個分類改名：`code`、`name`。沒有這個分類回 `400` |
| `POST /admin/face-settings/category/move` | 維護者 | 把一個分類往前或往後移一個：`code`，和 `before` 或 `after`（要越過的那一個分類的代號）。那一個已經不在旁邊時不動，一樣 `303` |
| `POST /admin/face-settings/category/remove` | 維護者 | 拿掉一個分類：`code`。有上架中的卡面只屬於它時回 `400` |
| `POST /admin/face-settings/faces/add` | 維護者 | 把卡面加在一個分類或那一排的最後：`category`（分類的代號；留空是「你的島民證明」那一排，以下兩條相同）、`face`（一個或多個代號）。代號不在清單裡、沒有這個分類、設計師的卡面要加進「島民證明提供」時回 `400`，一張都不加 |
| `POST /admin/face-settings/faces/move` | 維護者 | 把一張卡面往上或往下移一個：`category`、`face`，和 `before` 或 `after`（要越過的那一張上架中的卡面的代號）。那一張已經不在旁邊時不動，一樣 `303` |
| `POST /admin/face-settings/faces/drop` | 維護者 | 從一個分類或那一排拿掉一張卡面：`category`、`face`。上架中的卡面只屬於這個分類時回 `400` |
| `POST /admin/face-settings/default` | 維護者 | 設定預設的卡面：`face`，一個代號；空的是程式畫的那一張。沒有這一欄、或那張卡面已經下架時回 `400` |

`<名稱>` 是回饋的鍵去掉 `feedback/<日期>/` 和 `.json` 的部分：收到的時間和 16 位十六進位數字，例如 `2026-11-29T03:04:05Z-0123456789abcdef`。

「還有幾天刪除」從收到的時間加 90 天算：儲存桶的生命週期規則從物件建立的時間算（[回饋](feedback.md#回饋)），文件寫通常在期滿後 24 小時內刪除。這要儲存桶設了 `feedback-90-days` 規則之後才成立。

**Worker 的每個回應的標頭**（`src/headers.ts` 的 `ADMIN_HEADERS`，加上每個回應都有的 `X-Content-Type-Options: nosniff`；Static Assets 的檔案不在內）：

| 標頭 | 值 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | 頁面上沒有任何程式，行內的也沒有；只載入自己網域的樣式表和圖片，不載入別的網站的資源；表單只能送回自己的網域；頁面不能被嵌進框裡 |
| `Cache-Control` | `no-store`；卡面的縮圖（`GET /admin/faces/<代號>/thumbnail`）是 `private, max-age=86400` | 任何快取都不留，縮圖除外：維護者自己的瀏覽器留一天，中間的快取不留。「分類和排列」每按一個按鈕就重新載入一次，頁面上有每一張卡面的縮圖，不留的話每次都要全部重新下載、重新縮小。可以留的理由：同一個代號的卡面不會換圖，而且圖本來就公開在資料網域，留在瀏覽器裡的不是只有維護者能看的東西 |
| `Referrer-Policy` | `same-origin` | 從頁面點出去的連結（GitHub 上的 issue）無法取得這一頁的網址；管理後台自己的表單送出時，瀏覽器在 `Origin` 標頭填入管理後台的來源。設為 `no-referrer` 時，瀏覽器送出表單的 `POST` 會把 `Origin` 填成 `null`，送回同一個來源也一樣（Fetch 規格的 [append a request `Origin` header](https://fetch.spec.whatwg.org/#append-a-request-origin-header)），Worker 因此回 `403`（[#644](https://github.com/iamreal-tw/iamreal/issues/644)） |
| `Cross-Origin-Opener-Policy` | `same-origin` | 開啟這一頁的網站，和這一頁開出去的視窗，彼此拿不到對方 |
| `X-Robots-Tag` | `noindex` | 兩個網站的管理後台都不讓搜尋引擎收錄 |

**回饋的每個欄位都當文字顯示。** 內文、email、裝置欄位都是陌生人送來的，頁面用 `src/pages/html.ts` 的 `html` 跳脫每一個值，`<script>` 和其他 HTML 原樣以字元出現，不解讀 HTML 或 Markdown。頁面上的網址只有管理後台自己的路徑、設計師後台的審核頁、issue 的連結 `https://github.com/iamreal-tw/iamreal/issues/<編號>`，和卡面的署名連結（維護者上架時填的）。頁面上的字寫在 [`src/admin/`](../src/admin) 的 `frame.ts`、`pages.ts`、`views.ts`（處理狀態和篩選的名稱）、`time.ts`、`faces-page.ts` 和 `arrange-page.ts`，不在 `design/copy/`：管理後台只有維護者看得到，和[維護者看數字的那一頁](count-totals.md#維護者看數字的那一頁)相同。

**樣式是工具用的，手機上也能用。** 樣式表在 [`src/admin/style.ts`](../src/admin/style.ts)：一個畫面要放得下很多列，所以字級、行高和間距是自己的（`--tool-` 開頭的變數），比對外的頁面小；顏色只從 `design/tokens.json` 來，視窗窄於 `760px` 時換成手機的排法（`test/style-sheet.test.ts`）。要按的東西在寬的畫面高 34 像素，在手機的排法至少 44 像素。這個檔只有樣式，不碰 Worker 的執行環境和綁定，設計師後台的審核頁可以直接引用（[#937](https://github.com/iamreal-tw/iamreal/issues/937)）。字型只用系統字型，因為回饋裡可能有任何字，網站的明體只收了用到的字。「新的」和「待處理」的標籤用覆盆子紅，表示還要處理，停止收過卡也是；「不處理」和「處理完」的標籤用淺灰色的底。一份回饋的頁面用分隔線把內文、email、裝置欄位、截圖、處理狀態的表單和「提早刪除」分成幾區；「刪除」的按鈕用墨色的框，和「存下」分開，不用紅色表示警告（`design/DESIGN.md`「顏色」）。每一頁在手機寬度不會左右捲動，表單和清單每一列的按鈕按得到，處理狀態存得下來，由 `web/` 的 `pnpm test:worker` 在 375 像素寬檢查（[`web/test/worker-admin.ts`](../../web/test/worker-admin.ts)）。

### AI 用 service token 進來

維護者電腦上的 AI（ADR-0041「交給 AI、回信、開票」）用 Access 的 service token `iamreal-test-admin-ai` 進入管理後台（[#614](https://github.com/iamreal-tw/iamreal/issues/614)）。AI 用的路徑和維護者的相同；清單、一份回饋和改處理狀態的回答，Worker 給 AI 的是 JSON（下面的表）。AI 能做的事比維護者少：讀回饋的清單、讀一份回饋的文字、改處理狀態，不能看截圖，也不能提早刪除回饋（ADR-0041 的權限表；每一條路徑誰可以用，見[路徑](#路徑)的表）。

**每個請求帶 service token 的兩個標頭**：`CF-Access-Client-Id` 和 `CF-Access-Client-Secret`，值保存在維護者電腦的 `.env.local`：`ADMIN_ACCESS_CLIENT_ID_TEST`、`ADMIN_ACCESS_CLIENT_SECRET_TEST`（[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過這兩個標頭之後，應該也以 `Cf-Access-Jwt-Assertion` 把 service token 的 JWT 傳給 Worker；這要部署之後才看得到（下面的「部署後的確認」）。兩個值不寫在命令列上（同一台電腦的 `ps` 看得到），也不用 cookie 檔保存回應裡的 `CF_Authorization` cookie（例如 `curl` 的 `-c`、`-b`）：每個請求都帶這兩個標頭就夠了。用 `curl` 時從標準輸入傳入標頭：

```sh
set -a; . ./.env.local; set +a
printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$ADMIN_ACCESS_CLIENT_ID_TEST" "$ADMIN_ACCESS_CLIENT_SECRET_TEST" \
  | curl -sS -H @- https://test-admin.iamreal.tw/admin/feedback
```

service token 的有效期限是一年，2027-11-29 之前要續期；到期或外流時怎麼做，見[service token 到期和更換](#service-token-到期和更換)。

**AI 收到的回答**：

| 方法和路徑 | 回什麼 |
|---|---|
| `GET /admin/` | `303`，轉到 `/admin/feedback` |
| `GET /admin/feedback` | `200`，`{"show":"open","count":2,"feedback":[…],"next":null}`。`feedback` 的每一份是 `name`、`received`（收到的時間）、`state`、`issues`、`replied`、`deleted_on`（哪一天刪除，UTC 的日期）、`days_left`（還有幾天刪除）；`count` 是這個篩選底下的份數，`next` 是下一頁的路徑，沒有下一頁時是 `null`。`?show=`、`?after=` 和維護者的清單相同。清單裡沒有內文：AI 一次只讀一份回饋（ADR-0041），讀清單時不會讀進每一份的內容 |
| `GET /admin/feedback/<名稱>` | `200`，一份回饋：`name`、`received`、`message`（內文）、`email`（沒有填時是 `null`）、`device`（裝置欄位）、`state`、`issues`、`replied`、`deleted_on`、`days_left`，和 `screenshots`：有幾張截圖（數字）。每個字串都只留可見的字元，和維護者在頁面上看到的是同一串字 |
| `GET /admin/feedback/<名稱>/screenshots/<n>` | `403`，不論那一張在不在 |
| `POST /admin/feedback/<名稱>/state` | 欄位和維護者的表單相同，以 `application/x-www-form-urlencoded` 送出（例如 `curl --data-urlencode state=pending --data-urlencode issues=12`）。存下之後回 `200`，`{"name":…,"state":"pending","issues":[12],"replied":false}`；格式不對時回 `400`，`{"error":"form"}`（不是表單，或超過 4,096 位元組）、`"state"`、`"issues"` 或 `"replied"`（哪一個欄位不對），什麼都不寫 |
| `POST /admin/feedback/state` | `name` 和 `state` 和維護者的相同（多個 `name` 就重複送）。回 `200`，`{"state":"wontfix","marked":[…],"not_found":[…]}`：標了哪幾份、哪幾份不在；格式不對時回 `400`，`{"error":"form"}`、`"name"`（沒有名稱，或超過 50 個）或 `"state"`，什麼都不寫 |
| `POST /admin/feedback/<名稱>/delete` | `403` |

`GET /` 和 `GET /admin/admin.css` 的回答和維護者收到的相同。JWT 驗不過、AI 不能用的路徑回 `403`，不在表上的路徑、已經不在的回饋回 `404`，回應是一行文字。Worker 不設 cookie；`CF_Authorization` 是 Access 設的。

#### 為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin

Worker 在會改動資料的路徑檢查 `Sec-Fetch-Site` 和 `Origin`（[每個請求怎麼檢查](#每個請求怎麼檢查)第 5 點），擋的是別的網站借維護者瀏覽器裡的登入替他按按鈕：維護者登入之後，瀏覽器保存 Access 設的 `CF_Authorization` cookie；別的網站讓這個瀏覽器送出表單時，瀏覽器帶不帶這個 cookie，要看 Access 給它設的 `SameSite` 屬性，[Cloudflare 上設了什麼](#cloudflare-上設了什麼)沒有記錄。Worker 的這道檢查不靠這個屬性，當作瀏覽器會帶上、Access 照它放行。命令列送出的請求不帶 `Sec-Fetch-Site`、`Origin`，照維護者的檢查會回 `403`，所以 AI 的請求兩個都沒帶時，Worker 接受。這樣放寬，別的網站仍然借不到維護者的登入：

- **AI 的用法是每個請求自己帶 service token 的兩個標頭，不保存 cookie。** 這是用法，不是 Worker 擋下的：Worker 只看 Access 傳來的 JWT，不看 JWT 是用這兩個標頭還是用 cookie 換來的（cookie 的情形見下一點）。別的網站沒有 service token 的 Secret，做不出這兩個標頭。瀏覽器要跨站送出帶自訂標頭的請求時，會先送出 CORS 的預檢請求；預檢到得了 Worker 時，Worker 回 `403` 或 `404`（`OPTIONS` 不在[路徑](#路徑)的表上），不帶任何 `Access-Control-*` 標頭，預檢通不過，Access 應用程式的 CORS 設定則沒有記錄在[Cloudflare 上設了什麼](#cloudflare-上設了什麼)。就算預檢過了，別的網站還是沒有 Secret。
- **Access 驗過 service token 之後也會設 `CF_Authorization` cookie**（[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)），裡面是 AI 的 JWT。只要這個 cookie 不在任何瀏覽器裡，就沒有可以借用的登入：AI 從命令列送出請求，不保存 cookie（上面的用法）。萬一這個 cookie 進了瀏覽器（例如有人用瀏覽器的擴充功能帶 service token 的標頭），別的網站讓瀏覽器送出的表單照樣會帶上 `Sec-Fetch-Site: cross-site` 或別的網站的 `Origin`，Worker 一樣回 `403`。只有 `Sec-Fetch-Site` 和 `Origin` 都不送出的瀏覽器，Worker 擋不住；而那時借得到的也只有 AI 能做的事。
- **維護者的請求照舊要帶 `Sec-Fetch-Site` 或 `Origin`，而且值要表示請求來自管理後台自己。** Worker 照 Access 傳來的 JWT 分辨身分，不看請求帶不帶 `Sec-Fetch-Site`、`Origin` 或 service token 的標頭：別的網站讓維護者的瀏覽器送出的請求，帶的是維護者的 cookie，Access 傳給 Worker 的是維護者的 JWT，照維護者的檢查回 `403`。

`test/admin.test.ts` 涵蓋下面三種情形：AI 的請求兩個標頭都沒帶時接受，帶了指向別的網站的標頭時拒絕；維護者的請求兩個標頭都沒帶時拒絕。

**部署後的確認**：維護者在自己的終端機帶 service token 對 `https://test-admin.iamreal.tw/admin/feedback` 讀清單，Worker 應回 `200` 和 JSON；讀一份回饋、改它的處理狀態也一樣，取得截圖、提早刪除則回 `403`。這一步同時核對 Access 傳給 Worker 的 JWT 照[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)的分法認得出是 AI。維護者把看到的結果寫進這一段。

### 處理狀態存在哪裡

處理狀態和回饋存放在同一個儲存桶、同一個前綴，位於那一份回饋自己的鍵底下（[`src/admin/feedback-store.ts`](../src/admin/feedback-store.ts)）：

| 鍵 | 內容 |
|---|---|
| `feedback/<日期>/<名稱>.json` | 回饋本身，收到時寫的，之後不再改寫 |
| `feedback/<日期>/<名稱>/state.json` | 處理狀態：`{"state":"pending","issues":[12,34],"replied":true}`。同樣的三個值也寫在物件的 custom metadata，產生清單時，列一次儲存桶就讀得到每一份的處理狀態 |

- **不改寫回饋本身**：生命週期規則從物件建立的時間算 90 天，改寫一次就從頭算（ADR-0041）。`test/admin.test.ts` 核對改過處理狀態之後，回饋的物件內容、ETag 和建立時間都沒變。
- **沒有處理狀態的物件**，視為「新的」、沒有 issue、沒有回覆。處理狀態裡沒有回饋的內容，也沒有自由填寫的備註（ADR-0041）。
- **提早刪除**：先刪回饋本身，再刪它底下的處理狀態。
- **回饋刪除後，處理狀態也一併刪除**：生命週期規則刪掉回饋時，比它晚寫的處理狀態還沒到期。每小時的排程在公布最舊一份回饋的日期之前，先刪掉回饋已經不在的處理狀態；不先刪的話，`feedback/oldest.json` 的日期會被留下來的處理狀態卡住。之後的截圖也存放在回饋自己的鍵底下，同樣跟著刪除。

### 加一位維護者

在 Access 的應用程式 `iamreal-test-admin`，政策 `iamreal-test-admin: maintainer` 的 Include → Emails 加入新維護者的 email（Zero Trust → Access controls → Applications）。程式不用改：Worker 認的是 Access 簽發的 JWT，不是一份 email 名單。加進名單，就是讓他看得到這個網站所有的回饋，包括 email 和內文（ADR-0041「Consequences」）。移除一位維護者時，從同一個地方刪除他的 email，並在應用程式撤銷現有的 session（Revoke existing tokens）：他已經登入的 session 在到期（一個月）之前都還有效。

### 部署後的確認

維護者用一次性密碼登入 `https://test-admin.iamreal.tw/admin/`，看得到從表單送出的回饋，改得了處理狀態。沒有登入時同一個網址被 Access 轉到登入頁（`302`）；`https://test.iamreal.tw/admin/` 回 `404`。登入之後，在同一個瀏覽器的開發者工具看 `https://test-admin.iamreal.tw/pages.css` 和 `/proof` 的回應：`Content-Security-Policy` 有檔案原本的那一個和 `sandbox` 兩個；`https://test.iamreal.tw/pages.css` 沒有 `sandbox`。看到的結果寫進這一節。

### Cloudflare 上設了什麼

下面幾項是 2026-11-29 由 agent 用 Claude in Chrome 在維護者登入的儀表板設的，service token 由維護者自己建（[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。

- **自訂網域**：`test-admin.iamreal.tw` 是 Worker `iamreal-test` 的第三個自訂網域，DNS 紀錄是新增自訂網域時自動建立的那一筆。
- **Access 的應用程式** `iamreal-test-admin`（self-hosted）：只涵蓋 `test-admin.iamreal.tw`，沒有限定路徑。登入方法只開一次性密碼，打開「Apply instant authentication」，沒登入的請求直接被導到輸入 email 的畫面。Session 的有效期限是一個月。兩條政策：
  - `iamreal-test-admin: maintainer`：Allow，Include → Emails，名單只有維護者的 Gmail
  - `iamreal-test-admin: ai`：Service Auth，Include → Service Token，只有 `iamreal-test-admin-ai`
- **Service token** `iamreal-test-admin-ai`：2026-11-29 建的，有效期限一年（ADR-0041），**2027-11-29 到期**。Client ID 和 Secret 寫在維護者電腦的 `.env.local`：`ADMIN_ACCESS_CLIENT_ID_TEST`、`ADMIN_ACCESS_CLIENT_SECRET_TEST`，不進程式庫、不貼到 issue 或 PR。Secret 只在建立時顯示一次；Client ID 在儀表板看得到，也會出現在 JWT 的 `common_name`。到期、外流時怎麼做見下面[service token 到期和更換](#service-token-到期和更換)。
- **一次性密碼的身分提供者**：這個帳號的 Zero Trust 組織之前就有一個，沒有另外加。新建的 Zero Trust 組織，Cloudflare 不會自動加上這個身分提供者（[One-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/)，2026-11-29 讀的：「OTP is no longer added automatically」）。

沒有登入時打開 `https://test-admin.iamreal.tw/`，會回 `302`，轉到團隊網域的 `/cdn-cgi/access/login/test-admin.iamreal.tw`。

### 設定 `ADMIN` 裡的團隊網域和 AUD

這兩個值寫在 `wrangler.jsonc` 的 `vars.ADMIN.team_domain`、`vars.ADMIN.aud`，不是秘密：任何人沒登入打開管理後台的網址，被轉去的登入頁就在團隊網域上，網址的 `kid` 參數就是 AUD。Worker 怎麼用它們驗 JWT，見 [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)（2026-11-29 讀的）。

| | 值 |
|---|---|
| 團隊網域（JWT 的 `iss`；簽章的金鑰在 `<團隊網域>/cdn-cgi/access/certs`） | `https://steep-sea-44e4.cloudflareaccess.com` |
| 應用程式的 AUD（JWT 的 `aud`） | `9cbff6d4482b96b8e3079763f4fd93e7c46b80a4301bd728c49239ab33c19dd7` |

### Zero Trust 的方案

儀表板的 Zero Trust → Settings → Cloudflare One plan（2026-11-29 看的）：方案是「Zero Trust Free」，`$0 / month`，50 個座位，和同一個帳號裡其他的 Access 應用程式共用。Access 和一次性密碼在這個方案上都用得到：上面的應用程式就建在這個方案上，維護者 2026-11-29 用一次性密碼登入過。文件沒有寫免費方案的人數上限：[Cloudflare One](https://developers.cloudflare.com/cloudflare-one/) 只寫「Cloudflare Zero Trust offers both Free and Paid plans」，[Account limits](https://developers.cloudflare.com/cloudflare-one/account-limits/) 的 Access 上限沒有分方案，都是 2026-11-29 讀的。

### service token 和一般登入在 JWT 裡怎麼分

2026-11-29 帶著 `iamreal-test-admin-ai` 對 `https://test-admin.iamreal.tw/` 送出一次請求：Access 放行（`200`，沒帶的是 `302`），看的是回應的 `CF_Authorization` cookie 裡的 JWT；Access 傳給 Worker 的 `Cf-Access-Jwt-Assertion` 應該是同一份。兩者是不是同一份不另外核對，要緊的是分法：部署 #614 之後，維護者帶 service token 讀清單，Worker 回 `200` 和 JSON 時，就表示 Worker 收到的 JWT 照下面的分法認得出是 AI（[AI 用 service token 進來](#ai-用-service-token-進來)「部署後的確認」）；其他欄位一樣不一樣，這一步看不出來。這次請求由維護者在自己的終端機執行，只印出欄位名稱和值的樣子，Client ID、Secret 和 JWT 本身都沒有印出來。這份 JWT 的欄位：

| 欄位 | service token 的值 |
|---|---|
| `type` | `"app"` |
| `aud` | 上面那個 AUD |
| `iss` | 上面那個團隊網域 |
| `common_name` | 等於這把 service token 的 Client ID（`CF-Access-Client-Id`） |
| `sub` | 空字串 |
| `iat`、`exp` | 相差 2,628,000 秒，等於應用程式的 session 長度（一個月） |
| `policy_id` | 字串，放行的那一條政策的編號 |
| `h_INTERNAL_DO_NOT_USE` | 字串，Cloudflare 內部用的欄位 |

這份 JWT 沒有 `email`，和 [Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)（2026-11-29 讀的）寫的相同：`common_name` 是「The Client ID of the service token」，`sub`「Contains an empty string when authentication was through a service token」；文件列的一般登入的欄位有 `email`、`sub`（使用者的編號）、`identity_nonce`、`country`，沒有 `common_name`。一般登入的 JWT 這次沒有看。

所以 Worker 驗過簽章、`iss`、`aud`、`exp` 之後，這樣分辨（`src/access-jwt.ts`）：`common_name` 不是空的、`sub` 是空字串、沒有 `email`，是 AI；有 `email`、`sub` 不是空的、沒有 `common_name`，是維護者；兩種都不是的請求就拒絕。帶 service token 取得的 cookie 也是一個月有效，和維護者登入後取得的 cookie 一樣。

### service token 到期和更換

都由維護者在儀表板做：Zero Trust → Access controls → Service credentials → Service Tokens。新的值只寫進 `.env.local`，不貼到 issue、PR 或任何對話裡。做法照 [Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)（2026-11-29 讀的）。

- **快到期時（2027-11-29 之前）**：在這把 service token 上續期（refresh）：文件寫續期照原本的期限，從續期那天重新算。文件沒寫 Client ID 和 Secret 會不會變；續期之後帶這把 service token 對 `https://test-admin.iamreal.tw/` 送出一次請求，確認還是 `200`。
- **要換 Secret 時**：輪替這把 service token（Rotate secret），把取得的新 Secret 寫進 `.env.local`；舊的 Secret 照輪替時的選擇立即失效，或在寬限期（一小時到 30 天）後失效。Client ID 不變，政策不用改。
- **確定外流時**：刪掉這把 service token；已經用它換到的 `CF_Authorization` cookie 在 session 到期前（一個月）還有效，所以同時在應用程式 `iamreal-test-admin` 撤銷現有的 session（Revoke existing tokens，維護者也要重新登入）。再建一把同名的 service token（Custom 填 8760 小時，或選「1 year」），應用程式 `iamreal-test-admin` 的政策 `iamreal-test-admin: ai` 改選新的那一把，新的值寫進 `.env.local`。取得這把 service token 的人，最多做得到 AI 做得到的事（ADR-0041 的表），刪不了回饋、停不了收過卡。

### 寄件的子網域

2026-11-29 只做了查證。2026-12-01 登記了 `notify.iamreal.tw`：儀表板列出的紀錄和下表相同，DKIM 紀錄裡的公鑰是 Cloudflare 產生的，沒有一筆在 `iamreal.tw` 本身；登記之後，這幾筆紀錄用 `dig` 都查得到。登記的步驟在[回饋](feedback.md#回饋)「部署前維護者要在儀表板做的設定」（#616）。

[Domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/)（2026-11-29 讀的）寫的 DNS 紀錄，都建立在登記的網域底下的 `cf-bounce` 子網域：「Email Sending creates DNS records on a cf-bounce. subdomain of your domain」。儀表板的 Email Sending → Onboard Domain 選了 zone 之後有一欄 Subdomain（2026-11-29 看的，沒有按下一步）（「Leave blank to use the top level」）；文件的例子只寫了登記整個網域的情形，下表照它的寫法換成登記 `notify.iamreal.tw`，名稱是推算出來的，登記時以儀表板列出的名稱為準（2026-12-01 登記時列出的名稱相同）：

| 類型 | 名稱 | 內容 |
|---|---|---|
| MX | `cf-bounce.notify.iamreal.tw` | `route1.mx.cloudflare.net`、`route2…`、`route3…`，收退信用 |
| TXT（SPF） | `cf-bounce.notify.iamreal.tw` | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| TXT（DKIM） | `cf-bounce._domainkey.notify.iamreal.tw` | Cloudflare 產生的公鑰 |
| TXT（DMARC） | `_dmarc.notify.iamreal.tw` | `v=DMARC1; p=reject;`，「Cloudflare adds this record only if the domain has no DMARC record」 |

和 `iamreal.tw` 現在的紀錄（2026-11-29 用 `dig` 查的：MX `0 .`、SPF `v=spf1 -all`、`_dmarc` `v=DMARC1; p=reject;`）比較：

- **MX 不衝突**：寄件的 MX 在 `cf-bounce.notify.iamreal.tw`，`iamreal.tw` 的 null MX 不動。`iamreal.tw` 本身照舊不收信。
- **DMARC 不衝突**：新的一筆在 `_dmarc.notify.iamreal.tw`，`_dmarc.iamreal.tw` 不動。就算沒有 `_dmarc.notify.iamreal.tw` 那一筆，`iamreal.tw` 的 `p=reject` 也適用於子網域；從 `notify.iamreal.tw` 寄的信，DKIM 簽在 `notify.iamreal.tw`、退信地址在 `cf-bounce.notify.iamreal.tw`，兩個都和寄件人的網域同屬 `iamreal.tw`，照 DMARC 預設的 relaxed 對齊過得了。
- **SPF 不衝突**：`iamreal.tw` 的 `-all` 只適用於退信地址是 `iamreal.tw` 的信。
- **Email Routing 和驗證過的收件地址**（2026-11-29 留下的問題，#616 的結論在這一條最後）：收件地址在 Email Service → Email Routing → Destination Addresses 驗證（#616 查到的，[回饋](feedback.md#回饋)「部署前維護者要在儀表板做的設定」第 2 步）；如果要在這個 zone 打開 Email Routing，它會在 `iamreal.tw` 加 MX，`iamreal.tw` 就不再是 null MX（同一頁 [Domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/) 寫 Email Routing 的紀錄加在「your root domain」，2026-11-29 讀的）。文件沒寫寄給驗證過的地址要不要先開 Email Routing。另外，ADR-0041 引的「只寄給驗證過的收件地址」是 Workers 免費方案的限制，這個帳號是付費方案（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）。#616 用綁定的 `destination_address` 限定收件人（[回饋](feedback.md#回饋)「通知信」）。Pricing 頁只把「只寄給驗證過的地址」列在免費方案；收件信箱沒有驗證時寄不寄得出去，還沒有人試過：2026-12-01 登記時，儀表板上維護者的 Gmail 已經是帳號裡驗證過的收件地址，所以沒有打開 Email Routing。

### 上線那天

正式網站照上面的設定再做一次，換成正式網站的名稱：

1. 正式的 Worker 加自訂網域 `admin.iamreal.tw`
2. Access 的應用程式 `iamreal-admin`：只涵蓋 `admin.iamreal.tw`，登入方法只開一次性密碼，名單只有維護者的 email，另一條 Service Auth 的政策只選正式的 service token。正式和測試在同一個 Zero Trust 組織裡，共用一次性密碼的身分提供者和團隊網域
3. 維護者自己建 service token `iamreal-admin-ai`，值寫進 `.env.local` 的 `ADMIN_ACCESS_CLIENT_ID`、`ADMIN_ACCESS_CLIENT_SECRET`
4. 正式環境的設定寫正式應用程式的 AUD
5. 測試的應用程式和 service token 留著：測試網站的管理後台照舊用
6. 新回饋的通知信（[回饋](feedback.md#回饋)「通知信」）：正式環境加同樣的 `send_email` 綁定 `FEEDBACK_MAIL` 和設定 `FEEDBACK_NOTICE`，寄件地址用同一個子網域 `notify.iamreal.tw`（已經登記過，不用再登記）。信裡寫「正式網站」，連到 `admin.iamreal.tw`。正式環境沒有這兩項時，部署前的檢查讓它過，但正式網站不寄通知信
