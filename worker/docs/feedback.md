## 回饋

網站送來的回饋（ADR-0041，[#610](https://github.com/iamreal-tw/iamreal/issues/610)）：`POST /api/v1/feedback`，介面寫在 [`docs/api/feedback.md`](../../docs/api/feedback.md)。程式在 [`src/feedback.ts`](../src/feedback.ts)，表單頁是 [`src/pages/feedback.ts`](../src/pages/feedback.ts)，表單頁的程式檔 `site/feedback.js` 由 [`scripts/site-files.ts`](../scripts/site-files.ts) 從 [`feedback/form.js`](../feedback/form.js) 和 `protocol/` 的兩個檔寫出（[頁面和檔案](pages-and-files.md#頁面和檔案)）。截圖從 [#613](https://github.com/iamreal-tw/iamreal/issues/613) 起收；兩個 app 是 #608 的其他子票。維護者在[管理後台](admin.md#管理後台)看回饋和截圖、標處理狀態。

收什麼、存在哪裡寫在 [`src/feedback.ts`](../src/feedback.ts) 開頭，測試在 [`test/feedback.test.ts`](../test/feedback.test.ts)。外部檢查（`test/outside-check.ts`）比對資料網域的 `feedback/oldest.json` 的那一行，2026-11-29 測試網站上的檔出現之後打開（`FEEDBACK_CHECKED`）。

**在自己的電腦上看回饋**：維護者平常在[管理後台](admin.md#管理後台)看回饋，也可以在自己的電腦上用 [`scripts/feedback.ts`](../scripts/feedback.ts) 讀，權杖和金鑰檔和[查連線紀錄](connection-log.md#查連線紀錄)是同一份（同一個儲存桶，只能讀）：

```sh
cd worker
node --experimental-strip-types scripts/feedback.ts --from 2026-11-29 --to 2026-11-29
```

一份一行 JSON（鍵和物件的內容，字串只留可見的字元；截圖不印），舊的在前；`--from`、`--to` 是 UTC 的日期，最長 33 天。**交給 AI 工具時一次只給一份**（ADR-0041「交給 AI、回信、開票」）：用 `--key <鍵>` 只印那一份，不要把整段日期的輸出交給它。印出來的是別人寫的字和 email：和連線紀錄一樣，不要留著輸出的檔、不要貼到公開的地方。

**通知信**（ADR-0041「有新的回饋時」，[#616](https://github.com/iamreal-tw/iamreal/issues/616)）：程式在 [`src/feedback-notice.ts`](../src/feedback-notice.ts)。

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
