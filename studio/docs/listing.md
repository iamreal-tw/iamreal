# 卡面上架

[`test/listing.test.ts`](../test/listing.test.ts) 在同一個 workerd 裡接起兩個 Worker，檢查通過審核和重試上架的結果。

上架請求的欄位定義在 [`StudioWork`](../../worker/src/studio-listing.ts)。舊資料庫裡的 `works.political` 欄位可以保留。讀取已通過的作品來重試上架時，請求只帶目前的欄位。

## 誰在使用卡面

用 `cd studio && node --experimental-strip-types --test --test-concurrency=1 test/listing.test.ts` 檢查兩個 Worker 從假卡片送證明、選卡面，到作品頁列出公開的島民證明。測試也檢查換卡面、下架、收回帳號，以及非作品擁有者讀不到名單。

作品頁每次開啟時重讀名單，後台的儲存沒有這份名單。標記為 `official` 或缺少設計師編號的舊卡面都屬於專案提供，後端對這些卡面回空名單。證明紀錄的現況暫時跟不上時，作品頁會顯示暫時無法讀取。上線時須和三個客戶端的選卡面告知一起發布（[#773](https://github.com/iamreal-tw/iamreal/issues/773)）。
