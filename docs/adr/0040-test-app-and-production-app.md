---
status: accepted
---

# 兩個商店的 app：測試 app 永遠連測試網站，正式 app 上線起連正式網站

Android 和 iOS 各有兩個商店的 app：測試 app `tw.iamreal.app.test` 和正式 app `tw.iamreal.app`，另外有不上傳商店的開發用 build `tw.iamreal.app.dev`。這一份取代 ADR-0037（只有一個商店的 app）。Android 的簽章金鑰改由 Google 產生，取代 ADR-0036 的「自己產生」。ADR-0036 的其餘部分（只從 GitHub Actions 上傳、建置和上傳分開、可重現的建置）照舊。

## 三種 app

| | 正式 app | 測試 app | 開發用 build |
|---|---|---|---|
| 識別碼（Android、iOS 相同） | `tw.iamreal.app` | `tw.iamreal.app.test` | `tw.iamreal.app.dev` |
| 連哪裡 | 上線前：測試網站。上線起：正式網站 | 測試網站 | 測試網站 |
| 簽的場合字串 | 跟著連的網站 | `iamreal-test:public:0` | `iamreal-test:public:0` |
| 發到哪裡 | Google Play 的測試軌道和正式版、TestFlight 和 App Store | Google Play 的內部測試和封閉測試、TestFlight；永遠不上正式版 | 不上傳商店，維護者用線裝 |
| 給誰 | 封閉測試的測試者；上線後所有人 | 測試網站的測試者 | 維護者 |

- **環境在建置時寫死**，和 ADR-0036 相同。正式 app 連哪個網站是程式庫裡的一個設定，上線那天用一個 PR 改它。
- **app 網域跟著連的網站。** 連測試網站的 build 認 `test-app.iamreal.tw`，連正式網站的認 `app.iamreal.tw`，不用萬用字元；開發用 build 不認任何 app 網域。所以上線前，測試網站的 app 網域同時開正式 app 和測試 app。
- **上線前，正式 app 也連測試網站。** Google Play 新的個人帳號，正式 app 自己要跑 12 位測試者、連續 14 天的封閉測試；那 14 天連測試網站（ADR-0036 的理由：測試者可以重複過卡，正式的證明紀錄不在公開之前開張）。
- **三種 app 能同時裝在一支手機上**，因為識別碼不同。
- **兩個 app 的 Android 簽章金鑰都由 Google 產生**（Play App Signing 的預設）。維護者和 GitHub 都沒有簽章金鑰；CI 只有上傳金鑰（ADR-0036）。
- **iOS 的測試 app 上線前不發給維護者以外的人。** 上線前 iPhone 的測試者用正式 app 的 TestFlight（它連的也是測試網站）。

## 測試網站的最低版本

上線那天，測試網站的最低版本（ADR-0035）調高到正式 app 上線前的每一個 build 之上，還連著測試網站的舊 build 在要 PIN 之前停下來。這一欄只分 Android 和 iOS，不分是哪一個 app，所以：

- **測試 app 和開發用 build 的 build 號碼，一律比正式 app 上線前的每一個 build 大**，上線那天的調高擋不到它們。號碼怎麼編寫在 `android/`、`ios/` 的 README。
- 上線後，測試網站的最低版本只管測試 app 和開發用 build。

## 誰上傳、誰發布

| | 做什麼 | 誰 |
|---|---|---|
| 上傳 | GitHub Actions 建置，傳到 Google Play 的內部測試和 TestFlight；兩個 app 各一個工作流程。測試 app 建最新的 `main`；正式 app 建維護者指定的提交，那個提交要先上傳過測試 app | 維護者手動觸發；維護者電腦上的 coding agent 也可以觸發 |
| 給測試者 | 把一個 build 推到封閉測試、TestFlight 的外部測試 | 維護者在商店的後台按 |
| 發布正式版 | 把正式 app 的一個 build 升到 Google Play 的正式版、送 App Store 審查 | 維護者在商店的後台按 |
| 標籤 | 升上正式版的 build 的提交，推 `android/v…`、`ios/v…` | 維護者；標籤不觸發上傳 |

- **CI 的金鑰只能上傳到測試軌道。** Google Play 的服務帳號在兩個 app 都只有「將應用程式發布至測試群組」。
- **正式 app 只從上傳過測試 app 的提交上傳**（#641）。正式 app 的上傳工作流程一定要給一個提交，建置之前檢查兩件事，任一件不成立就停：這個提交在 `main` 的歷史裡；同一個平台的測試 app 上傳工作流程，在這個提交上成功跑過一次。通過了才建那個提交。測試 app 測了幾天，`main` 這段時間又合了別的 PR；正式 app 建的是上傳過測試 app 的那一個提交，不會帶著之後才合併的 PR。這是 ADR-0036 的「標籤指到的提交，Actions 已經用測試 app 的識別碼建置並上傳過；沒有就直接失敗」，改成手動觸發之後放在這裡。發正式版的步驟和清單寫在 `android/`、`ios/` 的 README。
- **兩個 app 共用 GitHub 的 environment `app-test`。** 兩個工作流程拿的金鑰都只能傳到測試軌道；Apple 的 API 金鑰本來就碰得到帳號裡所有的 app（ADR-0036），分開也沒有隔離。

## 理由

- **這個產品上線後不能在正式網站上測。** 過卡會寫進公開、不能修改的證明紀錄，用掉更換的次數。日後每一次在測試網站上測，都需要一個連測試網站、從商店裝得到的 app；ADR-0037 上線後只剩開發用 build，iPhone 只能用 Ad Hoc 給少數人。
- **正式 app 的 14 天是一次性的成本。** 14 天照 app 算：官方的句子照 app 寫（「must run a closed test for their app」，[App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465)），申請的入口在每個 app 自己的頁面。所以兩個 app 省不掉正式 app 的封閉測試和上線那天的切換，換到的是上線後的測試。
- **內部測試和封閉測試的限制是同一個 app 裡的。** 「A user who opts into your app's internal test is no longer eligible to receive an open or closed test.」（[Set up an open, closed, or internal test](https://support.google.com/googleplay/android-developer/answer/9845334)）。測試 app 的內部測試者可以直接加入正式 app 的封閉測試。
- **Android 的簽章金鑰不自己保管。** 自己產生換到的，是離開 Google Play 之後還能對已經裝的人發更新；這個服務上不了 Google Play 就不成立，不會改成請大家自己裝安裝檔，所以這一項用不到。自己保管的那一份外流時，拿到的人簽的安裝檔，手機會當成這個 app 的更新；這個 app 要輸入 PIN，這條路不留。
- **可重現的建置照樣比得了。** 逐檔比對跳過簽章（ADR-0036「可重現的建置」）；簽的是哪一把，每個安裝檔裡的憑證都看得到。自己產生的金鑰也要交一份給 Google Play，所以兩種做法 Google 都簽得出 app 的更新。
- **iOS 的測試 app 上線前不對外發。** TestFlight 的 app「should be intended for public distribution」（[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) 2.2）；上線前正式 app 的 TestFlight 已經連測試網站，不需要測試 app。

## Considered Options

- **一個商店的 app（ADR-0037）**：少一個識別碼、少一份商店的資料。上線後在測試網站上測只剩開發用 build；開發用 build 的 build 號碼固定是 1，上線那天調高測試網站的最低版本會連它一起擋。
- **正式 app 的封閉測試連正式網站，上線不用切換**：正式的證明紀錄在公開之前開張；測試者過一次卡就沒事可做。
- **測試 app 跑 14 天，正式 app 直接上正式版**：要 14 天照帳號算才成立，官方的寫法是照 app 算。
- **Android 的簽章金鑰自己產生，交一份給 Google Play（ADR-0036 原本的做法）**：離開 Google Play 還能對已經裝的人發更新。代價是多一把外流時簽得出假更新、丟了不能重設的金鑰要保管；而這個服務離開 Google Play 就不成立。
- **兩個 app 各一個 GitHub environment**：Android 上能分開，iOS 分不開；兩把都只能傳到測試軌道。

## Consequences

- **多一個永久佔著的識別碼、多一份商店的資料**：商店頁、資料安全性、內容分級、App 隱私標示，測試 app 要開封閉測試或 TestFlight 對外測試時各填一份。
- **上線當天要改正式 app 連的網站**和它認的 app 網域，調高測試網站的最低版本，並從 `test-app.iamreal.tw` 宣告的 app 裡拿掉正式 app。同一個 PR 讓正式 app 不再畫畫面最上面「測試網站」的標示（`design/copy/app.md`「測試網站的標示」）。已經裝著上線前 build 的手機，系統下次驗證網域之後（Android 14 以下要等更新 app）掃測試的 QR code 落在沒裝 app 時的那一頁；在那之前打開舊 build，也會被最低版本擋在要 PIN 之前。
- **Google Play 下架這個 app 時，已經裝的人收不到更新。** 簽章金鑰在 Google 手上，我們簽不出手機會接受的更新。新 app 的預設就是 Google 產生，第一個版本發到開放測試或正式版之後就換不了（[Use Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)：「can change this default before a release is rolled out in the open testing or production track」）。
- **上線後，商店的測試軌道上，正式 app 是下一版正式版，連正式網站**；在測試網站上測用測試 app。
- **`android/`、`ios/`、上傳的工作流程現在只有正式 app 和開發用 build**，要加測試 app。
