## 從證明紀錄重建

把 Durable Object 裡所有從證明紀錄算得出來的東西重算一遍（ADR-0033「從證明紀錄重建」，[#107](https://github.com/iamreal-tw/iamreal/issues/107)）：每張卡片的狀態和最晚的有效日期、頁面的衍生表、用過的題目、筆數和指紋。卡片狀態檔和 Go 的獨立驗證比出不同、紀錄規則的版本號加了一號、物件的資料沒了，都走這一條；沒有只重建其中一樣的做法。現在做的事在 [`src/rebuild.ts`](../src/rebuild.ts)（什麼時候開始、什麼時候做下一步在 `src/proof-log.ts`），測試在 [`test/rebuild.test.ts`](../test/rebuild.test.ts)。

**怎麼開始。** 維護者先用設定值 `CARD_PROOFS_PAUSED` 停止收過卡（[停止和恢復收過卡](pause-and-resume.md#停止和恢復收過卡)；只有管理後台的開關停止時，不會開始重建），再把設定值 `REBUILD_PROOF_LOG` 改成一個自己取的名稱（例如 `2026-11-27-1`），做法和改 `CARD_PROOFS_PAUSED` 相同：在儀表板改，存下去就是 Worker 的一個新版本，物件下一次啟動時帶著新的值。

- **一個名稱只做一次**，不論結果是換了還是沒換；要再做一次就換一個名稱。物件沒事做幾秒就休眠、被叫醒時重新啟動，所以不能是「設定值在就做」。
- 名稱會出現在即時輸出和 `GET /api/v1/rebuild` 的回應裡，不要拿不能公開的字當名稱。
- 和 `CARD_PROOFS_PAUSED` 一樣，下一次部署會把設定檔裡的值（空字串）寫回去；已經做完的那一次不受影響。
- **重建完不會自己恢復收過卡**：維護者照 ADR-0033 的兩個條件確認後，自己把 `CARD_PROOFS_PAUSED` 改回 `false`。

**物件是空的時候**（資料沒了，或搬到新的地方：`PROOF_LOG_OBJECT_NAME` 換了一個新的名稱，R2 上還是原本的檔）走同一條，從 R2 的 `proof-log/` 讀：

- **尚未寫入 R2 的紀錄和待公布的遮蔽、恢復行，隨原物件遺失後無法補回**（ADR-0033 的 Consequences）
- 重建完，物件要等清冊鏡像下一輪（每小時）告訴它最新的清冊，在那之前 `records` 回 `crl_stale`：最新的清冊不是從證明紀錄算得出來的

若狀態為 `refused`，原因列出 `missing records referenced by redactions` 及序號，表示桶裡有遮蔽行，卻找不到對應紀錄。物件會持續停止收件。這不該發生，維護者應停下來查原因，不要自行補行。找回正確的原始檔後，以新名稱重建並重新驗證。私有拒收表也隨原物件遺失；同卡之後再填回該帳號時，維護者需要重新遮蔽。

**看進度和結果。** `GET /api/v1/rebuild`（`docs/api/card-proof.md`）：名稱、狀態（`running`、`swapped`、`refused`）、做到第幾筆、沒換的原因。它是公開的，沒有維護者專用的入口；每一種裝置都不讀它。它每次都問物件（讀 `rebuild_state` 的那一列），回應和 API 的其他回應一樣帶 `Cache-Control: no-store`，沒有快取：和 `GET /api/v1/fingerprint` 是同一種請求，物件做的事是讀一列。ADR-0026 的 60 秒快取是訪客頁面的；會打到物件的 API 路徑靠的是那份 ADR 的限流（WAF 那一條規則把這些路徑合起來算，Worker 裡的 Rate Limiting binding），照 IP 的那一層有了（[限流](rate-limits.md#限流)）：這個路徑和 `fingerprint`、`config` 算在同一類。沒有替它另外加快取：維護者要看的是當下做到第幾筆，而且重建進行中的回應每一步都在變。即時輸出（`wrangler tail` 或儀表板的即時紀錄，沒有開保存）每一步一行，事件名稱以 `rebuild_` 開頭。

遮蔽紀錄指到缺少的原始紀錄時，管理後台的「遮蔽帳號名稱」（`/admin/redactions`）會列出缺少的序號。

**之後維護者要做的**（ADR-0033）：看 `GET /api/v1/rebuild` 是 `swapped`；手動觸發一次獨立驗證的工作流程，Go 逐張比過卡片狀態檔；兩個都過才恢復收過卡。完整的步驟寫成 playbook 是 [#109](https://github.com/iamreal-tw/iamreal/issues/109)。

**沒有做、沒有量的：**

- **多久沒有量過**，在臨時的 Worker 上量十萬筆（[要臨時的 Worker 和負載的](pre-launch-measurements.md#要臨時的-worker-和負載的)），寫到 [#52](https://github.com/iamreal-tw/iamreal/issues/52)。一步要從 R2 讀一個約 15 MB 的 G3 紀錄檔、算 100 筆的雜湊、套 100 次規則。物件還留著、沒搬到 R2 的紀錄也一步讀 100 筆：搬檔一直失敗時物件會留著好幾檔的紀錄，一次讀 900 筆 G3 約 136 MB，超過 Worker 的 128 MB。最後一步另外在一個交易裡把卡片狀態表和五張衍生表整份換掉，表越大越久；大到一次 alarm 做不完時，那一步會一直重來，換不過去。這個上限在哪裡也還沒有量。
- **指紋檔最後一行之後的紀錄**只用規則重算，沒有東西可以對：它們要到下一次每天的公布、下一次獨立驗證才被比到。
- **清空測試的證明紀錄時**不要留著 `REBUILD_PROOF_LOG` 的名稱和停止收過卡：新的空物件會把儲存桶裡還沒清掉的舊檔讀進來（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)的步驟本來就先清儲存桶）。
- **沒有另外留一份每筆紀錄的精簡內容**（#107 的留言提過）：先只做從紀錄檔讀的這一條，物件的資料沒了時本來就只能這樣讀；太慢再加。
- **沒有在 Cloudflare 上跑過**：本機的 workerd 測過的寫在 `test/rebuild.test.ts`；在測試網站從儀表板觸發一次是維護者做的（[#110](https://github.com/iamreal-tw/iamreal/issues/110)）。
- **照日期切換規則版本**（ADR-0031）還沒有：現在只有一版規則在用。
