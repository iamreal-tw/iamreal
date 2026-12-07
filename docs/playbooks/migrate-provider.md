# 搬到別的地方

## 什麼時候用

營運者決定離開 Cloudflare，原帳號和公開檔案仍能使用。帳號拿不回來時，走[帳號拿不回來](recover-lost-account.md)。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶、可供核對的資料網域，且新後端停止收過卡。選定服務商後，先驗證物件儲存、序列寫入、定時工作及公開資料契約都有對應做法，再安排 DNS 切換。部署和儲存設定由營運者處理，現行部署所需的資源見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 記下原環境和新環境的公開網址、最近一次指紋的日期、筆數及指紋，供停收後的公布核對。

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
     last_file=$(printf '%016d.jsonl' "$(( (count - 1) / 1000 * 1000 ))")
     curl -fsSI --max-time 30 "$data/proof-log/$last_file"
   fi
   ```

   檔案還沒到齊就等。確認選定的是停收後的公布、公布筆數涵蓋停收前最後一筆的序號，且該次完整獨立驗證通過。保存該行及截至該行的指紋檔，固定日期、筆數、指紋和要抄的檔案清單，再回報營運者。
3. **營運者** 依[資料網域的目錄](../../spec/record.md#data-domain-layout)，抄固定的資料集合，保留路徑。清冊原檔照同一份凍結的索引抄，並保存帳號主人的設定。固定未滿紀錄檔及雜湊清單的版本，讓紀錄筆數剛好等於指定公布點、雜湊清單涵蓋相同筆數。搬遷期間來源仍可能換日或更新清冊索引，依已保存的清單及版本核對抄入的物件。交回新環境資料網域與抄入的指紋。
4. **營運者** 在新的地方照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步，以新後端供核對的網址確認 `swapped`，繼續維持停收。**coding agent** 照第 5 到 6 步把 `iamreal-verify` 的 `-data` 指向新資料網域，指定重建的卡片狀態檔日期，核對完整重驗通過、卡片狀態零跳過，且筆數與指紋和保存的公布點相同。正式的 `reverify` 工作須已啟用，並等正式網域指到新環境才會讀到它。
5. **營運者** 確認後端核對通過，且新環境已由 Go 逐張比過，才把網域指到新環境。交回切換結果。原環境維持停收。

## 怎麼確認做完

- **coding agent** 從切換後的正式資料網域下載指紋檔，查第 2 步保存的那一行及清單，核對搬遷時的各檔可下載、公布筆數及指紋相符。指紋檔有了新行時仍按保存的日期核對。**營運者** 從正式網域觸發獨立驗證並帶回連結，確認通過、且新環境的清冊鏡像已同步後，手動恢復收過卡。**coding agent** 查新環境的公開 `config` 確認恢復。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue，附停收與恢復時間、搬遷涵蓋的公布日期與筆數、網域切換和重驗結果。
