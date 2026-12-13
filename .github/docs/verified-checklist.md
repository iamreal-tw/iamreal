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
| `checks-circuits.yml` | 以現有 PR 工作為核對範本。需要時從 S 無快取重建兩代電路與金鑰，核對見證來源並重播標準答案。現有 PR 結果不能代替主線證據 |

**電路何時能省略。** 從 V 之後到 S，沿主線第一父系逐筆和第一個父提交比較，取改動路徑聯集，包括改名兩端、刪除和中途改回的檔。沒有 V、命中 [`CIRCUITS_PATHS`](../circuits-paths.json)、工具或驗證政策改動、無法分類，都要冷重建。只有確定整段都無關才不適用。來源或歷史無法核實就停止採認。

**情境和截圖怎麼數。** 展開 [網站測試指令](../../web/package.json)，按程式入口核對每片，再跨片核對情境。過卡和訪客頁由同一支 `worker-card-proof.ts` 執行，兩者在假結果中各有一項。`screens:web` 依 S 的[截圖清單](../../design/screens/README.md)展開，逐一比對「版本」為「實作版」的所有檔名。這些情境是測試用的明細，現有 Actions 工作名稱本身無法證明每個情境都成功。

截圖留言、票號、填快取、每晚九段回歸、外部監測和部署結果各有用途，都不參與共同判斷。PR、佇列、診斷或不同輪次的結果也不能補件。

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
