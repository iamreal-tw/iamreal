## 主線驗證失敗時怎麼處理（#1603）

在 Actions 的 **Verify main**（`checks-verified-main.yml`）開啟失敗的執行，記下提交 S、執行編號和最先失敗的工作與步驟。[同一輪的五項檢查](verified-checklist.md)都驗 S，包括一般檢查、瀏覽器、iOS、電路冷重建和 Android 完整過卡。確認整輪、`verified` 工作及其 `Complete verified round` 步驟都成功，才算通過。

### 再驗一次，還是退回變更？

| 看到什麼 | 怎麼處理 |
|---|---|
| 日誌顯示機器或服務故障 | 排除故障後可選 `infrastructure` |
| 相同提交、相同輸入的測試時好時壞 | 確認是偶發失敗後可選 `flaky-test` |
| 同一錯誤能穩定重現，或程式確實壞了 | 作者直接提修復 PR。短時間修不好就提 PR 退回造成故障的變更，不必停下無關的合併 |
| 執行取消、缺少結果或無法查明原因 | 維護者先查清紀錄，不再驗、不放行。沒分到機器而取消也不例外 |

**只有基礎設施故障或偶發測試失敗可再驗一次。** 若 `main` 已前進，就看新提交的結果。否則確認 S 只有一輪 **Verify main**，由 `push` 觸發，且整輪和至少一個工作都已失敗或逾時（`failure` 或 `timed_out`）。

有手動觸發權限的人在 **Verify main → Run workflow** 選 `main`，填入原執行編號 `failed_run` 和分類 `reason`。也可把 `FAILED_RUN` 設為原執行編號後執行下列指令。偶發失敗時將 `infrastructure` 換成 `flaky-test`。

```sh
gh workflow run checks-verified-main.yml --ref main -f failed_run="$FAILED_RUN" -f reason=infrastructure
```

這會另開一輪，重驗全部五項。兩輪都只接受 `attempt 1`，不要在舊執行按 **Re-run failed jobs** 或 **Re-run all jobs**。再驗仍失敗就修復或退回，不開第三輪。修復或退回 PR 照常審查，合併後由新提交重新完整驗證。

### 測試站停在哪一版？

[#1606](https://github.com/iamreal-tw/iamreal/issues/1606) 切換前，兩站仍隨 `main` 各自部署。切換後，失敗的 S 不會部署。兩站可能還在用上一版，也可能正在部署先前已通過的提交。

依[兩站的部署紀錄](../../worker/docs/deploy-test.md#兩站的部署紀錄)分別查測試網站與設計師後台。用各站目前生效的版本 ID 比對該站上傳收據 `receipt.json` 的 `version_id`。找到相符的收據後，比較兩站的完整提交編號 `sha`。只查到上傳成功，無法確認生效版本時，記為「未知」。

若只有一站更新，先停止正式放行。由維護者決定補部署失敗的站，或恢復上一組仍合格且與資料相容的版本，再核對兩站。若漏驗或部署錯版，停止自動推進與正式放行。即使恢復原檢查，也要保留兩站同版限制。無法核實版本就凍結部署。資料另依[營運處置手冊](../../docs/playbooks/README.md)復原。
