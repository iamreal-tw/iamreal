## 送出一筆

`POST /api/v1/records`：一次過卡，帶這張卡片的整份帳號清單。檢查的順序照 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)，第一個不過的就是回應的代碼。現在做的事在 [`src/submission.ts`](../src/submission.ts)、[`src/record-proof.ts`](../src/record-proof.ts)、[`src/proof-log.ts`](../src/proof-log.ts)，測試在 [`test/records.test.ts`](../test/records.test.ts)。

- **驗證證明在 Durable Object 外面做**（`src/record-proof.ts`），驗證的時候證明紀錄不被佔住。
- **後端自己不判斷一筆紀錄有效或無效。** 寫入前把存著的卡片狀態、證明紀錄裡最晚的有效日期、樹根對到的清冊日期交給 `protocol/` 的 `applyRecord`，照它的結果回。這個檔自己決定的只有後端自己的事：題目、今天收哪些樹根、一天的筆數上限。
- **不再收的電路**：後端的政策，不是紀錄規則，見[停收某一版電路](proof-verification.md#停收某一版電路)。
- **一天的筆數上限**（ADR-0018，[一天的上限](daily-limit.md#一天的上限)）：數的是 `cards` 那一列的 `proofs_on_last_date`：一張卡片的日期不往回（檢查 4），所以同一天的筆數只要記最後那一天的。這是後端的政策，不是紀錄規則：已經在證明紀錄裡的紀錄只照紀錄規則判斷，獨立驗證也不看這個數字。
- **寫入前為什麼再看一次題目**：驗證證明的那段時間，同一個題目可能已經被另一個請求寫入（回 `challenge_used`），也可能剛好過期（回 `challenge_unknown`）。同一個題目同時送兩次，只有一次寫入。過期是照寫入那一刻的時鐘看的：第一次看題目時還差 1 毫秒到 10 分鐘、驗證完已經滿 10 分鐘的那一次，回 `challenge_unknown`、不寫入、已經算一次。這一點比 Go 的舊後端嚴，是有意的：它只在第一次看題目時看過期，寫入時只看題目是不是已經用過。
- **清冊**：第二新那一份只收題目在最新那一份第一次交給 Durable Object 之前、或之後 2 分鐘內發出的（`CRL_SWITCH_GRACE_MS`）：題目在清冊換之前拿到的過卡照常通過，換了之後才拿題目的要用最新的。2 分鐘是資料網域上索引的快取（60 秒）加上鏡像寫索引到交給 Durable Object 的時間差。這是後端的政策，不是紀錄規則（`spec/revocation-tree.md`「Who checks what」），紀錄規則的版本號不動。樹根收下之後，紀錄規則的檢查 3 拿到的清冊日期，是這兩份裡樹根相同的那幾份的日期，第二新那一份過了時限也算：兩份樹根相同，列的卡片就相同。獨立驗證的人用的是整份清冊存檔，日期只會更多，所以後端收下的紀錄獨立驗證時這一項一定過。

### 寫入是一個交易

現在做的事在 [`src/proof-log.ts`](../src/proof-log.ts)，測試在 [`test/records-storage.test.ts`](../test/records-storage.test.ts) 和 [`test/views.test.ts`](../test/views.test.ts)。

**交易提交之後沒有會丟例外的程式。** `201` 的回答（這張卡片的順序號碼、每個平台是哪個帳號、有幾張卡片宣告它）在交易結束前就做好：帳號在交易之前取，讀號碼和數卡片在交易裡、寫完衍生表之後做。所以不會出現「紀錄寫進去了、題目標成用過了，裝置卻拿到 `500`」。

**數卡片查的是衍生表，不讀卡片狀態表。** `account_cards` 是 `view_slots` 裡同一個場合、同一個平台、現在的帳號相同的列數，走一個索引（`src/views.ts` 的 `accountCards`）。[#67](https://github.com/iamreal-tw/iamreal/issues/67) 的做法是每寫一筆掃同一個場合每張卡片存著的 `slots`，其中一列壞掉，那個場合的每一筆送出都回 `500`。

**序號**是寫入那一刻的筆數加一。紀錄雜湊要用到序號，而算雜湊（WebCrypto）是非同步的，所以做法是：先照現在的筆數算好雜湊和指紋，接著從檢查到寫入一口氣做完、中間不等任何東西，而且一開始先確認筆數沒有變；變了就重算。所以不會有兩筆拿到同一個序號，每一筆都是照前一筆留下的狀態檢查的。本機的 workerd 裡算雜湊不會讓別的請求插進來（20 個請求同時送，筆數也不會在這中間改變），所以測試專用的建置可以讓 Durable Object 在算雜湊之前先等幾毫秒（`PUT /__test/proof-log/hash-delay`；`src/proof-log.ts` 的 `hashOf` 就是為了這個拆出來的，只有測試專用的建置覆寫它）：等的時候別的請求會插進來，20 個同時送的請求就會拿著同一個筆數算雜湊。

### 寫滿的紀錄檔搬到 R2

證明紀錄每 100 筆切一檔（`spec/record.md`「The published proof log」）。一檔寫滿之後，證明紀錄的 Durable Object 把它和它的雜湊清單寫進資料儲存桶（ADR-0027），讀回來核對過，才刪掉自己存的那 100 筆。程式在 [`src/proof-log.ts`](../src/proof-log.ts) 的 `#moveFile` 和 [`src/proof-log-files.ts`](../src/proof-log-files.ts)；檔名和雜湊清單的寫法在 `protocol/`（`proofLogFileName`、`hashListName`、`hashList`），拿 `spec/vectors/record-circom.json` 的紀錄目錄核對。測試在 [`test/proof-log-files.test.ts`](../test/proof-log-files.test.ts)。

寫滿的紀錄檔送 `public, max-age=3600`。雜湊清單送 `public, max-age=31536000, immutable`。部署後，每小時的排程依檔案順序檢查最多八個寫滿的檔。舊檔的位元組和物件記下的 SHA-256 相符，才用一小時的標頭重寫並讀回核對。舊標頭已送出的回應仍可能被快取一年。維護者可依[清除資料網域快取的步驟](clear-test-proof-log.md#清空測試的證明紀錄)清除 CDN 快取。瀏覽器與第三方已存的副本仍在。

`Content-Type` 寫入時一起設（維護者 2026-11-20 決定，[#149](https://github.com/iamreal-tw/iamreal/issues/149)），兩個字串定義在 `src/proof-log-files.ts` 一處，之後紀錄目錄裡其他 `.jsonl` 的檔用同一個：

- 雜湊清單是給人拿來核對的文字，標 `text/plain; charset=utf-8`，瀏覽器點開就直接顯示。
- 紀錄檔標 `application/x-ndjson`。這不是 IANA 註冊的型別，只是這種一行一個 JSON 的檔常見的寫法；`iamreal-verify` 和照規格讀證明紀錄的人都不看它。
- 清冊存檔（`crl/` 底下）的物件寫入時沒有設 `Content-Type`，已經寫出去的不動，所以兩邊不同。

**寫入第 100 筆的回應不等 R2。** 寫 R2 是非同步的，放不進寫入一筆的那個 SQLite 交易；等 R2 的時候，物件照常收別的請求，新的紀錄屬於下一檔，搬檔不讀它們。

- **先寫紀錄檔，再寫清單。** 規格說沒有紀錄檔的雜湊清單是一個問題（「There is no list without a log file」），所以任何時刻儲存桶裡不會有清單而沒有它的紀錄檔。
- **失敗後重做，第一次只等一分鐘也不更短**，是為了避開 R2 的限制：同一個物件一秒最多寫一次，超過回 `429`（[R2 limits](https://developers.cloudflare.com/r2/platform/limits/)：「Maximum concurrent writes to the same object name (key)：1 per second」，2026-11-20 讀的）。
- **寫入時帶著 SHA-256**（`put` 的 `sha256` 選項）。只靠讀回來核對的話，錯的位元組要等寫進去之後才看得出來，那時它已經帶著可快取的標頭在公開的網址上，至少留到一分鐘後重寫。R2 的文件寫這個選項是「A SHA-256 hash to use to check the received object's integrity」（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)，2026-11-20 讀的），沒有寫不符時會怎樣。**不符時的行為是在本機的 workerd 上看到的，Cloudflare 上還沒確認**：`put` 丟例外（「The SHA-256 checksum you specified did not match what we received」），物件沒有被寫入。所以讀回來核對照樣留著：它不靠這個選項，也管得到「R2 存下來的和它收到的不同」和標頭。
- **讀回來核對靠得住的理由**：R2 的寫入是強一致的，寫入成功之後的讀取一定看得到新的物件（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)：「R2 writes are strongly consistent. Once the Promise resolves, all subsequent read operations will see this key value pair globally」，2026-11-20 讀的）。

**最後一檔和寫滿的檔同名，所以最後一檔只能從 alarm 的定時工作裡寫**：定時工作在一次 alarm 裡一件做完才做下一件，寫最後一檔就不會落在搬檔「讀回來核對過」和「刪掉紀錄」之間；從別的地方寫，可能把剛核對過的 100 行蓋成比較短的舊檔，而物件接著就刪了那 100 筆。

**記憶體**：一個寫滿 G3 紀錄的檔案約 15 MB（一筆約 151 KB，幾乎都是證明）。搬檔時各行直接寫進一塊緩衝區，寫入後讀回來是邊讀邊比，不另外存一份。重建衍生表的那條路不一樣：一次讀一檔，但那一檔同時有位元組、解出來的字串和切好的 100 行在記憶體裡，另外有一張每張卡片一項的表（規則的狀態），隨卡片數變大、沒有上限。都沒有量過。

**只在本機的 workerd 上跑過，Cloudflare 上還沒看過的**：一次寫一個約 15 MB 的物件、讀回來要多久；搬檔時物件的記憶體高點；R2 寫入失敗時實際丟的是什麼。切換後測試的證明紀錄第一次寫滿時要看 `wrangler tail` 有沒有 `full_file_not_moved`，和 `test-data.iamreal.tw/proof-log/0000000000000000.jsonl` 的回應標頭。

**Go 讀得懂**：`test/proof-log-files.test.ts` 寫入 201 筆，把 R2 的模擬裡的紀錄目錄抄到一個目錄，跑 `go test -run '^TestWorkerDirectory$' ./cmd/iamreal-verify`（環境變數 `IAMREAL_WORKER_DIRECTORY` 指到那個目錄；[`cmd/iamreal-verify/worker_directory_test.go`](../../cmd/iamreal-verify/worker_directory_test.go)）。要有 `go`；沒有時跳過，設了 `CI` 或 `IAMREAL_SPARTAN_VERIFY` 時沒有 `go` 是失敗。

### 每天換日公布證明紀錄

證明紀錄每天公布一次（[What is published when](../../spec/record.md#what-is-published-when)）：台灣的日期換了之後，物件的 alarm 第一次響的時候。現在做的事在 [`src/proof-log.ts`](../src/proof-log.ts)、[`src/card-table.ts`](../src/card-table.ts)、[`src/views.ts`](../src/views.ts)、[`src/proof-log-files.ts`](../src/proof-log-files.ts)，測試在 [`test/publication.test.ts`](../test/publication.test.ts)、[`test/publication-verify.test.ts`](../test/publication-verify.test.ts)、[`test/declaration-summary.test.ts`](../test/declaration-summary.test.ts)。

- **宣告總覽和公布分開，寫不成不擋那一行**（維護者在 [#665](https://github.com/iamreal-tw/iamreal/issues/665) 定的）：最後一檔、卡片狀態檔、指紋檔那一行照常公布，宣告總覽在那一行之後另外寫。後端用那一行的筆數算出總覽，先寫 `summary/<日期>.jsonl`，再從日期檔取同一份位元組寫成 `summary/latest.jsonl`。兩份檔的快取都和指紋檔一樣是 60 秒。日期檔寫不成時，不會更新 `latest.jsonl`；若日期檔已寫好而 `latest.jsonl` 沒寫成，日期檔留著，`latest.jsonl` 仍可能是上一份，或還沒有。後端會重試，下一行指紋公布後只再處理最新一行的總覽。獨立驗證如何比對見 [宣告總覽](../../cmd/iamreal-verify/README.md#宣告總覽)。

  寫入和重試的實作改在這一節記錄。只要公布順序、保留期限和其他界線仍成立，不用改 ADR-0027；要改界線時，先改 [ADR-0027](../../docs/adr/0027-public-files-on-data-subdomain.md#怎麼判斷一個修改有沒有越線)。
- **有日期的宣告總覽留 7 個日期**，是程式刪的，不是儲存桶的生命週期規則（卡片狀態檔用的那種）：生命週期規則照物件建立的時間刪，公布停了 7 天以上時會連 `latest.jsonl` 一起刪掉。
- **同一刻。** 日期、筆數、指紋和卡片狀態表的複本，是在同一段不等任何東西的程式裡取的（`#publicationMoment`，中間沒有 `await`）。複本是用 SQLite 把卡片狀態表整張複製成另一張表 `cards_copy`，資料不經過 JavaScript。之後的讀和寫都可以等：最後一檔用 `seq` 不超過那一刻筆數的紀錄組成（紀錄只往後加，那些不會變，所以不需要複本），卡片狀態檔只從複本讀。所以卡片狀態檔就是那一行 `count` 筆之後的狀態，這是它的格式要的。
- 在寫檔之前，物件保存這次公布的日期、筆數、指紋和卡片狀態複本。同日中斷就從同一筆數續作。跨日仍保留舊日期的意圖，讓遮蔽和恢復可以找到當時的日期檔。尚未定下的指紋行只在新的台灣日公布。
- **那一行最後寫，前面有一步沒成就不寫。** 指紋檔的一行涵蓋的每一筆紀錄，在那一行出現時都下載得到。
- **後端不刪、不改任何一行已經公開的指紋。** 指紋檔每次整個從 `published` 表寫出來，但寫之前先讀儲存桶裡現有的那一份：現有的內容必須是要寫的內容的開頭。
  - 是開頭的（檔不存在、是空的、少了後面幾行、斷在一行中間）：照表整個寫，少的行補回來。**補回來的時間是下一次公布**，通常是隔天的台灣午夜：物件只在有一行還沒寫進檔的時候才寫指紋檔，每一行都寫過之後，同一天的 alarm 和物件重啟都不會去看儲存桶。所以儲存桶裡的指紋檔被刪掉的話，最長約一天公開的指紋檔不在，那段時間 `iamreal-verify` 拿不到指紋檔；`GET /api/v1/fingerprint` 照常回答。
  - 不是的（有一行表裡沒有、或某一行和表裡的不同）：**這一次公布整個不做**，在寫任何東西之前就停：最後一檔、卡片狀態檔、那一列、指紋檔都不寫，所以也沒有新的宣告總覽。寫一行 `fingerprint_file_differs` 的事件，直到有人處理。
  - 為什麼整個不做、不是只跳過寫指紋檔那一步：儲存桶裡的指紋檔不是這個物件的，最可能的原因是整個紀錄目錄是另一個物件寫的；那時連最後一檔和卡片狀態檔也不該蓋。
  - **只蓋掉剛看過的那一份。** 看完到寫入之間儲存桶的檔如果又變了，寫入不會發生：寫入帶著條件，只有儲存桶裡還是剛才讀到的那一版（照 ETag），或讀的時候沒有、現在也還沒有，才寫得進去（[R2 的條件式操作](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations)，同一頁 `put` 的說明：「In the event that a precondition specified in `options` fails, `put()` returns `null`, and the object will not be stored.」，2026-11-20 讀的；清冊鏡像寫索引用的是同一個做法）。沒寫成算一般的失敗（`proof_log_not_published`），一分鐘後重新讀、重新比：是開頭就補，不是就 `fingerprint_file_differs`。本機 workerd 的 R2 模擬上，「有檔、ETag 不同了」「讀的時候有、現在沒有」「讀的時候沒有、現在有」三種都不會寫入（`test/publication.test.ts`）；Cloudflare 上沒有另外確認。
  - **會碰到的兩種情況，和維護者要做的**：(1) 清空測試的證明紀錄時換了 `PROOF_LOG_OBJECT_NAME`、沒有清空儲存桶：新的物件表是空的，儲存桶裡還有舊的證明紀錄的指紋檔。照清空的步驟把儲存桶的 `proof-log/` 清掉（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)第 3 步），下一次重試就會公布。(2) 之後從證明紀錄重建物件（ADR-0033）：重建出來的物件要先把 `published` 表從公開的指紋檔灌回來，不然它的表比公開的檔短，會停在這裡。正式的證明紀錄裡看到這一行事件，表示公開的指紋檔和物件記的不一樣，要先查出是哪一邊，不要為了讓它公布而刪掉儲存桶的檔。
  - 這個檢查擋的只有每天公布寫的這幾樣。寫滿的紀錄檔照搬：換了物件名稱沒清儲存桶時，新的證明紀錄寫滿的檔會蓋掉舊的證明紀錄同名的檔。
- **有一張卡片存著的狀態寫不成一列時，整個公布不成**（例如存著的名額不是 JSON、平台不在平台表裡）。狀態只是不合規則、但寫得成一列的，照寫出去：卡片狀態檔就是要讓獨立驗證的人看到錯的狀態。維護者知道「今天沒有公布」，是靠[從外面定時檢查](../../.github/docs/outside-check.md#從外面定時檢查53)：台灣時間 01:00 之後，資料網域的指紋檔沒有今天那一行、或沒有今天的卡片狀態檔，那一個整點後的檢查就失敗，GitHub 寄通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。

**什麼時候公布**

- **`paused`**（存著的規則版本和程式的不同）：不公布，寫滿的檔照搬。那時存著的卡片狀態是另一版規則算的，公布出去會被當成這一版的。恢復之後照常：下一次 alarm 就公布當天的。
- 最後一檔和寫滿之後的那一檔同名，所以最後一檔只在這件定時工作裡寫：一次 alarm 裡的工作一件做完才做下一件，不會落在搬檔「核對過」和「刪掉紀錄」之間（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）。搬檔、換日公布、重建、遮蔽和恢復共用物件內的寫檔佇列，上一件結束才執行下一件。公布寫了最後一檔之後不到一秒，那一檔剛好寫滿、搬檔寫同一個檔名的話，會碰到 R2 一秒一次的限制：搬檔那一次失敗，一分鐘後重做。

**大小的上限**（在本機的 workerd 上量過；Cloudflare 上還沒量，[#196](https://github.com/iamreal-tw/iamreal/issues/196)）

一次公布在記憶體裡握著的東西不隨卡片數長大：

- **卡片狀態檔**從複本一批 1,000 列讀、一批寫（`#cardStateChunks`），同時在記憶體裡的只有一批的列、文字和位元組，一批幾百 KB。每一批之間等一個 0 毫秒的計時器，讓物件收這段時間進來的請求：沒有它的話，第一遍只等每一批的雜湊，整遍讀完之前一個請求都進不來。
  - 複本讀兩遍：第一遍算長度和 SHA-256（`crypto.DigestStream`），第二遍當串流寫給 R2（`writeStreamAndReadBack`）。R2 只收知道長度的串流，所以串流接過一個給定長度的 `FixedLengthStream`。
  - 這幾件在本機的 workerd 上試過（2026-11-21）：給長度的串流 `put` 寫得進去，邊讀邊算的 SHA-256 和整塊算的相同；SHA-256 給錯、長度不符時 `put` 失敗，儲存桶裡沒有那個物件；沒給長度的串流 `put` 直接被拒。
- **宣告總覽**一列約 150 個位元組加每個帳號約 60 個位元組。卡片很多時要多久、物件要等多久，還沒量：`test/publication-size.ts` 只寫卡片狀態表、沒有紀錄，衍生表是空的（#196 一起量）。
- **最後一檔**最多 99 行，和搬檔一樣直接寫進一塊緩衝區（`#writeLastFile` 呼叫 `#writeProofLogFile`），只有一份位元組，快寫滿 G3 紀錄時約 15 MB；它和雜湊清單寫完、放掉之後才開始寫卡片狀態檔。
- 複本在 SQLite 裡複製，不經過 JavaScript。SQLite 複製時用的記憶體算不算在 isolate 的 128 MB 裡（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)：「Each isolate can consume up to 128 MB of memory, including the JavaScript heap and WebAssembly allocations」，2026-11-20 讀的），還沒量（#196）。

**遮蔽紀錄**（`proof-log/redactions.jsonl`）的上限是 16 MiB（`src/redaction-write.ts` 的 `HISTORY_BYTE_LIMIT`），比 Go 的驗證器讀的 64 MiB（`spec/record.md`）小。約 17 萬行、8.5 萬對遮蔽和恢復。待公布的行也算在內；到上限時，管理後台拒絕新的遮蔽和恢復，用到 75% 起，遮蔽頁（`/admin/redactions`）提醒維護者。

為了讓上限能比改之前的 4 MiB 大，物件不在記憶體裡留遮蔽紀錄的每一行（#1728，做法見 [`protocol/src/redactions.ts`](../../protocol/src/redactions.ts) 和 [`src/proof-log.ts`](../src/proof-log.ts) 的 `#writeHistory`）。換日時要固定幾行，讀完才知道，那幾行的雜湊要再讀一次 R2 來算。開始重建（`beginRebuild`）例外，把整份讀成一段文字，因為它要在同一個交易裡把每一行抄進暫存的表。

每條路徑單獨在 Node 22 跑，限制 heap 大小（`--max-old-space-size`，每次少 2 MiB），能跑完的最小值，單位 MiB，含 Node 自己的 8～10 MiB（2026-12-15，Apple Silicon 的 Mac；遮蔽和恢復成對、每行約 99 位元組）。開始重建另外在 heap 外握著 R2 給的位元組，大小和遮蔽紀錄相同，表上寫成「＋」。Node 的 V8 不壓縮指標，workerd 的會，Worker 上用得更少：

| 遮蔽紀錄 | 行數 | 遮蔽一筆 | 延後公布 | 換日 | 重建一步、填衍生表 | 開始重建 |
|---|---|---|---|---|---|---|
| 4 MiB | 42,366 | 10 | 10 | 10 | 10 | 14＋4 |
| 16 MiB | 169,467 | 22 | 12 | 14 | 12 | 28＋16 |
| 32 MiB | 338,934 | 38 | 16 | 24 | 16 | 48＋32 |

平常會走的路徑裡「遮蔽一筆」最多：恢復時同時握著從 R2 讀的紀錄、每個序號的行數、物件自己的紀錄加待公布的行（`localHistory`），確認後寫回時又從 R2 讀一次。改之前，4 MiB 時遮蔽一筆的峰值約 60 MiB，約為遮蔽紀錄大小的 15 倍。上限選 16 MiB，最多的開始重建約 44 MiB，在 Worker 的 128 MB 一半以內；32 MiB 時開始重建約 80 MiB，超過一半。

CPU：16 MiB 的遮蔽紀錄讀一次（解析每一行、算雜湊）約 0.33 秒，其中雜湊約 0.16 秒；改之前解析加 WebCrypto 的雜湊約 0.21 秒（同一台機器）。重建的每一步都讀一次物件自己的紀錄。

量法：[`test/redaction-memory.ts`](../test/redaction-memory.ts)，`node --experimental-strip-types test/redaction-memory.ts [行數…]`，它不是 `pnpm test` 的一部分。

**換日固定遮蔽前綴**（#1277）不再每次讀全部的紀錄檔（#1296，做法見 [`src/redaction-shards.ts`](../src/redaction-shards.ts)）。數字和理由：
- 讀一個紀錄檔（100 筆）約 62 毫秒 CPU，幾乎都花在逐行檢查紀錄。全部重讀時 1 萬筆 6.1 秒、5 萬筆 31 秒，約 48 萬筆就用完 `cpu_ms` 的 300 秒，比子請求的上限更早出問題。
- 記住各檔的帳號之後，一天裡一次遮蔽只改了一個檔時，1 萬、10 萬、100 萬筆都只讀那 1 個檔，CPU 約 60 到 90 毫秒；另外列目錄 1、1、10 次（R2 一次最多列 1,000 個，列目錄的次數仍隨筆數成長，每 10 萬筆一次）。實際的換日還要讀那天新增的檔和最後一檔。
- 一次換日最多讀 `SHARD_READS_PER_ROLLOVER`（1,000）個檔：約 62 秒 CPU，一天約 10 萬筆的新檔讀得完。部署後第一次換日、重建之後，每個檔都要讀一次；檔多於上限時分幾天讀完，那幾天遮蔽行數維持前一次的值。
- 量法：[`test/redaction-shards-size.ts`](../test/redaction-shards-size.ts)，`node --experimental-strip-types test/redaction-shards-size.ts [every|summaries]`（2026-12-15，Node 22，Apple Silicon 的 Mac）。它不是 `pnpm test` 的一部分：儲存桶在記憶體裡、紀錄是假資料，所以數字只有讀的次數和 CPU，不含 R2 的延遲；workerd 和真的 R2 上沒有量。

**本機 workerd 上量到的**（2026-11-21，Apple Silicon 的 Mac）：

- 量法：[`test/publication-size.ts`](../test/publication-size.ts)，`node --experimental-strip-types test/publication-size.ts [卡片數]`。它不是 `pnpm test` 的一部分。它透過測試建置的門把假卡片直接寫進測試的證明紀錄物件的卡片狀態表（證明紀錄沒有紀錄，所以公布不寫最後一檔），從 Node 這邊計時：單獨複製卡片狀態表、刪掉複本各三次，和台灣午夜的一次 alarm（整次公布）；公布期間每 10 ms 對物件送一個請求，記最久等了多久。最後比 R2 裡的卡片狀態檔和 `cardStateFile` 對同樣的卡片一次組出來的。
- 20 萬張卡片（每張一個 Threads 名額，三張有一張另有 test-example 名額；卡片狀態檔 68.7 MB），跑兩輪：
  - 複製卡片狀態表 371 到 1,100 ms（六次，每輪第一次最久），刪掉複本 17 到 32 ms
  - 整次公布 5.4 秒、7.5 秒
  - 公布期間一個請求最久等了 388 ms、547 ms，和複製那一段差不多：複製是在一段不等任何東西的程式裡做的（同一刻要的就是這個），這段時間過卡的請求在等。其他時候物件照常收請求。
  - R2 裡的卡片狀態檔逐位元組等於 `cardStateFile` 一次組出來的；公布完物件的資料庫裡沒有複本
- 本機的 workerd 上，物件在等 R2 寫入、讀回的時候不收請求（一次組出整個檔的舊做法在 2 萬張卡片時，一個請求等到寫完 R2：整次 363 ms 裡等了 347 ms）。現在每一批之間有計時器，所以不受這個影響。Cloudflare 上是不是這樣，和上面的數字一起要在 #196 量。

**撞到上限時會怎樣**（照程式和文件推的，沒有試過）：不會寫出截斷的檔。卡片狀態檔寫到一半斷掉時，R2 收到的位元組數或 SHA-256 不對，不存（測試讓寫入在串流中間斷掉，儲存桶裡沒有那個檔、指紋檔沒有那一行、物件保留複本，同日重試使用原本的筆數和卡片狀態）；其他物件先在記憶體裡組好、算好 SHA-256 才交給 R2。指紋檔的那一行排在最後。同一頁文件寫超過記憶體上限時「the Workers runtime lets in-flight requests complete and creates a new isolate for subsequent requests」：物件換了 isolate 的話，下一次再試的時間和失敗的次數存在物件的儲存裡，照樣在，等的時間照樣拉長（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。

- **指紋檔**一天多一行，一行 110 個位元組上下：一年約 40 KB，一次公布讀它三次（開始前看一次、寫之前再看一次、寫完讀回核對一次）、整個重寫一次。

**部署後要維護者做的**

- 儲存桶的生命週期規則：刪掉 `proof-log/card-state/` 底下超過 7 天的物件（[ADR-0027「界線」](../../docs/adr/0027-public-files-on-data-subdomain.md#界線)）。這是儲存桶的設定，程式不刪卡片狀態檔；沒設的話每天多一個檔，一直留著。測試的儲存桶 `iamreal-test-data` 已經有這條規則：名稱 `card-state-7-days`，物件建立 7 天後刪除（2026-11-20 在儀表板確認，[#185](https://github.com/iamreal-tw/iamreal/issues/185)）；它的前綴當時是改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 部署之後由維護者改成 `proof-log/card-state/`。正式的儲存桶建立時同樣要設（[#111](https://github.com/iamreal-tw/iamreal/issues/111)）。
- WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加資料網域的 `/summary/`（宣告總覽，[#665](https://github.com/iamreal-tw/iamreal/issues/665)），照[維護者的說明](rate-limits.md#維護者的說明)「一」的式子（那裡已經寫成加上之後的樣子）。宣告總覽不用設生命週期規則：舊的由程式刪（上面）。
- 部署後第一個台灣午夜過後，看 `https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 有沒有那一天的一行、`proof-log/card-state/<那一天>.jsonl`、`summary/<那一天>.jsonl`、`summary/latest.jsonl` 在不在、它們的 `Cache-Control` 是不是 `public, max-age=60`；`wrangler tail` 有沒有 `proof_log_not_published`、`summary_not_written`。然後用 `iamreal-verify -proof-log test -data https://test-data.iamreal.tw/` 獨立驗證一次。
- **第一次公布看過了**（2026-11-21 03:30 UTC 看的；這一版是 2026-11-20 13:40 UTC 前後部署的）：
  - 指紋檔在 2026-11-20 16:00:03 UTC 寫出（`Last-Modified`），一行：`{"date":"2026-11-21","count":0,"fingerprint":"000…0"}`（64 個 0）。`GET /api/v1/fingerprint` 回同一行。
  - 卡片狀態檔 `card-state/2026-11-21.jsonl` 在（當時證明紀錄的檔在改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 改成 `proof-log/`），0 位元組（`Last-Modified` 16:00:02 UTC）。兩個物件都是 `Cache-Control: public, max-age=60`、`Content-Type: application/x-ndjson`。
  - `main`（`ea18b94`）建出來的 `iamreal-verify` 讀測試的證明紀錄（`-data https://test-data.iamreal.tw/`，旗標和輸出的字是改名之前的，#277 之後旗標是 `-proof-log test`）：紀錄檔合格、`records: 0`、`fingerprints.jsonl` 1 行而且每一行的指紋都對、`card-state/2026-11-21.jsonl` 0 張相同、0 張跳過，結束碼 0。
  - **那時測試的證明紀錄是 0 筆，所以看到的只有空的證明紀錄的公布。** 還沒在 Cloudflare 上看過的：最後一檔和它的雜湊清單（0 筆時沒有這兩個物件，第一檔 `0000000000000000.jsonl` 是 `404`）、有內容的卡片狀態檔、指紋檔第二行之後的條件式寫入（第一次是「讀的時候沒有、現在也還沒有」那一種）。測試的證明紀錄有紀錄之後的下一個台灣午夜要再看一次。
  - 清空之後，2026-11-22 公布了維護者用真卡片過卡的那一筆，獨立驗證通過（[#71](https://github.com/iamreal-tw/iamreal/issues/71)）。

**整條路的比對**（[#70](https://github.com/iamreal-tw/iamreal/issues/70) 的驗收條件），兩個測試，都要有 `go`：

| | [`test/publication-verify.test.ts`](../test/publication-verify.test.ts) | [`test/records-real.test.ts`](../test/records-real.test.ts) 的第二項 |
|---|---|---|
| 證明 | 佔位的位元組；後端用替身驗證器，Go 用它測試的假驗證器 | 真的證明；後端用部署的驗證器，Go 用原生的 `spartan-verify`（需指定驗證器和金鑰目錄） |
| Go 怎麼跑 | `go test -run '^TestWorkerData$' ./cmd/iamreal-verify`：指令的 `run`，只給 `-proof-log test -data <R2 的模擬抄下來的目錄>` | `go build -tags iamrealtest` 建出來的執行檔，給 `-spartan-verify`、`-vk-dir`、`-data` 和測試建置的 `-test-issuers` |
| 結果 | 結束碼 0；2,003 筆每一筆有效、指紋相同；指紋檔三行、三份雜湊清單都對；卡片狀態檔 1,998 張都是相同、沒有跳過；清冊存檔的索引和重建的相同；三張改過清單的卡片的現況和 `card-state` 相同 | 結束碼 0；11 筆每一筆有效；指紋檔的每一行、一份雜湊清單都對；卡片狀態檔 2 張都是相同 |

假卡片的那一個比不到的只有證明；真的證明的那一個只有 11 筆，沒有跨過 100 筆。

### 紀錄規則和 Go 的 `prooflog/` 逐筆比對

刪掉舊的後端之前，要確定這裡的每一筆判斷都和 Go 的 `prooflog/` 相同（[#9](https://github.com/iamreal-tw/iamreal/issues/9) 結論第 8 項）。分三層，三層都過才算：

| | 比什麼 | 在哪裡 |
|---|---|---|
| 1 | `spec/vectors/record-rules.json` 的每一案，配 Durable Object 的儲存，每筆之間重啟 | `test/records-storage.test.ts` |
| 2 | 一串固定種子產生的長序列，`protocol/` 的規則配記憶體（`MemoryRules`），以 Go 的 `prooflog/` 當答案 | `test/sequence.test.ts` |
| 3 | 同一串，配 Durable Object 的儲存，每一筆之間重啟證明紀錄的 Durable Object | `test/sequence.test.ts` |

第 2、3 層（[#73](https://github.com/iamreal-tw/iamreal/issues/73)）在同一個檔。第 2 層在 `pnpm test` 裡，改到 `typescript` 清單的 PR 和合併佇列都跑（不到 1 秒；清單見 [必要檢查在 PR 階段照路徑跳過](../../.github/docs/README.md)，`worker/` 整個在裡面）。第 3 層約 107 秒，幾乎是這個檔全部的時間，只在設了 `IAMREAL_SEQUENCE_STORAGE=1` 時跑，沒設時測試的輸出列它為跳過並寫明原因。在這個目錄：

```sh
node --experimental-strip-types --test test/sequence.test.ts                             # 第 2 層
IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts  # 第 2、3 層
```

**什麼時候要跑第 3 層**：改到紀錄規則的狀態怎麼存、怎麼讀的時候，也就是 `src/proof-log.ts` 的 `ruleState`、`keepRuleState`、`accountCards`，`src/card-table.ts`，數卡片查的衍生表（`src/views.ts` 的 `viewOf`、`writeView`、`accountCards`），和這些表的結構；刪掉舊的後端之前也要跑一次。PR 的說明寫跑的結果。為什麼不是每個 PR 都跑：規則本身的不同由第 2 層擋著，存了再讀的不同由第 1 層擋著（標準答案的每一案，每筆之間重啟），兩層都在改到 `typescript` 清單的 PR 和合併佇列跑；第 3 層多守的是長序列累積出來的狀態存了再讀，只有上面那幾處會改變它，而每個 PR 多跑約 2 分鐘（維護者 2026-11-20 決定）。CI 上不在這些路徑有改時自動跑。這是 [#69](https://github.com/iamreal-tw/iamreal/issues/69) 施工時定的（那張票把這個問題留給施工的人），不是量過之後的結論，維護者可以改。理由：`checks.yml` 的工作固定是四個必要檢查，要照路徑多跑一項就得多一個工作流程檔和它在 `test/workflows.ts` 的一份白名單，換來的只是上面那幾處有改時少一個手動的步驟。所以改到上面那幾處、或要刪掉舊的後端時，在這個目錄手動跑 `IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts`，PR 的說明寫結果；沒改到的 PR 寫明沒改到。

要有 `go`：沒有時跳過，但設了 `CI` 或 `IAMREAL_SPARTAN_VERIFY` 時沒有 `go` 是失敗，和 `test/workflows.test.ts` 相同。

測試把序列寫進 `worker/test-output/sequence-…/events.json`，跑 `go test -count=1 -run '^TestSequenceAnswers$' ./prooflog`（環境變數 `IAMREAL_PROOF_LOG_SEQUENCE` 指到那個目錄），Go 把答案寫成同一個目錄的 `answers.json`。`test-output/` 不進版控（`worker/.gitignore`）：每一項都過時刪掉這個目錄；有任何一項失敗（包括 Go 那邊失敗、最後的現況不同）時留著，失敗的訊息寫著路徑。產生序列和比對的程式在 [`test/sequence.ts`](../test/sequence.ts) 和 [`prooflog/sequence_test.go`](../../prooflog/sequence_test.go)。

每個代碼、每個平台的每個種類都要至少 100 次。另外數下面結果裡的幾種情境，下限約是種子 1 實際次數的四分之三，換了種子或改了產生器時確認序列還涵蓋它們。

**交換的檔**是這兩個測試檔之間的約定（`prooflog/sequence_test.go`、`test/sequence.ts`），不在 `spec/` 裡。它們以 `spec/vectors/record-rules.json` 一個案例的樣子為底，因為 Go 和 TypeScript 互不引用、只共用 `spec/`，這是兩邊本來都讀的格式；找到不一致時，最小的重現案例可以直接寫成標準答案的一案。

**這一層測不到搬檔。** 長序列走 `rule-event`，不寫 `records`，所以 10,000 筆裡沒有一檔會寫滿。它確認的是卡片狀態存了再讀沒有被改壞。

**這一層沒比到的。** `rule-event` 和真的送出一筆共用的只有讀狀態、寫狀態那兩段（`src/proof-log.ts` 的 `ruleState`、`keepRuleState`）、寫衍生表的那兩段（`src/views.ts` 的 `viewOf`、`writeView`）和 `protocol/` 的 `applyRecord`。送出一筆寫入的那一段（`#acceptAt`）其餘的部分這裡都沒走到：

- 題目表：`challenge_unknown`、`challenge_used`、計次。用過的題目記在測試專用建置自己的表（`test_used_challenges`），`challenge_reused` 比的是那張表配規則的檢查 2
- 清冊的政策：`crl_stale`、只認最新那一份清冊的樹根，第二新那一份只在清冊剛換時認
- 寫 `records`、證明紀錄那一列的 `count`、`fingerprint` 的交易
- 數 `account_cards` 的查詢在寫入的交易裡跑的那一次（這裡比的是同一句查詢，在交易外面另外叫）

`proof` 和 `root` 兩邊都照事件的旗標回答（`verifies`、`crl_dates`），不驗證證明，也不讀清冊，所以比到的是檢查的先後和檢查 3 的日期範圍（清冊日期的前 1 天到後 3 天），不是驗證器和清冊存檔。

2026-11-27 跑的結果（種子 1，10,000 筆，紀錄規則第 3 版）：Go、記憶體、Durable Object 三邊**沒有一筆不同**，100 次的證明紀錄最晚有效日期和帳號的卡片數也相同，最後的現況也相同，Durable Object 每一筆之後 `card-state` 回的 `proofs_on_last_date` 也和照 Go 的結果數的相同。有效 5,021 筆、無效 4,979 筆（第 2 版時是 4,766 和 5,234：拿掉每天 3 筆和更正之後，原本的 `daily_limit` 多半變成有效，用掉的更換變多，`switch_limit` 也跟著變多）：

| 代碼 | 筆數 | | 種類 | 次數（`test-example`／`threads`） |
|---|---|---|---|---|
| `proof` | 313 | | `first` | 320（160／160） |
| `challenge_reused` | 279 | | `refresh` | 5,412（2,754／2,658） |
| `root` | 292 | | `switch` | 1,483（735／748） |
| `date_order` | 1,413 | | `withdraw` | 984（486／498） |
| `empty` | 281 | | | |
| `switch_limit` | 2,401 | | | |

| 情境 | 怎麼數 | 次數 | 下限 |
|---|---|---|---|
| 跨午夜 | 有效，日期是證明紀錄裡最晚有效日期的前一天 | 843 | 630 |
| 日期往回超過 4 天 | `date_order`，日期早於證明紀錄裡最晚有效日期超過 4 天 | 371 | 300 |
| 剛好往回 4 天而有效 | 有效，日期剛好是證明紀錄裡最晚有效日期的 4 天前 | 62 | 60 |
| 第 5 次更換 | 一個 `switch` 讓那個名額的 `switch_count` 變成 5 | 251 | 165 |
| 第 6 次被擋 | `switch_limit` | 2,401 | 980 |
| 同一天換帳號 | `switch`，任何平台，日期就是那張卡片在這一筆之前的上次過卡日 | 794 | 595 |
| 停用島民證明後重填帳號 | 有效、清單不是空的，那張卡片之前有有效紀錄、一個帳號都沒宣告 | 347 | 230 |
| 帳號被兩張以上的卡宣告 | 有效，之後清單裡有一個帳號被兩張以上的卡宣告 | 4,609 | 3,300 |

下限是 2026-11-20 第 2 版時定的（約是當時次數的四分之三），只有「同一天換帳號」是第 3 版新加的。

量到的時間（Apple Silicon，本機的 workerd 1.20261110.1）：2026-11-20 單獨跑這個檔約 107 秒（2026-11-27 約 126 秒）。Go 算答案（含編譯測試）約 0.7 秒，記憶體 0.07 秒，Durable Object 約 106 秒（含啟動 Worker）：每一筆約 10 ms，是套用、重啟、讀 `card-state` 三次往返，加上 100 次讀 `rule-state`。

### 公開的證明資料

對照 [紀錄格式](../../spec/record.md)，一筆過卡的公開資料包括帳號清單、島民編號、一次性題目（含日期）、內政部發證金鑰的世代、廢止清冊樹根和證明。證明綁定該題目，不能改用另一個題目送出。核對一筆舊紀錄時，用樹根找到當時所用的清冊，從發證金鑰看出是第二代或第三代。這兩項公開輸入讓外人能檢查當時的憑證有效性，代價是看得出第二代換成第三代的卡片曾經展期。見 [ADR-0004](../../docs/adr/0004-scoped-ids-and-proofs-are-public.md)。
