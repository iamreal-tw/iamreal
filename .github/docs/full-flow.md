## 上傳的提交要有 `full-flow`（#837）

**上傳前要等正式驗證那一輪成功，約 30 分鐘，另計排隊時間。** [主線完整驗證](verified-checklist.md)的五項檢查包含 Android 過卡。維護者的電腦每小時啟動一次[本機 iOS 過卡](../full-flow/README.md)，完成後用 `verified-commit.sh exact` 核對同一提交。兩者可以同時跑。兩項結果都通過，電腦才寫入成功的 `full-flow`，連結指向正式輪次的第一次嘗試。

四個上傳工作流程都在建置前執行 [`full-flow-commit.sh`](../workflows/full-flow-commit.sh)。只看該提交最新一筆 `full-flow`。過去連到 README 的成功狀態不能放行。

- **測試 app**（`upload-android-test.yml`、`upload-ios-test.yml`）：第一個工作 `full-flow` 檢查這次執行的提交（`GITHUB_SHA`，觸發時 `main` 最新的提交，也就是 `build` 取出的那一個）；`build` 等它通過才跑
- **正式 app**（`upload-android.yml`、`upload-ios.yml`）：`tested` 的 `tested-commit.sh` 通過之後，下一步檢查它交出來的那個提交

**複查範圍限排程啟動時最新的 `main`。** 若同一提交又被誤觸再驗，正式輪次可能不再符合條件。從該輪失效到排程複查之間，上傳仍讀到舊狀態。若 `main` 已前進，排程不回查舊提交。正式 app 指定舊提交時，仍以那個提交最後一筆 `full-flow` 為準。

### 上傳停下時

- **沒有狀態或仍在等待**。上傳工作不會等驗證結束。先確認該提交的正式驗證與本機 iOS 都通過，等狀態寫入再重新觸發。若 `main` 已前進，測試版要等新的提交也通過。
- **舊成功沒有正式輪次連結**。要用取得新資格的提交。啟用前的預備輪、演練、單獨的 Android 成功與本機診斷都不採認。
- **`error`**。排程複查既有成功時，無法確認同一輪仍有效。先查正式驗證紀錄和查證端輸出，排除原因後等下次排程或手動重測。
- **失敗或取消**。查看狀態連結及正式驗證紀錄。明確失敗後依[分類再驗規則](verified-checklist.md)處理。取消不能換取再驗。查不到結果或資料不全也會停下。

- **檢查的工作能取得什麼。** 這個工作沒有 secret。權杖能讀程式和 commit status（`permissions` 的 `contents: read`、`statuses: read`；正式 app 的 `tested` 另有 `actions: read`），經由管線交給 `curl`，不出現在命令列。status 的內容是寫它的人給的：錯誤訊息只印 GitHub 定義的四種 `state`，不印它的說明和連結
- **這個檢查防什麼。** 防的是把沒有跑過完整流程、或跑了沒有通過的提交上傳給測試者。commit status 是有這個程式庫寫入權限的帳號寫的；有寫入權限的人自己寫一筆 `success`，這個檢查擋不住
- **`worker/test/workflows.ts` 擋下的改動**：測試 app 的 `build` 不等 `full-flow`、沒有 `full-flow` 這個工作；正式 app 的 `tested` 少了檢查的那一步、檢查的是輸入而不是前一步交出來的提交；檢查失敗了還往下跑；檢查的工作的權杖能寫 commit status。腳本的測試在 `worker/test/full-flow-commit.test.ts`（[在本機檢查](local-checks.md)）
- **合併後才驗得到的事項**：GitHub 的 API 對這個權杖的回答。四個工作流程各在一個 `full-flow` 成功的提交上觸發一次，再在一個沒有 `full-flow` 的提交上觸發一次，確認工作流程停在第一個工作
