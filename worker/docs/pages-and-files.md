## 頁面和檔案

`/api/` 以外的網址分兩種：頁面由 Worker 產生（[`src/visitor.ts`](../src/visitor.ts)），檔案由 Cloudflare 的 Static Assets 直接送，不跑 Worker（[Static Assets](#static-assets)）。

| 網址 | 內容 | 從哪裡來 |
|---|---|---|
| `/` | 首頁（`design/copy/home.md`） | Worker 產生，兩個數字問證明紀錄，示意圖的卡面問卡面的清單（[首頁和 `/why` 的示意圖](face-list.md#首頁和-why-的示意圖)） |
| `/p/<短編號>` | 島民證明（`design/copy/proof-page.md`） | Worker 產生，問證明紀錄 |
| `/p/<短編號>/card.png?v=<版本號>` | 這張島民證明的連結預覽圖（[每一張島民證明的預覽圖](#每一張島民證明的預覽圖)），PNG | Worker 畫，問證明紀錄；這個資料中心的快取有就不重畫 |
| `/threads/@<名稱>` | 查詢頁（`design/copy/account-page.md`） | Worker 產生，名稱合 Threads 的格式才問證明紀錄 |
| `/proof-log` | 「所有島民證明」頁（`design/copy/proof-log-page.md`，原本叫證明紀錄頁）：`?q=` 是查詢框，`?after=` 是「更多」 | Worker 產生，兩個數字和清單一次問證明紀錄；查詢框轉到查詢頁時不問 |
| `/faq` | 常見問題（`design/copy/faq.md`） | Worker 產生，不問證明紀錄 |
| `/verify` | 如何驗證證明紀錄（`design/copy/verify.md`） | Worker 產生，不問證明紀錄 |
| `/check` | 如何檢查島民證明（`design/copy/check.md`） | Worker 產生，不問證明紀錄 |
| `/prepare` | 用電腦和讀卡機要準備什麼（`design/copy/prepare.md`） | Worker 產生，不問證明紀錄 |
| `/privacy` | 隱私權說明（`design/copy/privacy/`）；每一頁的頁尾和兩個 app 的設定頁連到這裡 | Worker 產生，不問證明紀錄 |
| `/feedback` | 意見回饋（`design/copy/feedback.md`，[回饋](feedback.md#回饋)）；每一頁的頁尾連到這裡。不送使用統計，只載入表單的程式 `/feedback.js` | Worker 產生，不問證明紀錄 |
| `/developers` | 給開發者（`design/copy/developers.md`）；每一頁的頁尾連到這裡。承諾不寫在這一頁，連到 `docs/developers.md` | Worker 產生，不問證明紀錄 |
| `/why` | 為什麼需要島民證明（`design/copy/why.md`）：原本在首頁的「為什麼」整段和「一起能改變什麼」的兩格（「現在」「願景」）；首頁的「為什麼」和每一頁的頁尾連到這裡 | Worker 產生，不問證明紀錄；示意圖的卡面問卡面的清單 |
| `/how` | 島民證明如何運作（`design/copy/how.md`）：卡片簽署了什麼、裝置上算了什麼、寫進證明紀錄的有哪些、任何人能驗證哪兩件事、島民證明無法保證的事；首頁的「怎麼做到的」和每一頁的頁尾連到這裡 | Worker 產生，不問證明紀錄 |
| `/llms.txt` | 給 AI 程式助理的索引（`design/copy/developers.md`「llms.txt」，格式照 <https://llmstxt.org/>）：純文字（`text/plain; charset=utf-8`），每個網站都是同一份，寫正式網站的網址；不是頁面，不送使用統計。由 Worker 送、不放 Static Assets，所以 WAF 的限流規則照樣算它，不用加排除 | Worker 產生，不問證明紀錄 |
| `/hang` | 掛上去，沒有帶著一張島民證明時（`design/copy/hang.md`「沒有帶著島民證明時」）；`/hang/<短編號>` 對不到一張有 Threads 帳號的島民證明時轉到這裡 | Worker 產生，不問證明紀錄 |
| `/hang/<短編號>` | 掛上去，帶著一張島民證明（`design/copy/hang.md`） | Worker 產生，短編號讀得成才問證明紀錄 |
| `/copy.js` | 複製按鈕的程式，只有 `/faq`、`/verify` 和 `/hang/<短編號>` 載入；在常見問題上也展開網址指到的那一題 | Static Assets 直接送 `site/copy.js`，不跑 Worker |
| `/demo.js` | 掛上去的示範的播放程式（`design/copy/hang.md`「示範」），只有 `/hang` 和 `/hang/<短編號>` 載入 | Static Assets 直接送 `site/demo.js`，不跑 Worker |
| `/more.js` | 「所有島民證明」頁的「更多」接著往下列的程式（`design/copy/proof-log-page.md`「更多」），只有 `/proof-log` 載入 | Static Assets 直接送 `site/more.js`，不跑 Worker |
| `/deck.js` | 首頁那一疊示意卡和結尾那一排卡的程式（`design/copy/home.md`「現在有幾張」「示意圖的卡面」），只有首頁載入 | Static Assets 直接送 `site/deck.js`，不跑 Worker |
| `/count.js` | 訪客頁面的使用統計（ADR-0032、ADR-0039，`spec/counts.md`），上面每一頁回 `200` 時都載入，`/feedback` 除外 | Static Assets 直接送 `site/count.js`，不跑 Worker |
| `/feedback.js` | 意見回饋的表單的程式，只有 `/feedback` 載入：算出要帶的裝置欄位；網址的 `#` 後面是請求編號時，填成內文的第一行；在瀏覽器裡重新存檔選好的截圖；送出、顯示結果。句子都在頁面上 | Static Assets 直接送 `site/feedback.js`，不跑 Worker |
| `/pages.css` | 訪客頁面的樣式表 | Static Assets 直接送 `site/pages.css`，不跑 Worker |
| `/og-image.png` | 連結預覽圖（`design/copy/proof-page.md` 第 7 段「預覽圖」） | Static Assets 直接送 `site/og-image.png`，不跑 Worker |
| `/favicon.ico` | 網站的圖示：每一頁的 `<link rel="icon">` 指到這裡，瀏覽器和連結預覽也會自己來要（[#356](https://github.com/iamreal-tw/iamreal/issues/356)） | Static Assets 直接送 `site/favicon.ico`，不跑 Worker |
| `/proof` | 過卡的頁面：`web/` 建置的 `index.html`；`/proof/` 和 `/proof/index.html` 轉（`301`）到 `/proof` | Static Assets 直接送 `site/proof/` 的檔，不跑 Worker |
| `/proof/…` | 那份建置的其他檔案 | 同上 |
| 其他網址 | 「找不到這一頁」（`design/copy/not-found.md`），`404` | Worker 產生，不問證明紀錄 |

**訪客頁面共用一張連結預覽圖，有帳號的島民證明頁和單張卡面頁各用自己的圖。** 有連結預覽（`og:title`）的每一頁，`<head>` 都多五行。共用圖的 `og:image` 是 `https://<網站的網域>/og-image.png?v=<圖的 SHA-256 前 12 碼>`（測試的證明紀錄是 `test.iamreal.tw`，正式的是 `iamreal.tw`，`src/settings.ts` 的 `SITE_HOSTS`），加上 `og:image:type`、`og:image:width`、`og:image:height`（`image/png`、1200、630）和替代文字 `og:image:alt`（逐字照 `design/copy/proof-page.md` 第 7 段）。圖是 `design/screens/og-image.png` 的拷貝，上面沒有帳號名稱、日期、島民編號，不隨頁面改變。例外是對到一張自然人憑證、而且它現在有 Threads 帳號的島民證明頁：圖是這張島民證明卡（下一節）。單張卡面頁沿用卡面圖的原有網址，雜湊對應圖片內容，分享服務可以直接使用那份快取。沒有連結預覽的頁面（查詢頁打了不合 Threads 格式的名稱）也沒有圖。過卡的頁面 `/proof` 是 `web/` 的建置，沒有連結預覽，也沒有圖。`test/pages.ts` 的 `getPage` 對每一頁檢查這五行；用卡的圖的島民證明頁，`getPage` 只看 `og:image` 的網址是這一頁的卡的、`og:image` 一共五行，五行的值由各自的測試用 `cardImageMeta` 檢查。

**圖的網址帶圖的雜湊**（[#631](https://github.com/iamreal-tw/iamreal/issues/631)）。Threads 這類平台照圖的網址快取預覽圖，網址沒變就不重抓；換了圖，網址跟著變，平台就會去抓新的。雜湊不是每次請求時算的：`scripts/site-files.ts` 拷貝圖的時候一起寫出 `src/pages/og-image-path.ts`（`OG_IMAGE_PATH`），頁面照它寫。查詢字串不影響 Static Assets：`/og-image.png?v=…` 送的是同一個檔，也不跑 Worker（`run_worker_first` 的 `!/og-image.png` 只比路徑）。換了 `design/screens/og-image.png` 卻沒重跑那支腳本的話，`test/pages.test.ts` 不過（它自己從圖算雜湊，不讀 Worker 的程式），部署前的檢查也不過（`checkOgImagePath`）。

**圖示每一頁都是同一個。** 每一頁的 `<head>` 都有 `<link rel="icon" href="/favicon.ico">`（`src/pages/layout.ts` 的 `FAVICON_PATH`；過卡的頁面 `/proof` 也是，`web/index.html`），指到 Static Assets 送的 `site/favicon.ico`：瀏覽器和 Threads 這類連結預覽不看那一行、直接要 `/favicon.ico` 的，拿到的也是同一個檔（Threads 怎麼取圖示還不知道，兩種都放）。圖案是頁首的記號（`LOGO`），顏色照 `design/tokens.json`，16、32、48 像素三張 PNG 包在一個 ICO 裡，由 `scripts/favicon.ts` 用這台電腦的 Chrome 畫（改了記號時手動跑；部署和建置都不跑）。和 `pages.css`、`copy.js` 一樣在版控裡，帶訪客頁面的標頭、`Cache-Control: no-cache` 和 `ETag`；`Content-Type` 是 Static Assets 照副檔名給的。兩個 app 的圖示是同一個記號放在白底上（[#490](https://github.com/iamreal-tw/iamreal/issues/490)）。

「找不到這一頁」和其他頁面一樣有導覽列、頁尾，測試的證明紀錄時有標示和 `noindex`，快取 60 秒；舊後端對這種網址回的是純文字。`/api/` 底下不認得的路徑不是這一頁，是介面自己的 `404`（JSON）。資料網域上紀錄檔的路徑 `/proof-log/…`（舊後端把紀錄檔放在這個網域，現在只在資料網域）和沒有 `@` 的 `/threads/<名稱>` 也是這一頁。

首頁、島民證明、導覽列、頁尾和其他每一頁上連到這個網站的連結都回 `200`，不轉址（`test/site-pages.test.ts` 逐一打開；`/proof` 用一份代替 `web/` 建置的檔）。

**`/copy.js` 是檔案，和樣式表一樣由 Static Assets 送**：`site/copy.js` 是從舊後端逐位元組搬過來的，之後加了常見問題展開網址指到的那一題的幾行（[#343](https://github.com/iamreal-tw/iamreal/issues/343)），帶訪客頁面的標頭、`Cache-Control: no-cache` 和 `ETag`，帶著 `If-None-Match` 再要一次時回 `304`。和舊後端不同的地方：`ETag` 的值是 Static Assets 給的（舊後端是 SHA-256 的前 8 個位元組）；其他方法的 `405` 沒有 `Allow`；設定讀不出來時照常送。`Content-Type` 本機是 `text/javascript; charset=utf-8`，和舊後端相同；Cloudflare 上是 `text/javascript`，不帶 `charset`（樣式表線上也是 `text/css`，不帶；見 [Static Assets](#static-assets)「Cloudflare 上看過的」）。這對 `copy.js` 沒有影響：檔裡 ASCII 以外的字只在開頭的註解（兩行，`LC_ALL=C grep -n '[^ -~]' site/copy.js`），程式本身全是 ASCII，照哪一種編碼讀都一樣。之後要在這個檔的程式裡寫 ASCII 以外的字時再看：沒有 `charset` 時瀏覽器用載入它的頁面的編碼來讀（HTML 標準的 [fetch a classic script](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-classic-script) 把頁面的編碼當成後備），而這裡的頁面都是 `text/html; charset=utf-8`。

- **樣板和複製按鈕的程式是舊後端的，樣式表照新的設計。** `src/pages/` 的 HTML 照舊後端的樣板逐段搬過來，`site/copy.js` 是舊後端的那一支（後來多了常見問題的幾行）；舊後端刪掉之前，測試核對過 `copy.js` 和當時的 `site/pages.css` 和舊後端的逐位元組相同。之後導覽列、頁尾和整站的外觀換成 `design/DESIGN.md` 的（[#283](https://github.com/iamreal-tw/iamreal/issues/283)）：`site/pages.css` 的 `:root` 每一個值和 `design/tokens.json` 同名的相同，顏色只從那裡來，`760px` 以下換成手機的排法，`1100px` 以下導覽列的連結收進「選單」（`test/style-sheet.test.ts`）；各頁自己的排法等各頁的票：首頁、島民證明頁、查詢頁、用電腦和讀卡機要準備什麼（`/prepare`）、常見問題（`/faq`）、如何驗證證明紀錄（`/verify`）、如何檢查島民證明（`/check`）、掛上去（`/hang`）、給開發者（`/developers`）、為什麼需要島民證明（`/why`）、島民證明如何運作（`/how`）、所有島民證明（`/proof-log`）已經照 `design/DESIGN.md` 排，其他頁現在仍是一欄。畫面上的每一句寫在樣板裡，逐字照 `design/copy/`；測試（[`test/pages.test.ts`](../test/pages.test.ts)、[`test/copy.ts`](../test/copy.ts)）直接讀 `design/copy/` 的每一段，確認那一種情況的每一句都在頁面上、順序相同。
- **放進 HTML 的值一律跳脫。** 樣板是 `src/pages/html.ts` 的 `html` 標籤：放進去的字串全部跳脫，只有這個標籤自己產生的片段不跳脫。訪客打的網址、證明紀錄裡的帳號都走這一條。
- **頁面只有自己網域的程式**：沒有行內的程式、沒有行內樣式、沒有事件屬性，不設 cookie。回 `200` 的每一頁載入使用統計的程式 `/count.js`（下一點），意見回饋 `/feedback` 除外，它只載入表單的程式 `/feedback.js`（[回饋](feedback.md#回饋)）；常見問題、如何驗證證明紀錄和帶著島民證明的掛上去另外載入 `/copy.js`（`<script src="/copy.js" defer>`），掛上去的兩頁（`/hang`、`/hang/<短編號>`）載入示範的播放程式 `/demo.js`（再下一點），首頁載入那一疊卡的程式 `/deck.js`（[首頁和 `/why` 的示意圖](face-list.md#首頁和-why-的示意圖)），「所有島民證明」頁載入「更多」的程式 `/more.js`（下面「『更多』接著往下列」）。這些頁的 CSP 多 `script-src 'self'` 和 `connect-src 'self'`（[頁面送的標頭](#頁面送的標頭)）。「找不到」的 `404`、人太多的 `429`、轉址、`405`、`500` 沒有程式。程式只讓「複製」的按鈕出現、按了複製；沒有程式時按鈕藏著，要複製的字照樣在頁面上選得起來。常見問題上，程式只做一件事：網址指到某一題（`/faq#<id>`）時，打開那一題的 `<details>`（頁面打開時，和 `#` 後面改變時）。每一題本身是 `<details>`，瀏覽器捲到它但不會打開它（瀏覽器只打開包著目標的 `<details>`）；沒有程式時題目照樣點得開，連到某一題時捲到那一題的題目，只是不自動展開。只收 `GET` 和 `HEAD`，其他方法回 `405`。「所有島民證明」頁讀網址的查詢（`q`、`after`）。單張卡面頁用請求的 `User-Agent` 決定連結。上架中的頁面用 `Vary: User-Agent` 和私有快取，避免共享快取把手機連結送到電腦上，或把網頁過卡連結送到手機上。
- **訪客頁面送使用統計**（ADR-0032、ADR-0039，[#275](https://github.com/iamreal-tw/iamreal/issues/275)）：回 `200` 的每一頁在 `<head>` 載入 `<script src="/count.js" defer data-page="…">`，`data-page` 是 `spec/counts.md`「Pages」的代碼；島民證明那一頁多一個 `data-short-id`，是網址裡那張證明的短編號（標準寫法）。單張卡面頁共用 `face` 代碼，使用統計不帶卡面代號。程式做的事：
  - 頁面打開時送一筆 `page`：頁面的種類，島民證明的短編號，`source`。按上一頁、下一頁從瀏覽器的快取回來時不再送。`source` 是 `document.referrer` 的主機名稱，合 `spec/counts.md` 的格式才帶。完整的 `Referer`、網址的查詢和 `#` 後面都不送、不讀
  - 按了標了 `data-count` 的元素時送那個動作：每一個連到 `/proof` 的連結標 `start_card_proof`，帶著島民證明的掛上去那一頁的「複製連結」標 `copy_proof_link`（`test/pages.ts` 的 `getPage` 檢查每一頁每一個 `/proof` 的連結都有標）。在島民證明那一頁按的，使用統計也帶短編號，維護者才數得出每張證明帶來幾次開始過卡（#275 2026-11-27 的留言）。單張卡面頁的商店連結也標了對應的 `download_app_android`、`download_app_ios`。展開了哪一題常見問題不在表上，不送
  - 每一筆帶造訪編號、瀏覽器和作業系統的大類（`protocol/src/families.ts`，和過卡的頁面同一份），沒有別的。造訪編號是 16 個隨機位元組，存在分頁的 `sessionStorage`（`iamreal.visit_id`），每次送都重新讀：分頁關掉就沒了；過卡的頁面打開時把它刪掉、不讀（`web/src/counts.ts` 的 `endVisit`），之後再打開的訪客頁面換一個新的。這支程式不讀 `localStorage`，讀不到過卡裝置編號。Do Not Track、Global Privacy Control 照樣送
  - 請求是 `POST /api/v1/counts`，`credentials: "omit"`、`referrerPolicy: "no-referrer"`、`keepalive`：點了連結離開頁面時也送得出去；不等回應、失敗不重送。頁面本來就是 `Referrer-Policy: no-referrer`，使用統計的請求不帶這一頁的網址
  - 擋掉這支程式時頁面照常顯示，只是數不到（`web/test/worker-card-proof.ts` 擋掉它看過）
  - `site/count.js` 由 `scripts/site-files.ts` 寫出，提交進版控：`protocol/src/families.ts`（去掉型別），`protocol/src/counts.ts` 的三個值（造訪編號的鍵名 `VISIT_ID_KEY`、編號的格式 `COUNT_ID`、來源的格式 `SOURCE`），再接 `count/visitor.js`。`test/count-script.test.ts` 檢查版控裡的那一份就是這樣寫出來的，並在假的頁面裡跑它，看送出的每一筆都是表上收的；在真的瀏覽器裡對本機的 Worker 跑一次是 `web/test/worker-card-proof.ts`
- **「更多」接著往下列**（`design/copy/proof-log-page.md`「更多」，[#1027](https://github.com/iamreal-tw/iamreal/issues/1027)）：「所有島民證明」頁的 `/more.js` 抓「更多」連到的那一頁（`/proof-log?after=<seq>`），把清單裡的列接到下面。沒有另外的介面：有沒有程式，列的都是同一頁
  - 抓回來的頁面只拿來讀（`DOMParser`），裡面的程式不跑，所以使用統計不多算一次打開頁面。這個請求算進照 IP 的「頁面」那一類，和換頁一樣
  - 新的列接上去之後半秒內，按清單裡的列沒有作用：第一筆新的就在按鈕原本的位置，連按兩次的第二下會打開它
  - 沒有程式時，「更多」和那一頁的「回到最新的」都是連結，停在清單（`#list`）
  - 點進一張再按上一頁：瀏覽器把整頁留著（back-forward cache）時，列出來的和位置都還在。瀏覽器沒有留著時（例如記憶體不夠、離開太久），重新打開的是最新的 50 筆；列過幾次不存在網址或裝置上
- **頁面的請求不進連線紀錄**（[連線紀錄](connection-log.md#連線紀錄)只記送出一筆的請求），回答了就不寫任何東西；例外是首頁和 `/why` 讀不到卡面的清單時寫的一行（[首頁和 `/why` 的示意圖](face-list.md#首頁和-why-的示意圖)），和限流的綁定出錯時寫的一行（[限流](rate-limits.md#限流)）。後端自己出錯時回 `500`（純文字），寫一行：`{event: "internal_error", page, where, error}`，`page` 是哪一種頁面（`home`、`card`、`card_image`、`face_picture`、`face_thumbnail`、`face_small`、`account`、`proof_log`、`hang`、`faq`、`verify`、`check`、`prepare`、`privacy`、`developers`、`why`、`how`、`feedback`、`llms_txt`、`none`），不含短編號、帳號和網址的任何部分。檔案的請求不跑 Worker，後端的程式對它們什麼都不寫。

### 每一張島民證明的預覽圖

對到一張自然人憑證、而且它現在有 Threads 帳號的島民證明頁，連結預覽圖是這張島民證明卡（`design/copy/proof-page.md` 第 7 段「預覽圖」，[#694](https://github.com/iamreal-tw/iamreal/issues/694)）：`og:image` 是 `https://<網站的網域>/p/<短編號>/card.png?v=<版本號>`，替代文字是卡上的字。全部收回、短編號對到兩張以上、對不到任何卡片的頁面，照舊用全站那一張。

**版本號**（[`src/pages/card-image.ts`](../src/pages/card-image.ts) 的 `cardImageVersion`）是下面六行（每一行後面接一個換行，UTF-8）的 SHA-256 的前 12 個十六進位字：

```
iamreal card image <畫法的版本，DRAWING>
face <卡面的名稱：程式畫的那一張是 island，清單裡的卡面是它的代號>
account <帳號名稱，不帶 @>
checked <上次用自然人憑證簽署的日期，YYYY-MM-DD>
ordinal <第幾張，十進位>
over <none 或 three-months：上次用自然人憑證簽署超過 90 天（台灣日期）是 three-months>
```

圖上畫的每一樣東西都在這六行裡，所以任何一樣變了網址就變，平台下次讀這一頁時就會去抓新的圖；沒變的時候網址不變（`test/pages.test.ts` 檢查換了帳號和日期的網址不同、隔一天沒變的相同）。改了畫法、會動到任何一個像素的，`DRAWING` 加一：`test/card-image.test.ts` 釘著三張卡的像素的 SHA-256，畫法變了它不過，訊息會提醒。持卡人做完之後分享的連結帶同一個版本號：`POST /api/v1/records` 的 `201` 回 `card_image_version`，是用和島民證明頁同一份的 `cardImageOf`、`cardImageVersion`，從寫入這筆紀錄之後的檢視表算的（`src/api.ts`），裝置把它接在島民證明的網址後面（`?v=`，`spec/records-response.md`）；島民證明頁收到帶 `?v=` 的網址照常顯示同一頁。清單裡的卡面上架之後不會變（[卡面的清單](face-list.md#卡面的清單)），所以 `face` 寫它的代號就夠了。

**送圖。** `GET`、`HEAD` `/p/<短編號>/card.png`：

- 短編號要是標準寫法；讀不成、不是標準寫法的，不問證明紀錄，回「找不到這一頁」（`404`）
- 讀得成的，每一次都問證明紀錄，和島民證明頁一樣。現在對不到這樣的卡（全部收回、對到兩張以上、找不到），回 `404`，不管哪裡的快取存著舊的圖
- `v` 和現在的版本號相同：回 PNG（`image/png`），`Cache-Control: public, max-age=31536000, immutable`（`src/headers.ts` 的 `CARD_IMAGE_CACHE`），帶訪客頁面的標頭。同一個版本號的圖永遠相同，所以可以放一年
- `v` 是別的（包括以前對過的版本號）或沒有：轉（`302`）到現在的版本號，快取 60 秒。平台留著舊的網址時，拿到的是現在的卡，卡上寫著它自己的日期
- 版本號對了，才查這個資料中心的快取（Cache API，`caches.default`，鍵是帶版本號的網址）：有就直接送，不重畫；沒有才畫，畫完放進去。快取省的是畫圖，不省問證明紀錄。Cloudflare 上 Worker 前面沒有快取（[維護者的說明](rate-limits.md#維護者的說明)「三」），這是 Worker 自己的快取，不是設定。圖的請求一樣算在照 IP 的「頁面」那一類
- 後端出錯的那一行，`page` 是 `card_image`

**怎麼畫。** 收到請求時在 Worker 裡畫，不引用別的套件：

- [`src/raster.ts`](../src/raster.ts) 把填滿的形狀畫進 RGB 的畫布，每個像素照形狀蓋住它的面積塗色，再寫成 PNG。卡的影子是圓角矩形模糊之後的樣子：每個像素照它離矩形邊緣的距離算深淺（和瀏覽器畫的差在四個角，那裡會深一點）。算面積的 `line` 是 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0）`src/raster.rs` 的 `draw_line` 改寫成 TypeScript；每一行用 Sub 濾波，用執行環境的 `CompressionStream("deflate")` 壓縮
- [`src/pages/card-image.ts`](../src/pages/card-image.ts) 照樣式表（`site/pages.css` 的 `.proof-card`）排卡面、記號和卡上的字，用卡寬的百分比；卡的兩層影子照卡寬 600 時的像素等比例放大；1200 × 630 的白底，只有卡，在中間，上下留 36 像素；超過三個月時卡下面多琥珀色、粗體的那一行，在圖的中間，卡跟著縮小。字、記號、帳號的字級和頁面上的卡用同一份（`src/pages/proof-card.ts` 的 `CARD_NAME`、`CARD_SAY`、`CARD_SIGNED`、`accountSize`，`src/pages/layout.ts` 的 `LOGO_DRAWING`）。帳號在它的字級放不進卡時不畫，丟出錯誤：`accountSize` 照同一份外框的寬度選字級，`test/proof-card.test.ts` 檢查 30 個最寬的字母也放得下
- 字的外框在 [`src/pages/card-glyphs.ts`](../src/pages/card-glyphs.ts)，由 [`scripts/card-glyphs.ts`](../scripts/card-glyphs.ts) 寫出（改了圖上的字時手動跑，部署和建置都不跑）：帳號名稱是 `design/fonts/` 的源流明體子集，其餘是 Noto Sans TC（頁面的黑體寫的是系統的字型，Worker 裡沒有，用頁面列的其中一個）的 700（「島民證明」、琥珀色那一行）和 500（第幾張、日期、那一句）。腳本從 Google Fonts 的程式庫釘 commit 下載 Noto Sans TC、先核對 SHA-256 才讀，用釘版本的 fonttools（`uv run --with`）讀出外框；每一種字都收整段可列印的 ASCII。授權是 SIL OFL 1.1，附在 [`scripts/card-glyphs-OFL.txt`](../scripts/card-glyphs-OFL.txt)
- 和頁面上的卡的差別：不做字距調整（kerning）；字和字之間加的間距（`letter-spacing`）和頁面相同。數字和頁面相同：第幾張和日期用 Noto Sans TC 的等寬數字（`tnum`）

**量到的**（2026-12-01，Apple Silicon）：

| | 中位數 |
|---|---|
| Node 25，畫一張（`drawCardImage`） | 12 ms |
| Node 25，寫成 PNG（`png`，約 100 KB） | 19 ms |
| 本機的 workerd，第一次要一張圖（問證明紀錄、畫、寫 PNG、放進快取），從測試的程序經 HTTP 量 | 32 ms（12 張：28 到 62 ms） |
| 本機的 workerd，再要同一張（問證明紀錄，快取有，不重畫） | 8 ms |
| 本機的 workerd，島民證明頁（多算一次版本號） | 9 ms |

這張表是 #715 之前量的；之後畫一張多了卡的兩層影子和記號，還沒有重量（同一台電腦忙的時候量到畫一張和寫成 PNG 差不多久）。本機的 workerd 不限 CPU，這些數字只說明量級。一張卡的一個版本，在一個資料中心的快取還留著時不重畫（同時進來的第一批請求各畫一次，快取也可能提早清掉）；Cloudflare 上的 CPU 時間合併後在儀表板的 Metrics 看。不夠時改成寫進紀錄時先畫好存起來（#694）。

### 讀證明紀錄經過一個介面

頁面要的資料只從 [`src/page-data.ts`](../src/page-data.ts) 的 `PageData` 拿（ADR-0026）：首頁的兩個數字、一個短編號對到的卡片、把名額給了一個帳號的卡片、「所有島民證明」頁的兩個數字和一段紀錄（同一次讀）。現在的實作 `pageDataOfProofLog` 問證明紀錄的 Durable Object；用哪一個實作只寫在 `src/index.ts` 一處。之後讀取要搬出 Durable Object（ADR-0026 的 Consequences），換的是這一塊，頁面的程式不動。

- **格式不對的短編號不問 Durable Object**：照 `spec/scoped-id.md` 的寬鬆讀法（`protocol/` 的 `readShortIdInUrl`，讀 `spec/vectors/scoped-id.json`）讀不成 10 個字元的，直接回「找不到這張島民證明」那一頁，`404`。讀得成、但寫法不是標準的那一種（小寫、`O`、`I`、`L`），`301` 轉到標準寫法，也不問。掛上去的 `/hang/<短編號>` 讀法相同，讀不成的 `302` 到 `/hang`，也不問。
- **格式不對的帳號不問 Durable Object**：查詢頁的名稱先把 A–Z 轉成小寫，不合平台表裡 Threads 的格式就直接回「Threads 沒有這樣的帳號名稱」那一頁，`404`；有大寫的 `301` 轉到小寫。「所有島民證明」頁的查詢框是 Threads 的名稱時 `303` 轉到查詢頁，也不問。測試把 Durable Object 弄成什麼都不答來確認這幾種照樣回答。
- **查詢框去掉前後的空白，照舊後端的 `strings.TrimSpace`**：Go 的空白（`unicode.IsSpace`）和 JavaScript 的 `trim` 差兩個字元：U+0085 Go 算空白，U+FEFF 不算。這裡照 Go。
- **掛上去的示範**（`/hang`、`/hang/<短編號>`，`design/copy/hang.md`「示範」，[#371](https://github.com/iamreal-tw/iamreal/issues/371)、[#372](https://github.com/iamreal-tw/iamreal/issues/372)）：頁面裡多一個送出時隱藏的區塊（五個示意畫面，寫著這張卡片的帳號和網址，`/hang` 寫固定的例子）和一個資料區塊 `<script type="application/json">`，內容是 `design/motion/hang.json`；瀏覽器不執行它。播放程式 `/demo.js` 載入後才顯示示範和它的小標、隱藏四張靜態圖和結果圖；示範停在第一格，按「播放教學」才播（[#882](https://github.com/iamreal-tw/iamreal/issues/882)）；播放程式沒有載入時，頁面和原本相同。`/hang/<短編號>` 原本就准本站的程式（`script-src 'self'`）；`/hang` 原本完全不准程式，為了示範改成相同（[#369](https://github.com/iamreal-tw/iamreal/issues/369)，維護者 2026-11-26 同意），它只載入 `/demo.js`，不載入 `/copy.js`（那一頁沒有複製的按鈕）。
  - **示範有兩個版本**（回到「連結」那一頁後，iPhone 按右上角的「完成」，Android 按左上角的 ✕）：頁面同時帶著兩個版本要按的那一顆，由播放程式在瀏覽器裡看 `navigator.userAgent` 選（有 `Android` 的是 Android 的版本，其餘是 iPhone 的）。後端送給每一種裝置的頁面相同，不讀 `User-Agent`，回應不帶 `Vary`，頁面的快取不受影響。規格（[#369](https://github.com/iamreal-tw/iamreal/issues/369)）原本寫伺服器選；改成瀏覽器選的理由在那張票 2026-11-26 的最後一則留言
  - `site/demo.js` 由 `scripts/site-files.ts` 從兩個檔寫出，提交進版控：`src/teaching-animation.ts`（算狀態的函式，去掉型別）和 `demo/player.js`（畫的部分）。`test/demo.test.ts` 檢查版控裡的那一份就是這兩個檔寫出來的，而且它算的狀態和 `spec/vectors/teaching-animation.json` 的答案相同
  - 播放程式不向任何地方要資料、不寫 cookie、不改網址，也不在元素上寫樣式：會動的部分是它把時間表每一秒六十個時刻的狀態交給瀏覽器的 `Element.animate`。`test/site-pages.test.ts` 檢查程式裡沒有那些字
  - 後端的程式不引用 `worker/`、`protocol/` 以外的檔，所以時間表有一份拷貝 `src/pages/hang-timeline.ts`，同一支腳本寫出，同一個測試核對
  - 在瀏覽器裡的行為（播到最後一格、停止、再看一次、標出現在的一步、沒有程式時是靜態圖）由 `web/test/worker-card-proof.ts` 檢查
- **快取**：Worker 產生的每一頁都帶 `Cache-Control: public, max-age=60`，查不到的 `404` 和轉址（`301`、`302`、`303`）也一樣（ADR-0026：Workers 的快取打開時，沒帶的話它會把 `404` 放更久；現在沒有打開，見這一點的最後）；常見問題、如何驗證證明紀錄、`/hang` 不問證明紀錄，也用同一個值，不分兩種。所以一筆紀錄寫入後，頁面最慢 60 秒後跟上；Worker 自己不另外存一份，每個跑到 Worker 的請求都問當下的證明紀錄。**這個標頭現在只對瀏覽器和中間的代理有用：Cloudflare 上 Worker 前面沒有快取**，每一個跑到 Worker 的頁面請求都跑一次 Worker（量到的和文件：[維護者的說明](rate-limits.md#維護者的說明)「三」第 2 題；要不要打開在 [#472](https://github.com/iamreal-tw/iamreal/issues/472)）。舊後端把證明紀錄頁（現在的「所有島民證明」頁）的兩個數字在記憶體裡留 60 秒、頁面帶 `no-cache`；這裡數字每次都問，快取靠回應的標頭。樣式表和 `/copy.js` 帶 `no-cache`，靠 `ETag` 重新確認（寫在 `site/_headers`）。`/api/` 的回應是 `no-store`，`405` 和 `500` 也是。
- **首頁的兩個數字**：現在把 Threads 的名額給了某個帳號的卡片有幾張；其中上次過卡日在今天往回 90 天以內（含第 90 天）的有幾張，今天照台灣的日期。一個查詢、一個索引（`src/views.ts` 的 `counts`）。
- **頁面只列 Threads**（`src/pages/proof.ts` 的 `PLATFORM`）：測試的證明紀錄另一個平台 `test-example` 的帳號不出現在頁面上。

### 頁面用的衍生表

證明紀錄的 Durable Object 裡 `view_` 開頭的五張表（[`src/views.ts`](../src/views.ts)）。前四張的內容和舊後端的四張相同，`view_ordinals` 是順序號碼（[#299](https://github.com/iamreal-tw/iamreal/issues/299)）加的：

| 表 | 一列是什麼 |
|---|---|
| `view_state` | 只有一列：衍生表反映到第幾筆紀錄 |
| `view_cards` | 一張有過有效紀錄的卡片：短編號、第一次過卡日、上次過卡日、過卡幾次 |
| `view_slots` | 一張卡片在一個平台的名額：現在的帳號、從哪一天哪一筆開始、更換過幾次、上次過卡日 |
| `view_history` | 一筆有效紀錄在一個平台做了什麼：種類、是不是收回之後、之前和之後的帳號 |
| `view_ordinals` | 一張有過有效紀錄的卡片的順序號碼（`spec/record-rules.md`「The ordinal」）：卡片第一筆有效紀錄寫入時給下一個號碼，之後不變（`view_ordinals_card` 是一張卡片一列的唯一索引）。`test/views.test.ts` 拿標準答案的 `ordinals` 逐案比對。不分場合字串，整份證明紀錄一起數；每個網站照自己的證明紀錄數，測試網站的號碼和正式網站的無關。島民證明頁卡片右上角的「第 N 張」和送出一筆的 `201` 回應的 `ordinal`（分享的預填文字用，[#300](https://github.com/iamreal-tw/iamreal/issues/300)）讀它 |

- **和紀錄在同一個交易寫**（[寫入是一個交易](submit-record.md#寫入是一個交易)）。寫進去的是紀錄規則算出來的種類和前後的狀態，這裡不判斷任何一筆是哪一種。
- **可以整份重建。** 物件啟動時，衍生表反映到的筆數和證明紀錄的筆數不同就清掉重寫（`src/proof-log.ts` 的 `#fillViews`；上一次重建失敗、等的時間還沒到時例外，見下面「重建失敗會自己再試」）：照序號讀每一行，用 `protocol/` 的 `applyList`（紀錄規則的檢查 5、6 和之後的狀態）從空的狀態一筆一筆重算。紀錄都是寫入時過了檢查 1 到 4 的，所以只重算後半。重建會發生在三種時候：物件是這幾張表出現之前建的（表的版本沒有變，`CREATE TABLE IF NOT EXISTS` 補上空表），衍生表被清掉，或衍生表是 `view_ordinals` 出現之前填好的：`view_cards` 有卡片、`view_ordinals` 是空的（`ordinalsOwed`），反映到的筆數雖然對，物件啟動時也整份重建；`paused` 時不重建，其他頁面照常，只有島民證明回 `500`（它要寫號碼）。順序號碼只在衍生表裡，不在卡片狀態表、不進卡片狀態檔：它不影響任何一筆紀錄有效或無效，重算得出來；`test/sequence.test.ts`、`test/proof-log-files.test.ts` 確認和 Go 算的相同。測試確認重建的結果逐列和一筆一筆寫的相同，頁面也相同。重建讀紀錄的地方有兩個，做法因此分兩種：
  - **紀錄都還在物件裡**（還沒有任何一檔搬到 R2）：一個交易做完，在物件啟動的當下，第一個請求之前。哪一筆讀不懂或規則不接受，整個重建就不算數，衍生表維持原樣。「失敗就維持原樣」只在這一種成立。
  - **有紀錄檔已經搬到 R2**：先清空，再一檔一檔從 R2 讀（每一檔核對 SHA-256 是 `full_files` 記的那一個、剛好 1,000 行），一檔一個交易寫進衍生表，最後寫物件裡還留著的紀錄。讀 R2 是非同步的，所以這一種不在啟動的當下做完：物件先啟動、照常回答，重建在背景進行，做完之前衍生表算沒跟上（見下面）。中途失敗時衍生表停在做到的那一檔（不是維持原樣：開頭就清空了），仍然算沒跟上，之後從頭再來。沒有用 `blockConcurrencyWhile` 把請求擋到重建做完：它有 30 秒的上限，超過物件會被重設（[Durable Object State](https://developers.cloudflare.com/durable-objects/api/state/)：「there is a 30 second timeout applied when executing the callback. If this timeout is exceeded, the Durable Object will be reset」，2026-11-20 讀的），而重建的時間隨證明紀錄的檔數變長。重建進行中不搬檔。
- **`paused` 時不重建**：存著的規則版本和程式的不同時，那些紀錄不是這一版規則收下的，不拿這一版去重算種類。衍生表本來就跟到最後一筆的話，頁面照常。
- **重建失敗會自己再試。** 失敗後一分鐘再做一次（`timedWork()` 的一件），連續失敗時等得更久，最長 5 分鐘（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。物件啟動時也做一次，但上一次失敗後等的時間還沒到時不做，等 alarm：Cloudflare 上物件沒事做幾秒就休眠、被叫醒時重新啟動，每次啟動都重建的話，等的時間就沒有意義。成功的那一刻頁面和送出就恢復，不必重啟物件。讀 R2 的失敗有會自己好的（逾時、暫時的錯誤），所以要再試。資料或程式造成的失敗（R2 裡的檔不見或被改過、這一版讀不懂的一行、規則不接受的一筆）再試也不會好：**每次嘗試寫一行 `views_not_filled`**，約十分鐘之後是每 5 分鐘一行，直到原因排除。每一次重試做的事照上面兩種：紀錄都還在物件裡時，失敗的那個交易整個退回，衍生表維持原樣；有檔在 R2 時，先清空，重讀前面的每一檔、重寫它們的每一筆，停在失敗的那一檔。
- **衍生表沒跟上時**（物件啟動時決定；重建做完的那一刻改成跟上）：衍生表反映到的筆數和證明紀錄的筆數不同，而且重建失敗、從 R2 的重建還沒做完，或正在 `paused` 不能重建。這時候物件照樣啟動，但不用衍生表：
  - 首頁和島民證明回 `500`（純文字，`no-store`）。不拿沒跟上的衍生表出頁面：那會是「現在有 0 張」，或把一張存在的島民證明說成找不到，還被快取 60 秒。格式不對的短編號和「找不到這一頁」不問證明紀錄，照常。
  - 送出一筆（`POST /api/v1/records`）回 `500` `internal`，和後端自己出錯時相同（`docs/api/card-proof.md`），什麼都不寫，題目不算用過、也不算送過一次。`paused` 時照舊是 `503` `paused`。
  - 拿題目、讀卡片現況、清冊鏡像照常：它們不讀衍生表。
  - 重建失敗時寫一行 `{event: "views_not_filled", error}`。之後照上一條再試，物件啟動時等的時間已經到了也試；原因排除後（例如把 R2 的那一檔放回去、部署了讀得懂那一筆的程式），下一次嘗試就補上。
  - **營運上的後果**：一筆這一版程式讀不懂、或規則不接受的紀錄，或 R2 裡少了一個紀錄檔、內容和寫入時不同，會讓頁面和送出都停在 `500`，直到換上處理得了它的程式、或把那一檔放回去（ADR-0033 的副本）；衍生表本來就跟上的物件不讀 R2 的紀錄檔，不受影響；但已經過卡的人查得到現況，證明紀錄本身（紀錄、卡片狀態、指紋）沒有被動到。後端自己不會寫出這樣的列；會碰到的情況是紀錄規則改了、舊的紀錄照新規則不接受，那照 ADR-0030、ADR-0031 本來就要先處理。
- **重建多久沒有量過。** 一檔要讀 20 MB、讀 1,000 行、套 1,000 次規則。證明紀錄長到幾十檔時，重建的那段時間頁面和送出都是 `500`。頁面的讀取之後要搬出 Durable Object（ADR-0026），到時候這個重建也要跟著重想。
- 日期存成天數（`protocol/` 的 `Day`），頁面的每個查詢各走一個索引：島民證明 `view_cards_short_id`，每張卡片的順序號碼另一個查詢走 `view_ordinals_card`；查詢頁 `view_slots_account`（`cardsOfAccount`，照「從哪一天起」、同一天照那一筆的序號；送出一筆時數卡片也用這個索引，`accountCards`，[寫入是一個交易](submit-record.md#寫入是一個交易)）；「所有島民證明」頁的清單 `view_history_log`（`logRows`，照序號倒著讀 `view_history` 裡 Threads 的列，一筆有效的紀錄一列，再次過卡、收回都在裡面）；兩個數字 `view_slots_recency`。`test/views.test.ts` 確認每個查詢都只讀一個索引的一段、不另外排序。
- **「所有島民證明」頁的「更多」是序號**：`?after=53` 列序號小於 53 的紀錄。序號是紀錄在證明紀錄裡的位置，寫入之後不變，所以上一頁打開之後才寫進來的紀錄排在最上面，不會讓下一頁重複或漏掉。寫法是不是 0、沒有正負號和開頭的 0 的十進位，最大 2⁵³ − 1；讀不成的從最新的開始列。舊的清單照「從哪一天起」排、寫成 `2026-10-01.3`（[#287](https://github.com/iamreal-tw/iamreal/issues/287) 之前），這種網址現在讀不成，從最新的開始列。
- 舊的清單用的索引 `view_slots_latest` 由建表的程式拿掉（`DROP INDEX IF EXISTS`），新的索引補上；表沒有改，`SCHEMA_VERSION` 不變（[兩個版本號](challenge-card-state-settings.md#兩個版本號)）。

### 測試的證明紀錄的標示

`PROOF_LOG_KIND` 是 `test` 時，每一頁最上面有一行 `測試的證明紀錄　不定期清空，上次清空：<日期>`（`design/copy/test-site.md`，[#59](https://github.com/iamreal-tw/iamreal/issues/59) 定的字），`404` 的頁面也有；日期是設定值 `TEST_PROOF_LOG_CLEARED_ON`，寫在 `<time>` 裡，樣式表讓它不折行：手機寬度下整行放不下時，斷在日期之前，不斷在日期中間的連字號。每一頁的 `<head>` 有 `<meta name="robots" content="noindex">`，而且 `/api/` 以外的每個回應都帶 `X-Robots-Tag: noindex`（ADR-0028）：Worker 產生的每一頁（包括「找不到這一頁」、`405`、`500`）由 Worker 加，樣式表、`/copy.js` 和 `/proof` 底下的每個回應由 `site/_headers` 加。正式的證明紀錄，訪客的頁面沒有標示，也沒有 `X-Robots-Tag`；`<meta name="robots" content="noindex">` 只有 `/p/` 的島民證明頁（包括對不到任何卡片的）、`/threads/@…` 的查詢頁（包括名稱不合格式的）和 `/hang/<短編號>` 有（`src/pages/layout.ts` 的 `Document.noindex`，`design/copy/proof-page.md`「搜尋引擎」，[#1019](https://github.com/iamreal-tw/iamreal/issues/1019)）。

- **檔案的 `X-Robots-Tag` 不是 Worker 加的**，是 `site/_headers` 寫的，上傳時就定了，不跟著 `PROOF_LOG_KIND` 變。所以 `_headers` 照證明紀錄的種類各有一份（[`scripts/site-files.ts`](../scripts/site-files.ts) 的 `siteHeaders`），版控裡的是測試的證明紀錄的；部署前的檢查核對每個環境的 `_headers` 是它那一種證明紀錄的那一份（[Static Assets](#static-assets)）。
- `TEST_PROOF_LOG_CLEARED_ON` 不是日期時，測試環境的介面和 Worker 產生的頁面都回 `500`（設定在同一處讀，`src/settings.ts`）：寧可不出頁面，也不出一行沒有日期的標示。樣式表、`/copy.js` 和 `/proof` 的檔案不跑 Worker，照常送。`wrangler.jsonc` 裡的這個值在部署前就核對過是日曆上有的日期（`checkClearedOn`，`2026-11-31` 過不了），所以這種情況只會出在沒經過檢查的設定。
- **島民證明上寫的網址用測試網站的網域。** 個人檔案上要有的連結那一行、和短編號對不到時的那一句，測試的證明紀錄寫 `test.iamreal.tw/p/<短編號>`，正式的證明紀錄寫 `iamreal.tw/p/<短編號>`（`design/copy/test-site.md`「寫出島民證明網址的地方」）。掛上去的 `/hang/<短編號>` 寫的連結、「複製連結」複製的和示意圖裡的網址也是同一個網域（`/hang` 的示意圖寫例子的短編號，網域一樣）：`design/copy/hang.md` 第 2 部分說那一行「和島民證明頁面上的寫法相同」。舊後端沒有測試網站，那裡一律寫 `iamreal.tw`。網域跟著 `PROOF_LOG_KIND` 走，寫在 `src/settings.ts` 的 `SITE_HOSTS`（ADR-0028 定的兩個網域），不是另一個設定值，也不從請求的 `Host` 取：`Host` 是訪客的瀏覽器送的。導覽列、頁尾、分頁標題、連結預覽裡的 `iamreal.tw` 不變。
- **過卡的頁面上的這一行不是 Worker 加的。** `/proof` 是 `web/` 建置出來的檔案，原樣送出，只有標頭是另外加的；標示由 `web/` 測試網站的建置自己寫在頁面最上面（`web/README.md`「三種用真元件的建置」），句子同樣來自 `design/copy/test-site.md`，日期是建置時從 `wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON` 帶進去的。所以改這個日期要重新部署才會兩邊一致；部署前的檢查核對頁面裡的日期就是設定裡的那一個（`scripts/proof-page.ts`）。`web/test/e2e/ui.ts` 在本機的 workerd 上比過：過卡頁面上的那一行和 Worker 產生的首頁上的相同。
- **清空測試的證明紀錄時**一起改 `PROOF_LOG_OBJECT_NAME` 和 `TEST_PROOF_LOG_CLEARED_ON`，部署之後維護者刪掉測試的儲存桶裡的 `proof-log/`。順序和每一步之後怎麼確認在[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)。過卡的頁面上的日期是建置時從 `wrangler.jsonc` 讀的，所以同一次部署就跟著變。

### 頁面送的標頭

定義在 [`src/headers.ts`](../src/headers.ts) 一處，和舊後端送的那一組相同。測試對每一種回應核對整組標頭：多一個、少一個、值不同都不過。

送出去的地方有兩個，值都從那一處來：

- Worker 產生的頁面，由 `src/visitor.ts` 加上。
- 樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、`/more.js`、圖示（`/favicon.ico`）、字型（`/fonts/…`）、連結預覽圖和 `/proof` 的檔案不跑 Worker，標頭寫在 [`site/_headers`](../site/_headers)，由 Static Assets 加上。這個檔是 [`scripts/site-files.ts`](../scripts/site-files.ts) 從 `src/headers.ts` 的值寫出來的，不手改；`src/headers.ts` 改了之後在這個目錄跑 `node --experimental-strip-types scripts/site-files.ts` 重寫。測試和部署前的檢查都核對版控裡的 `_headers` 和重寫出來的逐字相同。

每個回應：

| 標頭 | 值 | 理由 |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | 瀏覽器照 `Content-Type` 處理內容，不自己猜 |

訪客的頁面、樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、`/more.js` 和字型（程式自己的 CSP 不決定什麼能執行，決定的是載入它的頁面的 CSP）：

| 標頭 | 值 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | 頁面上任何程式都不執行（沒有 `script-src`）；樣式表、字型和圖片只收自己網域的（字型是 `site/fonts/` 那一份，不經過第三方，`design/fonts/README.md`）；只能嵌 Threads 的框（島民證明上的個人檔案）；表單只能送回自己的網域（「所有島民證明」頁的查詢欄）；頁面不能被別的網站嵌進框裡 |
| `Referrer-Policy` | `no-referrer` | 從頁面點出去的連結、嵌進來的 Threads 個人檔案，都拿不到這一頁的網址（網址裡有短編號） |
| `Cross-Origin-Opener-Policy` | `same-origin` | 開啟這一頁的別的網站，和這一頁開出去的視窗，彼此拿不到對方 |
| （沒有 `Cross-Origin-Embedder-Policy`、`Document-Isolation-Policy`） | | 送了的話 Threads 的框會被擋 |

Worker 產生的頁面回 `200` 時（每一頁都載入使用統計的程式 `/count.js`，有的另外載入 `/copy.js`、`/demo.js`、`/deck.js`、`/more.js`；意見回饋只載入 `/feedback.js`）：上面那一組，`Content-Security-Policy` 換成多兩項的 `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`。`script-src 'self'`：只跑自己網域的程式，沒有行內的程式、沒有別的網站的，和舊後端的 `scriptPageHeaders` 相同。`connect-src 'self'`：使用統計送到自己網域的 `POST /api/v1/counts`，回饋送到 `POST /api/v1/feedback`，「更多」讀自己網域的 `/proof-log`；頁面上的程式，不論是誰的，都不能把東西送到別的網域。同一個網址的轉址、`404`、`405`、`429`、`500` 不載入程式，用上面那一組。（2026-11-27 改，#275；之前只有載入 `/copy.js`、`/demo.js` 的四頁准程式，其他頁完全不准。這一項改了什麼、換到什麼寫在那張票的 PR 裡：換到的是每一頁有幾個人看、從哪個網域來、按了哪幾個按鈕；代價是每一頁都有一支程式在跑，擋掉它時頁面照常。）

過卡的頁面和它的每個檔案（`/proof`、`/proof/…`）：`Content-Security-Policy`、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Opener-Policy: same-origin-allow-popups` 三個，值和每一項的理由寫在 [`web/README.md`](../../web/README.md)「頁面需要的標頭」。[`test/proof-files.test.ts`](../test/proof-files.test.ts) 從那份 README 讀出這三個值，確認它們和 `src/headers.ts` 的相同，本機的 workerd 對 `/proof` 的每一種回應（檔案、`301`、`404`、`405`、`304`）送的也一字不差。`connect-src` 裡的資料網域照證明紀錄的種類（`src/headers.ts` 的 `DATA_ORIGINS`、`proofPageHeaders`）：測試的證明紀錄的網站是 `https://test-data.iamreal.tw`，正式的證明紀錄的是 `https://data.iamreal.tw`（舊後端只有後面這一份）。兩份 `web/README.md` 都引用了，測試各比一次。

測試的證明紀錄另外加 `X-Robots-Tag: noindex`（上一節）。

管理後台的回應用另一組標頭，比訪客頁面的那一組更嚴：頁面上沒有任何程式，也不留快取，見[管理後台](admin.md#管理後台)「路徑」。

### Static Assets

`wrangler.jsonc` 最上層的 `assets` 指到 [`site/`](../site)。這些檔案由 Cloudflare 直接送，**檔案的請求不跑 Worker**（ADR-0023「靜態檔」：這些下載不經過後端的程式）。要保住的是：持卡人拿到的過卡頁面就是建置出來的那些檔，後端沒有一段程式能對不同的人送不同的內容。這件事靠兩樣：這幾個路徑先找檔案、找到就直接送；Worker 沒有 binding，讀不到檔。下面寫的行為是在本機的 workerd 上看到的；其中沒有建置時的那些，Cloudflare 上也看過了，結果相同。看過的和還沒確認的列在這一節後面。

| `site/` 裡的 | 是什麼 |
|---|---|
| `pages.css` | 訪客頁面的樣式表，在版控裡 |
| `copy.js` | 複製按鈕的程式，在版控裡 |
| `count.js` | 訪客頁面的使用統計，在版控裡，由 `scripts/site-files.ts` 從 `protocol/src/families.ts` 和 `count/visitor.js` 寫出 |
| `more.js` | 「所有島民證明」頁的「更多」的程式，在版控裡，直接寫的，不由別的檔產生 |
| `deck.js` | 首頁那一疊示意卡和結尾那一排卡的程式，在版控裡，直接寫的，不由別的檔產生 |
| `demo.js` | 掛上去的示範的播放程式，在版控裡，由 `scripts/site-files.ts` 從 `src/teaching-animation.ts` 和 `demo/player.js` 寫出 |
| `feedback.js` | 意見回饋的表單的程式，在版控裡，由 `scripts/site-files.ts` 從 `protocol/src/families.ts`、`protocol/src/versions.ts` 和 `feedback/form.js` 寫出 |
| `fonts/` | 標題的字型：`design/fonts/web/` 的切片和它們的樣式表 `GenRyuMin2TW-B.css` 的拷貝，在版控裡，由 `scripts/site-files.ts` 拷過來。樣式表裡每一片一條 `@font-face`，`unicode-range` 寫那一片的字；`pages.css` 用 `@import` 載入這份樣式表，一頁只下載它的標題用到的字所在的那幾片。`test/font.test.ts` 檢查兩邊逐位元組相同 |
| `og-image.png` | 連結預覽圖：`design/screens/og-image.png` 的拷貝，在版控裡，由 `scripts/site-files.ts` 拷過來，同時寫出頁面上帶雜湊的網址（`src/pages/og-image-path.ts`）；`test/pages.test.ts` 和部署前的檢查核對兩份逐位元組相同 |
| `favicon.ico` | 網站的圖示：頁首的記號，16、32、48 像素，在版控裡，由 `scripts/favicon.ts` 畫出來；`test/favicon.test.ts` 檢查三張都是那個大小的 PNG，部署前的檢查核對它是 HEAD 的那一份 |
| `proof/` | 過卡的頁面：`web/` 測試網站的建置（`web/README.md`「三種用真元件的建置」），部署時才建置出來，不進版控 |
| `_headers` | 這些檔案的標頭，在版控裡，由 `scripts/site-files.ts` 寫出來（[頁面送的標頭](#頁面送的標頭)） |
| `_redirects` | `/proof` 的三條規則，在版控裡，內容是 `scripts/site-files.ts` 的 `SITE_REDIRECTS` |

`_headers` 和 `_redirects` 是給 Static Assets 讀的規則，本身不會被送出去。

**部署時 `site/proof/` 裡是 `web/` 測試網站的建置**（[#69](https://github.com/iamreal-tw/iamreal/issues/69)）。[`scripts/deploy.ts`](../scripts/deploy.ts) 的 `buildSite` 在打包 Worker 之前做三件事，本機的 `pnpm run deploy:test` 和 GitHub Actions 的 `build` 工作都經過它：

1. **通用參數**（[`scripts/proof-page.ts`](../scripts/proof-page.ts) 的 `fetchCrs`）：跑 `web/scripts/fetch-crs.mjs`，核對 `web/crs/` 兩個檔的 SHA-256，沒有或不符就從 Aztec 的 CDN 下載再核對（`web/README.md`）。本機和 GitHub Actions 都走這一步；已經有而且相符時不送任何請求。
2. **建置**（`buildProofPage`）：在 `web/` 跑它自己的建置 `vite build --mode testsite`，輸出到 `site/proof/`（先清空，電腦上原本留在那裡的東西不會被帶上去）。標示旁的日期是 `wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON`，用環境變數交給建置。`web/` 的建置自己會擋一件事：`web/src/target-test-site.ts` 讓卡片簽的不是測試的證明紀錄的場合字串，就不建置。`worker/` 沒有引用 `web/` 的程式，只是執行它的建置指令。
3. **檢查**（`checkProofPage`）：
   - 檔案恰好是頁面的那些：`index.html`、`bb/` 的兩個 WASM、`circuits/` 的兩個電路檔、`crs/` 的兩個通用參數檔（都不是空的），和 `assets/` 底下的 `.js`、`.css`、`.wasm`、`.woff2`（標題的字型，`design/fonts/web/` 的切片）；多一個別的檔（例如 `_headers`、別的目錄、拿掉了的說明頁 `help.html`）不過，少一個也不過
   - 程式裡有內政部元件的網址 `http://localhost:61161` 和 `spec/vectors/issuers.json` 的兩把發證金鑰
   - 沒有假卡片、測試的發證金鑰、假元件的痕跡（和 `web/test/build.test.ts` 同一份清單）
   - 寫到這台電腦或這個專案的網址只有元件的和 `https://test-data.iamreal.tw`：正式的建置（寫的是 `data.iamreal.tw`）、本機真卡片的建置（沒有資料網域）、測試的建置（假元件在別的埠）都不過
   - 有測試的證明紀錄的標示。標示在建置裡是一段 JSON（`web/src/ui/test-proof-log.ts`），恰好一段，裡面的日期就是 `TEST_PROOF_LOG_CLEARED_ON`，場合字串是測試的證明紀錄的 `iamreal-test:public:0__________`：那是建置時從它用的 target 算出來寫進去的。把 `target-test-site.ts` 的證明紀錄改成正式的再建置，建置就停；連建置的那一道也拿掉，這裡擋下（兩種都實際改過、跑過）
   - 完成畫面寫連結用的網域是 `test.iamreal.tw`，沒有 `iamreal.tw`（頁首網站的名字 `common.site_name` 在每個網站都是 `iamreal.tw`，只容許那一個鍵）
   - 沒有建置（`site/proof/` 是空的或不存在）不過：部署出去的 `/proof` 會是 `404`

   這些檢查找的是「放錯了哪一種建置」的幾種已知情況，不是頁面的程式做了什麼；兩種證明紀錄的場合字串都在 `protocol/` 的表裡、每一種建置都有，光找字串分不出簽的是哪一個，所以看的是標示裡那段 JSON 寫的場合字串；它是建置時寫的，不是從打包好的過卡流程讀出來的（`web/test/e2e/ui.ts` 在瀏覽器裡另外看頁面自己說的場合字串）。檔案沒有逐檔的清單和雜湊：`assets/` 多一支或少一支程式、某一支被改過，這裡看不出來。兩個入口每次都清空重建，所以那要建置本身出錯才會發生，結果是測試網站壞掉。電路檔和通用參數的內容這裡不比：頁面自己在用之前核對它們的 SHA-256（`web/README.md`「從伺服器拿到的值」）。正式的證明紀錄的環境這裡一律不過：它要另一種建置和自己的檢查，等有正式環境時再加。

`site/` 裡 `proof/` 以外的檔案照舊由 `checkSiteFiles` 核對：恰好是 `scripts/site-files.ts` 的 `SITE_FILES` 列的那些（十一個檔，加上 `fonts/` 底下從 `design/fonts/web/` 拷來的每一個檔）；`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js` 和 `favicon.ico` 要和目前 checkout 的 commit（`HEAD`）裡的那一份逐位元組相同（`git show HEAD:./pages.css`，`deploy-build-checks.ts` 的 `sha256InHead`）。所以部署上傳的是提交過的那一份（GitHub Actions 上就是 `main` 審查過的那一份）：本機 `pnpm run deploy:test` 時這幾個檔有還沒提交的改動、或建置過程改到它們，都過不了；`HEAD` 裡讀不到那一份（不在 git 的 checkout 裡、檔案沒進版控）也不過，不會跳過。改這兩個檔時不用改別的檔；`test/environments.test.ts` 也拿真的設定跑這項檢查，所以改了之前先提交，再跑測試、再部署。`fonts/` 的每一個檔另外要和 `design/fonts/web/` 的逐位元組相同：比的是工作目錄裡的那一份，不是 `HEAD`。

- 本機的 `pnpm run deploy:test` 結束時（不論有沒有上傳）刪掉 `site/proof/`。單獨跑 `scripts/build-deploy.ts`（GitHub Actions 的做法）會把它留著，因為下一個工作要從那裡拿；留著不影響測試（`checkSiteFiles` 和測試的工具都不看 `proof/`），下一次部署的建置會先清空它。
- GitHub Actions 上，`build` 工作在自己的 checkout 裡建置、檢查，把 `worker/site/proof/` 交成第二個 artifact（`proof-page`）；`deploy` 工作把它下載到自己 checkout 的同一個位置，wrangler 上傳時和版控裡的那些檔一起讀到（[從 GitHub Actions 部署](deploy-test.md#從-github-actions-部署)）。
- 帶著這份建置的第一次部署是 2026-11-21（`main` 的 `1400e11`，GitHub Actions）。線上看到的在下面「Cloudflare 上看過的」。

設定的每一項：

- **`run_worker_first` 是 `["/*", "!/copy.js", "!/count.js", "!/deck.js", "!/demo.js", "!/favicon.ico", "!/feedback.js", "!/fonts/*", "!/more.js", "!/og-image.png", "!/pages.css", "!/proof", "!/proof/*"]`**：這幾個路徑以外的請求先跑 Worker。`!` 開頭的是排除，排除優先；排除的路徑先找檔案，檔案在就直接送。本機的 workerd 上，排除的路徑不論檔案在不在都不跑 Worker：不在就由 Static Assets 自己回 `404`（空的內容）。Cloudflare 上檔案不在時也是這樣；檔案在的時候還沒看過（線上還沒有 `/proof` 的檔）。測試專用的建置記下每一個跑到 Worker 的請求（`GET /__test/seen`），`test/proof-files.test.ts` 用它確認 `/proof` 的檔案、轉址、`404`、`405` 沒有一個跑到 Worker；`test/pages.test.ts`、`test/site-pages.test.ts` 對樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/more.js` 和字型也確認一次，`test/pages.test.ts` 對連結預覽圖也是。
- **沒有 `binding`**：Worker 沒有 `ASSETS`，讀不到這些檔，也就沒辦法自己送。部署前的檢查核對 wrangler 列出的 binding 裡沒有它。
- **`html_handling` 和 `not_found_handling` 都是 `none`**：一個路徑要嘛就是那個檔案，要嘛 `404`；不替目錄找 `index.html`、不把 `.html` 拿掉、沒有替代的頁面。
- **`_redirects`**：`/proof` 送 `proof/index.html` 的內容（`200`，網址不變）；`/proof/` 和 `/proof/index.html` 轉（`301`）到 `/proof`，和舊後端相同。過卡的說明頁拿掉了（#292），它的網址 `/proof/help.html` 轉（`301`）到 `/prepare`：Android、iOS 的 app 改版之前還連到那裡（「了解更多」「怎麼驗證島民證明」）。查詢字串照樣帶過去（`/proof/help.html?topic=more` 到 `/prepare?topic=more`），`/prepare` 不看它。
- **`_headers`**：`/proof`、`/proof/*`、`/pages.css`、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/favicon.ico`、`/feedback.js`、`/fonts/*`、`/more.js`、`/og-image.png` 十二條規則，另有管理後台網域的一條。本機的 workerd 上規則照路徑套用，不看檔案在不在，所以 `/proof` 底下的 `301`、`404`、`405` 也帶同一組標頭；Cloudflare 的文件只說規則套在靜態檔的回應上；線上 `301` 和 `404` 都帶；`405` 線上有了（`POST /copy.js`），它帶不帶這一組標頭還沒看。樣式表、程式、圖示、字型和連結預覽圖的規則先拿掉 Static Assets 預設的 `Cache-Control` 再設 `no-cache`（同一個標頭設兩次會被接成一個值）：每次用都憑 ETag 再問一次，字表加了字、重新產生切片之後，頁面不會拿到舊的字型。

沒有用 `html_handling: "drop-trailing-slash"`（它也能讓 `/proof` 送 `index.html`）：它會把每個 `.html` 的網址轉走（例如當時的說明頁 `/proof/help.html` 變成 `307` 到 `/proof/help`），連到它們的每個連結都多轉一次。

和 Worker 自己送的時候不同的地方（本機的 workerd 上量的，[`test/proof-files.test.ts`](../test/proof-files.test.ts)）：

| 請求 | 現在 | 之前 |
|---|---|---|
| `/proof/index.html` | `301` 到 `/proof` | `200`，同一個檔兩個網址 |
| `/proof//index.html`、`/proof/%69ndex.html`、`/proof/assets%2findex.js` | `307` 到那個檔自己的路徑 | `200` |
| `/proof` 底下不存在的檔 | `404`，內容是空的 | `404`，`not found` |
| `/proof` 和它的檔用 `POST` 等其他方法 | `405`，沒有 `Allow` | `405`，`Allow: GET, HEAD` |
| `/proof/` 用 `POST` 等其他方法 | `301` 到 `/proof`（轉址不分方法） | `405` |
| 設定讀不出來時（`PROOF_LOG_KIND` 不對等） | 檔案照常送 | `500` |
| `/proof/` 的 `301` | 沒有 `Cache-Control` | 沒有 `Cache-Control` |

`/proof/../pages.css` 這種路徑在送到 Static Assets 之前就被正規化成 `/pages.css`，拿到的是樣式表和樣式表的標頭；`/proof/..%2fpages.css` 是 `404`。兩種寫法都拿不到 `site/` 以外的檔。

檔案預設帶 `Cache-Control: public, max-age=0, must-revalidate` 和 `ETag`：瀏覽器每次用之前重新確認，沒變就回 `304`。`/proof` 的檔案用這個預設值，通用參數那個 8 MB 的檔也是。

**這個做法依據的 Cloudflare 文件**（2026-11-20 讀的）：

- [Headers](https://developers.cloudflare.com/workers/static-assets/headers/)：`_headers` 的格式；不套用在 Worker 產生的回應上；最多 100 條規則、每行 2,000 個字元；`! 名稱` 拿掉先前的標頭；同一個標頭設兩次會用逗號接起來；預設的 `Cache-Control` 和 `ETag`。文件的例子裡有 `Content-Security-Policy` 和 `X-Robots-Tag`，沒有提到 `Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy`。
- [Redirects](https://developers.cloudflare.com/workers/static-assets/redirects/)：`_redirects` 的格式；`200` 是送另一個路徑的內容而網址不變（文件叫 proxying），只能指到自己網站的路徑；轉址在標頭之前處理。
- [Configuration and Bindings](https://developers.cloudflare.com/workers/static-assets/binding/)：`run_worker_first` 可以是路徑樣式的清單，`!` 開頭的是排除、排除優先，最多 100 條；`binding` 可以不設。
- [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)：`none` 時只有檔案自己的路徑送得出檔案；其他三種會用 `307` 轉走 `.html` 和 `index.html`。
- [Billing and Limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)：對靜態檔的請求免費、不限次數；排除的樣式把請求導向檔案，不執行 Worker。

**Cloudflare 上看過的**（2026-11-20，[#142](https://github.com/iamreal-tw/iamreal/pull/142) 合併後的第一次部署，`test.iamreal.tw`；線上的檔案只有 `pages.css`，`site/proof/` 是空的）：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| 部署 | 成功：只能部署 `iamreal-test` 的那把權杖可以上傳 Static Assets 的檔案 | |
| `GET /pages.css` | `200`；`Content-Security-Policy`、`Cross-Origin-Opener-Policy: same-origin`、`Referrer-Policy`、`X-Content-Type-Options`、`X-Robots-Tag: noindex` 都有；`Cache-Control` 只有 `no-cache` | 標頭相同。`Content-Type` 線上是 `text/css`，本機是 `text/css; charset=utf-8` |
| `GET /proof`、`GET /proof/nothing.js` | 空的 `404`，帶 `/proof` 的那一組標頭（`Document-Isolation-Policy` 在裡面）。是 Static Assets 回的：Worker 的「找不到這一頁」有內容、帶訪客頁面的標頭和 `Cache-Control` | 相同 |
| `GET /proof/`、`GET /proof/index.html`（不跟著轉） | `301` 到 `/proof`，帶 `/proof` 的那一組標頭 | 相同 |
| `POST /proof`、`POST /proof/nothing.js` | 空的 `404`，帶 `/proof` 的那一組標頭 | 相同（檔案不在時，其他方法也是 `404`） |
| `POST /proof/`（不跟著轉） | `301` 到 `/proof` | 相同 |

2026-11-21，[#231](https://github.com/iamreal-tw/iamreal/pull/231) 合併（`f0ca916`）部署之後，用 `curl` 看的（線上的檔案是 `pages.css`、`copy.js`，`site/proof/` 還是空的）：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| `GET /copy.js` | `200`；`Cache-Control: no-cache`，有 `ETag`，帶 `X-Robots-Tag: noindex` 和 `_headers` 那一組 CSP；內容的 SHA-256 和 `site/copy.js` 相同 | 標頭相同。`Content-Type` 線上是 `text/javascript`，本機是 `text/javascript; charset=utf-8` |
| `POST /copy.js` | `405` | 相同：檔案存在時，其他方法是 `405` |
| `GET /pages.css` | `Content-Type` 是 `text/css`，沒有 `charset` | 和 2026-11-20 看到的相同 |
| `GET /proof-log`、`/faq`、`/verify`、`/hang`、`/threads/@alice` | `200`，`Cache-Control: public, max-age=60` | 相同 |
| `GET /hang/7K2Q9FM4XD`（證明紀錄裡沒有這個短編號） | `302` | 相同 |
| `GET /privacy` | `404`（這一頁還沒有） | 相同 |

所以：

- **檔案存在時，其他方法是 `405`**，線上和本機相同（之前線上沒有存在的檔可以試）。`/proof` 底下的檔要等帶著頁面的部署才看得到。
- **Static Assets 在線上送的 `Content-Type` 不帶 `charset`**，樣式表和程式都是；本機的 workerd 會帶。`copy.js` 的程式全是 ASCII，不受影響（[頁面和檔案](#頁面和檔案)講 `copy.js` 的那一段）。`pages.css` 有一個 ASCII 以外的字在值裡（清單記號的 `·`，`list-style-type` 那一行）：沒有 `charset`、檔裡也沒有 `@charset` 時，樣式表照引用它的頁面的編碼讀（CSS Syntax 的 [input byte stream](https://www.w3.org/TR/css-syntax-3/#input-byte-stream) 的後備順序），這裡的頁面都是 UTF-8，所以讀得對；這一點是照規格推的，線上那個記號畫出來的樣子沒有另外看。
- `Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy` 寫在 `_headers` 裡，線上照樣送出。
- **排除的路徑上檔案不存在時，線上是 Static Assets 回 `404`，不轉給 Worker。** Cloudflare 的文件有三句，讀起來不完全一致；線上的行為是第一句和第三句照字面、而「asset-first」裡沒有第二句說的那一步：
  - 排除的路徑「will follow the default asset-first routing behavior」（[Configuration and Bindings](https://developers.cloudflare.com/workers/static-assets/binding/)）。
  - 預設的行為是「If no asset matches, Cloudflare invokes that version's `fetch()` handler. … A missing asset does not automatically produce a `404` response.」（[Worker script](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)）。
  - 排除的樣式「will continue to serve assets correctly, as requests are directed to assets, without invoking your Worker script」（[Billing and Limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)，講的是超過免費額度時）。

  這是看到的行為，文件沒有保證；部署前後的檢查沒有一項會發現它變了。它變了的話，檔案不存在的 `/proof` 網址會由 Worker 回「找不到這一頁」；Worker 仍然送不出檔案（沒有 binding），也改不了一個存在的檔。
- `_headers` 的規則套在不是檔案的回應上：`301` 和不存在的檔的 `404` 都帶。

2026-11-21，[#235](https://github.com/iamreal-tw/iamreal/pull/235) 合併（`1400e11`）由 GitHub Actions 部署之後，用 `curl` 看的。這是第一次帶著 `web/` 的建置（`site/proof/` 有檔）。只送了 `GET`、`HEAD`，和為了看 `405` 對 `/proof` 底下的檔送的 `POST`、`DELETE`：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| 部署 | 成功：只能部署 `iamreal-test` 的那把權杖（GitHub Actions 用的那一把）上傳得了整份建置。最大的檔 `crs/bn254_g1_compressed_2p18.dat` 下載回來是 8,388,608 位元組，`bb/barretenberg-threads.wasm.gz` 是 4,071,596 位元組 | |
| `GET /proof` | `200`，`text/html`，495 位元組，內容是 `web/` 建置的那種 `index.html`（引用 `/proof/assets/` 底下的一支程式和標示的樣式表）；帶 `/proof` 的那一組標頭：`Content-Security-Policy`（`connect-src 'self' https://test-data.iamreal.tw`）、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Opener-Policy: same-origin-allow-popups`、`X-Content-Type-Options`、`X-Robots-Tag: noindex`。所以 `_redirects` 的 `200` 送 `index.html` 時，`_headers` 的 `/proof` 那一條有套上 | 標頭相同 |
| `GET /proof/help.html`、`GET /proof/assets/<程式>.js` | `200`，同一組標頭；`Content-Type` 是 `text/html`、`text/javascript`，不帶 `charset` | 標頭相同 |
| `/proof` 和它的檔的 `Cache-Control`、`ETag` | `Cache-Control: public, max-age=0, must-revalidate`，有 `ETag`；帶 `If-None-Match` 再要一次是 `304`，標頭照樣帶 | |
| `GET /proof/`、`GET /proof/index.html`（不跟著轉） | `301` 到 `/proof`，帶同一組標頭，沒有 `Cache-Control` | 相同 |
| `GET /proof//index.html`、`/proof/%69ndex.html`、`/proof/assets%2f<程式>.js` | `307` 到那個檔自己的路徑，帶同一組標頭 | 相同 |
| `GET /proof/nothing.js`、`GET /proof/crs/` | 空的 `404`，帶同一組標頭 | 相同 |
| `GET /proof/..%2fpages.css` | 空的 `404` | 相同 |
| `GET /proof/../pages.css`（`curl --path-as-is`，路徑原樣送出） | `200`，是樣式表和樣式表的標頭 | 相同 |
| `POST /proof`、`POST` 和 `DELETE /proof/assets/<程式>.js` | `405`，內容是空的，沒有 `Allow`，帶 `/proof` 的那一組標頭 | 相同 |
| `POST /proof/`（不跟著轉） | `301` 到 `/proof` | 相同 |
| `POST /proof/nothing.js` | 空的 `404` | 相同 |
| `POST /api/v1/challenges` | `200`（經維護者同意送的一次）：證明紀錄不是 `paused` | |

所以上面那張「和 Worker 自己送的時候不同的地方」的表，除了「設定讀不出來時」那一列（線上的設定是對的，看不到），每一列線上都和本機相同；`_headers` 的規則在 `200`、`301`、`304`、`307`、`404`、`405` 上都有套。

**線上的頁面被 Cloudflare 加了一個別的網域的 `<script>`**（2026-11-21 看到的，當天維護者關掉了：[#240](https://github.com/iamreal-tw/iamreal/issues/240)）。

- **看到什麼**：請求帶 `Accept: text/html` 時（瀏覽器都帶），Worker 產生的每一種頁面和 `/proof`、`/proof/help.html` 回來的 HTML 都多一個 `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/…" integrity="…" data-cf-beacon="…">`。不帶這個標頭（`curl` 和 Node 的 `fetch` 的預設）就沒有，所以上面用 `curl` 看到的 `/proof` 還是 495 位元組。
- **怎麼重現**：`curl -s --compressed -H 'Accept: text/html' https://test.iamreal.tw/faq | grep -c cloudflareinsights` 印 1，拿掉 `-H` 印 0；或跑 `test/site-check.ts`（[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)），「沒有一頁有不是自己網站的 script」那一項不過。
- **不是這個程式庫加的**：Worker 的頁面沒有這一段，`web/` 的建置也沒有；是 Cloudflare 在回應送出去的路上加的。
- **瀏覽器沒有執行它**：兩種頁面的 CSP 都不准它載入（訪客的頁面是 `default-src 'none'`，過卡的頁面是 `script-src 'self' 'wasm-unsafe-eval'`）。過卡的頁面上，無頭的 Chrome 記了一筆 CSP 違規、沒有載入它；訪客的頁面沒有另外用瀏覽器看。但送到瀏覽器的頁面因此不是建置出來的那一份，訪客的頁面也不再是沒有 `<script>`。
- **是什麼**：Cloudflare 的 Real User Measurements（RUM，儀表板上的標題是 Web Analytics）。這個 zone 的 RUM 從來沒有設定過，頁面裡就已經被加了它。Cloudflare 的文件寫，經過 Cloudflare 的網站加進 Web Analytics 之後「is now using Web Analytics through the automatic setup, which is enabled by default」（[Get started](https://developers.cloudflare.com/web-analytics/get-started/)「Sites proxied through Cloudflare」）；自動安裝「will inject the JS snippet on all pages (sub-domains) under the zone」、加的 `<script>` 帶 `type="module"` 和 `integrity`（[FAQ](https://developers.cloudflare.com/web-analytics/faq/)）。都是 2026-11-21 讀的。
- **怎麼關的**：文件寫的是在 Web Analytics 那個網站的 **Manage site** 把自動安裝改成 **Disable**，但帳號層的 Web Analytics 清單裡沒有 `iamreal.tw`，沒有那個 Manage site。實際關的地方在 zone：`iamreal.tw` → Speed → Real user monitoring（網址結尾 `/iamreal.tw/speed/rum`）。畫面有 Enable Globally、Exclude EU 兩個按鈕和一行 Disable completely；按 Disable completely，確認視窗按 Disable RUM，之後畫面寫「RUM is currently disabled for this zone.」。只有維護者能做（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）。這和 ADR-0032「沒有第三方的程式」有關：不關的話，要靠每一頁的 CSP 一直擋著它。
- **關掉之後**（等過訪客頁面 60 秒的快取）：上面的 `curl` 帶 `-H` 也印 0，`test/site-check.ts` 21 項全過。

**Cloudflare 上還沒確認的**：

- 檔案存在時直接送、不跑 Worker。線上沒有 `GET /__test/seen` 這種入口，從外面分不出一個回應有沒有經過 Worker；本機的 workerd 上是不跑。
- 真的瀏覽器打開 `https://test.iamreal.tw/proof`、從 `https` 的網域開內政部元件的視窗、用真卡片走完整個流程：等 [#71](https://github.com/iamreal-tw/iamreal/issues/71)。無頭的 Chrome 開到第一個畫面為止（不按「讀取卡片」，元件沒有收到請求）看過一次，2026-11-21，`web/test/e2e/smoke.ts`：頁面是跨來源隔離的、證明引擎啟動（3.5 秒）、畫面是第 1 步、`Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy` 對。那時有三項不過：連到別的網域和 CSP 違規，都是上面那個被加進來的 script；`Content-Security-Policy` 那一項是 `smoke.ts` 比的是正式的證明紀錄的那一份。`smoke.ts` 改成照網址比該有的那一份之後（[#241](https://github.com/iamreal-tw/iamreal/issues/241)），2026-11-26 再跑一次，八項都過：`Content-Security-Policy` 是測試網站的（`connect-src` 是 `test-data.iamreal.tw`），沒有連到別的網域，沒有 CSP 違規。

**加正式環境時**：`assets` 在最上層，每個環境共用同一個 `site/`，而 `_headers` 只有一份。正式的證明紀錄的 `_headers` 沒有 `X-Robots-Tag`，所以兩個環境不能用同一個目錄；部署前的檢查（`checkSiteFiles`）會擋下來。到時候給正式環境自己的目錄，或在上傳之前照環境寫出 `_headers`。

測試的工具把 `wrangler.jsonc` 原樣複製到每個測試自己的目錄再啟動 Worker，`./site` 就是那個測試自己的：設定和部署的是同一份，同時跑的測試不共用過卡頁面的檔案。`startWorker({ proofFiles })` 給一個目錄當 `site/proof/`；用正式的證明紀錄啟動時，工具把 `_headers` 換成正式的證明紀錄的那一份。

### 用假卡片走完一次

`web/` 的三套無頭瀏覽器的測試都對本機 workerd 裡的 Worker 跑（[#69](https://github.com/iamreal-tw/iamreal/issues/69)；`web/README.md`「怎麼單獨執行和測試」），用的是這裡的測試工具 `startWorker({ proofFiles, issuers })`：`web/` 測試的建置放進 Static Assets，Worker 用部署的那一個驗證器驗假卡片的證明、寫入。

| 在 `web/` 跑 | 做什麼 |
|---|---|
| `pnpm test:e2e` | 引擎：三種設定各過卡兩次，Worker 驗證、寫入，再用原生的 `bb` 驗一次 |
| `pnpm test:ui` | 畫面：`design/copy/card-proof.md` 的每一步、每一種停止原因、跨午夜、同一天第 4 筆、更換的上限、Worker 重啟；最後 Worker 公布證明紀錄，Go 的 `iamreal-verify` 照預設的讀法獨立驗證寫出來的每個檔（證明是真的） |
| `pnpm test:worker` | [`web/test/worker-card-proof.ts`](../../web/test/worker-card-proof.ts)：過卡之後打開 `/p/<短編號>` 和首頁，比對 `design/copy/` 的句子，各拍桌機和手機寬度的截圖（`web/test-output/worker/screens/`）。接著 [`web/test/worker-admin.ts`](../../web/test/worker-admin.ts)：管理後台的每一頁各拍桌機和手機寬度的截圖（`web/test-output/worker-admin/screens/`），確認沒有左右捲動、側欄標對了項目；在手機寬度改處理狀態後按「存下」，再按「刪除」，兩個按鈕都在手機寬度按（[管理後台](admin.md#每個請求怎麼檢查)）。最後 [`web/test/worker-proof-log.ts`](../../web/test/worker-proof-log.ts)：在「所有島民證明」頁按「更多」 |

- 清冊由 Worker 的排程從假的內政部鏡像進 R2 的模擬。測試的建置從自己的網域拿清冊，而 Worker 沒有把清冊送給人的路由，所以測試在 Worker 前面起一個小的服務扮演資料網域（[`web/test/e2e/worker-site.ts`](../../web/test/e2e/worker-site.ts)）：`/crl/…`、`/proof-log/…` 從 R2 的模擬讀（只讀），其他請求原樣交給 Worker。
- Worker 測試專用建置的時鐘設了就不走。要讓後端的時鐘和頁面的一起走時，那個小服務在每個交給 Worker 的請求之前把它設成這台電腦的時間加上一段固定的時間（`setClockAhead`）。
- 三套測試用到的埠都由系統分配：Worker、它前面的小服務、假的內政部和假的元件各自的埠，以及 Chrome 的除錯埠。所以不同工作樹裡的測試可以同時跑。同一個工作樹裡，同一套一次只跑一份：每一套的建置和輸出寫在 `web/test-output/` 裡各自固定的位置，開始時會清空或覆寫。
- 三套都在 CI 的 `browser-tests` 工作裡，分三份同時跑，`browser` 等三份都過才過（`.github/workflows/checks-browser.yml`），`worker/` 有改的 PR 會跑。
