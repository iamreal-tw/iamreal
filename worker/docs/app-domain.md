## app 網域

ADR-0036，`GLOSSARY.md`「app 網域」。每個網站各有一個 app 網域，設定在它的環境的 `APP_DOMAIN`：正式網站是 `app.iamreal.tw`，測試網站是 `test-app.iamreal.tw`。測試網站的是 Worker `iamreal-test` 的第二個自訂網域（2026-11-28 在儀表板加的，[#528](https://github.com/iamreal-tw/iamreal/issues/528)），不另開 Worker：部署的權杖只能部署這一個。在手機上打開這個網域的任何網址，裝了 app 就打開 app（Android App Links、iOS Universal Links），沒裝就落在沒裝 app 時的那一頁（`design/copy/app-domain.md`）。app 不讀網址裡的任何東西（#92）。程式在 [`src/app-domain.ts`](../src/app-domain.ts)、[`src/app-domain-setting.ts`](../src/app-domain-setting.ts)、[`src/pages/no-app.ts`](../src/pages/no-app.ts)；測試在 [`test/app-domain.test.ts`](../test/app-domain.test.ts)。

### 照主機分流

分流的程式在 [`src/app-domain.ts`](../src/app-domain.ts)。這樣做的原因：

- 快取一小時（`Cache-Control: public, max-age=3600`）；Apple 的 CDN 和手機自己還會再留更久（[Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)）。
- **其他主機（`test.iamreal.tw`、本機的 `localhost`）照舊**：兩個檔是找不到的頁面，`404`。所以 `test.iamreal.tw` 上的連結（過卡第 7 步的 `/hang/<短編號>`）照舊在瀏覽器裡打開。
- **兩個檔不放 Static Assets**：Static Assets 不分主機，放了 `test.iamreal.tw` 也會送。反過來，Static Assets 的檔案在 app 網域上照樣由 Cloudflare 直接送、不跑 Worker：沒裝 app 時的那一頁用的 `/pages.css`、`/fonts/…`、`/favicon.ico` 靠這一點；`/proof` 在 app 網域上打開的也是過卡的頁面，但它問 `/api/` 拿到的是沒裝 app 時的那一頁，走不下去；`site/_redirects` 的轉址（`/proof/` 等）也照樣轉。所以「其他路徑都是沒裝 app 時的那一頁」不包括這些檔的路徑（`wrangler.jsonc` 的 `run_worker_first` 列的那些）：要讓它們也分主機，Worker 得先跑、再讀 Static Assets 的檔，那就要給 Worker 讀檔的 binding，這是 [Static Assets](pages-and-files.md#static-assets) 刻意不給的。QR code 和按鈕都只連 `/`。
- **兩個商店徽章由 Worker 送，不放 Static Assets**：徽章的 SVG 自己帶樣式，又不能改圖，要用和頁面不同的 `Content-Security-Policy`；只有這一頁和單張卡面頁用到（主網站上由 `src/visitor.ts` 送同一份），放 Static Assets 還要多改 `run_worker_first`、部署前的檢查和 WAF 限流規則的排除。圖檔的出處和使用規範在 [`design/store-badges/`](../../design/store-badges/README.md)。
- **不問任何 Durable Object，不算照 IP 的上限**：這裡的回答不讀證明紀錄，Apple 的 CDN 和 Google 的驗證從少數幾個 IP 來抓。整個 zone 的 WAF 限流規則照樣算，資料網域的目錄底下的路徑除外（[維護者的說明](rate-limits.md#維護者的說明)）。不送使用統計（#527）。

### 設定和部署前的檢查

`wrangler.jsonc` 的 `vars.APP_DOMAIN`：`host`、`apple_team_id`（Apple 開發者帳號的團隊代號，不是金鑰，每個簽過的 app 都看得到）、`apps`（每個 app 的識別碼和 `android_sha256`）。`android_sha256` 是 Google 產生的簽章金鑰的 SHA-256（ADR-0036），照 Play Console「應用程式簽署」頁的寫法：大寫十六進位、冒號隔開。

部署前的檢查在 [`scripts/deploy-build-checks.ts`](../scripts/deploy-build-checks.ts) 的 `checkAppDomains`。

現在的值：

- **每個網站的 app 網域只列連它的那一個 app**（ADR-0036「app 網域跟著連的網站」）：`app.iamreal.tw` 列正式 app，`test-app.iamreal.tw` 列測試 app；開發用 build 都不列。
- **正式 app 列兩把**：Play Console 上「使用中」的那一把（傳統金鑰，不是後量子的那一把）和「先前的」那一把（#528）。Play 同一頁產生的 Digital Asset Links 片段只列先前的那一把，頁面上看不出手機上的 app 是哪一把簽的；兩把都列，任一把簽的 app 都驗證得過。實機用 `adb shell pm get-app-links tw.iamreal.app` 確認之後，再決定要不要拿掉一把（[#534](https://github.com/iamreal-tw/iamreal/issues/534)）。
- **測試 app 也列兩把**，和正式 app 同樣的情形：Play 的 Digital Asset Links 片段只列先前的那一把，「使用中」的傳統金鑰另外抄。

### 部署後的確認

```sh
curl -sD - https://app.iamreal.tw/.well-known/assetlinks.json
curl -sD - https://app.iamreal.tw/.well-known/apple-app-site-association
curl -s https://app-site-association.cdn-apple.com/a/v1/app.iamreal.tw          # Apple 的 CDN，最多要等 24 小時
curl -s 'https://digitalassetlinks.googleapis.com/v1/assetlinks:check?source.web.site=https://app.iamreal.tw&relation=delegate_permission/common.handle_all_urls&target.android_app.package_name=tw.iamreal.app&target.android_app.certificate.sha256_fingerprint=<指紋>'
```

測試網站的照樣問，主機換成 `test-app.iamreal.tw`。最後一行每把指紋各問一次，回 `"linked": true`。測試 app 照這一行問，`package_name` 換成 `tw.iamreal.app.test`。兩個檔要在宣告了 app 網域的 app 發出去之前上線：Android 14 以下只在安裝或更新 app 時驗證網域（[Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks)）。

### 上線那天

`app.iamreal.tw` 是正式 Worker 的自訂網域，由維護者在儀表板上加；正式網站部署、加好自訂網域之後，上面那四行才問得到。它要比宣告 `app.iamreal.tw` 的正式 app 先上線。

`test-app.iamreal.tw` 已經不列正式 app。裝著連測試網站的正式 app 舊 build 的手機，要等系統再次驗證網域（Android 14 以下要等更新 app），測試網站的 QR code 才不會再打開它。在仍會打開舊 build 的那段期間，測試網站的最低版本調高之後會擋在要 PIN 之前；最低版本在商店放行正式 app 那天由維護者調（ADR-0036「測試網站的最低版本」）。手機上若裝了測試 app，由它開啟測試連結；沒裝能開啟連結的 app 時，就落在沒裝 app 的那一頁。
