## 三樣不是設定值的東西

後端認哪些發證金鑰、去哪裡抓內政部的清冊、現在幾點，都寫在程式裡，不是設定值（ADR-0028）：設定寫錯，不會讓後端收下假卡片簽的東西。

現在做的事在 [`src/target.ts`](../src/target.ts)、[`test-build/`](../test-build) 和 [`scripts/deploy-build-checks.ts`](../scripts/deploy-build-checks.ts)，測試在 [`test/bundle.test.ts`](../test/bundle.test.ts)。

怎麼換：[`test/build.ts`](../test/build.ts) 經由 [`scripts/deploy.ts`](../scripts/deploy.ts) 的 `bundleWorker` 跑 `wrangler deploy --dry-run`，用 `--alias` 把 `#target` 指到 `test-build/target.ts`，進入點換成 `test-build/index.ts`，金鑰和網址用 `--define` 帶進去。wrangler 的設定檔和部署的指令裡沒有這些參數，所以部署的建置拿到的一定是 `src/target.ts`。

測試建置也透過 Container 的 HTTP 介面驗證和建樹。測試可在 loopback 啟動同一個服務，單獨測紀錄規則時則可用 `PUT /__test/verifier` 換成替身。部署用的 Worker 只有 Durable Object 的綁定，替換的入口只在測試建置。 [測試工具](../test/harness.ts)
