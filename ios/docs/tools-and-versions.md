## 工具和版本

建置使用釘選的工具鏈和 Cargo 鎖檔。

- **Xcode 27.2**（build 27B52）。拉取請求的檢查用 GitHub 的 `xcode-27` runner 上 `/Applications/Xcode_27.2.app` 那一份，同一個 build（來源見 `.github/docs/README.md`）
- **Rust**：`device-core/rust-toolchain.toml` 的那一版，加 `aarch64-apple-ios-sim`、`aarch64-apple-ios` 兩個 target
- **circom、Spartan2、GMP**：電路的工具鏈見 [電路重建](../../circuits/card-proof/README.md)。GMP 來源的版本及 SHA-256 寫在 `device-core/prover/native/build-gmp.sh`
- 專案檔是手寫的，不用產生專案的工具；沒有 CocoaPods、Swift Package、Carthage

顯示的版本用日期（`MARKETING_VERSION`），`build`（`CURRENT_PROJECT_VERSION`）是遞增的整數（ADR-0036），三種 app 各一段（[版本和 build](upload-to-testflight.md#版本和-build)）。上傳的 build 由 `archive.sh` 在建置時給（[上傳到 TestFlight](upload-to-testflight.md)）；專案檔裡的固定值是用線裝的開發用 build 的 2,000,000，和不經 `archive.sh` 建置時正式 app 的 1、測試 app 的 1,000,000。
