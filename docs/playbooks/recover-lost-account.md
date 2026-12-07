# 帳號拿不回來

## 什麼時候用

Cloudflare 帳號或放正本的資料儲存桶拿不回來，須靠[副本與另存的指紋檔](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#搬離-cloudflare)恢復。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶、空的 Durable Object 和可供核對的資料網域，且新後端停止收過卡。演練用隔離的測試環境和實際的測試 S3 副本，保留現行測試桶、物件及網域。選有紀錄的公布點，先留至少一個有宣告的島民證明頁及其內容供比對。部署與儲存設定見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 從 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints) 取回同一環境的指紋檔（測試用 `ots-trial`，正式用 `main`），把該 commit 的完整 `fingerprints.jsonl` 另存在取回目錄之外，將 `independent` 設為這個檔案的絕對路徑。記下 commit、選定的公布日期、筆數與指紋。用那個筆數列出應有的紀錄檔範圍，交給營運者核對副本涵蓋的日期。

## 步驟

1. **營運者** 從副本取回現行的紀錄檔、遮蔽紀錄和清冊存檔，保留路徑與原檔名，並交回本機目錄、版本和最後一次可取得的公布日期。列歷史版本需 `s3:ListBucketVersions`，下載指定版本需 `s3:GetObjectVersion`，下載目前版本需 `s3:GetObject`。排程角色缺少列歷史版本的權限，由營運者以有相應讀取權限的身分取件。記下選用的版本 ID。最後一個未滿檔須用實際筆數核對所選公布點，並以 `publication-date` 辨識上傳時的公布日。選定的公布點若早於現行檔案尾端，只保留經獨立指紋確認的前綴。遮蔽紀錄已固定的前綴可從獨立的 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints) 程式庫取回。

   另從最近一次[核對通過的副本執行](../../.github/docs/offsite-copy.md#手動執行與核對)取回 `account-owner-settings/YYYY-MM-DD.jsonl`，以執行紀錄的 `sample passed` 核對 SHA-256，留存日期和 S3 版本。有同日多個版本時，取雜湊對得上的版本。空檔表示當時沒有生效的設定。若摘要顯示來源無檔，交叉核對先前的副本和已知設定。取不回應有的檔、雜湊不符或無法判定設定狀態時，暫緩切換公開查詢。
2. **coding agent** 把獨立保存的指紋檔放入取回的 `proof-log/fingerprints.jsonl`。副本落後時，由**營運者**確認可恢復範圍；**coding agent**保留完整的獨立指紋檔，用截至可取得的最後一次公布的原始各行製作工作用指紋檔，之後的公布列入遺失範圍。沒有可獨立核對的公布指紋時維持停收。若現行遮蔽紀錄指向超出復原筆數的紀錄，維持停收並交營運者確認如何取回對應紀錄。先確認復原範圍內含這些紀錄，避免復收後重用它們的序號。

   S3 副本只有清冊原檔，先重建索引。把 `restore_dir` 設為取回資料的絕對路徑，在程式庫根目錄用 [`iamreal-crl index`](../../crl/README.md#存檔索引)從取回的清冊原檔重建。先把輸出留在暫存目錄。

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
     -recovery-fingerprints "$independent" -data "$restore_dir"
   ```

   測試演練用 `-proof-log test` 與測試環境的指紋檔。確認每筆紀錄的結果、`every fingerprint is the proof log's`，以及輸出的筆數與指紋。交接給尚未公開的新桶的紀錄檔須剛好包含已核對的筆數；獨立驗證會略過該筆數之後的紀錄，空物件重建會讀取放進桶裡的紀錄。需要較早的公布點時，保留現行檔案經核對的前綴，以免取回舊版時把已遮蔽的名稱帶回。雜湊清單和卡片狀態檔未抄到副本，首次核對可能因此以 1 結束；逐項確認錯誤只有預期缺少的衍生檔。必須看到 `independent redaction prefix checked`；它核對完整獨立檔最後一行的遮蔽行數和雜湊。遮蔽紀錄落後、前綴不同或可能還有未固定且未抄到的遮蔽時，維持停收與停止公開，向營運者核對處置紀錄。核對不到這次選定的公布指紋、檔案有缺或有無效紀錄時，記下範圍和輸出，交給營運者，先維持停收。
4. **coding agent** 用上一步建置的工具，從驗過的紀錄檔補回雜湊清單。工具逐行核對第 2 步放入的獨立指紋檔，全部相符後才寫出 `proof-log/hashes/*.txt`。

   ```sh
   "$work/iamreal-verify" rebuild-hash-lists -proof-log production "$restore_dir/proof-log"
   ```

   測試演練用 `-proof-log test`。結束碼非 0 時維持停收。若指紋不符，依輸出列出的雜湊清單及對應的紀錄檔，核對公布筆數與指紋檔版本。

   結束碼為 0 後，**營運者** 把驗過的紀錄檔、雜湊清單、指紋檔、遮蔽紀錄、清冊原檔及索引放到尚未公開的新桶。略過私有的等待計數檔 `proof-log/offsite-restore-waits.json`。公開前再次取得最新獨立指紋檔並帶 `-recovery-fingerprints` 重驗。

   第 5 步的新後端完成重建和重驗後，**營運者**用第 1 步取回的檔案[放回帳號主人的設定](migrate-provider.md#放回帳號主人的設定)。確認新後端套用並發布設定後，才恢復公開查詢。
5. **營運者** 照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步，用新後端供核對的網址確認 `swapped`，再照第 5 到 6 步對新環境重驗。**coding agent** 確認同一公布點的完整重驗以 0 結束，卡片狀態零跳過，並核對既有島民證明頁的宣告、紀錄和顯示設定與留存的內容相符。**營運者** 完成核對才切換正式網域。演練只在隔離環境確認可復收。

## 怎麼確認做完

- **營運者** 正式事件在網域切換後手動觸發已啟用的 [`reverify`](../../.github/docs/reverify.md)，帶回執行連結。確認完整重驗通過、卡片狀態零跳過，且清冊鏡像已將最新清冊同步給新物件，才恢復收過卡。隔離演練沿用第 5 步的重驗證據，核對清冊同步後在隔離環境復收。
- **coding agent** 核對新環境公開的公布日期、筆數和指紋，留下 `swapped` 回應、獨立驗證通過與逐張比對的證據；確認公開 `config` 的 `paused` 為 `false`。
- **營運者** 以副本與獨立指紋都拿得到、且完成核對的最後一次公布為界，公告其後的過卡要重做。那次公布之後的紀錄、還沒用掉的題目、連線紀錄都救不回來。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue。附事件原因、最後恢復的公布日期與筆數、缺少的範圍、重建與重驗連結、恢復時間和公告。
