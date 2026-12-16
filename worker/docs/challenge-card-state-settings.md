## 題目、卡片現況、設定

介面的格式在 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)。這一節寫這個後端怎麼做。程式在 [`src/api.ts`](../src/api.ts)、[`src/proof-log.ts`](../src/proof-log.ts)、[`src/card-table.ts`](../src/card-table.ts)、[`src/json.ts`](../src/json.ts)；測試在 [`test/api.test.ts`](../test/api.test.ts)，案例是從 Go 舊後端的 `api_test.go` 搬過來的。

### `/api/` 底下每個回應

現在做的事在 [`src/api.ts`](../src/api.ts) 和 [`src/json.ts`](../src/json.ts)，測試在 [`test/api.test.ts`](../test/api.test.ts)。

### 五個介面

每個介面怎麼回答在 [`src/api.ts`](../src/api.ts)，測試在 [`test/api.test.ts`](../test/api.test.ts)。

**最低版本**（`min_app`，`spec/min-app.md`、ADR-0035）寫在 [`src/min-app.ts`](../src/min-app.ts)。調高時改這個檔和 `test/api.test.ts` 裡逐字比對的 `config`，一次一個 PR，說明裡寫理由。

**教操作的示範**（`design/motion/`，[#369](https://github.com/iamreal-tw/iamreal/issues/369)）的算法寫在 [`src/teaching-animation.ts`](../src/teaching-animation.ts)。`spec/vectors/teaching-animation.json` 的答案由 `test/generate/teaching-animation.ts` 寫出（在這個目錄跑 `node --experimental-strip-types test/generate/teaching-animation.ts`）：每一個答案手寫在裡面，寫檔前用 `src/teaching-animation.ts` 算一次，有一個不同就不寫。

### 證明紀錄和物件的名稱要對得上

**命名規則：測試的證明紀錄的 Durable Object 名稱（`PROOF_LOG_OBJECT_NAME`）一律以 `test-` 開頭；正式的證明紀錄的不可以以 `test-` 開頭。**

執行時的檢查在 [`src/settings.ts`](../src/settings.ts) 的 `proofLogSettingsOf`；合併之前由 [`test/environments.test.ts`](../test/environments.test.ts) 檢查 `wrangler.jsonc` 的兩個環境。

執行時不符的話，設定改對之後照常，物件裡原有的東西都還在。

### 讀卡片狀態時的檢查

現在做的事在 [`src/card-table.ts`](../src/card-table.ts) 的 `readCard`，測試在 [`test/api.test.ts`](../test/api.test.ts)。

### Durable Object 裡存的

每一張表和它的欄位寫在 [`src/proof-log.ts`](../src/proof-log.ts) 開頭和 [`src/card-table.ts`](../src/card-table.ts) 開頭的說明。

`cards` 的 `proofs_on_last_date` 不是紀錄規則的狀態，是後端自己的上限要讀的（[送出一筆](submit-record.md#送出一筆)的 `daily_limit`），卡片狀態檔不寫它；放在同一列，是因為它和規則的狀態在同一個交易裡跟著每一筆有效紀錄改。

有幾張表拿掉了。有這些表的物件下一次啟動時把它們刪掉，裡面的列跟著刪除（`src/retired-tables.ts`，`test/retired-tables.test.ts`）；沒有這些表的物件不受影響，再啟動幾次結果都相同。表的版本沒有變：這一版讀寫的表都沒有動。刪掉的是物件現在的儲存；Durable Object 的儲存可以還原到過去 30 天內的時間點，那段時間內仍然還原得出來。

- 水啦的四張表 `likes`、`like_counts`、`like_publication`、`likes_waiting`（[#798](https://github.com/iamreal-tw/iamreal/issues/798)、[#799](https://github.com/iamreal-tw/iamreal/issues/799)）：水啦沒有在正式網站上線就拿掉了（[#913](https://github.com/iamreal-tw/iamreal/issues/913)），測試網站的物件下次啟動時，收過的水啦跟著刪除；已經被換掉、不會再啟動的舊物件不受影響（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）。`retries` 裡公布水啦紀錄失敗時留下的那一列也刪掉。資料儲存桶裡的 `likes/`，後端不再寫，也不刪；測試網站公布過的只有一個沒有任何水啦的 `likes/likes.json`，2026-12-04 在儀表板刪了。

### 兩個版本號

`proof_log` 那一列記著兩個版本號，都是物件第一次啟動時寫入當時程式的常數。

| | 規則的版本 `rules_version` | 表的版本 `schema_version` |
|---|---|---|
| 程式裡的常數 | `protocol/` 的 `RULES_VERSION` | `src/proof-log.ts` 的 `SCHEMA_VERSION` |
| 什麼時候加一號 | 紀錄規則改了、存著的卡片狀態因此失效（`spec/record-rules.md`「The version number」） | **改到任何一張已經存在的表**：加欄位、拿掉欄位、欄位的意思變了、改主鍵。只是多一張新的表、多一個索引不用加：建表的程式會在沒有它們的物件上補上 |
| 怎麼處理 | 重建狀態（[#51](https://github.com/iamreal-tw/iamreal/issues/51)） | 表的版本和程式的不同時，物件不讀也不寫，處理的方法是清空測試的證明紀錄（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）。封閉試用開始之後不能靠清空，改表照[改已經存在的表](#改已經存在的表) |

### 改已經存在的表

物件裡的表照「丟了算不算得回來」分兩類，改欄位的做法不同（[#118](https://github.com/iamreal-tw/iamreal/issues/118)，2026-12-15 維護者定）。

- **算得回來的表，改欄位時一律丟掉、從證明紀錄重建**（[從證明紀錄重建](rebuild.md#從證明紀錄重建)，[#107](https://github.com/iamreal-tw/iamreal/issues/107)），舊的列不搬，不另寫搬移的程式。這些表是題目 `challenges`、最新的清冊 `newest_crls`、卡片狀態 `cards`、`proof_log` 那一列、頁面的衍生表（`view_` 開頭的，`src/views.ts`）。最新的清冊不是從證明紀錄算得出來的，等清冊鏡像下一輪補回（[#65](https://github.com/iamreal-tw/iamreal/issues/65)）。
  - 重建先算進另外的表，最後一步才一次換上，中途停下時物件用的仍是原本的表（`src/rebuild.ts` 開頭）。
  - 代價：重建沒有只做一張表的做法，改哪一張都是整套重建，要先停止收過卡，換上之後跑過獨立驗證才恢復（[從證明紀錄重建](rebuild.md#從證明紀錄重建)）；換上時還沒用的題目跟著丟掉。
- **還沒寫滿一檔的紀錄 `records` 是唯一的正本，欄位只增不改**：可以加欄位，不拿掉欄位、不改欄位的意思、不改主鍵。一檔寫滿 `LINES_PER_FILE` 筆（`protocol/src/record.ts`，現在是 100 筆），搬到資料儲存桶並讀回核對之前（[#70](https://github.com/iamreal-tw/iamreal/issues/70)），這些紀錄只在物件裡，丟了就補不回來（[從證明紀錄重建](rebuild.md#從證明紀錄重建)的「物件是空的時候」）。

表的版本加一號時怎麼接上這兩條（例如版本不同時改用新的表、開始重建）還沒有寫，第一次要在封閉試用開始之後改表時和那次的修改一起寫；在那之前照上面「兩個版本號」的表處理。`newest_crls` 的 `sha256` 欄位是這兩條定下之前用 `ALTER TABLE` 補上的（`src/proof-log.ts` 的建構子），表的版本沒有加號。兩條以外的表（例如 `full_files`、`published`、`card_faces`）沒有在這裡定。

### 過期的題目怎麼刪

一個 Durable Object 同一時間只能排一個 alarm，再呼叫 `setAlarm` 會蓋掉原來的（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)：「Each Durable Object is able to schedule a single alarm at a time by calling `setAlarm()`」「If you call `setAlarm` when there is already one scheduled, it will override the existing alarm」，2026-11-20 讀的）。所以定時的工作不各自設 alarm，而是照同一個形狀寫（`src/proof-log.ts` 的 `TimedWork`）；有哪幾件、照什麼順序做在同一個檔的 `timedWork()`。

- **已經有一個不晚於要設的時間的 alarm 時，不重設。** 每次設都至少設在 1 秒後（免得一件一直到期的工作讓 alarm 空轉），而每發一個題目就會看一次：如果每次都重設，題目發得比一秒一個密的時候，alarm 會一直被往後推、永遠不響，到期的工作（搬檔、之後的換日）就一直不做。留下來的 alarm 可能比需要的早（例如到期時間後來往後了），那一次響了沒有工作到期，再設成對的時間，只是多醒一次。響過的那個 alarm 在它的處理函式執行時已經不算設著（同一頁：「If `getAlarm` is called while an `alarm` is already running, it returns `null` unless `setAlarm` has also been called since the alarm handler started running」），而處理函式最後一定會看一次要不要設，所以處理函式結束時，一定留著一個不晚於需要的 alarm：最後那一次設的，或處理函式執行途中設的、更早的一個（例如等 R2 的時候有人來拿題目）。

**失敗後多久再試**（`src/proof-log.ts` 的 `Retries`，等多久、上限和理由寫在那裡的說明）。

- 要有人處理的失敗（R2 上的紀錄檔不見或被改過、這一版讀不懂的一筆、儲存桶的指紋檔不是物件的）不會每分鐘整個重做一次：搬檔、每天公布和宣告總覽約一小時之後變成每小時一次，衍生表約十分鐘之後變成每 5 分鐘一次，每次照樣寫一行即時輸出（`views_not_filled`、`full_file_not_moved`、`proof_log_not_published`、`fingerprint_file_differs`、`summary_not_written`）。這些失敗後端不另外往外送（[#413](https://github.com/iamreal-tw/iamreal/issues/413)「通知」）：公布不成的後果是資料網域上沒有今天的那一行和卡片狀態檔，[從外面定時檢查](../../.github/docs/outside-check.md#從外面定時檢查53)每小時看一次，沒有就失敗，維護者收到 GitHub 的通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。衍生表、搬檔、宣告總覽的失敗，這個檢查看不到，只有這一行即時輸出。
- **失敗的次數和下一次的時間存在物件的儲存裡**（`retries` 表），不是記憶體：Cloudflare 上的物件沒事做大約 10 秒就休眠，記憶體裡的東西丟掉，alarm 響時建構子重跑（[Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)：「After 10 seconds of no incoming request or event, and all the above conditions satisfied, the Durable Object will transition into the hibernated state」「When hibernated, the in-memory state is discarded, so ensure you persist all important information in the Durable Object's storage」，2026-11-21 讀的）。等的時間最短 1 分鐘，記在記憶體的話，沒人用的物件每一次失敗都會是第一次。所以物件重新啟動（休眠後被叫醒、部署、被換掉）之後，照存著的時間繼續等，不會馬上再試；衍生表的重建也一樣，啟動時還沒到時間就不在啟動當下做，等 alarm（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）。測試的 workerd 不會讓物件休眠，所以測試用「兩次嘗試之間讓物件重啟」代替（`test/publication.test.ts`、`test/proof-log-files.test.ts`）。
- 代價：原因排除後（例如把 R2 的檔放回去、部署了讀得懂那一筆的程式），重新部署也不會讓它馬上再試，最晚要等到下一次的時間：衍生表最長 5 分鐘，搬檔和每天公布最長 1 小時。

alarm 的處理函式丟例外時 Cloudflare 會重試，但最多 6 次（Alarms 那一頁，2026-11-20 讀的：「Retries are performed using exponential backoff starting at a 2 second delay from the first failure with up to 6 retries allowed」，並建議「catch any exceptions inside your `alarm()` handler and schedule a new alarm before returning」）。所以會失敗的工作自己接住例外、自己定下一次的時間，不靠那 6 次。
