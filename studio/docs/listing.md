# 卡面上架

[`test/listing.test.ts`](../test/listing.test.ts) 在同一個 workerd 裡接起兩個 Worker，檢查通過審核和重試上架的結果。

上架請求的欄位定義在 [`StudioWork`](../../worker/src/studio-listing.ts)。舊資料庫裡的 `works.political` 欄位可以保留。讀取已通過的作品來重試上架時，請求只帶目前的欄位。

逐張核對後端接受的 PNG 規格（2022 × 1276）、卡上的字的對比與代號是否用過，見[上架](../README.md#上架)。審核頁按通過和管理後台上架走同一個動作。

## 公開署名的寫入次序

照 [ADR-0043](../../docs/adr/0043-designer-studio.md#另一個-worker)核對資料。上架請求帶 Threads 帳號，重試使用同一份資料；後端只在設計師紀錄尚不存在時採用該帳號。公開清單先寫設計師紀錄，再寫第一筆卡面上架。兩次寫入之間失敗時，重試會使用已寫入的設計師紀錄。後端看到既有設計師紀錄時沿用公開署名。公開清單格式見[卡面的清單](../../worker/docs/face-list.md#公開的清單檔)。
