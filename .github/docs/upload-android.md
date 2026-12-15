## 上傳 Android 的 app（#175）

兩個工作流程，一個 app 一個（ADR-0036，[三種 app](../../android/docs/three-apps.md)）：

| 工作流程 | app | 建置 | build 號碼 |
|---|---|---|---|
| [`workflows/upload-android.yml`](../workflows/upload-android.yml) | 正式 app `tw.iamreal.app`：上線前連測試網站、簽測試的證明紀錄的場合字串 | `bundleRelease` | 執行編號 |
| [`workflows/upload-android-test.yml`](../workflows/upload-android-test.yml) | 測試 app `tw.iamreal.app.test`：永遠連測試網站 | `bundleTrial` | 執行編號加 1,000,000 |

兩個檔的工作除了上表和 artifact 的名稱（`android-bundle`、`android-test-bundle`，簽好的各加 `-signed`）、`play-upload.sh` 傳到哪個 app 以外完全相同，`worker/test/workflows.ts` 用同一個函式寫出兩份來比對。分成兩個檔，是讓兩個 app 的執行編號各自數，號碼不會交錯（ADR-0036 的版本號那一段）。下面寫的每一點兩個都適用。

**怎麼觸發。** 只能手動：GitHub 的 Actions 頁面選 `upload-android`（或 `upload-android-test`）、「Run workflow」，分支選 `main`；或在維護者的電腦上 `gh workflow run upload-android.yml --ref main -f commit=<提交>`（測試 app 是 `gh workflow run upload-android-test.yml --ref main`；coding agent 也可以，ADR-0036）。正式 app 要給一個提交，沒給不能觸發；給的提交沒上傳過測試 app 時，`tested` 在建置之前就停（[正式 app 只建上傳過測試 app 的提交](tested-commit.md)）；測試 app 不收任何輸入。推送、合併、別的工作流程都不會觸發它們。一次只跑一個，不取消正在跑的（`concurrency`）；在它跑的時候再觸發，新的那次等著，但同時只能有一次在等：再觸發一次，等著的那次會被取消（「By default, any existing pending job or workflow in the same concurrency group will be canceled and the new queued job or workflow will take its place」，[workflow syntax 的 `concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency)，2026-11-21 讀）。

**工作。** 正式 app 有三個，測試 app 沒有第一個 `tested`。

| 工作 | 拿得到什麼 | 做什麼 |
|---|---|---|
| `tested`（只有正式 app） | 沒有 secret；權杖能讀程式和執行紀錄 | 不在 `main` 上就停。確認給的提交在 `main` 的歷史裡、`upload-android-test.yml` 在它上面成功跑過，把完整的提交編號交給 `build`（[正式 app 只建上傳過測試 app 的提交](tested-commit.md)） |
| `build` | 沒有 secret；權杖只能讀程式 | 不在 `main` 上就停。取出要建的提交：正式 app 是 `tested` 交下來的，測試 app 是最新的 `main`。用 [`android-version.sh`](../workflows/android-version.sh) 算版本。和 `checks.yml` 的 `android` 一樣裝 libc++、Rust、SDK、參數檔，再經過 `gradle-retry.sh` 跑 `./gradlew bundleRelease`（測試 app 是 `bundleTrial`），帶上版本（[Gradle 拿不到外掛或程式庫時重跑](gradle-retry.md)）。它會接著跑 bundle 的檢查（`checkBundle`、`checkManifest`、`checkLibraries`，[建置時的檢查](../../android/docs/build-checks.md)）：識別碼、build 號碼在這個 app 的範圍裡、宣告的 app 網域是 `test-app.iamreal.tw`、連測試網站、沒有正式網站和正式的證明紀錄的場合字串、沒有假卡片和測試的發證金鑰、沒有廣告編號的權限。檢查不過就停，不會上傳。簽哪一份證明紀錄的場合字串由 Kotlin 傳給核心的證明紀錄編號決定（各個 build type 的 `Environment.kt` 的 `PROOF_LOG`），編進 dex 時只是一個數字，bundle 的檢查找不到它；它由 `BuildTest` 的「an app on the test site talks to it and signs for the test log」看著，正式 app 和測試 app 各在自己的 build type 裡跑（`testReleaseUnitTest`、`testTrialUnitTest`），那是 `checks.yml` 的 `android` 每次都跑的單元測試，`main` 上的每個提交都在合併佇列裡跑過（[合併佇列](merge-queue.md)），所以這裡不再跑一次。沒有簽章的 `.aab` 留成 artifact |
| `upload` | environment `app-test` 的三個 secret | 不建置、不跑 Gradle。拿 `build` 留下的 `.aab`，用 [`android-sign.sh`](../workflows/android-sign.sh) 以上傳金鑰簽章，簽好的留成 artifact，再用 [`play-upload.sh`](../workflows/play-upload.sh) 傳到這個 app 的內部測試（app 的套件名稱由工作流程交給它，不寫在腳本裡） |

- **金鑰只在 `upload`。** 兩個工作流程用 environment `app-test` 的同一組 secret（ADR-0036），名稱照 #162：`ANDROID_UPLOAD_KEYSTORE_BASE64`、`ANDROID_UPLOAD_KEYSTORE_PASSWORD` 只在簽章那一步的 `env`，`PLAY_SERVICE_ACCOUNT_JSON` 只在上傳那一步的 `env`。`app-test` 只把 secret 給 `main` 上的工作（#162 的設定），所以在別的分支上觸發時，`build`（正式 app 是更早的 `tested`）先停下來；就算它沒停，`upload` 也拿不到金鑰。
- **跑 Gradle 的工作拿不到金鑰。** Gradle 的外掛、建置腳本、`build-native.sh` 都在 `build` 裡跑；`upload` 只跑釘住的三個 action、runner 上的 JDK（`jarsigner`）和工具（`bash`、`base64`、`unzip`、`awk`、`curl`、`openssl`、`jq`），和同一個提交的兩個腳本。
- **傳上去的就是檢查過的。** `android-sign.sh` 簽完先用 `jarsigner -verify` 驗，再比對簽好的檔和 `build` 留下的檔：每個檔的 CRC-32 相同，只多了簽章的三個檔（`META-INF/MANIFEST.MF`、`UPLOAD.SF`、`UPLOAD.RSA`），否則停下來。
- **app 的簽章金鑰不在這裡。** 上傳金鑰只對 Google Play 證明這個檔是我們傳的；手機上的 app 由 Google Play 用 app 的簽章金鑰重簽。兩個 app 的簽章金鑰都由 Google 產生（Play App Signing 的預設，ADR-0036），維護者和 GitHub 都沒有。
- **新 app 的第一個 build，API 就收了。** Google 的文件說「You can only use this API to make changes to an existing app (that has at least one APK uploaded); thus, you will have to upload at least one APK through the Play Console before you can use this API.」（[Edits](https://developers.google.com/android-publisher/edits)，2026-11-21 讀），但正式 app 的第一個 build 用 API 直接傳上去了，沒有回 `Package not found`（`upload-android.yml` 第一次執行，[run 45928594859](https://github.com/iamreal-tw/iamreal/actions/runs/45928594859)，2026-11-27，#162）。測試 app 的第一個 build 預期一樣；API 不收的話，`play-upload.sh` 失敗、印出 API 的回答，維護者從這次執行的 artifact 下載簽好的 `.aab`（`android-test-bundle-signed`），在 Play Console 傳到內部測試。上傳金鑰不經過維護者的電腦。
- **記錄商店版本（#1771）。** 正式 app 的上傳成功後，用那次 run 的編號執行 `node --experimental-strip-types .github/old-apps/store-builds.ts record <run id>`，開 PR 把那個 build 寫進 `.github/old-apps/store-builds.json`。run 的標題帶著它建的提交（`run-name`）。上線前每個平台只留送審的最新一版（加 `--replace`），上線後記推給持卡人的每一版（[持卡人手上的 app 對新後端過卡](../old-apps/README.md)）。

**版本號**（ADR-0036「版本號和標籤」，照 #176 改的；兩個 app 寫法相同）。

- 顯示的版本（`versionName`）是台灣的日期（UTC+8，沒有日光節約時間），年、月、日不補零，例如 `2026.11.5`、`2026.11.21`。日期取的是 `build` 算版本那一步執行的時候：觸發後排隊排過午夜的話，是隔天。同一天的每次上傳顯示的版本相同，靠 `versionCode` 分。不像網站的標籤那樣加 `.1`：iOS 顯示的版本「The required format is three period-separated integers」（[CFBundleShortVersionString](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleshortversionstring)，2026-11-21 讀），兩個 app 寫法一致（#176）。
- `versionCode` 是這次執行的編號 `github.run_number`，測試 app 再加 1,000,000（`android-version.sh` 的第三個參數，正式 app 給 `0`）。為什麼加 1,000,000：[三種 app](../../android/docs/three-apps.md)（ADR-0036「測試網站的最低版本」）；`app/build.gradle.kts` 擋住正式 app 到 1,000,000、測試 app 不在 1,000,000 到 1,999,999 的 build。執行編號是「A unique number for each run of a particular workflow in a repository. This number begins at 1 for the workflow's first run, and increments with each new run. This number does not change if you re-run the workflow run.」（[Contexts reference 的 `github`](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#github-context)，2026-11-21 讀）。Android 的文件要每一版的 `versionCode` 比前一版大，並說「You can't upload an APK to the Play Store with a versionCode you have already used for a previous version」、「The greatest value Google Play allows for versionCode is 2100000000」（[Version your app](https://developer.android.com/studio/publish/versioning)，同一天讀）。所以：
  - 重跑一次已經傳上去的執行，`versionCode` 和上次相同，會被 Google Play 拒絕；要重新觸發一次
  - 工作流程檔改名，或刪掉再重建，編號會從 1 重新數，比 Google Play 上已有的小，上傳會被拒絕。（文件只說編號是「each run of a particular workflow」，沒有寫改名或重建之後怎麼算；這裡照最壞的情況處理。）要改名或重建時，把工作流程交給 `android-version.sh` 的數加大，讓 `versionCode` 接著往上，而且留在那個 app 的範圍裡
- 沒有改用「從 Google Play 讀最大的 `versionCode` 再加一」：`versionCode` 要在建置時寫進 app，而讀 Google Play 要服務帳號的金鑰，`build` 就得拿到金鑰，或多一個拿金鑰的工作。編號重來的情況只在改工作流程的檔名時發生，改的人照上一點處理。
- 版本由 Gradle 屬性 `iamreal.versionName`、`iamreal.versionCode` 交給 `app/build.gradle.kts`；沒給的建置（拉取請求的檢查、這台電腦）顯示的版本是 `dev`，build 號碼是那個 app 的範圍裡的第一個（正式 app `1`、測試 app `1000000`；開發用 build 固定 `2000000`）。

**對 Google Play 的呼叫**（`play-upload.sh`）。不用第三方的 action 或工具，只用 `curl`、`openssl`、`jq` 照 Google 的文件呼叫：

1. 用服務帳號的金鑰簽一個 JWT，換一個 Android Publisher 範圍的 token（[Using OAuth 2.0 for Server to Server Applications](https://developers.google.com/identity/protocols/oauth2/service-account)）。金鑰經由管線交給 `openssl`，不寫進檔案；token 在紀錄裡遮掉（`::add-mask::`），經由標頭檔交給 `curl`，不出現在命令列
2. 開一個 edit（[`edits.insert`](https://developers.google.com/android-publisher/api-ref/rest/v3/edits/insert)）
3. 把 `.aab` 傳進去（[`edits.bundles.upload`](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.bundles/upload)），Google Play 回它的 `versionCode`
4. 內部測試軌道放一個那個 `versionCode` 的版本，狀態 `completed`，也就是發給軌道上的測試者（[`edits.tracks.update`](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.tracks/update)）
5. 提交這個 edit（[`edits.commit`](https://developers.google.com/android-publisher/api-ref/rest/v3/edits/commit)）

任何一步失敗就停，印出 API 的回答；沒有提交的 edit 不改變任何東西。服務帳號在 Play Console 只有兩個 app 各自的「將應用程式發布至測試群組」和兩項唯讀的權限（#162、ADR-0036），發不了正式版。

**正式 app 已經驗過的**（#162，2026-11-27）：`build` 在 runner 上做得出 `.aab`；上傳金鑰、服務帳號的金鑰在 `app-test` 裡，名稱對得上；API 開的內部測試版本直接是 `completed`；維護者從內部測試裝到手機。

**測試 app 合併之後才驗得到的**（本機驗了腳本和 `bundleTrial`，見[在本機檢查](local-checks.md)；工作流程本身在本機跑不起來）：維護者觸發一次 `upload-android-test.yml`，API 收下測試 app 的 build；從它的內部測試裝到手機、打得開（測試 app 的 Play 後台在 #479）。
