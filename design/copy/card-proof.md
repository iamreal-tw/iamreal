# 過卡

持卡人用一張自然人憑證換一張島民證明：把這張卡片的帳號清單公開記在證明紀錄裡，每個平台最多一個帳號。一次過卡處理整份清單（ADR-0017）：什麼都不改是再次過卡，填上空白的是新宣告，改掉已有的是更換，清空是收回。

網頁七步，一步一個畫面：開始之前、讀取卡片、輸入 PIN 碼、你的帳號、確認、你的島民證明、掛上去。做完打開這張島民證明的頁面（`/p/`，`proof-page.md`）。帳號都沒變時沒有掛上去，共六步；停用島民證明時到確認為止，共五步（#736 第 34 點）。網頁在第 1 步之前還有一頁分路頁，不編號（下面「分路頁」）。app 從主畫面開始（`app.md`「主畫面」），沒有「開始之前」：第一次取得是六個畫面，更新是一個，做完回到主畫面（下面「app 的來意和步數」，#736 第 9 到 14 點）。沒有選平台的畫面。網頁上，卡片被要求做事的點擊有三次：讀取卡片、確認卡片、最後的確認；憑證讀一次，卡片簽兩次，PIN 輸入一次。app 的簽署只感應一次（#1004）：同一次感應讀憑證、檢查、送 PIN、卡片簽好兩段；最後的確認不用卡片。第一次取得在這之前多感應一次，不用 PIN（#1014，下面「app：每個畫面」）。

例子裡的 `@alice`、`@alice_tw`、`@bob`、`@carol.tw`、`Threads`、`X`、`test-example`、`alice-b`、日期、數字、`7K2Q9FM4XD`、`王小明` 是會換掉的值，其餘是固定的文字。「用電腦和讀卡機要準備什麼」連到網站的「用電腦和讀卡機要準備什麼」那一頁（`/prepare`，`prepare.md`）。例子裡的第二個平台 X 只用來示範清單有兩列的樣子；X 還沒有開放，它的帳號怎麼寫等平台表加入時才定。

這一份的文字各客戶端共用。標了「網頁」的句子只用在網頁上。

畫面上的字照 #736 第 26 點的換詞表：過卡、宣告、更換、收回、掛上去、證明紀錄、卡片簽章、零知識證明、廢止清冊不出現在畫面上，各自寫成「取得島民證明」「更新島民證明」「用自然人憑證簽署」「填上你的 Threads 帳號」「改成別的帳號」「停用」「放到 Threads 個人檔案」「公開」「卡片確認中」（網頁）「簽署中」（app）「正在這支手機上計算」「確認這張卡片沒有被停用」。「用自然人憑證簽署」在 #736 的表上是「用自然人憑證確認」，專案擁有者 2026-12-03 改的（#887）。`web/test/copy.test.ts` 擋住這些詞出現在 `card-proof.json` 和 `app.json` 裡。例外只有詞的意思不同的地方：「未受監護宣告」（申辦的資格）、「為什麼一定要實體的卡片？」的兩句講卡片和行動自然人憑證怎麼簽章、「每年會更換金鑰」，第 3 步講什麼不會傳送到伺服器的那一句點名「簽章」（專案擁有者 2026-12-01 定的），「換了新的自然人憑證」講舊的島民證明留在「證明紀錄」裡的那一句（專案擁有者 2026-12-04 定的，#1017），和 iOS 讀卡的用途說明（`app.md`「讀卡的用途說明（iOS）」）。這一份裡講做法的說明照舊用 `GLOSSARY.md` 的詞。

標了「app」的段落只用在 Android 和 iOS 的 app 上，換掉網頁在同一個位置的句子；沒有寫的地方照用共用的句子。這一份說「第 2 步」到「第 5 步」，指的是下面各節標題的編號，和網頁畫面上的步數相同；app 畫面上寫的是第幾步，照「app 的來意和步數」；app 的順序也和網頁不同，第 2 步和第 3 步在同一個畫面。app 上「這台裝置」「這台電腦」寫成「這支手機」。app 只認得 Threads，照「只有一個平台時」的規則用那幾句。app 的例子裡，`2027-03-01` 是最低版本的起算日（ADR-0035），`App Store` 在 Android 上是 `Google Play`。

更換的完整規則寫在常見問題的「帳號填錯、想改帳號、想停用島民證明怎麼辦？」（`faq.md`）。

這一份保留開頭的說明和索引；原本各節的內容在 [`card-proof/`](card-proof) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `card-proof/` 裡對應的檔案。新的主題請在 `card-proof/` 新增一份檔案（檔名用英文小寫、數字和連字號，第一行是 `## ` 或 `### ` 開頭的標題），並在下面的索引加上相同的標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`card-proof/<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `card-proof/` 的檔案是否一一對應。讀整份文字的測試（`web/test/copy.test.ts`、`ios/Tests/CopyDocument.swift`）照索引的順序讀各份檔案。

## 每個平台不同的東西

說明哪些東西每個平台不同、各自來自後端還是寫在裝置上，以及只有一個平台時的寫法。見 [`card-proof/per-platform.md`](card-proof/per-platform.md)。

## 每一步都有的

列出每個畫面都有的字：頁首、步數、上一步和下一步、進度清單的狀態、取消。見 [`card-proof/every-step.md`](card-proof/every-step.md)。

### app 的來意和步數

說明持卡人在 app 裡按下什麼，決定走哪幾個畫面，以及畫面上寫第幾步。見 [`card-proof/app-intents-and-steps.md`](card-proof/app-intents-and-steps.md)。

### app：每個畫面

列出 app 的每個畫面和停下來時寫的字。見 [`card-proof/app-screens.md`](card-proof/app-screens.md)。

### app：鍵盤

說明 app 的欄位叫出鍵盤時，怎麼收起鍵盤。見 [`card-proof/app-keyboard.md`](card-proof/app-keyboard.md)。

### app：感應的面板

列出 app 感應卡片時，面板上寫的字。見 [`card-proof/app-nfc-panel.md`](card-proof/app-nfc-panel.md)。

## 分路頁

列出網頁在第 1 步之前那一頁的字：用手機，或用電腦和讀卡機。見 [`card-proof/choose.md`](card-proof/choose.md)。

## 1. 開始之前

列出第 1 步的字，包括停止收過卡時和人太多的時候寫什麼。見 [`card-proof/1-before.md`](card-proof/1-before.md)。

## 2. 讀取卡片

列出第 2 步的字，包括 PIN 碼不正確之後寫什麼。見 [`card-proof/2-read-card.md`](card-proof/2-read-card.md)。

## 3. 輸入 PIN 碼

列出第 3 步的字。見 [`card-proof/3-pin.md`](card-proof/3-pin.md)。

## 4. 你的帳號

列出第 4 步的字，包括還沒有宣告、已經有宣告，和今天已經到了一天的上限時寫什麼。見 [`card-proof/4-accounts.md`](card-proof/4-accounts.md)。

## 5. 確認

列出第 5 步的字，包括進行中的畫面。見 [`card-proof/5-confirm.md`](card-proof/5-confirm.md)。

## 你的島民證明和卡面

列出送出成功之後「你的島民證明」和「卡面」兩頁的字，包括分享到 Threads 的文字。見 [`card-proof/your-proof-and-faces.md`](card-proof/your-proof-and-faces.md)。

## 6. 掛上去

列出最後一步的字，包括證明紀錄記下的和確認時畫面說的不同時寫什麼。見 [`card-proof/6-hang.md`](card-proof/6-hang.md)。

## 示範

列出過卡流程裡兩處會動的示範寫的字。見 [`card-proof/demo.md`](card-proof/demo.md)。
