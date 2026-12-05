## 商店頁的圖片

Google Play 商店頁的圖片（截圖是 [#489](https://github.com/iamreal-tw/iamreal/issues/489) 的第一版，圖示和主題圖片是 [#490](https://github.com/iamreal-tw/iamreal/issues/490) 的）。都由程式產生，在這台電腦上跑，產生的圖不進程式庫：維護者在 Play Console 的商店資訊上傳。改了 app 的排版、字、顏色之後重跑，換掉商店頁上的。

**手機截圖 4 張**：[模擬器上過一次卡](build.md#模擬器上過一次卡)的測試加上 `IAMREAL_STORE_SCREENS=<目錄>`，在新宣告的那一次拍：

| 檔名 | 畫面 |
|---|---|
| `phone-1-read.png` | 「感應卡片」，感應的面板等著卡片 |
| `phone-2-pin.png` | 輸入 PIN 碼，打好了（畫面上是圓點） |
| `phone-3-accounts.png` | 「你的 Threads 帳號」，填了 `@alice` |
| `phone-4-home.png` | 第一次過卡完成之後的主畫面：卡和「分享到 Threads」 |

```
cd ../web
IAMREAL_STORE_SCREENS=$PWD/../android/test-output/store IAMREAL_BB=<bb 6.0.0 的路徑> node --experimental-strip-types ../android/test/flow.ts 4
```

- 準備和[模擬器上過一次卡](build.md#模擬器上過一次卡)相同（模擬器、`-skin 1080x2280`）；第一次取得在第 4 份，所以只跑那一份，截圖在途中拍。測試沒有全過時，圖照樣留著，但先看哪裡沒過再用
- 每一張是模擬器整個螢幕，和測試相同的大小：1080×2280、密度 420。Google Play 收的手機截圖是 JPEG 或 24 位元、沒有透明度的 PNG，每邊 320 到 3,840 像素、長邊不超過短邊 2.3 倍（[Add preview assets](https://support.google.com/googleplay/android-developer/answer/9866151)）。`screencap -p` 給的 PNG 有透明度，所以測試讀 `screencap` 的原始像素，自己寫成 RGB 的 PNG（`test/emulator.ts` 的 `screenshotRgb`），拍完逐張核對，不合就算沒過
- 拍的那一刻，系統的狀態列換成示範模式（Android 的 SystemUI demo mode）：時間固定 09:00、電池和訊號滿格、網路連上（測試關掉了模擬器的網路）、沒有通知的圖示。拍完換回來
- 畫面上的都是假資料：假卡片（姓名「測試用戶」）、帳號 `@alice`、本機後端給的島民編號。沒有真的姓名
- 測試的 build（`fake`）和發出去的 app 畫面是同一份程式；它連的是本機的後端，畫面上不出現網址

**圖示和主題圖片**（512×512、1024×500）：`test/AppIcon.java` 照 app 的圖示畫（[圖示](icon.md)）。
