# web/：網頁版的過卡

**這個目錄讓人檢查的事：憑證、公鑰、簽章、PIN 沒有離開持卡人的裝置。** 這裡是從「讀到卡片上的憑證」到「送出證明」之間，在持卡人的瀏覽器裡做的每一件事：過卡的引擎（`src/`，不含畫面）、內政部元件的橋接（`src/card/hipki.ts`）、過卡的畫面（`src/ui/`）。

測試站的 `/proof?certificate-format` 在瀏覽器裡逐張印出憑證檢查結果、簽章驗證結果、延伸欄位的 OID 和遮蔽過的 DER，供持卡人自行決定是否提供。

程式照 `spec/` 和 `docs/api/card-proof.md` 實作，規格裡的算法引用 `protocol/`，不引用 `worker/`。裝置上的保護照 ADR-0015、ADR-0016：保護持卡人、對抗伺服器的限制寫死在這裡，伺服器只能讓它更嚴。

這份說明保留開頭（索引之前的內容）和索引；原本各個 `## ` 節的內容在 [`docs/`](docs) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`docs/<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

## 在本機用真卡片過卡

說明如何在本機用讀卡機和真的卡片過卡。見 [`docs/local-real-card.md`](docs/local-real-card.md)。

## 三種用真元件的建置

說明使用內政部的發證金鑰和真元件的三種建置有什麼差別。見 [`docs/real-component-builds.md`](docs/real-component-builds.md)。

## 畫面和引擎怎麼分層

列出畫面和引擎的每一層各做什麼、不做什麼。見 [`docs/layers.md`](docs/layers.md)。

## 網址

說明過卡的頁面和它的檔案在哪些網址，以及資料網域是哪一個。見 [`docs/urls.md`](docs/urls.md)。

## 每個平台不同的東西

說明程式裡哪些東西隨平台不同，以及只有一個平台時的做法。見 [`docs/per-platform.md`](docs/per-platform.md)。

## 兩張清單和引擎的對應

說明「讀取卡片」和「進行中」兩張清單的項目如何對應到引擎回報的事件。見 [`docs/progress-lists.md`](docs/progress-lists.md)。

## 預覽個人檔案

說明第 4 步的「預覽個人檔案」如何打開平台上的帳號頁面。見 [`docs/profile-preview.md`](docs/profile-preview.md)。

## 流程

說明一次過卡的每一步。見 [`docs/flow.md`](docs/flow.md)。

## PIN 經過哪些程式

列出 PIN 從輸入到傳送給卡片所經過的程式。見 [`docs/pin-path.md`](docs/pin-path.md)。

## 元件的橋接信任什麼

說明頁面如何呼叫內政部的元件，以及橋接信任什麼。見 [`docs/component-bridge.md`](docs/component-bridge.md)。

## 每個值從哪裡來、送到哪裡去

列出過卡用到的每個值的來源和去處。見 [`docs/values.md`](docs/values.md)。

## 從伺服器拿到的值，裝置怎麼檢查（ADR-0016 落到程式上）

列出從伺服器取得的每個值，以及裝置如何檢查這些值。見 [`docs/server-values.md`](docs/server-values.md)。

## 停止的原因

列出流程停下來的每一種原因，以及各自顯示 `design/copy/card-proof.md` 的哪一列。見 [`docs/stops.md`](docs/stops.md)。

## 使用統計

說明過卡的頁面向後端回報哪些使用統計。見 [`docs/counts.md`](docs/counts.md)。

## 存進瀏覽器的東西

列出頁面存進瀏覽器的東西。見 [`docs/browser-storage.md`](docs/browser-storage.md)。

## 頁面需要的標頭

列出伺服器要對過卡頁面的檔案送出的標頭。見 [`docs/page-headers.md`](docs/page-headers.md)。

## 怎麼單獨執行和測試

說明如何單獨執行每一套測試，以及測試用的假卡片。見 [`docs/run-and-test.md`](docs/run-and-test.md)。

## 時間

記錄在瀏覽器裡過一次卡量到的時間。見 [`docs/timings.md`](docs/timings.md)。

## 檔案

列出這個目錄的檔案和各自的內容。見 [`docs/files.md`](docs/files.md)。

## 讀清冊的記憶體

說明讀清冊時，用到的記憶體如何只隨檔案的大小增加。見 [`docs/crl-memory.md`](docs/crl-memory.md)。

## 已知的限制

列出已知的限制。見 [`docs/known-limits.md`](docs/known-limits.md)。
