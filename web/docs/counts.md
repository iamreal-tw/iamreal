## 使用統計

過卡的頁面把「走到哪一步、為什麼停下來」回報給後端（ADR-0032、ADR-0039；[#54](https://github.com/iamreal-tw/iamreal/issues/54)）。程式在 `src/counts.ts`，表在 [`spec/counts.md`](../../spec/counts.md)（`protocol/src/counts.ts`），後端怎麼收在 [使用統計](../../worker/docs/counts.md#使用統計)。

- **送什麼**：一件事一個請求（`POST /api/v1/counts`）。頁面打開（`open`）、按了讀取卡片（`read`）、兩張清單的每一項完成、輸入了 PIN、卡片簽了場合字串、查到現況、選好清單、確認、完成，各一筆 `step`，同一次過卡每一步只送一次。流程停下來是 `stop`；可以在同一步再試的（視窗被擋、清單不能送、帳號格式不對、送出暫時失敗）是 `retry`，其中視窗被擋、帳號格式不對、要更換的那一列空著是畫面自己擋下的（`src/ui/app.tsx`），也照送；按「再試一次」重送紀錄是 `action` 的 `resubmit`。完成之後，第 7 步按「複製連結」是 `done_copy_link`，第 6 步按「分享到 Threads」是 `done_share_threads`，按一次送一筆：量的是按了，不是真的貼上或發文（後端不讀 Threads，ADR-0003）；這兩筆是完成之後這一頁唯一會送的使用統計，不帶短編號。接著打開的島民證明頁是訪客的頁面，和其他訪客的頁面一樣傳送自己的使用統計（`worker/site/count.js`），不帶嘗試編號和過卡裝置編號。持卡人自己離開（上一步、回到開頭、關掉分頁）不送
- **每一筆帶的**：`client`（`web`）、過卡裝置編號、嘗試編號、瀏覽器和作業系統的類別，和下面的版本、讀卡機名稱。沒有時刻、帳號、匿名編號、卡片上的任何內容。停下來的原因只有照種類選的代碼（`reasonOf`）：讀卡元件回的錯誤碼、瀏覽器的例外訊息、檔案路徑、日期、請求編號都不看、不送
- **過卡裝置編號**存在 `localStorage`（[存進瀏覽器的東西](browser-storage.md)），產生 31 天後換新的，從產生那天（台灣的日期）起算，換掉時不留舊的。送出一筆的請求也帶著它（`device_id`）。瀏覽器不讓用 `localStorage` 時，用一個只活到這一頁關掉的編號
- **嘗試編號**只在記憶體裡：頁面打開時的那一次和第一次讀卡是同一個；流程停下就丟，下一次讀卡是新的。完成的那一次留到持卡人離開第 6、7 步（打開島民證明頁、關掉分頁），只給那兩步的 `done_copy_link`、`done_share_threads` 用（`spec/counts.md`「Actions of a card proof」寫了理由）；那時其他的使用統計都算新的一次。沒有停下就再讀一次卡（按了上一步再來）也是新的；視窗被擋之後在同一步再按一次是同一個
- **不擋流程**：送使用統計的請求沒有人等它的回應，失敗了不重送、不顯示。`test/flow.test.ts` 讓使用統計的請求全部失敗、全部不回應，過卡照樣走完
- 設了 Do Not Track 或 Global Privacy Control 的瀏覽器照樣送（ADR-0032、ADR-0039 寫了理由）
- **版本**（[#432](https://github.com/iamreal-tw/iamreal/issues/432)，`versionsOf`）：只從 `User-Agent` 讀，不另外問瀏覽器（不用 `navigator.userAgentData`）。瀏覽器只送主版本（`131`）。作業系統只在 `User-Agent` 寫的是真的版本時送：Windows 的 NT 版本（`10.0` 是 Windows 10 或 11）、iOS（18.6 除外）、不是 Chromium 系的瀏覽器裡的 Android。凍結的值不送：
  - Chromium 縮減過的 `User-Agent` 裡，macOS（10_15_7）、ChromeOS、Android（`Android 10; K`）都是寫死的值（[Chromium 的說明](https://www.chromium.org/updates/ua-reduction/)），Chrome、Edge、Samsung Internet 都照這個
  - Firefox 的 macOS 最多寫 10.15（[Mozilla bug 1679929](https://bugzilla.mozilla.org/show_bug.cgi?id=1679929)），Safari 也是，所以哪個瀏覽器的 macOS 版本都不送
  - iOS 26 的 Safari 不再寫真的系統版本，寫 18_6（[WebKit 的 Safari 26.0 說明](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)）；真的 18.6 分不出來，也不送
  - 不合版本號格式的不送，不截短
- **讀卡機名稱**（`reader`）：讀卡元件 `GetUserCert` 的回覆裡，有卡片的那一個 slot 的 `slotDescription`（`src/card/hipki.ts` 的 `readerOfReply`）；有兩張卡、沒寫、不是字串就沒有。讀到卡之後，同一次嘗試的每一筆都帶；只有英數字和空白、最多 64 個字的才送，其他的整個不送，不截短、不改寫
- **花了多久**（`duration`）：下載清冊（`crl`）、建樹（`tree`）、算證明（`proved`）做完時各送一筆，只送 `spec/counts.md`「Durations」的分級（`tookOf`），不送毫秒數。用流程的時鐘量；沒做完的不送，過卡停下或離開之後才在背景做完的也不送（不然會算進下一次過卡）

測試：`test/counts.test.ts`（每一種停止原因對到的代碼都在 `spec/vectors/counts.json` 的表裡而且是給網頁版的；原因裡的訊息、路徑不在送出的東西裡；31 天；`User-Agent` 的分類和版本；花了多久；讀卡機名稱；完成之後那兩個動作帶完成的那次的嘗試編號，離開或開始新的一次過卡之後不送）、`test/hipki.test.ts`（讀卡機名稱從哪個欄位來）和 `test/flow.test.ts`「the counts the page sends」（整次過卡每一步各一筆、順序、同一個嘗試編號；停下來之後換嘗試編號；送出的請求帶過卡裝置編號，其他請求不帶；用假時鐘測到每一級的花了多久，過卡停下或離開之後才做完的不送；讀卡之後的使用統計帶讀卡機名稱）和 `test/worker-card-proof.ts`（在本機的 Worker 上走完過卡，按這兩顆，後端各收下一筆，只有過卡的使用統計的欄位）。每一個失敗的測試都檢查：送出的每一筆使用統計 `readCount` 都收，帶著原因的請求只有使用統計。
