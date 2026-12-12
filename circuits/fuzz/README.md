# 隨機案例的標準答案

`main1.jsonl.gz` 保存從 `main1` 種子產生的電路輸入和預期判斷。每個 `id` 含原本的案號、變造的類別和名稱。另給一個匿名編號的控制案也有自己的 `id`。案號是產生案例時的順序，略過的案號及原因記在[轉換紀錄](../results/circom-regression-migration.md)。

在 `circuits/` 內重播，需要兩代的見證產生器：

```sh
CARD_PROOF_BUILD="$HOME/card-proof-build" node fuzz/replay.mjs
```

可用 `gzip -dc fuzz/main1.jsonl.gz` 讀原本的 JSONL。每個欄位的定義見 [circuits/README.md](../README.md)。修改預期結果時，用 `gzip -n -9` 壓回檔案，並在對應的 ADR 記錄接受範圍的變更。

[轉換前的隨機差異測試](https://github.com/iamreal-tw/iamreal/tree/a6fc7414d1e010fd2c87c3a92d66f1bfd441a42c/circuits/fuzz) 以參考判斷比對 circom 和凍結的 Noir 電路。標準答案包含自製憑證和簽章。
