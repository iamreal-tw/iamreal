# circom 標準答案轉換紀錄（#1393）

2026-12-12 以[轉換前的測試程式](https://github.com/iamreal-tw/iamreal/tree/a6fc7414d1e010fd2c87c3a92d66f1bfd441a42c/circuits)在同一台機器最後比對一次。Noir 使用已編譯的 G2、G3 電路，SHA-256 與 [frozen.sha256](../noir/frozen.sha256) 相同。circom 使用 G2、G3 見證產生器，兩份 WASM 的 SHA-256 與 [artifacts.sha256](../card-proof/artifacts.sha256) 相同。雙跑使用鎖定的 `noir_js` 1.0.0 執行 Noir，並用 `bb.js` 6.0.0 算 Poseidon2。所有憑證、金鑰和簽章都是測試用假資料。

## 逐案比對

重跑寫出的表和提交的 [equivalence.md](equivalence.md) 逐位元組相同。115 案都有 circom 的判斷，其中 113 案也可用 Noir 執行。原測試的 120 項檢查全過。

115 筆逐案輸入和 3 筆額外的拒絕輸入轉成 [card-proof.jsonl](../tests/vectors/card-proof.jsonl)。3 筆是漏掉匿名編號的 ABI 案例，以及 G2、G3 各一筆改用另一個匿名編號的案例。兩筆匿名編號控制案的正例已在原表中。原來另有對照兩種清冊樹及匿名編號算法的檢查，circom 的算法由 `circom-vectors.test.mjs` 繼續與協定標準答案核對。

## 隨機差異測試

切換時的逐案資料和測試金鑰池未保留。這次用原測試文件中的固定種子 `main1`，以新產生的一份假金鑰池跑案號 0 到 1023。一次執行包含先跑 32 案、再用三個行程完成其餘案例。各案仍用原本的獨立參考判斷。

- 992 案能餵給兩個電路，兩邊結果都符合原參考判斷。
- 另有 36 筆 circom 控制輸入，在正例中換掉匿名編號後都遭拒絕。共 1,028 筆輸入轉成 [main1.jsonl.gz](../fuzz/main1.jsonl.gz)。
- 32 案沒有 circom 輸入。11 案的訊息長度或金鑰大小無法放入，12 案的憑證超過緩衝區，7 案改的是只有 Noir 讀取的 `tbs_len`，其餘 2 案由原程式記為 `not expressible`。
- 只有 Noir 讀取的 `redc` 變造仍在雙跑紀錄裡。對這類案例，兩邊用同一份過卡資料比較的結果才進入 circom 標準答案。

## 一次性逐案核對

[轉換核對明細](circom-regression-migration.jsonl.gz) 保存轉換前記錄的預期、判斷和拒絕層。隨機案例另記參考判斷給的原因、沒有 circom 輸入的原因及各次執行的電路。用 `gzip -dc` 可讀每一行。

轉換時按案例 ID 核對明細與兩份標準答案，每筆都保留 circom 的原判斷及拒絕層。轉換 `tbs` 為十六進位、寫入檔案及解碼後，逐欄和雙跑時送進 circom 的輸入相同。兩份標準答案和轉換明細的案例比對無差異。

| 轉換當時的檔案 | 接受 | 拒絕（約束） | 拒絕（ABI） | 原始 JSONL 的 SHA-256 |
| --- | ---: | ---: | ---: | --- |
| `card-proof.jsonl` | 34 | 83 | 1 | `340c7791a33157f938d75135dd077e0e7ea59386b1d8ce2d39b3e0e05f21192c` |
| `main1.jsonl.gz` | 275 | 753 | 0 | `0f32bc4f10f34a1c5864fdfcf46441c231c55b731c2e71ce3f568f291ba73ba0` |

最後以 circom 單獨重播。逐案標準答案 118 筆全過。隨機標準答案分兩批，各用四個行程重播，518 筆和 510 筆全過。每筆判斷與拒絕層都和預期一致，執行器都成功回傳結果。
