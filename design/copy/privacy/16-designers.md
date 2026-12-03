# 16. 設計師的帳號

```
投稿卡面的設計師，在設計師後台（studio.iamreal.tw）用電子郵件地址註冊，由我們核准。我們蒐集下列資料，用於審核註冊、聯絡設計師、讓設計師登入，以及在卡面上架時標示設計師：

· 電子郵件地址
· 署名，以及註冊時填寫的 Threads 帳號或作品集的連結
· 註冊的時間，以及帳號是否已經核准
· 連線的 IP 位址：伺服器用它限制每個來源的請求次數，以及每天寄出的驗證碼數量。為了計算每天的數量，伺服器把 IP 位址和日期算成雜湊，保存到當天結束（台灣時間）。IPv4 位址的數量有限，取得這份雜湊的人可以推算出原本的位址。Cloudflare 自己保存的連線資料，見上方「連線紀錄」。

· 署名在設計師的卡面上架之後會隨卡面公開（見下一條）；其餘資料不公開，除了 Cloudflare（見上方「Cloudflare」和下方的寄送紀錄），只有我們和設計師本人看得到。
· 設計師的帳號建立時，設計師後台會隨機產生一個設計師編號。這個編號不是從電子郵件地址算出來的。設計師的卡面上架時，設計師編號、署名和所屬的系列會寫入公開的卡面清單；同一個帳號的卡面帶著同一個編號，任何人都看得出它們出自同一位設計師。卡面下架、設計師更改署名或帳號刪除之後，清單中已經寫入的設計師編號、署名和系列不會刪除，也無法更改。帳號刪除時，設計師後台會刪除這個編號與電子郵件地址之間的對應關係。
· 設計師後台無法讀取證明紀錄和連線紀錄；設計師的帳號不會連到任何一張卡片或島民編號。
· 未經核准的帳號，在註冊 30 天後自動刪除。我們決定不核准一個帳號時，設計師後台會立即刪除這個帳號，不會另外寄信通知；同一個電子郵件地址之後可以再註冊。
· 我們核准帳號時，設計師後台會寄一封信通知設計師。
· 我們停用帳號時，設計師後台刪除這個帳號的電子郵件地址、署名和連結，只保留電子郵件地址的雜湊和停用的時間。雜湊用來拒絕同一個地址再次登入或註冊；停用的時間只是紀錄。這兩項不會自動刪除；取得這份雜湊的人，可以確認某一個地址的帳號是否被停用過。之後有人在註冊頁或登入頁輸入這個地址時，寄出的信說明帳號已經停用。
· 有新的註冊時，設計師後台會寄信通知我們；信中只有註冊的數量和審核頁的網址，沒有設計師的電子郵件地址、署名和連結。
· 設計師後台的資料刪除後，可能仍保存在 Cloudflare 的還原點中，最長 30 天。
· 設計師後台使用一個 cookie 記住登入狀態，這個 cookie 只在設計師後台的網域上使用，30 天後失效。
· 設計師後台的信件透過 Cloudflare 寄出。Cloudflare 的寄送紀錄中有收件人的電子郵件地址；信件的內容由 Cloudflare 保存約 7 天。
· 在註冊頁或登入頁輸入電子郵件地址後，設計師後台會寄一封信到那個地址。在登入頁輸入沒有註冊過的電子郵件地址時，寄出的信說明這個地址還沒有註冊；Cloudflare 的寄送紀錄中同樣有這個地址。為了計算每天寄到同一個地址的信件數量，伺服器把這個地址和日期算成雜湊，保存到當天結束（台灣時間）；取得這份雜湊的人，可以確認某一個地址當天是否被輸入過。
```

維護者 2026-12-02 定的（[#767](https://github.com/iamreal-tw/iamreal/issues/767)）：這一段只寫設計師後台現在有的（註冊、登入、核准、cookie、寄信）；上傳的作品、同意投稿條款的時間、刪除帳號，等那幾項做了再加（#769、#770、#774）。例外是設計師編號那一條（[#919](https://github.com/iamreal-tw/iamreal/issues/919)，2026-12-03 定現在就加）：編號在帳號建立時就產生（`studio/src/accounts.ts` 的 `tryCode`），帳號刪除時一起刪（`reject`、`disable`、`#sweep`）；「卡面上架時」寫入公開的清單那半句，要等設計師後台的上架接上（#771）才會發生，清單檔寫什麼見 `worker/src/face-list.ts` 的 `listLine` 和 ADR-0043「設計師和系列」。第一版的字在 [#764](https://github.com/iamreal-tw/iamreal/issues/764)「第一版的字」。設計師後台是另一個 Worker（`studio/`），帳號存在它自己的儲存裡，後端讀不到；它也讀不到證明紀錄和連線紀錄（`studio/README.md`、`studio/wrangler.jsonc`）。存什麼、留多久見 `studio/src/accounts.ts` 和 `studio/README.md`「帳號、驗證碼、登入狀態」：帳號在輸入驗證碼之後才建立，沒被核准的 30 天後刪除；驗證碼和登入狀態只存雜湊。IP 那一條照 `studio/README.md`「限流」：照 IP 的一分鐘上限不存任何東西，每天的上限存的是「日期加網路」的 SHA-256（IPv4 照單一位址、IPv6 照 /64），台灣時間換日時刪除；不寫進連線紀錄。cookie 見 `studio/src/headers.ts`。信件透過 Cloudflare 的 Email Service 寄出；「信件的內容保存約 7 天」是它的 Message preview（[Email Service 的 Logs](https://developers.cloudflare.com/email-service/observability/logs/)，2026-12-02 讀的），寄送紀錄保存多久那一頁沒有寫，所以不寫天數（`studio/README.md`「寄信」）。最後一條照 `studio/README.md`「註冊過和沒註冊過的 email」。核准、不予核准、停用和通知信那四條是 [#768](https://github.com/iamreal-tw/iamreal/issues/768) 加的，照 `studio/README.md`「審核頁」：不核准時刪除帳號、不寄信（`studio/src/accounts.ts` 的 `reject`）；核准時寄「已核准」那一封（`studio/src/review/index.ts`）；停用時刪除帳號那一列，只留 `studio-disabled` 加電子郵件地址的 SHA-256 和停用的時間（`disable`），沒有加日期或密鑰，也不會自動刪除，所以寫「不會自動刪除」和「可以確認某一個地址的帳號是否被停用過」；被停用的地址之後收到的是「帳號已經停用」那一封（`askCode`）。通知信照 `studio/src/notice.ts` 和 `studio/src/mails.ts`：只有數量和審核頁的網址。審核頁的每一條路徑只有登入的維護者能用，管理後台讓 AI 用的 service token 在這裡一律拒絕（`studio/src/review/routes.ts`、`studio/test/review.test.ts`）；這一段沒有寫「不交給 AI 工具」，因為程式擋不住維護者自己複製出去，寫了就是比實際強的承諾。「無法讀取證明紀錄和連線紀錄」「不會連到任何一張卡片或島民編號」講的是機制：設計師後台沒有那些綁定（`studio/wrangler.jsonc`、`studio/test/config.test.ts`），帳號沒有卡片或島民編號的欄位；設計師自己填的 Threads 帳號，看得到帳號的人可以拿去查公開的島民證明，這一句不否認這件事（維護者 2026-12-02 定的，取代「和任何島民證明都沒有關聯」）。還原點那一條：帳號存在 SQLite 的 Durable Object，Cloudflare 對它有時間點還原，可以還原到「any point in the past 30 days」（[SQLite-backed Durable Object Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)，2026-12-02 讀的）；還原要 Durable Object 自己的程式呼叫，設計師後台的程式沒有呼叫它（`studio/README.md`「帳號、驗證碼、登入狀態」）。這一段的頁面上有 `id`：`designers`，`studio.md` 的「隱私權說明」連到 `/privacy#designers`。這一段下面直接接頁尾（`home.md`「頁尾」）。
