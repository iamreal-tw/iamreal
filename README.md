# iamreal

持卡人可以用[內政部簽發給本國國民的有效自然人憑證](docs/adr/0011-accept-only-citizen-primary-card-certificates.md)，為一個 Threads 帳號簽署一張島民證明。透過零知識證明，任何人都能驗證這次簽署的紀錄，卻無法從紀錄查出持卡人是誰。

持卡人也可以填別人的帳號。單憑這筆紀錄，[無法判斷誰控制這個帳號](docs/developers.md#限制)。

## 現在的狀態

**正式網站還沒上線。** 我們先公開程式碼，方便大家檢查和討論。協定規格、紀錄格式和 API 仍可能變動，不保證與舊版相容。

測試網站 `test.iamreal.tw` 主要供上線前的封閉試用，不對外宣傳。持卡人須使用真實的自然人憑證簽署島民證明。測試的證明紀錄會不定期清空（[ADR-0028](docs/adr/0028-test-site-is-a-second-environment.md)）。

## 獨立驗證證明紀錄

即使沒有自然人憑證，你也可以在自己的電腦上[逐筆驗證測試網站公布的證明紀錄](cmd/iamreal-verify/README.md#安裝)。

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

依 Apache-2.0 的條款，你可以自由使用、修改和散布程式碼。依第 6 條，這項授權原則上不包含「島民證明」、「iamreal」等名稱及本專案標誌（台灣島和紅色卡片組成的圖形）的使用權。若要用這些名稱或標誌為修改後的版本命名，或以可能讓人誤以為是同一服務的方式使用，請先取得維護者同意。照實說明來源或相容性，例如「改自 iamreal」或「可搭配島民證明使用」，無須另行取得同意。依授權條款重製 `NOTICE` 也無須另行取得同意。

畫出標誌的原始檔，檔頭都註明上一段的限制。由這些原始檔產生的檔案，以及網站與 App 畫面的截圖，其中的標誌也受上一段的限制。

`design/fonts/` 裡的字型，以及 `worker/src/pages/card-glyphs.ts` 裡從字型取出的字的外框，不適用這個授權，而是適用它們各自的授權（見下面的致謝）。

`design/faces/` 裡海報卡面的縮圖（`p-turtle-2.png`、`p-temple.png`、`p-hsr.png`、`p-magpie.png`、`p-bear-face.png`）只供島民證明使用，不適用這個授權。詳見[卡面投稿及授權條款的「官方卡面」](design/face-terms.md#官方卡面)。

這個程式庫收錄供預覽使用的五張海報縮圖，以及適用 Apache-2.0 的台灣百合例圖（`design/faces/lily.png`）。由設計師投稿的卡面適用[卡面投稿及授權條款](design/face-terms.md)，不適用這個授權；公開的卡面清單檔會標明每一張卡面適用哪一種授權。署名「島民證明」的官方卡面由我們提供，以 AI 繪製；清單檔標 `iamreal-only` 的卡面只供島民證明使用，不適用這個授權；標 `repository` 的卡面適用這個授權，詳見[卡面投稿及授權條款的「官方卡面」](design/face-terms.md#官方卡面)。

## 致謝

- 標題用的字型是[源流明體 TW](https://github.com/ButTaiwan/genryu-font)（GenRyuMin2 TW），柯志杰（ButTaiwan）製作，以 SIL Open Font License 1.1 授權。這裡用的是粗（B）一個字重的子集，授權和來源寫在 `design/fonts/`。
- 每一張島民證明的連結預覽圖由伺服器繪製，圖上的黑體字使用 [Noto Sans TC](https://github.com/google/fonts/tree/main/ofl/notosanstc)，由 Google Fonts 發布，著作權屬於 Adobe，以 SIL Open Font License 1.1 授權。用到的字的外框在 `worker/src/pages/card-glyphs.ts`，授權和來源寫在 `worker/README.md`「每一張島民證明的預覽圖」。
- 畫預覽圖時計算每個像素被蓋住多少的方法，改寫自 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0），見 `worker/src/raster.ts`。
