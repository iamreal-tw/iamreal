## 送出一筆

`POST /api/v1/records`：一次過卡，帶這張卡片的整份帳號清單。檢查的順序照 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)，第一個不過的就是回應的代碼。Worker 和證明紀錄的 Durable Object 之間分四段：

| | 誰 | 做什麼 | 停在這裡的代碼 |
|---|---|---|---|
| 1 | Worker（`src/submission.ts`） | 讀請求、檢查每個欄位的格式。不問 Durable Object，不算一次送出 | `malformed`、`scope`、`platform` |
| 2 | Durable Object（`beginSubmission`） | 檢查題目，算一次送出 | `paused`、`challenge_unknown`、`challenge_used`、`challenge_attempts` |
| 3 | Worker（`src/record-proof.ts`） | 從紀錄的欄位重建公開輸入，驗證證明。在 Durable Object 外面做，驗證的時候證明紀錄不被佔住 | `proof` |
| 4 | Durable Object（`accept`） | 再看一次題目；檢查清冊；套紀錄規則；套後端自己一天的筆數上限；寫入 | `challenge_unknown`、`challenge_used`、`crl_stale`、`root`、`date_order`、`empty`、`switch_limit`、`daily_limit` |

- **後端自己不判斷一筆紀錄有效或無效。** 第 4 段把存著的卡片狀態、證明紀錄裡最晚的有效日期、樹根對到的清冊日期交給 `protocol/` 的 `applyRecord`，照它的結果回。這個檔自己決定的只有後端自己的事：題目、今天收哪些樹根、一天的筆數上限。
- **一天的筆數上限**（ADR-0018）：紀錄規則接受的一筆，如果這張卡片日期是同一天的有效紀錄已經寫入 `dailyLimit` 筆（正式的證明紀錄是 3，`src/settings.ts` 的 `PRODUCTION_DAILY_LIMIT`；測試的證明紀錄是設定值 `TEST_DAILY_LIMIT`，平常是 20，[一天的上限](daily-limit.md#一天的上限)），就不寫入，回 `400` `daily_limit`。數的是 `cards` 那一列的 `proofs_on_last_date`：一張卡片的日期不往回（檢查 4），所以同一天的筆數只要記最後那一天的。規則先套：會被規則擋下的一筆回規則的代碼，不是 `daily_limit`。這是後端的政策，不是紀錄規則：已經在證明紀錄裡的紀錄只照紀錄規則判斷，獨立驗證也不看這個數字。`card-state` 把這張卡片的筆數和上限一起回，裝置在要 PIN 之前就知道今天滿了沒有。
- **題目**：發出滿 10 分鐘就是不認得（剛好 10 分鐘也是）。已經寫入過一筆的題目是 `challenge_used`，不計次。第 6 次送出起是 `challenge_attempts`：第 2 段每通過一次就加一，不管後來停在哪一段，第 4 段再看題目時擋下的（`challenge_used`、`challenge_unknown`）和回 `500` 的（驗證器跑不起來、第 4 段出錯）也算。第 1 段擋下的、`paused` 的、第 2 段就是 `challenge_unknown` 或 `challenge_used` 的不計次；計次的那一次寫入自己失敗（`500`）也沒有計到。
- **第 4 段為什麼再看一次題目**：驗證證明的那段時間，同一個題目可能已經被另一個請求寫入（回 `challenge_used`），也可能剛好過期（回 `challenge_unknown`）。同一個題目同時送兩次，只有一次寫入。過期是照寫入那一刻的時鐘看的：第 2 段時還差 1 毫秒到 10 分鐘、驗證完已經滿 10 分鐘的那一次，回 `challenge_unknown`、不寫入、已經算一次。這一點比 Go 的舊後端嚴，是有意的：它只在第一次看題目時看過期，寫入時只看題目是不是已經用過。
- **清冊**：`issuer` 那把發證金鑰在鏡像裡沒有可用的清冊，或最新一份的清冊日期加 3 天早於今天（台灣日期），是 `crl_stale`；`smt_root` 不是最新那一份的樹根，也不是後端還收的第二新那一份的樹根，是 `root`。第二新那一份只收題目在最新那一份第一次交給 Durable Object 之前、或之後 2 分鐘內發出的（`CRL_SWITCH_GRACE_MS`）：題目在清冊換之前拿到的過卡照常通過，換了之後才拿題目的要用最新的。裝置在下載清冊索引之前就拿題目，第一次簽章在拿題目後 3 分鐘內的就簽這個題目（#553），所以清冊在過卡途中換了照樣通過；超過 3 分鐘才第一次簽章的，裝置在按下確認時再拿一個題目，這時清冊已經換了超過 2 分鐘，送出會是 `root`（`docs/api/card-proof.md`「`POST /api/v1/challenges`」）。2 分鐘是資料網域上索引的快取（60 秒）加上鏡像寫索引到交給 Durable Object 的時間差。這是後端的政策，不是紀錄規則（`spec/revocation-tree.md`「Who checks what」），紀錄規則的版本號不動。樹根收下之後，紀錄規則的檢查 3 拿到的清冊日期，是這兩份裡樹根相同的那幾份的日期，第二新那一份過了時限也算：兩份樹根相同，列的卡片就相同。獨立驗證的人用的是整份清冊存檔，日期只會更多，所以後端收下的紀錄獨立驗證時這一項一定過。
- **驗證器跑不起來**（`EngineError`，見[驗證證明](proof-verification.md#驗證證明)）不是拒絕也不是通過：回 `500`，那一行紀錄的 `where` 是 `verifier`，不問 Durable Object 寫任何東西。這一次送出已經在第 2 段算了一次。

### 寫入是一個交易

第 4 段每一項都過了之後，在一個交易裡（`transactionSync`）寫五樣，寫完才回應：

1. 紀錄：序號、它在紀錄檔裡的那一行（`protocol/` 的 `recordLine`）、紀錄雜湊、加上它之後的指紋
2. 這張卡片的狀態，和它最後一筆有效紀錄的序號
3. 證明紀錄的那一列：筆數、指紋、證明紀錄裡最晚的有效日期
4. 頁面用的衍生表（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）
5. 題目標成已接受

任何一步丟例外，五樣都不留下，回 `500`；[`test/records-storage.test.ts`](../test/records-storage.test.ts) 和 [`test/views.test.ts`](../test/views.test.ts) 讓每一步各失敗一次來確認（衍生表的五張各一次），後者另外確認衍生表的每一列和頁面都沒變。寫入之前，那一行先照 `spec/record.md`「Check a line」讀一次（`readRecordLine`），讀不過就不寫。

**交易提交之後沒有會丟例外的程式。** `201` 的回答（這張卡片的順序號碼、每個平台是哪個帳號、有幾張卡片宣告它）在交易結束前就做好：帳號在交易之前取，讀號碼和數卡片在交易裡、寫完衍生表之後做。所以不會出現「紀錄寫進去了、題目標成用過了，裝置卻拿到 `500`」。

**數卡片查的是衍生表，不讀卡片狀態表。** `account_cards` 是 `view_slots` 裡同一個場合、同一個平台、現在的帳號相同的列數，走一個索引（`src/views.ts` 的 `accountCards`）。[#67](https://github.com/iamreal-tw/iamreal/issues/67) 的做法是每寫一筆掃同一個場合每張卡片存著的 `slots`，其中一列壞掉，那個場合的每一筆送出都回 `500`。現在：

- 一張卡片存著的狀態壞掉，別的卡片照常送出、照常寫入
- 數出來的數字照樣算到那張卡片：衍生表是每一筆紀錄寫進去的，不是從卡片狀態表讀來的，所以不會因為有一列讀不出來就少數
- 那張卡片自己的送出回 `500`、什麼都不寫：紀錄規則要讀它的狀態，讀不出來就不套規則（`src/card-table.ts` 的 `readCard`）。它的島民證明照常打得開，頁面不讀卡片狀態表

[`test/views.test.ts`](../test/views.test.ts) 把一張卡片存著的名額改成不是 JSON 的字來確認這三件事。

**序號**是寫入那一刻的筆數加一。紀錄雜湊要用到序號，而算雜湊（WebCrypto）是非同步的，所以做法是：先照現在的筆數算好雜湊和指紋，接著從檢查到寫入一口氣做完、中間不等任何東西，而且一開始先確認筆數沒有變；變了就重算。所以不會有兩筆拿到同一個序號，每一筆都是照前一筆留下的狀態檢查的。本機的 workerd 裡算雜湊不會讓別的請求插進來（20 個請求同時送，筆數也不會在這中間改變），所以測試專用的建置可以讓 Durable Object 在算雜湊之前先等幾毫秒（`PUT /__test/proof-log/hash-delay`；`src/proof-log.ts` 的 `hashOf` 就是為了這個拆出來的，只有測試專用的建置覆寫它）：等的時候別的請求會插進來，20 個同時送的請求就會拿著同一個筆數算雜湊。測試確認這時 20 筆仍然各拿到一個序號、存下來的紀錄檔驗得過，而且有紀錄重算過。拿掉確認筆數的那一行，這個測試會看到 `500`（序號重複的那一筆因為主鍵寫不進去）。

紀錄寫進 Durable Object 的 `records` 表；一檔寫滿 1,000 筆之後搬到 R2（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)），還沒寫滿的最後一檔留在表裡，每天換日時照那一刻的內容公布一次（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。存著的那一行、每一筆的紀錄雜湊和指紋、證明紀錄那一列的筆數和指紋，部署的後端沒有任何介面讀得到。測試從兩個地方拿整份證明紀錄：搬走的檔從 R2 的模擬讀，還留著的從測試專用建置的 `GET /__test/proof-log/stored` 讀。[`test/records.ts`](../test/records.ts) 的 `checkProofLog` 只拿每一行，用 `protocol/` 照 `spec/record.md` 重算：留著的紀錄緊接在搬走的檔之後、搬走的每一檔在 R2 裡剛好 1,000 行；每一行讀得過（「Check a line」）、序號從 1 連續；R2 裡每一份雜湊清單的每一行、存著的紀錄雜湊和每一筆之後的指紋都對；證明紀錄那一列的筆數和指紋是最後一筆的。它對應 Go 舊後端測試裡檢查證明紀錄的那一段（它的 `harness_test.go`），用在同時送出、`empty` 和 `switch_limit`、`daily_limit` 的案例。

### 寫滿的紀錄檔搬到 R2

證明紀錄每 1,000 筆切一檔（`spec/record.md`「The published proof log」）。一檔寫滿之後，證明紀錄的 Durable Object 把它和它的雜湊清單寫進資料儲存桶（ADR-0027），讀回來核對過，才刪掉自己存的那 1,000 筆。程式在 [`src/proof-log.ts`](../src/proof-log.ts) 的 `#moveFile` 和 [`src/proof-log-files.ts`](../src/proof-log-files.ts)；檔名和雜湊清單的寫法在 `protocol/`（`proofLogFileName`、`hashListName`、`hashList`），拿 `spec/vectors/record.json` 的紀錄目錄核對。測試在 [`test/proof-log-files.test.ts`](../test/proof-log-files.test.ts)。

| R2 的物件 | 內容 | `Cache-Control` | `Content-Type` |
|---|---|---|---|
| `proof-log/0000000000000000.jsonl`、`proof-log/0000000000001000.jsonl`…… | 寫滿的紀錄檔：1,000 筆紀錄的那一行，照序號接起來 | `public, max-age=31536000, immutable` | `application/x-ndjson` |
| `proof-log/hashes/0000000000000000.txt`…… | 那一檔的雜湊清單：第一行是前一檔結尾的指紋（第一檔是 64 個 0），之後每筆紀錄的雜湊一行 | `public, max-age=31536000, immutable` | `text/plain; charset=utf-8` |

寫滿的檔和它的清單之後不會再變，所以標一年；資料網域的快取只照物件上的標頭，沒標的不快取。唯一會讓同一個網址換內容的是清空測試的證明紀錄，那時要另外清快取（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)第 4 步、「清不到的快取」）。

`Content-Type` 寫入時一起設（維護者 2026-11-20 決定，[#149](https://github.com/iamreal-tw/iamreal/issues/149)），兩個字串定義在 `src/proof-log-files.ts` 一處，之後紀錄目錄裡其他 `.jsonl` 的檔用同一個：

- 雜湊清單是給人拿來核對的文字，標 `text/plain; charset=utf-8`，瀏覽器點開就直接顯示。
- 紀錄檔標 `application/x-ndjson`。這不是 IANA 註冊的型別，只是這種一行一個 JSON 的檔常見的寫法；`iamreal-verify` 和照規格讀證明紀錄的人都不看它。
- 清冊存檔（`crl/` 底下）的物件寫入時沒有設 `Content-Type`，已經寫出去的不動，所以兩邊不同。

還沒寫滿的最後一檔、指紋檔、卡片狀態檔是每天換日時寫的，標 60 秒（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。

**寫入第 1,000 筆的回應不等 R2。** 紀錄在寫入的交易提交時就算寫入了（[寫入是一個交易](#寫入是一個交易)），搬檔是之後的事：寫滿一檔的那一筆只多做一件事，把物件的 alarm 設好（約 1 秒後響），alarm 設不成也不影響那一筆的 `201`：那時寫一行 `{"event":"alarm_not_set","error":"Error"}`，下一次發題目時會再設。搬檔是 `timedWork()` 的一件（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)），alarm 響的時候做。寫 R2 是非同步的，放不進寫入一筆的那個 SQLite 交易；等 R2 的時候，物件照常收別的請求，新的紀錄屬於下一檔，搬檔不讀它們。

搬一檔的步驟，照順序：

1. 從存著的 1,000 筆組出紀錄檔和雜湊清單的位元組。只用存著的東西，所以重做一次組出來的位元組相同
2. 寫紀錄檔，連同它的 SHA-256 一起交給 R2；讀回來，逐位元組比對，`Cache-Control` 和 `Content-Type` 也比對
3. 寫雜湊清單，讀回來，同樣比對
4. 一個交易裡：`full_files` 記下這一檔（它之前的筆數、結尾的指紋、檔案的 SHA-256），刪掉 `records` 裡的那 1,000 筆

- **先寫紀錄檔，再寫清單。** 規格說沒有紀錄檔的雜湊清單是一個問題（「There is no list without a log file」），所以任何時刻儲存桶裡不會有清單而沒有它的紀錄檔。兩步之間有紀錄檔而沒有清單的那一段，那一檔還沒被任何一行指紋檔涵蓋：指紋檔的那一行要等兩個物件都寫好才會有（每天公布的那一步，還沒做）。
- **任何一步失敗，紀錄不刪。** 寫不進去、R2 收到的位元組和 SHA-256 不符、讀不回來、讀回來的位元組或標頭不同，都停在那一步，寫一行 `{"event":"full_file_not_moved","error":"Error"}`（`error` 是例外的類別名稱），一分鐘後重做，連續失敗時等得更久（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。重做是整個再來一次：兩個物件都重寫，位元組和沒失敗時相同。第一次只等一分鐘也不更短，是為了避開 R2 的限制：同一個物件一秒最多寫一次，超過回 `429`（[R2 limits](https://developers.cloudflare.com/r2/platform/limits/)：「Maximum concurrent writes to the same object name (key)：1 per second」，2026-11-20 讀的）。
- **寫完 R2、還沒刪就重啟**：物件重新啟動後紀錄還在，照上面重做一次，兩個物件被同樣的位元組重寫，然後才刪。重啟之後照存著的下一次的時間做（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。
- **寫入時帶著 SHA-256**（`put` 的 `sha256` 選項）。只靠讀回來核對的話，錯的位元組要等寫進去之後才看得出來，那時它已經帶著一年的快取標頭在公開的網址上，至少留到一分鐘後重寫。R2 的文件寫這個選項是「A SHA-256 hash to use to check the received object's integrity」（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)，2026-11-20 讀的），沒有寫不符時會怎樣。**不符時的行為是在本機的 workerd 上看到的，Cloudflare 上還沒確認**：`put` 丟例外（「The SHA-256 checksum you specified did not match what we received」），物件沒有被寫入。所以讀回來核對照樣留著：它不靠這個選項，也管得到「R2 存下來的和它收到的不同」和標頭。
- **讀回來核對靠得住的理由**：R2 的寫入是強一致的，寫入成功之後的讀取一定看得到新的物件（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)：「R2 writes are strongly consistent. Once the Promise resolves, all subsequent read operations will see this key value pair globally」，2026-11-20 讀的）。
- **同時只有一次搬檔。** 物件在記憶體裡記著正在進行的那一次；搬檔還沒結束時再被觸發（測試直接跑 alarm 時會發生），等的是同一次。一次搬檔把物件裡寫滿的檔由前往後都搬完。
- **失敗不影響別的。** 搬不成時紀錄照常寫入、題目照常過期、頁面照常：頁面只讀衍生表。物件裡會多留紀錄，直到搬成。
- **`paused` 時照樣搬**：搬檔不套紀錄規則，只搬已經寫入的那幾行。

**和每天公布的關係**：指紋檔的一行要涵蓋的紀錄，在寫那一行之前都要下載得到，所以每天公布先確定寫滿的檔都搬完了（`#moveFullFiles`），再寫最後一檔。最後一檔的雜湊清單第一行，是 `full_files` 最後一列的 `fingerprint_after`。最後一檔寫滿之後，同一個檔名會被搬檔蓋成 1,000 行、標一年的那一份。**最後一檔和寫滿的檔同名，所以最後一檔只能從 alarm 的定時工作裡寫**：定時工作在一次 alarm 裡一件做完才做下一件，寫最後一檔就不會落在搬檔「讀回來核對過」和「刪掉紀錄」之間；從別的地方寫，可能把剛核對過的 1,000 行蓋成比較短的舊檔，而物件接著就刪了那 1,000 筆。

**記憶體**：一檔約 20 MB（一筆約 20 KB，幾乎都是證明）。搬檔時各行直接寫進一塊緩衝區，寫入後讀回來是邊讀邊比，不另外存一份。重建衍生表的那條路不一樣：一次讀一檔，但那一檔同時有位元組、解出來的字串和切好的 1,000 行在記憶體裡，另外有一張每張卡片一項的表（規則的狀態），隨卡片數變大、沒有上限。都沒有量過。

**只在本機的 workerd 上跑過，Cloudflare 上還沒看過的**：一次寫一個 20 MB 的物件、讀回來要多久；搬檔時物件的記憶體高點；R2 寫入失敗時實際丟的是什麼。測試的證明紀錄現在不到 1,000 筆，第一次寫滿時要看 `wrangler tail` 有沒有 `full_file_not_moved`，和 `test-data.iamreal.tw/proof-log/0000000000000000.jsonl` 的回應標頭。

**Go 讀得懂**：`test/proof-log-files.test.ts` 寫入 2,001 筆，把 R2 的模擬裡的紀錄目錄抄到一個目錄，跑 `go test -run '^TestWorkerDirectory$' ./cmd/iamreal-verify`（環境變數 `IAMREAL_WORKER_DIRECTORY` 指到那個目錄；[`cmd/iamreal-verify/worker_directory_test.go`](../../cmd/iamreal-verify/worker_directory_test.go)）。那個測試用 `iamreal-verify` 讀紀錄目錄的同一段程式，配它自己測試用的假驗證器和假清冊存檔（證明是佔位的位元組）：兩檔 2,000 筆讀得過、每一筆有效、指紋和這裡算的相同、兩份雜湊清單和它從紀錄重寫的逐位元組相同、一張有四筆紀錄的卡片算出來的現況和 `card-state` 相同。它唯一報的問題是少了 `fingerprints.jsonl`。要有 `go`；沒有時跳過，設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗。用真的 `bb`、真的清冊存檔、指紋檔、卡片狀態檔走完整條路的比對，等每天公布做好。

### 每天換日公布證明紀錄

證明紀錄每天公布一次（ADR-0027「每天換日時」；`spec/record.md`「What is published when」）：台灣的日期換了之後，物件的 alarm 第一次響的時候。程式在 [`src/proof-log.ts`](../src/proof-log.ts) 的 `#dailyPublication`、`#publish`、`#publicationMoment`、`#writeLastFile`、`#writeCardStateFile`、`#fingerprintFileToWrite`、`#writeFingerprintFile`，宣告總覽在 `#dailySummary`、`#writeSummary`，卡片狀態表的複本在 [`src/card-table.ts`](../src/card-table.ts)，宣告總覽從衍生表讀的那一段在 [`src/views.ts`](../src/views.ts) 的 `summaryRecords`，刪舊的宣告總覽在 [`src/proof-log-files.ts`](../src/proof-log-files.ts) 的 `deleteOldSummaries`；指紋檔那一行的寫法在 `protocol/`（`fingerprintLine`），卡片狀態檔的寫法也是（一次寫一列的 `cardStateFileWriter`，`spec/record-rules.md`「The card state file」），宣告總覽的寫法也是（`summaryCards`、一次寫一列的 `declarationSummaryWriter`，`spec/declaration-summary.md`）。測試在 [`test/publication.test.ts`](../test/publication.test.ts)、[`test/publication-verify.test.ts`](../test/publication-verify.test.ts)、[`test/declaration-summary.test.ts`](../test/declaration-summary.test.ts)。

一次公布照順序做：

0. 把寫滿的紀錄檔都搬完（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）
1. 還沒寫滿的最後一檔和它的雜湊清單，蓋掉前一天的
2. 當天的卡片狀態檔 `proof-log/card-state/<日期>.jsonl`
3. 指紋檔 `proof-log/fingerprints.jsonl` 多一行

那一行寫進儲存桶的指紋檔之後，同一次 alarm 接著寫那一行的宣告總覽（`#dailySummary`，另一件定時工作）：`summary/<日期>.jsonl`，同樣的位元組寫成 `summary/latest.jsonl`，再刪掉最近 7 個日期以前的宣告總覽。

| R2 的物件 | 內容 | `Cache-Control` | `Content-Type` |
|---|---|---|---|
| `proof-log/<筆數>.jsonl`（最後一檔） | 最後一檔在那一刻的每一行，1 到 999 行 | `public, max-age=60` | `application/x-ndjson` |
| `proof-log/hashes/<筆數>.txt` | 它的雜湊清單 | `public, max-age=60` | `text/plain; charset=utf-8` |
| `proof-log/card-state/<日期>.jsonl` | 那一刻每張有過有效紀錄的卡片一列 | `public, max-age=60` | `application/x-ndjson` |
| `proof-log/fingerprints.jsonl` | 每個公布過的日期一行：日期、筆數、指紋 | `public, max-age=60` | `application/x-ndjson` |
| `summary/<日期>.jsonl` | 宣告總覽：那一刻每張有過有效紀錄的卡片一列，照第一筆有效紀錄的順序（`spec/declaration-summary.md`） | `public, max-age=60` | `application/x-ndjson` |
| `summary/latest.jsonl` | 最新公布的那一天的宣告總覽，位元組和 `summary/<那一天>.jsonl` 相同 | `public, max-age=60` | `application/x-ndjson` |

最後一檔、雜湊清單、指紋檔都和搬檔一樣寫：帶 SHA-256、讀回來逐位元組和標頭都核對。卡片狀態檔和宣告總覽用串流寫（[大小的上限](#每天換日公布證明紀錄)那一段）：一樣帶 SHA-256，讀回來比長度、SHA-256 和標頭。`summary/latest.jsonl` 是從剛寫好、讀回核對過的 `summary/<日期>.jsonl` 讀出來再寫一次，不從衍生表再讀一遍。

- **宣告總覽從衍生表讀**，不從卡片狀態表：衍生表 `view_history` 有每一筆有效紀錄在每個平台的種類和帳號，`view_ordinals` 的順序就是每張卡片第一筆有效紀錄的順序（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）。只讀 `seq` 不超過那一刻筆數的列，所以寫 R2 的那段時間寫進來的紀錄不在裡面，不需要複本。一批 1,000 張卡片，照順序號碼一批一批讀（`summaryRecords`）；每一批交給 `protocol/` 攤成每張卡片的歷史、寫成列。順序號碼排在後面的卡片第一筆有效紀錄也比較晚，所以讀到一批沒有任何一列時就停。
- **宣告總覽和公布分開，寫不成不擋那一行**（專案擁有者在 [#665](https://github.com/iamreal-tw/iamreal/issues/665) 定的）：最後一檔、卡片狀態檔、指紋檔那一行照常公布，宣告總覽在那一行之後另外寫。寫不成時寫一行 `{"event":"summary_not_written",…}`，照下面「失敗後多久再試」再試，直到下一個日期的那一行寫好；那時還沒寫成，那一天就跳過：沒有那一天的 `summary/<日期>.jsonl`，`summary/latest.jsonl` 留在上一份，下一個日期的照常寫。
- **用的是那一行的筆數**：宣告總覽只讀衍生表裡 `seq` 不超過那一行 `count` 的列，晚一點寫、中間又收了紀錄，內容也一樣。衍生表要在最後一筆才寫（不然那幾筆的列還沒有），沒跟上時算一次失敗；衍生表沒跟上的時候首頁、島民證明和送出本來就都回 `500`（[頁面用的衍生表](pages-and-files.md#頁面用的衍生表)）。
- **偶爾會缺某一天，要最新的就讀 `summary/latest.jsonl`**：有指紋檔那一行、沒有那一天的宣告總覽，是上面那種跳過；`spec/declaration-summary.md` 寫明這不算證明紀錄的錯，獨立驗證那一天就不比。給開發者的文件（[#667](https://github.com/iamreal-tw/iamreal/issues/667)）照這樣寫。
- **寫過哪一行的宣告總覽**記在物件的 `summary_written` 表（一列：最新寫過的那一行的日期）。這張表是後來加的，表的版本沒有變：部署這一版之後，舊的物件啟動時補上空表，接著就寫最新那一行的宣告總覽，不用等到下一個午夜。
- **有日期的宣告總覽留 7 個日期**：寫完當天的兩份之後，刪掉 `summary/` 底下檔名是日期、而且比當天往前數第 6 天還早的檔；`latest.jsonl` 和檔名不是日期的檔不動。這是程式刪的，不是儲存桶的生命週期規則（卡片狀態檔用的那種）：生命週期規則照物件建立的時間刪，公布停了 7 天以上時會連 `latest.jsonl` 一起刪掉。刪的時候失敗算一次宣告總覽的失敗，再試時兩份都重寫再刪；刪的範圍照寫的那一天算，跳過的日期和上一次沒刪成的也一起刪。

- **同一刻。** 日期、筆數、指紋和卡片狀態表的複本，是在同一段不等任何東西的程式裡取的（`#publicationMoment`，中間沒有 `await`）。宣告總覽用那一行的筆數，所以也是那一刻的。複本是用 SQLite 把卡片狀態表整張複製成另一張表 `cards_copy`，資料不經過 JavaScript。之後的讀和寫都可以等：最後一檔用 `seq` 不超過那一刻筆數的紀錄組成（紀錄只往後加，那些不會變，所以不需要複本），卡片狀態檔只從複本讀。所以卡片狀態檔就是那一行 `count` 筆之後的狀態，這是它的格式要的。寫 R2 的那段時間照常收紀錄，那些紀錄等下一次公布。測試讓最後一檔的寫入慢下來、中間寫入一筆，又讓卡片狀態檔的寫入慢下來、中間寫入兩筆（改一張檔裡有的卡片、一張新卡片），確認都不在當天公布的東西裡；後面那一種也在 `test/publication-verify.test.ts` 交給 `iamreal-verify` 獨立驗證。
- **複本用完就刪。** 那一列寫進 `published` 之後馬上刪掉；公布中斷時也刪。物件在公布途中停掉留下的複本不拿來用：下一次公布先刪掉再複製。複本只有公布讀，查卡片、過卡讀的都是 `cards`。
- **沒有最後一檔可寫的時候不寫。** 筆數剛好是 1,000 的倍數時，每一檔都寫滿、都搬走了；筆數是 0 時一檔都沒有（規格：沒有空的紀錄檔）。卡片狀態檔和指紋檔的那一行照寫，空的證明紀錄是一個 0 位元組的卡片狀態檔和「筆數 0、64 個 0」的一行。
- **那一行最後寫，前面有一步沒成就不寫。** 指紋檔的一行涵蓋的每一筆紀錄，在那一行出現時都下載得到。
- **一個日期的那一行，由物件裡的一列決定**（`published` 表）。第 3 步分兩下：先寫那一列，再把指紋檔寫出去。
  - 那一列還沒寫之前失敗（第 0、1、2 步，或寫那一列本身）：一分鐘後整個重做，照重做那一刻的證明紀錄，三步都重寫，筆數可能比上一次試的時候多。
  - 那一列寫了之後：這個日期就算公布了，當天不再公布任何東西，那一行不再變。同一天後來又有紀錄，也等隔天（`spec/record.md`：同一個日期只公布一次）。
  - 那一列寫了、指紋檔沒寫成：一分鐘後只重寫指紋檔，內容是那一列記的（公布那一刻的筆數和指紋），最後一檔和卡片狀態檔不重寫。宣告總覽等指紋檔寫成才寫。`GET /api/v1/fingerprint` 在指紋檔寫成之前回的還是前一行。
- **後端不刪、不改任何一行已經公開的指紋。** 指紋檔每次整個從 `published` 表寫出來，但寫之前先讀儲存桶裡現有的那一份：現有的內容必須是要寫的內容的開頭。
  - 是開頭的（檔不存在、是空的、少了後面幾行、斷在一行中間）：照表整個寫，少的行補回來。**補回來的時間是下一次公布**，通常是隔天的台灣午夜：物件只在有一行還沒寫進檔的時候才寫指紋檔，每一行都寫過之後，同一天的 alarm 和物件重啟都不會去看儲存桶。所以儲存桶裡的指紋檔被刪掉的話，最長約一天公開的指紋檔不在，那段時間 `iamreal-verify` 拿不到指紋檔；`GET /api/v1/fingerprint` 照常回答。
  - 不是的（有一行表裡沒有、或某一行和表裡的不同）：**這一次公布整個不做**，在寫任何東西之前就停：最後一檔、卡片狀態檔、那一列、指紋檔都不寫，所以也沒有新的宣告總覽。寫一行 `{"event":"fingerprint_file_differs","error":"Error"}`（不含檔的內容），一分鐘後再看一次，直到有人處理；一直不是的話，看的間隔拉長到每小時一次（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。`GET /api/v1/fingerprint` 維持原樣。
  - 為什麼整個不做、不是只跳過第 3 步：儲存桶裡的指紋檔不是這個物件的，最可能的原因是整個紀錄目錄是另一個物件寫的；那時連最後一檔和卡片狀態檔也不該蓋。
  - 那一列寫了、指紋檔還沒寫成的時候（上一條）也是同一個檢查：儲存桶的檔不是開頭就不寫，每次嘗試一行。
  - **只蓋掉剛看過的那一份。** 看完到寫入之間儲存桶的檔如果又變了，寫入不會發生：寫入帶著條件，只有儲存桶裡還是剛才讀到的那一版（照 ETag），或讀的時候沒有、現在也還沒有，才寫得進去（[R2 的條件式操作](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations)，同一頁 `put` 的說明：「In the event that a precondition specified in `options` fails, `put()` returns `null`, and the object will not be stored.」，2026-11-20 讀的；清冊鏡像寫索引用的是同一個做法）。沒寫成算一般的失敗（`proof_log_not_published`），一分鐘後重新讀、重新比：是開頭就補，不是就 `fingerprint_file_differs`。本機 workerd 的 R2 模擬上，「有檔、ETag 不同了」「讀的時候有、現在沒有」「讀的時候沒有、現在有」三種都不會寫入（`test/publication.test.ts`）；Cloudflare 上沒有另外確認。
  - **會碰到的兩種情況，和維護者要做的**：(1) 清空測試的證明紀錄時換了 `PROOF_LOG_OBJECT_NAME`、沒有清空儲存桶：新的物件表是空的，儲存桶裡還有舊的證明紀錄的指紋檔。照清空的步驟把儲存桶的 `proof-log/` 清掉（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)第 3 步），下一次重試就會公布。(2) 之後從證明紀錄重建物件（ADR-0033）：重建出來的物件要先把 `published` 表從公開的指紋檔灌回來，不然它的表比公開的檔短，會停在這裡。正式的證明紀錄裡看到這一行事件，表示公開的指紋檔和物件記的不一樣，要先查出是哪一邊，不要為了讓它公布而刪掉儲存桶的檔。
  - 這個檢查擋的只有每天公布寫的這幾樣。寫滿的紀錄檔照搬：換了物件名稱沒清儲存桶時，新的證明紀錄寫滿的檔會蓋掉舊的證明紀錄同名的檔。
- **寫入那一行之前再看一次日期**：寫 R2 的時候剛好跨過午夜的話，這一次不算，一分鐘後照新的日期重做。一行的日期是它寫入那天的台灣日期。
- **失敗**：寫一行 `{"event":"proof_log_not_published","error":"Error"}`（儲存桶的指紋檔不是物件的那一種是 `fingerprint_file_differs`，見上面），一分鐘後重做；連續失敗時等得更久，兩種失敗算在一起（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。一件失敗不擋別的定時工作，各自算各自的等待（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)）。上面寫「一分鐘後」的地方，都是指連續失敗的第一次。
- **有一張卡片存著的狀態寫不成一列時，整個公布不成**（例如存著的名額不是 JSON、平台不在平台表裡）：那一天沒有新的一行，每次嘗試一行 `proof_log_not_published`（間隔照上一條拉長）。每一列在寫的時候檢查格式、而且卡片比前一列大（`cardStateFileWriter`）；複本讀第一遍時就全部檢查過，有一列不對就在寫出卡片狀態檔的任何位元組之前停。那時最後一檔和雜湊清單已經寫了，下一次公布會蓋掉。狀態只是不合規則、但寫得成一列的，照寫出去：卡片狀態檔就是要讓獨立驗證的人看到錯的狀態。維護者知道「今天沒有公布」，是靠[從外面定時檢查](../../.github/docs/outside-check.md#從外面定時檢查53)：台灣時間 01:00 之後，資料網域的指紋檔沒有今天那一行、或沒有今天的卡片狀態檔，那一個整點後的檢查就失敗，GitHub 寄通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。

**什麼時候公布**

- 到期的時間是「上一次公布的日期」隔天的台灣時間零點（UTC 16:00）；用的是物件的時鐘。alarm 設在那個時間，實際在它響的時候做。
- **第一次**：物件第一次用這一版程式啟動的那一天不公布（`first_day` 表記著那一天），從隔天零點開始。所以部署之後的第一行，是部署後第一個台灣午夜那一天的。
- **alarm 晚響、或一整天都沒公布成**（一直失敗）：不補。下一次公布成的那一行寫的是那一天的日期，中間的日期沒有行。規格只要求日期一行比一行晚。
- **`paused`**（存著的規則版本和程式的不同）：不公布，寫滿的檔照搬。那時存著的卡片狀態是另一版規則算的，公布出去會被當成這一版的。恢復之後照常：下一次 alarm 就公布當天的。
- 最後一檔和寫滿之後的那一檔同名，所以最後一檔只在這件定時工作裡寫：一次 alarm 裡的工作一件做完才做下一件，不會落在搬檔「核對過」和「刪掉紀錄」之間（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）。公布和搬檔會在不同時候寫同一個檔名，兩者的先後靠的就是這一點，程式裡沒有另外的鎖：一個物件的 alarm 不會同時跑兩個（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)：「Only one instance of `alarm()` will ever run at a given time per Durable Object instance.」，2026-11-20 讀的），而一次 alarm 裡的定時工作是依序做的。公布寫了最後一檔之後不到一秒，那一檔剛好寫滿、搬檔寫同一個檔名的話，會碰到 R2 一秒一次的限制：搬檔那一次失敗，一分鐘後重做。

**大小的上限**（在本機的 workerd 上量過；Cloudflare 上還沒量，[#196](https://github.com/iamreal-tw/iamreal/issues/196)）

一次公布在記憶體裡握著的東西不隨卡片數長大：

- **卡片狀態檔**從複本一批 1,000 列讀、一批寫（`#cardStateChunks`），同時在記憶體裡的只有一批的列、文字和位元組，一批幾百 KB。每一批是一次獨立的查詢，讀完才交出去，等 R2 的時候沒有開著的查詢。每一批之間等一個 0 毫秒的計時器，讓物件收這段時間進來的請求：沒有它的話，第一遍只等每一批的雜湊，整遍讀完之前一個請求都進不來。
  - 複本讀兩遍：第一遍算長度和 SHA-256（`crypto.DigestStream`），第二遍當串流寫給 R2（`writeStreamAndReadBack`）。R2 只收知道長度的串流，所以串流接過一個給定長度的 `FixedLengthStream`；R2 照樣收到 SHA-256，收到的不是那些位元組就不存，串流給的位元組數不對也不存。讀回來時一樣邊讀邊算 SHA-256，比長度、SHA-256 和標頭，不握著寫出去的位元組。
  - 這幾件在本機的 workerd 上試過（2026-11-21）：給長度的串流 `put` 寫得進去，邊讀邊算的 SHA-256 和整塊算的相同；SHA-256 給錯、長度不符時 `put` 失敗，儲存桶裡沒有那個物件；沒給長度的串流 `put` 直接被拒。
- **宣告總覽**和卡片狀態檔一樣，一批 1,000 張卡片讀、一批寫，讀兩遍（長度和 SHA-256，再當串流寫），每一批之間等一個 0 毫秒的計時器；`latest.jsonl` 從 R2 讀出剛寫的那一份當串流寫。一列約 150 個位元組加每個帳號約 60 個位元組。卡片很多時要多久、物件要等多久，還沒量：`test/publication-size.ts` 只寫卡片狀態表、沒有紀錄，衍生表是空的（#196 一起量）。
- **最後一檔**最多 999 行，和搬檔一樣直接寫進一塊緩衝區（`#storedFile`），只有一份位元組，快寫滿時約 20 MB；它和雜湊清單寫完、放掉之後才開始寫卡片狀態檔。
- 複本在 SQLite 裡複製，不經過 JavaScript。SQLite 複製時用的記憶體算不算在 isolate 的 128 MB 裡（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)：「Each isolate can consume up to 128 MB of memory, including the JavaScript heap and WebAssembly allocations」，2026-11-20 讀的），還沒量（#196）。

**本機 workerd 上量到的**（2026-11-21，Apple Silicon 的 Mac）：

- 量法：[`test/publication-size.ts`](../test/publication-size.ts)，`node --experimental-strip-types test/publication-size.ts [卡片數]`。它不是 `pnpm test` 的一部分。它透過測試建置的門把假卡片直接寫進測試的證明紀錄物件的卡片狀態表（證明紀錄沒有紀錄，所以公布不寫最後一檔），從 Node 這邊計時：單獨複製卡片狀態表、刪掉複本各三次，和台灣午夜的一次 alarm（整次公布）；公布期間每 10 ms 對物件送一個請求，記最久等了多久。最後比 R2 裡的卡片狀態檔和 `cardStateFile` 對同樣的卡片一次組出來的。
- 20 萬張卡片（每張一個 Threads 名額，三張有一張另有 test-example 名額；卡片狀態檔 68.7 MB），跑兩輪：
  - 複製卡片狀態表 371 到 1,100 ms（六次，每輪第一次最久），刪掉複本 17 到 32 ms
  - 整次公布 5.4 秒、7.5 秒
  - 公布期間一個請求最久等了 388 ms、547 ms，和複製那一段差不多：複製是在一段不等任何東西的程式裡做的（同一刻要的就是這個），這段時間過卡的請求在等。其他時候物件照常收請求。
  - R2 裡的卡片狀態檔逐位元組等於 `cardStateFile` 一次組出來的；公布完物件的資料庫裡沒有複本
- 本機的 workerd 上，物件在等 R2 寫入、讀回的時候不收請求（一次組出整個檔的舊做法在 2 萬張卡片時，一個請求等到寫完 R2：整次 363 ms 裡等了 347 ms）。現在每一批之間有計時器，所以不受這個影響。Cloudflare 上是不是這樣，和上面的數字一起要在 #196 量。

**撞到上限時會怎樣**（照程式和文件推的，沒有試過）：不會寫出截斷的檔。卡片狀態檔寫到一半斷掉時，R2 收到的位元組數或 SHA-256 不對，不存（測試讓寫入在串流中間斷掉，儲存桶裡沒有那個檔、指紋檔沒有那一行、複本沒有留下，重做時照重做那一刻的證明紀錄）；其他物件先在記憶體裡組好、算好 SHA-256 才交給 R2。指紋檔的那一行排在最後。同一頁文件寫超過記憶體上限時「the Workers runtime lets in-flight requests complete and creates a new isolate for subsequent requests」：物件換了 isolate 的話，下一次再試的時間和失敗的次數存在物件的儲存裡，照樣在，等的時間照樣拉長（[過期的題目怎麼刪](challenge-card-state-settings.md#過期的題目怎麼刪)的「失敗後多久再試」）。

- **指紋檔**一天多一行，一行 110 個位元組上下：一年約 40 KB，一次公布讀它三次（開始前看一次、寫之前再看一次、寫完讀回核對一次）、整個重寫一次。

**部署後要維護者做的**

- 儲存桶的生命週期規則：刪掉 `proof-log/card-state/` 底下超過 7 天的物件（ADR-0027「留多久」）。這是儲存桶的設定，程式不刪卡片狀態檔；沒設的話每天多一個檔，一直留著。測試的儲存桶 `iamreal-test-data` 已經有這條規則：名稱 `card-state-7-days`，物件建立 7 天後刪除（2026-11-20 在儀表板確認，[#185](https://github.com/iamreal-tw/iamreal/issues/185)）；它的前綴當時是改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 部署之後由維護者改成 `proof-log/card-state/`。正式的儲存桶建立時同樣要設（[#111](https://github.com/iamreal-tw/iamreal/issues/111)）。
- WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加資料網域的 `/summary/`（宣告總覽，[#665](https://github.com/iamreal-tw/iamreal/issues/665)），照[維護者的說明](rate-limits.md#維護者的說明)「一」的式子（那裡已經寫成加上之後的樣子）。宣告總覽不用設生命週期規則：舊的由程式刪（上面）。
- 部署後第一個台灣午夜過後，看 `https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 有沒有那一天的一行、`proof-log/card-state/<那一天>.jsonl`、`summary/<那一天>.jsonl`、`summary/latest.jsonl` 在不在、它們的 `Cache-Control` 是不是 `public, max-age=60`；`wrangler tail` 有沒有 `proof_log_not_published`、`summary_not_written`。然後用 `iamreal-verify -proof-log test -data https://test-data.iamreal.tw/` 獨立驗證一次。
- **第一次公布看過了**（2026-11-21 03:30 UTC 看的；這一版是 2026-11-20 13:40 UTC 前後部署的）：
  - 指紋檔在 2026-11-20 16:00:03 UTC 寫出（`Last-Modified`），一行：`{"date":"2026-11-21","count":0,"fingerprint":"000…0"}`（64 個 0）。`GET /api/v1/fingerprint` 回同一行。
  - 卡片狀態檔 `card-state/2026-11-21.jsonl` 在（當時證明紀錄的檔在改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 改成 `proof-log/`），0 位元組（`Last-Modified` 16:00:02 UTC）。兩個物件都是 `Cache-Control: public, max-age=60`、`Content-Type: application/x-ndjson`。
  - `main`（`ea18b94`）建出來的 `iamreal-verify` 讀測試的證明紀錄（`-data https://test-data.iamreal.tw/`，旗標和輸出的字是改名之前的，#277 之後旗標是 `-proof-log test`）：紀錄檔合格、`records: 0`、`fingerprints.jsonl` 1 行而且每一行的指紋都對、`card-state/2026-11-21.jsonl` 0 張相同、0 張跳過，結束碼 0。
  - **那時測試的證明紀錄是 0 筆，所以看到的只有空的證明紀錄的公布。** 還沒在 Cloudflare 上看過的：最後一檔和它的雜湊清單（0 筆時沒有這兩個物件，第一檔 `0000000000000000.jsonl` 是 `404`）、有內容的卡片狀態檔、指紋檔第二行之後的條件式寫入（第一次是「讀的時候沒有、現在也還沒有」那一種）。測試的證明紀錄有紀錄之後的下一個台灣午夜要再看一次。

**整條路的比對**（[#70](https://github.com/iamreal-tw/iamreal/issues/70) 的驗收條件），兩個測試，都要有 `go`：

| | [`test/publication-verify.test.ts`](../test/publication-verify.test.ts) | [`test/records-real.test.ts`](../test/records-real.test.ts) 的第二項 |
|---|---|---|
| 證明紀錄 | 假卡片 2,005 筆，三天：第一天 998 筆；第二天再 2 筆，剛好寫滿第一檔（那一次公布沒有最後一檔可寫）；第三天到 2,003 筆；之後 2 筆沒有任何一行涵蓋，是在最後一次公布寫卡片狀態檔的途中寫進來的（改一張檔裡有的卡片、一張新卡片）。有當天的更換、隔天的更換、收回、兩個平台 | `cmd/iamreal-verify/testdata/card-proofs/` 的 11 筆，五天，最後一天之後公布一次（前面幾天物件自己的 alarm 剛好響了的話，那幾天也各有一行） |
| 證明 | 佔位的位元組；後端用替身驗證器，Go 用它測試的假驗證器 | 真的證明；後端用部署的驗證器，Go 用原生的 `bb`（要設 `IAMREAL_BB`） |
| 清冊存檔 | 後端的鏡像從假的內政部抓來寫進 R2 的；Go 用測試的發證金鑰重新驗章、建樹 | 同左，發證金鑰是 `cmd/iamreal-verify/testdata/card-proofs/` 的 |
| Go 怎麼跑 | `go test -run '^TestWorkerData$' ./cmd/iamreal-verify`：指令的 `run`，只給 `-proof-log test -data <R2 的模擬抄下來的目錄>` | `go build -tags iamrealtest` 建出來的執行檔，`-data` 加測試建置才有的 `-test-issuers` |
| 結果 | 結束碼 0；2,003 筆每一筆有效、指紋相同；指紋檔三行、三份雜湊清單都對；卡片狀態檔 1,998 張都是相同、沒有跳過；清冊存檔的索引和重建的相同；三張改過清單的卡片的現況和 `card-state` 相同 | 結束碼 0；11 筆每一筆有效；指紋檔的每一行、一份雜湊清單都對；卡片狀態檔 2 張都是相同 |

兩個測試都把整個 R2 的模擬抄成一個目錄交給 Go，Go 那邊讀的是預設的讀法會讀的每一樣：指紋檔、它最後一行筆數以內的紀錄檔和雜湊清單、最後一行那天的卡片狀態檔、清冊存檔的索引和每一份清冊。假卡片的那一個比不到的只有證明；真的證明的那一個只有 11 筆，沒有跨過 1,000 筆。

### 紀錄規則和 Go 的 `prooflog/` 逐筆比對

刪掉舊的後端之前，要確定這裡的每一筆判斷都和 Go 的 `prooflog/` 相同（[#9](https://github.com/iamreal-tw/iamreal/issues/9) 結論第 8 項）。分三層，三層都過才算：

| | 比什麼 | 在哪裡 |
|---|---|---|
| 1 | `spec/vectors/record-rules.json` 的每一案，配 Durable Object 的儲存，每筆之間重啟 | `test/records-storage.test.ts` |
| 2 | 一串固定種子產生的長序列，`protocol/` 的規則配記憶體（`MemoryRules`），以 Go 的 `prooflog/` 當答案 | `test/sequence.test.ts` |
| 3 | 同一串，配 Durable Object 的儲存，每一筆之間重啟證明紀錄的 Durable Object | `test/sequence.test.ts` |

第 2、3 層（[#73](https://github.com/iamreal-tw/iamreal/issues/73)）在同一個檔。第 2 層在 `pnpm test` 裡，改到 `typescript` 清單的 PR 和合併佇列都跑（不到 1 秒；清單見 `.github/docs/README.md`「必要檢查在 PR 階段照路徑跳過」，`worker/` 整個在裡面）。第 3 層約 107 秒，幾乎是這個檔全部的時間，只在設了 `IAMREAL_SEQUENCE_STORAGE=1` 時跑，沒設時測試的輸出列它為跳過並寫明原因。在這個目錄：

```sh
node --experimental-strip-types --test test/sequence.test.ts                             # 第 2 層
IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts  # 第 2、3 層
```

**什麼時候要跑第 3 層**：改到紀錄規則的狀態怎麼存、怎麼讀的時候，也就是 `src/proof-log.ts` 的 `ruleState`、`keepRuleState`、`accountCards`，`src/card-table.ts`，數卡片查的衍生表（`src/views.ts` 的 `viewOf`、`writeView`、`accountCards`），和這些表的結構；刪掉舊的後端之前也要跑一次。PR 的說明寫跑的結果。為什麼不是每個 PR 都跑：規則本身的不同由第 2 層擋著，存了再讀的不同由第 1 層擋著（標準答案的每一案，每筆之間重啟），兩層都在改到 `typescript` 清單的 PR 和合併佇列跑；第 3 層多守的是長序列累積出來的狀態存了再讀，只有上面那幾處會改變它，而每個 PR 多跑約 2 分鐘（維護者 2026-11-20 決定）。CI 上不在這些路徑有改時自動跑。這是 [#69](https://github.com/iamreal-tw/iamreal/issues/69) 施工時定的（那張票把這個問題留給施工的人），不是量過之後的結論，維護者可以改。理由：`checks.yml` 的工作固定是四個必要檢查，要照路徑多跑一項就得多一個工作流程檔和它在 `test/workflows.ts` 的一份白名單，換來的只是上面那幾處有改時少一個手動的步驟。所以改到上面那幾處、或要刪掉舊的後端時，在這個目錄手動跑 `IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts`，PR 的說明寫結果；沒改到的 PR 寫明沒改到。

要有 `go`：沒有時跳過，但設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗，和 `test/workflows.test.ts` 相同。

做的事：

1. **產生一串紀錄。** [`test/sequence.ts`](../test/sequence.ts) 的 `generateSequence` 從種子（現在是 1）產生 10,000 筆測試的證明紀錄（兩個平台）的事件。它不知道規則，只記得每張卡片在每個平台想宣告哪個帳號，讓規則的各種情況常常發生：160 張卡片，同一時間只有 8 張在送、每 64 筆換一張，偶爾是剛離開的卡片回來送一筆、日期是 4 天前；每個平台 4 個帳號名稱；一天約 18 筆，日期大多是當天，常常是前一天（午夜前拿的題目），有時往回 2 到 8 天（沒超過和超過檢查 4 的 4 天）、有時往後 1 到 3 天；有時是空的清單、重送最近 30 筆之一的題目、證明不過、沒有一份清冊的日期對得上（含差一天就對得上的）。亂數是自己寫的 mulberry32，只用 32 位元的整數運算，不用 Node 內建的，所以同一個種子產生的序列不隨 Node 的版本改變；同一個種子長一點的序列，開頭就是短的那一串。
2. **Go 算答案。** 測試把序列寫進 `worker/test-output/sequence-…/events.json`，跑 `go test -count=1 -run '^TestSequenceAnswers$' ./prooflog`，環境變數 `IAMREAL_PROOF_LOG_SEQUENCE` 指到那個目錄。`prooflog/sequence_test.go` 用 `prooflog.Rules` 一筆一筆套用，寫同一個目錄的 `answers.json`。兩個檔的格式見下面「交換的檔」。`test-output/` 不進版控（`worker/.gitignore`）：每一項都過時刪掉這個目錄；有任何一項失敗（包括 Go 那邊失敗、最後的現況不同）時留著，失敗的訊息寫著路徑。
3. **比每一筆。** 每一筆的結果（有效或無效、代碼、每個平台的種類）和那張卡片在這一筆之後的狀態（`last_card_proof`、每個名額的 `current`、`last_declared`、`switch_count`；沒有有效紀錄的卡片是空的狀態）。
   - 記憶體那一次另外每一筆比證明紀錄裡最晚的有效日期，每 100 筆比一次每個帳號底下的卡片數（`account_cards`），最後比整個現況（每張卡片的清單，每個帳號底下的卡片）。
   - Durable Object 那一次，每一筆走測試專用建置的 `POST /__test/proof-log/rule-event`，接著重啟證明紀錄的 Durable Object，再從 `POST /api/v1/card-state` 讀那張卡片；它的 `proofs_on_last_date`（後端自己數的，不是規則的狀態）另外和照 Go 的結果數出來的筆數比。`rule-event` 對有效的一筆除了寫卡片的狀態，也照送出一筆的同一段程式寫衍生表（`viewOf`、`writeView`）：數卡片查的是衍生表。這個入口不存紀錄，所以寫完把衍生表記的筆數放回證明紀錄的筆數，物件重啟時才不會當成衍生表沒跟上、拿不存在的紀錄去重建。每 100 筆（共 100 次，最後一筆也是）再從 `POST /__test/proof-log/rule-state` 讀證明紀錄裡最晚的有效日期（`ruleState` 讀出來給規則的那一個）和每個帳號底下的卡片數（部署的 `accountCards` 那一句查詢數的，就是 `201` 回應裡的 `account_cards`：查衍生表 `view_slots`，不讀卡片狀態表；有哪些帳號則是從卡片狀態表列出來的，所以這一步同時比了兩張表對不對得上），和 Go 的比。
4. **遇到第一筆不同就停**，訊息寫第幾筆、哪張卡片、哪個欄位、兩邊的值，例如（把 `accountCards` 的查詢故意改成最多回 1 時）：

   ```
   record 100 of 10000 (seq 100), card 52BSJ2X5Y0JK8VWSEYGDKTAPYQ6GHCSF333XYD5WCR8C8ZYWNW00, accounts[0].account_cards: Go 3, Durable Object 1. The events and Go's answers are kept in /…/worker/test-output/sequence-…
   ```

   Durable Object 讀不出那張卡片時（存著的狀態不合規則，`card-state` 回 `500`，見[讀卡片狀態時的檢查](challenge-card-state-settings.md#讀卡片狀態時的檢查)），訊息寫第幾筆、哪張卡片。
5. **印出統計，設下限。** 每個代碼、每個平台的每個種類都要至少 100 次。另外數下面幾種情境，下限約是種子 1 實際次數的四分之三，換了種子或改了產生器時確認序列還涵蓋它們。情境從事件和 Go 的答案數，不用 `protocol/`（`test/sequence.ts` 的 `scenarios`）。

**交換的檔**是這兩個測試檔之間的約定（`prooflog/sequence_test.go`、`test/sequence.ts`），不在 `spec/` 裡。它們以 `spec/vectors/record-rules.json` 一個案例的樣子為底，因為 Go 和 TypeScript 互不引用、只共用 `spec/`，這是兩邊本來都讀的格式；找到不一致時，最小的重現案例可以直接寫成標準答案的一案。多出來的欄位：

| 檔 | 和標準答案的案例相同的 | 多出來的 |
|---|---|---|
| `events.json` | `name`、`proof_log`、`events`（事件的欄位相同） | `checkpoint_every`：每幾筆列一次帳號 |
| `answers.json` | 上面三項、`results`、`state`（最後的現況，寫法相同） | `rules_version`；每一筆一項的 `cards`（這一筆之後那張卡片的狀態，寫法和標準答案的 `slots` 相同）和 `latest_valid_dates`（到這一筆為止有效紀錄最晚的日期；`prooflog.Rules` 沒有匯出它，由 Go 的測試照規格的定義從 `Rules` 判為有效的紀錄的日期取）；`checkpoints`（每 `checkpoint_every` 筆和最後一筆之後，每個有卡片宣告的帳號和 `AccountCards` 數的卡片數） |

**這一層測不到搬檔。** 長序列走 `rule-event`，不寫 `records`，所以 10,000 筆裡沒有一檔會寫滿。它確認的是卡片狀態存了再讀沒有被改壞；寫滿的檔搬到 R2 之後證明紀錄、卡片現況、衍生表還對，是 [`test/proof-log-files.test.ts`](../test/proof-log-files.test.ts) 負責的（`checkProofLog`、`card-state`、頁面、衍生表逐列比對）。

**這一層沒比到的。** `rule-event` 和真的送出一筆共用的只有讀狀態、寫狀態那兩段（`src/proof-log.ts` 的 `ruleState`、`keepRuleState`）、寫衍生表的那兩段（`src/views.ts` 的 `viewOf`、`writeView`）和 `protocol/` 的 `applyRecord`。送出一筆的第 4 段（`#acceptAt`）其餘的部分這裡都沒走到：

- 題目表：`challenge_unknown`、`challenge_used`、計次。用過的題目記在測試專用建置自己的表（`test_used_challenges`），`challenge_reused` 比的是那張表配規則的檢查 2
- 清冊的政策：`crl_stale`、只認最新那一份清冊的樹根，第二新那一份只在清冊剛換時認
- 寫 `records`、證明紀錄那一列的 `count`、`fingerprint` 的交易
- 數 `account_cards` 的查詢在寫入的交易裡跑的那一次（這裡比的是同一句查詢，在交易外面另外叫）

`proof` 和 `root` 兩邊都照事件的旗標回答（`verifies`、`crl_dates`），不驗證證明，也不讀清冊，所以比到的是檢查的先後和檢查 3 的日期範圍（清冊日期的前 1 天到後 3 天），不是驗證器和清冊存檔。這些由 `test/records.test.ts`（每個錯誤代碼和先後順序、題目、清冊、午夜、`201` 的內容）、`test/records-real.test.ts`（真的證明和鏡像抓的清冊）和 `test/records-storage.test.ts`（同時送出、寫到一半失敗、`paused`）守著。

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
| 全部收回後再宣告 | 有效、清單不是空的，那張卡片之前有有效紀錄、一個帳號都沒宣告 | 347 | 230 |
| 帳號被兩張以上的卡宣告 | 有效，之後清單裡有一個帳號被兩張以上的卡宣告 | 4,609 | 3,300 |

下限是 2026-11-20 第 2 版時定的（約是當時次數的四分之三），只有「同一天換帳號」是第 3 版新加的。

量到的時間（Apple Silicon，本機的 workerd 1.20261110.1）：2026-11-20 單獨跑這個檔約 107 秒（2026-11-27 約 126 秒）。Go 算答案（含編譯測試）約 0.7 秒，記憶體 0.07 秒，Durable Object 約 106 秒（含啟動 Worker）：每一筆約 10 ms，是套用、重啟、讀 `card-state` 三次往返，加上 100 次讀 `rule-state`。
