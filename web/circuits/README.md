# web/circuits/：凍結的 Noir 對照電路

這兩份檔案供 `circuits/noir/rebuild.sh` 核對凍結的 G2、G3 電路。現行網頁的見證計算器和 Spartan2 證明器由 `web/scripts/build-wasm.sh` 建置。[網頁的建置與測試](../docs/run-and-test.md)

- **提交的檔案只留三個欄位：`noir_version`、`abi`、`bytecode`。**
- **`bytecode` 就是電路本身**（ACIR，gzip 後 base64）。任何人都可以從它讀出電路檢查什麼、怎麼檢查；公開這兩個檔案就公開了電路做的事。
- **電路的原始碼在 `circuits/noir/`。** 重編後只保留上述三個欄位，就得到可和這裡逐位元組比對的檔案（下面「來源」）。

| 檔案 | `issuer` | SHA-256（這裡的檔案） | 驗證金鑰的 SHA-256 |
|---|---|---|---|
| `card_proof_rs2048.json` | `G2` | `8bd668a500df0109111e91ecac6c14554d2d9875b13cf8b9edf7bc194bf73de5` | `816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8` |
| `card_proof_rs4096.json` | `G3` | `9ee2aa5001acf3b7f78c09d8a7d1d68e13948073b7fcadea6fc6ab0596a6705a` | `bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2` |

這兩份對照電路的驗證金鑰存於 `verifier/vk/`。電路和金鑰的 SHA-256 也記在 `circuits/noir/frozen.sha256`。

## 來源

- 在 `circuits/noir/` 用 `nargo` 1.0.0（`noirc` 1.0.0+275d3ab1a5c916c6ea73e8d6b943f685f574500c）重編。當初編的是先前的私有程式庫的 `497b610c64a3e598ccc769f39e886d1d5ca889ed`，搬進 `circuits/` 時原始碼相同（ADR-0038）。
- `nargo compile` 寫出的檔案也包含 `file_map`（完整原始碼及編譯機器上的路徑）、`debug_symbols` 和 `hash`。如需手動核對 G2 的檔案，可從 `web/` 執行，將 `/path/to/noir/target` 換成 `nargo compile` 的輸出目錄。

  ```sh
  scratch=$(mktemp -d)
  node scripts/strip-circuit.mjs /path/to/noir/target/card_proof_rs2048.json "$scratch/card_proof_rs2048.json"
  cmp "$scratch/card_proof_rs2048.json" circuits/card_proof_rs2048.json
  ```

  `hash` 是超過 2^53 的整數，JavaScript 的 `JSON.parse` 讀不準，也一起拿掉。`bytecode` 和 `abi` 沒有改。
- 重建並比對時，先照[凍結電路的重建說明](../../circuits/noir/README.md#重建並比對)切到保留工具鏈的歷史提交，再從該工作樹的根目錄執行

  ```
  pnpm install --frozen-lockfile
  circuits/noir/rebuild.sh
  ```

  指令核對釘住的 `nargo` 和 `bb` 的 SHA-256，再重編兩份電路和驗證金鑰。重編的電路與這裡的檔案逐位元組比對，驗證金鑰與 `verifier/vk/` 逐位元組比對。雜湊也會對照 `circuits/noir/frozen.sha256`。對不上的會印出檔名和兩份 SHA-256，結束碼非零。[凍結電路的重建指令](../../circuits/noir/rebuild.sh)

## 怎麼核對

從 `web/` 執行。

1. 核對檔案的 SHA-256 是否等於上表第三欄。

   ```
   shasum -a 256 circuits/*.json
   ```

2. 用 `bb` 6.0.0 從這裡的檔案寫出凍結電路的驗證金鑰，再核對上表第四欄的 SHA-256。

   ```
   bb write_vk -b circuits/card_proof_rs4096.json -o /tmp/vk4096 -t noir-recursive
   shasum -a 256 /tmp/vk4096/vk
   ```

   第 2 步說明這份 `bytecode` 就是驗證金鑰對應的電路：用別的電路算的證明，在這把金鑰下驗不過。兩份都核對過（2026-11-16）。
