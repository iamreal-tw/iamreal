## 使用統計的加總

每小時的排程讀使用統計的明細，算出加總，永久存在同一個不公開的儲存桶的 `count-totals/` 底下（ADR-0032、ADR-0039，[#435](https://github.com/iamreal-tw/iamreal/issues/435)）。`count-totals/` 不設生命週期規則。程式在 [`src/count-totals.ts`](../src/count-totals.ts)；要問證明紀錄的三件事是證明紀錄的 Durable Object 的 `totalsKnownShortIds`、`totalsShortIdsThrough`、`totalsScopedIds`，都只讀。測試在 [`test/count-totals.test.ts`](../test/count-totals.test.ts)。

手機型號：`spec/counts.md` 現在沒有這個欄位，等表加了再加。

**送出好幾張卡片的裝置**：不從使用統計算（使用統計誰都能送，灌假的會改變數字），從連線紀錄裡成功的送出算。每算一天，就把那一天連線紀錄裡成功、帶過卡裝置編號的送出，照第幾筆問證明紀錄是哪張卡片（scoped ID），寫成 `count-events/<日期>/devices.json`。和連線紀錄比沒有多出任何連結：連線紀錄本來就有過卡裝置編號和第幾筆，第幾筆是哪張卡片是公開的。

- 它放在 `count-events/` 底下，規則照樣 31 天刪；程式自己在那一天開始後滿 31 天時刪（每次排程刪掉滿 31 天的，往回看 45 天），規則是備援。所以它裡面的過卡裝置編號不比連線紀錄活得久（維護者 2026-11-27 定）

**量的上限**：網域、版本、讀卡機的名稱是外面的人寫的字串，使用統計誰都能偽造。

- 每天只留次數最多的 **100 個**網域（各種頁面加起來的次數；次數相同照網域的字母順序），其餘併成 `other`。永久的那一格只有日期、頁面的種類、網域、次數，不加次數的門檻（#275 的留言，2026-11-27）
- 每月的格子同樣（施工時定，票只要求網域）：每一天每個客戶端的每一種分法，留嘗試次數最多的 100 個值，其餘併進那一天的 `other`，再加進每月的檔。所以每月的檔每一種分法最多 31 × 100 個值。不設的話，灌進大量不同的版本號、讀卡機名稱，就是永久的檔裡大量的格子。代價：一天裡排不進前 100 的少見值，那一天算在 `other`

**加總有沒有被刪**：加總是永久的，最早一天不會變。每小時的排程用後端自己的綁定列出 `count-totals/day/` 的第一個鍵，把日期寫成公開資料的 `count-totals/oldest.json`（[Public files](../../docs/api/card-proof/public-files.md#public-files)）。外部的檢查（`test/outside-check.ts`）比對它和 `COUNT_TOTALS_FIRST`：日期變晚就是到期規則刪了最早一天，失敗。不在部署前讀回規則。測試網站第一天的加總是 2026-11-26，2026-11-27 填進 `COUNT_TOTALS_FIRST`，那一行打開了。

**還沒在 Cloudflare 上看過的**：

- 一天的明細滿載時（每分鐘 600 筆，一天 1,440 個檔）一次排程讀完要多久、用多少 CPU 和記憶體
- 每天的送出很多時（一筆一個連線紀錄的物件），一次排程的子請求數：付費方案每次執行預設 10,000 個（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「Subrequests」，2026-11-27 讀的）；一天約是 1,500 個明細的檔加上那一天的送出筆數

### 維護者看數字的那一頁

後端沒有統計頁，也沒有統計頁專用的登入（[#436](https://github.com/iamreal-tw/iamreal/issues/436)）。統計頁之後搬到管理後台（ADR-0041）。改統計頁清單或登入時在這裡更新。搬到管理後台時要改的決定和維護者專用的界線見 [ADR-0032](../../docs/adr/0032-analytics-counts-events-not-people.md#不動的線)。維護者在自己的電腦上跑一支指令，產生一個 HTML 檔，用瀏覽器打開。指令是 [`scripts/maintainer-page.ts`](../scripts/maintainer-page.ts)：

```sh
cd worker
node --experimental-strip-types scripts/maintainer-page.ts [--days 30] [--out <檔名>]
```

- `--days`：最近幾天的加總，預設 30；每月的檔讀最近 3 個月
- `--out`：寫到哪裡，預設系統暫存目錄的 `iamreal-maintainer-page.html`（權限 600）。不要寫進程式庫的目錄
- **要哪一種權限**：只要讀不公開的儲存桶裡的 `count-totals/`。用的是[查連線紀錄](connection-log.md#查連線紀錄)的同一把權杖、同一個金鑰檔（`~/.config/iamreal/connection-log.env`）：R2 的「Object Read only」，只限 `iamreal-test-logs` 一個儲存桶。不要為這一頁建別的權杖，也不要用讀得到整個帳號的。照那一節的做法，要看的時候才建、看完刪。這把權杖也讀得到連線紀錄（有 IP），一樣當敏感的東西保管；這支指令只列出、讀取 `count-totals/day/` 和 `count-totals/month/` 底下的檔
- 營運的狀況讀公開的東西，不用權杖：公開資料網域的 `proof-log/fingerprints.jsonl`（最後 14 行）、`crl/index.jsonl`（兩把發證金鑰各自最新的一行），和 GitHub 公開的 API 上 `reverify.yml`、`watch-test.yml` 在 `main` 最近一次跑完的結果。這兩個請求不登入，帶一般的 `User-Agent`；GitHub 對沒登入的請求照 IP 算，「The primary rate limit for unauthenticated requests is 60 requests per hour」（[Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)，2026-11-27 讀的），一次跑用兩個

頁面上有什麼在指令裡，測試在 [`test/maintainer-page.test.ts`](../test/maintainer-page.test.ts)。[`test/maintainer-page-browser.ts`](../test/maintainer-page-browser.ts)（不在 `pnpm test` 裡，要 Chrome）用無頭的 Chrome 打開固定的那一頁，記下所有的請求，除了檔案本身有任何一個就失敗，再照桌機寬度截圖到 `design/screens/maintainer-page-desktop.png`（不在版控裡；`pnpm screens maintainer` 跑的就是它，`design/screens/README.md`）。
