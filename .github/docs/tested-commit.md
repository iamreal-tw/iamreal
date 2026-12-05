## 正式 app 只建上傳過測試 app 的提交（#641）

`upload-android.yml`、`upload-ios.yml` 有一個必填的輸入 `commit`：要建的提交，完整的編號或開頭至少 7 個字元。第一個工作 `tested` 在建置之前跑 [`workflows/tested-commit.sh`](../workflows/tested-commit.sh)，檢查兩件事，任一件不成立就停，`build` 和 `upload` 都不會跑（ADR-0036「誰上傳、誰發布」）：

1. 這個提交在 `main` 的歷史裡：是觸發時 `main` 最新的提交，或在它之前（`git merge-base --is-ancestor`）。不成立時，訊息是「… is not in main's history」
2. 同一個平台的測試 app 上傳工作流程（`upload-android-test.yml`、`upload-ios-test.yml`）在 `main` 上、在這個提交上成功跑過一次。用 GitHub 的 API 查（[List workflow runs for a workflow](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)），條件是這個提交（`head_sha`）、`main`、成功；回答裡的每一筆再照這三個條件核對一次。不成立時，訊息是「upload-…-test.yml has not succeeded on …」

兩件都成立時，`tested` 把完整的提交編號交給 `build`，在紀錄和這次執行的摘要裡寫出是哪一次測試 app 的上傳；`build` 取出的就是那個提交，`actions/checkout` 的紀錄裡也看得到。另外兩種情況也停，各有自己的訊息：給的輸入不像提交編號（分支名稱、`HEAD~1`、大寫）時，`tested` 在問 git 和 GitHub 之前就停；編號在程式庫裡找不到、或開頭對到不只一個提交時，也停在第 1 項之前。GitHub 的 API 不回答時，`tested` 停下、印出它的回答。

- **為什麼。** 上傳只能在 `main` 上手動觸發（ADR-0036）。測試 app 測了幾天，`main` 這段時間又合了別的 PR；之前的工作流程建的是觸發時的 `main`，正式 app 會帶著沒測過的提交。測試 app 照舊建最新的 `main`：上傳測試 app，就是開始測試觸發時 `main` 最新的那一個提交。
- **`tested` 拿得到什麼。** 沒有 secret。它的權杖能讀程式和 Actions 的執行紀錄（`permissions` 的 `actions: read`、`contents: read`；工作的權限會取代工作流程的，所以兩項都寫），用來查測試 app 的執行；權杖經由管線交給 `curl`，不出現在命令列。它取出 `main` 的完整歷史（`fetch-depth: 0`），讓 git 判斷提交在不在裡面。輸入經由 `env` 交給腳本，不寫進指令的文字裡：寫進指令的話，輸入的內容會被當成指令執行（[Script injections](https://docs.github.com/en/actions/concepts/security/script-injections)）。
- **工作流程的步驟用的是 `main` 最新的版本。** 建的是給的提交，但工作流程檔、`upload` 取出的腳本（Android 的 `android-sign.sh`、`play-upload.sh`）取自觸發時的 `main`。兩次上傳之間改了建置的步驟（例如 SDK 的版本、`archive.sh` 的參數），舊的提交可能用新的步驟建不起來；這時候在新的 `main` 上重新上傳測試 app、測過，再用那個提交上傳正式 app。
- **`worker/test/workflows.ts` 擋下的改動**：正式 app 的上傳沒給提交也能觸發、多收別的輸入；測試 app 的上傳收輸入；`build` 不等 `tested`、取出的不是 `tested` 交下來的提交（包括直接用輸入）；輸入寫進指令的文字裡；`tested` 查的是別的工作流程、權杖能寫、失敗了還往下跑。腳本的測試在 `worker/test/tested-commit.test.ts`（[在本機檢查](local-checks.md)）。
- **合併後才驗得到的**：維護者在同一個提交上先觸發 `upload-android-test.yml`、`upload-ios-test.yml`，再用那個提交觸發 `upload-android.yml`、`upload-ios.yml`，各一次：`tested` 通過，`build` 建的是那個提交。也各試一次沒上傳過測試 app 的提交，在 `tested` 停下、訊息是第 2 項。兩個測試 app 的上傳工作流程 2026-11-30 第一次成功，都在 `fbe2daa0` 上；正式 app 可以從那個提交上傳，也可以從之後又上傳過測試 app 的提交上傳。GitHub 的 API 對這個權杖的回答，只有在 GitHub 上看得到。
