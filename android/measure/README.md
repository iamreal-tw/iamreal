# Android 實機證明量測

這個 debug APK 可在只有畫面操作權限的 Android 手機上，用假卡片量算證明的時間、記憶體和執行緒數。識別碼是 `tw.iamreal.app.measure`，使用 Android 的 debug 簽章。支援 Android 10 以上的 `arm64-v8a` 裝置。這是維護者專用的 debug 量測工具，畫面文字放在量測模組的 `strings.xml`。

## 建置和操作

先照 [重建電路與金鑰](../../circuits/card-proof/README.md) 準備兩代的電路產物。在 `android/` 執行以下指令，`IAMREAL_CARD_PROOF_BUILD` 指向重建目錄。APK 位於 `measure/build/outputs/apk/debug/measure-debug.apk`。

```sh
IAMREAL_CARD_PROOF_BUILD=/absolute/path/to/artifacts \
  ./gradlew -Piamreal.measurement=true :measure:assembleDebug
```

1. 在 Galaxy A06 等級的 4 GB 手機安裝並開啟「證明量測」。進入「設定」，選 G2，關閉「強制單執行緒」和「同一行程連續量測」。
2. 按「開始量測」，等這筆結束，再按下一次。做 5 筆，每筆啟動一個新的證明行程。
3. 進入「設定」，開啟「同一行程連續量測」，保留預填的 3 次。按一次「開始量測」，等到 `連續 3/3` 結束。三筆的 PID 應相同。某筆失敗時，這一輪會停在該筆。
4. 切換到 G3，重做 5 筆新行程與一輪連續 3 筆。要做單執行緒對照時，再開啟「強制單執行緒」。
5. 畫面一次顯示一筆。用「較早」與「較新」翻閱並截圖。按「複製結果」可把全部歷史結果複製成純文字 CSV，再貼到量測紀錄。首列是欄名，其餘依量測時間由早到晚排列，每列一筆。
6. 若系統結束量測行程，重新開啟 App，找到標示「上次未完成」的結果。保留最後記下的階段、分項和系統提供的原因，一起匯出。

## 量法

APK 帶著現有假卡測試使用的憑證、簽章、假清冊、見證資料和公開證明金鑰。量測行程離線執行。連續模式在同一行程依序重跑完整的假卡出證工作量，每次建立並關閉各自的核心 session。預設的三筆用來觀察對應首次、更新、改成別的帳號的三次出證之間，行程還留了多少記憶體。三筆使用同一份已簽署的假卡資料。每次出證前都重新讀取 Android 的可用記憶體估計和 CPU 數。強制單執行緒時，把給核心的可用記憶體設成 0。

時間以 `SystemClock.elapsedRealtimeNanos()` 計。金鑰檢查階段解壓並對映一次以核對雜湊，出證階段再解壓並對映一次，並包含見證生成、組請求和解除對映。總時間含階段間的取樣與寫入，計完總時間才讀結束時的殘留值和 `smaps_rollup`。

- `VmHWM` 是核心記下的行程 RSS 歷史峰值，連續量測的第二筆起會承接前幾筆的值。
- `RssAnon`、`RssFile`、`RssShmem` 分別是匿名頁、檔案對映頁、共享記憶體頁的 RSS。從 `/proc/self/status` 每 500 ms 取樣，也在每個階段的起訖各取一次。每筆分開計算各欄的取樣峰值。各欄可能在不同時間達峰，短於取樣間隔的峰值也可能漏過。
- 每筆離開出證與摘要檢查後，再取一次分項作為殘留值，接著讀 `/proc/self/smaps_rollup`。這是當下的值，量測過程照常由配置器及 Android 管理記憶體。比較連續各筆的殘留值時，也記下出證前的可用記憶體估計。
- `smaps_rollup` 取 `Rss`、`Pss`、`Anonymous` 和 `Pss_File`。PSS 依頁面的共享者分攤，`Pss_File` 是檔案對映頁分攤後的部分。依核心提供的欄位記錄，空白表示沒有取到值。
- 階段起訖與分項變動時，會保存該筆紀錄。若行程中途被終止，「最後取樣」是檔案裡最後保存的分項。Android 回報低記憶體終止時，畫面會標明原因。

遮罩摘要是證明裡 2,048 個 Hyrax 列承諾序列的 SHA-256 前 8 個位元組。它供操作時比對同代的證明樣本。畫面顯示完成前，量測服務會核對發證者（`issuer`）、清冊樹根（`smt_root`）、電路識別碼（`circuit`）、證明長度及 Hyrax 列承諾序列的格式。[模擬器上逐列檢查的方法](../../ios/test-proof-randomness.mjs)

## 量測紀錄欄位

每次嘗試各寫一個檔案到 App 私有目錄的 `files/measurements/<id>.json`。畫面把記憶體換算成 MiB、時間換算成秒。JSON 和 CSV 保留原始單位，CSV 的空欄表示沒有該項資料。

| JSON | CSV | 說明 |
|---|---|---|
| `batchId`、`attempt`、`attemptCount` | `batch_id`、`attempt`、`attempt_count` | 同一行程這一輪的識別碼、這筆的順序、預計筆數。舊資料視為各自一輪 |
| `peakKiB` | `VmHWM_KiB` | 行程歷史 RSS 峰值 |
| `rssPeakKiB` | `RssAnon_peak_KiB`、`RssFile_peak_KiB`、`RssShmem_peak_KiB` | 這筆各分項的取樣峰值 |
| `rssLastKiB` | 各分項的 `_last_KiB` | 最後保存的一次取樣，包含中途終止的結果 |
| `rssEndKiB` | 各分項的 `_end_KiB` | 這筆結束後取到的殘留值 |
| `smapsRollupKiB` | `smaps_Rss_KiB`、`smaps_Pss_KiB`、`smaps_Anonymous_KiB`、`smaps_Pss_File_KiB` | 結束取樣的 `smaps_rollup` 欄位 |
| `status`、`stage`、`error`、`code`、`detail` | `status`、`stage`、`error`、`error_code`、`detail`、`exit_reason`、`interrupted_between_runs` | 結果、最後階段、錯誤或終止原因。匯出時，已無執行中行程的 `running` 標為 `interrupted`。前一筆完成、行程在下一筆開始前終止時，該輪最後一筆的 `interrupted_between_runs` 標為 `true` |
| `id`、`started`、`model`、`android`、`totalBytes`、`issuer`、`single`、`pid` | `id`、`started_unix_ms`、`model`、`android`、`total_bytes`、`issuer`、`force_single_thread`、`pid` | 樣本、開始時間、裝置資訊、發證金鑰和行程資訊 |
| `threads`、`availableBytes`、`times`、`elapsed`、`maskDigest` | `threads`、`available_bytes`、各階段及合計的 `_ns`、`mask_digest` | 執行緒數、估計可用位元組、時間、遮罩摘要 |
