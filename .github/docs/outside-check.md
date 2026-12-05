## 從外面定時檢查（#53）

`watch-test.yml` 每小時跑一次 [`worker/test/outside-check.ts`](../../worker/test/outside-check.ts)，只對 `test.iamreal.tw` 和 `test-data.iamreal.tw` 送 `GET`（#413「通知」）。任何一項不對，工作就失敗：

| 檢查 | 不對的時候 |
|---|---|
| `GET /api/v1/config` 回 `200`，有平台表 | 後端沒有回應 |
| 首頁 `GET /` 回 `200` | 頁面打不開 |
| 資料網域的 `proof-log/fingerprints.jsonl` 最後一行的日期是今天（台灣） | 今天的證明紀錄沒有公布 |
| 清冊存檔的索引裡，G2、G3 最新的可用清冊，日期不早於昨天 | 鏡像停了，或內政部的清冊沒有更新 |
| 資料網域有今天的卡片狀態檔 `proof-log/card-state/<日期>.jsonl` | 同上，今天沒有公布 |
| 資料網域的 `connection-log/oldest.json` 讀得懂，`checked` 在 2 小時內，`oldest` 是 `null` 或不早於今天（UTC）的 33 天前（#20；2026-11-27 打開，見下面） | 後端沒有在看連線紀錄，或有超過期限還沒刪的 |
| 資料網域的 `count-events/oldest.json`，同一種讀法、同樣的門檻（#54；2026-11-27 打開） | 後端沒有在看使用統計的明細，或有超過期限還沒刪的 |
| 資料網域的 `count-totals/oldest.json`，同一種讀法，`checked` 在 2 小時內，`oldest` 是測試網站第一天加總的日期 2026-11-26（#435；2026-11-27 打開） | 後端沒有在看使用統計的加總，或最早一天的加總被刪了 |
| 資料網域的 `feedback/oldest.json`，同一種讀法，`checked` 在 2 小時內，`oldest` 是 `null` 或不早於今天（UTC）的 92 天前（#610；2026-11-29 打開，見下面） | 後端沒有在看回饋，或有超過 90 天還沒刪的 |

門檻和時間：

- **每小時一次，第 17 分。** 不在整點，是因為 GitHub 寫了整點是高負載的時候，排程可能被延後，負載夠高時「some queued jobs may be dropped」（[Events that trigger workflows, `schedule`](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule)，2026-11-26 讀）。
- **公布有一小時的寬限。** 每天的公布在台灣時間午夜，第一個小時每分鐘重試（[每天換日公布證明紀錄](../../worker/docs/submit-record.md#每天換日公布證明紀錄)）。所以台灣時間 01:00 以前，昨天那一行、昨天的卡片狀態檔也算過。
- **測試的證明紀錄剛清空時不算失敗。** 清空的那一天起兩天內，還沒有指紋檔和卡片狀態檔也算過，日期讀 `worker/wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON`，和 `worker/test/site-check.ts` 相同。
- **清冊的門檻是一天。** 內政部大約每六小時發一份（2026-11-26 看測試網站的索引：每天 05、10、17、23 時左右各一份）。裝置在清冊超過 3 天時停下（`config` 的 `crl_max_age_days`），所以這一項比過卡停下早一天以上失敗。

印出來的、通知裡的，只有每一項的名稱，不對的那一項加上狀態碼或日期。沒有連線紀錄的內容，也沒有 IP 位址。

在本機對 `worker/test/` 的 Worker 跑，每一種狀況各自失敗，是 `worker/test/outside-check.test.ts`。對線上的測試網站手動跑：

```sh
cd worker
node --experimental-strip-types test/outside-check.ts
```

**連線紀錄那一項（#20）和使用統計那一項（#54）2026-11-27 打開了。** 使用統計那一項和連線紀錄的做法相同：後端每小時看使用統計明細最舊一檔的日期，寫成 `count-events/oldest.json`。下面講連線紀錄的幾點，使用統計都一樣。

- 後端每小時看一次最舊的連線紀錄，把結果寫成資料網域上的 `connection-log/oldest.json`：`{"checked":"<UTC 的時間>","oldest":"<UTC 的日期>"}`，一筆都沒有時 `oldest` 是 `null`。
- 這個檢查只讀那一個公開的檔，不讀儲存桶，不握讀 R2 的權杖。
- 33 天的來歷：31 天，加 R2 的生命週期規則最多晚一天刪，再留一天。
- #20、#54 部署之後，這兩個檔出現在測試網站上（2026-11-27 讀到的都是 `{"checked":"2026-11-26T18:00:13.633Z","oldest":null}`），`worker/test/outside-check.ts` 的 `CONNECTION_LOG_CHECKED`、`COUNT_EVENTS_CHECKED` 改成 `true`。檔不在、後端超過 2 小時沒看、最舊的超過 33 天，都算失敗。

**加總那一項（#435）2026-11-27 也打開了。** 加總永久保存，最早一天不會變：後端每小時看 `count-totals/day/` 最早一天的日期，寫成 `count-totals/oldest.json`（同一種格式）；檢查比對的是 `worker/test/outside-check.ts` 的 `COUNT_TOTALS_FIRST`。#435 部署之後，測試網站有了第一天的加總（2026-11-27 讀到的是 `{"checked":"2026-11-27T04:00:12.946Z","oldest":"2026-11-26"}`），`COUNT_TOTALS_FIRST` 填上 `2026-11-26`。日期變晚就是到期規則刪了它；檔不在、後端超過 2 小時沒看，也算失敗。

**回饋那一項（#610）2026-11-29 打開了。** 回饋在同一個不公開的儲存桶，前綴 `feedback/`，留 90 天（ADR-0041）：後端每小時看最舊一份回饋的日期，寫成 `feedback/oldest.json`（同一種格式）。92 天的來歷和連線紀錄的 33 天相同：90 天，加 R2 最多晚一天刪，再留一天。#610 部署之後，這個檔出現在測試網站上（2026-11-29 讀到的是 `{"checked":"2026-11-29T06:00:13.099Z","oldest":"2026-11-29"}`），`FEEDBACK_CHECKED` 改成 `true`。檔不在、後端超過 2 小時沒看、最舊的超過 92 天，都算失敗。

還沒做的：正式網站。有了之後加上同樣的檢查。

### 通知信寄給誰

工作失敗時，GitHub 寄通知信。這是上線前唯一的通知管道：後端不握送通知的金鑰，不接其他服務（#413「通知」）。

GitHub 的兩頁文件說法不同（2026-11-26 讀）：

- [Events that trigger workflows](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule)：「Notifications for scheduled workflows are sent to the user who last modified the cron syntax in the workflow file.」
- [Notifications for workflow runs](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)：「Notifications for scheduled workflows are sent to the user who initially created the workflow. If a different user updates the cron syntax in the workflow file, subsequent notifications will be sent to that user instead.」同一頁還寫：「If a scheduled workflow is disabled and then re-enabled, notifications will be sent to the user who re-enabled the workflow rather than the user who last modified the cron syntax.」

在這個程式庫，兩種說法都可能不是維護者。推到 `main` 的是合併佇列：2026-11-26 看 `cache.yml` 由推送觸發的 run，`actor` 和 `triggering_actor` 都是 `github-merge-queue[bot]`，合併提交的作者是維護者。文件沒有說「建立」「最後改 `cron` 的人」指推送的人還是提交的作者，所以信可能寄給這個 bot，也就是沒有人收。

**所以合併之後，維護者要在 Actions 的頁面把 `watch-test` 和 `reverify` 各停用、再啟用一次。** 照上面第二頁的最後一句，之後的通知寄給重新啟用的人。之後有人改了 `cron` 那一行，或再停用、啟用過，收信的人可能又換掉，要再做一次。

收不收得到信，看收信的人自己在 GitHub 的設定：Settings → Notifications → System → Actions，選 Email，並勾「Only notify for failed workflows」（[Configuring notifications for GitHub Actions](https://docs.github.com/en/subscriptions-and-notifications/how-tos/managing-github-actions-notifications)）。手動觸發的工作，信寄給按下觸發的人。

### 已知的缺口

**排程自己沒有跑的時候，沒有人會發現。** 上線前不解（#413）：

- 整點附近的排程可能被延後或丟掉（上面的出處）。
- 公開的程式庫 60 天沒有活動，排程的工作流程會被自動停用：「In a public repository, scheduled workflows are automatically disabled when no repository activity has occurred in 60 days.」（同上）。文件沒有寫停用時會不會通知誰。
- 之後要補時，加一個外部的監測，不用改上面的做法。
