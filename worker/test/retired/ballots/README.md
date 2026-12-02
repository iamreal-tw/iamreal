# 每月票選的選票（票選已經換成水啦）

每月的卡面票選換成對卡面喊水啦（ADR-0042，`spec/like.md`）之後，Go 的指令改成重算水啦（[#796](https://github.com/iamreal-tw/iamreal/issues/796)），這份帶真的證明的選票從 `cmd/iamreal-verify/testdata/ballots/` 搬到這裡。後端還收選票，`test/ballots-real.test.ts` 還讀它；後端改成收水啦時（[#798](https://github.com/iamreal-tw/iamreal/issues/798)），這個目錄連同那個測試一起刪掉。產生它的 `generate-ballots.go` 已經在 #796 刪掉，需要時可以在這個程式庫的 Git 歷史裡找到。

這個目錄是合成的一份全部選票，投票場合是測試的 2026-12（`iamreal-test:faces-2026-12:0___`）：兩張卡片、四張票，每一張都帶真的證明，不是測試網站收到的票。發證金鑰、卡片金鑰和清冊都是當場產生的拋棄式金鑰和合成的資料。

| 檔案 | 內容 |
|---|---|
| `issuer-G2.der`、`issuer-G3.der` | 兩把測試用發證金鑰的公鑰，`test/crls.ts` 的 `ballotIssuers` 讀它們 |
| `crl/` | 清冊存檔：兩份清冊和索引 `index.jsonl` |
| `log/` | 全部選票的目錄：`0000000000000000.jsonl` 和 `result.json` |
| `circuits-commit` | 產生時這個程式庫的提交 |

| 清冊 | 金鑰 | 清冊日期 |
|---|---|---|
| A `G2-2026121005.crl` | G2 | 2026-12-10 |
| B `G3-2026122005.crl` | G3 | 2026-12-20 |

照收到的先後：

| # | 卡片 | 卡面 | 日期 | 樹根 | 結果 |
|---|---|---|---|---|---|
| 1 | X（G2） | `blue-magpie` | 2026-12-10 | A | 有效，之後改票 |
| 2 | Y（G3） | `leopard-cat` | 2026-12-20 | B | 有效 |
| 3 | X | `leopard-cat` | 2026-12-12 | A | 有效，X 算這一張 |
| 4 | Y | `blue-magpie` | 2026-12-25 | B | `root`（B 的日期加 3 天是 12-23），Y 仍然算第 2 張 |

票數：`leopard-cat` 2 票；投過票的卡片有兩張。`result.json` 裡每張卡面的票數（`faces`）和卡片數（`cards`）是 `generate-ballots.go` 寫死的這兩個數字，不是 Go 的指令算出來的；票的張數（`ballots`）和檔案的 SHA-256 是產生器自己算的。檔案裡的票照匿名編號排，所以行的順序和上表不同。
