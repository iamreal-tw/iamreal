# 商店的隱私標示

App Store 的「App 隱私權」和 Google Play 的「資料安全性」，兩個 app（`android/`、`ios/`）各要填一份。這一份是填表的依據：app 送出什麼、在兩家各算哪一類、用途、連結與否，每一格對得到 ADR 或程式，和兩家的文件。

- 在兩家的後端照這一份填，是維護者的動作（[#161](https://github.com/iamreal-tw/iamreal/issues/161)、[#162](https://github.com/iamreal-tw/iamreal/issues/162)）
- **對外的承諾是 [`design/copy/privacy/`](../design/copy/privacy/README.md)**，這一份跟著它。app 送出的資料多一類、保存的期限改了，同一個 PR 改 ADR、隱私權說明和這一份（[#94](https://github.com/iamreal-tw/iamreal/issues/94) 第 8 點）；隱私權說明什麼時候要改，照它的 README「什麼時候要改」。這一份同樣：一列裡多一項（例如使用統計多一個按鈕）不加列
- **原則：兩家的文件答不出來的，往多報的方向填**（#94 第 7 點；那裡的理由是少報可能被下架，別人拿公開的程式來對也對得出來）。往多報填的每一格都標「多報」。有五項沒有照這個方向填（第 11 項只有用途沒有），都寫明了為什麼、要多報時怎麼填：「[文件沒有回答的](#文件沒有回答的)」第 2、4、5、9、11 項
- 只管兩個 app。網頁版不經過商店，沒有標示；它收什麼寫在隱私權說明
- iOS 的 privacy manifest（`ios/App/PrivacyInfo.xcprivacy`）裡「收集的資料」照這一份填，填的是 app 現在實際送的那幾列（`ios/README.md`「privacy manifest」）。哪一列從「還沒做」變成有了，那個檔一起改

**這張表照的是 ADR，不是現在的程式**（#274 的留言）。表裡標「還沒做」的，app 現在還沒有送；送審時 app 實際送什麼，就填到哪裡，見「[現在的程式做到哪裡](#現在的程式做到哪裡)」。

兩家文件的出處如下。讀的日期是 2026-11-26；2026-12-05 為了第 15 列再讀一次，這一份引用的原文都還在。

- Apple：[App privacy details on the App Store](https://developer.apple.com/app-store/app-privacy-details/)，下面寫「Apple」加小節的名稱
- Google：[Provide information for Google Play's Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469)，下面寫「Google」加小節的名稱

引號裡的英文是那兩頁的原文。

## 兩家怎麼定義「收集」

| | 原文 | 所以 |
|---|---|---|
| Apple（Data collection） | 「"Collect" refers to transmitting data off the device in a way that allows you and/or your third-party partners to access it for a period longer than what is necessary to service the transmitted request in real time.」 | 送出手機、而且存得比回應那一次請求久的才算 |
| Google（Data collection） | 「"Collect" means transmitting data from your app off a user's device.」 | 送出手機就算。例外是只在記憶體裡處理：「Processing data "ephemerally" means accessing and using it while the data is only stored in memory and retained for no longer than necessary to service the specific request in real-time.」 |
| 兩家 | Apple（Additional guidance）：「Data that is processed only on device is not "collected" and does not need to be disclosed in your answers.」Google（Not in scope for data collection）：只在手機上處理、沒有送出的資料「does not need to be disclosed」 | 沒有離開手機的不報 |
| Google（Data collection） | 「User data collected pseudonymously must be disclosed.」 | 隨機的編號也要報 |

**「連結」只有 Apple 問。** Apple（Data linked to the user）：每一類資料要答它是不是「linked to the user's identity (via their account, device, or other details)」；要算不連結，收集之前要先拿掉識別的東西，之後也不能「tie the data to other datasets that enable it to be linked to a particular user's identity」。Google 那一頁沒有這一題，表單問的是每一類資料是收集、分享還是兩者，和是必要還是使用者可以選（Data usage and handling）。下面的表在 Google 那一欄寫「必要」或「可選」。

## 要報的

每一列是 app 送出手機的一種資料。「依據」是它為什麼存在、存多久；「狀態」是程式有了沒有。

| # | 資料 | 依據 | 狀態 | Apple：類別 | Apple：用途 | Apple：連結 | Google：類別 | Google：用途 | Google：必要 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 宣告的帳號（Threads 的帳號名稱）和島民編號（匿名編號）。寫進公開的證明紀錄，永久 | `spec/record.md`；隱私權說明第 4 段 | 有 | Identifiers › User ID | App Functionality | 是 | Personal info › User IDs | App functionality | 必要 |
| 2 | 沒有成功的送出的內容（帳號、島民編號、題目、證明），和 IP 記在連線紀錄的同一筆，31 天 | ADR-0022；隱私權說明第 5 段 | 有（[#20](https://github.com/iamreal-tw/iamreal/issues/20)） | 同第 1 列：Identifiers › User ID | App Functionality | 是 | 同第 1 列：Personal info › User IDs | App functionality；Analytics（查問題） | 必要 |
| 3 | 送出時的 IP 位址，和從它得出的國家、網路業者的編號。連線紀錄，31 天；Cloudflare 的後台另有抽樣的一份，可查閱最近 31 天 | ADR-0022；隱私權說明第 2、5、6 段 | 有（#20）；Cloudflare 自己的那一份也有 | Location › Coarse Location；Diagnostics › Other Diagnostic Data（多報） | App Functionality | 是 | Location › Approximate location | Fraud prevention, security, and compliance；Analytics（查問題） | 必要 |
| 4 | 送出的結果和錯誤代碼、請求編號、時間、寫成了第幾筆。連線紀錄，31 天 | ADR-0022；隱私權說明第 5 段 | 有（#20） | Diagnostics › Other Diagnostic Data | App Functionality | 是 | App info and performance › Diagnostics | Analytics（查問題）；Fraud prevention, security, and compliance | 必要 |
| 5 | 過卡裝置編號：app 自己產生的隨機編號，31 天換一個。隨使用統計送出（明細 31 天，沒有 IP），也隨送出一筆的請求送出（和 IP、第幾筆記在連線紀錄的同一筆，31 天） | [使用統計規格「The three IDs」](../spec/counts.md#the-three-ids)、ADR-0022；隱私權說明第 5、7 段 | 有（[#433](https://github.com/iamreal-tw/iamreal/issues/433)、[#434](https://github.com/iamreal-tw/iamreal/issues/434)） | Identifiers › Device ID（多報） | Analytics；App Functionality | 是 | Device or other IDs（多報） | Analytics；Fraud prevention, security, and compliance | 必要 |
| 6 | 使用統計：過卡走到哪一步、按了哪些按鈕、感應中途掉線（第幾次感應）、客戶端是 Android 還是 iOS；把同一次過卡的各步接起來的嘗試編號。明細 31 天；加總永久，加總裡沒有編號 | [使用統計規格「A count」及代碼表](../spec/counts.md#a-count)、ADR-0039；隱私權說明第 7 段 | 有（#433、#434） | Usage Data › Product Interaction | Analytics | 是 | App activity › App interactions | Analytics | 必要 |
| 7 | 使用統計：停下來時的錯誤代碼。明細 31 天，加總永久 | ADR-0032、ADR-0016；隱私權說明第 7 段 | 有（#433、#434） | Diagnostics › Other Diagnostic Data | Analytics | 是 | App info and performance › Diagnostics | Analytics | 必要 |
| 8 | 使用統計：過卡的幾個步驟花了多久，分成寫死的幾級。明細 31 天，加總永久 | [使用統計規格「Durations」](../spec/counts.md#durations)；隱私權說明第 7 段 | 有（#433、#434） | Diagnostics › Performance Data | Analytics | 是 | App info and performance › Diagnostics | Analytics | 必要 |
| 9 | 使用統計：手機型號、系統版本、app 版本。明細 31 天；加總按月 | [使用統計規格「A count」](../spec/counts.md#a-count)、[「Totals kept indefinitely」](../spec/counts.md#totals-kept-indefinitely)；隱私權說明第 7 段 | 有（#433、#434） | Diagnostics › Other Diagnostic Data（多報） | Analytics | 是 | App info and performance › Diagnostics（多報） | Analytics | 必要 |
| 10 | 隨每一筆送出、寫進公開的證明紀錄的其他欄位：題目、發證金鑰是第幾代、廢止清冊的樹根、證明。永久 | `spec/record.md`；隱私權說明第 4 段 | 有 | Other Data › Other Data Types（多報） | App Functionality | 是 | 沒有合適的類別，不報（下面第 4 項） | — | — |
| 11 | 回饋：選填的 email。和那一份回饋存在一起，90 天；維護者回信時，往來的信留在維護者的信箱，不受 90 天的限制 | [回饋欄位與上限](../worker/docs/feedback.md#回饋欄位與上限)；隱私權說明第 12 段 | Android 有（[#618](https://github.com/iamreal-tw/iamreal/issues/618)）、iOS 有（[#619](https://github.com/iamreal-tw/iamreal/issues/619)） | Contact Info › Email Address | App Functionality | 是 | Personal info › Email address | App functionality | 可選 |
| 12 | 回饋：使用者寫的內文（從過卡出錯的畫面打開時，第一行先填好請求編號，使用者可以刪掉）。90 天 | [回饋欄位與上限](../worker/docs/feedback.md#回饋欄位與上限)；ADR-0041「不和過卡連起來」；隱私權說明第 12 段 | 同第 11 列 | User Content › Customer Support | App Functionality；Analytics | 是 | App activity › Other user-generated content | App functionality；Analytics | 可選 |
| 13 | 回饋：最多三張截圖，在手機上重新編碼、移除 EXIF 之後送出。90 天 | [回饋欄位與上限](../worker/docs/feedback.md#回饋欄位與上限)；[ADR-0041「回饋收什麼」](adr/0041-feedback-and-admin.md#回饋收什麼)；隱私權說明第 12 段 | 同第 11 列 | User Content › Photos or Videos | App Functionality；Analytics | 是 | Photos and videos › Photos | App functionality；Analytics | 可選 |
| 14 | 回饋：送出時自動帶上的手機型號、系統版本、app 版本，和使用統計同樣的值；加上 app 的 build 號碼（使用統計不帶，#637）。90 天 | [回饋欄位與上限](../worker/docs/feedback.md#回饋欄位與上限)；`spec/counts.md`；隱私權說明第 12 段 | 同第 11 列 | Diagnostics › Other Diagnostic Data（同第 9 列，多一個用途） | App Functionality | 是 | App info and performance › Diagnostics（同第 9 列，多一個用途） | App functionality | 可選 |
| 15 | 選的卡面：持卡人替自己的島民證明選了哪一張。後端照島民編號保存它的代號，到下次換卡面；停用島民證明也不刪除。後端用保存的代號算出每張卡面有幾張島民證明在用 | `docs/api/card-proof.md`「`POST /api/v1/card-face`」；`worker/README.md`「選卡面」；隱私權說明第 4、14 段 | 有（[#731](https://github.com/iamreal-tw/iamreal/issues/731)、[#732](https://github.com/iamreal-tw/iamreal/issues/732)） | Other Data › Other Data Types（多報，同第 10 列）；Usage Data › Product Interaction（多報，同第 6 列） | Other Data Types：App Functionality；Product Interaction：Analytics | 是 | App activity › Other actions（多報） | App functionality；Analytics（多報） | 可選 |

各列的類別為什麼這樣選：

1. **帳號和島民編號。** Apple（Types of data › Identifiers）的 User ID 是「screen name, handle, account ID, assigned user ID, customer number, or other user- or account-level ID that can be used to identify a particular user or account」；Google（Data types › Personal info）的 User IDs 是「Identifiers that relate to an identifiable person. For example, an account ID, account number, or account name.」。帳號名稱本身就是；島民編號是一張卡片一個的編號，和帳號寫在同一筆，一起報。用途是服務本身：公開宣告就是這個 app 做的事。連結填「是」：帳號就是那個身分。
2. **沒有成功的送出**和第 1 列是同一種資料，多出來的是它沒有公開、連同 IP 留在維護者手上 31 天，用來重現問題。Apple 的 App Functionality 包括「minimize app crashes, improve scalability and performance, or perform customer support」；Google 的 Analytics 包括「to monitor app health, to diagnose and fix bugs or crashes」，所以 Google 多勾一個 Analytics。
3. **IP 位址。** 兩家都說照用途報。Apple（Additional guidance）：「Declare the relevant data types based on how you use IP address, such as precise location, coarse location, device ID, or diagnostics.」Google（Data types › Location）：「Approximate location that is inferred, such as via IP address or Access Point Name, must be disclosed here.」後端從 IP 得出國家和網路業者的編號，所以是概略的位置；IP 也用來查問題，Apple 多報一個 Diagnostics › Other Diagnostic Data。用途是限流、擋濫用的連線、查問題（ADR-0022），在 Apple 是 App Functionality（「prevent fraud, implement security measures」），在 Google 是 Fraud prevention, security, and compliance 加 Analytics。IP 當成「裝置的編號」的那一種用法這裡沒有，Device ID 另外因為第 5 列而報。
4. **送出的結果和錯誤代碼**是技術診斷：Apple 的 Other Diagnostic Data 是「Any other data collected for the purposes of measuring technical diagnostics related to the app」，Google 的 Diagnostics 是「Information about the performance of your app. For example battery life, loading time, latency, framerate, or any technical diagnostics.」。
5. **過卡裝置編號。** Apple 的 Device ID 是「Such as the device's advertising identifier, or other device-level ID」；Google 的 Device or other IDs 是「Identifiers that relate to an individual device, browser or app. For example, an IMEI number, MAC address, Widevine Device ID, Firebase installation ID, or advertising identifier.」。它不是系統給的編號，是 app 自己產生、31 天就換的；兩家的文件都沒有講這一種要不要報（下面第 1 項），照往多報填：它在 31 天內指的是同一份安裝，和 Google 舉的 Firebase installation ID 同一種。用途是看同一台裝置的幾次過卡（分析）和查濫用（ADR-0039）。連結填「是」：它和 IP、寫成了第幾筆記在連線紀錄的同一筆，從第幾筆對得到證明紀錄裡的帳號。
6. **使用統計的步驟和動作。** Apple 的 Product Interaction 是「app launches, taps, clicks, scrolling information … or other information about how the user interacts with the app」；Google 的 App interactions 是「Information about how a user interacts with the app. For example, the number of times they visit a page, screenshots taken, or sections they tap on.」。**連結填「是」，理由和 #94 不同**：#94 那時使用統計和 IP 存在同一筆；現在使用統計不存 IP（ADR-0032，2026-11-26 改），但每一筆帶著過卡裝置編號，而過卡裝置編號在連線紀錄裡對得到 IP 和帳號（第 5 列）。Apple 要算不連結，得在收集之前拿掉這種編號，之後也不能對得回去；這裡兩樣都不成立。對得到帳號的只有走到送出的裝置；沒有送出過的裝置，使用統計只連到那個編號，Apple 的「via their account, device, or other details」裡的 device 仍然算。第 7、8、9 列的連結是同一個理由。
   嘗試編號不另外報一類：它只認得一次過卡，隨這一列的使用統計送出（下面第 2 項）。
7. **停下來時的錯誤代碼**是技術診斷，類別同第 4 列。原因是卡片被廢止或暫時停用時，維護者看得出有一台裝置有這樣一張卡片，看不出是哪一張（ADR-0016；隱私權說明第 7 段）。
8. **花了多久。** Apple 的 Performance Data 是「Such as launch time, hang rate, or energy use」；Google 的 Diagnostics 舉的例子有「loading time, latency」。分成幾級而不是確切的時間，類別不變。
9. **手機型號、系統版本、app 版本。** 兩家的資料類別都沒有提到型號或系統版本（下面第 3 項）。它們是為了看哪些型號讀卡失敗而收的，照往多報填成技術診斷那一類。
10. **紀錄的其他欄位。** 兩家的類別沒有一類是它們（下面第 4 項）。Apple 有一類收其他的：Other Data Types 是「Any other data types not mentioned」，照往多報填；連結填「是」，它們和帳號在同一筆。Google 沒有這樣的一類。
11. **回饋的 email。** Apple 的 Email Address 是「Including but not limited to a hashed email address」，Google 的 Email address 是「A user's email address.」。用途是回信給送回饋的人：Apple 的 App Functionality 包括「perform customer support」；Google 的 App functionality 是「Used for features that are available in the app」。Google 的 Developer communications 是「Used to send news or notifications about the app or the developer.」，回覆這一份回饋不是這一種，不勾。連結填「是」：email 本身就是那個身分；回饋的內文和裝置欄位和它存在同一個物件裡，截圖是同一份回饋底下的物件，一起刪除。沒有填 email 的回饋，內文裡留著的請求編號和 Cloudflare 的紀錄，31 天內仍可能對得到那一次過卡（隱私權說明第 12 段），所以第 12 到 14 列也填「是」。
12. **回饋的內文。** Apple 的 Customer Support 是「Data generated by the user during a customer support request」；Google 沒有客服這一類，最接近的是 App activity 的 Other user-generated content：「Any other user-generated content not listed here, or in any other section. For example, user bios, notes, or open-ended responses.」。用途除了回覆（App Functionality），隱私權說明第 12 段寫了用來「改進本網站」：Apple 的 Analytics 是「Using data to evaluate user behavior, including to understand the effectiveness of existing product features, plan new features, or measure audience size or characteristics」，Google 的 Analytics 舉的例子有「to make future performance improvements」，兩家都勾。請求編號只在內文裡、由使用者決定要不要留，不另外報成一類編號（ADR-0041）。
13. **回饋的截圖。** Apple 的 Photos or Videos 是「The user's photos or videos」，Google 的 Photos 是「A user's photos.」。用途同第 12 列。截圖在手機上重新編碼，EXIF 裡的定位和拍攝的裝置不送出（ADR-0041），所以不另外報 Location。
14. **回饋帶的裝置欄位。** 和第 9 列同一類、同樣的值（`spec/counts.md`），用途不同：這裡是看回饋說的問題出在哪一種手機上，屬於回覆和查問題（Apple 的 App Functionality、Google 的 App functionality）。兩家的表單是照類別勾用途，所以第 9 列那一類多勾一個用途，不是多一類。
15. **選的卡面。** 兩家都沒有一類直接講「從清單裡選一個樣子」（下面「文件沒有回答的」第 11 項）。Google 的 Other actions 是「Any other user activity or actions in-app not listed here such as gameplay, likes, and dialog options.」，選一張卡面和它舉的 likes、dialog options 最接近；不填 Other user-generated content，因為卡面不是持卡人自己製作的內容。Apple 用已經報的兩類：選擇本身報成 Other Data Types（「Any other data types not mentioned」）；用它算出每張卡面有幾張島民證明在用，這一部分報成 Product Interaction（「other information about how the user interacts with the app」）。
   用途：島民證明的頁面和預覽圖照選的卡面顯示，是 app 的功能。張數用來排卡面頁的「熱門」，維護者下架一張卡面之前也看得到；這接近 Google 的 Analytics 舉的「to see how many users are using a particular feature」，兩家都多報一個分析。不勾 Google 的 Personalization 和 Apple 的 Product Personalization，理由在「文件沒有回答的」第 11 項。
   連結填「是」：它照島民編號保存，島民編號和帳號在同一筆紀錄裡。
   政治類的卡面：2026-12-05 測試網站的清單上沒有。要上架第一張之前，這一列要重看：Google 有 Political or religious beliefs，Apple 的 Sensitive Info 包括「political opinion」。

第 11 到 14 列在 Google 填「可選」：回饋是使用者自己決定要不要送的，email、截圖也都選填。Google（Data handling）：「you can declare a data type as "optional" where a user has control over its collection and can use the app without providing it; or where a user chooses whether to manually provide that data type.」第 15 列也填「可選」：不選卡面一樣能取得島民證明，那時顯示預設的卡面；持卡人按下換卡面的按鈕，選的那一張才保存。

Apple 有一段「optional to disclose」：使用者在 app 的介面裡自己提供、每次都自己決定要不要給的資料，**而且**「the user's name or account name is prominently displayed in the submission form alongside the other data elements being submitted」，可以不報；它舉的例子就是「data collected in optional feedback forms or customer service requests」。這張表單上沒有顯示使用者的姓名或帳號名稱，最後一個條件不成立，所以照報。Apple：「Data types must meet all criteria in order to be considered optional for disclosure.」

## 兩家各自另外問的

| 題目 | 填 | 依據 |
|---|---|---|
| Apple：這些資料有沒有用來追蹤（Tracking） | 沒有，每一類都是 | Apple（Tracking）：追蹤是把 app 收的資料「with Third-Party Data for targeted advertising or advertising measurement purposes」連起來，或交給資料仲介。app 沒有廣告，不放 IDFA、AAID、`identifierForVendor`，沒有第三方的分析（ADR-0039，照 #94 第 3 點）；Android 的 manifest 移除了 `AD_ID` 的權限（`android/app/src/main/AndroidManifest.xml`） |
| Google：資料有沒有分享給第三方 | 沒有 | Google（Data sharing）列出不算分享的情形。**Cloudflare**：「Transferring user data to a "service provider" that processes it on behalf of the developer.」（隱私權說明第 6 段）。**寫進公開的證明紀錄**：「Transferring user data to a third party based on a specific user-initiated action, where the user reasonably expects the data to be shared」：宣告是持卡人自己在確認的畫面按下的，畫面寫明會公開。文件沒有直接講「公開」這一種（下面第 5 項）；這一格照 #94 填「沒有」。回饋交給 AI 工具那一部分見「文件沒有回答的」第 9 項 |
| Google：傳輸時有沒有加密 | 有 | app 只連 `https://` 的網址（`ios/App/AppEnvironment.swift`、Android 的 `usesCleartextTraffic="false"`）。Google：「Common encryption protocols include TLS (Transport Layer Security) and HTTPS.」 |
| Google：有沒有讓使用者要求刪除資料的方式 | 有，範圍只限回饋：寫信到隱私權說明的信箱，要求提早刪除自己送出的回饋 | 回饋可以來信要求提早刪除，維護者在管理後台刪（ADR-0041；隱私權說明第 12 段），見「文件沒有回答的」第 10 項。其他的資料沒有：證明紀錄只增不改，持卡人可以停用島民證明，已公開的紀錄仍保留（ADR-0005；隱私權說明第 10 段）；連線紀錄和使用統計的明細 31 天自動刪除，個別的要求寫信、個別處理（隱私權說明第 15 段），不是一個刪除的機制。Google 只要求照實答有沒有：「you are required to indicate if you provide such a mechanism.」 |
| Google：帳號 | app 沒有帳號 | 過卡不建立帳號、不登入；宣告的是 Threads 的帳號名稱，不是 app 的帳號 |
| Google：每一類是必要還是可選 | 第 1 到 9 列必要（第 10 列在 Google 不報），第 11 到 14 列（回饋）和第 15 列（選的卡面）可選 | 使用統計和編號不提供退出（ADR-0032、ADR-0039）。Google：「You should not describe collection as optional if it is required for any of your app's users.」回饋要不要送、卡面要不要選，都是使用者自己決定的（「要報的」裡講第 11 到 14 列填「可選」的那一段） |

## 不報的

| 資料 | 為什麼不報 | 依據 |
|---|---|---|
| PIN、姓名、自然人憑證的內容（序號、公鑰）、卡片的簽章 | 不離開手機 | `CLAUDE.md` 的硬限制；隱私權說明第 3 段。兩家：只在手機上處理的不算收集（上面的定義） |
| app 存在手機上的：用過的廢止清冊的版本號、過卡提醒的設定和「問過要不要提醒」的記號 | 不送出 | 廢止清冊的版本號：ADR-0015；提醒的設定：ADR-0016「app 在手機上留下什麼」，哪幾項列在 `docs/api/card-proof/on-the-phone.md`；隱私權說明第 3 段 |
| app 存在手機上的這張島民證明公開的內容（ADR-0016「app 在手機上留下什麼」；哪幾項列在 `docs/api/card-proof/on-the-phone.md`；[#731](https://github.com/iamreal-tw/iamreal/issues/731)、[#732](https://github.com/iamreal-tw/iamreal/issues/732) 做） | 存的不送出，也不隨使用統計送出。持卡人有動作時，請求帶短編號（哪幾個動作，見 `docs/api/card-proof.md`「`POST /api/v1/card-page`」），後端不記，Cloudflare 那一份記什麼見 ADR-0016 那一節和 `docs/api/card-proof/rules.md`。換卡面的請求（`card-face`）不同：它帶許可和選的卡面，剛送出的那一次還帶島民編號（app 把許可存在手機上，存的那一份不送給別人，也不隨使用統計和意見回饋送出，[#902](https://github.com/iamreal-tw/iamreal/issues/902)），不寫連線紀錄，但後端保存這張卡片選的卡面，這一項在第 15 列。許可不另外報：它是後端發的，後端設了簽許可的密鑰時不保存它，只用來核對那一次請求。預覽卡面的請求（`face-preview`）帶短編號和要預覽的卡面的代號，後端都不保存。短編號不另外加一列：它是島民編號的前 10 個字元，這一類反正因為第 1 列報了；請求的 IP 在第 3 列 | ADR-0016；#736「定了的」第 6、25 點；隱私權說明第 3 段由 #731、#732 改 |
| 查卡片現況、拿題目、問設定的請求 | 查卡片現況的請求帶著島民編號，後端不記（[後端的連線紀錄「記哪些請求和欄位」](../worker/docs/connection-log.md#記哪些請求和欄位)）。這一類資料反正因為第 1 列報了；請求的 IP 在 Cloudflare 的那一份，第 3 列 | ADR-0022；隱私權說明第 5 段 |
| 送出回饋的請求的 IP 位址 | 後端只用來限流，不存，也不和回饋一起保存（ADR-0041「不和過卡連起來」）。Apple 的那一句同下一列。IP 這一類反正因為第 3 列報了 | ADR-0041；隱私權說明第 12 段 |
| 回饋裡選的截圖原本的檔案、檔名、EXIF | 不送出：送出的是在手機上重新編碼的圖片，檔名也不送出（[ADR-0041「回饋收什麼」](adr/0041-feedback-and-admin.md#回饋收什麼)，[回饋介面](api/feedback.md#post-apiv1feedback)） | `android/…/feedback/Screenshots.kt`；隱私權說明第 12 段 |
| 使用統計的請求的 IP 位址 | 後端只用來限流，不存（ADR-0032）。Apple（Additional guidance）：「if an authentication token or IP address is sent on a server call and not retained … you do not need to disclose this」。IP 這一類反正因為第 3 列報了 | [ADR-0032「不動的線」](adr/0032-analytics-counts-events-not-people.md#不動的線) |
| 商店自己收的安裝數、各版本的使用量、當機報告 | 不是 app 送出的。Apple（Additional guidance）：「You are not responsible for disclosing data collected by Apple.」Google 的文件沒有講（下面第 6 項） | #94 第 6、7 點；隱私權說明第 13 段 |
| 島民證明上「下載 app」的連結帶的短編號 | 是網頁上的連結帶給商店的，app 不讀（[使用統計規格「Store campaign links」](../spec/counts.md#store-campaign-links)） | 隱私權說明第 7 段 |
| app 裡點開的網頁（常見問題、隱私權說明、Threads） | app 沒有內嵌的網頁，連結交給系統的瀏覽器開（`ios/App/IamrealApp.swift` 的 `UIApplication.shared.open`、Android 的 `Intent.ACTION_VIEW`） | Apple（Additional guidance）：「Data collected via web traffic must be declared, unless you are enabling the user to navigate the open web.」 |
| 寫給維護者的信 | 不在 app 裡 | 隱私權說明第 13 段 |

## 文件沒有回答的

兩家的文件讀過之後答不出來的項目，和照「往多報」怎麼填。

1. **app 自己產生、定期換掉的隨機編號算不算裝置編號。** 兩頁都沒有講自己產生的、會重設或會換的編號。Apple 的 Device ID 只說「or other device-level ID」；Google 舉的例子裡有 Firebase installation ID，是同一種東西，但沒有講換掉的週期有沒有差。**填法**：算，報成 Apple 的 Device ID、Google 的 Device or other IDs（第 5 列）。
2. **嘗試編號要不要報成一類編號。** 它在手機上只在記憶體裡、一次過卡一個，回到主畫面就換（完成之後按「複製連結」的那一筆還帶它，見[使用統計規格「Actions of a card proof」](../spec/counts.md#actions-of-a-card-proof)），但隨使用統計送出，明細在後端留 31 天，所以兩家的定義下都是收集了。Google 那一頁講到，一個「identifier related to a specific in-app event」如果「does not reasonably relate to an individual device, browser or app」，不必報成 Device or other IDs；Apple 沒有講。**填法**：收集了，當成第 6 列使用統計的一部分報；不另外報成一類編號，因為兩家都沒有別的編號類別可以填，而裝置編號那一類已經因為第 5 列報了。所以這一項不改變填出來的結果。
3. **手機型號、系統版本、app 版本算哪一類。** 兩頁的資料類別都沒有提到型號、硬體或系統版本。**填法**：照用途報成技術診斷（第 9 列：Apple 的 Other Diagnostic Data、Google 的 Diagnostics）。另一個可以選的是 Apple 的 Other Data › Other Data Types（「Any other data types not mentioned」）、Google 的 Other app performance data（「Any other app performance data not listed here.」）；填出來同樣是「有收、連結、分析」，選了字面上比較接近的。
4. **題目、發證金鑰是第幾代、廢止清冊的樹根、證明算不算要報的資料。** 它們隨每一筆送出、永久公開。題目是後端發的亂數，樹根是公開的清冊算出來的，證明不透露憑證的內容；發證金鑰是第幾代說的是持卡人的卡片，每一代有幾百萬張。兩家的類別沒有一類是它們，文件也沒有講密碼學的證明。**填法**：Apple 有收其他資料的一類，往多報填成 Other Data › Other Data Types（第 10 列）。**Google 這一格沒有往多報填**：它沒有這樣的一類，最接近的是 Personal info › Other info（「Any other personal information such as date of birth, gender identity, veteran status, etc.」），填了，商店頁會寫成 app 收了生日、性別這一類的個人資料，和實際差得更遠。維護者要照多報填的話，Google 加 Personal info › Other info（App functionality，必要）。
5. **寫進公開的證明紀錄算不算「分享」。** Google 的文件列了「使用者自己發起、而且預期資料會被分享」不算分享，沒有直接講公開給所有人；Apple 的表單不問分享。**這一項沒有往多報填**：#94 把它列在文件沒有回答的項目裡，仍然填「沒有分享」，理由是上面那一條例外的字面涵蓋得到；這一份照維護者那時的決定。往多報的填法是在 Google 把第 1 列的 Personal info › User IDs 標成「收集並分享」，用途 App functionality。
6. **Google Play 自己收的資料（安裝數、Android vitals 的當機報告）要不要由開發者申報。** Apple 的文件寫明不用；Google 那一頁沒有提到 Google Play、Play services 或 Android vitals 自己收的。它的定義是「transmitting data from your app off a user's device」，連同 app 裡的函式庫和 SDK 送出的；app 沒有放 Google 的 SDK（ADR-0039，照 #94 第 3 點），這些不是 app 送出的。**填法**：不報（同 #94）。
7. **IP 位址留在伺服器的紀錄裡怎麼歸類。** 兩家都只說照用途。**填法**：概略的位置，Apple 多報一個診斷（第 3 列）。
8. **Google 的表單在「只在記憶體裡處理」的資料要不要填。** 那一頁有兩句不一樣的話：Data collection 一節說這種資料「needs to be included in your form response」但不會顯示在商店頁，常見問題說「If this use is ephemeral, you do not need to include it in your form response.」。和這一份有關的只有使用統計請求的 IP（限流的使用統計會記著一段時間，不完全符合只在記憶體裡的定義）。Approximate location 反正因為第 3 列報了，所以這一項不改變填出來的結果。
9. **回饋交給 AI 工具算不算 Google 的「分享」。** 維護者處理回饋時，可能把回饋的文字（內文、email、版本和裝置；不含截圖）傳送給 Anthropic 的 Claude（ADR-0041「交給 AI、回信、開票」；隱私權說明第 12 段）。Google 不算分享的情形有「Transferring user data to a "service provider" that processes it on behalf of the developer.」，但文件沒有講 AI 工具算不算 service provider。**現在的填法**：照 Cloudflare 那一格，填「沒有分享」，用的是 service provider 那一條。往多報的填法是在 Google 把第 11、12、14 列標成「收集並分享」，用途 App functionality。**已定**：維持「沒有分享」，Anthropic 當成 service provider（專案擁有者 2026-11-29 定，#618）
10. **寫信要求提早刪除回饋，算不算 Google 問的「要求刪除資料的方式」。** 回饋可以來信要求提早刪除，維護者在管理後台刪（ADR-0041；隱私權說明第 12 段）。Google 只說要照實答有沒有這種方式，沒有講一個寫信的管道算不算。**填法**：「有」，範圍只限回饋，方式是寄信到隱私權說明的信箱要求提早刪除；其他資料照連線紀錄和使用統計那一格，沒有。另一個填法是整格填「沒有」（個別的要求寫信、個別處理，不當成一個刪除的機制）。**已定**：填「有」，範圍只限回饋（專案擁有者 2026-11-29 定，#618）
11. **選的卡面算哪一類。** 兩頁都沒有講使用者從清單裡選的外觀或設定。**填法**：Google 往多報填成 App activity › Other actions（第 15 列），比已經報的多一類；Apple 填成已經報的 Other Data Types 和 Product Interaction，類別和用途都不增加。**用途沒有往多報填個人化**：Google 的 Personalization 是「Used to customize your app, such as showing recommended content or suggestions.」，Apple 的 Product Personalization 是「Customizing what the user sees, such as a list of recommended products, posts, or suggestions」，兩頁都沒有講使用者自己選的外觀算不算。這裡是持卡人指定自己的島民證明長什麼樣子，後端照著顯示，是功能本身；app 沒有用這個選擇替他挑選或推薦內容，「熱門」每個人看到的都一樣。往多報的填法是 Google 的 Other actions 加勾 Personalization，Apple 的 Other Data Types 加勾 Product Personalization，privacy manifest 也一起改。

## 現在的程式做到哪裡

2026-12-05 的狀況：表上第 1 到 15 列，兩個 app 現在的程式都送了。兩個 app 送出手機的是過卡的四個介面要的東西：問設定、查卡片現況、拿題目、送出一筆（`docs/api/card-proof.md`）；使用統計（`POST /api/v1/counts`，`spec/counts.md`）；回饋（`POST /api/v1/feedback`，`docs/api/feedback.md`）；島民證明和卡面的幾個介面要的東西（`docs/api/card-proof.md`，其中後端保存的只有 `card-face` 選的卡面）；和下載公開的清冊的請求。

| 列 | 現在 | 哪裡做的 |
|---|---|---|
| 1、10 | 有 | |
| 2 到 4 | 有：後端替送出一筆的請求寫連線紀錄，留 31 天（`worker/src/connection-log.ts`）。第 3 列的 IP 另外在 Cloudflare 自己的那一份裡，維護者看得到（隱私權說明第 5、6 段） | [#20](https://github.com/iamreal-tw/iamreal/issues/20)（[#441](https://github.com/iamreal-tw/iamreal/pull/441)） |
| 5 到 9 | 有：兩個 app 送使用統計，帶過卡裝置編號、嘗試編號、手機型號、系統和 app 的版本（`android/…/flow/Counts.kt`、`ios/App/Counts.swift`） | Android [#433](https://github.com/iamreal-tw/iamreal/issues/433)（[#470](https://github.com/iamreal-tw/iamreal/pull/470)）、iOS [#434](https://github.com/iamreal-tw/iamreal/issues/434)（[#471](https://github.com/iamreal-tw/iamreal/pull/471)） |
| 11 到 14 | 有：設定頁的「提供回饋」和過卡出錯畫面的「回報問題」打開 app 裡的表單，送 `POST /api/v1/feedback`（`docs/api/feedback.md`；`android/…/feedback/`、`ios/App/Feedback.swift`） | Android [#618](https://github.com/iamreal-tw/iamreal/issues/618)、iOS [#619](https://github.com/iamreal-tw/iamreal/issues/619) |
| 15 | 有：持卡人換卡面時送 `POST /api/v1/card-face`（`android/…/faces/FaceChoice.kt`、`ios/App/Faces.swift`），後端存在 `card_faces`（`worker/src/proof-log.ts`） | Android [#731](https://github.com/iamreal-tw/iamreal/issues/731)、iOS [#732](https://github.com/iamreal-tw/iamreal/issues/732) |

- **送審時照那一版 app 實際送的填。** 連線紀錄和使用統計合併（#441、#470、#471）之後的 build，送的就是第 1 到 10 列。有 #618 的 Android build 送審時，Google 加第 11 到 14 列；有 #619 的 iOS build 送審時，Apple 加，privacy manifest 也一起改。有選卡面功能的 build 送審時，Google 加第 15 列；Apple 不用為它改。[#492](https://github.com/iamreal-tw/iamreal/issues/492) 填 Google 的資料安全性時，已經照第 1 到 9 列填了（第 10 列照上表不報）；之後補的見「[後台填到哪裡](#後台填到哪裡2026-12-05)」
- **請求的標頭不帶手機的東西**（[#444](https://github.com/iamreal-tw/iamreal/issues/444)）。兩個 app 的每個請求，`User-Agent` 都是固定的 `iamreal`（`ios/App/Backend.swift`、`android/…/backend/Backend.kt`）；iOS 的 `Accept-Language` 是固定的 `zh-TW`，Android 不送這個標頭。系統另外加的只有 `Host`、`Accept`、`Accept-Encoding`、`Connection`、`Content-Type`、`Content-Length`，量到的值沒有手機的型號、版本或語言（iOS 的測試 `ios/Tests/UserAgentTests.swift` 逐個請求核對）。所以第 9 列的型號和版本只隨使用統計送出（#433、#434），不在標頭裡
- **`Accept-Encoding` 是系統填的，沒有固定。** 量到的是 iOS `gzip, deflate`、Android `gzip`（2026-11-26，模擬器，本機的 `http://`）。值裡沒有裝置的東西，但不同版本的系統、或正式用的 `https://` 上，列出的壓縮方式可能不一樣，那會間接看得出系統大概是哪一段版本；這一點沒有量過。沒有去固定它，因為自己設這個標頭可能讓系統不再自動解壓縮（#444）
- **#444 之前的 iOS build 送的不一樣**：2026-11-26 在模擬器上量到 `User-Agent: IamrealApp/1 CFNetwork/3860.100.1 Darwin/27.2.0`（app 的名稱和 build、CFNetwork 和系統核心的版本）和 `Accept-Language: zh-TW,zh-Hant;q=0.9`（手機的語言清單），跟著每個請求送出，在 Cloudflare 後台可查閱的那份抽樣資料裡，最近 31 天看得到。送審的 build 要是 #444 之後的
- **多報不是這裡的選項**：還沒有送的東西先填上去，商店頁就寫了 app 沒有做的事（`docs/design/principles.md`：不說得比實際多）

### 後台填到哪裡（2026-12-05）

有選卡面功能的 build 送審之前，兩家的後台都補過一次。之後在後台改了什麼，改這一節和日期。

**Google Play**：[#492](https://github.com/iamreal-tw/iamreal/issues/492) 的紀錄（2026-11-29）只有五類：大概位置、使用者 ID、應用程式互動、診斷資料、裝置 ID 或其他 ID。2026-12-05 補了下面這些，已經儲存，隨下一次送審生效：

| 後台的類別 | 這一份的哪一列 | 用途 | 必要或可選 |
|---|---|---|---|
| 個人資訊 › 電子郵件地址（新勾） | 11 | 應用程式功能 | 可選 |
| 應用程式活動 › 其他的使用者自製內容（新勾） | 12 | 應用程式功能、數據分析 | 可選 |
| 相片和影片 › 相片（新勾） | 13 | 應用程式功能、數據分析 | 可選 |
| 應用程式活動 › 其他動作（新勾） | 15 | 應用程式功能、數據分析 | 可選 |
| 應用程式資訊與效能 › 診斷資料（已勾，多一個用途） | 14 | 加上應用程式功能 | 維持必要：第 4、7、8、9 列是必要 |

新勾的四類都是收集、不分享、不是暫時處理。填的地方：Play 管理中心的「應用程式內容」→「資料安全性」，在「資料類型」勾選，在「資料的使用及處理方式」逐類回答，看過預覽之後提交（Google 的 Complete and submit your form）。

「是否開放使用者要求刪除資料」是選填，後台留空，沒有照「[兩家各自另外問的](#兩家各自另外問的)」那一格填「有」。

**App Store Connect**：「App 隱私權」原本整份空著，2026-12-05 照 `ios/App/PrivacyInfo.xcprivacy` 填了十類，用途和那個檔相同，每一類都是連結、不追蹤：User ID、Coarse Location、Other Diagnostic Data、Other Data Types、Device ID、Product Interaction、Performance Data、Email Address、Customer Support、Photos or Videos。第 1 到 15 列都在這十類裡。還沒有按「發佈」，隱私權政策的網址也還空著；這兩件在上線那天的清單（[#686](https://github.com/iamreal-tw/iamreal/issues/686)）。

## 和隱私權說明逐項對過

2026-11-26 對 `design/copy/privacy.md`（那一天 [#427](https://github.com/iamreal-tw/iamreal/pull/427) 改過的）第 5 段「連線紀錄」、第 7 段「Cookie 和使用統計」：

| 隱私權說明寫的 | 這一份 |
|---|---|
| 第 5 段：送出時記請求編號、時間、結果、錯誤代碼、IP、國家、網路業者的編號、過卡裝置編號；成功的記第幾筆 | 第 3、4、5 列 |
| 第 5 段：送出沒有成功時，內容和 IP 記在同一筆 | 第 2 列 |
| 第 5 段：使用統計不記在連線紀錄，也不記 IP | 「不報的」使用統計請求的 IP；第 6 列連結的理由 |
| 第 5 段：Cloudflare 的後台可查閱最近 31 天抽樣的連線資料 | 第 3 列；分享那一題的 service provider |
| 第 7 段：過卡走到哪一步、停下來時的錯誤代碼 | 第 6、7 列 |
| 第 7 段：按了哪些按鈕 | 第 6 列 |
| 第 7 段：過卡的幾個步驟花了多久，只分成幾段 | 第 8 列 |
| 第 7 段：在 app 裡過卡時的手機型號、系統版本、app 的版本 | 第 9 列 |
| 第 7 段：過卡裝置編號，31 天換；嘗試編號，一次過卡一個 | 第 5、6 列 |
| 第 7 段：使用統計一筆一筆的內容留 31 天，沒有 IP；加總永久，沒有 IP 和編號 | 第 5 到 9 列的「依據」 |
| 第 7 段：打開了哪一種頁面、從哪個網站連過來、造訪編號、瀏覽器和作業系統的種類和版本、讀卡機的名稱 | 只有網頁有，app 不送，不在標示裡 |
| 第 7 段：不放 cookie、沒有其他公司的分析或追蹤程式 | 追蹤那一題 |
| 第 7 段：「下載 app」的連結帶短編號 | 「不報的」 |

沒有一項說的和隱私權說明不一樣。

2026-11-29 加了回饋（第 11 到 14 列，#618），對第 12 段（當時叫「回饋」）：email、內文、截圖、自動帶上的 app 版本、系統版本和手機型號是第 11 到 14 列；IP 只用來限流、不和回饋一起保存，在「不報的」；截圖在裝置上移除拍攝地點和拍攝裝置，在第 13 列和「不報的」；收到 90 天後刪除，在各列的「資料」（依據是 ADR-0041）。不帶過卡裝置編號、嘗試編號、請求編號，請求編號只在使用者留著的內文裡，在第 12 列。

2026-11-29 隱私權說明改寫（#583）之後再對一次：第 5 段改成只記後端開始驗證之後的送出，第 7 段補了頁面的種類、來源網域和短編號，並照 `worker/src/count-totals.ts` 寫手機型號不加總、只在每一筆使用統計裡留 31 天（第 9 列的「加總按月」是 ADR-0039 的寫法，程式還沒加總型號）。這些都不改變標示怎麼填：第 2 列照樣有沒有成功的送出的內容，第 9 列照樣是收、連結、用於分析。

2026-12-03 第 7 段改成寫到類別（#892）之後再對一次：頁面不再列頁面的種類和按鈕的名稱，也不再寫哪些維度按月加總、手機型號加不加總（逐項見[使用統計規格「Totals kept indefinitely」](../spec/counts.md#totals-kept-indefinitely)和 `worker/README.md`「使用統計的加總」；型號的加總見 #958）。上表每一列對到的類別都還在第 7 段，標示怎麼填不變。

對的過程中看到的三處不一致（隱私權說明第 5、13 段和 ADR-0022 的每天統計、第 5 段的依據、ADR-0016 寫的 IP），各份文件都已經改好，標示怎麼填不變。

2026-12-04 第 5、12 段改成寫到類別（#894）之後再對一次：第 5 段不再逐項列八個欄位（上表「第 5 段」那一列寫的八項是連線紀錄實際的欄位，見[後端的連線紀錄「記哪些請求和欄位」](../worker/docs/connection-log.md#記哪些請求和欄位)），第 12 段不再寫截圖最多幾張和 build 號碼（`docs/api/feedback.md`）。上表每一列對到的類別都還在這兩段，標示怎麼填不變。

2026-12-04 第 3 段改成寫到類別（#893）之後再對一次：頁面不再逐項列 app 存的是哪幾項、哪個時機送短編號（清單在 `docs/api/card-proof/on-the-phone.md`、`docs/api/card-proof/card-page.md`），也不提「問過要不要提醒」的記號。「不報的」前三列對到的類別都還在第 3 段，標示怎麼填不變。

2026-12-05 加了選的卡面（第 15 列，#840），對第 4 段「你換卡面時，伺服器會依島民編號保存你的島民證明所選的卡面」和第 14 段的保存期限：兩段都已經寫了，隱私權說明不用改。

2026-12-18 第 4、16 段寫明任何人都能查到哪些島民證明使用同一張卡面，之後會提供卡面對照檔（#1949、ADR-0043），再對第 15 列：app 送出的資料和用途沒有變，兩家的標示和 privacy manifest 不用改。Google 的「分享」維持「沒有」，理由和寫進公開的證明紀錄相同（「文件沒有回答的」第 5 項）：卡面是持卡人自己按下去換的，會顯示在公開的島民證明頁上，隱私權說明和使用條款也寫明任何人都查得到。公布對照檔之前再對一次。

2026-12-26 開啟正式網站公布卡面對照檔的設定，第 4 段的「之後會提供」改成已經提供（#2043），再對第 15 列：app 送出的資料、用途和保存期限都沒有變，對照檔由後端用已經保存的資料產生。兩家的標示和 privacy manifest 不用改，Google 的「分享」維持「沒有」，理由同上一段。
