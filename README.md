# 島民證明（iamreal.tw）

持卡人可以用[內政部簽發給本國國民的有效自然人憑證](docs/adr/0011-accept-only-citizen-primary-card-certificates.md)，為一個 Threads 帳號簽署一張島民證明。透過零知識證明，任何人都能驗證這次簽署的紀錄，卻無法從紀錄查出持卡人是誰。

持卡人也可以填別人的帳號。單憑這筆紀錄，[無法判斷誰控制這個帳號](docs/developers.md#限制)。

<img src="design/screens/proof-og-image.png" width="480" alt="島民證明範例。有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 128 張。2026-11-06 簽署。"><br><sub>範例</sub>

## 現在的狀態

[正式網站](https://iamreal.tw)已經上線，手機 App 可以從 [App Store](https://apps.apple.com/app/id6837606453) 和 [Google Play](https://play.google.com/store/apps/details?id=tw.iamreal.app) 下載。

要用公開資料寫程式，請先看[給開發者的承諾](docs/developers.md#承諾)。哪些網址和格式有相容承諾、改動時怎麼處理，以那份文件為準；那份文件沒有列出的網址和檔案不在承諾裡。`/api/v1/*` 介面供本網站和手機 App 使用，我們不承諾它與舊版相容。

## 獨立驗證證明紀錄

即使沒有自然人憑證，你也可以在自己的電腦上逐筆驗證證明紀錄。請先依照[安裝說明](cmd/iamreal-verify/README.md#安裝)準備驗證工具和驗證金鑰，再依照[測試說明](cmd/iamreal-verify/README.md#測試)驗證程式庫內附的範例紀錄。

一張卡片同一時間最多只能對應一個 Threads 帳號，終身最多只能改 5 次。驗證工具會依照[公開規則](spec/record-rules.md)重算每張卡片的狀態。前後兩次的帳號名稱都已遮蔽時，工具會依照[遮蔽紀錄](docs/developers.md#獨立驗證)判斷是否改了帳號。

零知識證明在持卡人的裝置上產生。憑證、公鑰、簽章和 PIN 碼都不會傳送到伺服器。伺服器驗證零知識證明後，才將帳號清單和零知識證明等資料寫入證明紀錄。

伺服器和獨立驗證工具各自實作紀錄規則，驗證零知識證明時則[共用 `spartan-verify` 和 Spartan2](docs/adr/0030-go-reverifier-kept-without-end-date.md#兩份實作獨立到哪裡)。

## 從哪裡開始讀

- 想製作瀏覽器外掛或統計頁，請看[公開資料與範例](docs/developers.md)。
- 想讀程式碼，請看[各目錄的分工](CLAUDE.md#目錄)、[協定規格](spec/README.md)、[用詞表](GLOSSARY.md)和[設計決策](docs/adr/README.md)。
- 想參與開發，請先閱讀[貢獻規範](CONTRIBUTING.md)。

發現安全問題時，請依照[安全通報方式](SECURITY.md)私下回報，請勿公開提出 issue 或 PR。

## 授權

本專案採用 Apache License 2.0，授權條款請見 [`LICENSE`](LICENSE)。

依 Apache-2.0 的條款，你可以自由使用、修改和散布程式碼。依第 6 條，這項授權原則上不包含「島民證明」、「iamreal」、「iamreal.tw」等名稱及本專案標誌（台灣島和紅色卡片組成的圖形）的使用權。若要用這些名稱或標誌為修改後的版本命名，或以可能讓人誤以為是同一服務的方式使用，請先取得維護者同意。照實說明來源或相容性，例如「改自 iamreal.tw」或「可搭配島民證明使用」，無須另行取得同意。依授權條款重製 `NOTICE` 也無須另行取得同意。

畫出標誌的原始檔，檔頭都註明上一段的限制。由這些原始檔產生的檔案，以及網站與 App 畫面的截圖，其中的標誌也受上一段的限制。

`design/fonts/` 裡的字型，以及 `worker/src/pages/card-glyphs.ts` 裡從字型取出的字的外框，不適用這個授權，而是適用它們各自的授權（見下面的致謝）。

[`design/store-badges/`](design/store-badges/README.md) 裡的 App Store 和 Google Play 下載徽章，以及 `worker/src/store-badges.ts` 裡相同的圖檔內容，也不適用 Apache License 2.0。徽章的圖和商標分別屬於 Apple Inc. 和 Google LLC。

**程式庫內的卡面圖檔。** [`design/faces/`](design/faces/README.md) 內的台灣百合例圖和五張 360 × 227 像素的海報縮圖均適用 Apache License 2.0。這五張縮圖的授權不包括網站提供的同款卡面原圖和其他尺寸的圖檔。

**網站提供的卡面原圖。** 每張原圖的授權以[公開卡面清單](docs/api/card-proof/public-files.md#reading-the-face-list)中的 `licence` 欄位為準。只有標示為 `repository` 的原圖適用 Apache License 2.0。其他官方卡面和設計師投稿的作品，請見[卡面投稿及授權條款](design/face-terms.md)。

## 致謝

- 特別感謝以太坊基金會（Ethereum Foundation）的 [zkID 專案](https://github.com/ethereum/zkID)和所有貢獻者。島民證明採用了 zkID 的部分電路元件，用來驗證 RSA 簽章、檢查憑證效期和金鑰用途。採用的版本和我們做的修改，詳見[電路說明](circuits/README.md#circom-過卡電路)。
- 標題用的字型是[源流明體 TW](https://github.com/ButTaiwan/genryu-font)（GenRyuMin2 TW），柯志杰（ButTaiwan）製作，以 SIL Open Font License 1.1 授權。這裡用的是粗（B）一個字重的子集，授權和來源寫在 `design/fonts/`。
- 每一張島民證明的連結預覽圖由伺服器繪製，圖上的黑體字使用 [Noto Sans TC](https://github.com/google/fonts/tree/main/ofl/notosanstc)，由 Google Fonts 發布，著作權屬於 Adobe，以 SIL Open Font License 1.1 授權。用到的字的外框在 `worker/src/pages/card-glyphs.ts`，授權和來源寫在 `worker/README.md`「每一張島民證明的預覽圖」。
- 畫預覽圖時計算每個像素被蓋住多少的方法，改寫自 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0），見 `worker/src/raster.ts`。
