## 發正式版

正式 app 上傳的 build，一定是從上傳過測試 app 的那一個提交建置的（ADR-0036「誰上傳、誰發布」）。每次發正式版照這個順序做；上線前，每次上傳正式 app（現在給測試者的 TestFlight）也一樣，先用同一個提交上傳一次測試 app。

1. 要發的改動合併到 `main`
2. 上傳測試 app（`gh workflow run upload-ios-test.yml --repo iamreal-tw/iamreal --ref main`），從 TestFlight 裝，在測試網站上測
3. 用同一個提交上傳正式 app，到 TestFlight。測試 app 那次上傳的提交，在那次執行的頁面上看得到，也可以這樣列出來：

   ```
   gh run list --repo iamreal-tw/iamreal --workflow upload-ios-test.yml --branch main --status success --limit 5 --json headSha,createdAt,url
   gh workflow run upload-ios.yml --repo iamreal-tw/iamreal --ref main -f commit=<提交>
   ```

   給的提交不在 `main` 的歷史裡，或 `upload-ios-test.yml` 沒有在它上面成功跑過，第一個工作 `tested` 就停下來，訊息寫出停下的原因
4. 從 TestFlight 裝那一個 build，在正式網站上照下面的清單試
5. 在 App Store Connect 用那一個 build 送 App Store 審查
6. 在那個提交推標籤 `ios/v…`（ADR-0036「版本號和標籤」）

清單（從商店裝的那一個 build，維護者用自己的手機和卡片）：

1. 打開 app，看版本：「設定」的「版本」是「日期（build 號碼）」（`design/copy/app.md`「設定」）。日期是正式 app 上傳那天的台灣日期，build 號碼是 `upload-ios.yml` 那次執行的編號；再到 TestFlight 裡核對同一個 build 號碼
2. 在主畫面按「更新島民證明」，輸入 PIN 碼，感應維護者自己的卡片：卡片感應一次就簽好。這支手機沒有記著島民證明時，主畫面沒有這個按鈕，改成按「取得我的島民證明」：感應卡片，填卡片現在的帳號，輸入 PIN 碼，再感應一次，到「確認公開」（第 4 步，共 4 步）按下按鈕
3. 拿開卡片之後不用再按：app 查到卡片的現況，算好證明送出，回到主畫面
4. 主畫面寫「島民證明更新好了」。這會寫進一筆真的紀錄，只更新上次過卡日，不用掉更換的次數。卡片在那一份證明紀錄上還沒有宣告時（例如正式網站第一次發版），改成按「取得我的島民證明」，走完六個畫面，這一次是新宣告

上線前正式 app 還連測試網站，清單第 4 項寫進的是測試的證明紀錄；清單照樣走一次。

測試 app 要開 TestFlight 對外測試時，另外填它自己的商店資料和 App 隱私標示。隱私標示的填法見 [商店的隱私標示](../../docs/store-privacy-labels.md)。
