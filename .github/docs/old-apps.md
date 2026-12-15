## 持卡人手上的 app 對新後端過卡（#1771）

[`checks-old-apps.yml`](../workflows/checks-old-apps.yml) 用商店裡 app 的提交建 app，對這個提交的後端過一次卡。記錄和判斷的方式見 [`.github/old-apps/README.md`](../old-apps/README.md)。

**什麼時候跑。**

| 事件 | Android | iOS |
|---|---|---|
| 推到 `main` | 跑 | 不跑（macOS 的負擔） |
| 每天台灣時間 02:41 | 跑 | 跑 |
| 手動（可以給一個提交，代替紀錄檔，兩個平台都跑） | 跑 | 跑 |
| PR 改到 `.github/old-apps/` 或這個工作流程檔 | 跑 | 跑 |

紀錄檔是空的、或每一筆都被最低版本擋下時，只跑 `plan`。

**上線前只當參考。** 它不在 Verify main 裡，也不是必要檢查：失敗不擋測試網站的部署，也不擋 app 上傳。上線前不用向後相容，早期的 build 會一直失敗。正式網站部署前，看要部署的提交上 Android 的結果，和那之後最近一晚的 iOS 結果。

### 上線那天

把它接進 Verify main，失敗就擋部署和 app 上傳。在一張 PR 裡做完：

1. `store-builds.json` 只留第一個推給持卡人的 build（`store-builds.ts record <run id> --replace`）
2. `checks-old-apps.yml`：拿掉 `push`、`schedule`，加上 `workflow_call`，輸入 `candidate`、輸出 `passed`，每個 checkout 取 `inputs.candidate`，和其他 child 相同（`worker/test/workflows.ts` 的 `candidateProblems`）。iOS 要不要也每輪跑，先量 macOS 的排隊再決定
3. `checks-verified-main.yml` 加一個 child 呼叫它，`verified` 的 `needs` 加上它
4. `verified_round.py` 的 `CHILDREN` 加 `checks-old-apps`
5. `worker/test/verified-checklist.json` 加它的工作和步驟；`worker/test/workflows.ts` 的 `candidateJobs`、`verifiedChecks` 跟著改
6. 這一節改成「已接進 Verify main」，上面的表格跟著改
