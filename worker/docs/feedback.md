## 回饋

網站送來的回饋（ADR-0041，[#610](https://github.com/iamreal-tw/iamreal/issues/610)）：`POST /api/v1/feedback`，介面寫在 [`docs/api/feedback.md`](../../docs/api/feedback.md)。程式在 [`src/feedback.ts`](../src/feedback.ts)，表單頁是 [`src/pages/feedback.ts`](../src/pages/feedback.ts)，表單頁的程式檔 `site/feedback.js` 由 [`scripts/site-files.ts`](../scripts/site-files.ts) 從 [`feedback/form.js`](../feedback/form.js) 和 `protocol/` 的兩個檔寫出（[頁面和檔案](pages-and-files.md#頁面和檔案)）。截圖從 [#613](https://github.com/iamreal-tw/iamreal/issues/613) 起收；兩個 app 是 #608 的其他子票。維護者在[管理後台](admin.md#管理後台)看回饋和截圖、標處理狀態。

**收什麼**：內文最多 4,000 字（照 Unicode 的字元數算）、選填的 email、裝置欄位（客戶端、瀏覽器、作業系統、它們的版本、app 版本、手機型號，格式照 `spec/counts.md`），和最多三張截圖。只有內文的回饋是一個 JSON；有截圖時是 `multipart/form-data`，一個 `feedback` 放那個 JSON，每張截圖一個 `screenshot`（`src/feedback.ts` 的 `readFeedbackForm`）。

- **截圖**：表單頁的程式（[`feedback/form.js`](../feedback/form.js)）在選好的時候就用瀏覽器的 canvas 重新畫一次再存檔：EXIF 裡的定位、拍攝的裝置跟著拿掉，長邊超過 2,000 像素的縮到 2,000，PNG 存不進 1 MiB 的改存 JPEG（ADR-0041「回饋收什麼」）。後端不解碼圖片，只檢查張數（最多三張）、每張的大小（1 MiB 內）、開頭的位元組確實是 PNG 或 JPEG 而且和它寫的型別相同；不合就整份不收。檔名不讀也不存。不做自動偵測個資

- **內文只留可見的字元**（[`src/visible-text.ts`](../src/visible-text.ts)，ADR-0041）：零寬字元、標籤字元、雙向文字的控制字元這些格式字元，換行和 Tab 以外的控制字元、私人使用區和未指定的碼位、變體選擇符（variation selector）和幾個畫出來是空白的字元移除之後再量長度、再存；各種換行統一成 `\n`，不同寬度的空格換成一般的空格（全形空格留著）。完整的清單在 [`docs/api/feedback.md`](../../docs/api/feedback.md)。維護者在管理後台看不到這些字元，模型讀得到。用零寬連接字元組成的表情符號會拆成組成它的那幾個（一家三口變成三個人）。email 有這種字元時整份不收。在這之前收的回饋不改寫，管理後台顯示、回給 AI 和 `scripts/feedback.ts` 印出時用同一個過濾
- 裝置欄位格式不對的，那一欄丟掉，其他照收
- 內文超過 4,000 字、內文是空的（移除看不見的字元之後）、email 格式不對、不是 JSON、多了不認得的欄位（包括過卡裝置編號、嘗試編號、請求編號、造訪編號）、截圖超過三張或超過 1 MiB、截圖不是 PNG 或 JPEG：整份不收
- 回應只有收到（`204`）或沒收到和原因代碼，不回回饋的內容

**存在哪裡**：連線紀錄的那個不公開的儲存桶（`CONNECTION_LOG`），前綴 `feedback/`，一份一個物件：`feedback/<日期>/<收到的時間>-<16 位十六進位>.json`，日期和時間是 UTC。物件裡只有 `received`（到秒）、`message`、`email`、`device`，沒有 IP、標頭，也沒有請求編號這一欄（`test/feedback.test.ts` 逐字比對）；送的人留在內文裡的請求編號，是 `message` 的一部分。物件寫了就不再改：R2 的生命週期規則從物件建立的時間算 90 天。截圖和處理狀態另存物件，放在那一份回饋自己的鍵底下（`feedback/<日期>/<鍵，不含 .json>/…`）：截圖是 `screenshot-<n>.png` 或 `.jpg`，`n` 是送來的順序（1 到 3），內容是收到的位元組，型別是檢查過的那一種。先寫回饋、再寫截圖；有一張寫不進去時，刪掉這一份回饋和已經寫進去的截圖，回 `500`。不直接放在當天的前綴底下：當天的前綴底下直接的物件就是當天的回饋，每天的上限和讀回饋的指令都照這樣數（ADR-0041）。

- 送出回饋的請求不寫連線紀錄；IP 只在 Worker 裡拿來算照 IP 的上限（[限流](rate-limits.md#限流)），不交給存回饋的程式
- **全站每天的上限**：`FEEDBACK_PER_DAY`（[設定檔](config-file.md#設定檔)，起始值 200）。存之前列出當天（UTC）`feedback/<日期>/` 底下的物件，滿了回 `503` `full_today`，表單頁照 `design/copy/feedback.md` 說「現在收不下，請明天再試。」。同一瞬間來的兩份可能都收下：上限是讓存下來的量不由送的人決定，不是精確的計數
- 存不進去時回 `500` `internal`，即時的輸出寫一行 `internal_error`，`where` 是 `feedback`，沒有回饋的任何內容
- **到期的檢查**：排程每小時把最舊一份的日期寫成資料網域的 `feedback/oldest.json`（和連線紀錄的 `connection-log/oldest.json` 同一種格式），最舊的早於 92 天時即時的輸出寫一行 `feedback_overdue`。外部檢查（`test/outside-check.ts`）有一行比對它，2026-11-29 測試網站上的檔出現之後打開（`FEEDBACK_CHECKED`）

**在自己的電腦上看回饋**：維護者平常在[管理後台](admin.md#管理後台)看回饋，也可以在自己的電腦上用 [`scripts/feedback.ts`](../scripts/feedback.ts) 讀，權杖和金鑰檔和[查連線紀錄](connection-log.md#查連線紀錄)是同一份（同一個儲存桶，只能讀）：

```sh
cd worker
node --experimental-strip-types scripts/feedback.ts --from 2026-11-29 --to 2026-11-29
```

一份一行 JSON（鍵和物件的內容，字串只留可見的字元；截圖不印），舊的在前；`--from`、`--to` 是 UTC 的日期，最長 33 天。**交給 AI 工具時一次只給一份**（ADR-0041「交給 AI、回信、開票」）：用 `--key <鍵>` 只印那一份，不要把整段日期的輸出交給它。印出來的是別人寫的字和 email：和連線紀錄一樣，不要留著輸出的檔、不要貼到公開的地方。

**通知信**（ADR-0041「有新的回饋時」，[#616](https://github.com/iamreal-tw/iamreal/issues/616)）：排程每小時檢查一次；上一封通知信寄出之後收到新的回饋時，就寄一封通知信給維護者。程式在 [`src/feedback-notice.ts`](../src/feedback-notice.ts)。

- 信裡只寫是哪個網站（測試網站或正式網站）、有幾份還沒通知過的回饋，以及管理後台的網址（`https://test-admin.iamreal.tw/admin/`，總覽）。信裡不包含回饋的內文、email、裝置欄位和名稱：信件一進 Gmail，就不受儲存桶 90 天刪除規則的限制。標題的格式如「測試網站有 2 份新的回饋」，內文是純文字
- **每小時最多一封**：同一個小時（UTC）裡已經試過寄通知信時（寄出或寄不出去都算），就不再寄；排程在同一個小時裡多執行一次也一樣。例外是下面「`notices/feedback.json` 寫不進去」的情形。沒有新的回饋時不寄
- 上一封通知信算到哪一份回饋，記錄在同一個不公開的儲存桶的 `notices/feedback.json`：內容是最後一次試著寄信的那一次排程的時間，和最後一封寄出的通知信算到的最新一份回饋的名稱（收到的時間加 16 位十六進位），不含回饋的內容。它不在 `feedback/` 底下，所以 90 天的規則不刪它，讀回饋的程式也不會把它當成回饋。這個檔不存在時（第一封通知信寄出之前），儲存桶裡的每一份回饋都算還沒通知過的
- **寄不出去時**，即時的輸出寫一行 `{"event":"feedback_notice_not_sent","error":"E_…"}`（`error` 是 Email Service 的錯誤代碼，沒有代碼時是錯誤的名稱；不寫信箱）。`notices/feedback.json` 只記下這一次的時間，所以這個小時裡不再重試；下一個小時的通知信會把這次沒有通知到的回饋一起算進去。排程的其他工作照常
- 讀不到儲存桶、或 30 秒內沒做完時，也寫同一個事件，`error` 是錯誤的名稱（例如 `Error`）。30 秒內沒做完的那一次，信之後可能照樣寄出
- `notices/feedback.json` 寫不進去時，即時的輸出寫一行 `feedback_notice_not_recorded`。這時檔裡還是上一次的時間：排程在同一個小時裡再執行一次的話，會再試一次；通知信已經寄出的話，下一封會把同樣的這幾份回饋再算一次
- 一份回饋收到得比較早，卻在排程列出回饋之後才寫入，而它的名稱排在那一次列出的最新一份之前時（例如同一秒收到的兩份），這一份回饋不會算進任何一封通知信。收到和寫入之間，存回饋的程式要先列出當天的回饋、算每天的上限（`src/api.ts`）。管理後台照樣列得出這一份回饋
- 寄信用 Worker 的 `send_email` 綁定 `FEEDBACK_MAIL`（[Email Service](https://developers.cloudflare.com/email-service/)，2026-12-01 讀的）。綁定本身就固定了收件人（`destination_address`，「The binding can only send to the single destination address configured here」）和寄件人（`allowed_sender_addresses`）；Worker 的程式要求寄到別的地址或改用別的寄件人時，綁定都不會寄出。綁定沒有 API 權杖。這個帳號是 Workers 的付費方案；[Pricing](https://developers.cloudflare.com/email-service/platform/pricing/)（2026-12-01 讀的）只把「只寄給驗證過的地址」列在免費方案，所以限定收件人的是綁定的 `destination_address`。測試網站的收件信箱（維護者的 Gmail）在帳號裡是驗證過的（2026-12-01 在儀表板看的）。設定 `FEEDBACK_NOTICE` 寫同樣的兩個地址給程式用（[設定檔](config-file.md#設定檔)）；部署前的檢查核對兩邊相同、寄件地址在 `iamreal.tw` 的子網域上，而且只有這一個 `send_email` 綁定（`scripts/deploy-build-checks.ts` 的 `checkFeedbackNotices`）。收件人是隱私權說明裡公開的那個信箱
- 測試：`test/feedback-notice.test.ts` 在本機的 Worker 上，用測試建置裡代替綁定的假物件（`PUT /__test/feedback-mail`）核對：信的收件人、寄件人、標題和內文，沒有回饋的內容；沒有新的回饋時不寄、寄過的不再算；同一個小時不寄第二封；寄不出去時恰好一行、沒有信箱，`feedback/oldest.json` 照樣公布，同一個小時不重試，下一個小時補寄；以及部署前的檢查擋下的設定。假物件不擋收件人和寄件人：綁定只寄到那一個地址是 Cloudflare 的行為。本機的 workerd 自己模擬的綁定不寄信，只把信寫成檔，測試沒有用它

**部署前維護者要在儀表板做的設定**（ADR-0029；在通知信的綁定第一次部署之前，也就是 #616 合併之前）。Cloudflare 的文件沒有寫明寄件網域還沒登記時，帶著這個綁定的部署會不會被拒；部署得上去的話，每次寄信都會失敗，即時的輸出每小時寫一行 `feedback_notice_not_sent`，排程的其他工作照常。測試網站在 2026-12-01 登記了子網域（第 1 步）；收件信箱在那之前就驗證過了，第 2 步不用做；第 3 步比對的是 2026-11-29 查到的結果，因為登記前那一次 `dig` 沒有查到結果（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）：

1. **登記寄件的子網域** `notify.iamreal.tw`：Compute → Email Service → Email Sending → Onboard domain，選 zone `iamreal.tw`，Subdomain 填 `notify`。照推算，加的 DNS 紀錄應該只在 `cf-bounce.notify.iamreal.tw`、`cf-bounce._domainkey.notify.iamreal.tw` 和 `_dmarc.notify.iamreal.tw`（[寄件的子網域](admin.md#寄件的子網域)的表，以儀表板列出的為準）。`iamreal.tw` 本身的 null MX、DMARC `p=reject`、SPF 都不動；儀表板要新增或修改 `iamreal.tw` 本身的紀錄時停下來，不要繼續
2. **驗證收件信箱**（做得到才做）：Email Service → Email Routing → Destination Addresses 新增維護者的 Gmail，到 Gmail 點驗證信裡的「Verify email address」。收件地址是整個帳號共用的（[Destination addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)，2026-12-01 讀的）；驗證過的信箱不算進每天的寄件額度。Cloudflare 的文件沒有寫明新增收件地址之前，是否要先在 zone 打開 Email Routing：**儀表板要在 `iamreal.tw` 打開 Email Routing（它會把 `iamreal.tw` 的 MX 換成 Cloudflare 的）時停下來，不要繼續**，這個收件地址先不驗證
3. 做完之後，確認 `dig +short MX iamreal.tw`、`dig +short TXT _dmarc.iamreal.tw`、`dig +short TXT iamreal.tw` 的結果和做之前相同，並記錄在[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)

部署之後，從表單送出一份回饋，確認 Gmail 在一個小時內收到通知信。

**部署後要維護者做的**：

1. 在 `iamreal-test-logs` 加生命週期規則 `feedback-90-days`（前綴 `feedback/`，物件建立 90 天後刪除），記進[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)。
2. WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加 `/feedback.js`（Static Assets 的檔）和資料網域的 `/feedback/`（`feedback/oldest.json`），照[維護者的說明](rate-limits.md#維護者的說明)「一」上面那一段的式子（那裡已經寫成加上之後的樣子）。
