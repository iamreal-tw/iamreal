# 設計師後台的 Playwright Test 試行

2026-12-14 · [#1633](https://github.com/iamreal-tw/iamreal/issues/1633) · 對照組用 [#1626 的 `1bd7c220`](https://github.com/iamreal-tw/iamreal/commit/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7)，Playwright Test 用 [1.65.2](scratch/playwright-trial/pnpm-lock.yaml)。

## 建議先不遷移

保留 #1626 的修正。這段試行兩邊都通過，沒有量到換工具能提高首次通過率。Playwright 的動作紀錄方便回看失敗前的順序，但要保留真正的背景分頁、原本的 Tab 行為和全頁截圖，仍得處理 Chromium 的細節。這次需要借用原啟動程式，維護負擔會同時落在兩邊。若日後常有跨步驟問題，先用同一片段評估保留失敗 trace 的收益，再決定是否只遷後台。沒有證據支持全面遷移。

### 比較範圍

[重跑說明](scratch/playwright-trial/README.md) · [CDP](scratch/playwright-trial/cdp.mjs) · [Playwright Test](scratch/playwright-trial/upload.spec.mjs) · [共同斷言](scratch/playwright-trial/checks.mjs)

在 macOS 使用 Node.js 22.23.4 與同一支 Chrome 158.0.8127.108。應用程式取自 [`8d7e672c`](https://github.com/iamreal-tw/iamreal/commit/8d7e672c53c6a17dcf666032bd11f82dcf08ffa6)，[截圖清單工具](../../web/test/screen-list.ts)和 Studio 產品程式在這兩個提交間相同。對照組從 Git 取出 #1626 的 CDP 和 Studio 輔助程式。兩邊用[同一份啟動參數](scratch/playwright-trial/checks.mjs)、測試用 Studio、固定時鐘和六張假圖。每次開新的 Chrome，Playwright Test 透過 `connectOverCDP` 連進預設 context，指定 `noDefaults: true`。

把 [#1626 上傳佇列](https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-upload.ts#L83-L96)與[對比頁的分頁切換][tabs]放在同一個測例。從選檔欄位出發，最多送 12 次 Tab 到第二列的確認轉檔。開第二個 Studio 分頁，驗證原頁確實變為 `hidden` 才切回。第二頁保持開啟。每次改寬都等字型、可見縮圖、前景版面和兩次動畫回呼，確認整頁和每一列都不會橫向捲動。

三寬截圖前後、回到 1440 送出 Enter 前和按完後都檢查實際焦點、可見矩形、`:focus-visible` 及外框。只按一次 Enter，第二列的核取方塊須勾選、有焦點，沒有發出上傳。核對 [Studio 截圖清單](../../design/screens/README.md) 中的三個檔名、PNG 首尾、寬高、還原後的視窗和捲動位置。試行不覆寫正式截圖，也沒有取代原有全清單檢查。

範圍止於確認轉檔。沒有測試實際換圖或兩頁存檔衝突，也不涉及過卡、HiPKI 跨來源視窗、連線範圍或快取測試。這些都保留現有路徑。

### 首次通過與耗時

[逐輪紀錄](scratch/playwright-trial/runs.jsonl)由[主程序](scratch/playwright-trial/run.mjs)寫出。採用審查修正後完整重跑的一批，沒有挑選輪次。兩邊交替先後，各跑 10 次，無整案重試。CDP 原有的截圖逾時重送未觸發。一般輪都沒錄 trace，負向例另算。

| 方式 | 首次通過 | 程序中位數（範圍，ms） | 互動中位數（範圍，ms） |
|---|---:|---:|---:|
| #1626 CDP | 10/10 | 2,490（2,396–2,683） | 509（485–537） |
| Playwright Test | 10/10 | 8,459（8,160–9,040） | 529（494–625） |

程序時間從各自啟動 Node 到結束，含新開 Chrome 和清理，不含兩邊共用的 Studio 建置、註冊和製圖。互動從六列檢查完成後開始，到核對截圖清單結束。兩個中位數的差距分別是 5,969 ms 和 20 ms。主要差距在互動以外，這次沒有細分 CLI 啟動、連線、準備與清理。兩邊都沒碰到自然失焦或截圖逾時，10 輪不足以排除偶發失敗。

每次的視窗高 900，完整圖片為 1024×1706、1440×1590、1920×1567。比較每次的 CSS 字型設定（18px，字型串列從 PingFang TC 開始）、載入字型清單和版面，結果一致。60 張 PNG 依寬度各只有一種 SHA-256。這只代表本機相同，未測 Linux。

預跑時 Playwright 把傳給 `waitForFunction` 的字串當作動態程式，Studio 的內容安全政策拒絕了它，留下 `EvalError: Evaluating a string as JavaScript violates … Content Security Policy`。改傳[函式](scratch/playwright-trial/checks.mjs)後通過。沒有放寬頁面政策。預跑與以下受控故障均不列入 10 輪。

### 相同失焦，兩份診斷

另在 1024 截完、視窗恢復後刻意執行 `document.activeElement.blur()`。兩邊都在原按鈕的焦點檢查失敗，沒有送 Enter。以下是同一組[負向例](scratch/playwright-trial/runs.jsonl)的節錄。用判讀所需的步驟比較，沒有替人看紀錄的時間計秒。

**CDP**　整個程序 7,174 ms。只讀一行就能分辨頁面仍在前景、焦點落到 body。看不到哪個動作先移走焦點。

```text
timed out waiting for 1024: after screenshot on .upload-queue > li:nth-child(2) [data-confirm-conversion]
viewport=[1024,900] visibility=visible hasFocus=true
activeElement.tag=BODY outlineStyle=none focusVisible=false
```

**Playwright Test**　整個程序 13,454 ms。在切回前景後開始錄 `context.tracing`，得到 98,661 B 的 trace。先看報錯的 `1024: after screenshot`，只知道焦點與外框的聯合判斷逾時。再看 trace 中失敗斷言的前一個動作，就能辨認刻意注入的失焦。下列為 `trace.trace` 的相對時間與事件節錄。兩邊都等約 5 秒才報錯。

```text
 7942.480  screenshot
 8034.579  setViewportSize
 8038.249  evaluateExpression  ({ x, y }) => scrollTo(x, y)
 8043.527  evaluateExpression  () => document.activeElement.blur()
 8046.581  waitForFunction     focused(target)
13049.701  Timeout 5000ms exceeded.
```

這次移走焦點的是測試端明確呼叫，才能在 trace 看到那一行。若 Chrome 內部短暫改變視窗，仍要量測版面與焦點。沒有模擬丟棄截圖回覆，也無法由這組成功樣本證明 Playwright 消除了卡住的情況。

## 哪些行為要自己保留

**背景分頁。** 同一支 Chrome 也可能測到不同的狀態。Playwright 預設替主框架開啟焦點模擬，無頭模式還會設定預設字型。以 [#1626](https://github.com/iamreal-tw/iamreal/pull/1626) 的 Chromium 158.0.8127.88 為例，模擬焦點會[登記一個要求頁面可見的擷取者](https://github.com/chromium/chromium/blob/158.0.8127.88/content/browser/devtools/protocol/emulation_handler.cc#L1051-L1066)，使[背景頁也算可見](https://github.com/chromium/chromium/blob/158.0.8127.88/content/browser/web_contents/web_contents_impl.cc#L5280-L5304)。要避開這兩項覆寫，可用 [`connectOverCDP` 的 `noDefaults`](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp-option-no-defaults)，限用[原有的預設 context](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/chromium/crPage.ts#L547-L574)。比較時要記錄切回前後的 `visibilityState`，保留原本的[切回分頁][tabs]和[改寬後等重繪][paint]。

**全頁截圖。** [`page.screenshot({ fullPage: true })`](https://playwright.dev/docs/api/class-page#page-screenshot) 先比較[整頁寬高與視窗](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/screenshotter.ts#L201-L219)。任一邊放不下，Chromium 就收到 [`Page.captureScreenshot` 和 `captureBeyondViewport: true`](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/chromium/crPage.ts#L287-L302)。這仍會走到 [#1578 觀察到短暫縮成 1×1 的路徑](https://github.com/iamreal-tw/iamreal/pull/1578)。要避開它，沿用[只加高視窗、截視窗、還原高度和捲動位置][grow]。

**逾時和重試。** Playwright Test 預設每個測試 30 秒，斷言 5 秒。動作、導頁可分設 `actionTimeout`、`navigationTimeout`，預設都沒有單獨期限。[測試期限](https://playwright.dev/docs/test-timeouts)與 [Studio 情境的 300 秒][scenario]、[父程序涵蓋同步建置的 420 秒][process]作用範圍不同。

- 截圖可傳 [`timeout` 和 `AbortSignal`](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/types/types.d.ts#L26943-L26966)。期限也包含[準備畫面和等字型](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/screenshotter.ts#L251-L265)。逾時會[中止 Playwright 的等待](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/progress.ts#L108-L146)，已送出的 [CDP 指令仍等回覆或連線結束](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/chromium/crConnection.ts#L146-L213)。單憑截圖逾時無法判定 Chrome 沒回覆。
- [單次截圖](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/screenshotter.ts#L291-L317)沒有自動切回前景重送的選項。[`retries`](https://playwright.dev/docs/test-retries) 預設為 0，開啟後重跑整個測試。依 [#1626 的規則][retry]，只有擷取指令等滿 3 秒才啟用分頁、確認重繪、重送一次。重送時不重做任何使用者動作或斷言。

**鍵盤。** [對元素按鍵](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/dom.ts#L828-L837)會先讓元素取得焦點，可能掩蓋失焦。要保留 [Tab 次數上限和焦點檢查][tab]，用 [`page.keyboard.press`](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/client/input.ts#L48-L50) 送鍵。這個方法本身沒有單次期限。

**特殊數值和跨午夜。** `page.evaluate` 的[頁面端編碼](https://github.com/microsoft/playwright/blob/v1.65.2/packages/isomorphic/utilityScriptSerializers.ts#L262-L282)和[協定解碼](https://github.com/microsoft/playwright/blob/v1.65.2/packages/protocol/src/serializers.ts#L45-L63)能保留 [#1628 的五個案例][values]，包括 `Math.round(-0.140625)` 的負零。[`page.clock.setFixedTime`](https://playwright.dev/docs/clock) 控制瀏覽器裡的日期，跨日測試仍須另管 [Studio 的時間][clock]及 [Node 端的 `Date.now()`][node]。

## 失敗時能留下什麼

[Trace Viewer](https://playwright.dev/docs/trace-viewer) 可對照動作、DOM 快照、主控台和網路請求，連標頭、請求及回應內容都可能留下。快照無法證明兩個動作之間從未失焦。仍要在關鍵位置檢查焦點。分享前也要檢查紀錄裡的資料。

不重跑時，`on-first-retry` 不會錄到首次失敗。`retain-on-failure` 每次都錄，通過才丟掉。預設包含截圖、快照、原始碼和附件，可按需關閉。只留失敗檔能省儲存空間，成功那一輪仍有錄製成本。 [錄製條件及預設值](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright/src/worker/testTracing.ts#L73-L109) · [丟棄條件](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright/src/worker/testTracing.ts#L164-L171) · [官方效能提醒](https://playwright.dev/docs/best-practices#debugging-on-ci)

## 套件、CI 和快取

[npm 發布紀錄](https://registry.npmjs.org/@playwright%2Ftest)中，1.66.0 在 12 月 10 日發布，試行日尚未滿一週，因此選用前一個穩定版 1.65.2。

[試行套件](scratch/playwright-trial/package.json)和[獨立鎖檔](scratch/playwright-trial/pnpm-lock.yaml)只牽涉三個套件，均於 2026-12-01 UTC 發布，已滿 7 天。三者均要求 Node.js 20 以上，沒有 `preinstall`、`install`、`postinstall` 或 `prepare`。下表的壓縮大小取自 npm 的 tgz，逐檔核對 SHA-512，均與鎖檔相符。解開大小取自各版的 `dist.unpackedSize`。

| 套件與發布紀錄 | 版本資料 | 壓縮（B） | 解開（B） |
|---|---|---:|---:|
| [@playwright/test](https://registry.npmjs.org/@playwright%2Ftest) | [1.65.2](https://registry.npmjs.org/@playwright%2Ftest/1.65.2) | [8,742](https://registry.npmjs.org/@playwright/test/-/test-1.65.2.tgz) | 28,542 |
| [playwright](https://registry.npmjs.org/playwright) | [1.65.2](https://registry.npmjs.org/playwright/1.65.2) | [909,830](https://registry.npmjs.org/playwright/-/playwright-1.65.2.tgz) | 5,064,151 |
| [playwright-core](https://registry.npmjs.org/playwright-core) | [1.65.2](https://registry.npmjs.org/playwright-core/1.65.2) | [3,232,971](https://registry.npmjs.org/playwright-core/-/playwright-core-1.65.2.tgz) | 13,973,206 |
| 合計 | | 4,151,543 | 19,065,899 |

安裝這三個套件[不會自動下載瀏覽器](https://playwright.dev/docs/release-notes#breaking-changes-playwright-no-longer-downloads-browsers-automatically)。不執行 `playwright install`。若讓測試框架啟動 Chrome，可把[現有的 `CHROME`][chrome] 傳給 [`use.launchOptions`](https://playwright.dev/docs/test-use-options#more-browser-and-context-options) 的 [`executablePath`](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-option-executable-path)。指定的檔案不存在會[直接失敗](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/browserType.ts#L349-L356)。系統 Chrome 升版後的相容性仍要驗證。

**這次試行**在[根工作區](../../pnpm-workspace.yaml)外。只改 `docs/research/` 不符合[瀏覽器工作流程的路徑條件](../../.github/workflows/checks-browser.yml#L37-L105)，試行不增加 CI 的安裝、執行或快取成本。

**若日後加進 `web`**，改根鎖檔的非草稿 PR 會選[全部三個分片](../../.github/workflows/checks-browser.mjs#L5-L36)。[每個分片](../../.github/workflows/checks-browser.yml#L145-L188)和[彙整工作](../../.github/workflows/checks-browser.yml#L231-L274)都各自安裝，關閉套件管理器快取。若四次都從空的套件庫開始，這個工作流程合計多下載約 16.6 MB 的套件壓縮檔，安裝時間未量。沿用 `/usr/bin/google-chrome` 不需瀏覽器快取。字型快取的鍵只看 `browser-fonts.sh`，不受鎖檔影響。現有[分片只上傳 PNG](../../.github/workflows/checks-browser.yml#L220-L227)，要保留失敗 trace 還得另設上傳步驟。

## 工作量與風險

以下按一人專注工作日估算，沒有假設每個檔案等量。[#1626 的後台測試](https://github.com/iamreal-tw/iamreal/tree/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test)共 15 個 `worker-studio*.ts` 或 `worker-admin*.ts` 檔，包括共用工具。用下列指令數到 484 行呼叫，含阻擋請求、停用腳本、攔截上傳及執行頁內程式。行數只用來辨識工作規模。

```sh
git grep -E '\.send\(|\.eval\(|\.waitFor\(' 1bd7c2208 -- 'web/test/worker-studio*.ts' 'web/test/worker-admin*.ts' | wc -l
```

| 選擇 | 估算 | 最大風險 |
|---|---|---|
| 不遷移 | 無移植成本，保留現有回歸和診斷 | 新的協定行為或截圖失敗仍須自查 |
| 只遷後台 | 約 12–24 人日。共用環境和截圖 2–4 日，14 個情境檔平均半天至一天，雙跑比對與 CI 3–6 日 | 分頁可見性、停用腳本、網路攔截與真實按鍵不能靠預設值等價替換。兩套工具並存 |
| 全面遷移 | 至少包含上述成本。過卡視窗、連線與快取須各做可行性試驗，這次無法估總量 | 背景分頁已需特別處理，無法把這次結果外推到跨來源視窗及工作執行緒 |

本機逐次開程序的差距不能直接乘上測例數推算 CI。若將來試跑，應讓同一分片共用 runner，在 Linux 以現有字型與捲軸重測，另列第一次啟動、穩態互動、錄製 trace 和產物上傳時間。

[tabs]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-contrast.ts#L151-L156
[paint]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-contrast.ts#L105-L113
[grow]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/e2e/cdp.ts#L349-L371
[scenario]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-browser.ts#L182-L199
[process]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio.ts#L1200-L1224
[retry]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/e2e/cdp.ts#L321-L347
[tab]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-browser.ts#L103-L117
[values]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-proof-log.ts#L104-L114
[clock]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio-browser.ts#L173-L178
[node]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/worker-studio.ts#L132-L140
[chrome]: https://github.com/iamreal-tw/iamreal/blob/1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7/web/test/e2e/cdp.ts#L11
