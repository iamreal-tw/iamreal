## 連線紀錄

後端替送出一筆（`POST /api/v1/records`）的請求記一筆連線紀錄，其他的請求不記（ADR-0022，[#20](https://github.com/iamreal-tw/iamreal/issues/20)）。這是後端唯一存 IP 的地方。程式在 [`src/connection-log.ts`](../src/connection-log.ts)，一個不引用別的模組的檔。

**記哪些請求**：被 Durable Object 算了一次的送出（[送出一筆](submit-record.md#送出一筆)的第 2 段通過），不管後來停在哪一段。這樣定的理由是量有上限：一個題目最多算 5 次，所以一個題目最多 5 筆（第 5 次成功的話就是那 5 筆之一）。不記的：

- 看頁面、靜態檔、`config`、拿題目、查卡片現況、選卡面、`fingerprint`、`rebuild`
- 第 1 段擋下的送出（`malformed`、`scope`、`platform`）
- 第 2 段擋下的送出：題目不是後端發的或已經過期（`challenge_unknown`）、這個題目已經寫過一筆（`challenge_used`）、第 6 次起（`challenge_attempts`）、停止收過卡（`paused`）。這幾種誰都能無限次送。第 4 段再看題目時才擋下的 `challenge_used`、`challenge_unknown` 不同：那一次已經算了，照記，有內文
- 被限流擋下的請求（[限流](rate-limits.md#限流)）：在讀內文、問 Durable Object 之前就回 `429`，沒有被算，走不到這裡
- 送出回饋（[回饋](feedback.md#回饋)）、送使用統計（[使用統計](counts.md#使用統計)）、app 拿島民證明的現況和圖（`card-page`、`card-image`）、預覽卡面（`face-preview`）：這幾種後端各自存或不存什麼，寫在各自的小節，都不寫連線紀錄

**不經過後端的請求**後端看不到，也就沒有紀錄：公開資料的網域上的下載（證明紀錄、廢止清冊，ADR-0027）、Static Assets 直接送的檔（過卡頁面的程式和電路檔，[Static Assets](pages-and-files.md#static-assets)）、Cloudflare 的快取直接回的頁面（ADR-0023）。它們的來源 IP、網址和時間在 Cloudflare 自己的那一份抽樣資料裡（ADR-0022）。

2026-12-02 以前的版本替兩個已經拿掉的介面（卡面票選的選票和水啦）寫過另一種連線紀錄：只有請求編號、時間、結果、錯誤代碼、IP、國家代碼、網路業者編號，沒有過卡裝置編號、第幾筆和內文。測試網站上的那幾筆照 31 天的規則到期刪除；到期之前，[查連線紀錄](#查連線紀錄)的指令照樣讀得出來（`test/connection-log-query.test.ts`）。

**送出一筆記什麼**。一筆一個 JSON 物件，欄位就是下面這些，沒有別的（`test/connection-log.test.ts` 逐一比對物件的鍵）：

| 欄位 | 成功寫入的送出 | 沒有寫入的送出 |
|---|---|---|
| `request_id` | 回應的 `X-Request-Id` | 同左 |
| `time` | 後端的時鐘，UTC，ISO 8601 | 同左 |
| `result` | 回應的狀態碼，`201` | `400`、`403`、`503`、`500` |
| `error` | 沒有這個欄位 | 回應的錯誤代碼 |
| `ip` | Cloudflare 給的 `CF-Connecting-IP` | 同左 |
| `country`、`asn` | Cloudflare 給的國家代碼和網路業者的編號（`request.cf`） | 同左 |
| `device_id` | 請求帶的過卡裝置編號（ADR-0039），沒帶是 `null` | 同左 |
| `seq` | 寫成了第幾筆 | 沒有這個欄位 |
| `body` | 沒有這個欄位：內文在證明紀錄裡 | 請求的內文原樣（匿名編號、帳號、題目、證明），最多 64 KiB |

沒有放使用統計內容的欄位：使用統計不進連線紀錄（ADR-0032）。

**過卡裝置編號**（`device_id`）是送出一筆的請求多的一個欄位，可以不帶：32 個小寫十六進位數字。`src/submission.ts` 讀出來之後只交給連線紀錄；交給 Durable Object、寫進證明紀錄的是紀錄的欄位，裡面沒有它。格式不對的（任何型別）當成沒帶：過卡照常處理，那一筆的 `device_id` 是 `null`，送來的值不存；這個欄位只進連線紀錄，不因為它擋住一次已經輸過 PIN 的過卡。沒成功的送出內文是原樣存的，所以那種請求送來的值會在 `body` 裡。客戶端現在都還沒有帶（使用統計的規格做）。

**存在哪裡**：R2 的儲存桶 `iamreal-test-logs`（綁定 `CONNECTION_LOG`），和公開資料的 `iamreal-test-data` 分開，沒有公開網域。鍵是 `connection/<日期>/<時間>-<請求編號>.json`，日期和時間是 UTC。之後別的東西（使用統計的明細）可以放在同一個儲存桶的別的目錄，各自有自己的生命週期規則。只有維護者讀得到，靠的是 Cloudflare 帳號只有維護者一個成員（ADR-0029）；後端沒有讀它的介面。

**留 31 天，靠儲存桶的生命週期規則**：前綴 `connection/`，物件建立 31 天後刪除。程式自己不刪。文件寫到期的物件「Objects will typically be removed from a bucket within 24 hours of the `x-amz-expiration` value」（[Object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)，2026-11-26 讀的），所以實際是 31 到 32 天。

**規則有沒有在刪，從外面看得到**。後端不在部署前讀回這條規則：讀儲存桶的設定要一把有「Workers R2 Storage: Read」的權杖，而這個權限同時讀得到、列得出帳號裡每個儲存桶的物件，連線紀錄本身也在內；Cloudflare 沒有只讀設定、或只限一個儲存桶又讀得到設定的權限。把這樣一把權杖放進 Actions，等於多一個讀得到 IP 的地方。改成看結果：

- 每小時的排程（和清冊鏡像同一次，在它之前、各做各的）用 `CONNECTION_LOG` 的綁定列出 `connection/` 底下的第一個鍵。鍵以日期開頭，儲存桶照順序列，所以第一個就是最舊的一筆；不管裡面有多少筆，都是一個請求（`src/connection-log.ts` 的 `oldestDay`）
- 把結果寫成公開資料的一個檔，`connection-log/oldest.json`（`Cache-Control: public, max-age=60`）：

  ```
  {"checked":"2026-11-26T12:00:07.123Z","oldest":"2026-10-27"}
  ```

  `checked` 是這一次看的時間，`oldest` 是最舊一筆的日期（UTC），一筆都沒有時是 `null`
- **這個檔為什麼可以公開**：裡面只有這兩個時間。沒有筆數、沒有鍵、沒有任何一筆紀錄的內容（請求編號、IP、過卡裝置編號、內文都沒有）。長期看這個檔的人看得出的是：哪幾天有被算了一次的送出。成功的那些天從證明紀錄本來就看得出來；多出來的是只有失敗的送出的日子
- 判斷留給外面的檢查（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）：`oldest` 比今天早超過 33 天，就是規則沒有在刪（31 天，加上文件寫的 24 小時內移除，加上日期是 UTC 的進位）；`checked` 超過兩小時沒變，就是後端沒有在看（排程沒跑、儲存桶列不出來、或這個檔寫不進去）。外面的檢查照這個檔自己算。後端看到 `oldest` 超過 33 天時，另外在即時的輸出寫一行 `{"event":"connection_log_overdue","oldest":"2026-10-17"}`（沒有開保存，要當下在看才看得到）
- 列不出來、第一個鍵不是日期開頭、或檔寫不進去時，這個檔留著上一次的時間，即時的輸出多一行 `{"event":"connection_log_oldest_not_published","error":"Error"}`；清冊鏡像照常做
- 規則本身由維護者在儲存桶上設（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）：`connection-31-days`，前綴 `connection/`，31 天後刪除。新的儲存桶在第一筆滿 31 天之前，這個檢查看不出規則設錯；維護者設的時候看一次

**刪掉的物件救不救得回來**。規格要求確認 R2 沒有把刪掉的物件救回來的機制（救得回來的話，對外說的 31 天就不成立）。2026-11-26 讀 Cloudflare 的文件，結果是「文件上沒有這種機制」，不是「文件保證沒有」：

- S3 相容的介面把 `GetBucketVersioning`、`PutBucketVersioning` 列在沒有實作的操作（[S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/)）：沒有物件的版本
- 「Durability does not prevent intentional or accidental deletion of data.」（[Durability](https://developers.cloudflare.com/r2/reference/durability/)）
- Bucket locks 是擋刪除和覆寫的，沒有開；開了的話「Bucket lock rules take precedence over lifecycle rules」（[Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)），生命週期規則就刪不掉：這個儲存桶不能設
- 文件沒有任何一頁提到軟刪除、回收桶、還原到某個時間點，也沒有說刪掉的資料實體上多久清掉

**寫不進去的時候**。寫入不經過證明紀錄的 Durable Object，請求也不等它（`waitUntil`）。儲存桶寫不進去時，回應和寫得進去時相同，即時的輸出多一行，沒有開保存，裡面沒有請求的任何內容：

```
{"event":"connection_log_not_written","id":"<請求編號>","error":"Error"}
```

那一筆連線紀錄就是沒有了，不會補寫。

**還有兩種時候，算了一次的送出沒有紀錄**：Durable Object 已經把次數加上去、回應卻沒有回到 Worker（那個請求回 `500`）；Worker 這一次執行在算了之後被平台結束（例如用完 CPU 時間）。後一種為了不讓「送出後馬上斷線」躲掉紀錄，寫入是在算了一次的那一刻就向執行環境登記的（`waitUntil`），不是等回應準備好才登記；客戶端斷線後請求是不是照樣跑完，沒有在 Cloudflare 上看過。

**Cloudflare 上看過的**：寫得進去，每小時的排程列得出最舊的一筆（2026-11-27，[上線前的量測](pre-launch-measurements.md#不用維護者就量得到的)）。

**還沒在 Cloudflare 上看過的**：`CF-Connecting-IP`、`request.cf` 的 `country` 和 `asn` 實際的值（本機的 workerd 裡 IP 是測試自己帶的標頭）；滿 32 天後 `oldest.json` 的日期有沒有跟著往後移（2026-12-30 看，[滿 32 天後看的](pre-launch-measurements.md#滿-32-天後看的)）。

### 查連線紀錄

維護者在自己的電腦上查，後端沒有讀連線紀錄的介面（[#417](https://github.com/iamreal-tw/iamreal/issues/417)、[#413](https://github.com/iamreal-tw/iamreal/issues/413)）。指令是 [`scripts/connection-log.ts`](../scripts/connection-log.ts)：給一段 UTC 的日期，下載那幾天的每一筆，印出符合條件的，一筆一行 JSON，舊的在前。

```sh
cd worker
node --experimental-strip-types scripts/connection-log.ts --from 2026-11-20 --to 2026-11-21 [條件…]
```

| 條件 | 意思 |
|---|---|
| `--after <時間>`、`--before <時間>` | 這段時間裡的（含 `--after`，不含 `--before`）。ISO 8601，要寫時區：`2026-11-20T08:00:00Z`，或台灣時間 `2026-11-20T16:00:00+08:00` |
| `--result <結果>` | `accepted`（寫成了一筆，或收下了一張票）、`refused`（沒有）、一個狀態碼（`409`），或一個錯誤代碼（`challenge_used`）。錯誤代碼拼錯的話只會查不到，不會報錯 |
| `--ip <位址>` | 正好是這個 IP 位址的，IPv4 或 IPv6，不比對開頭。IPv6 的大小寫、省略的寫法不同也對得上（`2001:DB8::42` 和 `2001:db8:0::42` 是同一個） |
| `--device <過卡裝置編號>` | 這台裝置的送出（ADR-0039）：每一筆的時間、結果、IP，成功的那幾筆有 `seq`，是證明紀錄的第幾筆 |
| `--body` | 沒有成功的那幾筆連內文一起印（預設不印：一份完整的送出） |

- `--from`、`--to` 一定要給，是 UTC 的日期，最長 33 天。台灣時間比 UTC 早 8 小時：台灣時間 11 月 21 日早上 8 點以前的請求，在 UTC 的 11 月 20 日那一天。
- 印出來的有 IP 位址，當成敏感的東西：查完不要留著輸出的檔，不要貼到 issue、聊天或任何公開的地方。

#### 讀儲存桶的權杖：要查的時候才建，查完刪掉

指令用 R2 的 S3 相容介面讀 `iamreal-test-logs`，只做兩件事：列出一天的鍵（`ListObjectsV2`）和讀一筆（`GetObject`）。它要一把**只能讀、只限這一個儲存桶**的 R2 權杖。

**不要用**讀得到整個帳號的權杖：`Workers R2 Storage Read`、Admin 的兩種權限，都讀得到每一個儲存桶。理由見上面「規則有沒有在刪，從外面看得到」。

權杖平常不存在。維護者要查的時候：

1. **建權杖。** 在 Cloudflare 的儀表板，R2 → 管理 R2 的 API 權杖 → 建一把新的（儀表板上的字可能改過，照下面的意思找）：
   - 權限選 **Object Read only**。文件寫這種權限「Allows the ability to read and list objects in specific buckets」（[R2 API tokens](https://developers.cloudflare.com/r2/api/tokens/)，2026-11-26 讀）。
   - 儲存桶選**只限指定的儲存桶**，只勾 `iamreal-test-logs`（「you can scope your token to a set of buckets」，同一頁）。
   - 有到期的選項就設一天。
   - 建好後頁面上會有 Access Key ID、Secret Access Key 和 S3 的端點 `https://<帳號編號>.r2.cloudflarestorage.com`。這幾個值只顯示這一次。
2. **寫進金鑰檔** `~/.config/iamreal/connection-log.env`，只有自己讀得到：

   ```sh
   mkdir -p ~/.config/iamreal
   (umask 077 && cat > ~/.config/iamreal/connection-log.env)   # 貼上下面三行，按 Ctrl-D
   chmod 600 ~/.config/iamreal/connection-log.env
   ```

   ```
   R2_ACCOUNT_ID=<端點裡的帳號編號>
   R2_ACCESS_KEY_ID=<Access Key ID>
   R2_SECRET_ACCESS_KEY=<Secret Access Key>
   ```

   - 這個檔不在程式庫裡，不要放進任何程式庫。
   - 指令找不到這個檔時，會說去看這一節。檔讓別的使用者讀得到時，指令不讀它，要你先 `chmod 600`。
   - 錯誤訊息不會印出檔裡的任何值。
3. **跑上面的指令。**
4. **查完刪掉：** 在儀表板的 R2 權杖列表刪掉這一把，再刪掉金鑰檔：`rm ~/.config/iamreal/connection-log.env`。

**這把權杖讀得到 IP 位址**：它讀得到 31 天內每一筆被算過的送出（ADR-0022）的 IP、過卡裝置編號，和沒有成功的送出的內文。所以要當成敏感的東西保管：只放在維護者自己的電腦，不傳給別人，不放進 GitHub 的 secret，不在別的機器上建。

正式網站有了之後，它的連線紀錄在另一個儲存桶，要另建一把只限那一個的權杖。指令的 `BUCKET` 到時候一起改。

### 收到查詢或刪除連線紀錄的請求時

隱私權說明寫了：想查連線紀錄裡和自己有關的部分，或依法要求刪除，請寫信給維護者，維護者個別處理（`design/copy/privacy/` 第 15 段）。這一節是維護者收到信之後怎麼做。

**對出是哪幾筆。** 連線紀錄裡沒有姓名、沒有卡片，對得上請求的人的只有：

- **時間：** 請請求的人說大約是哪一天、幾點送出的（台灣時間），換成 UTC 給 `--from`、`--to`、`--after`、`--before`。
- **IP 位址：** 請請求的人說那時候用的網路的對外 IP（家裡、公司的固定 IP 較好對；手機網路的 IP 常常換，對不準）。給 `--ip`。

只有時間沒有 IP 的話，那段時間裡別人的送出也會列出來：不要把別人的那幾筆給請求的人。

**查詢的請求。** 用上面的指令查出符合的那幾筆，確認時間和 IP 都對得上，再照下面「待定」那幾項回覆。

**刪除的請求。** 先照上面對出是哪幾筆，記下每一筆的鍵：`connection/<UTC 的日期>/<time>-<request_id>.json`，兩個值都在印出來的那一行裡。然後：

1. 在 Cloudflare 的儀表板，R2 → `iamreal-test-logs` → 物件，搜尋 `connection/<日期>/`，找到那幾個鍵，刪除。
   - 不用另建能寫的權杖：刪除只在儀表板上做。
2. 再跑一次同樣的查詢，確認那幾筆不在了。
3. 刪了之後，Cloudflare 的文件上沒有把它救回來的機制（見上面「刪掉的物件救不救得回來」：文件上沒有，不是文件保證沒有）。不刪，它們也會在寫入 31 天後由生命週期規則刪掉；請求的時間如果已經接近 31 天，回覆時可以說明。

連線紀錄刪了，證明紀錄不變：成功的送出寫進證明紀錄的那一筆，照 ADR-0005 不能刪，只能收回（隱私權說明第 10 段）。

**待維護者定**（這張票不定）：

- 對外怎麼回覆：查詢的結果給請求的人哪些欄位（IP、國家、網路業者的編號、過卡裝置編號、內文）、用什麼格式，刪除完成時寫什麼。
- 多久內回。
- 怎麼確認寫信來的人就是那些送出的人。只有時間和 IP，任何知道某人 IP 的人都能來問。
- 收到的請求和處理的經過要不要留紀錄、留在哪裡、留多久（信本身在維護者的信箱裡，隱私權說明第 13 段）。
- 對不出來（沒有 IP、時間太模糊、已經超過 31 天）時怎麼回覆。
