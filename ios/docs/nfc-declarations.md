## 讀卡的宣告

- `Config/IamrealAppProduction.entitlements`（正式 app）、`Config/IamrealApp.entitlements`（測試 app）和 `Config/IamrealAppDev.entitlements`（開發用 build）：`com.apple.developer.nfc.readersession.formats` 只有 `TAG`（[#85](https://github.com/iamreal-tw/iamreal/issues/85)）。app 的識別碼要在開發者帳號裡開了 NFC Tag Reading，簽出來的 app 才有這一項。三個檔只差在 [app 網域](app-domain.md)
- `Config/Info.plist`：
  - `NFCReaderUsageDescription`：`design/copy/app.md`「讀卡的用途說明（iOS）」那一句
  - `com.apple.developer.nfc.readersession.iso7816.select-identifiers`：`spec/card-channel.md` 的三個應用程式，簽章的那一個排第一。系統照這個順序 SELECT，選到一個就把卡片交給 app；app 之後用名稱 SELECT 的只能是這三個（#85）。卡片管理員的兩個在 iPhone 上選得到（[#89](https://github.com/iamreal-tw/iamreal/issues/89)）
  - `UIRequiredDeviceCapabilities`：`nfc`
- `Tests/BuildTests.swift` 對 app 的 `Info.plist` 檢查這三項。entitlement 由 `check-app.sh` 檢查：組態用的那個檔，和模擬器的 build 放在執行檔裡的那一份（`__TEXT,__entitlements`）。用線裝到手機的 build 由 Xcode 簽章時放進去；上傳的 build 見[合併後才驗得到的](upload-to-testflight.md#合併後才驗得到的)
