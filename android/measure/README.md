# Android 實機證明量測

這個 debug APK 可在只有畫面操作權限的 Android 手機上，用假卡片量算證明的時間、記憶體和執行緒數。識別碼是 `tw.iamreal.app.measure`，使用 Android 的 debug 簽章。支援 Android 10 以上的 `arm64-v8a` 裝置。這是維護者專用的 debug 量測工具，畫面文字放在量測模組的 `strings.xml`。

## 建置和操作

先照 [重建電路與金鑰](../../circuits/card-proof/README.md) 準備兩代的電路產物。在 `android/` 執行以下指令，`IAMREAL_CARD_PROOF_BUILD` 指向重建目錄。APK 位於 `measure/build/outputs/apk/debug/measure-debug.apk`。

```sh
IAMREAL_CARD_PROOF_BUILD=/absolute/path/to/artifacts \
  ./gradlew -Piamreal.measurement=true :measure:assembleDebug
```

1. 安裝並開啟「證明量測」。按「發證金鑰」切換 G2／G3，關閉「強制單執行緒」，再按「開始量測」。每代各跑三次。
2. 開啟「強制單執行緒」，每代各跑一次。每次完成後，最新結果出現在最上面。若裝置將行程結束，重新開啟即可看到未完成的那筆和已記下的階段。
3. 記下機型、Android 版本、裝置記憶體、執行緒數、各階段時間、RSS 峰值和遮罩摘要。比較同代各次成功結果的遮罩摘要。

## 量法

APK 帶著現有假卡測試使用的憑證、簽章、假清冊、見證資料和公開證明金鑰。量測行程離線執行。每次使用新的行程，讀取 Android 的實際可用記憶體估計和 CPU 數。強制單執行緒時，把給核心的可用記憶體設成 0。

時間以 `SystemClock.elapsedRealtimeNanos()` 計。金鑰檢查階段解壓並對映一次以核對雜湊，出證階段再解壓並對映一次，並包含見證生成、組請求和解除對映。總時間含階段間寫入的紀錄。記憶體使用 `/proc/self/status` 的 `VmHWM`，是量測行程一生中最高的 RSS。量測程式在階段進出時保存該值，行程若在階段中被終止，畫面顯示最後記下的峰值和已完成階段。Android 回報低記憶體終止時，畫面會標明原因。

遮罩摘要是證明裡 2,048 個 Hyrax 列承諾序列的 SHA-256 前 8 個位元組。它供操作時比對同代的證明樣本。畫面顯示完成前，量測服務會核對發證者（`issuer`）、清冊樹根（`smt_root`）、電路識別碼（`circuit`）、證明長度及 Hyrax 列承諾序列的格式。量測服務沒有呼叫驗證器。[模擬器上逐列檢查的方法](../../ios/test-proof-randomness.mjs)
