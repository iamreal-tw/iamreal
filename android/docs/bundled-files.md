## 內建的檔案

電路重建的輸出來自 `circuits/card-proof/rebuild.sh`。兩代各包一份 circom 的見證資料（`.dat`）和一份 gzip 壓縮的證明金鑰（`.proving.key.gzip`）。Gradle 打包時核對未壓縮內容的 SHA-256，檢查 APK 或 AAB 時再核對一次。兩種檔都不再用 ZIP 壓縮，讓 app 直接從 APK 唯讀對映。 [固定的 SHA-256](../../circuits/card-proof/artifacts.sha256)

過卡時依發證金鑰選檔。核心的共用載入器把公用的證明金鑰解壓到 app 私有暫存目錄中的匿名檔案。核對和出證各自借用唯讀對映，呼叫返回就釋放。用量估計取 Android 回報的可用記憶體，扣除系統的低記憶體門檻，再和可用 CPU 數一起交給核心。 [核心的檢查和暫存檔規則](../../device-core/README.md) · [Android ActivityManager.MemoryInfo](https://developer.android.com/reference/android/app/ActivityManager.MemoryInfo)
