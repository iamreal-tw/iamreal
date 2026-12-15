# 同一個清冊編號有兩份不同的清冊

內政部的清冊有簽章，偽造不了。可是同一把發證金鑰（G2 或 G3，下面說「那一代」）、同一個 `cRLNumber`，可能出現兩份位元組不同、都驗得過簽章的清冊，例如重新簽發。這代表發證端出了異常。規則照現行：後端照索引的全序選清冊，Go 的索引用同一個排序（[`spec/revocation-tree.md`](../../spec/revocation-tree.md)「Who checks what」）；裝置在最高編號有兩份時不選（[`spec/device-checks.md`](../../spec/device-checks.md)「The CRL」）。後端選到的不一定是廢止名單比較完整的那一份。這種情況很少發生，所以不改規則，發生時由維護者照這份手冊處理（[#1357](https://github.com/iamreal-tw/iamreal/issues/1357)）。

## 什麼時候用

- 即時輸出出現 `crl_number_conflict` 事件（[`worker/docs/schedule.md`](../../worker/docs/schedule.md)）。即時輸出沒有保存，錯過了也沒關係，下面第 1 步直接從索引找。
- 持卡人回報某一代的卡片一直得到 `crl_unavailable`，而內政部的清冊網址正常。

## 動手前先確認什麼

1. **coding agent** 下載現行的索引，列出同一代、同一個編號有兩行以上可用清冊的編號。測試網站用 `https://test-data.iamreal.tw`，正式網站用 `https://data.iamreal.tw`。

   ```sh
   data=https://test-data.iamreal.tw
   curl -fsS "$data/crl/index.jsonl" -o index.jsonl
   jq -c 'select(.root | test("^[0-9a-f]{64}$"))' index.jsonl |
     jq -s -c 'group_by([.issuer, .crl_number])[] | select(length > 1)
       | {issuer: .[0].issuer, crl_number: .[0].crl_number, files: map({sha256, this_update, root})}'
   ```

   沒有輸出就沒有同號的可用清冊，不用往下做。有輸出時記下每一組的 `issuer`、`crl_number` 和各份的 `sha256`、`root`。

2. **coding agent** 看那一代最高的可用編號和它有幾份。印出的是份數和編號。

   ```sh
   issuer=G3   # 第 1 步那一組的 issuer
   jq -r --arg i "$issuer" 'select(.issuer == $i and (.root | test("^[0-9a-f]{64}$"))) | .crl_number' index.jsonl |
     sort -n | uniq -c | tail -1
   ```

   - 編號比同號的那個大：已經有更新的清冊，裝置和後端都用新的那一份，這次衝突不影響收件。跳到「之後要開的 issue」。
   - 就是同號的那個編號：往下做。

## 步驟

1. **coding agent** 比對兩份的 `root`。樹只由廢止的序號決定（[`spec/revocation-tree.md`](../../spec/revocation-tree.md)「Tree」）：`root` 相同，兩份廢止的是同樣的卡片，選哪一份都一樣，跳到第 4 步；`root` 不同，做第 2 步。

2. **coding agent** 下載兩份原檔，列出只在其中一份的序號。先在程式庫根目錄照 [`crl/README.md`](../../crl/README.md)「單獨執行」編譯 `iamreal-crl`。執行時依序輸入 SHA-256 較大的那一份（後端選的）和較小的那一份，以空格隔開。

   ```sh
   read -r a b
   for s in "$a" "$b"; do
     curl -fsS "$data/crl/$s.crl" -o "$s.crl"
     ./iamreal-crl check -issuer "$issuer" "$s.crl"
     openssl crl -inform DER -in "$s.crl" -noout -text |
       awk '/Serial Number:/ { print toupper($3) }' | sort -u > "$s.serials"
   done
   comm -23 "$a.serials" "$b.serials" > only-in-chosen.txt
   comm -13 "$a.serials" "$b.serials" > only-in-other.txt
   wc -l only-in-chosen.txt only-in-other.txt
   ```

   核對兩份的 `usable` 是 `yes`，`sha256` 和 `root` 和第 1 步記下的相同。

   - `only-in-other.txt` 是空的：後端選的那一份已包含另一份的全部廢止序號，不停收，跳到第 4 步。
   - `only-in-other.txt` 不是空的：有卡片在另一份被廢止、在後端選的那一份沒有，後端可能收下這些卡片。把兩個檔的行數和兩份的 `this_update` 交給營運者，做第 3 步。序號清單只放在交接裡，不貼進公開的 issue。

3. **營運者** 在管理後台停止收過卡，照[停止和恢復收過卡](../../worker/docs/pause-and-resume.md#怎麼停止更改停止原因和恢復)的「從管理後台」：在 `/admin/card-proofs` 的「停止收過卡」選「平常的停止」，寫一句公開理由，例如「內政部 G3 同一個編號的清冊有兩份內容不同的版本，等內政部更新清冊後恢復」，按「核對停止收過卡」，再按「確認停止收過卡」。照同一份文件的第 2 步確認停了。管理後台壞掉時用同一份文件的設定值 `CARD_PROOFS_PAUSED`。

   這個開關停的是全部的過卡，兩代都停，沒有只停一代的開關。

   有下面任一個情形時恢復，照同一份文件的第 4 步：

   - **內政部發出更高編號的清冊**：照「動手前先確認什麼」第 2 步重下載索引，那一代最高的可用編號已經比同號的那個大。鏡像每小時抓一次清冊。
   - **查明了**：內政部說明後端選的那一份才算數。查明的根據寫進 issue。

4. **coding agent** 記下：最高編號還是同號的那個時，那一代的卡片在更高編號的清冊出現之前，過卡都得到 `crl_unavailable`，過卡頁不說明原因。這是裝置的規則，照常；另一代不受影響。

## 怎麼確認做完

- **coding agent** 有停收時，執行 `curl -s https://test.iamreal.tw/api/v1/config`（正式網站換成 `https://iamreal.tw`），`paused` 是 `false`（設定值也沒有停止時），並看 `card-proof-pauses.jsonl` 有停止和恢復各一行（[停止和恢復收過卡](../../worker/docs/pause-and-resume.md#管理後台的開關和公開檔)）。
- **coding agent** 照「動手前先確認什麼」第 2 步確認那一代最高的可用編號只有一份；或 issue 裡寫了查明的根據。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue：發證金鑰、清冊編號、兩份的 SHA-256 和 `this_update`、樹根是否相同、只在一份裡的序號各幾筆、有沒有停收、停收和恢復的時間、恢復的根據。不寫序號本身。測試環境把結果交給營運者。
- 這種情況第二次發生，或 `only-in-other.txt` 不是空的，在 [#1357](https://github.com/iamreal-tw/iamreal/issues/1357) 留言，重新討論規則（停收那一代，或廢止序號取聯集）。
