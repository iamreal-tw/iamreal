## 使用統計

客戶端在幾個固定的地方回報「發生了哪一件事」，後端收下來（ADR-0032、ADR-0039；規格 [#431](https://github.com/iamreal-tw/iamreal/issues/431)，這一段是 [#54](https://github.com/iamreal-tw/iamreal/issues/54)）。一筆使用統計能帶什麼，寫死在一張表：[`spec/counts.md`](../../spec/counts.md)，TypeScript 的那一份是 [`protocol/src/counts.ts`](../../protocol/src/counts.ts)，後端和網頁版的過卡用同一份，標準答案在 `spec/vectors/counts.json`。後端的程式在 [`src/counts.ts`](../src/counts.ts) 和 `src/api.ts` 的 `postCount`。測試在 [`test/counts.test.ts`](../test/counts.test.ts)。

訪客頁面在分頁的 `sessionStorage` 用 `iamreal.visit_id` 存造訪編號和產生時間。每次送出使用統計前都檢查是否已滿 31 天，滿了就換新。舊格式只有編號，也會換新。產生時間只留在分頁裡。瀏覽器的儲存無法使用時，同一頁開著期間沿用記憶體裡的編號。測試在 [`test/count-script.test.ts`](../test/count-script.test.ts)。

**存**：

- 寫檔靠物件裡的一個計時器（`setTimeout`，設在這一分鐘結束後一秒）。用計時器是為了讓物件留在記憶體：Cloudflare 會把閒置的 Durable Object 收掉，能休眠的 10 秒就收，記憶體裡的東西跟著沒了；還有計時器沒跑完的物件不會被收（[Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)，2026-11-26 讀的：休眠的條件之一是「No setTimeout/setInterval scheduled callbacks are set」）。另外設一個 alarm（存在物件的儲存裡）當備用；下一分鐘第一筆使用統計進來時，上一分鐘還沒寫也會先寫掉

**31 天後刪除**靠儲存桶的生命週期規則（[維護者在 Cloudflare 和 GitHub 上設的](maintainer-setup.md#維護者在-cloudflare-和-github-上設的)），程式不刪明細。（加總為了每月的裝置數寫在同一個目錄的 `devices.json`，程式自己在 31 天時刪，規則是備援：[使用統計的加總](count-totals.md#使用統計的加總)。）規則有沒有在刪，和連線紀錄同一種看法（[連線紀錄](connection-log.md#連線紀錄)）。不在部署前讀回規則，不用讀 R2 的權杖。外部檢查的那一行 2026-11-27 打開了（`COUNT_EVENTS_CHECKED`）：測試網站上已經有這個檔。

**還沒在 Cloudflare 上看過的**：

- 這個物件一秒收得了多少（和 [#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測一起量，[要臨時的 Worker 和負載的](pre-launch-measurements.md#要臨時的-worker-和負載的)）
- 計時器是不是真的讓物件留到那一分鐘寫出來（照文件會；本機的 workerd 不會收掉物件，測不到）
- 生命週期規則真的刪掉 `count-events/` 的檔：2026-12-30 看一次（[滿 32 天後看的](pre-launch-measurements.md#滿-32-天後看的)）
