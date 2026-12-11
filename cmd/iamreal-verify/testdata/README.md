# 端到端測試的資料

§spartan/§ 供 §archive_test.go§、§directory_spartan_test.go§、§e2e_test.go§ 使用。三筆紀錄各有一份 Spartan2 證明，憑證與清冊都是合成的。兩把發證金鑰由測試注入。CLI 版用 §iamrealtest§ 的 §-test-issuers§。

| 路徑 | 內容 |
|---|---|
| §spartan/archive/§ | 三份 DER 清冊與用 Poseidon7 重建的 §index.jsonl§ |
| §spartan/issuer-G2.der§、§spartan/issuer-G3.der§ | 合成發證金鑰的公鑰，同一把金鑰簽憑證與清冊 |
| §spartan/proof-log.jsonl§ | 未遮蔽的三筆紀錄，使用測試場合 §iamreal-test:public:0__________§ |
| §spartan/redacted/§ | 遮蔽 Threads 帳號後的三筆紀錄、雜湊清單、遮蔽紀錄、指紋與卡片狀態 |
| §archive/§、§proof-log.jsonl§、§redacted/§、根目錄的 §issuer-*.der§ 與 §circuits-commit§ | 凍結的 Noir 夾具，供仍帶 §iamrealnoir§ 的測試使用 |
| §card-proofs/§ | 給 Worker 的十三案，見[產生方式](card-proofs/README.md#怎麼產生的) |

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
| 3 | `card_proof_rs4096` | `G3` | `threads:alice` | 2026-11-24 | B（= C） | 只有 C（B 的日期加 3 天是 11-23） |

兩張卡片，每把發證金鑰一張，序號都不在清冊裡。三筆都有效：`threads first`；`test-example first, threads first`；`test-example withdraw, threads refresh`（第 3 筆的清單沒有 `test-example` 的帳號，就是收回它）。拿掉 C 時第 3 筆變成 `root`，拿掉 A 時第 1 筆變成 `root`，拿掉 B 時三筆仍然有效。

## 怎麼產生的

在程式庫根目錄，用同一提交的電路和瀏覽器證明器。需要依 `circuits/card-proof/README.md` 準備釘住的工具，以及依 `web/scripts/build-wasm.sh` 準備 WASI 目標。`card-proof-build` 必須是新的目錄，已有經過核對的建置時可直接帶入。

```sh
pnpm install --frozen-lockfile
circuits/card-proof/rebuild.sh "$PWD/card-proof-build" --artifacts-only
web/scripts/build-wasm.sh "$PWD/card-proof-build"
go run ./cmd/iamreal-verify/testdata/generate.go -build "$PWD/card-proof-build"
```

`generate.go` 以固定種子產生公開的合成金鑰及題目。`make-proofs.mjs` 使用釘住雜湊的見證與證明金鑰，將每筆紀錄各自的固定亂數交給測試用 WASI。Go 會核對參考樹的樹根與宣告碼。重跑相同工具和原始碼會得到逐位元組相同的檔案。可加 `-out` 指定另一個輸出目錄再比對。
