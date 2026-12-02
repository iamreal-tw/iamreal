# 卡面的清單

取卡面清單的介面（`GET /api/v1/faces`，`docs/api/card-proof.md`）回給兩個 app 的字裡，由伺服器決定的那幾句。其他分類的名稱是維護者在管理後台填的資料，不寫在這裡。原則在 `docs/design/principles.md`。

## 分類「熱門」

照最近 30 天內喊過水啦的卡片數，由多到少排的分類，排在全部分類的最前面（#747「定了的」第 11 點）。後端 `worker/src/face-list.ts` 的 `POPULAR` 逐字照這裡，`worker/test/like-publication.test.ts` 比對。

```
熱門
```

## 分類「最多人喊水」

照喊過水啦的卡片數，由多到少排的分類，排在「熱門」的後面、其他分類的前面（同上）。後端的 `MOST_LIKED` 逐字照這裡，同一個測試比對。

```
最多人喊水
```
