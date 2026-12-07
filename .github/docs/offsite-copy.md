## 每天抄副本

在 GitHub Actions 上可以檢查公開的紀錄目錄和清冊存檔是否已抄到 Cloudflare 以外（ADR-0033）。AWS 的角色、儲存桶和開張時的設定見[副本的 AWS](../../worker/docs/offsite-copy.md#抄副本的工作流程要照的)。

### 手動執行與核對

工作流程合併到 `main` 後，手動觸發測試的那份：

```sh
gh workflow run offsite-copy.yml --ref main
gh run list --workflow offsite-copy.yml --limit 5
gh run view <執行編號> --log
```

- 看 `published` 那一行的日期和筆數，再看 `listed and checked sizes`。後者的檔案數是筆數涵蓋的紀錄檔加上索引裡的清冊檔。
- `missing from copy` 是上傳前列出來的缺檔。比對同一天兩次執行的 `uploaded`，第二次不應再傳已抄好的寫滿檔。未滿檔附上指紋公布日，已抄過當天的檔案就沿用該版本。
- `sample passed` 每行列出一個從 S3 讀回核對過的檔和它的 SHA-256。最多抽三個，有兩種檔時兩種都抽。
- 驗證失敗時，步驟會印出檔名。待上傳的檔都驗過才開始上傳，所以 runner 的暫存空間要放得下這次待補的檔。列不出副本、第二次列檔發現缺檔或大小不符，以及抽檔內容不符，都會讓工作失敗。
- `Could not check` 表示有檔案或檢查所需的資料讀不到。看摘要和錯誤那一行，下次會重新列出副本的檔案並接著抄。這次執行的工作可能顯示成功，核對結果以摘要為準。

上線前照 [#110](https://github.com/iamreal-tw/iamreal/issues/110) 查排程執行摘要和缺檔補抄、待抄檔驗不過的自動測試。正式的儲存桶在開放收件前由 [#111](https://github.com/iamreal-tw/iamreal/issues/111) 啟用，先核對零筆紀錄時的首次公布和清冊副本。

### AWS 身分

用 runner 的 AWS CLI 呼叫 `sts assume-role-with-web-identity`，沿用 #102 驗過的方法。工作流程拿到的是一小時內到期的憑證，這一趟只用於設定的那個桶。清冊檔和紀錄檔以 `GLACIER_IR` 上傳，同時交給 S3 本機算出的 SHA-256。測試用的工作直接在 `main` 換身分，開張時的 environment 和信任政策由 #111 一起設定。
