## 卡面的清單

島民證明卡的卡面可以是一張圖檔（#687）。可以用的卡面列在一份清單裡，由維護者在[管理後台](admin.md#管理後台)的「卡面」頁上架和下架；清單不在程式庫裡，圖檔也不在。持卡人過卡之後可以從清單選一張（[選卡面](#選卡面)）；沒有選的島民證明顯示「預設的卡面」，沒有設定預設的卡面時，照舊是程式畫的那一張（點排成的台灣）。

### 清單存在哪裡

現在做的事在 [`src/faces.ts`](../src/faces.ts)、[`src/face-list.ts`](../src/face-list.ts)，測試在 [`test/faces.test.ts`](../test/faces.test.ts)。

- 清單不是從證明紀錄算出來的。[從證明紀錄重建](rebuild.md#從證明紀錄重建)不會讀它，也不會改它；[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)換的是證明紀錄那個物件的名稱，清單的物件不變。清空時只刪資料網域的 `proof-log/`，`faces/` 留著
- 每個代號只對應一張卡面。下架後仍保留代號、原圖雜湊、外觀和授權，解除禁止時核對原圖。

### 公開的清單檔

[公開清單](../../docs/api/card-proof/public-files.md#reading-the-face-list)按代號排列，每張在架卡面一行。下載後整份替換。停止提供的卡面仍在公開清單裡。可供新選用的卡面依有無順序號碼上限，分別由 [`GET /api/v1/limited-faces`](../../docs/api/card-proof/limited-faces.md) 和 [`GET /api/v1/faces`](../../docs/api/card-proof/faces.md) 提供。

後端以 `FaceCatalog` 的 SQLite 為準。寫入依序執行，先保存待辦，再用 R2 的 ETag 有條件地替換整份清單，確認成功後才在同一筆交易中更新現況、寫入回執、清除待辦。回應遺失時，下一次寫入先核對整份內容。與預期的新舊內容都不同時停止寫入。查詢不會補寫。圖檔依最後一個在架引用決定是否移到私有儲存空間。

### 公布卡面對照檔

兩個網站都公布，由各環境 `wrangler.jsonc` 的 `PUBLISH_FACE_MAP` 決定，值須與該環境的 `PROOF_LOG_KIND` 相同。第一次開啟後不必等到午夜，部署後通常一小時內就會寫好，再核對[檔案](../../docs/api/card-proof/public-files.md#face-map)的資料時點、跨來源下載和快取。取消設定只會停止更新，無法收回已公布的檔案。

## 設計師與署名

官方卡面的 `designer` 是 `official`。投稿卡面使用設計師編號，同一編號的所有在架卡面一起更新署名。沒有在架作品時，後端只保存目前的署名。公開清單不保留歷次名稱、署名和上下架時間，已下載的副本無法收回。

設計師在後台排自己作品的順序（#1698）。設計師頁、投稿卡面頁的推薦和設計師頁的連結預覽都照它：

- 順序只存在後端 `faces` 的 `designer_position`，不寫進公開清單檔，和分類及「瀏覽卡面」最前面五張的排列一樣
- 首次上架排在同一設計師的最後；下架、禁止使用、停止提供都不動位置，恢復後回到原處。這一欄加上時，已有的卡面照代號排，和之前設計師頁的順序相同
- 設計師存的是整份順序，連同讀到時的順序（`changeOrder`）：後端只在順序還是讀到時那樣、而且正好是這位設計師每件上架過的卡面時寫入，否則回 `stale` 或 `refused`；同一份順序重送回 `saved`（`test/designer-order.test.ts`）。官方頁照 `official` 分類的順序，沒有另外的設定；不在分類裡的接在最後，按代號排（`test/designer-page.test.ts`）。限定卡面只在本站最大的順序號碼還沒達到上限時列在官方頁，發完後仍可從單張卡面頁和已選用者的島民證明頁看到。

### 授權

每一張卡面上架時，後端記錄圖檔適用哪一種授權（`licence`），並寫入公開的清單檔；上架後不能改（[#943](https://github.com/iamreal-tw/iamreal/issues/943)）。條件寫在 [卡面投稿及授權條款](../../design/face-terms.md)：

| `licence` | 管理後台顯示的文字 | 適用的卡面 |
|---|---|---|
| `repository` | 程式庫的授權 | 官方卡面，適用 Apache License 2.0。上架表單預設選這一個 |
| `face-terms` | 給設計師的條款 | 設計師投稿的卡面 |
| `iamreal-only` | 只供島民證明使用 | 不再使用。維護者 2026-12-24 決定官方卡面一律改用 `repository`（[#2030](https://github.com/iamreal-tw/iamreal/issues/2030)）；原本標這一種的怎麼改過去，見 `src/faces.ts` 的 `maintainPictures` 和 `test/faces.test.ts` |

後端不照這一欄做任何事：它是記錄，給讀清單檔的人看。`GET /api/v1/faces` 的回應沒有這一欄。值的名稱公開之後不改；讀清單檔的程式遇到不認得的值時，不要當成其中任何一種。

### 停止提供

決定在 ADR-0043「停止提供和禁止使用是兩件事」，現在做的事在 [`src/faces.ts`](../src/faces.ts)（`offering`、`offerByDesigner`、`changeOffering`），測試在 [`test/studio-offering.test.ts`](../test/studio-offering.test.ts) 和 [`test/face-choice.test.ts`](../test/face-choice.test.ts)。

- 提供狀態只存在後端的 `face_offering`，不寫進公開清單檔，也不搬圖（維護者 2026-12-14 定）。誰停止的也只在這裡：設計師只能恢復自己停止的
- 版本從 1 開始，每次停止或恢復加一。一列在一次交易裡寫完，沒有寫到一半的狀態要復原；設計師的操作代號存在 `offering_receipts`，同一操作重送回同樣的結果
- 停止提供和禁止使用分開存：禁止使用與解除都保留提供狀態；禁止期間設計師和維護者都不能停止或恢復提供，照投稿條款維持禁止前的狀態（`test/face-choice.test.ts`、`test/studio-offering.test.ts`）
- 設計師自行刪除帳號或被停用時，設計師後台先呼叫 `closeDesigner`，後端把設計師編號記進 `closed_designers`；這個編號的卡面都算停止提供（`by: "account"`），包括記下之後才上架的，所以刪帳時還在路上的上架也一樣。`face_offering` 原本的列和下架都不動；沒有人能恢復這些卡面。只存編號，不分自行刪除或停用，也不記時間（#1691，`test/studio-closed.test.ts`）

### 禁止使用和預設的卡面

現在做的事在 [`src/faces.ts`](../src/faces.ts)（`ban`、`unban`、`banOf`），測試在 [`test/faces.test.ts`](../test/faces.test.ts)、[`test/studio-hold.test.ts`](../test/studio-hold.test.ts) 和 [`test/face-choice.test.ts`](../test/face-choice.test.ts)。

- 禁止使用會從公開清單移除卡面，解除後同一代號只列一次。原因與處置紀錄只存於後端的 `face_bans`。
- 禁止期間，選了這張卡面的島民證明顯示預設卡面（沒有預設時是程式畫的那一張），`card_faces` 的選擇原樣保留，解除後沒有改選的島民證明再顯示它
- 禁止使用上線前的下架存在 `face_unlistings`，維持當時的狀態

私有圖檔沿用後端已綁定的私有儲存桶。`unlisted-faces/` 前綴不適用該桶現有的到期規則。公開網址依圖檔雜湊共用，因此最後一個使用它的代號禁止使用或下架時才會移除圖檔。

新代號不能使用其他代號已有的圖檔（#1688，ADR-0043）。規則生效前已共用同一張圖的代號維持原狀，所以上面按雜湊收回圖檔的做法照舊需要。測試版的 `PUT /__test/faces/share-pictures` 可以重現這種舊資料。

寬 360 像素的縮圖可以從網頁用的副本重建，下架時只刪除公開的縮圖，不另外封存。舊卡面第一次讀取缺少的縮圖時，補存和下架依序執行，寫入前再確認還有卡面使用這張圖，避免下架後又公開。

資料網域的原圖、網頁用的副本、縮圖，以及網站的 `/face-img/` 三種圖一律送 `public, max-age=86400, must-revalidate`。先前的值是 `public, max-age=31536000, immutable`。新的回應可使用一天，期滿必須重新驗證，少於下架的 14 天期限。網站查到圖已下架便回 404，並嘗試移除該資料中心的 Worker Cache API 項目。管理後台禁止使用一張卡面時，也會清除所在資料中心的這份快取。

既有的每小時排程會重試中斷的搬移，也會分批搬移舊版已下架的圖，並更新還在架上的 R2 物件標頭。部署後驗證時要用 GET 查兩個網域的 `Cache-Control`，下架後再用 GET 驗證 404。舊標頭已經送出的回應仍可被快取一年。部署後，維護者確認搬移及標頭更新完成，再依[清除資料網域快取的步驟](clear-test-proof-log.md#清空測試的證明紀錄)以資料網域的 `/faces/` 前綴清除舊快取。用 GET 確認已下架的原圖、副本和縮圖回 404，仍在架上的圖回 200 且帶上新標頭。瀏覽器、第三方快取和別人下載的副本無法從後端收回。

### 首頁和 `/why` 的示意圖

首頁和 `/why` 的示意圖用清單裡不同的卡面（[#850](https://github.com/iamreal-tw/iamreal/issues/850)）。哪一張放哪裡寫在 [`design/copy/home.md`](../../design/copy/home.md)「示意圖的卡面」，程式是 [`src/pages/example-faces.ts`](../src/pages/example-faces.ts)：只寫卡面的代號，圖從清單來。

- **讀不到清單**：首頁和 `/why` 照常回 `200`，卡都用程式畫的那一張，即時的輸出寫一行 `{"event":"example_faces_not_read","page":"home","error":"Error"}`。島民證明頁讀不到清單時仍然不顯示卡（`500`；清單的物件撐不住時是 `503`）：那裡的卡面是持卡人選的，畫成別的樣子就是錯的；示意圖不是
- **那一疊卡和結尾那一排**（[#851](https://github.com/iamreal-tw/iamreal/issues/851)）：首頁「現在有幾張」的七張卡和結尾那一排，各用一份固定的卡面代號（`DECK_FACES`、`ROW_FACES`）。結尾那一排只放這一份裡上架中的卡面，不照分類排；一張都不在清單裡時，放 13 張預設的卡面。兩處用手拖動的部分由 [`site/deck.js`](../site/deck.js) 處理，只有首頁載入：它不向任何地方要資料、不寫 cookie、不改網址，寫在元素上的樣式只有手指拖著的那一張卡的位置（`style.transform`，頁面的 CSP 管不到程式從 CSSOM 寫的樣式），其餘都是換類別（`test/site-pages.test.ts` 檢查程式裡沒有 `fetch`、`cookie`、`location` 這類字串）。程式沒有載入時，那一疊卡是前三張疊成扇形，結尾那一排照樣可以用手指滑
- **小卡的圖**：留言旁邊沒有字的小卡只畫卡面的一塊（`design/DESIGN.md`「沒有字的小卡」），預設範圍是 [`src/face-list.ts`](../src/face-list.ts) 的 `SMALL_PART`，網址是 `/face-img/<SHA-256>.small.png`。指定取景時用[公開清單](../../docs/api/card-proof/public-files.md)的 `crop`，網址是 `/face-img/<SHA-256>.small.<crop>.png`。兩者都是 440 × 278 像素，Worker 從寬 1200 像素的那一份裁切、縮小（[`src/face-copies.ts`](../src/face-copies.ts)），快取和縮圖相同。不用縮圖來裁：縮圖寬 360 像素，裁下來只剩約 206 像素寬，會糊。程式畫的那一張卡面不用圖，SVG 的 `viewBox` 是同一塊。結尾那一排畫整張卡面，用的就是清單的縮圖（`/face-img/<SHA-256>.360.png`），程式畫的那一張是整張卡的 `viewBox`
- **算在限流裡的次數**：每一張圖的請求都算在照 IP 的「頁面」那一類。`ROW_FACES` 的二十六張都上架時，而且示意圖指定的卡面也都上架時，第一次打開首頁、從頭捲到尾、把結尾那一排滑到兩端，最多是 37 個圖的請求（第一屏 1 張、那一疊卡 7 張、留言旁邊 3 張、結尾那一排 26 張），加上首頁自己 1 個；之後瀏覽器的快取還在時（最長一天），不再要同樣的圖

### 給客戶端的清單、預覽和現況

選卡面的畫面和 app 主畫面往下拉重新整理（#736「定了的」第 6、19 到 23、25 點）用四個介面，格式在 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)，程式在 [`src/api.ts`](../src/api.ts)：

- **短編號放在請求的內容裡，不放在網址上**（ADR-0039「不動的線」）

### 圖檔的卡面量到的

2026-12-02，Apple Silicon。圖是第一批十張（不在程式庫裡）和測試自己畫的圖（2022 × 1276，平塗，檔案很小）。第一批的原稿是 1712 × 1080，每張 2.7 到 3.3 MB；用 macOS 的 `sips` 放大到 2022 × 1276 之後是 3.7 到 4.3 MB。本機的 workerd 不限 CPU，量的時候同一台電腦還在跑別的測試，這些數字只說明量級。

| | 量到的 |
|---|---|
| 部署的那一包（`wrangler deploy --dry-run`） | 18,645 KiB，gzip 後 4,228 KiB；這張票之前是 18,596 KiB 和 4,215 KiB，多了 49 KiB（gzip 後 13 KiB） |
| Node 22，讀一張圖（解壓縮、還原濾波） | 1712 × 1080 的原稿 90 到 250 ms；放大到 2022 × 1276 的 400 到 840 ms |
| Node 22，量一種字色的對比（畫兩次、量每一個字） | 原稿 250 到 490 ms；放大的 570 到 1,130 ms |
| Node 22，縮成寬 1200 像素並寫成 PNG | 原稿 200 到 360 ms；放大的 450 到 710 ms。寫出來 1.32 到 1.70 MB |
| 第一批十張放大之後照上架的檢查量對比 | 量的時候門檻是 4.5:1（#922 之後是 3:1）。九張用其中一種字色、加漸層時六塊都到 4.5:1（那時墨色字後面有白色的漸層；#881 拿掉之後，梅花鹿那一張是 4.16，其餘墨色字的三張仍然到 4.5:1）；台灣獼猴那一張用白色字時「簽署的日期」是 4.2，用墨色字時有四塊不到 4.5:1，照當時的門檻無法上架 |
| Node 22，讀寬 1200 像素的那一份 | 25 到 70 ms |
| Node 22，畫一張圖檔卡面的預覽圖並寫成 PNG | 約 200 ms；寫出來 0.69 到 0.88 MB |
| 本機的 workerd，上架一張測試的圖（檢查、存兩個檔、寫一行），從測試的程序經 HTTP 量 | 中位數 385 ms（5 次：370 到 406 ms） |
| 本機的 workerd，第一次要一張圖檔卡面的預覽圖（測試的圖） | 中位數 114 ms（12 張：110 到 133 ms）；同一次量到程式畫的那一張是 40 ms |
| 本機的 workerd，再要同一張（快取有，不重畫） | 6 ms |
| 本機的 workerd，圖檔卡面的島民證明頁（多問一次清單的物件） | 6 ms；程式畫的那一張是 5 ms |

從這些數字定下來的做法：

- **圖的格式**：只收 PNG，8 位元的 RGB 或 RGBA（全部不透明），不交錯，2022 × 1276。其他的 PNG（調色盤、灰階、16 位元、交錯）不轉檔，直接拒絕
- **大小上限**：12 MiB，大約是第一批的圖放大到 2022 × 1276 之後（3.7 到 4.3 MB）的三倍。上架一張這樣的圖，Worker 要讀圖、量對比、縮圖各一次，照上面的數字合計一到三秒的 CPU 時間，在每個請求 300 秒的上限裡（[設定檔](config-file.md#設定檔)）；只有維護者送得出這個請求
- **讀圖要不要快取**：不另外做。預覽圖照舊用帶版本號的網址存放在資料中心的快取（[每一張島民證明的預覽圖](pages-and-files.md#每一張島民證明的預覽圖)），沒有快取到的那一次才從儲存桶讀寬 1200 像素的那一份；頁面上的圖（`/face-img/<SHA-256>.png`）由瀏覽器快取一天。這條路徑沒有用 Cache API，瀏覽器未命中時，Worker 先查清單裡是否還有卡面使用這張圖，再讀儲存桶
- **還沒解決的**：頁面上的那一份是 PNG，第一批的圖每張 1.3 到 1.7 MB，對島民證明頁來說偏大。Worker 裡沒有 JPEG 或 WebP 的編碼器；要縮小得另外寫一個，或用 Cloudflare 的圖片服務，這張票沒有做

### 選卡面

持卡人送出證明成功之後，用一張許可選卡面（[#900](https://github.com/iamreal-tw/iamreal/issues/900)「許可」，[#901](https://github.com/iamreal-tw/iamreal/issues/901)；原本的做法是 #687「定了的」第 2、3 點，[#725](https://github.com/iamreal-tw/iamreal/issues/725)）。介面寫在 `docs/api/card-proof.md`（`records` 的 `face_permit`、`face_permit_expires`，`POST /api/v1/card-face`）。許可只能換卡面：寫不進證明紀錄，改不了帳號和日期。

許可有兩種。一個環境有簽許可的密鑰（[簽許可的密鑰](#簽許可的密鑰)）就發簽過的，沒有就發沒簽章的；發哪一種就只收哪一種。格式和算法寫在 [`src/face-permits.ts`](../src/face-permits.ts) 開頭。

- 簽章蓋住紀錄雜湊，是為了測試的證明紀錄清空之後，同一張卡片剛好又寫在同一個 `seq` 時，舊的許可不會又能用
- **不進證明紀錄**：選的卡面和許可存在證明紀錄的物件自己的表裡（`src/proof-log.ts` 開頭的說明），這些表不是從證明紀錄算出來的。選卡面不會改動紀錄、紀錄檔、指紋和卡片狀態檔；[從證明紀錄重建](rebuild.md#從證明紀錄重建)不讀也不改這些表，選過的卡面在重建之後仍然保留；[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)換了物件，選過的卡面跟著舊的物件留在那裡，新的證明紀錄裡每一張卡都還沒有選卡面

測試在 [`test/face-permit-signed.test.ts`](../test/face-permit-signed.test.ts) 和 [`test/face-choice.test.ts`](../test/face-choice.test.ts)。

### 簽許可的密鑰

一把 Worker 的 secret，名稱 `FACE_PERMIT_KEY`：32 個隨機位元組，寫成 64 個小寫的十六進位。測試網站和正式網站各一把，不能相同。它只用來簽和驗換卡面的許可；拿到它的人能替任何一張島民證明換卡面，做不了別的事。它不在 `wrangler.jsonc`、不在程式庫、不貼到 issue、PR 或訊息裡；只有維護者設（[#903](https://github.com/iamreal-tw/iamreal/issues/903)）。

**產生和設定**（維護者在自己的電腦和儀表板上做）：

1. 產生：`openssl rand -hex 32 | tr -d '\n' | pbcopy`。值直接進剪貼簿，不顯示在終端機，結尾沒有換行
2. Cloudflare 的儀表板：Workers & Pages → `iamreal-test`（正式網站是它自己的 Worker）→ Settings → Variables and Secrets → Add，Type 選 **Secret**，名稱 `FACE_PERMIT_KEY`，值貼上，按 Deploy。貼上時不要帶換行或空白。存下去就是 Worker 的一個新版本
3. 確認類型：存好之後回到 Variables and Secrets 的清單，`FACE_PERMIT_KEY` 那一列的 Type 要是 Secret，值是遮住的、按了也看不到。看得到值，就是類型選成了一般的變數（Text）：把這一列刪掉、按 Deploy，從第 1 步**重新產生一把**，不要沿用。原因見下面「類型選錯會怎樣」
4. 馬上確認：`curl -s -o /dev/null -w '%{http_code}\n' https://test.iamreal.tw/api/v1/config` 印出 `200`。印出 `500` 就是值的格式不對（不是剛好 64 個 `0-9a-f`）：這時整個後端都不回答，先在同一個地方把這個 secret 刪掉、按 Deploy，網站回到 30 分鐘的做法，再從第 1 步重做。這一步和下一步驗不出類型：類型選錯時，網站一樣回 `200`、許可一樣是簽過的，要到下一次部署，這個變數才會被拿掉
5. 在測試網站過一次卡，送出成功的回應裡 `face_permit` 是 `2.` 開頭，`face_permit_expires` 是三個月後
6. 清掉剪貼簿（複製別的東西）。這個值不用另外保存：弄丟了就照「換一把」做

**值不對時為什麼整個後端不回答**：設了但格式不對，設定就讀不過（`src/settings.ts`），和其他設定寫錯時一樣。悄悄退回 30 分鐘的做法的話，設錯了不會有人發現。

**部署不會動它**：`wrangler deploy` 照 `wrangler.jsonc` 寫的是 `vars`，secret 不在裡面，部署之後還在（[Cloudflare 的文件](https://developers.cloudflare.com/workers/wrangler/configuration/)寫 wrangler 不會刪掉 secret，要 `wrangler secret delete` 才會；2026-12-03 讀的）。反過來，`wrangler.jsonc` 的 `vars` 不能出現同名的值：同名的變數會取代 secret，secret 被刪掉（[Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)）。設好之後第一次有 PR 合併、測試網站重新部署之後，再做一次上面第 5 步確認。

**類型選錯會怎樣**（2026-12-03 在測試網站發生過，[#903](https://github.com/iamreal-tw/iamreal/issues/903)）：類型是一般的變數時，後端照常讀得到、照常簽許可，從外面測不出差別。下一次部署，`wrangler deploy` 會把 `wrangler.jsonc` 沒有的變數拿掉（[部署會把值寫回設定檔的](pause-and-resume.md)那一段），網站回到 30 分鐘的做法；而且 wrangler 上傳前會印出儀表板上的設定和設定檔差在哪裡，被拿掉的變數連值一起印。GitHub Actions 的執行紀錄是公開的，所以那一把密鑰要當作已經外流，不能改成 Secret 繼續用。部署的那一行現在會把這一段的值遮掉、只留名稱（[從 GitHub Actions 部署](deploy-test.md#從-github-actions-部署)「執行紀錄裡不印儀表板上的值」），但遮不到的地方還有：在自己的電腦上跑 `pnpm run deploy:test` 時 wrangler 照原樣印在終端機；儀表板上任何有權限的人也看得到一般變數的值。

**換一把**：照上面第 1 到 5 步，在同一個 secret 上改值（Edit）。新的版本一生效，舊密鑰簽的許可全部驗不過：每個持卡人下次換卡面時會被要求先更新島民證明，更新之後拿到新密鑰簽的許可。沒有兩把並用的過渡期，也沒有只作廢其中一張的做法。懷疑密鑰外流時就換。

**拿掉**：刪掉這個 secret、按 Deploy。簽過的許可全部不收，後端回到發 30 分鐘的許可。

**第一次設的那一刻**：還沒到期的沒簽章的許可（最多是前 30 分鐘內發的）不再收，那幾位持卡人換卡面時會被要求再確認一次。

**本機和測試**：`pnpm dev`、`pnpm local` 和測試的後端都沒有這把密鑰，走 30 分鐘的做法。

### 維護者怎麼上架第一批十張

1. 圖檔不在程式庫裡。每一張先轉成 2022 × 1276 的 PNG（8 位元 RGB，不交錯）；原稿是 1712 × 1080 的要先放大（例如 `sips -z 1276 2022 原稿.png --out 放大.png`），尺寸不對的圖檔不會上架
2. 登入管理後台（測試網站是 `https://test-admin.iamreal.tw/admin/face-settings`），在「分類和排列」按「新增分類」，填好代號和名稱後按「加入草稿」。例如 `begonia`「海棠花玻璃」和 `animals`「台灣的動物」。按「儲存全部變更」後，再去上架卡面
3. 從「卡面」頁按「上架一張卡面」，逐張上傳：選圖檔，填代號（定了不能改；第一批的代號列在這些步驟後面）、名稱、署名（第一批是「島民證明」），選字的顏色和加不加漸層，授權選「程式庫的授權」（表單的預設選項，見[授權](#授權)），勾分類，按「上架」
4. 不合格時頁面會說是哪一項。對比不到 3:1 時，頁面列出是哪一塊、量到多少（寫到小數第二位，無條件捨去）；換字的顏色或換圖之後再上傳一次。沒有上架成功的卡面不佔用代號（唯一的例外見[公開的清單檔](#公開的清單檔)最後一段）
5. 都上架之後，回到「分類和排列」。在「管理預設卡面」的「預設卡面」按「更換預設卡面」，選定後核對影響說明，按「確認更換預設卡面」。選「瀏覽卡面」最前面五張，從「可加入的卡面」勾選並加入，用「往上」「往下」排順序，再按「儲存全部變更」
6. 上架時勾了某個分類的卡面，照上架的先後排在那個分類裡。要換順序按「往上」「往下」，要移出去按「拿掉」。只屬於這個分類的卡面不能拿掉，先把它加進別的分類
7. 測試網站和正式網站各有自己的清單，兩邊各做一次

第一批的代號（測試網站 2026-12-02 上架了十張，見測試網站資料網域的 `faces/index.jsonl`）：`glass-white`、`glass-jade`、`glass-night`、`black-bear`、`macaque`、`salmon`、`leopard-cat`、`blue-magpie`、`glass-teal`、`sika-deer`。十張裡的八張 2026-12-03 下架：最後兩張（#881），和 `glass-jade`、`black-bear`、`macaque`、`salmon`、`leopard-cat`、`blue-magpie`（#925）；`glass-white`、`glass-night` 還在架上。正式網站不照這一批上架，照下面的 27 張卡面。

### 正式網站上線時的 27 張卡面

正式網站上線時（[#686](https://github.com/iamreal-tw/iamreal/issues/686)）上架下表的 27 張卡面。維護者在 2026-12-03 選定原有清單（[#925](https://github.com/iamreal-tw/iamreal/issues/925)），重審後決定下架其中的 `p-eluanbi`（鵝鑾鼻燈塔），並決定重畫 `p-turtle`（龜山島）和 `p-alishan`（阿里山小火車），改用下表的新代號上架，舊代號下架（[#1587](https://github.com/iamreal-tw/iamreal/issues/1587)）。首頁的示意圖固定用這些代號（[首頁和 `/why` 的示意圖](#首頁和-why-的示意圖)），所以正式網站和測試網站要用同一組代號。其中 `p-magpie`（台灣藍鵲）畫得不準確，2026-12-30 禁止使用，首頁的示意圖不再用它（[#2138](https://github.com/iamreal-tw/iamreal/issues/2138)）。

| 順序 | 代號 | 名稱 | 分類 |
|---|---|---|---|
| 1 | `island-line` | 島・橫線 | 台灣 |
| 2 | `p-bear-face` | 台灣黑熊・近看 | 動物 |
| 3 | `lily-night` | 台灣百合・夜晚 | 植物 |
| 4 | `p-hsr` | 高鐵 | 人文 |
| 5 | `p-magpie` | 台灣藍鵲 | 動物 |
| 6 | `glass-night` | 海棠花玻璃・夜晚 | 人文 |
| 7 | `p-cloudpeak` | 高山雲海 | 自然風景 |
| 8 | `p-leopard` | 石虎 | 動物 |
| 9 | `island-gold` | 島・金色 | 台灣 |
| 10 | `p-alishan-2` | 阿里山小火車 | 人文 |
| 11 | `p-sika` | 梅花鹿 | 動物 |
| 12 | `p-taroko` | 太魯閣 | 自然風景 |
| 13 | `lily` | 台灣百合 | 植物 |
| 14 | `p-pheasant` | 帝雉 | 動物 |
| 15 | `p-turtle-2` | 龜山島 | 自然風景 |
| 16 | `p-temple` | 廟的屋脊 | 人文 |
| 17 | `p-pangolin` | 穿山甲 | 動物 |
| 18 | `glass-white` | 海棠花玻璃・白 | 人文 |
| 19 | `p-eastcoast` | 東海岸 | 自然風景 |
| 20 | `p-bear` | 台灣黑熊 | 動物 |
| 21 | `p-tea` | 茶園 | 自然風景、人文 |
| 22 | `p-salmon` | 櫻花鉤吻鮭 | 動物 |
| 23 | `island-dark` | 島・墨色 | 台灣 |
| 24 | `p-macaque` | 台灣獼猴 | 動物 |
| 25 | `p-paddy` | 花東的稻田 | 自然風景、人文 |
| 26 | `p-sambar` | 水鹿 | 動物 |
| 27 | `p-cloudsea` | 雲海・夜晚 | 自然風景 |

1. 建立分類，照這個順序：`taiwan` 台灣、`plants` 植物、`animals` 動物、`food` 食物、`nature` 自然風景、`culture` 人文、`other` 其他、`official` 島民證明。在「分類和排列」逐一核對前七項，新建的分類要按「開放投稿」，核對說明後按「確認開放投稿」。已顯示「停止接受投稿」的項目已經開放。`official` 和政治分類不開放投稿。「食物」「其他」上線時沒有卡面，設計師仍能選擇，持卡人選卡面時則看不到這兩個分類。前七項的說明在設計師勾選題材時會顯示。部署前就有的這七個分類，部署時已自動補上[初始說明](../../design/copy/studio-topics.md#題材的說明)；部署後才建立的，在「編輯名稱和說明」照那一節填寫
2. 照表逐張上架。每一張：署名用預設的「島民證明」，署名的連結不填，勾表上的分類，另外都勾 `official`。授權用預設的「程式庫的授權」（`repository`，見[授權](#授權)）。字的顏色和漸層：海報 20 張是白色的字、加漸層，其中 `p-turtle-2` 用「標準」，`p-alishan-2` 用「淡」；其餘 7 張的 `ink`、`shade` 分別是 `island-line`、`glass-white` 用 `dark/standard`，`lily`、`island-dark` 用 `dark/none`，`glass-night`、`island-gold` 用 `light/standard`，`lily-night` 用 `light/none`。名稱上架後不能改，送出前逐張核對
3. 每個分類裡的卡面用「往上」「往下」排成表上的順序。照表的順序上架，就不用再排
4. 「你的島民證明」那一排，照這個順序：`lily`、`p-bear-face`、`glass-night`、`p-leopard`。預設卡面選台灣百合（`lily`）
5. 圖檔不在程式庫裡，向維護者索取


測試網站在 2026-12-13 13:27 UTC 上架新版的龜山島（`p-turtle-2`）和阿里山小火車（`p-alishan-2`）。等新版首頁部署完成、舊首頁快取到期後，再下架這次換下來的三張卡面。

上架之前要在 Cloudflare 上確認的事項（#723 的程式沒有動任何設定，由維護者在儀表板做）：整個 zone 的 WAF 限流規則對資料網域的排除要加上 `/faces/`（維護者 2026-12-02 加了；網站上的卡面圖因此換到 `/face-img/`，[維護者的說明](rate-limits.md#維護者的說明)）；資料網域的儲存桶沒有會刪除 `faces/` 的生命週期規則。
