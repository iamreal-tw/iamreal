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
| `checks-ios.yml` | `changes`、模擬器一般測試、Release 建置、正式和測試 app 封存、主線的 app 和兩份封存反向測試、過卡建置、遮罩、首筆送出、Linux 重驗和 `ios` 彙整 |
| `android-flow.yml` | 同一 S 的主線推送，`build-app`、`build-tools`、`part (1)` 到 `part (8)`、`android-flow` 都要成功。彙整還要確認[每一段恰好一次](android-flow.md)。補驗與原始推送分開，補驗不能供 app 的 `full-flow` 採認 |
| `checks-circuits.yml` | 沿用 PR 的冷重建工作。需要時從 S 無快取重建兩代電路與金鑰，核對見證來源並重播標準答案。現有 PR 結果不能代替主線證據 |

**電路何時能省略。** 從 V 之後到 S，沿主線第一父系逐筆和第一個父提交比較，取改動路徑聯集，包括改名兩端、刪除和中途改回的檔。沒有 V、命中 [`CIRCUITS_PATHS`](../circuits-paths.json)、工具或驗證政策改動、無法分類，都要冷重建。只有確定整段都無關才不適用。來源或歷史無法核實就停止採認。

**情境和截圖怎麼數。** 展開 [網站測試指令](../../web/package.json)，按程式入口核對每片，再跨片核對情境。過卡和訪客頁由同一支 `worker-card-proof.ts` 執行，兩者在假結果中各有一項。`screens:web` 依 S 的[截圖清單](../../design/screens/README.md)展開，逐一比對「版本」為「實作版」的所有檔名。這些情境是測試用的明細，現有 Actions 工作名稱本身無法證明每個情境都成功。

票號、填快取、每晚九段回歸、外部監測和部署結果各有用途，都不參與共同判斷。PR、佇列、診斷或不同輪次的結果也不能補件。

第 3 版保留所有工作和情境。候選的 `typescript` 與 `browser` 另外核對三片分別回報的內容（`Require all three candidate parts`）。從同一次呼叫取得各工作時，先辨識呼叫來源，再按子流程內的工作名稱核對。同名工作的結果不能跨呼叫拼湊。詳見[候選入口](#候選入口1601)。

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

- 本庫主線的 `checks-verified.yml` 用 `./.github/workflows/<檔名>` 各呼叫一次，讓父子流程的定義來自同一提交。呼叫工作的 `name` 要等於清單檔名（含 `.yml`），才能依 `<清單檔名> / <工作名>` 核對。呼叫前先核實 S 在主線第一父系上。唯一輸入 `candidate` 是固定的 S，40 位小寫十六進位。子流程取出 S 後核對呼叫來源和 HEAD。只有原有的 PR、佇列、推送與手動入口沿用事件預設的 checkout。
- [可重用流程](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)會收到呼叫者的事件。候選的 `changes` 一律選全部，包含 iOS 反向測試和四組網站截圖。父流程使用自己的固定併行群組。每個子流程按檔名和本次執行編號分組，不會取消父流程或同輪其他檢查。
- 父流程依 V 到 S 的改動決定是否呼叫電路。分類失敗就停止，只有證實無關才略過。呼叫電路的工作及 `checks-circuits.yml` 都指定 `cache-mode: none`。依 [GitHub 快取權限規則](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)，呼叫端限制子流程能要求的存取範圍。兩代金鑰、C++ 見證與標準答案仍用同一套冷重建步驟。
- 父流程在上游失敗後也要核對每個應跑的呼叫。要求工作結果為 `success`，輸出 `passed` 為 `true`，再按 S 的完整驗證清單查同一輪證據。TypeScript 與瀏覽器的三片分別在完成後回報分片內容。彙整按順序核對三個獨立輸出，缺一片或重複都失敗。單一輸出不能授予部署資格。
- #1599 的測試資料把 `screens:web` 展開為 S 的每個 `screen:<檔名>`。#1602 演練時須再核實實際工作、步驟及逐張截圖的證據。正式入口登記前，`exact`、`latest` 和 Android 補驗查證都不放行。無法核實保存期或索引進度時，不能從查無資料推定可以補驗。這四個子流程都不啟動補驗。
