## 頁面需要的標頭

伺服器對 `web/` 的每個檔案（`/proof` 和 `/proof/` 底下，見[網址](urls.md)）送三個標頭（`worker/` 定義在 `worker/src/headers.ts` 的 `proofPageHeaders`，寫進 `worker/site/_headers`，由 Cloudflare 的 Static Assets 直接加在檔案上，不經過 Worker 的程式，見 [Static Assets](../../worker/docs/pages-and-files.md#static-assets)；`worker/` 的測試檢查這份文件 引用的和它一字不差）：下面的 `Content-Security-Policy`、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Opener-Policy: same-origin-allow-popups`。

### `Content-Security-Policy`

頁面自己只連到自己的網域和資料網域（下面），不連到別處（測試實測：頁面和它的 worker 的每個請求都在自己的網域，元件的視窗除外；測試的建置從自己的網域拿清冊，見[資料網域](urls.md#資料網域)）。下面第一份是正式網站送的，第二份是測試網站送的，只差資料網域。這份政策在這之上擋住頁面裡的程式用 `fetch`、圖片、WebSocket、表單、iframe、別的來源的指令碼和 worker 把東西送到別處。

**它擋不住的**（2026-11-16 在 Chrome 157 實測，正式的建置、這份標頭，在頁面裡執行指令碼把字串送到另一個來源）：整頁的導覽（`location.assign("http://別處/?d=…")`）、點擊裡的 `window.open`、WebRTC（`RTCPeerConnection` 的 `iceServers` 指到別處，加上 `webrtc 'block'` 也一樣）都送得出去；`<link rel=preconnect>` 會對別處開連線（沒有資料，但用網域名稱帶資料出去沒有測）。CSP 不管頂層的導覽和 `window.open`，頁面自己就是靠這一點開元件的視窗。因此頁面本身的指令碼仍須信任。見證、證明和建樹各在同一來源的 Worker 執行，PIN 留在過卡流程與元件的橋接。

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https://data.iamreal.tw; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

測試網站（`test.iamreal.tw`）送的只差資料網域，是測試的證明紀錄的那一個：

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https://test-data.iamreal.tw; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

- `'wasm-unsafe-eval'`：瀏覽器編譯證明引擎與見證計算器。
- `worker-src 'self'`：建樹、見證與證明的 Worker 從同一個網域載入。
- `connect-src` 的 `https://data.iamreal.tw`（測試網站是 `https://test-data.iamreal.tw`）：頁面從自己那份證明紀錄的資料網域下載清冊存檔與證明金鑰（ADR-0027，見[資料網域](urls.md#資料網域)）。只多這一個網域；頁面對它只送 `GET`，網址只帶清冊或證明金鑰的檔名，不帶 cookie、`Referer` 或別的東西（`src/api.ts` 的 `dataOriginFetch`）。
- 畫面的樣式是同一個網域的 CSS 檔（`style-src 'self'`）；畫面不用 `style` 屬性，也沒有內嵌的 `<script>`。
- 標題的字型是建置打包進來的檔案，從同一個網域載入（`font-src 'self'`）：`design/fonts/web/` 的源流明體 TW 切片，`src/ui/style.css` 用 `@import` 引用它們的樣式表（`design/fonts/README.md`）。不用 Google Fonts 這類第三方的字型。
- **元件的視窗不需要多開任何東西。** `window.open` 開 `http://localhost:61161/popupForm`（頂層的導覽）和 `postMessage` 都不受 CSP 管；頁面本身不對 `localhost:61161` 發任何請求，那些請求是元件的頁面自己發的。`test/e2e/ui.ts` 在這份標頭之下跑完整條流程，沒有任何違反。

本機 Worker 的畫面測試核對測試網站的標頭。獨立的假卡出證測試由本機小服務提供正式網站的 CSP。兩套都檢查 CSP 錯誤。

### `Cross-Origin-Opener-Policy: same-origin-allow-popups`

別的網站用 `window.open` 開這一頁時，沒有這個標頭的話，開啟者手上一直留著這一頁的參照：它能把整個分頁換成別的網址（例如長得一樣的假頁面），也能用元件視窗的名稱把那個視窗導到別處。這個值讓這一頁和開它的頁面分開（這一頁的 `window.opener` 是 `null`，開啟者手上的參照變成已關閉），而這一頁自己開的視窗（元件的）照樣有開啟者，元件的回應送得回來。瀏覽器版使用一個執行緒，所以不設跨來源隔離。

`test/e2e/ui.ts` 在無頭的 Chrome、假元件之下檢查：讓另一個來源的頁面用 `window.open` 開這一頁，`window.opener` 是 `null`、開啟者手上的參照是關閉的；這一頁讀卡時，開啟者用元件視窗的名稱 `window.open` 別的網址，元件的視窗不受影響、讀卡照常完成；開啟者改 `w.location`，這一頁不動。真的元件之下、Edge、Firefox、Safari 沒有測過。
