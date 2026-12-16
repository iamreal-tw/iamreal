# circuits/noir/：凍結的 Noir 過卡電路

先前上線用的過卡電路，用 Noir 寫，用 Barretenberg 的 UltraHonk 算證明和驗證。發證金鑰有 2048 和 4096 位元兩種，各編一份電路。切換到 circom 時的[逐案比對結果](../results/equivalence.md)與[標準答案轉換紀錄](../results/circom-regression-migration.md)保留供查閱。

**凍結在提交 [`f0d17103bd06c56aa02406ec5eecf66c88a89531`](https://github.com/iamreal-tw/iamreal/tree/f0d17103bd06c56aa02406ec5eecf66c88a89531/circuits/noir)**：那個提交把電路原樣搬進這個目錄，連同釘住的 `nargo` 1.0.0、`bb` 6.0.0 和函式庫。之後電路的原始碼、`nargo` 和 `bb` 的版本、函式庫都不再改；改了，下面「重建並比對」的雜湊就對不上。之後只改了圍繞的腳本和說明（路徑、和凍結時的雜湊比對）。

這個目錄讓人檢查兩件事：

1. **對照的電路檢查了什麼**：讀 `lib/` 的原始碼，對照下面「電路檢查哪些事」。
2. **凍結的電路可以重建**：從下方的歷史提交執行 `./rebuild.sh`，核對電路檔和驗證金鑰的 SHA-256。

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
| `bb` | 6.0.0 | `@aztec-foundation/bb.js` 6.0.0 附的原生執行檔；`find-bb.sh` 照 `bb.sha256` 核對 |
| `@noir-lang/noir_js` | 1.0.0 | 歷史提交的 JavaScript 測試用 |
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

要重建或重跑 Noir 測試，請從[轉換前的提交](https://github.com/iamreal-tw/iamreal/tree/a6fc7414d1e010fd2c87c3a92d66f1bfd441a42c/circuits/noir#重建並比對)另開工作樹，照該提交的指令和 lockfile 執行。凍結的雜湊在 [frozen.sha256](frozen.sha256)，反事實測試的執行結果在 [counterfactual.md](../results/counterfactual.md)。

## 和 PSE 的 circom 電路不同的地方

凍結之前，這份電路的對照是 PSE zkID 的 circom 電路（[`iamreal-tw/zkID` `e95abdf`](https://github.com/iamreal-tw/zkID/tree/e95abdf5800529a2f33c0fad2a2ac3ffeb08cfda)）。下面是當時列的差異；切換時與本專案 circom 過卡電路的比對結果見[逐案比對表](../results/equivalence.md)。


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
