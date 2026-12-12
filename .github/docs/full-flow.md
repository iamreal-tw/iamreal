## 上傳的提交要有 `full-flow`（#837）

兩個 app 的完整過卡流程合併之後都在 `main` 上跑：Android 的測試在 GitHub 上跑（[Android 的完整過卡流程](android-flow.md)），iOS 的測試（`CardProofTests`）在維護者的電腦上跑。電腦把同一個提交的兩個結果合起來，寫成那個提交的 commit status `full-flow`（[`full-flow/README.md`](../full-flow/README.md)：腳本、怎麼安裝和停用、怎麼看結果）。四個上傳的工作流程在建置之前跑 [`workflows/full-flow-commit.sh`](../workflows/full-flow-commit.sh)，檢查要上傳的提交：

- **測試 app**（`upload-android-test.yml`、`upload-ios-test.yml`）：第一個工作 `full-flow` 檢查這次執行的提交（`GITHUB_SHA`，觸發時 `main` 最新的提交，也就是 `build` 取出的那一個）；`build` 等它通過才跑
- **正式 app**（`upload-android.yml`、`upload-ios.yml`）：`tested` 的 `tested-commit.sh` 通過之後，下一步檢查它交出來的那個提交

腳本用 GitHub 的 API 讀那個提交的 commit status（[List commit statuses for a reference](https://docs.github.com/en/rest/commits/statuses#list-commit-statuses-for-a-reference)），取 `full-flow` 最新的一筆（`id` 最大的）。下面兩種情況都會停，`build` 和 `upload` 不會跑：

1. 那個提交沒有 `full-flow`：訊息是「… has no full-flow status」。這個提交的兩套測試還沒有全部跑完，或它已經被更新的提交取代。還沒有跑完時，等排程跑完；已經被取代時，正式 app 改用之後 `full-flow` 成功的提交，測試 app 等 `main` 最新的提交成功之後再觸發一次。`main` 最新的提交在 GitHub 上的 Android 執行是 `cancelled` 時，等不到結果：重跑那次執行，或用 `--local-android`（`full-flow/README.md`「Android 的結果怎麼讀」）
2. 最新的一筆不是 `success`：訊息是「full-flow is failure on …, not success」（或 `error`、`pending`）。從通過的提交上傳

給腳本的不是完整的提交編號、GitHub 的 API 不回答、回答不是一份 status 的清單時，腳本也會停下，各有自己的訊息。

- **測試 app 的上傳要等 `main` 最新的提交跑完測試。** 測試 app 建的是觸發時 `main` 最新的提交。電腦的排程每小時跑一次；GitHub 上的 Android 測試耗時見[實測紀錄](android-flow.md#耗時)，電腦上的 iOS 測試另外計算；前一個提交的測試還在跑時，要先等它跑完。`main` 剛合併了 PR 時，最新的提交還沒有 `full-flow`，上傳會在第一個工作停下。等那個提交的測試跑完再觸發；不想等 GitHub 時，用 `--local-android` 在電腦上跑（`full-flow/README.md`「退回全部在電腦上跑」）
- **檢查的工作能取得什麼。** 這個工作沒有 secret。權杖能讀程式和 commit status（`permissions` 的 `contents: read`、`statuses: read`；正式 app 的 `tested` 另有 `actions: read`），經由管線交給 `curl`，不出現在命令列。status 的內容是寫它的人給的：錯誤訊息只印 GitHub 定義的四種 `state`，不印它的說明和連結
- **這個檢查防什麼。** 防的是把沒有跑過完整流程、或跑了沒有通過的提交上傳給測試者。commit status 是有這個程式庫寫入權限的帳號寫的；有寫入權限的人自己寫一筆 `success`，這個檢查擋不住
- **`worker/test/workflows.ts` 擋下的改動**：測試 app 的 `build` 不等 `full-flow`、沒有 `full-flow` 這個工作；正式 app 的 `tested` 少了檢查的那一步、檢查的是輸入而不是前一步交出來的提交；檢查失敗了還往下跑；檢查的工作的權杖能寫 commit status。腳本的測試在 `worker/test/full-flow-commit.test.ts`（[在本機檢查](local-checks.md)）
- **合併後才驗得到的事項**：GitHub 的 API 對這個權杖的回答。四個工作流程各在一個 `full-flow` 成功的提交上觸發一次，再在一個沒有 `full-flow` 的提交上觸發一次，確認工作流程停在第一個工作
