## 上傳到 Google Play

正式 app 和測試 app 只從 GitHub Actions 上傳（ADR-0036）：維護者在 `main` 上手動觸發 [`.github/workflows/upload-android.yml`](../../.github/workflows/upload-android.yml)（正式 app，建置 `bundleRelease`）或 [`.github/workflows/upload-android-test.yml`](../../.github/workflows/upload-android-test.yml)（測試 app，建置 `bundleTrial`）。測試 app 建最新的 `main`；正式 app 建觸發時給的提交，那個提交要先上傳過測試 app，否則在建置之前就停（[發正式版](release.md)）。兩個都只上傳 commit status `full-flow` 是成功的提交（兩個 app 的完整過卡流程在那個提交上通過，#837；`main` 剛合併了 PR 時，最新的提交要等合併後的測試跑完才能上傳），不是成功的就在建置之前停下（[上傳的提交要有 `full-flow`](../../.github/docs/full-flow.md#上傳的提交要有-full-flow837)）。兩個都跑 `build.gradle.kts` 的 bundle 檢查（[建置時的檢查](build-checks.md)）、用上傳金鑰簽章，傳到那個 app 的內部測試。簽章、上傳、版本號怎麼算，見 [上傳 Android 的 app](../../.github/docs/upload-android.md#上傳-android-的-app175)。

版本由兩個 Gradle 屬性給：`-Piamreal.versionName=2026.11.21 -Piamreal.versionCode=42`（`app/build.gradle.kts`）。沒給的時候顯示的版本是 `dev`，build 號碼是那個 build type 範圍裡的第一個：正式 app `1`、測試 app `1000000`；開發用 build 不收這個屬性，固定 `2000000`。

### 封閉測試

Google Play 的新個人帳號要替正式 app 招募至少 12 位測試者，連續加入 14 天，才能申請正式上架。申請入口在每個 app 自己的頁面，也要照實說明測試期間連的是測試網站。測試者加入時間達標之後，Google 仍可能因參與程度不足而要求繼續測試。見 [新個人帳號的測試要求](https://support.google.com/googleplay/android-developer/answer/14151465)。

同一個 app 的內部測試者收不到封閉測試的 build。已加入測試 app 的內部測試者可以直接加入正式 app 的封閉測試，因為是不同的 app。見 [Play 測試軌道的說明](https://support.google.com/googleplay/android-developer/answer/9845334)。
