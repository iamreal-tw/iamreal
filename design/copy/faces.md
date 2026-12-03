# 卡面的清單

取卡面清單的介面（`GET /api/v1/faces`，`docs/api/card-proof.md`）回給兩個 app 的字裡，由伺服器決定的那一句。其他分類的名稱是維護者在管理後台填的資料，不寫在這裡。原則在 `docs/design/principles.md`。

## 分類「熱門」

照現在有幾張島民證明用這張卡面，由多到少排的分類，排在全部分類的最前面（#899）。只算持卡人自己選了這一張、現在還是這一張的；沒選過、顯示預設卡面的不算，沒有任何帳號的卡片也不算。張數只用來排順序，畫面上不顯示。後端 `worker/src/face-list.ts` 的 `POPULAR` 逐字照這裡，`worker/test/face-uses.test.ts` 比對。

```
熱門
```
