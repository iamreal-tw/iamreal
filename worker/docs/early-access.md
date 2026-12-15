## 早期使用的邀請碼

正式開放之前的一段時間，只讓拿到邀請碼的人取得和更新島民證明（[#1759](https://github.com/iamreal-tw/iamreal/issues/1759)）。開關是一個 Worker 的 secret，名稱 `EARLY_ACCESS_CODES`：設了就開，清掉就關。開和關都不用部署，也不用發新版的 app。

開著的時候，`GET /api/v1/config` 回 `"early_access": true`，網頁和 app 在讀卡之前先問邀請碼；`POST /api/v1/challenges` 和 `POST /api/v1/records` 沒帶其中一個碼就回 `403` `early_access`。介面的規則在 [`docs/api/card-proof/rules.md`](../../docs/api/card-proof/rules.md)「Early access」，程式在 [`src/early-access.ts`](../src/early-access.ts)，測試在 [`test/early-access.test.ts`](../test/early-access.test.ts)。

**值的寫法**：幾個碼用逗號隔開，例如 `spring-7K2Q,friends-9FM4`。每個碼前後的空白不算，空的不算；大小寫視為不同。碼只能用英數字和 `-`、`_` 這類可見的 ASCII 字元（它放在 HTTP 的標頭裡），不能有逗號。碼是大家共用的，不是一人一個：後端看不出是誰用的，也不記。

**後端不留下碼**：碼不寫進證明紀錄、連線紀錄、使用統計，也不寫進 Worker 的執行紀錄。碼不對的請求在讀內容之前就被拒絕，不寫連線紀錄。猜碼的請求和其他請求一樣受每個網路的限流（[限流](rate-limits.md)）。

### 打開

維護者在儀表板上做：

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test`（正式網站是它自己的 Worker）→ Settings → Variables and Secrets → Add，Type 選 **Secret**，名稱 `EARLY_ACCESS_CODES`，值貼上，按 Deploy。存下去就是 Worker 的一個新版本
2. 確認類型：清單上 `EARLY_ACCESS_CODES` 那一列的 Type 要是 Secret。選成一般的變數（Text）時，下一次部署會把它拿掉（`wrangler.jsonc` 沒有這個變數），開關就悄悄關掉了。這時把那一列刪掉，照第 1 步重設
3. 確認開了：`curl -s https://test.iamreal.tw/api/v1/config` 的回答裡有 `"early_access":true`
4. 把碼給要邀請的人

**部署不會動它**：secret 不在 `wrangler.jsonc` 的 `vars` 裡，部署之後還在（和[簽許可的密鑰](face-list.md#簽許可的密鑰)一樣）。`wrangler.jsonc` 的 `vars` 不能出現同名的值。

### 換碼

在同一個 secret 上改值（Edit），按 Deploy。新的版本一生效，拿掉的碼就不收：用舊碼的人下次過卡會回到輸入邀請碼的畫面，看到「這個邀請碼不正確或已經停用」。要讓舊碼的人不受影響，新舊碼並列一段時間再拿掉。

### 關掉

刪掉這個 secret（或把值清成空的），按 Deploy。`config` 改回 `"early_access": false`，網頁和 app 不再問邀請碼，也不再送出（裝置只把碼記在記憶體，關掉 app 或重新整理就沒有了）；不用部署程式、不用發新版的 app。確認：`curl -s https://test.iamreal.tw/api/v1/config` 的回答裡有 `"early_access":false`。

舊版的 app 不認得 `early_access` 時當作 `false`：開關打開時，舊版的 app 不會問碼，過卡會停在 `403`。開之前先確認測試版的 app 已經是會問碼的版本。
