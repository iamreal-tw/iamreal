# iOS 實機證明量測

這是維護者用的離線量測 App，使用內建假憑證、假清冊和簽章。獨立的 bundle ID 是 `tw.iamreal.proofmeasure.cx1326`，與 2026-12-10 的 iPhone 14 Pro 量測相同。畫面文字在量測程式內。建置只連結裝置核心、測試發證金鑰入口和原本的金鑰載入程式。支援 iOS 15 以上的 arm64 iPhone。

## 建置與操作

照[重建電路與金鑰](../../circuits/card-proof/README.md)準備產物，在程式庫根目錄執行：

```sh
IAMREAL_CARD_PROOF_BUILD=/absolute/path/to/artifacts ios/build-core.sh device
ios/measure/build.sh device
```

`ios/measure/build/iphoneos/ProofMeasurement.ipa` 只包含 `Payload/ProofMeasurement.app`，供遠端服務重簽。上傳候選省去原始程式簽章和開發描述檔。在本機手機試跑時，另複製輸出的 `.app`，用這台 Mac 已有的開發憑證和已涵蓋該手機的描述檔簽署副本。用模擬器時，兩個指令都改傳 `simulator`，輸出在 `ios/measure/build/iphonesimulator/`。

1. 在 App Live 上傳 IPA，選擇 iPhone，開啟「證明量測」。
2. 選 G2 或 G3，關閉「強制單執行緒」，按「開始量測」。每代各量三次。開啟開關後可各量一次單執行緒。
3. 最新一筆在最上方，先前結果可往下捲動。每次進入階段前保存紀錄。若行程終止，重新開啟可看到「上次未完成」、最後記下的階段和已完成的計時。

## 量法

各階段以 `DispatchTime.uptimeNanoseconds` 計。金鑰準備包含解壓、唯讀對映及核對檔案雜湊。出證包含見證生成、算證明和組出請求。合計包含寫入階段紀錄的時間。

每筆量測約每 10 毫秒讀一次本行程的 `task_info(TASK_VM_INFO).phys_footprint`，階段起訖也讀取並保留最高取樣值。重開後的未完成紀錄顯示最後存下的峰值。出證前以 `os_proc_available_memory()` 取得可用記憶體估計，使用相同的資源參數查出執行緒數並交給核心出證。強制單執行緒時把傳入核心的可用記憶體設成 0。[Apple 的記憶體 API](https://developer.apple.com/documentation/os/os_proc_available_memory)

完成前核對發證者、清冊樹根、電路識別碼、證明長度及 Hyrax 列承諾序列的格式。遮罩摘要為這 2,048 個承諾值的 SHA-256 前 8 個位元組。畫面上的完成狀態來自上述核對，量測 App 沒有呼叫驗證器。

## App Live 重簽

App Live 支援 Development、Ad Hoc 和 Enterprise 匯出。開啟預設重簽時，服務用自己的簽章和描述檔安裝，無須加入遠端裝置 UDID。上方的無原始簽章版本是重簽候選，App Live 文件沒有保證接受這種封裝。[支援的匯出方式](https://www.browserstack.com/support/faq/app-live/app-app-live/for-ios-what-export-method-should-i-choose-to-build-the-app-for-testing-on-browserstack-app-live) · [App Live 重簽](https://www.browserstack.com/app-live/rest-api) · [裝置 UDID](https://www.browserstack.com/support/faq/mobile/features-mobile/before-signing-my-ios-app-do-i-need-to-add-browserstack-device-udids-to-my-provisioning-profile)

重簽可能移除 App Groups、Associated Domains、推播、Keychain Sharing 和 Apple Pay 等權限。量測 App 不宣告 NFC 或其他額外能力。兩個記憶體 API 都查詢自己的行程，無須 `get-task-allow` 或跨行程權限。取樣值反映重簽後該行程當時的記憶體限額和裝置狀態。[BrowserStack 的重簽限制](https://www.browserstack.com/support/faq/app-automate/app/to-run-ios-apps-do-i-need-to-add-browserstack-ios-devices-udid-to-my-provisioning-profile) · [Apple 的記憶體 API](https://developer.apple.com/documentation/os/os_proc_available_memory)
