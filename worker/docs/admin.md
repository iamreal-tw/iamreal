## 管理後台

管理後台是維護者看回饋、標記處理狀態的地方（ADR-0041「管理後台」，[#612](https://github.com/iamreal-tw/iamreal/issues/612)）。程式在 [`src/admin/`](../src/admin)，測試在 [`test/admin.test.ts`](../test/admin.test.ts)。能進入管理後台的身分有兩種：維護者用一次性密碼登入，維護者電腦上的 AI 用 service token 進入（[AI 用 service token 進來](#ai-用-service-token-進來)，[#614](https://github.com/iamreal-tw/iamreal/issues/614)）；AI 能做的事比維護者少。Cloudflare 上先設好的項目和施工前查清楚的事，寫在下面從[Cloudflare 上設了什麼](#cloudflare-上設了什麼)起的幾節（[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。

### 停止提供、禁止使用和解除禁止

在「卡面」找出作品，核對代號與圖文，從詳情進入確認頁。停止提供和禁止使用是兩個開關（ADR-0043），各有一頁，各記各的狀態：

- **停止提供**：正在使用的持卡人繼續使用，其他人選不到。不填原因，公開清單照舊。設計師刪除帳號或被停用時，卡面停在「設計師帳號已刪除或停用」，這一頁只顯示狀態
- **禁止使用**：選了這張卡面的島民證明改顯示預設卡面，持卡人原本的選擇保留；公開清單加一行下架，公開圖檔移到私有儲存空間（同一張圖還有其他卡面使用時，原網址照舊提供）。投稿卡面要寫一段給設計師看的原因，只寫設計師需要知道的事實。原因存在後端的 `face_bans`，只有維護者和設計師本人看得到，解除後仍保留
- **解除禁止**：後端核對公開清單的紀錄和私有的圖檔副本後放回公開圖檔，公開清單加一行上架。提供狀態維持禁止前的樣子：禁止期間詳情只有「解除禁止」

收到聯絡信箱的重新查核申請，先核對原因與補充資料，再決定是否解除。確認頁帶著讀取時的版本送出；期間有人改過這張卡面，後台會請你重新核對。結果未確認時，回到卡面清單查看最新狀態。圖檔還沒搬完時，從詳情的「解除禁止」進入確認頁，按「再移一次圖檔」補完；每小時的排程也會重試。

禁止使用上線前下架的卡面維持當時的狀態：官方卡面從「重新上架」恢復，投稿卡面等設計師重新授權。

### 網域和登入

- **網域**：測試網站的管理後台在 `test-admin.iamreal.tw`，寫在 `wrangler.jsonc` 的 `vars.ADMIN.host`。請求的主機是它時，Worker 在看路徑之前就把請求交給 `src/admin/`，`/api/` 也一樣：Worker 在這個網域上只回答管理後台。Static Assets 的檔案（`wrangler.jsonc` 的 `run_worker_first` 排除的那些：`/pages.css`、`/fonts/…`、`/proof` 等）在這個網域上照樣由 Cloudflare 直接送、不跑 Worker，前面只有 Access 擋著，和 [app 網域](app-domain.md#照主機分流)的情形相同。所以 `site/_headers` 有一條只套用在這個網域的規則（`https://test-admin.iamreal.tw/*`，`src/headers.ts` 的 `ADMIN_SITE_FILE_HEADERS`）：這些檔案在這裡多帶一個 `Content-Security-Policy: sandbox`；檔案原本帶的 `Content-Security-Policy` 和這個 `sandbox`，瀏覽器會同時套用。在這個網域上打開過卡頁面這類帶程式的頁面時，頁面裡的程式不會執行，頁面的來源也不是管理後台的來源。因此 Static Assets 送出的頁面不能借用維護者的登入讀取回饋或執行管理後台的操作；Cloudflare 自己的 `/cdn-cgi/` 頁面和瀏覽器的擴充功能不在這個範圍內。這條規則的效果是在本機的 workerd 裡看到的（`test/admin.test.ts`）；Cloudflare 上還沒看過，第一次部署後要看（[部署後的確認](app-domain.md#部署後的確認)）。
- **登入**：Cloudflare Access 擋在前面，維護者用 email 收一次性密碼登入，AI 帶上 service token 的兩個標頭通過驗證（下面[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過之後，以 `Cf-Access-Jwt-Assertion` 標頭把 JWT 傳給 Worker；AI 的請求是不是也這樣，要部署 #614 之後才看得到（[AI 用 service token 進來](#ai-用-service-token-進來)「部署後的確認」）。
- **卡面網格**　從巡查或回饋定位時用 `/admin/faces#face-{代號}`。為了不讓每次開清單都要讀取所有大圖和整份公開紀錄，只有詳情用到它們。禁止使用的原因留在限維護者讀取的管理網域和設計師本人的作品頁，公開清單只有上下架的時間。
- **官方卡面上架**　表單的 CSP 允許卡面程式、同源的上架表單路徑，以及這頁為所選 PNG 建立的暫時圖檔網址。檢查時回傳代號與檢查內容的雜湊。確認時送回同一份欄位與圖檔，重新檢查後才寫入。送出結果不明時，用同一代號讀取公開清單和後台紀錄。公開清單已追加但後台尚未入列時，重送原資料可補完同一筆上架。重新上架的表單也由卡面程式畫出，那頁的 CSP 只允許卡面程式，不允許讀取資料。
- **分類和排列**　草稿只留在這頁。維護者可以先把卡面放進新的分類，再把分類、分類順序、卡面歸屬和推薦列一次儲存。移除分類前，先核對上架中的卡面和會失去位置的下架卡面。儲存時核對最新分類與卡面歸屬，在同一筆交易寫入。題材的投稿開關、預設卡面和系列不進草稿：各自在這頁確認後立即生效，結果顯示在原處，草稿不送出也不清掉；開關生效後草稿也記下，之後儲存草稿不會改回或另外詢問（#1550）。同一個設定送兩次結果相同，所以結果不明時可以直接再送。這頁 CSP 只允許自己的同源程式，連線只到資料路徑和這三個設定各自的路徑。
- **帳號查詢**：`/admin/accounts` 的程式與樣式[在建置時打包](../admin-ui/README.md)。這頁的 CSP 只允許執行指定的同源帳號程式及讀取同源的帳號查詢資料。程式、樣式與資料皆限維護者從管理後台自己的網域讀取。設計師後台的審核頁只共用導覽和樣式，各自建置。查詢直接讀取和訪客頁相同的資料，略過公開頁面的快取。預覽與送出共用這條資料路徑。送出時重新核對原設定、宣告及公文限制，失聯後先查現況。指定一張時，預覽和送出都會查證明紀錄，核對曾列出這個帳號的卡片。
- **回饋工作區**　CSP 只允許執行 `/admin/feedback/app.js`，連線限制在同源的 `/admin/feedback` 和 `/admin/feedback/` 路徑下。從既有的回饋連結取回版面，`/admin/feedback/data` 是限維護者使用的逐項操作路徑。總覽仍由 Worker 直接產生，不載入回饋工作區程式。
- **Worker 自己再驗一次 JWT**（[`src/access-jwt.ts`](../src/access-jwt.ts)，由 [`src/admin/access.ts`](../src/admin/access.ts) 接上這個 Worker 的時鐘和拿金鑰的方法；設計師後台的審核頁用同一個檔驗它自己的 Access 應用程式，`studio/README.md`「審核頁」；照 [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)，2026-11-29 讀的）。驗 `Cf-Access-Jwt-Assertion` 的簽章、`iss`、`aud`、`exp`。金鑰照 `kid` 從團隊網域的 `certs` 拿，不寫死。驗不過就不回答。兩種身分怎麼分，見[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)。

調整 JWT 的驗證細節或部署設定，且 Access 仍只擋後台網域、Worker 仍獨立驗身分、金鑰仍不寫死，改這一節和對應程式即可。要讓請求繞過其中一道，讓另一個網域也回答後台路徑，或寫死驗證金鑰，先改 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md#管理後台)。

### 每個請求怎麼檢查

檢查的順序寫在 [`src/admin/index.ts`](../src/admin/index.ts) 開頭，測試在 [`test/admin.test.ts`](../test/admin.test.ts)。

會改動資料的動作，Worker 不接受別的網站送來的請求：別的網站不能借維護者瀏覽器裡的登入替他按按鈕（ADR-0041「後台本身的攻擊面」）。`Sec-Fetch-Site` 和 `Origin` 這兩個標頭由送出請求的一方填寫，這道檢查擋的是別的網站讓瀏覽器送出的請求；手上有維護者 `CF_Authorization` cookie 的命令列程式自己填上管理後台的 `Origin`，Worker 一樣接受。AI 的請求兩個標頭都沒帶時，Worker 接受，理由見[為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin](#為什麼-ai-的請求可以不帶-sec-fetch-site-和-origin)。

Worker 不替管理後台的請求寫連線紀錄，管理後台的頁面不送使用統計，這些請求也不計入 Worker 裡照 IP 的上限：前面有 Access，Worker 只回答驗得過的維護者和 AI。整個 zone 的 WAF 限流規則照樣算（[維護者的說明](rate-limits.md#維護者的說明)）。

### 處理狀態

| 狀態 | 意思 |
|---|---|
| 新的 | 收到之後還沒看過 |
| 待處理 | 看過了，要做事 |
| 不處理 | 看過了，不用做事：重複的、垃圾訊息、已經修好的 |
| 處理完 | 做完了 |

另外記兩樣，不分狀態：issue 編號（可以不只一個）、已回覆。管理後台首頁預設列「新的」和「待處理」，每一份旁邊寫還有幾天刪除。

回饋頁的操作分別更新狀態、已回覆或加入一個 issue 編號。更新標記物件時比對讀取時的 ETag，撞到其他更新就讀取新值再試。這些操作沿用原收件物件的到期日。尚未加入的 issue 編號在同一頁切換案件時存在記憶體中。提早刪除從「更多操作」逐份勾選確認。

照[瀏覽器測試的準備步驟](../../web/docs/run-and-test.md)建置 `iamreal-crl-root`，再用 `cd web && pnpm test:worker:admin` 以假資料在本機驗收。畫面存到 `web/test-output/worker-admin/screens/`。

調整狀態名稱、首頁預設列哪些狀態或呈現刪除倒數的方式，且不改回饋的保存期限、狀態物件不含個資、可操作的身分不變，改這一節和對應的程式、測試。要增加自由填寫的備註、改寫原回饋，或擴大 service token 的權限，先改 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md#怎麼判斷一個修改有沒有越線)。

### 審核件數

設計師後台經既有的 `ForStudio` service binding 上報待核准的註冊和待審的作品。後端在私有儲存桶的 `admin/review-counts.json` 覆寫最新一組及收到時間。這個路徑是物件名稱，HTTP 路徑表沒有上報入口。驗證負數、多餘欄位及覆寫的測試在 `test/admin.test.ts`。

### 路徑

[`src/admin/routes.ts`](../src/admin/routes.ts) 的 `ADMIN_ROUTES` 是唯一的一張表，Worker 只照它回答；每一條標了誰可以用（`who`），回答在 [`src/admin/index.ts`](../src/admin/index.ts) 的 `ANSWERS`，一條一個。每個回應的標頭和各自的理由在 [`src/headers.ts`](../src/headers.ts) 的 `ADMIN_HEADERS`。

維護者要在停止中更改原因，從[停止和恢復收過卡](pause-and-resume.md#怎麼停止更改停止原因和恢復)的步驟確認公開紀錄和裝置收到的原因。公開紀錄的 `by: "maintainer"` 指通過 Access 身分驗證的維護者。

### 停止和恢復顯示

公文要求停止顯示時，從側欄的「公文處置」進入，和帳號擁有者自己的要求（帳號顯示管理）分開處理。照公文填島民證明的連結或島民編號、Threads 帳號、機關和文號：連結只讀出島民編號，帳號和公文的內容都要自己填。對應多張卡片時，照島民證明頁選第幾張。逐項核對預覽和公文相符，勾選後確認；預覽之後資料有變動時，頁面會重新顯示預覽，再核對一次。

恢復時，在「生效中的公文處置」選該列的「預覽恢復顯示」，同樣核對、勾選再確認。機關和文號只存在管理後台，恢復後一起刪除，不留個案歷史。

送出後連線中斷、不知道有沒有成功時，回公文處置看生效清單，或重送同一份預覽：已生效的會被退回，不會重複寫入。到資料網域確認 `display-stops.jsonl` 新增一行，再等最多 60 秒重查島民證明頁、查詢頁和預覽圖。快取時間涵蓋本網站的回應，外部平台已保存的圖片由對方管理。驗證檔案請使用原本的宣告總覽和證明紀錄。

### 設定帳號的顯示範圍

在「帳號顯示管理」搜尋私訊的發件帳號。在 Threads 核對帳號擁有者最新的要求，送出前逐張核對改前和改後。私訊內容留在 Threads。

- 不讓任何一張顯示我的帳號。選「全部不顯示」。目前沒有島民證明也能先設定。
- 只讓這一張顯示我的帳號。選「只顯示一張」，貼上完整的島民證明網址或填入島民編號。即使帳號已隱去，仍可用網址核對。島民編號與帳號須對應到唯一一張卡片，找不到或對應到多張時保留現有設定。指定的卡片如果已停用島民證明、換了帳號或受公文限制，設定仍會生效，查詢頁可能列出零張。之後收到新網址，重新核對最新私訊。
- 恢復顯示我的帳號。選「恢復顯示」。後台會移除設定及已存的回覆資料，公文限制仍然有效。

若收到變動提示，核對兩次預覽的差異，再勾選確認。若連線中斷，先重查設定。確認儲存及公開設定檔更新進度後，開啟查詢頁核對。按「複製回覆」只會複製文字，請自行核對收件帳號並在 Threads 回覆。

回覆處理端依時間由早到晚送入，回看最多 24 小時，期間用媒體編號去重。帳號沒有生效中的設定時，只接受比全域進度新的回覆建立設定。人工恢復顯示也會更新全域進度。恢復顯示後，同一時間或更早的回覆不會重新建立設定。去重編號分開保存，不記帳號，一天後到期，由排程清理。公眾頁面只讀設定和日期。

#### 用受控帳號驗收私訊流程

在測試網站準備一個能收發私訊的受控 Threads 帳號，讓兩張測試卡都宣告它。選沒有個別停止顯示或遮蔽的卡，記下兩張島民證明的完整網址。先確認查詢頁列出兩張。每次套用後，等最多 60 秒重查公開頁面。

1. 從查詢頁進入準備頁，選「不讓任何一張顯示我的帳號」。用該帳號把準備好的私訊送給 @iamreal.tw。在官方收件匣核對發件帳號和最新要求，勿以轉貼或截圖代替。
2. 在 `/admin/accounts` 預覽、核對並確認。查詢頁應顯示設定及日期，兩張都不列出。各張的頁面、卡圖與預覽不再顯示帳號。用 app 手動更新後重開，確認沒有原帳號和卡圖。
3. 從同一查詢頁再進準備頁，選「只讓這一張顯示我的帳號」，貼上其中一張的網址。核對私訊裡的網址再送出。收件後重新核對發件帳號與最新要求，把網址貼到後台，確認配對唯一並核對改前、改後再套用。查詢頁只列指定的那張，另一張仍隱去。
4. 從準備頁選「恢復顯示我的帳號」，用同一帳號私訊「我同意島民證明恢復顯示我的 Threads 帳號」。核對後選「恢復顯示」，勾選確認並送出。查詢頁應恢復兩張，app 再次手動更新可恢復顯示。
5. 每次都核對資料網域的 `account-owner-settings.jsonl` 和 `display-stops.jsonl`。前者應依序為不顯示、指定一張、移除該帳號的設定，後者各多一行日期、動作和原因類別。從官方帳號回覆處理結果，確認對方收到。私訊留在 Threads，驗收紀錄只記各步結果。

### AI 用 service token 進來

維護者電腦上的 AI（ADR-0041「交給 AI、回信、開票」）用 Access 的 service token `iamreal-test-admin-ai` 進入管理後台（[#614](https://github.com/iamreal-tw/iamreal/issues/614)）。AI 用的路徑和維護者的相同；清單、一份回饋和改處理狀態的回答，Worker 給 AI 的是 JSON（[`src/admin/index.ts`](../src/admin/index.ts)）。AI 能做的事比維護者少：讀回饋的清單、讀一份回饋的文字、改處理狀態，不能看截圖，也不能提早刪除回饋（ADR-0041 的權限表；每一條路徑誰可以用，見[路徑](#路徑)）。

**每個請求帶 service token 的兩個標頭**：`CF-Access-Client-Id` 和 `CF-Access-Client-Secret`，值保存在維護者電腦的 `.env.local`：`ADMIN_ACCESS_CLIENT_ID_TEST`、`ADMIN_ACCESS_CLIENT_SECRET_TEST`（[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過這兩個標頭之後，應該也以 `Cf-Access-Jwt-Assertion` 把 service token 的 JWT 傳給 Worker；這要部署之後才看得到（下面的「部署後的確認」）。兩個值不寫在命令列上（同一台電腦的 `ps` 看得到），也不用 cookie 檔保存回應裡的 `CF_Authorization` cookie（例如 `curl` 的 `-c`、`-b`）：每個請求都帶這兩個標頭就夠了。用 `curl` 時從標準輸入傳入標頭：

```sh
set -a; . ./.env.local; set +a
printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$ADMIN_ACCESS_CLIENT_ID_TEST" "$ADMIN_ACCESS_CLIENT_SECRET_TEST" \
  | curl -sS -H @- https://test-admin.iamreal.tw/admin/feedback
```

service token 的有效期限是一年，2027-11-29 之前要續期；到期或外流時怎麼做，見[service token 到期和更換](#service-token-到期和更換)。

#### 為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin

Worker 在會改動資料的路徑檢查 `Sec-Fetch-Site` 和 `Origin`（[每個請求怎麼檢查](#每個請求怎麼檢查)），擋的是別的網站借維護者瀏覽器裡的登入替他按按鈕：維護者登入之後，瀏覽器保存 Access 設的 `CF_Authorization` cookie；別的網站讓這個瀏覽器送出表單時，瀏覽器帶不帶這個 cookie，要看 Access 給它設的 `SameSite` 屬性，[Cloudflare 上設了什麼](#cloudflare-上設了什麼)沒有記錄。Worker 的這道檢查不靠這個屬性，當作瀏覽器會帶上、Access 照它放行。命令列送出的請求不帶 `Sec-Fetch-Site`、`Origin`，照維護者的檢查會回 `403`，所以 AI 的請求兩個都沒帶時，Worker 接受。這樣放寬，別的網站仍然借不到維護者的登入：

- **AI 的用法是每個請求自己帶 service token 的兩個標頭，不保存 cookie。** 這是用法，不是 Worker 擋下的：Worker 只看 Access 傳來的 JWT，不看 JWT 是用這兩個標頭還是用 cookie 換來的（cookie 的情形見下一點）。別的網站沒有 service token 的 Secret，做不出這兩個標頭。瀏覽器要跨站送出帶自訂標頭的請求時，會先送出 CORS 的預檢請求；預檢到得了 Worker 時，Worker 回 `403` 或 `404`（`OPTIONS` 不在[路徑](#路徑)的表上），不帶任何 `Access-Control-*` 標頭，預檢通不過，Access 應用程式的 CORS 設定則沒有記錄在[Cloudflare 上設了什麼](#cloudflare-上設了什麼)。就算預檢過了，別的網站還是沒有 Secret。
- **Access 驗過 service token 之後也會設 `CF_Authorization` cookie**（[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)），裡面是 AI 的 JWT。只要這個 cookie 不在任何瀏覽器裡，就沒有可以借用的登入：AI 從命令列送出請求，不保存 cookie（上面的用法）。萬一這個 cookie 進了瀏覽器（例如有人用瀏覽器的擴充功能帶 service token 的標頭），別的網站讓瀏覽器送出的表單照樣會帶上 `Sec-Fetch-Site: cross-site` 或別的網站的 `Origin`，Worker 一樣回 `403`。只有 `Sec-Fetch-Site` 和 `Origin` 都不送出的瀏覽器，Worker 擋不住；而那時借得到的也只有 AI 能做的事。
- **維護者的請求照舊要帶 `Sec-Fetch-Site` 或 `Origin`，而且值要表示請求來自管理後台自己。** Worker 照 Access 傳來的 JWT 分辨身分，不看請求帶不帶 `Sec-Fetch-Site`、`Origin` 或 service token 的標頭：別的網站讓維護者的瀏覽器送出的請求，帶的是維護者的 cookie，Access 傳給 Worker 的是維護者的 JWT，照維護者的檢查回 `403`。

**部署後的確認**：維護者在自己的終端機帶 service token 對 `https://test-admin.iamreal.tw/admin/feedback` 讀清單，Worker 應回 `200` 和 JSON；讀一份回饋、改它的處理狀態也一樣，取得截圖、提早刪除則回 `403`。這一步同時核對 Access 傳給 Worker 的 JWT 照[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)的分法認得出是 AI。維護者把看到的結果寫進這一段。

### 加一位維護者

在 Access 的應用程式 `iamreal-test-admin`，政策 `iamreal-test-admin: maintainer` 的 Include → Emails 加入新維護者的 email（Zero Trust → Access controls → Applications）。程式不用改：Worker 認的是 Access 簽發的 JWT，不是一份 email 名單。加進名單，就是讓他看得到這個網站所有的回饋，包括 email 和內文（[ADR-0041「代價」](../../docs/adr/0041-feedback-and-admin.md#代價)）。移除一位維護者時，從同一個地方刪除他的 email，並在應用程式撤銷現有的 session（Revoke existing tokens）：他已經登入的 session 在到期（一個月）之前都還有效。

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

登記寄件的子網域時，先在測試網站確認新增的 DNS 紀錄和 `iamreal.tw` 的 null MX、DMARC `p=reject` 是否衝突。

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
4. `wrangler.jsonc` 的 `production` 的 `ADMIN` 寫正式應用程式的 AUD。部署前的檢查（`checkBindings`、`checkAdmins`）要求每個環境都有它
5. 測試的應用程式和 service token 留著：測試網站的管理後台照舊用
6. 新回饋的通知信（[回饋](feedback.md#回饋)「通知信」）：`wrangler.jsonc` 的 `production` 有限定寄件人與收件人的 `FEEDBACK_MAIL`，和地址相同的 `FEEDBACK_NOTICE`；部署前的檢查（`checkFeedbackNotices`）要求每個環境都有這兩項。寄件地址用已登記的子網域 `notify.iamreal.tw`。信裡寫「正式網站」，連到 `admin.iamreal.tw`。
