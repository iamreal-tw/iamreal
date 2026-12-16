## App Store 的 iPhone 截圖

改了 app 的排版、字或顏色之後重拍。先照[建置和測試](build-and-test.md)準備工具、安裝模擬器目標並跑過 `./build-core.sh simulator`。和[設計截圖](../../design/screens/README.md)一樣，需要 ImageMagick 7（`magick`）。Xcode 要有 iOS 27.2 的 iPhone 模擬器執行環境。從程式庫根目錄執行：

```sh
./ios/store-images.py
```

程式另建一台 iPhone 17 Pro Max，用識別碼指定它，拍完就刪掉。狀態列固定在 09:41。圖留在 `ios/build/store/`，也可以用 `IAMREAL_STORE_SCREENS` 指定目錄。測試通過後逐張看過，再照表裡的順序上傳到 App Store Connect。圖片不進程式庫。

| 檔名 | 畫面 |
|---|---|
| `phone-1-read.png` | 感應卡片，示範卡片貼在 iPhone 的哪裡 |
| `phone-2-pin.png` | 用自然人憑證簽署，輸入的 PIN 碼顯示為圓點 |
| `phone-3-accounts.png` | 你的 Threads 帳號，填了 `@alice` |
| `phone-4-home.png` | 第一次取得島民證明後的主畫面，卡和「分享到 Threads」 |

- [Apple 截圖規格](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)把這款 6.9 吋手機列在「iPhone with Dynamic Island (large display)」。每張都是直向全螢幕 RGB PNG，沒有透明度，1320 × 2868 像素。
- [截圖測試](../Tests/CardProof/Sections/CardProofTests+Store.swift)用離線假卡片。第一張停在按「開始感應」之前，假卡片不會叫出系統的 NFC 面板。iPhone 先填帳號才簽署，檔名的順序和 [Android 商店頁](../../android/docs/store-images.md)相同。最後一張沿用 [ScreensTests](../Tests/ScreensTests.swift) 的範例卡，沒有送出宣告。
- 畫面用 app 的 `ScreenView`，頁首照正式版顯示「島民證明」，不畫「測試網站」。只有截圖測試指定這個畫法，開發用 app 的名稱和連線環境照舊。
