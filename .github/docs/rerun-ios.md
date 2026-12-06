## iOS 的檢查沒分到機器時自動重跑一次（#869）

GitHub 沒有 macOS 的機器給一個工作時，等約 15 分鐘就把它取消，一個步驟都沒跑，註記寫「The job was not acquired by Runner of type hosted even after multiple attempts」。[`rerun-ios.yml`](../workflows/rerun-ios.yml) 看到 `checks-ios.yml` 這樣結束，就重跑一次沒通過的工作。

- **為什麼。** 2026-11-30 到 12-02，`checks-ios.yml` 的 182 次嘗試裡有 9 次這樣結束，出在 8 個執行；其中 7 個重跑一次就過，1 個重跑了兩次（run 46907508236）。那些時間（一次執行還只有一個 macOS 工作，現在是三個）這個程式庫同時在跑的 macOS 工作最多 4 個，沒有到免費方案的上限 5 個（[Job concurrency limits](https://docs.github.com/en/actions/reference/limits#job-concurrency-limits-for-github-hosted-runners)）。runner-images 的協作者說是 macOS 機器的容量不夠，不是映像的問題，在 `macos-15`、`macos-26` 上都看過，還沒有修好的時間（[2026-11-20 的回覆](https://github.com/actions/runner-images/issues/15291#issuecomment-7035028373)）；同一個 issue 裡也有人回報 `xcode-27`。從這些判斷，換映像不會比較好。等多久由 GitHub 決定，我們沒有找到可以設的地方；協作者說這個取消和 `timeout-minutes` 無關（[2026-11-12 的回覆](https://github.com/actions/runner-images/issues/15291#issuecomment-6828064085)）。
- **重跑哪些。** [`rerun-ios.sh`](../workflows/rerun-ios.sh) 向 GitHub 的 API 查，三項都成立才重跑：
  1. 是 PR 的 `checks-ios.yml`、第一次嘗試，執行的結果是 `failure`。被新的推送取代或有人按取消的，結果是 `cancelled`，不重跑
  2. 用 macOS 的工作（`ios-tests`、`ios-builds`、`ios-card-proof`）都要出現在 GitHub 的紀錄裡。至少一個沒上過 runner 就被取消（`cancelled`，`runner_id` 是 0），其餘也符合這個條件或已經通過。只要有一個真的失敗，或在 runner 上跑到一半被取消、超過時間，就不重跑：失敗不會被第二次的結果蓋過去（#1034）。`ios-tests` 和 `ios-builds` 等的 `changes`（#1084，在 Linux 上）也照這個條件判斷：它通過了不影響判斷；它失敗時 兩個工作都被跳過，不重跑。`ios` 要求三個 macOS 工作都過，這時候一定是失敗，`comment-ios` 等它，所以跳過：判斷時不看這兩個
  3. 同一個分支沒有更新的執行。同一個 PR 的執行在同一個 `concurrency` 組，重跑舊的會把新的取消。API 回的執行不一定有 PR 的編號，所以用分支判斷：同一個分支開兩個 PR 時會少重跑一次。查完到重跑之間的幾秒有新的推送，查不到，新的那次可能被取消，要人工重跑
- **只重跑沒通過的。** 用的是重跑失敗工作的 API（[Re-run failed jobs from a workflow run](https://docs.github.com/en/rest/actions/workflow-runs#re-run-failed-jobs-from-a-workflow-run)），已經通過的那一個留著它的結果，等它們的 `ios`、`comment-ios` 跟著再跑一次。
- **只重跑一次。** 第二次嘗試（`run_attempt` 是 2）不再重跑，工作的 `if` 和腳本各擋一次。第二次也沒分到機器時，照舊人工重跑：回覆裡也說重跑不一定有用，一直重跑只會一直排隊。
- **為什麼可以讓它的 `GITHUB_TOKEN` 能寫。** 重跑的 API 要 `actions: write`（同一頁）。同一個權限還能核准、取消、刪除執行，刪快取和 artifact，觸發手動的工作流程（[權限對照表](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-actions)），所以重點是拿著它的只有 `main` 上的程式：
  - PR 的檢查拿不到 `actions: write`：跑 PR 的程式的工作照舊只能讀，留截圖連結的兩個只能寫 PR。這個權限在另一個工作流程，只給 `rerun` 這一個工作；整個工作流程的 `permissions` 仍然是 `contents: read`
  - `workflow_run` 用的是 `main` 上的工作流程檔，取出的也是 `main` 的提交（`GITHUB_SHA` 是「Last commit on default branch」，[workflow_run](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)）。PR 改了 `rerun-ios.yml` 或腳本，合併之前不會生效
  - GitHub 對 `workflow_run` 的警告是不要在裡面跑不信任的程式。這裡不取出 PR 的程式，不下載那次執行的 artifact，碰不到快取，不引用任何 secret
  - 從事件只拿執行的編號（一個數字），用 env 交給腳本；分支名稱是開 PR 的人取的，只在 `jq` 裡比對，不印出來，也不放進指令或網址
  - 開 PR 的人最多能讓自己的 iOS 檢查多跑一次
  - `worker/test/workflows.ts` 寫死這個工作的每一行；取出 PR 的程式、多給權限、多一個步驟、拿掉次數的上限、換觸發的方式，測試都會失敗
- **不管的。** 合併後在 `main` 上跑的和手動觸發的 `checks-ios.yml` 沒分到機器時不重跑，要新的截圖就人工重跑；`cache.yml` 的 `cache-ios` 沒分到機器時，那次推送如果換了快取的鍵，之後的 PR 的 三個 macOS 工作就從頭編，到下一次推到 `main` 存好為止；兩個上傳的工作流程是人手動觸發的，由觸發的人重跑。
- **第一次要在 `main` 上看。** `workflow_run` 只有工作流程檔在預設分支上才會觸發（同一頁），所以加它的 PR 上跑不到。平常 `checks-ios.yml` 每次結束，Actions 的清單會多一筆 `rerun-ios`，大多是跳過的。
