# circuits/noir/：凍結的 Noir 過卡電路

先前上線用的過卡電路，用 Noir 寫，用 Barretenberg 的 UltraHonk 算證明和驗證。每次過卡算一份證明（ADR-0013）；發證金鑰有 2048 和 4096 位元兩種，各編一份電路。現在它不再是產品的電路，只當 circom 過卡電路（[`../card-proof/`](../card-proof/)）的對照：同一批輸入餵給兩邊，接受或拒絕要相同（ADR-0012；比對在 [`../tests/equivalence.test.mjs`](../tests/equivalence.test.mjs) 和 [`../fuzz/`](../fuzz/README.md)）。

**凍結在提交 [`f0d17103bd06c56aa02406ec5eecf66c88a89531`](https://github.com/iamreal-tw/iamreal/tree/f0d17103bd06c56aa02406ec5eecf66c88a89531/circuits/noir)**：那個提交把電路原樣搬進這個目錄，連同釘住的 `nargo` 1.0.0、`bb` 6.0.0 和函式庫。之後電路的原始碼、`nargo` 和 `bb` 的版本、函式庫都不再改；改了，下面「重建並比對」的雜湊就對不上。之後只改了圍繞的腳本和說明（路徑、和凍結時的雜湊比對）。

這個目錄讓人檢查兩件事：

1. **對照的電路檢查了什麼**：讀 `lib/` 的原始碼，對照下面「電路檢查哪些事」。
2. **對照的就是凍結時的那一份**：跑 `./rebuild.sh`，用凍結的 `nargo`、`bb` 重編出的電路檔和驗證金鑰，SHA-256 和 [`frozen.sha256`](frozen.sha256) 相同。

**這份電路沒有經過人工稽核。** 做過的 AI 輔助檢查：查了什麼、找到什麼、改了哪些、哪些還沒有重新檢查，見 [`REVIEW.md`](REVIEW.md)。

原始碼從先前一個私有的程式庫搬來（提交 `497b610c64a3e598ccc769f39e886d1d5ca889ed`），不帶歷史（ADR-0038）。搬檔的是兩個提交，裡面每個檔都和 `497b610` 的對應檔逐位元組相同：第一個是電路、測試和逐案比對，第二個是隨機差異測試的程式（`../fuzz/`）和兩張結果表（`../results/`）。

## 目錄

| 路徑 | 內容 |
|---|---|
| `card_proof_rs2048/`、`card_proof_rs4096/` | 兩份過卡電路的入口，共用 `lib/` 的實作 |
| `lib/src/lib.nr` | `card_proof`：把下面各部分接起來 |
| `lib/src/certificate.nr` | 憑證的部分：發證金鑰的簽章、憑證的結構、廢止清冊 |
| `lib/src/der.nr` | 從憑證開頭照 DER 結構走：版本、序號、簽章演算法、發證者、效期、主體、公鑰、金鑰用途、正卡。所有位置由結構決定 |
| `lib/src/signature.nr` | 卡片的兩次簽章：種類檢查、驗章、匿名編號、打包 |
| `lib/src/rsa.nr` | RSA PKCS#1 v1.5 SHA-256 驗章，並要求簽章小於模數 |
| `lib/src/smt.nr` | 序號不在廢止清冊的雜湊樹裡（circomlib 的樹狀結構） |
| `lib/src/hash.nr` | Poseidon2 |
| `comparison/` | 凍結前和 PSE 的 circom 電路逐案比對用的：把各部分包成 circom 電路的形狀。見裡面的 `README.md` |
| `tests/probes/` | **只為了測試**：把單一個函式包成電路，見裡面的 `README.md` |
| `REVIEW.md` | AI 輔助檢查的摘要 |
| `docs/gemini-circuit-size.md` | 電路大小和 Gemini 遮罩 |
| `rebuild.sh`、`frozen.sha256` | **重建並比對**：見下面 |
| `fetch-nargo.sh`、`nargo.sha256` | 下載釘住的 `nargo`，核對 SHA-256 |
| `find-bb.sh`、`bb.sha256` | 找到 `@aztec-foundation/bb.js` 附的 `bb`，核對 SHA-256 |
| `sha256.sh` | 這裡的 shell 腳本算 SHA-256 都用它（JavaScript 的用 `node:crypto`） |

測試電路的 JavaScript 在上一層的 `tests/`（見 [`../README.md`](../README.md)「測試」），套件裝在上一層（`../package.json`）。

## 電路檢查哪些事

| 檢查 | 位置 | 出處 |
|---|---|---|
| 憑證是 `issuer_modulus` 這把發證金鑰簽的 | `certificate.nr`、`rsa.nr` | ADR-0012 |
| 從憑證的第一個位元組開始，照結構一欄一欄走到主體目錄屬性為止；版本 v3，簽章演算法 sha256WithRSAEncryption；所有位置由結構決定，沒有一個由證明者提供。延伸欄位的兩個長度（外層的 `[3]` 和裡面的 `SEQUENCE`）不讀，主體目錄屬性之後的延伸欄位不看，所以電路接受的範圍比「合法的 DER」寬 | `der.nr` | ADR-0008、0009 |
| 憑證在 `current_time` 這個時間在效期內；只收年份小於 50 的 `UTCTime` | `der.nr` | ADR-0008 |
| 公鑰取自結構上的公鑰欄位，RSA 剛好 2048 位元（模數的最高位元是 1），指數 65537 | `der.nr` | ADR-0009、0010 |
| 金鑰用途是簽章，而且只有這一項 | `der.nr` | ADR-0010 |
| 國民的正卡：憑證政策、主體目錄屬性剛好是國民、沒有 `cardHolderRank` | `der.nr` | ADR-0011 |
| 序號不在廢止清冊的樹裡（樹根 `smt_root`） | `smt.nr` | ADR-0012 |
| 卡片用憑證裡的公鑰簽了場合字串：31 個位元組，第一個是小寫英文字母或 `S` | `signature.nr`、`lib.nr` | ADR-0002、0007、0013 |
| 匿名編號是那個簽章的雜湊；簽章只有一種寫法（每一段都在範圍內、整數小於模數），一張卡片在一個場合只有一個值 | `signature.nr`、`rsa.nr` | ADR-0002、0012 |
| 同一把公鑰簽了宣告碼：31 個位元組，第一個是 `S` 以外的大寫英文字母 | `signature.nr`、`lib.nr` | ADR-0002、0013 |

卡片的公鑰從憑證讀出來直接用來驗兩個簽章，不是輸入，也不出現在公開輸入裡。電路裡的 `nullifier` 就是名詞表的匿名編號（`scoped_id`）。

後端發的題目不是電路的輸入（ADR-0013）。宣告碼由題目算出、由卡片簽過，驗證的人用題目重算宣告碼、和證明的輸出比對，題目就靠這一步綁進證明。沒有重算宣告碼，就等於沒有檢查題目。

裝置給電路的輸入見 `spec/circuit-inputs.md`；公開輸入的順序、編碼和驗證的人要做的檢查見 `spec/proof-verification.md`。
## 工具和函式庫

| | 版本 | 從哪裡來、怎麼核對 |
|---|---|---|
| `nargo` | 1.0.0（`noirc` 1.0.0+275d3ab1a5c916c6ea73e8d6b943f685f574500c） | Noir 在 GitHub 的 release；`nargo.sha256` 寫了下載檔的路徑和 SHA-256，`fetch-nargo.sh` 照它下載和核對。只有 Apple 晶片的 macOS 和 x86-64 的 Linux |
| `bb` | 6.0.0 | `@aztec-foundation/bb.js` 6.0.0 附的原生執行檔，和 `web/` 用的同一個套件；`find-bb.sh` 照 `bb.sha256` 核對 |
| `@noir-lang/noir_js` | 1.0.0 | 測試用，和 `web/` 釘同一個版本（`../package.json`、根目錄的 `pnpm-lock.yaml`） |
| `@aztec-foundation/bb.js` | 6.0.0 | 測試用（電路外的 Poseidon2）；`bb` 也從它來 |

電路引用的 Noir 函式庫（`lib/Nargo.toml` 用標籤寫，下表是標籤指到的提交）：

| 函式庫 | 標籤 | 提交 | 授權 |
|---|---|---|---|
| `zkpassport/noir_rsa` | v0.12.1 | `9aa85bd7228bd57e835e9add0d3edd3b19548310` | Apache-2.0（`LICENSE`） |
| `zkpassport/noir-bignum` | v0.11.0-1 | `d177cfb7959f2a0c93555ece9d6764521df1cca3` | Apache-2.0（`LICENSE`） |
| `noir-lang/sha256` | v0.3.0 | `9442e5b6856f98b2ec029882d7e90199ecff91ba` | 沒有 `LICENSE` 檔；`package.json` 宣告 MIT |
| `noir-lang/poseidon` | v0.3.0 | `0880c371e88e583d39515fd3f877538657ac41eb` | Apache-2.0（`LICENSE`）；只用 Poseidon2 |
| `zkpassport/sha512` | v0.2.0 | `e92ffb473f3264529a0793770f63a09946df50cc` | Apache-2.0（`LICENSE`；`package.json` 寫 MIT）。`noir_rsa` 引用，這裡的電路沒有用到 |
| `zac-williamson/sha1` | v0.11 | `d510f33c8546488286946ed459b26b62f5a71f91` | Apache-2.0（`LICENSE`）。`noir_rsa` 引用，這裡的電路沒有用到 |

`nargo` 第一次編譯時把函式庫抓到 `~/nargo`，設 `NARGO_HOME` 沒有作用。用完可以刪掉。

## 重建並比對

在這個目錄：

```
pnpm install       # 在程式庫的根目錄跑也可以；bb 和測試用的套件
./rebuild.sh
```

`rebuild.sh` 做的事：

1. `fetch-nargo.sh` 下載 `nargo` 到 `.tools/`，SHA-256 和 `nargo.sha256` 不同就停下來；`find-bb.sh` 找到 `bb`，SHA-256 和 `bb.sha256` 不同就停下來
2. 用 `nargo compile` 編 `card_proof_rs2048`、`card_proof_rs4096`
3. 只留 `noir_version`、`abi`、`bytecode`（和 `web/circuits/` 的檔一樣，`web/circuits/README.md`），和 `web/circuits/` 的檔逐位元組比對
4. 用 `bb write_vk -t noir-recursive` 從重編的電路寫出驗證金鑰，和 `verifier/vk/` 的檔逐位元組比對
5. 重編的兩個電路檔和兩把驗證金鑰，SHA-256 和 `frozen.sha256` 比對

第 3、4 步比的是產品現在還在發布的檔，產品不再發布之後印 `not published` 跳過；第 5 步比的是凍結時記下的雜湊，一直都比。對不上的，印出檔名、預期的和重編的 SHA-256，結束碼是 1。全部相同時印：

```
same: web/circuits/card_proof_rs2048.json (sha256 8bd668a500df0109111e91ecac6c14554d2d9875b13cf8b9edf7bc194bf73de5)
frozen: card_proof_rs2048.json (sha256 8bd668a500df0109111e91ecac6c14554d2d9875b13cf8b9edf7bc194bf73de5)
same: verifier/vk/card_proof_rs2048.vk (sha256 816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8)
frozen: card_proof_rs2048.vk (sha256 816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8)
same: web/circuits/card_proof_rs4096.json (sha256 9ee2aa5001acf3b7f78c09d8a7d1d68e13948073b7fcadea6fc6ab0596a6705a)
frozen: card_proof_rs4096.json (sha256 9ee2aa5001acf3b7f78c09d8a7d1d68e13948073b7fcadea6fc6ab0596a6705a)
same: verifier/vk/card_proof_rs4096.vk (sha256 bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2)
frozen: card_proof_rs4096.vk (sha256 bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2)
rebuild: the two circuits and the two verification keys are the committed and the frozen ones
```

`bb` 第一次執行時把通用參數下載到 `.crs/`。

## 測試

在這個目錄：

```
"$(./fetch-nargo.sh)" compile --workspace   # 全部電路（過卡的、comparison/ 的、測試用的），編到 target/
"$(./fetch-nargo.sh)" test --workspace      # Noir 的單元測試（comparison/ 的公鑰承諾值）
```

上一層的 `pnpm test` 執行 `target/` 裡編好的電路。只測這份電路的：

- `tests/card_proof.test.mjs`：兩個簽章是不是用憑證裡的公鑰驗的、兩段字能不能互換、換一個題目算出的宣告碼（卡片沒有重簽）會被拒絕（兩個宣告碼都是 `spec/vectors/declaration-code.json` 的標準答案，只差題目；這個目錄不算宣告碼）、種類的邊界字元、同一個簽章換一種分段、不到 2048 位元的卡片金鑰、有內容的廢止清冊、電路的輸出和電路外算的雜湊相同。
- `tests/vectors.test.mjs`：讀 `spec/vectors/poseidon2.json`。其他測試的預期值都是執行時用 bb.js 算的，函式庫改了雜湊的包法時電路和 bb.js 可能一起變，那些測試看不出來；這裡的值寫死在檔案裡，電路和 bb.js 都要算出同一個值。`node tests/vectors/make-poseidon2.mjs` 用 bb.js 重新寫出這個檔。
- `tests/library-guarantees.test.mjs`：**函式庫保證的測試**。電路有幾項保證靠函式庫裡的某一行成立（`REVIEW.md`「找到的問題」第 4 項），每一項一個「那一行不見就會失敗」的測試。檔案開頭列了每個測試對應哪一行。

## 反事實測試

不在 `pnpm test` 裡，CI 也不跑。對「函式庫保證的測試」的每一項，在電路的副本裡把那一行拿掉、重編，確認對應的測試失敗、不相干的測試照過，驗證金鑰也照預期變或不變：

```
"$(./fetch-nargo.sh)" compile --workspace    # 在這個目錄；先編過一次，nargo 才會把函式庫抓到 ~/nargo
cd .. && node tests/counterfactual/run.mjs    # 全部；後面接名稱只跑那幾個
```

副本建在系統的暫存目錄，跑完刪掉（`KEEP=1` 留著）；結果寫到 `../out/counterfactual/result.md`，2026-11-16 那次的結果是 [`../results/counterfactual.md`](../results/counterfactual.md)。約 4 分鐘。

## 和 PSE 的 circom 電路不同的地方

凍結之前，這份電路的對照是 PSE zkID 的 circom 電路（[`iamreal-tw/zkID` `e95abdf`](https://github.com/iamreal-tw/zkID/tree/e95abdf5800529a2f33c0fad2a2ac3ffeb08cfda)）。下面是當時列的差異；現在的對照方向反過來，見 [`../README.md`](../README.md)。


- **一份證明，不是三份**（ADR-0013）。circom 拆成憑證一份、簽章兩份，用公鑰承諾值連起來；這裡卡片的公鑰在電路裡直接共用，沒有承諾值，也沒有 `pk_blind`。
- **沒有題目的輸入**（ADR-0013）。circom 的簽章電路有一個公開輸入 `challenge`，只用一個恆真的平方式引用它，不限制任何值。這裡拿掉了，題目只透過宣告碼綁定。
- **種類檢查**（ADR-0013）：場合字串的第一個位元組必須是小寫英文字母或 `S`，宣告碼必須是 `S` 以外的大寫英文字母。circom 是同一份簽章電路跑兩次，沒有這項檢查。當時的逐案比對表裡標成 `intended difference`。
- 輸入是原始的憑證內容和長度，SHA-256 的補齊在電路裡做。長度以後的位元組不影響結果，所以電路要求走到的最後一個位元組在長度以內。
- 序號由電路自己讀，不是輸入。
- 卡片簽的字直接是 31 個位元組的輸入，不是補齊後的 1536 個位元組。
- 大數用 120 位元一段（circom 是 121 位元）。
- **卡片金鑰剛好 2048 位元在哪裡檢查。** 兩邊的憑證部分都要求模數的第一個位元組不小於 `0x80`。此外，這裡的簽章部分自己也會拒絕不到 2048 位元的金鑰（函式庫建立金鑰參數時檢查）；circom 的簽章電路不看金鑰長度，靠憑證電路和公鑰承諾值。所以單獨比簽章部分時兩邊不同（單一部分的差異，當時的逐案比對表裡標成 `part-level difference`），整份證明（circom 是三份證明合起來）的結果相同。
- 多兩組私有輸入 `issuer_redc`、`card_redc`，是函式庫算模數乘法用的輔助值。
- 雜湊是 BN254 純量體上的 Poseidon2，所以匿名編號、廢止清冊的樹根都和 circom 的版本不同。
