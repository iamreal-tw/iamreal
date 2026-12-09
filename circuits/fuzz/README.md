# fuzz/：隨機差異測試（circom 對 Noir）

用大量隨機產生的憑證和簽章（合法的和各種壞掉的），每一案做成一整份過卡證明，同時餵給 circom 的過卡電路（`../card-proof/`，見證產生器）和凍結的 Noir 過卡電路（`../noir/`），再和一份照 ADR 寫的參考判斷比對。全部用自製的金鑰和憑證，不需要讀卡機或卡片。

不在 `pnpm test` 裡，CI 也不跑；手動跑。改電路之後要跑，見 `../README.md`「改電路之後」。Noir 電路的 AI 檢查用過它（那時對照的是 PSE 的 circom 電路），結果的摘要在 `../noir/REVIEW.md`。

## 需要

- `circuits/` 已經 `pnpm install`，`circuits/noir/` 已經 `"$(./fetch-nargo.sh)" compile --workspace`（`../noir/target/*.json`）。Noir 的執行器和 bb.js 從 `../node_modules` 載入，沒有另外的套件。
- circom 的見證產生器：環境變數 `CARD_PROOF_BUILD` 指到 `../card-proof/rebuild.sh` 的輸出目錄，和 `../tests/` 找的是同一個。circom 那邊的值（v2 匿名編號、七次方 Poseidon 的樹）由 `../tests/lib/circom.mjs` 照規格算。只跑 Noir 時加 `--no-circom`。
- Node 22；`selftest/make-mutants.sh` 另外要 `python3`（改突變體的原始碼）。
- `keys/pool.json`：金鑰池，第一次執行時產生，之後固定。裡面是用完即丟的私鑰，不進版本控制（`../.gitignore`）。同一個種子要重現同一批案例，必須用同一份金鑰池；AI 檢查時用的那一份沒有公開，所以這裡跑同一個種子得到的是另一批案例。

## 檔案

| 檔案 | 內容 |
|---|---|
| `lib/common.mjs` | 有種子的亂數（sfc32，種子是 `sha256(seed:index)`，每一案獨立）、金鑰池、原始 RSA |
| `lib/oracle.mjs` | 參考判斷：照 ADR-0008 到 0011 和電路文件寫的結構走法、PKCS#1 v1.5 驗章、種類 |
| `lib/smt.mjs` | circomlib 形狀的廢止清冊樹，可對兩種雜湊各建一份；證明的變造 |
| `lib/gen.mjs` | 產生案例：憑證（`chain`）、簽章（`sig`）、整份證明的其他部分（`card`） |
| `lib/exec.mjs` | 把一案做成一整份過卡證明（案例改的那部分照案例，其餘照實），轉成兩個電路的輸入、執行、比對判斷和輸出 |
| `run.mjs` | 工作行程；一案一行寫到 `results/<seed>/w<id>.jsonl`，有問題的案例把全部輸入寫到 `findings/<seed>-<index>.json` |
| `campaign.sh` | 平行跑一輪，記錄寫到 `logs/` |
| `summarize.mjs` | 統計 |
| `prove.mjs` | 用 `bb prove` / `bb verify` 確認 Noir 的一個判斷（`bb` 是 `../noir/find-bb.sh` 找到的那一個） |
| `selftest/` | 測試程式本身的檢查：故意拿掉一項檢查的 Noir 電路（突變體），測試必須抓到；參考判斷和逐案比對手寫的預期相同 |

`keys/`、`results/`、`findings/`、`logs/`、`proofs/` 都是執行時寫的，不進版本控制。

## 怎麼跑

在這個目錄：

```
export CARD_PROOF_BUILD="$HOME/card-proof-build"   # 下面每一行跑 circom 的都要
./campaign.sh main1 8 150                 # 種子 main1、8 個行程、150 分鐘
node summarize.mjs main1                  # 統計，見下面「怎麼算」

node run.mjs --seed main1 --case 1234 --verbose                # 重跑一案
node run.mjs --seed main1 --case 1234 --record                 # 重跑一案，並把結果加進 results/main1/rerun.jsonl
node run.mjs --seed X --only chain --mutation smt --count 50   # 只跑某一類
node prove.mjs --circuit card_proof_rs2048 --finding findings/<file>.json

selftest/make-mutants.sh                  # 建突變體，見下面；有一個編不過就結束碼 1
selftest/run-mutants.sh 200               # 真電路必須 0 個問題，每個突變體至少 1 個，每一輪的案例都跑完；不成立就結束碼 1
node selftest/oracle-vs-handwritten.mjs   # 參考判斷對逐案比對的預期
```

工作行程 `w` 跑第 `w, w+W, w+2W, ...` 案，所以同一個種子、同一個 `--case` 永遠是同一案，和行程數無關。

`run-mutants.sh` 沒有逾時。偶爾有工作行程一啟動就卡住（不用 CPU、日誌是空的）：停掉它，那一輪會因為工作行程結束碼不是 0、案例數不足而失敗，整個重跑一次。

突變體建在程式庫外面的 `$FUZZ_WORK/mutants/`（預設是系統暫存目錄下的 `circuits-fuzz`）：建在程式庫裡面的話，`nargo` 會找到 `circuits/noir/Nargo.toml`，編的是真的電路。`run-mutants.sh` 的結果也寫在那裡。

## 一案怎麼判斷

每一案做成一整份過卡證明：`chain` 類的憑證配上卡片照實簽的兩段字，`sig` 類的簽章配上一張照實的、帶那把金鑰的憑證和另一段照實簽的字，`card` 類照它的變造。參考判斷算出這份過卡證明「應該」接受或拒絕，再看：

1. 兩個電路的判斷都和參考判斷相同。
2. 兩個電路的判斷相同。
3. 判斷分三種：接受；拒絕（約束不成立，或輸入放不進電路的參數）；執行器出錯（例如 wasm 的 `memory access out of bounds`，或 Noir 的編碼器自己出錯）。執行器出錯不算拒絕：那一列記成 `error`，記一個問題。
4. Noir 接受時，輸出和電路外照它的規格算的值相同：匿名編號（標準簽章的 Poseidon2 雜湊鏈）、場合字串和宣告碼的打包值。circom 那邊的匿名編號、清冊的樹根是公開輸入，由電路外照它的規格算好再給（v2 的 SHA-256、七次方 Poseidon），接受就代表相同。廢止清冊兩邊用同一份名單、同一種變造，各自用自己的雜湊建樹。
5. 每 8 案取 1 案（案號是 8 的倍數），circom 接受時，把匿名編號換成 v2 範圍內的另一個值再跑一次，必須拒絕：確認 circom 真的拿公開的匿名編號和場合簽章比對。

`card` 類的 `card-redc`、`issuer-redc` 改的是只有 Noir 有的參數（`redc` 只餵給函式庫不受約束的計算）。這種案在 Noir 上照產生的值跑一次，另記一列，其他都合法時判斷都可以；和 circom 比較的那一列用同一份輸入配上正確的 `redc`。

兩種案例只有 Noir 那邊放得進去，circom 那一欄是 `n/a`：`card` 類的 `tbs-len-short`、`tbs-len-long`（Noir 另外收一個簽過的長度；circom 從 DER 的開頭讀長度，沒有這個輸入）。訊息不是 31 個位元組、或金鑰放不進憑證的 256 個位元組的 `sig` 類，兩邊都放不進過卡證明，不跑。

參考判斷和兩個電路是分開寫的，但描述的是同一份格式規格；三者都錯在同一處的話，這個測試看不出來。

參考判斷（`lib/oracle.mjs` 的 `walk`）裡「卡片金鑰剛好 2048 位元」放在最後一項：產生案例時會用到 `walk` 回報的位置，這一項是後來加的，放在最後，同一個種子產生的其他案例才和加之前相同。`card scope-uppercase`（場合字串用大寫字母開頭、卡片也簽了它）也是後來加的，用另一條亂數序列決定，取代一半原本沒有變造的 `card` 案例。

## 怎麼算

結果的每一行是一案的一次執行，帶 `at`（那一案跑完的時間）。同一個種子、同一個案號有好幾行時，算最晚的那一行；沒有 `at` 的行（加上 `at` 之前寫的）比有的早。最晚的有好幾行（同一個時間），而且任何一列的判斷或分類、或發現的問題不同，那一案列為待確認，它每一行發現的問題都列出來。下面每一個數都從這些「算數的那一行」算；每一案怎麼算，和跑的時候寫進結果的 `compared` 用同一個函式（`lib/summary.mjs` 的 `judgeCase`）：

- **不重複的案數**。
- **兩邊實際比較**：兩個電路對同一份輸入都給出判斷，而且那一案其他的每一次執行（只跑 Noir 的 `redc`、circom 換另一個匿名編號）也都給出判斷。
- **兩邊判斷不同**：一個電路接受、另一個拒絕，不管拒絕是哪一層的。這就是反例。
- **要重跑的**：有一列是執行器出錯，或是一個這個測試沒有理由造成的拒絕（輸入放不進參數的拒絕：產生的案例都放得進；或訊息不是約束不成立的拒絕）。用 `--case --record` 在新的行程重跑。
- **待確認**。

## 限制

- 只到執行器層級：Noir 是 `noir_js` 的 `execute`，circom 是見證產生器（含 `===` 的檢查）。執行器拒絕，代表誠實的見證產生不出來，不代表約束系統沒有解；不受約束的計算（Noir 的 brillig、circom 的 `<--`）被惡意的證明者換掉的情況不在範圍內。
- 證明只在 `prove.mjs` 走過，不是每一案都走。
- circom 的 wasm 見證產生器在長時間執行的行程裡偶爾丟出 `RuntimeError: memory access out of bounds`。出錯後下一案會重新載入見證產生器。同一案在新的行程重跑結果正常：用 `--case --record` 在新行程重跑，結果加進 `rerun.jsonl`，統計就用它。
