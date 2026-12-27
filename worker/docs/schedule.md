## 排程做什麼

每分鐘一次的排程只管驗證：[部署後的檢查](proof-verification.md#部署後的檢查)，用容器驗時另外叫醒[一直醒著的驗證實例](proof-verification.md#分代驗證與提早載入金鑰)。其餘每小時一次，現在做的事在 [`src/index.ts`](../src/index.ts) 的 `scheduled` 和 [`src/mirror.ts`](../src/mirror.ts)（照 [`spec/revocation-tree.md`](../../spec/revocation-tree.md)），測試在 [`test/mirror.test.ts`](../test/mirror.test.ts)。清冊鏡像排在使用統計的加總之前，是因為鏡像的一輪從自己開始時算時間（`src/round-budget.ts`）。

- **抓清冊，每一份從送出請求到收完最多等 5 分鐘**：G2 的清冊約 17 MB，每秒 0.5 Mbit 也收得完；排程一次的牆上時間最多 15 分鐘（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「Wall time limits by invocation type」），等回應的時間不算 CPU 時間（同一頁「CPU time」）。
- **請求帶條件**（[#266](https://github.com/iamreal-tw/iamreal/issues/266)）。內政部一天簽 4 份清冊，鏡像一天問 24 次，大約 20 次是同一份。現在兩個網址都給 `ETag`。
- **清冊原檔只建立一次。** 依 ADR-0033 設定的鎖涵蓋 `crl/<SHA-256>.crl`。兩輪同時抓到相同內容時，只有先到的那輪能建立原檔。同一份清冊後來收到不同的 `ETag` 或 `Last-Modified` 時，更新鎖範圍外的 `crl/source/G2` 或 `crl/source/G3`。原檔仍在儲存桶、索引也列為可用時，下次才會用這些值送條件請求。`crl/index.jsonl` 也在鎖範圍外，可以繼續發布新的索引。排查儲存桶拒絕寫入時，找 `crl_mirror` 的 `failed` 事件，原檔寫入失敗的訊息帶有原檔的鍵。
- 補索引到 2.5 分鐘後，這一輪只會完成已經開始的工作，剩餘的舊檔和差異檔留到下一輪。這個門檻沿用第一次部署時保留的牆上時間。Worker 的 CPU 時間看儀表板的 Metrics，排程在每次判斷前做一次 R2 讀取，讓 `Date.now()` 取到 I/O 之後的時間。 [第一次在 Cloudflare 上建樹](#cloudflare-上第一次建樹)
- **樹由誰建，由 [`wrangler.jsonc`](../wrangler.jsonc) 的 `CRL_TREE_BUILDER` 選**：`container` 是 Container，`worker` 是 [Worker 自己的 Durable Object](#在-worker-裡建樹)。兩個網站都用 `worker`。2026-12-28 06:00 那一輪，測試網站在 Cloudflare 上第一次這樣建樹：G2（333,538 把鍵）74.0 秒，G3（187,866 把鍵）42.1 秒，都是第一次就建成，樹根和正式網站的 Container 算的相同（[#2077](https://github.com/iamreal-tw/iamreal/issues/2077)）。Container 留著當退路。
- **一棵樹最多等 4 分鐘，失敗時同一輪再試一次。** 兩條路都是這樣。建樹的容器平常睡著，啟動最多等 120 秒，建樹最多 100 秒。2026-12-26 在測試網站量到從叫醒到載入好金鑰最久約 67 秒（建樹不用載入金鑰）。2026-12-27 01:00 測試網站建 G2 的樹，含啟動 29.1 秒。限 1 vCPU 的 Linux Docker 上，建樹最久 36.1 秒。同一天 00:00 那一輪 G2 沒建成，沒有留下錯誤的文字。從整輪的 108 秒推算，比較像是啟動加建樹超過當時 60 秒的總期限（[#2064](https://github.com/iamreal-tw/iamreal/issues/2064)）。照這些數字，4 分鐘夠啟動和建樹各兩次；第一次把期限用滿時，來不及再試。兩份新清冊都用滿時，加上抓清冊的 5 分鐘是 13 分鐘，在排程的 15 分鐘之內。
- 建樹失敗兩次時，依 `crl_index` 事件的 SHA-256 找原檔。原檔留在 R2，下一輪重試。切換樹算法時，排程從 R2 的原檔重建索引。舊索引的樹根未帶 `tree=poseidon7-tom256` 的 R2 物件中繼資料，鏡像會把那些樹根移出索引後重算。
- **建樹不停收**（[#2076](https://github.com/iamreal-tw/iamreal/issues/2076)）。建樹期間和建樹失敗時都不停收：後端照常用已公布的最新清冊收件，新的樹根進索引、告訴證明紀錄的物件之後才換過去。一直建不成時，已公布的最新清冊超過 3 天後才回 `503 crl_stale`。失敗的那一輪排程以例外結束，在儀表板看得到；是哪一份清冊，看即時輸出裡 `failed` 的 `crl_index` 事件。一直建不成時，[外部檢查](../../.github/docs/outside-check.md)會在索引裡最新的清冊早於昨天時失敗，比停收早。
- 兩輪同時跑時，用 ETag 條件式寫入保護索引。通知 Durable Object 時，由它依序重讀已公布的索引，並以發證金鑰、清冊編號和 SHA-256 記住收件根進到哪裡。延遲通知到達時仍讀到當時的索引。如果已用過的新清冊從索引消失，該代暫停收件，等索引再有同一份或更晚的可用清冊。同號衝突看 `crl_number_conflict` 事件。 [R2 的條件式操作](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations)

**有一種截斷在抓的時候擋不住。** 回應沒有 `Content-Length`（chunked）、連線在最後一塊之前斷掉時，本機的 workerd（1.20261110.1）不回報錯誤，收到的那一段看起來就是完整的回應，會被存起來。它不是內政部簽的清冊，索引裡是不可用的一行。回應有 `Content-Length`、連線提早斷掉時，本機的 workerd 既不報錯也不結束，所以是等到逾時才算失敗。這兩件事在 Cloudflare 上是不是一樣，還沒有在部署的環境看過。

排程寫的紀錄可在儀表板的即時輸出看，沒有開保存。`read_ms` 取決於 Worker 最後一次 I/O 時的時鐘，線上可能偏小。`tree_ms` 是從讀完清冊到拿到樹根的時間，含等候 Container 或 Durable Object。
同一發證者有兩份同號的可用清冊時，在即時輸出找 `crl_number_conflict`，用事件中的清冊編號和 SHA-256 查索引與原檔，照[同一個清冊編號有兩份不同的清冊](../../docs/playbooks/crl-number-conflict.md)處理。

### 在 Worker 裡建樹

`CRL_TREE_BUILDER` 設成 `worker` 時，樹由 [`src/worker-crl-tree.ts`](../src/worker-crl-tree.ts) 的物件建，程式是 `device-core` 編成的 wasm（[`crl-tree-step.rs`](../../device-core/checks/examples/crl-tree-step.rs)），和容器裡的 `iamreal-crl-root` 用同一份建樹的 Rust。

- **自己的 Durable Object**：一次呼叫的 CPU 時間上限是 300 秒，樹不和鏡像的一輪共用。
- **分成 256 棵子樹，一棵一棵算，中間讓出。** 計算時同一個 isolate 不能做別的事。先試過整棵一次算，G3 的樹讓其他請求等了 23 秒。
- **過了期限就停**：物件知道呼叫它的人等到什麼時候，過了就不再算，不會拖到下一輪。
- **一棵樹只開一個 wasm 執行個體**：先試過每棵子樹各開一個，建 G3 時還沒回收的有 58 個，共 68 MiB。一個 isolate 只有 128 MB。
- **換一條路**：改 `CRL_TREE_BUILDER` 再部署。樹根相同，已經有的索引不用重算。

2026-12-27，Apple Silicon，本機的 workerd（1.20261201.1），整個 Worker，2026-12-27 公布的兩份清冊，跑一次排程。樹根都和公布的相同：

| | G2 | G3 |
|---|---|---|
| 樹裡的鍵數 | 334,154 | 187,934 |
| `tree_ms` | 45.4 秒 | 25.6 秒 |

建樹時每 100 ms 問一次 `/api/v1/config`，共 221 次，往返的中位數 244 ms，最久 822 ms。wasm 的記憶體在 Node 裡建 G3 時是 1.2 MiB。

**還沒量的**：Cloudflare 上要多久、用多少記憶體。照[以前在線上建樹](#cloudflare-上第一次建樹)約是本機的 2 倍推算，G2 約 90 秒。第一次就用掉 4 分鐘的一大半時，同一輪來不及再試，等下一輪。設成 `worker` 後看 `crl_index` 的 `tree_ms`。

重跑時先準備一個目錄：兩代各一份 `<SHA-256>.crl`，和有這兩行的 `index.jsonl`，都從公開的資料網域下載。`generated/verifier/` 由 [`scripts/verifier-modules.ts`](../scripts/verifier-modules.ts) 產生。

```sh
IAMREAL_WORKER_VERIFIER=1 IAMREAL_PUBLISHED_CRLS=DIR \
  node --experimental-strip-types --test test/worker-crl-tree-real.test.ts
```

CI 不下載公布的清冊，只跑其餘三項：`crl/testdata/` 的樹根、隨機的鍵和容器裡的 `iamreal-crl-root` 比、停下和順序不對的情況。

### 和 Go 的 `crl/` 逐案比對

[`test/crl-testdata.test.ts`](../test/crl-testdata.test.ts)，在 `pnpm test` 裡。三項：`crl/testdata/` 的自製清冊、`crl/testdata/times/` 的各種時間寫法、拿儲存桶裡的檔跑 Go 的 `iamreal-crl index` 比索引。**第三項要有 `go`，沒有就跳過；前兩項不用。**

2026-11-21 跑的結果（#120 之後，那時是 106 份）：三項都過，共 110 個檔，索引 110 行，沒有一行不同。

### 清冊鏡像量到的

以下為切換到 Container 前的量測。2026-11-20，Apple Silicon。清冊是測試網站 2026-11-19 鏡像下來的兩份（[第一次部署量到的](first-deploy-measurements.md#第一次部署量到的)那兩個 SHA-256），從 `test-data.iamreal.tw` 下載，沒有對內政部送請求。**本機的 workerd 不限 CPU 和記憶體，這些數字只說明量級；Cloudflare 上量到的在 [Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)：30 秒的 CPU 時間不夠建完 G2 的樹，設成 300,000 毫秒之後一輪建四棵樹約 157 秒。**

本機的 workerd（1.20261110.1），整個 Worker，發證金鑰換成內政部的兩把，假的內政部送出那兩份檔，跑一次排程：

| | G2 | G3 |
|---|---|---|
| 大小 | 16,893,934 位元組 | 8,818,913 位元組 |
| 廢止的筆數、樹裡的鍵數 | 341,055 | 178,020 |
| 從儲存桶讀出來、算 SHA-256、讀清冊、驗章、排序 | 200 ms | 113 ms |
| 建樹 | 29.2 秒 | 15.7 秒 |
| Poseidon2 算了幾次 | 833,443 | 434,659 |
| 樹根 | `08aca62b…e1f9` | `04c63283…ffdd` |

- 整次排程 45.4 秒，幾乎都是 Poseidon2：每次約 35 µs，包含 msgpack 的編碼和解碼。`limits.cpu_ms` 設的 300,000 毫秒是這個數字的 6 倍多；沒有設的時候排程約 30 秒被停，比這個數字少。
- 兩個樹根和 Go 的 `iamreal-crl check` 對同一份檔案算的相同。
- 接著再跑一次排程（兩份都已經在索引裡）：48 ms。
- 建樹的時候每 100 ms 對同一個 Worker 送一個請求，共 314 個：往返的中位數 41 ms，第 95 百分位 64 ms，最久 339 ms。沒有鏡像在跑時是 2.6 ms。
- 在 Node 22 裡直接跑同一段程式，Poseidon2 每次約 30 µs，G2 建樹 25.7 秒、G3 13.5 秒。
- 審查後的修正（條件式寫入、每寫一次索引就告訴 Durable Object 一次）之後再跑一次：整次排程 42.5 秒，G2 建樹 27.5 秒、G3 14.4 秒，樹根相同；建樹時的請求往返中位數 38 ms。

記憶體，在 Node 22 裡量（workerd 裡量不到）。G2 那一份，和一份 Go 的 `crl/internal/crltest/makecrl` 做的同樣大小的自製清冊（16,937,158 位元組，342,152 筆），結果相同：

| | JavaScript 的記憶體（`heapUsed`） | `ArrayBuffer` |
|---|---|---|
| 讀完清冊（放掉檔案之前），沒有強制回收時看到的高點 | 25 MB | 30.5 MB：檔案 16.9 MB，加鍵的兩份陣列（排序前、排序後）各 6.5 MB |
| 讀完、檔案放掉、回收之後 | 8.6 MB | 6.5 MB：排序後的鍵 |
| 建完樹、回收之後 | 6 到 10 MB | 6.6 MB |

- 排序當下多一個 1.4 MB 的陣列，沒有取樣到，所以 `ArrayBuffer` 的高點約 32 MB。
- 自製的那一份在 JavaScript 的記憶體限制 24 MB（`--max-old-space-size=24`）下跑得完，樹根和 Go 算的相同。
- WASM 的線性記憶體另計，上限 16 MiB，建樹用到 2.5 MiB 上下（[#26](https://github.com/iamreal-tw/iamreal/issues/26)）。
- 抓和存的那一步，兩份清冊同時在記憶體裡，約 26 MB；補索引時一次只讀一份。兩份都剛好是上限 32 MiB 時，這一步是 64 MiB；沒有 `Content-Length` 的回應在接起來的那一刻多佔一倍。
- 寫一份清冊差異檔時，上一份、這一份、還原出來的一份同時在記憶體裡，加上找相同段落的雜湊表（上一份每 32 個位元組一格，格數取 2 的次方、至少兩倍，兩個 `Int32Array`）：G2 現在約 17 MB，合計約 67 MB；三份都是上限 32 MiB 時約 112 MiB，接近 Worker 的 128 MB。只有內政部簽的可用清冊才做差異檔，所以路上的人送不出這麼大的檔；內政部的清冊長到 25 MB 上下時，要改成不另外配置還原出來的那一份（例如逐段比對這一份），或把鏡像搬出 Worker（ADR-0023）。這是在 Node 裡算的，Cloudflare 上還沒量。

**故意做來拖時間的檔。** 這種檔不需要簽章就會被存下來：內政部的網址是 `http://`，路上的人可以換掉回應；存下來之後，每一個獨立驗證的人都要讀它。[#120](https://github.com/iamreal-tw/iamreal/issues/120) 之前，清冊編號沒有長度上限、延伸欄位沒有個數上限，第二輪審查 2026-11-20 在 Node 裡量到：清冊編號 1 MB 的檔讀一次記憶體的高點多 97 MiB，4 MB 多 339 MiB，32 MiB 多 2.7 GiB；280 萬個清冊層級延伸欄位的檔多 623 MiB；Go 讀 16 MB 的清冊編號要 44.4 秒。現在規格給了上限（[`spec/revocation-tree.md`](../../spec/revocation-tree.md)「Which CRLs」）：清冊編號最多 20 個位元組，超過的先看長度就停，不轉成數字；清冊和每一筆的延伸欄位最多 16 個，超過的只數、不留。

照下載上限 32 MiB（33,554,432 個位元組）之內能造的最壞情況重量，每一種一個檔。檔案由 [`crl/internal/crltest/makelarge`](../../crl/internal/crltest/makelarge) 寫（`go run ./crl/internal/crltest/makelarge -out DIR`），用一把當場產生、沒有人信任的金鑰簽，所以都是 `-not_usable_signature`。量法是 [`test/crl-size.ts`](../test/crl-size.ts)（`node --experimental-strip-types test/crl-size.ts DIR [INDEX]`，不是 `pnpm test` 的一部分）：每個檔一個 Node 的程序，從讀檔前到 `readCrl` 回來，程序的最高常駐記憶體（`maxRSS`）多了多少。

2026-11-21，Node 22.23.4，Apple Silicon（M1 Max），同一份量兩次，數字差不到 10%，表裡是第一次的：

| 檔案 | 大小 | `readCrl` | 記憶體高點多用 | 其中檔案本身 |
|---|---|---|---|---|
| 清冊編號 1,000,000 個位元組 | 1,000,482 | 3 ms | 2.7 MiB | 1.0 MiB |
| 清冊編號 4,000,000 個位元組 | 4,000,482 | 4 ms | 6.4 MiB | 0.7 MiB |
| 清冊編號約 33,553,000 個位元組（上限之內最長） | 33,553,490 | 23 ms | 66.0 MiB | 32.1 MiB |
| 3,050,361 個不同的清冊層級延伸欄位 | 33,554,428 | 113 ms | 68.4 MiB | 32.1 MiB |
| 一筆帶 3,050,356 個不同的延伸欄位 | 33,554,423 | 112 ms | 68.0 MiB | 32.1 MiB |
| 1,677,697 筆廢止（一個位元組的序號，沒有延伸欄位） | 33,554,417 | 147 ms | 68.6 MiB | 32.1 MiB |
| 一筆的序號約 33,553,000 個位元組 | 33,553,505 | 23 ms | 66.0 MiB | 32.2 MiB |
| 發證者名稱約 33,553,000 個位元組 | 33,553,457 | 23 ms | 66.0 MiB | 32.1 MiB |
| 一個延伸欄位的 OID 約 3,355 萬節 | 33,553,505 | 90 ms | 66.1 MiB | 32.1 MiB |
| 16 個延伸欄位，其中 15 個的 OID 各約 224 萬節、只差最後一節 | 33,554,176 | 441 ms | 66.1 MiB | 32.2 MiB |
| 一個清冊延伸欄位，OID 後面 16,776,000 個 NULL（2026-11-26 加量的四個檔，[#410](https://github.com/iamreal-tw/iamreal/issues/410)；不是 DER） | 33,552,489 | 1 ms | 32.5 MiB | 32.2 MiB |
| 一筆廢止，日期後面 16,776,000 個 NULL（不是 DER） | 33,552,501 | 0 ms | 32.4 MiB | 32.1 MiB |
| `tbsCertList` 最後面 16,776,000 個 NULL（不是 DER） | 33,552,471 | 2 ms | 37.1 MiB | 36.8 MiB |
| 1,118,000 筆廢止，每筆一個延伸欄位 | 33,540,477 | 241 ms | 69.0 MiB | 32.1 MiB |
| 對照：線上的 G2（2026-11-21 05 時，340,633 筆，可用） | 16,873,034 | 229 ms | 59.3 MiB | 16.2 MiB |

- 小的檔「其中檔案本身」比檔案小：讀檔用到的是程序原本就有、還沒算進高點的記憶體。
- **記憶體的高點約是檔案的兩倍，不管內容是什麼。** 多出來的那一份是驗章：Node 的 `crypto.subtle.verify` 把要驗的內容複製一份（另外量過：驗一段 32 MiB 的內容，高點多 32.9 MiB），驗完放掉。鍵的陣列（每筆 20 個位元組，排序時再兩份）只在簽章驗得過之後才配置，所以沒有簽章的檔用不到它；上表最後一列可用的 G2 有。上限之內最大的檔，讀的這一步約 66 到 69 MiB，離每個實例的 128 MB（約 122 MiB）有約 50 MiB；實例本身另外用的（JavaScript 的程式、WASM 的 16 MiB 上限）沒有量進來。
- **時間和大小成線性。** 最慢的是 15 個長得幾乎一樣的 OID，0.44 秒（Spec 審查用 16 個各 1.9 MB 的量到 0.58 秒）：找重複的延伸欄位是兩兩比（最多 16 個，120 次），每一對都要比到最後一節，比的位元組總數最多是檔案大小的 15 倍左右。其次是 168 萬筆，0.15 秒。找重複不再用集合，也不替 OID 建字串。
- **其他沒有給上限的，和為什麼不用：** 筆數、序號的長度、發證者名稱的長度、OID 的長度，上表各有一列，都在檔案大小的兩倍之內；序號超過 20 個位元組的先看長度就不讀。巢狀沒有列：讀的程式只走固定的幾層（`CertificateList`、`tbsCertList`、每一筆、延伸欄位），發證者名稱和延伸欄位的內容不往下讀（清冊編號除外，它是一個 INTEGER），所以裡面巢狀再深也只是一段位元組。
- **Go 的 `iamreal-crl index` 對這 10 個檔寫出的索引，和 `test/crl-size.ts` 用 `src/crl-index.ts` 寫的逐位元組相同。** Go 讀完 10 個檔共 1.5 秒，程序的最高常駐記憶體 702 MB：Go 的 `crl.Parse` 把 OID 的每一節存成一個 `int`，每一筆存成一個結構。Go 的程式是獨立驗證的人在自己的電腦上跑的，不在 Worker 裡。
- **數字只說明量級。** 是在 Node 裡量的，不是在 workerd 裡；本機的 workerd 不限記憶體，量不到。workerd 的 `crypto.subtle.verify` 會不會也複製一份沒有查。Cloudflare 上超過記憶體上限時實際會怎樣也沒有試過。
- **這種檔不再讓每一輪停在它。** 它照樣存進儲存桶、照樣有一行（`-not_usable_signature` 或更前面的原因），之後每一輪讀到它的時間和記憶體都在上表之內，排在它後面的檔照常補。索引的那一行不會變長：超過 20 個位元組的清冊編號寫 `-`。

**部署之後要看的**（第一項有答案了，其餘還沒有）：

- Cloudflare 上一次排程真的 CPU 時間：看儀表板的 Metrics。`wrangler tail` 的 `crl_index` 那幾行的 `tree_ms` 在線上不可靠（時鐘在計算時不前進，見「排程做什麼」），不能拿來當建樹的時間。這說的是樹還在 Worker 裡直接建的時候，現在建樹要等 Container 或 Durable Object 回應，時鐘會前進。第一次只知道超過 30 秒；`limits.cpu_ms` 設成 300,000 之後的第一輪約 157 秒，建了四棵樹（[Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)）
- 18 MB（gzip 後 4 MB）的一包上傳得上去、啟動得了
- 編好的 WASM 機器碼算不算進每個實例 128 MB 的記憶體上限。Cloudflare 的文件寫的是「Each isolate can consume up to 128 MB of memory, including the JavaScript heap and WebAssembly allocations」（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)，2026-11-20 讀的），沒有講機器碼
- 第一次排程要補的檔：儲存桶裡從 2026-11-19 起每小時鏡像下來的清冊都還沒有行，有幾份沒有查過。一輪補不完時分幾輪補，補齊之前索引只列一部分

### 清冊差異檔量到的

內政部每把發證金鑰一天簽 4 份，存檔一天多約 103 MB、一年約 37 GB。同一把金鑰相鄰兩份只差幾十到幾百筆，差異檔約幾 KB。2026-11-27 用 zstd 的 `--patch-from` 量了兩對，差異檔約 3 到 6 KB。

量測和差異檔的實作細節可以改在這裡。要改清冊存檔永久保留、差異檔不納入存檔或其他界線，先改 [ADR-0027](../../docs/adr/0027-public-files-on-data-subdomain.md#怎麼判斷一個修改有沒有越線)。

2026-11-28（台灣時間），[#545](https://github.com/iamreal-tw/iamreal/issues/545) 合併、部署到測試網站之後。

**部署後第一輪。** 04:00（台灣）的排程開始補存檔裡已經有的 68 份清冊之間的差異檔，04:11 看到 43 份：G3 的 33 對全部，G2 照新的先補了最新的 10 對，其餘 23 對留給下一輪（時間界線，`src/round-budget.ts`）。下載兩份最新的差異檔：

| 金鑰 | 差異檔 | 大小 | `Cache-Control` | 還原 |
|---|---|---|---|---|
| G3（2026112717 → 2026112723，多 168 筆） | `47c191c8…-a50f5608….patch` | 11,295 | `public, max-age=31536000, immutable` | 用 `src/crl-patch.ts` 和另外寫的 20 行 Python 各還原一次，8,962,944 個位元組，SHA-256 和檔名的後半相同 |
| G2（2026112717 → 2026112723，多 56 筆） | `ec595cbf…-b1015551….patch` | 3,906 | 同上 | 同上，16,823,199 個位元組 |

**第一版找段落的方法在一半的對上做出幾 MB 的差異檔。** 同一輪寫出的 43 份裡，G3 有 17 份超過 1 MB（最大 7,894,659 位元組），G2 有 6 份（最大 16,389,646 位元組，幾乎是整份）。還原都對，只是大。原因：內政部的清冊照序號排，一筆約 49 到 50 個位元組，其中序號以外的 33 個位元組（廢止時間、原因代碼、下一筆的開頭）對同一秒廢止的每一筆都相同，散在整個檔裡（G3 的 2026112723 那一份：180,928 筆照序號排好，其中 112,915 筆的廢止時間和別的某一筆相同）。新加的那一筆剛好有一段和上一份後面某處的這種段落相同時，第一版就從那裡複製，複製只能往前走，中間的整段只好寫入。2026112710 → 2026112717 那一對（G3，多 360 筆，全是新增，順序不變）是 4,467,743 位元組。修正：延伸之後不到 64 個位元組的段落不複製。[`test/crl-patch.test.ts`](../test/crl-patch.test.ts) 有一案照這個樣子做，修正前差異檔 1,096 個位元組，修正後不到 200。

**修正後，同一份存檔的每一對**（本機的 Node 22，從 `test-data.iamreal.tw` 下載全部 68 份，851 MB）：

| 金鑰 | 對數 | 全部還原得出原檔 | 差異檔合計 | 最大 | 最小 | 做一份最久 |
|---|---|---|---|---|---|---|
| G2 | 33 | 是 | 160,945 | 14,447 | 323 | 204 ms |
| G3 | 33 | 是 | 348,881 | 23,491 | 2,765 | 44 ms |

一對多一筆約 65 個位元組（一筆約 50 個位元組加一次複製的 9 個和一次寫入的 5 個）；簽章 256 或 512 個位元組，每一份都要寫入。整份存檔 851 MB，差異檔合計約 510 KB。

**已經寫出去的大差異檔不會自己換掉。** 鏡像只補沒有差異檔的對，名字在就不再寫。那些檔還原得對，只是大；要換成小的，在 Cloudflare 上刪掉測試網站資料儲存桶的 `crl/patches/`，之後的排程會照上面的方法補回來。正式網站還沒有差異檔，不受影響。

**測試網站重做了一次**（2026-11-28，[#545 的留言](https://github.com/iamreal-tw/iamreal/issues/545#issuecomment-7231674004)）：

- 09:25 在儀表板刪了 `iamreal-test-data` 的 `crl/patches/`：68 個物件，全是差異檔，約 140 MB（139,841,560 位元組），其中 23 個超過 1 MB。`crl/index.jsonl` 和 70 份原檔沒動。
- 10:00 的排程補回 59 份，11:00 的補完剩下的 9 份：索引裡每一對相鄰的可用清冊（G2、G3 各 34 對）都有差異檔了。
- 從資料網域下載全部 68 份（帶查詢字串，繞過下面講的快取），用另外寫的 20 行 Python 還原，68 份的 SHA-256 都和檔名的後半相同。每一份也和本機用同一版 `src/crl-patch.ts` 從兩份原檔做出來的逐位元組相同。

| 金鑰 | 對數（2026111917 到 2026112805） | 合計 | 最大 | 最小 |
|---|---|---|---|---|
| G2 | 34 | 161,881 | 14,447 | 323 |
| G3 | 34 | 356,329 | 23,491 | 2,765 |

**刪掉的差異檔，資料網域的快取還會送。** 差異檔和原檔一樣帶 `Cache-Control: public, max-age=31536000, immutable`，資料網域照這個標頭在 Cloudflare 的邊緣留一份。刪掉之後：

- 不帶查詢字串的 `GET` 照樣回 `200` 和舊的內容（`cf-cache-status: HIT`，`age` 約 19,600 秒）。
- `HEAD`、帶查詢字串的 `GET` 回 `404`（`DYNAMIC`、`BYPASS`）。

同一個名字重寫成小的之後，已經在快取裡的那一份大概會一直送到被淘汰。還原照樣對，只是下載的人拿到大的。要讓大家拿到新的，得照網址或前綴清掉 `test-data.iamreal.tw/crl/patches/` 的快取。換掉找段落的方法之後，同一對清冊的差異檔位元組會變，這一步每次都要做。原檔沒有這個問題：同一個名字的內容永遠一樣。

2026-11-28 13:30 清了一次（[#545 的留言](https://github.com/iamreal-tw/iamreal/issues/545#issuecomment-7234737473)）：

- 做法：zone `iamreal.tw` → Caching → Configuration → Custom Purge → URL，貼這 68 個網址。免費方案一次最多 30 個，所以分三次（30、30、8）。
- 清完之後，不帶查詢字串的 `GET` 68 個都是 `MISS`，內容和儲存桶裡的逐位元組相同，合計 518,210 位元組。再要一次是 `HIT`，大小是新的。

### Cloudflare 上第一次建樹

2026-11-20，時間都是 UTC（[#128](https://github.com/iamreal-tw/iamreal/issues/128)）。

- 04:12 部署了會驗章、建樹的鏡像。05:00 的排程在 05:00:25 把 `crl/index.jsonl` 寫成空檔（`200`、0 個位元組），之後索引沒有再變：一行都沒有寫出來。
- Cloudflare 儀表板上 `iamreal-test` 的 Metrics，「Errors by invocation status」：Exceeded CPU Time Limits 1 次，Exceeded Memory、Uncaught Exception、Internal 都是 0。那一次的 CPU 時間約 32 秒，牆上時間約 47 秒，記憶體高點約 50 MB。
- 那時 `wrangler.jsonc` 沒有 `limits`，儀表板上這個 Worker 的 CPU Time Limit 是空的。
- Workers Logs 沒有開，所以看不到 `crl_mirror`、`crl_index` 那幾行。

原因和 Cloudflare 文件寫的對得上的部分：付費方案每次呼叫的 CPU 時間預設 30 秒，用 `limits.cpu_ms` 最多調到 300,000 毫秒（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「CPU time」，2026-11-20 讀的）。G2 那一棵樹在本機要 27 到 29 秒，一份檔要建完樹才有索引的那一行，所以 30 秒內連這一輪抓到的第一份都做不完。

對不上的部分：同一頁的 CPU 表寫間隔一小時以上的排程有 15 分鐘的 CPU 時間；這裡每小時一次的排程是約 32 秒就被停。同一頁另外兩處的 15 分鐘（「Duration」、「Wall time limits by invocation type」）講的是排程一次的牆上時間。

之後的做法：`limits.cpu_ms` 設成 300,000（[設定檔](config-file.md#設定檔)）；一輪補之前留下的檔時，留 2.5 分鐘給最大的一份（[排程做什麼](#排程做什麼)）。

**設了 `limits.cpu_ms` 之後的第一輪**（06:06 部署，07:00 的排程）：

- 索引在 07:01:43 有兩行（這一輪抓到的 G2、G3，清冊編號都是 `2026112010`），07:03:08 有四行（補了之前留下的兩份，編號 `2026112005`）。之後照 2.5 分鐘的界線停下來，剩下的留給後面幾輪。
- 儀表板 Metrics 上那一次：CPU 時間約 157 秒，牆上時間約 176 秒（圖上的數字只到千毫秒），沒有 Exceeded CPU Time Limits。「Errors by invocation status」過去 24 小時的 Exceeded CPU Time Limits 共 2 次，是 05:00 和 06:00 那兩輪，都在這次部署之前。
- 四棵樹（G2、G3 各兩份）約 157 秒，一對約 78 秒，是本機（42 到 45 秒）的不到 2 倍。單獨一棵樹在線上要多久沒有量到。
- 四行的樹根和 Go 的 `iamreal-crl check` 對同一份檔（從 `test-data.iamreal.tw/crl/<sha256>.crl` 下載，SHA-256 和索引的相同）算的相同。

**還沒量的**：每小時的排程拿到的上限是設的 300,000 毫秒，還是那張表寫的 15 分鐘（這一輪用了約 157 秒，兩個都沒碰到）。一輪用掉的 CPU 時間接近 5 分鐘時，另外開票（建樹跨輪接續，或把鏡像搬出 Worker）。

### 內政部看得到什麼

- `User-Agent` 是一般的 `Mozilla/5.0 (compatible)`，不帶專案名稱。
- `If-None-Match` 或 `If-Modified-Since`：值是內政部自己上一次回的 `ETag` 或 `Last-Modified`（[排程做什麼](#排程做什麼)）。
- Cloudflare 會在 Worker 送出的每個請求加上 `CF-Worker` 標頭，值是這個 Worker 所在 zone 的名稱（[Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)），照這份文件會是 `iamreal.tw`；沒有實際看過送到內政部的請求。這一項不是程式決定的；維護者知道並接受，`CONTRIBUTING.md`「工作時對外的請求」把它列為例外。本機的 workerd 會模仿它，值是 Worker 的名稱加 `.example.com`。
