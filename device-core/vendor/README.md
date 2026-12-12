# 裝置使用的 Spartan2

`spartan2/` 收錄 0xVikasRushi/Spartan2 的完整 crate、授權及本專案的修改。Android、iOS 與網頁使用這份程式降低出證時的記憶體峰值。獨立驗證器和電路的金鑰重建工具仍依賴原版。[上游提交](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8)

執行 `python3 device-core/vendor/verify-spartan2.py`。它抓取指定提交，核對檔名、執行權限與每個 Git blob，包括上游的隱藏檔。離線時可在命令最後給一個含該提交的 Git 庫。差異清單 `spartan2-changes.txt` 每列是「原 blob、改後 blob、路徑」，新增檔案的原 blob 寫成 `-`。清單以外的差異均使比對失敗。用 `git diff ae27ae3 HEAD -- device-core/vendor/spartan2` 可審查第一版匯入之後的改動。

## 升版

1. Cargo 使用庫內路徑，Dependabot 與 Cargo 都不再追蹤這份 Spartan2 的上游版本。維護者須自行查上游公告、提交與依賴變動，選定完整 rev。
2. 先單獨提交完整上游原始碼，再逐項移植這裡的改動並審查差異。更新腳本的 rev、原始與改後 blob 清單、README 的連結與匯入提交。清單的值可用 `git hash-object --no-filters <檔案>` 取得。
3. 核對 lockfile、重跑副本比對、兩代假卡的原版驗證與遮罩測試，再比對既有電路及金鑰摘要。獨立驗證器與金鑰工具的升版需另行審查。

## 核對出證程式

在主機設定 `device-core/README.md` 列出的測試環境後，執行 `cargo test --locked --release`。測試會比對兩代重建金鑰的 Hyrax 生成元、每份矩陣的遮罩列，以及裝置交給原版驗證器的證明。

每次修改 `device-core/vendor/spartan2/` 都要執行以下見證比對，並把 G2、G3 的結果貼進 PR 說明。

從匯入前的 `a8d387a3` 和此版本的 `device-core/` 各以 `CARGO_PROFILE_RELEASE_PANIC=abort cargo build --release --locked --target wasm32-wasip1 -p iamreal-device-core --features browser-bench --example browser-proof` 建置。測試成品在各自的 `target/wasm32-wasip1/release/examples/browser_proof.wasm`。再從根目錄執行 `node --experimental-strip-types web/test/browser-proof/compare-witness.mjs <原版測試 WASM> <新版測試 WASM> <電路重建目錄>`。同一假見證先用原版記下當次 WASI 亂數，再在新版逐次重播，比對整份序列化證明，最後用新實例與新亂數逐欄檢查遮罩。重播只存在 Node 測試程式中，使用的原始出證入口由 `browser-bench` 啟用。

發行原生庫以預設功能建置，網頁以 `web/scripts/build-wasm.sh` 建置。執行 `node device-core/prover/tests/check-release-entries.mjs <發行原生庫> <發行 browser_proof.wasm>`，會檢查兩個成品的符號與 WASI 亂數匯入。
