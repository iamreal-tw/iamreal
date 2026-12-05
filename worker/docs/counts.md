## 使用統計

客戶端在幾個固定的地方回報「發生了哪一件事」，後端收下來（ADR-0032、ADR-0039；規格 [#431](https://github.com/iamreal-tw/iamreal/issues/431)，這一段是 [#54](https://github.com/iamreal-tw/iamreal/issues/54)）。一筆使用統計能帶什麼，寫死在一張表：[`spec/counts.md`](../../spec/counts.md)，TypeScript 的那一份是 [`protocol/src/counts.ts`](../../protocol/src/counts.ts)，後端和網頁版的過卡用同一份，標準答案在 `spec/vectors/counts.json`。後端的程式在 [`src/counts.ts`](../src/counts.ts) 和 `src/api.ts` 的 `postCount`。

**收**（`POST /api/v1/counts`）：

- 內容最多 2,048 個位元組。照表讀（`readCount`）：有一個值不在表上、多一個或少一個成員、編號或版本號或讀卡機名稱的格式不對、不是 JSON，整筆丟掉，什麼都不留
- 收下和丟掉回的都是 `204`，沒有內容。客戶端不看回應
- 限流另算一類（[限流](rate-limits.md#限流)的 `RATE_COUNTS`），照 IP 算。**IP 只用在這裡**：交給 Durable Object 的是讀表時照表重新組出來的那一筆，沒有請求的任何東西（位址、標頭、請求編號）
- 使用統計不寫連線紀錄；即時的輸出不寫使用統計的任何內容。後端自己出錯時才有一行：交不到收使用統計的物件是 `{"event":"count_not_kept","error":"Error"}`；設定不對（`PROOF_LOG_KIND` 等，和每個介面一樣先讀，或 `COUNT_EVENTS_PER_MINUTE` 不是數字）回 `500`，寫 `internal_error` 那一行
- 不問證明紀錄的 Durable Object：Worker 檢查完交給另一個物件（綁定 `COUNTS`，類別 `Counts`，名稱固定是 `counts`）。看頁面的量比過卡多得多，不讓它和寫證明紀錄的搶同一個寫入者（ADR-0023）

**存**：

- 那個物件把這一分鐘收到的使用統計放在記憶體裡。分鐘照收到的時間（UTC），使用統計自己沒有時刻
- 一分鐘結束後寫成一個檔，放進不公開的儲存桶 `iamreal-test-logs`（和連線紀錄同一個，綁定也是 `CONNECTION_LOG`）：

  ```
  count-events/2026-11-26/2026-11-26T14:05Z.json
  {"minute":"2026-11-26T14:05Z","counts":[{"client":"web","event":"step","step":"read","device_id":"…","attempt_id":"…","browser":"chrome","os":"windows"}],"dropped":0}
  ```

  `counts` 照收到的順序，每一筆的成員照 `spec/counts.md` 的順序。沒有收下任何一筆的那一分鐘不寫檔
- 寫檔靠物件裡的一個計時器（`setTimeout`，設在這一分鐘結束後一秒）。用計時器是為了讓物件留在記憶體：Cloudflare 會把閒置的 Durable Object 收掉，能休眠的 10 秒就收，記憶體裡的東西跟著沒了；還有計時器沒跑完的物件不會被收（[Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)，2026-11-26 讀的：休眠的條件之一是「No setTimeout/setInterval scheduled callbacks are set」）。另外設一個 alarm（存在物件的儲存裡）當備用；下一分鐘第一筆使用統計進來時，上一分鐘還沒寫也會先寫掉
- **每分鐘最多留 `COUNT_EVENTS_PER_MINUTE` 筆**（[設定檔](config-file.md#設定檔)，現在 600）。超過的不留，只在那個檔的 `dropped` 記這一分鐘另外來了幾筆：明細的量不由送的人決定。這個數字由 Worker 每次帶給物件，物件自己不讀設定
- 寫檔失敗時，即時的輸出寫一行 `{"event":"count_events_not_written","minute":"…","error":"Error"}`，那一分鐘的使用統計就沒了。物件被重啟或換版（部署）時，還在記憶體裡的那一分鐘也沒了。使用統計只供維護者參考，不補
- 儲存桶裡三個前綴互不重疊：`connection/`（連線紀錄）、`count-events/`（使用統計的明細，31 天）、`count-totals/`（加總，永久，[使用統計的加總](count-totals.md#使用統計的加總)）

**31 天後刪除**靠儲存桶的生命週期規則（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)），程式不刪明細。（加總為了每月的裝置數寫在同一個目錄的 `devices.json`，程式自己在 31 天時刪，規則是備援：[使用統計的加總](count-totals.md#使用統計的加總)。）規則有沒有在刪，和連線紀錄同一種看法（[連線紀錄](connection-log.md#連線紀錄)）：每小時的排程用後端自己的綁定列出 `count-events/` 底下的第一個鍵，把它的日期寫成公開資料的 `count-events/oldest.json`（`{"checked":"<UTC 的時間>","oldest":"<UTC 的日期>"}`，一檔都沒有時 `oldest` 是 `null`）。比今天早超過 33 天時，即時的輸出寫一行 `count_events_overdue`，外部的檢查（`test/outside-check.ts`）也會失敗。不在部署前讀回規則，不用讀 R2 的權杖。外部檢查的那一行 2026-11-27 打開了（`COUNT_EVENTS_CHECKED`）：測試網站上已經有這個檔。

**測試**：[`test/counts.test.ts`](../test/counts.test.ts) 對本機 workerd 上的整個 Worker 送請求，移動時鐘、讓物件的 alarm 響一次，讀 R2 模擬裡的檔。`spec/vectors/counts.json` 的每一案都送一次，檔裡只有表收的那些；檔裡沒有 IP、標頭、請求編號；沒有多出連線紀錄；超過每分鐘上限時明細停在上限、多的記成次數；證明紀錄的 Durable Object 什麼都不回答時使用統計照收；放一個 34 天前的檔，公布的日期、即時的輸出和外部檢查都看得到。超過照 IP 的上限回 `429` 在 `test/rate-limit.test.ts`。

**還沒在 Cloudflare 上看過的**：

- 這個物件一秒收得了多少（和 [#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測一起量，[要臨時的 Worker 和負載的](pre-launch-measurements.md#要臨時的-worker-和負載的)）
- 計時器是不是真的讓物件留到那一分鐘寫出來（照文件會；本機的 workerd 不會收掉物件，測不到）
- 生命週期規則真的刪掉 `count-events/` 的檔：2026-12-30 看一次（[滿 32 天後看的](pre-launch-measurements.md#滿-32-天後看的)）
