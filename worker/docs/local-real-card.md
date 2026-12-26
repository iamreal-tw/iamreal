## 在本機用真卡片過卡

```sh
IAMREAL_SPARTAN_KEY_DIR=/path/to/card-proof-build/vk pnpm local
```

要讀卡機、內政部的元件（`http://localhost:61161`）和 Docker。驗證金鑰由 `verifier/spartan-verify/rebuild-keys.sh` 產生。[`scripts/local.ts`](../scripts/local.ts) 依序：

1. 準備 Container 的驗證金鑰和 Worker 裡的驗證程式（[`scripts/verifier-modules.ts`](../scripts/verifier-modules.ts)，要 Rust 的 `wasm32-wasip1` 目標，第一次約 5 分鐘），建置網頁證明引擎和見證計算器（`web/scripts/build-wasm.sh`）
2. 建置本機用真卡片的頁面（`web/` 的 `vite build --mode localcard`，[三種用真元件的建置](../../web/docs/real-component-builds.md)）：內政部的發證金鑰、真的元件，簽測試的證明紀錄的場合字串
3. 在本機的 workerd 啟動 Worker：部署的那一份程式（內政部的發證金鑰和清冊網址、Worker 裡的驗證器），`wrangler.jsonc` 的測試環境的設定，所以是測試的證明紀錄。入口是 [`local-build/index.ts`](../local-build/index.ts)：部署的 Worker 前面多兩條讀檔路徑。`GET`、`HEAD` 的 `/crl/…`、`/proof-log/…` 從儲存桶送出檔案。Cloudflare 上那是資料網域做的事，Worker 沒有這條路（ADR-0027）；本機沒有資料網域，這個建置的頁面從自己的網域拿清冊存檔。本機的 `/proving-keys/…` 由 Worker 從測試金鑰網域轉送兩把固定雜湊的金鑰。部署的建置不含這個入口（`test/bundle.test.ts`）
4. 跑一次清冊鏡像，抓內政部真的 G2、G3 清冊。之後不會自己再跑：要新的清冊就重新啟動
5. 跑[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)（`local`：資料網域是網站自己的網域，不看 CORS 和每天的公布），印出幾項過了

頁面在 `http://localhost:8080/proof`，首頁和其他訪客的頁面在 `http://localhost:8080/`。按 Ctrl-C 停止。證明紀錄（Durable Object）、儲存桶、頁面在 `local/`（不進版控）；刪掉這個目錄就從空的證明紀錄重來。證明紀錄在指令開著的時候跨過台灣的午夜才公布。Go 的舊後端用的 `web/local/` 不讀也不寫。

啟動時會取得釘住的建置工具和內政部的兩份清冊。桌機瀏覽器讀卡後向本機 Worker 取得證明金鑰。
