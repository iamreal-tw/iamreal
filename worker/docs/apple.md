## Apple 購買的設定與撤銷

### 分站啟用

1. 維護者先核對[根憑證](../apple/README.md)、[卡面品項](face-list.md#上架付費卡面)、[iOS 設定](../../ios/Config/Test.xcconfig)與 [wrangler.jsonc](../wrangler.jsonc) 的 APP_DOMAIN、APPLE。品項用非消耗型，**不要開 Family Sharing，[開了不能關](https://developer.apple.com/documentation/storekit/supporting-family-sharing-in-your-app)**。只收購買人本人的交易（`inAppOwnershipType=PURCHASED`），憑證持有人可以配合目標卡的許可移轉，後端無法辨認商店帳號本人。
2. [TestFlight 使用沙盒](https://developer.apple.com/documentation/storekit/testing-in-app-purchases-with-sandbox)。測試站只接 TestApp 的 `tw.iamreal.app.test`、`Sandbox`、`api.storekit-sandbox.apple.com`。正式站啟用時只接 `tw.iamreal.app`、`Production`、`api.storekit.apple.com`。不跨站補查。上線前 Release 也連測試站，該站不接受 Release 的交易。兩站的帳本和金鑰分開。
3. 在 App Store Connect 的 Users and Access → Integrations → Keys → In-App Purchase 準備各站專用的 [In-App Purchase key](https://developer.apple.com/documentation/appstoreserverapi/creating-api-keys-to-authorize-api-requests)。私鑰只能下載一次，離線保管。各站 Worker 的 Variables and Secrets 新增下列三個 **Secret**。別放在一般變數、版控、CI、命令列參數或訊息中。

| 名稱 | 內容 |
|---|---|
| `APPLE_ISSUER_ID` | Issuer ID |
| `APPLE_KEY_ID` | 該把金鑰的 Key ID |
| `APPLE_PRIVATE_JWK` | 在受信任的離線環境用 Node 的 `crypto.createPrivateKey` 讀私鑰，`export({format:"jwk"})` 後轉成單行 JSON，確認為 EC、P-256，交給 Worker 後移除轉檔副本 |

每次請求都重簽 [ES256 JWT](https://developer.apple.com/documentation/appstoreserverapi/generating-json-web-tokens-for-api-requests)，效期五分鐘。輪替時一併更新金鑰 ID 和私鑰，先確認能查原交易才停用舊鑰，疑似外洩立即撤銷。站台未設 `APPLE` 和三項 secret 時，Apple 購買停用，排程安靜跳過。設定不齊或私鑰無法匯入時，讀取設定就告警，暫停 Apple 查驗，不領取排程工作。免費卡面照常。

### 驗章限制

[登記](../../docs/api/card-proof/purchases.md)與[換面](../../docs/api/card-proof/card-face.md)都要查原交易。只驗手機的舊簽章，無法知道第一次還原前是否已退款。每次向 Apple 只查這一筆，沒有接收通知的網址。交易的鍵保留原字串，勿記錄 JWS、交易號、授權標頭、查詢網址或回應內容。

依 [x5c 順序](https://developer.apple.com/documentation/appstoreserverapi/jwsdecodedheader)、[官方驗章程式](https://github.com/apple/app-store-server-library-node/blob/main/jws_verification.ts)與[公開鏈樣本](https://github.com/apple/app-store-server-library-node/blob/main/tests/unit-tests/jws_verification.test.ts)限制接受的格式。只支援 G3 → WWDR → 簽章憑證，兩段憑證簽章為 P-384／SHA-384，交易為 ES256。這是本站的限制。按簽署時間檢查三張效期，讓舊購買仍可還原。**未查 OCSP**，無法判斷簽章憑證是否已廢止。換鏈、換算法須先複核，勿臨時放寬驗章或接受未驗的交易。

### 查撤銷和異常處理

- [Get Transaction Info](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info) 用原交易號查一次，核對[回傳交易號](https://developer.apple.com/documentation/appstoreserverapi/transactioninforesponse)、原號、品項、站別和簽章。以查回的原交易為準，手機的舊 JWS 不單獨決定狀態。原交易有 [revocationDate](https://developer.apple.com/documentation/appstoreserverapi/revocationdate) 時收回目前綁定，已換別張的不動。重建保留帳本與進度。測試站換物件前須完成[清站確認](clear-test-proof-log.md#切換前先清購買資料)。
- 每天至多開一輪，固定交易鍵上界，按鍵逐筆查未撤銷的交易。新增且游標已越過的鍵等下一輪。每小時續查，最多 60 次，間隔至少 334 毫秒，預算 25 秒。本輪和補查交錯進行，共用 60 次。若沙盒交易一直回 404，就會反覆占用補查名額。
- 估算一輪要幾天時，用未撤銷筆數除以每天本輪能查的筆數，最短間隔一天。若每小時能查足 60 次，沒有補查時每天前進 1,440 筆，10,080 筆約七天。若兩邊都排滿，每小時各 30 次，本輪每天只前進 720 筆，5,040 筆就要約七天。Apple 回應和寫回帳本也占用這 25 秒，沒查足 60 次時要再下修。看到 `purchase_apple_scan_overdue` 代表本輪已超過七天，檢查排程、交易量、補查量、延遲及配額，再評估批次上限。
- 登記與換面共用前景全站上限，每分鐘 30 次、每個 UTC 日 1,000 次。通過本機驗章、站別與品項核對後，向 Apple 查詢才計次。暫停期間重試不計入，IP 限流照常。[Apple 限額](https://developer.apple.com/documentation/appstoreserverapi/identifying-rate-limits)依 app、端點按小時計量，正式每秒 50 次，沙盒為十分之一。遇 `purchase_apple_rate_limited`，前景和排程依 429 的 Retry-After（Unix 毫秒）暫停。缺值、格式不符或時間已過先等一分鐘。超過一小時只停一小時，另記 `purchase_apple_retry_after_capped`，須核對時鐘和商店限額。app 收到的 503 Retry-After 則是等待秒數。
- `purchase_apple_configuration_unavailable` 查設定及三項 secret，`purchase_apple_authorization_failed` 查金鑰、時鐘和 bundle ID。看到 `purchase_unavailable`、`purchase_apple_lookup_failed` 或 `purchase_voids_failed`，檢查服務狀態、回應、簽章鏈與下一輪結果。包括 [404](https://developer.apple.com/documentation/appstoreserverapi/transactionidnotfounderror) 在內的失敗都保留現狀、停止本次授權。排程的單筆失敗另排補查，其他交易繼續。
- 已撤銷永不自動恢復，即使之後收到有效的舊簽章或 Apple [撤回退款](https://developer.apple.com/documentation/appstoreservernotifications/notificationtype)。有爭議時由維護者在商店後台核對原交易和退款決定，確認是否翻案，再人工處理。沒有自動復權或直接改帳的介面，勿要求持卡人提供憑證、許可或卡片資料。

### 實機／送審要確認的事

- 依 #1444 在 TestFlight 走購買、重送、換面、停售後還原、退款及收回。核對兩站的鏈與算法、JWS 長度是否在 8,192 以內、還原和退款後查原號的欄位及延遲。僅記格式與結果。
- 在測試站用沙盒交易核對 Cloudflare 的 Observability 和追蹤紀錄，確認平台是否留存含原交易號的外呼網址。上線前另核對正式站的追蹤設定、匯出目的地及保存期限。若有留存，先回報並處理，勿複製或貼出完整網址、交易號或追蹤內容。
- 核對退款翻案或重新購買是否沿用原號。若沿用，後端仍拒絕該筆，交維護者人工處理。
- 送審前確認 Release 連哪一站、審查交易的環境和 bundle ID。現行 Server API 文件未明定 App Review 的環境，若不符須另行決定送審安排，不切換主機重試。
