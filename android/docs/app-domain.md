## app 網域

ADR-0036，`GLOSSARY.md`「app 網域」，規格 [#527](https://github.com/iamreal-tw/iamreal/issues/527)。在手機上打開 app 網域的任何網址，裝了 app 就打開 app（Android App Links）；網址送什麼、沒裝 app 時落在哪一頁，見 [app 網域](../../worker/docs/app-domain.md#app-網域)。

- **誰認哪一個**：app 網域跟著 build 連的網站。正式 app 和測試 app 都連測試網站，所以都認 `test-app.iamreal.tw`；開發用 build（和模擬器測試的 `fake`）不認任何 app 網域，不用公開 debug 金鑰的指紋。App Links 的主機定在 `app/build.gradle.kts` 的 `appDomains`，宣告是 `app/src/app-domain/AndroidManifest.xml` 一份，`release`、`trial` 兩個 build type 都用它，主機從 `appDomains` 填進去。`checkManifest` 照 `appDomains` 核對每一種 build 合併後的 manifest（[建置時的檢查](build-checks.md)）。
- **怎麼宣告**：app 的那一個畫面（`MainActivity`）多一個 `intent-filter`：`VIEW`、`DEFAULT`、`BROWSABLE`，`https`，只有主機、不限路徑，`autoVerify="true"`，系統去抓主機的 `/.well-known/assetlinks.json` 驗證。不註冊自訂的網址前綴（#92）。`test.iamreal.tw` 上的連結（第 6 步的 `/hang/<短編號>`）照舊在瀏覽器裡打開。
- **從單張卡面連結打開**：有保存在手機上的島民證明時，`/faces/<代號>` 打開卡面頁並預覽那張卡面。還沒有保存時，在第一次取得的「選一張卡面」預覽那張。下架或不存在的代號照一般開啟處理。只有完整符合 `https://<app 網域>/faces/<代號>` 的網址會預選卡面。有查詢參數或片段的網址照一般開啟處理。從連結進來時預覽的是公開縮圖，持卡人在畫面上操作後才會送含短編號或許可的請求（ADR-0016）。建置的 `checkIncomingLinks` 限定只有 `FaceLink.kt` 能讀開啟 app 的 Intent 網址（#1050）。畫面只有一份：`MainActivity` 是 `singleTask`，不管是瀏覽器、相機、還是在自己的畫面上直接開它的 app（例如內建的瀏覽器）打開，都是把 app 原本的那一個叫到前面；過卡做到一半時，回到原本的畫面。代價是 app 再被打開時，會關掉它自己開在同一個 task 裡、疊在上面的畫面：系統的設定頁（NFC 的設定）和通知權限的詢問（當作沒有允許）。分享面板因此開在自己的 task，分享到的 app 裡寫到一半的貼文不會被關掉。過卡的狀態只在行程的記憶體裡。
- **同一支手機上兩個都裝時**：系統交給最後安裝的那一個（[Add Android App Links](https://developer.android.com/training/app-links/add-applinks)「Check for multiple apps associated with the same domain」）。
- **測試 app 還驗證不過**：它還沒建在 Play Console（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），沒有 Google 產生的簽章金鑰，`assetlinks.json` 還沒列它。在那之前系統不把連結交給測試 app：Android 12 起，沒驗證過的網域在瀏覽器裡打開（[Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks)）。
- **上線那天**：正式 app 改認 `app.iamreal.tw`，和改連正式網站同一個 PR（[三種 app](three-apps.md)）：`appDomains` 的 `release` 換掉。測試 app 的不動。同一個 PR 讓正式 app 不畫畫面最上面「測試網站」的標示（`ui/Widgets.kt` 的 `TestSiteMark` 現在一律畫，`design/copy/app.md`「測試網站的標示」）。

在手機上確認（裝好從 Google Play 下載的 build 之後；Android 14 以下只在安裝或更新時驗證）：

```
adb shell pm get-app-links tw.iamreal.app        # test-app.iamreal.tw: verified
adb shell pm get-app-links tw.iamreal.app.test
adb shell pm verify-app-links --re-verify tw.iamreal.app   # 改了 assetlinks.json 之後重新驗證
```
