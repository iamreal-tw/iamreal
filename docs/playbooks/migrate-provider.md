# 搬到別的地方

副本桶只有一個寫者。寫入一律由 `offsite-copy` 工作流程執行；排程和手動觸發共用同一個 concurrency group。維護者透過工作流程重跑，勿直接用 CLI 寫桶。

## 什麼時候用

營運者決定離開 Cloudflare，原帳號和公開檔案仍能使用。帳號拿不回來時，走[帳號拿不回來](recover-lost-account.md)。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶、可供核對的資料網域，且新後端停止收過卡。選定服務商後，先驗證物件儲存、序列寫入、定時工作及公開資料契約都有對應做法，再安排 DNS 切換。部署和儲存設定由營運者處理，現行部署所需的資源見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 記下原環境和新環境的公開網址、最近一次指紋的日期、筆數及指紋，供停收後的公布核對。在程式庫根目錄依[安裝說明](../../cmd/iamreal-verify/README.md#安裝)建置 `iamreal-verify` 和 `spartan-verify`，準備驗證金鑰並設定 `spartan` 和 `keys`。後續重驗沿用同一個 shell。

## 步驟

1. **營運者** 照[停止和恢復收過卡](../../worker/docs/pause-and-resume.md)停止原環境收過卡，交回停收時間與確認。停收後，用該環境有效的 `scope_string` 和 `scoped_id`（可用同一環境已公布的值） 呼叫 [`POST /api/v1/card-state`](../api/card-proof/card-state.md)，記下回應的 `count`。它涵蓋未公布的紀錄，也是這時最後一筆的序號。等停收後的下一次換日公布完成，讓停收前收到的紀錄都進到紀錄檔。
2. **coding agent** 核對原環境已寫出那次的最後一個紀錄檔、卡片狀態檔與指紋檔最後一行。以下用測試環境讀公布的指紋和卡片狀態檔，並查最後一個紀錄檔是否讀得到。

   ```sh
   set -e
   data=https://test-data.iamreal.tw
   published=$(curl -fsS --max-time 30 "$data/proof-log/fingerprints.jsonl" | tail -n 1)
   printf '%s\n' "$published"
   date=$(printf '%s\n' "$published" | jq -er '.date')
   count=$(printf '%s\n' "$published" | jq -er '.count')
   curl -fsSI --max-time 30 "$data/proof-log/card-state/$date.jsonl"
   if [ "$count" -gt 0 ]; then
     last_file=$(printf '%016d.jsonl' "$(( (count - 1) / 100 * 100 ))")
     curl -fsSI --max-time 30 "$data/proof-log/$last_file"
   fi
   ```

   檔案還沒到齊就等。確認選定的是停收後的公布、公布筆數涵蓋停收前最後一筆的序號，且該次完整獨立驗證通過。保存該行及截至該行的指紋檔，另從獨立指紋庫同環境分支取回最新提交的完整指紋檔，記下 commit，將檔案的絕對路徑存入 `independent`。固定日期、筆數、指紋和要抄的檔案清單，再回報營運者。
3. **營運者** 遮蔽通常在下一次抄副本時跟上；正本有未固定的恢復時，證明紀錄整批等待。從副本取得物件時，照[帳號拿不回來](recover-lost-account.md#步驟)取最新清單指定的紀錄及遮蔽版本，用清單提交離線重驗；清冊逐鍵取現行版本，設定取最新日期鍵的現行版本；遇到已固定但尚未反映的遮蔽，也依該手冊在隔離資料補做，再用最新獨立指紋重驗。從正本搬遷時，依[資料網域的目錄](../../spec/record.md#data-domain-layout)，抄固定的資料集合，保留路徑。清冊原檔照同一份凍結的索引抄，並保存帳號擁有者的設定。固定未滿紀錄檔及雜湊清單的版本，讓紀錄筆數剛好等於指定公布點、雜湊清單涵蓋相同筆數。先抄入尚未公開的暫存目錄，將其絕對路徑設為 `staging`。設定 `kind`（`test` 或 `production`），沿用第 2 步保存的 `independent`，在程式庫根目錄執行完整重驗。

   ```sh
   ./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys" -proof-log "$kind" \
     -recovery-fingerprints "$independent" -data "$staging"
   ```

   完整重驗以 0 結束且看到 `independent redaction prefix checked`，才交給新桶。核對起到公開切換為止暫停後台的遮蔽和恢復；切換前重新取得獨立庫最新提交並重驗。搬遷期間來源仍可能換日或更新清冊索引，依已保存的清單及版本核對抄入的物件。交回新環境資料網域與抄入的指紋。
4. **營運者** 在新的地方照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步，以新後端供核對的網址確認 `swapped`，繼續維持停收。**coding agent** 照第 5 到 6 步把 `iamreal-verify` 的 `-data` 指向新資料網域，加上 `-recovery-fingerprints "$independent"`，指定重建的卡片狀態檔日期，核對完整重驗通過、卡片狀態零跳過，且筆數與指紋和保存的公布點相同。只有看到 `independent redaction prefix checked` 才能切換公開查詢。缺少完整獨立檔最後一行固定的遮蔽前綴，即使復原筆數較早也要停下。正式的 `reverify` 工作須已啟用，並等正式網域指到新環境才會讀到它。
5. **營運者** 在原環境停止變更帳號擁有者的設定，從原資料網域下載最新的 `account-owner-settings.jsonl`，等檔案內容和舊後端生效的設定相符再取用。空檔照常搬；若回 404，由營運者確認原環境沒有生效的設定。照下節放回設定。後端核對通過、新環境已由 Go 逐張比過、設定已套用後，才把網域指到新環境。交回切換結果。原環境維持停收。

### 放回帳號擁有者的設定

從副本搬遷時，取日期最新的設定鍵的現行版本。依[整桶取件步驟](recover-lost-account.md#步驟)核對該鍵的成功抽樣雜湊；摘要記載來源無檔時也依該步驟確認。

**營運者** 保留原設定檔，用新後端的「帳號擁有者的設定」逐筆套用，由後端發布 `account-owner-settings.jsonl` 到新資料桶。按 [JSONL 欄位](../developers.md#帳號擁有者的設定)核對帳號和顯示範圍，將 `date` 記在備註日期。指定一張時，先比對完整匿名編號，再把前 10 個字元填入後台。空檔或已確認來源無檔時，核對新後端沒有生效的設定。

**營運者** 核對新後端和新資料網域的帳號及顯示範圍與原檔一致，並確認該隱去的帳號仍隱去。公開檔案會以重新套用的日期發布。若相同帳號的紀錄有重複的短編號，或指定的卡片未涵蓋在已恢復的紀錄內，後台可能拒絕設定。遇到這些情況或有其他設定無法核對時，維持新環境的查詢未公開。

## 怎麼確認做完

- **coding agent** 從切換後的正式資料網域下載指紋檔，查第 2 步保存的那一行及清單，核對搬遷時的各檔可下載、公布筆數及指紋相符。指紋檔有了新行時仍按保存的日期核對。**營運者** 從正式網域觸發獨立驗證並帶回連結，確認通過、且新環境的清冊鏡像已同步後，手動恢復收過卡。**coding agent** 查新環境的公開 `config` 確認恢復。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue，附停收與恢復時間、搬遷涵蓋的公布日期與筆數、網域切換和重驗結果。
