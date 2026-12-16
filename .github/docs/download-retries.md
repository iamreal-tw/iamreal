## 從外部抓取固定的建置來源（#825、#1409）

- `checks.yml` 的 `device-core`、`cache.yml` 的 `cache-device-core` 和 Android 的檢查、快取、完整流程及上傳工作共用 `android/install-ci-host-deps.sh`。從 Ubuntu 官方封存抓 m4 1.4.19-4build1、zlib 執行期和開發套件 1:1.3.dfsg-3.1ubuntu2.3 的 amd64 套件。三個 SHA-256 都核對成功後才交給 `dpkg`。瀏覽器字型也直接從 Ubuntu 官方封存下載固定的套件。這些步驟無須更新 runner 的套件清單。
- `circuits/card-proof/toolchain.py` 抓釘住的 circom 和 zkID 提交，以及 crates.io、npm 的版本資料和兩份電路函式庫的封存。iOS 的 `build-core.sh` 在沒有電路產物時會經過這條路徑。Git 的淺層下載和 HTTP 讀取各最多試三次，失敗後分別等 5、10 秒。Git 依傳輸診斷和暫時性 HTTP 狀態決定是否再試。下載成功後仍核對指定提交、鎖定檔與封存的完整性。
- Ubuntu 套件、`circuits/noir/fetch-nargo.sh` 的 nargo、`android-emulator.sh` 的三份 Android SDK 封存、`device-core/prover/native/build-gmp.sh` 的 GMP 6.3.0，都用 `circuits/download.sh`。DNS 或連線失敗、傳輸中斷、逾時及暫時性 HTTP 錯誤（408、429、500、502、503、504）最多試三次，間隔 5、10 秒。連線逾時是 30 秒。傳輸連續 60 秒低於每秒 1024 位元組也算一次失敗。GMP 在第三次嘗試時換到 GMP 官方站，三次共用同一個上限。iOS 的建置先還原快取裡的 GMP 封存，沒命中才下載（[快取](caches.md)）。
- 固定提交不存在、HTTP 403 或 404、憑證驗證失敗及雜湊不符都會立即失敗。每次成功下載後才進入原有的核對、解封或安裝步驟，這些步驟的失敗會直接結束工作。

## macOS runner 連線檢查

`checks-ios.yml`、`ios-card-proof-nightly.yml` 和 `cache.yml` 的 macOS 工作在 checkout 前用 `curl --head --max-time 10 https://github.com` 試連線，每次最多 10 秒，間隔 10 秒，最多試 30 次。2026-12-02 一台 runner 啟動時 DNS 還查不到 `github.com`，`actions/checkout` 在 32 秒內試了三次都失敗（run 46790218906 的第一次嘗試）。
