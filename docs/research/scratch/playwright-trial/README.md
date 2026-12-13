# 重跑設計師後台的 Playwright 試行

[研究紀錄](../../playwright-trial-2026-12-14.md)比較 #1626 的工具與 Playwright Test。這裡只跑選檔後用鍵盤確認轉檔的片段，另外讓原頁成為背景分頁，切回前景後才截圖。

先在程式庫根目錄依各目錄的說明準備 Node.js 22、pnpm、工作區相依、Studio 測試建置和現有 Chrome。需要本機 Git 有 #1626 的提交。若缺少就用 `git fetch origin pull/1626/head`。在 macOS 預設讀取應用程式目錄的 Google Chrome，其他位置請將 `CHROME` 設為可執行檔的絕對路徑。兩邊都由同一份 Chrome 啟動程式建立暫存設定檔，不使用平常的瀏覽器資料。

```sh
git cat-file -e '1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7^{commit}'
cd docs/research/scratch/playwright-trial
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
export CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false WRANGLER_SEND_METRICS=false
pnpm install --ignore-workspace --ignore-scripts --frozen-lockfile
node --experimental-strip-types run.mjs 10
```

[主程序](run.mjs)印出暫存目錄，從 Git 讀出對照組的三個檔案。兩邊共用本機 Studio、固定時間、測試帳號和同一批圖片。每輪各啟動一個新程序和 Chrome，交替誰先跑，每次上限 90 秒，在 macOS 與 Linux 逾時會停止該次的程序群組。[對照組](cdp.mjs)直接用原本的 `tabTools` 和 `Page`。[試行組](upload.spec.mjs)用 Playwright Test 連到同一種設定啟動的 Chrome。它們[共用檢查條件](checks.mjs)，將三張圖[對照現有 Studio 清單的這一列](inventory.mjs)，另查缺圖、多圖和尺寸。既有整套測試的 `checkScreens` 仍負責全清單。

`runs.jsonl` 逐次記錄執行結果、程序時間和互動時間（毫秒）及各寬度 PNG 的 SHA-256。每輪各有獨立目錄，存有版面與字型紀錄、圖片和 `run.log`。雜湊只供兩組比對，不當作跨機器的標準答案。

最後額外跑一次兩邊都該失敗的對照。1024 截圖後刻意讓控制項失焦，必須都在 `1024: after screenshot` 失敗。若一般輪失敗，或負向例沒有照預期失敗，主程序以非零結束。到暫存目錄看 `fault-cdp/run.log`，並在本目錄用 `pnpm exec playwright show-trace <暫存目錄>/fault-playwright/trace.zip` 檢視同一故障。原始 trace 和紀錄只留本機，公開比較用研究紀錄中的節錄。
