## 在本機用真卡片過卡

需要 Node 22（22.6 以上）、pnpm 10、讀卡機和內政部的元件（HiPKI，`http://localhost:61161`）。不需要 Cloudflare 的帳號：後端是 `worker/`，跑在本機的 workerd。

```
pnpm install --frozen-lockfile             # 在根目錄：pnpm workspace，web/、worker/、protocol/ 一起裝
cd worker
pnpm local                                 # 可加 --port 8080、--data <目錄>
```

`pnpm local`（`worker/scripts/local.ts`，[在本機用真卡片過卡](../../worker/docs/local-real-card.md)）依序：通用參數不在就下載（`pnpm fetch-crs`）、建置本機用真卡片的頁面（`vite build --mode localcard`，`src/target-local.ts` 換掉 `src/target.ts`：內政部的發證金鑰、元件在 `http://localhost:61161`、沒有假卡片和測試金鑰，和正式的建置相同；**但簽的是測試的證明紀錄的場合字串 `iamreal-test:public:0__________`**，在這裡試真卡片算出的匿名編號和公開的證明紀錄裡的無關；只認得 Threads，和正式的建置相同（#309）；後端的平台表照樣有 `test-example`）、在本機的 workerd 啟動部署的那一份 Worker（內政部的發證金鑰和清冊網址、Worker 裡的驗證器；測試環境的設定，所以是測試的證明紀錄）、跑一次清冊鏡像（抓內政部真的 G2、G3 清冊），在 `http://localhost:8080/proof` 提供頁面（同一個 Worker 在 `http://localhost:8080/` 提供首頁和其他訪客的頁面）。按 Ctrl-C 停止。證明紀錄、清冊存檔、頁面在 `worker/local/`（不進版控）；刪掉這個目錄就從空的證明紀錄重來。Go 的舊後端用的 `web/local/` 不再讀寫。正式的建置（`pnpm build`）不變，簽的是公開的證明紀錄的場合字串。

用桌機的 Chrome 開 `http://localhost:8080/proof`。`localhost` 是瀏覽器認定的安全來源，不需要 HTTPS：在後端送的標頭之下，頁面是跨來源隔離的（多執行緒），也能和元件的視窗來回（2026-11-16 在這台 Mac 的 Chrome 157 實測，只送 `CheckEnvir`：`test/e2e/check-component.ts`）。Safari、Firefox 忽略 `Document-Isolation-Policy`，證明用 1 個執行緒；這一頁沒有在它們上面測過。後端另外送 `Cross-Origin-Opener-Policy: same-origin-allow-popups`（見[頁面需要的標頭](page-headers.md)）；加了它之後元件還能不能用，Chrome 以外的瀏覽器和真的過卡還沒有確認。

確認頁面本身沒問題、但還不想插卡時：`pnpm local` 啟動時已經跑過不插卡的檢查（`worker/test/site-check.ts`）；`node --experimental-strip-types test/e2e/smoke.ts http://localhost:8080/proof` 再用無頭 Chrome 開到第一個畫面為止（不按「讀取卡片」，元件不會收到任何請求），檢查標頭、跨來源隔離、證明引擎啟動、沒有違反 CSP、沒有連到別的網域。
