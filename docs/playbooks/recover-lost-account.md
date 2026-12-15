# 帳號拿不回來

副本桶只有一個寫者。寫入一律由 `offsite-copy` 工作流程執行；排程和手動觸發共用同一個 concurrency group。維護者透過工作流程重跑，勿直接用 CLI 寫桶。

## 什麼時候用

Cloudflare 帳號或放正本的資料儲存桶拿不回來，須靠[副本與另存的指紋檔](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#搬離-cloudflare)恢復。

## 動手前先確認什麼

1. **營運者** 確認新環境有部署好的後端、空的資料儲存桶、空的 Durable Object 和可供核對的資料網域，且新後端停止收過卡。演練用隔離的測試環境和實際的測試 S3 副本，保留現行測試桶、物件及網域。選有紀錄的公布點，先留至少一個有宣告的島民證明頁及其內容供比對。部署與儲存設定見[營運者的設定說明](../../worker/docs/maintainer-setup.md)。
2. **coding agent** 在程式庫根目錄執行以下命令。先輸入環境（`test` 或 `production`），從副本工作流程讀取對應的指紋分支設定。以下命令使用同一個 shell，遇到失敗即停止。準備好具備列桶、讀現行及讀指定版本權限的 AWS profile。

   ```sh
   set -e
   read -r kind
   case "$kind" in
     test) bucket=iamreal-offsite-test ;;
     production) bucket=iamreal-offsite-prod ;;
     *) exit 1 ;;
   esac
   branch=$(ruby -ryaml -e 'puts YAML.load_file(ARGV[0]).fetch("env").fetch(ARGV[1].upcase + "_FINGERPRINT_BRANCH")' .github/workflows/offsite-copy.yml "$kind")
   work=$(mktemp -d)
   export AWS_REGION=us-east-1
   go build -o "$work/iamreal-verify" ./cmd/iamreal-verify
   git init -q "$work/fingerprints"
   git -C "$work/fingerprints" remote add origin https://github.com/iamreal-tw/fingerprints.git
   git -C "$work/fingerprints" fetch --no-tags origin "refs/heads/$branch"
   independent="$work/latest.jsonl"
   git -C "$work/fingerprints" show FETCH_HEAD:fingerprints.jsonl > "$independent"
   ```

## 步驟

1. **營運者** 以最新清單指定的版本取回遮蔽紀錄和紀錄分檔。清冊逐鍵取現行版本，設定只取最新日期鍵的現行版本。清單缺少時，工具會標明這是舊副本，並取現行版本。清單存在但有版本缺失或核對失敗時，先處理錯誤。工具只在全部取回後才交出目錄。遮蔽紀錄已固定的前綴可從獨立的 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints) 程式庫取回。

   ```sh
   restore_dir="$work/recovered"
   "$work/iamreal-verify" download-snapshot -bucket "$bucket" "$restore_dir"
   git -C "$work/fingerprints" fetch --no-tags origin "refs/heads/$branch"
   git -C "$work/fingerprints" show FETCH_HEAD:fingerprints.jsonl > "$independent"
   manifest="$restore_dir/proof-log/offsite-snapshot.json"
   if test -f "$manifest"; then
     commit=$(jq -er .independent_commit "$manifest")
     git -C "$work/fingerprints" merge-base --is-ancestor "$commit" FETCH_HEAD
     git -C "$work/fingerprints" show "$commit:fingerprints.jsonl" > "$work/pinned.jsonl"
     "$work/iamreal-verify" verify-snapshot -proof-log "$kind" \
       -independent-fingerprints "$work/pinned.jsonl" "$restore_dir"
   fi
   ```

   取件後重新抓同一個獨立分支，讓離線重驗也能找到取件期間新公布的清單提交。以清單提交完成離線重驗後，保留原樣供查核。另複製到隔離的工作目錄進行後續步驟。上一份清單指到的非現行版本在 30 天後可能已經不在，中斷之後要盡快重跑。

   ```sh
   cp -R "$restore_dir" "$work/staging"
   restore_dir="$work/staging"
   if test -f "$manifest"; then mv "$restore_dir/proof-log/offsite-snapshot.json" "$work/staging-manifest.json"; fi
   ```

   帳號擁有者的設定取 `account-owner-settings/YYYY-MM-DD.jsonl` 中日期最新的鍵及其現行版本。依最近一次成功抄錄的步驟摘要中該鍵的 `sample passed` 核對日期和 SHA-256，再記下取件工具報出的版本 ID。空檔表示沒有生效的設定；摘要顯示來源無檔時，先與先前副本和已知設定交叉核對。應有的檔案缺失、雜湊不符或無法確認設定狀態時，維持停止公開。
2. **coding agent** 把獨立保存的指紋檔放入取回的 `proof-log/fingerprints.jsonl`。副本落後時，由**營運者**確認可恢復範圍；**coding agent**保留完整的獨立指紋檔，用截至可取得的最後一次公布的原始各行製作工作用指紋檔，之後的公布列入遺失範圍。獨立檔為空時，清單內 `publications_jsonl` 留有正本可配合已接受前綴的公布行，可用 `jq -jr .publications_jsonl "$manifest"` 取出。這部分只憑正本，維持停收並在交接時註明。若現行遮蔽紀錄指向超出復原筆數的紀錄，維持停收並交營運者確認如何取回對應紀錄。先確認復原範圍內含這些紀錄，避免復收後重用它們的序號。

   S3 副本只有清冊原檔，先重建索引。把 `restore_dir` 設為取回資料的絕對路徑，在程式庫根目錄用 [`iamreal-crl index`](../../crl/README.md#存檔索引)從取回的清冊原檔重建。先把輸出留在暫存目錄。

   ```sh
   go build -o "$work/iamreal-crl" ./cmd/iamreal-crl
   index_status=0
   "$work/iamreal-crl" index "$restore_dir/crl" > "$work/crl-index.jsonl" || index_status=$?
   printf 'index exit code: %s\n' "$index_status"
   ```

   結束碼 0 時可採用索引。結束碼 1 且輸出顯示有不可用的清冊時，索引仍有全部的列。先確認每個不可用的原因，再採用索引並做下一步的完整驗證。其他錯誤先查清楚。

   ```sh
   cp "$work/crl-index.jsonl" "$restore_dir/crl/index.jsonl"
   ```

3. **coding agent** 在程式庫根目錄依[安裝說明](../../cmd/iamreal-verify/README.md#安裝)建置 `spartan-verify`、準備驗證金鑰並設定 `spartan` 和 `keys`。沿用先前建置的 `"$work/iamreal-verify"` 與指向工作副本的 `restore_dir`，從第 1 筆完整驗證。

   ```sh
   verify_status=0
   "$work/iamreal-verify" -spartan-verify "$spartan" -vk-dir "$keys" -proof-log "$kind" \
     -recovery-fingerprints "$independent" -data "$restore_dir" || verify_status=$?
   printf 'verification exit code: %s\n' "$verify_status"
   ```

   測試演練用 `-proof-log test` 與測試環境的指紋檔。確認每筆紀錄的結果、`every fingerprint is the proof log's`，以及輸出的筆數與指紋。交接給尚未公開的新桶的紀錄檔須剛好包含已核對的筆數；獨立驗證會略過該筆數之後的紀錄，空物件重建會讀取放進桶裡的紀錄。需要較早的公布點時，保留現行檔案經核對的前綴，以免取回舊版時把已遮蔽的名稱帶回。雜湊清單和卡片狀態檔未抄到副本，首次核對可能因此以 1 結束；逐項確認錯誤只有預期缺少的衍生檔。必須看到 `independent redaction prefix checked`；它核對完整獨立檔最後一行的遮蔽行數和雜湊。遮蔽前綴核對失敗時先依第 4 步的隔離遮蔽程序補做，再回到本步驟。其他錯誤或可能還有未固定且未抄到的遮蔽時，維持停收與停止公開，向營運者核對處置紀錄。核對不到這次選定的公布指紋、檔案有缺或有無效紀錄時，記下範圍和輸出，交給營運者，先維持停收。
4. **coding agent** 用上一步建置的工具，從驗過的紀錄檔補回雜湊清單。工具逐行核對第 2 步放入的獨立指紋檔，全部相符後才寫出 `proof-log/hashes/*.txt`。

   ```sh
   "$work/iamreal-verify" rebuild-hash-lists -proof-log "$kind" "$restore_dir/proof-log"
   ```

   測試演練用 `-proof-log test`。結束碼非 0 時維持停收。若指紋不符，依輸出列出的雜湊清單及對應的紀錄檔，核對公布筆數與指紋檔版本。

   結束碼為 0 後，**營運者** 把驗過的紀錄檔、雜湊清單、指紋檔、遮蔽紀錄、清冊原檔及索引放到尚未公開的新桶。公開前重新取同一分支的最新提交，再帶 `-recovery-fingerprints` 重驗。

   ```sh
   git -C "$work/fingerprints" fetch --no-tags origin "refs/heads/$branch"
   git -C "$work/fingerprints" show FETCH_HEAD:fingerprints.jsonl > "$independent"
   ```

   若最新提交已固定新的遮蔽，離線快照仍可能含有帳號名稱。維護者先保持停收和停止公開，取回已固定的遮蔽紀錄原始行，以最新指紋的行數和雜湊核對。逐筆對照序號及平台，在隔離的工作資料上依 [#1278](https://github.com/iamreal-tw/iamreal/issues/1278) 的遮蔽程序補齊兩邊：從完整帳號的名稱和 salt 算出承諾，將該欄位換成遮蔽寫法，並補齊對應的原始遮蔽紀錄。保留原來的日期、行序及位元組，重新核對前綴和各分檔。仍缺原始行、必要紀錄或重驗未通過時，維持停止公開。修正後再次取得最新獨立指紋，帶 `-recovery-fingerprints` 完成重驗才可切換。

   第 5 步的新後端完成重建和重驗後，**營運者**用第 1 步取回的檔案[放回帳號擁有者的設定](migrate-provider.md#放回帳號擁有者的設定)。確認新後端套用並發布設定後，才恢復公開查詢。
5. **營運者** 照[從證明紀錄重建](rebuild-from-proof-log.md#步驟)第 1 到 4 步，用新後端供核對的網址確認 `swapped`，再照第 5 到 6 步對新環境重驗。**coding agent** 確認同一公布點的完整重驗以 0 結束，卡片狀態零跳過，並核對既有島民證明頁的宣告、紀錄和顯示設定與留存的內容相符。**營運者** 完成核對才切換正式網域。演練只在隔離環境確認可復收。

## 怎麼確認做完

- **營運者** 正式事件在網域切換後手動觸發已啟用的 [`reverify`](../../.github/docs/reverify.md)，帶回執行連結。確認完整重驗通過、卡片狀態零跳過，且清冊鏡像已將最新清冊同步給新物件，才恢復收過卡。隔離演練沿用第 5 步的重驗證據，核對清冊同步後在隔離環境復收。
- **coding agent** 核對新環境公開的公布日期、筆數和指紋，留下 `swapped` 回應、獨立驗證通過與逐張比對的證據；確認公開 `config` 的 `paused` 為 `false`。
- **營運者** 以副本與獨立指紋都拿得到、且完成核對的最後一次公布為界，公告其後的過卡要重做。那次公布之後的紀錄、還沒用掉的題目、連線紀錄都救不回來。

## 之後要開的 issue

- **coding agent** 起草，**營運者**開公開 issue。附事件原因、最後恢復的公布日期與筆數、缺少的範圍、重建與重驗連結、恢復時間和公告。
