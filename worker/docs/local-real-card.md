## 在本機用真卡片過卡

```sh
pnpm local                       # 可加 --port 8080、--data <目錄>
```

要讀卡機和內政部的元件（`http://localhost:61161`）；不要 Cloudflare 的帳號、`go`、`bb`。[`scripts/local.ts`](../scripts/local.ts) 依序：

1. 通用參數不在就下載（`web/scripts/fetch-crs.mjs`）
2. 建置本機用真卡片的頁面（`web/` 的 `vite build --mode localcard`，[三種用真元件的建置](../../web/docs/real-component-builds.md)）：內政部的發證金鑰、真的元件，簽測試的證明紀錄的場合字串
3. 在本機的 workerd 啟動 Worker：部署的那一份程式（內政部的發證金鑰和清冊網址、Worker 裡的驗證器），`wrangler.jsonc` 的測試環境的設定，所以是測試的證明紀錄。入口是 [`local-build/index.ts`](../local-build/index.ts)：部署的 Worker 前面多一件事，`GET`、`HEAD` 的 `/crl/…`、`/proof-log/…` 從儲存桶送出檔案。Cloudflare 上那是資料網域做的事，Worker 沒有這條路（ADR-0027）；本機沒有資料網域，這個建置的頁面從自己的網域拿清冊存檔。部署的建置不含這個入口（`test/bundle.test.ts`）
4. 跑一次清冊鏡像，抓內政部真的 G2、G3 清冊。之後不會自己再跑：要新的清冊就重新啟動
5. 跑[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)（`local`：資料網域是網站自己的網域，不看 CORS 和每天的公布），印出幾項過了

頁面在 `http://localhost:8080/proof`，首頁和其他訪客的頁面在 `http://localhost:8080/`。按 Ctrl-C 停止。證明紀錄（Durable Object）、儲存桶、頁面在 `local/`（不進版控）；刪掉這個目錄就從空的證明紀錄重來。證明紀錄在指令開著的時候跨過台灣的午夜才公布。Go 的舊後端用的 `web/local/` 不讀也不寫。

對外的連線只有下載通用參數（缺的時候）和清冊鏡像抓內政部的兩份清冊；啟動時不對元件送任何請求，也不開瀏覽器。
