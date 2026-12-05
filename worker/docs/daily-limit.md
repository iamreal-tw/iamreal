## 一天的上限

一張卡片一天最多寫入幾筆（[送出一筆](submit-record.md#送出一筆)的 `daily_limit`）是後端的政策，不是紀錄規則（ADR-0018）。正式網站的上限是 3，寫在 `src/settings.ts` 的 `PRODUCTION_DAILY_LIMIT`，不是設定值：儀表板上沒有任何值改得了它，正式網站也不讀 `TEST_DAILY_LIMIT`。測試網站的上限是 Worker 的設定值 `TEST_DAILY_LIMIT`，`wrangler.jsonc` 裡是 `20`：一張卡片一天可以過卡 20 次，過了正式網站的 3 次之後還能繼續測（[#602](https://github.com/iamreal-tw/iamreal/issues/602)）。

- `card-state` 回的 `daily_limit`、送出時擋下的 `daily_limit`、常見問題「帳號填錯、想改帳號、想停用島民證明怎麼辦？」寫的次數（`design/copy/test-site.md`「一天最多過卡幾次」），都是這個值
- 值不是 1 到 100、只寫數字不補零（`20` 可以，`020`、` 20`、`+20` 不行），或沒有這個值時，API 回 `500`，Worker 產生的頁面也是，證明紀錄的物件也不啟動（和 `CARD_PROOFS_PAUSED` 的值讀不懂時一樣，不猜）。最多 100，是因為島民證明的頁面一次讀一張卡片的全部紀錄（[設定檔](config-file.md#設定檔)「現在可以接受的理由」）
- Worker 和證明紀錄的物件各自讀這個值：在儀表板存下去就是 Worker 的一個新版本，物件下一次啟動時帶著新的值，和 `REBUILD_PROOF_LOG` 相同
- 超過上限寫入的紀錄照紀錄規則仍然有效，獨立驗證也不看這個數字，所以改這個值不用動證明紀錄、規格和清空的步驟
- `test/records.test.ts` 在本機的 Worker 上核對 20、1、讀不懂的值，以及正式的證明紀錄不論這個值是什麼都是 3；`test/site-pages.test.ts` 核對常見問題的那一句
- 網頁、Android、iOS 的測試用的後端（`web/test/e2e/worker-site.ts`）把它設成 3，那些測試是照 3 寫的

### 要測「今天已經過卡」停下之後的畫面

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test` → Settings → Variables and Secrets，把 `TEST_DAILY_LIMIT` 改成 `1`（純文字），按 Deploy
2. 確認改了：`curl -s https://test.iamreal.tw/faq | grep -o '同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 [0-9]* 次。'` 印出「同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 1 次。」
3. 用真卡片在手機上過卡一次，同一天再過卡一次：第二次到第 4 步就停在「今天已經過卡」那一頁（`design/copy/card-proof.md`），走過它的「重新放上連結」和「回到開頭」。畫面上的次數在 [#603](https://github.com/iamreal-tw/iamreal/issues/603) 改好之前照舊寫「3 次」
4. 測完同一個地方改回 `20`，按 Deploy，再跑一次第 2 步的指令，印出「同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 20 次。」

改成 `1` 的這段時間，其他測試的人也是過卡一次就停。

**部署時寫回的是設定檔裡的值。** 和 `CARD_PROOFS_PAUSED` 一樣，`wrangler deploy` 照 `wrangler.jsonc` 的 `vars` 寫整份設定，儀表板上改的 `1` 會被設定檔裡的 `20` 蓋掉。測試期間有 PR 合併到 `main`，測試網站就回到 20；還要測的話再改一次。這沒有害處：蓋回去的是平常的值，超過 1 筆的紀錄照樣有效。
