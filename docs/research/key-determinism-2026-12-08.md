# Spartan2 在同一份測試電路產生的金鑰

2026-12-08 在同一台 arm64 Mac（macOS 27.2.1）上，用 zkID 的 `userSigRS2048` 電路跑兩次 Spartan2 setup。每次從新目錄和新行程開始，各有自己的家目錄和暫存目錄。兩次使用同一支執行檔、相同的 R1CS，Rayon 分別使用 1 和 4 個執行緒。證明金鑰和驗證金鑰各自用 `cmp` 逐位元組比對，兩項都通過。正式電路和其他平台仍須各自重建比對。

| 檔案 | 位元組 | SHA-256（兩次相同） |
|---|---:|---|
| 測試電路 R1CS | 65,462,176 | `a4e72fa313172fad55e7c97cdb02063be85f3d99fda7c34150b1dc2f0c14742e` |
| 證明金鑰 | 74,067,282 | `471d755cd171352159b949f4257eb06f72d2ddcaaac24fb6e0997a42d777cdec` |
| 驗證金鑰 | 74,067,250 | `0f985f2a9864a85b1806c9a8147cd3dc439b71667038c7623c15e8eec5843105` |

## 重現

使用 [zkID 固定版本](https://github.com/ethereum/zkID/tree/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50) 的電路和 `ecdsa-spartan2` 指令（啟用 `user_sig_rs2048`），連結 [Spartan2 固定版本](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8)。實測的 CLI 執行檔 SHA-256 是 `5a8670b45e5cae54c99b5917a9c3db25a4df7e94900fe6162154cc937c5ba916`。[zkID 的 setup](https://github.com/ethereum/zkID/blob/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50/wallet-unit-poc/ecdsa-spartan2/src/setup.rs) 以 bincode 寫出兩把金鑰。

以下變數都填絕對路徑。`ZKID` 指向 zkID 原始碼，`CIRCOM` 指向[固定版本的 circom](https://github.com/iden3/circom/tree/ad44e915a12bb047b05745c2884aad9cc8326bc6)，`INCLUDES` 底下有 `circomlib` 2.0.5 和 `@zk-email/circuits` 6.3.4 的電路。`CLI` 指向編好的 zkID 指令，`WITNESS_LIBS` 指向它在 macOS 載入的動態函式庫目錄。

```sh
set -eu
root=$(mktemp -d)
cd "$root"
"$CIRCOM" "$ZKID/wallet-unit-poc/circom/circuits/main/userSigRS2048.circom" \
  --prime secq256r1 --O2 --r1cs -l "$INCLUDES"
shasum -a 256 userSigRS2048.r1cs

for threads in 1 4; do
  dir="$root/run-$threads"
  input="$dir/circom/build/userSigRS2048/userSigRS2048_js"
  mkdir -p "$input" "$dir/ecdsa-spartan2" "$dir/home" "$dir/tmp"
  cp userSigRS2048.r1cs "$input/"
  (cd "$dir/ecdsa-spartan2" && env -i HOME="$dir/home" TMPDIR="$dir/tmp" \
    PATH=/usr/bin:/bin DYLD_LIBRARY_PATH="$WITNESS_LIBS" RAYON_NUM_THREADS="$threads" \
    "$CLI" user-sig setup)
done

for kind in proving verifying; do
  key="ecdsa-spartan2/keys/user_sig_rs2048_${kind}.key"
  cmp "run-1/$key" "run-4/$key"
  shasum -a 256 "run-1/$key" "run-4/$key"
done
```
