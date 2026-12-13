# screens

每一頁、每一個畫面的樣子：有哪些、叫什麼名字、怎麼拍。做畫面的人照著做，檢查的人拿來對照。

## 截圖上的字以 `design/copy/` 為準

截圖上的字不是規格。和 `design/copy/` 不同時，以 `design/copy/` 為準；版面和視覺的規則以 `design/DESIGN.md`、`design/tokens.json` 為準。定稿版的截圖上還留著幾句之後才改的字，例如「您」「本人」、小寫的 threads、過卡流程裡舊的動作寫法（「宣告了」「把…換給…」）、第 1 步的兩個按鈕；各頁的票照 `design/copy/` 改，不照截圖。

截圖上的帳號名稱、島民編號、日期、數字都是假資料。

## 命名

`<頁>[-<狀態>]-<desktop|phone>.png`：桌機寬 1280px，手機寬 390px，原寸 PNG。例外：

- 網頁的過卡流程只有桌機：手機瀏覽器只給 app（#135）
- app 只有手機
- 連結預覽圖 1200×630：全站的一張，和每一張島民證明自己的預覽圖的兩個例子

## 哪些圖在版控裡

版本寫在下面每一張表的最後一欄：

| 版本 | 是什麼 | 在不在版控裡 |
|---|---|---|
| 定稿版 | 施工前定下的樣子，還沒有實際的截圖 | 在 |
| 實作版 | 網站的截圖，由 `pnpm screens` 拍 | 不在 |
| 實作版（iOS） | iPhone app 的截圖，由 `ios/Tests/ScreensTests.swift` 拍（[截圖](../../ios/docs/build-and-test.md#截圖)） | 不在 |
| 實作版（Android） | Android app 的截圖，由模擬器上的過卡測試拍（[模擬器上過一次卡](../../android/docs/build.md#模擬器上過一次卡)） | 在：GitHub Actions 上的 `android-flow` 跑這個測試，但是不拍這幾張（沒有設 `IAMREAL_DESIGN_SCREENS`） |
| 實作版（程式畫的） | 伺服器畫的連結預覽圖，不是截圖，同樣的程式畫出同樣的圖 | 在：app 把它包進去，測試拿它和程式畫的比 |

不在版控裡的圖，`.gitignore` 擋著，PR 不提交。畫面上的 PR 因此不會在截圖上衝突（#859）。要看它們：

- **一個 PR 的**：GitHub Actions 在 PR 上拍，放成那次執行的 artifact，檢查通過後在 PR 上留一則留言連過去（從 fork 開的 PR 沒有留言，從檢查的頁面進去看）。網站的是 `screens-web`（`checks-browser.yml`），iPhone app 的是 `screens-ios`（`checks-ios.yml`）
- **`main` 現在的**：合併之後同樣的兩個工作流程在 `main` 上再拍一次。合併的提交改到測試用到的檔才會觸發。最近一次成功的就是現在的樣子，除非它後面還有正在跑的或失敗的。artifact 過期了（GitHub 預設留 90 天），在 Actions 頁面手動跑一次

  ```
  gh run download --repo iamreal-tw/iamreal --name screens-web --dir design/screens \
    "$(gh run list --repo iamreal-tw/iamreal --workflow checks-browser.yml --branch main --status success --json databaseId,event --jq 'map(select(.event != "pull_request"))[0].databaseId')"
  ```

  iPhone app 的換成 `screens-ios`、`checks-ios.yml`，`--dir` 指到別的目錄：它也有和 Android 同名的圖，會蓋掉版控裡的
- **自己電腦上的**：在 `web/` 跑 `pnpm screens`，寫到這個目錄

Android 的圖，功能的 PR 不重拍、不提交；要換的時候另開一個只換圖的 PR。

## 重拍

在 `web/`（先 `pnpm install`）：

```
pnpm screens          # 全部：網站，加上兩個 app（要 Mac、Xcode、開著的 Android 模擬器）
pnpm screens web      # 網站的全部
pnpm screens pages    # 只拍訪客的頁面，一分鐘以內
```

| 組 | 拍什麼 | 另外要什麼 |
|---|---|---|
| `pages` | 訪客的頁面 | 無 |
| `card-proof` | 網頁的過卡流程（跑 `pnpm test:ui`） | 依[瀏覽器測試的準備步驟](../../web/docs/run-and-test.md)重建電路產物，建置本機驗證器、建樹指令和 WASM |
| `studio` | 設計師後台（跑 `test/worker-studio.ts`） | 無 |
| `maintainer` | 維護者看數字的那一頁 | 無 |
| `ios` | 實作版（iOS）的那幾張 | 先在 `ios/` 跑 `./build-core.sh simulator`；模擬器不是 iPhone 17 時設 `IAMREAL_IOS_DESTINATION` |
| `android` | 實作版（Android）的那幾張 | 依[模擬器上過一次卡](../../android/docs/build.md#模擬器上過一次卡)準備電路產物、本機驗證器和建樹指令，並開啟模擬器 |

網站的每一組都要 Chrome；不在 macOS 預設的位置時設 `CHROME`。`--out <目錄>` 寫到別的地方；`--last-run` 拿測試上一次拍的，不重跑測試。

這裡的表就是清單：指令照表拍，少一張就失敗。訪客的頁面、網頁的過卡流程、兩個 app 的表和拍的程式對不上時，`web/test/screens.test.ts` 也失敗。加一個畫面：在表裡加一列，在 `web/test/screens.ts` 寫它怎麼拍。

### 訪客的頁面

由 `worker/` 測試用的 Worker 產生：證明紀錄是正式的那種（頁面上沒有測試網站的標示），內容是 `design/copy/` 例子的假資料。島民證明頁和查詢頁拍照前把嵌入框換成空白頁，所以框裡是空的：拍照時不向 Threads 送請求，截圖上也不會出現真的帳號。GitHub Actions 的電腦沒有蘋方，內文是思源黑體（Noto Sans CJK），所以和在 Mac 上拍的字形、換行會有一點不同。

首頁和 `/why` 的示意圖用清單上的卡面（`design/copy/home.md`「示意圖的卡面」）。真的卡面圖不在程式庫裡，拍照時也不向網站要，所以照那裡的代號上架測試自己畫的圖：一片底色加三個圓，每一張的顏色不同。看得出哪一張卡面放在哪裡、字清不清楚；真的卡面放上去的樣子，看測試網站。

| 截圖 | 網址 | 版本 |
|---|---|---|
| `home-desktop.png`、`home-phone.png` | `/` | 實作版 |
| `proof-desktop.png`、`proof-phone.png` | `/p/7K2Q9FM4XD`（島民證明頁） | 實作版 |
| `proof-over-desktop.png`、`proof-over-phone.png` | 同一頁，上次用自然人憑證簽署超過三個月（120 天前）：卡下面那一行琥珀色的字 | 實作版 |
| `proof-face-desktop.png`、`proof-face-phone.png` | 同一頁，卡面是清單裡的一張：卡下面一行卡面的名稱和署名（`proof-page.md` 第 1 段「署名」）。卡面是測試自己的圖（`worker/test/face-pictures.ts`），名稱「台灣黑熊」、署名「島民證明提供」，署名有連結 | 實作版 |
| `face-listed-desktop.png`、`face-listed-phone.png` | `/faces/black-bear`，上架中的單張卡面頁，列出同系列的「台灣梅花鹿」。桌機連到網頁過卡，手機以 iPhone 的 User-Agent 拍商店連結 | 實作版 |
| `face-unlisted-phone.png` | 同一頁下架後，手機拍下架訊息和同系列卡面 | 實作版 |
| `proof-withdrawn-desktop.png`、`proof-withdrawn-phone.png` | 同一頁，停用之後（`proof-page.md` 第 5 段） | 實作版 |
| `proof-many-desktop.png`、`proof-many-phone.png` | 同一頁，短編號對到兩張（`proof-page.md` 第 6 段） | 實作版 |
| `proof-missing-desktop.png`、`proof-missing-phone.png` | `/p/7K2Q9FM4XE`，找不到（`proof-page.md` 第 8 段） | 實作版 |
| `account-desktop.png`、`account-phone.png` | `/threads/@alice`（查詢頁，有卡片宣告這個帳號） | 實作版 |
| `account-none-desktop.png`、`account-none-phone.png` | `/threads/@alice`（查詢頁，沒有卡片宣告這個帳號） | 實作版 |
| `hang-proof-start-desktop.png`、`hang-proof-start-phone.png` | `/hang/7K2Q9FM4XD`（掛上去，從一張島民證明來），剛打開時：示範停在第一格，中間是「播放教學」 | 實作版 |
| `hang-proof-desktop.png`、`hang-proof-phone.png` | 同一頁：示範停在最後一格 | 實作版 |
| `hang-proof-still-desktop.png`、`hang-proof-still-phone.png` | 同一頁，示範的播放程式沒有載入時：四步各一張示意圖和結果圖 | 實作版 |
| `hang-start-desktop.png`、`hang-start-phone.png` | `/hang`（掛上去，沒有指定哪一張），剛打開時：示範停在第一格，中間是「播放教學」 | 實作版 |
| `hang-desktop.png`、`hang-phone.png` | 同一頁：示範停在最後一格 | 實作版 |
| `hang-still-desktop.png`、`hang-still-phone.png` | 同一頁，示範的播放程式沒有載入時：四步各一張示意圖 | 實作版 |
| `proof-log-desktop.png`、`proof-log-phone.png` | `/proof-log` | 實作版 |
| `verify-desktop.png`、`verify-phone.png` | `/verify` | 實作版 |
| `check-desktop.png`、`check-phone.png` | `/check`（如何檢查島民證明） | 實作版 |
| `faq-desktop.png`、`faq-phone.png` | `/faq`（「最多人問的」六題展開，其他題收著；最後是「取得我的島民證明」） | 實作版 |
| `faq-question-desktop.png`、`faq-question-phone.png` | `/faq#threads-knows`（連到某一題：那一題展開） | 實作版 |
| `faq-shutdown-desktop.png`、`faq-shutdown-phone.png` | `/faq#shutdown`（展開「這個服務倒了怎麼辦？」） | 實作版 |
| `maintainer-page-desktop.png` | 維護者在自己電腦上看數字的那一頁（`worker/scripts/maintainer-page.ts`），用固定的假資料（`worker/test/maintainer-page-browser.ts` 產生）；只有維護者看，不是網站的頁面 | 實作版 |
| `busy-desktop.png`、`busy-phone.png` | 要讀證明紀錄的頁面，證明紀錄撐不住時（`503`，「現在人太多」；這裡是 `/p/7K2Q9FM4XD`） | 實作版 |
| `privacy-desktop.png`、`privacy-phone.png` | `/privacy`（隱私權說明） | 實作版 |
| `prepare-desktop.png`、`prepare-phone.png` | `/prepare`（用電腦和讀卡機要準備什麼） | 實作版 |
| `developers-desktop.png`、`developers-phone.png` | `/developers`（給開發者） | 實作版 |
| `why-desktop.png`、`why-phone.png` | `/why`（為什麼需要島民證明？） | 實作版 |
| `how-desktop.png`、`how-phone.png` | `/how`（島民證明如何運作） | 實作版 |
| `og-image.png` | 全站的連結預覽圖（`og:image`）。網站送的就是這一張：`worker/site/og-image.png` 是它逐位元組的拷貝（`worker/scripts/site-files.ts`），改這張圖時重跑那支腳本 | 定稿版 |
| `proof-og-image.png`、`proof-og-image-over.png` | 每一張島民證明自己的連結預覽圖（`design/copy/proof-page.md` 第 7 段「預覽圖」）：`@alice`、2026-11-06、第 128 張，卡面是台灣百合，兩個 app 主畫面的圖裡也是這張卡；和上次用自然人憑證簽署超過三個月的（2026-08-01，卡面是程式畫的那一張）。`worker/scripts/card-image-screens.ts` 用網站畫圖的程式畫，`worker/test/card-image.test.ts` 檢查它們和程式畫的相同；改了畫法時重跑那支腳本，和程式一起提交 | 實作版（程式畫的） |

### 網頁的過卡流程（`/proof/`）

`web/` 的無頭瀏覽器測試（`web/test/e2e/ui.ts`）在 1280px 寬拍的，只認得 Threads 的平台表（第 1 步是正式的建置）；帳號、島民編號、日期是測試的假資料。

| 截圖 | 畫面 | 版本 |
|---|---|---|
| `card-proof-web-1-before-desktop.png` | 第 1 步：開始之前（正式的建置，只認得 Threads） | 實作版 |
| `card-proof-web-1-busy-desktop.png` | 第 1 步：按「下一步」時人太多（`config?start` 回 `503` `busy`），那一句在「下一步」上面 | 實作版 |
| `card-proof-web-3-busy-desktop.png` | 第 3 步：卡片簽完、查現況時人太多，「再試一次」 | 實作版 |
| `card-proof-web-5-busy-desktop.png` | 第 5 步：拿題目時人太多，「回到上一步」「再試一次」 | 實作版 |
| `card-proof-web-2-read-desktop.png` | 第 2 步：讀取卡片 | 實作版 |
| `card-proof-web-2-download-desktop.png` | 第 2 步：下載檔案的進度 | 實作版 |
| `card-proof-web-2-read-revoked-desktop.png` | 第 2 步：憑證已經被廢止，停在這裡 | 實作版 |
| `card-proof-web-3-pin-desktop.png` | 第 3 步：輸入 PIN 碼 | 實作版 |
| `card-proof-web-4-accounts-first-desktop.png` | 第 4 步：你的帳號，還沒宣告過 | 實作版 |
| `card-proof-web-4-accounts-existing-desktop.png` | 第 4 步：你的帳號，已經有宣告 | 實作版 |
| `card-proof-web-4-accounts-switch-desktop.png` | 第 4 步：按了「改成別的帳號」 | 實作版 |
| `card-proof-web-5-confirm-new-desktop.png` | 第 5 步：確認，新宣告 | 實作版 |
| `card-proof-web-5-confirm-refresh-desktop.png` | 第 5 步：確認，更新島民證明（再次過卡） | 實作版 |
| `card-proof-web-5-confirm-switch-desktop.png` | 第 5 步：確認，更換 | 實作版 |
| `card-proof-web-5-confirm-withdraw-desktop.png` | 第 5 步：確認，停用 @帳號 的島民證明 | 實作版 |
| `card-proof-web-5-progress-desktop.png` | 第 5 步：進行中 | 實作版 |
| `card-proof-web-5-submit-desktop.png` | 第 5 步：等待送出回應的時間 | 實作版 |
| `card-proof-web-6-your-card-desktop.png` | 第 6 步：你的島民證明，這張卡片的第一筆紀錄，還沒選過卡面（清單裡沒有預設的卡面，放頁面自己排的小卡） | 實作版 |
| `card-proof-web-6-your-card-picked-desktop.png` | 第 6 步，共 6 步：帳號沒變，沒有那一排卡面，也沒有「放到 Threads」；按「換一張卡面」換過一張，卡是那一張。卡面是測試自己的圖 | 實作版 |
| `card-proof-web-6-faces-desktop.png` | 第 6 步：按「看全部」之後的卡面頁，點了另一張，還沒有換 | 實作版 |
| `card-proof-web-6-withdrawn-mismatch-desktop.png` | 停用島民證明，後端記下的和第 5 步說的不同時才有的畫面（平常直接打開島民證明頁） | 實作版 |
| `card-proof-web-7-hang-desktop.png` | 第 7 步：放到 Threads 個人檔案，這張卡片的第一筆紀錄 | 實作版 |

### 設計師後台

`web/test/worker-studio.ts` 拍的（`studio/README.md`「瀏覽器裡走一次」），頁面上方的網域因此是 `127.0.0.1`。手機寬 375px，檔名末尾的數字表示視窗寬度（px）。設計師是測試編的。

| 截圖 | 畫面 | 版本 |
|---|---|---|
| `studio-login-desktop.png`、`studio-login-phone.png` | 登入 | 實作版 |
| `studio-signup-desktop.png`、`studio-signup-phone.png` | 註冊，填好了 | 實作版 |
| `studio-code-desktop.png`、`studio-code-phone.png` | 輸入驗證碼 | 實作版 |
| `studio-registered-desktop.png`、`studio-registered-phone.png` | 完成註冊後，還沒有作品 | 實作版 |
| `studio-work-faint-desktop.png`、`studio-work-faint-phone.png` | 一件作品，剛上傳，有字讀不清楚。圖是官方卡面的百合 | 實作版 |
| `studio-work-desktop.png`、`studio-work-phone.png` | 同一件作品，換成墨色的字，檢查過了 | 實作版 |
| `studio-work-1024.png`、`studio-work-1440.png`、`studio-work-1920.png` | 編輯畫布，鍵盤焦點在「下一步」 | 實作版 |
| `studio-contrast-preview-1024.png`、`studio-contrast-preview-1440.png`、`studio-contrast-preview-1920.png` | 用方向鍵暫看白字與深漸層，草稿仍選用墨色字 | 實作版 |
| `studio-contrast-pass-1024.png`、`studio-contrast-pass-1440.png`、`studio-contrast-pass-1920.png` | 兩個固定帳號的對比都達到門檻，摘要收合 | 實作版 |
| `studio-contrast-jump-1024.png`、`studio-contrast-jump-1440.png`、`studio-contrast-jump-1920.png` | 選取未達門檻的日期對比，切到長帳號預覽並加粗日期紅框 | 實作版 |
| `studio-contrast-checking-1024.png`、`studio-contrast-checking-1440.png`、`studio-contrast-checking-1920.png` | 連續改選外觀，等待最新的對比結果 | 實作版 |
| `studio-contrast-measurement-error-1024.png`、`studio-contrast-measurement-error-1440.png`、`studio-contrast-measurement-error-1920.png` | 換圖時未能取得完整的對比結果，保留原圖 | 實作版 |
| `studio-contrast-no-solution-1024.png`、`studio-contrast-no-solution-1440.png`、`studio-contrast-no-solution-1920.png` | 五種組合都未通過，短帳號預覽標出需要修改的區域 | 實作版 |
| `studio-replace-confirm-1024.png`、`studio-replace-confirm-1440.png`、`studio-replace-confirm-1920.png` | 確認轉檔結果後才換圖 | 實作版 |
| `studio-replace-pair-1024.png`、`studio-replace-pair-1440.png`、`studio-replace-pair-1920.png` | 以相同帳號、字色與縮放並排比較換圖前後 | 實作版 |
| `studio-replace-crops-1024.png`、`studio-replace-crops-1440.png`、`studio-replace-crops-1920.png` | 並排比較選卡縮圖與留言小卡的裁切 | 實作版 |
| `studio-replace-lost-1024.png`、`studio-replace-lost-1440.png`、`studio-replace-lost-1920.png` | 還原後未收到結果，提示重新整理 | 實作版 |
| `studio-replace-lost-replacement-1024.png`、`studio-replace-lost-replacement-1440.png`、`studio-replace-lost-replacement-1920.png` | 換圖後未收到結果，提示重新整理 | 實作版 |
| `studio-replace-plain-conflict-1024.png`、`studio-replace-plain-conflict-1440.png`、`studio-replace-plain-conflict-1920.png` | 停用 JavaScript，舊分頁換圖時提示作品已變更 | 實作版 |
| `studio-replace-stale-1024.png`、`studio-replace-stale-1440.png`、`studio-replace-stale-1920.png` | 另一分頁已換圖，拒絕還原舊版 | 實作版 |
| `studio-replace-restored-1024.png`、`studio-replace-restored-1440.png`、`studio-replace-restored-1920.png` | 還原上一張圖，重新顯示對比結果 | 實作版 |
| `studio-details-1024.png`、`studio-details-1440.png`、`studio-details-1920.png` | 送審前的作品資料，尚未填寫名稱和分類 | 實作版 |
| `studio-missing-1024.png`、`studio-missing-1440.png`、`studio-missing-1920.png` | 投稿條款、兩項確認與送審前的缺項提示 | 實作版 |
| `studio-save-error-1024.png`、`studio-save-error-1440.png`、`studio-save-error-1920.png` | 自動儲存失敗，可以重試 | 實作版 |
| `studio-conflict-1024.png`、`studio-conflict-1440.png`、`studio-conflict-1920.png` | 另一個分頁已經儲存新版的作品 | 實作版 |
| `studio-works-desktop.png`、`studio-works-phone.png` | 登入之後，有一件作品 | 實作版 |
| `studio-upload-selection-1024.png`、`studio-upload-selection-1440.png`、`studio-upload-selection-1920.png` | 六張圖的縮圖、尺寸、轉檔和檢查結果，焦點在第二張的「確認轉檔」 | 實作版 |
| `studio-upload-series-choose-1024.png`、`studio-upload-series-choose-1440.png`、`studio-upload-series-choose-1920.png` | 從夜色系列新增作品，焦點在預選夜色的系列欄位 | 實作版 |
| `studio-upload-series-partial-1024.png`、`studio-upload-series-partial-1440.png`、`studio-upload-series-partial-1920.png` | 夜色系列已有兩件草稿，第三張圖上傳失敗 | 實作版 |
| `studio-upload-series-wall-1024.png`、`studio-upload-series-wall-1440.png`、`studio-upload-series-wall-1920.png` | 將一件作品移出夜色，返回時定位到該作品 | 實作版 |
| `studio-upload-results-1024.png`、`studio-upload-results-1440.png`、`studio-upload-results-1920.png` | 批次上傳後，保留逐張結果並在作品管理顯示新增的草稿 | 實作版 |
| `studio-upload-no-room-1024.png`、`studio-upload-no-room-1440.png`、`studio-upload-no-room-1920.png` | 另一分頁用完剩餘上傳額度，這次未建立草稿 | 實作版 |
| `studio-upload-failed-1024.png`、`studio-upload-failed-1440.png`、`studio-upload-failed-1920.png` | 未收到上傳回覆，提示重新整理 | 實作版 |
| `studio-submit-desktop.png`、`studio-submit-phone.png` | 送審：投稿的條款 | 實作版 |
| `studio-publish-details-1024.png`、`studio-publish-details-1440.png`、`studio-publish-details-1920.png` | 自行發布前的作品資料、署名、系列和分類 | 實作版 |
| `studio-copy-draft-entry-1024.png`、`studio-copy-draft-entry-1440.png`、`studio-copy-draft-entry-1920.png` | 本人上架作品，焦點在「複製成新草稿」 | 實作版 |
| `studio-copy-draft-failed-1024.png`、`studio-copy-draft-failed-1440.png`、`studio-copy-draft-failed-1920.png` | 複製時無法核對原尺寸圖檔，焦點在「查看作品」 | 實作版 |
| `studio-copy-draft-editor-1024.png`、`studio-copy-draft-editor-1440.png`、`studio-copy-draft-editor-1920.png` | 複製後的新草稿，可換圖或調整外觀 | 實作版 |
| `studio-publish-missing-1024.png`、`studio-publish-missing-1440.png`、`studio-publish-missing-1920.png` | 發布前尚未填寫名稱和分類的提示 | 實作版 |
| `studio-publish-noscript-1024.png`、`studio-publish-noscript-1440.png`、`studio-publish-noscript-1920.png` | 未啟用 JavaScript 時的提示與停用的發布按鈕 | 實作版 |
| `studio-publish-rights-1024.png`、`studio-publish-rights-1440.png`、`studio-publish-rights-1920.png` | 發布前的權利摘要、投稿條款與兩個未勾選的確認框 | 實作版 |
| `studio-publish-refused-1024.png`、`studio-publish-refused-1440.png`、`studio-publish-refused-1920.png` | 作品未通過檢查，可返回作品資料重新確認授權 | 實作版 |
| `studio-publish-failed-1024.png`、`studio-publish-failed-1440.png`、`studio-publish-failed-1920.png` | 發布未收到明確回覆，提示重新整理 | 實作版 |
| `studio-publish-unavailable-1024.png`、`studio-publish-unavailable-1440.png`、`studio-publish-unavailable-1920.png` | 重新開啟作品仍查不到狀態，停用該作品的異動 | 實作版 |
| `studio-publish-rollback-1024.png`、`studio-publish-rollback-1440.png`、`studio-publish-rollback-1920.png` | 暫時切回送審，刪帳前仍提供下架要求入口 | 實作版 |
| `studio-account-delete-1024.png`、`studio-account-delete-1440.png`、`studio-account-delete-1920.png` | 送審期間，刪帳前提示無法復原及下架要求途徑 | 實作版 |
| `studio-account-delete-waiting-1024.png`、`studio-account-delete-waiting-1440.png`、`studio-account-delete-waiting-1920.png` | 尚未確認 Threads 帳號，刪帳前說明影響 | 實作版 |
| `studio-publish-delete-1024.png`、`studio-publish-delete-1440.png`、`studio-publish-delete-1920.png` | 刪除帳號前的影響和自行下架指引 | 實作版 |
| `studio-publish-delete-error-1024.png`、`studio-publish-delete-error-1440.png`、`studio-publish-delete-error-1920.png` | 尚未勾選刪除帳號，保留下架指引 | 實作版 |
| `studio-publish-renew-1024.png`、`studio-publish-renew-1440.png`、`studio-publish-renew-1920.png` | 舊操作未寫入，重新開啟作品後須確認新條款 | 實作版 |
| `studio-publish-mail-1024.png`、`studio-publish-mail-1440.png`、`studio-publish-mail-1920.png` | 上架結果已確認，通知信寄送失敗 | 實作版 |
| `studio-publish-listed-1024.png`、`studio-publish-listed-1440.png`、`studio-publish-listed-1920.png` | 已上架的作品，鍵盤焦點在公開卡面連結 | 實作版 |
| `studio-unlist-confirm-1024.png`、`studio-unlist-confirm-1440.png`、`studio-unlist-confirm-1920.png` | 設計師確認下架，顯示選用張數與影響 | 實作版 |
| `studio-unlist-unknown-1024.png`、`studio-unlist-unknown-1440.png`、`studio-unlist-unknown-1920.png` | 暫時查不到選用張數時仍可確認下架 | 實作版 |
| `studio-unlist-failed-1024.png`、`studio-unlist-failed-1440.png`、`studio-unlist-failed-1920.png` | 下架未收到明確回覆，提示重新整理 | 實作版 |
| `studio-unlist-done-1024.png`、`studio-unlist-done-1440.png`、`studio-unlist-done-1920.png` | 自行下架後的作品詳情 | 實作版 |
| `studio-unlist-wall-1024.png`、`studio-unlist-wall-1440.png`、`studio-unlist-wall-1920.png` | 作品牆列出自行下架的作品 | 實作版 |
| `studio-unlist-held-1024.png`、`studio-unlist-held-1440.png`、`studio-unlist-held-1920.png` | 自行下架後又受限制，作品牆優先標示限制 | 實作版 |
| `series-designer-1024.png`、`series-designer-1440.png`、`series-designer-1920.png` | 公開設計師頁的系列與其他作品 | 實作版 |
| `series-related-1024.png`、`series-related-1440.png`、`series-related-1920.png` | 公開作品頁的同系列卡面 | 實作版 |
| `studio-series-entry-1024.png`、`studio-series-entry-1440.png`、`studio-series-entry-1920.png` | 上架作品的整理系列入口 | 實作版 |
| `studio-series-form-1024.png`、`studio-series-form-1440.png`、`studio-series-form-1920.png` | 選擇系列和整組改名的影響 | 實作版 |
| `studio-series-invalid-1024.png`、`studio-series-invalid-1440.png`、`studio-series-invalid-1920.png` | 系列名稱不合規則，焦點回到欄位 | 實作版 |
| `studio-series-failed-1024.png`、`studio-series-failed-1440.png`、`studio-series-failed-1920.png` | 整理系列未收到回覆，提示重新整理 | 實作版 |
| `studio-series-unavailable-1024.png`、`studio-series-unavailable-1440.png`、`studio-series-unavailable-1920.png` | 重新整理後暫時查不到系列變更，停用異動 | 實作版 |
| `studio-series-joined-1024.png`、`studio-series-joined-1440.png`、`studio-series-joined-1920.png` | 新建系列後回到已加入的作品 | 實作版 |
| `studio-series-duplicate-1024.png`、`studio-series-duplicate-1440.png`、`studio-series-duplicate-1920.png` | 整組改名遇到同名系列 | 實作版 |
| `studio-series-renamed-1024.png`、`studio-series-renamed-1440.png`、`studio-series-renamed-1920.png` | 整組改名後的作品詳情 | 實作版 |
| `studio-series-wall-1024.png`、`studio-series-wall-1440.png`、`studio-series-wall-1920.png` | 作品牆依新系列名稱分組 | 實作版 |
| `studio-series-leave-1024.png`、`studio-series-leave-1440.png`、`studio-series-leave-1920.png` | 移出系列後的作品詳情 | 實作版 |
| `studio-series-stale-1024.png`、`studio-series-stale-1440.png`、`studio-series-stale-1920.png` | 版本過期時回到作品確認 | 實作版 |
| `studio-rename-entry-1024.png`、`studio-rename-entry-1440.png`、`studio-rename-entry-1920.png` | 在架作品的修改名稱入口 | 實作版 |
| `studio-rename-form-1024.png`、`studio-rename-form-1440.png`、`studio-rename-form-1920.png` | 核對原名與舊名公開提示 | 實作版 |
| `studio-rename-invalid-1024.png`、`studio-rename-invalid-1440.png`、`studio-rename-invalid-1920.png` | 名稱不符規則時的提示與焦點 | 實作版 |
| `studio-rename-failed-1024.png`、`studio-rename-failed-1440.png`、`studio-rename-failed-1920.png` | 改名未收到明確回覆，提示重新整理 | 實作版 |
| `studio-rename-done-1024.png`、`studio-rename-done-1440.png`、`studio-rename-done-1920.png` | 回到同一件作品查看新名稱 | 實作版 |
| `studio-rename-stale-1024.png`、`studio-rename-stale-1440.png`、`studio-rename-stale-1920.png` | 過期表單無法覆蓋新名稱 | 實作版 |
| `studio-topics-entry-1024.png`、`studio-topics-entry-1440.png`、`studio-topics-entry-1920.png` | 在架作品的開放投稿題材和調整入口 | 實作版 |
| `studio-topics-form-1024.png`、`studio-topics-form-1440.png`、`studio-topics-form-1920.png` | 核對目前選擇，複選開放投稿的題材 | 實作版 |
| `studio-topics-required-1024.png`、`studio-topics-required-1440.png`、`studio-topics-required-1920.png` | 未勾選題材時提示至少選一項 | 實作版 |
| `studio-topics-saved-1024.png`、`studio-topics-saved-1440.png`、`studio-topics-saved-1920.png` | 儲存後回到原作品，焦點回到調整題材 | 實作版 |
| `studio-topics-stale-1024.png`、`studio-topics-stale-1440.png`、`studio-topics-stale-1920.png` | 過期表單重新顯示目前選擇 | 實作版 |
| `studio-topics-empty-1024.png`、`studio-topics-empty-1440.png`、`studio-topics-empty-1920.png` | 沒有開放投稿的題材時暫停儲存 | 實作版 |
| `studio-topics-failed-1024.png`、`studio-topics-failed-1440.png`、`studio-topics-failed-1920.png` | 調整題材未收到回覆，提示重新整理 | 實作版 |
| `studio-topics-unavailable-1024.png`、`studio-topics-unavailable-1440.png`、`studio-topics-unavailable-1920.png` | 重新整理後暫時查不到作品狀態，停用異動 | 實作版 |
| `studio-relist-entry-1024.png`、`studio-relist-entry-1440.png`、`studio-relist-entry-1920.png` | 自行下架後可重新上架的作品詳情 | 實作版 |
| `studio-relist-confirm-1024.png`、`studio-relist-confirm-1440.png`、`studio-relist-confirm-1920.png` | 重新上架前核對原作、署名與分類 | 實作版 |
| `studio-relist-rights-1024.png`、`studio-relist-rights-1440.png`、`studio-relist-rights-1920.png` | 現行條款與兩項未勾選的授權確認 | 實作版 |
| `studio-relist-stale-1024.png`、`studio-relist-stale-1440.png`、`studio-relist-stale-1920.png` | 分類失效後重新選擇與授權 | 實作版 |
| `studio-relist-failed-1024.png`、`studio-relist-failed-1440.png`、`studio-relist-failed-1920.png` | 重新上架未收到明確回覆，提示重新整理 | 實作版 |
| `studio-relist-renew-1024.png`、`studio-relist-renew-1440.png`、`studio-relist-renew-1920.png` | 重新上架須重新勾選，保留原作品及新版條款 | 實作版 |
| `studio-relist-done-1024.png`、`studio-relist-done-1440.png`、`studio-relist-done-1920.png` | 原卡面重新上架後的公開連結 | 實作版 |
| `studio-work-in-review-desktop.png`、`studio-work-in-review-phone.png` | 一件作品，送審中 | 實作版 |
| `studio-work-returned-desktop.png`、`studio-work-returned-phone.png` | 同一件作品，被退回 | 實作版 |
| `studio-works-listed-desktop.png`、`studio-works-listed-phone.png` | 登入之後，有一件已上架的作品 | 實作版 |
| `studio-work-listed-desktop.png`、`studio-work-listed-phone.png` | 一件作品，已上架 | 實作版 |
| `studio-review-approved-desktop.png`、`studio-review-approved-phone.png` | 維護者的審核頁：有一件作品已通過、還沒上架 | 實作版 |
| `studio-review-works-desktop.png`、`studio-review-works-phone.png` | 維護者的審核頁：待審的作品 | 實作版 |
| `studio-review-work-desktop.png`、`studio-review-work-phone.png` | 維護者的審核頁：審一件作品 | 實作版 |
| `studio-review-designers-desktop.png`、`studio-review-designers-phone.png` | 維護者的審核頁：設計師 | 實作版 |

### app 的過卡流程

Android 的實作版由模擬器上的過卡測試（`android/test/card-proof.ts`，指令見 [模擬器上過一次卡](../../android/docs/build.md#模擬器上過一次卡)）加上 `IAMREAL_DESIGN_SCREENS=<目錄>` 拍：拍的時候把模擬器的螢幕暫時換成 390 dp 寬、一個像素一個 dp，從系統的狀態列下面拍到這一步的最後，至少 844 高。帳號、島民編號、日期是測試的假資料，連結的網址是測試連的本機伺服器。檔名裡的數字是 `design/copy/card-proof.md` 的段落編號（「選一張卡面」沒有編號，和 6 放在一起），不是 app 的第幾步；「畫面」欄寫畫面的名稱，截圖上寫的第幾步、共幾步照那一次過卡經過的畫面計算（同一份文件的「app 的來意和步數」）。iPhone 和 Android 共用名稱的那幾張，換成哪一個 app 的寫在「版本」。iOS 的 app 也拍得出同名的那幾張和啟動畫面（`ios/Tests/ScreensTests.swift`，[截圖](../../ios/docs/build-and-test.md#截圖)：390 點寬、一個像素一個點的整頁，帳號、島民編號、日期是 `design/copy/` 的例子）；每一張放的是哪一個 app 的，寫在「版本」。

| 截圖 | 畫面 | 版本 |
|---|---|---|
| `card-proof-app-1-paused-phone.png` | 主畫面，還沒有島民證明：維護者停止收過卡時，那一句在「取得我的島民證明」的位置 | 實作版（Android） |
| `card-proof-app-1-busy-phone.png` | 主畫面，有島民證明：按「更新島民證明」時人太多（`config?start` 回 `503` `busy`），那一句在「分享到 Threads」上面 | 實作版（Android） |
| `card-proof-app-2-read-iphone-phone.png` | 感應卡片，第一次取得的第 1 步：iPhone 感應位置的示範（停在卡片貼好的那一格） | 實作版（iOS） |
| `card-proof-app-2-read-android-phone.png` | 同一個畫面，Android，感應位置的示範停在卡片貼好的那一格 | 實作版（Android） |
| `card-proof-app-2-reading-iphone-phone.png` | iPhone 感應中，系統的感應面板 | 定稿版 |
| `card-proof-app-3-pin-phone.png` | 用自然人憑證簽署，第一次取得：框裡是要簽的那一句和帳號，下面輸入 PIN 碼 | 實作版（iOS） |
| `card-proof-app-3-signing-phone.png` | 簽署中，第一次取得：卡片拿開之後的清單 | 實作版（iOS） |
| `card-proof-app-3-busy-phone.png` | 卡片簽完、查現況時人太多，「再試一次」 | 實作版（Android） |
| `card-proof-app-3-sign-switch-phone.png` | 用自然人憑證簽署，改成別的帳號 | 實作版（iOS） |
| `card-proof-app-3-sign-withdraw-phone.png` | 用自然人憑證簽署，停用島民證明 | 實作版（iOS） |
| `card-proof-app-update-3-sign-phone.png` | 用自然人憑證簽署，更新島民證明：簽完直接公開，畫面先列出會公開的帳號、簽署日期和島民編號的開頭 | 實作版（iOS） |
| `card-proof-app-update-3-dropped-phone.png` | 同一個畫面，卡片離開時 PIN 碼可能已經送到：要重新輸入 | 實作版（iOS） |
| `card-proof-app-update-5-progress-phone.png` | 簽署中，更新島民證明：清單到送出為止 | 實作版（iOS） |
| `card-proof-app-face-3-sign-phone.png` | 用自然人憑證簽署，更新島民證明後換上一張卡面：最上面是那張卡面 | 實作版（iOS） |
| `card-proof-app-4-accounts-phone.png` | 你的 Threads 帳號，第一次取得，感應過卡片之後、輸入 PIN 碼之前填 | 實作版（Android） |
| `card-proof-app-4-accounts-switch-phone.png` | 你的 Threads 帳號，從設定的「把島民證明改到別的 Threads 帳號」進來 | 實作版（iOS） |
| `card-proof-app-4-accounts-existing-phone.png` | 你的 Threads 帳號，卡片現在的樣子和按下的不同時：三個選擇 | 實作版（iOS） |
| `card-proof-app-4-withdraw-phone.png` | 同一個畫面，從設定的「停用 @bob 的島民證明」進來，在「確認停用」按「上一步」：只有停用這一個選擇 | 實作版（Android） |
| `card-proof-app-5-confirm-phone.png` | 確認公開，第一次取得 | 實作版（Android） |
| `card-proof-app-5-confirm-refresh-phone.png` | 確認公開，帳號沒變 | 實作版（iOS） |
| `card-proof-app-5-confirm-switch-phone.png` | 確認公開，改成別的帳號 | 實作版（iOS） |
| `card-proof-app-5-confirm-withdraw-phone.png` | 確認停用 | 實作版（iOS） |
| `card-proof-app-5-busy-phone.png` | 送出時人太多，「再試一次」「取消」 | 實作版（Android） |
| `card-proof-app-5-progress-phone.png` | 確認之後，進行中 | 實作版（Android） |
| `card-proof-app-6-faces-phone.png` | 選一張卡面，第一次取得：送出之後的卡和分類的卡面（測試自己的兩張），還沒有選 | 實作版（Android） |
| `card-proof-app-6-hang-phone.png` | 放到 Threads 個人檔案，這張卡片的第一筆紀錄 | 實作版（iOS） |
| `card-proof-app-another-card-phone.png` | 這是另一張自然人憑證：更新時感應的不是這張島民證明的卡片，沒有公開任何東西 | 實作版（iOS） |

### app 的其他畫面

「實作版（iOS）」的由 iOS 的 `ios/Tests/ScreensTests.swift` 拍（[截圖](../../ios/docs/build-and-test.md#截圖)）：390 點寬、一個像素一個點的整頁，日期是 `design/copy/` 的例子（2026-11-16 過卡，下次提醒 2027-02-08）。Android 也拍得出其中幾張（`app-reminder-2-*`、`app-home-ask-phone.png`、`app-reminder-4-from-notification-phone.png`、`app-settings-phone.png`）：模擬器上的過卡測試（`android/test/sections/` 的 `reminder-from-home.ts`、`settings-with-proof.ts`、`reminder-comes.ts`，`IAMREAL_DESIGN_SCREENS`），完成畫面拍這一步的最後 844 高。通知是系統畫的，兩邊都保留定稿版的示意，Android 的測試把模擬器的時鐘撥到提醒的時刻，核對通知的字。

| 截圖 | 畫面 | 版本 |
|---|---|---|
| `app-reminder-2-schedule-phone.png` | 提醒的間隔和時刻，提醒沒開 | 實作版（iOS） |
| `app-reminder-2-schedule-on-phone.png` | 提醒的間隔和時刻，提醒開著：「儲存」，最下面是「關閉提醒」 | 實作版（iOS） |
| `app-reminder-3-notification-phone.png` | 提醒的通知（示意，不是系統的實際畫面） | 定稿版 |
| `app-home-intro-phone.png` | 主畫面，還沒有島民證明 | 實作版（iOS） |
| `app-home-phone.png` | 主畫面，有島民證明，12 天前 | 實作版（iOS） |
| `app-home-ask-phone.png` | 主畫面，第一次取得島民證明之後：問一次要不要提醒 | 實作版（iOS） |
| `app-home-finished-phone.png` | 主畫面，剛取得島民證明、按「完成」回來：卡的上面寫「你的島民證明完成了」 | 實作版（iOS） |
| `app-home-stale-phone.png` | 主畫面，有島民證明，超過三個月 | 實作版（iOS） |
| `app-new-card-phone.png` | 設定的「我換了新的自然人憑證」打開的說明 | 實作版（iOS） |
| `app-home-withdrawn-phone.png` | 主畫面，剛停用島民證明：最上面的框寫著島民證明已經停用，以及連結也可以拿掉 | 實作版（Android） |
| `app-faces-phone.png` | 卡面頁，從主畫面的「換一張卡面」打開，手機存著換卡面的許可，還沒有選；分類是測試的後端列的，卡面是測試自己的兩張 | 實作版（Android） |
| `app-faces-update-phone.png` | 卡面頁，從主畫面的「換一張卡面」打開，手機上的許可過期了，還沒有選：按鈕是「更新島民證明後換上」 | 實作版（Android） |
| `app-reminder-4-from-notification-phone.png` | 從通知點進來的主畫面 | 實作版（iOS） |
| `app-settings-phone.png` | 設定，手機記著一張島民證明 | 實作版（iOS） |
| `app-feedback-phone.png` | 意見回饋，從設定頁的「提供回饋」打開（`design/copy/app.md`「意見回饋」） | 實作版（iOS） |
| `app-feedback-from-error-phone.png` | 意見回饋，從過卡出錯畫面的「回報問題」打開：內文的第一行是請求編號，附了一張截圖 | 實作版（iOS） |
| `app-splash-phone.png` | 啟動畫面（Android 的實作版由模擬器上的過卡測試拍，同上） | 實作版（Android） |
| `app-update-soon-phone.png` | 這一版快不能過卡了。這一張和下一張是商店的 build 的畫面，有「到 App Store 更新」的按鈕；開發用 build 沒有（[環境在建置時寫死](../../ios/docs/build-environments.md)） | 實作版（iOS） |
| `app-update-required-phone.png` | 這一版不能過卡了 | 實作版（iOS） |
| `app-no-nfc-phone.png` | 這支手機沒有 NFC | 實作版（iOS） |
