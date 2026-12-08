## 每個值從哪裡來、送到哪裡去

| 值 | 從哪裡來 | 送到哪裡 |
|---|---|---|
| 憑證（含姓名、序號、公鑰） | 卡片（`Card.readCertificates`，不用 PIN） | 不送出。姓名只回給呼叫的程式顯示；序號只進建樹的 worker；整張憑證只進證明的私有輸入。沒被選上的那張（加密用，同樣有姓名）選完就清成 0；元件每次簽章附回來的副本比對完就清成 0；流程物件手上的那一份在送出後、取消、流程停下時清成 0。其他副本見[已知的限制](known-limits.md) |
| PIN | 呼叫的程式（`confirmCard(pin)`） | 只交給卡片。存在記憶體裡到第二次簽章完成、流程停下、或第一次簽章後 5 分鐘為止。JavaScript 的字串不能清成 0，做得到的是不再持有它的參照 |
| 卡片的兩個簽章 | 卡片（`Card.sign`） | 只進證明的私有輸入。場合字串的簽章在裝置上算成匿名編號。流程物件手上的那一份在送出後、取消、流程停下時清成 0；交給電路的輸入在算完證明後覆寫掉（見[已知的限制](known-limits.md)） |
| 帳號清單 | 這張卡片的現況（`card-state`），持卡人在第 4 步改；裝置不認得的平台上的帳號原樣保留 | 宣告碼、紀錄（送出時）；按「預覽個人檔案」時，只有那一列的帳號放進平台帳號頁面的網址，在新分頁開（見[預覽個人檔案](profile-preview.md)） |
| 平台表（有哪些平台、帳號名稱的格式） | 後端（`GET /api/v1/config`） | 只用來決定提供哪些平台和檢查輸入的帳號；不決定場合字串；顯示名稱不用 |
| 匿名編號 | 裝置用現行 Noir 電路的算法計算（`web/src/prover/noir-scoped-id.ts`） | `POST /api/v1/card-state` 的內容（不放網址）；紀錄；換卡面時 `POST /api/v1/card-face` 的內容 |
| 短編號 | 送出的結果（`Done.shortId`） | 第 6 步：`POST /api/v1/card-page`、`POST /api/v1/face-preview` 的內容，不放網址（#736 第 25 點）。卡是後端自己畫的那一張時不要它的圖（`/p/<短編號>/card.png` 會把短編號放在網址上），放頁面自己排的小卡 |
| 換卡面的許可 | 送出的結果（`face_permit`） | 只放在記憶體（`Done.facePermit`）；換卡面時 `POST /api/v1/card-face` 的內容。後端說過期了就丟掉 |
| 場合字串 | 寫死的公開的證明紀錄的那一個（`protocol/src/scope.ts`，哪一份證明紀錄由建置決定：`src/target.ts` 的 `PROOF_LOG`） | 卡片簽；紀錄 |
| `current_time` | 裝置的時鐘，絕對時間換成 UTC+8 的日期（`protocol/src/date.ts`），不用裝置設定的時區 | 證明的公開輸入 |
| 失敗的原因 | 裝置自己的檢查 | 回給呼叫的程式（`FlowStop`）顯示。送給後端的只有一個代碼：`src/counts.ts` 的 `reasonOf` 照原因的種類從 `spec/counts.md` 的表選一個，放在一筆使用統計裡（`POST /api/v1/counts`，ADR-0032）。原因裡其他的東西都不送：讀卡元件或瀏覽器給的代碼和訊息、檔案的路徑、日期、平台、請求編號。帶著原因的請求只有使用統計（`test/flow.test.ts` 每一個失敗的測試都檢查） |
| 過卡裝置編號、嘗試編號 | 裝置自己用 `crypto.getRandomValues` 產生，各 16 個位元組（ADR-0039） | 每一筆使用統計；過卡裝置編號另外隨送出一筆的請求送出（`device_id`，後端記在連線紀錄的那一筆，不寫進證明紀錄）。不從裝置、瀏覽器或卡片的任何資料算出來 |
| 訪客頁面的造訪編號 | 訪客頁面把編號和產生時間存在分頁的 `sessionStorage`（`iamreal.visit_id`）。滿 31 天後再次送使用統計時換新（[`worker/count/visitor.js`](../../worker/count/visitor.js)） | 這一頁不讀、不送。頁面打開時刪除整個鍵（`src/counts.ts` 的 `endVisit`），之後再打開的訪客頁面換一個新的（ADR-0039「過卡之後換造訪編號」） |
| 瀏覽器和作業系統 | `navigator.userAgent`，在裝置上分成寫死的幾類（`protocol/src/families.ts` 的 `familiesOf`，訪客頁面用同一份） | 每一筆使用統計帶兩個類別的名稱（例如 `chrome`、`windows`），不帶版本，不帶那串字本身。瀏覽器自己在每個請求的標頭送出的 `User-Agent` 不是這裡送的，後端收使用統計時不存它 |
