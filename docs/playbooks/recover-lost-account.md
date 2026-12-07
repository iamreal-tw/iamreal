# 帳號拿不回來

## 什麼時候用

Cloudflare 帳號或放正本的資料儲存桶拿不回來，須靠[副本與另存的指紋檔](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#搬離-cloudflare)恢復。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶，且新後端停止收過卡。部署與儲存設定見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 從 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints) 取回正式的指紋檔，記下最後一行的日期、筆數及指紋，以及取得的版本。用那個筆數列出應有的紀錄檔範圍，交給營運者核對副本涵蓋的日期。

## 步驟

1. **營運者** 從副本取回紀錄檔和清冊存檔，保留路徑與原檔名，並交回本機目錄、版本和最後一次可取得的公布日期。最後一個未滿檔須核對其版本與公布筆數。
2. **coding agent** 把獨立保存的指紋檔放入取回的 `proof-log/fingerprints.jsonl`。副本落後時，由**營運者**確認可恢復範圍；**coding agent**保留完整的獨立指紋檔，用截至可取得的最後一次公布的原始各行製作工作用指紋檔，之後的公布列入遺失範圍。沒有可獨立核對的公布指紋時維持停收。

   若缺清冊索引，把 `restore_dir` 設為取回資料的絕對路徑，在程式庫根目錄用 [`iamreal-crl index`](../../crl/README.md#存檔索引)從取回的清冊原檔重建。先把輸出留在暫存目錄。

   ```sh
   work=$(mktemp -d)
   go build -o "$work/iamreal-crl" ./cmd/iamreal-crl
   status=0
   "$work/iamreal-crl" index "$restore_dir/crl" > "$work/crl-index.jsonl" || status=$?
   printf 'index exit code: %s\n' "$status"
   ```

   結束碼 0 時可採用索引。結束碼 1 且輸出顯示有不可用的清冊時，索引仍有全部的列。先確認每個不可用的原因，再採用索引並做下一步的完整驗證。其他錯誤先查清楚。

   ```sh
   cp "$work/crl-index.jsonl" "$restore_dir/crl/index.jsonl"
   ```

3. **coding agent** 照[驗證工具的準備方式](../../verifier/README.md)設定 `bb` 和 `crs` 為已核對的 `bb` 執行檔及通用參數目錄的絕對路徑。在程式庫根目錄建置驗證工具，把 `restore_dir` 設為取回資料的絕對路徑，從第 1 筆完整驗證。

   ```sh
   work=$(mktemp -d)
   go build -o "$work/iamreal-verify" ./cmd/iamreal-verify
   "$work/iamreal-verify" -bb "$bb" -crs "$crs" -proof-log production \
     -crl-archive "$restore_dir/crl" "$restore_dir/proof-log"
   ```

   測試演練用 `-proof-log test` 與測試環境的指紋檔。確認每筆紀錄的結果、`every fingerprint is the proof log's`，以及輸出的筆數與指紋。交接給新桶的紀錄檔須剛好包含已核對的筆數；獨立驗證會略過該筆數之後的紀錄，空物件重建會讀取放進桶裡的紀錄。需要較早的公布版本時，請營運者取回符合筆數的未滿檔。雜湊清單和卡片狀態檔未抄到副本，首次核對可能因此以 1 結束；逐項確認錯誤只有預期缺少的衍生檔。核對不到這次選定的公布指紋、檔案有缺或有無效紀錄時，記下範圍和輸出，交給營運者，先維持停收。
4. **coding agent** 用上一步建置的工具，從驗過的紀錄檔補回雜湊清單。工具逐行核對第 2 步放入的獨立指紋檔，全部相符後才寫出 `proof-log/hashes/*.txt`。

   ```sh
   "$work/iamreal-verify" rebuild-hash-lists -proof-log production "$restore_dir/proof-log"
   ```

   測試演練用 `-proof-log test`。結束碼非 0 時先維持停收。指紋若不符，輸出會列出上一次核對成功後、到不符的公布筆數為止所涉及的雜湊清單。用對應的紀錄檔名、公布筆數及指紋檔版本核對取回的副本。

   結束碼為 0 後，**營運者** 把驗過的紀錄檔、雜湊清單、指紋檔、清冊原檔及索引放到新儲存桶。第 5 步做完整獨立驗證時，確認 `every list is the proof log's`、`every fingerprint is the proof log's`，以及卡片狀態檔逐張比對完成且 `0 skipped`。
5. **營運者** 照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步，將公開查詢的網址指向新後端，觸發重建並確認 `swapped`，等後端寫出卡片狀態檔。**coding agent** 用[完整獨立驗證](../../cmd/iamreal-verify/README.md#下載)的 `-data` 指向新環境的資料網域，確認通過且逐張比過。**營運者** 完成兩道核對才切換網域。

## 怎麼確認做完

- **營運者** 網域切換後手動觸發 [`reverify`](../../.github/docs/reverify.md)，帶回執行連結。重驗通過、逐張比對完成，且新環境的清冊鏡像已同步最新清冊後，才恢復收過卡。
- **coding agent** 核對新環境公開的公布日期、筆數和指紋，留下 `swapped` 回應、獨立驗證通過與逐張比對的證據；確認公開 `config` 的 `paused` 為 `false`。
- **營運者** 公告最後一次換日之後的過卡要重做。若副本落後，公告以實際可恢復的最後一次公布為界。那次公布之後的紀錄、還沒用掉的題目、連線紀錄都救不回來。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue。附事件原因、最後恢復的公布日期與筆數、缺少的範圍、重建與重驗連結、恢復時間和公告。
