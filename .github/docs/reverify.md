## 每天的獨立驗證（#421）

`workflows/reverify.yml` 是 ADR-0025 說的維護者每天的獨立驗證，測試的證明紀錄也跑一份（ADR-0028）。它和任何人自己做的獨立驗證是同一支指令、同一份公開的檔：建置這個程式庫的 `iamreal-verify`（[`cmd/iamreal-verify/README.md`](../../cmd/iamreal-verify/README.md)），用 `@aztec-foundation/bb.js` 6.0.0 附的原生 `bb`（先核對 SHA-256），由同目錄的 [`workflows/reverify.sh`](../workflows/reverify.sh) 對公開的網址跑一次：

```
iamreal-verify -bb <bb> -crs <通用參數目錄> -proof-log test -data https://test-data.iamreal.tw/
```

**它做什麼。** `iamreal-verify` 預設的讀法一次做完 ADR-0025 的四件事，再比一份宣告總覽：

| ADR-0025 的 | 這一次跑做的 |
|---|---|
| 新增的紀錄 | 每一筆從第 1 筆起檢查寫法、驗證證明、套用紀錄規則；算出來的指紋和雜湊清單，和公布的 `fingerprints.jsonl`、`hashes/` 核對 |
| 新增的清冊 | 清冊存檔的每一份清冊重新驗章、建樹，重建索引，和 `crl/index.jsonl` 逐行比 |
| 舊的紀錄檔 | 每一檔每次都重新下載、重算，和公布的雜湊清單、指紋檔核對。沒有進度檔，所以比的不是「自己記著的那一檔結尾的指紋」：紀錄檔、雜湊清單、指紋檔三樣一起被改成彼此一致的另一份，這裡看不出來，要靠另一個地方抄的指紋檔（ADR-0027，[#35](https://github.com/iamreal-tw/iamreal/issues/35)） |
| 卡片狀態檔 | 指紋檔最後一行那天的 `card-state/<日期>.jsonl`，和從證明紀錄算出來的逐張比 |
| （ADR-0025 沒有這一項）宣告總覽 | 指紋檔最後一行那天的 `summary/<日期>.jsonl` 和 `summary/latest.jsonl`，各自和從證明紀錄寫出的宣告總覽逐行比（[#666](https://github.com/iamreal-tw/iamreal/issues/666)）。那一天沒有宣告總覽時不比，不算沒有通過：後端寫不成宣告總覽時，照樣公布指紋檔當天的那一行（`spec/declaration-summary.md`） |

- **每次從第 1 筆整份獨立驗證，沒有進度檔，也不碰快取**（[#413](https://github.com/iamreal-tw/iamreal/issues/413)）。驗一筆約 12 ms（[#16](https://github.com/iamreal-tw/iamreal/issues/16)），十萬筆約 20 分鐘。
- **執行紀錄裡看得到的**：`iamreal-verify` 在標準錯誤印的每一行（讀哪個網址、公布了幾筆、每一份清冊、雜湊清單、指紋檔、卡片狀態檔、宣告總覽的結果，和每一個問題）；標準輸出的前三行（證明紀錄成立時是成立、筆數、指紋；不成立時只有一行，寫壞在第幾行、哪一個代碼）和每一筆無效的紀錄（第幾筆、哪一個代碼）。每一筆有效的紀錄和每張卡片的現況不印：它們在公開的證明紀錄裡，印出來只會讓執行紀錄跟著筆數變長。最後一行是結果和這一次跑了幾秒：

  ```
  reverify: the test proof log at https://test-data.iamreal.tw/ passed: exit code 0, 75 seconds
  ```

- **什麼時候跑**：排程是 UTC 16:30，台灣時間 00:30。後端在台灣的日期換了之後公布那一天的指紋（[每天換日公布證明紀錄](../../worker/docs/submit-record.md#每天換日公布證明紀錄)）。獨立驗證比公布早跑到時，核對到前一天那一行為止，照樣有結果。GitHub 的排程在尖峰時會延後；公開的程式庫 60 天沒有活動，排程會被停掉（[schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)），要到 Actions 的頁面重新打開。排程只在 `main` 上的那一份工作流程檔跑。手動觸發：Actions 頁面的「Run workflow」，或 `gh workflow run reverify.yml`。
- **它拿不到什麼**：沒有任何 secret，`GITHUB_TOKEN` 只能讀，沒有快取。它停不了過卡，也改不了後端的任何東西（ADR-0025：停止收過卡由維護者手動做）。套件只裝 `web/` 的（`bb` 在那裡），不跑安裝腳本、不讀 `.pnpmfile.cjs`、只從 npm 的 registry 裝。兩個工作整個寫死在 `worker/test/workflows.ts`（`REVERIFY_JOBS`），觸發的方式、網址、少了核對 `bb`、多了任何一步，規則都擋；`reverify.sh` 的測試在 `workflows.test.ts`，把 `iamreal-verify` 換成一個照樣印字、照樣回結束碼的替身。

**沒過時。** 結束碼不是 0，工作就失敗。照 `reverify.sh` 印的最後一行分：

| 最後一行 | 結束碼 | 維護者做什麼 |
|---|---|---|
| `passed` | 0 | 有重複亂數的提醒時，照下方步驟查 |
| `DID NOT PASS` | 1 | 往上看是哪一筆、哪一項，照下一張表 |
| `could not be checked` | 2 | 下載不到檔這一類：不算沒有通過（ADR-0025），下一次排程會從頭再做一次；連著幾天都這樣才要查 |
| `did not run to its end` | 其他 | `iamreal-verify` 沒跑完（被停掉、超過工作的上限）：對證明紀錄什麼都還不知道，手動再觸發一次 |

工作在 `reverify.sh` 之前就失敗（裝套件、`bb` 的 SHA-256 不對、編不過）時沒有這一行，那是工作流程自己的問題，和證明紀錄無關。

**收到重複亂數的提醒時。** 獨立驗證通過、但執行紀錄裡有 `warning: repeated proof randomness` 時，驗證步驟仍會印出 `passed: exit code 0`。接下來的 `Notify maintainer of repeated proof randomness` 步驟會讓工作失敗，透過既有的 GitHub 通知信提醒維護者。收信設定見[通知信寄給誰](outside-check.md#通知信寄給誰)。

照提醒列出的紀錄序號，在同一場合內比對匿名編號。若只涉及一張卡片，先查重複是否集中在該卡片的幾筆紀錄。若涉及多張卡片，優先查算證明的軟體及受影響的版本。不同場合的匿名編號無法用來判定是否為同一張卡片。單憑這個提醒不停止收過卡。若驗證步驟本身回報 `DID NOT PASS`，照下表處理。

`DID NOT PASS` 時，照 ADR-0025「沒有通過時」的表：

| 執行紀錄裡看到的 | ADR-0025 的哪一種 | 處理 |
|---|---|---|
| `<第幾筆> invalid <代碼>` | 新增的紀錄裡有一筆無效 | 停止收過卡，查原因 |
| `card-state/<日期>.jsonl: card … is different`、`… is missing`、卡片狀態檔壞掉（`line`、`order`） | 卡片狀態檔和重算的不同 | 停止收過卡，查原因 |
| `summary/<日期>.jsonl: line … differs from the summary of the proof log`、`summary/latest.jsonl: line … differs …` | ADR-0025 的表沒有這一種 | 不停止收過卡：紀錄規則不讀宣告總覽，證明紀錄和每張卡片的狀態也不受它影響。但後端是從[頁面用的衍生表](../../worker/docs/pages-and-files.md#頁面用的衍生表)寫出宣告總覽的，所以先拿那張卡片的島民證明頁和證明紀錄比，看頁面上的宣告是不是也錯了；再照印出的行號和兩邊的那一行查後端寫宣告總覽的程式，修好之後開公開的 issue |
| `fingerprints.jsonl` 或 `hashes/` 的某一行、某一份和重算的不同 | 公布的指紋或雜湊清單和重算的不同 | 停止收過卡，查原因 |
| `log file: broken at line …`（紀錄檔少了、切法不對、某一行壞掉） | 紀錄檔本身變了 | 先停止收過卡。沒有進度檔，這一次跑分不出是舊的紀錄檔被動過（ADR-0025：不停止收過卡，從備份換回那一檔）還是後端寫出了壞的紀錄；拿備份或另一份抄本（ADR-0033）比過、確定只是舊檔被動過，才照那一列處理 |
| `CRL archive: …`（索引和清冊檔不同） | ADR-0025 的表沒有這一種 | 查清冊鏡像；結果照重建的索引算，所以紀錄有沒有因此無效，看上面幾列 |

每一次都開一張公開的 issue：第幾筆、哪個代碼、原因、怎麼修的。**測試的證明紀錄沒通過時**只要維護者知道，不停收過卡、不開公開的 issue（ADR-0028）；現在跑的只有這一份。

工作失敗時，維護者收到的是 GitHub 的通知信，和[從外面定時檢查](outside-check.md#從外面定時檢查53)走同一個管道（[#53](https://github.com/iamreal-tw/iamreal/issues/53)、#413「通知」）。信寄給誰、合併之後要把這個工作流程停用再啟用一次，見[通知信寄給誰](outside-check.md#通知信寄給誰)。

**一次超過一小時，就開票做進度檔。** 最後一行印秒數，超過 3,600 秒時再多印一行提醒。

**清冊不再是主因，改看紀錄筆數。** 驗一筆約 12 ms（[#16](https://github.com/iamreal-tw/iamreal/issues/16)），約 30 萬筆一小時。清冊存檔只會變多：內政部每把發證金鑰一天簽 4 份，一天多 8 份、約 103 MB；但獨立驗證從網址讀時，每把金鑰只下載第一份整份，之後的每一份只下載它的清冊差異檔，另外用 `HEAD` 問原檔在不在、長度對不對（[`cmd/iamreal-verify/README.md`](../../cmd/iamreal-verify/README.md)「下載」，#546），所以清冊多了，下載量幾乎不變。2026-11-28 在一台 M1 Max 上照這個工作的做法對測試網站跑了一次（0 筆紀錄、68 份清冊，整份共 875 MB）：54.1 秒、下載 165.5 MB、記憶體最高 378 MB；接著用全部下載整份的指令跑同一份是 82.2 秒，輸出相同。165.5 MB 裡 139.6 MB 是鏡像第一版做出來的 23 個大差異檔（[#551](https://github.com/iamreal-tw/iamreal/pull/551) 修了，已經寫出去的要刪掉重做，[清冊差異檔量到的](../../worker/docs/schedule.md#清冊差異檔量到的)），差異檔都小時約 26 MB。清冊剩下的時間是重建索引：每把金鑰的第一份共約 17 秒，之後每一份約 0.33 秒（2026-11-26 量的；`crl/README.md`「重用雜湊」），一天多約 3 秒、一年約 16 分鐘。所以一次跑多久約是「紀錄筆數 × 12 ms」加上「17 秒 + 清冊份數 × 0.33 秒」：例如清冊存了兩年（約 5,800 份，約 32 分鐘）時，紀錄約 14 萬筆就超過一小時；只看清冊，約 3.7 年後超過。這是推估，GitHub 的 runner 上下載和計算的速度不同，實際的秒數看執行紀錄。改成一份一份處理、重用雜湊之前（[#439](https://github.com/iamreal-tw/iamreal/issues/439)），同一份測試網站的存檔要 573.7 秒，runner 上是 481 秒。超過一小時要做的進度檔，先記的是「驗過的清冊」那一項（ADR-0025 的進度檔本來就有它）。做進度檔時要一起解的：ADR-0025 寫進度檔放 GitHub Actions 的快取，ADR-0029 之後只有 `cache.yml` 能寫快取（[#413](https://github.com/iamreal-tw/iamreal/issues/413)）。工作的上限是 6 小時，GitHub 給一個工作最長的時間。

**正式的證明紀錄**：`production` 這個工作寫好了，讀 `https://data.iamreal.tw/`，但有一行 `if: false`，不跑。正式網站有了之後，刪掉 `reverify.yml` 裡 `production` 底下的 `if: false` 那一行，和 `worker/test/workflows.ts` 的 `REVERIFY_JOBS` 裡 `production` 的 `if: "false"`（兩邊要一致，測試會擋）。
