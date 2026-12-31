# iamreal-verify

獨立驗證一份證明紀錄：整份證明紀錄是否成立、每一筆的結果、最後每張卡片和每個帳號的現況。預設直接從網路讀公布在 `https://data.iamreal.tw/` 的證明紀錄和清冊存檔（見「下載」）；也可以給一個紀錄檔案，或公布的紀錄目錄（每 100 筆一檔，加上每一檔的雜湊清單和指紋檔 `fingerprints.jsonl`）。讀紀錄目錄時，也拿後端公開的卡片狀態檔和自己算出來的每張卡片逐張比（見「卡片狀態檔」）；從 `-data` 讀時，再把後端公開的宣告總覽，和指令自己從證明紀錄寫出的宣告總覽逐行比對（見「宣告總覽」）。把 `verifier/`（驗證每一筆的證明）、`prooflog/`（紀錄規則）和 `crl/`（清冊存檔，回答樹根是否被承認）接起來。

## 讓 AI 程式助理幫你驗證

「如何驗證證明紀錄」那一頁（`design/copy/verify.md` 第 3 塊）給的提示詞，逐字放在這裡，讓人可以對照兩邊有沒有被改過：

```
請幫我驗證島民證明（iamreal.tw）的公開的證明紀錄。
1. 取得公開的程式庫 github.com/iamreal-tw/iamreal，
   讀 cmd/iamreal-verify/README.md。
2. 照說明編譯 iamreal-verify，下載證明紀錄和廢止清冊的存檔，完整重算。
3. 告訴我：整份證明紀錄是否成立、有幾筆紀錄、現在有幾張島民證明。
4. 然後問我想查哪個 Threads 帳號，從重算的結果告訴我：
   現在有哪些島民證明寫著它、各自上次用自然人憑證簽署是哪一天。
只執行這個程式庫裡的說明要求的指令，執行前先讓我看過。
```

請先依「安裝」編譯指令及準備驗證金鑰，再依「下載」驗證證明紀錄。指令會下載所需的證明紀錄和清冊存檔，預設會完整重算。

## 安裝

請取得公開程式庫 `github.com/iamreal-tw/iamreal`，並使用完整的 clone：重建驗證金鑰時會用到程式庫較早的提交（commit），以 `--depth` 取得的淺層 clone 缺少這些提交。選擇版本時，請確認要驗證的紀錄中，`circuit` 的值都列在該版本的[電路表](../../spec/proof-verification.md#circuits-and-proving-system)。請在程式庫根目錄執行以下指令。這套指令適用於以 circom 電路及 Spartan2 產生的證明。請準備 Go 1.26、Rust 1.99.1、`shasum` 及[電路重建所需的工具](../../circuits/card-proof/README.md)。重建會透過網路取得固定版本的原始碼與依賴，需要至少 8 GiB 的磁碟空間。執行重建前，請確認所指定的 `card-proof-build` 目錄尚未建立。

```sh
rustup toolchain install 1.99.1 --profile minimal
CGO_ENABLED=0 go build -o iamreal-verify ./cmd/iamreal-verify
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml \
  --target-dir "$PWD/verifier/spartan-verify/target"
verifier/spartan-verify/rebuild-keys.sh "$PWD/card-proof-build" --from-commits
spartan="$PWD/verifier/spartan-verify/target/release/spartan-verify"
keys="$PWD/card-proof-build/vk"
```

電路表的每一列都有「Rebuild commit」欄，記錄可重建該列驗證金鑰的提交。`rebuild-keys.sh --from-commits` 會逐一取出表中各個提交的原始碼，以該提交所指定的工具版本重建驗證金鑰。接著，指令會計算這些金鑰的 SHA-256，並與使用該提交的每一列的 `circuit` 比對；有任何一列找不到相符的金鑰時，指令會失敗。因此，即使程式庫目前的電路原始碼已與某筆紀錄所使用的電路不同，仍可依電路表中對應列的提交，重建該電路的驗證金鑰。表中每個不同的提交各需建置一次，建置完成後，指令只保留驗證金鑰。若所需的提交不在本機，指令會中止，並提示改用完整的 clone，或執行 `git fetch --unshallow`。

`-vk-dir` 指定存放驗證金鑰的目錄。[電路表](../../spec/proof-verification.md#circuits-and-proving-system)的每一列各有一份驗證金鑰，皆須為未壓縮的二進位檔，檔名是該列的 SHA-256，後接 `.vk`。如果已取得金鑰檔，可省略 `rebuild-keys.sh`，並將 `keys` 設為存放這些檔案的絕對路徑。首次使用某份金鑰時，`iamreal-verify` 會將電路表所列的摘要傳給 `spartan-verify`。`spartan-verify` 會核對金鑰檔案的 SHA-256，載入成功後才回覆 `ready`。同一次執行中，`iamreal-verify` 會重用已載入金鑰的子行程。後續範例沿用 `spartan` 和 `keys`，請在同一個 shell 執行。

若只用 `verify-part` 核對單一紀錄檔，只需編譯 `iamreal-verify`。

## 下載

證明紀錄和清冊存檔放在 `https://data.iamreal.tw/`（ADR-0027），下載不經過網站的後端。測試的證明紀錄放在 `https://test-data.iamreal.tw/`，排法相同（ADR-0028）。

```
https://data.iamreal.tw/
  proof-log/
    0000000000000000.jsonl        紀錄目錄，每 100 筆一檔，檔名是這一檔之前的筆數
    0000000000000100.jsonl
    …
    fingerprints.jsonl            指紋檔：每天一行，公布筆數、指紋，以及遮蔽紀錄的行數和雜湊
    redactions.jsonl             遮蔽紀錄：每次遮蔽或恢復，受影響的紀錄各新增一行
    hashes/
      0000000000000000.txt        雜湊清單，檔名同紀錄目錄
      …
    card-state/
      2026-11-18.jsonl            卡片狀態檔，只留 7 天，檔名是寫入那天的台灣日期
  summary/
    2026-11-18.jsonl              宣告總覽，留寫入那天和之前 6 天的（按日曆算，跳過的那天沒有檔），檔名是指紋檔對應那一行的台灣日期
    latest.jsonl                  最新的一份宣告總覽，位元組和同一天的 <日期>.jsonl 相同
  crl/
    index.jsonl                   清冊存檔的索引
    <SHA-256>.crl                 每份清冊的原始位元組，檔名是內容的 SHA-256
    patches/
      <上一份的 SHA-256>-<這一份的 SHA-256>.patch
                                  清冊差異檔：從同一把發證金鑰的上一份可用清冊還原出這一份。不屬於清冊存檔
```

格式見 `spec/record.md`「The published proof log」、`spec/declaration-summary.md` 和 `spec/revocation-tree.md`「Archive index」「CRL patches」。

**指令自己下載。** 如果沒有指定紀錄檔案，指令會從 `-data` 指定的網址下載資料（預設為 `https://data.iamreal.tw/`）。執行範例前，請依「安裝」設定 `spartan` 和 `keys`。

```sh
./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys"
./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys" -proof-log test -data https://test-data.iamreal.tw/
```

第一行驗證正式的證明紀錄。若要驗證測試的證明紀錄，請改執行第二行，同時指定測試的資料網域與 `-proof-log test`。驗證完成後，請依[結束碼](#結束碼)判讀結果，並核對輸出的筆數是否涵蓋你要驗證的那一次公布。

看到 `records: 0` 時，請先看結束碼。

- **已公布 0 筆。** 指紋檔最後一行的 `count` 是 0，且結束碼是 0，表示驗證通過。截至這次公布，證明紀錄有 0 筆，島民證明有 0 張。輸出不會列出卡片或帳號。
- **指紋檔是空的。** 如果指令回報 `fingerprints.jsonl: 0 line(s)`，指紋檔裡沒有任何一天的公布筆數。即使結束碼是 0，也無法確認已公布幾筆紀錄、幾張島民證明。
- **找不到指紋檔。** 如果指令回報 `fingerprints.jsonl is missing`，結束碼是 1，表示無法確認公布筆數。第一次公布前也會出現這個訊息。這時不能從 `records: 0` 判斷有幾張島民證明，也不能單憑這個訊息判定紀錄遭到竄改。若尚未首次公布，請等到公布後再執行一次。

- 先下載 `proof-log/fingerprints.jsonl`，從它說的公布筆數（最後一行的筆數；指紋檔有問題時見「紀錄目錄」）算出有哪些紀錄檔：筆數 n 時是檔名 0、100、200……小於 n 的每一個，再下載每一檔的雜湊清單。不需要列出目錄。指紋檔沒說公布了幾筆時（沒有這個檔、0 位元組、沒有一行照樣板寫），當成公布了 0 筆，不下載任何紀錄檔；指紋檔的問題照樣報出。
- **只核對到那一行的筆數。** 寫滿的紀錄檔不等換日就公布，最後一檔和它的雜湊清單白天也會變長，所以下載到的紀錄可能比指紋檔的筆數多；多出來的是還沒公布的紀錄，不檢查。最後一份雜湊清單也只核對到那一筆：紀錄檔和清單是先後下載的，中間可能又多了幾行。
- 證明紀錄成立時，再下載指紋檔最後一行那天的卡片狀態檔 `proof-log/card-state/<日期>.jsonl`（見「卡片狀態檔」）和宣告總覽 `summary/<日期>.jsonl`；那一天的宣告總覽在時，也下載 `summary/latest.jsonl`（見「宣告總覽」）。
- 再下載 `crl/index.jsonl` 和它列出的每一份清冊，完整重算（見「清冊存檔：完整重算或只信索引」）；加 `-crl-trust-index` 時只下載索引。清冊存檔裡的清冊只會變多，一份 G2 的清冊約 17 MB，一天多 8 份。
- **清冊用差異檔還原**（`spec/revocation-tree.md`「CRL patches」）。照索引的順序，每把發證金鑰的第一份可用清冊下載整份（`<SHA-256>.crl`），之後的每一份只下載它的清冊差異檔（`patches/<上一份>-<這一份>.patch`，從索引相鄰的兩行推出檔名，不列目錄），從上一份還原，核對還原出來的 SHA-256 等於檔名。同一把金鑰相鄰兩份只差幾十到幾百筆，差異檔是幾 KB，整份是十幾 MB。索引說不可用的檔（`root` 是 `-` 加代碼）照舊下載整份，也不當下一份的上一份。用哪一份當上一份是照索引說的，但索引不用信：差異檔還原出來的只有 SHA-256 對了才算數，索引寫錯只會多下載整份，不會讀錯檔。
- **差異檔不能用時下載整份。** 差異檔不在、下載出錯、讀不懂（`spec/revocation-tree.md`「A patch that cannot be used」）、比 64 MiB 大，或還原出來的 SHA-256 不是檔名時，在標準錯誤印一行（`iamreal-verify: <差異檔的網址>: <原因>; downloading the CRL whole`），改下載那一份整份；結束碼不因此變。鏡像寫好差異檔之前（一份清冊進來的那一輪，或寫不成、等下一輪補的時候）會看到這一行。下載整份的那一份照樣是同一把金鑰下一份的上一份，後面的差異檔照樣用。沒有選項關掉差異檔：結果和全部下載整份時逐位元組相同，只有標準錯誤上「downloading …」那幾行不同；唯一的例外是下一點說的：伺服器的 ETag 不是內容的 MD5 時，原檔被換成一樣長、內容不同的檔。
- **用差異檔的清冊，先用 `HEAD` 問原檔在不在、多長、內容的 MD5。** 清冊存檔是原檔（差異檔不屬於它），所以每天的獨立驗證也要看得出原檔少了或壞了。原檔不在（`404`）時不下載差異檔，那一份不放進清冊存檔，和全部下載整份時一樣報「索引列了但目錄裡沒有」，結束碼 1。原檔的長度（`Content-Length`）和差異檔還原出來的不同時，在標準錯誤印一行（`iamreal-verify: <原檔的網址>: <原檔的長度> bytes, not the <還原出來的長度> its patch gives; downloading the CRL whole`），改下載那一份整份，整份的 SHA-256 不是檔名，就和全部下載整份時一樣報出來。長度一樣時再比 ETag：`ETag` 是引號裡 32 個十六進位數字（大小寫都算）時，當它是原檔內容的 MD5（R2 對單次上傳的檔是這樣：2026-11-28 對 `https://test-data.iamreal.tw/` 的 70 份清冊逐份下載比過，每一份都是；鏡像寫清冊都是單次上傳），和差異檔還原出來的內容的 MD5 不同時，同樣印一行（`iamreal-verify: <原檔的網址>: ETag "<ETag 的 MD5，小寫>", not the MD5 of what its patch gives, <還原出來的 MD5>; downloading the CRL whole`）、下載整份。`HEAD` 出錯或沒有長度時，同樣印一行（`iamreal-verify: <原檔的網址>: HEAD: <原因>; downloading the CRL whole`）、下載整份；這幾種結束碼都不因此變。ETag 不是這個樣子時（R2 多段上傳的檔是 32 個十六進位數字加 `-` 和段數，不是內容的 MD5：[R2 的說明「Upload objects」](https://developers.cloudflare.com/r2/objects/upload-objects/)；弱的 `W/`；別的伺服器自己的寫法）不比，只比長度，不印字：這時看不出原檔被換成一樣長、內容不同的檔。要確認每一份的內容而不靠 ETag，抄一份清冊存檔用本機目錄獨立驗證（讀整份），或比對抄本（ADR-0033）。MD5 在這裡只用來發現原檔和差異檔不同，不是安全上的檢查：清冊算不算數，照舊看 SHA-256 等於檔名。鏡像存的原檔照舊永久保存、鎖住（ADR-0033）。`HEAD` 不下載內容，但資料網域每一次約要 0.35 秒，所以照索引的順序一次問 8 個，在重建索引之前就先問，輪到那一份時答案通常已經在了（清冊照舊一份一份下載）。2026-11-28 在一台 M1 Max 上對測試網站（68 份清冊，66 份用差異檔）前後接著跑：先問 `HEAD` 54.0 秒，不問 `HEAD`（[#552](https://github.com/iamreal-tw/iamreal/pull/552)）56.0 秒，各跑一次，看不出差別；一個一個問是 80.6 秒。三次的標準輸出都相同。加上比 ETag 之後（同一天稍晚，70 份清冊、68 份用差異檔）58.5 秒，只比長度 55.8 秒，各跑一次；多的是 MD5 約 870 MB 的時間，輸出相同，沒有一份改下載整份。
- 每一份整份下載的清冊核對內容的 SHA-256 等於檔名，不同時在標準錯誤印一行、不放進清冊存檔（重算時就成了「索引列了但目錄裡沒有」），結束碼是 1。
- 不跟轉址：回 `3xx` 和 `200`、`404` 以外的狀態都是錯誤，結束碼 2（和過卡頁面一樣，`web/src/api.ts`）。
- 每種檔有大小上限，超過是錯誤（結束碼 2），不會只讀一部分：紀錄檔是 100 行、每行不超過證明的 150,672 個 base64 字元加 4 KiB；雜湊清單是 101 行；指紋檔 8 MiB；卡片狀態檔 4 GiB（正式的證明紀錄裡用過 Threads 的卡片，一列最長 308 位元組，數字寫到格式的上限時 323；夠 1,320 萬張卡片以上）；宣告總覽 4 GiB（以只宣告過 Threads 帳號的卡片為例，每張卡片只有一段宣告期間時，一列最長 259 位元組，至少可容納 1,650 萬張卡片。每多一段宣告期間，一列最多增加 84 位元組。每張卡片都有六段宣告期間時，至少可容納 630 萬張卡片）；清冊存檔的索引 16 MiB；一份清冊 64 MiB（最大的 G2 約 17 MB）。卡片狀態檔的上限寫在 `cardstate.go`，宣告總覽的寫在 `summary.go`，其他的寫在 `source.go`。
- 證明紀錄放在記憶體裡。清冊一份一份處理：下載一份（或它的差異檔，還原）、核對 SHA-256、算出它在索引裡的那一行，再處理下一份（[#439](https://github.com/iamreal-tw/iamreal/issues/439)）。記憶體裡除了正在處理的那一份，只多留上一份可用清冊（下一份的差異檔要從它還原），換到另一把金鑰時就放掉；磁碟上沒有清冊檔：一年的清冊存檔約 37 GB，不先整份抓下來。暫存目錄裡只有索引 `index.jsonl`，跑完刪掉，中途出錯或被中斷（`Ctrl-C`、`SIGTERM`）時也刪掉。
- 所以標準錯誤上「downloading …」（清冊或差異檔的網址）和「CRL …」是一份接一份交錯的。指令在下載清冊原檔之前檢查 `spartan-verify` 的版本，並在首次驗證各電路的證明時核對該電路的驗證金鑰。
- 2026-11-28 在一台 M1 Max 上使用舊版指令（以 Poseidon2 建樹）對 `https://test-data.iamreal.tw/` 執行完整驗證（0 筆紀錄、68 份清冊，G2、G3 各 34 份，整份共 874.8 MB），先後接連執行兩個版本的指令。使用差異檔的版本耗時 54.1 秒，下載 165.5 MB（兩把金鑰的第一份清冊共 25.7 MB，66 個差異檔共 139.8 MB），記憶體最高 378 MB。使用尚未支援差異檔的版本逐份下載原檔，耗時 82.2 秒、記憶體最高 355 MB。兩個版本的標準輸出逐位元組相同，結束碼都是 0；使用差異檔的版本沒有任何一份清冊改為下載整份。66 個差異檔中，43 個小於 22 KB（共 259 KB），其餘 23 個為 1 到 16 MB。這 23 個差異檔是由鏡像第一版尋找可複製段落的方法產生的；[#551](https://github.com/iamreal-tw/iamreal/pull/551) 已修正這個方法，但已經寫出的差異檔不會自動重新產生（[清冊差異檔量到的](../../worker/docs/schedule.md#清冊差異檔量到的)）。如果差異檔都和修正後一樣小（#551 量得同一份存檔 66 對清冊的差異檔合計約 510 KB），下載量約為兩份整份清冊加上這些差異檔，約 26 MB。
- 2026-11-26 在一台 M1 Max 上使用舊版指令（以 Poseidon2 建樹）對 `https://test-data.iamreal.tw/` 執行完整驗證（1 筆紀錄、58 份清冊共 746 MB，當時還沒有差異檔），耗時 74.7 秒，其中下載 40.1 秒、重建索引 32.6 秒，記憶體最高 370 MB。使用尚未採用逐份處理和[雜湊重用](../../crl/README.md#重用雜湊)的版本，驗證同一份資料耗時 573.7 秒（下載 41.7 秒、重建索引 531 秒），記憶體最高 221 MB。
- `-data` 也可以是本機的目錄，裡面照上面排（例如自己另外抄下來的一份）。讀本機目錄時每一份清冊都讀整份，不讀 `patches/`，抄的時候不用抄它。

## 用法

從資料網域或本機目錄讀取時，請輸入公布資料的網址或本機目錄路徑。

```sh
read -r data
./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys" -data "$data"
```

若紀錄檔與清冊存檔已保存在本機，請輸入清冊存檔目錄與紀錄檔的路徑。

```sh
read -r archive
read -r records
./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys" -crl-archive "$archive" "$records"
```

第一種讀 `-data` 底下的 `proof-log/` 和 `crl/`（見「下載」）。第二種讀本機的紀錄檔案（寫 `-` 時從標準輸入讀）或紀錄目錄（照下面「紀錄目錄」讀），清冊存檔另外給。兩種不能混用：給了紀錄檔案就不能給 `-data`，沒給紀錄檔案就不能給 `-crl-archive`。

| 選項 | 預設 | 說明 |
|---|---|---|
| `-spartan-verify` | （必填） | `spartan-verify` 0.1.0 執行檔的路徑 |
| `-vk-dir` | （必填） | 驗證金鑰目錄，金鑰以 SHA-256 加上 `.vk` 命名 |
| `-data` | `https://data.iamreal.tw/` | 公布的檔案的網址（`http://` 或 `https://`）或本機目錄，沒給紀錄檔案時讀它 |
| `-proof-log` | `production` | 照哪一份證明紀錄的表（接受的場合和平台）：`production`（正式的證明紀錄）或 `test`（測試的證明紀錄） |
| `-recovery-fingerprints` | （無） | 復原時，指定獨立保存的完整指紋檔。 |
| `-timeout` | `30s` | 載入金鑰後，驗證一份證明可用的時間。逾時時該筆的證明驗證不通過 |
| `-json` | 關 | 用 JSON 輸出 |
| `-crl-archive` | （無） | 給紀錄檔案時，清冊存檔的目錄，裡面有清冊檔案和索引 `index.jsonl`。沒給時沒有任何樹根被承認（見下面） |
| `-crl-trust-index` | 關 | 只讀索引，不拿清冊檔案重算（見下面） |
| `-card-state` | （指紋檔最後一行的日期） | 拿哪一天的卡片狀態檔比，寫成 `YYYY-MM-DD`。只能和紀錄目錄或 `-data` 一起用（見「卡片狀態檔」） |
| `-summary` | （指紋檔最後一行的日期） | 要比對哪一天的宣告總覽，寫成 `YYYY-MM-DD`。只能和 `-data` 一起用（見「宣告總覽」） |

發證金鑰和接受的電路編在程式裡，沒有選項能換；清冊存檔裡的清冊也只用這兩把發證金鑰驗章。

### 清冊存檔：完整重算或只信索引

第 3 項檢查（`root`）要知道每個樹根屬於哪些可用的清冊、清冊日期是哪天。這個答案從清冊存檔來：

- **預設：完整重算。** 指令對目錄裡的每一份清冊重新驗章、建樹，重建一份索引，再和 `index.jsonl` 逐行比對。依規格「Re-verifying with the index」，**以重建的索引為準**：兩者不一致時，指令在標準錯誤逐一回報每一處不一致，最後再印一行不一致的總數，接著依重建的索引繼續驗證，照常印出結果，但結束碼是 1，不會是 0。不一致的情況包括：沒有 `index.jsonl`（只回報一次）、`index.jsonl` 無法切分成行（結尾沒有 LF 或開頭有 BOM；只回報一次）、格式不合規格或順序錯誤的行（每行回報一次，附行號）、索引列了但目錄裡沒有的檔案、索引沒列的檔案，以及同一個檔案在兩份索引中的行不同。細節見 `crl/README.md` 的 `crl.RebuildArchive`。開始處理每一份清冊時，指令會在標準錯誤印一行。處理相鄰清冊時會重用雜湊結果。若要量測現行建樹時間，可使用 `iamreal-crl check` 的 `build_time` 欄位，詳見[清冊建樹與重用雜湊](../../crl/README.md#重用雜湊)。從網址讀取時無法列出目錄，因此只有讀取本機目錄時才找得到「索引沒列的檔案」；索引列了、但網址上不存在（`404`）的清冊，算作「索引列了但目錄裡沒有」。
- **`-crl-trust-index`：只信索引。** 只讀 `index.jsonl` 並檢查每一行的寫法（包括樹根小於 Tom-256 純量體的模數 `p`，即 P-256 的基體模數），不讀清冊檔案，所以快；但索引寫錯的樹根不會被發現。標準錯誤會印一行提醒。沒有 `index.jsonl`、或任何一行寫法不對時，沒有別的東西能代替它，停下，結束碼 2。

### 紀錄目錄

照規格 `spec/record.md`「The published proof log」。從網址讀（`-data`）和給本機的紀錄目錄，讀法相同：不列出目錄，只讀名字算得出來的檔案。

- **公布了幾筆**：`fingerprints.jsonl` 照樣板寫的行裡最大的筆數。指紋檔沒有問題時，就是最後一行的筆數。指紋檔有問題時，讀得懂的每一行都還對得到它說的那幾筆紀錄，每個問題報在它自己那一行（例如筆數減少報在減少的那一行，不是前一行的筆數超過證明紀錄）。
- **紀錄檔**：筆數 n 時，讀檔名 0、100、200……小於 n 的每一檔，照名字排序接起來就是整份證明紀錄；放到第 n 筆為止，之後的紀錄還沒公布，不讀。沒有 `fingerprints.jsonl`、0 位元組、或沒有一行照樣板寫時，不知道公布了幾筆：用 `-data` 時當成 0 筆，一個紀錄檔都不讀（伺服器可能對任何路徑都回 `200`）；給紀錄目錄時從 0 開始讀到第一個不存在的檔。兩種都在標準錯誤印一行說明，指紋檔的問題照樣報出。
- **切法**：除了最後一個都剛好 100 行，最後一個 1 到 100 行，沒有空檔；筆數以下的檔一個都不能少。行數照 LF 算，最後一個 LF 之後還有位元組時多算一行。不合的話整份證明紀錄不成立，代碼是 `directory`，行號是出問題的檔案開始（或應該開始）的那一行：例如少了 `0000000000000100.jsonl` 時，報第 101 行；檔名照舊寫第一筆的 `seq`（`0000000000000001.jsonl`）的目錄少了 `0000000000000000.jsonl`，在第 1 行報出來。最後一檔的紀錄比筆數少時切法沒有錯，由指紋檔的檢查報出筆數超過證明紀錄。代碼 `directory` 是規格定的（`spec/record.md`「The published proof log」）。
- 切法對了以後，接起來的檔案照紀錄檔案的規則檢查（`line`、`seq`），行號是整份證明紀錄的行號。
- **雜湊清單**：證明紀錄成立時，讀到的每個紀錄檔在 `hashes/` 裡要有一份雜湊清單（同樣的數字加 `.txt`），內容和從紀錄寫出來的逐位元組相同：第一行是這一檔之前的指紋，之後每筆紀錄的雜湊一行。知道筆數 n 時，最後一份清單只核對到第 n 筆（見「下載」）。少了、內容不同，每一份在標準錯誤印一行，結束碼是 1；全部對時在標準錯誤印一行「every list is the proof log's」。**沒有紀錄檔的清單**也是問題（規格這樣寫）：本機的目錄看得到整個 `hashes/`，每一份紀錄檔不在目錄裡的清單都報出來；筆數之後、紀錄檔也在的清單（寫滿但還沒公布）不是。從網址讀時不列目錄，看不到這種清單，不檢查。
- **遮蔽紀錄**：驗證紀錄目錄時，指令會讀取 `redactions.jsonl`。裝置用帳號名稱和隨機數算出一個值，稱為帳號的承諾。每筆紀錄的雜湊涵蓋這個承諾。遮蔽時會移除名稱和隨機數，留下相同的承諾，因此仍可用原本的雜湊核對該筆紀錄。遮蔽或恢復會改變受影響帳號在紀錄中的寫法。紀錄檔與遮蔽紀錄不一致，或已公布的遮蔽紀錄雜湊與指紋檔不符時，指令會回報 `redactions`。若下載期間資料有更新，請重新下載後再驗證。
- **指紋檔**：證明紀錄成立時，檢查 `fingerprints.jsonl` 的每一行：照樣板只有一種寫法、日期一行比一行晚、筆數不減少、筆數不超過證明紀錄的筆數、`fingerprint` 等於證明紀錄前 `count` 筆紀錄的指紋（筆數 0 時是 64 個 0）。每個問題在標準錯誤印一行（附行號），結束碼是 1；全部對時在標準錯誤印一行「every fingerprint is the proof log's」。沒有 `fingerprints.jsonl` 也算一個問題。
- 證明紀錄不成立時不檢查雜湊清單、指紋檔和卡片狀態檔。

### 核對單一紀錄檔

要核對從副本取回的紀錄檔，請保留原本的檔名，並以 `-directory` 指定包含 `fingerprints.jsonl`、`hashes/` 及遮蔽紀錄 `redactions.jsonl` 的紀錄目錄。尚無遮蔽紀錄時可省略 `redactions.jsonl`。你可以指定本機目錄或網址。以下指令核對正式證明紀錄的第一個檔案。

```sh
./iamreal-verify verify-part -directory https://data.iamreal.tw/proof-log/ ./0000000000000000.jsonl
```

如果檔案來自測試證明紀錄，請加上 `-proof-log test`，並使用測試證明紀錄的目錄。指令會重算檔內已公布紀錄的雜湊，從檔案起點的指紋往後重算，並與指紋檔中涵蓋該檔的指紋比對。如果用於比對的指紋也涵蓋後續紀錄，指令會從雜湊清單取得這些紀錄的雜湊。指令會從遮蔽紀錄的第一行起，讀取指紋檔記載的行數，重新計算雜湊，並與指紋檔記載的雜湊比對。指令也會依照遮蔽紀錄，檢查待核對的紀錄檔是否已遮蔽或公開相應的帳號名稱。最後一檔只核對到指紋檔最後一行的筆數。若要從副本還原受損的紀錄檔，請使用副本的現行版本和正本最新的遮蔽紀錄。

資料相符時，指令會印出已核對的位元組數，結束碼為 0。資料不符時，結束碼為 1。無法讀取檔案或缺少已公布的指紋時，結束碼為 2。若要驗證檔內的證明或依卡片狀態核對遮蔽紀錄中的宣告種類，請執行前述完整驗證。

### 從異地副本復原

即使只復原到較早的公布日期，工具也會用完整指紋檔最後一行所載的遮蔽紀錄行數與雜湊核對遮蔽紀錄。如果某筆紀錄中某個平台的最後一項操作是恢復公開帳號名稱，且這項操作超出獨立指紋涵蓋的行數，核對就會失敗。獨立指紋檔為空時，工具會標明公布筆數與指紋只由正本提供。從異地副本復原時，請先依最新快照清單下載指定版本，再分別核對快照當時及重新公開前的獨立指紋。舊副本沒有清單時，工具會提示並下載現行版本，重新公開前仍須核對最新的獨立指紋。見[帳號拿不回來](../../docs/playbooks/recover-lost-account.md)。

### 卡片狀態檔

照規格 `spec/record-rules.md`「The card state file」。後端每天把它存著的每張卡片的狀態寫成一個檔，放在紀錄目錄的 `card-state/<日期>.jsonl`（[`spec/record.md`「Data domain layout」](../../spec/record.md#data-domain-layout)）；日期只在檔名裡。指令拿它和自己從證明紀錄算出來的狀態逐張比（ADR-0025）。證明紀錄成立時才比，從網址讀和給本機的紀錄目錄讀法相同；給單一的紀錄檔案時沒有指紋檔，不比。

- **讀哪一天的**：預設是 `fingerprints.jsonl` 最後一行（照樣板寫的行裡的最後一行）的日期。`-card-state <日期>` 指定別天的，例如還留著的前幾天。
- **檔案對應到第幾筆**：同一天指紋檔那一行的筆數（`count`）。檔案本身不寫筆數。指紋檔裡同一天有兩行以上時（指紋檔本身壞了，由指紋檔的檢查報出），不知道是哪一個筆數，不比。
- **檔案的檢查**：每一列只有一種寫法，照範本重寫後逐位元組比；列照場合字串、再照匿名編號排（都照位元組），同一張卡片不能有兩列。壞掉時在標準錯誤印一行，附第一個不對的行號和代碼（`line` 或 `order`），不比對，結束碼是 1。
- **怎麼比**：檔案的每一列和獨立驗證算出來的每張有有效紀錄的卡片，各給一個結果，照規格「Comparing」的表格第一個符合的。N 是這次獨立驗證的筆數（見「紀錄目錄」的「公布了幾筆」）：
  1. 檔裡那一列的 `last_seq` 超過 `count`：不同。檔案是前 `count` 筆之後的狀態，不會有更後面的紀錄；不管 N 是多少都一樣。
  2. 檔裡那一列的 `last_seq` 超過 N（但不超過 `count`）：跳過。獨立驗證還沒做到那一筆，下一次再比。只在 N 小於 `count` 時發生。
  3. 獨立驗證算出來那張卡片最後一筆有效紀錄的序號超過 `count`：跳過。卡片在檔案寫好之後才變，下一份檔再比。只在 N 大於 `count` 時發生。
  4. 檔裡有列、證明紀錄在 N 筆以內沒有這張卡片的有效紀錄：不同。
  5. 證明紀錄有這張卡片、檔裡沒有列：不同。
  6. 每一項（`last_seq`、`last_card_proof`，和平台表上每個平台名額的三項；沒列的名額當成初始狀態）都相同：相同；否則不同。

  預設的讀法（指紋檔最後一行那天的檔，證明紀錄獨立驗證到那一行的筆數）N 等於 `count`，所以沒有卡片會被跳過，每一張都是相同或不同。
- **輸出**：每一張不同的卡片在標準錯誤印一行，指出是哪一張（場合字串、匿名編號）和哪幾項不同，例如 `card-state/2026-11-20.jsonl: card iamreal:public:0_______________ <匿名編號> is different: threads switch_count: file 1, proof log 0`；最後印一行筆數和幾張相同、幾張跳過、幾張不同。有一張不同時結束碼是 1。跳過的卡片不算不通過。
- **預設的那一天沒有卡片狀態檔，算不通過**：在標準錯誤印一行 `card-state/<日期>.jsonl is missing`，結束碼是 1。後端每次公布都先寫當天的卡片狀態檔、再寫指紋檔的那一行（ADR-0027），所以最後一行那天一定有檔；沒有的話，後端那一刻存著的狀態就沒辦法比。這個判斷不看今天是幾號。卡片狀態檔只留 7 天，後端平常每天都公布（沒有新紀錄的日子也寫一行、寫一份檔），所以最後一行那天的檔通常還在。最後一行已經超過 7 天、檔案被刪掉的證明紀錄，同樣是這一行、結束碼 1，證明紀錄本身的結果照樣印出。會這樣的情況：後端停了；後端因紀錄規則版本不符或缺少遮蔽所需的紀錄，暫停公布超過 7 天；公布連續失敗超過 7 天（沒公布成的日子不補行）；自己另外抄下來、沒抄卡片狀態檔的一份。管理後台的「停收」不影響每天公布。前三種證明紀錄本身可能沒有錯，仍然得到結束碼 1：這是接受的代價，換來的是結果不跟著執行獨立驗證的那台電腦的時鐘變，後端停止公布也查得出來。
- **沒得比的時候不算不通過**，在標準錯誤印一行說明，結束碼不因此變成 1：指紋檔沒有任何一行（這時指紋檔本身的問題照樣報出）；`-card-state` 給的日期在指紋檔沒有那一行（檔案比那一行先寫，可能剛好在中間；這時不下載那個檔）。用 `-card-state` 指定的日期在指紋檔有那一行、卻沒有檔案時（例如已經超過 7 天），是沒辦法檢查，結束碼 2。
- 卡片狀態檔的結果只在標準錯誤和結束碼，不在標準輸出（文字和 `-json` 都一樣），標準輸出還是證明紀錄本身的結果。

### 宣告總覽

宣告總覽的格式和比對方法照規格 `spec/declaration-summary.md`。後端每天在指紋檔寫好當天那一行之後，從證明紀錄算出宣告總覽，存放在資料網域的 `summary/<日期>.jsonl`，同樣的位元組再寫一份 `summary/latest.jsonl`（[每天換日公布證明紀錄](../../worker/docs/submit-record.md#每天換日公布證明紀錄)）。開發者下載的是 `latest.jsonl`。宣告總覽不屬於紀錄目錄，存放在 `proof-log/` 旁邊，所以只有從 `-data` 讀時才比；給紀錄目錄或單一的紀錄檔案時不比。證明紀錄成立時才比。

- **讀哪一天的宣告總覽**：預設是 `fingerprints.jsonl` 最後一行的日期，和卡片狀態檔相同。`-summary <日期>` 指定別天的宣告總覽，例如還留著的前幾天。
- **檔案對應到第幾筆**：同一天指紋檔那一行的筆數（`count`）。宣告總覽本身不寫筆數。指紋檔裡同一天有兩行以上時，指令無法判斷是哪一個筆數，因此不比。
- **怎麼比**：指令照規格，從前 `count` 筆紀錄和紀錄規則給它們的結果，自己寫出那一天的宣告總覽，和下載的檔逐行比對：一行是到下一個 LF 為止的位元組（含 LF），最後一個 LF 之後還有位元組時，那些位元組算一行。指令不先解析檔案，直接比對位元組，所以寫法不同、多一個欄位、列的順序不對、少一張或多一張卡片，都會變成某一行不同。
- **`latest.jsonl` 也比**：沒有指定日期、而且那一天的 `summary/<日期>.jsonl` 在時，指令再下載 `summary/latest.jsonl`，和同一份自己寫出的宣告總覽逐行比對。後端先寫有日期的那一份，再用同樣的位元組寫 `latest.jsonl`；`latest.jsonl` 寫不成時，後端隔幾分鐘再試（[失敗後多久再試](../../worker/docs/challenge-card-state-settings.md#過期的題目怎麼刪)）。所以兩份寫完之後相同，在那之前 `latest.jsonl` 還是前面某一天的宣告總覽，或還不在。兩份不同時，指令從指紋檔較早的每一行（同一天只有一行、筆數在證明紀錄之內、卡片數和 `latest.jsonl` 的行數相同的）自己寫出那一天的宣告總覽，看 `latest.jsonl` 是不是其中一份：是的話，印一行 `summary/latest.jsonl is the summary of <那一天> (count <筆數> of fingerprints.jsonl), not yet of <日期>: not compared`，和沒寫成的宣告總覽一樣不算不通過；都不是時算不通過，結束碼是 1，印出和那一天的宣告總覽第一個不同的行號和兩邊的那一行。`latest.jsonl` 不在時也不算不通過（`summary/latest.jsonl is not there: not compared`）。那一天沒有宣告總覽時，`latest.jsonl` 是之前某一天的，檔裡沒有寫是哪一天，指令不讀它；用 `-summary` 指定日期時也不讀。
- **輸出**：全部相同時，每一份在標準錯誤印一行，寫出行數，例如 `summary/2026-11-20.jsonl: count 5 of fingerprints.jsonl: 5 line(s), every line is the summary of the proof log`。有一行不同時，印出第一個不同的行號（從 1 數）和兩邊的那一行，例如 `summary/2026-11-20.jsonl: line 3 differs from the summary of the proof log`；一邊的行數比另一邊少時，寫出哪一邊沒有那一行；最後一行沒有 LF 時，在那一行後面註明 `(no LF at its end)`。結束碼是 1。
- **沒得比的時候不算不通過**，在標準錯誤印一行說明，結束碼不因此變成 1：指紋檔沒有任何一行；指定的日期在指紋檔沒有那一行；這次獨立驗證的筆數還不到那一行的 `count`（指紋檔的筆數超過證明紀錄時才會這樣，由指紋檔的檢查報出）；預設的那一天沒有宣告總覽。後端寫不成宣告總覽時，照樣公布指紋檔當天的那一行；指紋檔的下一行寫好之後，就不再補寫那一天的宣告總覽（`spec/declaration-summary.md`「The summary of a date」），所以指紋檔有那一行、卻沒有宣告總覽的日期不算錯。代價是後端一直寫不成宣告總覽時，獨立驗證不會因此不通過，只在標準錯誤印一行 `summary/<日期>.jsonl is not there: no declaration summary compared`；後端那邊是即時輸出的 `summary_not_written`（[失敗後多久再試](../../worker/docs/challenge-card-state-settings.md#過期的題目怎麼刪)）。用 `-summary` 指定的日期在指紋檔有那一行、卻沒有宣告總覽時（例如已經超過 7 個日期，或那一天被跳過），是沒辦法檢查，結束碼 2。
- 比對宣告總覽的結果和卡片狀態檔一樣，只出現在標準錯誤和結束碼，不出現在標準輸出。

**給紀錄檔案、沒給 `-crl-archive` 時**沒有任何樹根被承認：每一筆證明通過、題目沒用過的紀錄都會是 `root`，標準錯誤印一行提醒。

## 輸出

下列是指令以 `-proof-log test` 驗證 [G2 標準答案](../../spec/vectors/spartan-verify/README.md)時印出的文字。此範例以 `-tags iamrealtest` 建置 `iamreal-verify`，以 `-test-issuers` 指定標準答案的測試發證金鑰目錄，並以 `-crl-archive` 指定含 `g2-empty` 清冊原檔及索引的目錄。`TestSpartanCommand` 也使用這份有效證明，執行方式見[測試](#測試)。

```text
log file: valid
records: 1
fingerprint: af2e6ce6c2bc74cc67bfd03ddeed6ab16b10ed7193953a7dca6f90c7b41d0c24

records:
  1 valid threads first

scope iamreal-test:public:0__________
  cards:
    0F87BSQKF81W13XZKTTFWGWCSJCV8ZD6SPD3NZB036SDZ09VYW00  last card proof 2026-11-16  ordinal 1
      threads alice
  accounts:
    threads alice
      0F87BSQKF81W13XZKTTFWGWCSJCV8ZD6SPD3NZB036SDZ09VYW00  last card proof 2026-11-16
redacted declarations: 0
pending redaction lines: 0
```

驗證含有遮蔽紀錄的紀錄目錄時，每一筆紀錄有三種可能的結果。

- **有效。** 列出各平台的種類（`first`、`refresh`、`switch`、`withdraw`），依平台代號排列。
- **無效。** 列出代碼，例如 `switch_limit`。附加說明列在括號內，例如 `switch_limit (platform threads)`。
- **有效，某個平台的帳號已遮蔽。** 文字輸出在該平台後標示 `redacted`。`-json` 輸出會在該平台的種類項目加上 `"redacted": true`，狀態中的帳號名稱為 `null`。該平台的種類取自遮蔽紀錄。

現況的輸出方式如下。

- 每張卡片列出上次過卡日（`last card proof`，也就是提示詞裡的「上次用自然人憑證簽署」）、順序號碼（`ordinal`：這張卡片第一筆有效的紀錄，在證明紀錄裡是第幾張卡片的第一筆有效紀錄，`spec/record-rules.md`「The ordinal」；島民證明的頁面上「第 N 張島民證明」就是這個數字）和現在的清單（每個平台一行，照平台排）；已停用島民證明的卡片仍然列出，寫 `no account`。
- **現在有幾張島民證明？** 確認指紋檔有公布筆數且驗證通過後，請數 `cards:` 下有 `threads` 這一行的卡片。每張算一次，包含標示 `threads redacted` 的卡片，不含標示 `no account` 的卡片。使用 `-json` 時，請在 `state` 的各個 `cards` 陣列中，計算 `accounts` 裡有 `"platform":"threads"` 的卡片數。預設只重算到指紋檔最後一行公布的筆數。此後若有人取得或停用島民證明，首頁的數字就可能和重算結果不同。
- 每個帳號是（平台、帳號名稱），照平台再照帳號名稱排，底下是現在在那個平台宣告它的卡片。同一個帳號名稱在兩個平台是兩個帳號。

逐帳號的索引只列出名稱可見的宣告。逐卡片的清單仍保留平台，遮蔽項目寫成 `{"platform":"threads","username":null,"redacted":true}`。文字輸出的 `redacted declarations` 和 JSON 的 `redacted_declarations` 都表示各張卡片目前共有幾個帳號名稱遭到遮蔽。同一個帳號名稱出現在兩張卡片上時，分別計算。

從網址或本機紀錄目錄讀取時，指令也會核對 `redactions.jsonl`。如果一行參照的紀錄尚未公布，指令先核對這一行的格式、日期和遮蔽與恢復的先後順序。文字輸出的 `pending redaction lines` 和 JSON 的 `pending_redactions` 都是這類行的數量。紀錄公布後，再執行指令就能核對該帳號和事件種類。如果指紋檔當天所涵蓋的遮蔽紀錄有一行指向當天尚未公布的證明紀錄，指令會回報 `redactions`。已公布的紀錄裡若有帳號名稱遭到遮蔽，該筆紀錄和平台在遮蔽紀錄裡的最後一行就必須是 `redact`，否則也會回報 `redactions`。

壞掉的檔案只印一行：`log file: broken at line 3: line (…)`，不算現況。

`-json` 的形狀和 `spec/vectors/` 相同：有效的檔案是 `{"valid": true, "fingerprint": …, "results": [...], "state": [...], "ordinals": [...]}`，`results`、`state` 和 `ordinals` 同 `record-rules.json`（有效的結果是 `kinds`，每一項 `platform`、`kind`；每張卡片是 `scoped_id`、`last_card_proof`、`accounts`；每個帳號是 `platform`、`username`、`cards`；`ordinals` 每一項是 `scope_string`、`scoped_id`、`ordinal`，照順序號碼排），只是卡片沒有 `slots`：那一項是卡片的狀態，不是規則的輸出；壞掉的是 `{"valid": false, "line": 3, "code": "line"}`，同 `record.json` 的 `files`。

## 結束碼

| 碼 | 意思 |
|---|---|
| 0 | 檔案有效，每一筆都有效，包括有效且帳號已遮蔽的紀錄 |
| 1 | 證明紀錄不成立（檔案或目錄壞掉）、有無效的紀錄、完整重算時清冊存檔的索引和清冊檔案不一致（包括沒有索引、索引寫法不對；結果照重建的索引算），紀錄目錄的雜湊清單、`fingerprints.jsonl` 或遮蔽紀錄有問題，指紋檔最後一行那天沒有卡片狀態檔、卡片狀態檔壞掉、有一張卡片和重算的不同，或宣告總覽（有日期的那一份；`latest.jsonl` 不是任何一天的宣告總覽時）有一行和重算的結果不同 |
| 2 | 沒辦法檢查（選項錯誤、讀不到檔案、`spartan-verify` 或驗證金鑰無法使用、驗證器出錯、`-crl-trust-index` 時沒有索引或索引寫法不對、`-card-state` 指定的那天沒有卡片狀態檔、`-summary` 指定的那天沒有宣告總覽、指令自己的紀錄規則給出宣告總覽寫不出的結果） |

## 測試

請在程式庫根目錄執行下列指令。這些測試會核對紀錄格式、分檔、雜湊清單及指紋。分檔的共用標準答案見 [`record-circom.json`](../../spec/vectors/record-circom.json)。

```sh
go test ./verifier ./prooflog ./cmd/iamreal-verify
```

若要重驗標準答案與端到端測試資料中的 G2、G3 證明，請先依[安裝](#安裝)準備 `spartan` 和 `keys`，再執行下列指令。需要實際呼叫 `spartan-verify` 的案例在未指定驗證器和金鑰目錄時會略過。請確認 `TestSpartanProofVectors`、`TestSpartanCommand`、`TestEndToEnd` 和 `TestRedactedDirectory` 各自那一行皆為 `--- PASS`。`TestWorkerDirectory`、`TestWorkerData` 和 `TestSequenceAnswers` 在這個指令下會顯示 `--- SKIP`，這是預期的結果。

```sh
IAMREAL_SPARTAN_VERIFY="$spartan" IAMREAL_SPARTAN_KEY_DIR="$keys" \
  go test -count=1 -v -tags iamrealtest ./verifier ./prooflog ./cmd/iamreal-verify
```

- [`TestSpartanProofVectors`](../../verifier/spartan_vectors_test.go) 使用由 circom 電路產生的證明及電路表每一列的驗證金鑰。測試核對每一列的有效證明，並逐項確認驗證器會拒絕公開輸入遭更動、位元組遭變造或遭截短的證明。測試也確認，證明若改配電路表中使用同一把發證金鑰的另一列的 `circuit`，驗證器同樣會拒絕。
- [`TestSpartanCommand`](spartan_test.go) 驗證包含 G2 證明的紀錄，並用測試發證金鑰驗章、重建清冊索引。測試也涵蓋修改證明或宣告、索引樹根不符、清冊原檔缺失，以及只讀索引時的判定。
- [`TestEndToEnd` 與 `TestRedactedDirectory`](e2e_test.go) 使用三筆 Spartan2 證明，其中 G3 的卡片先後使用電路表中 G3 的兩列電路。測試從清冊原檔重建非空清冊的樹根，核對指令對清冊異常和遮蔽紀錄的判定，並確認完整的紀錄目錄通過驗證。
- [`worker_directory_test.go`](worker_directory_test.go) 中的 `TestWorkerDirectory` 和 `TestWorkerData` 使用 Worker 測試提供的目錄及替代驗證器。Go 測試將重算的 JSON、標準錯誤及結束碼分別寫入 `verify.json`、`verify.txt` 及 `verify.code`，供 `worker/test/` 的測試核對重算結果。`TestWorkerData` 涵蓋清冊差異檔及卡片狀態。兩個測試分別在未設定 `IAMREAL_WORKER_DIRECTORY` 或 `IAMREAL_WORKER_DATA` 時略過。

端到端測試資料的產生方式見[端到端測試資料](testdata/README.md)。[Go 檢查](../../.github/workflows/checks.yml)會重建驗證金鑰，並以實際的 `spartan-verify` 執行 Go 測試。

### 只在測試建置裡的選項 `-test-issuers`

加入 `iamrealtest` 建置標籤時，`-test-issuers <目錄>` 可指定測試發證金鑰。目錄須包含 `issuer-G2.der` 和 `issuer-G3.der`（以 DER 編碼的 SubjectPublicKeyInfo）。指令會以這兩把金鑰核對證明的公開輸入及清冊簽章。[`TestSpartanCommand`](spartan_test.go) 使用此選項。依[安裝](#安裝)建置的指令只接受規格所列的內政部發證金鑰。
