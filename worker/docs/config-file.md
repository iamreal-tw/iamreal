## 設定檔

[`wrangler.jsonc`](../wrangler.jsonc)。最上層是每個環境都一樣的：進入點、相容日期、Durable Object 的 migration、不送使用統計給 Cloudflare、一次呼叫的 CPU 時間上限（`limits.cpu_ms`，見這一節最後）。沒有 `build.command`，部署時不會執行任何自訂的指令。

每個環境一段，寫在 `env` 底下。現在只有測試環境 `env.test`（ADR-0028）：

| 欄位 | 值 | 說明 |
|---|---|---|
| `name` | `iamreal-test` | Worker 的名稱。部署的權杖只能部署這一個 |
| `workers_dev`、`preview_urls` | `false` | 不開 `workers.dev` 的網址，只走自訂網域 `test.iamreal.tw`、app 網域 `test-app.iamreal.tw` 和管理後台的網域 `test-admin.iamreal.tw`。自訂網域在儀表板上設，不在這裡（ADR-0029） |
| `triggers.crons` | `0 * * * *` | 每小時整點跑一次排程 |
| `durable_objects` | `PROOF_LOG` → 類別 `ProofLog`；`COUNTS` → 類別 `Counts`；`STARTS` → 類別 `Starts`；`CARD_PROOFS_SWITCH` → 類別 `CardProofsSwitch` | 一份證明紀錄一個 Durable Object；收使用統計的是另一個（[使用統計](counts.md#使用統計)），最上層的 migration `v3` 建它的類別；數開始過卡的又是另一個（[全站的總量上限](rate-limits.md#全站的總量上限)），migration `v4` 建它的類別；管理後台停止收過卡的開關又是另一個（[停止和恢復收過卡](pause-and-resume.md#停止和恢復收過卡)），migration `v5` 建它的類別。這個開關的狀態不存放在證明紀錄的物件裡：清空測試的證明紀錄會換物件的名稱，開關的狀態不能跟著消失 |
| `ratelimits` | `RATE_CHALLENGES` 等十個 | 照 IP 的上限，一類一個（[限流](rate-limits.md#限流)） |
| `vars.COUNT_EVENTS_PER_MINUTE` | `600` | 一分鐘的使用統計明細最多留幾筆（[使用統計](counts.md#使用統計)）。0 到 100000 的整數；不是的話收使用統計的介面回 `500` |
| `vars.FEEDBACK_PER_DAY` | `200` | 全站每天（UTC）最多存下幾份回饋（[回饋](feedback.md#回饋)）。0 到 10000 的整數；不是的話收回饋的介面回 `500`，什麼都不存 |
| `vars.CARD_PROOF_STARTS_PER_MINUTE` | `60` | 全站每分鐘最多幾次開始過卡（[全站的總量上限](rate-limits.md#全站的總量上限)）。0 到 100000 的整數；不是的話不擋，即時的輸出寫一行 |
| `r2_buckets` | `DATA` → `iamreal-test-data` | 公開的檔案，經 `test-data.iamreal.tw` 下載（ADR-0027） |
| `vars.PROOF_LOG_OBJECT_NAME` | `test-4` | 證明紀錄那個 Durable Object 的名稱。清空測試的證明紀錄時換成下一個號碼，用過的名稱不再用（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）；維持 `test-` 開頭（[證明紀錄和物件的名稱要對得上](challenge-card-state-settings.md#證明紀錄和物件的名稱要對得上)） |
| `vars.PROOF_LOG_KIND` | `test` | 這個環境用哪一份證明紀錄，`test` 或 `production`。它決定接受哪個場合字串、平台表是哪一張（ADR-0028）；兩者的內容寫在 `protocol/`，不在設定裡。不是這兩個值、或和 `PROOF_LOG_OBJECT_NAME` 對不上時，五個介面和 Worker 產生的每個頁面都回 `500`（Static Assets 的檔案不跑 Worker，照常送） |
| `vars.TEST_PROOF_LOG_CLEARED_ON` | `2026-11-27` | 測試的證明紀錄上次清空的日期，每一頁的標示旁寫它（[測試的證明紀錄的標示](pages-and-files.md#測試的證明紀錄的標示)）。第一次清空是 2026-11-21（紀錄規則的版本從 1 加到 2，[#120](https://github.com/iamreal-tw/iamreal/issues/120)）；第二次是 2026-11-23（Durable Object 的類別改名，migration `v2` 刪掉舊的類別，[#277](https://github.com/iamreal-tw/iamreal/issues/277)）；第三次是 2026-11-27（紀錄規則的版本從 2 加到 3，拿掉當天的更正，[#509](https://github.com/iamreal-tw/iamreal/issues/509)）；在那之前寫的是測試網站第一次部署的日期 2026-11-19。清空時和 `PROOF_LOG_OBJECT_NAME` 一起改（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)） |
| `vars.TEST_DAILY_LIMIT` | `20` | 一張卡片一天最多寫入幾筆（[一天的上限](daily-limit.md#一天的上限)）。1 到 100，只寫數字、不補零；不是的話 API 回 `500`，Worker 產生的頁面也是。維護者在儀表板改；下一次部署寫回這裡的值。正式網站的上限是 3，寫在 `src/settings.ts`，不是設定值 |
| `send_email` | `FEEDBACK_MAIL` → 收件 `th33ts@gmail.com`，寄件 `feedback@notify.iamreal.tw` | 新回饋的通知信（[回饋](feedback.md#回饋)「通知信」）。綁定只寄到這一個收件地址、只用這一個寄件地址 |
| `vars.FEEDBACK_NOTICE` | `from`、`to`，和上一列的兩個地址相同 | 通知信的寄件人和收件人，給程式用。格式不對時，Worker 不寄通知信，即時的輸出寫一行 `feedback_notice_not_sent`，`error` 是 `settings`。地址和綁定不同，或寄件地址不在 `iamreal.tw` 的子網域上時，部署前的檢查不會通過 |
| `vars.CARD_PROOFS_PAUSED` | `false` | `"true"` 是平常的停止，`"proof_untrusted"` 是證明本身不再可信，`"false"` 由管理後台的開關決定（[停止和恢復收過卡](pause-and-resume.md#停止和恢復收過卡)）。維護者在儀表板改，下一次部署寫回設定檔的值。其他值會讓 API 回 `500` |
| `vars.REBUILD_PROOF_LOG` | 空字串 | 維護者要的一次重建的名稱，空字串是沒有（[從證明紀錄重建](rebuild.md#從證明紀錄重建)）。1 到 40 個 `A-Za-z0-9._-`；不是的話 API 回 `500`。維護者在儀表板改；下一次部署寫回這裡的值 |
| `vars.ADMIN` | `test-admin.iamreal.tw`、團隊網域、AUD | 管理後台的網域，和 Worker 驗 Access 的 JWT 用的團隊網域和 AUD（[管理後台](admin.md#管理後台)）。格式不對時管理後台回 `500`，網站照常 |
| `vars.APP_DOMAIN` | `test-app.iamreal.tw`、團隊代號、兩個 app | app 網域和它認的 app，兩個給系統讀的檔從它產生（[app 網域](app-domain.md#app-網域)）。格式不對時 app 網域回 `500`，網站照常；部署前的檢查擋下格式不對、網域不對、多一個或少一個 app |
| `assets`（最上層，每個環境共用） | `./site`，沒有 binding | 樣式表、複製按鈕的程式和過卡頁面的檔案，Cloudflare 直接送，不跑 Worker（[Static Assets](pages-and-files.md#static-assets)） |

**`limits.cpu_ms` 是 `300000`，寫在最上層。** 一次呼叫最多用多少 CPU 時間：300,000 毫秒是能設的最大值，沒有設是 30 秒（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「CPU time」，2026-11-20 讀的），一棵樹都建不完（[Cloudflare 上第一次建樹](schedule.md#cloudflare-上第一次建樹)）。

- **為什麼在最上層**：鏡像的一輪照這個數字留餘裕（`src/round-budget.ts` 的 `ROUND_CPU_MS`），那是程式裡的常數，每個環境都一樣。wrangler 4.160.1 讀設定時，`limits` 是環境沒寫就沿用最上層的那一種欄位（`wrangler-dist/cli.js` 的 `normalizeAndValidateLimits` 呼叫 `inheritable`：先拿環境自己的，沒有才拿最上層的），所以之後加的環境不用再寫一次就有。[`test/environments.test.ts`](../test/environments.test.ts) 釘住最上層是 300,000、環境自己沒有另外寫、每個環境照 wrangler 的讀法讀到的都是 300,000；部署前的檢查對每個環境再核對一次。
- **它不只管排程。** 這是每一次呼叫的上限：每個 HTTP 請求一樣是 300,000 毫秒；證明紀錄的 Durable Object 也是，它的每次呼叫和 alarm 用同一個設定（[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)：「Durable Objects are Worker scripts, and have the same per invocation CPU limits as any Workers do」，2026-11-20 讀的）。所以一個請求能讓後端算多久，現在是程式擋，不是這個上限擋。
- **現在可以接受的理由**：請求的內容最多讀 64 KiB（`src/api.ts` 的 `MAX_BODY_BYTES`），超過就拒絕；五個介面做的事和內容的大小無關或只和這 64 KiB 有關。送出一筆（[送出一筆](submit-record.md#送出一筆)）每次驗一筆證明，工作量是固定的，本機約 15 ms（[量到的](proof-verification.md#量到的)），而且一個題目最多驗 5 次。Durable Object 裡沒有照請求內容放大的計算：寫入一筆和頁面的每個查詢各走索引；一個短編號對到的卡片通常只有一張，島民證明要讀的是那張卡片的全部紀錄，一張卡片一天最多 3 筆（測試網站照 `TEST_DAILY_LIMIT`，最多 100 筆）。頁面只收 `GET`，不讀請求的內容。之後加的介面要守住這一點：有哪個請求能讓後端算上幾秒，這個上限就不再是它的保護。

之後加正式環境，是在 `env` 底下多一段；Worker 的程式不用改，但 Static Assets 的檔案要分開：兩種證明紀錄的 `_headers` 不同，共用同一個 `site/` 過不了部署前的檢查（[Static Assets](pages-and-files.md#static-assets)「加正式環境時」），`test/environments.test.ts` 也要加對應的一段。正式的儲存桶要有和測試的同樣的生命週期規則（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「部署後要維護者做的」）。最上層沒有 `name`，也沒有 binding：指令沒帶 `--env` 時，wrangler 拿套件名稱 `iamreal-worker` 當 Worker 的名稱，不會是 `iamreal-test`。
