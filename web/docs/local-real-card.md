## 在本機用真卡片過卡

需要 Node 22（22.6 以上）、pnpm 10、讀卡機和內政部的元件（HiPKI，`http://localhost:61161`）。不需要 Cloudflare 的帳號：後端是 `worker/`，跑在本機的 workerd。

```
pnpm install --frozen-lockfile             # 在根目錄：pnpm workspace，web/、worker/、protocol/ 一起裝
cd worker
IAMREAL_SPARTAN_KEY_DIR=/path/to/card-proof-build/vk pnpm local
```

`pnpm local`（`worker/scripts/local.ts`，[在本機用真卡片過卡](../../worker/docs/local-real-card.md)）依序：建置 WASM 和見證計算器（`pnpm --dir web build:wasm`）、建置本機用真卡片的頁面（`vite build --mode localcard`，`src/target-local.ts` 換掉 `src/target.ts`：內政部的發證金鑰、元件在 `http://localhost:61161`、沒有假卡片和測試金鑰，和正式的建置相同；**但簽的是測試的證明紀錄的場合字串 `iamreal-test:public:0__________`**，在這裡試真卡片算出的匿名編號和公開的證明紀錄裡的無關；只認得 Threads，和正式的建置相同（#309）；後端的平台表照樣有 `test-example`）、在本機的 workerd 啟動部署的那一份 Worker（內政部的發證金鑰和清冊網址、Worker 裡的驗證器；測試環境的設定，所以是測試的證明紀錄）、跑一次清冊鏡像（抓內政部真的 G2、G3 清冊），在 `http://localhost:8080/proof` 提供頁面（同一個 Worker 在 `http://localhost:8080/` 提供首頁和其他訪客的頁面）。按 Ctrl-C 停止。證明紀錄、清冊存檔、頁面在 `worker/local/`（不進版控）；刪掉這個目錄就從空的證明紀錄重來。Go 的舊後端用的 `web/local/` 不再讀寫。正式的建置（`pnpm build`）不變，簽的是公開的證明紀錄的場合字串。

驗證金鑰目錄由 `verifier/spartan-verify/rebuild-keys.sh` 產生。完整的本機 Worker 也需要 Docker。

用桌機的 Chrome 開 `http://localhost:8080/proof`。瀏覽器從本機 Worker 讀清冊和證明金鑰。本機 Worker 從測試金鑰網域轉送兩把金鑰。在本機 Worker 核對瀏覽器提交的紀錄。

`node --experimental-strip-types test/e2e/smoke.ts http://localhost:8080/proof` 用無頭 Chrome 檢查第一個畫面和標頭。這個測試在開啟讀卡元件前結束。
