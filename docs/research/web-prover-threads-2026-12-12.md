# 網頁版 Spartan2 多執行緒研究（2026-12-12）

## 結論與數字

維護者於 2026-12-12 決定先不做網頁證明本體的多執行緒。第一輪量到約 6 秒的改善，維護者判斷這點效益不足以抵銷新增的 WASM 建置與跨來源隔離標頭的複雜度。

M1 Max 的第一輪假卡量測中，2 條執行緒讓第 5 步的 G2 從 **25.04 降到 19.17 秒**，G3 從 **30.51 降到 24.23 秒**，各省約 **6 秒**（23% 與 21%）。兩代的見證時間各維持約 6.9、10.9 秒，省下的是 Spartan2 出證時間。4 條也有改善，8 條的兩次結果接近原本的單執行緒。這輪的一分鐘負載約 10.8–66.7，執行緒數的相對表現可能受 CPU 爭用影響。 [重跑指令](scratch/web-prover-threads/README.md) · [原始逐筆結果](scratch/web-prover-threads/measurements.jsonl)

Chrome 158 的假元件實測顯示，標準的 `COOP: same-origin` 加 `COEP: require-corp` 或 `credentialless` 會切斷讀卡視窗。依真元件記載的視窗通訊方式，預期也會失敗。Chrome 158 以原有 `COOP: same-origin-allow-popups` 配 `Document-Isolation-Policy: isolate-and-credentialless`，能同時取得共享記憶體、完成假元件讀卡和簽章，並切斷外站開啟者的參照。Firefox 160 在相同 DIP 設定下仍無隔離。若日後重新評估，可把 DIP 限於過卡頁及其 Worker，並保留非隔離的單執行緒 WASI 路徑。真 HiPKI 在這組標頭下的行為仍須實機確認。

下面是 Chrome 158 主矩陣，每格兩次，秒數為中位數（最小–最大）。第 5 步為同一次的見證和證明時間相加。最後一欄各取兩次最高值，單位為 GiB。原有 WASI 版用現行標頭，共享版用標準隔離標頭。20 份證明全部通過原有驗證器。

| 代別 | 建置、執行緒數 | 見證（秒） | 證明（秒） | 第 5 步（秒） | Chrome RSS ／出證 WASM 線性記憶體 |
|---|---|---:|---:|---:|---:|
| G2 | WASI，1 | 6.93（6.88–6.98） | 18.12（17.88–18.36） | 25.04（24.75–25.33） | 3.57 / 2.46 |
| G2 | 共享，1 | 6.89（6.86–6.93） | 18.10（17.98–18.22） | 25.00（24.91–25.08） | 3.55 / 2.46 |
| G2 | 共享，2 | 6.83（6.80–6.86） | 12.34（12.25–12.43） | 19.17（19.05–19.29） | 3.56 / 2.46 |
| G2 | 共享，4 | 6.89（6.88–6.89） | 13.18（13.00–13.36） | 20.06（19.89–20.24） | 3.57 / 2.47 |
| G2 | 共享，8 | 6.86（6.83–6.89） | 17.32（17.24–17.41） | 24.18（24.06–24.29） | 3.58 / 2.48 |
| G3 | WASI，1 | 11.03（11.01–11.04） | 19.49（19.08–19.90） | 30.51（30.12–30.90） | 3.76 / 2.57 |
| G3 | 共享，1 | 10.94（10.92–10.95） | 19.16（19.12–19.19） | 30.10（30.04–30.15） | 3.75 / 2.57 |
| G3 | 共享，2 | 10.90（10.85–10.95） | 13.33（13.29–13.37） | 24.23（24.13–24.32） | 3.73 / 2.57 |
| G3 | 共享，4 | 10.97（10.94–11.01） | 13.76（13.72–13.80） | 24.73（24.66–24.80） | 3.74 / 2.58 |
| G3 | 共享，8 | 11.20（10.94–11.45） | 19.20（19.20–19.20） | 30.40（30.15–30.65） | 3.75 / 2.58 |

共享版的 2 條執行緒同樣比共享版的 1 條快，證明本體中位數由 G2 18.10 降到 12.34 秒，G3 19.16 降到 13.33 秒。兩代各增加約 2 MiB WASM 線性記憶體。瀏覽器 RSS 取樣最高值約 3.56／3.73 GiB，與基準同量級。8 條的池啟動時間波動較大，G3 有一次約 1.64 秒。試跑前後的一分鐘負載約 10.8–66.7，機器同時有其他工作。這批資料無法確定在低負載下幾條執行緒最快。 [原始逐筆結果](scratch/web-prover-threads/measurements.jsonl)

另在 DIP 標頭下跑 4 條執行緒，G2／G3 證明本體各為 13.33／13.46 秒，兩份都驗過。Chrome DevTools 記錄證明期間 renderer 累計耗用 30.19／33.15 CPU 秒，分別約為牆鐘時間的 2.3／2.5 倍。這確認有同時運算。這兩次的系統負載高，另列於原始資料。 [DIP 與 CPU 取樣程式](scratch/web-prover-threads/run.ts) · [原始逐筆結果](scratch/web-prover-threads/measurements.jsonl)

第 5 步的結果不含下載、驗金鑰、建樹與送出。在同日近 34 萬筆假序號的樣本，單執行緒建樹就用約一分鐘。若要改善第 2 步，仍應追蹤已另外研究的多 Worker 建樹和金鑰載入。 [同日建樹研究](https://github.com/iamreal-tw/iamreal/blob/2c709817/docs/research/browser-tree-build-2026-12-12.md)

## 當初怎麼開，為什麼關掉

- **2026-11-16，UltraHonk 用的是 DIP。** `0e2a8e87` 的 `test:e2e` 對 `G3-dip` 等案例送 `Document-Isolation-Policy: isolate-and-credentialless`，對 `G3-none` 等案例省略。bb.js 根據 `crossOriginIsolated` 和 `SharedArrayBuffer` 選執行緒數。Chrome 157 的舊量測中，G3 第一次算證明從 9.3 秒降到 2.9 秒（8 條）或 3.2 秒（10 條），G2 從 8.0 降到 2.4 秒（8 條），包含 Noir 見證。當天 `61b93984` 讓 Go 後端送 DIP，`98d55869` 記載 Chrome 157 用本機 Go 服務搭真元件成功來回一次 `CheckEnvir`。這筆歷史結果只有環境檢查。 [舊量測](../../web/docs/timings.md) · [原始引擎測試](https://github.com/iamreal-tw/iamreal/commit/0e2a8e87) · [Go 標頭](https://github.com/iamreal-tw/iamreal/blob/61b93984/server/headers.go) · [當時的本機記錄](https://github.com/iamreal-tw/iamreal/blob/98d55869/web/README.md#在本機用真卡片過卡)
- **現行 COOP 保留的是讀卡視窗。** 同日 `0482c8c8` 加上 `Cross-Origin-Opener-Policy: same-origin-allow-popups` 和每窗 128 位元亂數名稱。它切斷外站用 `window.open` 開過卡頁後留下的參照，保留過卡頁自己打開的 HiPKI 視窗。舊版文檔明寫用 DIP 取得隔離，同時留住元件的 `window.opener`。11 月 20 日 [#68](https://github.com/iamreal-tw/iamreal/issues/68) 把這組標頭帶到 Worker 與 Static Assets，隔天 [#69](https://github.com/iamreal-tw/iamreal/issues/69) 調整兩站 CSP 的資料網域並更新測試。現行 COOP 那一行的 `git blame` 指到 `b8444767`。ADR-0004、ADR-0034 記錄本機元件的角色，ADR-0027 規定跨來源取清冊，ADR-0012 記錄證明系統的更換，標頭選擇的理由見當時的提交及頁面文件。 [最初的開啟者保護](https://github.com/iamreal-tw/iamreal/commit/0482c8c8) · [Worker 靜態檔](https://github.com/iamreal-tw/iamreal/commit/bed7501f) · [現行 COOP 來源](https://github.com/iamreal-tw/iamreal/commit/b8444767) · [ADR-0004](../adr/0004-scoped-ids-and-proofs-are-public.md) · [ADR-0034](../adr/0034-apps-share-a-rust-device-core.md) · [ADR-0027](../adr/0027-public-files-on-data-subdomain.md) · [ADR-0012](../adr/0012-write-circuits-in-circom-on-spartan2.md)
- **2026-12-09，Spartan2 原型進入網頁用的建置時移除 DIP。** [#1323](https://github.com/iamreal-tw/iamreal/issues/1323) 的 `25c72078` 同時從 `proofPageHeaders`、產生的 `_headers` 和 e2e 的設定拿掉 DIP。該提交的 `page-headers.md` 給的理由是「瀏覽器版使用一個執行緒，所以不設跨來源隔離」。引擎、測試站及外站開啟案例改驗 `crossOriginIsolated === false`。後續同一票的 `f81f8e18` 又在引擎測試加上 `mode.threads === 1`，整組網頁變更於 12 月 10 日由 [#1354](https://github.com/iamreal-tw/iamreal/pull/1354) 合進遷移分支。`worker/docs/pages-and-files.md` 裡仍有一次較早部署看到 DIP 的記錄，現行標頭以程式和產生的檔案為準。 [移除 DIP 的差異](https://github.com/iamreal-tw/iamreal/commit/25c72078) · [執行緒測試差異](https://github.com/iamreal-tw/iamreal/commit/f81f8e18) · [正式標頭](../../worker/src/headers.ts#L114-L130) · [引擎檢查](../../web/test/e2e/run.ts#L238-L242) · [外站開啟檢查](../../web/test/e2e/sections/opened-by-another-site.ts#L57-L111) · [部署記錄](../../worker/docs/pages-and-files.md#static-assets)

## 瀏覽器標頭與資源

**實測。** 無頭 Chrome 158.0.8127.108，在 loopback 的三個來源送同一份過卡 CSP（以本機資料來源取代正式網域）。用現有 `HipkiCard` 接現有 `FakeComponent`，讀取假憑證、以假卡簽章並核對 RSA 簽章。用另一個來源的視窗開啟過卡頁，重現 `opened-by-another-site.ts` 的 opener、導覽和依視窗名稱開啟的檢查。對照清冊索引、清冊檔、由同來源 module Worker 下載的證明金鑰、實際的同來源 WOFF2 切片。隔離時把 shared `WebAssembly.Memory` 交給該 Worker，等它用 Atomics 寫回。資料和金鑰伺服器回固定的測試內容，測試讀檔政策和傳輸條件。 [標頭試作](scratch/web-prover-threads/isolation-browser.mjs) · [產品元件橋接](../../web/src/card/hipki.ts) · [既有假元件](../../web/test/e2e/fake-component.ts) · [既有外站案例](../../web/test/e2e/sections/opened-by-another-site.ts)

| 過卡頁標頭 | 頁面和 Worker 隔離／共享記憶體 | 假元件讀卡和簽章 | 跨來源 no-CORS、沒有 CORP |
|---|---|---|---|
| 現行 COOP `same-origin-allow-popups` | 否 | 通過 | 載入，帶測試 cookie |
| 現行 COOP + COEP `require-corp` | 否 | 通過 | 擋下 |
| 現行 COOP + COEP `credentialless` | 否 | 通過 | 載入，省略 cookie |
| COOP `same-origin` + COEP `require-corp` | 是 | 通訊失敗 | 擋下 |
| COOP `same-origin` + COEP `credentialless` | 是 | 通訊失敗 | 載入，省略 cookie |
| 現行 COOP + DIP `isolate-and-credentialless` | 是 | 通過 | 載入，省略 cookie |

六組的外站持有的 `WindowProxy` 都回報已關閉，過卡頁的 `window.opener` 都是 `null`。保留元件通訊的四組中，外站知道元件視窗的亂數名稱後也只能開出新視窗，原來的假元件照常回答。兩組 `COOP: same-origin` 的橋接都回 `component_unreachable`，假元件收到的讀卡／簽章操作是零。六組都能讀帶 CORS 的清冊和金鑰、載入同來源字型，且沒有讀到缺少 CORS 的跨來源回應。給 no-CORS 資源加 `Cross-Origin-Resource-Policy: cross-origin` 後，六組都能載入。`require-corp` 擋的是回應。在收到回應前，測試伺服器仍收到請求與測試 cookie。這些結果擴充同日另一份研究的合成視窗測試，覆蓋真實橋接程式以及讀取、簽章、外站開啟。 [標頭試作](scratch/web-prover-threads/isolation-browser.mjs) · [同日建樹研究](https://github.com/iamreal-tw/iamreal/blob/research/browser-tree-build/docs/research/browser-tree-build-2026-12-12.md#跨來源隔離和元件)

**Firefox 對照。** 無頭 Firefox 160.0 的預設設定下，兩組 `COOP: same-origin` 配 `require-corp` 或 `credentialless` 都讓頁面和 Worker 隔離，共享的 WASM 記憶體可由 Worker 寫回。現行 COOP 與現行 COOP 加 DIP 都沒有隔離。Firefox 的 DIP 案例也照原樣送測試 cookie，行為與現行標頭相同。四組都讀得到有 CORS 的清冊和金鑰、載入同來源字型。Firefox 這輪只驗隔離和資源，元件視窗與外站開啟只在 Chrome 測。Safari 未測。重跑用 Node 22 執行試作檔，設定 `FIREFOX` 為 Firefox 執行檔路徑可切到這組探測。 [瀏覽器試作](scratch/web-prover-threads/isolation-browser.mjs)

**規格與程式推論。**

- **HiPKI。** 既有元件文件記錄它提供 `/popupForm`，視窗靠 `opener.postMessage` 回報就緒、接收請求，再回傳結果。依 HTML 的 COOP 開啟規則，`same-origin` 會把跨來源且無相配政策的元件視窗放進不同的 browsing context group。COEP `credentialless` 只改跨來源 no-CORS 資源的憑據處理，無法把切斷的視窗參照接回。公開文件也記載元件沒有 CORS，所以改成跨來源 `fetch` 讀取回應仍不可行，給證明頁或資料網域加 CORP 也無法修復這個通訊。支援 DIP 的瀏覽器可由文件層取得隔離，維持 `same-origin-allow-popups` 的視窗政策。 [HTML COOP](https://html.spec.whatwg.org/multipage/browsers.html#cross-origin-opener-policies) · [HTML COEP](https://html.spec.whatwg.org/multipage/browsers.html#coep) · [Chrome DIP 文件](https://developer.chrome.com/blog/document-isolation-policy) · [元件通訊文件](../../web/docs/component-bridge.md)
- **清冊與證明金鑰。** 清冊走資料網域，正式建置使用 `data.iamreal.tw`，測試網站使用 `test-data.iamreal.tw`。#1412 為證明金鑰接上獨立網域，正式建置使用 `keys.iamreal.tw`，測試網站使用 `test-keys.iamreal.tw`。本機真卡片建置從同來源讀清冊與金鑰，金鑰由本機 Worker 從 `test-keys.iamreal.tw` 轉送。跨來源 GET 使用 `mode: "cors"`、`credentials: "omit"`、`referrerPolicy: "no-referrer"`。清冊的 CORS 允許任意來源讀取，金鑰網域只允許對應網站來源的 GET。過卡頁的 CSP `connect-src` 已列入各環境的資料和金鑰網域。只靠 CORP 放行的 no-CORS 回應會是 opaque，頁面仍需用 CORS 讀取檔案並核對。這輪實測用 loopback 替身，這些網域和政策按 #1412 的建置與規格記錄。 [#1412](https://github.com/iamreal-tw/iamreal/pull/1412) · [各環境來源](https://github.com/iamreal-tw/iamreal/blob/56abea9b/web/docs/urls.md) · [公開檔案規格](https://github.com/iamreal-tw/iamreal/blob/56abea9b/docs/api/card-proof/public-files.md) · [CSP](https://github.com/iamreal-tw/iamreal/blob/56abea9b/worker/src/headers.ts#L125-L129) · [Fetch CORS 與 CORP](https://fetch.spec.whatwg.org/#http-cors-protocol)
- **字型、腳本與其他頁面。** 字型、腳本、Worker、WASM、CSS、圖片都在同來源。現有 `font-src 'self'` 可保留。新增跨來源字型時，須同時擴 CSP 和讓字型服務允許 CORS，因為 CSS 字型下載本身用 CORS。其他跨來源 no-CORS 子資源在 `require-corp` 下需要允許的 CORP 或改為 CORS，`credentialless` 允許省略憑據的跨來源 no-CORS 子資源，兩者仍受 CSP 約束。Threads 預覽是另開分頁；若把隔離標頭擴到訪客頁，島民證明及查詢頁另有 Threads iframe，須另外驗證，Chrome 的 `credentialless` iframe 屬性也有自己的行為。 [頁面標頭](../../web/docs/page-headers.md) · [CSS Fonts 字型下載](https://drafts.csswg.org/css-fonts/#font-fetching-requirements) · [Threads 預覽](../../web/docs/profile-preview.md) · [Threads iframe](../../worker/src/pages/proof.ts#L44) · [Chrome credentialless iframe 文件](https://developer.chrome.com/blog/iframe-credentialless)

**待維護者用真卡確認。** 本研究全程使用現有的假元件，未向真元件送出請求。本機測試互動和部署過的 HTTPS 站連到 loopback 仍有差異。若要把 DIP 恢復到過卡頁，維護者要在測試站用實際 HiPKI 版本確認開窗、讀取、兩次簽章及關窗重試，並從別的網站開過卡頁完成一次。使用沒有 DIP 的瀏覽器，驗證單執行緒流程也能完成。2026-11-16 的 `CheckEnvir` 記錄只覆蓋 Chrome 與本機來源。部署前另外核對正式樣式的 `/proof`、Worker、清冊和金鑰在瀏覽器拿到的實際回應標頭。 [舊版真元件記錄](https://github.com/iamreal-tw/iamreal/blob/98d55869/web/README.md#在本機用真卡片過卡) · [目前已知範圍](../../web/docs/known-limits.md)

## 原型與量測方法

在 `79764950` 上，用 Apple M1 Max（8 個效能核心、2 個節能核心、64 GiB）、macOS 27.2.1、無頭 Chrome 158.0.8127.108、Node.js 22.23.4。以 `fixture.py` 從公開向量生成 G2/G3 的 `leaf` 樣本。試跑前比對證明金鑰、見證 WASM、JS calculator 的 SHA-256。每次開新的瀏覽器行程，見證 Worker 回傳後關閉才呼叫證明 Worker。原有驗證器用規格的驗證金鑰雜湊載入金鑰，檢查瀏覽器回傳的證明和預期公開值。每筆原始資料包含試跑前後一分鐘負載。負載會影響單次結果，同份共享版的 1／2／4／8 條執行緒可直接對照。若和原有 WASI 版比，還包含 Rust 版本、WASM 目標、配置器與宿主介接差異。 [公開測試資料](../../circuits/card-proof/fixture.py) · [量測程式](scratch/web-prover-threads/run.ts) · [驗證器](../../verifier/spartan-verify/src/main.rs) · [規格](../../spec/proof-verification.md)

`0` 是原有非隔離的 WASI 單執行緒 reactor。共享版沿用 `browser-proof.rs`、`assignment.rs` 和鎖定的 Spartan2。它把主證明 Worker 當作 Rayon 第 0 條執行緒，開 `N−1` 個同來源 Web Workers 執行其他 Rayon 工作。每個 Worker 實例化同一份已編譯模組，使用同一個 `WebAssembly.Memory`，由 wasm-bindgen 初始化各自的 WASM 堆疊和 thread-local storage。Rust 用 release/acquire 將 Rayon 的啟動資料交給各 Worker，完成即關閉全部 Worker。共享版透過同版本 Spartan2 的 `getrandom` 瀏覽器後端向 Web Crypto 取亂數，WASI 基準由原來的 `random_get` 呼叫 Web Crypto。 [Rust 出證入口](../../device-core/prover/src/proof/assignment.rs) · [試作建置](scratch/web-prover-threads/build.sh) · [執行緒池](scratch/web-prover-threads/thread-pool.rs) · [Worker](scratch/web-prover-threads/proof-worker.js)

見證時間含 `calculateBinWitness(input, 1)` 的輸入處理、電路求值和取出見證，排除下載、實例化與事後見證雜湊。證明時間從 Rust 出證呼叫到回傳，含元素解碼、公開輸入比對、證明金鑰的 bincode 反序列化及 Spartan2 的準備、出證和序列化。瀏覽器獨立計時編譯與初始化、開池、讀取金鑰，表中第 5 步時間為每次見證秒數與證明秒數相加。為比較兩種 reactor 的 CPU 成本，量測以 loopback 傳送已核對雜湊的未壓縮金鑰，正式路徑另包含串流解壓、寫入及 SHA-256。驗證時間也另外排除。 [見證 Worker](scratch/web-prover-threads/witness-worker.js) · [出證 Worker](scratch/web-prover-threads/proof-worker.js) · [正式金鑰下載](../../web/src/prover/proof-worker.ts)

Chrome 行程樹的 RSS 約每 100 ms 取樣一次，報最高值。它包含瀏覽器固定開銷，共享實體頁在不同程序可能重複計入，取樣也可能漏掉瞬間尖峰。證明呼叫完成時另記單調成長的 WASM 線性記憶體長度，同一份共享記憶體只計一次。這兩種實測值的範圍不同。 [取樣程式](scratch/web-prover-threads/run.ts)

## 補測方法與比較界線

低負載補測未執行。原訂每 15 秒讀取 `uptime`，等一分鐘負載連續三分鐘低於 3 才開始。等待超過五小時，只有一筆讀到 2.83，下一筆就回升到 3.60。維護者決定暫緩後停止等待。報告保留第一輪的瀏覽器數字，沒有低負載的 6 執行緒樣本，也沒有原生 Rayon 1／2／4／6 條執行緒的出證秒數。現有數字不足以量化 CPU 爭用、瀏覽器實作和演算法各自的影響。 [第一輪逐筆結果](scratch/web-prover-threads/measurements.jsonl) · [原生執行緒池](../../device-core/prover/src/proof.rs)

同一個證明內本來有序列工作。金鑰由單次 bincode 反序列化，sumcheck 每輪要根據前一輪的 transcript 取下一個 challenge。釘住的 Spartan2 在已進入 Rayon 執行緒時，`zk_sumcheck.rs` 的 `par_for` 也走序列迴圈，其他段落則用 `rayon::join` 或平行迭代。這些是兩版共用的實作限制。要拆解瀏覽器端的記憶體頻寬、配置器和同步成本，需要另外量各段及硬體計數器。 [共用出證實作](../../device-core/prover/src/proof/assignment.rs) · [Spartan2 的 sumcheck 一輪](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_sumcheck.rs#L520-L580) · [平行分支](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_sumcheck.rs#L69-L105)

## 工具鏈、重建與退回路徑

- **共享版建置。** 這次用 Rust nightly-2026-11-14（`rustc 1.102.0-nightly`，`5f4effd57`）、`rust-src`、`-Zbuild-std=std,panic_abort`、`wasm32-unknown-unknown` 及 `+atomics,+bulk-memory,+mutable-globals`。連結器指定 shared/imported memory、4 GiB 上限，並匯出 heap 與 TLS 符號。用鎖檔原有的 `wasm-bindgen` 0.2.122，配同版 CLI 將 Rust 輸出轉成瀏覽器 WASM 及 JS。最小連結對照中，Rust 1.99.1 和該 nightly 自帶的 `wasm32-unknown-unknown` 標準函式庫，都因缺少 atomics 或 bulk-memory 而被 `rust-lld --shared-memory` 拒絕。這條工具鏈要連標準函式庫一起建。Rust 1.99.1 也列有 `wasm32-wasip1-threads`，這台未安裝該 target 的 sysroot。若改走這條路，須驗證瀏覽器端的 WASI threads 宿主、記憶體上限及出證。 [建置命令](scratch/web-prover-threads/build.sh) · [Rust WASI threads 目標](https://doc.rust-lang.org/rustc/platform-support/wasm32-wasip1-threads.html) · [wasm-bindgen 的 TLS 與堆疊](https://github.com/wasm-bindgen/wasm-bindgen/blob/0.2.122/crates/cli-support/src/transforms/threads/mod.rs)
- **固定雜湊。** Circom 的 R1CS、兩代見證 WASM、證明及驗證金鑰都沿用原件。現行 `web/scripts/build-wasm.sh` 比對 circom 產物、calculator 後才編 WASI reactor。Vite 在建置時對生成的 reactor 取 SHA-256，前端在 `WebAssembly.compile` 前核對。上線時須固定共享版的 Rust 與 CLI 版本、鎖檔、目標、旗標及轉換次序，為兩種 reactor 各自建立核對入口，在 CI 用乾淨目錄重建、比對 WASM 及 JS，並擴充過卡靜態檔的 Worker／WASM 清單。電路和金鑰各自照 ADR-0038 重建並比對。 [網頁建置](../../web/scripts/build-wasm.sh) · [Vite 產生雜湊](../../web/vite.config.ts#L148) · [下載核對](../../web/src/prover/engine.ts#L19-L30) · [部署資產檢查](../../worker/scripts/proof-page.ts#L94-L111) · [ADR-0038](../adr/0038-circuit-source-in-this-repository.md)
- **退回條件。** 多執行緒由 `crossOriginIsolated` 和實際跨 Worker 共用模組、記憶體的啟動檢查共同決定。若能力不全，或預先啟動失敗，在下載大金鑰、開始證明前選用現有單執行緒 WASI。現有 reactor 可繼續建樹、讀取證明公開值，並作為出證退回路徑。共享版匯入的必須是共享記憶體。保留兩份出證 WASM 可涵蓋不支援共享 WASM 的瀏覽器。選定後只使用該種證明模組，對同一份金鑰保留現行檢查。依裝置可用核心數及實測的記憶體能力決定執行緒數。正式整合時要測強制退回、初始化失敗、取消、重試和 Worker 退出。 [現行 Worker 生命週期](../../web/src/prover/worker-call.ts) · [現行 reactor 用途](../../web/src/prover/engine.ts) · [WebAssembly 共享記憶體型別](https://webassembly.github.io/threads/core/syntax/types.html#memory-types)

Chrome 158 在本機未隔離頁面中，也能把同一個共享版留在單一 Worker 裡跑 1 條執行緒。G2 證明本體 18.72 秒，驗證通過。這表示該瀏覽器可用同一個證明 WASM 覆蓋兩種模式。跨 Worker 傳送共享記憶體仍受隔離條件約束。其他引擎和裝置的支援，以及現有建樹／讀公開值的 WASI 路徑，也會影響要保留幾份。兩份證明 WASM 可共用相同的金鑰與見證，不增加一份大型金鑰。 [非隔離對照](scratch/web-prover-threads/measurements.jsonl) · [現行 reactor 用途](../../web/src/prover/engine.ts)

在釘住的版本下，此次共享產物 WASM 為 921,639 B，配套的 JS 為 11,234 B，WASI 基準試作用的 WASM 為 821,079 B。共享檔的 SHA-256 為 `06b1db02406a5b3a73867873c097dc0e56d56b1f14dc7804590b48ce4fc0df62`，配套 JS 為 `9e475d033f3ab784600f82cb53c466fc99c20ed04db4cbd6329157f04068613f`。以相同工具鏈在原建置快取中重編試作、重新連結及轉換，兩個檔案各自逐位元組相同。將同一連結產物在另一個目錄轉換也相同。乾淨環境全量重建及跨平台比對仍待驗。 [試作建置](scratch/web-prover-threads/build.sh)

## 見證可另外加速的範圍

用 `getSharedRWMemoryStart()` 讀出同一個 WASM 暫存區的位置，逐元素用 `Uint32Array.set` 取代每個 32 位元字一次的 JS→WASM 呼叫。各代各跑一次，G2 取出見證從約 0.30 秒降到 0.08 秒，G3 從 0.34 降到 0.09 秒。見證 SHA-256 各代分別相同，兩筆試作證明均通過既有驗證器。這是可獨立做的小幅改善，電路求值仍各約 6.6、10.6 秒。 [見證 Worker](scratch/web-prover-threads/witness-worker.js)

**現成工具的限制，已用最小電路重現。** 瀏覽器用釘在 `ad44e915` 的 circom 2.2.3 直接產生的 WASM。它使用自有的線性記憶體，餵完輸入後在同一個執行緒依序呼叫子元件。產出器裡名為 `sharedRWMemory` 的區域是 JS 與 WASM 讀寫單一體元素的暫存區。Rust 證明器的共享記憶體和 Rayon 池不會改變見證 WASM 的執行方式。用同一支編譯器在兩個獨立子元件上各加 `parallel`，實測 R1CS 和 WASM 逐位元組相同，C++ 產物新增兩次 `std::thread` 呼叫及同步程式。現成的 circom `parallel` 路徑只作用於 C++ 見證產生器。 [見證 Worker](../../web/src/prover/witness-worker.ts) · [WASM 記憶體產出器](https://github.com/iden3/circom/blob/ad44e915a12bb047b05745c2884aad9cc8326bc6/code_producers/src/wasm_elements/wasm_code_generator.rs#L637-L657) · [WASM 子元件呼叫](https://github.com/iden3/circom/blob/ad44e915a12bb047b05745c2884aad9cc8326bc6/compiler/src/intermediate_representation/store_bucket.rs#L390-L427) · [C++ 開執行緒](https://github.com/iden3/circom/blob/ad44e915a12bb047b05745c2884aad9cc8326bc6/compiler/src/intermediate_representation/store_bucket.rs#L685-L701) · [circom 文件](https://github.com/iden3/circom/blob/ad44e915a12bb047b05745c2884aad9cc8326bc6/mkdocs/docs/circom-language/templates-and-components.md#L160-L181) · [最小電路重現](scratch/web-prover-threads/witness-parallel-check.sh)

**可平行的範圍，依電路資料依賴判斷。** 清冊缺席路徑和匿名編號雜湊各自只讀原始輸入，可以和憑證檢查同時做。卡片對場合字串及宣告碼的兩份驗簽，都要等憑證解出的卡片 RSA 模數，拿到模數後兩份可同時做。清冊缺席路徑每一層的 `node[d]` 依賴下一層，憑證的 SHA-256 也要依序把每個區塊的狀態交給下一塊。這些依賴限制在單一見證裡切工作的粒度。這是電路的資料依賴，沒有由此估算秒數。 [過卡電路](../../circuits/card-proof/card.circom#L59-L83) · [DER 與 RSA](../../circuits/card-proof/certificate.circom) · [清冊路徑](../../circuits/card-proof/revocation.circom#L44-L75) · [釘住的 SHA-256 子元件](https://www.npmjs.com/package/@zk-email/circuits/v/6.3.4)

**後續研究由 #1423 追蹤。** 釘住的兩份見證 WASM 都有函式名稱區段，可用 Chrome DevTools 對見證 Worker 取樣，分別看餵最後一個輸入時的 `setInputSignal` 呼叫樹和輸出見證的分配／複製。先排出 RSA／SHA-256／清冊雜湊各自用掉的秒數，再決定要試同一 R1CS 的 C++→WASM 執行緒後端、另一個相容的見證執行器，或改善 WASM 與 JS 的資料傳輸。C++→WASM 仍需對應的 pthread、共用記憶體與瀏覽器 Worker 支援，還要量額外的 WASM 大小與記憶體，這輪只確認了 C++ 產出器有平行程式。任何替代方案都應和現在的生成器逐個比較見證元素及公開輸入順序，再用同一固定金鑰與現有驗證器驗證，並保留既有的逐案對照。調整 `calculateBinWitness` 的第二個參數會切換 sanity check。它是檢查旗標，應保留目前的設定。 [#1423](https://github.com/iamreal-tw/iamreal/issues/1423) · [輸入與輸出迴圈](https://github.com/iden3/circom/blob/ad44e915a12bb047b05745c2884aad9cc8326bc6/code_producers/src/wasm_elements/common/witness_calculator.js#L131-L209) · [C++ pthread 介接文件](https://emscripten.org/docs/porting/pthreads.html) · [重建與對照](../../circuits/card-proof/README.md)
