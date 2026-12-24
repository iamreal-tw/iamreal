# 沒裝 app 時的那一頁

app 網域（`GLOSSARY.md`「app 網域」，ADR-0036）上給人看的那一頁。在手機上打開 app 網域的網址，沒裝 app 或系統沒有把網址交給 app 時會看到這一頁。原則在 `docs/design/principles.md`。

- app 網域上除了兩個給系統讀的檔（`/.well-known/assetlinks.json`、`/.well-known/apple-app-site-association`），和兩個商店徽章的圖檔（`/store-badges/`），每一個網址都是這一頁，狀態碼 `200`。上架中的單張卡面連結會顯示找卡面的提示。帶查詢字串的網址照一般版顯示。`/.well-known/` 底下的其他網址是 `404`
- 不看是哪一種手機、不自動轉址：兩個商店的連結都列出來，看的人自己選
- 沒有導覽列和頁尾。連到網站的連結放在頁面底部
- 不送使用統計，不放連結預覽
- 正式網站和測試網站各有一頁：app 網域跟著 app 連的網站（ADR-0036），正式 app 認 `app.iamreal.tw`，測試 app 認 `test-app.iamreal.tw`

## 正式網站（`app.iamreal.tw`）

```
「島民證明」app

用手機感應自然人憑證，取得一張島民證明。不需要讀卡機。

[ 在 App Store 下載 ](https://apps.apple.com/app/id6837606453)
[ 在 Google Play 下載 ](https://play.google.com/store/apps/details?id=tw.iamreal.app)

已經裝了 app？
直接從手機的主畫面打開島民證明的 app。

需要有 NFC 的手機：iPhone（iOS 15 以上）或 Android（10 以上）。

[ 回到 iamreal.tw ](https://iamreal.tw/)

Apple 和 Apple 標誌是 Apple Inc. 在美國及其他國家註冊的商標，App Store 是 Apple Inc. 的服務標誌。Google Play 和 Google Play 標誌是 Google LLC 的商標。
```

- 第一版，標題照 [#135](https://github.com/iamreal-tw/iamreal/issues/135) 的結論；除了最後的商標標示，其餘的句子和測試網站的那一頁相同
- 第一行是標題，也是分頁的標題（`「島民證明」app｜島民證明`）
- 兩個商店的連結用 Apple、Google 官方的正體中文下載徽章（[`design/store-badges/`](../store-badges/README.md)），App Store 在前。上面兩行方括號裡的字是徽章的替代文字。連到正式 app（`tw.iamreal.app`）的商店頁，和單張卡面頁的兩個商店連結相同
- 沒有測試的證明紀錄的標示
- 「回到 iamreal.tw」連到正式網站的首頁
- 最後一行是商標標示，兩家的徽章出現在這一頁才放，所以測試網站沒有

## 測試網站（`test-app.iamreal.tw`）

最上面有測試的證明紀錄的標示（`test-site.md`）。

```
「島民證明」測試 app

用手機感應自然人憑證，取得一張島民證明。不需要讀卡機。

[ Android：加入 Google Play 測試 ](https://play.google.com/apps/testing/tw.iamreal.app.test)
Android 要先列入測試名單。

已經裝了 app？
直接從手機的主畫面打開島民證明的 app。

需要有 NFC 的手機：iPhone（iOS 15 以上）或 Android（10 以上）。

[ 回到 test.iamreal.tw ](https://test.iamreal.tw/)
```

- 第一行是標題，也是分頁的標題（`「島民證明」測試 app｜島民證明`）
- 商店的連結畫成按鈕
- 連結是測試 app（`tw.iamreal.app.test`）的測試：連測試網站的是它（ADR-0036）
- 沒有 iPhone 的那一顆：測試 app 的 TestFlight 沒有公開連結
- 系統版本的下限是兩個 app 建置的下限：iOS 15（`ios/Config/Shared.xcconfig`）、Android 10（API 29，`android/app/build.gradle.kts`）
- 「回到 test.iamreal.tw」連到測試網站的首頁

## 單張卡面連結

上架中的卡面網址 `/faces/<代號>` 落到這一頁時，商店連結和從手機主畫面打開 app 的說明照舊。在手動開啟的說明下方加上[單張卡面頁的找卡面提示](face-page.md#使用卡面)，帶入這張卡面的名稱。「查看卡面」連到網站上這張卡面的頁面。

```
查看卡面
```
