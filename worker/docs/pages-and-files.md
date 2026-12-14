## 頁面和檔案

`/api/` 以外的網址分兩種：頁面由 Worker 產生（[`src/visitor.ts`](../src/visitor.ts)），檔案由 Cloudflare 的 Static Assets 直接送，不跑 Worker（[Static Assets](#static-assets)）。

每一個網址由誰回答寫在 [`src/visitor.ts`](../src/visitor.ts) 開頭的註解，檔案在 [`site/`](../site)；測試在 [`test/pages.test.ts`](../test/pages.test.ts)。

**`/llms.txt` 由 Worker 送、不放 Static Assets**，所以 WAF 的限流規則照樣算它，不用加排除。

**訪客頁面的使用統計**（ADR-0032、ADR-0039，`spec/counts.md`，[#275](https://github.com/iamreal-tw/iamreal/issues/275)）：在島民證明那一頁按的，使用統計也帶短編號，維護者才數得出每張證明帶來幾次開始過卡（#275 2026-11-27 的留言）。單張卡面頁共用 `face` 代碼，使用統計不帶卡面代號。「下載 app」的連結還沒有，見[使用統計規格的商店連結](../../spec/counts.md#store-campaign-links)（[#457](https://github.com/iamreal-tw/iamreal/issues/457)）。

**圖的網址帶圖的雜湊**（[#631](https://github.com/iamreal-tw/iamreal/issues/631)）。Threads 這類平台照圖的網址快取預覽圖，網址沒變就不重抓；換了圖，網址跟著變，平台就會去抓新的。雜湊不是每次請求時算的：`scripts/site-files.ts` 拷貝圖的時候一起寫出 `src/pages/og-image-path.ts`（`OG_IMAGE_PATH`），頁面照它寫。查詢字串不影響 Static Assets：`/og-image.png?v=…` 送的是同一個檔，也不跑 Worker（`run_worker_first` 的 `!/og-image.png` 只比路徑）。換了 `design/screens/og-image.png` 卻沒重跑那支腳本的話，`test/pages.test.ts` 不過（它自己從圖算雜湊，不讀 Worker 的程式），部署前的檢查也不過（`checkOgImagePath`）。

**單張卡面頁的快取**：上架中的頁面會依 User-Agent 送出使用入口，帶 `Vary: User-Agent` 和 `Cache-Control: no-store`。連結預覽沿用帶圖片雜湊的卡面網址，分享服務可以直接使用快取裡的圖。

**圖示**（`/favicon.ico`，[#356](https://github.com/iamreal-tw/iamreal/issues/356)）：每一頁的 `<head>` 都有 `<link rel="icon" href="/favicon.ico">`，瀏覽器和 Threads 這類連結預覽不看那一行、直接要 `/favicon.ico` 的，拿到的也是同一個檔（Threads 怎麼取圖示還不知道，兩種都放）。圖案由 `scripts/favicon.ts` 用這台電腦的 Chrome 畫（改了記號時手動跑；部署和建置都不跑）。

**`/copy.js` 的 `Content-Type`** 本機是 `text/javascript; charset=utf-8`；Cloudflare 上是 `text/javascript`，不帶 `charset`（樣式表線上也是 `text/css`，不帶；見 [Static Assets](#static-assets)「Cloudflare 上看過的」）。這對 `copy.js` 沒有影響：檔裡 ASCII 以外的字只在開頭的註解（兩行，`LC_ALL=C grep -n '[^ -~]' site/copy.js`），程式本身全是 ASCII，照哪一種編碼讀都一樣。之後要在這個檔的程式裡寫 ASCII 以外的字時再看：沒有 `charset` 時瀏覽器用載入它的頁面的編碼來讀（HTML 標準的 [fetch a classic script](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-classic-script) 把頁面的編碼當成後備），而這裡的頁面都是 `text/html; charset=utf-8`。

### 每一張島民證明的預覽圖

現在做的事在 [`src/pages/card-image.ts`](../src/pages/card-image.ts) 和 [`src/raster.ts`](../src/raster.ts)，測試在 [`test/card-image.test.ts`](../test/card-image.test.ts)。

- **網址帶版本號**（`cardImageVersion`）：圖上畫的每一樣東西都算進版本號，所以任何一樣變了網址就變，平台下次讀這一頁時就會去抓新的圖；沒變的時候網址不變。改了畫法、會動到任何一個像素的，`DRAWING` 加一：`test/card-image.test.ts` 釘著三張卡的像素的 SHA-256，畫法變了它不過，訊息會提醒。
- **這個資料中心的快取**（Cache API，`caches.default`）：快取省的是畫圖，不省問證明紀錄。瀏覽器可以保留預覽圖 60 秒。換用有顯示判斷的版本以前，送出的舊網址已設定一年快取，部署無法收回外部已保存的圖。Cloudflare 上 Worker 前面沒有快取（[維護者的說明](rate-limits.md#維護者的說明)「三」），這是 Worker 自己的快取，不是設定。
- 字的外框在 [`src/pages/card-glyphs.ts`](../src/pages/card-glyphs.ts)，由 [`scripts/card-glyphs.ts`](../scripts/card-glyphs.ts) 寫出（改了圖上的字時手動跑，部署和建置都不跑）。腳本從 Google Fonts 的程式庫釘 commit 下載 Noto Sans TC、先核對 SHA-256 才讀，用釘版本的 fonttools（`uv run --with`）讀出外框。授權是 SIL OFL 1.1，附在 [`scripts/card-glyphs-OFL.txt`](../scripts/card-glyphs-OFL.txt)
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

### 訪客頁面的快取

[#472](https://github.com/iamreal-tw/iamreal/issues/472) 用本機 workerd 開同一張島民證明，每批 12 個並行 GET。測試分別從 HTTP 入口和證明紀錄的 `pageCards` 數次數。

| 方案 | 第一批 Worker／證明紀錄 | 第二批 Worker／證明紀錄 |
|---|---:|---:|
| 修改前 | 12／12 | 12／12 |
| Cache API | 12／1 | 12／0 |

本機第一批的 1 次受請求排程影響。正式環境同時遇到冷快取時，可能每個請求都讀物件。各資料中心各有一份快取，也可能在期限前被清掉。用 `cd worker` 後的 `node --experimental-strip-types --test --test-concurrency=1 test/visitor-cache.test.ts` 可重做量測，以及檢查快取過期和限流。

- **維持現狀**：每個訪客都讀一次物件，照 IP 的限流擋不住從不同 IP 同時打開同一頁。保留現狀能維持原本的讀取時效，但沒有減少這批讀取。
- **Workers Cache**：命中時連 Worker 也省下，會略過 Worker 照 IP 的頁面限流。Cloudflare 的文件沒有寫清楚它和 WAF 誰先，快取命中仍算 Worker 請求。[Workers Cache](https://developers.cloudflare.com/workers/cache/) · [Workers 計價](https://developers.cloudflare.com/workers/platform/pricing/) · [WAF 的執行順序](https://developers.cloudflare.com/waf/feature-interoperability/)
- **採用 Cache API**：保留逐請求限流，命中時省下物件的讀取和 HTML 產生。快取出錯就讀來源，沒有替換來源資料或更改部署設定。[Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)

**看見更新的時間**：從開始讀資料算 60 秒。回應的 `Age` 把已用掉的秒數交給瀏覽器或代理，避免再加一個 60 秒。`must-revalidate` 要求過期後重新讀取。停用島民證明、改帳號、換卡面，正常讀取的頁面會在變更後最多 60 秒內反映。原本沒有的島民證明也可能在這段時間內仍回 `404`。預覽圖仍照版本號送，更新後的頁面會指向新版本，第三方仍照自己的時程重抓。

**命中時重設期限**：測試網站首次回 `max-age=60`，Cache API 命中時曾回 `max-age=14400`。這與 Cloudflare 的 Browser Cache TTL 可拉長瀏覽器快取期限、預設四小時的說明相符。回應期限由 [Worker](../src/visitor-cache.ts) 決定，避免沿用資料中心或下游代理的期限。[實測](https://github.com/iamreal-tw/iamreal/issues/472#issuecomment-7454613176)、[Browser Cache TTL](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/)、[CDN-Cache-Control](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/)

**網址和回應**：首頁、正規的島民證明、帳號查詢頁和該帳號的準備私訊頁、證明紀錄首屏和帶正規短編號的示範可以共用。除證明紀錄頁外，這些路徑的查詢字串不影響回應，快取的鍵也不收它。帶查詢字串的證明紀錄頁可能回顯搜尋文字或依參數分頁，回 `no-store`。照主機名稱和證明紀錄分開存。帶憑證、Cookie、Range、要求重新向來源讀取的請求及 HEAD 不用這份快取。格式錯誤直接回答，回顯訪客輸入的島民證明錯誤頁用 `no-store`。過卡的四個介面（題目、卡片現況、送出、設定）回 `no-store`。卡面清單 `GET /api/v1/faces` 依 API 規格帶 `Cache-Control: public, max-age=300`。

### 讀證明紀錄經過一個介面

頁面要的資料只從 [`src/page-data.ts`](../src/page-data.ts) 的 `PageData` 拿（ADR-0026）。之後讀取要搬出 Durable Object（ADR-0026 的 Consequences），換的是這一塊，頁面的程式不動。

- **掛上去的示範**（`/hang`、`/hang/<短編號>`，`design/copy/hang.md`「示範」，[#371](https://github.com/iamreal-tw/iamreal/issues/371)、[#372](https://github.com/iamreal-tw/iamreal/issues/372)）：`/hang/<短編號>` 原本就准本站的程式（`script-src 'self'`）；`/hang` 原本完全不准程式，為了示範改成相同（[#369](https://github.com/iamreal-tw/iamreal/issues/369)，維護者 2026-11-26 同意）。
  - **示範有兩個版本**（回到「連結」那一頁後，iPhone 按右上角的「完成」，Android 按左上角的 ✕）：頁面同時帶著兩個版本要按的那一顆，由播放程式在瀏覽器裡看 `navigator.userAgent` 選（有 `Android` 的是 Android 的版本，其餘是 iPhone 的）。後端送給每一種裝置的頁面相同，不讀 `User-Agent`，回應不帶 `Vary`，頁面的快取不受影響。規格（[#369](https://github.com/iamreal-tw/iamreal/issues/369)）原本寫伺服器選；改成瀏覽器選的理由在那張票 2026-11-26 的最後一則留言

### 頁面用的衍生表

現在做的事在 [`src/views.ts`](../src/views.ts) 和 [`src/proof-log.ts`](../src/proof-log.ts) 的 `#fillViews`，測試在 [`test/views.test.ts`](../test/views.test.ts)。

- **整份重建時有紀錄檔已經搬到 R2**：先清空，再一檔一檔從 R2 讀（每一檔核對 SHA-256 是 `full_files` 記的那一個、剛好 100 行），一檔一個交易寫進衍生表，最後寫物件裡還留著的紀錄。讀 R2 是非同步的，所以這一種不在啟動的當下做完：物件先啟動、照常回答，重建在背景進行，做完之前衍生表算沒跟上（見下面）。中途失敗時衍生表停在做到的那一檔（不是維持原樣：開頭就清空了），仍然算沒跟上，之後從頭再來。沒有用 `blockConcurrencyWhile` 把請求擋到重建做完：它有 30 秒的上限，超過物件會被重設（[Durable Object State](https://developers.cloudflare.com/durable-objects/api/state/)：「there is a 30 second timeout applied when executing the callback. If this timeout is exceeded, the Durable Object will be reset」，2026-11-20 讀的），而重建的時間隨證明紀錄的檔數變長。重建進行中不搬檔。
- **重建失敗會自己再試。** 失敗後一分鐘再做一次（`timedWork()` 的一件），連續失敗時等得更久，最長 5 分鐘。物件啟動時也做一次，但上一次失敗後等的時間還沒到時不做，等 alarm：Cloudflare 上物件沒事做幾秒就休眠、被叫醒時重新啟動，每次啟動都重建的話，等的時間就沒有意義。成功的那一刻頁面和送出就恢復，不必重啟物件。讀 R2 的失敗有會自己好的（逾時、暫時的錯誤），所以要再試。資料或程式造成的失敗（R2 裡的檔不見或被改過、這一版讀不懂的一行、規則不接受的一筆）再試也不會好：**每次嘗試寫一行 `views_not_filled`**，約十分鐘之後是每 5 分鐘一行，直到原因排除。
- **衍生表沒跟上時**（物件啟動時決定；重建做完的那一刻改成跟上）：衍生表反映到的筆數和證明紀錄的筆數不同，而且重建失敗、從 R2 的重建還沒做完，或正在 `paused` 不能重建。這時候物件照樣啟動，但不用衍生表：
  - 首頁和島民證明回 `500`（純文字，`no-store`）。不拿沒跟上的衍生表出頁面：那會是「現在有 0 張」，或把一張存在的島民證明說成找不到，還被快取 60 秒。
  - 重建失敗時寫一行 `{event: "views_not_filled", error}`。之後照上面再試，物件啟動時等的時間已經到了也試；原因排除後（例如把 R2 的那一檔放回去、部署了讀得懂那一筆的程式），下一次嘗試就補上。
  - **營運上的後果**：一筆這一版程式讀不懂、或規則不接受的紀錄，或 R2 裡少了一個紀錄檔、內容和寫入時不同，會讓頁面和送出都停在 `500`，直到換上處理得了它的程式、或把那一檔放回去（ADR-0033 的副本）；衍生表本來就跟上的物件不讀 R2 的紀錄檔，不受影響；但已經過卡的人查得到現況，證明紀錄本身（紀錄、卡片狀態、指紋）沒有被動到。後端自己不會寫出這樣的列；會碰到的情況是紀錄規則改了、舊的紀錄照新規則不接受，那照 ADR-0030、ADR-0031 本來就要先處理。
- **重建多久沒有量過。** 一個滿檔的 G3 紀錄約 15 MB、讀 100 行、套 100 次規則。證明紀錄長到幾十檔時，重建的那段時間頁面和送出都是 `500`。頁面的讀取之後要搬出 Durable Object（ADR-0026），到時候這個重建也要跟著重想。

### 測試的證明紀錄的標示

現在做的事在 [`src/pages/layout.ts`](../src/pages/layout.ts)（標示的句子）、[`src/pages/site-frame.tsx`](../src/pages/site-frame.tsx)（放進頁面、`noindex`）和 [`src/settings.ts`](../src/settings.ts)，測試在 [`test/pages.test.ts`](../test/pages.test.ts)（`design/copy/test-site.md`，ADR-0028）。

- **檔案的 `X-Robots-Tag` 不是 Worker 加的**，是 `site/_headers` 寫的，上傳時就定了，不跟著 `PROOF_LOG_KIND` 變。所以 `_headers` 照證明紀錄的種類各有一份（[`scripts/site-files.ts`](../scripts/site-files.ts) 的 `siteHeaders`），版控裡的是測試的證明紀錄的；部署前的檢查核對每個環境的 `_headers` 是它那一種證明紀錄的那一份（[Static Assets](#static-assets)）。
- **過卡的頁面上的這一行不是 Worker 加的。** `/proof` 是 `web/` 建置出來的檔案，原樣送出，只有標頭是另外加的；標示由 `web/` 測試網站的建置自己寫在頁面最上面（[三種用真元件的建置](../../web/docs/real-component-builds.md)），句子同樣來自 `design/copy/test-site.md`，日期是建置時從 `wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON` 帶進去的。所以改這個日期要重新部署才會兩邊一致；部署前的檢查核對頁面裡的日期就是設定裡的那一個（`scripts/proof-page.ts`）。
- **清空測試的證明紀錄時**一起改 `PROOF_LOG_OBJECT_NAME` 和 `TEST_PROOF_LOG_CLEARED_ON`，部署之後維護者刪掉測試的儲存桶裡的 `proof-log/`。順序和每一步之後怎麼確認在[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)。過卡的頁面上的日期是建置時從 `wrangler.jsonc` 讀的，所以同一次部署就跟著變。

### 頁面送的標頭

值和每一項的理由在 [`src/headers.ts`](../src/headers.ts) 一處，測試在 [`test/pages.ts`](../test/pages.ts) 和 [`test/proof-files.test.ts`](../test/proof-files.test.ts)。

- 不跑 Worker 的檔案，標頭寫在 [`site/_headers`](../site/_headers)，由 Static Assets 加上。這個檔是 [`scripts/site-files.ts`](../scripts/site-files.ts) 從 `src/headers.ts` 的值寫出來的，不手改；`src/headers.ts` 改了之後在這個目錄跑 `node --experimental-strip-types scripts/site-files.ts` 重寫。測試和部署前的檢查都核對版控裡的 `_headers` 和重寫出來的逐字相同。
- Worker 產生的頁面回 `200` 時，`Content-Security-Policy` 多 `script-src 'self'` 和 `connect-src 'self'`（2026-11-27 改，#275；之前只有載入 `/copy.js`、`/demo.js` 的四頁准程式，其他頁完全不准。這一項改了什麼、換到什麼寫在那張票的 PR 裡：換到的是每一頁有幾個人看、從哪個網域來、按了哪幾個按鈕；代價是每一頁都有一支程式在跑，擋掉它時頁面照常。）
- 過卡的頁面和它的每個檔案（`/proof`、`/proof/…`）的三個標頭，值和每一項的理由寫在 [頁面需要的標頭](../../web/docs/page-headers.md)。

### Static Assets

`wrangler.jsonc` 最上層的 `assets` 指到 [`site/`](../site)。這些檔案由 Cloudflare 直接送，**檔案的請求不跑 Worker**（ADR-0023「靜態檔」：這些下載不經過後端的程式）。要保住的是：持卡人拿到的過卡頁面就是建置出來的那些檔，後端沒有一段程式能對不同的人送不同的內容。這件事靠兩樣：這幾個路徑先找檔案、找到就直接送；Worker 沒有 binding，讀不到檔。下面寫的行為是在本機的 workerd 上看到的；其中沒有建置時的那些，Cloudflare 上也看過了，結果相同。看過的和還沒確認的列在這一節後面。

`site/` 裡每個檔從哪裡來在 [`scripts/site-files.ts`](../scripts/site-files.ts)，部署時 `site/proof/` 怎麼建置、檢查在 [`scripts/proof-page.ts`](../scripts/proof-page.ts)；測試在 [`test/proof-files.test.ts`](../test/proof-files.test.ts)。

**部署前對 `site/proof/` 的檢查**（`checkProofPage`，[#69](https://github.com/iamreal-tw/iamreal/issues/69)）其中一項是建置裡有測試的證明紀錄的標示。把 `target-test-site.ts` 的證明紀錄改成正式的再建置，建置就停；連建置的那一道也拿掉，這裡擋下（兩種都實際改過、跑過）。

這些檢查找的是「放錯了哪一種建置」的幾種已知情況，不是頁面的程式做了什麼；兩種證明紀錄的場合字串都在 `protocol/` 的表裡、每一種建置都有，光找字串分不出簽的是哪一個，所以看的是標示裡那段 JSON 寫的場合字串；它是建置時寫的，不是從打包好的過卡流程讀出來的（`web/test/e2e/ui.ts` 在瀏覽器裡另外看頁面自己說的場合字串）。檔案沒有逐檔的清單和雜湊：`assets/` 多一支或少一支程式、某一支被改過，這裡看不出來。兩個入口每次都清空重建，所以那要建置本身出錯才會發生，結果是測試網站壞掉。電路檔和通用參數的內容這裡不比：頁面自己在用之前核對它們的 SHA-256（[從伺服器拿到的值](../../web/docs/server-values.md)）。正式的證明紀錄的環境這裡一律不過：它要另一種建置和自己的檢查，等有正式環境時再加。

`site/` 裡 `proof/` 以外的檔案由 `checkSiteFiles` 核對：`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js` 和 `favicon.ico` 要和目前 checkout 的 commit（`HEAD`）裡的那一份逐位元組相同（`git show HEAD:./pages.css`，`deploy-build-checks.ts` 的 `sha256InHead`）。所以部署上傳的是提交過的那一份（GitHub Actions 上就是 `main` 審查過的那一份）：本機 `pnpm run deploy:test` 時這幾個檔有還沒提交的改動、或建置過程改到它們，都過不了；`HEAD` 裡讀不到那一份（不在 git 的 checkout 裡、檔案沒進版控）也不過，不會跳過。`test/environments.test.ts` 也拿真的設定跑這項檢查，所以改了之前先提交，再跑測試、再部署。

帶著 `web/` 的建置的第一次部署是 2026-11-21（`main` 的 `1400e11`，GitHub Actions）。線上看到的在下面「Cloudflare 上看過的」。

設定裡程式讀不出理由的兩項：

- **`_redirects`**：過卡的說明頁拿掉了（#292），它的網址 `/proof/help.html` 轉（`301`）到 `/prepare`：Android、iOS 的 app 改版之前還連到那裡（「了解更多」「怎麼驗證島民證明」）。查詢字串照樣帶過去（`/proof/help.html?topic=more` 到 `/prepare?topic=more`），`/prepare` 不看它。
- **`_headers`**：本機的 workerd 上規則照路徑套用，不看檔案在不在，所以 `/proof` 底下的 `301`、`404`、`405` 也帶同一組標頭；Cloudflare 的文件只說規則套在靜態檔的回應上；線上 `301` 和 `404` 都帶（下面「Cloudflare 上看過的」）。樣式表、程式、圖示、字型和連結預覽圖的規則先拿掉 Static Assets 預設的 `Cache-Control` 再設 `no-cache`（同一個標頭設兩次會被接成一個值）：每次用都憑 ETag 再問一次，字表加了字、重新產生切片之後，頁面不會拿到舊的字型。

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

### 用假卡片走完一次

`web/` 的三套無頭瀏覽器的測試都對本機 workerd 裡的 Worker 跑（[#69](https://github.com/iamreal-tw/iamreal/issues/69)；[怎麼單獨執行和測試](../../web/docs/run-and-test.md)），用的是這裡的測試工具 `startWorker({ proofFiles, issuers })`：`web/` 測試的建置放進 Static Assets，Worker 用部署的那一個驗證器驗假卡片的證明、寫入。

| 在 `web/` 跑 | 做什麼 |
|---|---|
| `pnpm test:e2e` | 引擎。用兩代假卡過卡，交給 `spartan-verify` 驗證證明及公開輸入。另用本機 Worker 驗證、寫入，並核對寫入的紀錄 |
| `pnpm test:ui` | 畫面：`design/copy/card-proof.md` 的每一步、每一種停止原因、跨午夜、同一天第 4 筆、更換的上限、Worker 重啟；最後 Worker 公布證明紀錄，Go 的 `iamreal-verify` 照預設的讀法獨立驗證寫出來的每個檔（證明是真的） |
| `pnpm test:worker` | [`web/test/worker-card-proof.ts`](../../web/test/worker-card-proof.ts)：過卡之後打開 `/p/<短編號>` 和首頁，比對 `design/copy/` 的句子，各拍桌機和手機寬度的截圖（`web/test-output/worker/screens/`）。接著 [`web/test/worker-admin.ts`](../../web/test/worker-admin.ts)：管理後台的每一頁各拍桌機和手機寬度的截圖（`web/test-output/worker-admin/screens/`），確認沒有左右捲動、側欄標對了項目；在手機寬度改處理狀態後按「存下」，再按「刪除」，兩個按鈕都在手機寬度按（[管理後台](admin.md#每個請求怎麼檢查)）。最後 [`web/test/worker-proof-log.ts`](../../web/test/worker-proof-log.ts)：在「所有島民證明」頁按「更多」 |

- 三套測試用到的埠都由系統分配：Worker、它前面的小服務、假的內政部和假的元件各自的埠，以及 Chrome 的除錯埠。所以不同工作樹裡的測試可以同時跑。同一個工作樹裡，同一套一次只跑一份：每一套的建置和輸出寫在 `web/test-output/` 裡各自固定的位置，開始時會清空或覆寫。

### 保存期限與還原

核對公開檔案的期限時，依 [ADR-0027](../../docs/adr/0027-public-files-on-data-subdomain.md) 與 [ADR-0025](../../docs/adr/0025-each-proof-reverified-once-by-a-second-implementation.md)：紀錄目錄、雜湊清單、指紋檔及廢止清冊存檔永久保存，卡片狀態檔留 7 天；有日期的宣告總覽只保留最新一份往前 7 天內的日期，`summary/latest.jsonl` 持續更新。連線紀錄、使用統計明細及加總的公開期限檢查檔各只留最新版。

SQLite Durable Object 的 [Cloudflare 還原點](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)涵蓋過去 30 天，例如已過期的題目、換卡面時被取代的資料和設計師後台資料。R2 存放的連線紀錄、回饋、使用統計和公開檔案不適用這個還原機制。測試環境清空時留下的舊物件，見[清空測試的證明紀錄](clear-test-proof-log.md)。
