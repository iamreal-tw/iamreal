# 端到端測試的資料

`spartan/` 供 `archive_test.go`、`directory_spartan_test.go`、`e2e_test.go` 使用。三筆紀錄各有一份 Spartan2 證明，憑證與清冊都是合成的。兩把發證金鑰由測試注入。CLI 版用 `iamrealtest` 的 `-test-issuers`。

| 路徑 | 內容 |
|---|---|
| `spartan/archive/` | 三份 DER 清冊與用 Poseidon7 重建的 `index.jsonl` |
| `spartan/issuer-G2.der`、`spartan/issuer-G3.der` | 合成發證金鑰的公鑰，同一把金鑰簽憑證與清冊 |
| `spartan/proof-log.jsonl` | 未遮蔽的三筆紀錄，使用測試場合 `iamreal-test:public:0__________` |
| `spartan/redacted/` | 遮蔽 Threads 帳號後的三筆紀錄、雜湊清單、遮蔽紀錄、指紋與卡片狀態 |
| `card-proofs/` | 給 Worker 的十三案，見[產生方式](card-proofs/README.md#怎麼產生的) |

## 存檔

| 檔案 | 金鑰 | 清冊編號 | `thisUpdate`（UTC） | 清冊日期 | 廢止的序號 |
|---|---|---|---|---|---|
| A `G2-2026111605.crl` | G2 | 2026111605 | 2026-11-15 21:12:06 | 2026-11-16 | 200 個 |
| B `G3-2026112005.crl` | G3 | 2026112005 | 2026-11-19 21:11:40 | 2026-11-20 | 150 個 |
| C `G3-2026112105.crl` | G3 | 2026112105 | 2026-11-20 21:12:15 | 2026-11-21 | 和 B 相同 |

B 和 C 廢止的序號相同，所以樹根相同（兩份清冊之間沒有新的廢止）。清冊用 Go 的 `x509.CreateRevocationList` 簽，結構和內政部的相同：版本 2、sha256WithRSAEncryption（參數 NULL）、`authorityKeyIdentifier` 和 `cRLNumber`、每一筆一個 `reasonCode`。

## 證明紀錄

| `seq` | 電路 | `issuer` | 帳號清單 | 日期 | 樹根 | 承認它的清冊 |
|---|---|---|---|---|---|---|
| 1 | `card_proof_rs2048` | `G2` | `threads:alice` | 2026-11-16 | A | A |
| 2 | `card_proof_rs4096` | `G3` | `test-example:a-b`、`threads:alice` | 2026-11-21 | B（= C） | B、C |
| 3 | `card_proof_rs4096_v2` | `G3` | `threads:alice` | 2026-11-24 | B（= C） | 只有 C（B 的日期加 3 天是 11-23） |

兩張卡片，每把發證金鑰一張，序號都不在清冊裡。第 2、3 筆是同一張卡片，先用 G3 的第一列電路、再用第二列，匿名編號相同。三筆都有效：`threads first`；`test-example first, threads first`；`test-example withdraw, threads refresh`（第 3 筆拿掉 `test-example` 的帳號，保留 Threads 帳號）。拿掉 C 時第 3 筆變成 `root`，拿掉 A 時第 1 筆變成 `root`，拿掉 B 時三筆仍然有效。

## 怎麼產生的

### 有網路時準備

兩段指令都從程式庫根目錄執行。保留同一提交的程式碼、已安裝的 workspace 套件、Go 模組快取，以及下表的產物。重做使用 Node.js 22.23.4、pnpm 10.16.1、Go 1.26.1 與 Rust 1.99.1 的 `wasm32-wasip1` 目標。前置建置還需要 Git、Python 3.11 以上及 C/C++ 工具鏈。建置腳本會下載釘住的 circom、zkID 原始碼及相關套件。 [電路工具鏈與重建步驟](../../../circuits/card-proof/README.md)

| 材料 | 版本與查核方式 |
|---|---|
| Node.js 套件與 Go 模組 | `pnpm-lock.yaml`（含凍結對照 helper 載入時用的 Noir JS 1.0.0），`go.mod` 與 `go.sum` |
| G2、G3 證明金鑰及見證 WASM | `circuits/card-proof/artifacts.sha256`，各代的 `proving.key` 及 `card_proof_rsNNNN.wasm` 都要相符 |
| `witness_calculator.js` | 兩代相同，SHA-256 是 `cc2d37b2cff2a589dd86f8636f1a1dc9fe4a854550b021aa0cea2e235d14e942`，由 `web/scripts/build-wasm.sh` 檢查 |
| 瀏覽器證明器 `browser_proof.wasm` | 同一提交以 `web/scripts/build-wasm.sh` 產生，保留準備時的 `browser_proof.sha256` 供離線核對 |

`$HOME/iamreal-fixture-materials/card-proof` 需要是新目錄。已備有對應提交的產物時，可直接使用該目錄。

```sh
set -eu
materials="$HOME/iamreal-fixture-materials"
mkdir -p "$materials"
pnpm install --frozen-lockfile
go mod download
circuits/card-proof/rebuild.sh "$materials/card-proof" --artifacts-only
web/scripts/build-wasm.sh "$materials/card-proof"
cp web/spartan/browser_proof.wasm "$materials/browser_proof.wasm"
(cd "$materials" && shasum -a 256 browser_proof.wasm > browser_proof.sha256)
```

### 離線重跑及比對

沿用準備好的 checkout、`node_modules` 和 Go 模組快取。以下先核對產物。產生器也會在每代出證前核對見證 WASM 和證明金鑰。兩份產生器各用固定種子產生合成金鑰及題目，並在測試用 WASI 提供每筆紀錄自己的固定亂數。Go 再比對參考樹的樹根與宣告碼。

產生器只用發證金鑰在電路表的最後一列出證。指定前面某一列的紀錄，證明金鑰已經不留，證明沿用這個目錄裡現有的那一份；其餘欄位照樣重算，要和現有的逐位元組相同。這些證明要重新產生時，從該列的提交重建電路，用當時的產生器。

```sh
set -eu
materials="$HOME/iamreal-fixture-materials"
build="$materials/card-proof"
reactor="$materials/browser_proof.wasm"
manifest="$PWD/circuits/card-proof/artifacts.sha256"
export GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off
go mod verify
(cd "$materials" && shasum -a 256 -c browser_proof.sha256)
for bits in 2048 4096; do
  circuit="card_proof_rs$bits"
  (cd "$build/$bits" &&
    awk -v file="$circuit.proving.key" '$2 == file { print $1 "  proving.key" }' "$manifest" |
    shasum -a 256 -c -)
  (cd "$build/$bits/${circuit}_js" &&
    awk -v file="$circuit.wasm" '$2 == file' "$manifest" | shasum -a 256 -c - &&
    printf '%s  %s\n' cc2d37b2cff2a589dd86f8636f1a1dc9fe4a854550b021aa0cea2e235d14e942 witness_calculator.js |
    shasum -a 256 -c -)
done

out=$(mktemp -d)
go run ./cmd/iamreal-verify/testdata/generate.go \
  -build "$build" -reactor "$reactor" -out "$out/go"
go run ./cmd/iamreal-verify/testdata/card-proofs/generate.go \
  -build "$build" -reactor "$reactor" -out "$out/worker"
diff -r cmd/iamreal-verify/testdata/spartan "$out/go"
diff -r -x README.md -x generate.go cmd/iamreal-verify/testdata/card-proofs "$out/worker"
```

兩個 `diff` 都應空白並以狀態 0 結束。
