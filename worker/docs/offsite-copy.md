## 副本的 AWS

副本（ADR-0033）放在 AWS S3。這一份寫維護者在 AWS 上建了什麼、怎麼照著重建，和抄副本的工作流程（[#106](https://github.com/iamreal-tw/iamreal/issues/106)）要用到的名稱。2026-12-06 建立（[#102](https://github.com/iamreal-tw/iamreal/issues/102)，在 GitHub Actions 上驗證的結果也在那裡）。AWS 的後台、帳號和登入只有維護者能動（ADR-0029）。

### 建了什麼

| 在哪裡 | 是什麼 | 抄副本靠它的地方 |
|---|---|---|
| AWS Organizations | 維護者個人的 AWS 帳號是組織的管理帳號；副本放在另一個成員帳號 `iamreal-offsite`（`403602306923`）。帳單合併到管理帳號 | 副本和管理帳號的資源分開 |
| 成員帳號的登入 | IAM Identity Center 的一個使用者和權限集 `iamreal-offsite-admin`（`AdministratorAccess`，一次 1 小時），只指派到這個成員帳號；每次登入都要 MFA。成員帳號沒有 root 密碼、沒有 IAM 使用者，所以沒有長期的存取金鑰 | 維護者改設定、核對 |
| 帳號的封鎖公開存取 | 成員帳號層級四項全開 | 之後建的儲存桶也不能被設成公開 |
| 儲存桶 `iamreal-offsite-test` | `us-east-1`；開物件版本；**不鎖**（測試的證明紀錄會清空，ADR-0028） | 測試的證明紀錄的副本 |
| 儲存桶 `iamreal-offsite-prod` | `us-east-1`；開物件版本；物件鎖定功能已開啟；開張前停用預設保留 | 正式的證明紀錄的副本，正式的工作啟用後（#111）每天抄 |
| 兩個儲存桶共同的 | 封鎖公開存取全開、物件擁有權 `BucketOwnerEnforced`（不用 ACL）、預設加密 SSE-S3、儲存桶政策只擋不走 HTTPS 的請求。非現行版本 30 天到期（見下節） | |
| IAM 的 OIDC 提供者 | `https://token.actions.githubusercontent.com`，audience `sts.amazonaws.com` | GitHub Actions 用 OIDC 換身分，不存金鑰 |
| IAM 角色 `iamreal-offsite-copy` | 測試用：只有這個程式庫的 `main` 換得到（[信任政策](#信任政策)），換到之後只能列出、讀、新增測試桶（[權限政策](#權限政策)），一次最多 1 小時 | 抄副本的測試工作：`arn:aws:iam::403602306923:role/iamreal-offsite-copy` |
| IAM 角色 `iamreal-offsite-copy-prod` | 正式用：只有這個程式庫 `main` 上、在 environment `offsite-copy-production` 裡的工作換得到，換到之後只能列出、讀、新增正式桶，一次最多 1 小時（[#111](https://github.com/iamreal-tw/iamreal/issues/111)） | 抄副本的正式工作：`arn:aws:iam::403602306923:role/iamreal-offsite-copy-prod` |
| 預算 | 管理帳號上一個每月的成本預算，超過或預估會超過時寄信給維護者 | 抄錯一大批時，早一點知道 |

### 開張前調整兩個儲存桶

AWS 官方文件查閱於 2026-12-07。

- **新上傳的版本是否上鎖**。AWS 在 `DefaultRetention` 寫道：“The container element for optionally specifying the default Object Lock retention settings for new objects placed in the specified bucket.” 儲存桶可保留 Object Lock 功能並移除預設保留。依文件，保留期限和 legal hold 都作用在個別版本。停用預設保留後，本排程上傳的新版本不帶個別保留或 legal hold，因此不上鎖。已上傳的版本保留原設定，桶的 Object Lock 功能也會維持開啟。[DefaultRetention](https://docs.aws.amazon.com/AmazonS3/latest/API/API_DefaultRetention.html) [移除預設保留](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-configure.html) [Object Lock 的作用範圍](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- **非現行版本到期是否生效**。AWS 寫道：“Object lifecycle management configurations continue to function normally on protected objects, including placing delete markers.” 同一段說明 S3 Lifecycle 無法刪除鎖定中的版本。排程上傳的未鎖定版本成為非現行後，可由 `NoncurrentVersionExpiration` 永久刪除，即使桶仍啟用 Object Lock。[Object Lock 與生命週期](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html) [NoncurrentVersionExpiration](https://docs.aws.amazon.com/AmazonS3/latest/API/API_NoncurrentVersionExpiration.html)
- S3 從新版本上傳、舊版本成為非現行時算 30 天，將到期時間進位到下一個 UTC 午夜，再排程刪除。實際刪除可能晚於到期；實際刪除由服務商排程。[到期日算法](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html#non-current-days-calculations) [到期與刪除時間](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-expire-general-considerations.html)

#### 遮蔽後核對副本

下一次排程成功後，確認受影響的分檔已換為遮蔽版。含名字的舊版從被取代時起算 30 天，到期後由 S3 排程刪除，實際刪除可能更晚。漏跑、抄寫失敗或分檔仍在等待時，仍為現行的含名版尚未開始計時。摘要列出因未固定恢復而延後的遮蔽。遮蔽通常在下一次抄副本時跟上；只要正本還有未固定的恢復，全部遮蔽都等到恢復固定。獨立指紋比最近一次清單增加三行仍在等待，就依[排程故障手冊](../../docs/playbooks/offsite-copy-failure.md)處理。

以下由維護者用成員帳號的短期管理身分操作。先做測試桶，再做尚未收第一筆的正式桶。

1. **測試桶 `iamreal-offsite-test`**。在 S3 的 Properties 確認 Bucket Versioning 是 Enabled，Object Lock 維持 Disabled。在 Management 看現有生命週期規則。新增一條規則涵蓋桶內所有物件，只選「Permanently delete noncurrent versions of objects」，日數填 30，留空要保留的較新非現行版本數。保留原有規則，確認適用的規則沒有另設現行版本到期。照下方唯讀指令核對。
2. **正式桶 `iamreal-offsite-prod`**。啟用正式排程的 PR 合併前，用 `aws s3api list-object-versions --bucket iamreal-offsite-prod` 確認沒有物件版本或刪除標記。有任何版本時，先核對是否仍受保留或 legal hold，交由維護者確認後才啟用。保持 Bucket Versioning 為 Enabled。在 Properties → Object Lock → Edit，把 Default retention 設成 Disable，儲存後照下方唯讀指令核對。接著在 Management 照測試桶加同一條 30 天規則。正式排程和開放收件依 [#111](https://github.com/iamreal-tw/iamreal/issues/111) 的順序進行。
3. **唯讀核對**。兩個桶各查一次，將 `bucket` 設為這次要查的桶名。

   ```sh
   export AWS_PROFILE=iamreal-offsite-admin AWS_REGION=us-east-1
   bucket=iamreal-offsite-test  # 正式核對改為 iamreal-offsite-prod
   aws s3api get-bucket-versioning --bucket "$bucket"
   aws s3api get-object-lock-configuration --bucket "$bucket"
   aws s3api get-bucket-lifecycle-configuration --bucket "$bucket"
   ```

   兩桶的版本都應為 `Enabled`。測試桶未設定 Object Lock 時會回 `ObjectLockConfigurationNotFoundError`。正式桶應回 `ObjectLockEnabled: Enabled`，沒有 `Rule.DefaultRetention`。兩桶都應有一條 `Enabled` 規則涵蓋所有物件，`NoncurrentVersionExpiration.NoncurrentDays` 為 `30`，未設定 `NewerNoncurrentVersions`。核對適用規則沒有 `Expiration`。正式桶啟用前確認 `Versions` 和 `DeleteMarkers` 都是空的。排程有紀錄後，以有 `s3:ListBucketVersions`、`s3:GetObjectVersion`、`s3:GetObjectRetention` 和 `s3:GetObjectLegalHold` 權限的成員帳號 profile 查現行版本，記下舊版的 ID，到期後再查它是否已刪除。

   ```sh
   key=proof-log/0000000000000000.jsonl
   aws s3api list-object-versions --bucket "$bucket" --prefix "$key"
   version=$(aws s3api list-object-versions --bucket "$bucket" --prefix "$key" --output json |
     jq -er --arg key "$key" '.Versions[] | select(.Key == $key and .IsLatest) | .VersionId')
   aws s3api head-object --bucket "$bucket" --key "$key" --version-id "$version"
   ```

   新版的回應應無保留模式、保留到期日或啟用的 legal hold。測試桶可演練非現行版本到期；正式桶仍須另核對實際的 Object Lock 設定與第一個版本。

### 抄副本的工作流程要照的

- 副本桶只有一個寫者。寫入一律由 `offsite-copy` 工作流程執行；排程和手動觸發共用同一個 concurrency group。維護者透過工作流程重跑，勿直接用 CLI 寫桶。 命令和腳本在工作流程外執行須明確指定 `-allow-outside-workflow` 並會印出警告。該旗標供隔離環境使用。
- 快照清單固定遮蔽紀錄與紀錄分檔的鍵、版本及雜湊。復原時清冊取各鍵的現行版本，設定取最新日期鍵的現行版本並核對執行摘要。獨立指紋只能延續；分支停更時依[故障手冊](../../docs/playbooks/offsite-copy-failure.md)處理。
- 區域 `us-east-1`；角色和儲存桶的名稱照上面的表，是設定
- 上傳時指定儲存類別 `GLACIER_IR`，由上傳指令直接指定
- 上傳時帶 SHA-256（`--checksum-algorithm SHA256` 加上算好的值），由 S3 核對。AWS 對設有 Object Lock 保留期限的物件要求上傳時帶 `Content-MD5` 或 checksum 的標頭。[AWS 上傳完整性要求](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html#object-lock-put-object)
- 角色沒有 `s3:ListBucketVersions`：列檔只看得到每個檔名最新的版本
- 寫入清單前，核對角色能對清單鍵執行 `s3:PutObject`、`s3:GetObject`，也能以 `s3:GetObjectVersion` 讀回指定版本。首次建立使用 `If-None-Match: *`，更新使用原清單的 ETag 作 `If-Match`。工作階段政策已有這些權限。[S3 條件式寫入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)
- 工作流程的工作階段政策只允許讀寫該桶的 `proof-log/`、`crl/` 和 `account-owner-settings/`。設定檔以台灣日期做鍵。同日重跑先逐行驗格式，只有位元組不同才新增版本，排程以 `s3:GetObjectVersion` 讀回指定版本
- 正式儲存桶留給正式排程。用測試桶核對新版本與到期規則

### 執行抄副本

`offsite-copy.yml` 每天台灣時間 00:45 抄到 `iamreal-offsite-test`。合併後可用 `gh workflow run offsite-copy.yml --ref main` 手動觸發。檢查執行摘要和 `Copy the test proof log and CRL archive` 的紀錄。缺檔、補抄和抽檔結果會逐檔印出。下載不到時工作失敗，下一次從列檔接著查。執行步驟和驗收見[每天抄副本](../../.github/docs/offsite-copy.md)。

測試證明紀錄清空時，由維護者一起清掉測試副本目前的 `proof-log/` 鍵，避免同名紀錄檔沿用清空前的副本。清冊存檔照舊留著。正式的那份從 #111 起每天抄到 `iamreal-offsite-prod`，在 environment `offsite-copy-production` 裡換正式角色的身分（[信任政策](#信任政策)）。

### 測試指紋換代

兩庫維護者先約定清空日期，暫停測試副本及獨立指紋的試跑，等在途工作結束。指紋庫維護者封存舊的三欄資料，從五欄檢查器與空指紋檔的提交建立 `ots-trial-redactions`，再把試跑接到新分支。島民證明維護者依清空手冊切換測試正本與測試副本，確認副本工作流程的測試分支設定和指紋庫相同。兩邊核對首個實際公布日、筆數和遮蔽前綴後恢復排程，留下首次成功的提交及副本清單。正式分支使用 `main`。分支上的空檔代表獨立尚未涵蓋任何一筆，無法取得分支或檔案時先修正接線。[指紋庫交接手冊](https://github.com/iamreal-tw/fingerprints/blob/fingerprint-redactions/docs/trial-cutover.md) · [清空測試紀錄](clear-test-proof-log.md)

### 照著重建

在維護者自己的電腦上用 AWS CLI 2.32 以上。登入一律用短期的方式，不產生存取金鑰：管理帳號用 `aws login`（瀏覽器登入，最多 12 小時，[sign-in](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)），用完 `aws logout`；成員帳號用身分中心的 `aws sso login`。

1. **成員帳號**（管理帳號）：Organizations 要是 All features。先在管理帳號設定 `AWS_PROFILE` 和 `member_email`，只送一次建立請求。保存回傳的請求 ID，等狀態為 `SUCCEEDED` 才取成員帳號 ID。若為 `FAILED`，讀取 FailureReason 後處理。[AWS CreateAccount](https://docs.aws.amazon.com/organizations/latest/APIReference/API_CreateAccount.html)

   ```sh
   export AWS_REGION=us-east-1
   request=$(aws organizations create-account --account-name iamreal-offsite --email "${member_email:?}" --role-name OrganizationAccountAccessRole --query CreateAccountStatus.Id --output text)
   aws organizations describe-create-account-status --create-account-request-id "$request"
   ```

   下一步使用回應裡的 AccountId；重建到另一個帳號時，角色 ARN、OIDC 信任政策、身分中心指派及工作流程也要使用新 ID。這個 email 是成員帳號 root 的登入名稱，也是找回 root 的地方，要收得到信。帳號存在時這個地址不能再註冊別的 AWS 帳號；要關掉帳號前先把它換掉，關閉時登記的地址之後不能再當任何 AWS 帳號的主要 email（[closing](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-closing.html)）。換的做法：組織開 Account Management 的 trusted access，`aws account start-primary-email-update`，再用寄到新地址的驗證碼 `accept-primary-email-update`
2. **身分中心**（管理帳號）：建使用者（`aws identitystore create-user`）、權限集（`aws sso-admin create-permission-set`，掛 `AdministratorAccess`，`PT1H`），只指派到成員帳號（`create-account-assignment`）。設密碼和 MFA 要在後台：Users → Reset password → 寄信；Settings → Authentication 設成每次登入都要 MFA、沒有裝置的人登入時要先綁
   設定對應成員帳號 ID 的 SSO profile，再執行 `aws sso login --profile iamreal-offsite-admin`。以下在同一個 shell 使用該身分。

   ```sh
   export AWS_PROFILE=iamreal-offsite-admin AWS_REGION=us-east-1
   member_id=$(aws sts get-caller-identity --query Account --output text)
   ```

3. **帳號的封鎖公開存取**（成員帳號）：`aws s3control put-public-access-block --account-id "$member_id" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true`
4. **儲存桶**（成員帳號，`us-east-1`），兩個桶各做一次。
   ```sh
   (
   set -e
   for bucket in iamreal-offsite-test iamreal-offsite-prod; do
     aws s3api create-bucket --bucket "$bucket"
     aws s3api put-bucket-versioning --bucket "$bucket" --versioning-configuration Status=Enabled
     policy=$(jq -nc --arg arn "arn:aws:s3:::$bucket" '{Version:"2012-10-17",Statement:[{Sid:"DenyInsecureTransport",Effect:"Deny",Principal:"*",Action:"s3:*",Resource:[$arn,($arn+"/*")],Condition:{Bool:{"aws:SecureTransport":"false"}}}]}')
     aws s3api put-bucket-policy --bucket "$bucket" --policy "$policy"
   done
   )
   ```
5. **OIDC 提供者**：`aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com`。不填 thumbprint：AWS 用自己信任的根憑證驗 GitHub（[OIDC provider](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc.html)）
6. **角色**，兩個角色各做一次：測試用 `role=iamreal-offsite-copy bucket=iamreal-offsite-test sub=repo:iamreal-tw@356097400/iamreal@1456242962:ref:refs/heads/main`，正式用 `role=iamreal-offsite-copy-prod bucket=iamreal-offsite-prod sub=repo:iamreal-tw@356097400/iamreal@1456242962:environment:offsite-copy-production`。先依下方兩節產生 `trust.json` 及 `perm.json`，再執行 `aws iam create-role --role-name "$role" --assume-role-policy-document file://trust.json --max-session-duration 3600`，再 `aws iam put-role-policy --role-name "$role" --policy-name offsite-copy-add-read-list --policy-document file://perm.json`。已有的角色用 `aws iam update-assume-role-policy --role-name "$role" --policy-document file://trust.json` 換信任政策，`put-role-policy` 同名會覆蓋原本的權限政策
7. **預算**（管理帳號，後台）：Billing and Cost Management → Budgets → 範本 Monthly cost budget。2026-09-30 之後新加的收件地址要先點驗證信，沒點就收不到通知
8. **正式桶的 Object Lock 功能**，建立空桶後啟用，預設保留保持停用：
   ```sh
   aws s3api put-object-lock-configuration --bucket iamreal-offsite-prod \
     --object-lock-configuration '{"ObjectLockEnabled":"Enabled"}'
   ```
9. **兩桶的生命週期與 GitHub 驗證**。依[開張前調整兩個儲存桶](#開張前調整兩個儲存桶)新增並核對 30 天規則，再到 GitHub 驗證短期身分（[怎麼核對](#怎麼核對)）。

#### 信任政策

```sh
jq --arg account "${member_id:?}" --arg sub "${sub:?}" '.Statement[0].Principal.Federated = ("arn:aws:iam::" + $account + ":oidc-provider/token.actions.githubusercontent.com")
  | .Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] = $sub' > trust.json <<'JSON'
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {"Federated": "arn:aws:iam::403602306923:oidc-provider/token.actions.githubusercontent.com"},
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {"StringEquals": {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "repo:iamreal-tw@356097400/iamreal@1456242962:ref:refs/heads/main"
    }}
  }]
}
JSON
```

`sub` 裡的數字是組織和程式庫的 ID：2026-07-15 之後建的程式庫，GitHub 預設的 `sub` 帶這兩個 ID，程式庫改名或有人建同名的程式庫都換不到（[OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)「Immutable subject claims」）。這個程式庫是 2026-11-13 建的，#102 的驗證印出的就是這個格式。

**正式的工作**（[#111](https://github.com/iamreal-tw/iamreal/issues/111)）掛在它自己的 environment `offsite-copy-production`，GitHub 發的 `sub` 是 environment 的格式：`repo:iamreal-tw@356097400/iamreal@1456242962:environment:offsite-copy-production`（照 [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc) 推的，程式庫的 `sub` 設定是預設加不可變的 ID；第一次正式執行之前沒有在 GitHub 上看過）。正式角色 `iamreal-offsite-copy-prod` 只信任這一個 `sub`，權限只給正式桶；測試角色 `iamreal-offsite-copy` 只信任分支的 `sub`，權限只給測試桶。這樣 `main` 上不在這個 environment 裡的工作，換不到能寫正式桶的身分（ADR-0033）。在 GitHub 的 Settings → Environments 建 `offsite-copy-production`，部署分支只限 `main`，不放 secret、不設審核者（排程不能等人核准）。換不到身分時，`Copy the production proof log and CRL archive` 那一步會印 `AccessDenied` 和 `AssumeRoleWithWebIdentity`；先核對信任政策的 `sub` 和 environment 的名稱一字不差。

#### 權限政策

```sh
jq --arg bucket "arn:aws:s3:::${bucket:?}" '.Statement[0].Resource = $bucket | .Statement[1].Resource = ($bucket + "/*")' > perm.json <<'JSON'
{
  "Version": "2012-10-17",
  "Statement": [
    {"Sid": "List", "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "BUCKET"},
    {"Sid": "ReadAndAdd", "Effect": "Allow", "Action": ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject"],
     "Resource": "BUCKET/*"},
    {"Sid": "NeverDestroyOrReconfigure", "Effect": "Deny",
     "Action": ["s3:DeleteObject", "s3:DeleteObjectVersion", "s3:DeleteBucket*",
                "s3:PutBucket*", "s3:PutLifecycleConfiguration", "s3:PutEncryptionConfiguration",
                "s3:PutObjectRetention", "s3:PutObjectLegalHold", "s3:BypassGovernanceRetention",
                "s3:PutObjectAcl", "s3:PutObjectVersionAcl"],
     "Resource": "*"}
  ]
}
JSON
```

做不到的是前兩段沒給的；第三段明確拒絕，是之後有人多給了權限時的保險。`PutObject` 碰到同名的檔是多一個版本，蓋不掉舊的。

### 怎麼核對

用成員帳號的 profile 對兩桶各跑一次，`role_name` 換成那個桶的角色（正式桶是 `iamreal-offsite-copy-prod`）；也拿另一個桶模擬，`PutObject` 應是 `implicitDeny`，確認角色的隔離。

```sh
export AWS_PROFILE=iamreal-offsite-admin AWS_REGION=us-east-1
bucket=iamreal-offsite-test
role_name=iamreal-offsite-copy
role_arn=$(aws iam get-role --role-name "$role_name" --query Role.Arn --output text)
aws s3api get-bucket-versioning --bucket "$bucket"             # Enabled
aws s3api get-public-access-block --bucket "$bucket"           # 四項 true
aws s3api get-bucket-ownership-controls --bucket "$bucket"     # BucketOwnerEnforced
aws s3api get-bucket-policy-status --bucket "$bucket"          # IsPublic false
aws s3api get-object-lock-configuration --bucket iamreal-offsite-prod   # Enabled, no DefaultRetention
aws s3api get-bucket-lifecycle-configuration --bucket "$bucket"              # NoncurrentDays: 30
aws iam simulate-principal-policy --policy-source-arn "$role_arn" \
  --action-names s3:PutObject s3:GetObject s3:GetObjectVersion s3:DeleteObject s3:DeleteObjectVersion \
  --resource-arns "arn:aws:s3:::$bucket/proof-log/0000000000000000.jsonl"                      # allowed, allowed, allowed, explicitDeny, explicitDeny
aws iam simulate-principal-policy --policy-source-arn "$role_arn" \
  --action-names s3:PutLifecycleConfiguration --resource-arns "arn:aws:s3:::$bucket" # explicitDeny
```

模擬器只看權限政策；誰換得到身分（信任政策）要在 GitHub Actions 上實際跑才看得到。#102 用一個暫時的工作流程跑過（[#1164](https://github.com/iamreal-tw/iamreal/pull/1164)，驗完拿掉），要再驗一次就把它還原回來：手動觸發 `main` 要換得到，換到後上傳、讀回、列出成功，刪除和改設定是 `AccessDenied`；別的分支、別的程式庫要換不到。

### 做的時候看到的

- 保留期限的檢查拿不到 `AccessDenied` 的結果：`put-object-retention` 填過去的日期時，S3 先回「日期要在未來」，不會走到權限的檢查。#102 那一項因此沒驗到，模擬器的結果是明確拒絕
- 那個暫時的工作流程不用第三方的 action：runner 上的 `aws` CLI 直接拿 OIDC 的 token 呼叫 `sts assume-role-with-web-identity`
