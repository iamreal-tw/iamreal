## 連線紀錄

後端只替被算了一次的送出一筆（`POST /api/v1/records`）寫連線紀錄。界線見 [ADR-0022](../../docs/adr/0022-connection-log-keeps-ip-for-31-days.md)。這是後端唯一存 IP 的地方。程式在 [`src/connection-log.ts`](../src/connection-log.ts)，一個不引用別的模組的檔。測試在 [`test/connection-log.test.ts`](../test/connection-log.test.ts)。

2026-12-02 以前的版本替兩個已經拿掉的介面（卡面票選的選票和水啦）寫過另一種連線紀錄：只有請求編號、時間、結果、錯誤代碼、IP、國家代碼、網路業者編號，沒有過卡裝置編號、第幾筆和內文。測試網站上的那幾筆照 31 天的規則到期刪除；到期之前，[查連線紀錄](#查連線紀錄)的指令照樣讀得出來（`test/connection-log-query.test.ts`）。

**留 31 天，靠儲存桶的生命週期規則**：前綴 `connection/`，物件建立 31 天後刪除。程式自己不刪。文件寫到期的物件「Objects will typically be removed from a bucket within 24 hours of the `x-amz-expiration` value」（[Object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)，2026-11-26 讀的），所以實際是 31 到 32 天。

**規則有沒有在刪，從外面看得到**。後端不在部署前讀回這條規則：讀儲存桶的設定要一把有「Workers R2 Storage: Read」的權杖，而這個權限同時讀得到、列得出帳號裡每個儲存桶的物件，連線紀錄本身也在內；Cloudflare 沒有只讀設定、或只限一個儲存桶又讀得到設定的權限。把這樣一把權杖放進 Actions，等於多一個讀得到 IP 的地方。改成看結果：每小時的排程把最舊一筆的日期寫成公開資料的 `connection-log/oldest.json`（格式在 [`docs/api/card-proof.md`](../../docs/api/card-proof.md)）。

- **這個檔為什麼可以公開**：裡面只有這兩個時間。沒有筆數、沒有鍵、沒有任何一筆紀錄的內容（請求編號、IP、過卡裝置編號、內文都沒有）。長期看這個檔的人看得出的是：哪幾天有被算了一次的送出。成功的那些天從證明紀錄本來就看得出來；多出來的是只有失敗的送出的日子
- 判斷留給外面的檢查（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）：`oldest` 比今天早超過 33 天，就是規則沒有在刪（31 天，加上文件寫的 24 小時內移除，加上日期是 UTC 的進位）；`checked` 超過兩小時沒變，就是後端沒有在看（排程沒跑、儲存桶列不出來、或這個檔寫不進去）
- 規則本身由維護者在儲存桶上設（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)）：`connection-31-days`，前綴 `connection/`，31 天後刪除。新的儲存桶在第一筆滿 31 天之前，這個檢查看不出規則設錯；維護者設的時候看一次

**刪掉的物件救不救得回來**。規格要求確認 R2 沒有把刪掉的物件救回來的機制（救得回來的話，對外說的 31 天就不成立）。2026-11-26 讀 Cloudflare 的文件，結果是「文件上沒有這種機制」，不是「文件保證沒有」：

- S3 相容的介面把 `GetBucketVersioning`、`PutBucketVersioning` 列在沒有實作的操作（[S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/)）：沒有物件的版本
- 「Durability does not prevent intentional or accidental deletion of data.」（[Durability](https://developers.cloudflare.com/r2/reference/durability/)）
- Bucket locks 是擋刪除和覆寫的，沒有開；開了的話「Bucket lock rules take precedence over lifecycle rules」（[Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)），生命週期規則就刪不掉：這個儲存桶不能設
- 文件沒有任何一頁提到軟刪除、回收桶、還原到某個時間點，也沒有說刪掉的資料實體上多久清掉

**還有兩種時候，算了一次的送出沒有紀錄**：Durable Object 已經把次數加上去、回應卻沒有回到 Worker（那個請求回 `500`）；Worker 這一次執行在算了之後被平台結束（例如用完 CPU 時間）。後一種為了不讓「送出後馬上斷線」躲掉紀錄，寫入是在算了一次的那一刻就向執行環境登記的（`waitUntil`），不是等回應準備好才登記；客戶端斷線後請求是不是照樣跑完，沒有在 Cloudflare 上看過。

**Cloudflare 上看過的**：寫得進去，每小時的排程列得出最舊的一筆（2026-11-27，[上線前的量測](pre-launch-measurements.md#不用維護者就量得到的)）。

**還沒在 Cloudflare 上看過的**：`CF-Connecting-IP`、`request.cf` 的 `country` 和 `asn` 實際的值（本機的 workerd 裡 IP 是測試自己帶的標頭）；滿 32 天後 `oldest.json` 的日期有沒有跟著往後移（2026-12-30 看，[滿 32 天後看的](pre-launch-measurements.md#滿-32-天後看的)）。

### 記哪些請求和欄位

[過卡 API 的共通規則](../../docs/api/card-proof/rules.md#rules-for-every-endpoint)列出哪些請求寫進連線紀錄、哪些不記，以及成功與失敗各記哪些欄位。不經過後端、由代管業者直接送出的檔案也不在連線紀錄裡，例如清冊、參數檔和電路檔。

後端量測送出耗時和驗證的情況時，直接累加[驗證的每日加總](count-totals.md#驗證的每日加總)。這項統計不讀連線紀錄，也不在連線紀錄加欄位。

加一種不記的請求，或改欄位的名稱而仍記同樣的資料，更新對應的規格即可。若改動讓 ADR-0022 的任一條不再成立，例如開始記沒被算的送出、增加 IP 的用途、改變讀取權限或保存期限，先改 ADR。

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
| `--site <網站>` | `test`（預設）或 `production`：讀哪一個網站的連線紀錄 |
| `--for-agent` | 只印 agent 可以讀的，見[交給 agent 查](#交給-agent-查) |

- `--from`、`--to` 一定要給，是 UTC 的日期，最長 33 天。台灣時間比 UTC 早 8 小時：台灣時間 11 月 21 日早上 8 點以前的請求，在 UTC 的 11 月 20 日那一天。
- 印出來的有 IP 位址，當成敏感的東西：查完不要留著輸出的檔，不要貼到 issue、聊天或任何公開的地方。

#### 讀儲存桶的權杖

指令用 R2 的 S3 相容介面讀 `iamreal-test-logs`，只做兩件事：列出一天的鍵（`ListObjectsV2`）和讀一筆（`GetObject`）。它要一把**只能讀、只限這一個儲存桶**的 R2 權杖。

**不要用**讀得到整個帳號的權杖：`Workers R2 Storage Read`、Admin 的兩種權限，都讀得到每一個儲存桶。理由見上面「規則有沒有在刪，從外面看得到」。

權杖建一次，可以留在維護者自己的電腦上，不用每次查完就刪。它只能讀、只限這一個儲存桶；同一台電腦上登入儀表板的工作階段，讀得到的比它多。測試網站和正式網站的兩把都照這個規則。

第一次要查的時候做第 1、2 步，之後直接跑指令：

1. **建權杖。** 在 Cloudflare 的儀表板，R2 → 管理 R2 的 API 權杖 → 建一把新的（儀表板上的字可能改過，照下面的意思找）：
   - 權限選 **Object Read only**。文件寫這種權限「Allows the ability to read and list objects in specific buckets」（[R2 API tokens](https://developers.cloudflare.com/r2/api/tokens/)，2026-11-26 讀）。
   - 儲存桶選**只限指定的儲存桶**，只勾 `iamreal-test-logs`（「you can scope your token to a set of buckets」，同一頁）。
   - 有到期的選項可以不設。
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
4. **不再需要，或電腦要換手時刪掉：** 在儀表板的 R2 權杖列表刪掉這一把，再刪掉金鑰檔：`rm ~/.config/iamreal/connection-log.env`。

**這把權杖讀得到 IP 位址**：它讀得到 31 天內每一筆被算過的送出（ADR-0022）的 IP、過卡裝置編號，和沒有成功的送出的內文。同一個儲存桶裡的[回饋](feedback.md#回饋)（留 90 天，有別人寫的字和 email）和附上的截圖它也讀得到，而且不經過後端。所以要當成敏感的東西保管：只放在維護者自己的電腦，不傳給別人，不放進 GitHub 的 secret，不在別的機器上建。截圖能不能交給 AI，照 [ADR-0041](../../docs/adr/0041-feedback-and-admin.md)。

**正式網站的**：連線紀錄在另一個儲存桶 `iamreal-logs`，要另建一把。照上面的步驟，第 1 步只勾 `iamreal-logs`，第 2 步和第 4 步的檔名換成 `~/.config/iamreal/connection-log-production.env`，兩把不要放在同一個檔。用它的是[維護者看數字的那一頁](count-totals.md#維護者看數字的那一頁)和[驗證的每日加總](count-totals.md#驗證的每日加總)；查連線紀錄的指令加 `--site production` 時也用它。

#### 交給 agent 查

agent（維護者電腦上的 AI 工具）查連線紀錄時只用 `--for-agent`，讀到的輸出不帶 IP：隱私權說明沒有把連線紀錄列為交給 AI 業者的資料。維護者自己查時照上面的用法，輸出不交給 agent。

```sh
node --experimental-strip-types scripts/connection-log.ts --for-agent --site production --from 2026-11-20 --to 2026-11-21
```

- 只印沒有成功的送出，每一筆只有請求編號、時間、狀態碼和錯誤代碼。
- 成功的送出只印總數：證明紀錄的順序公開，照時間和先後可能對回是哪一筆、哪個帳號（ADR-0022）。給了 `--after`、`--before` 或 `--result` 時連總數也不印，因為縮到一分鐘的總數等於說出時間。
- 拿掉的除了 IP 位址、過卡裝置編號和內文（一份完整的送出，有帳號、匿名編號和證明），還有兩項：
  - 網路業者編號：公司、學校可能有自己的編號，會指出是哪個單位的網路。
  - 國家代碼：會縮小送出的人的範圍，驗證修正用不到。
- 和 `--ip`、`--device`、`--body` 一起給時，指令不查，直接報錯。時間和 `--result` 的條件照常。

### 收到查詢或刪除連線紀錄的請求時

隱私權說明寫了：想查連線紀錄裡和自己有關的部分，或依法要求刪除，請寫信給維護者，維護者個別處理（`design/copy/privacy/` 第 15 段）。這一節是維護者收到信之後怎麼做。

**對出是哪幾筆。** 連線紀錄裡沒有姓名、沒有卡片，對得上請求的人的只有：

- **時間：** 請請求的人說大約是哪一天、幾點送出的（台灣時間），換成 UTC 給 `--from`、`--to`、`--after`、`--before`。
- **IP 位址：** 請請求的人說那時候用的網路的對外 IP（家裡、公司的固定 IP 較好對；手機網路的 IP 常常換，對不準）。給 `--ip`。

只有時間沒有 IP 的話，那段時間裡別人的送出也會列出來：不要把別人的那幾筆給請求的人。

**查詢的請求。** 用上面的指令查出符合的那幾筆，確認時間和 IP 都對得上，再照下面「待維護者定」那幾項回覆。

**刪除的請求。** 先照上面對出是哪幾筆，記下每一筆的鍵：`connection/<UTC 的日期>/<time>-<request_id>.json`，兩個值都在印出來的那一行裡。然後：

1. 在 Cloudflare 的儀表板，R2 → `iamreal-test-logs` → 物件，搜尋 `connection/<日期>/`，找到那幾個鍵，刪除。
   - 不用另建能寫的權杖：刪除只在儀表板上做。
2. 再跑一次同樣的查詢，確認那幾筆不在了。
3. 刪了之後，Cloudflare 的文件上沒有把它救回來的機制（見上面「刪掉的物件救不救得回來」：文件上沒有，不是文件保證沒有）。不刪，它們也會在寫入 31 天後由生命週期規則刪掉；請求的時間如果已經接近 31 天，回覆時可以說明。

連線紀錄刪了，證明紀錄不變：成功的送出寫進證明紀錄的那一筆，照 ADR-0005 不能刪。持卡人仍可停用島民證明（隱私權說明第 10 段）。

**待維護者定**（這張票不定）：

- 對外怎麼回覆：查詢的結果給請求的人哪些欄位（IP、國家、網路業者的編號、過卡裝置編號、內文）、用什麼格式，刪除完成時寫什麼。
- 多久內回。
- 怎麼確認寫信來的人就是那些送出的人。只有時間和 IP，任何知道某人 IP 的人都能來問。
- 收到的請求和處理的經過要不要留紀錄、留在哪裡、留多久（信本身在維護者的信箱裡，隱私權說明第 13 段）。
- 對不出來（沒有 IP、時間太模糊、已經超過 31 天）時怎麼回覆。
