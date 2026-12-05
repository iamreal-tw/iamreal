## 測試的工具

[`test/harness.ts`](../test/harness.ts) 的 `startWorker()`：打出測試專用的建置，在本機的 workerd 啟動整個 Worker（用 wrangler 的 `createTestHarness`），旁邊開一個假的內政部。之後每一張後端的票都用它。

| 測試要做的事 | 用法 |
|---|---|
| 送 HTTP 請求 | `worker.fetch("/路徑")`。`worker.fetch` 只重用閒置不到 1 秒的連線，避免用 workerd 已經關閉的連線送出請求（[#809](https://github.com/iamreal-tw/iamreal/issues/809)）。Worker 回應轉址到同一個 origin 時，`worker.fetch` 照 `fetch` 的規則跟隨轉址；轉址到別的 origin 時，`worker.fetch` 丟出錯誤。要收到轉址的 `3xx` 回應本身，兩種情況都要帶 `redirect: "manual"`。Worker 沒有接住例外時，`worker.fetch` 收到的是 `500` 的回應，不會丟出錯誤。也可以對 `worker.url` 用一般的 `fetch` |
| 等另一個程式跑完再問 Worker | 測試可以用 `spawnSync` 等另一個程式（例如 `go run`），等的時候事件迴圈是停住的。`worker.runSchedule`、`worker.files`、`worker.putFile` 這些經由 miniflare 的 proxy 的呼叫，送出前先讓事件迴圈轉一圈，讓 miniflare 關掉閒置超過 1 秒的連線，避免用 workerd 已經關閉的連線送出請求（[#1088](https://github.com/iamreal-tw/iamreal/issues/1088)，`test/harness-held-loop.test.ts`） |
| 觸發排程 | `worker.runSchedule()`，回傳 `outcome`（`ok` 或 `exception`） |
| 讀 R2 的模擬裡寫出來的檔案 | `worker.files("crl/")`：檔名、內容、`Cache-Control`、寫入時間；清冊差異檔也在裡面（`crl/patches/`），只要原檔和索引時濾掉 |
| 調時鐘 | `worker.setClock(new Date("…"))` |
| 假的內政部 | `worker.moica.serve("G2", 位元組)`、`.fail("G3", 503)`、`.cutOff(…)`（送到一半斷線）、`.stall(…)`（不回應或送到一半停住）、`.requests` |
| 縮短等內政部的上限 | `startWorker({ crlTimeoutMs: 1500 })`，預設 2 秒 |
| Worker 寫的紀錄 | `worker.logLines()` |
| 驗一份證明 | `worker.verify(電路名稱, 證明, 公開輸入)`，回 `true` 或 `false` |
| 做一份測試金鑰簽的清冊 | [`test/crls.ts`](../test/crls.ts) 的 `makeCrl({ issuer, number, thisUpdate, serials })`，交給 `worker.moica.serve` |
| 證明紀錄的 Durable Object 知道的最新清冊 | `worker.newestCrls()` |
| 把儲存桶弄成上一輪做到一半的樣子 | `worker.putFile(檔名, 內容)`、`worker.deleteFile(檔名)`；`worker.putFile(檔名, 內容, Cache-Control, Content-Type)` 連標頭一起放 |
| 假的內政部不帶 `Content-Length` | `worker.moica.serve("G2", 位元組, "chunked")` |
| 改一輪補舊檔的界線 | `startWorker({ crlCatchUpMs: 0 })`，預設是部署的 2.5 分鐘 |
| 重啟整個 Worker（連同 Durable Object） | `worker.restart()`：儲存的東西和儲存桶的檔案留著，記憶體裡的（包括調過的時鐘）不見 |
| 換發證金鑰 | `startWorker({ issuers: [G2, G3] })`，預設是測試自己的兩把 |
| 重啟證明紀錄的 Durable Object | `worker.proofLog.restart()`：記憶體裡的東西丟掉，存著的留著 |
| 清空測試的證明紀錄之後，被換掉的那個物件 | `worker.clearedProofLog(原本的名稱)`：`.restart()` 讓它重新啟動（部署會做的事），`.runAlarm()` 讓它的 alarm 響，`.hasAlarm()` 看它還有沒有設 alarm。`worker.proofLog` 的每一項問的都是設定現在指的那個物件 |
| 跑 Durable Object 的 alarm、看 alarm 還有多久會響 | `worker.proofLog.runAlarm()`、`worker.proofLog.alarmInMs()` |
| 確認 Durable Object 把 alarm 設在多久之後 | `worker.proofLog.alarmWait()`：回傳 `{ least, most }`，物件設 alarm 時要等的時間在兩者之間。呼叫 `setClock` 之後，測試的時鐘停在那個時間，alarm 則照真的時鐘走，所以 `alarmInMs()` 的值會隨測試花掉的時間變小。如果測試拿這個值和固定的下限比較，在慢的機器上就可能失敗（[#841](https://github.com/iamreal-tw/iamreal/issues/841)）。`alarmWait()` 把上一次呼叫 `setClock` 之後經過的時間算進去，只適用於那次呼叫之後才設的 alarm |
| 測試照 IP 的限流 | 送請求之前先 `await minuteWithRoom()`：本機的 workerd 照真的時鐘每分鐘重新計數。這一分鐘剩不到 10 秒時，這個函式會等到下一分鐘開始。只要測試的請求在 10 秒內送完，計數就不會在途中歸零 |
| 要一個題目 | `worker.issueChallenge()`；`worker.issueChallenge(十六進位的 16 個位元組)` 指定題目的亂數那一段 |
| 換 `records` 用的驗證器 | `worker.setVerifier("stand-in")`、`("real")` |
| 送出一筆、看卡片現況、發一份清冊、換一份空的證明紀錄 | [`test/records.ts`](../test/records.ts) 的 `sub`、`submit`、`mustSubmit`、`wantError`、`cardState`、`publishCrl`、`day`、`freshProofLog` |
| 寫卡片狀態表的一列 | `worker.proofLog.writeCard({…})`，寫法和 `card-state` 的回應相同。只用在紀錄規則不會留下的狀態（壞掉的、少了某個平台的名額的）和那些壞掉的案例的起點；其他規則會留下的狀態用 `sub`、`mustSubmit` 真的送出 |
| 後端還認得哪些題目 | `worker.proofLog.knownChallenges()`：問 `records`，回 `challenge_unknown` 的就是不認得。問一次算一次送出 |
| 讓某一張表的寫入失敗 | `worker.proofLog.failWritesTo("cards")`，`(null)` 恢復 |
| 把存著的規則版本改成另一個數字、改回來 | `worker.proofLog.setStoredRulesVersion("another")`、`("the build's")`，之後 `worker.proofLog.restart()` |
| 對存著的狀態跑一筆標準答案的事件 | `worker.proofLog.applyRuleEvent(事件)` |
| 讀證明紀錄裡最晚的有效日期、每個帳號底下的卡片數 | `worker.proofLog.ruleState(場合字串, 匿名編號)` |
| 讓後端自己出錯 | `worker.proofLog.breakTables()` |
| 把一張卡片存著的名額弄壞 | `worker.proofLog.breakCard(匿名編號)`：改成不是 JSON 的字，讀到那一列的都會丟例外；`worker.proofLog.mendCard(匿名編號)` 改回原樣 |
| 讀存著的紀錄和證明紀錄那一列、照規格重算整份證明紀錄 | `worker.proofLog.stored()` 讀出物件裡還留著的；`test/records.ts` 的 `checkProofLog(worker)` 連同 R2 裡寫滿的紀錄檔和雜湊清單，重算每一行、紀錄雜湊、指紋，回傳每一筆紀錄 |
| 讓搬紀錄檔的某一步出錯 | `worker.proofLog.setBucketFault({ key, how })`，`(null)` 恢復；`how` 是 `put fails`、`put sends other bytes`（送給儲存桶的位元組少一個，SHA-256 照原樣帶）、`put writes other bytes`（儲存桶存下的位元組少一個）、`put writes another Cache-Control`、`put writes another Content-Type`、`put loses its answer`、`put takes a while`（等 600 毫秒才寫，這段時間物件照常收別的請求）、`get fails`。記在記憶體裡，物件重啟就沒有了 |
| 物件裡還留著幾筆紀錄、從哪一筆到哪一筆 | `worker.proofLog.kept()`。`stored()` 把每一行都傳回來，一行約 20 KB，留著約 1,600 筆以上時拿不到。Cloudflare 的文件寫呼叫物件方法的上限是「The maximum serialized RPC limit is 32 MiB.」（[Workers RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/)「Limitations」，2026-11-20 讀的），沒有寫算的是送過去的、回傳的，還是兩者；回傳的超過就回 `500` 是在本機的 workerd 上看到的（1,500 筆、30 MB 回得來，1,700 筆是 `500`），Cloudflare 上沒有確認。物件裡卡著兩檔以上時用 `kept()` |
| 等衍生表從 R2 重建完 | `worker.proofLog.viewsFilled()` |
| 頁面的每個讀取跑的每一句 SQL 和它的查詢計畫 | `worker.proofLog.pagePlans({ platform, short_id, username, after })`：照頁面和送出一筆那樣呼叫部署的物件的讀取（首頁的兩個數字、島民證明、查詢頁、「所有島民證明」頁從最新的和 `after` 之後、數一個帳號底下的卡片），每一句先問 `EXPLAIN QUERY PLAN`，回傳哪個讀取、那一句、計畫的每一行 |
| 讓同時送出的請求真的交錯 | `worker.proofLog.setHashDelay(毫秒)`：算紀錄雜湊之前先等；`worker.proofLog.hashes()` 是算過幾次 |
| 驗證花了時間的證明 | `test/records.ts` 的 `SLOW_PROOF`（替身驗證器）：通過，但時鐘往後 1 毫秒 |
| 把存著的表的版本改成另一個數字、改回來 | `worker.proofLog.setStoredSchemaVersion("another")`、`("the build's")`，之後 `worker.proofLog.restart()` |
| 多塞一件定時的工作、看它什麼時候跑過 | `worker.proofLog.setExtraWork(到期的時間, 間隔)`、`worker.proofLog.extraWorkRuns()` |
| 換掉環境的設定 | `startWorker({ settings: { PROOF_LOG_KIND: "production", PROOF_LOG_OBJECT_NAME: "…" } })`，或啟動後 `worker.setSettings({…})`；已經在跑的 Durable Object 要 `worker.proofLog.restart()` 才讀到新的 |
| 換成另一個物件的證明紀錄，照部署做的那樣 | `worker.switchProofLog({…})`：`setSettings` 之後，原本的物件（和之前的 `setSettings` 換掉、還沒重新啟動過的）重新啟動、讓它的 alarm 響一次，它就知道自己被換掉，之後不再設 alarm。`freshProofLog` 用這個，而且先換物件才清空儲存桶。換成物件啟動不了的設定（Worker 回 `500`）時，原本的物件只停掉，等下一次換成啟動得了的設定時才重新啟動 |
| 比對「接下來只多這幾行紀錄」之前，確認 alarm 不會在中間響 | `test/records.ts` 的 `wantNoAlarmSoon(worker)`：alarm 沒設，或在 30 秒以後 |

**測試裡證明紀錄也會自己公布。** 測試把時鐘撥到隔天之後，只要有任何請求讓物件重設 alarm（例如拿題目），alarm 約 1 秒後就會自己響、公布當天的證明紀錄（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)），不必等測試去跑 alarm。所以跨日的測試不要斷言 `proof-log/` 底下恰好有哪些檔、或指紋檔恰好幾行，除非它自己控制公布（撥時鐘之後馬上 `runAlarm()`）。同樣的，比對一段時間內寫的全部紀錄行時，那段時間裡 alarm 不能響：它公布、刪過期的題目，失敗時多寫一行，處理函式執行的那段時間 `alarmInMs()` 讀到 `null`（[#232](https://github.com/iamreal-tw/iamreal/issues/232)、[#255](https://github.com/iamreal-tw/iamreal/issues/255)）。要比對前先 `wantNoAlarmSoon(worker)`。`test/pages.ts` 的 `pagesWorld` 最後跑一次 alarm，把到「今天」為止該做的公布和刪題目做完，下一次到期至少在 10 分鐘以後（有一筆是「今天」的話，是刪那個題目；沒有的話是隔天的公布）。

**前一個測試的物件也可能公布。**只用 `setSettings` 換物件的名稱時，原本的物件還在記憶體裡，用它啟動時的設定，仍然以為自己是證明紀錄的物件，alarm 一響就把它的證明紀錄公布到新的證明紀錄用的儲存桶（`fingerprint_file_differs` 就是這樣來的）。Cloudflare 上換名稱要部署，物件下一次啟動就讀到新的設定：沒在跑的物件下一次被叫醒時，還在跑的最晚 5 分鐘後（[Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)：「By default, Durable Objects defer code updates for up to 300 seconds (5 minutes).」「If the object is still active when `max_delay` is reached, it resets and adopts the new code.」，2026-11-23 讀的）。本機的 workerd 不會讓物件休眠（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」最後一句），沒有人讓它重新啟動，它就一直用舊的設定。所以測試要換物件時用 `switchProofLog`。測試專用建置的 alarm 一次只跑一個：`runAlarm()` 和物件自己響的那一次排隊做，不會同時跑（`test-build/index.ts` 覆寫了 `alarm()`）。部署的程式沒有這個排隊，靠的是一個物件的 alarm 本來就不會同時跑兩個（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「什麼時候公布」最後一條引了文件的那一句）、定時的工作一件做完才做下一件。

測試不對內政部送請求。測試用 Node 內建的 test runner，和 `protocol/`、`web/` 相同。
