## 每天抄副本

在 GitHub Actions 上可以檢查公開的紀錄目錄、清冊存檔和帳號主人的設定檔是否已抄到 Cloudflare 以外（ADR-0033）。AWS 的角色、儲存桶和開張時的設定見[副本的 AWS](../../worker/docs/offsite-copy.md#抄副本的工作流程要照的)。

### 手動執行與核對

工作流程合併到 `main` 後，手動觸發測試的那份：

```sh
gh workflow run offsite-copy.yml --ref main
gh run list --workflow offsite-copy.yml --limit 5
read -r run_id
gh run view "$run_id" --log
```

- 先看摘要的獨立指紋提交。每次從 `iamreal-tw/fingerprints` 取該分支當時的 HEAD（測試用 `ots-trial-redactions`，正式用 `main`），從同一個 commit 讀根目錄的 `fingerprints.jsonl`。正本的指紋檔必須以這份檔案起頭。獨立指紋涵蓋的紀錄逐筆重算雜湊；之後到最新公布筆數之間只靠正本。分支或檔案讀不到時整批失敗。讀到空檔時，摘要標明獨立涵蓋零筆。
- `waiting:` 列出第一行未固定的 restore、後面暫緩的行數，以及因此尚未開始計時的遮蔽。若同檔有較早的遮蔽，摘要列出組成分檔時取自副本的序號。獨立指紋檔已有三個公布日晚於該 restore 的日期仍未固定它時，工作失敗。同一份資料重跑會得到相同的期限判定。
- `listed and checked sizes` 和抽樣的範圍包括本次可抄的紀錄檔、遮蔽紀錄、清冊和當天的設定。等待而沿用副本資料行的分檔排除在這兩項統計之外，組好的內容仍須先通過雜湊鏈及遮蔽核對。
- 資料上傳並讀回通過後，最後才寫 `proof-log/offsite-snapshot.json` 並讀回。整桶復原取最新清單列的鍵與版本，清單記下獨立庫的提交及已接受的遮蔽行數。

- `missing from copy` 是上傳前列出來的缺檔。比對兩次執行的 `uploaded`。紀錄檔和遮蔽紀錄的 SHA-256 若和 S3 現行版本相同，即沿用該版。未滿檔只抄到公布的筆數，並記下上傳時的指紋公布日。遮蔽或恢復改寫的紀錄檔驗過後會多一個版本。非現行版本按 [S3 設定](../../worker/docs/offsite-copy.md#開張前調整兩個儲存桶)到期。
- `sample passed` 每行列出一個從 S3 讀回核對過的檔和它的 SHA-256。最多抽三個，另外逐一讀回每個新上傳的資料版本，有設定檔時一定核對它，有紀錄檔和清冊檔時各抽一個。
- 設定檔按執行開始時的台灣日期存到 `account-owner-settings/YYYY-MM-DD.jsonl`。逐行核對設定格式。同一天重跑只有位元組改變才新增同鍵的 S3 版本，之前的日期仍可直接列出。同一天以最近一次核對通過的版本為準。有檔但內容為空時照抄。來源回 404 時，成功摘要會寫 `no account-owner-settings.jsonl at source`。
- 驗證失敗時，步驟會印出檔名。待上傳的檔都驗過才開始上傳，所以 runner 的暫存空間要放得下這次待補的檔。列不出副本、第二次列檔發現缺檔或大小不符，以及抽檔內容不符，都會讓工作失敗。
- `could not check` 表示有檔案或檢查所需的資料讀不到。看摘要和錯誤那一行，下次會重新列出副本的檔案並接著抄。工作以非零結束。

上線前照 [#110](https://github.com/iamreal-tw/iamreal/issues/110) 查排程執行摘要和缺檔補抄、待抄檔驗不過的自動測試。正式的儲存桶在開放收件前由 [#111](https://github.com/iamreal-tw/iamreal/issues/111) 啟用，先核對零筆紀錄時的首次公布和清冊副本。

### AWS 身分

用 runner 的 AWS CLI 呼叫 `sts assume-role-with-web-identity`，沿用 #102 驗過的方法。工作流程拿到的是一小時內到期的憑證，這一趟只用於設定的那個桶。副本的檔案都以 `GLACIER_IR` 上傳，同時交給 S3 本機算出的 SHA-256。測試用的工作直接在 `main` 換身分，開張時的 environment 和信任政策由 #111 一起設定。
