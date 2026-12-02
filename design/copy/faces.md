# 卡面的清單

取卡面清單的介面（`GET /api/v1/faces`，`docs/api/card-proof.md`）回給兩個 app 的字裡，由伺服器決定的那幾句。其他分類的名稱是維護者在管理後台填的資料，不寫在這裡。原則在 `docs/design/principles.md`。

## 分類「熱門」

照這個月的票數排的分類，排在分類的最前面（#747「定了的」第 9、11 點）。後端 `worker/src/face-list.ts` 的 `POPULAR` 逐字照這裡，`worker/test/ballot-counts.test.ts` 比對。

```
熱門
```
