## 檔案

| 檔案 | 內容 |
|---|---|
| `index.html` | 過卡的頁面 |
| `src/ui/` | 畫面：`main.ts`（進頁面就啟動引擎）、`app.tsx`（`card-proof.md` 的七步）、`react.tsx`（畫面的 React 根：同步畫上、每個畫面一個新的外框；文字裡的值照種類標示的 `Say`；字縮小到排得下一行的 `OneLine`；卡面分類的分頁 `FaceTabs`；QR code 的 `Qr`。畫面的狀態在 `app.tsx` 各步的函式裡，React 只負責畫）、`messages.ts`（停止原因、清單每一項的狀態、第 4 步的清單和每一列的那一行、第 5 步要簽的清單、送出之後的兩步對到哪一句）、`copy.ts`（讀 `design/copy/card-proof.json`）、`face-choosing.ts`（第 6 步點了卡面之後，什麼時候送出換卡面的請求、沒有換成時如何處理）、`frame.tsx`（分路頁和每一步共用的頁首和欄；分路頁、第 1 步的頁首連到首頁）、`qr.ts`（分路頁和第 7 步的 QR code）、`test-proof-log.ts` 和 `test-proof-log.css`（測試的證明紀錄的標示，只有測試網站的建置有）、`logo.tsx`（記號，SVG；台灣的輪廓取自 Natural Earth 的公有領域地圖資料）、`style.css`（顏色、版面、清單的勾和轉圈、完成的動畫；不載入字體檔） |
| `src/platforms.ts`、`src/presentations/` | 寫死在裝置上的每個平台的名稱和寫法（每個平台一份）、卡片頁的路徑（網域在 target）（見[每個平台不同的東西](per-platform.md)） |
| `src/index.ts` | 引擎的入口：`startEngine()`（進頁面呼叫一次）、`createCardProof()`（每次過卡，用同一個引擎）。證明紀錄（`src/target.ts`）、同網域的 fetch、資料網域的 fetch、時鐘、儲存 |
| `src/base.ts` | 頁面和它的檔案放在哪個路徑底下（建置的 `base`，見[網址](urls.md)） |
| `src/target.ts`、`src/target-test-site.ts`、`src/target-local.ts` | 證明紀錄（場合字串由它決定）、裝置認得的平台、發證金鑰、元件的網址、資料網域、連結寫的網域、app 網域的連結、PIN 等第二次簽章的上限；測試的建置換成 `test/e2e/target.ts`，測試網站的建置（`testsite`）換成 `src/target-test-site.ts`，本機用真卡片的建置（`localcard`）換成 `src/target-local.ts`（見[三種用真元件的建置](real-component-builds.md)） |
| `src/flow.ts` | 過卡的狀態機：`readCard` → `checksDone` → `confirmCard(pin)` → `choose(每個平台輸入的帳號)`（↔ `back()`）→ `proceed(清單)` → 完成；`resubmit`、`cancel`；`phase` 說現在在哪一步；PIN 等第二次簽章的上限 `IDLE_MS`；送出後比對 |
| `protocol/`（另一個目錄） | 規格裡的算法：base32、題目、日期、場合字串、帳號名稱的格式和平台代號（`username-format.ts`）、宣告碼（整份清單）、匿名編號和 10 個字元的短編號、紀錄規則（不保管狀態的函式 `applyRecord`；流程用它的後半段 `applyList` 算一份清單會發生什麼；規則產生不出來的狀態）、位元組的小工具。`web/` 用 workspace 的方式引用它（`iamreal-protocol/…`），見 `protocol/README.md` |
| `src/certificate.ts`、`src/der.ts` | 讀憑證、照電路的走法預先檢查、選出要用的那一張、驗發證金鑰的章 |
| `src/issuers.ts` | G2、G3 的發證金鑰，WebCrypto 的 RSA 驗章 |
| `src/crl/` | 讀清冊並判斷可不可用、從鏡像找清冊並檢查、樹、建樹的 worker |
| `src/prover/` | Spartan2 與 Circom Worker、電路輸入、證明金鑰的雜湊 |
| `src/api.ts` | 和後端之間的請求，嚴格讀回應 |
| `src/card/` | 卡片的介面、元件的橋接（`hipki.ts`）、假卡片 |
| `src/storage.ts` | 儲存：清冊編號（另一樣是 `src/counts.ts` 的過卡裝置編號） |
| `src/counts.ts` | 使用統計（[使用統計](counts.md)）：停止原因對到哪個代碼、過卡裝置編號和嘗試編號、瀏覽器和系統的類別、送出 |
| `circuits/` | 凍結的 Noir 對照電路，見裡面的 `README.md` |
| `scripts/` | `build-wasm.sh` 建置網頁證明器與見證計算器。`strip-circuit.mjs` 整理凍結 Noir 對照電路的編譯輸出 |
| `test/` | 測試；`test/fixtures/` 是測試金鑰做的憑證、清冊和假伺服器（Node 裡的測試用）；`test/generate/` 從它們產生 `spec/vectors/` 的標準答案（不是測試，`pnpm test` 不跑）；`test/e2e/` 是無頭瀏覽器的測試、假元件、Worker 前面扮演資料網域的小服務（`worker-site.ts`）、量測。無頭瀏覽器的測試引用 `worker/test/` 的測試工具來啟動 Worker |

瀏覽器的程式依賴此程式庫的 `protocol/`、`device-core/prover` 建出的 WASM 和固定版 Circom 產物。Vite、TypeScript、`@types/node` 的版本鎖在根目錄的 `pnpm-lock.yaml`。
