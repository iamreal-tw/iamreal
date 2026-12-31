## 停止和恢復收過卡

收過卡有兩個開關，任一個是停止就停止收過卡（ADR-0033、ADR-0041，[#105](https://github.com/iamreal-tw/iamreal/issues/105)、[#615](https://github.com/iamreal-tw/iamreal/issues/615)）：

| 開關 | 在哪裡改 | 部署之後 | 留下的紀錄 |
|---|---|---|---|
| **管理後台的開關** | [管理後台](admin.md#管理後台)的 `/admin/card-proofs`，只有維護者能改，service token 不能 | 照舊：狀態存在 Durable Object `CardProofsSwitch`（[`src/card-proofs-switch.ts`](../src/card-proofs-switch.ts)），部署不會改到它 | 每改一次，資料網域的 `card-proof-pauses.jsonl` 多一行 |
| **設定值 `CARD_PROOFS_PAUSED`** | Cloudflare 的儀表板，`"true"` 是平常的停止，`"proof_untrusted"` 是證明本身不再可信，`"false"` 收 | 被 `wrangler.jsonc` 的值蓋掉（下面「部署會把值寫回設定檔的」） | 不寫公開檔；獨立驗證沒有通過時，照舊另外開公開的 issue（ADR-0025） |

兩個開關都停止時，證明本身不再可信優先。若改了管理後台的停止原因，裝置仍顯示證明本身不再可信，先確認設定值是否為 `"proof_untrusted"`。

平常用管理後台的開關。設定值留著，給管理後台壞掉時用，也給[從證明紀錄重建](rebuild.md#從證明紀錄重建)用：重建只認設定值。

停止的時候每個介面和頁面回什麼，在 [`src/api.ts`](../src/api.ts) 的 `cardProofPauseReason` 和 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)，測試在 [`test/pause.test.ts`](../test/pause.test.ts)。

[從證明紀錄重建](rebuild.md#從證明紀錄重建)只認設定值：只有管理後台的開關停止、設定值是 `"false"` 時，`REBUILD_PROOF_LOG` 不會開始重建。

### 管理後台的開關和公開檔

停止、恢復或更改停止原因時，先寫一句可以公開的理由。可在測試網站的 `https://test-data.iamreal.tw/card-proof-pauses.jsonl` 確認紀錄，正式網站用 `https://data.iamreal.tw/card-proof-pauses.jsonl`。格式見 [Public files](../../docs/api/card-proof/public-files.md)，程式見 [`src/card-proofs-switch.ts`](../src/card-proofs-switch.ts) 和 [`src/append-line.ts`](../src/append-line.ts)。

- 寫入失敗或逾時，那一行仍可能已經寫進去：Worker 再讀一次檔，最後一行就是剛才要寫的那一行時，照樣改開關。那一行寫進去了、Worker 卻確認不到時（再讀之後才寫進去、再讀也失敗，或寫進去之後開關存不下來），檔裡會有一行開關沒有改的紀錄；維護者重試可能留下兩行相同操作的紀錄。更改停止原因時，用 `from` 和 `to` 辨認兩行是否記的是同一次更改的方向

**WAF 的限流規則不用加排除。** 這是資料網域最上層的一個檔，不是一個目錄；獨立驗證的工具不會一次下載它很多次，讀它的請求和頁面一樣算進[維護者的說明](rate-limits.md#維護者的說明)「一」的那一條規則就好。

調整操作步驟、介面或公開檔的呈現，只要仍符合 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md#停止和恢復收過卡)，改這裡和對應的程式、測試。要讓部署蓋掉後台開關、任一開關設為停止仍能收過卡，或停止、恢復或更改停止原因時少留公開的一行，先改 ADR。

### 怎麼停止、更改停止原因和恢復

以下寫測試網站的網址。正式網站做法相同，換成這些：

| | 測試網站 | 正式網站 |
|---|---|---|
| 管理後台 | `test-admin.iamreal.tw` | `admin.iamreal.tw` |
| 網站 | `test.iamreal.tw` | `iamreal.tw` |
| 公開檔 | `test-data.iamreal.tw` | `data.iamreal.tw` |
| 儀表板的 Worker | `iamreal-test` | `iamreal` |

**從管理後台（平常用這個）：**

1. 登入 `https://test-admin.iamreal.tw/admin/card-proofs`，核對環境、兩個開關和實際狀態。在「停止收過卡」選停止原因，填寫公開理由，按「核對停止收過卡」。讀過理由和變更後的實際狀態，再按「確認停止收過卡」。送出後回到過卡頁，重新讀取兩個開關
2. 確認停了。執行 `curl -s https://test.iamreal.tw/api/v1/config`，確認 `paused` 是 `true`。執行 `curl -s -X POST https://test.iamreal.tw/api/v1/challenges`，確認回應的 `error` 是 `paused`。用 `curl -s https://test-data.iamreal.tw/card-proof-pauses.jsonl` 查最後一行（最多晚一分鐘出現）
3. 要更改停止原因，在同一頁的「更改停止原因」選另一種，填寫公開理由，按「核對更改停止原因」。核對改前和改後的原因，按「確認更改停止原因」。照第 2 步確認仍然停止、`config` 的 `pause_reason` 符合兩個開關合起來的結果，公開檔多了一行 `change_reason`。只有設定值停止時，管理後台沒有可以更改的停止原因
4. 要恢復，填寫公開理由，按「核對恢復收過卡」。讀過另一個開關的狀態，按「確認恢復收過卡」。設定值也已恢復時，`config` 的 `paused` 會是 `false`。確認公開檔多了一行

若沒有收到結果，重新開啟過卡頁，按「重新查詢開關」和「查看公開紀錄」。公開檔可能晚一分鐘更新，也可能有開關沒有變動的紀錄。先核對兩個開關與訪客端的實際狀態，再決定是否重新操作。請勿重新整理送出表單的頁面，以免重送。

停止期間照常合併、部署：部署不會改到這個開關。

**管理後台壞掉時，從設定值：**

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test` → Settings → Variables and Secrets，把 `CARD_PROOFS_PAUSED` 改成 `true`（平常的停止）或 `proof_untrusted`（證明本身不再可信），用純文字，按 Deploy。存下去就是 Worker 的一個新版本
2. 確認停了：同上面第 2 步的前兩個指令。打開 `https://test.iamreal.tw/proof`，第 1 步是停止的那一句
3. 恢復：同一個地方改回 `false`，按 Deploy，再看一次 `config` 的 `paused` 是 `false`。管理後台的開關是停止時，仍然停止

**部署會把值寫回設定檔的。** `wrangler deploy` 照 `wrangler.jsonc` 的 `vars` 寫整份設定，儀表板上改的值會被設定檔裡的 `false` 蓋掉（沒有用 `keep_vars`：設定值的來源只有這個檔）。測試網站每一次合併到 `main` 就部署一次（[從 GitHub Actions 部署](deploy-test.md#從-github-actions-部署)），所以用設定值停止的期間有 PR 合併，就會恢復收過卡。用設定值停得久、或停止期間要部署：開一個 PR 把 `wrangler.jsonc` 的 `CARD_PROOFS_PAUSED` 改成對應的停止原因，和要部署的東西一起合併；恢復時同樣開 PR 改回 `"false"`。正式網站從推版本標籤部署時，同樣是設定檔的值算數。
