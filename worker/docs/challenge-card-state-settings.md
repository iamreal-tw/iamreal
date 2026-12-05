## 題目、卡片現況、設定

介面的格式在 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)。這一節寫這個後端怎麼做。程式在 [`src/api.ts`](../src/api.ts)、[`src/proof-log.ts`](../src/proof-log.ts)、[`src/card-table.ts`](../src/card-table.ts)、[`src/json.ts`](../src/json.ts)；測試在 [`test/api.test.ts`](../test/api.test.ts)，案例是從 Go 舊後端的 `api_test.go` 搬過來的。

### `/api/` 底下每個回應

- 都帶 `X-Content-Type-Options: nosniff` 和 `X-Request-Id`（8 個隨機位元組的十六進位）。不設 cookie，不送 CORS 標頭。收使用統計的那一個（[使用統計](counts.md#使用統計)）回 `204`，沒有內容，也就沒有 `Content-Type`；預覽卡面的那一個回 PNG（[給客戶端的清單、預覽和現況](face-list.md#給客戶端的清單預覽和現況)）；其他的都是 JSON。
- 都帶 `Cache-Control: no-store`，所以每個回應的 `X-Request-Id` 都是自己的。只有卡面的清單答得出來時（`200`）帶 `public, max-age=300`：每個人收到的都相同，快取會連同它的請求編號一起留著。
- 不是介面的路徑回 `404` `not_found`；方法不對回 `405` `method_not_allowed`，帶 `Allow`。
- **後端只替一種請求存連線紀錄**（ADR-0022，[連線紀錄](connection-log.md#連線紀錄)）：帶著後端發過的題目、被算了一次的送出一筆。其他的請求後端不寫任何東西。後端自己出錯（回 `500` `internal`）時另外寫一行，只在即時的輸出看得到，沒有開保存：

  ```
  {"event":"internal_error","id":"<請求編號>","endpoint":"/api/v1/challenges","where":"proof_log","error":"Error"}
  ```

  `endpoint` 只會是介面自己的路徑，`error` 是例外的類別名稱，`where` 是程式裡寫死的值之一（全部列在 `src/api.ts` 的 `Where`），常見的是下面幾個：

  | `where` | 意思 |
  |---|---|
  | `settings` | 設定不對：`PROOF_LOG_KIND` 不是 `test` 也不是 `production`，或它和 `PROOF_LOG_OBJECT_NAME` 對不上（見[證明紀錄和物件的名稱要對得上](#證明紀錄和物件的名稱要對得上)） |
  | `schema` | 證明紀錄的 Durable Object 裡的表是另一版建的（見[兩個版本號](#兩個版本號)） |
  | `proof_log` | Durable Object 裡其他的錯，包括存著的卡片狀態壞了（見[讀卡片狀態時的檢查](#讀卡片狀態時的檢查)） |
  | `faces` | 卡面的清單的 Durable Object 或卡面的圖讀不到（[給客戶端的清單、預覽和現況](face-list.md#給客戶端的清單預覽和現況)） |
  | `handler` | 其他地方 |

  例外的訊息不寫：訊息可能引用請求的內容。這一行沒有題目、匿名編號、帳號、對方的位址。
- 介面會讀的請求內容最多 64 KB（65,536 個位元組），超過就是 `malformed`，多的部分不讀。`challenges` 不讀內容，送什麼、多長都不看。巢狀超過 16 層的 JSON 也是 `malformed`。
- 讀 JSON 用自己寫的讀法（`src/json.ts`）：`JSON.parse` 遇到重複的鍵會留下後面那個而不報錯，這裡重複的鍵一律拒絕（ADR-0014）。多一個鍵、少一個鍵、鍵的大小寫不同、值不是字串、物件後面還有東西、不是 UTF-8、開頭有位元組順序記號，都是 `malformed`。

### 五個介面

| 介面 | 誰回答 | 做法 |
|---|---|---|
| `POST /api/v1/challenges` | Durable Object | 日期是發出那一刻的台灣日期，加 16 個隨機位元組；先存進題目表再回。請求的內容不讀。存著的規則版本和程式的不同時不發，回 `503` `paused` |
| `POST /api/v1/records` | Worker 和 Durable Object 各兩段 | 見[送出一筆](submit-record.md#送出一筆) |
| `POST /api/v1/card-state` | Worker 檢查格式，Durable Object 讀卡片狀態表 | 場合字串不是這份證明紀錄的、匿名編號不是它唯一的寫法，都是 `malformed`，不問 Durable Object。平台表的每個平台一項；存著的狀態沒有某個平台的名額時，那一項是沒用過的名額。回應沒有 `head` |
| `GET /api/v1/config` | Worker 自己 | `crl_max_age_days` 是 3；`platforms` 是這份證明紀錄的平台表；`min_app` 是這份證明紀錄的最低版本 |
| `POST /api/v1/counts` | Worker 檢查，收使用統計的 Durable Object 收 | 見[使用統計](counts.md#使用統計)。不問證明紀錄的 Durable Object |
| `GET /api/v1/fingerprint` | Durable Object | 最近一次公布的那一行：`date`、`count`、`fingerprint`。回的是物件記著自己已經寫進指紋檔、讀回核對過的最後一行，不去讀儲存桶（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）。還沒公布過時 `date` 是 `null`、`count` 是 0、`fingerprint` 是 64 個 0。`paused` 時照常回答。舊後端叫 `head` 的那個介面，Worker 沒有 |

**平台表**寫在 [`protocol/src/platforms.ts`](../../protocol/src/platforms.ts)，照證明紀錄分兩張，內容和 `spec/scope.md` 的表一字不差（`protocol/` 的測試拿規格的 Markdown 核對）。後端只從 [`src/settings.ts`](../src/settings.ts) 的 `proofLogSettingsOf` 一個地方取得它：`config` 送給裝置的、`card-state` 列的、檢查存著的卡片狀態用的是同一張。這個環境用哪一份證明紀錄，是設定 `PROOF_LOG_KIND`（見[設定檔](config-file.md#設定檔)）；設定只說是哪一份，表的內容不在設定裡。

**最低版本**（`min_app`，`spec/min-app.md`、ADR-0035）寫在 [`src/min-app.ts`](../src/min-app.ts)，正式的證明紀錄和測試的證明紀錄各一組，同樣照 `PROOF_LOG_KIND` 選，從 `proofLogSettingsOf` 取得。現在兩組的 `build` 都是最小的 1，不擋任何一版 app。調高時改這個檔和 `test/api.test.ts` 裡逐字比對的 `config`，一次一個 PR，說明裡寫理由。後端收證明時不看 app 的版本；`test/api.test.ts` 確認兩份證明紀錄送出的值兩個 app 都讀得懂（`protocol/src/min-app.ts`）。

**教操作的示範**（`design/motion/`，[#369](https://github.com/iamreal-tw/iamreal/issues/369)）的算法寫在 [`src/teaching-animation.ts`](../src/teaching-animation.ts)：給時間表、平台和秒數，算出那一刻的狀態。後端自己不執行它；它是網站的播放程式（`site/demo.js`）帶到瀏覽器的那一份，所以不引用任何檔。`test/teaching-animation.test.ts` 檢查兩份時間表自己說得通，並拿 `spec/vectors/teaching-animation.json` 的每一個答案比對。答案由 `test/generate/teaching-animation.ts` 寫出（在這個目錄跑 `node --experimental-strip-types test/generate/teaching-animation.ts`）：每一個答案手寫在裡面，寫檔前用 `src/teaching-animation.ts` 算一次，有一個不同就不寫。

### 證明紀錄和物件的名稱要對得上

**命名規則：測試的證明紀錄的 Durable Object 名稱（`PROOF_LOG_OBJECT_NAME`）一律以 `test-` 開頭；正式的證明紀錄的不可以以 `test-` 開頭。** 所以從名稱就看得出一個物件裡是哪一份證明紀錄，設定錯了有兩層擋：

| | 擋什麼 | 怎麼擋 |
|---|---|---|
| 合併之前 | 經過 PR 的設定錯誤 | [`test/environments.test.ts`](../test/environments.test.ts) 用 wrangler 的讀法讀 `wrangler.jsonc`：`test` 環境的 `PROOF_LOG_KIND` 必須是 `test`、`PROOF_LOG_OBJECT_NAME` 必須以 `test-` 開頭、R2 的儲存桶必須是 `iamreal-test-data`。PR 的檢查會跑它。之後加正式環境時，這個測試要加對應的一段 |
| 執行時 | 不經過 PR 的：從本機用改過的設定檔部署 | 後端取得設定的那一處（`src/settings.ts` 的 `proofLogSettingsOf`）每次都檢查 `PROOF_LOG_KIND` 合法、而且和 `PROOF_LOG_OBJECT_NAME` 相符：`test` 配 `test-` 開頭的名稱，`production` 配不是 `test-` 開頭的名稱 |

執行時不符的話：

- 五個介面（`challenges`、`card-state`、`records`、`config`、`fingerprint`）一律回 `500`，寫一行 `where` 是 `settings` 的紀錄。每個介面都是先讀設定才做別的事。
- Worker 不去問 Durable Object。Durable Object 自己啟動時也讀同一處，設定不對就不啟動，不建表、不讀不寫。
- 設定改對之後照常，物件裡原有的東西都還在。

之後的介面（頁面）只要經過 `proofLogSettingsOf` 取得設定，就有同樣的檢查。

### 讀卡片狀態時的檢查

`src/card-table.ts` 的 `readCard` 讀出一列之後，照 `spec/record-rules.md`「State」和這份證明紀錄的平台表檢查，不合就丟例外，`card-state` 回 `500`；壞掉的狀態不交給任何人：

- `last_card_proof` 是日期；`proofs_on_last_date` 至少是 1（不設上限：一天幾筆是後端的設定，寫入那時的上限可能和現在不同）；`last_seq` 至少是 1
- 每個名額的平台在平台表裡
- `switch_count` 是 0 到 5；名額的各項彼此說得通，也和上次過卡日說得通（`protocol/` 的 `possibleSlot`：例如 `current` 有值時等於 `last_declared`、有帳號就有上次過卡日）
- `current` 和 `last_declared` 合那個平台的帳號格式

5 這個上限用的是 `protocol/src/record-rules.ts` 的常數。`writeCard` 寫入時不做這些檢查：它寫的是規則的函式交出來的狀態。

### Durable Object 裡存的

建表的程式在 `src/proof-log.ts` 的 `TABLES` 和 `src/card-table.ts` 的 `CARD_TABLE`，物件每次啟動時執行（`CREATE TABLE IF NOT EXISTS`）。

| 表 | 一列是什麼 | 欄位 |
|---|---|---|
| `challenges` | 一個發出、還沒過期的題目 | `challenge`、`issued_ms`（發出的時間）、`submissions`（送出的次數）、`accepted`（是否已接受） |
| `records` | 一筆還沒搬到 R2 的紀錄：還沒寫滿的最後一檔的每一筆，和寫滿了、還沒搬完的那一檔 | `seq`、`line`（它在紀錄檔裡的那一行，含結尾的換行；照序號接起來就是紀錄檔）、`record_hash`、`fingerprint`（加上這一筆之後的指紋） |
| `published` | 指紋檔的一行：證明紀錄公布過的一天 | `date`（台灣日期）、`count`（那一刻的筆數）、`fingerprint`（那一刻的指紋）、`in_bucket`（這一行是不是已經在儲存桶的指紋檔裡） |
| `first_day` | 只有一列：證明紀錄從哪一天之後開始公布 | `date`（物件第一次用會公布的程式啟動那一天的台灣日期） |
| `rebuild_state` | 只有一列：上一次從證明紀錄重建是哪一次、做到哪裡（[從證明紀錄重建](rebuild.md#從證明紀錄重建)） | `token`（維護者取的名稱）、`status`（`running`、`swapped`、`refused`）、`source`（從物件自己記的讀，還是只從儲存桶讀）、`records` 和 `fingerprint`（做到第幾筆、那時的指紋）、`published_count`、`published_fingerprint`、`published_date`（要對上的那一行）、`reason`（沒換的原因）。重建進行中另有一組 `rebuild_` 開頭的暫存表，做完就刪 |
| `full_files` | 一個已經搬到 R2 的寫滿的紀錄檔 | `records_before`（這一檔之前的筆數，就是檔名裡的數字）、`fingerprint_after`（這一檔結尾的指紋）、`file_sha256`（寫進 R2、讀回來核對過的那一檔的 SHA-256） |
| `cards` | 一張有過有效紀錄的卡片 | `scope_string`、`scoped_id`、`last_card_proof`、`proofs_on_last_date`、`slots`、`last_seq`（這張卡片最後一筆有效紀錄的序號） |
| `cards_copy` | 公布途中才有：卡片狀態表在公布那一刻的複本，欄位和 `cards` 相同 | 同 `cards` |
| `newest_crls` | 一把發證金鑰最新兩份可用清冊的其中一份，照鏡像上一次交來的（[排程做什麼](schedule.md#排程做什麼)第三步） | `issuer`、`place`（0 是最新的）、`root`、`crl_number`、`crl_date` |
| `crl_arrivals` | 一份清冊第一次交給物件的時間 | `issuer`、`crl_number`、`root`、`first_ms` |
| `proof_log` | 整份證明紀錄，只有一列 | `count`（筆數）、`fingerprint`（指紋）、`latest_valid_date`（證明紀錄裡最晚的有效日期）、`rules_version`（卡片狀態是照哪一版規則算的）、`schema_version`（這些表是照哪一版建的） |

- `cards` 的欄位就是 `spec/record-rules.md`「State」的項目，加上 `last_seq` 和 `proofs_on_last_date`（這張卡片日期是 `last_card_proof` 的有效紀錄有幾筆）。後者不是紀錄規則的狀態，是後端自己的上限要讀的（[送出一筆](submit-record.md#送出一筆)的 `daily_limit`），卡片狀態檔不寫它；放在同一列，是因為它和規則的狀態在同一個交易裡跟著每一筆有效紀錄改。`slots` 是一個 JSON 物件，鍵是平台代號，每個值恰好是 `current`、`last_declared`、`switch_count`，名稱和寫法跟 `card-state` 回應的 `platforms` 相同。只存事實（更換過幾次），不存結論（還能不能換）。沒有有效紀錄的卡片沒有列。
- 這張表只放紀錄規則的狀態，和頁面用的衍生表（`view_` 開頭的五張，見[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）分開：衍生表可以整份重建，規則的狀態錯了會收下拿不掉的紀錄。
- `records` 是送出一筆（[#67](https://github.com/iamreal-tw/iamreal/issues/67)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上這張表。`fingerprint` 每一筆都存，切檔時最後一筆的那個值記進 `full_files`，下一檔的雜湊清單第一行就是它（`spec/record.md`「Record hash lists」），不必從頭重算。
- `full_files` 是搬檔（[#149](https://github.com/iamreal-tw/iamreal/issues/149)）加的新表，表的版本也沒有變。一檔的 1,000 筆從 `records` 刪掉和這張表多一列是同一個交易，所以每一筆紀錄不是還在 `records`，就是它那一檔列在這裡（[寫滿的紀錄檔搬到 R2](submit-record.md#寫滿的紀錄檔搬到-r2)）。列是連續的：`records_before` 是 0、1000、2000……，`records` 的第一筆緊接在最後一列那一檔之後。
- `published` 和 `first_day` 是每天公布（[#70](https://github.com/iamreal-tw/iamreal/issues/70)）加的新表，表的版本沒有變。`published` 的列寫了就不改、不刪：一個日期的那一行不會變。它是指紋檔的正本，儲存桶裡的檔每次整個從它寫出來，寫之前先看儲存桶現有的是不是它的開頭（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）。
- `cards_copy` 是換日公布寫卡片狀態檔用的（[#183](https://github.com/iamreal-tw/iamreal/issues/183)），不是一直在的表：公布那一刻建、公布結束就刪，表的版本沒有變（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)「同一刻」）。除了公布，沒有程式讀它。
- `retries` 是失敗後等多久再試（[#181](https://github.com/iamreal-tw/iamreal/issues/181)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上一張空表，等於沒有失敗過。一件定時工作（重建衍生表、搬檔、每天公布、宣告總覽、從證明紀錄重建）上一次失敗時有一列：連續失敗了幾次、下一次什麼時候試；成功就刪掉那一列（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。
- `crl_arrivals` 是後端收第二新的樹根加時限（[#543](https://github.com/iamreal-tw/iamreal/issues/543)）加的新表，表的版本沒有變。列寫了就不改：同一份清冊再交一次，時間不變。不在最新兩份裡、而且是 7 天前交來的列刪掉；7 天比任何一份清冊能當最新的時間都長（清冊日期加 3 天），所以換回比較舊的兩份時，還找得到它們第一次的時間。在它之前建的物件下一次啟動時補上這張表，存著的最新兩份都當作那一刻才交來：升級那一刻正在進行的過卡，照樣收第二新的樹根。
- `summary_written` 是宣告總覽（[#665](https://github.com/iamreal-tw/iamreal/issues/665)）加的新表，表的版本沒有變。只有一列：最新寫過宣告總覽的那一行的日期。在它之前建的物件下一次啟動時補上一張空表，等於還沒寫過，接著就寫最新那一行的宣告總覽（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）。
- 有幾張表拿掉了。有這些表的物件下一次啟動時把它們刪掉，裡面的列跟著刪除（`src/retired-tables.ts`，`test/retired-tables.test.ts`）；沒有這些表的物件不受影響，再啟動幾次結果都相同。表的版本沒有變：這一版讀寫的表都沒有動。刪掉的是物件現在的儲存；Durable Object 的儲存可以還原到過去 30 天內的時間點，那段時間內仍然還原得出來。
  - 卡面票選的三張表 `ballots`、`ballot_counts`、`ballots_counted`（[#754](https://github.com/iamreal-tw/iamreal/issues/754)、[#755](https://github.com/iamreal-tw/iamreal/issues/755)）：票選沒有在正式網站上線就拿掉了，測試網站收過的選票跟著刪除。
  - 水啦的四張表 `likes`、`like_counts`、`like_publication`、`likes_waiting`（[#798](https://github.com/iamreal-tw/iamreal/issues/798)、[#799](https://github.com/iamreal-tw/iamreal/issues/799)）：水啦沒有在正式網站上線就拿掉了（[#913](https://github.com/iamreal-tw/iamreal/issues/913)），測試網站的物件下次啟動時，收過的水啦跟著刪除；已經被換掉、不會再啟動的舊物件不受影響（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）。`retries` 裡公布水啦紀錄失敗時留下的那一列也刪掉。資料儲存桶裡的 `likes/`，後端不再寫，也不刪；測試網站公布過的只有一個沒有任何水啦的 `likes/likes.json`，2026-12-04 在儀表板刪了。
  - `challenge_uses`：記錄一個題目第一次送出時的用途。現在題目只用在送出一筆，不需要這張表。表裡第一次送出時不是當紀錄用的題目，啟動時先從 `challenges` 刪掉，之後拿它送出一筆會回 `challenge_unknown`。
- `rules_version` 在物件第一次啟動時記下當時程式的版本號；和程式的不同時不收過卡（見下面）。

### 兩個版本號

`proof_log` 那一列記著兩個版本號，都是物件第一次啟動時寫入當時程式的常數。那一列用 `INSERT OR IGNORE` 建，已經有了就不動：沒有任何程式會把存著的版本號改成新的。

| | 規則的版本 `rules_version` | 表的版本 `schema_version` |
|---|---|---|
| 程式裡的常數 | `protocol/` 的 `RULES_VERSION` | `src/proof-log.ts` 的 `SCHEMA_VERSION`，現在是 1 |
| 什麼時候加一號 | 紀錄規則改了、存著的卡片狀態因此失效（`spec/record-rules.md`「The version number」） | **改到任何一張已經存在的表**：加欄位、拿掉欄位、欄位的意思變了、改主鍵。只是多一張新的表、多一個索引不用加：建表的程式會在沒有它們的物件上補上 |
| 存著的和程式的不同時 | 不收過卡：`challenges` 和 `records` 回 `503` `paused`，不發題目、不計次、不寫入；`card-state` 和 `config` 照常。`records` 的請求本身讀不懂時（`malformed`、`scope`、`platform`）仍然先回那個代碼，那一段不問 Durable Object。這不是後端出錯，不寫那一行紀錄 | Durable Object 的每個方法都不讀不寫，丟錯誤；`challenges`、`card-state`、`records` 回 `500`，那一行紀錄的 `where` 是 `schema`；`GET /api/v1/faces` 也回 `500`，因為「熱門」的張數是從這個物件算的。alarm 響了也什麼都不做 |
| 怎麼處理 | 重建狀態（[#51](https://github.com/iamreal-tw/iamreal/issues/51)） | 現在沒有搬移表的程式。處理的方法是清空測試的證明紀錄（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）。真正的搬移留給 [#118](https://github.com/iamreal-tw/iamreal/issues/118)，封閉試用之前定 |

兩件事不共用代碼：`paused` 是規則的版本，`schema` 是表的版本。

表的版本為什麼要擋：表是用 `CREATE TABLE IF NOT EXISTS` 建的，已經存在的表不會跟著程式變，新的程式會照新的欄位去讀舊的表。

`config` 由 Worker 自己回答、不問 Durable Object，所以表的版本不同時它照常回 `200`；不是介面的路徑（`404`）、方法不對（`405`）也照常。

### 過期的題目怎麼刪

題目發出後不到 10 分鐘可以用；剛好 10 分鐘就是過期。Durable Object 用自己的 alarm 刪。

一個 Durable Object 同一時間只能排一個 alarm，再呼叫 `setAlarm` 會蓋掉原來的（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)：「Each Durable Object is able to schedule a single alarm at a time by calling `setAlarm()`」「If you call `setAlarm` when there is already one scheduled, it will override the existing alarm」，2026-11-20 讀的）。所以定時的工作不各自設 alarm，而是照同一個形狀寫（`src/proof-log.ts` 的 `TimedWork`）：

- 每一件工作回答兩件事：自己下一次什麼時候到期（沒事可做就說沒有）、到期時做什麼。它不知道別的工作。
- 物件的 alarm 不晚於所有工作裡最早到期的那一個；都沒事可做就沒有 alarm。任何一件工作的到期時間可能變了（例如發了一個題目），就看一次要不要重設（`setAlarmForTimedWork`）。
- **已經有一個不晚於要設的時間的 alarm 時，不重設。** 每次設都至少設在 1 秒後（免得一件一直到期的工作讓 alarm 空轉），而每發一個題目就會看一次：如果每次都重設，題目發得比一秒一個密的時候，alarm 會一直被往後推、永遠不響，到期的工作（搬檔、之後的換日）就一直不做。留下來的 alarm 可能比需要的早（例如到期時間後來往後了），那一次響了沒有工作到期，再設成對的時間，只是多醒一次。響過的那個 alarm 在它的處理函式執行時已經不算設著（同一頁：「If `getAlarm` is called while an `alarm` is already running, it returns `null` unless `setAlarm` has also been called since the alarm handler started running」），而處理函式最後一定會看一次要不要設，所以處理函式結束時，一定留著一個不晚於需要的 alarm：最後那一次設的，或處理函式執行途中設的、更早的一個（例如等 R2 的時候有人來拿題目）。alarm 自己響、之後沒有任何請求時下一個 alarm 有設好，測試看過（`test/api.test.ts`）。
- alarm 響的時候，到期的工作各做一次，沒到期的不做，然後重設。

現在有八件，alarm 響的時候照這個順序一件做完再做下一件：

- 刪過期的題目，到期時間是最舊那個題目發出後 10 分鐘。所以題目表裡只有最近 10 分鐘左右發的題目。
- 刪過期的選卡面許可（[選卡面](face-list.md#選卡面)）：最早到期的那一張許可到期時到期；沒有許可就沒有這件事。只有沒簽章的許可有這件事：簽過的許可後端不保存，沒有東西要刪。
- 從證明紀錄重建（[從證明紀錄重建](rebuild.md#從證明紀錄重建)）：重建進行中，或重建完還沒寫好那一天的卡片狀態檔時到期；失敗時，等一段時間才到期。
- 衍生表重建失敗之後再試一次（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）：失敗後等一段時間到期（下面「失敗後多久再試」）；沒有失敗過就沒有這件事。
- 把寫滿的紀錄檔搬到 R2（[寫滿的紀錄檔搬到 R2](submit-record.md#寫滿的紀錄檔搬到-r2)）：物件裡有寫滿的檔就到期；搬不成時，等一段時間才到期。
- 每天公布證明紀錄（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）：上一次公布的日期的隔天，台灣時間零點到期；公布不成時，等一段時間才到期。`paused` 和重建進行中時沒有這件事。
- 寫宣告總覽（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）：指紋檔最新的一行已經在儲存桶裡、還沒寫它的宣告總覽時到期；寫不成時，等一段時間才到期。`paused` 和重建進行中時沒有這件事。

每天公布永遠有下一次，所以物件啟動過之後通常一直有 alarm，通常最晚是下一個台灣午夜（公布失敗之後等重試時，會晚於午夜，最多晚 1 小時）。三種時候沒有：`paused` 時沒有每天公布這件事，別的工作也都沒事時就沒有 alarm；表的版本和程式不同時物件什麼都不做，也不設 alarm；清空測試的證明紀錄之後被換掉的那個物件不做任何定時的工作，啟動時就把 alarm 刪掉（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)）。物件啟動時（建構子跑完之後）自己設一次 alarm，不等有人來拿題目；之後每一次 alarm 響完都會設下一個。物件平常不會整天沒人叫醒：清冊鏡像每小時把最新的清冊交給它一次（[排程做什麼](schedule.md#排程做什麼)）。

一件工作占著 alarm 不會讓別的晚做，一件工作失敗也不會讓排在它後面的不做，題目每 300 毫秒發一個時到期的工作照樣在幾秒內做：測試用測試專用的建置多塞一件假的工作來確認（`test/api.test.ts`），搬檔本身也測一次（`test/proof-log-files.test.ts`）。過期的題目有沒有被刪，從介面看不出來（過期的題目不管刪了沒有都是不認得），所以這一點是用那件假的工作確認的。

**失敗後多久再試**（`src/proof-log.ts` 的 `Retries`）。重建衍生表、搬檔、每天公布、宣告總覽、從證明紀錄重建這五件，失敗後等的時間照同一個規則，各算各的：第一次失敗等 1 分鐘，之後每連續再失敗一次，等的時間加倍，到那一件的上限為止，一直試下去，不停下來等人。成功一次，下一次失敗又從 1 分鐘算起。

| 工作 | 上限 | 連續失敗時等的時間 | 從第一次失敗算起，嘗試在第幾分鐘 | 要有人處理的失敗，一天最多試幾次 |
|---|---|---|---|---|
| 搬檔、每天公布、宣告總覽、從證明紀錄重建 | 1 小時 | 1、2、4、8、16、32 分鐘，然後每次 1 小時 | 1、3、7、15、31、63，之後每小時 | 約 24 次 |
| 重建衍生表 | 5 分鐘 | 1、2、4 分鐘，然後每次 5 分鐘 | 1、3、7、12，之後每 5 分鐘 | 約 288 次 |

- **衍生表的上限比較短**：衍生表沒跟上的時候，首頁、島民證明和送出都回 `500`（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)），而維護者排除原因之後，手上沒有辦法叫它馬上再試。上限就是排除原因之後最長還要等多久：衍生表 5 分鐘，搬檔和每天公布 1 小時（這兩件晚一點沒有人看得到）。代價是要有人處理的失敗一天約 288 次嘗試、288 行 `views_not_filled`，每一次都從 R2 重讀到失敗的那一檔為止。

- 第一次等 1 分鐘，是為了避開 R2 一秒只能寫同一個物件一次的限制（[寫滿的紀錄檔搬到 R2](submit-record.md#寫滿的紀錄檔搬到-r2)）。
- 會自己好的失敗（R2 逾時、暫時的錯誤）幾分鐘內就恢復，不必重啟物件：原因持續了 2 分鐘的，第 3 分鐘那一次就成功；持續了 10 分鐘的，第 15 分鐘那一次。在等的時間到上限之前，原因消失之後最晚再等大約它已經持續的那麼久。
- 要有人處理的失敗（R2 上的紀錄檔不見或被改過、這一版讀不懂的一筆、儲存桶的指紋檔不是物件的）不會每分鐘整個重做一次：搬檔、每天公布和宣告總覽約一小時之後變成每小時一次，衍生表約十分鐘之後變成每 5 分鐘一次，每次照樣寫一行即時輸出（`views_not_filled`、`full_file_not_moved`、`proof_log_not_published`、`fingerprint_file_differs`、`summary_not_written`）。這些失敗後端不另外往外送（[#413](https://github.com/iamreal-tw/iamreal/issues/413)「通知」）：公布不成的後果是資料網域上沒有今天的那一行和卡片狀態檔，[從外面定時檢查](../../.github/docs/outside-check.md#從外面定時檢查53)每小時看一次，沒有就失敗，維護者收到 GitHub 的通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。衍生表、搬檔、宣告總覽的失敗，這個檢查看不到，只有這一行即時輸出。
- **失敗的次數和下一次的時間存在物件的儲存裡**（`retries` 表），不是記憶體：Cloudflare 上的物件沒事做大約 10 秒就休眠，記憶體裡的東西丟掉，alarm 響時建構子重跑（[Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)：「After 10 seconds of no incoming request or event, and all the above conditions satisfied, the Durable Object will transition into the hibernated state」「When hibernated, the in-memory state is discarded, so ensure you persist all important information in the Durable Object's storage」，2026-11-21 讀的）。等的時間最短 1 分鐘，記在記憶體的話，沒人用的物件每一次失敗都會是第一次。所以物件重新啟動（休眠後被叫醒、部署、被換掉）之後，照存著的時間繼續等，不會馬上再試；衍生表的重建也一樣，啟動時還沒到時間就不在啟動當下做，等 alarm（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）。測試的 workerd 不會讓物件休眠，所以測試用「兩次嘗試之間讓物件重啟」代替（`test/publication.test.ts`、`test/proof-log-files.test.ts`）。
- 代價：原因排除後（例如把 R2 的檔放回去、部署了讀得懂那一筆的程式），重新部署也不會讓它馬上再試，最晚要等到下一次的時間：衍生表最長 5 分鐘，搬檔和每天公布最長 1 小時。
- **存著的時間不會比「現在加上限」更晚**：時鐘曾經跑快時存下的時間，讀的時候拉回到現在加上限，也照這樣存回去；不會卡到時鐘走到那個時間才再試。
- **`paused` 期間不累計**：`paused` 時不重建衍生表、不公布、不寫宣告總覽，物件以 `paused` 啟動時刪掉這三件的那一列；恢復之後的第一次失敗等 1 分鐘，不接著舊的次數算。搬檔 `paused` 時照搬，那一列照常。
- 1 小時對每天公布也夠短：一天裡還有二十幾次機會；錯過的日子本來就不補（[每天換日公布證明紀錄](submit-record.md#每天換日公布證明紀錄)）。

alarm 的處理函式丟例外時 Cloudflare 會重試，但最多 6 次（上面那一頁，2026-11-20 讀的：「Retries are performed using exponential backoff starting at a 2 second delay from the first failure with up to 6 retries allowed」，並建議「catch any exceptions inside your `alarm()` handler and schedule a new alarm before returning」）。所以會失敗的工作自己接住例外、自己定下一次的時間，不靠那 6 次。
