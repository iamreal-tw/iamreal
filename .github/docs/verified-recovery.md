## 主線驗證失敗時怎麼處理（#1603）

在 Actions 的 **Verify main**（`checks-verified-main.yml`）開啟失敗的執行，記下提交 S、網址中 `/actions/runs/` 後的執行 ID 和最先失敗的工作與步驟。[同一輪的五項檢查](verified-checklist.md)都驗 S，包括一般檢查、瀏覽器、iOS、電路冷重建和 Android 完整過卡。確認整輪、`verified` 工作及其 `Complete verified round` 步驟都成功，才算通過。

### 再驗一次，還是退回變更？

| 看到什麼 | 怎麼處理 |
|---|---|
| 日誌顯示機器或服務故障 | 排除故障後可選 `infrastructure` |
| 相同提交、相同輸入的測試時好時壞 | 確認是偶發失敗後可選 `flaky-test` |
| 同一錯誤能穩定重現，或程式確實壞了 | 作者直接提修復 PR。短時間修不好就提 PR 退回造成故障的變更，不必停下無關的合併 |
| 執行取消、缺少結果或無法查明原因 | 維護者先查清紀錄，不再驗、不放行。沒分到機器而取消也不例外 |

**只有基礎設施故障或偶發測試失敗可再驗一次。** 若 `main` 已前進，就看新提交的結果。否則確認 S 只有一輪 **Verify main**，由 `push` 觸發，且整輪和至少一個工作都已失敗或逾時（`failure` 或 `timed_out`）。

有手動觸發權限的人在 **Verify main → Run workflow** 選 `main`，填入原執行 ID（`failed_run`）和分類（`reason`）。也可把 `FAILED_RUN` 設為原執行 ID 後執行下列指令。偶發失敗時將 `infrastructure` 換成 `flaky-test`。

```sh
gh workflow run checks-verified-main.yml --ref main -f failed_run="$FAILED_RUN" -f reason=infrastructure
```

這會另開一輪，重驗全部五項。兩輪都只接受 `attempt 1`，不要在舊執行按 **Re-run failed jobs** 或 **Re-run all jobs**。再驗仍失敗就修復或退回，不開第三輪。修復或退回 PR 照常審查，合併後由新提交重新完整驗證。

### 測試站停在哪一版？

S 未通過驗證，配對流程就不會部署 S。到 [Deploy verified test sites](https://github.com/iamreal-tw/iamreal/actions/workflows/deploy-verified-test.yml) 找最近一次整輪和 `Pair <提交 SHA> <後端版本 ID> <後台版本 ID>` 工作都成功的紀錄。這能確認兩站當時用過同一版。流程每次都重查最新已驗提交，所以要看 `Pair` 的 SHA，不能用通知的 SHA 推斷。

要查**現在**用哪一版，依[兩站的部署紀錄](../../worker/docs/deploy-test.md#兩站的部署紀錄)分別查 Cloudflare 上後端和設計師後台承接 100% 流量的版本 ID。逐站比對該站上傳收據 `receipt.json` 的 `version_id`，再比較兩份收據的完整提交編號 `sha`。只有上傳紀錄或查不到對應版本時，記為「未知」。

只有一站更新或版本不明時，停止正式放行。修正原因後，等下一次完整驗證成功，或由有權限的人執行 `gh workflow run deploy-verified-test.yml --ref main`。兩站都會重新部署，不能指定 SHA。若漏驗或部署錯版，維護者先停用配對入口並停止正式放行。資料另依[營運處置手冊](../../docs/playbooks/README.md)復原。
