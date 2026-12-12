---
status: accepted
---

# 正式網站只從 GitHub Actions 部署，部署金鑰一個 Worker 一把

正式網站只從 GitHub Actions 部署：維護者推一個版本標籤，核准之後才部署。測試網站在合併到 `main` 時自動部署，維護者的電腦也可以直接部署。部署用的 Cloudflare 權杖照 Worker 分開，能部署正式網站的那一把只放在 GitHub 上。

金鑰誰保管、怎麼保管，不寫在這裡。手機 app 的建置和上傳在 ADR-0036。

## 怎麼部署

| | 測試網站 | 正式網站 |
|---|---|---|
| 什麼時候 | 合併到 `main` 之後自動部署；維護者也可以從自己的電腦部署 | 維護者推一個版本標籤，在 GitHub 上核准之後 |
| 從哪裡 | GitHub Actions，或維護者的電腦 | 只從 GitHub Actions |
| 前提 | 無 | 標籤指到的提交，Actions 已經把它部署到測試網站；沒有就直接失敗 |

- **版本標籤用日期**，例如 `v2026.11.20`；同一天第二次加 `.1`。網站沒有「相容」的問題，用不到語意化版本號。
- **從維護者的電腦部署測試網站**，可以直接看開發中的結果，也可以在證明系統切換前部署整合分支演練（#1307）。下一次合併到 `main` 時，Actions 部署的版本會蓋掉它。
- **退回舊版**：對舊的標籤重跑一次部署的工作。

## 金鑰分層

兩個環境放在同一個 Cloudflare 帳號（ADR-0028），各自把 `Editor` 限定在自己的 Worker。`Editor` 能部署那個 Worker、改它的設定和密鑰。 [Workers 的角色與權限](https://developers.cloudflare.com/workers/authorization/workers/)

證明系統遷移、開發和測試網站演練期間，兩把測試部署權杖暫時取得共用帳號的 `Containers Edit`，用來推送驗證用的 Container 映像。這項帳號層級權限也能修改或刪除同帳號中其他 Container 應用程式和映像。這段時間正式環境沒有 Container，因此暫時接受這個範圍。正式環境第一次部署 Container 之前，必須依 #1352 收回兩把測試部署權杖對共用帳號的這項權限。正式 Worker 的部署仍需要它自己的 `Editor`。 [Cloudflare 的權杖權限表](https://developers.cloudflare.com/fundamentals/api/reference/permissions/#account-permissions)

| 層 | 是什麼 | 放在哪裡 |
|---|---|---|
| 帳號 | GitHub 組織的 owner、Cloudflare 帳號的 Super Administrator、網域註冊商、註冊網域的信箱 | 維護者本人，用實體安全金鑰登入。不產生能代表這些帳號的長期權杖 |
| 正式部署 | 正式 Worker 的 `Editor` 權杖。另有一組 R2 S3 `Object Read & Write` 憑證，只限正式的證明金鑰桶 `iamreal-keys` | 只放在 GitHub 的 `production` environment，等維護者核准後各交給自己的上傳步驟 |
| 測試部署 | 兩把 Cloudflare 權杖各有測試 Worker 的 `Editor`。遷移和演練期間暫加共用帳號的 `Containers Edit`，在正式環境第一次部署 Container 前收回（#1352）。另各有一組 R2 S3 `Object Read & Write` 憑證，只限測試的證明金鑰桶 `iamreal-test-keys` | GitHub 部署用的放在 `test` environment，本機部署用的放在維護者電腦的 `.env.local`，可以分別撤銷 |
| 抄副本 | 副本那一家的短期身分，只能新增和讀副本，不能刪（ADR-0033） | 不存放：抄副本的工作流程每次用 GitHub 的 OIDC 換，限定它自己的 environment |
| 處理回饋 | Cloudflare Access 的 service token，一個網站一把，有效期限一年；只能做管理後台允許它做的事（ADR-0041） | 維護者電腦上的 `.env.local` |
| 不用金鑰 | PR 的檢查、每天的獨立驗證（ADR-0025）、抄指紋檔（ADR-0027） | |

- **維護者的電腦上不用 `wrangler login`。** 它的授權不能只給一個 Worker（[Workers authorization](https://developers.cloudflare.com/workers/authorization/)）；電腦上跑的程式和 coding agent 就碰得到正式網站。
- **維護者電腦上的 coding agent 不推版本標籤、不核准正式部署。** 電腦上的 `gh` 登入的是維護者，GitHub 分不出核准的是人還是 agent，所以靠維護者本機的設定擋。
- **部署的權杖做不到的事，維護者在 Cloudflare 的儀表板手動做**：建立 Worker、自訂網域、R2 儲存桶和它的 CORS、WAF 和限流的規則。單一 Worker 的 `Editor` 建立不了新的 Worker，也改不了自訂網域（[Workers authorization](https://developers.cloudflare.com/workers/authorization/workers/)）。這些事一年做不到幾次，步驟寫在維護者的說明裡。需要表列範圍以外的權限時，臨時做一把權杖，用完刪掉。
- **資料儲存桶只有 Worker 透過 binding 寫。** 從副本換回一個檔時，維護者臨時做一把只能寫這個儲存桶的權杖，換完刪掉（ADR-0033）。清空測試的證明紀錄時，維護者在儀表板刪掉測試資料桶裡證明紀錄的目錄（ADR-0028）。網站部署只使用可讀寫該環境證明金鑰桶的 R2 憑證。部署程式在上傳 Worker 前，以內容雜湊為名條件式新增金鑰，留存已有的物件。從公開網址下載並核對 R2 讀回的 gzip 雜湊和解壓後的內容，通過才上傳 Worker，上傳後再驗一次。這組憑證的範圍不含資料桶，因為 R2 無法把物件讀寫權限限於特定路徑（ADR-0027）。維護者建立憑證時核對只選一個金鑰桶。Worker Editor 能部署透過 `DATA` binding 寫入資料桶的程式。
- **`iamreal-tw/fingerprints` 只有它自己的排程用自己的 `GITHUB_TOKEN` 提交。** 外人對它開的 PR 不合併：那份檔案只該由排程寫。
- **GitHub 組織和 Cloudflare 帳號的 admin 只有維護者一個人。** 維護者自己進不去時，靠備用碼和實體安全金鑰。

## 外人的 PR

- **PR 的檢查只用 `pull_request` 和 `merge_group` 觸發，不用 `pull_request_target`。** 從 fork 開的 PR，`pull_request` 拿不到 secrets，`GITHUB_TOKEN` 只能讀（[events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)）。`merge_group` 在維護者把 PR 排進合併佇列之後才跑；文件沒有說 fork 的這條限制也適用，所以這個工作流程本身不引用任何 secret、權杖只能讀、快取只能還原不能存，改它的 PR 要逐行看（#180）。`pull_request_target` 跑的是 `main` 上的工作流程、拿得到 secrets；在裡面 checkout 再執行 PR 的程式，就是讓外人的程式拿到金鑰（[Preventing pwn requests](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/)）。
- **快取只有推到 `main` 的執行能存。** 每個工作流程都寫明 `cache-mode`：存快取的是另一個工作流程（`write`），只在推到 `main` 時跑，不引用任何 secret，`GITHUB_TOKEN` 只能讀；PR 和合併佇列的檢查是 `read`，只能還原；部署的工作流程是 `none`，碰不到快取（#203）。界線是 `cache-mode`，GitHub 用它限制工作拿到的快取權杖（「Access is enforced with scoped cache tokens, so a job cannot restore or save caches beyond the mode it is granted」，[workflow syntax 的 `cache-mode`](https://docs.github.com/actions/reference/workflows-and-actions/workflow-syntax#cache-mode)），不是工作流程用哪個 action：檢查跑的是 PR 的程式，它可以不經過 action 直接對快取服務存東西。此外 PR 的執行存的快取別的執行本來就讀不到（[Dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)）。還剩的風險：一段進了 `main` 的惡意程式可以透過快取影響之後的檢查，還原回來的快取不會再核對。它既然在 `main`，本來就跑在每一次檢查裡；部署碰不到快取，部署的權杖不受影響。
- **所有外部貢獻者的工作流程，都要維護者先核准才跑**（「Require approval for all external contributors」，[managing GitHub Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)）。
- **PR 上跑哪些檢查由工作流程按改動的路徑決定**，端到端測試用假卡片、在 CI 裡跑，不打已經部署的網站。
- **建置和部署是兩個工作。** 部署的工作拿得到權杖，建置的工作拿不到。
- **合併之後，PR 的程式會在拿著權杖的工作裡執行**：合併到 `main` 就部署測試網站，推標籤時再部署正式網站。所以審外人的 PR 時，部署會執行到的東西逐行看，要看哪些寫在 `CONTRIBUTING.md`。

## 緊急時

只有三件事可以不經過 Actions，由維護者直接做：

- **退回舊版。** 儀表板可以退回最近 100 個版本之一，不用重新上傳，Cloudflare 記下是誰退的（[rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)）。
- **停止收過卡**（ADR-0025）。
- **從副本換回一個紀錄檔或清冊檔**（ADR-0033）。

做完之後開一張公開的 issue，寫明做了什麼、為什麼。其他任何變更都經過 Actions。

## 理由

- **正式網站只從 Actions 部署，是為了不讓能部署它的金鑰放在跑 coding agent 的電腦上。** 維護者的電腦上，每個 agent、每次安裝套件時跑的腳本，都和那把金鑰在同一台機器上。放在 GitHub 上，只有部署的那一個工作拿得到，而且要維護者核准。
- **公開的部署紀錄不是用來讓人信任的。** 維護者是 Cloudflare 帳號的 admin，能從儀表板部署別的版本，Actions 的紀錄看不到；網頁也可能只對特定的人送改過的版本。後端的信任來自公開的證明紀錄，收錯一筆，用另一份實作獨立驗證會發現（ADR-0025）。過卡的頁面要能檢查，靠的是任何人能拿一個提交自己建置、和網站送出的檔案比對。Actions 的紀錄是順手得到的時間表。
- **測試網站要能從維護者的電腦部署**，開發時才能直接看結果，不必每次都等合併。電腦上的權杖能部署測試 Worker，遷移和演練期間也暫時持有共用帳號的 Container 管理權限（#1352）。正式 Worker 的部署權杖只放在 GitHub。
- **維護者只有一個人**，所以 admin 也只有一個人。多一個 admin 是多一個可以被攻破的帳號，對外也要說明這個人是誰。

## Considered Options

- **兩個環境都從維護者的電腦部署**：開發最快，但能部署正式網站的金鑰會放在跑 coding agent 的電腦上。
- **合併到 `main` 就連正式網站一起部署**：沒有人要按，但每一版沒有在測試網站上停留的時間，預演（ADR-0028）就沒有作用。
- **兩個環境共用一把部署的權杖**：Cloudflare 官方的 GitHub Actions 說明用的範本「Edit Cloudflare Workers」，涵蓋帳號裡所有的 Worker（[API token templates](https://developers.cloudflare.com/fundamentals/api/reference/template/)）。合併時自動部署測試網站的那個工作，就拿得到能部署正式網站的金鑰。
- **另開一個 Cloudflare 帳號給測試網站**：這是 #1352 的兩個做法之一，尚未決定。另一個做法是保留共用帳號，從兩把測試部署權杖移除 `Containers Edit`，由維護者用臨時權杖推送映像。
- **用 Terraform 管 Cloudflare 的設定**：設定可以寫在程式庫裡，但要一把能改整個帳號的長期權杖，這些設定一年也改不了幾次。
- **Cloudflare 的 Workers Builds**：要在 GitHub 組織裝 Cloudflare 的 app（[GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)），文件沒有寫它對 fork 開的 PR 怎麼處理；部署前要人核准、確認部署過測試網站，也要另外想辦法。
- **找第二個人當 admin**：維護者不在時有人能處理。等營運轉給組織時重開。

## Consequences

- **程式庫公開之前，GitHub 的幾項設定還不能用。** 免費方案的私有程式庫沒有 environment 的 secrets、部署前要人核准、只允許標籤部署的規則（[deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)）。公開之前只有測試網站，測試的權杖先放在程式庫的 secrets；正式的證明紀錄開張當天建立兩個 environment、把測試的權杖搬進去、做正式的權杖。
- **Durable Object 的遷移要什麼權限，文件沒有寫。** 施工時實測；`Editor` 做不到時，用上面「臨時做一把」的做法。2026-11-19 實測：只有 `Editor` 權限的權杖跑得了建立類別的 migration，改名和刪除類別的沒有試過（[`worker/README.md`「第一次部署量到的」](../../worker/README.md#第一次部署量到的)）。
- **外人的 PR 在合併之前跑不到部署；合併之後才部署。** 有問題要等合併到 `main`、部署到測試網站才看得到。
- **可重現的建置和檔案雜湊**要做到「任何人能拿一個提交自己建置、和網站送出的檔案比對」，不靠部署紀錄。
