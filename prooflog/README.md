# prooflog

紀錄規則（`spec/record-rules.md`）的參考實作：讀一份紀錄檔案，檢查整份檔案，逐筆套用規則，算出每張卡片和每個帳號的現況。一筆紀錄是一張卡片的整份帳號清單（每個平台最多一個帳號）；規則對平台表上的每個平台都看一次，清單裡沒有的平台就是收回。

**這個目錄讓人檢查的事：拿快照重算，得到相同的現況。** 只引用 `verifier/`，不需要後端。後端每天公開的卡片狀態檔，也拿這裡算出來的狀態逐張比；後端每天公開的宣告總覽，則用這裡寫出的宣告總覽逐行比對。

## 內容

| 檔案 | 內容 |
|---|---|
| `file.go` | `ReadFile`：整份檔案的檢查。逐行、照表格的順序（`line`、`seq`），回報第一個失敗的行號和代碼；有效的檔案回傳紀錄和指紋。一行的檢查是 `ReadLine`，後端寫入每一筆之前也用它 |
| `published.go` | 指紋（`NextFingerprint`、`Fingerprint`，`spec/record.md`「Record hash and the proof log fingerprint」）和公布的證明紀錄（`DirectoryFiles`：每 1,000 筆一個紀錄檔，檔名是這一檔之前的筆數；每個紀錄檔和它的雜湊清單是一組 `DirectoryPart`；雜湊清單的目錄名稱是 `HashListDir`）。獨立驗證指令拿它核對雜湊清單，後端的每日快照拿它寫檔 |
| `cardstate.go` | 卡片狀態檔（`spec/record-rules.md`「The card state file」）。`CardRow` 是一列：卡片、它的狀態（`CardState`，平台表上每個平台一個名額）、最後一筆有效紀錄的序號 `LastSeq`。`ReadCardStateFile`：整份檔案的檢查，逐行、先 `line` 再 `order`，回報第一個失敗的行號和代碼；一列的檢查和證明紀錄的一行相同：解析、逐項照格式檢查、照範本重寫（名額照平台代號排、不列初始狀態的名額）再比位元組。格式只檢查每一項自己的寫法，不檢查是不是規則留得下來的狀態（`switch_count` 6、`slots` 是空的都讀得進來），比對時那張卡片會被指出來。`CardStateFile`：從列寫出整份檔案，自己排序。`CompareCardStates`：拿檔案的列、指紋檔那一行的筆數、獨立驗證做到的筆數 N、自己算出來的列，照規格「Comparing」的表格（第一列：列的 `last_seq` 超過 `count` 就是 `different`，在任何跳過之前）給每張卡片 `same`、`skipped`、`different`，不同的卡片附上哪幾項不同（給人看，不是結果的一部分）；`Passes` 是沒有任何一張 `different` |
| `summary.go` | 宣告總覽（`spec/declaration-summary.md`）。`DeclarationSummary(紀錄, 結果)`：依證明紀錄前面的紀錄和紀錄規則給每一筆的結果（`Rules` 或 `Apply` 算的），只看有效的紀錄，照每個平台的種類開始、結束每一段帳號（規格「A card's history」的表），寫出整份檔的位元組：卡片照第一筆有效紀錄的順序，一張一行。不重做規則的判斷；表上沒有的組合（例如沒有宣告著的帳號卻 `withdraw`、從來沒有帳號的平台卻 `switch`）、兩種場合字串的紀錄（規格還沒定）是錯誤。`CompareSummary(公布的, 自己寫的)`：照規格「Comparing」逐行比，回傳第一個不同的行號（從 1 數），相同時是 0 |
| `rules.go` | `Rules`：一次套用一筆。`NewRules(proofLog, …)` 帶證明紀錄的種類，因為事件規則要看平台表上的每個平台。每筆紀錄依序跑五項檢查（`proof`、`challenge_reused`、`root`、`date_order`、`empty`／`switch_limit`）。第 4 項有兩個條件，同一個代碼：不早於證明紀錄裡最晚的有效日期的 4 天前，也不早於這張卡片自己的 `last_card_proof`。所以一張卡片的有效紀錄日期不往回。規則不數一張卡片一天幾筆：那是後端的政策（`worker/`）。第 5 項對平台表上的每個平台（照代號排）拿清單裡那個平台的帳號和名額在這筆之前的狀態比，全部算在副本上：任何一個平台被擋下，整筆 `switch_limit`；每個平台都沒有結果，整筆 `empty`；否則有效，結果是每個平台的（平台、種類、帳號），種類照事件表第一個符合的列：`first`、`refresh`、`switch`（換成上次宣告的以外的帳號，不看日期；每個平台終身 `MaxSwitches` = 5 次，沒有時間窗口）、擋下，清單裡沒有的平台是 `withdraw`。有效才一次寫回所有平台。`Check` 只回答「這一筆接在後面會怎樣」、不改狀態；`CheckWithCard` 是同一個答案，有效時再加上這張卡片套用後的狀態（和套用後 `Card` 回傳的相同），也不改狀態，後端寫衍生表用；`Apply` 套用；`Card` 回傳一張卡片的狀態（`last_card_proof`，和平台表上每個平台一個名額：現在的帳號、上次宣告的帳號、`switch_count`）；`CardRows` 回傳每張有有效紀錄的卡片的狀態和最後一筆有效紀錄的序號，照卡片狀態檔的順序，獨立驗證拿它和卡片狀態檔比；`AccountCards(場合, 平台, 帳號名稱)` 回傳目前在那個平台宣告這個帳號的卡片數（後端送出成功的回應裡的 `account_cards`），從套用時維護的索引回答，不掃過所有卡片；`State` 輸出每張卡片（現在的清單）和每個帳號（平台、帳號名稱）的現況，排序一律照位元組。整份證明紀錄的 `Apply` 就是對每一筆呼叫 `Rules.Apply`，`Check` 把檔案的檢查和規則接起來，回報裡帶著 `CardRows` 的結果（`Cards`） |
| `like.go` | 卡面的水啦的紀錄（`spec/like.md`），和證明紀錄無關，只共用承認樹根的那一條規則。`ReadLikeLog`：整份檔案的檢查，逐行、先 `line` 再 `order`（匿名編號比上一行小），回報第一個失敗的行號和代碼。`CheckLike`：一行的兩項檢查，依序 `proof`、`root`（和紀錄的檢查 3 同一個函式）；不看其他的行、卡面的清單和今天的日期。`SortLikes`：照收到的先後給的水啦，排成水啦的紀錄的順序（匿名編號照位元組，同一個匿名編號照收到的先後）。`CountLikes(水啦, 結果, 日期)`：喊過的卡片數和最近 `RecentDays` = 30 天內喊過的卡片數，每個匿名編號在兩個數字裡各只算一次。`LikeLogFiles`：公布的檔（每 1,000 行一個檔，檔名的寫法和證明紀錄的檔名相同）。`JoinLikeLogFiles`：一張卡面的目錄裡的檔，照規則接回水啦的紀錄，不合規則的目錄是 `directory`。`LikeCountsFile`、`LikeCountsEntry`、`LikeCountsFilePrefix`：數字檔 `likes.json`、數字檔裡一張卡面的那一段，和數字檔的開頭。`LikeCountsFileHas`：公布的數字檔裡，一張卡面的那一段是不是和寫出來的逐位元組相同（沒有水啦的卡面是數字檔沒有列它），只重算一張卡面時用。`CheckLikeLog` 把 `ReadLikeLog`、`CheckLike`、`CountLikes`、`LikeLogFiles` 接起來，獨立驗證的指令用它；公布的檔已經排好序，它只檢查順序、不排序 |

**這是規則的 Go 實作，獨立驗證的人用它。** 獨立驗證的人用 `Check`（整份檔案）。後端（`worker/`）用 TypeScript 的那一份（`protocol/`），手機用 Rust 的那一份（`device-core/`）；三份互不引用，只共用 `spec/` 和它的標準答案。後端的那一份和這裡逐筆相同，由 `worker/test/sequence.test.ts` 拿一串固定種子產生的長序列比對。

## 兩個介面

規則本身不驗證明，也不讀廢止清冊，這兩件事各是一個介面：

- **`ProofVerifier`**（檢查 1）：`*verifier.Verifier` 就是一個。回傳 `*verifier.Rejection` 是不通過（代碼 `proof`）；其他錯誤代表沒辦法檢查，規則停下來，不替紀錄打代碼。
- **`LikeVerifier`**（一行水啦的檢查 1）：方法是 `VerifyLike`，約定和 `ProofVerifier` 相同；`*verifier.Verifier` 也是一個。
- **`CRLArchive`**（檢查 3）：`CRLDates(issuer, smtRoot)` 回傳這把發證金鑰簽的、樹根是 `smtRoot` 的每一份可用清冊的日期（`thisUpdate` 換成台灣的日期）。紀錄的日期 `d` 落在任一份的「清冊日期 − 1 天」到「清冊日期 + 3 天」之間，樹根就被承認。正式的實作是 `crl.Archive`（從存檔索引回答，見 `crl/README.md`「讀存檔」）；`prooflog/` 不能引用 `crl/`，兩者在 `cmd/iamreal-verify` 接起來。這裡的測試用假的實作。

## 怎麼單獨執行

```
go build ./prooflog
go test ./prooflog
```

**標準答案**（`vectors_test.go`）：

- `spec/vectors/record.json` 的 `files`：每份檔案照它的 `proof_log`（正式或測試的證明紀錄的表）是有效（指紋相同）或在哪一行、用哪個代碼失敗。
- `spec/vectors/record.json` 的指紋和公布的證明紀錄（`published_test.go`）：版本字串和空的證明紀錄的指紋；`proof_logs` 每一筆加入後的指紋、整份的指紋和雜湊清單；`generated_proof_log` 在各個筆數的指紋，和 0、1、1,000、1,001、2,001 筆時每個紀錄檔、雜湊清單的檔名、行數、第一筆的 `seq`、第一行和最後一行、SHA-256。
- `spec/vectors/record-rules.json`：每個案例照它的 `proof_log` 用那份證明紀錄的平台表；事件換成紀錄（先確認是那份證明紀錄裡格式正確的紀錄），`verifies` 由假的 `ProofVerifier` 回答，`crl_dates` 由假的 `CRLArchive` 回答（每筆事件有自己的樹根）。比對每筆的結果（有效的比每個平台的種類）、最後的現況和每張卡片的順序號碼（`ordinals`，`Card` 的 `Ordinal`）。現況裡每張卡片的 `slots` 是卡片的狀態，不在規則的輸出裡（`State` 沒有它），這個測試不比，由 `incremental_test.go` 用 `Card` 比。

**卡片狀態檔**（`cardstate_test.go`，讀 `spec/vectors/card-state-file.json`）：

- 標準答案的 `rules_version` 等於 `RulesVersion`（帶 `record_rules_case` 的檔案是用這一版的規則算的）。
- `files` 全部：每份檔案照它的 `proof_log` 讀（位元組是 `content` 的 UTF-8；不是 UTF-8 的檔案用 `content_hex` 給的位元組），合格的讀出來的列和 `cards` 相同（每一列在平台表上每個平台都有名額，沒列的是初始狀態），不合格的行號和代碼相同；合格的檔案把 `cards` 倒過來、補上初始狀態的名額寫出來，和 `content` 逐位元組相同。
- 帶 `record_rules_case` 的檔案：把 `record-rules.json` 那個案例的事件一筆一筆 `Apply`，`CardRows` 和 `cards` 相同、寫出來和 `content` 相同；同一份證明紀錄整份 `Check`，回報的 `Cards` 也相同。
- `comparisons` 全部：讀 `content`，拿 `count`、`verified`、`computed` 比對，每張卡片的結果和順序、通不通過都和標準答案相同；`different` 的卡片一定說得出哪一項不同，其他的不說。

**宣告總覽**（`summary_test.go`，讀 `spec/vectors/declaration-summary.json`）：標準答案的 `rules_version` 等於 `RulesVersion`；每一份標準答案，把 `record_rules_case` 指到的 `record-rules.json` 案例的前 `count` 筆事件換成紀錄、`Apply`，用結果寫出宣告總覽，和 `content` 逐位元組相同。另外拿編出來的結果測規則給不出的組合（從來沒有帳號的平台 `switch`、`refresh`，沒有宣告著的帳號 `withdraw`，有過帳號的平台再 `first`，`refresh` 的帳號不是宣告著的那一個），每一種都是錯誤。`CompareSummary` 的行號由 `cmd/iamreal-verify` 的測試（`summary_test.go`）測。

**卡面的水啦**（`like_test.go`，讀 `spec/vectors/like.json`）：`recent_days` 等於 `RecentDays`；`verification` 的每一行，`verifies` 由假的 `LikeVerifier`、`crl_dates` 由假的 `CRLArchive` 回答，結果和代碼相同；`like_logs` 每一份：照收到的先後排序後就是 `order` 和 `content`，讀回來是同樣的水啦，每一行的結果、公布的檔（檔名、行數、SHA-256）、`counts` 每個日期的兩個數字都和標準答案相同；`generated_like_log` 的 2,001 行切成三個檔，兩個數字和數字檔相同，三個檔接回去是同一份；`like_counts_files` 每一份：從它列的水啦的紀錄和日期寫出的數字檔（給的順序倒過來）和 `content` 相同，每張有水啦的卡面的那一段都在裡面；`directories` 每一個目錄（檔的順序倒過來給）成立或是 `directory`；`files` 每一份是否有效，或在哪一行、用哪個代碼失敗，都和標準答案相同。另外測驗證器沒辦法執行時停下來回報錯誤，以及兩個數字的邊界：重算日期往前第 29 天的算最近、第 30 天的不算，重算日期之後的也算，無效的行不算。

`incremental_test.go`：同一份 `record-rules.json`，一筆一筆用 `Rules` 套用，每一筆先 `Check` 兩次（答案相同、狀態沒變）、`CheckWithCard`（答案和 `Check` 相同；有效時的卡片狀態和 `Apply` 之後的 `Card` 相同，無效時是空的）再 `Apply`（和 `Check` 的答案相同），結果、最後的現況（含每個名額的 `current`、`last_declared`、`switch_count`）都和標準答案、整份的 `Apply` 相同；`AccountCards` 和輸出的每個帳號的卡片數一致，同一個帳號名稱在別的平台沒有卡片時是 0；`Card` 和輸出的每張卡片一致。`TestCard` 另測：沒有紀錄的卡片每個名額都沒用過；收回後保留上次宣告的帳號和更換次數；收回的種類帶著被收回的帳號；回傳的是副本。

`sequence_test.go`：`worker/` 的長序列逐筆比對（`worker/test/sequence.test.ts`，見 `worker/README.md`「紀錄規則和 Go 的 `prooflog/` 逐筆比對」）拿這裡當答案。`TestSequenceAnswers` 只在設了 `IAMREAL_PROOF_LOG_SEQUENCE` 時跑：讀那個目錄裡的 `events.json`，用 `Rules` 一筆一筆套用，寫 `answers.json`：每一筆的結果、每一筆之後那張卡片的狀態（`Card`，寫法和標準答案的 `slots` 相同）、到那一筆為止證明紀錄裡最晚的有效日期、每隔幾筆每個帳號底下的卡片數（`AccountCards`）、最後的現況和 `RulesVersion`。沒設時跳過。這兩個檔以 `record-rules.json` 一個案例的樣子為底，多出來的欄位（`checkpoint_every`、`cards`、`latest_valid_dates`、`checkpoints`、`rules_version`）是這個檔和 `worker/test/sequence.ts` 之間的約定，不在 `spec/` 裡；每個欄位寫在 `worker/README.md` 的那一節。`Rules` 沒有匯出證明紀錄裡最晚的有效日期，這個測試照規格的定義從 `Rules` 判為有效的紀錄的日期取。算答案的同一段程式也對 `record-rules.json` 的每一案跑一次（`TestSequenceAnswersOfVectors`）：結果和最後的現況是標準答案的，每張卡片最後一筆之後的狀態是標準答案的那張卡片，最後列的帳號和卡片數是標準答案的 `accounts`。

```
IAMREAL_PROOF_LOG_SEQUENCE=/path/to/dir go test -count=1 -run '^TestSequenceAnswers$' ./prooflog
```

`version_test.go`：規則的版本號 `RulesVersion` 等於 `spec/record-rules.md`「The version number」寫的那一版，也等於 `record-rules.json` 的 `rules_version`。TypeScript 的 `protocol/` 拿它的 `RULES_VERSION` 比同樣兩個地方，所以兩邊的常數相同。

`rules_test.go` 另外測：同一個樹根對應好幾份清冊時任一份符合就承認；驗證器或清冊存檔出錯時規則停下來。

用真的證明跑一份測試的證明紀錄的測試在 `verifier/proof_test.go`（`TestRealProofProofLog`）。
