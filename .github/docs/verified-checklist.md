## 主線完整驗證清單（#1597）

這份清單用來審查 [#1596](https://github.com/iamreal-tw/iamreal/issues/1596) 的主線完整驗證。[契約測試](../../worker/test/verified-checklist.test.ts)的假結果不授予發布資格。現有的主線推送仍各自執行，不能把歷來的綠燈拼成一次完整驗證。

### 哪些情況要跑

| 場合 | 判斷方式 |
|---|---|
| PR | 四項必要檢查依 PR 和共同祖先的差異決定。瀏覽器、iOS、Android 完整過卡和電路各有自己的路徑條件。電路命中就獨立冷重建 |
| 合併佇列 | 四項必要檢查看[整組改動](merge-queue.md)，不沿用單張 PR 的判斷 |
| 主線完整驗證 | 固定候選提交 S 的完整 SHA、上一個有效的已驗版本 V 和清單版本。以下各列都要成功，只有電路冷重建有例外 |
| Android、iOS 上傳 | 各自要求同一提交的雙平台 [`full-flow`](full-flow.md)。正式 app 另查[該平台上傳過的測試 app](tested-commit.md)。這些條件只用於 app 上傳 |

### 同一輪、同一提交要核對什麼

[完整驗證清單](../../worker/test/verified-checklist.json) 以工作流程檔名區分同名工作。每個工作名稱要恰好出現一次、結果為成功。陣列列出另須成功的步驟或瀏覽器情境。空陣列仍要求工作成功。少一片、跳過、取消或失敗，彙整成功也不算通過。

| 工作流程 | 要核對的內容 |
|---|---|
| `checks.yml` | `changes`、Go 套件和 Container、TypeScript 全部分片、Android APK 和 JVM，及 `go`、`typescript`、`device-core`、`android` 四項必要結果。完整驗證不依 PR 路徑省略工作 |
| `checks-browser.yml` | `changes` 在主線選出全部測試和截圖，每片都要成功。兩半 UI、端到端、過卡、訪客頁、管理後台、設計師後台、證明紀錄和發行 WASM 檢查各一次。`browser` 彙整並核對全部網站截圖 |
| `checks-ios.yml` | `changes`、`ios-circuits` 核對並備妥電路產物、三個 Mac 建置各自複驗並安裝、模擬器一般測試、Release 建置、正式和測試 app 封存、主線的 app 和兩份封存反向測試、過卡建置、遮罩、首筆送出、Linux 重驗和 `ios` 彙整 |
| `android-flow.yml` | 同一 S 的主線推送，`build-app`、`build-tools`、`part (1)` 到 `part (8)`、`android-flow` 都要成功。彙整還要確認[每一段恰好一次](android-flow.md)。補驗與原始推送分開，補驗不能供 app 的 `full-flow` 採認 |
| `checks-circuits.yml` | 沿用 PR 的冷重建工作。需要時從 S 無快取重建兩代電路與金鑰，核對見證來源並重播標準答案。現有 PR 結果不能代替主線證據 |

**電路何時能省略。** 從 V 之後到 S，沿主線第一父系逐筆和第一個父提交比較，取改動路徑聯集，包括改名兩端、刪除和中途改回的檔。沒有 V、命中 [`CIRCUITS_PATHS`](../circuits-paths.json)、工具或驗證政策改動、無法分類，都要冷重建。只有確定整段都無關才不適用。來源或歷史無法核實就停止採認。

**情境和截圖怎麼數。** 展開 [網站測試指令](../../web/package.json)，按程式入口核對每片，再跨片核對情境。過卡和訪客頁由同一支 `worker-card-proof.ts` 執行，兩者在假結果中各有一項。`screens:web` 依 S 的[截圖清單](../../design/screens/README.md)展開，逐一比對「版本」為「實作版」的所有檔名。這些情境是測試用的明細，現有 Actions 工作名稱本身無法證明每個情境都成功。

票號、填快取、每晚九段回歸、外部監測和部署結果各有用途，都不參與共同判斷。PR、佇列、診斷或不同輪次的結果也不能補件。

第 4 版保留第 3 版的所有工作和情境，包含 `ios-circuits` 與三個安裝電路輸入的步驟。候選的 `typescript` 與 `browser` 另外核對三片分別回報的內容（`Require all three candidate parts`）。從同一次呼叫取得各工作時，先辨識呼叫來源，再按子流程內的工作名稱核對。同名工作的結果不能跨呼叫拼湊。詳見[候選入口](#候選入口1601)。

### 回查累計改動（#1598）

在本庫可信的完整工作樹裡，先更新 `origin/main`。將 V、S 設成完整提交編號。若前一次候選失敗，V 仍取上一次驗證通過的提交。只有從未驗過才以 `-` 代替 V。

```sh
git fetch origin main
bash .github/workflows/changed-paths.sh candidate "$V" "$S"
```

這個入口需要 Python 3 和支援 `--diff-merges=first-parent` 的 Git。讀取本機的 `refs/remotes/origin/main`，不切換工作樹。V 必須在 S 之前，兩者都要在這條第一父系上。S 之後合入的提交不在本輪。淺層複製、歷史不符、缺少提交或比較失敗時，指令以非零狀態結束，不能把沒有輸出當成沒有變更。

成功時標準輸出只有一份 JSON。保留這份結果，核對這輪固定的輸入。

| 欄位 | 意義 |
|---|---|
| `main`、`base`、`sha` | 查詢當時的主線頂端、V（第一次為 `null`）、S |
| `commits` | 從舊到新列出 V 之後到 S 的第一父系提交，含 S。第一次從根提交開始 |
| `paths` | 每次提交相對第一個父提交的差異合在一起，依檔名排序、去重。分支上改了又復原、合入時沒變的檔不計。分兩次合入才改回的檔仍計入 |
| `full`、`cold_rebuild` | 主線一律完整驗證。後者只決定是否另做電路冷重建 |
| `reasons` | 冷重建原因的聯集。首次為 `first`、命中[共用電路清單](../circuits-paths.json)為 `circuit-input`、工具或驗證政策為 `tool-or-policy`，其餘未分類為 `unclassified` |

為了避免新工具被大範圍的路徑規則放過，只有 `worker/admin-ui/`、`worker/src/admin/` 和 `studio/src/` 下的 `.ts`、`.tsx`、`.css` 視為無關，仍先檢查電路清單。其餘無法確認用途的檔案寧可多重建一次。路徑和腳本要取自同一份受審查的版本。改電路清單時，也要核對 `checks-circuits.yml` 的 PR 路徑。

不帶參數的 `changed-paths.sh` 仍依事件判斷 PR 和合併佇列。可在 `worker/` 跑 `node --experimental-strip-types --test --test-concurrency=1 test/verified-range.test.ts`，用暫存 Git 歷史核對候選範圍。

### 改版與重播

改工作集合、分片、必驗情境或條件時，在同一個提交更新清單並遞增 `version`。查歷史提交要用 S 當時的清單、截圖表和當輪 V，不能改套最新版本。可用 `git show "${S}:worker/test/verified-checklist.json"` 讀出當時的清單。查不到或版本不符就無法核對。

在根目錄安裝鎖定的套件後，執行[清單契約和改版重播測試](../../worker/test/verified-checklist.test.ts)。

```sh
cd worker
node --experimental-strip-types --test --test-concurrency=1 test/verified-checklist.test.ts
```

### 候選入口（#1601）

`checks.yml`、`checks-browser.yml`、`checks-ios.yml`、`checks-circuits.yml` 另有 `workflow_call`。四個入口現在都只讀，部署、每晚回歸和 Android 完整過卡的入口照舊。接上父流程前，這些入口不會自行啟動。

- 本庫主線的 `checks-verified.yml` 由 `verified-plan` 固定 S，用 `./.github/workflows/<檔名>` 各呼叫一次，讓父子流程的定義來自同一提交。呼叫工作的 `name` 要等於清單檔名（含 `.yml`），才能依 `<清單檔名> / <工作名>` 核對。呼叫前先核實 S 在主線第一父系上。唯一輸入 `candidate` 是固定的 S，40 位小寫十六進位。子流程取出 S 後核對呼叫來源和 HEAD。只有原有的 PR、佇列、推送與手動入口沿用事件預設的 checkout。
- [可重用流程](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)會收到呼叫者的事件。候選的 `changes` 一律選全部，包含 iOS 反向測試和四組網站截圖。父流程使用自己的固定併行群組。每個子流程按檔名和本次執行編號分組，不會取消父流程或同輪其他檢查。
- 父流程依 V 到 S 的改動決定是否呼叫電路。分類失敗就停止，只有證實無關才略過。呼叫電路的工作及 `checks-circuits.yml` 都指定 `cache-mode: none`。依 [GitHub 快取權限規則](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)，呼叫端限制子流程能要求的存取範圍。兩代金鑰、C++ 見證與標準答案仍用同一套冷重建步驟。
- 父流程在上游失敗後也要核對每個應跑的呼叫。要求工作結果為 `success`，輸出 `passed` 為 `true`，再按 S 的完整驗證清單查同一輪證據。TypeScript 與瀏覽器的三片分別在完成後回報分片內容。彙整按順序核對三個獨立輸出，缺一片或重複都失敗。單一輸出不能授予部署資格。
- 瀏覽器的情境由分片命令、完成步驟和彙整覆蓋。`screens:web` 由同次執行的截圖集合核對。正式入口登記前，`exact`、`latest` 和 Android 補驗查證都不放行。無法核實保存期或索引進度時，不能從查無資料推定可以補驗。這四個子流程都不啟動補驗。契約只允許同一父流程的 `android-flow` 工作在 `needs.verified-plan.outputs.android == 'supplement'` 時，以同一個 `candidate` 呼叫 [Android 補驗](android-flow.md)。

### 唯讀回查（#1599）

在可信的完整工作樹內先更新 `origin/main`。下列查詢各從標準輸入收一份 JSON。用完整的小寫提交編號指定主線上限 `main` 與候選 `sha`。指定版必須位在上限的第一父系上，含上限本身。

```sh
printf '{"main":"%s","sha":"%s"}\n' "$MAIN" "$S" | bash .github/workflows/verified-commit.sh exact
printf '{"main":"%s"}\n' "$MAIN" | bash .github/workflows/verified-commit.sh latest
printf '{"main":"%s","sha":"%s","version":%s}\n' "$MAIN" "$S" "$VERSION" | bash .github/workflows/verified-commit.sh android
```

`exact` 只回答 S。`latest` 從上限依第一父系往回找，完成時間不影響次序。上傳前仍要用 `exact` 重新核對選定的提交。`android` 只供 Android 過卡流程對帳，不能單獨證明網站已驗過。

回應的 `query`、`main`、`sha` 要和查詢對得上。`base` 是當輪固定的 V，`version` 是 S 的清單版本，`cold_rebuild` 指該輪是否需要冷重建。`workflows` 按清單檔名列出各項判定，`sources` 附執行編號、嘗試編號及連結。無法核對時保留未知值，不能用今天的 V 去填。

| `state` | 意義 |
|---|---|
| `unverified` | 沒有完整驗證紀錄 |
| `in_progress` | 還在排隊或執行 |
| `success` | 完整證據核對通過 |
| `failure` | 有實質失敗 |
| `unknown` | 證據不足、互相矛盾或無法查證 |
| `not_applicable` | 只用於有依據免冷重建的電路項目 |

`reason` 供定位問題。指令正常退出只表示有回應。指定版要取得同一個 S 的 `exact` 完整成功結果才能繼續。非零退出、格式不符、查詢失敗或缺證據都要停下，不能自動改用更早的版。

#### 哪些證據可以用

從受審查的工作樹執行[判定程式](../workflows/verified_commit.py)與同版的範圍判定。需有 Git、Python 3、已能讀取本庫 Actions 的 GitHub CLI。程式只用 GET，從 S 讀取清單和截圖表等資料，不切換分支或執行 S 的程式。清單版本和內容摘要一起登記，摘要取 Python 的 `hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()`。每張升版的 PR 都要在同一張 PR 將新版本號和排序後的摘要加入 `CHECKLISTS`，保留舊版登記，並把升版前的清單原樣存入 `worker/test/verified-checklist.v<舊版號>.json`。契約測試會從登記表逐版重播，最新版直接讀現行清單。

Android 只查本庫對 main 的推送。完整入口查主線所有事件，遇到無法核實的來源就停止。兩者都核對工作流程 ID 和路徑、來源庫、分支、提交及每次嘗試。以每頁 100 筆讀完執行與工作，總筆數變動、重複 ID、缺頁、[篩選查詢達到 1,000 筆上限](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)都停下。最後重查執行，避免讀工作時換了嘗試。每次嘗試都須完整且一致。同版多輪有歧義時也停下。`latest` 略過未驗、還在跑和實質失敗的版本，遇到證據不明就回報，不能拿早一版成功代替。

修改 Android 觸發檔時，同一張 PR 要重新審查推送條件和併行群組，將檔案原始位元組的 SHA-256 及主線群組加入 `ANDROID_POLICIES`，保留舊版並測試兩版。未登記的版本不能證明缺席或取代。跨版查取代者，兩次推送還要對應同一群組。

Android 原生推送固定查 `android-flow.yml`（440151146）。[既有成功執行](https://github.com/iamreal-tw/iamreal/actions/runs/49136128357/attempts/1)可核對來源、嘗試編號、11 個工作及彙整步驟。[取消的執行](https://github.com/iamreal-tw/iamreal/actions/runs/49111782557)沒有工作，雖有同組較新推送，回應沒有取消原因。無法排除人工取消，回 `unknown / cancellation_unattributed`。保留 `superseded` 給能證明取消原因的來源，還要查原執行從未啟動工作，取代者同組且在第一父系較新。現有 API 不能單憑時間先後取得這個結果。

`android` 另列 `supplement`，按同版完整入口的所有嘗試找補驗。只有 `none` 才能考慮開始，`success` 只適用網站，`failure`、`in_progress`、`unknown` 都不能再補。入口未登記時補驗狀態必為 `unknown`。原生來源查無執行時，要有前後主線推送、S 的已審查觸發條件、按流程及全庫查 S 的結果相符、同版 checks 執行成功，還要有獨立對帳證據能核實保存期及索引進度，才回 `unknown / no_native_run`。現有 API 無法證實索引進度和保存範圍，缺少紀錄時維持不明，只有測試替身能回缺席或未補驗。正式接線前，須演練對帳證據的來源，序列化後在補驗前再查一次。其餘不明不得補驗。查詢本身不會啟動工作或上鎖。

#### 正式入口的唯讀契約（#1642）

正式入口另用 `checks-verified-main.yml`，只接受本庫 main push。手動演練固定為 `checks-verified.yml`（452723069），兩者在同一個提交上也不混用。正式入口尚未登記，`exact` 和 `latest` 均為 `unknown / unregistered_workflow`。判定器、入口與 ID 登記分開審查。登記前須另確認啟用邊界並排除預備輪，演練永不轉正。

1. 逐一核對工作流程 ID、路徑、事件、來源庫、主線、S、run、attempt 和 jobs。核對該次嘗試實際引用的四個本庫子流程及其 SHA。清單、執行詳情與嘗試詳情必須一致，查完截圖與 Android 後，採認前再查一次父流程。完整入口遇到排程等非 push 事件就停止，不能從預設提交猜測代驗版本。
2. `select` 須成功執行 `Select main push`。`verified-plan` 必須有成功的規劃步驟及唯一的 `sha=<S> base=<V 或 -> version=<整數> circuits=cold android=<run_id.attempt>`。切換初期一律冷重建，只採同 S 原生 Android。演練可繼續驗免重建，但正式查證拒絕沿用與補驗。
3. 逐項核對清單、子工作 `<清單檔名> / <工作名>`、取出版本、分片命令與完成步驟、必要彙整。瀏覽器 API 每片只列一個測試迴圈，不能把情境和每張截圖的名稱當作 API 步驟。
4. 正式 `verified` 必須核對當輪的結果、實作版截圖檔名集合與 PNG 檔頭，留下可重算的證據及唯一的 `Complete verified round`。外部查證再核對同輪未過期的 `screens-web` 產物資料與證據，並重算範圍及獨立查證 Android。成功標記或產物本身都不能放行。

正式彙整的三個必要步驟依序為 `Check full verification evidence`、`evidence=<小寫 SHA-256>`、`Complete verified round`。第二個步驟把當輪證據綁到同一嘗試。雜湊輸入為下列陣列的 UTF-8 JSON，不含額外空白。清單版本依登記表唯一對應 S 清單的排序 JSON 雜湊。

```text
[S, run_id, attempt, V 或 "-", 清單版本, "cold", "原生run_id.attempt", 截圖產物ID, "sha256:產物雜湊", 排序後的 "screen:檔名" 陣列]
```

父流程須實際核對各片命令與完成結果、從同輪下載的檔案集合和格式，才可留下這筆證據。外部只讀同一執行的 GitHub 產物中繼資料和 S 的截圖表，重新計算並核對步驟，不執行或信任產物內附的程式。摘要不能單獨證明像素或執行結果。查無唯一未過期的同版 `screens-web`、摘要不符或查詢失敗都停止。產物 API 沒有 attempt 欄位，正式父流程有重跑時先不採認。獨立的原生 Android 仍逐次查證。不得為了查產物擴權。

在 `worker/` 執行 `node --experimental-strip-types --test --test-concurrency=1 test/verified-commit.test.ts` 可重播，不連 GitHub。

#### 父流程查自己時怎麼處理

`android` 在查詢本身出錯時只回 `{"query":"android","error":{"code":"api_error"}}` 這種格式，代碼視原因而定。沒有 `state`、`version` 或 `supplement`。呼叫端保留診斷並停止。這與查到一筆取消原因不明的紀錄不同，後者有來源且判定為 `unknown`。

補驗前只允許本輪第一個 attempt 的 `verified-plan` 排除自己尚未啟動的補驗。用 Actions 提供的來源庫、主線、工作流程、事件、SHA、工作、run ID 和 attempt 對照 API。正式主線推送必須仍在執行，全部工作恰為已成功的 `select` 和進行中的 `verified-plan`，不可少項或多項。不能從輸入指定要略過的執行。其他輪次照查，仍須有可信的保存期和索引證據才能回 `none`。

一旦出現補驗工作就不能略過。本輪子工作結束後，父流程依子工作結果完成，不等待自己的查詢變成成功。整體採認只由本輪結束後的外部 `exact` 查證。演練要核實 `verified-plan` 是所有補驗工作的必要前置工作、執行中的 API 欄位及工作集合和上述條件相符。未核實前不開放。
- `verified-plan.outputs.android` 取自決策步驟的 `action`。證據步驟名稱另記回傳的 `android`。例如已經有成功的補驗時，證據仍寫 `android=supplement`，但工作輸出是 `use`，不再啟動補驗。

### 單輪驗證演練（#1602）

演練只用手動入口 `checks-verified.yml`，分支選 `main`。不輸入候選、基準或允許略過的項目。觸發時的提交就是 S。執行期間即使主線前進，也不能換版。演練有自己的併行群組和基準，不寫入已驗指標，不觸發部署。演練成功不能讓正式 `exact` 或 `latest` 放行。

[併行群組](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)保留進行中的一輪和一個等待位置。GitHub 不保證依提交順序啟動。用主線第一父系找待驗提交，無法從通知順序判定。對帳發現漏送時，只列出應驗的最新提交。這一階段由下一次手動演練補上，不自動送出工作。已驗、已經在跑或實質失敗的同版不重跑。只有選版或計畫時 API 暫時不可讀或等待 Android 逾時，且有成功的 `Record unavailable evidence` 步驟證實、所有子工作都未啟動時，才會提示 `manual_retry_available`。限重新手動送出一次，不使用重跑舊執行。已經開始的候選照常結束。

#### 查待驗提交與回查一輪

在本庫可信的完整工作樹內執行。需要 Python 3、Git 及能讀到本庫公開執行的 GitHub CLI。先檢查 `origin/main`，把要回查的執行編號填入 `RUN_ID`。兩個命令都只讀，不能代替觸發演練。

```sh
git fetch origin main
python3 -I -B .github/workflows/verified_rehearsal.py reconcile
python3 -I -B .github/workflows/verified_rehearsal.py inspect "$RUN_ID"
```

- `reconcile` 回報 `running`、`pending`、`action` 和 `reason`。`dispatch` 表示漏送，須從主線重新啟動手動演練。`wait` 表示尚有工作執行或已排隊。`stop` 時先看原因。排隊遭取消且 API 證實沒有任何工作的父流程不算已啟動。這個例外不能用來推定 Android 被取代。
- `inspect` 讀已結束的手動演練。回查同一個 S 的計畫、清單版號、當輪演練基準 `base`、冷重建決定、子工作集合與原生 Android 來源。拒絕空跑、部分重跑、未完成、失敗和證據不足的輪次。未登記正式入口期間，完整查證 `exact` 仍回不明。演練的結果永遠有 `rehearsal: true`、`eligible: false`。
- `wait_seconds` 從該次執行的 `created_at` 到 `run_started_at`。`execution_seconds` 從 `run_started_at` 到最後一項工作結束，含工作間的等待。在彙整工作內只量到上游工作結束，事後回查才含彙整本身。兩者都不是 runner 計費時間。
- 事後 `inspect` 另列本輪建立 `created_at`、首項工作開始 `first_job_started_at`、前一輪最後工作結束 `previous_completed_at` 和來源 `previous_run_id`。以前一輪實際結束時間為準，取同一入口在本輪首項工作開始前（含同秒）最後結束的一輪，包含失敗，不把空的等待位置當成一輪。首項時間缺漏或格式錯誤時，首項與前輪欄位皆為 `null`。首輪、前輪結束時間並列或無法核實前一輪時，前輪欄位為 `null`。這些時間只供觀察交接，不能用來選擇基準或推論取消原因。

#### 如何核實演練紀錄

1. 核對 `select` 的主線上限、事件提交及是否開始。已啟動的演練不改 SHA。主線有較新的提交但還沒有可接手的通知時，先跑完已收到的這版。新的通知進來不會取消這輪。
2. `verified-plan` 回查較早的成功演練。從當輪 V 到 S 重算累計改動。首次沒有演練基準時從根冷重建。免重建的版本回查當時的 V，直到有獨立冷重建證據。找不到紀錄或無法重現就停止。正式 `latest` 的不明不會被用作演練基準。
3. 演練只採相同 S 的 Android 原生推送，只有同版唯一的原生推送在第一次嘗試排隊或執行中時，才每分鐘再查，最多等待 45 分鐘。等待期間固定執行編號和嘗試次數，換輪或重跑都停止。等清單顯示完成，再核對該次嘗試、全部工作與最後回查。首次查詢時若已是重跑，沿用既有逐次查證，不輪詢，所有嘗試都必須完整成功。已完成的狀態或結果不一致仍停止，不把衝突列為可重送的查詢故障。最後一次查詢本身可能跨過期限，規劃工作另限 60 分鐘。只有本輪實際等滿才標記等待逾時，回查舊基準不輪詢。缺片、取消、失敗、逾時或 API 不可讀都停下。演練的 `verified-plan.outputs.android` 取自 `steps.freeze.outputs.action`，只有採用原生結果的 `use` 或停止的 `stop`。步驟名稱另記 `android=run_id.attempt`。沒有補驗工作，也不會把未知的補驗狀態改寫成尚未補驗。
4. 對照四個子流程的 `result`、`passed` 和本輪嘗試下的全部工作。只有電路確定無關時可以略過。核對兩組三片矩陣及候選取出的步驟。瀏覽器 API 每片只列一個測試迴圈，情境對應由 S 的清單契約核對。彙整另從本輪下載 `screens-web`，逐一核對檔名和 PNG 檔頭，不執行產物內容。事後回查以這一步驟與工作明細為據，無法從步驟名稱重現每張圖片的內容。
5. 上游失敗也要看 `verified` 的摘要。父流程不能等待自己結束，不能自行宣布正式採認。合入預設分支後要用真實手動演練確認計畫步驟的展開、子工作前綴、略過電路的名稱、API 可讀範圍、等待時間及原流程仍能運作。核實前不登記正式 ID。若要啟用補驗，另外核實自查排除、取消歸因、保存期和索引進度。

在 `worker/` 跑 `node --experimental-strip-types --test --test-concurrency=1 test/verified-rehearsal.test.ts` 可在暫存 Git 歷史以假紀錄驗證亂序、漏送、冷重建及拒絕案例。
