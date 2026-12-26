# Spartan2 證明驗證指令

用同一把驗證金鑰驗證多份證明，可核對兩個呼叫端對證明與公開輸入的判定。建置時使用鎖檔中的 Spartan2 提交和 bincode 版本。

這支指令用未修改的 Spartan2 和完整的金鑰。Go 的獨立驗證只呼叫它；[邊讀邊算的套件](../spartan-verify-stream/README.md)拿它當對照組逐筆比對。因此它的原始碼不跟著那個套件改，獨立驗證也不改用那個套件。

```sh
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
```

## 呼叫方式

```text
spartan-verify KEY SHA256 PROOF_BYTES PUBLIC_INPUT_COUNT
```

`KEY` 是未壓縮的驗證金鑰。從 [電路表](../../spec/proof-verification.md#circuits-and-proving-system) 取得 `SHA256`、證明的位元組數及公開輸入個數。行程讀入最多 1 GiB 的金鑰位元組，核對 SHA-256 後才從同一份位元組反序列化。載入後在標準輸出寫入一行 `ready`。啟動失敗時會將錯誤寫入標準錯誤，並以非零狀態結束。

每次請求寫入兩個大端序的 32 位元無號整數，依序為證明的位元組數、公開輸入個數。接著寫入證明及 [公開輸入的編碼](../../spec/proof-verification.md#encoding)。每次讀完一個請求，標準輸出會回覆一行 `valid` 或 `invalid`，並立即送出。請等到收到回覆再送下一個請求。標準輸入結束時，行程正常結束。未讀完整的請求會讓行程以非零狀態結束。

## 重跑標準答案

從程式庫根目錄執行。重建需要 [電路工具鏈](../../circuits/card-proof/README.md)。

```sh
verifier/spartan-verify/rebuild-keys.sh "$PWD/card-proof-build"
export IAMREAL_SPARTAN_VECTOR_KEY="$PWD/card-proof-build/2048/verifying.key"
cargo +1.99.1 test --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
```
