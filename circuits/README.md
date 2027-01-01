# circuits/：電路的原始碼

## circom 過卡電路

G2 和 G3 各驗一份證明。兩條電路共用 [card.circom](card-proof/card.circom)，以 120 位元為一段，分別讀 18 或 35 段發證金鑰。編譯用 [circom `ad44e915`](https://github.com/iden3/circom/tree/ad44e915a12bb047b05745c2884aad9cc8326bc6)，出證與驗證用 [Spartan2 `0578977f`](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8)。[重建步驟](card-proof/README.md)會從原始碼重產兩代的金鑰，用假卡出證，逐欄核對公開輸入。

RSA、SHA-256、DER 效期、找出卡片公鑰及檢查金鑰用途的零件取自 [PSE zkID `81b26d0c899ceb5e2435714c1b6804e2bc5e0c50`](https://github.com/ethereum/zkID/tree/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50/wallet-unit-poc/circom/circuits)。本專案在一份電路內驗憑證與卡片的兩個簽章，共用憑證中的公鑰。電路從 DER 長度計算 SHA-256 填充，檢查國民正卡的延伸欄位、模數位數、三個簽章的每段位數與整數小於模數，以及兩段文字的種類，從場合簽章算 v2 匿名編號。清冊用七次方 Poseidon；128 個兄弟節點的最後一個必須是零，分支使用序號最低的 127 個位元。

給審查電路的人的英文導讀見 [REVIEWER-GUIDE.md](REVIEWER-GUIDE.md)。

這個目錄讓人檢查三件事：

1. 讀 [card-proof/](card-proof/) 的原始碼，確認過卡電路的檢查。
2. 重新編出 G2、G3 的電路和金鑰，逐一核對雜湊。步驟見 [card-proof/README.md](card-proof/README.md)。
3. 用見證產生器逐案核對接受或拒絕。輸入、預期結果和拒絕原因都在 circom 的標準答案裡。

**這兩份電路都沒有經過人工稽核，上線前也不會有。** circom 電路 2026-12-31 那次改動（接受帶電子郵件的憑證）的 AI 輔助檢查見 [REVIEW.md](REVIEW.md)，Noir 電路的見 [noir/REVIEW.md](noir/REVIEW.md)。

## 測試

在這個目錄用 Node 26 執行：

```sh
card-proof/rebuild.sh "$HOME/card-proof-build"
CARD_PROOF_BUILD="$HOME/card-proof-build" pnpm test
CARD_PROOF_BUILD="$HOME/card-proof-build" node fuzz/replay.mjs
```

已有重建成品時，把 `CARD_PROOF_BUILD` 指到包含 `2048/`、`4096/` 的目錄即可。任何一代的見證產生器缺漏、執行失敗、判斷與標準答案不同或拒絕發生在不同的層，都會讓測試失敗。

- `pnpm test` 核對 [逐案標準答案](tests/vectors/card-proof.jsonl)，也核對產生測試資料用的七次方 Poseidon、廢止清冊樹和 v2 匿名編號，與 Go、Rust 共用 `spec/vectors/` 的標準答案。CI 的 `checks-circuits` 重建電路、核對見證來源的雜湊，再跑這套測試。
- `pnpm test` 裡的 [tests/holder-extensions.test.mjs](tests/holder-extensions.test.mjs) 和 [tests/scoped-id-unchanged.test.mjs](tests/scoped-id-unchanged.test.mjs) 自己編電路，用 `CARD_PROOF_BUILD` 底下 `tools/` 的編譯器；後者從電路表前一列的提交編，需要完整的 clone，約多 3 分鐘。
- `node fuzz/replay.mjs` 在本機逐案重播固定種子產生的輸入。解壓及重播的說明見 [fuzz/README.md](fuzz/README.md)。CI 不跑這一項：改電路後在本機手動跑一次，單一行程約 50 分鐘，把指令和輸出附在 PR。

每行標準答案記一個案例。需要檢查某個案例時，依 `id` 找到那一行，`bits` 選出電路，`inputs` 是見證輸入，只有 `tbs` 用十六進位字串保存。拒絕案的 `reason` 說明案例要檢查的條件，`layer` 記輸入介面（`abi`）或電路約束（`constraint`）。執行時核對拒絕的層，診斷字串隨編譯器的版本及來源位置而變。

## 改電路之後

改 circom 原始碼、circom 或 Spartan2 的版本、或電路零件時，重建並重跑上面的逐案和隨機案例標準答案。修改會改變電路接受範圍時，在同一個 PR 更新 circom 標準答案，並以 ADR 記下決定。電路金鑰改變時，新舊電路怎麼並存、app 的最低版本什麼時候調高，見 ADR-0035。

## 電路表加一列

電路金鑰改變時，在[電路表](../spec/proof-verification.md#circuits-and-proving-system)的最後加一列，前面的列留著。「這把發證金鑰目前是哪一列」一律取它的最後一列。下面幾處各自回答這個問題，加列時不用改：

| 語言 | 哪一處 | 誰用 |
|---|---|---|
| Python | [card-proof/circuit_table.py](card-proof/circuit_table.py) 讀規格的表 | 重建、核對成品、CI 快取的腳本 |
| JavaScript | [tests/lib/previous-circuit.mjs](tests/lib/previous-circuit.mjs) 讀規格的表，取前一列的提交 | 這個目錄的測試 |
| JavaScript | `web/test/fixtures/native-proof-randomness.mjs` 的 `circuitRow()` 讀規格的表 | Android、iOS 出證的測試 |
| TypeScript | `protocol/src/circuits.ts` 的 `currentCircuit()` 讀 TypeScript 的表 | 後端、網頁版和它們的測試 |
| Go | `cmd/iamreal-verify/testdata/fixturegen` 的 `Circuit()` 讀 Go 的表 | 產生測試資料的程式 |

Android、iOS 的檢查在 PR 上只看工作流程列出的路徑，`protocol/` 不在裡面，所以它們的測試直接讀規格。

加一列要改這些檔：

- 規格和標準答案：`spec/proof-verification.md` 的表、`spec/vectors/circuits.json` 的 `table`，`spec/vectors/spartan-verify/` 加新列的紀錄和證明並更新它的 README。
- 電路成品的雜湊：[card-proof/artifacts.sha256](card-proof/artifacts.sha256)、[card-proof/witness-cpp.sha256](card-proof/witness-cpp.sha256)。
- 各語言的表：`verifier/tables_spartan.go`、`protocol/src/circuits.ts`（表和 `PROVING_KEYS`）、`verifier/spartan-verify-stream/src/pins.rs`。
- 裝置用的那一列：`device-core/prover/src/artifacts.rs`、`web/src/issuers.ts`、`web/src/prover/artifacts.ts`。
- 後端包進去的驗證金鑰：`worker/scripts/verifier-modules.ts`、`worker/src/verifier-modules.ts`。
- 逐列列出證明的測試：`verifier/spartan-verify/tests/vectors.rs`、`verifier/spartan_vectors_test.go`、`verifier/spartan-verify-stream/tests/keys.rs`、`verifier/spartan-verify-stream/wasm/test.mjs`、`verifier/spartan-verify-stream/compare.py`、`worker/test/worker-verifier.test.ts`、`worker/test/worker-verifier-real.test.ts`、`worker/test/records-spartan.test.ts`、`web/test/browser-proof/randomness.ts`。
- 測試資料：照 `cmd/iamreal-verify/testdata/README.md` 重新產生。

寫死列名或列數的測試還有幾個（例如 `worker/test/record-circuits.test.ts`、`web/test/flow.test.ts`），漏改時測試會失敗並指出位置。

## 切換紀錄

凍結的 [Noir 電路](noir/README.md)、[逐案比對表](results/equivalence.md) 和 [Noir 反事實測試結果](results/counterfactual.md) 保留供查閱。比對時兩份電路各用自己的匿名編號、清冊樹雜湊與有限體（ADR-0012）。從比對轉成 circom 標準答案的核對見 [轉換紀錄](results/circom-regression-migration.md)。

逐案標準答案的來源包括 PSE zkID 的 circom 測試（`wallet-unit-poc/circom/tests/`，MIT 授權，Copyright (c) 2026 Ethereum Foundation）。案例使用自製金鑰和憑證。改寫測試案例的 [原始碼與授權說明](https://github.com/iamreal-tw/iamreal/blob/a6fc7414d1e010fd2c87c3a92d66f1bfd441a42c/circuits/tests/cases.mjs) 留在轉換前的提交。
