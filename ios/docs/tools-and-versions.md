## 工具和版本

版本都釘死；沒有任何套件管理工具裝進來的東西。

- **Xcode 27.2**（build 27B52）。拉取請求的檢查用 GitHub 的 `xcode-27` runner 上 `/Applications/Xcode_27.2.app` 那一份，同一個 build（來源見 `.github/docs/README.md`）
- **Rust**：`device-core/rust-toolchain.toml` 的那一版，加 `aarch64-apple-ios-sim`、`aarch64-apple-ios` 兩個 target
- **Barretenberg 6.0.0 的靜態函式庫、參數檔**：下載後核對 `device-core/barretenberg.sha256`、`device-core/crs.sha256`
- 專案檔是手寫的，不用產生專案的工具；沒有 CocoaPods、Swift Package、Carthage

顯示的版本用日期（`MARKETING_VERSION`），`build`（`CURRENT_PROJECT_VERSION`）是遞增的整數（ADR-0036），三種 app 各一段（[版本和 build](upload-to-testflight.md#版本和-build)）。上傳的 build 由 `archive.sh` 在建置時給（[上傳到 TestFlight](upload-to-testflight.md)）；專案檔裡的固定值是用線裝的開發用 build 的 2,000,000，和不經 `archive.sh` 建置時正式 app 的 1、測試 app 的 1,000,000。
