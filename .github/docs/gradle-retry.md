## Gradle 拿不到外掛或程式庫時重跑（#573、#825）

跑 Gradle 的六個工作（`checks.yml` 的 `android-apk` 和 `android-jvm`、`cache.yml` 的 `cache-android`、`android-flow.yml` 的 `build-app`、`upload-android.yml` 和 `upload-android-test.yml` 的 `build`）都經過 [`workflows/gradle-retry.sh`](../workflows/gradle-retry.sh) 跑 `./gradlew`。Gradle 因為拿不到外掛或程式庫而失敗時，腳本等一段時間再跑一次。連網最多跑四次，第一次失敗後等 60 秒，第二次後等 120 秒，第三次後等 180 秒。其他的失敗馬上結束，結束碼是 Gradle 的。

`android-apk`、`android-jvm`、`cache-android` 和 `build-app`（`android-flow.yml`）還原了 `~/.gradle/caches` 時，腳本先加上 `--offline` 跑一次 Gradle：這一次 Gradle 只用快取裡的外掛和程式庫解析依賴，不向套件庫查詢（Gradle 的 [Command-Line Interface](https://docs.gradle.org/current/userguide/command_line_interface.html) 的 `--offline`）。

- **為什麼。** 2026-11-27 到 11-28，Gradle 從頭解析依賴時三次失敗在同一個地方，重跑就過：合併佇列裡 #539 的 `android`（run 46045709756、46045982912）和 `upload-android`（run 46050893904）。錯誤都是 `android/build.gradle.kts` 第 2 行的 `org.jetbrains.kotlin.android` 2.4.21「was not found in any of the following sources」，在 Gradle 啟動後十幾秒內。外掛在 Maven Central 上都在，本機空快取從頭解析也成功，判斷是 runner 連 Maven Central 暫時的問題。改到 Gradle 的快取的鍵裡的檔的 PR，在佇列裡一定從頭下載，最容易碰到；上傳的工作流程碰到時要人工重跑。
- **為什麼快取還原了就離線跑（#825）。** 2026-12-01 到 12-02，同一個錯誤出現了 14 次，每一次 `~/.gradle/caches` 都還原了，跑了三次都失敗，前後不到兩分鐘：合併佇列裡 4 次（run 46681244170、46733305110、46803886702、46804839845），PR 上 4 次，`cache-android` 6 次。快取裡有這個外掛，同一份快取在其他的執行裡建置成功；判斷是連得到網路時，Gradle 還是向套件庫查詢這個外掛，查詢沒有成功就回報找不到。加上 `--offline` 之後 Gradle 不向套件庫查詢。快取是 `main` 上用同一組建置檔跑完整個 `gradlew build` 之後存的（[快取](caches.md)），這次建置要的外掛和程式庫都在裡面。
- **快取裡少了東西時。** 離線查不到外掛或程式庫時（Gradle 印 `No cached version of … available for offline mode`，或符合下列任一重試訊息），腳本立刻改用 Central 鏡像的快取，也用 `--offline`。Gradle 依來源 URL 辨識中繼資料的快取。如果 `cache-android` 用鏡像建置成功，還原後也要用鏡像才能找到這份快取。兩次離線都查不到依賴，才印警告並開始連網嘗試。任一次離線遇到編譯錯誤、測試失敗或 `Dependency verification failed`，腳本當場帶著 Gradle 的結束碼停止。[Gradle 的來源快取說明](https://docs.gradle.org/current/userguide/dependency_caching.html#sec:repository_caches)
- **誰告訴腳本快取還原了。** 還原 `~/.gradle/caches` 的步驟有 `id: gradle-caches`，跑 Gradle 的步驟把它的輸出 `cache-hit` 存入環境變數 `GRADLE_CACHE_RESTORED`；值是 `true` 時腳本才離線跑。鍵完全相同才算還原（不設 `restore-keys`）。兩個上傳的工作流程沒有快取，不設這個變數，照舊連網路跑。正式 app 的上傳跑的是它建的那個提交裡的 `gradle-retry.sh` 和下載用的腳本（[正式 app 只建上傳過測試 app 的提交](tested-commit.md)）：那個提交比這項修改舊時，重跑的次數和間隔是修改前的，下載也不重試。
- **認哪些訊息。** 只看 Gradle 對這次失敗的說明，也就是輸出（stdout 和 stderr）裡第一個 `* What went wrong:` 之後的部分；建置過程裡編譯器、測試印出來的字不算，沒有這段說明（例如 Gradle 被砍掉）就不重跑。說明裡有其中一句才重跑：`was not found in any of the following sources`、`Could not resolve`、`Could not GET`、`Could not HEAD`、`Could not download`、`available for offline mode`。有 `Dependency verification failed` 時不重跑：那是下載到的檔和 `android/gradle/verification-metadata.xml` 對不上，不是網路的問題，要馬上看到。`Could not resolve` 也包括重跑也不會過的失敗（例如版本寫錯），這時多跑三次、多等 6 分鐘才失敗。
- **重跑時印什麼。** 每次重跑前印一行 GitHub 的警告（`::warning::`，執行的摘要頁看得到），寫第幾次、Gradle 印了哪一句，例如 `gradle-retry: attempt 1 of 4 failed resolving a plugin or a library (Gradle printed "was not found in any of the following sources"); running it again in 60 seconds`；第四次還是這樣失敗時，同一行的結尾是 `not running it again`。從離線改成連網路時印的是 `gradle-retry: with --offline Gradle did not find a plugin or a library in the restored cache (Gradle printed "…"); running it with the network`。
- **重跑什麼。** 在同一個目錄執行原來的建置工作，保留前一次編好的檔（`device-core/target/`、Gradle 的建置目錄）。這些工作的 `timeout-minutes` 涵蓋所有嘗試與等待。

### 空快取時的來源與診斷（#1154）

Google Maven 只負責 `com.android`、`androidx`、`com.google.android` 及各自的子群組，其他群組由 Maven Central 提供。這項分工同時用在 Gradle 外掛和程式庫。AGP 用到的 Guava、Gson、Protobuf 等 `com.google.*` 群組在 [Google Maven 的群組索引](https://dl.google.com/dl/android/maven2/master-index.xml) 找不到，仍由 Central 提供。

[原始失敗](https://github.com/iamreal-tw/iamreal/actions/runs/47610742593/job/145959712283) 的摘要列出兩個來源，沒有 HTTP 狀態。控制實驗裡，Google Maven 對 Kotlin 外掛的標記 POM 回 503 時，Gradle 在該來源重試三次後就放棄解析，沒有查詢持有 POM 的 Central。限定來源後，Kotlin 外掛只向 Central 查詢。這能排除實驗中重現的路徑，原始執行的失敗來源仍待確認。[Gradle 的來源篩選規則](https://docs.gradle.org/current/userguide/filtering_repository_content.html)

第一次連網建置用原有的日誌層級。第二次起加上 `--info --console=plain`，CI 保留工作進度、編譯和測試錯誤行，以及 Gradle 的失敗摘要。重試結束後，再列出失敗模組在 Google Maven、Maven Central 或其鏡像的請求網址、Gradle 有記錄的 HTTP 狀態，以及只帶來源主機名稱的連線錯誤。摘要沒有模組座標時，只列網路錯誤。這段診斷每次最多顯示 30 條不同的紀錄。

### Maven Central 的備援（#1154）

連網的第 1、3 次建置用 Maven Central，第 2、4 次改用 [Google Cloud 代管的 Central 鏡像](https://docs.cloud.google.com/docs/buildpacks/java#google_cloud_hosted_maven_central_mirror)。外掛與程式庫在同一次 Gradle 執行都用同一個 Central 端點，沿用相同的 SHA-256 驗證。要在本機直接用鏡像，可在 `android/` 執行 `./gradlew --no-daemon build -Piamreal.mavenCentralMirror=true`。

[#1155 的過卡檢查](https://github.com/iamreal-tw/iamreal/actions/runs/47615236622/job/145973755749) 對 Kotlin 外掛標記 POM 的三次嘗試皆收到 Central 的 HTTP 429，橫跨 5 分 14 秒。控制實驗中，Gradle 9.9.1 預設遇到 429 不會查下一個來源。即使設定連線失敗後繼續查詢，Gradle 仍可能只向已解析出中繼資料的來源下載 JAR，因此在下一整次建置切換端點。[Gradle 的來源黏著說明](https://docs.gradle.org/current/userguide/dependency_caching.html#sec:repository_caches)
