## 副本的 AWS

副本（ADR-0033）放在 AWS S3。這一份寫維護者在 AWS 上建了什麼、怎麼照著重建，和抄副本的工作流程（[#106](https://github.com/iamreal-tw/iamreal/issues/106)）要用到的名稱。2026-12-06 建立（[#102](https://github.com/iamreal-tw/iamreal/issues/102)，在 GitHub Actions 上驗證的結果也在那裡）。AWS 的後台、帳號和登入只有維護者能動（ADR-0029）。

### 建了什麼

| 在哪裡 | 是什麼 | 抄副本靠它的地方 |
|---|---|---|
| AWS Organizations | 維護者個人的 AWS 帳號是組織的管理帳號；副本放在另一個成員帳號 `iamreal-offsite`（`403602306923`）。帳單合併到管理帳號 | 要提早清掉被鎖住的東西，只能關掉帳號；放在成員帳號，關掉它不會動到別的東西 |
| 成員帳號的登入 | IAM Identity Center 的一個使用者和權限集 `iamreal-offsite-admin`（`AdministratorAccess`，一次 1 小時），只指派到這個成員帳號；每次登入都要 MFA。成員帳號沒有 root 密碼、沒有 IAM 使用者，所以沒有長期的存取金鑰 | 維護者改設定、核對 |
| 帳號的封鎖公開存取 | 成員帳號層級四項全開 | 之後建的儲存桶也不能被設成公開 |
| 儲存桶 `iamreal-offsite-test` | `us-east-1`；開物件版本；**不鎖**（測試的證明紀錄會清空，ADR-0028） | 測試的證明紀錄的副本 |
| 儲存桶 `iamreal-offsite-prod` | `us-east-1`；開物件版本；**物件鎖定 compliance 模式，預設保留 90 天** | 正式的證明紀錄的副本，開張當天才開始抄 |
| 兩個儲存桶共同的 | 封鎖公開存取全開、物件擁有權 `BucketOwnerEnforced`（不用 ACL）、預設加密 SSE-S3、儲存桶政策只擋不走 HTTPS 的請求。不設生命週期規則 | |
| IAM 的 OIDC 提供者 | `https://token.actions.githubusercontent.com`，audience `sts.amazonaws.com` | GitHub Actions 用 OIDC 換身分，不存金鑰 |
| IAM 角色 `iamreal-offsite-copy` | 只有這個程式庫的 `main` 換得到（[信任政策](#信任政策)），換到之後只能列出、讀、新增（[權限政策](#權限政策)），一次最多 1 小時 | 抄副本的工作流程：`arn:aws:iam::403602306923:role/iamreal-offsite-copy` |
| 預算 | 管理帳號上一個每月的成本預算，超過或預估會超過時寄信給維護者 | 抄錯一大批時，早一點知道 |

**鎖住的是每個版本，從它上傳起 90 天。** 同一個檔名再上傳一次，是多一個版本，舊的還在、照樣鎖著；還沒寫滿的最後一檔每天多一個版本。90 天內誰都刪不掉、蓋不掉，連 root 也一樣；保留期限只能延長、不能縮短。90 天後檔案照樣留著，只是有權限的人刪得掉。儲存桶的預設期限之後可以改，改了只影響之後上傳的版本（文件寫的是上傳時才算到期日，沒有直接寫改了會怎樣）。整個儲存桶的物件鎖定和物件版本開了就關不掉（[Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)）。

### 抄副本的工作流程要照的

- 區域 `us-east-1`；角色和儲存桶的名稱照上面的表，是設定
- 上傳時指定儲存類別 `GLACIER_IR`：不用生命週期規則轉。文件沒有寫被 compliance 鎖住的版本能不能轉儲存類別、轉了鎖還在不在，直接傳就不用碰這件事
- 上傳時帶 SHA-256（`--checksum-algorithm SHA256` 加上算好的值），由 S3 核對。有物件鎖定的儲存桶，上傳本來就要帶 `Content-MD5` 或 checksum 的標頭
- 角色沒有 `s3:ListBucketVersions`：列檔只看得到每個檔名最新的版本
- 工作流程的工作階段政策只允許讀寫該桶的 `proof-log/`、`crl/` 和 `account-owner-settings/`。設定檔以台灣日期做鍵。同日重跑會新增該鍵的版本，取回特定版本由維護者操作
- 不能用正式的儲存桶試東西：傳上去的任何版本都鎖 90 天，之後也會留著，除非維護者手動刪

### 執行抄副本

`offsite-copy.yml` 每天台灣時間 00:45 抄到 `iamreal-offsite-test`。合併後可用 `gh workflow run offsite-copy.yml --ref main` 手動觸發。檢查執行摘要和 `Copy the test proof log and CRL archive` 的紀錄。缺檔、補抄和抽檔結果會逐檔印出。下載不到時摘要顯示 `Could not check`，下一次從列檔接著查。執行步驟和驗收見[每天抄副本](../../.github/docs/offsite-copy.md)。

測試證明紀錄清空時，由維護者一起清掉測試副本目前的 `proof-log/` 鍵，避免同名紀錄檔沿用清空前的副本。清冊存檔照舊留著。正式的那份留到 #111，屆時先照[信任政策](#信任政策)核對 environment 的 OIDC 身分和規則，再啟用。

### 照著重建

在維護者自己的電腦上用 AWS CLI 2.32 以上。登入一律用短期的方式，不產生存取金鑰：管理帳號用 `aws login`（瀏覽器登入，最多 12 小時，[sign-in](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)），用完 `aws logout`；成員帳號用身分中心的 `aws sso login`。

1. **成員帳號**（管理帳號）：Organizations 要是 All features。`aws organizations create-account --account-name iamreal-offsite --email <沒有註冊過 AWS 的地址> --role-name OrganizationAccountAccessRole`。這個 email 是成員帳號 root 的登入名稱，也是找回 root 的地方，要收得到信。帳號存在時這個地址不能再註冊別的 AWS 帳號；要關掉帳號前先把它換掉，關閉時登記的地址之後不能再當任何 AWS 帳號的主要 email（[closing](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-closing.html)）。換的做法：組織開 Account Management 的 trusted access，`aws account start-primary-email-update`，再用寄到新地址的驗證碼 `accept-primary-email-update`
2. **身分中心**（管理帳號）：建使用者（`aws identitystore create-user`）、權限集（`aws sso-admin create-permission-set`，掛 `AdministratorAccess`，`PT1H`），只指派到成員帳號（`create-account-assignment`）。設密碼和 MFA 要在後台：Users → Reset password → 寄信；Settings → Authentication 設成每次登入都要 MFA、沒有裝置的人登入時要先綁
3. **帳號的封鎖公開存取**（成員帳號）：`aws s3control put-public-access-block --account-id 403602306923 --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true`
4. **儲存桶**（成員帳號，`us-east-1`），兩個各做一次，`<桶>` 換成名稱：
   ```sh
   aws s3api create-bucket --bucket <桶>
   aws s3api put-bucket-versioning --bucket <桶> --versioning-configuration Status=Enabled
   aws s3api put-bucket-policy --bucket <桶> --policy '{"Version":"2012-10-17","Statement":[{"Sid":"DenyInsecureTransport","Effect":"Deny","Principal":"*","Action":"s3:*","Resource":["arn:aws:s3:::<桶>","arn:aws:s3:::<桶>/*"],"Condition":{"Bool":{"aws:SecureTransport":"false"}}}]}'
   ```
5. **OIDC 提供者**：`aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com`。不填 thumbprint：AWS 用自己信任的根憑證驗 GitHub（[OIDC provider](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc.html)）
6. **角色**：`aws iam create-role --role-name iamreal-offsite-copy --assume-role-policy-document file://trust.json --max-session-duration 3600`，再 `aws iam put-role-policy --role-name iamreal-offsite-copy --policy-name offsite-copy-add-read-list --policy-document file://perm.json`
7. **預算**（管理帳號，後台）：Billing and Cost Management → Budgets → 範本 Monthly cost budget。2026-09-30 之後新加的收件地址要先點驗證信，沒點就收不到通知
8. **在 GitHub 上驗**（[怎麼核對](#怎麼核對)），過了才做第 9 步
9. **正式的儲存桶的鎖**，桶裡還沒有東西時做：
   ```sh
   aws s3api put-object-lock-configuration --bucket iamreal-offsite-prod \
     --object-lock-configuration '{"ObjectLockEnabled":"Enabled","Rule":{"DefaultRetention":{"Mode":"COMPLIANCE","Days":90}}}'
   ```

#### 信任政策

```json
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
```

`sub` 裡的數字是組織和程式庫的 ID：2026-07-15 之後建的程式庫，GitHub 預設的 `sub` 帶這兩個 ID，程式庫改名或有人建同名的程式庫都換不到（[OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)「Immutable subject claims」）。這個程式庫是 2026-11-13 建的，#102 的驗證印出的就是這個格式。

**開張當天**（[#111](https://github.com/iamreal-tw/iamreal/issues/111)）抄副本的工作掛上它自己的 environment 之後，GitHub 發的 `sub` 會變成 environment 的格式，不再是 `ref:refs/heads/main`；正式角色只信任這個 environment，並在 GitHub 把 environment 的部署分支限於 `main`。測試工作目前用分支身分，保留測試角色的信任或另配角色，避免正式切換後測試停抄。套用正式信任條件前先核對工作的 `sub`（照文件推，應該是 `repo:iamreal-tw@356097400/iamreal@1456242962:environment:<名稱>`，還沒有在 GitHub 上看過）。

#### 權限政策

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {"Sid": "List", "Effect": "Allow", "Action": "s3:ListBucket",
     "Resource": ["arn:aws:s3:::iamreal-offsite-test", "arn:aws:s3:::iamreal-offsite-prod"]},
    {"Sid": "ReadAndAdd", "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
     "Resource": ["arn:aws:s3:::iamreal-offsite-test/*", "arn:aws:s3:::iamreal-offsite-prod/*"]},
    {"Sid": "NeverDestroyOrReconfigure", "Effect": "Deny",
     "Action": ["s3:DeleteObject", "s3:DeleteObjectVersion", "s3:DeleteBucket*",
                "s3:PutBucket*", "s3:PutLifecycleConfiguration", "s3:PutEncryptionConfiguration",
                "s3:PutObjectRetention", "s3:PutObjectLegalHold", "s3:BypassGovernanceRetention",
                "s3:PutObjectAcl", "s3:PutObjectVersionAcl"],
     "Resource": "*"}
  ]
}
```

做不到的是前兩段沒給的；第三段明確拒絕，是之後有人多給了權限時的保險。`PutObject` 碰到同名的檔是多一個版本，蓋不掉舊的。

### 怎麼核對

用成員帳號的登入：

```sh
aws s3api get-bucket-versioning --bucket <桶>             # Enabled
aws s3api get-public-access-block --bucket <桶>           # 四項 true
aws s3api get-bucket-ownership-controls --bucket <桶>     # BucketOwnerEnforced
aws s3api get-bucket-policy-status --bucket <桶>          # IsPublic false
aws s3api get-object-lock-configuration --bucket iamreal-offsite-prod   # COMPLIANCE, 90
aws iam simulate-principal-policy --policy-source-arn arn:aws:iam::403602306923:role/iamreal-offsite-copy \
  --action-names s3:PutObject s3:GetObject s3:DeleteObject s3:DeleteObjectVersion \
  --resource-arns arn:aws:s3:::<桶>/x                      # allowed, allowed, explicitDeny, explicitDeny
```

模擬器只看權限政策；誰換得到身分（信任政策）要在 GitHub Actions 上實際跑才看得到。#102 用一個暫時的工作流程跑過（[#1164](https://github.com/iamreal-tw/iamreal/pull/1164)，驗完拿掉），要再驗一次就把它還原回來：手動觸發 `main` 要換得到，換到後上傳、讀回、列出成功，刪除和改設定是 `AccessDenied`；別的分支、別的程式庫要換不到。

### 做的時候看到的

- 保留期限的檢查拿不到 `AccessDenied` 的結果：`put-object-retention` 填過去的日期時，S3 先回「日期要在未來」，不會走到權限的檢查。#102 那一項因此沒驗到，模擬器的結果是明確拒絕
- 那個暫時的工作流程不用第三方的 action：runner 上的 `aws` CLI 直接拿 OIDC 的 token 呼叫 `sts assume-role-with-web-identity`
