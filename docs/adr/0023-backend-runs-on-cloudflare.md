---
status: accepted（部分由 ADR-0025、ADR-0026 取代）
---

# 後端全部放在 Cloudflare，用 TypeScript 重寫

> Consequences 裡留待決定的三件事後來定了：完整獨立驗證在哪裡跑（ADR-0025）、每張卡片的狀態怎麼存（ADR-0024 和它的票）、頁面的資料撐不住時搬去哪裡（ADR-0026 改成 KV 或 D1，到時候再定）。公開的檔案放在 `data.iamreal.tw`（ADR-0027）。下面寫「`server/` 用 TypeScript 重寫」的地方，新的後端放在 `worker/`（見 Consequences 最後一條）。其餘有效。

後端整個放在 Cloudflare 上，沒有自己管的機器。`server/` 用 TypeScript 重寫成一個 Worker 專案；`verifier/`、`prooflog/`、`crl/`、`cmd/` 的 Go 程式留著，當獨立驗證的工具。

先前的後端是一個 Go 程式加一個 SQLite 檔，是在電路還用 circom、驗證器的外層是 Go 的時候定的。後端改成 Worker 時，電路用 Noir。換成 circom 和 Spartan2 後，驗證證明和建樹交給 Cloudflare Containers（ADR-0012）。

各部分放在哪裡：

- **寫入**：一份證明紀錄一個 Durable Object，是這份證明紀錄唯一的寫入者。一個交易裡寫入整筆紀錄、給序號、更新這張卡片的狀態和頁面用的衍生表、把題目標成已接受，寫完才回應。
- **紀錄的正本**：R2 上的紀錄目錄。Durable Object 只留還沒寫滿一檔的紀錄；寫滿 100 筆，把那一檔寫到 R2，讀回來核對後才刪掉自己的那 100 筆。檔名和內容都從紀錄算得出來，重做的結果相同。
- **驗證證明**：Worker 先請 Durable Object 檢查題目並算一次送出，完成驗證前的檢查、重建公開輸入，再同步呼叫驗證程式。驗證程式拿這份證明、這組公開輸入和指定的驗證金鑰，只回答證明是否成立。驗證程式有兩條路，由一個設定選一條：Worker 自己的 Durable Object 執行 `verifier/spartan-verify-stream` 的 wasm，或經 Durable Object 呼叫 Container 裡的 `spartan-verify`。兩條路讀同一份標準答案。wasm 不會收下 `spartan-verify` 拒絕的證明；不正常的證明可能多拒絕或沒有結論，已知的情況列在 [`verifier/spartan-verify-stream/`](../../verifier/spartan-verify-stream/README.md#和-spartan-verify-不同的地方)。驗過後才請寫入紀錄的 Durable Object 檢查清冊樹根和紀錄規則並寫入（`docs/api/card-proof.md`）。
- **訪客的頁面**：衍生表在同一個 Durable Object，和紀錄在同一個交易裡更新。Worker 在照 IP 的頁面限流之後，以 Cache API 快取公開且共用的 HTML，快取各資料中心一份，與瀏覽器共用 60 秒的期限（ADR-0026）。過卡的四個介面（題目、卡片現況、送出、設定）的回應不快取。
- **清冊鏡像**：Cron Trigger 每小時抓內政部的清冊，原始檔存 R2；檔案和上一次相同就停，不同才由 Worker 驗章，再用 `device-core` 的 Rust 建樹、算樹根。建樹有兩條路，由一個設定選一條：同一個 Container，或 Worker 自己的 Durable Object 執行同一份 Rust 編成的 wasm。
- **指紋**：Durable Object 每寫入一筆就更新滾動的雜湊（ADR-0021），每天台灣時間換日時在指紋檔加一行。
- **靜態檔**：過卡的頁面（`web/` 建置出來的檔案）用 Workers Static Assets。清冊、紀錄目錄、雜湊清單、指紋檔放在資料網域連接的 R2 桶。瀏覽器從另一個 R2 桶的證明金鑰網域下載金鑰，核對未壓縮長度和程式庫記的 SHA-256（ADR-0012、ADR-0027）。這些公開下載不經過後端的程式。
- **部署**：一個 Worker 專案，過卡的頁面和後端同一個提交、同一次部署。

理由：

- **維護者只有一個人，好管理排第一。** 自己管一台機器，作業系統更新、TLS、備份和還原演練、監控、機器壞掉時重建都是持續的工作，而且沒有自動切換。重寫是一次的代價。
- **每件事都對得到元件。** 限制和出處整理在[整個後台放在 Cloudflare 上，有哪些元件可用、各有什麼限制](https://github.com/iamreal-tw/iamreal/issues/6)。
- **`spartan-verify` 的原生量測峰值約 1.35 GiB，Worker 的記憶體上限是 128 MB。** 所以 Worker 裡的那條路用邊讀邊算的驗證程式和精簡格式的金鑰，一代的 wasm 記憶體約 47 到 56 MiB。測試網站的 Container 設為 1 vCPU、3 GiB，符合目前部署方式的 Cloudflare 最低規格。Linux CI 以 2 GiB 上限測兩代向量。 [驗證量測](../../worker/docs/proof-verification.md) · [Cloudflare 自訂 Container 規格](https://developers.cloudflare.com/changelog/post/2026-09-29-remove-disk-to-memory-ratio/)
- **Durable Object 和 R2 之間沒有共同的交易，設計成不需要。** 紀錄先完整落在 Durable Object，才算接受；搬到 R2 是之後的事，失敗就重做。
- **資料庫的大小跟卡片數走，不跟紀錄數走。** 一個 Durable Object 的 SQLite 上限 10 GB（[limits](https://developers.cloudflare.com/durable-objects/platform/limits/)），一筆紀錄光是 base64 的證明就約 15 萬個字元，帶證明的紀錄不能長期留在裡面。
- **留著 Go 的獨立驗證工具，是要有兩份獨立的實作。** Go 可核對後端的紀錄格式、公開輸入、清冊的樹和紀錄規則。證明的密碼學驗證不獨立，共用的部分誤收證明，兩邊會一起誤收（ADR-0030）。這幾個目錄照的是協定規格，上線後很少改。重寫後端時，Go 版也是逐案比對的對照。

## Considered Options

- **一台自己管的機器，Go 程式加 SQLite，前面放 Cloudflare**：架構最直白，程式幾乎不用重寫。沒有採用，因為上面第一條的那些工作都落在維護者身上，機器壞掉時寫入和沒被快取的頁面一起停。
- **代管的容器平台加代管的資料庫**：零件數和全部放 Cloudflare 差不多，還要維護容器映像檔，資料庫要改寫。
- **在 Cloudflare Containers 跑現有的 Go 執行檔**：磁碟不保留、隨時可能被停掉，SQLite 檔不能放在上面（[Containers FAQ](https://developers.cloudflare.com/containers/faq/)）。
- **獨立驗證工具也改成 TypeScript，程式庫只剩一種語言**：後端和獨立驗證工具會是同一份程式，錯會錯在一起。
- **證明在寫入紀錄的 Durable Object 裡驗**：少一次呼叫，但驗證的運算會佔住唯一的寫入者。Worker 裡的那條路用的是另外的物件，每一代有自己的幾個，不儲存任何東西。
- **衍生表一開始就另外放一份到 D1，頁面只讀 D1**：頁面被大量請求打垮時不影響寫入。沒有先做，因為題目、卡片現況、送出本來就直接打到寫入者，限流無論如何要做；多一個儲存和一段同步，換到的保護有限。

## Consequences

- **後端要能執行 Container。** 正式網站建樹時經 Durable Object 呼叫 Container，測試網站由 Worker 自己的 Durable Object 建。正式網站也改過去後，Container 只剩退路。驗證的 Container 已經是退路（[Cloudflare Containers](https://developers.cloudflare.com/containers/)）。
- **驗證和清冊鏡像各放在換得掉的介面後面。** Container 和 Go 的獨立驗證使用同一支 Rust 驗證指令，Worker 裡的那條路是改過的另一份（ADR-0030）；清冊的樹由 Go 的獨立實作重建並核對（ADR-0030）。
- **Worker 的排程負責抓清冊、存檔和驗章。** 先前在 Worker 裡用 Poseidon2 建樹時量到的排程限制和調整記在[第一次在 Cloudflare 上建樹](../../worker/docs/schedule.md#cloudflare-上第一次建樹)。
- **驗證失敗或驗證程式沒有給出結論時，不寫入紀錄。** 金鑰核對不過、讀金鑰出錯、wasm 中止或物件被停掉，都算沒有結論，不算證明不成立。 Worker 呼叫前的檢查照 `spec/proof-verification.md`。
- **紀錄規則有兩份實作**，Go 的在 `prooflog/`，TypeScript 的給後端和裝置用，兩份讀 `spec/vectors/` 同一份標準答案。規則要改時兩邊一起改。
- **紀錄檔寫滿就公開，不等每天。** 每天公布的是指紋檔的一行。ADR-0014 寫的「後端每次發布快照前自己完整重算」跟著改。完整獨立驗證在哪裡跑、多久一次，已經定在 ADR-0025（討論在[證明紀錄變大之後，每日快照怎麼獨立驗證](https://github.com/iamreal-tw/iamreal/issues/22)）。
- **現況不放記憶體。** Durable Object 閒置時會被移出記憶體，紀錄規則要的每張卡片的狀態存在它的 SQLite，寫入時只讀寫那一張卡片。存法已經定了：狀態自己一張表、一張卡片一列、和紀錄同一個交易寫入，結論在[紀錄規則要的每張卡片狀態怎麼存](https://github.com/iamreal-tw/iamreal/issues/9)；順帶改的規則是 ADR-0024。
- **讀取和寫入擠在同一個 Durable Object。** 大量請求打不同的網址時快取幫不上，Durable Object 忙不過來，頁面和過卡會一起失敗；已經寫入的紀錄不會掉。靠限流和查不到的結果也快取來擋；讀取量量出來撐不到尖峰，或真的被這樣打過，就把衍生表複製到 D1（ADR-0026 改成搬到 KV 還是 D1 到時候再定）。
- **儲存的位置不能固定在台灣。** 亞洲只有盡量的提示（[data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)）。放在上面的資料大多本來就公開；不公開的是還沒用掉的題目和連線紀錄（ADR-0022）。隱私權說明照實寫。
- **Go 的 `server/` 在 TypeScript 的後端逐案比對通過後刪掉。** 目錄 2026-11-19 定了，寫在 `CLAUDE.md` 的目錄表：TypeScript 的後端放 `worker/`，比對期間不和 Go 的 `server/` 同名；後端和裝置共用的 TypeScript（紀錄規則和其他照 `spec/` 寫的算法）放 `protocol/`，`worker/` 和 `web/` 都引用它、互不引用。`server/` 刪掉時，從目錄表拿掉那一列。
