# 重建 circom 過卡電路與金鑰

在程式庫根目錄執行下列指令。需要 Git、Python 3.11 以上、rustup、Node.js 26 和可建置 Rust 原生依賴的 C/C++ 工具鏈。macOS 使用 Xcode Command Line Tools。輸出目錄須尚未存在，預留至少 8 GiB 空間；放在程式庫外面（下面用 `$HOME/card-proof-build`），約 2.1 GiB 的金鑰才不會出現在 `git status` 裡。每次執行都重新取得並查核固定版本的原始碼。

```sh
rustup toolchain install 1.99.1 --profile minimal
circuits/card-proof/rebuild.sh "$HOME/card-proof-build"
```

`2048/` 和 `4096/` 各有電路的 R1CS、見證產生器、證明金鑰和驗證金鑰。每一代各跑兩個假卡案例，一條清冊路徑止於其他葉節點，另一條止於空子樹。原生 Spartan2 驗證成功後，指令把驗出的每個公開輸入轉成 32 位元組大端序，依序對照[假卡的標準答案](../../spec/vectors/circuit-inputs-circom.json)。驗證金鑰摘要和證明長度對照[證明驗證規格](../../spec/proof-verification.md)，R1CS、WASM 見證程式與證明金鑰的摘要對照 [artifacts.sha256](artifacts.sha256)。

重跑單一已建好的案例可用同一支原生指令，例如在根目錄執行：

```sh
out="$HOME/card-proof-build"
"$out/tools/zkid/target/release/card-proof" verify 4096 "$out/4096" "$out/4096/leaf"
```

見證由 circom 產生的 WebAssembly 在本機 Node.js 計算。金鑰和證明用 zkID 的 bincode 1.3.3 寫法。證明使用新亂數，重建比對電路、見證程式和兩把金鑰的完整檔案。建置只取用 zkID 上游 yarn.lock 釘住的兩個電路函式庫的 .circom 原始碼。Rust 的兩份鎖檔修訂在 [circom-lock.patch](circom-lock.patch) 和 [zkid-lock.patch](zkid-lock.patch)，每項都有原版與替代版的 checksum。這個指令使用 circom 的見證產生器，因此編譯 zkID 時省去另外三個 C++ 見證產生器的建置。

上面的指令建的是目前的原始碼。[電路表](../../spec/proof-verification.md#circuits-and-proving-system)每一列記的提交，由 `verifier/spartan-verify/rebuild-keys.sh <目錄> --from-commits` 重建並比對（[table-keys.py](table-keys.py)），需要完整的 clone。改這個目錄時要守住三件事，舊的列才建得出來：

- 每個提交的 `rebuild.sh <新目錄> --artifacts-only` 把驗證金鑰寫在 `<新目錄>/*/verifying.key`。之後的版本執行的是舊提交自己的這支指令，這個介面不能改。
- 加列時加在表的最後，取一個新的名稱（名稱不能重複；例如 `card_proof_rs2048_v2`）。circom 的檔名不必跟著改：目前的原始碼建出的驗證金鑰，對照的是同一把發證金鑰的最後一列。
- 新電路的列分兩個提交寫。一個提交沒辦法寫出自己的編號，而它的 `rebuild.sh` 又會拿自己那一版的電路表核對金鑰。所以第一個提交改原始碼、`artifacts.sha256`，並加上新的列，提交那一欄先填 40 個 `0`；第二個提交把那一欄改成第一個提交的編號。兩個提交要用 merge 進 `main`，squash 會讓第一個提交從歷史消失。

`2048/`、`4096/` 裡的見證產生器也用來重播 [circom 標準答案](../README.md#測試)。`CARD_PROOF_BUILD` 指到輸出目錄。
