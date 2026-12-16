# iamreal

讓持卡人用一張有效的台灣自然人憑證換一張島民證明：把這張卡片在 Threads 的名額公開宣告給一個 Threads 帳號，用零知識證明保護持卡人的身分。

## 現在的狀態

**還沒上線。** 這個程式庫在上線前就公開，方便檢查和討論；程式還在開發中：

- 協定規格（`spec/`）、紀錄的格式、API 都還會改，改的時候不保證和舊版相容
- 測試網站 `test.iamreal.tw` 是上線前的封閉試用，不宣傳。它只收真的自然人憑證，證明紀錄不定期清空（ADR-0028）
- 正式的網站還沒開放

## 從哪裡開始讀

- `CLAUDE.md`：硬限制、目錄的分工（每個目錄讓人檢查哪一件事）
- `GLOSSARY.md`：用詞
- `docs/adr/README.md`：設計決策的索引
- `CONTRIBUTING.md`：每個變更要符合的規範

每個目錄的 `README.md` 寫了它讓人檢查什麼、怎麼單獨執行。

## 授權

Apache License 2.0，見 `LICENSE`。

依 Apache-2.0 的條款，你可以自由使用、修改和散布程式碼。依第 6 條，這項授權原則上不包含「島民證明」、「iamreal」等名稱及本專案標誌（台灣島和紅色卡片組成的圖形）的使用權。若要用這些名稱或標誌為修改後的版本命名，或以可能讓人誤以為是同一服務的方式使用，請先取得維護者同意。照實說明來源或相容性，例如「改自 iamreal」或「可搭配島民證明使用」，無須另行取得同意。依授權條款重製 `NOTICE` 也無須另行取得同意。

畫出標誌的原始檔，檔頭都註明標誌不適用這個授權。由這些原始檔產生的檔案，以及網站與 App 畫面的截圖，其中的標誌也不適用這個授權。

`design/fonts/` 裡的字型，以及 `worker/src/pages/card-glyphs.ts` 裡從字型取出的字的外框，不適用這個授權，而是適用它們各自的授權（見下面的致謝）。

`design/faces/` 裡海報系列的縮圖（`p-turtle-2.png`、`p-temple.png`、`p-hsr.png`、`p-magpie.png`、`p-bear-face.png`）只供島民證明使用，不適用這個授權。詳見[卡面投稿及授權條款的「官方卡面」](design/face-terms.md#官方卡面)。

這個程式庫收錄供預覽使用的五張海報縮圖，以及適用 Apache-2.0 的台灣百合例圖（`design/faces/lily.png`）。由設計師投稿的卡面適用[卡面投稿及授權條款](design/face-terms.md)，不適用這個授權；公開的卡面清單檔會標明每一張卡面適用哪一種授權。署名「島民證明」的官方卡面由我們提供，以 AI 繪製；清單檔標 `iamreal-only` 的卡面只供島民證明使用，不適用這個授權；標 `repository` 的卡面適用這個授權，詳見[卡面投稿及授權條款的「官方卡面」](design/face-terms.md#官方卡面)。

## 致謝

- 標題用的字型是[源流明體 TW](https://github.com/ButTaiwan/genryu-font)（GenRyuMin2 TW），柯志杰（ButTaiwan）製作，以 SIL Open Font License 1.1 授權。這裡用的是粗（B）一個字重的子集，授權和來源寫在 `design/fonts/`。
- 每一張島民證明的連結預覽圖由伺服器繪製，圖上的黑體字使用 [Noto Sans TC](https://github.com/google/fonts/tree/main/ofl/notosanstc)，由 Google Fonts 發布，著作權屬於 Adobe，以 SIL Open Font License 1.1 授權。用到的字的外框在 `worker/src/pages/card-glyphs.ts`，授權和來源寫在 `worker/README.md`「每一張島民證明的預覽圖」。
- 畫預覽圖時計算每個像素被蓋住多少的方法，改寫自 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0），見 `worker/src/raster.ts`。
