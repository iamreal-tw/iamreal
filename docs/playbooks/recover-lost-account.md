# 帳號拿不回來

## 什麼時候用

Cloudflare 帳號或放正本的資料儲存桶拿不回來，須靠[副本與另存的指紋檔](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#搬離-cloudflare)恢復。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶，且新後端停止收過卡。部署與儲存設定見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 從 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints) 取回正式的指紋檔，記下最後一行的日期、筆數及指紋，以及取得的版本。用那個筆數列出應有的紀錄檔範圍，交給營運者核對副本涵蓋的日期。

## 步驟

1. **營運者** 從副本取回紀錄檔和清冊存檔，保留路徑與原檔名，並交回本機目錄、版本和最後一次可取得的公布日期。最後一個未滿檔須核對其版本與公布筆數。
2. **coding agent** 把獨立保存的指紋檔放入取回的 `proof-log/fingerprints.jsonl`。若缺清冊索引，用 [`iamreal-crl index`](../../crl/README.md#存檔索引)從取回的清冊原檔重建。先把 `restore_dir` 設為取回資料的絕對路徑，從程式庫根目錄執行。

   ```sh
   set -e
   work=$(mktemp -d)
   go build -o "$work/iamreal-crl" ./cmd/iamreal-crl
   "$work/iamreal-crl" index "$restore_dir/crl" > "$work/crl-index.jsonl"
   cp "$work/crl-index.jsonl" "$restore_dir/crl/index.jsonl"
   ```

3. **coding agent** 照[驗證工具的準備方式](../../verifier/README.md)設定 `bb` 和 `crs` 為已核對的 `bb` 執行檔及通用參數目錄的絕對路徑。在程式庫根目錄建置驗證工具，從第 1 筆完整驗證取回的資料。

   ```sh
   go build -o "$work/iamreal-verify" ./cmd/iamreal-verify
   "$work/iamreal-verify" -bb "$bb" -crs "$crs" -proof-log production \
     -crl-archive "$restore_dir/crl" "$restore_dir/proof-log"
   ```

   測試演練用 `-proof-log test` 與測試環境的指紋檔。確認每筆紀錄的結果、`every fingerprint is the proof log's`，以及輸出的筆數與指紋。雜湊清單和卡片狀態檔未抄到副本，首次核對可能因此以 1 結束；逐項確認錯誤只有預期缺少的衍生檔。核對不到獨立保存的最後一個指紋、檔案有缺或有無效紀錄時，記下範圍和輸出，交給營運者，先維持停收。
4. **營運者** 把驗過的紀錄檔、指紋檔、清冊原檔及索引放到新儲存桶。雜湊清單須依驗過的證明紀錄重算；獨立驗證要等清單齊備才能整份通過。等 [#107](https://github.com/iamreal-tw/iamreal/issues/107) 的空桶復原流程補齊雜湊清單的產出步驟，再補這裡的操作方式。
5. **營運者** 從新後端走[從證明紀錄重建](rebuild-from-proof-log.md)，等它核對筆數和指紋並寫出卡片狀態檔。**coding agent** 確認新環境的獨立驗證通過，且逐張比過重建後的卡片狀態檔。**營運者** 完成兩道核對後切換網域；新後端用空的 Durable Object 重建時，等清冊鏡像同步到最新清冊，再恢復收過卡。

## 怎麼確認做完

- **coding agent** 核對新環境公開的公布日期、筆數和指紋，留下 `swapped` 回應、獨立驗證通過與逐張比對的證據；確認公開 `config` 的 `paused` 為 `false`。
- **營運者** 公告最後一次換日之後的過卡要重做。若副本落後，公告以實際可恢復的最後一次公布為界。那次公布之後的紀錄、還沒用掉的題目、連線紀錄都救不回來。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue。附事件原因、最後恢復的公布日期與筆數、缺少的範圍、重建與重驗連結、恢復時間和公告。
