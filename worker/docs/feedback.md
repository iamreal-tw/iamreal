## 回饋

網站送來的回饋（ADR-0041，[#610](https://github.com/iamreal-tw/iamreal/issues/610)）：`POST /api/v1/feedback`，介面寫在 [`docs/api/feedback.md`](../../docs/api/feedback.md)。程式在 [`src/feedback.ts`](../src/feedback.ts)，表單頁是 [`src/pages/feedback.tsx`](../src/pages/feedback.tsx)，表單頁的程式檔 `site/feedback.js` 由 [`scripts/site-files.ts`](../scripts/site-files.ts) 從 [`feedback/form.js`](../feedback/form.js) 和 `protocol/` 的兩個檔寫出（[頁面和檔案](pages-and-files.md#頁面和檔案)）。截圖從 [#613](https://github.com/iamreal-tw/iamreal/issues/613) 起收；兩個 app 是 #608 的其他子票。維護者在[管理後台](admin.md#管理後台)看回饋和截圖、標處理狀態。

收什麼、存在哪裡寫在 [`src/feedback.ts`](../src/feedback.ts) 開頭，測試在 [`test/feedback.test.ts`](../test/feedback.test.ts)。外部檢查（`test/outside-check.ts`）比對資料網域的 `feedback/oldest.json` 的那一行，2026-11-29 測試網站上的檔出現之後打開（`FEEDBACK_CHECKED`）。

### 回饋管道

第一次更換回饋管道，頁尾的「意見回饋」先拿掉，再關掉 GitHub Discussions；表單上線時加回頁尾，連到表單。

### 回饋欄位與上限

- **使用者填的**：內文最多 4,000 字；選填的 email；最多三張 PNG 或 JPEG。
- **自動帶的**：客戶端（`web`、`android`、`ios`）；app 的版本和 build 號碼，網頁版是瀏覽器和版本；作業系統和版本；手機型號。格式照使用統計的表檢查（`spec/counts.md`；build 號碼使用統計不帶，格式在 `docs/api/feedback.md`），不合的那一欄不收。

- 截圖長邊縮到 2,000 像素、每張 1 MB 以內（介面以 1 MiB 計，見[回饋介面](../../docs/api/feedback.md)）。後端檢查檔頭確實是 PNG 或 JPEG，大小超過的整份不收；後端也檢查內文長度和張數。
- 每份回饋一個物件，每張截圖一個物件，前綴 `feedback/`，和連線紀錄同一個儲存桶。R2 從物件建立開始算 90 天；[Cloudflare 的生命週期文件](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)說通常在到期後 24 小時內移除。過期有沒有刪，用和[連線紀錄](connection-log.md#連線紀錄)相同的方式查公開檔。
- 全站每天的份數先查 R2 再寫入。剩一個名額時，兩份同時送出可能都通過檢查而多收一份。已經數到上限時回 `full_today`。見 [`dayIsFull`](../src/feedback.ts) 和 [`postFeedback`](../src/api.ts)。

調整這一節的欄位格式、內文長度、截圖張數和尺寸，或每天上限的數值，且仍守住 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md#怎麼判斷一個修改有沒有越線) 的界線，只改這裡和對應的介面、程式、測試。要讓回饋自動帶上過卡的編號、改保存期限、把未重新編碼的截圖送出，或拿掉全站每日上限，先改 ADR。

### 讀取單份回饋

**在自己的電腦上看回饋**：維護者平常在[管理後台](admin.md#管理後台)看回饋，也可以在自己的電腦上用 [`scripts/feedback.ts`](../scripts/feedback.ts) 讀，權杖和金鑰檔和[查連線紀錄](connection-log.md#查連線紀錄)是同一份（同一個儲存桶，只能讀）：

```sh
cd worker
node --experimental-strip-types scripts/feedback.ts --from 2026-11-29 --to 2026-11-29
```

一份一行 JSON（鍵和物件的內容，字串只留可見的字元；截圖不印），舊的在前；`--from`、`--to` 是 UTC 的日期，最長 33 天。**交給 AI 工具時一次只給一份**（ADR-0041「交給 AI、回信、開票」）：用 `--key <鍵>` 只印那一份，不要把整段日期的輸出交給它。印出來的是別人寫的字和 email：和連線紀錄一樣，不要留著輸出的檔、不要貼到公開的地方。

### 通知信

每小時的排程有新回饋才寄一封。寄不出去只是晚一點知道，管理後台照樣列得出回饋。程式在 [`src/feedback-notice.ts`](../src/feedback-notice.ts)。

調整排程或綁定名稱，且只有一個能寄給固定維護者信箱的綁定，內容仍只有網站、份數和後台連結，照這一節和對應的程式、測試改。要讓 Worker 寄給其他人、持有寄信 API 權杖、寄出回饋內容，或改動主網域的 MX 或 DMARC，先改 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md#有新的回饋時)。

- 排程 30 秒內沒做完的那一次，即時的輸出寫一行 `feedback_notice_not_sent`，信之後可能照樣寄出
- 一份回饋收到得比較早，卻在排程列出回饋之後才寫入，而它的名稱排在那一次列出的最新一份之前時（例如同一秒收到的兩份），這一份回饋不會算進任何一封通知信。收到和寫入之間，存回饋的程式要先列出當天的回饋、算每天的上限（`src/api.ts`）。管理後台照樣列得出這一份回饋
- 寄信用 Worker 的 `send_email` 綁定 `FEEDBACK_MAIL`（[Email Service](https://developers.cloudflare.com/email-service/)，2026-12-01 讀的）。綁定本身就固定了收件人（`destination_address`，「The binding can only send to the single destination address configured here」）和寄件人（`allowed_sender_addresses`）；Worker 的程式要求寄到別的地址或改用別的寄件人時，綁定都不會寄出。綁定沒有 API 權杖。這個帳號是 Workers 的付費方案；[Pricing](https://developers.cloudflare.com/email-service/platform/pricing/)（2026-12-01 讀的）只把「只寄給驗證過的地址」列在免費方案，所以限定收件人的是綁定的 `destination_address`。測試網站的收件信箱（維護者的 Gmail）在帳號裡是驗證過的（2026-12-01 在儀表板看的）。設定 `FEEDBACK_NOTICE` 寫同樣的兩個地址給程式用（[設定檔](config-file.md#設定檔)）；部署前的檢查核對兩邊相同、寄件地址在 `iamreal.tw` 的子網域上，而且只有這一個 `send_email` 綁定（`scripts/deploy-build-checks.ts` 的 `checkFeedbackNotices`）。收件人是隱私權說明裡公開的那個信箱
- 測試（`test/feedback-notice.test.ts`）用測試建置裡代替綁定的假物件。假物件不擋收件人和寄件人：綁定只寄到那一個地址是 Cloudflare 的行為。本機的 workerd 自己模擬的綁定不寄信，只把信寫成檔，測試沒有用它

**部署前維護者要在儀表板做的設定**（ADR-0029；在通知信的綁定第一次部署之前，也就是 #616 合併之前）。Cloudflare 的文件沒有寫明寄件網域還沒登記時，帶著這個綁定的部署會不會被拒；部署得上去的話，每次寄信都會失敗，即時的輸出每小時寫一行 `feedback_notice_not_sent`，排程的其他工作照常。測試網站在 2026-12-01 登記了子網域（第 1 步）；收件信箱在那之前就驗證過了，第 2 步不用做；第 3 步比對的是 2026-11-29 查到的結果，因為登記前那一次 `dig` 沒有查到結果（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）：

1. **登記寄件的子網域** `notify.iamreal.tw`：Compute → Email Service → Email Sending → Onboard domain，選 zone `iamreal.tw`，Subdomain 填 `notify`。照推算，加的 DNS 紀錄應該只在 `cf-bounce.notify.iamreal.tw`、`cf-bounce._domainkey.notify.iamreal.tw` 和 `_dmarc.notify.iamreal.tw`（[寄件的子網域](admin.md#寄件的子網域)的表，以儀表板列出的為準）。`iamreal.tw` 本身的 null MX、DMARC `p=reject`、SPF 都不動；儀表板要新增或修改 `iamreal.tw` 本身的紀錄時停下來，不要繼續
2. **驗證收件信箱**（做得到才做）：Email Service → Email Routing → Destination Addresses 新增維護者的 Gmail，到 Gmail 點驗證信裡的「Verify email address」。收件地址是整個帳號共用的（[Destination addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)，2026-12-01 讀的）；驗證過的信箱不算進每天的寄件額度。Cloudflare 的文件沒有寫明新增收件地址之前，是否要先在 zone 打開 Email Routing：**儀表板要在 `iamreal.tw` 打開 Email Routing（它會把 `iamreal.tw` 的 MX 換成 Cloudflare 的）時停下來，不要繼續**，這個收件地址先不驗證
3. 做完之後，確認 `dig +short MX iamreal.tw`、`dig +short TXT _dmarc.iamreal.tw`、`dig +short TXT iamreal.tw` 的結果和做之前相同，並記錄在[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)

部署之後，從表單送出一份回饋，確認 Gmail 在一個小時內收到通知信。

**部署後要維護者做的**：

1. 在 `iamreal-test-logs` 加生命週期規則 `feedback-90-days`（前綴 `feedback/`，物件建立 90 天後刪除），記進[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)。
2. WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加 `/feedback.js`（Static Assets 的檔）和資料網域的 `/feedback/`（`feedback/oldest.json`），照[維護者的說明](rate-limits.md#維護者的說明)「一」上面那一段的式子（那裡已經寫成加上之後的樣子）。
