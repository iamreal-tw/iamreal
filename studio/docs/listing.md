# 卡面上架

[`test/listing.test.ts`](../test/listing.test.ts) 在同一個 workerd 裡接起兩個 Worker，檢查通過審核和重試上架的結果。

上架請求的欄位定義在 [`StudioWork`](../../worker/src/studio-listing.ts)。舊資料庫裡的 `works.political` 欄位可以保留。讀取已通過的作品來重試上架時，請求只帶目前的欄位。
