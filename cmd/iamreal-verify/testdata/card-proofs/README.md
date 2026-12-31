# 用真的證明走完整條路的測試資料

供 `worker/test/records-real.test.ts` 使用。廢止清冊、憑證與金鑰都是合成的，十三次過卡各帶一份 Spartan2 證明。Worker 的測試建置與加了 `iamrealtest` 的 Go 驗證指令接受這兩把發證金鑰。

| 檔案 | 內容 |
|---|---|
| `crl/` | 三份清冊，測試由假的內政部伺服器提供給鏡像 |
| `issuer-G2.der`、`issuer-G3.der` | 兩把測試用發證金鑰的公鑰（SubjectPublicKeyInfo）。同一把金鑰簽卡片的憑證和清冊 |
| `card-proofs.json` | 十三次過卡：後端的時鐘（台灣時間）、題目的 16 個亂數位元組、送出的內容（`POST /api/v1/records` 的請求，帶整份帳號清單）、預期的回應（成功時每個平台的種類，失敗時錯誤代碼） |
| `generate.go` | 產生上面這些檔案的程式 |

## 清冊

| 檔案 | 金鑰 | 清冊編號 | 清冊日期 | 什麼時候出現在假的內政部 |
|---|---|---|---|---|
| `A-G2.crl` | G2 | 2026112005 | 2026-11-20 | 一開始 |
| `B-G3.crl` | G3 | 2026112005 | 2026-11-20 | 一開始 |
| `C-G3.crl` | G3 | 2026112105 | 2026-11-21 | 2026-11-21 第一次過卡前，鏡像再抓一次 |

B 和 C 廢止的序號相同，所以樹根相同。兩張卡片的序號都不在清冊裡。

## 過卡

題目由後端發：測試把後端的亂數來源換成 `card-proofs.json` 裡的 16 個位元組，後端發出的題目就是證明當初用的那一個。

場合是測試的證明紀錄的 `iamreal-test:public:0__________`，平台有 `test-example` 和 `threads`。

| | 時間 | 卡片 | 帳號清單 | 回應 |
|---|---|---|---|---|
| 1 | 2026-11-20 10:00 | G2 的卡 | `threads:alice` | `201` `threads first` |
| 2 | 2026-11-20 10:05 | G3 的卡 | `test-example:a-b`、`threads:alice` | `201` `test-example first, threads first` |
| 3 | 2026-11-20 10:20 | G3 的卡 | `test-example:a-b`、`threads:alice_` | `201` `test-example refresh, threads switch`（`threads` 第 1 次：當天才宣告的帳號當天換掉，也算一次更換） |
| 4 | 2026-11-21 09:00 | G3 的卡 | `test-example:a-b`、`threads:bob` | `201` `test-example refresh, threads switch`（第 2 次） |
| 5 | 2026-11-21 09:30 | G3 的卡 | `test-example:c-d`、`threads:bob` | `201` `test-example switch, threads refresh` |
| 6 | 2026-11-22 09:00 | G3 的卡 | `test-example:c-d`、`threads:carol` | `201` `test-example refresh, threads switch`（第 3 次） |
| 7 | 2026-11-23 09:00 | G3 的卡 | `test-example:c-d`、`threads:dave` | `201` `test-example refresh, threads switch`（第 4 次） |
| 8 | 2026-11-23 10:00 | G2 的卡 | （空的清單） | `201` `threads withdraw` |
| 9 | 2026-11-23 10:30 | G2 的卡 | （空的清單） | `400` `empty`（這張卡片已經沒有帳號） |
| 10 | 2026-11-24 09:30 | G3 的卡 | `test-example:c-d` | `201` `test-example refresh, threads withdraw` |
| 11 | 2026-11-24 11:00 | G3 的卡 | `test-example:c-d`、`threads:dave` | `201` `test-example refresh, threads refresh` |
| 12 | 2026-11-24 11:30 | G3 的卡 | （空的清單） | `201` `test-example withdraw, threads withdraw` |
| 13 | 2026-11-24 12:00 | G3 的卡 | `threads:dave` | `400` `daily_limit`（證明驗得過、紀錄規則接受；後端不寫入一張卡片同一天的第 4 筆，G3 的卡這一天已經寫入 3 筆） |

G2 的卡的清冊 A 是 2026-11-20 的，所以 G2 的過卡都在 11-23 以前（之後後端會回 `crl_stale`）。

第 1 到 7 次用電路表的前兩列（`card_proof_rs2048`、`card_proof_rs4096`），第 8 次起用後兩列（`card_proof_rs2048_v2`、`card_proof_rs4096_v2`）：兩張卡片各自換了電路，匿名編號和名額照舊。

每一次預期 `201`、清單不是空的過卡，測試先送同一份證明配上別的清單：最後一個帳號的名稱改成 `carl`，`400` `proof`；兩個帳號時再送少一個帳號的（`proof`）和順序對調的（`malformed`）。題目仍然可以用，最後送原本的。

## 怎麼產生的

依[共用步驟](../README.md#怎麼產生的)建好電路和瀏覽器證明器，再從程式庫根目錄執行：

```sh
go run ./cmd/iamreal-verify/testdata/card-proofs/generate.go -build "$PWD/card-proof-build"
```

兩份產生器共用 `make-proofs.mjs`。種子固定，題目、開啟值、清冊、公鑰和第 8 到 13 筆證明都能重跑；第 1 到 7 筆證明沿用現有的（見共用步驟）。Go 分別核對每筆紀錄的宣告碼、樹根及格式，完成後才寫入此目錄。加 `-out` 可把第二次的結果寫到另一個目錄比對。
