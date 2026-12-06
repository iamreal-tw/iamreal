# 卡面上架

[`test/listing.test.ts`](../test/listing.test.ts) 在同一個 workerd 裡接起兩個 Worker，檢查通過審核和重試上架的結果。

上架請求的欄位定義在 [`StudioWork`](../../worker/src/studio-listing.ts)。舊資料庫裡的 `works.political` 欄位可以保留。讀取已通過的作品來重試上架時，請求只帶目前的欄位。

逐張核對後端接受的 PNG 規格（2022 × 1276）、卡上的字的對比與代號是否用過，見[上架](../README.md#上架)。審核頁按通過和管理後台上架走同一個動作。

## #1055、#1056 施工後

照 [ADR-0043「另一個 Worker」](../../docs/adr/0043-designer-studio.md#另一個-worker)核對兩邊交換的資料。上架用圖檔、名稱、設計師編號、系列（現有代號或新系列的名稱）和分類；第一次上架還要帶 Threads 帳號，以便後端在沒有設計師紀錄時先寫一筆。更換 Threads 帳號時，用同一個設計師編號新增一筆設計師紀錄。公開清單怎麼檢查見[卡面的清單](../../worker/docs/face-list.md#公開的清單檔)。
