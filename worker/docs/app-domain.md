## app 網域

ADR-0040，`GLOSSARY.md`「app 網域」。測試網站的 app 網域 `test-app.iamreal.tw` 是 Worker `iamreal-test` 的第二個自訂網域（2026-11-28 在儀表板加的，[#528](https://github.com/iamreal-tw/iamreal/issues/528)），不另開 Worker：部署的權杖只能部署這一個。在手機上打開這個網域的任何網址，裝了 app 就打開 app（Android App Links、iOS Universal Links），沒裝就落在沒裝 app 時的那一頁（`design/copy/app-domain.md`）。app 不讀網址裡的任何東西（#92）。程式在 [`src/app-domain.ts`](../src/app-domain.ts)、[`src/app-domain-setting.ts`](../src/app-domain-setting.ts)、[`src/pages/no-app.ts`](../src/pages/no-app.ts)；測試在 [`test/app-domain.test.ts`](../test/app-domain.test.ts)。

### 照主機分流

請求的主機是設定 `APP_DOMAIN` 的 `host` 時，Worker 在看路徑之前就交給 app 網域的那一段，`/api/` 也一樣：

| 路徑 | 回什麼 |
|---|---|
| `/.well-known/assetlinks.json` | `200`，`application/json`：每個有 Android 簽章金鑰的 app 一筆，`delegate_permission/common.handle_all_urls` |
| `/.well-known/apple-app-site-association` | `200`，`application/json`：`applinks.details` 一項，`appIDs` 是團隊代號加每個 app 的識別碼，`components` 是 `{"/": "*"}`（每一條路徑、任何查詢字串） |
| `/.well-known/` 底下其他的 | `404`，純文字 |
| `/admin`、`/admin/` 底下的 | 任何方法都回 `404`，純文字，`Cache-Control: no-store`：管理後台的路徑，只在管理後台的網域上有（[管理後台](admin.md#管理後台)）。下一點的方法、快取和 `X-Robots-Tag` 不適用於這一列 |
| 其他每一條路徑，帶查詢字串的也一樣 | `200`，沒裝 app 時的那一頁 |

- 只收 `GET`、`HEAD`，其他的方法回 `405`。不轉址，不看 User-Agent，不設 cookie。快取一小時（`Cache-Control: public, max-age=3600`）；Apple 的 CDN 和手機自己還會再留更久（[Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)）。測試網站上每個回應帶 `X-Robots-Tag: noindex`。
- **其他主機（`test.iamreal.tw`、本機的 `localhost`）照舊**：兩個檔是找不到的頁面，`404`。所以 `test.iamreal.tw` 上的連結（過卡第 7 步的 `/hang/<短編號>`）照舊在瀏覽器裡打開。
- **兩個檔不放 Static Assets**：Static Assets 不分主機，放了 `test.iamreal.tw` 也會送。反過來，Static Assets 的檔案在 app 網域上照樣由 Cloudflare 直接送、不跑 Worker：沒裝 app 時的那一頁用的 `/pages.css`、`/fonts/…`、`/favicon.ico` 靠這一點；`/proof` 在 app 網域上打開的也是過卡的頁面，但它問 `/api/` 拿到的是沒裝 app 時的那一頁，走不下去；`site/_redirects` 的轉址（`/proof/` 等）也照樣轉。所以「其他路徑都是沒裝 app 時的那一頁」不包括這些檔的路徑（`wrangler.jsonc` 的 `run_worker_first` 列的那些）：要讓它們也分主機，Worker 得先跑、再讀 Static Assets 的檔，那就要給 Worker 讀檔的 binding，這是 [Static Assets](pages-and-files.md#static-assets) 刻意不給的。QR code 和按鈕都只連 `/`。
- **不問任何 Durable Object，不算照 IP 的上限**：這裡的回答不讀證明紀錄，Apple 的 CDN 和 Google 的驗證從少數幾個 IP 來抓。整個 zone 的 WAF 限流規則照樣算，資料網域的目錄底下的路徑除外（[維護者的說明](rate-limits.md#維護者的說明)）。不送使用統計（#527）。
- 設定格式不對時，app 網域的每個請求回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"app_domain","where":"settings",…}`；網站照常。沒有設定 `APP_DOMAIN` 時，這個主機只是網站的另一個名字。

### 設定和部署前的檢查

`wrangler.jsonc` 的 `vars.APP_DOMAIN`：`host`、`apple_team_id`（Apple 開發者帳號的團隊代號，不是金鑰，每個簽過的 app 都看得到）、`apps`（每個 app 的識別碼和 `android_sha256`）。`android_sha256` 是 Google 產生的簽章金鑰的 SHA-256（ADR-0040），照 Play Console「應用程式簽署」頁的寫法：大寫十六進位、冒號隔開。

部署前的檢查（`scripts/deploy-build-checks.ts` 的 `checkAppDomains`）核對：

- 測試的證明紀錄的環境有 app 網域，是 `test-app.iamreal.tw`；正式的證明紀錄的環境上線前沒有（`APP_DOMAINS`）
- 它認的 app 正好是正式 app `tw.iamreal.app` 和測試 app `tw.iamreal.app.test`，各一次；開發用 build `tw.iamreal.app.dev` 不在裡面
- 團隊代號是 10 個大寫英數字；每個指紋是 32 個位元組的寫法，同一個 app 不重複
- 每個 app 至少有一把簽章金鑰，`APPS_NOT_ON_GOOGLE_PLAY_YET` 裡的除外，而且那裡的一把都不能有

現在的值：

- **正式 app 列兩把**：Play Console 上「使用中」的那一把（傳統金鑰，不是後量子的那一把）和「先前的」那一把（#528）。Play 同一頁產生的 Digital Asset Links 片段只列先前的那一把，頁面上看不出手機上的 app 是哪一把簽的；兩把都列，任一把簽的 app 都驗證得過。實機用 `adb shell pm get-app-links tw.iamreal.app` 確認之後，再決定要不要拿掉一把（[#534](https://github.com/iamreal-tw/iamreal/issues/534)）。
- **測試 app 還沒有**：還沒建在 Play Console（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），沒有 Google 產生的金鑰。它在 `APPS_NOT_ON_GOOGLE_PLAY_YET`，`assetlinks.json` 先不列它，`apple-app-site-association` 照樣列。建好之後從「應用程式簽署」頁抄指紋寫進 `android_sha256`，同一個 PR 把它從 `APPS_NOT_ON_GOOGLE_PLAY_YET` 拿掉。

### 部署後的確認

```sh
curl -sD - https://test-app.iamreal.tw/.well-known/assetlinks.json
curl -sD - https://test-app.iamreal.tw/.well-known/apple-app-site-association
curl -s https://app-site-association.cdn-apple.com/a/v1/test-app.iamreal.tw          # Apple 的 CDN，最多要等 24 小時
curl -s 'https://digitalassetlinks.googleapis.com/v1/assetlinks:check?source.web.site=https://test-app.iamreal.tw&relation=delegate_permission/common.handle_all_urls&target.android_app.package_name=tw.iamreal.app&target.android_app.certificate.sha256_fingerprint=<指紋>'
```

最後一行每把指紋各問一次，回 `"linked": true`。現在只問得到正式 app：測試 app 還沒有指紋（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），補上之後也照這一行問它。兩個檔要在宣告了 app 網域的 app 發出去之前上線：Android 14 以下只在安裝或更新 app 時驗證網域（[Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks)）。

### 上線那天

ADR-0040「Consequences」：正式 app 改認 `app.iamreal.tw`，所以

1. `test-app.iamreal.tw` 的 `apps` 拿掉正式 app，`APP_DOMAINS.test.apps` 跟著拿掉；沒裝 app 時那一頁的商店連結換成測試 app 的（`design/copy/app-domain.md`）
2. 正式環境的 `APP_DOMAIN` 寫 `app.iamreal.tw` 和正式 app，`APP_DOMAINS.production` 寫同樣的網域和 app；正式的那一頁照 #135 的第一版句子做
3. 儀表板上把 `app.iamreal.tw` 加成正式 Worker 的自訂網域
