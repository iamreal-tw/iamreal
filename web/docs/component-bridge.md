## 元件的橋接信任什麼

`src/card/hipki.ts`。元件沒有 CORS 標頭，頁面不能用 `fetch` 呼叫它；它提供一頁 `/popupForm`，頁面用 `window.open` 開成視窗，視窗準備好時對開它的頁面送 `{"func":"getTbs"}`，頁面送一個請求，視窗做完把回應送回來、自己關掉。照 PSE 範例（`hipki-popup.ts`、`hipki-client.ts`）和 `web-isolation-bench` 量測頁的做法自己寫，沒有複製。

- **網址寫死**：`http://localhost:61161`（`src/target.ts`），不從伺服器的回應或網址參數來。測試的建置換成假元件的網址；`test/build.test.ts` 檢查正式的建置只有這個網址、沒有任何測試的東西。
- **只收元件來源的訊息**：`MessageEvent.origin` 不是 `http://localhost:61161`、或內容不是字串的訊息一律忽略（例如擴充功能送進來的）。送出時 `targetOrigin` 也寫死，視窗被導到別的網址就收不到請求（包括 PIN）。
- **一次點擊一個視窗**：瀏覽器一次點擊只讓開一個視窗。畫面在點擊的處理程式裡、還沒有任何 `await` 之前呼叫 `open()`，接下來的讀憑證或簽章用這個視窗；沒用到就關掉（例如題目的日期不對，第二次簽章前就停了）。**關了之後再看一次**：Chrome 有時關不掉剛開出來幾毫秒的視窗（第一個頁面還在另一個行程裡載入；這一頁有 `Document-Isolation-Policy`，元件的視窗一定在別的行程），`closed` 先變成 `true`、又變回 `false`，視窗留在畫面上。所以每次關視窗之後，100、300、1000 毫秒各再看一次，還開著就再關（`CLOSE_AGAIN_MS`；`test/hipki.test.ts` 用第一次關不掉的假視窗測）。
- **每個視窗一個新的名稱**：`window.open` 的視窗名稱是 `iamreal-` 加 128 位元的亂數，每次不同。名稱固定的話，用 `window.open` 開了這一頁的別的網站，可以用同一個名稱把元件的視窗導到別處（2026-11-16 在 Chrome 157 實測過）。上一個視窗關了才開下一個：請求結束時視窗就關，`open()` 也先關掉沒用到的那一個。頁面的 `Cross-Origin-Opener-Policy` 另外切斷開啟者和這一頁的關係（見[頁面需要的標頭](page-headers.md)）。
- **視窗被擋時什麼都不送**：`open()` 回傳視窗有沒有開成。沒開成時畫面顯示「瀏覽器擋下了內政部元件的視窗。……」，不叫引擎往下做，同一個按鈕允許之後再按一次就繼續；流程不結束。萬一引擎還是叫了卡片，橋接回 `popup_blocked`，請求沒有離開頁面，引擎也當成可以重試的同一步。
- **回應嚴格讀**：憑證只交給引擎自己檢查；簽章的回應附的憑證（`certb64`）交給引擎，和讀卡時選出的那一張不同就停（`card_error`、代碼 `certificate_mismatch`）。回應沒有附憑證也停（`no_certificate_in_reply`）。
- **只送簽得對的內容**：要簽的字是 31 個 `[A-Za-z0-9:_.-]` 的字元（場合字串和宣告碼都是），以文字送出（2026-11-11 實測元件簽的是文字的位元組）。PIN 含 `+` 或 `%` 時不送：中華電信的程式庫送出前把 `+` 改寫成 `%2B`，看起來元件會像網址一樣解碼請求，這種 PIN 可能變成別的字送到卡片、用掉一次錯誤次數。

| 情況 | 引擎的停止原因 | 怎麼得知 |
|---|---|---|
| 視窗被擋（`window.open` 回 `null` 或丟出例外） | `card` `popup_blocked`（流程不結束，同一步再按一次） | 程式的行為；`test/e2e/ui.ts` 用沒有使用者動作的點擊讓無頭 Chrome 真的擋下 |
| 視窗 8 秒內沒有說準備好（元件沒裝、沒啟動） | `card` `component_unreachable` | 實測（`ui.ts` 的假元件）；真元件沒啟動時的樣子沒有實測 |
| 準備好之後 30 秒沒有回應 | `card` `card_error`，代碼 `timeout` | 程式的行為 |
| 視窗被持卡人關掉 | 還沒準備好：`component_unreachable`；準備好之後：`card_error`，代碼 `popup_closed` | 程式的行為 |
| `GetUserCert` 列出讀卡機、但沒有任何一台有卡片，或 `ret_code` 是 `0x76000006`（未插入IC卡） | `card` `no_card` | 讀程式（中華電信的程式庫、PSE 範例、量測頁）；沒有實測 |
| `GetUserCert` 一台讀卡機都沒列出（`slots` 是空的），或 `ret_code` 是 `0x76100003`（無可用讀卡機） | `card` `no_reader` | 讀程式；沒有實測（這台電腦沒有讀卡機時元件回什麼，沒有看過） |
| `MakeSignature` 回 `0x76100006`（IC卡登入失敗）且 `last_error` 是 `0xA0`（PIN碼錯誤）、`0xA2`（PIN碼長度錯誤）、`0x80000001`／`0x80000002`（還剩一或兩次，`Stop` 的 `triesLeft` 帶著這個數字） | `card` `pin_incorrect` | 讀程式；**沒有實測**（沒有用錯的 PIN 試） |
| `0x76100006` 且 `last_error` 是 `0xA4`（已鎖卡） | `card` `card_locked` | 讀程式；沒有實測 |
| `0x76100006` 但 `last_error` 是 0（程式庫的註解：可能是鎖卡等） | `card_error`，代碼 `76100006`，不猜 | 讀程式 |
| 其他非 0 的 `ret_code`（例如 `0x7600000F` 禁止存取的網域） | `card_error`，代碼是十六進位的 `ret_code`（和 `last_error`） | 讀程式 |
