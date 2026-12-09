# 電路大小和 Gemini 遮罩

在程式庫根目錄執行。把路徑換成這次重編的電路檔。

```sh
bb="$(circuits/noir/find-bb.sh)"
"$bb" gates -b circuits/noir/target/card_proof_rs2048.json -t noir-recursive
"$bb" gates -b circuits/noir/target/card_proof_rs4096.json -t noir-recursive
```

將兩份 `circuit_size` 寫進 PR。#993 記錄的大小是 `card_proof_rs2048` 198,784 列、`card_proof_rs4096` 232,239 列。

Gemini 遮罩位置依使用的列數是否超過 2^18 的四分之三而有不同做法。較小的電路比 196,608 列多 2,176 列。如果改動後跨過界線，重看 [2026-12-04 的遮罩檢查](../../../docs/research/zero-knowledge-2026-12-04.md)，並核對 `bb gates` 的計數與程式選擇遮罩位置時用的列數。
