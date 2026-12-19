# 卡面設計規範

[原稿](../../design/face-guidelines.md)是規範頁全文。段落和清單項目開頭的 `{#英文代號}` 會成為連結的錨點，一段可以有兩個。退回理由會引用這個代號。換順序時請保留代號。卡面的數值，和每個代號屬於哪一類（人工審查、還沒開放、自動檢查、建議），以[共同定義](../../design/face-contract.json)為準，代號的順序和原稿相同。只有「內容規範」的六點有條號，其他代號引用時用的名稱在 `src/guidelines.ts`。原稿裡的 `{{名稱}}` 由 `scripts/face-contract-copy.ts` 代入。

改原稿後更新最後更新的日期，再在程式庫根目錄產生 Worker 使用的資料。共同定義、台灣百合圖檔或海報縮圖換了也用同一個指令。

```sh
node --experimental-strip-types studio/scripts/guidelines-assets.ts
cd studio
node --experimental-strip-types --test --test-concurrency=1 test/studio.test.ts
```

測試拿 HTTP 回來的文字和代入後的原稿逐字比對，也拿原圖交給後端的卡片繪圖程式，比對四檔預覽圖和墨色字的範例。兩張示意圖由 `src/guidelines-figures.ts` 畫。樣板直接連到 GitHub 上的原始檔，圖片和樣式表由設計師後台供應。

## 搜尋引擎收錄

只有正式網站（`studio.iamreal.tw`）回傳的公開規範省略 `X-Robots-Tag: noindex` 和頁面的 `noindex` meta。設計師登入後的規範頁和測試網站仍送出兩種 `noindex`。

後台用原頁面內的 HTML 範本顯示規範，開啟時只請求同源例圖，作品區的表單可以繼續執行。瀏覽器用分頁的 `sessionStorage` 記住規範的垂直捲動位置。從章節網址直接進入時，以網址的錨點為準。

## 退回理由和代號

退回作品時，後台保存代號和可選的補充說明。條號和名稱從目前的原稿取得，所以調整順序時，舊的退回理由仍然連到同一條。移除代號時，引用過它的作品改顯示一句「引用的條文後來已移除」，補充說明照樣保留。`studio/test/works.test.ts` 從審核表單送出退回，核對設計師作品清單、規範連結和通知信。
