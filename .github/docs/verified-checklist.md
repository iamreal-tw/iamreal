## 主線完整驗證清單（#1597）

[主線驗證](https://github.com/iamreal-tw/iamreal/issues/1596)在一輪內核對提交 S。[切換兩站](https://github.com/iamreal-tw/iamreal/issues/1606)時，以主線第一父系上首次加入兩站配對入口的提交為啟用界線。之前的演練與預備輪不取得部署資格。

### 哪些情況要跑

| 場合 | 判斷方式 |
|---|---|
| PR | 四項必要檢查依 PR 和共同祖先的差異決定。瀏覽器、iOS、Android 完整過卡和電路各有自己的路徑條件。電路命中就獨立冷重建 |
| 合併佇列 | 只跑 [`changes`](merge-queue.md)，四項必要檢查依條件跳過，不提供完整驗證證據 |
| 主線完整驗證 | 固定候選提交 S 的完整 SHA，五項都要成功，電路每輪無快取重建 |
| Android、iOS 上傳 | 各自要求同一提交的雙平台 [`full-flow`](full-flow.md)。正式 app 另查[該平台上傳過的測試 app](tested-commit.md)。這些條件只用於 app 上傳 |

### 同一輪、同一提交要核對什麼

[完整驗證清單](../../worker/test/verified-checklist.json) 以工作流程檔名區分同名工作。每個工作名稱要恰好出現一次、結果為成功。陣列列出另須成功的步驟或瀏覽器情境。空陣列仍要求工作成功。少一片、跳過、取消或失敗，彙整成功也不算通過。

| 工作流程 | 要核對的內容 |
|---|---|
| `checks.yml` | `changes`、Go 套件和 Worker 裡的驗證、TypeScript 全部分片、Android APK 和 JVM，及 `go`、`typescript`、`device-core`、`android` 四項必要結果。完整驗證不依 PR 路徑省略工作 |
| `checks-browser.yml` | `changes` 在主線選出全部測試和截圖，每片都要成功。兩半 UI、端到端、過卡、訪客頁、管理後台、設計師後台、證明紀錄和發行 WASM 檢查各一次。`browser` 彙整並核對全部網站截圖 |
| `checks-ios.yml` | `changes`、`ios-circuits` 核對並備妥電路產物、三個 Mac 建置各自複驗並安裝、模擬器一般測試、Release 建置、正式和測試 app 封存、兩份封存的反向測試（app 的反向測試在主線上照路徑跑，不列入，#1789）、過卡建置、遮罩、首筆送出、Linux 重驗和 `ios` 彙整 |
| `android-flow.yml` | 同輪的 `build-app`、`build-tools`、`part (1)` 到 `part (8)`、`android-flow` 都要成功。彙整確認[每一段恰好一次](android-flow.md)。App 上傳要求同一提交的正式完整驗證和本機 iOS 都通過 |
| `checks-circuits.yml` | 沿用 PR 的冷重建工作。每輪從 S 無快取重建兩代電路與金鑰，核對見證來源並重播標準答案。現有 PR 結果不能代替主線證據 |

### 單輪完整驗證（#1642）

[正式工作流程](../workflows/checks-verified-main.yml)只接受本庫 main 推送和一次有原因的人工再驗。進行中的一輪不被新推送取消，另有一個等待位置。每一輪固定事件的完整提交 S，五個同庫子流程都只傳入 `candidate=S`。在等待中被取代的提交沒有自己的驗證資格。後續提交會驗整份程式，包含中間合入的變更。

[規劃和彙整](../workflows/verified_round.py)只在本輪執行。規劃先核實來源、主線第一父系、取出的 HEAD 和輪次。五個呼叫直接依賴規劃。每輪從 S 獨立冷重建，即使只有後台變更也相同。上一個有效版本 V 供失敗定位與復原使用，不影響 S 要驗的範圍。

末端 `verified` 核對規劃、五項結果和各自的 `passed` 輸出，再從本次執行的工作明細核對必要集合與步驟。TypeScript 的四片與瀏覽器的三片各自核對命令與完成紀錄，Android 另核對八片的情境聯集。下載當輪 `screens-web`，按 S 的[共用清單](../../design/screens/README.md)和[設計師後台清單](../../design/screens/studio.md)取實作版聯集。兩表均不得空白，`studio-` 檔名只屬於後台清單。檔名、數量、格式都要符合。不比較像素。

所有條件通過才可執行 `Complete verified round`。沒有正常規劃、工作略過、資料空白、來源不符或無法核實時停止。不能用一次演練、其他提交、原生 Android 或同一輪重新執行的片段補件。

### 失敗後如何再驗

先看失敗輪的工作和日誌，若是程式錯誤就修正後驗新提交。只有已結束且能確認有工作失敗的首次推送，才可由具備手動觸發權限的人判定為基礎設施問題（`infrastructure`）或偶發測試失敗（`flaky-test`）。確認 main 仍是相同 S 後，在 Actions 的 Verify main 選 main，填原始 run ID 和分類。也可執行

```sh
gh workflow run checks-verified-main.yml --ref main -f failed_run="$FAILED_RUN" -f reason=infrastructure
```

這會開新 run，全部五項從頭執行。保留兩輪紀錄，分類與前輪 ID 在新輪標題，操作者依 GitHub 紀錄。不能用 Re-run failed jobs 或 Re-run all jobs，兩輪均只接受 attempt 1。只允許一次人工再驗。首次已成功、取消、尚未結束、沒有失敗工作、舊輪已重跑、手動輪次超過一次或身分不符，都不能取得資格。再驗仍失敗，就等修正提交。

判斷依據是 GitHub 目前可查的同一工作流程、同 S、main 上的所有執行。每頁讀取 100 筆，缺頁、ID 重複、達到篩選上限、查詢失敗或結果互相矛盾就停。沒有獨立的保存索引，已被刪除而且查詢未顯示的執行無法由此還原。不得刪除再驗紀錄；若已知資料缺失，暫停採認。新增儲存庫寫入者時也代表可手動觸發再驗。

### 唯讀回查

以完整 Git 歷史、Python 3 及可讀本庫 Actions 的 GitHub CLI 從受審查的工作樹執行。M 是這次查證的主線上限，S 必須在其第一父系。正式入口與啟用界線由[唯讀查證程式](../workflows/verified_commit.py)指定。啟用檔的新增紀錄必須唯一，移除後重建需重新審查。舊的手動演練和啟用前的預備輪永不追認。

```sh
M=$(git rev-parse origin/main)
printf '{"main":"%s","sha":"%s"}\n' "$M" "$S" | bash .github/workflows/verified-commit.sh exact
printf '{"main":"%s"}\n' "$M" | bash .github/workflows/verified-commit.sh latest
```

[外部判定](../workflows/verified_commit.py)核對來源庫、流程 ID、路徑、事件、主線、S、第一次嘗試、輪次、整輪成功、唯一成功的 `verified` 及其正式完成步驟。它不重新判讀所有子工作、截圖或舊版清單。後來截圖過期不會自動推翻當時的檢查。若驗證規則有誤，暫停相關版本的發版資格，修正後重新驗證新提交。

`exact` 查指定 S。只接受 `query`、`main`、`sha` 與請求一致，`state=success`、`reason=complete` 且有同輪 `sources` 的結果。`retry` 若有值，另列首次失敗來源、分類和操作者。`latest` 依第一父系找最近合格版本，略過沒有執行、已取消、確定失敗或執行中的提交。資料不明就停止，不能用舊成功掩蓋。返回碼為零只表示有回應。通知順序不決定部署順序，已部署的兩站不可因舊通知退版。

### 修改與測試

工作集合、必要步驟、情境或截圖改動時，在同一 PR 更新現行清單和契約測試。歷史規則直接查看 S 的 Git 內容。需要定位 V 到 S 的中間變更時，可用 `bash .github/workflows/changed-paths.sh candidate "$V" "$S"`。這項診斷不決定本輪是否冷重建。

在 `worker/` 執行下列測試。假 API 只在暫存工作樹登記測試用的 ID 與界線。

```sh
node --experimental-strip-types --test --test-concurrency=1 test/verified-checklist.test.ts test/verified-commit.test.ts test/test-deploy-evidence.test.ts test/workflows.test.ts
```
