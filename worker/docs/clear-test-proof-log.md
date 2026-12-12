## 清空測試的證明紀錄

測試的證明紀錄不定期清空（ADR-0028）：規則或紀錄的格式改了、測試的證明紀錄裡舊的紀錄照新規則讀不懂的時候，或要從空的證明紀錄試某種狀況的時候。這份說明裡碰到這兩種情況要清空的地方：存著的規則版本和程式的不同（`paused`）、表的版本和程式的不同（[兩個版本號](challenge-card-state-settings.md#兩個版本號)）。只有維護者能清；Worker 裡沒有任何清空證明紀錄的介面，正式網站上也就沒有這樣的程式。2026-11-21 在測試網站上照下面的步驟清空過一次（[#37](https://github.com/iamreal-tw/iamreal/issues/37)）。

**先清舊物件的購買資料，再換物件。** `PROOF_LOG_OBJECT_NAME` 換成新的名稱之後，後端問的是一個新的、空的 Durable Object；資料儲存桶裡 `proof-log/` 底下的檔由維護者刪掉。原本的那個物件還在 Cloudflare 上，連同它存的紀錄；這些步驟不刪它，之後也沒有請求會到它那裡。

- **被換掉的物件不再做任何定時的工作。** 物件啟動時比對自己是不是設定指的那一個（`ctx.id.equals(env.PROOF_LOG.idFromName(env.PROOF_LOG_OBJECT_NAME))`，[Durable Object ID](https://developers.cloudflare.com/durable-objects/api/id/)：「`equals` is used to compare equality between two instances of `DurableObjectId`」，2026-11-21 讀的）；不是的話，alarm 響了什麼都不做，也不再設下一次（`src/proof-log.ts` 的 `#replaced`）。沒有這一條的話，它的 alarm 是還當著證明紀錄的時候設的，下一個台灣午夜照樣會響，把舊的證明紀錄的最後一檔、雜湊清單、卡片狀態檔和整份舊的指紋檔寫回同一個儲存桶：在本機照下面的步驟做的時候看到的就是這樣（`test/clearing.test.ts`，拿掉這一條就不過）。那之後新的物件要公布時，儲存桶裡的指紋檔不是它的，照[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)會停在 `fingerprint_file_differs`。這個比對在 Cloudflare 上還沒看過：下面第 5 步的確認就是在看它。
- **被換掉的物件每次啟動寫一行即時輸出** `{"event":"proof_log_object_replaced","object":"<它的名稱>"}`（`wrangler tail` 或儀表板的即時紀錄，沒有開保存；名稱是 `ctx.id.name`，拿不到時是 `null`）。真的被換掉的物件最多寫一次：部署之後它的 alarm 響的那一次，啟動時就把 alarm 刪了，之後沒有東西會再叫醒它。兩種例外：部署傳到每個地方的那幾秒，還跑著舊設定的 Worker 可能再問到它，每叫醒它一次多一行；被換掉時本來就沒有 alarm 的物件（表的版本和程式不同的那種）不會被叫醒，一行都不寫。**現任的物件不該寫這一行**；每隔一陣子就看到它，表示比對把現任的物件當成被換掉的了，那時不公布、不搬寫滿的檔、不刪過期的題目，而過卡照收。不看即時輸出也看得出來：指紋檔不再每天多一行，`test/site-check.ts` 有一項看這個（[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)）。
- **名稱不重複使用。** 把名稱改回用過的，後端問的就是那個舊物件，它存的紀錄都還在，也會重新開始公布。新的名稱用下一個號碼（`test-1` 之後是 `test-2`），維持 `test-` 開頭（[證明紀錄和物件的名稱要對得上](challenge-card-state-settings.md#證明紀錄和物件的名稱要對得上)）。
- **維護者刪儲存桶的檔，依據是 ADR-0028 和 ADR-0029。** 儲存桶只有 Worker 透過 binding 寫（ADR-0027、ADR-0029），例外有兩個，都寫在 ADR-0029：從副本換回一個檔（ADR-0033），和清空測試的證明紀錄時維護者在儀表板刪掉測試的儲存桶裡證明紀錄的目錄（ADR-0028「清空」）。正式的儲存桶沒有後面這個步驟。
- **`summary/` 不清。** 宣告總覽是從證明紀錄算出來的，不是證明紀錄的一部分。新的物件第一次公布時 `summary/latest.jsonl` 換成新的證明紀錄的，舊的證明紀錄的有日期的那幾份在 7 個日期內被程式刪掉（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）。在那之前（通常到部署後第一個台灣午夜），`latest.jsonl` 還是舊的證明紀錄的。
- **`crl/` 不清。** 清冊存檔和證明紀錄無關，檔名是內容的雜湊。留著的話，過卡的頁面一直下載得到清冊，鏡像也不必重抓、重建每一棵樹。

若同時更換獨立指紋格式，先與指紋庫維護者依[測試指紋換代](offsite-copy.md#測試指紋換代)安排封存、分支切換與首次公布。

### 切換前先清購買資料

在更換物件名稱或表版本**之前**，另做一次維護部署。這一步會永久關閉該測試物件的購買寫入。一般從證明紀錄重建不做這一步。

1. 暫停測試購買，讓待確認的交易完成。以仍認得舊物件資料表的版本開清理 PR。若已經發生表版本不符，先找回相符版本，保留原物件名稱、日期和表版本。把 `worker/src/target.ts` 的 `clearPurchasesFor` 從回傳 `null` 暫改為回傳目前 `env.test.vars.PROOF_LOG_OBJECT_NAME` 的完整字串常數。核對是本次要清空的 `test-` 名稱。不要從執行環境或請求動態讀取。
2. 維護者審查後部署到測試站。開啟即時紀錄，請求測試站 `GET /api/v1/fingerprint` 喚醒物件。確認出現 `test_purchases_cleared`，且 `object` 正是待換掉的名稱。物件在同一筆交易刪除付費卡面選擇、購買與撤銷鍵、目前綁定、待確認密文和撤銷查詢進度，核對三張購買表及進度已空，並封住遲到的寫入。等儲存同步完成才寫出事件。
3. **沒看到 `test_purchases_cleared`，或事件的 `object` 與待換物件名稱不符，就停下來，不得切換名稱或表版本。** 部署流程不會自動阻擋。跳過確認就換名稱，舊物件可能永久留下交易和匿名編號的連結。舊物件不再排程，若沒有再啟動或表版本不符，待確認的密文也可能過期後仍留在表內。請檢查部署、名稱和表版本。若錯過啟動時的輸出，開著即時紀錄重新部署同一清理版本，可重複執行。
4. 核對成功後才做下方第 1 步，在換名稱的 PR 同時把 `clearPurchasesFor` 改回回傳 `null`。只退回清理前的程式無法還原已刪的購買。

清掉的是現行表內資料。[平台的還原點](pages-and-files.md#保存期限與還原)仍涵蓋過去 30 天，可能含舊交易、綁定及加密暫存。保有相應金鑰的人若能還原舊密文，仍能解密。不要把還原舊物件當成恢復測試站的步驟。

### 步驟

照順序做。第 1、2 步 agent 可以做到開 PR 為止；第 3、4 步只有維護者能做。

1. **改設定，開 PR。** `wrangler.jsonc` 的 `env.test.vars`：
   - `PROOF_LOG_OBJECT_NAME`：下一個號碼
   - `TEST_PROOF_LOG_CLEARED_ON`：部署那一天的台灣日期，`YYYY-MM-DD`

   [設定檔](config-file.md#設定檔)表格裡的這兩個值跟著改。另按上方步驟復原清理版本的常數。測試的工具從 `wrangler.jsonc` 讀物件的名稱，看頁面上日期的測試各自設自己的日期，沒有測試寫死這兩個值（把這兩個值換成 `test-2`、`2026-11-20` 跑過 `worker/` 整套，都過）。
   - 測試擋得到的：名稱是 `test-` 開頭、日期是日曆上有的日期（[`test/environments.test.ts`](../test/environments.test.ts)）；日期不在今天（台灣日期）之後（[`test/clearing.test.ts`](../test/clearing.test.ts)）。
   - **測試擋不到的：只改了名稱、忘了改日期，或日期填成更早的某一天。** 兩個值各自都合法，測試看不到上一次的值。看 PR 的人要看這兩行是不是一起改的；部署之後首頁最上面那一行的日期是另一次機會。`wrangler.jsonc` 是「部署會執行到的東西」（`CONTRIBUTING.md`），這個 PR 由維護者看過才合併。清空是因為程式改了的時候（規則的版本加了一號），這兩行和那個修改放在同一個 PR，或緊接著合併：改名稱的部署先出去的話，新的物件第一次啟動時記下的是舊程式的版本號，程式一換又是 `paused`。
2. **部署。** 合併到 `main`，由 GitHub Actions 部署（[從 GitHub Actions 部署](deploy-test.md#從-github-actions-部署)）；或維護者在自己的電腦上 `pnpm run deploy:test`。部署完成之後：
   - `curl -s https://test.iamreal.tw/api/v1/fingerprint` 回 `{"date":null,"count":0,"fingerprint":"000…0"}`（64 個 0）：後端問的是新的物件，它還沒公布過
   - 首頁最上面那一行的日期是新的日期，兩個數字都是 0。頁面最多被快取 60 秒，剛部署完看到舊的，過一兩分鐘再看
   - **從這時候到鏡像的下一輪（整點，最長一小時），過卡送出會回 `crl_stale`**：新的物件不知道任何一份清冊，鏡像每一輪一開始把索引列著的最新清冊交給證明紀錄的物件（[`src/mirror.ts`](../src/mirror.ts) 開頭說明的第 3 步）。發題目、查卡片現況照常
3. **維護者清空儲存桶的 `proof-log/`。** 在 Cloudflare 的儀表板：R2 → `iamreal-test-data` → 勾「View prefixes as directories」→ 選 `proof-log/` 這個目錄 → Delete（[Delete objects](https://developers.cloudflare.com/r2/objects/delete-objects/)：「Select the objects or folders you want to delete」，2026-11-21 讀的）。`crl/` 和 `faces/`（[卡面的清單](face-list.md#卡面的清單)）不要選。部署的權杖做不到這一步：它沒有 R2 的權限，連讀儲存桶的資料都被拒絕（[第一次部署量到的](first-deploy-measurements.md#第一次部署量到的)），這個專案也沒有 R2 的 API 權杖（ADR-0029）。
   - **在部署之後做，不要在之前。** 部署之前，舊的物件還是證明紀錄的物件：台灣午夜一到它會把剛刪掉的檔再寫出來。
   - **在部署後的第一個台灣午夜之前做完最好。** 新的物件在它第一次啟動那天不公布，隔天的台灣午夜才第一次公布。那時 `proof-log/fingerprints.jsonl` 還是舊的證明紀錄的那一份的話，這一次公布整個不做（`fingerprint_file_differs`），之後每隔一段時間再看一次（最長一小時），到 `proof-log/` 清掉為止；清掉之後的下一次嘗試就公布，不用再部署（`test/clearing.test.ts` 的第二項）。舊的證明紀錄從來沒有公布過（沒有指紋檔）的話不會停，但舊的卡片狀態檔會留到生命週期規則刪掉它。
   - 清完之後：`curl -sI https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 回 `404`。`-I` 送的是 `HEAD`，這個網域上 `HEAD` 不經過 Cloudflare 的快取（回應是 `cf-cache-status: DYNAMIC`，2026-11-21 看到的），所以刪了馬上就是 `404`；用 `GET` 下載的人最多 60 秒內還會拿到快取著的舊檔
4. **維護者清資料網域上 `proof-log/` 的快取。** 舊的證明紀錄有寫滿的紀錄檔時才需要；沒有的話 `proof-log/` 底下每個檔都只快取 60 秒，等一分鐘就好，做了也無妨。在 Cloudflare 的儀表板：`iamreal.tw` 這個 zone → Caching → Configuration → Purge Cache → Custom Purge → Purge by 選 Prefix → 填 `test-data.iamreal.tw/proof-log` → Purge（[Purge cache by prefix](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)，2026-11-21 讀的；每一種方案都能用，[Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)「Availability and limits」）。部署的權杖只有一個 Worker 的權限（ADR-0029），做不到這一步。
   - **為什麼要清**：舊的寫滿紀錄檔和雜湊清單曾標為 `public, max-age=31536000, immutable`（[寫滿的紀錄檔搬到 R2](submit-record.md#寫滿的紀錄檔搬到-r2)），那是照「同一個網址的內容不會再變」標的。清空之後新的證明紀錄從 0 筆開始，寫滿第一檔時用的是同一個網址 `proof-log/0000000000000000.jsonl`，內容不同。舊快取最長一年仍可能送舊檔。遷移後的滿檔是一小時，雜湊清單仍是一年。
   - **在第 3 步之後做。** 先清快取、後刪檔的話，中間有人下載，舊檔又被快取一年。
   - **用 Prefix，不用 Single-file（URL）。** 資料網域的回應帶 `Vary: Origin`（2026-11-21 線上看到的）；Cloudflare 的文件寫，從儀表板照網址清，清不掉請求帶 `Origin` 的那一份（[Purge by single-file](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/)「Resources with special headers」：「A single-file purge performed through your Cloudflare dashboard does not clear objects that contain any of the following: Origin header…」，2026-11-21 讀的）。照前綴清的文件寫的是那個目錄底下的每一個網址都清（Purge cache by prefix：「any URI for a resource within the purged directory is purged」），沒有另外講帶 `Origin` 的那一份，所以下面確認時兩種都問。
   - **清完之後確認，用 `GET`**：舊的證明紀錄每一個寫滿的檔（依清除前的分檔筆數確認檔名，例如每檔 100 筆時，依序為 `0000000000000000.jsonl`、`0000000000000100.jsonl`……）和它的雜湊清單，帶和不帶 `Origin` 各下載一次，都要是 `404`，而且不是 `cf-cache-status: HIT`（文件：「To verify a purge, request the asset after purging and confirm that `CF-Cache-Status` is no longer `HIT`」，[Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)）。回 `200`、`HIT` 就是快取裡還有舊檔。

     ```sh
     for f in proof-log/0000000000000000.jsonl proof-log/hashes/0000000000000000.txt; do
       curl -s -o /dev/null -D - "https://test-data.iamreal.tw/$f" | grep -i -e '^HTTP' -e '^cf-cache-status' -e '^age'
       curl -s -o /dev/null -D - -H 'Origin: https://test.iamreal.tw' "https://test-data.iamreal.tw/$f" | grep -i -e '^HTTP' -e '^cf-cache-status' -e '^age'
     done
     ```

     - **不能用 `curl -I`。** `-I` 送的是 `HEAD`，這個網域上 `HEAD` 不經過快取、直接問儲存桶：第 3 步刪了檔之後，不管快取清了沒有都是 `404`。2026-11-21 對一份標一年的清冊檔（`crl/<SHA-256>.crl`）看到的：`GET` 是 `cf-cache-status: HIT`、帶著 `age`，同一個網址的 `HEAD` 是 `DYNAMIC`。
     - **帶和不帶 `Origin` 是兩份快取，兩種都要問。** 同一天對同一個檔：不帶 `Origin` 的 `GET` 是 `HIT`、`age` 約 144,000 秒；帶 `Origin: https://test.iamreal.tw` 的是另一份（第一次 `MISS`，接著 `HIT`、`age` 幾十秒，帶 `Access-Control-Allow-Origin`）。過卡的頁面在瀏覽器裡下載時帶的是後面那一種。
     - **每個來源各有一份，指令問不完。** 2026-11-21 對指紋檔 `fingerprints.jsonl`（當時在改名之前的目錄）用 `GET` 看到的：不帶 `Origin` 的第二次是 `HIT`；帶 `Origin: https://test.iamreal.tw` 的第一次 `MISS`、第二次 `HIT`，多 `Access-Control-Allow-Origin`；帶別的來源的又是它自己的一份，第一次 `MISS`、第二次 `HIT`，沒有那個標頭（當時 CORS 只允許測試網站；2026-11-30 改成任何來源之後，回應照樣帶 `vary: Origin`，沒問過的來源照樣第一次 `MISS`）。所以任何一個網站的頁面下載過舊檔，快取裡就多一份帶它那個來源的。照前綴清會不會把這些都清掉，文件沒有講；測試的證明紀錄還沒有寫滿的檔，現在也驗不到。上面的指令只問得到不帶來源和帶測試網站來源的這兩份。
     - 不存在的檔不會被快取（`404` 的回應是 `cf-cache-status: BYPASS`，同一天看到的），所以清乾淨之後這兩行都是 `404`，不會因為問過一次就留下東西。
     - 新的證明紀錄已經公布過才做這一步的話，`proof-log/0000000000000000.jsonl` 可能是新的證明紀錄還沒寫滿的最後一檔：`200`，`Cache-Control` 是 `public, max-age=60`，不是一年的那一種。
     - 這個指令問到的應該只是回答這一次請求的那個 Cloudflare 機房：這是從文件推的，沒有實測。文件寫清掉的檔之後是在「the specific Cloudflare data center that served the request」重新放進快取（[Purge by single-file](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/)），也就是每個機房各有自己的一份；其他機房沒辦法從外面一個一個問。
5. **確認。**
   - `IAMREAL_PROVING_KEYS_DIR=/path/to/proving-keys node --experimental-strip-types test/site-check.ts`（[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)）全過。新的證明紀錄還沒公布過，所以指紋檔那兩項比的是「沒有檔、介面回的日期是 `null`」。**它全過不表示可以過卡**：它只送 `GET`，看不到證明紀錄是不是 `paused`，也看不到新的物件知不知道清冊，這兩種狀態下每個 `GET` 的回答都和平常一樣
   - **證明紀錄收不收過卡**：送一次 `curl -s -X POST https://test.iamreal.tw/api/v1/challenges`。這是唯一會寫入的確認：後端存一個題目，10 分鐘後不認得，之後定時刪掉（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)），證明紀錄裡不留任何東西。agent 送之前要維護者同意。

     | 回應 | 意思 |
     |---|---|
     | `200`、`{"challenge":"<今天的台灣日期>.…"}` | 收。存著的規則版本和程式的相同 |
     | `503`、`{"error":"paused"}` | 不收：物件存著的規則版本和程式的不同（[兩個版本號](challenge-card-state-settings.md#兩個版本號)）。剛清空就看到這個，表示後端問的還是舊的物件（設定沒有部署出去），或新的物件是在程式換掉之前第一次啟動的（第 1 步講的順序） |
     | `500` | 設定對不上（`PROOF_LOG_KIND` 和名稱、`TEST_PROOF_LOG_CLEARED_ON` 不是日期），或表的版本和程式的不同 |

   - **新的物件知不知道清冊，沒有不過卡就能確認的方法。** 發題目不看清冊，`200` 不表示送出不會回 `crl_stale`。靠的是時間：部署後的第一個整點那一輪鏡像交給它（第 2 步）。那一輪有沒有成功，看儀表板上排程的那一次是不是成功的，或 `wrangler tail` 那一輪沒有以例外結束（[`src/mirror.ts`](../src/mirror.ts)：沒交給 Durable Object 的一輪以例外結束）。整點過後第一次真的過卡（維護者用真卡片）才是最後的確認
   - 部署後的第一個台灣午夜過後：`https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 恰好一行，日期是那一天，筆數是新的證明紀錄的筆數；`proof-log/card-state/` 只有那一天的檔。這一行多於一行、或筆數是舊的證明紀錄的筆數，表示被換掉的物件還在寫（上面「被換掉的物件」那一條在 Cloudflare 上沒有成立），那時回報，不要再刪一次了事
   - 然後 `iamreal-verify -proof-log test -data https://test-data.iamreal.tw/` 獨立驗證一次（[`cmd/iamreal-verify/README.md`](../../cmd/iamreal-verify/README.md)）

### 做到一半停下來時

| 停在 | 測試網站的狀態 | 接下來 |
|---|---|---|
| 第 1 步的 PR 還沒合併 | 完成前置清理後，購買已關閉，付費卡面回到預設。清空是因為 `paused` 的話，照舊不收過卡 | 合併 |
| 部署沒有成功 | 用 `GET /api/v1/fingerprint` 看：回的還是舊的證明紀錄的那一行，就是沒有換 | 修好再部署 |
| 部署了，`proof-log/` 還沒清 | 後端和頁面已經是空的證明紀錄；資料網域上還是舊的證明紀錄的檔，`iamreal-verify` 獨立驗證資料網域看到的是舊的證明紀錄。隔天起不公布，每次嘗試一行 `fingerprint_file_differs` | 做第 3 步 |
| `proof-log/` 清了，快取還沒清 | 舊的證明紀錄有寫滿的檔時，那幾個網址在快取著它的地方還是舊檔（最長一年）；其餘同下一列 | 做第 4 步 |
| `proof-log/` 和快取都清了，還沒到午夜 | 資料網域上沒有證明紀錄的檔（`404`），`iamreal-verify` 當成公布了 0 筆、報少了指紋檔 | 等午夜，做第 5 步 |

清空之後，測試網站上原本的島民證明連結都是「找不到」，頁面上的清空日期說明原因（ADR-0028）。別人下載過的舊的證明紀錄收不回來（`design/copy/privacy/`）。

### 清不到的快取

第 4 步清的只有 Cloudflare 自己的快取。清不到的：

- **瀏覽器的快取。** 用瀏覽器打開過舊的證明紀錄寫滿的檔的人，瀏覽器在一年內可以直接用存著的那一份，重新整理也不必再問（`immutable`：「The user should not send a conditional revalidation request … to check for updates, even when the user explicitly refreshes the page」，[Cloudflare 的 Cache-Control 說明](https://developers.cloudflare.com/cache/concepts/cache-control/)，2026-11-21 讀的）。清掉瀏覽器自己的快取才會拿到新的。
- **Cloudflare 以外的快取。** 回應標的是 `public`，下載的人和 Cloudflare 之間的代理伺服器可以存一年。
- **已經下載到自己電腦上的檔。**

`iamreal-verify` 自己沒有快取，但它送的是一般的 `GET`，一樣經過 Cloudflare 的快取：它拿到的是回答它的那個機房存著的、不帶 `Origin` 的那一份。所以第 4 步清到了，它拿到的才是新的；第 4 步沒做或沒清到，它也會拿到舊檔。它不受影響的只有瀏覽器的快取那一層。過卡的頁面只從資料網域拿 `crl/`，不拿 `proof-log/`，不受影響。

**獨立驗證的人拿到舊檔時會看到什麼。** 舊的證明紀錄的檔本身是一份完整的紀錄檔，每一行都讀得懂，所以不會是「讀不懂」；對不上的是它和每天重寫的那幾樣（指紋檔、還沒寫滿的最後一檔的雜湊清單、卡片狀態檔，都只快取 60 秒）：

- 紀錄檔是舊的、指紋檔是新的：指紋檔的行對不上證明紀錄，`iamreal-verify` 每一行印 `fingerprints.jsonl line <行號>: fingerprint … is not the proof log fingerprint of the first <筆數> records, …`，或筆數超過時 `count <筆數>, but the proof log has <筆數> records`
- 紀錄檔和雜湊清單一新一舊：`<檔名> is not the record hash list of the proof log`
- 卡片狀態檔和從舊紀錄算出來的卡片逐張不同

這幾種結束碼都是 1（[`cmd/iamreal-verify/README.md`](../../cmd/iamreal-verify/README.md)「紀錄目錄」）。在測試的證明紀錄裡看到這些，先看拿到的紀錄檔是不是清空之前的：頁面最上面寫著上次清空的日期，紀錄檔裡的紀錄比它早就是。那時先分是哪一層的快取：檔是用瀏覽器下載的，清掉瀏覽器的快取，或改讓 `iamreal-verify` 自己下載（`-data https://test-data.iamreal.tw/`），就不經過瀏覽器的那一層；`iamreal-verify` 自己下載的還是舊檔，最可能是 Cloudflare 的快取沒清到（第 4 步沒做，或回答你的那個機房還留著），也可能是你和 Cloudflare 之間的代理存著舊檔；從外面分不出是哪一種。換一個網路再下載一次；還是舊檔就在這個程式庫開 issue，請維護者再做一次第 4 步。正式的證明紀錄不清空，同一個網址的內容不會變，沒有這個問題。

舊物件也保留免費卡面選擇和未清除的未簽章換卡面許可資料。切換後不再對這個物件查詢或排程清理，這些資料也不會搬到新的物件。
