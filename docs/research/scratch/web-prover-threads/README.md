# 重跑網頁多執行緒出證研究

量測用兩代規格向量中的假卡片，端點由作業系統在 loopback 分配。出證程式、瀏覽器設定檔和電路產物放在暫存目錄。

先照[電路重建說明](../../../../circuits/card-proof/README.md)準備兩代 WASM、JS calculator、證明金鑰及驗證金鑰。照[驗證器說明](../../../../verifier/spartan-verify/README.md)建置 `spartan-verify`。準備 Rust 1.99.1 的 `wasm32-wasip1` 標準函式庫、nightly-2026-11-14 的 `rust-src`、`wasm-bindgen-cli` 0.2.122、Node.js 22、Python 3 與 Chrome。編譯命令使用已準備好的 Cargo 快取。

在程式庫根目錄執行，把 `CIRCUIT_BUILD` 和 `SPARTAN_VERIFY` 設成上述目錄及程式的路徑。

```sh
scratch=docs/research/scratch/web-prover-threads
build=$(mktemp -d)
"$scratch/build.sh" "$build"
node --experimental-strip-types "$scratch/run.ts" "$CIRCUIT_BUILD" "$build" "$SPARTAN_VERIFY" 2
WITNESS_READ=bulk node --experimental-strip-types "$scratch/run.ts" \
  "$CIRCUIT_BUILD" "$build" "$SPARTAN_VERIFY" 1 0
```

`WASM_BINDGEN`、`RUST_THREADS_TOOLCHAIN`、`CHROME` 可指定預先備妥的工具。量測的 `counts` 參數預設為 `0,1,2,4,8`，其中 `0` 指原本的非隔離單執行緒 WASI。最後可指定 `G2`、`G3` 或 `G2,G3`。每次重新開 Chrome，依次計算見證、載入金鑰並出證。RSS 約每 100 ms 取樣，包含 Chrome 行程樹各行程及其可能重複計入的共享頁。證明和事先產生的預期公開值交給原有驗證器，只有回 `valid` 才算成功。測試程式輸出 JSON Lines。

[`isolation-browser.mjs`](isolation-browser.mjs) 另測標頭和假卡元件。它沿用現有瀏覽器 E2E 的工具與替身。

```sh
node --experimental-strip-types "$scratch/isolation-browser.mjs"
FIREFOX="/path/to/firefox" node --experimental-strip-types "$scratch/isolation-browser.mjs"
CIRCOM="/path/to/pinned/circom" sh "$scratch/witness-parallel-check.sh"
```

另以 `PROVER_POLICY=dip PROVER_CPU=1` 跑出證程式，可測 DIP 並取證明期間 Chrome renderer 累計的 CPU 秒數。`PROVER_NO_ISOLATION=1` 可用 `counts=1` 檢查共享版只開一條執行緒的情況。
