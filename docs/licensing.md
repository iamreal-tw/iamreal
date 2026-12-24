# 授權與致謝

## 授權

本專案採用 Apache License 2.0，授權條款請見 [`LICENSE`](../LICENSE)。

依 Apache-2.0 的條款，你可以自由使用、修改和散布程式碼。依第 6 條，這項授權原則上不包含「島民證明」、「iamreal」、「iamreal.tw」等名稱及本專案標誌（台灣島和紅色卡片組成的圖形）的使用權。若要用這些名稱或標誌為修改後的版本命名，或以可能讓人誤以為是同一服務的方式使用，請先取得維護者同意。照實說明來源或相容性，例如「改自 iamreal.tw」或「可搭配島民證明使用」，無須另行取得同意。依授權條款重製 `NOTICE` 也無須另行取得同意。

畫出標誌的原始檔，檔頭都註明上一段的限制。由這些原始檔產生的檔案，以及網站與 App 畫面的截圖，其中的標誌也受上一段的限制。

`design/fonts/` 裡的字型，以及 `worker/src/pages/card-glyphs.ts` 裡從字型取出的字的外框，不適用這個授權，而是適用它們各自的授權（見下面的致謝）。

[`design/store-badges/`](../design/store-badges/README.md) 裡的 App Store 和 Google Play 下載徽章，以及 `worker/src/store-badges.ts` 裡相同的圖檔內容，也不適用 Apache License 2.0。徽章的圖和商標分別屬於 Apple Inc. 和 Google LLC。

**程式庫內的卡面圖檔。** [`design/faces/`](../design/faces/README.md) 內的台灣百合例圖和六張 360 × 227 像素的海報縮圖均適用 Apache License 2.0。這六張縮圖的授權不包括網站提供的同款卡面原圖和其他尺寸的圖檔。

**網站提供的卡面原圖。** 每張原圖的授權以[公開卡面清單](api/card-proof/public-files.md#reading-the-face-list)中的 `licence` 欄位為準。只有標示為 `repository` 的原圖適用 Apache License 2.0。其他官方卡面和設計師投稿的作品，請見[卡面投稿及授權條款](../design/face-terms.md)。

**README 的示意圖。** 三張圖適用 Apache License 2.0，圖中的自然人憑證樣卡除外，請見 [`design/readme/`](../design/readme/README.md)。

## 致謝

- 特別感謝以太坊基金會（Ethereum Foundation）的 [zkID 專案](https://github.com/ethereum/zkID)和所有貢獻者。島民證明採用了 zkID 的部分電路元件，用來驗證 RSA 簽章、檢查憑證效期和金鑰用途。採用的版本和我們做的修改，詳見[電路說明](../circuits/README.md#circom-過卡電路)。
- 標題用的字型是[源流明體 TW](https://github.com/ButTaiwan/genryu-font)（GenRyuMin2 TW），柯志杰（ButTaiwan）製作，以 SIL Open Font License 1.1 授權。這裡用的是粗（B）一個字重的子集，授權和來源寫在 `design/fonts/`。
- 每一張島民證明的連結預覽圖由伺服器繪製，圖上的黑體字使用 [Noto Sans TC](https://github.com/google/fonts/tree/main/ofl/notosanstc)，由 Google Fonts 發布，著作權屬於 Adobe，以 SIL Open Font License 1.1 授權。用到的字的外框在 `worker/src/pages/card-glyphs.ts`，授權和來源寫在 `worker/README.md`「每一張島民證明的預覽圖」。
- 畫預覽圖時計算每個像素被蓋住多少的方法，改寫自 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0），見 `worker/src/raster.ts`。
