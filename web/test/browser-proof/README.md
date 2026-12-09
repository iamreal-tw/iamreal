# 重跑合併電路的桌機瀏覽器量測

在程式庫根目錄執行。先依[電路重建說明](../../../circuits/card-proof/README.md)產生兩代電路與金鑰，並依[驗證指令的說明](../../../verifier/spartan-verify/README.md)建置 `spartan-verify`。量測使用 Node.js 22、Python 3.11 以上、獨立安裝的 Chrome for Testing 與 Firefox。

```sh
rustup +1.99.1 target add wasm32-wasip1
CARGO_PROFILE_RELEASE_PANIC=abort cargo +1.99.1 build --locked --release \
  --manifest-path device-core/Cargo.toml --target wasm32-wasip1 \
  -p iamreal-device-core --features browser-bench --example browser-proof

CHROME="/path/to/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" \
  BROWSER_PROOF_MAX_LOAD=15 \
  node --experimental-strip-types web/test/browser-proof/run.ts \
  "$PWD/card-proof-build" \
  "$PWD/device-core/target/wasm32-wasip1/release/examples/browser_proof.wasm" \
  "$PWD/verifier/spartan-verify/target/release/spartan-verify"
```

預設兩個瀏覽器各跑 G2、G3 三次。最後可加 `chrome`、`firefox` 或 `both`，再加每組次數。Firefox 預設使用 macOS 的應用程式路徑，其他位置用 `FIREFOX` 指定。每次開新的無頭行程與暫存設定檔。量測以 JSON Lines 輸出，證明經本機驗證後才列入成功樣本。

指令會在每次試跑啟動瀏覽器之前，等 1 分鐘系統負載低於 15。這個門檻只用於啟動前。試跑結束時再記一次負載，期間負載升高的成功樣本也照常計入。

## 統計規則

- 取 `verified: true` 的紀錄，按 `engine` 和 `issuer` 分組。本次每組三筆。
- 將 `witnessMs`、`keyMs`、`proveMs`、`totalMs` 各除以 1,000 換算成秒，再按欄位各自取中位數。合計的中位數直接取自 `totalMs`。
- 每筆的 `peakRssKiB` 已取該次行程樹的最高 RSS。每組再取三筆的最大值。KiB 除以 1,024 得 MiB，除以 1,048,576 得 GiB。`proverBytes` 和 `witnessBytes` 除以 1,048,576 得 MiB。
- `loadBefore[0]` 和 `loadAfter[0]` 是試跑前後的 1 分鐘負載。所有欄位算完再四捨五入。

本次的[原始 JSON Lines](../../../docs/research/browser-proof-measurements-2026-12-09.jsonl)、[逐筆結果與 Safari 限制](../../../docs/research/browser-proof-measurements-2026-12-09.md)。
