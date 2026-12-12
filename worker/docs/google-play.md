## Google Play 購買的設定與退款

由維護者分站操作。上架前先讀[登記購買的契約](../../docs/api/card-proof/purchases.md)及[卡面上架步驟](face-list.md#上架付費卡面)。實機檢查見 #1444。

### 分站設定

1. 依[服務帳戶設定指南](https://developers.google.com/android-publisher/getting_started)啟用 Google Play Android Developer API，邀請各站自己的服務帳戶，只給該站 app 的權限。指南列出「View financial data, orders, and cancellation survey responses」和「Manage orders and subscriptions」。[撤銷指南](https://developers.google.com/android-publisher/voided-purchases)另寫「View financial reports」。請在 Play Console 核對實際名稱，分別測查驗、確認和查撤銷。文件沒有列出 acknowledge 單獨需要哪些最小權限。
2. 核對 [Android 的 applicationId 與測試後綴](../../android/app/build.gradle.kts)和 [wrangler.jsonc](../wrangler.jsonc) 的 `APP_DOMAIN.apps`。測試站的 `PLAY.packageName` 是 `tw.iamreal.app.test`，`allowTest` 為 true，只收測試購買。先確認測試 app 已在 Play Console 設好。上線前連測試站的正式 app 不會通過這項核對。增加正式環境時指定 `tw.iamreal.app`，`allowTest` 預設設為 false。只有維護者決定開放測試交易時才改成 true。
3. 在各站 Worker 的 Variables and Secrets 以 **Secret** 設下表三項，核對類型與遮罩。不要填進一般變數、GitHub Actions、版控、終端命令列參數或訊息。缺少任何一項時該站不受理購買，免費卡面照常。只有加密金鑰缺失或格式錯誤時，仍查撤銷，記 `purchase_ack_key_unavailable`，暫停登記、付費換面及補試。先在測試站完成下列實機檢查才上架。

| Worker secret | 準備方式 |
|---|---|
| `PLAY_CLIENT_EMAIL` | 該站服務帳戶的 client_email |
| `PLAY_PRIVATE_JWK` | 在離線環境用 Node 的 `crypto.createPrivateKey` 讀該帳戶的 private_key，以 `export({format:"jwk"})` 匯出，將 JSON 序列化成一行。只交給該站 Worker，不保留轉檔副本 |
| `PLAY_ACK_KEY` | 各站獨立產生 32 個隨機位元組，例如在受信任的 macOS 以 `openssl rand -hex 32 \| pbcopy` 複製 64 個小寫十六進位字元，貼上時去掉換行並清除剪貼簿 |

服務帳戶私鑰用於簽 [OAuth JWT](https://developers.google.com/identity/protocols/oauth2/service-account)，短期存取權杖只在記憶體快取。更換私鑰時先換對應 Worker 的 JWK，確認取得新權杖後能查驗，再停用舊私鑰。若懷疑外洩，立即撤銷。

### 暫存和輪替

[查驗](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2/getproductpurchasev2)以 [v2 欄位](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2) 判斷付款完成且尚未確認，才把 purchase token 用 AES-GCM 加密寫入私有的 `ack_jobs`。每次獨立產生 96 位元 IV，連同密文、交易鍵、下次補試時間、提醒時間和期限暫存。持有 Worker 金鑰和密文就能還原 token。付款處理中不暫存。

登記當下同步[確認](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.products/acknowledge)。確認成功、得知撤銷或永久失敗就刪除暫存。暫時失敗短暫退避再試，app 也要重送。排程每小時補試，不能靠它趕上測試購買的期限。同一筆購買重送時取新舊期限中較早者，期限和對應的 IV、密文一起保留。送出確認和用暫存憑證查驗前都核對期限，更新授權後重送也一樣。到期停止使用，由物件鬧鐘清除，排程也清除逾期資料。期限從付款完成起算，[一般三天](https://developer.android.com/google/play/billing/integrate)，[license tester 三分鐘](https://developer.android.com/google/play/billing/test/one-time)。物件鬧鐘預定在期限前六小時告警一次。首次暫存時剩餘不超過三分鐘的交易，改在期限前一分鐘告警。已過提醒時間就立即排入。鬧鐘延遲或服務中斷可能推遲實際刪除。

交易長期保留商店、[token 的 SHA-256](https://developer.android.com/google/play/billing/security)、品項和狀態。若先查到撤銷且尚未登記，只記商店、交易鍵及已撤銷狀態，品項留空。換上期間另存該交易與匿名編號的關聯。任何持有完整憑證和目標卡有效許可的人都可以移轉，後端無法辨認商店帳號本人。重建保留購買、選擇與尚未到期的暫存，公開檔案不含這些資料。

這些期限指現行表內資料。[平台還原點](pages-and-files.md#保存期限與還原)涵蓋過去 30 天，可能仍含已刪除的交易關聯與密文。還原點不供排程使用，但若能還原並持有對應金鑰，仍可解密。測試站換物件前，按[清空步驟](clear-test-proof-log.md#切換前先清購買資料)先刪除舊表的購買資料。

輪替 `PLAY_ACK_KEY` 前，先讓待確認的購買完成。需要確保沒有舊密文時，在維護期間暫停新購買，等最後一筆待確認購買過了上述期限。重新產生獨立的 32 位元組，編輯同名 secret，用新購買驗證。緊急輪替不用等。沒有雙金鑰過渡期，舊密文解不開會記 `purchase_ack_decrypt_failed`，不會因此授權。app 在期限內重送可用新金鑰重建暫存。看到 `purchase_ack_near_deadline`、`purchase_ack_failed`、`purchase_ack_expired` 時核對金鑰、權限、商店服務及配額，勿把 token、請求或購買明細貼進日誌。

### 尚未登記就查到撤銷的交易

一般運作時這些列長期保留，不設到期日，也不排程清理。首次查驗的有效回應可能晚於撤銷清單到達，必須記得這筆交易已撤銷，才不會讓遲到的回應恢復使用權。30 天是商店可回溯的期間。清單重疊時，同一個商店和 token 的 SHA-256 只占一列。列內品項留空、狀態為 `revoked`，沒有原 token、訂單編號、時間或卡片關聯。

每年新增列數約為每天首次看到且尚未登記的不同撤銷交易數乘以 365，另加啟用時回溯的交易。以下是假設情境。在本機 SQLite 3.53.3 以 4 KiB 分頁建立與 `purchases` 相同的空表，依序寫入從 0 開始的十進位字串的 SHA-256（64 個十六進位字元），其餘三欄為 `google`、空字串、`revoked`。以新增分頁數估算，未計平台還原點及其他資料。

| 每天新增 | 一年新增 | 本機表增加約 |
|---:|---:|---:|
| 1 筆 | 365 列 | 32 KiB |
| 10 筆 | 3,650 列 | 356 KiB |
| 100 筆 | 36,500 列 | 3.4 MiB |

### 查驗上限

- 每個 IPv4 或 IPv6 /64 登記每分鐘 10 次，換卡面 30 次。兩個入口共用 `PLAY.perMinute` 30 次、`PLAY.perDay` 1,000 次（UTC 日）的全站購買查驗上限。改設定時保留確認、失敗重查和排程補試的餘裕。這裡算進入查驗流程的次數，向商店送出的請求可能超過這個數字。參考 [API 配額](https://developers.google.com/android-publisher/quotas)。
- 每天查一次撤銷，失敗或還有下一頁則下一小時接續。一次最多 15 頁，每頁預留一次授權重試，正常排程每輪最多 30 次、一天最多 720 次，符合[撤銷指南](https://developers.google.com/android-publisher/voided-purchases)每 30 秒 30 次、太平洋時間每日 6,000 次的限制。以系統偵測時間查詢，重疊一天。遇到 `purchase_voids_failed` 要檢查權限與分頁。看到 `purchase_voids_gap` 表示落後超過 30 天，API 無法補齊，須由維護者核對漏掉的期間。

### 退款

在 Play Console 找到購買，退款時**一併勾選撤銷（revoke）**，確認後再送出。只退款未撤銷的交易不會列入 [Voided Purchases](https://developers.google.com/android-publisher/voided-purchases)。下一次成功查完撤銷後，核對仍套著該筆購買的卡片已回到預設卡面。已改成其他選擇的卡片應維持原樣。

### 實機要確認的事

- 用 license tester 驗證付款處理中、完成、立即確認、重送、停售後還原、退款並撤銷。核對單件商品的數量與測試欄位、[撤銷回應](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.voidedpurchases)是否都有原 token。缺 token 會停止推進該頁。
- 官方未說明重複確認、已退款或過期的確切回應。本站在確認失敗且期限未到時重查一次，以重查結果為準。Publisher 回 401 時清除失效的 OAuth 快取，用更新後的權杖重試一次。仍回 401 或收到 403 時檢查 `purchase_play_authorization_failed` 和服務帳戶權限。其他未分類的 4xx（429 除外）記 `purchase_play_unclassified_response`。若重查仍待確認或無法查明，保留工作與原期限並回 503。網路錯誤、429、5xx 另有短暫退避。尚無可單獨判定購買無效的 HTTP 4xx。請記錄並行重複確認、回應遺失及無效購買的實際狀態與錯誤類別，勿記 token。
- 核對真實 token 是否符合[本站輸入限制](../../docs/api/card-proof/purchases.md)，包括長度、控制字元、空格與單獨的 `.`、`..`。Google 文件未保證格式或長度。
- [API 參考頁](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.voidedpurchases/list)使用 `pageSelection.token`，[指南](https://developers.google.com/android-publisher/voided-purchases)使用 `token`。先採參考頁，實機核對下一頁沒有重複或遺漏。
