# 抄副本的排程失敗

## 什麼時候用

[`offsite-copy`](../../.github/docs/offsite-copy.md) 沒跑、工作失敗，或摘要列出未固定的恢復行。若第三次每日排程仍在等同一行，核對獨立指紋庫的提交、最新固定行數及正本的遮蔽紀錄，修正後重跑。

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

## 怎麼確認做完

- **coding agent** 看同一環境的新執行有 `published`、`listed and checked sizes`、`copy checked`，並確認應有的抽樣都有 `sample passed`。確認先前報錯的路徑已補抄或核對完成；若它沒有被這次抽中，請營運者取回現行版本，再照[單檔核對](restore-one-file.md#步驟)複查。原先有正本異常時，同時確認獨立驗證的對應錯誤已消失。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue。附受影響的日期、公開路徑、失敗步驟、錯誤、原因、補抄或還原結果和執行連結。測試環境把結果交給營運者。

遮蔽紀錄須以獨立指紋的行數和雜湊核對其前綴，再和正本現行遮蔽紀錄逐位元組比對。帳號主人的設定檔以當天成功執行的 `sample passed` 核對 SHA-256。若有分檔仍在等待，依摘要逐一追查到遮蔽版成為現行為止。
