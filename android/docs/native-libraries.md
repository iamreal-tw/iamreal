## 原生的函式庫

Android 用釘住的 NDK 編譯 circom 產生的 C++，連結 Rust、GMP 和靜態 libc++。連結以 16 KiB 頁面對齊，用 `-z defs` 在連結時就擋下找不到的函式。

`jni/exports.map` 只開放 Java 執行環境要找的 JNI 函式。只有假卡測試用的函式庫另外開放 `TestingCore`。載入時 JNI 比對 Rust 回傳的 ABI 編號和標頭檔。安裝檔的檢查會擋下連結 `liblog` 的檔案。 [建置時的檢查](build-checks.md)

正式 app 和測試 app 安裝檔用 `arm64-v8a`。開發用和假卡測試的安裝檔另帶 `x86_64` 給這種架構的模擬器。
