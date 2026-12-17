## 每天抄副本

在 GitHub Actions 上可以檢查公開的紀錄目錄、清冊存檔和帳號擁有者的設定檔是否已抄到 Cloudflare 以外（ADR-0033）。AWS 的角色、儲存桶和開張時的設定見[副本的 AWS](../../worker/docs/offsite-copy.md#抄副本的工作流程要照的)。

### 手動執行與核對

副本桶只有一個寫者。寫入一律由 `offsite-copy` 工作流程執行；排程和手動觸發共用同一個 concurrency group。維護者透過工作流程重跑，勿直接用 CLI 寫桶。

工作流程合併到 `main` 後，手動觸發測試的那份：

```sh
gh workflow run offsite-copy.yml --ref main
gh run list --workflow offsite-copy.yml --limit 5
read -r run_id
gh run view "$run_id" --log
```

- 先看摘要的獨立指紋提交。每次從 `iamreal-tw/fingerprints` 取該分支當時的 HEAD（測試用 `ots-trial-redactions`，正式用 `main`），從同一個 commit 讀根目錄的 `fingerprints.jsonl`。正本的指紋檔必須以這份檔案起頭。獨立指紋涵蓋的紀錄逐筆重算雜湊；之後到最新公布筆數之間只靠正本。分支或檔案讀不到時整批失敗。讀到空檔時，摘要標明獨立涵蓋零筆。
- `waiting:` 列出第一行未固定的恢復及本次延後的遮蔽。整份證明紀錄與快照清單等到所有恢復固定才更新。獨立指紋比上一份清單增加三行仍在等待時，工作失敗。同一份資料重跑的期限相同。
- 等待時只核對清冊和當天的設定，`listed and checked sizes` 與抽樣也只涵蓋這些檔案。舊桶首次執行先核對現行版本、建立第一份清單，之後按清單的獨立指紋行數計算期限。
- 資料上傳並讀回通過後，最後才寫 `proof-log/offsite-snapshot.json` 並讀回。最新清單只固定遮蔽紀錄和紀錄分檔的版本及雜湊，另記獨立指紋提交、行數和前綴雜湊。整桶復原另取各清冊與最新日期設定鍵的現行版本，套用最新日期的設定前核對執行摘要。

- `missing from copy` 是上傳前列出來的缺檔。比對兩次執行的 `uploaded`。紀錄檔和遮蔽紀錄的 SHA-256 若和 S3 現行版本相同，即沿用該版。未滿檔只抄到公布的筆數，並記下上傳時的指紋公布日。遮蔽或恢復改寫的紀錄檔驗過後會多一個版本。非現行版本按 [S3 設定](../../worker/docs/offsite-copy.md#開張前調整兩個儲存桶)到期。
- `sample passed` 每行列出一個從 S3 讀回核對過的檔和它的 SHA-256。最多抽三個，另外逐一讀回每個新上傳的資料版本，有設定檔時一定核對它，有紀錄檔和清冊檔時各抽一個。
- 設定檔按執行開始時的台灣日期存到 `account-owner-settings/YYYY-MM-DD.jsonl`。逐行核對設定格式。同一天重跑只有位元組改變才新增同鍵的 S3 版本，之前的日期仍可直接列出。同日換版後，以現行版本和當次核對通過的雜湊比對。有檔但內容為空時照抄。來源回 404 時，成功摘要會寫 `no account-owner-settings.jsonl at source`。
- 驗證失敗時，步驟會印出檔名。待上傳的檔都驗過才開始上傳，所以 runner 的暫存空間要放得下這次待補的檔。列不出副本、第二次列檔發現缺檔或大小不符，以及抽檔內容不符，都會讓工作失敗。
- `could not check` 表示有檔案或檢查所需的資料讀不到。看摘要和錯誤那一行，下次會重新列出副本的檔案並接著抄。工作以非零結束。

正式的工作在開放收件前由 [#111](https://github.com/iamreal-tw/iamreal/issues/111) 啟用，先核對零筆紀錄時的首次公布。正式步驟叫 `Copy the production proof log and CRL archive`；後端第一次公布之前讀不到 `proof-log/fingerprints.jsonl`，工作以 `could not check` 結束，下一次會再試。排程執行摘要、缺檔補抄和待抄檔驗不過的演練留到上線後（[#110](https://github.com/iamreal-tw/iamreal/issues/110)）。

### AWS 身分

用 runner 的 AWS CLI 呼叫 `sts assume-role-with-web-identity`，沿用 #102 驗過的方法。工作流程拿到的是一小時內到期的憑證，這一趟只用於設定的那個桶。副本的檔案都以 `GLACIER_IR` 上傳，同時交給 S3 本機算出的 SHA-256。測試用的工作直接在 `main` 換身分；正式的工作在它自己的 environment `offsite-copy-production` 裡換身分（ADR-0033），角色的信任政策見[信任政策](../../worker/docs/offsite-copy.md#信任政策)。
