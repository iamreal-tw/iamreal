# 卡面的清單

取卡面清單的介面（`GET /api/v1/faces`，`docs/api/card-proof.md`）回給兩個 app 的字裡，由伺服器決定的分類名稱。維護者在管理後台填的分類名稱不寫在這裡。原則在 `docs/design/principles.md`。

## 分類「熱門」

照現在有幾張島民證明用這張卡面，由多到少排的分類，排在全部分類的最前面（#899）。只算持卡人自己選了這張卡面、現在還是這張卡面的島民證明；持卡人沒選過、顯示預設卡面的島民證明不算，沒有任何帳號的卡片也不算。張數只用來排順序，畫面上不顯示。後端 `worker/src/face-list.ts` 的 `POPULAR` 逐字照這裡，`worker/test/face-uses.test.ts` 比對。

```
熱門
```

## 分類「新上架」

最近 30 天上架的卡面，包含剛好 30 天前上架的卡面和島民證明提供的卡面。最新的在前，最多 30 張，排在「熱門」後面，沒有符合的卡面時省略（#1051）。後端 `worker/src/face-list.ts` 的 `NEW_LISTINGS` 逐字照這裡，`worker/test/face-api.test.ts` 比對。

```
新上架
```
