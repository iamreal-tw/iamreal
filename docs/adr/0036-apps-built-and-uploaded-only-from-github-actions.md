---
status: accepted
---

# 正式 app 和測試 app 分開，只從 GitHub Actions 建置和上傳到商店

Android、iOS 傳到商店的每一個 build 都由 GitHub Actions 建置和上傳。維護者的電腦只做開發用的建置，用線裝到自己的手機。能上傳到商店的金鑰不放在這台電腦上，和 ADR-0029 對正式網站的做法相同。金鑰由誰、怎麼保管不寫在這裡。

## 三種 app

Android 和 iOS 各有正式 app、測試 app，以及不上傳商店的開發用 build。三種識別碼不同，可以同時裝在一支手機上。識別碼不帶服務的名稱，改名時識別碼照舊。

- **環境在建置時寫死。** app 裡沒有切換環境的設定，後端也不能叫 app 換環境（ADR-0035）。正式 app 上線前連測試網站，Google Play 的封閉測試也一樣；上線起連正式網站。測試 app 和開發用 build 永遠連測試網站。卡片簽的場合字串跟著網站（[場合字串的規格](../../spec/scope.md)）。
- **上線後，過卡的測試在測試網站做。**
- **app 網域跟著連的網站。** 商店的 app 只認所連網站的 app 網域，不用萬用字元；開發用 build 不認任何 app 網域。上線前測試網站的 app 網域同時開正式 app 和測試 app。
- **正式 app 自己跑 Google Play 新個人帳號要求的封閉測試。** 測試 app 從 Google Play 的內部測試、封閉測試和 TestFlight 發給測試者，永遠不上正式版。iOS 的測試 app 上線前只給維護者，其他 iPhone 測試者用正式 app 的 TestFlight。

識別碼、各組態的網站和場合字串見 [Android 的三種 app](../../android/docs/three-apps.md) 和 [iOS 的建置環境](../../ios/docs/build-environments.md)。

## 測試網站的最低版本

最低版本只分 Android 和 iOS（ADR-0035）。同一平台上，測試 app 和開發用 build 的 build 號碼一律比正式 app 上線前的每一個 build 大。商店放行連正式網站的正式 app 那天，把測試網站的最低版本調到這些正式 app 舊 build 之上，還連著測試網站的正式 app 在要 PIN 之前停下來，測試 app 和開發用 build 照樣能過卡。上線後，測試網站的最低版本只管後兩種。

## 版本號和標籤

商店的 build 號碼由各平台的兩個 app 各自遞增。app 和網站的版本各自發，靠後端的介面和 `config` 相容。正式版的提交由維護者推標籤，Android、iOS 和網站的標籤各自分開。coding agent 不推正式 app 的標籤。顯示的版本和 build 號碼怎麼編，見 [Android](../../android/docs/three-apps.md) 和 [iOS](../../ios/docs/upload-to-testflight.md#版本和-build)。

## 誰上傳、誰發布

- **上傳只手動觸發。** 維護者或維護者電腦上的 coding agent 可以觸發。合併到 `main` 或推標籤都不會上傳。兩個 app 在各平台各有一個工作流程，測試 app 建最新的 `main`。
- **正式 app 只從上傳過測試 app 的提交上傳。** 維護者指定提交，建置前確認它在 `main` 的歷史裡，而且同一個平台的測試 app 上傳工作流程在這個提交成功跑過一次；有一項沒過就停。建置只用這個提交。
- **建置和上傳是兩個工作。** 建置的工作拿不到簽章和上傳用的金鑰；只有上傳的工作拿得到。CI 只傳到 Google Play 的內部測試和 TestFlight。
- **維護者在商店後台把 build 給封閉測試者和 TestFlight 外部測試者，也由維護者送審、發布正式版。**

怎麼上傳和發正式版，見 [Android](../../android/docs/release.md)、[iOS](../../ios/docs/release.md) 和[工作流程說明](../../.github/docs/README.md)。

## 金鑰分層

- **兩個 app 的 Android 簽章金鑰都由 Google 產生。** 維護者和 GitHub 都沒有這兩把金鑰。CI 用的是向 Google Play 證明 build 由我們上傳的上傳金鑰，和用來上傳的服務帳號。服務帳號在兩個 app 都只有發布至測試群組的發布權限。
- **iOS 用發布憑證簽章，用 Developer 角色的 App Store Connect API 金鑰上傳。** 這把 API 金鑰能上傳、不能送審，碰得到帳號裡所有的 app。Developer 角色能用 Apple 代管的發布憑證才用它，否則把發布憑證的私鑰放在上傳工作用的 environment。CI 不用 Admin 角色的金鑰。
- **測試 app 和正式 app 共用 GitHub 的 environment `app-test`。** 各上傳工作流程先檢查觸發的分支是 `main`，只有 `upload` 工作使用 `app-test`。Google Play 和 App Store Connect 的兩組權限都止於上傳到測試軌道。

商店的權限見 [Google Play 的服務帳號權限](https://support.google.com/googleplay/android-developer/answer/9844686)和 [App Store Connect 的 API 金鑰權限](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api)。簽章材料和工作分配見 [Google Play 上傳的工作](../../.github/docs/upload-android.md)和 [TestFlight 上傳的工作](../../ios/docs/upload-to-testflight.md#工作)。

## 可重現的建置

建置從第一版就釘死工具鏈的版本和路徑。讓任何人拿一個標籤自己建置、和商店裝的 app 比對，上線後視情況提供。

- **Android**：兩個 app 都關掉了 Google Play 的自動防護，Play 不會改動上傳的程式碼。比對的做法見 [Android 的建置檢查](../../android/docs/build-checks.md#比對從-google-play-裝的-app)。
- **iOS**：用同一份核心和電路的原始碼。App Store 會對執行檔加 DRM，手機上從 App Store 裝的那一份比不了，對外照實寫。見 [iOS 的上傳說明](../../ios/docs/upload-to-testflight.md#比對從-app-store-裝的-app)。

## 怎麼判斷一個修改有沒有越線

看改完後同一個 build 從哪裡建、誰能上傳和發布、哪個工作拿得到哪把金鑰、裝到手機後連哪個網站和簽哪個場合字串。再確認上線時能擋掉還連測試網站的正式 app 舊 build，測試 app 和開發用 build 還能過卡。

- **不用改這一份**：上面的決定和上線的界線都還成立，例如重排發布清單、調整 build 號碼的編法而不改大小關係、補上 Android 比對的指令。改這份 ADR 指到的文件和對應的實作。
- **先改這一份**：其中一條不再成立，例如讓建置的工作拿到上傳金鑰、讓正式 app 用沒上傳過測試 app 的提交、讓 app 執行時切換網站，或對外承諾可以比對 iOS 商店的 build。

## 理由

- 過卡會寫進公開、不能修改的證明紀錄，用掉更換的次數。正式 app 的封閉測試連測試網站，測試者才能重複過卡、試錯，測試的證明紀錄可以清空，正式的證明紀錄也能等到公開才開張。兩個商店的 app 讓上線後仍能從商店裝到連測試網站的 app。
- 正式 app 的封閉測試是一次性的成本，Google Play 的申請照 app 算；同一個 app 才有內部測試和封閉測試互斥的限制。上線前 iPhone 的測試者已有正式 app 的 TestFlight 可用。見 [Google Play 封閉測試](../../android/docs/upload-to-google-play.md#封閉測試)和 [TestFlight 上傳說明](../../ios/docs/upload-to-testflight.md#上傳之後維護者做的)。
- 維護者用線裝就看得到開發結果。送審和發布由維護者手動做，CI 只需要上傳的權限。正式 app 用同一個提交建置，才不會帶上測試 app 上傳之後合進 `main` 的程式。
- 這個 app 要輸入 PIN。Android 簽章金鑰在手上如果外流，其他人簽的更新手機也會接受；自己產生同樣要交給 Google，逐檔比對本來就跳過簽章，安裝檔裡的憑證也照樣看得見。iOS 的發布憑證可以撤銷重發，商店已發布的 app 不受影響，已上傳、還沒送審的 build 可能失效。見 [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)和 [Apple 的憑證說明](https://developer.apple.com/help/account/certificates/certificates-overview/)。
- 要讓大家信任的是 app 沒有惡意程式，這靠公開的原始碼。證實商店的 build 和公開的程式碼相同是額外的好處，所以放在上線後視情況做。

## Considered Options

- **只用一個商店的 app**：少一個識別碼和一份商店資料，但上線後只剩不上傳商店的開發用 build 能連測試網站，iPhone 用 Ad Hoc 只能給少數人。
- **在 app 裡切換環境**：同一個 build 可以試兩邊，但設定或後端就能讓 app 換網站和場合字串。
- **維護者的電腦也上傳測試 app**：用起來和測試網站相同，但電腦上會多一把碰得到正式 app 的 Apple 金鑰。
- **合併到 `main` 就上傳測試 app**：測試者每個提交都收到更新，macOS 的建置也要多跑。
- **推標籤再核准上傳正式 app**：上傳時就要推標籤，現在標籤指向真正發布的提交。
- **Android 的簽章金鑰自己產生，再交一份給 Google Play**：離開 Google Play 還能發更新，但要保管一把丟了不能重設、外流就能簽假更新的金鑰。
- **Android 的簽章金鑰放 GitHub 並在 CI 用它簽章**：CI 外流就是不能重設的簽章金鑰外流。
- **CI 用 Admin 角色的 Apple API 金鑰，憑證由 Apple 代管**：少放一把私鑰，卻讓 CI 能送審和改帳號設定。
- **兩個 app 各一個 GitHub environment**：Android 能分開，iOS 的 API 金鑰碰得到兩個 app，上傳權限仍然止於測試。
- **CI 直接送審、發布**：少按一次，卻要把能發正式版的權限交給 CI。
- **Android 和 iOS 共用一個標籤**：常常只有一個平台要修。
- **app 的標籤和網站共用 `v*`**：發 app 的標籤也會觸發網站部署。
- **用測試 app 跑封閉測試，正式 app 直接上架**：Google Play 的申請照 app 算，正式 app 還是要自己跑。
- **正式 app 的封閉測試連正式網站**：正式的證明紀錄得先開張，測試者過一次卡就沒事可做。
- **封閉測試放還不能過卡的 build**：測試者沒有東西可用，Google Play 也有[最低功能要求](https://support.google.com/googleplay/android-developer/answer/9898783)。
- **上線前備好 Android 的逐檔比對步驟，公開跳過的檔和欄位**：能證實商店的 build 和某個標籤建出的相同；讓人信任 app 沒有惡意程式，靠的是公開的原始碼。

## Consequences

- 多一個永久佔用的識別碼、多一份商店資料。上線後，正式 app 在商店測試軌道上的 build 是下一版正式版，過卡會寫進正式的證明紀錄；在測試網站上測用測試 app。
- 上線當天，同一個 PR 切換正式 app 的網站和 app 網域、拿掉「測試網站」標示，並從測試網站的 app 網域宣告拿掉正式 app。測試網站的最低版本不在這個 PR 調，等商店放行連正式網站的正式 app 那天另調：新版通過審查之前調高，測試者沒有新版可以裝。測試者用同一個識別碼照一般更新收到正式版。調高之後，舊 build 可能還會被系統打開，但會在要 PIN 之前停下來。見 [Android](../../android/docs/app-domain.md)、[iOS](../../ios/docs/app-domain.md)和[網站](../../worker/docs/app-domain.md#上線那天)的切換步驟。
- 每次發正式版之前，同一平台要先用該提交上傳一次測試 app。iOS 兩個 app 的上傳權限沒有隔離，API 金鑰外流時兩個 app 都可能收到上傳的 build，送審仍由維護者手動做。
- Google Play 下架 app 時，維護者簽不出手機會接受的更新。這個服務不會改成請大家自行安裝；Google 產生簽章金鑰的選擇在第一個版本發到開放測試或正式版之後就不能改。
