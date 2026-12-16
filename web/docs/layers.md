## 畫面和引擎怎麼分層

| 層 | 檔案 | 做什麼 | 不做什麼 |
|---|---|---|---|
| 畫面 | `src/ui/` | `design/copy/card-proof.md` 的七步、三次點擊；兩張清單每一項的狀態、停住時的原因寫在哪一項下面；把停止原因、這張卡片的帳號清單和每一列下面的那一行、要簽的整份清單和每一列會發生什麼、完成時證明紀錄記下的對到 `design/copy/card-proof.json` 的句子（`messages.ts`）；在點擊裡開元件的視窗，被擋時不往下做 | 不檢查任何東西、不碰憑證和簽章的位元組；沒有自己的句子（`test/copy.test.ts` 檢查 `src/ui/` 和 HTML 裡沒有中日韓文字） |
| 每個平台的寫法 | `src/platforms.ts` | 後端不給、每個平台不同的寫法（見[每個平台不同的東西](per-platform.md)） | 沒有句子；格式的提示是 `card-proof.json` 的鍵；不決定有哪些平台，也不決定場合字串 |
| 引擎 | `src/flow.ts`、`src/index.ts` 和其他 | 全部的檢查、何時讓卡片簽、何時查現況、讀後端的平台表、建清單、每個平台會是哪一種、拒絕不能做的清單、PIN 留多久、算證明、送出、比對後端記下的和畫面說的；做完一件事就告訴畫面（`onProgress`） | 不知道有畫面 |
| 卡片 | `src/card/card.ts` 的介面；`hipki.ts`（元件）、`fake.ts`（測試金鑰） | 讀憑證（不用 PIN，元件有回應時先說一聲）、簽 31 個位元組（要 PIN），簽章附上實際簽章的憑證 | 不判斷憑證能不能用 |

畫面的文字在 `design/copy/card-proof.json`，是 `design/copy/card-proof.md` 的句子照畫面分組、例子換成 `{名稱}`（`{account}` 是帶前綴的帳號，例如 `@alice`）。`test/copy.test.ts` 兩個方向都比：JSON 的每一句代入 Markdown 的例子後，在 Markdown 裡一字不差；Markdown 的每個畫面（程式碼區塊）和表格裡「畫面寫」「標題」「證明紀錄會公開記下」「按鈕」那幾欄的每一格，都由 JSON 的句子組成，剩下的只能是照原樣顯示的值（例子的帳號、日期、姓名、第 7 步的連結、平台的顯示名稱和代號，`src/platforms.ts` 的前綴）和 Markdown 畫按鈕、清單、可展開問題的符號（`[ ]`、`›`、`▸`、`○`、`·`）。「（QR code）」「（卡）」「（一排卡面）」「（格狀的清單）」和「第 2 步那張表裡同一種情況的句子」是文件的註，不比；卡面的名稱、署名、分類的名稱是後端給的值，照原樣顯示（`test/copy.test.ts` 的 `FACE_VALUES`）。文件裡沒有的句子，畫面只顯示代碼（見[停止的原因](stops.md)和[文件沒有句子、或句子不完整的地方](stops.md#文件沒有句子或句子不完整的地方)）。JSON 的每一句都在那份 Markdown 裡。

`card-proof.json` 的 `choose` 那一組是第 1 步之前的分路頁（`card-proof.md`「分路頁」），只有 target 有 app 網域的連結（`APP_LINK`）的建置顯示：正式網站和測試網站的。`app_` 開頭的那幾組是 Android、iOS 的 app 自己的句子（`card-proof.md` 標「app」的段落），網頁不顯示；文字測試照樣兩個方向比對，並檢查它們沒有「這台裝置」「這台電腦」。

第 1 到 5 步的頁首以下預設不連到別的頁面（`docs/design/principles.md` 原則 1：點出去會打斷過卡），也沒有「了解更多」。例外在新分頁開：第 1 步「還沒有自然人憑證，怎麼申辦？」裡的兩個連結；第 4 步的「預覽個人檔案」，和今天已經到了一天的上限時的「打開你的島民證明」（同一個畫面的「重新放上連結」在同一個分頁，見本段後半）；停在「連不上內政部的元件」時，那一句後面的「用電腦和讀卡機要準備什麼」（在這一頁排除不了），連到網站的 `/prepare`（後端產生的頁面，`design/copy/prepare.md`）；第 5 步按鈕上方的「隱私權說明」，連到網站的 `/privacy`（理由在 `design/copy/card-proof.md` 第 5 步）；停在錯誤時的「回報問題」，連到網站的 `/feedback`。送出之後（第 6、7 步，過卡已經結束）的連結：第 7 步的帳號的個人檔案、第 6 步的「分享到 Threads」（Threads 的發文畫面，帶入一句話和這張島民證明的網址）、第 6 步卡下面的署名（卡面的清單給了 https 網址的，連到那裡）。頁首以外的連結在新分頁開：送出之前離開這一頁，過卡就中斷了；送出之後離開，就看不到還沒做的事。在同一個分頁打開的有三個：分路頁在手機上的 app 按鈕、第 4 步「今天已經到了一天的上限」時的「重新放上連結」，和做完之後最後的按鈕打開的這張島民證明的頁面（`src/ui/app.tsx` 的 `toCardPage`；不送 `Referer`，那一頁的使用統計才不會記下是從過卡的頁面打開的，ADR-0039；打開之前先向伺服器重新拿一次，最多等 3 秒：瀏覽器會把那一頁留 60 秒，剛看過的人才不會看到這次過卡之前的樣子，`src/api.ts` 的 `renewPage`）。

過卡的說明頁 `/proof/help.html` 拿掉了（#292）：建置裡沒有它，舊網址轉（`301`）到 `/prepare`（`worker/site/_redirects`）。Android、iOS 的 app 改版之前還連到那個網址。

**第 7 步和分路頁的 QR code**（`src/ui/qr.ts`）：第 7 步的內容是這張島民證明掛上去的那一頁 `https://<SITE_DOMAIN>/hang/<島民編號>`（`design/copy/hang.md` 第 2 部分），分路頁的是 app 網域的固定連結 `APP_LINK`，不帶路徑、不帶過卡的資料；都在頁面上畫成 SVG（`qrPath` 算出路徑，`src/ui/react.tsx` 的 `Qr` 畫），不向任何地方發請求。編碼器不是套件：照 Project Nayuki 的 QR Code generator library（MIT 授權，`NOTICE`）的做法，只留這一頁要的（位元組模式、錯誤更正等級 M、版本 1 到 10）。`test/qr.test.ts` 逐格比對那個函式庫（Python 版 qrcodegen 1.8.0）產生的標準答案 `test/fixtures/qr-vectors.json`，產生的指令寫在 `test/generate/qr-vectors.py`；寫的時候另外用讀碼程式（zbarimg）讀過頁面截圖上的 QR code。

每個畫面的頁首是記號、服務的名稱「島民證明」和網站的名字 `iamreal.tw`（`card-proof.json` 的 `common.service_name`、`common.site_name`）。分路頁和第 1 步的頁首是一個連到首頁 `/` 的連結，和訪客的頁面相同：這兩頁還沒讀卡；第 2 到 7 步的頁首不是連結（`card-proof.md`「每一步都有的」，`src/ui/frame.tsx`）。網站的名字在測試網站的建置裡也是 `iamreal.tw`（`design/copy/test-site.md`），`test/build.test.ts` 只容許它用正式網站的網域。

**版面和字體**：第 1 到 5 步照 `design/screens/card-proof-web-*` 和 `design/DESIGN.md`；寫在 `:root` 的變數，數值照 `design/tokens.json`（`test/style.test.ts`）；畫布上的間距、小字級（13、15、16px）照截圖寫在各條規則裡。標題用 `design/fonts/web/` 的源流明體 TW 切片，建置時打包進頁面自己的檔案，一頁只下載用到的字所在的那幾片（後端送的 CSP 有 `font-src 'self'`）；內文和等寬字用系統的字體。
