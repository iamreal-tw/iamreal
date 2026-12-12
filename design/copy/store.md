# 商店頁（Google Play、App Store）

兩個商店的商店頁上的文字，和給審查人員的說明。維護者在 Play Console 的商店資訊和「應用程式存取權」（App access）、App Store Connect 的 App 資訊和審查備註，逐字從這裡貼。名稱、截圖、圖示、上架的地區在「[app 的名稱、商店頁和上架的地區](https://github.com/iamreal-tw/iamreal/issues/154)」定。原則在 `docs/design/principles.md`。

- 商店頁不在原則「首頁和事實頁」列的說明和號召的那幾處裡，照事實頁寫：看的人在這裡決定要不要裝一個會要 PIN 的 app。所以帳號照「有人用一張台灣國民的自然人憑證，表示這個帳號是台灣人」寫，不寫「台灣人持有」「真人」。全篇不寫「背書」「宣告」「名額」「過卡」：卡片和帳號的關係寫「對應」
- 只寫繁體中文。給審查人員的說明寫英文：Google 要登入的資料和說明是英文（[Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)）
- 名稱和完整說明兩個商店共用。兩個 app 寫法不同的地方，這裡寫「手機」，不寫 Android、iPhone
- 字數照 Google 的上限：簡短說明 80 字、完整說明 4,000 字，全形和半形一樣算一個字（[Add preview assets](https://support.google.com/googleplay/android-developer/answer/9859152)：「Character limits apply to both full-width and half-width characters.」）。程式碼區塊裡的字就是要貼的字，空一行是分段
- 不寫排名和使用者的推薦，不重複關鍵字（[Metadata](https://support.google.com/googleplay/android-developer/answer/9898842)）
- 主詞照原則「文字的寫法」的「主詞」：經營的人做的事寫「我們」，連經營的人也做不到的事寫「維護者」
- `{site}` 是 app 連的網站：上線前是 `test.iamreal.tw`，上線起是 `iamreal.tw`（ADR-0036）。貼的時候換掉；上線那天和商店頁的網址一起改（#491）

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
- 「一定要有」的四件事（不是政府的 app、自然人憑證和 PIN 不離開手機、沒有帳號、沒有廣告）都在完整說明裡，這一句只講 app 做什麼。家人那一句不放在這裡（#154 的結論）

## 3. 完整說明

Google Play 的「完整說明」、App Store 的「描述」。

```
島民證明不是政府或內政部的 app。本 app 由一位台灣的軟體工程師個人開發及維護，原始碼公開在 GitHub。

用手機感應你的自然人憑證，填上你的 Threads 帳號，就能取得一張島民證明。一張自然人憑證在 Threads 同一時間只能對應一個帳號，最多只能改 5 次。

島民證明是一個公開的頁面。你可以把它的連結放上你的 Threads 個人檔案。看到你帳號的人點開連結，就看得到兩件事：有人用一張台灣國民的自然人憑證，表示這個帳號是台灣人；上次用自然人憑證簽署是幾天前。他們再依此自行判斷。

島民證明上的這句話，是持卡人單方面的表示。簽署時用的是一張當時有效的自然人憑證，但島民證明不說明帳號主人是誰，也不代表這個帳號背後是真人。

需要準備
· 本國國民的實體自然人憑證。行動自然人憑證、第一代的自然人憑證都不能使用
· 卡片的 PIN 碼
· 有 NFC 功能的手機
取得島民證明大約需要 3 分鐘。

取得島民證明的步驟
1. 感應卡片：app 確認它是內政部簽發給本國國民的卡片、仍在效期內，而且沒有被廢止。這一步不需要 PIN 碼
2. 填寫帳號：輸入你的 Threads 帳號
3. 簽署：輸入 PIN 碼，再感應一次。卡片簽章兩次，其中一次用來查詢這張卡片目前對應哪個帳號
4. 確認公開：畫面會列出將要公開的內容。按下按鈕後，手機產生零知識證明並送出；伺服器驗證證明之後，寫入公開的證明紀錄
5. 放上個人檔案：把島民證明的連結加到你的 Threads 個人檔案
更新島民證明只需要做簽署這一步：畫面會先列出將要公開的內容，簽署完成後直接公開

手機上的資料和送出的資料
· 自然人憑證、PIN 碼、姓名和卡片的簽章都不會離開這支手機。PIN 碼只在記憶體中停留到不需要再傳送給卡片為止；離開 app 或鎖上手機就會清除
· 手機送出的是一份零知識證明，和一個由你的卡片算出的島民編號。維護者算不出這個編號，也無法從證明紀錄查出持卡人是誰
· app 在手機上保存的卡片的資料，只有你的島民證明公開的內容，和換卡面用的許可。公開的內容例如短編號（島民證明網址最後的那一段）、帳號名稱和卡的圖，用來在 app 裡顯示你的島民證明；許可只能用來換這張島民證明的卡面。你可以在設定裡刪除這些資料。家人可以用同一支手機，各自用自己的卡片取得島民證明；打開 app 的人看得到這支手機保存的島民證明

會公開的內容
· 這張卡片對應的帳號、簽署的日期、島民編號，以及卡片是由內政部哪一代的發證金鑰簽發，都會公開寫入證明紀錄。任何人都看得到，也可以下載整份證明紀錄，自行獨立驗證
· 紀錄無法刪除。不想再讓這張卡片對應某個帳號時，可以停用島民證明，但原本的紀錄仍然保留
· 取得你的卡片和 PIN 碼的人，查得出這張卡片對應過的帳號

不用註冊，沒有廣告
· 本 app 不需要建立帳號：不用註冊、不用登入，也不用登入 Threads
· 沒有廣告，app 裡也沒有其他公司的分析或追蹤程式

我們收到的資料
· 取得、更新或停用島民證明時連線的 IP 位址，我們的連線紀錄保存 31 天；Cloudflare 的後台提供我們查閱最近 31 天抽樣的連線資料，其中也有 IP 位址。在這段期間內，我們或依法調閱的機關，可以透過電信業者查出一筆紀錄是從哪一條網路線路送出的
· 為了了解 app 哪裡不好用，app 會自動向伺服器傳送使用統計，例如取得、更新或停用島民證明進行到哪一步、在哪裡停下、幾個步驟各花了多久，以及手機型號、系統和 app 的版本
· app 會產生一個隨機的臨時裝置編號，每 31 天更換一次，傳送使用統計和送出證明時都會帶著。因此在這 31 天內，在同一支手機上每一次取得、更新或停用島民證明，我們都串連得起來；用兩張以上的卡片取得、更新或停用時，我們也看得出這些卡片用的是同一支手機
詳細內容請見隱私權說明：{site}/privacy

更新島民證明的提醒
你可以設定 app 在一個月、三個月或六個月後，提醒你更新島民證明。每次更新之後，提醒會重新排定。提醒由手機自行排定，不經過伺服器。

常見問題：{site}/faq
原始碼：github.com/iamreal-tw/iamreal
```

- 第一段排在最前面：看的人最容易誤會的是這是政府的 app（原則 2）。Google 不讓 app 假稱和政府有關（[Deceptive Behavior](https://support.google.com/googleplay/android-developer/answer/9888077)：「Don't falsely claim affiliation with a government or an established entity when not properly authorized to do so.」）。「個人開發及維護」是 `privacy/` 第 1 段改成「Opass Chang 與他所信任的維護者」（ADR-0041）之前的寫法；商店頁要不要跟著改，還沒定
- 「同一時間只能對應一個帳號，最多只能改 5 次」是 `GLOSSARY.md`「名額」：帳號可以更換（`faq.md`），所以寫「同一時間」，也寫次數的上限
- 島民證明是「公開的頁面」，不寫「網址」：`GLOSSARY.md`「島民證明」是證明和顯示它的頁面
- 「需要準備」：本國國民的自然人憑證、行動自然人憑證不能用，和 `prepare.md` 第 2 段相同；第一代的卡片 app 不能用（`card-proof.md` 第 2 步的 app 停止原因）。「大約 3 分鐘」和過卡提醒的通知（`app.md`）相同
- 「取得島民證明的步驟」是 app 的流程裡要持卡人做事的五步，做的事和順序照 `card-proof.md`「app 的來意和步數」。編號不對到 app 的第幾步，冒號前的小標也不是畫面的名稱：商店頁不是過卡的畫面。「伺服器驗證證明之後，寫入」照 `docs/api/card-proof.md` 送出那一步：驗證不過的不寫入證明紀錄
- 「手機上的資料和送出的資料」前兩條和 `privacy/` 第 2、3 段說的是同一件事；PIN 那一句和島民編號那一句照 `privacy/` 第 2、3 段的寫法，「從證明紀錄」照 ADR-0022。家人那一句照 #154 的結論寫成一句事實，不當主打，也不另外警告在家人的手機上輸入 PIN：這和輸入在自己的手機上一樣，看那支手機可不可信。手機上存的五樣（廢止清冊的版本號、提醒、過卡裝置編號、島民證明公開的內容、換卡面的許可）裡，前三樣不是卡片的資料，後兩樣是（`privacy/` 第 3 段；許可是 #902 加的，它只能換卡面，ADR-0016「app 在手機上留下什麼」）；廢止清冊的版本號按發證金鑰的代別存，看得出用過的卡片是哪一代發證金鑰簽發的，這一項在「會公開的內容」本來就公開。後兩樣只存一張島民證明的，替家人取得會蓋掉原本存的那一張（#736 第 7 點），所以寫「打開 app 的人看得到」
- 「會公開的內容」：公開的內容照 `privacy/` 第 4 段（底線 5）；證明和題目不寫，看的人看不懂，也不會因為它們改變要不要裝。「取得你的卡片和 PIN 碼的人……」是 `privacy/` 第 4 段「要知道的事」的第一條，app 的過卡畫面不另外寫（ADR-0004）。商店頁寫，是因為它會改變要不要裝。「原本的紀錄仍然保留」照 `privacy/` 第 10 段：只寫「可以停用」，會被讀成停用就是刪除。「停用」照 `GLOSSARY.md`「收回」的「對外：」
- 「不用註冊，沒有廣告」：Android 不帶第三方的程式庫、拿掉 `AD_ID`（`android/README.md`「建置時的檢查」），iOS 沒有第三方的套件、不連結 `AdSupport`（`ios/README.md`）。商店自己收的安裝數和當機報告不是 app 裡的程式（`privacy/` 第 13 段）
- 「我們收到的資料」：IP 位址那一條和 `privacy/`「重點摘要」的第四條相同，那一條會改變要不要過卡。使用統計用「例如」，完整的清單在 `privacy/` 第 7 段；「臨時裝置編號」是過卡裝置編號對外的叫法（`GLOSSARY.md`），內容照同一段。同一支手機連得起來那一句和 `privacy/` 第 7 段「用自己的手機替家人過卡……」說的是同一件事：家人那一句寫在前面，這裡不寫，就是說得比實際多
- 這一份改了使用統計、保存期限、手機上存的東西時，和 `privacy/` 一起改
- 字數：1,771 字（換行也算一個字）；加上下面「上線之前」那一段是 1,839 字

### 上線之前

上線之前，正式 app 也連測試網站（ADR-0036），完整說明的最前面多這一段，上線那天拿掉，和 #491 同一天：

```
本 app 目前連線到測試網站 test.iamreal.tw。這段期間換到的島民證明，都寫入測試的證明紀錄，這份紀錄會不定期清空。

```

「測試網站」「測試的證明紀錄」照 `GLOSSARY.md`，不寫「測試版」；「不定期清空」和 `test-site.md` 的標示相同。上線前「會公開的內容」那幾句說的不能刪除，對測試的證明紀錄不成立，所以要有這一段。

## 4. 給審查人員的說明

Google Play 的 App access 按「+ Add new instructions」，貼在「Any other instructions」那一欄（[Prepare your app for review](https://support.google.com/googleplay/android-developer/answer/9859455)）。沒有帳號，所以沒有使用者名稱和密碼。Google 的說明頁沒有寫這一欄的字數上限，Play Console 上是 500 字元（[#492](https://github.com/iamreal-tw/iamreal/issues/492) 填的時候發現）。下面「Google Play」那一段 4,462 個字元貼不下，那一欄貼「Play 的摘要」那一段。不提供示範模式（會是一條不讀卡的路）。Android 的實機過卡影片在封閉測試送審前就附（#585，改掉 #154「被退回才補影片」的結論），連結只放在「Play 的摘要」。之後 Apple 的審查備註也寫在這一段。

### Google Play

```
This app cannot be used without three things: a Taiwan Citizen Digital Certificate (自然人憑證, a physical smart card issued by Taiwan's Ministry of the Interior; the app accepts only the cards of nationals of Taiwan), the card's PIN, and an Android phone with NFC. There is no account, sign-up or sign-in in the app, so there is no username or password to give. There is no demo mode: past pressing 開始感應 (Start) on the first step, nothing can be done without the card.

The app is not made by, and not affiliated with, the government of Taiwan or its Ministry of the Interior. It uses the Ministry's public list of revoked certificates.

What the app does: a cardholder taps the card on the phone to declare one Threads account for that card. The phone makes a zero-knowledge proof, and the server adds it to a public, append-only log (the proof log). The result is a public web page, {site}/p/ followed by 10 characters, that the cardholder links from their Threads profile. The page shows that a citizen card, valid when it signed, declared this account; it does not say who the cardholder is. The card's certificate, the PIN, the cardholder's name and the card's signatures stay on the phone. Before launch, the app talks to the test site test.iamreal.tw, whose proof log is cleared from time to time.

Without a card, you can see:
- The home screen: what an island proof is for, the button 取得我的島民證明 (Get my island proof), what is needed, and a picture of an example. Two questions expand. 為什麼一定要實體的卡片？ (Why a physical card?) explains why the mobile version of the certificate cannot be used. 還沒有自然人憑證，怎麼申辦？ (No card yet?) explains how to get one; 找附近的戶政事務所 (Find a nearby household registration office) opens the phone's map app with that search, and the second link opens the Ministry's certificate authority site. At the end of the screen, 常見問題 (FAQ) and 隱私權說明 (Privacy) open the website in the browser.
- 設定 (Settings), at the top right of the home screen: the app's version, a feedback form, and links to the FAQ and the privacy page.
- The first step, after 取得我的島民證明: 感應卡片 (Tap card), with an animation of where to hold the card. Its button 開始感應 (Start) opens a panel that waits for a card; 取消 (Cancel) closes it. The screens for the username and the PIN come only after a card was read.
- On a phone without NFC, the home screen is replaced by 這支手機不能感應卡片 (This phone cannot read the card), which points to the website and a card reader instead.

With a card, the first time has six steps:
1. 感應卡片 (Tap card): the cardholder holds the card to the phone; no PIN is needed. The app reads the certificate over NFC and checks it: issued by the Ministry of the Interior, a national's card, within its validity, and not on the Ministry's revocation list (it downloads the list). The screen then shows the name on the card, partly masked.
2. 你的 Threads 帳號 (Your Threads account): the cardholder enters a Threads username.
3. 用自然人憑證簽署 (Sign with the card): the screen shows what is signed. The cardholder enters the card's PIN and holds the same card to the phone again. The card signs twice, and the app asks the server which Threads account this card has declared. The PIN stays in the phone's memory until the card no longer needs it, and is cleared at once when the app is left or the phone is locked.
4. 確認公開 (Confirm): the screen lists what will be published. Nothing is published until the button is pressed. On confirming, the phone computes the zero-knowledge proof (about 10 seconds), and the app sends it. The proof log records it.
5. 選一張卡面 (Choose a design): the picture of the card, and other designs to choose from.
6. 放到 Threads 個人檔案 (Add to Threads profile): the link of the card's page, a button to copy it, a button to open the account's Threads profile, and how to add the link to it.

The app then returns to the home screen, which now shows the card, with 分享到 Threads (Share to Threads), which opens the Threads composer with a line of text and the link of the card's page, and 更新島民證明 (Update), which takes one screen: it lists what will be published, the cardholder enters the PIN and holds the card to the phone once, and it is published as soon as the card has signed. The first time, it also asks once whether to set a reminder to update: 開啟提醒 (Turn on reminder) opens a screen to choose every one, three or six months; it is a local notification the phone schedules, and nothing goes to a server.

Questions about the app: th33ts@gmail.com
```

- Google 要「specific instructions for accessing restricted areas of your app」，而且要英文（[Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)）。照票上的三件事寫：要什麼、沒有卡片時看得到哪些畫面、有卡片時每一步做什麼。只描述 app 做什麼，不說它安全、可信
- 中文的畫面名稱和按鈕照 `card-proof.md`、`app.md` 原樣寫，括號裡是英文：審查人員在畫面上看到的是中文
- 說到內政部，只寫一件事實：用的是內政部公開的廢止清冊（`privacy/` 第 13 段「內政部」）
- 計算的秒數照 `card-proof.md` 第 5 步的 app 段，Android 寫 10
- 信箱和 `privacy/` 第 1 段相同
- 「Before launch……」那一句上線那天拿掉，和完整說明的「上線之前」一起；`{site}` 和完整說明的相同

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

iPhone 的感應是系統的面板（`card-proof.md`「app：感應的面板」）；#154 的結論是 Apple 要附實機的影片，送 TestFlight 對外審查之前，影片另外做，說明另外寫。

購買支持者卡面的審查備註：

```text
No Citizen Digital Certificate is required to purchase a supporter card face. On the app home screen, scroll to the bottom and tap 「支持島民證明」 (Support iamreal). Under the card preview and App Store price, tap 「購買」 (Buy) and complete the purchase in Apple’s payment sheet. After the app confirms the purchase, it shows the following message if you do not have an island proof: 「已擁有。取得島民證明後就能換上」 (Owned. You can apply this face once you obtain an island proof).
```
