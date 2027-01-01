## 使用統計的加總

每小時的排程讀使用統計的明細，算出加總，永久存在同一個不公開的儲存桶的 `count-totals/` 底下（ADR-0032、ADR-0039，[#435](https://github.com/iamreal-tw/iamreal/issues/435)）。`count-totals/` 不設生命週期規則。程式在 [`src/count-totals.ts`](../src/count-totals.ts)；要問證明紀錄的三件事是證明紀錄的 Durable Object 的 `totalsKnownShortIds`、`totalsShortIdsThrough`、`totalsScopedIds`，都只讀。測試在 [`test/count-totals.test.ts`](../test/count-totals.test.ts)。

手機型號從新增這個維度後第一次加總的日期開始計算。已加總的日期不回算，也不列入 `none`。

**送出好幾張卡片的裝置**：不從使用統計算（使用統計誰都能送，灌假的會改變數字），從連線紀錄裡成功的送出算。每算一天，就把那一天連線紀錄裡成功、帶過卡裝置編號的送出，照第幾筆問證明紀錄是哪張卡片（scoped ID），寫成 `count-events/<日期>/devices.json`。和連線紀錄比沒有多出任何連結：連線紀錄本來就有過卡裝置編號和第幾筆，第幾筆是哪張卡片是公開的。

- 它放在 `count-events/` 底下，規則照樣 31 天刪；程式自己在那一天開始後滿 31 天時刪（每次排程刪掉滿 31 天的，往回看 45 天），規則是備援。所以它裡面的過卡裝置編號不比連線紀錄活得久（維護者 2026-11-27 定）

**量的上限**：網域、版本、讀卡機名稱和手機型號是外面送來的字串，使用統計誰都能偽造。

- 每天只留次數最多的 **100 個**網域（各種頁面加起來的次數；次數相同照網域的字母順序），其餘併成 `other`。永久的那一格只有日期、頁面的種類、網域、次數，不加次數的門檻（#275 的留言，2026-11-27）
- 每月的格子上限照 [`spec/counts.md`](../../spec/counts.md#monthly-totals)。每個客戶端的每種分法每月最多 31 × 100 個值，避免大量不同的值灌出大量永久保存的格子。一天裡排不進前 100 的少見值，那一天算在 `other`

**加總有沒有被刪**：加總是永久的，最早一天不會變。每小時的排程用後端自己的綁定列出 `count-totals/day/` 的第一個鍵，把日期寫成公開資料的 `count-totals/oldest.json`（[Public files](../../docs/api/card-proof/public-files.md#public-files)）。外部的檢查（`test/outside-check.ts`）比對它和 `COUNT_TOTALS_FIRST`：日期變晚就是到期規則刪了最早一天，失敗。不在部署前讀回規則。測試網站第一天的加總是 2026-11-26，2026-11-27 填進 `COUNT_TOTALS_FIRST`，那一行打開了。

**還沒在 Cloudflare 上看過的**：

- 一天的明細滿載時（每分鐘 600 筆，一天 1,440 個檔）一次排程讀完要多久、用多少 CPU 和記憶體
- 每天的送出很多時（一筆一個連線紀錄的物件），一次排程的子請求數：付費方案每次執行預設 10,000 個（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「Subrequests」，2026-11-27 讀的）；一天約是 1,500 個明細的檔加上那一天的送出筆數

### 維護者看數字的那一頁

後端沒有統計頁，也沒有統計頁專用的登入（[#436](https://github.com/iamreal-tw/iamreal/issues/436)）。統計頁之後搬到管理後台（ADR-0041）。改統計頁清單或登入時在這裡更新。搬到管理後台時要改的決定和維護者專用的界線見 [ADR-0032](../../docs/adr/0032-analytics-counts-events-not-people.md#不動的線)。維護者在自己的電腦上跑一支指令，產生一個 HTML 檔，用瀏覽器打開。指令是 [`scripts/maintainer-page.ts`](../scripts/maintainer-page.ts)：

```sh
cd worker
node --experimental-strip-types scripts/maintainer-page.ts                     # 測試網站
node --experimental-strip-types scripts/maintainer-page.ts --site production   # 正式網站
```

跑完會印出檔案在哪裡，例如 `正式網站 /…/iamreal-maintainer-page-production.html: …`，用瀏覽器打開它。一次只讀一個網站，頁面的標題寫著是哪一個，兩個網站的數字不會放在同一頁。

| | 測試網站 | 正式網站 |
|---|---|---|
| `--site` | `test`，不寫就是它 | `production` |
| 權杖只勾哪一個儲存桶 | `iamreal-test-logs` | `iamreal-logs` |
| 權杖存到哪個檔 | `~/.config/iamreal/connection-log.env` | `~/.config/iamreal/connection-log-production.env` |

**數字什麼時候有**：只有已經結束的日子，看不到當天的。後端驗證證明的數字照台灣的日期，隔天凌晨 1 點過後有。其他的照 UTC 的日期（台灣早上 8 點到隔天早上 8 點），結束後 2 小時才算，也就是台灣時間早上 10 點過後。

其他選項：

- `--days`：最近幾天的加總，預設 30；每月的檔讀最近 3 個月
- `--out`：寫到哪裡，預設在系統暫存目錄，兩個網站的檔名不同（權限 600）。不要寫進程式庫的目錄

這一頁讀什麼：

- **要哪一種權限**：只要讀不公開的儲存桶裡的 `count-totals/`。用的是[查連線紀錄](connection-log.md#查連線紀錄)的同一種權杖：R2 的「Object Read only」，一個網站一把，各只限上表的那一個儲存桶，各存一個檔。測試網站的和查連線紀錄是同一把、同一個檔。除了這兩把，不要為這一頁建別的權杖，也不要用讀得到整個帳號的。照[那一節的做法](connection-log.md#讀儲存桶的權杖)，可以留在維護者自己的電腦上，不再需要或電腦要換手時刪掉。權杖也讀得到那個網站的連線紀錄（有 IP），一樣當敏感的東西保管；這支指令只列出、讀取 `count-totals/day/`、`count-totals/month/` 和 `count-totals/verifier/` 底下的檔
- 營運的狀況讀公開的東西，不用權杖：公開資料網域的 `proof-log/fingerprints.jsonl`（最後 14 行）、`crl/index.jsonl`（兩把發證金鑰各自最新的一行），和 GitHub 公開的 API 上 `reverify.yml`、`watch-test.yml` 在 `main` 最近一次跑完的結果。`watch-test.yml` 只檢查測試網站，正式網站的頁面沒有這一列。`reverify.yml` 一次跑兩個網站，任何一個沒通過，結果都是失敗，要點進執行紀錄看是哪一個。這兩個請求不登入，帶一般的 `User-Agent`；GitHub 對沒登入的請求照 IP 算，「The primary rate limit for unauthenticated requests is 60 requests per hour」（[Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)，2026-11-27 讀的），一次最多用兩個
- 沒有驗出結果的次數把同一種原因在各個物件的加在一起。要看是哪一個物件，讀那一天的檔（[驗證的每日加總](#驗證的每日加總)）

頁面上有什麼在指令裡，測試在 [`test/maintainer-page.test.ts`](../test/maintainer-page.test.ts)。[`test/maintainer-page-browser.ts`](../test/maintainer-page-browser.ts)（不在 `pnpm test` 裡，要 Chrome）用無頭的 Chrome 打開固定的那一頁，記下所有的請求，除了檔案本身有任何一個就失敗，再照桌機寬度截圖到 `design/screens/maintainer-page-desktop.png`（不在版控裡；`pnpm screens maintainer` 跑的就是它，`design/screens/README.md`）。

### 驗證的每日加總

維護者用本機指令從各環境的私有 R2 取出已結束的台灣日期。兩端日期都含在內。測試網站用 `iamreal-test-logs`，正式網站用 `iamreal-logs`，指令照儲存桶讀[上表](#維護者看數字的那一頁)的那一個金鑰檔。權杖和金鑰檔照[查連線紀錄的做法](connection-log.md#讀儲存桶的權杖)，一個網站一把，各只限那個網站的儲存桶。輸出的 CSV 只供維護者使用。

```sh
cd worker
node --experimental-strip-types scripts/verifier-stats.ts iamreal-test-logs 2026-12-01 2026-12-31
```

每小時的排程將每日加總寫到 `count-totals/verifier/YYYY-MM-DD.json`，永久保存。統計從啟用那天開始，首日可能只有部分時段；當天結束後至少留一分鐘給背景寫入。匯出失敗後的排程會接著寫，每次最多補 31 天。缺少日期表示該日尚未匯出或當時未啟用統計。每一列只有台灣日期、計數和下面說的代碼，由後端直接累加，和客戶端的 `count-events/` 明細是分開的。匯出檔只存日期、數字和固定的代碼。拿掉容器（[#2069](https://github.com/iamreal-tw/iamreal/issues/2069)）的版本部署之前的檔多四個容器的欄位（`wakeups` 和 `awake_` 開頭的），指令不讀。有驗證的物件（名稱像 `g2-1`）沒有給出判定的那一天多一個 `unavailable`，以「物件 段落 原因」為鍵累加次數，不含請求編號，CSV 不輸出它，要看就直接讀那一天的檔（[代碼的意思](proof-verification.md#送出失敗的原因)）。詳見[重新評估驗證用量](proof-verification.md#重新評估驗證用量)。

設定正式環境時，照測試環境加上 `VERIFIER_STATS`，綁到該環境自己的 `VerifierStats`，並保留每小時排程。使用該環境現有的私有 `CONNECTION_LOG` 儲存桶，確認永久加總的前綴不在到期規則內。
