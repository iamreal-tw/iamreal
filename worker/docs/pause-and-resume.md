## 停止和恢復收過卡

收過卡有兩個開關，任一個是停止就停止收過卡（ADR-0033、ADR-0041，[#105](https://github.com/iamreal-tw/iamreal/issues/105)、[#615](https://github.com/iamreal-tw/iamreal/issues/615)）：

| 開關 | 在哪裡改 | 部署之後 | 留下的紀錄 |
|---|---|---|---|
| **管理後台的開關** | [管理後台](admin.md#管理後台)的 `/admin/card-proofs`，只有維護者能改，service token 不能 | 照舊：狀態存在 Durable Object `CardProofsSwitch`（[`src/card-proofs-switch.ts`](../src/card-proofs-switch.ts)），部署不會改到它 | 每改一次，資料網域的 `card-proof-pauses.jsonl` 多一行 |
| **設定值 `CARD_PROOFS_PAUSED`** | Cloudflare 的儀表板，`"true"` 是平常的停止，`"proof_untrusted"` 是證明本身不再可信，`"false"` 收 | 被 `wrangler.jsonc` 的值蓋掉（下面「部署會把值寫回設定檔的」） | 不寫公開檔；獨立驗證沒有通過時，照舊另外開公開的 issue（ADR-0025） |

兩個開關都停止時，證明本身不再可信優先。管理後台已用平常的原因停止時，可用設定值 `"proof_untrusted"` 變更裝置看到的原因，過卡會持續停止。

平常用管理後台的開關。設定值留著，給管理後台壞掉時用，也給[從證明紀錄重建](rebuild.md#從證明紀錄重建)用：重建只認設定值。

停止的時候，不論是哪一個開關停的：

- `GET /api/v1/config` 回 `"paused": true`。知道原因時也會回 `pause_reason`。過卡的第 1 步在讀卡前依原因顯示文字（`design/copy/card-proof.md`「停止收過卡時」）。第 1 步之後停下時，畫面會說「目前暫停取得和更新島民證明，這次沒有公開任何東西。請晚點再來。」網頁第 2 步的按鈕是「再讀一次卡片」，第 5 步只有「回到開頭」。原因是 `proof_untrusted` 時，第 1 步之後的訊息省略「請晚點再來」
- `POST /api/v1/challenges` 和 `POST /api/v1/records` 回 `503` `paused`（`docs/api/card-proof.md`）。Worker 在問證明紀錄的物件之前就回：題目不發，送出不計次（同一個題目恢復後照樣能送），證明紀錄不多任何一筆。原因是 `proof_untrusted` 時，這兩個介面也會回 `pause_reason`。格式讀不懂的送出照樣是 `400`
- 卡片現況、指紋、每一種訪客頁面、儲存桶裡的檔案（證明紀錄、清冊存檔）照常。每天換日的那一次照常寫（最後一檔、卡片狀態檔、指紋檔的那一行）：證明紀錄的物件不知道停止了，它的 alarm 照常響。清冊鏡像照常
- 設定值無效時，API 回 `500`，Worker 產生的頁面也是（和 `PROOF_LOG_KIND` 一樣，不猜）

這三個介面先看設定值，再問管理後台，除非設定值已經是 `"proof_untrusted"`。設定值是 `"true"` 而問不到管理後台時，`config` 仍然回 `"paused": true`，題目與送出介面仍回 `503` `paused`，都省略 `pause_reason`。設定值沒有停止而問不到管理後台時，物件過載回 `503` `busy`，其他失敗回 `500` `internal`，`where` 是 `card_proofs_switch`。

[從證明紀錄重建](rebuild.md#從證明紀錄重建)只認設定值：只有管理後台的開關停止、設定值是 `"false"` 時，`REBUILD_PROOF_LOG` 不會開始重建。

`test/pause.test.ts` 在本機的 Worker 上核對：用設定值停止時上面每一項；用管理後台停止時 `config`、題目、送出、三種訪客頁面和公開檔；兩個開關各自停止、另一個是收的時候都停止；恢復之後照常收；`web/` 的 `pnpm test:worker` 在無頭的 Chrome 裡按「停止收過卡」和「恢復收過卡」（[`web/test/worker-admin.ts`](../../web/test/worker-admin.ts)）。

### 管理後台的開關和公開檔

`/admin/card-proofs` 列出兩個開關現在的狀態，和改管理後台開關的表單：停止的時候是「恢復收過卡」，收的時候是「停止收過卡」。兩個按鈕都要先寫一句理由，1 到 200 個字元，不能只有空白。理由會公開。停止時另選停止原因，管理後台和 `config` 會顯示這個選擇。

每次改管理後台的開關，Worker 在資料網域的 `card-proof-pauses.jsonl` 加一行（`https://test-data.iamreal.tw/card-proof-pauses.jsonl`，正式網站是 `https://data.iamreal.tw/card-proof-pauses.jsonl`），格式寫在 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)「Public files」：

```
{"time":"2026-11-30T03:12:45Z","action":"pause","reason":"獨立驗證沒有通過，先停下來查。"}
{"time":"2026-11-30T05:40:02Z","action":"resume","reason":"查完了，是設定寫錯。"}
```

- `time` 是改的時間（UTC，到秒），`action` 是 `pause`（停止）或 `resume`（恢復），`reason` 是維護者寫的理由，照原樣寫成 JSON 字串
- **先寫這一行，再改開關。** 寫不進去時，開關維持原狀，頁面寫「公開檔寫不進去，開關沒有改。請再試一次。」（`503`）。每一次改動都有它的一行
- **Worker 只在後面加一行，不改舊的。** Worker 讀出整個檔，在後面加一行，只在檔案和讀到的那一份相同時寫回去（R2 的條件式寫入）；兩次改動依序進行，不會同時寫。儲存桶本身照 ADR-0029 只有 Worker 透過 binding 寫
- 開關已經是那個狀態時（例如已經停止，又按停止），回 `409`，不寫任何一行
- 寫入失敗或逾時，那一行仍可能已經寫進去：Worker 再讀一次檔，最後一行就是剛才要寫的那一行時，照樣改開關。那一行寫進去了、Worker 卻確認不到時（再讀之後才寫進去、再讀也失敗，或寫進去之後開關存不下來），檔裡會有一行開關沒有改的紀錄；維護者再按一次，檔裡就有兩行相同動作的紀錄，後面那一行才是開關改動的時間
- 檔案的 `Cache-Control` 是 `public, max-age=60`，`Content-Type` 是 `application/x-ndjson`
- 從設定值停止，不寫這個檔

**WAF 的限流規則不用加排除。** 這是資料網域最上層的一個檔，不是一個目錄；獨立驗證的工具不會一次下載它很多次，讀它的請求和頁面一樣算進[維護者的說明](rate-limits.md#維護者的說明)「一」的那一條規則就好。

### 怎麼停、怎麼恢復

**從管理後台（平常用這個）：**

1. 登入 `https://test-admin.iamreal.tw/admin/card-proofs`，在「停止收過卡」寫理由，按「停止收過卡」。頁面標題變成「現在停止收過卡」
2. 確認停了：`curl -s https://test.iamreal.tw/api/v1/config` 的 `paused` 是 `true`；`curl -s -X POST https://test.iamreal.tw/api/v1/challenges` 回 `{"error":"paused"}`；`curl -s https://test-data.iamreal.tw/card-proof-pauses.jsonl` 的最後一行是剛剛那一次（最多晚一分鐘出現）
3. 恢復：同一頁寫理由，按「恢復收過卡」，再看一次 `config` 的 `paused` 是 `false`、公開檔多了一行

停止期間照常合併、部署：部署不會改到這個開關。

**管理後台壞掉時，從設定值：**

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test` → Settings → Variables and Secrets，把 `CARD_PROOFS_PAUSED` 改成 `true`（平常的停止）或 `proof_untrusted`（證明本身不再可信），用純文字，按 Deploy。存下去就是 Worker 的一個新版本
2. 確認停了：同上面第 2 步的前兩個指令。打開 `https://test.iamreal.tw/proof`，第 1 步是停止的那一句
3. 恢復：同一個地方改回 `false`，按 Deploy，再看一次 `config` 的 `paused` 是 `false`。管理後台的開關是停止時，仍然停止

**部署會把值寫回設定檔的。** `wrangler deploy` 照 `wrangler.jsonc` 的 `vars` 寫整份設定，儀表板上改的值會被設定檔裡的 `false` 蓋掉（沒有用 `keep_vars`：設定值的來源只有這個檔）。測試網站每一次合併到 `main` 就部署一次（[從 GitHub Actions 部署](deploy-test.md#從-github-actions-部署)），所以用設定值停止的期間有 PR 合併，就會恢復收過卡。用設定值停得久、或停止期間要部署：開一個 PR 把 `wrangler.jsonc` 的 `CARD_PROOFS_PAUSED` 改成對應的停止原因，和要部署的東西一起合併；恢復時同樣開 PR 改回 `"false"`。正式網站從推版本標籤部署時（還沒有），同樣是設定檔的值算數。
