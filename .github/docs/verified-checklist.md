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

**電路何時能省略。** 從 V 之後到 S，沿主線第一父系逐筆和第一個父提交比較，取改動路徑聯集，包括改名兩端、刪除和中途改回的檔。沒有 V、命中 [`CIRCUITS_PATHS`](../../worker/test/workflows.ts)、工具或驗證政策改動、無法分類，都要冷重建。只有確定整段都無關才不適用。來源或歷史無法核實就停止採認。範圍判斷見 #1598。

**情境和截圖怎麼數。** 展開 [網站測試指令](../../web/package.json)，按程式入口核對每片，再跨片核對情境。過卡和訪客頁由同一支 `worker-card-proof.ts` 執行，兩者在假結果中各有一項。`screens:web` 依 S 的[截圖清單](../../design/screens/README.md)展開，逐一比對「版本」為「實作版」的所有檔名。這些情境是測試用的明細，現有 Actions 工作名稱本身無法證明每個情境都成功。

票號、填快取、每晚九段回歸、外部監測和部署結果各有用途，都不參與共同判斷。PR、佇列、診斷或不同輪次的結果也不能補件。

第 3 版保留所有工作和情境。候選的 `typescript` 與 `browser` 另外核對三片分別回報的內容（`Require all three candidate parts`）。從同一次呼叫取得各工作時，先辨識呼叫來源，再按子流程內的工作名稱核對。同名工作的結果不能跨呼叫拼湊。詳見[候選入口](README.md#候選入口1601)。

### 改版與重播

改工作集合、分片、必驗情境或條件時，在同一個提交更新清單並遞增 `version`。查歷史提交要用 S 當時的清單、截圖表和當輪 V，不能改套最新版本。可用 `git show "${S}:worker/test/verified-checklist.json"` 讀出當時的清單。查不到或版本不符就無法核對。

在根目錄安裝鎖定的套件後，執行[清單契約和改版重播測試](../../worker/test/verified-checklist.test.ts)。

```sh
cd worker
node --experimental-strip-types --test --test-concurrency=1 test/verified-checklist.test.ts
```
