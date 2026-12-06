## 設定檔

[`wrangler.jsonc`](../wrangler.jsonc)。每一個設定值和它的讀法在那個檔和 [`src/settings.ts`](../src/settings.ts)，測試在 [`test/environments.test.ts`](../test/environments.test.ts)。

- `workers_dev`、`preview_urls`：不開 `workers.dev` 的網址，只走自訂網域 `test.iamreal.tw`、app 網域 `test-app.iamreal.tw` 和管理後台的網域 `test-admin.iamreal.tw`。自訂網域在儀表板上設，不在這裡（ADR-0029）
- `durable_objects` 的 `CARD_PROOFS_SWITCH`：這個開關的狀態不存放在證明紀錄的物件裡：清空測試的證明紀錄會換物件的名稱，開關的狀態不能跟著消失
- `vars.PROOF_LOG_OBJECT_NAME`：清空測試的證明紀錄時換成下一個號碼，用過的名稱不再用（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）；維持 `test-` 開頭（[證明紀錄和物件的名稱要對得上](challenge-card-state-settings.md#證明紀錄和物件的名稱要對得上)）
- `vars.TEST_PROOF_LOG_CLEARED_ON`：第一次清空是 2026-11-21（紀錄規則的版本從 1 加到 2，[#120](https://github.com/iamreal-tw/iamreal/issues/120)）；第二次是 2026-11-23（Durable Object 的類別改名，migration `v2` 刪掉舊的類別，[#277](https://github.com/iamreal-tw/iamreal/issues/277)）；第三次是 2026-11-27（紀錄規則的版本從 2 加到 3，拿掉當天的更正，[#509](https://github.com/iamreal-tw/iamreal/issues/509)）；在那之前寫的是測試網站第一次部署的日期 2026-11-19。清空時和 `PROOF_LOG_OBJECT_NAME` 一起改（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）
- `vars.TEST_DAILY_LIMIT`、`vars.CARD_PROOFS_PAUSED`、`vars.REBUILD_PROOF_LOG`：維護者在儀表板改；下一次部署寫回設定檔的值（[一天的上限](daily-limit.md#一天的上限)、[停止和恢復收過卡](pause-and-resume.md#停止和恢復收過卡)、[從證明紀錄重建](rebuild.md#從證明紀錄重建)）

- `OWNER_SETTINGS_POST_URL` 可由維護者在 Worker 儀表板設定。填入 `@iamreal.tw` 設定用貼文的完整 HTTPS 網址，去掉查詢參數，例如 `https://www.threads.com/@iamreal.tw/post/貼文代號`。未填或格式不符時，頁面只提供意見回饋表單。重新部署會以設定檔為準，若網址只填在儀表板，需在部署後重新設定。Worker 不向該網址發送請求。

**`limits.cpu_ms` 是 `300000`，寫在最上層。** 一次呼叫最多用多少 CPU 時間：300,000 毫秒是能設的最大值，沒有設是 30 秒（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「CPU time」，2026-11-20 讀的），一棵樹都建不完（[Cloudflare 上第一次建樹](schedule.md#cloudflare-上第一次建樹)）。

- **為什麼在最上層**：鏡像的一輪照這個數字留餘裕（`src/round-budget.ts` 的 `ROUND_CPU_MS`），那是程式裡的常數，每個環境都一樣。wrangler 4.160.1 讀設定時，`limits` 是環境沒寫就沿用最上層的那一種欄位（`wrangler-dist/cli.js` 的 `normalizeAndValidateLimits` 呼叫 `inheritable`：先拿環境自己的，沒有才拿最上層的），所以之後加的環境不用再寫一次就有。
- **它不只管排程。** 這是每一次呼叫的上限：每個 HTTP 請求一樣是 300,000 毫秒；證明紀錄的 Durable Object 也是，它的每次呼叫和 alarm 用同一個設定（[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)：「Durable Objects are Worker scripts, and have the same per invocation CPU limits as any Workers do」，2026-11-20 讀的）。所以一個請求能讓後端算多久，現在是程式擋，不是這個上限擋。
- **現在可以接受的理由**：請求的內容最多讀 64 KiB（`src/api.ts` 的 `MAX_BODY_BYTES`），超過就拒絕；五個介面做的事和內容的大小無關或只和這 64 KiB 有關。送出一筆（[送出一筆](submit-record.md#送出一筆)）每次驗一筆證明，工作量是固定的，本機約 15 ms（[量到的](proof-verification.md#量到的)），而且一個題目最多驗 5 次。Durable Object 裡沒有照請求內容放大的計算：寫入一筆和頁面的每個查詢各走索引；一個短編號對到的卡片通常只有一張，島民證明要讀的是那張卡片的全部紀錄，一張卡片一天最多 3 筆（測試網站照 `TEST_DAILY_LIMIT`，最多 100 筆）。頁面只收 `GET`，不讀請求的內容。之後加的介面要守住這一點：有哪個請求能讓後端算上幾秒，這個上限就不再是它的保護。

之後加正式環境，是在 `env` 底下多一段；Worker 的程式不用改，但 Static Assets 的檔案要分開：兩種證明紀錄的 `_headers` 不同，共用同一個 `site/` 過不了部署前的檢查（[Static Assets](pages-and-files.md#static-assets)「加正式環境時」），`test/environments.test.ts` 也要加對應的一段。正式的儲存桶要有和測試的同樣的生命週期規則（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「部署後要維護者做的」）。最上層沒有 `name`，也沒有 binding：指令沒帶 `--env` 時，wrangler 拿套件名稱 `iamreal-worker` 當 Worker 的名稱，不會是 `iamreal-test`。
