# protocol/：`spec/` 的 TypeScript 實作

**這個目錄讓人檢查的事：後端和裝置用的是同一份規則。** 紀錄規則、場合字串、宣告碼、匿名編號、題目，照 `spec/` 寫成 TypeScript，過卡的頁面（`web/`）和之後的後端（`worker/`）都引用這一份，不各自再寫一次。Go 的另一份實作（`verifier/`、`prooflog/`）和這裡讀同一份標準答案（`spec/vectors/`），兩份的差異會在測試時出現。

- 沒有執行期的套件。開發用的只有 TypeScript 和 `@types/node`，版本和 `web/` 的相同
- 不引用 `web/`、`worker/`，也不引用這個程式庫的其他 TypeScript
- 不做 I/O：雜湊用 WebCrypto（瀏覽器、Node、Workers 都有）；匿名編號要的 Poseidon2 由呼叫的人傳進來（`scoped-id.ts` 的 `Hash2`），這裡不帶證明引擎

## 內容

| 檔案 | 規格 | 內容 |
|---|---|---|
| `record-rules.ts` | `spec/record-rules.md` | 紀錄規則，一個不保管任何東西的函式 `applyRecord`：給它一筆紀錄、這張卡片之前的狀態、證明紀錄裡最晚的有效日期、這個題目有沒有用過、這筆紀錄的樹根對到的清冊日期，它回結果（有效或無效、代碼、每個平台的種類）和這張卡片之後的狀態。它不知道狀態存在哪裡。裝置在簽章之前只算檢查 5（`applyList`，`applyRecord` 的後半段）。另有規則的版本號（`RULES_VERSION`）、規則產生不出來的狀態（`possibleSlot`、`possibleLastCardProof`）、更換的次數上限 |
| `platforms.ts` | `spec/scope.md`「Platforms」 | 每份證明紀錄的平台表（`platformsOf`）：平台代號、顯示名稱、帳號名稱的格式，和 Go 的 `verifier/scope.go` 的 `Platforms` 相同。紀錄規則收的平台表就是這種列（`PlatformRow`）；後端和從第 1 筆重算的人傳這裡的表，裝置傳後端 `config` 給它的表 |
| `rules-memory.ts` | `spec/record-rules.md` | `MemoryRules`：把狀態放在記憶體裡、照順序一筆一筆呼叫 `applyRecord`，就是從第 1 筆重算整份證明紀錄的寫法。它只保管每張卡片的狀態、每張卡片的順序號碼（第一筆有效紀錄時給，之後不變；不是卡片的狀態）、證明紀錄裡最晚的有效日期、用過的題目；判斷全部在 `applyRecord` |
| `scope.ts` | `spec/scope.md` | 每份證明紀錄的場合字串（公開的證明紀錄、測試的證明紀錄），寫死在這裡，不從後端或網址來（ADR-0016） |
| `like-scope.ts` | `spec/scope.md`「Like scopes」 | 水啦場合字串（ADR-0042）：每張卡面一個，正式的水啦紀錄和測試的水啦紀錄各一種名字（`likeScopeOf`）；卡面代號的格式（`isFaceId`：1 到 11 個字元的小寫英文字母、數字、連字號，頭尾是字母或數字）；`likeScopeFace` 讀一個字串是不是某一種水啦紀錄的水啦場合字串、是哪張卡面。證明紀錄不收水啦場合字串（`scope.ts` 的 `lookupScope`） |
| `username-format.ts` | `spec/scope.md`「Platforms」 | 帳號名稱的格式 `[…]{m,n}`，自己逐字解析，不交給正規表示式引擎；平台代號；裝置不認得的平台上帳號最低限度的檢查 |
| `declaration-code.ts` | `spec/declaration-code.md` | 整份帳號清單的原文和宣告碼 |
| `scoped-id.ts` | `spec/scoped-id.md` | 匿名編號、它的文字寫法和 10 個字元的短編號 |
| `challenge.ts` | `spec/challenge.md` | 題目的唯一寫法、它的日期、`current_time`；裝置收到題目時的檢查（`checkChallenge`） |
| `record.ts` | `spec/record.md` | 紀錄：每個欄位的格式（`fieldsProblem`、`accountsProblem`、`decodeProof`）、照樣板寫出紀錄檔的那一行（`recordLine`）、紀錄雜湊（`recordHash`）、指紋的下一步（`nextFingerprint`）、讀一行（`readRecordLine`：解析、檢查每個值、照樣板重寫一次比對位元組）；紀錄目錄的切法（`LINES_PER_FILE`）、紀錄檔和雜湊清單的檔名（`proofLogFileName`、`hashListName`）、雜湊清單的寫法（`hashList`）；指紋檔的檔名和一行的寫法（`FINGERPRINT_FILE_NAME`、`fingerprintLine`）。後端寫入一筆、把寫滿的紀錄檔搬到 R2、每天公布時用它 |
| `like.ts` | `spec/like.md` | 水啦：水啦碼和它的原文（`likeCode`、`likePreimage`）、照樣板寫出水啦紀錄的一行（`likeLine`）、讀一行（`readLikeLine`：解析、檢查每個值、照樣板重寫一次比對位元組）；一行有效或無效、無效時的代碼（`likeProblem`，一個不保管任何東西的函式：證明驗不驗得過、樹根對到的清冊日期由呼叫的人給，它不驗證證明）；把收到的排成水啦紀錄的順序（`inLikeLogOrder`：照匿名編號，同一個匿名編號的幾行照收到的先後）、讀一份水啦紀錄檔的位元組（`readLikeLogFile`，回每一行，或第一個不對的行號和代碼 `line`、`order`）、每 1,000 行切成一個檔並算出每個檔的 SHA-256（`likeLogFiles`）；一張卡面公布的目錄裡的檔是不是照規格切的（`isLikeLogDirectory`）；重算（`countLikes`：給每一行的匿名編號、日期、有效或無效，和一個日期，算出喊過的匿名編號數、最近 30 天內喊過的匿名編號數，不讀卡面的清單）、照樣板寫出數字檔 `likes.json`（`likeCountsFile`）。後端之後收水啦、每天公布水啦紀錄和數字時會用它；現在還沒有程式引用它 |
| `card-state-file.ts` | `spec/record-rules.md`「The card state file」 | 卡片狀態檔：`cardStateFile` 收每張有過有效紀錄的卡片（狀態和它最後一筆有效紀錄的序號），照樣板寫出整個檔，卡片自己排序、初始狀態的名額不列；`readCardStateFile` 讀一個檔的位元組（`Uint8Array`，下載到什麼就給什麼，不先解碼：解碼會把位元組順序記號吃掉、把不是 UTF-8 的位元組換掉），每一列解析、檢查每個值、照樣板重寫一次比對，再檢查列的順序，回每一列，或第一個不對的行號和代碼（`line`、`order`）。`cardStateFile` 回的是字串，每個字都是 ASCII，檔案的位元組就是它的 UTF-8。只檢查每個值各自的格式，不判斷這一列是不是規則留得下來的狀態：這個檔是拿來讓人比出存錯的狀態的。`cardStateFileWriter` 是一次寫一列的寫法：卡片要照檔的順序給，每一列寫的時候檢查格式、而且卡片比上一列大，接起來和 `cardStateFile` 寫出的位元組相同。後端每天寫這個檔時用它，一邊讀卡片狀態表的複本一邊寫（`worker/README.md`「每天換日公布證明紀錄」）；`cardStateFile` 留著當逐位元組的對照 |
| `declaration-summary.ts` | `spec/declaration-summary.md` | 宣告總覽：`summaryCards` 收有效紀錄（照序號，每一筆帶紀錄規則給的每個平台的種類和清單上那個平台的帳號），攤成每張卡片的歷史：第一筆有效紀錄的日期、上次過卡日、每個平台宣告過的帳號和起訖日期；卡片照第一筆有效紀錄的順序。它不重做規則的判斷，只照種類開、關每一段；規則給不出的組合（`first` 之前已經有帳號、沒有宣告著的帳號卻 `withdraw`、`refresh` 的帳號和宣告著的不同）丟錯。`declarationSummaryWriter` 一次寫一列，每一列寫的時候檢查每個值的格式（不判斷是不是規則留得下來的歷史），沒有段的平台不寫、平台照代號排；`declarationSummary` 一次寫整個檔。後端每天寫這個檔時用它，從衍生表讀（`worker/README.md`「每天換日公布證明紀錄」） |
| `min-app.ts` | `spec/min-app.md` | 最低版本：app 怎麼讀 `config` 的 `min_app`，這一版照常過卡、先提醒從哪天起不能過卡、還是停下來。網頁版不讀它；後端（`worker/`）的測試拿它讀自己送出的值 |
| `counts.ts` | `spec/counts.md` | 使用統計的表（頁面、步驟、停下來的原因、動作、花了多久的分級、瀏覽器和作業系統的大類，各適用哪些客戶端）、毫秒數換成分級的 `tookOf`，和唯一的讀法 `readCount`：一筆使用統計收下（照表重新組出來的那一筆）或整筆丟掉。後端拿它讀收到的，過卡的頁面的測試拿它讀自己送出的 |
| `families.ts` | `spec/counts.md`「Browsers」「Operating systems」 | 從 `User-Agent` 認出瀏覽器和作業系統的大類（`familiesOf`）和瀏覽器的主要版本（`browserOf`）。過卡的頁面和訪客頁面的使用統計、回饋的表單頁都用它；它也是 `worker/site/count.js`、`worker/site/feedback.js` 的一部分，所以只引用型別 |
| `versions.ts` | `spec/counts.md`「A version number」 | 從 `User-Agent` 讀瀏覽器和作業系統的版本（`versionsOf`），只在 `User-Agent` 寫的是真的版本時才給。過卡的頁面的使用統計和回饋的表單頁都用它；它也是 `worker/site/feedback.js` 的一部分。測試在 `web/test/counts.test.ts` |
| `date.ts` | | 日期換成天數、台灣的日期（UTC+8，不看裝置的時區） |
| `base32.ts` | | 題目和匿名編號用的 base32，只認一種寫法 |
| `field.ts` | `spec/scoped-id.md`、`spec/proof-verification.md` | BN254 的模數、公開輸入的 32 個位元組、31 個位元組打包成一個值 |
| `bytes.ts` | | 共用的位元組和整數小工具、SHA-256。不對應哪一份 `spec/`：上面幾個檔用到其中一部分，`wipe`、`equalBytes`、`concatBytes` 等只有 `web/` 用。從 `web/` 整個檔一起搬過來，是為了不留兩份 |

## 怎麼引用

這個目錄是根目錄 pnpm workspace 的一員（`pnpm-workspace.yaml`），套件名稱 `iamreal-protocol`。要用它的目錄在 `package.json` 的 `dependencies` 寫 `"iamreal-protocol": "workspace:*"`，照檔名引用：

```ts
import { scopeOf } from "iamreal-protocol/scope.ts";
```

引用的是原始的 `.ts` 檔，沒有建置的步驟。

## 怎麼單獨執行

需要 Node 22（22.6 以上）、pnpm 10。在根目錄裝一次套件：

```
pnpm install --frozen-lockfile
cd protocol
pnpm typecheck
pnpm test
```

`pnpm test` 讀 `spec/vectors/` 的標準答案，不複製。`test/spec.test.ts`：

- `challenge.json`：題目的唯一寫法、日期、`current_time` 和它的公開輸入、亂數的位元組；`device` 的每一案（裝置的時鐘換成台灣的日期、收不收和原因代碼）
- `scope.json`：兩個場合字串和打包值；每份證明紀錄的平台表（`platformsOf`）和標準答案、`spec/scope.md` 的表相同（代號、顯示名稱、格式）；平台代號；帳號名稱照它的平台的格式（格式字串從 `spec/scope.md` 的平台表讀出來，交給 `username-format.ts` 自己解析，和標準答案逐案相同；格式字串不是那一種寫法時讀不懂）
- `declaration-code.json`：整份清單的原文、SHA-256、宣告碼、打包值
- `scoped-id.json`：匿名編號的文字寫法、短編號 10 個字元、讀不懂的寫法
- `counts.json`（`test/counts.test.ts`）：表和這裡寫的逐項相同；每一案收下或丟掉和標準答案相同；`spec/counts.md` 每一張表列的代碼、適用的客戶端、順序和這裡的相同。標準答案由 `test/generate/counts.ts` 寫出（在 `protocol/` 跑 `node --experimental-strip-types test/generate/counts.ts`）：表從 `src/counts.ts` 來，每一案收不收是手寫的，和 `src/counts.ts` 讀出來的不同就不寫檔
- `min-app.json`：每個案例的 `config`、平台、app 自己的版本、裝置時鐘的時間，讀出來的結果（照常、照常但先提醒起算日、停下來、讀不懂）和標準答案相同。這份標準答案由 `test/generate/min-app.ts` 寫出（在 `protocol/` 跑 `node --experimental-strip-types test/generate/min-app.ts`）：每一案的結果手寫在裡面，寫檔前先用 `src/min-app.ts` 讀一次，有一案不同就不寫

`test/record-rules.test.ts`：

- `record-rules.json`：每個案例的事件照順序餵給 `MemoryRules`，每一筆的結果（有效時每個平台的種類，無效時的代碼）和標準答案相同；無效的紀錄之後，那張卡片的狀態和證明紀錄裡最晚的有效日期都沒變；最後的現況（每張卡片的清單、`last_card_proof`、每個名額的三個項目，和每個帳號底下的卡片）和標準答案的 `state` 完全相同，每張卡片的順序號碼和 `ordinals` 相同；規則產生得出來的每個狀態，裝置都讀得懂
- 規則的版本號：`RULES_VERSION` 等於 `spec/record-rules.md` 寫的那一版，也等於 `record-rules.json` 的 `rules_version`。Go 的 `prooflog/version_test.go` 拿 `prooflog.RulesVersion` 比同樣兩個地方
- `applyRecord` 本身：五個檢查的先後、檢查 3 和檢查 4 的邊界、無效的紀錄原樣交回收到的狀態、同樣的輸入算兩次結果相同而且輸入沒被改、狀態裡沒有的平台當成空的名額；清單裡有平台表以外的平台、同一個平台兩次、沒照平台排序、帳號不合它那個平台的格式，都在檢查 1 之前就是錯誤，不給代碼；一份清單錯了好幾處時，丟的是和 Go 的 `prooflog/` 相同的那一種
- `applyList`：事件規則在一個名額上的每一種情況和之後的名額、被擋的平台、同一天換帳號也是更換、規則不數一天幾筆

`test/record.test.ts`：

- `record.json`：兩份證明紀錄的每一筆紀錄，清單的寫法、紀錄檔的那一行、紀錄雜湊、加上它之後的指紋都和標準答案相同；每一行格式正確的都讀得出來，重寫一次位元組相同；71 種格式不對的行都讀不出來。`generated_proof_log` 的五個紀錄目錄（0、1、1,000、1,001、2,001 筆）：每個紀錄檔和每份雜湊清單的檔名、行數、第一行和最後一行、SHA-256 都和標準答案相同；兩份三筆的證明紀錄的雜湊清單（`hash_list`）也是。指紋檔的一行（`fingerprintLine`）：五個紀錄目錄的 `fingerprint_file` 和 `fingerprint_files` 裡每一份合格的指紋檔，每一行從日期、筆數、指紋重寫出來位元組相同。紀錄檔成立或不成立的案例和不合格的指紋檔（`files`、`fingerprint_files` 的其餘案例）這裡沒有讀：後端只寫指紋檔、不讀它，也不照「Check a file」檢查整份紀錄檔（它重建衍生表時會把寫滿的檔整個讀回來，核對的是 SHA-256 和行數，再一行一行讀）；檢查這些的是 Go 的 `iamreal-verify`

`test/like.test.ts`：

- `scope.json` 的 `faces`、`like_scopes`：卡面的代號合不合格式，合格的在兩種水啦紀錄下都有 31 個位元組的水啦場合字串，11 個字元的代號在測試的名字下剛好 31 個位元組、沒有補底線；每個字串是不是該案那一種水啦紀錄的水啦場合字串、是哪張卡面、打包值，都和標準答案相同；`like_scopes` 裡收下的每個水啦場合字串，兩份證明紀錄都不收；`scopes` 裡的水啦場合字串在標準答案裡都標成不收（`test/spec.test.ts` 對 `scopes` 的每一案呼叫 `lookupScope`）；`spec/scope.md` 寫出來的兩個字串和代號的格式和這裡的相同
- `like.json`：每一個水啦碼的原文、SHA-256、水啦碼、打包值；只差卡面、只差題目、只差測試或正式的三案各自得到不同的水啦碼；同一個場合字串和題目算出的宣告碼和水啦碼不同；`spec/like.md` 的例子就是第一案。每一行格式正確的都讀得出來，重寫一次位元組相同；32 種格式不對的行都讀不出來。`verification` 的每一行，有效或無效、無效時的代碼，都和標準答案相同。`like_logs` 的每一份水啦紀錄：收到的排出來的順序、水啦紀錄檔的位元組、每個檔的檔名、行數、SHA-256、`counts` 每個日期的兩個數字，都和標準答案相同（倒著給也一樣）；第一份裡有一張卡片只在 30 天之前喊過、有一張 30 天前後都喊過。`generated_like_log` 的 2,001 行切成三個檔，每個檔的 SHA-256、兩個數字、數字檔都和標準答案相同。`like_counts_files` 的每一份數字檔，從它列的水啦紀錄和日期寫出來的位元組和標準答案相同，沒有任何一行的水啦紀錄不列。其中一份的兩張卡面照場合字串排的順序和照代號排的不同。`directories` 的每一個目錄成立或不成立都和標準答案相同。`files` 的每一個檔成立或不成立、不成立時的行號和代碼，都和標準答案相同（讀的是位元組；前面多一個位元組順序記號的檔和不是 UTF-8 的檔在標準答案裡寫成 `content_hex`）
- 場合字串不是水啦場合字串的水啦紀錄，任何一行都讀不出來
- 重算的邊界：題目的日期是重算日期往前第 29 天的算最近、第 30 天的不算；重算日期之後的日期也算
- 寫不出來的數字檔：不是日期、不是這一種水啦紀錄的水啦場合字串、水啦紀錄沒照場合字串排或重複、沒有任何一行的水啦紀錄、最近的比喊過的多、喊過的比行數多、檔案的數目或檔名和行數對不上
- `device-core/` 的測試讀的是和這裡同一份 `faces`、`like_scopes`、`like.json` 的 `codes`、`declaration_codes`，用來檢查水啦場合字串和水啦碼（`device-core/checks/tests/like.rs`）。Go 還沒有實作水啦，還留著每月票選的選票（`verifier/`、`prooflog/`、`cmd/iamreal-verify/`），測試讀 `verifier/testdata/retired/` 裡那一份已經從 `spec/vectors/` 拿掉的標準答案，改成水啦時一起刪掉
- 標準答案由 `test/generate/like.ts` 寫出（在 `protocol/` 跑 `node --experimental-strip-types test/generate/like.ts`），它也寫 `scope.json` 裡卡面的代號和水啦場合字串的案例。每一案收不收、原因、每一行有效或無效、水啦紀錄檔的順序、每個日期的兩個數字是手寫的，寫檔前用 `src/` 算一次，有一案不同就不寫；雜湊、水啦碼和每一行是算出來的。`like-inputs.json`（簽過水啦場合字串和水啦碼的測試卡片，給裝置算真的證明）由 `web/test/generate/like-inputs.ts` 寫出

`test/card-state-file.test.ts`：

- `card-state-file.json`：每個合格的檔，從狀態寫出來的位元組和標準答案相同（卡片倒著給、多帶初始狀態的名額也一樣；`cardStateFileWriter` 照檔的順序一次寫一列也一樣，格式錯、順序錯、同一張卡片兩次會丟錯），讀進來的每一列和標準答案相同；84 個不合格的檔都讀不出來，行號和代碼和標準答案相同（讀的是位元組；不是 UTF-8 的檔在標準答案裡寫成 `content_hex`）；前面多一個位元組順序記號的檔讀不出來；`rules_version` 等於 `record-rules.json` 的和 `RULES_VERSION`；接著 `record-rules.json` 某個案例的檔，拿那個案例最後的現況去掉初始狀態的名額、加上每張卡片最後一筆有效紀錄的序號，就是這個檔的卡片。`comparisons`（獨立驗證的人怎麼逐張比）這裡不讀：比對在 Go 的獨立驗證指令
- 寫不出來的：沒有有效紀錄的卡片、同一張卡片兩次、不是這份證明紀錄的場合字串或平台、不合格式的帳號、序號和次數不是整數、日期不在寫得出來的年份

另外測台灣的日期（`test/spec.test.ts`）和規則產生不出來的狀態（`test/record-rules.test.ts`）。

`test/declaration-summary.test.ts`：

- `declaration-summary.json`：每一份宣告總覽，拿它指的 `record-rules.json` 那個案例的前 `count` 筆事件和標準答案裡的結果（只取有效的，不重算規則），寫出來的位元組和標準答案相同，一次寫一列也一樣；`cards` 就是檔的每一列；`rules_version` 等於 `record-rules.json` 的和 `RULES_VERSION`；標準答案涵蓋兩份證明紀錄、空的證明紀錄、四種種類和無效的紀錄。標準答案由 `test/generate/declaration-summary.ts` 寫出（在 `protocol/` 跑 `node --experimental-strip-types test/generate/declaration-summary.ts`）：每一份手寫在裡面，寫檔前用 `src/declaration-summary.ts` 從案例算一次，有一份不同就不寫
- 寫不出來的：不是唯一寫法的匿名編號、不在寫得出來的年份的日期、不是這份證明紀錄的平台、不合格式的帳號；規則給不出的種類組合丟錯

`test/generate/card-channel.ts` 寫出 `spec/vectors/card-channel.json`（`spec/card-channel.md`，在 `protocol/` 跑 `node --experimental-strip-types test/generate/card-channel.ts`）。讀它的是 `android/`、`ios/` 的測試，`src/` 裡沒有對應的程式。
