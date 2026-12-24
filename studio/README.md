# studio/：設計師後台

**這個目錄讓人檢查的事：設計師後台和過卡分得開。** 這裡是投稿卡面的設計師註冊、登入的地方，也是維護者停用設計師帳號和審核作品的地方（[審核頁](#審核頁)），Cloudflare 上的另一個 Worker（規格 [#764](https://github.com/iamreal-tw/iamreal/issues/764) 第 11 點）。它拿不到證明紀錄、連線紀錄和過卡的任何資料；後端（[`worker/`](../worker)）拿不到設計師的 email。兩個 Worker 的界線見 ADR-0043；確認帳號、[上架](#上架)和[審核件數](docs/review-counts.md)共用同一個具名入口。能寄信給任何人的綁定只在這裡。

它引用 `worker/` 的下列程式，都是不碰綁定的程式：上架時兩邊傳什麼的型別（`worker/src/studio-listing.ts`）、照 IP 限流時怎麼讀一個位址（`worker/src/network.ts`）、產生 HTML 時的跳脫（`worker/src/pages/html.ts`）和在伺服器上把 React 元件輸出成 HTML（`worker/src/pages/react.ts`）、隨機產生設計師編號（`worker/src/generated-id.ts`，[設計師編號](#設計師編號)）、管理後台和審核頁共用的外框及樣式（`worker/src/admin/frame.tsx`、`worker/src/admin/style.ts`）、驗 Cloudflare Access 的 JWT（`worker/src/access-jwt.ts`，管理後台用的同一個檔）、讀卡面的 PNG、畫島民證明卡、檢查對比的程式（`worker/src/png-read.ts`、`face-copies.ts`、`face-check.ts`、`pages/card-image.ts` 和它們用到的，[作品](#作品)）、打包和檢查建置的工具（`worker/scripts/deploy.ts`、`worker/scripts/deploy-build-checks.ts`）。測試另外引用 `worker/test/` 的工具。引用了哪些檔由 [`test/imports.test.ts`](test/imports.test.ts) 和測試裡的清單逐一比對：多引用一個、少引用一個都不過。`worker/` 不引用這裡的程式；例外是工作流程的白名單（`worker/test/workflows.ts`）讀這裡組出上傳那一行的函式。

設計師的頁面和審核頁用三站共用的元件（`design/ui/`）。設計師的頁面在伺服器上輸出，不送 React 到瀏覽器；試作頁、上傳表單和作品編輯頁的控制項（[`src/work-editor.tsx`](src/work-editor.tsx)）也是，由原本的同源程式 `/trial.js`、`/editor.js` 照 id 和 `data-` 屬性接手。單選和勾選框維持原生的，讓這兩支程式和不帶程式的表單都讀得到；審核頁的帳號申請和設計師兩份清單由 [`review-ui/decisions.tsx`](review-ui/decisions.tsx) 在瀏覽器上接手。這支程式和這裡用到的元件的 Tailwind class，由 `node --experimental-strip-types scripts/ui-assets.ts` 產生成 `src/review/review-assets.ts`、`src/ui-utilities.ts`，和來源一起提交；加上 `--check` 只比對，`test/style.test.ts` 也比對。`/studio.css` 和 `/admin/admin.css` 都接上 `src/ui-utilities.ts`。

[文件索引](docs/README.md)

## 單獨執行

需要 Node 26 和 pnpm，在程式庫的根目錄 `pnpm install` 過。不需要 Cloudflare 的帳號。

```sh
pnpm dev         # 在本機的 workerd 啟動設計師後台，印出網址
pnpm test        # 測試
pnpm typecheck   # 型別檢查
```

`pnpm dev` 啟動的是測試專用的建置，網域設成 `127.0.0.1`，用瀏覽器打開它印出的網址就能註冊、登入。它不寄信：每一封本來要寄的信印在終端機上，驗證碼在信裡。存的東西每次啟動都是空的。

`pnpm test` 裡的 `test/apart.test.ts` 會把後端也跑起來，所以要 `worker/` 的套件（根目錄的 `pnpm install` 一起裝）。

## 設定檔

[`wrangler.jsonc`](wrangler.jsonc)。最上層是各環境共用的，兩個環境各有自己的 Worker 和帳號儲存空間。沒有 `build`，上傳時 wrangler 不執行程式庫的指令。

| 環境 | 後台 Worker | 後台網域 | 後端入口 |
|---|---|---|---|
| `test` | `iamreal-studio-test` | `test-studio.iamreal.tw` | `iamreal-test#ForStudio` |
| `production` | `iamreal-studio` | `studio.iamreal.tw` | `iamreal#ForStudio` |

綁定恰好是這幾個，多一個、少一個，部署前的檢查和測試都不過（[`scripts/deploy-build-checks.ts`](scripts/deploy-build-checks.ts) 的 `BINDINGS`、`configurationProblems`；[`test/config.test.ts`](test/config.test.ts)）：

| 綁定 | 是什麼 |
|---|---|
| `ACCOUNTS` | 存帳號的 Durable Object（SQLite），這個 Worker 自己的類別。不公開，只有這個 Worker 讀得到 |
| `MAIL` | 寄信（`send_email`）。沒有 `destination_address`，所以寄得到任何地址；`allowed_sender_addresses` 只有 `no-reply@studio.iamreal.tw` |
| `BACK_END` | 連到後端的 service binding，寫明同一個環境的後端的具名入口 `ForStudio`（`worker/src/for-studio.ts`）。那個入口提供[確認帳號](docs/accounts-and-workers.md)、[上架](#上架)、[停用或刪除帳號時停止提供卡面](#停用設計師帳號)、讀和存本人作品的順序（`designerOrder`、`changeOrder`）和[上報審核件數](docs/review-counts.md)。後端的頁面、API 和管理後台經這個綁定都叫不到 |
| `RATE_STUDIO`、`RATE_STUDIO_CODES` | 照 IP 的上限（[限流](#限流)）。測試用 2001、2002，正式用 4001、4002，和後端的計數器分開 |
| `REVIEW` | 審核頁的設定：`team_domain`、`aud`（審核頁自己的 Access 應用程式）、`notify_to`（通知信寄給誰）。要部署的環境必填。尚未設定時，審核頁回 `404`，不寄送審通知 |
| `STUDIO` | 設定：`host`（後台的網域）、`site`（它所屬的網站的網域，頁面連到隱私權說明和首頁用）、`data`（那個網站的資料網域，寫上架的圖檔的網址用）、`mail_from`（寄件地址，和 `MAIL` 允許的那一個相同） |
| `CODES_PER_EMAIL_PER_DAY`、`CODES_PER_NETWORK_PER_DAY`、`CODES_PER_DAY` | 寄驗證碼每天的三個上限 |
| `NOTICES_PER_DAY` | 每天寄給設計師的通知上限，和驗證碼分開計算 |

沒有的東西才是重點：沒有證明紀錄的 Durable Object、沒有公開資料的儲存桶、沒有連線紀錄的儲存桶、沒有 R2、KV、D1。連到後端的 service binding 只能是上面那一個：換一個 Worker、換一個入口、不寫入口、多一個，檢查都不過。設定檔的最上層和環境裡能出現哪些鍵是白名單（`TOP_KEYS`、`ENV_KEYS`），加任何一種新的綁定都要先改那張清單。同一個測試檔也看後端的設定檔：它每一個寄信綁定都寫死一個收件地址，沒有任何一樣設計師後台的東西。

排程只有一個，每小時一次（`triggers.crons` 是 `0 * * * *`）：有新的送審時寄通知信。別的排程、少了這一個，檢查都不過。

`workers_dev` 和 `preview_urls` 都是 `false`：這個 Worker 只有自訂網域一個入口。

## 每個請求怎麼檢查

[`src/index.ts`](src/index.ts) 照這個順序回答，不看路徑：

1. 設定的形式不對：`500`
2. 主機不是 `STUDIO.host`：`404`。這個 Worker 在別的主機上什麼都不回。路徑在 `/admin/` 底下的，從這裡交給審核頁，照它自己的順序檢查（[審核頁](#審核頁)），不走下面幾步
3. 超過照 IP 的上限（`RATE_STUDIO`）：請求太多的那一頁，`429`、`Retry-After: 60`
4. 方法和路徑不在路徑表裡：`404`
5. 會改動資料的路徑，瀏覽器說是別的網站送來的，或兩個標頭都沒有：`403`（下面「從別的網站送來的請求」）
6. 要驗證碼、試驗證碼的路徑，超過那一類的上限（`RATE_STUDIO_CODES`）：`429`
7. 那條路徑的回答

### 路徑

路徑表是 [`src/routes.ts`](src/routes.ts) 的 `STUDIO_ROUTES`，就是全部；[`test/studio.test.ts`](test/studio.test.ts) 把它再抄一次，加了路徑而沒改測試，第一個測試就不過。

| 方法和路徑 | 做什麼 | 改動資料 |
|---|---|---|
| `GET /` | 帳號本人的那一頁：確認 Threads 帳號後顯示上傳表單和作品清單。沒有登入：`303` 到 `/login` | |
| `GET /signup` | 註冊的表單 | |
| `POST /signup` | 註冊：`email`、`threads`。確認島民證明後寄驗證碼，回輸入驗證碼的那一頁 | 是 |
| `POST /threads` | 已登入的既有帳號補填 `threads`，成功後 `303` 到 `/` | 是 |
| `GET /login` | 登入的表單 | |
| `POST /login` | 要驗證碼：`email`。寄一封信，回輸入驗證碼的那一頁 | 是 |
| `POST /login/code` | 試驗證碼，帶 `email`、`code`。註冊另帶 `threads`，須和驗證碼保存的資料相同。舊註冊表單會先回輸入驗證碼頁顯示聯繫告知。驗證成功就設 cookie，通常回 `303` 到 `/`。保留的測試帳號首次登入會收到 `200` 和聯繫告知。驗證失敗會回輸入驗證碼頁 | 是 |
| `POST /logout` | 登出：存著的登入狀態作廢、清掉 cookie，`303` 到 `/login` | 是 |
| `GET /works/upload` | 回傳可新增的草稿數、當天可上傳的次數，以及該帳號選填 `operation` 的結果 | |
| `POST /works` | 上傳一件作品（`multipart/form-data`）：`picture`。附 `operation` 時，同一帳號的同一代號只會建立一件草稿並以 JSON 回傳結果。一般表單回 `303` 到作品頁，圖沒有被接受時回作品管理並寫明原因 | 是 |
| `GET /works/:work` | 草稿和被退回的作品開啟畫布。後台自動核對發布和後續異動 | |
| `POST /works/:work` | 畫布（`step=canvas`）改字色和漸層，送審頁（`step=details`）改名稱和分類。自動儲存帶 `Accept: application/json` 和 `revision`，回同一版的對比、紅框和送審條件。舊表單收到 `303` | 是 |
| `POST /works/:work/picture` | 換圖（`multipart/form-data`）：`picture`。其他的不變 | 是 |
| `POST /works/:work/delete` | 刪除自己的草稿或被退回的作品。`confirm` 要是 `yes`，`revision` 要和作品目前的版本相同。`303` 回 `/`，從作品管理刪除時保留 `state` 篩選 | 是 |
| `GET /works/:work/submit` | 填寫作品資料、閱讀條款和送審。草稿缺項仍可開啟，不能再編輯的作品回作品頁 | |
| `POST /works/:work/submit` | 送審的 `rights` 和 `agree` 都要是 `yes`，`terms` 是頁面上那一版條款的 SHA-256，`revision` 是頁面上那一版作品。送審成功以 `303` 回作品管理並定位作品 | 是 |
| `GET /works/:work/topics` | 本人在架作品目前開放投稿的題材、已選項目和版本 | |
| `POST /works/:work/topics` | 以 `version` 和一個以上的 `subject` 調整開放題材。重新整理只讀取現況，不再送出 | 是 |
| `POST /works/:work/withdraw` | 將送審中的作品撤回成草稿，`revision` 要符合頁面上那一版作品。`303` 回作品頁，從作品管理撤回時保留 `state` 篩選。狀態或版本不符時回 `409` | 是 |
| `GET /?arrange` | 本人每件上架過的作品在設計師頁的順序（#1698、#1818）。讀不到：`503` | |
| `POST /?arrange` | `previous` 是讀到時的順序、`face` 是頁面上的順序、`hidden` 是不在公開頁顯示的作品。帶 `move`（`<卡面代號> up` 或 `down`）時只回移動後的頁面，不儲存；帶 `save=yes` 時儲存，`303` 回作品管理（可加 `state` 保留原篩選）。順序在這段時間變了回 `409` 和目前的順序，後端沒有回應回 `503` 並保留頁面上的順序 | 是 |
| `GET /works/:work/short.png`、`GET /works/:work/long.png` | 預覽：短的帳號、30 個字元的帳號 | |
| `GET /works/:work/copy.png` | HTML 卡片用的縮小卡面 | |
| `GET /works/:work/thumbnail.png` | 縮圖 | |
| `GET /studio.css` | 樣式表 | |
| `GET /editor.js` | 作品管理和作品頁載入的同源程式 | |

`:work` 是作品的代號：32 個十六進位的字，隨機產生。`/works` 底下的每一條都要登入（沒有登入 `303` 到 `/login`）、帳號要確認 Threads（未確認時 `303` 到 `/`），而且只答自己的作品：別人的和不存在的都是同一個 `404`。

這些路徑在網站、app 網域、管理後台的網域上都不存在：那三個網域是後端的 Worker，[`test/apart.test.ts`](test/apart.test.ts) 把兩個 Worker 都跑起來逐條試。審核頁的路徑也一樣；管理後台的網域上有它自己的 `/admin/`（總覽），其餘的都沒有。

### 從別的網站送來的請求

設計師這邊會改動資料的九條路徑，和審核頁會改動資料的六條，照管理後台的做法（ADR-0041；[每個請求怎麼檢查](../worker/docs/admin.md#每個請求怎麼檢查)）看 `Sec-Fetch-Site` 和 `Origin`：`Sec-Fetch-Site` 有的話要是 `same-origin`，`Origin` 有的話要是這個請求自己的來源，兩個至少要有一個。瀏覽器送表單時兩個都會帶。

登入之前的三條（註冊、要驗證碼、試驗證碼）也一樣擋：不然別的網站可以讓設計師的瀏覽器登入到它自己的帳號，或拿這個後台對別人的信箱寄信。

`Referrer-Policy` 是 `same-origin`，不是 `no-referrer`：`no-referrer` 會讓瀏覽器對自己網域的表單也送 `Origin: null`，這裡就會擋下自己的表單（管理後台踩過，[#644](https://github.com/iamreal-tw/iamreal/issues/644)）。這件事只有真的瀏覽器看得出來，所以有[瀏覽器裡走一次](#瀏覽器裡走一次)。

## 帳號、驗證碼、登入狀態

都在一個 Durable Object 裡（[`src/accounts.ts`](src/accounts.ts)），九張表：

| 表 | 存什麼 | 留多久 |
|---|---|---|
| `accounts` | email、已確認的 Threads 帳號、建立時間和設計師編號。舊欄位及遷移見[帳號和兩個 Worker 的分工](docs/accounts-and-workers.md) | 停用設計師帳號時刪除 |
| `disabled` | 被停用的帳號的 email 的雜湊，和停用的時間。帳號本身（email、Threads 帳號、設計師編號）已經刪了 | 一直留著：擋同一個 email 再登入、再註冊（[審核頁](#審核頁)「停用設計師帳號」） |
| `kept` | `works_notice_tried` 記錄上次試著寄送新送審通知的 UTC 小時；舊資料可能有 `notice_tried` | 一直留著 |
| `codes` | 一個 email 最多一組驗證碼：雜湊、到期的時間、錯了幾次；email 還沒有帳號時，連同註冊表單填的 Threads 帳號 | 10 分鐘。用過、錯 5 次、要了新的一組，都馬上刪 |
| `sessions` | 一次登入：cookie 裡那個值的雜湊、email、到期的時間 | 30 天。登出時馬上刪 |
| `sends` | 當天（台灣時間）寄了幾封驗證碼信：照 email、照網路、全部，三種各一個數字。email 和網路存的是連同日期算的雜湊。另記當天寄給設計師的通知總數，以及每個設計師編號上傳的次數 | 只留當天的 |
| `works` | 一件作品，已上架的也在這裡：代號、設計師編號、上傳的時間、名稱、字的顏色、漸層、分類、每塊字的對比、改過幾次；狀態、最近一次送審的時間和那時同意的條款是哪一版、通知信有沒有算過它、退回的理由、維護者通過時填的代號（[送審](#送審)）；上架的時間、圖檔在資料網域的位置，代號換成後端上架用的那一個（[上架](#上架)） | 設計師刪除（通過之後就不能刪），或帳號停用時刪。退回的理由在再次送審時刪 |
| `pictures` | 作品的三張圖（原尺寸、畫預覽用的 1200 寬、縮圖），每張切成 1 MiB 一列 | 和作品一起刪；換圖時換掉。原尺寸的那一張在作品上架時刪：它已經在資料網域上，後面用不到了 |

**刪掉的列，Cloudflare 那邊最多還留 30 天。** SQLite 的 Durable Object 有時間點還原，可以把整份儲存還原到「any point in the past 30 days」（[SQLite-backed Durable Object Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)，2026-12-02 讀的）。還原要物件自己的程式呼叫 `ctx.storage.onNextSessionRestoreBookmark`；這裡的程式沒有呼叫它，部署前的檢查也不讓它出現在建置裡（`checkNoRestore`）。要用它救資料時，先改隱私權說明。隱私權說明照實寫了這 30 天（`design/copy/privacy/` 第 14、16 段）。

過期的列在每次要驗證碼、試驗證碼時清一次，另外每天台灣時間換日時清一次（物件的 alarm），沒有人來的日子也會清。

**帳號在輸入驗證碼之後才建立。** 註冊表單填的 Threads 帳號先跟著驗證碼存 10 分鐘；驗證碼輸入正確，才寫進 `accounts`。沒有收到信的人建不出帳號，也就無法替別人的 email 建立帳號。

**驗證碼**：六位數，每一組出現的機會相同（`newCode`）；10 分鐘內有效；錯 5 次作廢；用一次就刪。不是六位數字的輸入直接拒絕，不算一次。

**只存雜湊，和它擋得住什麼。** 登入狀態的值是 32 個隨機位元組，存的是它的 SHA-256：讀得到儲存的人拿不到能用的 cookie。驗證碼只有一百萬種，存的是 email 加驗證碼的 SHA-256：讀得到儲存的人在那 10 分鐘內可以把一百萬種試完，雜湊擋不住他，只讓驗證碼不會原樣出現在列出來的表裡。能讀這份儲存的只有這個 Worker 和 Cloudflare 帳號的擁有者。

**cookie**：`__Host-studio-session`，`Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`（[`src/headers.ts`](src/headers.ts)）。名稱開頭的 `__Host-` 讓瀏覽器只在有 `Secure`、`Path=/`、沒有 `Domain` 時才收，所以它只屬於後台這一個主機，`iamreal.tw` 底下別的網域設不了也讀不到。網站和過卡的頁面照舊不放 cookie（ADR-0032）。

### 設計師編號

每個帳號有一個設計師編號（[#919](https://github.com/iamreal-tw/iamreal/issues/919)）：`ds-` 加 8 個小寫英文字母或數字，例如 `ds-7k2q9fm4`。這個帳號的卡面上架時，公開的卡面清單用它記錄「這張卡面是誰做的」（[設計師與署名](../worker/docs/face-list.md#設計師與署名)），不寫 email，也不靠署名：兩位設計師可能同名，署名之後也會開放修改（[#774](https://github.com/iamreal-tw/iamreal/issues/774)，還沒有做）。

- **帳號建立時隨機產生**（`src/accounts.ts` 的 `tryCode`），用後端產生卡面代號的同一份程式（`worker/src/generated-id.ts`）。不是從 email 算出來的，也不是流水號：從編號推不回 email，也看不出誰先註冊、一共有幾個帳號。兩個帳號不會取得同一個編號
- **加這一欄之前就有的帳號**，物件啟動時各補上一個編號
- **對應只保存在這裡。** 編號對應哪一個 email，只保存在這個 Worker 的儲存裡；審核頁的「設計師」那一頁列出每一位設計師的編號。上架時，後端取得的是編號和 Threads 帳號，拿不到 email
- **帳號刪除時，編號一併刪除。** 停用設計師帳號時整列刪除，這裡不再保存任何能查出那個編號屬於誰的資料（Cloudflare 的還原點最長再留 30 天，見[帳號、驗證碼、登入狀態](#帳號驗證碼登入狀態)）。同一個 email 之後再註冊，取得的是新的編號，和舊的編號無法對應。舊的編號有沒有被用過，這裡也不記錄；新產生的編號剛好和它相同的機率是 36 的 8 次方（約 2.8 兆）分之一，沒有另外防範
- **已經上架的卡面都會停止提供。** 在架卡面仍列在公開清單，保留設計師編號和目前的署名。禁止使用時才從清單移除。

卡面上架時，編號連同卡面交給後端（[上架](#上架)）；在那之前，編號只在這裡。

### 註冊過和沒註冊過的 email

從回應看不出一個 email 有沒有註冊過（規格 #764 使用者故事 40）。做法是讓兩種情形走同一條路：

| 動作 | 註冊過的 email | 沒註冊過的 email |
|---|---|---|
| 登入頁要驗證碼 | 寄驗證碼 | 寄「還沒有註冊」那一封信，裡面沒有驗證碼。這個 email 在註冊頁送出過、還沒輸入驗證碼的那一筆同時作廢 |
| 註冊頁送出 | 寄驗證碼；輸入後登入原本的帳號，Threads 帳號不被這次填的蓋掉 | 寄驗證碼；輸入後建立帳號 |
| 回應 | 逐位元組相同：輸入驗證碼的那一頁 | 同左 |
| 信寄不出去 | 「現在寄不出驗證碼，請稍後再試」 | 同左 |
| 算進當天的上限 | 是 | 是 |
| 驗證碼輸入錯誤 | 同一頁、同一句 | 同一頁、同一句 |

輸入驗證碼那一頁的「重新寄送驗證碼」把上一頁的表單原樣再送一次：從註冊頁來的再送註冊的三個欄位，從登入頁來的再送 email。所以不用替「註冊到一半」多留任何東西。

**別人拿你的 email 註冊，建不出掛著他署名的帳號。** 驗證碼只寄到你的信箱，他拿不到。你自己從登入頁進來時，他那一筆作廢；之後他再送一次、你收到驗證碼並在登入來的那一頁輸入，也建不出帳號：建立帳號要輸入驗證碼的那一頁帶著註冊表單填的 Threads 帳號，而且和存著的相同（`tryCode`）。

兩種都寄一封信，所以回應花的時間也不靠有沒有帳號來分。代價是登入頁會對沒註冊過的 email 寄一封信；註冊頁本來就會對任何 email 寄信，每天的三個上限管的就是這件事。

## 作品

已確認 Threads 帳號的設計師上傳卡面、看檢查和預覽的地方（[#769](https://github.com/iamreal-tw/iamreal/issues/769)）。程式是 [`src/picture.ts`](src/picture.ts)（圖）、[`src/work.ts`](src/work.ts)（型別和上限）、[`src/work-pages.ts`](src/work-pages.ts)（頁面），存在 `src/accounts.ts`；測試是 [`test/works.test.ts`](test/works.test.ts)。

**圖怎麼收。** 圖是別人傳進來的檔案，所以：

1. 先看登入、Threads 帳號是否已確認、還能不能上傳，再讀內容；讀到 12 MiB（加表單自己的幾行）就停；`Content-Length` 寫得更大的直接拒絕，沒有寫或寫得不對也過不了這個上限
2. 照後端收卡面的同一份程式讀（`worker/src/png-read.ts`）：檔頭是 PNG、2022 × 1276、8 位元的 RGB 或 RGBA、不交錯、沒有透明、讀得到最後，最後之後沒有別的東西。尺寸在解壓縮之前就看；解壓縮用自己的程式（`worker/src/inflate.ts`），輸出只有這個尺寸該有的大小，多一個位元組就拒絕。檔名和瀏覽器說的類型不看
3. **不保存原本的檔案。** 從讀出來的像素重新寫一張 PNG，裡面只有尺寸和像素。中繼資料不是一種一種挑出來刪的，是沒有抄過去：作者、地點、軟體、色彩描述檔，不認得的也一樣沒有。重新寫的檔最大約 7.7 MB，小於後端收卡面的 12 MiB

**圖存放在哪裡。** 存放在帳號的 Durable Object 裡，不用 R2 的儲存桶：沒有公開的網址可以設錯，不用多一個綁定、生命週期規則和儀表板的設定；停用設計師帳號時，帳號、作品和圖在同一筆交易裡刪掉。讀圖只有上面那幾條路徑，每次都看登入，回應是 `no-store`。

**字讀不讀得清楚**是後端上架時的同一份檢查（`worker/src/face-check.ts`；對比要 3 以上，[#922](https://github.com/iamreal-tw/iamreal/issues/922)），兩個 Worker 各包一份。六塊字各用兩個帳號量（`@alice` 和一個 30 個字元的），在上傳、換圖、換字的顏色、開關漸層時量，量的是原尺寸的圖。頁面寫每一塊沒過的字量出多少、要多少。沒過也可以存著。這裡的結果是給設計師看的；上架時後端自己再量一次（[上架](#上架)）。

**預覽**是後端畫連結預覽圖的同一份程式畫的（`worker/src/pages/card-image.ts`），看的時候才畫，不存；字讀不清楚的地方在那一張上畫紅框。沒有紅框的預覽和後端畫的逐位元組相同（測試比對）。網站不會為了讓字清楚而加深設計師的圖（維護者 2026-12-03，#769）。

**上限**，都是程式裡的常數（`src/work.ts`）：

| 上限 | 多少 | 到了的時候 |
|---|---|---|
| 一張圖 | 12 MiB（`FACE_MOST_BYTES`，後端的上限） | `413`，頁面寫原因 |
| 一個帳號還沒上架的作品 | 10 件（規格 #764）。已上架的不算 | 沒有上傳的表單；仍然送出請求時回 `409` |
| 一個帳號一天上傳 | 30 次，新的和換圖合計，沒被接受的也算 | `429`，頁面寫明天再上傳 |
| 同時處理的上傳 | 每一份執行中的 Worker 2 件（`src/uploads.ts`） | `503`，頁面寫過一分鐘再上傳；不算進每天的次數 |
| 整個後台還沒上架的作品 | 500 件 | `503`，頁面寫空間滿了、寫信給我們。換圖、儲存、刪除照常 |

同時 2 件是因為 Cloudflare 給每一份執行中的 Worker 128 MB，所有請求共用，處理一件最多用掉約 50 MB。不排隊等：Worker 裡一個請求等另一個請求，那一個斷線時就永遠等不到。一件最多算 2 分鐘，斷線的上傳不會一直佔著。

500 件是因為作品和登入在同一個物件：一個 SQLite 的 Durable Object 最多 10 GB（[Limits](https://developers.cloudflare.com/durable-objects/platform/limits/)），滿了之後連登入都寫不進去。一件作品的三張圖最多約 11 MB，500 件約 5.4 GB。已上架的作品不算在 500 件裡，每一件留下的兩張小圖最多約 3 MB，剩下的 4.6 GB 放得下約 1,500 件；接近時要再算一次。要放更多件時，把圖搬到 R2，不是把數字調大。

同時改同一件作品時，每次寫入都比對改過幾次（`revision`）：對比是照舊的那一份量的，就重量再寫，所以存著的對比總是現在這張圖、現在這種字的。

### 送審

一件作品的狀態（規格 #764）：

| 狀態 | 設計師能做什麼 | 怎麼離開 |
|---|---|---|
| 草稿 `draft` | 改、換圖、刪除、送審 | 送審 → 送審中 |
| 送審中 `in_review` | 撤回後可刪除 | 撤回 → 草稿；維護者通過或退回 |
| 被退回 `returned` | 和草稿相同 | 再次送審 → 送審中 |
| 已通過 `approved` | 看 | 後端上架 → 已上架；後端不讓它上架 → 送審中（[上架](#上架)）。後端沒有回應時留在這裡 |
| 已上架 `listed` | 看 | 不離開：上架的卡面不能改。要下架，由維護者在管理後台下架，這裡的狀態不會跟著變（#774） |

- **能送審的作品**有名稱、至少一個分類、每一塊字都清楚（`src/work.ts` 的 `missingOf`）。伺服器在寫入的那一筆交易裡檢查已經保存的作品，不採用頁面送來的內容
- **送審之後不能改。** 改作品的每一次寫入都只對草稿和被退回的作品有效，所以維護者看到的就是他通過的那一份。審核頁和送審頁的表單另外帶著頁面上那一版作品（`revision`）；作品已經不是這一版時，伺服器不會通過、退回或送審，請對方重新查看
- **條款原稿**見[卡面投稿及授權條款](../design/face-terms.md)的「條款」。送審頁的文字和條款雜湊由 `test/copy.test.ts` 比對
- **撤回**只接受送審中的同一版作品。撤回後保留圖檔、名稱、字的顏色、漸層及分類，並更新 `revision`。撤回時不寄信。維護者送出通過或退回時，作品如果已經撤回成草稿，審核頁會顯示「設計師已經撤回這件作品」
- **同意的是哪一版**：和送審的時間一起存的，是那一版條款全文的 SHA-256。頁面的表單帶著這個雜湊；它和現行條款的雜湊不同時，伺服器不接受這次送審，請設計師重新閱讀。要從雜湊找回是哪一版的文字，對 `git log design/face-terms.md` 的每一版算一次：

  ```sh
  git show <提交>:design/face-terms.md | awk '/^## /{f=($2=="條款")} f&&!/^## /&&NF' | tr -d '\n' | shasum -a 256
  ```

- **卡面的代號**只有維護者在審核頁填得到，存在作品的那一列；設計師的頁面讀作品時不讀那一欄（`WORK_COLUMNS`）

### 上架

維護者按「通過」之後，這裡馬上請後端上架那張卡面（[`src/listing.ts`](src/listing.ts)；[#771](https://github.com/iamreal-tw/iamreal/issues/771)、ADR-0043「兩邊之間的兩條線」）。測試是 [`test/listing.test.ts`](test/listing.test.ts)：兩個 Worker 在同一個本機的 workerd 裡，照 `wrangler.jsonc` 的綁定接起來。

上架使用具名入口 `ForStudio` 的 `list` 方法。入口沒有公開網址，下架、重新上架、改分類和改預設卡面都由管理後台處理。

[上架請求與舊資料](docs/listing.md)

| 後端的回答 | 作品 | 維護者看到 | 信 |
|---|---|---|---|
| 上架了 | 已上架。存後端給的代號、上架的時間、圖檔的位置；刪掉原尺寸的圖 | 回到待審的作品 | 寄「已上架」給設計師，信裡有網站的首頁和圖檔的公開網址，沒有作品的名稱 |
| 不讓它上架 | 回到送審中；除了分類，維護者通過時填寫的資料都會清除 | 審這件作品的那一頁，寫是哪一項沒過（按「通過」時填的還在；按「上架」的話要重新填）；改了再按「通過」，或退回 | 不寄 |
| 沒有回應，或後端寫不進儲存桶 | 留在已通過，設計師不能改也不能刪 | 「還沒有上架」。待審的作品那一頁多一段「已通過、還沒上架的作品」，按「上架」用同樣的資料再試一次 | 不寄 |

- **重複要求是安全的。** 通過之後作品不再變動，所以每一次交給後端的都一樣；這件作品已經上架時，後端回原來那一張。所以後端已經上架、回應卻沒有送達時，再按一次得到的是同一張卡面，保存的是同一個代號。同時按兩次，只有先寫進來的那一次寄信
- **設計師看到的連結**是首頁和圖檔的網址。打開就選好這張卡面的連結還沒有做
- **通過之後不能刪除。** 那時後端可能已經上架了，刪掉這裡的紀錄，卡面還在清單裡，就沒有人知道它是哪一件。要求下架是 #774
- **帳號停用時還有已通過、沒有回應的作品**：作品跟著帳號刪掉，這裡就不知道後端有沒有上架過它。停用設計師帳號後，到管理後台的「卡面」看那個設計師編號的卡面。在後端處理的同時停用設計師帳號、而後端上架了的話，按「通過」的那一頁會寫出來
- **沒有回應或寫入失敗時，即時紀錄有一行** `work_not_listed`，帶錯誤的名稱，不帶作品和設計師的資料
- 先部署後端，再部署設計師後台。到管理後台的「分類和排列」核對[投稿題材](../worker/docs/face-list.md#正式網站上線時的-27-張卡面)。既有的 `taiwan`、`plants`、`animals`、`food`、`nature`、`culture`、`other` 沿用原本的投稿資格。新建或刪除後重建的分類要按「開放投稿」，沒有卡面也可以開放。在「編輯名稱和說明」填一句收錄方向，設計師勾選題材時會看到。七類的初始說明也列在那一節。編輯和審核頁都從 `ForStudio.topics` 讀取清單。停止接受投稿不會移除卡面原有的分類。

## 審核頁

維護者停用設計師帳號和審核作品的地方，在設計師後台自己的網域上、`/admin/` 底下（ADR-0043「審核頁」，[#768](https://github.com/iamreal-tw/iamreal/issues/768)）。程式在 [`src/review/`](src/review)，測試在 [`test/review.test.ts`](test/review.test.ts)。做法照管理後台（ADR-0041；[管理後台](../worker/docs/admin.md)）：Cloudflare Access 擋在前面，Worker 自己再驗一次 JWT，會改動資料的請求檢查來源，一張路徑表標明每一條誰可以用。

它不在管理後台裡，因為管理後台在後端：放在那裡，後端就要讀得到設計師的 email（ADR-0043 Considered Options）。審核頁和管理後台共用側欄，各自連往同一環境的另一個後台。見[審核件數](docs/review-counts.md)。

### 每個請求怎麼檢查

路徑在 `/admin/` 底下的請求，主機對了之後照這個順序（[`src/review/index.ts`](src/review/index.ts)），不看路徑：

1. 環境沒有設定 `REVIEW`：`404`，這個環境沒有審核頁。有但形式不對：`500`
2. `Cf-Access-Jwt-Assertion` 的 JWT 驗不過：`403`。驗的是 [`worker/src/access-jwt.ts`](../worker/src/access-jwt.ts)，和管理後台同一個檔：簽章、`iss`、`aud`、`exp`、`nbf`，金鑰照 `kid` 從團隊網域的 `certs` 讀（讀幾次、留多久見 [`worker/src/access-jwt.ts`](../worker/src/access-jwt.ts)）。這是這個 Worker 唯一向外送的請求，部署前的檢查只准這一個 `fetch(`；團隊網域只能是 `https://<名稱>.cloudflareaccess.com`
3. 方法和路徑不在路徑表裡：`404`
4. 這條路徑不是這種身分能用的：`403`
5. 會改動資料的路徑，瀏覽器說是別的網站送來的，或 `Sec-Fetch-Site` 和 `Origin` 兩個都沒有：`403`
6. 那條路徑的回答

這裡不算照 IP 的上限：Access 擋在前面，請求是維護者的。設計師登入用的 cookie 在這裡沒有用，只看 JWT。

### 路徑

路徑表是 [`src/review/routes.ts`](src/review/routes.ts) 的 `REVIEW_ROUTES`，就是全部；`test/review.test.ts` 把它再抄一次，逐條試：沒有有效的 JWT、service token 的 JWT、送到別的網域、從別的網站送來，都被拒絕。

| 方法和路徑 | 做什麼 | 改動資料 | 誰能用 |
|---|---|---|---|
| `GET /admin/` | `303` 到 `/admin/works` | | 維護者 |
| `GET /admin/admin.css` | 兩個後台共用的樣式 | | 維護者 |
| `GET /admin/review.js` | 申請和停用清單：首次確認直接送出，更換、拒絕和停用先開核對視窗；重新查詢 | | 維護者 |
| `GET /admin/registrations` | 首次確認和更換 Threads 帳號的申請、代碼及申請時間 | | 維護者 |
| `POST /admin/registrations/confirm`、`reject` | 核對設計師編號、帳號、代碼及申請時間。只有確認才寄信 | 是 | 維護者 |
| `GET /admin/designers` | 設計師：email、Threads 帳號、設計師編號；被停用的只有數量 | | 維護者 |
| `POST /admin/designers/disable` | 停用設計師帳號前核對 `email`、`designer` 和清單顯示的 `threads`，`confirm` 要是 `yes`；再請後端讓這個設計師編號的卡面停止提供，後端沒有回覆時 `503`、帳號保留。`303` 回清單 | 是 | 維護者 |
| `GET /admin/works` | 待審的作品，最早送審的在最前面：縮圖、名稱、署名、送審的時間 | | 維護者 |
| `GET /admin/works/:work` | 審一件作品：設計師的 email、署名、連結，檢查的結果，兩張帳號預覽和 mini 卡面，通過和退回的表單 | | 維護者 |
| `GET /admin/works/:work/picture.png`、`short.png`、`long.png`、`thumbnail.png`、`small.png` | 它的原尺寸的圖、兩張預覽、縮圖、mini 卡面 | | 維護者 |
| `POST /admin/works/:work/approve` | 通過並上架：`subject`（至少一個）、`code`（可以留空）、`revision`。上架了：寄「已上架」的信，`303` 回待審的作品。後端不讓它上架：`409`，同一頁寫原因。後端沒有回應：`502` | 是 | 維護者 |
| `POST /admin/works/:work/list` | 已通過、還沒上架的作品，再請後端上架一次。沒有欄位。回答和上一條相同 | 是 | 維護者 |
| `POST /admin/works/:work/return` | `revision` 和至少一個 `rule` 或一段 `reason`（最多 1000 個字）。寄「被退回」的信，`303` 回待審的作品 | 是 | 維護者 |

`/admin/works/` 底下的路徑只提供送審中的作品，其他作品和查不到的作品通常回 `404`。送出通過或退回時，作品如果已撤回成草稿，回 `409` 並顯示撤回訊息。`list` 只給已通過、還沒上架的作品，其他的回 `409`。

**service token（AI）什麼都不能用。** 管理後台讓 AI 用 service token 讀回饋（ADR-0041）；這裡每一條路徑都只給維護者，service token 的 JWT 一律 `403`。審核頁上有設計師的 email，隱私權說明寫的是只有維護者和設計師本人看得到（`design/copy/privacy/` 第 16 段）。Access 應用程式也不用發 service token。

設計師填的署名、連結和作品的名稱都是陌生人打的字，頁面上只當文字顯示，連結不能點（[`src/review/pages.ts`](src/review/pages.ts)、[`src/review/work-pages.ts`](src/review/work-pages.ts)）。頁面的字逐字照 `design/copy/studio.md`「審核頁」。

### 停用設計師帳號

停用設計師帳號會刪除帳號、登入狀態、驗證碼和作品。停用紀錄只保留 email 的雜湊和停用時間。

**上架的卡面先停止提供。** 停用和設計師自行刪除帳號都先請後端讓這個設計師編號的卡面全部停止提供，後端回覆完成才刪帳號；後端沒有回覆時帳號保留，頁面請人再按一次（[核對換 Email 和刪除帳號](docs/accounts-and-workers.md#核對換-email-和刪除帳號)）。

**停用設計師帳號後**，這個 email 在登入頁或註冊頁送出時，畫面和其他 email 完全相同（到「輸入驗證碼」那一頁），寄出的是「帳號已經停用」那一封信，裡面沒有驗證碼，所以登不進來、也註冊不了。做法和「還沒有註冊」那一封相同（[註冊過和沒註冊過的 email](#註冊過和沒註冊過的-email)）：從畫面看不出這個 email 的設計師帳號有沒有被停用，只有收得到那個信箱的人知道。這封信照算進當天的三個上限。

**設計師帳號停用後無法恢復。** email 已經刪了，留下的雜湊認不出是誰；審核頁上被停用的帳號只有數量。按錯了，只能請對方換一個 email 註冊，所以按鈕前面有一個要先勾的方塊。

**留下的雜湊擋得住什麼。** 它是 `studio-disabled` 加 email 的 SHA-256，沒有加日期或密鑰：讀得到儲存的人，拿一個他已經知道的 email 算一次，就知道這個 email 的設計師帳號有沒有被停用過；從雜湊反推不出他不知道的 email，除非一個一個猜。它一直留著，不會自動刪。隱私權說明照實寫（第 14、16 段）。

### 通過、退回

| 動作 | 作品 | 信 |
|---|---|---|
| 通過 | 狀態改成已通過；分類換成維護者勾的；存維護者有填的代號（格式照 `isFaceCode`，[#786](https://github.com/iamreal-tw/iamreal/issues/786)）。接著馬上請後端上架（[上架](#上架)）；代號有沒有別的卡面用過，由後端看 | 上架了就寄「已上架」給設計師。信寄不出去時作品照樣上架，頁面告訴維護者信沒有寄出 |
| 退回 | 狀態改成被退回，存理由 | 寄「被退回」給設計師，信裡沒有作品的名稱和理由。信寄不出去時作品照樣退回，頁面告訴維護者信沒有寄出 |

### 送審通知信

每小時 UTC 最多嘗試一次，失敗的作品計入下個小時。退回再送審的作品重新計入。收件人由 `REVIEW.notify_to` 決定，信內只有件數和審核頁的網址。

### 為什麼審核頁要自己的 Access 應用程式

審核頁和管理後台是同一個團隊、同一種登入（一次性密碼、同一份名單），但各有一個 Access 應用程式，AUD 不同。

Access 把維護者的 JWT 放在每個請求的標頭裡交給 Worker，所以後端的 Worker 看得到維護者送給管理後台的每一個 JWT。兩邊共用一個應用程式的話 AUD 相同，後端被入侵時可以拿那個 JWT 來問審核頁，讀到設計師的 email：「後端拿不到設計師的 email」（ADR-0043）就不成立了。AUD 不同，管理後台的 JWT 在這裡驗不過（`test/review.test.ts`、`test/apart.test.ts`）。

部署前的檢查擋這件事（[`scripts/deploy-build-checks.ts`](scripts/deploy-build-checks.ts) 的 `configurationProblems`）：兩個環境的 `REVIEW.aud` 彼此相同，或和任一環境的 `ADMIN.aud` 相同，都不過；`REVIEW.team_domain` 要和同一個環境的 `ADMIN.team_domain` 相同。

反過來也一樣：設計師後台被入侵時，拿得到的是審核頁的 JWT，在管理後台驗不過。

## 寄信

[`src/mail.ts`](src/mail.ts) 是唯一寄信的地方，一個介面 `sendMail`：寄給誰、哪一種信。信是純文字，內文在 [`src/mails.ts`](src/mails.ts)，逐字照 `design/copy/studio.md`「信」（[`test/copy.test.ts`](test/copy.test.ts)）。

用 Cloudflare 的 Email Service，從 `no-reply@studio.iamreal.tw` 寄；測試環境的後台也從這個地址寄，寄件的網域只登記這一個。寄不出去時，即時紀錄多一行 `mail_not_sent`，寫哪一種信和 Email Service 的錯誤代碼（`E_…`），不寫地址；設計師看到「現在寄不出驗證碼，請稍後再試」，那一組驗證碼作廢。

| 信 | 寄給誰 | 什麼時候 |
|---|---|---|
| 驗證碼 | 輸入的 email | 註冊頁、登入頁送出 |
| 還沒有註冊 | 輸入的 email | 登入頁送出，這個 email 沒有帳號 |
| 帳號已經停用 | 輸入的 email | 註冊頁、登入頁送出，這個 email 的帳號被停用過 |
| 更換 Email 的驗證碼 | 新信箱 | 申請更換 Email |
| 已更換 Email | 原信箱 | 更換成功 |
| 帳號已確認 | 設計師 | 確認 Threads 帳號 |
| 被退回 | 設計師 | 維護者按「退回」 |
| 已上架 | 設計師 | 維護者按「通過」（或之後按「上架」），後端上架了 |
| 有新的送審 | 維護者（`REVIEW.notify_to`） | 每小時的排程，有還沒通知過的送審時 |

註冊、登入、更換 Email 的驗證碼和「還沒有註冊」「帳號已經停用」共用驗證碼上限。更換成功、確認帳號和審核結果用[通知額度](#每天-200-封怎麼分)。

Email Service 的文件怎麼寫的（2026-12-02 讀的；儀表板上的數字沒有對，見「還沒對過的」）：

| 問題 | 文件寫的 | 出處 |
|---|---|---|
| 寄給沒有驗證過的收件人要什麼 | Workers 的付費方案，加一個登記過的寄件網域 | [Limits](https://developers.cloudflare.com/email-service/platform/limits/) |
| 每月含幾封 | 付費方案每月 3,000 封，之後每 1,000 封 0.35 美元 | [Pricing](https://developers.cloudflare.com/email-service/platform/pricing/) |
| 新帳號每天能寄幾封 | 沒有數字：「New accounts start with a conservative daily quota and scale up over time.」到了上限，綁定丟 `E_DAILY_LIMIT_EXCEEDED`；可以填表申請調高。2026-12-05 在儀表板查到每天 200 封，啟用前要再查 | 同 Limits |
| 信的內容留多久 | Message preview 約 7 天，新的寄件網域預設打開 | [Logs](https://developers.cloudflare.com/email-service/observability/logs/)、[Domains](https://developers.cloudflare.com/email-service/configuration/domains/) |
| 寄送紀錄（有收件的 email）留多久 | 活動紀錄那一頁沒有寫保存多久，只寫可以篩選 30 分鐘到 30 天或自訂的範圍。數據那一頁寫「Metrics can be queried (and are retained) for the past 31 days.」，它的事件資料裡有收件地址那一欄 | Logs、[Metrics and analytics](https://developers.cloudflare.com/email-service/observability/metrics-analytics/) |
| 還在 Beta 嗎 | 首頁標「Email Sending Beta」 | [Email Service](https://developers.cloudflare.com/email-service/) |

所以隱私權說明寫「信件的內容由 Cloudflare 保存約 7 天」，寄送紀錄只寫「有收件人的電子郵件地址」、不寫天數（`design/copy/privacy/` 第 16 段）。

**還沒對過的**：儀表板上寄送紀錄實際留多久。要登入 Cloudflare 才看得到，留給維護者。

## 限流

設計師後台的請求另算，不和後端的七類混在一起（ADR-0026 第三層）：設計師後台被灌，不會用掉過卡的額度，反過來也一樣。

**照 IP，一分鐘**（Workers 的 Rate Limiting 綁定，[`src/limits.ts`](src/limits.ts)）：

| 綁定 | 算哪些請求 | 現在的上限 |
|---|---|---|
| `RATE_STUDIO` | 每一個請求 | 每個網路 60 秒 120 次 |
| `RATE_STUDIO_CODES` | `POST /signup`、`POST /login`、`POST /login/code` | 每個網路 60 秒 10 次 |

IPv4 照單一位址、IPv6 照 /64，讀法就是後端的那一份（`worker/src/network.ts`）。兩個綁定的週期都要是 60 秒：`Retry-After` 和頁面上的「過一分鐘」說的是它，部署前的檢查會看。超過回請求太多的那一頁。綁定的計數是 Cloudflare 每台機器各算各的，擋的是同一條連線灌進來的請求（[限流](../worker/docs/rate-limits.md)量過）。

**寄驗證碼，一天**（台灣時間，所以畫面上的「請明天再試」就是設計師的明天；數字存在帳號的 Durable Object 裡，整個後台只有一份）：

| 設定 | 算什麼 | 現在的上限 |
|---|---|---|
| `CODES_PER_EMAIL_PER_DAY` | 寄到同一個 email 的信 | 5 |
| `CODES_PER_NETWORK_PER_DAY` | 同一個網路要來的信 | 5 |
| `CODES_PER_DAY` | 整個後台寄出的驗證碼等信件 | 正式 40，測試 20 |

到了任何一個上限，回「今天寄出的驗證碼已達上限，請明天再試」，不寫是哪一個；那一次不寄信、三個數字都不加。信寄不出去的那一次照算。調整上限時要把兩個環境合起來算。

同一個網路的上限訂得比全站的低很多，一個網路最多用掉全站額度的一小部分（正式 40 封裡的 5 封），少數幾個網路用不完。代價是共用同一個網路的設計師（例如學校、公司）也共用這 5 封。

### 每天 200 封怎麼分

兩個環境和後端的回饋通知共用同一個 Cloudflare 帳號。依 [Email Service 的限制](https://developers.cloudflare.com/email-service/platform/limits/)（2026-12-18 核對），每天的額度按帳號算，可能自動調整。寄到這個帳號已驗證的收件地址不計入每日額度，仍受短時間寄送量的限制。

| 每個台灣日 | 正式 | 測試 | 兩個台灣日合計 |
|---|---:|---:|---:|
| 驗證碼等信件 `CODES_PER_DAY` | 40 | 20 | 120 |
| 設計師通知 `NOTICES_PER_DAY` | 25 | 10 | 70 |
| 合計 | 65 | 30 | 190 |

文件沒寫換日時間，按一個額度日橫跨兩個台灣日算。以 2026-12-05 查到的 200 封為準，剩 10 封。兩個後台的送審通知和兩個後端的[回饋通知](../worker/docs/feedback.md)各每個 UTC 小時最多試一次，合計每 24 個整點最多 96 封。四處都要寄到同一個已驗證的維護者地址。若收件地址失去驗證，190 封以外還要算這些信，先停下來重分額度或申請調高。

部署建置檢查兩個環境的上限和收件地址。[測試](test/config.test.ts)讀兩個 Worker 的設定檔，無法查帳號目前的額度和驗證狀態。維護者在 Email Service 核對這兩項、其他寄件用量和寄件網域能否寄到未驗證地址，確認可用額度足夠才啟用。改額度時一起改設定、檢查和測試。

兩種額度都先計數，寄送失敗也算。驗證碼寄送失敗會作廢，畫面回報寄不出去。設計師通知達上限或寄送失敗時，畫面提示通知信沒寄出，已確認的帳號、更換的 Email 或審核結果照樣生效，不自動補寄。送審與回饋通知失敗，下個小時再計入。

一個 email 一天 5 組驗證碼、每組 5 次，一天最多猜 25 次，一百萬種裡面。

**這些上限可以被拿來擋人，這是已知的代價。** 知道一個設計師 email 的人，對它要 5 次驗證碼，那個 email 當天就登不進來；對一組還有效的驗證碼連錯 5 次，那一組就作廢；全站要滿當天的上限，整個後台當天就寄不出驗證碼。已經登入的人不受影響（登入狀態 30 天）。上限放寬就是讓別人能對同一個信箱寄更多信，兩邊只能取一個；被擋的那一天，設計師看到的是「今天寄出的驗證碼已達上限，請明天再試」。

**照網路算一天，要記住網路一天。** `sends` 表裡存的是「日期加網路」的 SHA-256，不是位址本身，隔天就刪；IPv4 只有四十多億種，讀得到儲存的人算得回來，所以這不算不存。它不進連線紀錄，也沒有別的地方存 IP：被擋下的請求、其他的請求都不寫任何東西，設計師後台不寫連線紀錄、不送使用統計（它沒有那兩個綁定）。

## 頁面送的標頭

回應的標頭定義在 [`src/headers.ts`](src/headers.ts)。收錄標頭的例外見[卡面設計規範](docs/guidelines.md#搜尋引擎收錄)，編輯頁的例外見[作品編輯器](docs/accounts-and-workers.md#作品編輯器)。其他標頭的理由和管理後台相同：

| 標頭 | 值 | 為什麼 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | 只載入自己的樣式表和圖，表單只送回自己，頁面不能被嵌入 |
| `Cache-Control` | `no-store` | 頁面上有 email，任何快取都不留 |
| `Referrer-Policy` | `same-origin` | 見上面「從別的網站送來的請求」 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 打開這一頁的頁面、這一頁打開的頁面都碰不到它 |
| `X-Content-Type-Options` | `nosniff` | 回應照它寫的型別讀 |
| `X-Robots-Tag` | `noindex` | 只有正式網站的卡面設計規範可供搜尋引擎收錄 |

唯讀作品頁用 `script-src 'self'` 載入 `/editor.js`，讓設計師留在原作品頁查閱規範。作品數達上限、頁上沒有上傳表單時，這些頁面只需開放同源程式。

為了在原清單核對對象、失聯後先查詢而不重送，只有 `/admin/registrations` 和 `/admin/designers` 的清單允許載入同源的 `/admin/review.js`。`connect-src` 只列出該頁的清單和表單位址，無須讀取另一頁或另一個後台。回應格式與通知失敗的處理見 [審核頁](src/review/index.ts)和[瀏覽器測試](../web/test/worker-studio-decisions.ts)。

在根目錄執行 `node --experimental-strip-types web/test/worker-studio-decisions.ts --demo` 開啟本機 Chrome 演練，使用假帳號、測試金鑰和模擬信箱。回到終端機按 Enter 結束，重新執行可重設資料。省略 `--demo` 會執行瀏覽器測試，截圖在 `web/test-output/worker-studio-decisions/screens/`。

作品管理、帳號設定、排序與登入後的規範頁用 `script-src 'self'` 載入 `/desk.js`，在瀏覽器內切換內容並還原閱讀位置。作品管理頁另載入同源的 `/editor.js`，還原同一分頁的篩選與作品位置。有上傳表單時，`img-src` 也允許 `blob:`，並開放 `connect-src 'self'`，供本機轉檔預覽和批次上傳。等待確認頁及編輯頁的同源程式見[作品編輯器](docs/accounts-and-workers.md#作品編輯器)。

只有 `/trial` 載入 `/trial.js`。這一頁允許同源程式（`script-src 'self'`），圖片只用瀏覽器在本機產生的網址（`img-src blob:`）。為了讓檢查對比時仍能操作預覽，`worker-src blob:` 只允許從本機產生的網址啟動背景程式。程式由 `scripts/ui-assets.ts` 打包進 `/trial.js`，選圖後不用另行下載。`connect-src` 和 `form-action` 都設為 `'none'`。在根目錄執行 `node --experimental-strip-types web/test/worker-studio-trial.ts`，逐步核對瀏覽器送出的請求，清單和三種寬度的畫面在 `web/test-output/worker-studio-trial/`。

2026-12-16 在 macOS 的無頭 Chrome 158 量測。用 Canvas 各輸出一張 2022 × 1276 的純色 PNG（灰階 0、148、149、255），把同一份位元組交給瀏覽器背景程式與 Node 的 `measureKept`。五種外觀、兩個帳號、六區共 240 筆原始數值完全相同。從建立背景程式到收到結果，每張 273–311 毫秒；主執行緒每 10 毫秒的計時器在這段期間各執行 27–30 次，最長間隔 12.6 毫秒。這是這台電腦的量測，不含選圖和轉檔。瀏覽器無法啟動背景程式或量測不完整時，只提供預覽。

頁面的字逐字照 `design/copy/studio.md`（`test/copy.test.ts`）。樣式表（[`src/style.ts`](src/style.ts)）用 `design/tokens.json` 的數值、系統的字體，不帶字型檔（[`test/style.test.ts`](test/style.test.ts)）。

## 測試的工具

[`test/harness.ts`](test/harness.ts) 把測試專用的建置在本機的 workerd 跑起來。測試專用的建置（[`test-build/`](test-build)）是 `src/index.ts` 前面加幾扇門，部署的建置裡沒有（`test/config.test.ts`）：

- 時鐘：`#target` 換成 `test-build/target.ts`
- 寄信的綁定換成一個收著信的替身，測試讀得到每一封；也可以讓它每一封都失敗
- 連到後端的綁定換成一個替身：要它上架什麼都答應，測試讀得到它被要求了什麼，也可以選它的回答、讓它沒有回應，或換回真的綁定（`startWithBackEnd`，兩個 Worker 一起跑時）。單獨跑時用的設定檔沒有 `services` 那一行，因為本機的 workerd 找不到綁定的 Worker 就不啟動
- 蓋掉設定（每天的上限；瀏覽器的測試把網域蓋成 `127.0.0.1`）
- 帳號的物件多幾扇門：跑一次清理、列出每一張表的每一列、把作品補到某個件數、把帳號變回有設計師編號之前的樣子、把作品變回能送審之前的樣子、把作品變成在舊版條款下送審的、全部清空
- Access 團隊網域的金鑰換成測試自己做的（`worker/test/access.ts` 簽 JWT，和管理後台的測試同一個工具），不向任何主機要
- 一扇門跑一次每小時的排程

| 測試 | 看什麼 |
|---|---|
| `test/studio.test.ts` | 路徑表；註冊到登出走一次；驗證碼錯的、過期的、用過的、錯 5 次；只存雜湊；註冊過和沒註冊過的 email 的回應逐位元組相同；沒登入、登出之後、別人的 cookie、從別的網站送來的請求 |
| `test/review.test.ts` | 審核頁的路徑表；每一條在沒有有效的 JWT、管理後台的 JWT、service token、別的網域、別的網站送來時都被拒絕；註冊後直接出現在設計師清單；停用設計師帳號後不能登入、不能再註冊，只留雜湊；通知信裡沒有設計師的資料 |
| `test/works.test.ts` | 上傳到兩張預覽，和後端畫的逐位元組相同；讀不清楚的字；換字、換圖、刪除；每一種不收的檔；存著的檔只有尺寸和像素；沒登入、登出後、別的設計師都讀不到也改不了；別的網站改不了；停用設計師帳號時一起刪；同時改同一件時，存著的對比是現在這張圖的；每一種上限；送審、退回、改了再送、通過，設計師和維護者各看到什麼；同意的時間和條款的版本；少一樣就不能送審；送審之後改不了；設計師看不到代號；通知信 |
| `test/listing.test.ts` | 和後端一起跑：通過之後卡面在清單裡、圖在資料網域、公開的清單檔多一行，設計師看到「已上架」、收到信；後端產生的代號就是這裡存的；被拒絕時清單和資料網域沒有多任何東西；同時按兩次只多一張；後端的網域到不了那個入口。和替身跑：沒有回應之後再按一次；寄不出信；每一種拒絕的字；已上架的不能刪、不算在 10 件裡 |
| `test/limits.test.ts` | 照 IP 的兩類；每天的三個上限；存的是雜湊；過期的東西什麼時候刪 |
| `test/copy.test.ts` | 每一頁和每一封信的字就是 `design/copy/studio.md` 的 |
| `test/style.test.ts` | 樣式表的數值是 `design/tokens.json` 的 |
| `test/config.test.ts` | 設定檔的白名單；後端的設定檔沒有設計師後台的東西；部署的建置的綁定、裡面沒有測試專用的程式和後端的程式 |
| `test/apart.test.ts` | 和後端一起跑：這裡的路徑在後端的三個網域上不存在；註冊、登入、登出的前後，後端公開的檔（證明紀錄、指紋）和連線紀錄逐位元組相同 |

### 瀏覽器裡走一次

`web/test/worker-studio.ts`（`web/` 的 `pnpm test:worker` 的一部分，PR 上由 `browser` 那個檢查跑）用無頭的 Chrome。維護者審核用另一個帶著 JWT 的分頁，設計師用後端替身收到的驗證碼登入。測試也會核對瀏覽器自己帶的 `Origin` 和 `Sec-Fetch-Site`、腳本不能讀取的 cookie、編輯器的 CSP 和送出的請求。

本機是 http。Chrome 只在位址是這台電腦自己的時候才收 http 來的 `Secure` cookie，所以這個測試把測試專用的建置的網域蓋成 `127.0.0.1`（`CONTRIBUTING.md`「工作時對外的請求」：本機的測試頁用 `http://127.0.0.1:<埠>` 開）。

每一頁的截圖寫在 `web/test-output/worker-studio/screens/`；`pnpm screens studio`（在 `web/`）把它們複製成 `design/screens/studio-*.png`，頁面上方的網域因此是 `127.0.0.1`。

批次上傳的瀏覽器測試也能單獨跑。在根目錄執行 `node --experimental-strip-types web/test/worker-studio-upload.ts`，截圖在 `web/test-output/worker-studio-upload/screens/`。瀏覽器對同源路徑逐張送出圖檔，作品管理的 CSP 因此和編輯器一樣允許同源連線。

## 部署

設計師後台只從 GitHub Actions 部署。正式發版見[正式環境](#正式環境)。

### 測試環境

[配對入口](../.github/workflows/deploy-verified-test.yml)在同一提交的後端部署成功後呼叫 [`.github/workflows/deploy-studio-test.yml`](../.github/workflows/deploy-studio-test.yml)。沒有從電腦部署的指令。

它是另一個工作流程，權杖也是另一把（ADR-0029「權杖照 Worker 分開」）：後端的部署拿不到這一把，這裡的拿不到後端的。兩個工作和後端的一樣（[從 GitHub Actions 部署](../worker/docs/deploy-test.md#從-github-actions-部署)）：

1. `build`：沒有權杖。跑 [`scripts/build-deploy.ts`](scripts/build-deploy.ts)：用 wrangler 的 dry run 打包，再檢查（`checkDeployBuild`：設定檔的白名單、綁定恰好是設定檔列出的十一個、沒有測試專用的程式、程式裡寫的網址只有自己、網站的首頁和隱私權說明、上架的圖檔和這個程式庫在 GitHub 上的樣板、呼叫 `fetch` 的只有向 Access 的團隊網域讀金鑰那一處）。交出 `studio-build-<完整 SHA>-<run ID>-<attempt>`
2. `deploy`：裝 Node 和 pnpm、checkout、不跑安裝腳本地裝 wrangler（`--filter iamreal-studio`）、核對同一提交並拿回該次嘗試的成品，用 `--no-bundle` 原樣上傳。建置不拿權杖。上傳步驟使用 `CLOUDFLARE_API_TOKEN_STUDIO_TEST` 和 `CLOUDFLARE_ACCOUNT_ID`，有獨立的[上傳收據](../worker/docs/deploy-test.md#兩站的部署紀錄)。配對入口另在不取出程式碼的工作用同一站的權杖讀取生效版本。缺權杖、未上傳、收據不完整或生效版本對不上就停止。

兩個工作逐字釘在 `worker/test/workflows.ts` 的 `STUDIO_DEPLOY_JOBS`，上傳那一行由這裡的 `uploadArgs` 組出來（[`scripts/deploy.ts`](scripts/deploy.ts)）。那一行把 wrangler 的輸出接到一段 `awk`，把儀表板上的設定和設定檔不同的那一段裡的值遮掉，和後端的部署用同一段（[從 GitHub Actions 部署](../worker/docs/deploy-test.md#從-github-actions-部署)）。

**兩站從同一個已驗提交 S 建置。** 即使 `main` 已到 T，設計師後台仍要從 S 打包，用自己的權杖上傳。缺少權杖時記為「未上傳」。先核對 `iamreal-studio-test` 實際生效的版本是否對應 S，再確認兩站是否同時使用 S。查不到就記為「未知」，停止放行。逐站要記的欄位、補驗和回退見[兩站的部署紀錄](../worker/docs/deploy-test.md#兩站的部署紀錄)。

**先部署後端，再部署這裡。** `BACK_END` 綁到後端的具名入口，所以後端上面要先有 `ForStudio`。切換前，兩個工作流程各自執行。2026-12-05 第一次加這個綁定時，這裡比後端早 5 秒上傳，後端那時還沒有 `ForStudio`，Cloudflare 照樣收了；在後端部署完之前，上架會沒有回應，之後按「上架」再試就好。之後改 `ForStudio` 也是這個順序：先讓後端新舊兩種都收，再改這裡。

**權杖**：只有這一個 Worker 的 `Editor` 權限的權杖，部署得了連到後端的 service binding（2026-12-05，提交 `c79ea557`），不用後端那個 Worker 的權限。部署好的兩個 Worker 之間還沒有真的上架過一件作品：測試網站的分類還沒建。

第一次部署跑了 Durable Object 的 migration `v1`（建 `Accounts`），2026-12-05 成功。後端第一次部署時量過：只有那一個 Worker 的 `Editor` 權限的權杖跑得了 migration（[第一次部署量到的](../worker/docs/first-deploy-measurements.md)）。

## 維護者在 Cloudflare 和 GitHub 上設的

部署的權杖做不到的事，由維護者在儀表板做（ADR-0029）。測試環境的做到哪裡寫在每一列的「做完」；第一次部署是 2026-12-05（提交 `97edc3ae`），現在由配對入口部署測試環境。

| 在哪裡 | 要設什麼 | 靠它的地方 | 做完 |
|---|---|---|---|
| Workers | 建 Worker `iamreal-studio-test`（儀表板不能建空的，從 Hello World 範本建）；自訂網域 `test-studio.iamreal.tw` | 部署的權杖建不了 Worker、改不了自訂網域。`workers.dev` 的網址由 `workers_dev: false` 關掉 | 2026-12-05。部署之後看過：`/signup` 是 `200`，`/admin/` 轉到 Access 的登入頁，`workers.dev` 的網址是 `404`。這個 Worker 對 `HEAD` 回 `404`，檢查時要送 `GET` |
| Cloudflare 的 API 權杖 | 一把 Account API token：範圍「Specified Workers → `iamreal-studio-test`」，權限「Individual Workers: Editor」 | 上傳那一步 | 2026-12-05，名稱 `iamreal-studio-test-ci`，沒有到期日；只能部署 `iamreal-studio-test` |
| GitHub 的 Actions secrets | `CLOUDFLARE_API_TOKEN_STUDIO_TEST`：上面那一把。`CLOUDFLARE_ACCOUNT_ID` 已經有了 | 同上 | 2026-12-05 |
| Email Service | 登記寄件的網域 `studio.iamreal.tw`。它加了六筆 DNS 紀錄，都在 `studio.iamreal.tw` 底下：`cf-bounce.studio.iamreal.tw` 的三筆 MX 和 SPF、`cf-bounce._domainkey.studio.iamreal.tw` 的 DKIM、`_dmarc.studio.iamreal.tw` 的 DMARC；`iamreal.tw` 本身的 MX、SPF、DMARC 沒有變（[Domains](https://developers.cloudflare.com/email-service/configuration/domains/)）。Message preview 預設打開，留著（規格 #764 Further Notes） | `MAIL` 的寄件地址要在登記過的網域上。測試環境的後台也從這個網域寄 | 2026-12-05 |
| Zero Trust → Access | 一個 self-hosted 應用程式，**審核頁自己的，不加進管理後台的那一個**（[為什麼](#為什麼審核頁要自己的-access-應用程式)）：只涵蓋 `test-studio.iamreal.tw` 的路徑 `admin`（設計師的註冊、登入頁不在 Access 後面）；一次性密碼登入；policy 是 Allow、Include 維護者的 email，和管理後台同一份名單；不發 service token。它的 AUD（Application Audience Tag）寫在 `wrangler.jsonc` 測試環境的 `vars.REVIEW.aud`；`team_domain` 和 `worker/wrangler.jsonc` 的 `ADMIN.team_domain` 相同，`notify_to` 是維護者的信箱。重建應用程式會換 AUD，要走 PR 改設定檔 | 審核頁。沒有 `REVIEW` 之前，`/admin/` 底下一律 `404`，也不寄通知信 | 2026-12-05 |
| 測試網站的管理後台 →「分類和排列」 | 依[上架](#上架)最後一點核對並開放投稿題材 | 送審和上架都需要仍開放的題材 | 在編輯和審核頁核對開放的選項 |
| 部署之後 | 在 `https://test-studio.iamreal.tw/signup` 用自己的信箱註冊一次，確認收得到信、登得進去；順便在儀表板看寄送紀錄留多久（上面「還沒對過的」） | | 還沒做 |

### 正式環境

[正式部署](../.github/workflows/deploy-production.yml)沿用[主站的發布條件](../worker/docs/deploy-test.md#部署正式網站)。合併 PR 不會發布正式站。GitHub 的 repository variable `DEPLOY_STUDIO` 未設定時，推版本標籤只發布主站，仍須查證兩個測試站曾經同版。開關只影響下一次建置，關掉不會讓已上線的後台停機。

**首次啟用由維護者操作。**

1. 建立 `iamreal-studio`，關閉 workers.dev 和預覽網址，先不接自訂網域。首次部署由 `v1` 建立空的 `Accounts`，不匯入測試帳號、作品或紀錄。核對[寄信額度和已驗證地址](#每天-200-封怎麼分)，沿用已登記的寄件網域。
2. 在 Access 建獨立的 self-hosted 應用程式，涵蓋 `studio.iamreal.tw/admin` 和所有子路徑。只允許維護者名單以一次性密碼登入，不開 service token 或 Bypass。用另一個 PR 在 `env.production.vars` 加入 `REVIEW`。填這個應用程式的 `aud`、正式管理後台的 `team_domain` 和與正式 `FEEDBACK_NOTICE.to` 相同的 `notify_to` 收件地址。建置缺任何一項就停止。部署前逐一核對 Access 的網域、路徑、名單和 AUD，建置只能查設定檔。應用程式 `iamreal-studio-review` 於 2026-12-18 建立，AUD 前 8 碼是 `b9444f5f`。
3. 確認 GitHub 的 `production` environment 只接受 `v*` 標籤、要求維護者核准。把只授予 `iamreal-studio` 的 Individual Workers Editor 權杖存為這個 environment 的 `CLOUDFLARE_API_TOKEN_STUDIO`，核對 `CLOUDFLARE_ACCOUNT_ID`。不給後端、Container 或 R2 權限。等設定 PR 合併、完整驗證和兩個測試站同版部署都成功，再將 repository variable `DEPLOY_STUDIO` 設為 `true`。
4. 依下節發版。核對兩個 Worker 後，接上自訂網域 `studio.iamreal.tw`。以未登入的瀏覽器 GET `/login`、`/trial` 應為 200，`/admin/`、`/admin/registrations`、`/admin/works` 應轉到 Access。用維護者身分登入核對兩張清單和管理後台連結。依[上架](#上架)核對投稿題材，另行驗收收件。

**每次發版。** 維護者依主站步驟推日期標籤。核對 `tested` 摘要的完整 SHA、完整驗證、兩站 `Pair` 和查證時間。啟用後，`build` 必須同時產出這次 SHA、run ID 和 attempt 的兩份 Worker 成品。兩份成品都核對過後，只需核准一次 `deploy`。主站上傳和公開金鑰複查都成功後，同一個工作才會接著上傳設計師後台。兩個上傳步驟各自只用自己的權杖。記下兩個上傳步驟各自的版本 ID，在 Cloudflare 的兩個 Worker 各查目前部署，確認該 ID 接到全部流量，並把兩個 ID 對回同一次執行的 SHA。兩個 ID 各自不同。

**中斷與回退。** 啟用後每次都發同一個提交。上傳有先後，改 `ForStudio` 時先讓新版後端也接受舊版後台的請求，等兩邊同版才用新操作。中斷時先核對兩站實際流量，暫停受影響的審核與上架。主站可能已更新，即使金鑰複查或後台上傳失敗也不會自動退回。修正設定後對同一標籤選 **Re-run all jobs**，重新查證和核准。需要改程式或設定檔就走新提交和新標籤。回退時選兩邊都能用、支援現有資料且含正式後台設定的舊標籤，重跑全部工作並核對兩個版本。舊標籤缺有效證據就用新提交修復。緊急時依 [ADR-0029](../docs/adr/0029-production-deploys-only-from-github-actions.md#緊急時) 由維護者在儀表板先退後台、再退後端，核對流量並開公開 issue。退程式不還原帳號、作品或已上架的紀錄。

**只驗證建置。** 在 `studio/` 跑 `node --experimental-strip-types scripts/build-deploy.ts "$(mktemp -d)" production`。預期成功，缺正式 `REVIEW` 就失敗。`test/config.test.ts` 用暫存設定和假的 AUD 驗證有和沒有 `REVIEW` 的情況。指令和測試都不上傳。

## 套件

三個開發用的套件，都釘精確版本，和 `worker/` 的版本相同，lockfile 裡本來就有：`wrangler`（在本機跑 Worker、打包、部署）、`typescript`、`@types/node`。部署出去的程式裡沒有任何外部套件。

## 檔案

| 路徑 | 內容 |
|---|---|
| `wrangler.jsonc` | 設定檔 |
| `src/index.ts` | 每個請求怎麼檢查、每條路徑的回答 |
| `src/forms.ts` | 讀表單和上傳的檔案：大小的上限、email 的寫法、一行字的長度 |
| `src/routes.ts` | 路徑表 |
| `src/accounts.ts`、`src/account.ts` | 存帳號的 Durable Object 和帳號的型別 |
| `src/work.ts`、`src/picture.ts`、`src/work-pages.ts`、`src/uploads.ts` | [作品](#作品)：型別和上限；讀圖、量對比、畫預覽；頁面；同時處理幾件上傳 |
| `src/listing.ts` | [上架](#上架)：請後端上架通過的作品，存下結果 |
| `src/terms.ts` | 投稿的條款和它的 SHA-256（[送審](#送審)） |
| `src/review/` | 審核頁：`routes.ts`（路徑表）、`index.ts`（檢查的順序、每條路徑的回答）、`access.ts`（接上驗 JWT 的程式）、`pages.ts`（頁面）、`work-pages.ts`（審作品的頁面） |
| `src/notice.ts` | 每小時的通知信 |
| `src/mail.ts`、`src/mails.ts` | 寄信；每一種信的字 |
| `src/limits.ts` | 照 IP 的上限 |
| `src/headers.ts` | 標頭和 cookie |
| `src/pages.ts`、`src/style.ts` | 頁面和樣式表 |
| `src/setting.ts` | 設定的形式 |
| `src/target.ts` | 時鐘、向 Access 的團隊網域讀金鑰，測試專用的建置會換掉 |
| `test-build/` | 測試專用的建置 |
| `scripts/deploy.ts`、`scripts/build-deploy.ts`、`scripts/deploy-build-checks.ts` | 打包、部署前的檢查 |
| `scripts/dev.ts` | `pnpm dev` |
| `test/` | 測試和測試的工具 |
