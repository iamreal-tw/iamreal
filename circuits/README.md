# circuits/：電路的原始碼

## circom 過卡電路

G2 和 G3 各驗一份證明。兩條電路共用 [card.circom](card-proof/card.circom)，以 120 位元為一段，分別讀 18 或 35 段發證金鑰。編譯用 [circom `ad44e915`](https://github.com/iden3/circom/tree/ad44e915a12bb047b05745c2884aad9cc8326bc6)，出證與驗證用 [Spartan2 `0578977f`](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8)。[重建步驟](card-proof/README.md)會從原始碼重產兩代的金鑰，用假卡出證，逐欄核對公開輸入。

RSA、SHA-256、DER 效期、找出卡片公鑰及檢查金鑰用途的零件取自 [PSE zkID `81b26d0c899ceb5e2435714c1b6804e2bc5e0c50`](https://github.com/ethereum/zkID/tree/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50/wallet-unit-poc/circom/circuits)。本專案在一份電路內驗憑證與卡片的兩個簽章，共用憑證中的公鑰。電路從 DER 長度計算 SHA-256 填充，檢查國民正卡的延伸欄位、模數位數、三個簽章的每段位數與整數小於模數，以及兩段文字的種類，從場合簽章算 v2 匿名編號。清冊用七次方 Poseidon；128 個兄弟節點的最後一個必須是零，分支使用序號最低的 127 個位元。

## 對照：凍結的 Noir 電路

先前上線用的 Noir 過卡電路，連同它的 `nargo`、`bb` 凍結在 [`noir/`](noir/README.md)，只當對照：同一批輸入餵給 circom 和 Noir 兩邊，接受或拒絕要相同（ADR-0012）。有意的差異三項，都寫在 ADR-0012：匿名編號的算法、清冊的樹的雜湊、有限體。這三項改的是值，不是收哪些卡片：比對時兩邊各拿、各輸出自己的規格算出的值，不互相比。PSE zkID 的 circom 電路只是零件的來源，不當對照：新電路就是用它的零件組成的，和它比抓不到多少錯。

給審查電路的人的英文導讀：[`REVIEWER-GUIDE.md`](REVIEWER-GUIDE.md)。

這個目錄讓人檢查三件事：

1. **電路檢查了什麼**：讀 `card-proof/` 的原始碼；對照的 Noir 電路檢查哪些事，見 [`noir/README.md`](noir/README.md)「電路檢查哪些事」。
2. **從原始碼重編出的電路和金鑰，雜湊和發布的相同**：circom 電路跑 [`card-proof/rebuild.sh`](card-proof/README.md)；凍結的 Noir 電路跑 [`noir/rebuild.sh`](noir/README.md)，雜湊和凍結時相同。
3. **circom 電路的行為和凍結的 Noir 電路相同**：跑下面的逐案比對和隨機差異測試。

**這兩份電路都沒有經過人工稽核，上線前也不會有。** Noir 電路做過的 AI 輔助檢查見 [`noir/REVIEW.md`](noir/REVIEW.md)。

## 目錄

| 路徑 | 內容 |
|---|---|
| [card-proof/](card-proof/) | G2、G3 的 circom 入口、見證與 Spartan2 重建指令 |
| [noir/](noir/README.md) | 凍結的 Noir 對照電路、它的 `nargo`、`bb` 和重建指令；凍結在提交 [`f0d17103`](https://github.com/iamreal-tw/iamreal/tree/f0d17103bd06c56aa02406ec5eecf66c88a89531/circuits/noir) |
| `tests/` | 電路的測試和逐案比對，見下面「測試」 |
| `tests/lib/circom.mjs` | circom 過卡電路的輸入（從 Noir 的輸入轉過去）、照規格算的值（v2 匿名編號、七次方 Poseidon 的樹）、執行見證產生器 |
| `tests/counterfactual/` | 反事實測試，只測 Noir 電路：見 [`noir/README.md`](noir/README.md)「反事實測試」 |
| `tests/vectors/make-poseidon2.mjs` | 產生 `spec/vectors/poseidon2.json`（Noir 電路的 Poseidon2 標準答案） |
| `fuzz/` | 隨機差異測試，手動跑。見裡面的 `README.md` |
| `results/equivalence.md` | 逐案比對表：每一案在兩個電路的結果，開頭寫怎麼判斷「行為相同」 |
| `results/counterfactual.md` | Noir 電路的反事實測試 2026-11-16 那次的結果 |
| `sha256.sh` | 算 SHA-256；`noir/`、`device-core/`、`ios/` 的 shell 腳本都用它（JavaScript 的用 `node:crypto`） |
| `REVIEWER-GUIDE.md` | 給審查電路的人的英文導讀：從哪裡讀起、兩份電路的關係、還沒檢查的地方 |

### 授權

這個目錄照這個程式庫的 Apache-2.0。`tests/lib/cert.mjs` 和 `tests/cases.mjs` 照 PSE zkID 的 circom 測試（`wallet-unit-poc/circom/tests/`，MIT 授權，Copyright (c) 2026 Ethereum Foundation）改寫：憑證的做法照它的 `testCert.ts`，案例照它每一個測試檔，換成自製的金鑰和憑證。兩個檔的開頭也寫了出處和授權。


## 測試

在這個目錄：

```
pnpm install
card-proof/rebuild.sh "$HOME/card-proof-build"          # circom 電路、金鑰和見證產生器，寫到程式庫外；見 card-proof/README.md
(cd noir && "$(./fetch-nargo.sh)" compile --workspace)   # Noir 的電路，編到 noir/target/
CARD_PROOF_BUILD="$HOME/card-proof-build" pnpm test      # 全部的 JavaScript 測試，含逐案比對
```

`CARD_PROOF_BUILD` 指到 `card-proof/rebuild.sh` 的輸出目錄，測試從它的 `2048/`、`4096/` 載入 circom 的見證產生器。已經有一份建好的（例如另一個 worktree 的），指過去就好。沒設或找不到時，逐案比對的 circom 那一欄標 `not run`，Noir 的部分照跑。

`pnpm test` 跑的：

- `tests/equivalence.test.mjs`：**逐案比對**。PSE zkID 的 circom 測試的每一個案例（`tests/cases.mjs`，改用自製的金鑰和憑證），加上這裡新增的案例。每一案做成一整份過卡證明（案例改的那部分照案例，其餘照實），同一份位元組同時餵給 Noir 和 circom 的過卡電路，兩邊都要和預期的接受或拒絕相同。Noir 那邊接受時，輸出要和電路外照它的規格算的值相同；circom 那邊的匿名編號和清冊的樹根是公開輸入，由電路外照規格算好再給，接受就代表相同。結果寫到 `out/equivalence.md`；提交的紀錄是 `results/equivalence.md`。表的開頭一行是案數、兩邊都跑的案數，和判斷不是預期的案數；有一邊放不進過卡證明的案例標 `n/a`，註明原因。判斷只有接受和拒絕（約束不成立，或輸入放不進電路的參數）；執行器出錯（例如 circom 的 wasm 越界）不算拒絕，那一案失敗。circom 的匿名編號是公開輸入，所以另有一個測試給它 v2 範圍內的另一個值，必須拒絕。
- `tests/circom-vectors.test.mjs`：`tests/lib/circom.mjs` 算的七次方 Poseidon、清冊的樹和 v2 匿名編號，和 `spec/vectors/` 的標準答案（Go、Rust 讀的同一份）相同。逐案比對給 circom 那邊的值都是它算的。
- `tests/scripts.test.mjs`：這裡的 shell 腳本在出錯時會停下來，不刪不是自己建的東西。
- 只測 Noir 電路的 `tests/card_proof.test.mjs`、`tests/vectors.test.mjs`、`tests/library-guarantees.test.mjs`：見 [`noir/README.md`](noir/README.md)「測試」。

CI（`.github/workflows/checks-circuits.yml`）在改到電路的 PR 上依序跑 `noir/rebuild.sh`、Noir 的編譯和 `nargo test`、`card-proof/rebuild.sh`、上面的 `pnpm test`，最後要求 `out/equivalence.md` 和提交的 `results/equivalence.md` 逐位元組相同（`diff -u`）。所以 circom 那一欄有任何一案是 `not run`、或有任何新的差異，CI 都失敗；有意改變電路接受什麼的 PR，要在同一個 PR 更新 `results/equivalence.md`。

### 隨機差異測試

不在 `pnpm test` 裡，CI 也不跑。大量隨機產生的憑證和簽章做成過卡證明，同時餵給 Noir 和 circom 的過卡電路，再和一份照 ADR 寫的參考判斷比對；程式、怎麼跑、怎麼判斷一案在 [`fuzz/README.md`](fuzz/README.md)。

## 改電路之後

circom 電路改了，或換了 circom、Spartan2、零件的版本，之後都要做：

1. `card-proof/rebuild.sh`，金鑰變了就是名額重來（ADR-0012）。
2. 逐案比對：`out/equivalence.md` 和 `results/equivalence.md` 比，差異有變就查原因；更新紀錄就把它複製過去。
3. 隨機差異測試（`fuzz/`），至少一萬筆，沒有反例。

Noir 電路是凍結的，不改、不升級；`noir/rebuild.sh` 的雜湊對不上，代表對照的電路變了。
