# ios/：iPhone 的 app（Swift）

**這個目錄讓人檢查的事：憑證、公鑰、簽章、PIN 沒有離開手機，而且 app 算的和檢查的就是 `device-core/` 那一份。** 協定的算法、裝置上的檢查、算證明都在 `device-core/`（Rust，ADR-0034），這裡的 Swift 只呼叫它對外的 C 函式（`idc_` 開頭），不自己算。例外是讀卡：對卡片送的指令和卡片要的安全通道（`spec/card-channel.md`）照 ADR-0034 寫在 Swift，`App/CardChannel.swift` 的測試讀 `spec/vectors/card-channel.json`。畫面、讀卡、送出請求都寫在這個目錄；要看 PIN 去了哪裡，看這裡就夠，`device-core/` 沒有任何函式收 PIN。

這個目錄不引用 `protocol/`、`worker/`，沒有第三方的套件。

這份說明保留開頭（索引之前的內容）和索引；原本各個 `## ` 節的內容在 [`docs/`](docs) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`docs/<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

## 現在有什麼

說明 app 現在做到哪裡：過卡的畫面和流程、過卡被打斷時的處理、`ios/` 的檔案、來意和步數、換卡面的許可，PIN、憑證和簽章在哪裡，以及還沒有的部分。見 [`docs/status.md`](docs/status.md)。

## 環境在建置時寫死

說明專案的三個組態各做哪一種 app，以及各自的環境如何在建置時寫死。見 [`docs/build-environments.md`](docs/build-environments.md)。

## 最低的 iOS 版本：15.0；只做 iPhone

說明最低的 iOS 版本如何決定。見 [`docs/minimum-ios.md`](docs/minimum-ios.md)。

## 讀卡的宣告

列出 app 為了用 NFC 讀卡所做的宣告。見 [`docs/nfc-declarations.md`](docs/nfc-declarations.md)。

## app 網域

說明在 iPhone 上打開 app 網域的網址時，app 如何接手。見 [`docs/app-domain.md`](docs/app-domain.md)。

## 包進 app 的檔案

列出包進 app 的檔案。見 [`docs/bundled-files.md`](docs/bundled-files.md)。

## 怎麼單獨建置和測試

說明單獨建置和測試需要什麼、如何用假卡片過卡、測試讀哪些檔案，以及如何截圖。見 [`docs/build-and-test.md`](docs/build-and-test.md)。

## privacy manifest（`App/PrivacyInfo.xcprivacy`）

說明 app 的 privacy manifest 申報了什麼。見 [`docs/privacy-manifest.md`](docs/privacy-manifest.md)。

## 建置時的檢查（`check-app.sh`）

列出 `check-app.sh` 在建置時檢查的項目。見 [`docs/build-checks.md`](docs/build-checks.md)。

## 怎麼用線裝到手機

說明如何用傳輸線把開發用 build 安裝到 iPhone。見 [`docs/install-by-cable.md`](docs/install-by-cable.md)。

## 用真卡片測試

列出我們用自己的卡片和 iPhone 測試的步驟。見 [`docs/real-card-test.md`](docs/real-card-test.md)。

## 上傳到 TestFlight

說明正式 app 和測試 app 如何從 GitHub Actions 上傳到 TestFlight，以及上傳之後我們要做的事。見 [`docs/upload-to-testflight.md`](docs/upload-to-testflight.md)。

## 發正式版

列出每次發正式版的順序。見 [`docs/release.md`](docs/release.md)。

## 工具和版本

列出這個目錄使用的工具和版本。見 [`docs/tools-and-versions.md`](docs/tools-and-versions.md)。

## 一次感應裡做的事

列出每一次感應裡 app 對卡片做的事。見 [`docs/card-reading.md`](docs/card-reading.md)。

## App Store 的 iPhone 截圖

說明如何用假卡片重拍四張商店截圖。見 [`docs/store-images.md`](docs/store-images.md)。
