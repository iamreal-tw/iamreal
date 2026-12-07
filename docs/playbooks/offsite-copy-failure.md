# 抄副本的排程失敗

## 什麼時候用

[`offsite-copy`](../../.github/docs/offsite-copy.md) 沒跑、工作失敗，或摘要列出未固定的恢復行。若獨立指紋檔比最近一次快照清單增加三行，仍有未固定的恢復，核對獨立指紋庫的提交、最新固定行數及正本的遮蔽紀錄，修正後重跑。

## 動手前先確認什麼

1. **coding agent** 在程式庫根目錄列出近期執行，把出事那次的執行編號填入 `run_id`。記下環境、事件、最後一次 `copy checked` 的執行與公布日期。

   ```sh
   gh run list --repo iamreal-tw/iamreal --workflow offsite-copy.yml --limit 5
   read -r run_id
   gh run view "$run_id" --repo iamreal-tw/iamreal --log
   ```

2. **coding agent** 看失敗步驟。`Build iamreal-verify` 或更早的步驟失敗時，先看建置、checkout 或 Go 的錯誤；這時還沒檢查正本或副本。測試抄副本的步驟叫 `Copy the test proof log and CRL archive`；正式的是 `Copy the production proof log and CRL archive`，由 [#111](https://github.com/iamreal-tw/iamreal/issues/111) 啟用。整次沒有執行時，先確認 `main` 上的排程是否延遲、停用或未到預定時間（UTC 16:45）。

## 步驟

1. **coding agent** 在抄副本步驟找第一個錯誤，照下表判斷。若出現 `verification failed:` 或 `could not check; retry on the next run:`，保留後面的檔案路徑及原因。

   | 看到的訊息 | 意思和先查的事 |
   |---|---|
   | 在 `published` 之前，GitHub OIDC 請求或 `AssumeRoleWithWebIdentity` 失敗 | 沒拿到短期身分，尚未開始抄。先確認這次是否從既定程式庫的 `main` 跑，再請營運者查 OIDC 和角色信任條件。 |
   | 讀指紋檔、`crl/index.jsonl`、紀錄檔、遮蔽紀錄、雜湊清單或清冊檔時遇到 HTTP 或連線錯誤 | 正本有資料讀不到。先核對公開網址、環境、HTTP 狀態和公布日期。逾時或暫時性服務錯誤等下次；已公布的一個檔持續回 404，按正本異常查。 |
   | 待抄檔在 `verified for upload` 前報 `verification failed:`，例如 `record hash differs from`、`fingerprint differs at record`、`SHA-256 is …, want …`，或指紋檔、清冊索引格式有誤 | 以正本的檔案和公布資料做的核對失敗。這次待上傳的檔都驗完才會開始上傳。現行的紀錄檔與遮蔽紀錄也比對位元組 SHA-256。遮蔽紀錄如果先更新、受影響的檔還沒改完，等正本資料一致後重跑。若遮蔽紀錄沒有延續副本已留存的內容，比對獨立留存的指紋和正本的遮蔽紀錄。先與獨立驗證及留存指紋比對，按正本異常查。 |
   | `could not list the destination`，或 `upload failed` | 副本列檔或上傳失敗。查是哪一次列檔、哪個物件，再請營運者依執行紀錄查權限或儲存服務的錯誤。 |
   | `missing from copy`、`missing after upload` 或 `copy has … bytes, want …` | `missing from copy` 是上傳前發現待補檔，後面有 `uploaded` 和 `copy checked` 就已補好。若第二次列檔仍缺檔，或大小不符，先比對路徑、正本公布筆數和副本版本；請營運者查副本。 |
   | `sample <路徑>:` 後面報雜湊不符或 `wrong size`，或日誌顯示 `get-object` 失敗 | 從副本讀回的抽樣檔無法核對。先拿同一次公布的正本檔案和雜湊核對。若正本也驗不過，按正本異常查；若正本驗過，請營運者查副本物件版本。 |
   | `the source publication is older than the copy` | 正本未滿紀錄檔的公布進度落在副本之後。先核對環境、公布日期與筆數，請營運者查副本版本。 |

2. **coding agent** 查正本異常時，讀同一環境的[獨立驗證](../../.github/docs/reverify.md)結果。若確認只是正本單檔遺失或被改，交接給營運者走[從副本換回一個檔](restore-one-file.md)。若是指紋檔、雜湊清單或索引有問題，或後端寫出的紀錄可能有問題，把證據交營運者，照獨立驗證和 ADR-0025 處理。正本的清冊不見時，現行索引也可能已沒有那一列。查歷史清冊時，另比留存的索引、證明紀錄引用的清冊樹根及 S3 版本。
3. **營運者** 收到交接後，依錯誤檢查排程狀態、短期身分的信任與權限，或副本物件與版本。原因排除後，等下一次排程，或從 `main` 手動觸發 [`offsite-copy`](../../.github/docs/offsite-copy.md)，交回執行連結、處理結果與落後的日期範圍。每次執行都重新列檔。

### 上傳後讀回失敗

1. 記下摘要中的鍵、最後成功清單和這次執行時間。排程最多嘗試三次讀回。資料版本核對失敗時，排程結束，沿用上一份清單。S3 已接受的寫入仍使先前版本成為非現行，這是已知的失敗情形。
2. 維護者查該鍵的版本 ID、成為非現行的時間、讀指定版本的權限及 S3 錯誤。取最新清單指定的已驗版本到隔離目錄，以清單記載的獨立指紋提交重驗。若失敗鍵就是清單本身，先重新下載並核對現行清單及其指定版本，不能從錯誤訊息推定清單 PUT 失敗。
3. 修正讀取權限或來源問題後盡快重跑。跨日重跑若出現 `attention:`，清單沿用昨日最後核對通過的指定版本。維護者須在該版本到期前核對同日的新版本，並保全可復原的設定。先前清單指到的版本在成為非現行的 30 天後可能已經不在。確認新清單及其版本都可讀，且摘要中先前延後的遮蔽已抄入。排程不會自動回寫舊版。若正本已失聯，依[整桶復原](recover-lost-account.md)完成公開前重驗。

## 怎麼確認做完

- **coding agent** 看同一環境的新執行有 `published`、`listed and checked sizes`、`copy checked`，並確認應有的抽樣都有 `sample passed`。確認先前報錯的路徑已補抄或核對完成；若它沒有被這次抽中，請營運者取回現行版本，再照[單檔核對](restore-one-file.md#步驟)複查。原先有正本異常時，同時確認獨立驗證的對應錯誤已消失。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue。附受影響的日期、公開路徑、失敗步驟、錯誤、原因、補抄或還原結果和執行連結。測試環境把結果交給營運者。

遮蔽紀錄須以獨立指紋的行數和雜湊核對其前綴，再和正本現行遮蔽紀錄逐位元組比對。帳號主人的設定檔以當天成功執行的 `sample passed` 核對 SHA-256。等待期間整份證明紀錄與清單保留原版。核對摘要列出的遮蔽，追查到恢復固定且下一次抄錄已將遮蔽版換成現行為止。清單條件式寫入失敗時，先核對另一份執行是否已完成，再從最新清單重新執行。舊桶首次清單核對失敗時，保留各鍵與版本，由維護者核對後再重跑。
