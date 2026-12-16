## 部署之後不插卡的檢查

```sh
IAMREAL_PROVING_KEYS_DIR=/path/to/proving-keys node --experimental-strip-types test/site-check.ts
IAMREAL_PROVING_KEYS_DIR=/path/to/proving-keys node --experimental-strip-types test/site-check.ts https://test.iamreal.tw https://test-data.iamreal.tw
node --experimental-strip-types test/site-check.ts http://localhost:8080 http://localhost:8080             # pnpm local 的本機 Worker
```

線上檢查用該次部署發布金鑰的步驟印出的 `r2-gzip.sha256`。事後重跑時，從 GitHub 執行紀錄或本機部署的終端輸出複製清單標題下面的兩行，存成 `r2-gzip.sha256`，將目錄指定給 `IAMREAL_PROVING_KEYS_DIR`。兩個網址同一個來源時，當成 `pnpm local` 的本機 Worker（[在本機用真卡片過卡](local-real-card.md#在本機用真卡片過卡)；`pnpm local` 啟動時自己跑一次）：不看資料網域的 CORS（頁面從自己的網域讀），也不看每天的公布（本機的證明紀錄只在指令開著跨過午夜時公布）。本機檢查也略過公開金鑰網域的檢查。

[`test/site-check.ts`](../test/site-check.ts) 對部署好的測試網站、資料網域和證明金鑰網域只送 `GET`，每檢查一樣印一行（`ok` 或 `FAIL`），有一項不過結束碼是 1。不用卡片、不開瀏覽器、不用權杖，不會對內政部的元件送任何請求，可以隨時重跑。每一項檢查什麼寫在那個檔的開頭，測試在 [`test/site-check.test.ts`](../test/site-check.test.ts)。

部署會在上傳 Worker 前後各檢查兩把公開的證明金鑰。用 `node --experimental-strip-types scripts/proving-keys.ts check test <含 r2-gzip.sha256 的目錄>` 重跑，正式網站把 `test` 換成 `production`。檢查從獨立的金鑰網域下載。帶網站的 `Origin` 時必須回 200、只允許該來源、帶 `Content-Type: application/gzip` 和 `Cache-Control: public, max-age=31536000, immutable`，省略 `Content-Encoding`。另帶另一個環境的網站 Origin 和 `https://example.com`，分別核對回應沒有 `Access-Control-Allow-Origin`。檢查器嚴格解壓，核對未壓縮長度和 SHA-256，並比對完整 gzip 的 SHA-256 與發布步驟從 R2 讀到的值。任一把失敗時回傳結束碼 1，GitHub Actions 的部署檢查會失敗。

改過自訂網域或 CORS 後，對兩個金鑰網址各送兩次 GET，一次帶網站的 Origin，一次省略 Origin。第一個回應應帶網站的 CORS 標頭，第二個用來確認本機轉送會看到的回應。可用 `curl -sS -D - -o /dev/null -H 'Origin: https://test.iamreal.tw' <金鑰網址>` 查標頭，第二次拿掉 `-H`。若出現舊回應，查看 `CF-Cache-Status`，由維護者清除受影響的網址及來源變體後重跑。部署後複查若失敗且影響過卡，可依 ADR-0029 在 Cloudflare 退回上個 Worker 版本。金鑰留在桶內，問題排除後用同一份成品重跑。

**每個請求都照瀏覽器的送法**：頁面帶 `Accept: text/html`，其餘帶 `Accept: */*`。Worker 和訪客之間的東西（Cloudflare 的功能）可能只在這種請求上改頁面：2026-11-21 就是這樣，不帶這個標頭的 `curl` 看不到被加進去的 script

**它只送 `GET`，所以回答不了「現在能不能過卡」。** 證明紀錄 `paused`（存著的規則版本和程式的不同）時、清空之後新的物件還不知道清冊時（送出回 `503` `crl_stale`），每個 `GET` 的回答都和平常一樣，這支程式照樣全過。要知道證明紀錄收不收過卡，送一次 `POST /api/v1/challenges`（[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)第 5 步有每一種回應的意思）；那是寫入的請求，不在這支程式裡。

**過卡頁面本身會檢查網址與回應。** 頁面在瀏覽器裡的那一半（標頭、跨來源隔離、證明引擎啟動、沒有違反 CSP、沒有連到別的網域，開到第一個畫面為止、不按「讀取卡片」）是 `web/` 的 [`test/e2e/smoke.ts`](../../web/test/e2e/smoke.ts)（[其他的小程式](../../web/docs/run-and-test.md#其他的小程式不在測試裡)）；它對線上跑的結果在 [Static Assets](pages-and-files.md#static-assets)「Cloudflare 上還沒確認的」。

**2026-11-21 對 `main` 的 `1400e11` 部署出去的版本**：21 項過 20 項。不過的是「沒有一頁有不是自己網站的 script」，十個頁面都列在那一行：Cloudflare 在每一個 HTML 頁面加了一個別的網域的 script（[Static Assets](pages-and-files.md#static-assets)「Cloudflare 上看過的」最後一段），維護者當天關掉（[#240](https://github.com/iamreal-tw/iamreal/issues/240)）之後重跑，21 項全過。改成照瀏覽器的送法之後，其他各項的結果沒有變。
