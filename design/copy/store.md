# 商店頁（Google Play、App Store）

兩個商店的商店頁上的文字，和給審查人員的說明。維護者在 Play Console 的商店資訊和「應用程式存取權」（App access）、App Store Connect 的 App 資訊和審查備註，逐字從這裡貼。名稱、截圖、圖示、上架的地區在「[app 的名稱、商店頁和上架的地區](https://github.com/iamreal-tw/iamreal/issues/154)」定。原則在 `docs/design/principles.md`。

- 商店頁不在原則「首頁和事實頁」列的說明和號召的那幾處裡，照事實頁寫：看的人在這裡決定要不要裝一個會要 PIN 的 app。所以帳號照「有人用一張台灣國民的自然人憑證，表示這個帳號是台灣人」寫，不寫「台灣人持有」「真人」。全篇不寫「背書」「宣告」「名額」「過卡」：卡片和帳號的關係寫「對應」
- 只寫繁體中文。給審查人員的說明寫英文：Google 要登入的資料和說明是英文（[Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)）
- 名稱和完整說明兩個商店共用。兩個 app 寫法不同的地方，這裡寫「手機」，不寫 Android、iPhone
- 字數照 Google 的上限：簡短說明 80 字、完整說明 4,000 字，全形和半形一樣算一個字（[Add preview assets](https://support.google.com/googleplay/android-developer/answer/9859152)：「Character limits apply to both full-width and half-width characters.」）。程式碼區塊裡的字就是要貼的字，空一行是分段
- 不寫排名和使用者的推薦，不重複關鍵字（[Metadata](https://support.google.com/googleplay/android-developer/answer/9898842)）
- 主詞照原則「文字的寫法」的「主詞」：經營的人做的事寫「我們」，連經營的人也做不到的事寫「維護者」
- `{site}` 是 app 連的網站：正式 app 連正式網站，貼的時候換成 `iamreal.tw`（ADR-0036），和商店頁的網址一起（#491）

## 1. 名稱

```
島民證明
```

不加副標或關鍵字（#154 的結論）。手機主畫面上的名稱是另一個欄位，在 `app.md`「主畫面上的名稱」。

## 2. 簡短說明

Google Play 的「簡短說明」，商店頁最先看到的一句（[Add preview assets](https://support.google.com/googleplay/android-developer/answer/9859152)：「The first text users see when looking at your app's detail page in Google Play.」）。App Store 用不用這一句、副標題填什麼，送 App Store 時另外定（#154 的結論：先定 Play 要的部分）。

```
用手機感應你的自然人憑證，替你的 Threads 帳號取得一張島民證明。
```

- 36 個字（半形的空格也算）
- 「一定要有」的四件事（不是政府發的認證、自然人憑證和 PIN 不離開手機、沒有帳號、沒有廣告）都在完整說明裡，這一句只講 app 做什麼。家人那一句不放在這裡（#154 的結論）

## 3. 完整說明

Google Play 的「完整說明」、App Store 的「描述」。

```
在 Threads 上，很難分辨一個說自己是台灣人的帳號，是不是真的台灣人。用手機感應自然人憑證，就能替你的帳號取得一張島民證明，不必公開姓名和身分證字號。

需要準備有效的實體自然人憑證、卡片的 PIN 碼，和有 NFC 功能的手機。

每一張島民證明都需要一張自然人憑證：一張卡同一時間只能對應一個 Threads 帳號，最多改 5 次。要假扮成很多個台灣人，就得有很多張卡。

取得島民證明後，會獲得一個公開的頁面，可以把該頁面的連結放上你的 Threads 個人檔案。點開的人會看到兩件事：有人用一張台灣國民的自然人憑證，表示這個帳號是台灣人；上次簽署是幾天前。

本 app 由一位台灣的軟體工程師個人開發及維護。不用註冊、不用登入 Threads，沒有廣告。島民證明不是 Threads 或政府發的認證。

怎麼取得（大約 3 分鐘）
1. 感應卡片
2. 填上你的 Threads 帳號
3. 輸入 PIN 碼，再感應一次卡片
4. 確認要公開的內容
5. 把連結加到你的 Threads 個人檔案

要知道的事
· 自然人憑證、PIN 碼和姓名不會離開手機，除非你自己寫在回饋或附在截圖裡
· 你填過的帳號和簽署日期會公開，看得出是同一張卡填的，紀錄無法刪除
· 我們會收到連線的 IP 位址（保存 31 天）和 app 的使用統計，詳見隱私權說明：{site}/privacy

常見問題：{site}/faq
原始碼：github.com/iamreal-tw/iamreal
```

- 維護者 2026-12-16 改寫成這一版：原本的 1,771 字太長，一般用戶不一定讀得完、看得懂。改成先講為什麼和會得到什麼，再講要準備什麼；卡片怎麼檢查、簽章幾次、PIN 碼何時清除、手機上存了什麼這些細節，改由 `privacy/` 和 `faq.md` 說明，這裡用連結帶過去。語體刻意比「兩層語體」的成段說明輕（「怎麼取得」「不用註冊」「就得有很多張卡」）：讀的人多半是在 Threads 上看到別人的島民證明、點進商店頁的一般用戶（`docs/design/principles.md`「底線和預設做法」：語體是預設做法）
- 第一段：「很難分辨一個說自己是台灣人的帳號，是不是真的台灣人」講的是要解決的問題，不寫「真人」「網軍」；「不必公開姓名和身分證字號」和 app 主畫面的說明（`app.md`「還沒有島民證明時」）同一句
- 「需要準備」：「有效的」照 `GLOSSARY.md`；寫「實體」就排除了行動自然人憑證。不寫「本國國民」（維護者 2026-12-16 定，商店頁寫簡潔）：第四段寫了「台灣國民的自然人憑證」，app 主畫面在感應之前就顯示非本國國民的卡片不能用（`app.md`「還沒有島民證明時」）；過期、廢止、第一代的卡片，app 在第 1 步停下並說明（`card-proof.md` 第 2 步的 app 停止原因）
- 第三段：「同一時間只能對應一個 Threads 帳號，最多改 5 次」是 `GLOSSARY.md`「名額」：帳號可以更換（`faq.md`），所以寫「同一時間」，也寫次數的上限；次數按平台算，所以寫「Threads」。寫「需要一張自然人憑證」，不寫「用掉」：卡片照常可用，「用掉」會被讀成卡片被消耗。最後一句只講這個限制帶來的結果，不寫「有效」：商店頁照事實頁寫，`why.md` 的「能有效增加假扮台灣人的成本」是首頁層的語氣
- 第四段：帳號照「有人用一張台灣國民的自然人憑證，表示這個帳號是台灣人」寫（本檔開頭）。原本還有「從島民證明看不出這個帳號屬於誰。取得島民證明也不代表這個帳號背後是真人」，拿掉了：一般用戶看不懂；「有人……表示」本身就說了這是持卡人的表示，不是認證，帳號屬於誰已在第一段寫了不公開。也不寫原稿的「他們再依此自行判斷」：讀的人不知道「他們」是誰。不寫「專屬的」頁面：短編號可能對到兩張以上的卡片（`GLOSSARY.md`「短編號」）。看到的兩件事用分號分開：第一件裡有逗號，寫「，以及」會讀成持卡人表示了兩件事
- 第五段：「島民證明不是 Threads 或政府發的認證」和 app 主畫面最下面那一句（`app.md`）相同。原本排在第一句的「不是政府或內政部的 app」併進這一段：Google 不讓 app 假稱和政府有關（[Deceptive Behavior](https://support.google.com/googleplay/android-developer/answer/9888077)：「Don't falsely claim affiliation with a government or an established entity when not properly authorized to do so.」），這一段寫了誰開發、不是政府發的認證；維護者考慮過放第一段，定在第五段。「個人開發及維護」是 `privacy/` 第 1 段改成「Opass Chang 與他所信任的維護者」（ADR-0041）之前的寫法；商店頁要不要跟著改，還沒定。「不用註冊、不用登入 Threads，沒有廣告」：Android 不帶第三方的程式庫、拿掉 `AD_ID`（`android/README.md`「建置時的檢查」），iOS 沒有第三方的套件、不連結 `AdSupport`（`ios/README.md`）
- 「怎麼取得」是 app 的流程裡要持卡人做事的五步，做的事和順序照 `card-proof.md`「app 的來意和步數」，只寫持卡人做的動作。「大約 3 分鐘」和過卡提醒的通知（`app.md`）相同
- 「要知道的事」只留會改變要不要裝的三件：卡片的資料不離開手機，例外是自己寫在回饋或附在截圖裡的（`privacy/` 第 2、3 段；ADR-0041 定了「不會離開」要帶著這個例外）；填過的帳號和簽署日期公開、看得出是同一張卡填的、紀錄無法刪除（`privacy/` 第 2、4、10 段：換帳號前後的紀錄可以透過島民編號對照）；IP 位址保存 31 天和使用統計（`privacy/` 第 2、7 段）。下面這些原本寫在這裡，現在只在 `privacy/` 和 `faq.md`：零知識證明、島民編號這個名稱、發證金鑰的代別、可以停用但紀錄保留、取得卡片和 PIN 碼的人查得出對應過的帳號（`faq.md`「我的個資會外流嗎？」）、Cloudflare 抽樣的連線資料、依法調閱、臨時裝置編號和它串連得起同一支手機、手機上存的資料、家人用同一支手機、更新的提醒。原本家人那一句照 #154 的結論寫成一句事實，這一版和其他細節一起拿掉
- 這一份改了使用統計、保存期限時，和 `privacy/` 一起改
- 字數：656 字（換行也算一個字，`{site}` 換成 `iamreal.tw` 之後）
- 正式 app 連測試網站的那段期間，完整說明的最前面多一段說它連測試網站、證明紀錄會清空；改連正式網站的同一個 PR 拿掉了，商店後台的那一段和 #491 同一天拿掉

## 4. 給審查人員的說明

Google Play 的 App access 按「+ Add new instructions」，貼在「Any other instructions」那一欄（[Prepare your app for review](https://support.google.com/googleplay/android-developer/answer/9859455)）。沒有帳號，所以沒有使用者名稱和密碼。Google 的說明頁沒有寫這一欄的字數上限，Play Console 上是 500 字元（[#492](https://github.com/iamreal-tw/iamreal/issues/492) 填的時候發現）。下面「Google Play」那一段 4,361 個字元貼不下，那一欄貼「Play 的摘要」那一段。不提供示範模式（會是一條不讀卡的路）。Android 的實機過卡影片在封閉測試送審前就附（#585，改掉 #154「被退回才補影片」的結論），連結只放在「Play 的摘要」。之後 Apple 的審查備註也寫在這一段。

### Google Play

```
This app cannot be used without three things: a Taiwan Citizen Digital Certificate (自然人憑證, a physical smart card issued by Taiwan's Ministry of the Interior; the app accepts only the cards of nationals of Taiwan), the card's PIN, and an Android phone with NFC. There is no account, sign-up or sign-in in the app, so there is no username or password to give. There is no demo mode: past pressing 開始感應 (Start) on the first step, nothing can be done without the card.

The app is not made by, and not affiliated with, the government of Taiwan or its Ministry of the Interior. It uses the Ministry's public list of revoked certificates.

What the app does: a cardholder taps the card on the phone to declare one Threads account for that card. The phone makes a zero-knowledge proof, and the server adds it to a public, append-only log (the proof log). The result is a public web page, {site}/p/ followed by 10 characters, that the cardholder links from their Threads profile. The page shows that a citizen card, valid when it signed, declared this account; it does not say who the cardholder is. The card's certificate, the PIN, the cardholder's name and the card's signatures stay on the phone.

Without a card, you can see:
- The home screen: what an island proof is for, the button 取得我的島民證明 (Get my island proof), what is needed, and a picture of an example. Two questions expand. 為什麼一定要實體的卡片？ (Why a physical card?) explains why the mobile version of the certificate cannot be used. 還沒有自然人憑證，怎麼申辦？ (No card yet?) explains how to get one; 找附近的戶政事務所 (Find a nearby household registration office) opens the phone's map app with that search, and the second link opens the Ministry's certificate authority site. At the end of the screen, 常見問題 (FAQ), 使用條款 (Terms) and 隱私權說明 (Privacy) open the website in the browser.
- 設定 (Settings), at the top right of the home screen: the app's version, a feedback form, and links to the FAQ, the terms and the privacy page.
- The first step, after 取得我的島民證明: 感應卡片 (Tap card), with an animation of where to hold the card. Its button 開始感應 (Start) opens a panel that waits for a card; 取消 (Cancel) closes it. The screens for the username and the PIN come only after a card was read.
- On a phone without NFC, the home screen is replaced by 這支手機不能感應卡片 (This phone cannot read the card), which points to the website and a card reader instead.

With a card, the first time has six steps:
1. 感應卡片 (Tap card): the cardholder holds the card to the phone; no PIN is needed. The app reads the certificate over NFC and checks it: issued by the Ministry of the Interior, a national's card, within its validity, and not on the Ministry's revocation list (it downloads the list). The screen then shows the name on the card, partly masked.
2. 你的 Threads 帳號 (Your Threads account): the cardholder enters a Threads username.
3. 用自然人憑證簽署 (Sign with the card): the screen shows what is signed. The cardholder enters the card's PIN and holds the same card to the phone again. The card signs twice, and the app asks the server which Threads account this card has declared. The PIN stays in the phone's memory until the card no longer needs it, and is cleared at once when the app is left or the phone is locked.
4. 確認公開 (Confirm): the screen lists what will be published. Nothing is published until the button is pressed. On confirming, the phone computes the zero-knowledge proof, and the app sends it. The proof log records it.
5. 選一張卡面 (Choose a design): the picture of the card, and other designs to choose from.
6. 放到 Threads 個人檔案 (Add to Threads profile): the link of the card's page, a button to copy it, a button to open the account's Threads profile, and how to add the link to it.

The app then returns to the home screen, which now shows the card, with 分享到 Threads (Share to Threads), which opens the Threads composer with a line of text and the link of the card's page, and 更新島民證明 (Update), which takes one screen: it lists what will be published, the cardholder enters the PIN and holds the card to the phone once, and it is published as soon as the card has signed. The first time, it also asks once whether to set a reminder to update: 開啟提醒 (Turn on reminder) opens a screen to choose every one, three or six months; it is a local notification the phone schedules, and nothing goes to a server.

Questions about the app: contact@iamreal.tw
```

- Google 要「specific instructions for accessing restricted areas of your app」，而且要英文（[Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)）。照票上的三件事寫：要什麼、沒有卡片時看得到哪些畫面、有卡片時每一步做什麼。只描述 app 做什麼，不說它安全、可信
- 中文的畫面名稱和按鈕照 `card-proof.md`、`app.md` 原樣寫，括號裡是英文：審查人員在畫面上看到的是中文
- 說到內政部，只寫一件事實：用的是內政部公開的廢止清冊（`privacy/` 第 13 段「內政部」）
- 進行中畫面的計時照 `card-proof.md` 第 5 步的 app 段
- 信箱和 `privacy/` 第 1 段相同
- `{site}` 和完整說明的相同

### Play 的摘要

貼在 Play Console「應用程式存取權」（App access）的「其他資訊」欄的就是這一段（#492）。流程重排之後（#740）改過，帶著新流程的版本送審時要重貼，重貼之後和後台逐字相同。

```
Needs a Taiwan Citizen Digital Certificate (自然人憑證, a physical smart card), its PIN and an NFC phone. No account or password. Without a card you can see the home screen, Settings (設定, top right) and step 1 up to the panel waiting for a card. With a card: tap, enter a username, enter the PIN and tap again, confirm; the phone makes a zero-knowledge proof and gives a public link for the Threads profile. Not affiliated with Taiwan's government. Video: {video}
```

- `{video}` 以外 451 個字元；YouTube 的連結約 41 個字元，換上之後約 492 個字元，那一欄上限 500 字元。換上連結後再數一次
- `{video}` 是審查用的 Android 實機過卡影片（[#585](https://github.com/iamreal-tw/iamreal/issues/585)），YouTube 不公開。連結不寫進程式庫：影片裡看得到過卡的 Threads 帳號和卡面。實際的連結在維護者那裡，貼的時候換掉
- 為了擠進影片的連結，比原本的摘要少了卡片由內政部發的那幾個字和「sign-up」：沒有帳號已經說了不用註冊，和政府無關在最後一句
- 是上面「Google Play」那一段的短版：要什麼、沒有帳號、沒有卡片時看得到哪些畫面、有卡片時的步驟、和政府無關。那一段改了步驟、畫面名稱這類事實時，這一段跟著改，並重貼到後台

### App Store

還沒寫。iPhone 的感應是系統的面板（`card-proof.md`「app：感應的面板」）；#154 的結論是 Apple 要附實機的影片，送 TestFlight 對外審查之前，影片另外做，說明另外寫。
