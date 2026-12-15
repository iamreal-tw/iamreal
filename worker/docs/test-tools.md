## 測試的工具

[`test/harness.ts`](../test/harness.ts) 的 `startWorker()`：打出測試專用的建置，在本機的 workerd 啟動整個 Worker（用 wrangler 的 `createTestHarness`），旁邊開一個假的內政部。之後每一張後端的票都用它。

每一項工具和用法在 [`test/harness.ts`](../test/harness.ts) 和 [`test/records.ts`](../test/records.ts) 的註解。

**物件裡留著很多筆紀錄時用 `kept()`，不用 `stored()`。** `stored()` 把每一行都傳回來，一行約 20 KB，留著約 1,600 筆以上時拿不到。Cloudflare 的文件寫呼叫物件方法的上限是「The maximum serialized RPC limit is 32 MiB.」（[Workers RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/)「Limitations」，2026-11-20 讀的），沒有寫算的是送過去的、回傳的，還是兩者；回傳的超過就回 `500` 是在本機的 workerd 上看到的（1,500 筆、30 MB 回得來，1,700 筆是 `500`），Cloudflare 上沒有確認。物件裡卡著兩檔以上時用 `kept()`。

**測試裡證明紀錄也會自己公布。** 測試把時鐘撥到隔天之後，只要有任何請求讓物件重設 alarm（例如拿題目），alarm 約 1 秒後就會自己響、公布當天的證明紀錄（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)），不必等測試去跑 alarm。所以跨日的測試不要斷言 `proof-log/` 底下恰好有哪些檔、或指紋檔恰好幾行，除非它自己控制公布（撥時鐘之後馬上 `runAlarm()`）。同樣的，比對一段時間內寫的全部紀錄行時，那段時間裡 alarm 不能響：它公布、刪過期的題目，失敗時多寫一行，處理函式執行的那段時間 `alarmInMs()` 讀到 `null`（[#232](https://github.com/iamreal-tw/iamreal/issues/232)、[#255](https://github.com/iamreal-tw/iamreal/issues/255)）。要比對前先 `wantNoAlarmSoon(worker)`。紀錄行經 workerd 的輸出送到測試，和回應走不同的路，可能比回應晚到：要數剛寫的紀錄行，用 `logLinesSoFar()`，它等 Worker 寫的一行標記到了才回傳。`test/pages.ts` 的 `pagesWorld` 最後跑一次 alarm，把到「今天」為止該做的公布和刪題目做完，下一次到期至少在 10 分鐘以後（有一筆是「今天」的話，是刪那個題目；沒有的話是隔天的公布）。

**前一個測試的物件也可能公布。**只用 `setSettings` 換物件的名稱時，原本的物件還在記憶體裡，用它啟動時的設定，仍然以為自己是證明紀錄的物件，alarm 一響就把它的證明紀錄公布到新的證明紀錄用的儲存桶（`fingerprint_file_differs` 就是這樣來的）。Cloudflare 上換名稱要部署，物件下一次啟動就讀到新的設定：沒在跑的物件下一次被叫醒時，還在跑的最晚 5 分鐘後（[Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)：「By default, Durable Objects defer code updates for up to 300 seconds (5 minutes).」「If the object is still active when `max_delay` is reached, it resets and adopts the new code.」，2026-11-23 讀的）。本機的 workerd 不會讓物件休眠（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」最後一句），沒有人讓它重新啟動，它就一直用舊的設定。所以測試要換物件時用 `switchProofLog`。測試專用建置的 alarm 一次只跑一個：`runAlarm()` 和物件自己響的那一次排隊做，不會同時跑（`test-build/index.ts` 覆寫了 `alarm()`）。部署的程式沒有這個排隊，靠的是一個物件的 alarm 本來就不會同時跑兩個（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「什麼時候公布」最後一條引了文件的那一句）、定時的工作一件做完才做下一件。

測試不對內政部送請求。測試用 Node 內建的 test runner，和 `protocol/`、`web/` 相同。
