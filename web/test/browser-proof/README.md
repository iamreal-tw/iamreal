# 重跑合併電路的桌機瀏覽器量測

在程式庫根目錄執行。先依[電路重建說明](../../../circuits/card-proof/README.md)產生兩代電路與金鑰，並依[驗證指令的說明](../../../verifier/spartan-verify/README.md)建置 `spartan-verify`。量測使用 Node.js 26、Python 3.11 以上、獨立安裝的 Chrome for Testing 與 Firefox。下面「本次」的結果是專案改用 Node.js 26 之前、用 Node.js 22 量的。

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

預設 Chrome 和 Firefox 各跑 G2、G3 三次。最後可加 `chrome`、`firefox`、`safari` 或 `both`，再加每組次數。`both` 指 Chrome 和 Firefox。Firefox 預設使用 macOS 的應用程式路徑，其他位置用 `FIREFOX` 指定。Chrome 和 Firefox 每次開新的無頭行程與暫存設定檔。

在 macOS 選 `safari 3` 時，使用系統的 `/usr/bin/safaridriver`。Safari 每次開新的隔離自動化視窗，只導覽到量測頁的迴路位址，結束時刪除 WebDriver 工作階段並停止驅動程式。執行前須已允許遠端自動化。若無法建立工作階段，指令會記錄錯誤並停止。[Apple WebDriver 文件](https://developer.apple.com/documentation/webkit/about-webdriver-for-safari)

設 `BROWSER_PROOF_MAX_LOAD=15` 時，指令在每次啟動瀏覽器之前，等 1 分鐘系統負載低於 15。試跑結束時再記一次負載，期間負載升高的成功樣本也照常計入。

量測以 JSON Lines 輸出，證明經本機驗證後才列入成功樣本。失敗紀錄保留錯誤、主機端的試跑經過時間（`elapsedMs`）和有取到的 RSS 峰值。

## 統計規則

- 取 `verified: true` 的紀錄，按 `engine` 和 `issuer` 分組。各組分別列出成功與試跑次數。
- 將 `witnessMs`、`keyMs`、`proveMs`、`totalMs` 各除以 1,000 換算成秒，再按欄位各自取中位數。合計的中位數直接取自 `totalMs`。
- 每筆的 `peakRssKiB` 已取該次取樣的最高 RSS。每組再取成功樣本的最大值。Chrome 和 Firefox 加總各自的行程樹。Safari 加總主行程與同一 macOS 資源群組內的 WebKit WebContent、Networking、GPU 行程，群組須含至少一個 WebContent 行程。Safari 其他視窗的行程也可能計入。KiB 除以 1,024 得 MiB，除以 1,048,576 得 GiB。`proverBytes` 和 `witnessBytes` 除以 1,048,576 得 MiB。
- `loadBefore[0]` 和 `loadAfter[0]` 是試跑前後的 1 分鐘負載。所有欄位算完再四捨五入。

本次的[原始 JSON Lines](../../../docs/research/browser-proof-measurements-2026-12-09.jsonl)、[逐筆結果](../../../docs/research/browser-proof-measurements-2026-12-09.md)。

| 瀏覽器 | G2（成功／試跑、總時間中位數、最高 RSS） | G3（成功／試跑、總時間中位數、最高 RSS） |
|---|---|---|
| Safari 27.2 | 3／3、26.19 秒、3.70 GiB | 3／3、31.62 秒、4.06 GiB |

## 用同一份假卡見證檢查出證亂數

從程式庫根目錄執行。準備 G2、G3 的重建產物和 `spartan-verify`，再建置平常發行使用的瀏覽器 WASM。

```sh
export IAMREAL_CIRCOM_ARTIFACTS="$PWD/card-proof-build"
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
sh web/scripts/build-wasm.sh
node --experimental-strip-types web/test/browser-proof/randomness.ts
```

測試用無頭 Chrome。可用 `CHROME` 指定執行檔。結果會印出各代及整次測試的耗時。
