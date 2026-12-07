# 搬到別的地方

## 什麼時候用

營運者決定離開 Cloudflare，原帳號和公開檔案仍能使用。帳號拿不回來時，走[帳號拿不回來](recover-lost-account.md)。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶、可供核對的資料網域，且新後端停止收過卡。部署和儲存設定由營運者處理，現行部署所需的資源見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 記下原環境和新環境的公開網址、最近一次指紋的日期、筆數及指紋，供停收後的公布核對。

## 步驟

1. **營運者** 照[停止和恢復收過卡](../../worker/docs/pause-and-resume.md)停止原環境收過卡，交回停收時間與確認。等停收後的下一次換日公布完成，讓停收前收到的紀錄都進到紀錄檔。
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
     last_file=$(printf '%016d.jsonl' "$(( (count - 1) / 1000 * 1000 ))")
     curl -fsSI --max-time 30 "$data/proof-log/$last_file"
   fi
   ```

   換日的檔案還沒到齊就等，確認最後一行是停收後的那次公布才把日期、筆數、指紋回報給營運者。
3. **營運者** 依[資料網域的目錄](../../spec/record.md#data-domain-layout)，把這次公布涵蓋的紀錄檔、相應的雜湊清單、指紋檔和清冊存檔（原始檔與索引）抄到新儲存桶，保留路徑。紀錄檔的筆數應剛好等於這次公布涵蓋的筆數。交回新環境資料網域與抄入的指紋。
4. **營運者** 在新的地方照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步停止、觸發並確認 `swapped`（公開查詢的網址換成新後端），繼續維持停收。**coding agent** 用相同的 [`iamreal-verify` 完整驗證指令](../../cmd/iamreal-verify/README.md#下載)，把 `-data` 指向新環境可供核對的資料網域，核對重建後的卡片狀態檔和此次搬遷的指紋。正式網域上的 `reverify` 要等網域指到新環境才會讀到它。
5. **營運者** 停止變更原環境的帳號主人設定，從原資料網域下載最新的 `account-owner-settings.jsonl`，等檔案內容和舊後端生效的設定相符再取用。空檔照常搬；若回 404，由營運者確認原環境沒有生效的設定。照下節放回設定。後端核對通過、新環境已由 Go 逐張比過、設定已套用後，才把網域指到新環境。交回切換結果。原環境維持停收。

### 放回帳號主人的設定

**營運者** 把原設定檔放到新資料桶的根目錄，鍵名為 `account-owner-settings.jsonl`。網站顯示讀後端儲存的設定，還需在新後端的「帳號主人的設定」逐筆套用。按 [JSONL 欄位](../developers.md#帳號主人的設定)核對帳號和顯示範圍，將 `date` 記在備註日期。指定一張時，從完整匿名編號核對後再輸入可唯一辨識的島民編號。空檔或已確認來源無檔時，核對新後端沒有生效的設定。

**營運者** 保留原檔。後端會重新發布設定檔，公開的日期會是重新套用的日期。切換之前核對新後端和新資料網域的帳號及顯示範圍與原檔一致，確認該隱去的帳號仍隱去。任一設定無法重套時，維持新環境的查詢未公開，等設定核對完成。

## 怎麼確認做完

- **coding agent** 從切換後的正式網域重跑第 2 步的唯讀查詢，確認資料網域仍能下載搬遷時的各檔、公布筆數與指紋相符。**營運者** 從正式網域觸發獨立驗證並帶回連結，確認通過、且新環境的清冊鏡像已同步後，手動恢復收過卡。**coding agent** 查新環境的公開 `config` 確認恢復。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue，附停收與恢復時間、搬遷涵蓋的公布日期與筆數、網域切換和重驗結果。
