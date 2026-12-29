## 合併和發版分開

PR 的綠燈只回答能不能合併。兩個測試站只部署合併後通過完整驗證的提交。正式發布還要另行核准。

```text
PR 的檢查 → 合併佇列 → main ─┬→ Verify main ────────┬→ Deploy verified test sites
                             └→ Build test sites ──┘
```

### 這張 PR 能不能合？

看 PR 的 **Checks**。等基本檢查（`checks`）、票號（`ticket`）和這次改動[須等的其他檢查](../../CONTRIBUTING.md#完成的定義)通過，完成審查後排進[合併佇列](merge-queue.md)。佇列只做輕量檢查，合在一起才出現的錯誤可能到主線才發現。

### 這個提交驗過了嗎？測試站現在用哪一版？

- **查提交。** 在 [Verify main](https://github.com/iamreal-tw/iamreal/actions/workflows/checks-verified-main.yml) 找相同提交編號（SHA）成功的那一輪。要核實該提交的驗證資格，照[完整驗證清單](verified-checklist.md#唯讀回查)用完整 SHA 查 `exact`。
- **查兩站。** 在 [Deploy verified test sites](https://github.com/iamreal-tw/iamreal/actions/workflows/deploy-verified-test.yml) 找最近一次整輪和 `Pair <提交 SHA> <後端版本 ID> <設計師後台版本 ID>` 都成功的紀錄。部署時重查最新已驗提交，執行頁的 SHA 可能和 `Pair` 不同。`Pair` 記下兩站**當時**用的版本。要查**現在**，依[兩站的部署紀錄](../../worker/docs/deploy-test.md#兩站的部署紀錄)逐站比對生效的版本 ID 和上傳收據，讀出各自的 SHA。

### 看到取消、略過或失敗怎麼辦？

- **驗證已取消。** `main` 上有些提交還在等候就被新提交取代。被取代的提交沒有自己的驗證結果，下一輪會連同先前的變更一起驗。
- **部署已略過。** 驗證結束就會送出通知。若驗證取消或失敗，部署流程會留下「略過」的紀錄，這一輪沒有更新兩站。
- **測試站建置失敗。** `Build test sites` 失敗不影響驗證，部署時會重新建置一次。
- **驗證失敗。** 依[失敗處理手冊](verified-recovery.md)查明原因，決定能否再驗一次，或要修復、退回變更。

### 依用途找工作流程

| 用途 | [工作流程檔案](README.md) |
|---|---|
| 合併前 | `pr-description.yml`、`checks.yml`、`checks-browser.yml`、`checks-ios.yml`、`checks-circuits.yml`、`android-flow.yml` |
| 合併後驗證 | `checks-verified-main.yml` 同一輪呼叫上列五項檢查，票號除外 |
| 部署測試站 | `deploy-test-build.yml` 在合併時建置。驗證通過後，`deploy-verified-test.yml` 依序呼叫 `deploy-test.yml`、`deploy-studio-test.yml` |
| 上傳 app | `upload-android-test.yml`、`upload-android.yml`、`upload-ios-test.yml`、`upload-ios.yml` |
| 定時 | `ios-card-proof-nightly.yml`、`offsite-copy.yml`、`reverify.yml`、`watch-test.yml` |
| 輔助 | `cache.yml`、`rerun-ios.yml` |
