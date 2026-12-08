# 從副本換回一個紀錄檔或清冊檔

副本桶只有一個寫者。寫入一律由 `offsite-copy` 工作流程執行；排程和手動觸發共用同一個 concurrency group。維護者透過工作流程重跑，勿直接用 CLI 寫桶。

## 什麼時候用

每天的[獨立驗證](../../.github/docs/reverify.md)指出單一紀錄檔或清冊檔不見了，或雜湊變了，且能確認只是正本的這一檔受損。依 [ADR-0033](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#從副本換回一個檔)，換回單檔時不停止收過卡。

## 動手前先確認什麼

1. **coding agent** 確認環境、物件路徑、重驗連結和錯誤原文，並記下涵蓋該檔的公布日期、筆數和指紋，或清冊檔名中的 SHA-256。若無法區分舊檔受損和後端寫出壞紀錄，交給營運者依[重驗失敗的處理](../../.github/docs/reverify.md)判斷，再決定能否用這份手冊。
2. **營運者** 和 #1278 的後台操作者約定這次換檔的時段。等所有遮蔽、恢復與中斷後的補寫都完成，從首次核對起到寫回完成暫停這些動作。確認受影響的是哪個 R2 儲存桶、哪個副本物件版本。紀錄分檔取最新快照清單指定的版本；清冊取該鍵的現行版本。其他版本可能含已遮蔽的帳號名稱。未滿的最後一檔還要核對指定版本涵蓋正本要恢復的公布筆數。整個儲存桶拿不回來時，走 ADR-0033 的「帳號拿不回來」。

## 步驟

1. **營運者** 下載副本的 `proof-log/offsite-snapshot.json`。紀錄分檔從 `objects` 查該鍵，用 `aws s3api get-object --bucket "$bucket" --key "$key" --version-id "$version" "$file"` 取件，核對 SHA-256 與清單相同。清單缺失時先依[舊桶取件程序](recover-lost-account.md#步驟)核對。清冊直接下載該鍵的現行版本，核對檔名中的 SHA-256。保留原檔名。交給 coding agent 本機檔案路徑、原物件路徑、版本與公布日期，清冊檔則帶回檔名。不開放副本或轉交權杖。
2. **coding agent** 在程式庫根目錄建置工具。工作目錄留給後面的下載和核對使用。

   ```sh
   work=$(mktemp -d)
   go build -o "$work/iamreal-verify" ./cmd/iamreal-verify
   ```

   開始核對前，由**營運者**直接從正本桶讀取目標鍵。讀得到就把原檔另存到受限的工作目錄，連同這次讀取的 ETag 一起保全。只有確定收到缺檔回應才記為缺檔。若換回的是紀錄分檔，再從桶保存現行遮蔽紀錄（缺檔則記下缺檔），並核對公開網址取得的位元組相同。

   **營運者**用目標原檔的起訖序號、行數和正本桶內對應的 `proof-log/hashes/<分檔編號>.txt` 確認該分檔實際寫入的範圍，包含每日指紋尚未涵蓋的尾端。雜湊清單的第一行是前一檔結尾的指紋，之後每行對應一筆紀錄。缺檔或損壞到無法從原檔確認時，從後端 Durable Object 的封存紀錄（`full_files` 中對應的 `records_before` 和 `fingerprint_after`）及該分檔的雜湊清單交叉核對。兩者必須指向同一個分檔，完整清單重算的結尾指紋也要相符。若候選檔短於已寫入範圍，或無法確認該範圍，就停止換檔。已封存的滿檔只接受完整且都通過核對的 1,000 筆。

   把 `download_dir` 設為營運者交接的下載目錄（絕對路徑）。以下用測試網站的第一個紀錄檔示範。檔名表示這個檔之前已有幾筆紀錄。

   ```sh
   file=0000000000000000.jsonl
   "$work/iamreal-verify" verify-part -proof-log test \
     -directory https://test-data.iamreal.tw/proof-log/ "$download_dir/$file"
   wc -c < "$download_dir/$file"
   ```

   候選檔少於雜湊清單所記的筆數時，指令以結束碼 1 拒絕。成功時會印出 `published bytes verified`。核對該數字等於候選檔的完整位元組數，因為指令只驗到已公布的筆數。若每日指紋還沒涵蓋已寫入的尾端，等到有指紋涵蓋全檔再重新核對。重驗用的指紋若有公開留存的一份，也核對同日期、筆數與指紋；正式的另存一份在 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints)。若取回的版本落後於所需公布點，或不符合正本的遮蔽紀錄，暫停換檔並交給營運者處理。結束碼 1 是資料不相符，2 是讀不到檔或缺少可用的指紋。任一檢查未過就停，回報缺的檔案或不相符的值。

   清冊檔改用整個檔案的 SHA-256 比對檔名。先把 `file` 設為營運者交接的檔名。

   ```sh
   printf '%s  %s\n' "${file%.crl}" "$download_dir/$file" | shasum -a 256 -c
   ```

   確認結束碼為 0 且顯示 `OK`。把驗過的路徑和輸出交回營運者。
3. **營運者** 寫入前直接從桶重新確認目標檔的 ETag 或缺檔狀態。紀錄分檔還要重讀遮蔽紀錄，與留存的原始位元組或缺檔狀態比對，並再次確認候選檔涵蓋正本的完整寫入範圍。任一項變動，或已換日、同一路徑可能正在更新時，從第 2 步重新核對。臨時建立一把寫入範圍只限目標 R2 桶的權杖。若是清冊檔，先記下對應的 `crl/0` 到 `crl/f` 其中一條無限期 bucket lock 規則，僅拿掉這一條（[#103](https://github.com/iamreal-tw/iamreal/issues/103)）。紀錄檔沒有這個步驟。
4. **營運者** 以條件式 PutObject 上傳已核對的位元組到同一路徑。目標存在時用先前留存的 ETag 作為 `If-Match`，已確認缺檔時用 `If-None-Match: *`。條件失敗須從核對重新開始。上傳嘗試結束後立即刪掉臨時權杖；清冊檔也立即加回原來那一條無限期規則。上傳失敗或開始上傳前中止，也要依已做的操作收回權杖、恢復規則，才能重新診斷。交回物件路徑、上傳結果、權杖已刪除與清冊鎖已恢復的確認。[R2 的 PutObject 條件](https://developers.cloudflare.com/r2/api/s3/api/#implemented-object-level-operations)
5. **營運者** 手動觸發 [`reverify`](../../.github/docs/reverify.md)，交回執行連結。**coding agent** 從正本的公開網址下載同一檔到另一個目錄，重跑第 2 步的核對並讀獨立驗證結果。將 `key` 設為交接的公開物件路徑，含 `proof-log/` 或 `crl/`。

   ```sh
   download_dir=$(mktemp -d "$work/public.XXXXXXXX")
   curl -fsS --max-time 60 -o "$download_dir/${key##*/}" "https://test-data.iamreal.tw/$key"
   ```

## 怎麼確認做完

- **coding agent** 確認正本讀得到、檔案核對通過、獨立驗證顯示 `passed: exit code 0`，且執行紀錄顯示這次實際讀到修復的檔和涵蓋它的公布點，相關的缺檔或雜湊錯誤已消失。仍有錯就保留輸出，交營運者依重驗結果處理。
- **營運者** 確認臨時權杖已刪，清冊檔適用的無限期規則已加回。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue。附檔案路徑、公布日期、錯誤、已知原因、如何換回和重驗連結。測試環境依 ADR-0028 把結果交給營運者。
