# worker/：後端

**這個目錄讓人檢查的事：規則有照做。** 這裡是 Cloudflare 上的後端（ADR-0023），一個 Worker 專案。紀錄規則、場合字串這些算法在 [`protocol/`](../protocol)，這裡只引用它，不引用這個程式庫的其他目錄。

## 現在有什麼

還沒做完：清冊鏡像、過卡的四個介面（發題目、卡片現況、送出一筆、設定）、每一種訪客頁面、過卡的頁面有了，寫滿的紀錄檔會搬到 R2，證明紀錄每天換日公布一次；限流有了照 IP 的那一層、全站的總量上限和 Durable Object 撐不住時的 `busy`。Go 的舊後端 `server/` 逐案比對完，2026-11-22 刪掉了（[#74](https://github.com/iamreal-tw/iamreal/issues/74)）；它的每個測試檔的案例在這裡的哪一組測試，列在那張票的 PR 說明。

| 有 | 還沒有 |
|---|---|
| 清冊鏡像（[排程做什麼](#排程做什麼)）：每小時抓內政部的兩份廢止清冊，原始位元組存進 R2 的 `crl/<SHA-256>.crl`，驗章、建樹，寫清冊存檔的索引 `crl/index.jsonl`，寫清冊差異檔 `crl/patches/`。`crl/testdata/` 的每一案和 Go 的 `crl/` 比對過 | |
| 證明紀錄的 Durable Object：題目表、紀錄、卡片狀態表、證明紀錄的一列（[題目、卡片現況、設定](#題目卡片現況設定)、[送出一筆](#送出一筆)），和每把發證金鑰最新兩份可用清冊的樹根、編號、日期，以及每份第一次交來的時間 | |
| 限流（[限流](#限流)）：照 IP 的上限，題目、卡片現況、送出、送出水啦、選卡面、公開的讀取、使用統計、回饋、預覽卡面、島民證明的現況、頁面十一類分開算，IPv4 照單一位址、IPv6 照 /64，超過回 `429` 和 `Retry-After`，訪客頁面回一頁說明；全站的總量上限，只數開始過卡的那一次 `config?start`；Durable Object 撐不住時介面回 `503` `busy`、頁面回人太多的那一頁。第二層的 WAF 限流規則（整個 zone，照 IP 每 10 秒 100 次）開著，緊急時的挑戰頁做好、關著，2026-11-27 在測試網站設好、實際打過一次（[維護者的說明](#維護者的說明)，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 正式上線時挑戰頁的規則要加 `iamreal.tw`；資料網域多一個目錄時，WAF 的規則要加進排除；兩層的上限照量測再調（[#52](https://github.com/iamreal-tw/iamreal/issues/52)） |
| 收使用統計（[使用統計](#使用統計)，ADR-0032、ADR-0039）：`POST /api/v1/counts` 照 `spec/counts.md` 的表收，不合的整筆丟掉；收下的交給專門收使用統計的 Durable Object，每分鐘寫成不公開的儲存桶裡 `count-events/` 底下的一個檔，裡面沒有 IP，留 31 天；每分鐘的明細有上限；每小時公布最舊一檔的日期。送使用統計的客戶端有網頁版的過卡和訪客頁面（[頁面和檔案](#頁面和檔案)「訪客頁面送使用統計」）。加總（[使用統計的加總](#使用統計的加總)）：每天的、每月的、每張島民證明每月一筆、每月送出好幾張卡片的裝置，永久存在 `count-totals/`，裡面沒有 IP 和編號；每小時公布最早一天的加總的日期，外部檢查每小時讀它（[#435](https://github.com/iamreal-tw/iamreal/issues/435)，2026-11-27 打開）。維護者在自己的電腦上產生看數字的那一頁（[維護者看數字的那一頁](#維護者看數字的那一頁)） | 兩個 app 送使用統計（[#433](https://github.com/iamreal-tw/iamreal/issues/433)、[#434](https://github.com/iamreal-tw/iamreal/issues/434)）；島民證明的「下載 app」和商店的來源參數（[#457](https://github.com/iamreal-tw/iamreal/issues/457)）；這個物件一秒收得了多少還沒量；手機型號的加總（表上還沒有這個欄位） |
| 連線紀錄（[連線紀錄](#連線紀錄)）：被算了一次的送出一筆各記一個 R2 物件（請求編號、時間、結果、IP、國家代碼、網路業者的編號、過卡裝置編號；成功的加第幾筆，沒成功的加錯誤代碼和內文）；送出水啦不記，收下的水啦和沒收下的水啦都一樣；留 31 天，靠儲存桶的生命週期規則；每小時公布最舊一筆的日期，讓外面看得出規則有沒有在刪；外部檢查每小時讀它（[#53](https://github.com/iamreal-tw/iamreal/issues/53)，2026-11-27 打開）。其他的請求不記。維護者查詢的指令和收到查詢、刪除請求時的做法（[查連線紀錄](#查連線紀錄)） | 帶過卡裝置編號的客戶端現在只有網頁版，兩個 app 還沒有 |
| 收回饋（[回饋](#回饋)，ADR-0041）：`POST /api/v1/feedback` 收內文（4,000 字內）、選填的 email、裝置欄位和最多三張截圖（PNG 或 JPEG，每張 1 MiB 內，[#613](https://github.com/iamreal-tw/iamreal/issues/613)），存進不公開的儲存桶 `feedback/` 底下，一份一個物件、一張截圖一個物件，沒有 IP、不進連線紀錄；照 IP 的上限另算一類，全站每天存下的份數有上限；每小時公布最舊一份的日期。網頁的表單頁 `/feedback`，每一頁的頁尾連到它（[#610](https://github.com/iamreal-tw/iamreal/issues/610)）；截圖在瀏覽器裡重新存檔再送，EXIF 跟著拿掉，長邊縮到 2,000 像素。網頁版過卡停在錯誤時（暫停受理、人太多除外），「回報問題」連到表單頁；有請求編號時連到 `/feedback#<請求編號>`，表單頁把它填成內文的第一行，由送的人決定留不留（[#617](https://github.com/iamreal-tw/iamreal/issues/617)）。管理後台（[管理後台](#管理後台)）：在 `test-admin.iamreal.tw` 上，Worker 自己再驗一次 Access 的 JWT；維護者在這裡看回饋的清單和每一份的內容，標記處理狀態、記錄 issue 編號和是否已回覆，也可以提早刪除回饋（[#612](https://github.com/iamreal-tw/iamreal/issues/612)），看得到截圖（#613）；維護者電腦上的 AI 用 service token 讀回饋的文字、改處理狀態，不能看截圖，也不能提早刪除回饋（[#614](https://github.com/iamreal-tw/iamreal/issues/614)）；維護者也在這裡停止和恢復收過卡，每改一次，資料網域的公開檔多一行（[停止和恢復收過卡](#停止和恢復收過卡)，[#615](https://github.com/iamreal-tw/iamreal/issues/615)）。有新的回饋時，排程每小時最多寄一封通知信給維護者，信裡只寫是哪個網站、有幾份新的回饋，以及管理後台的連結（[回饋](#回饋)「通知信」，[#616](https://github.com/iamreal-tw/iamreal/issues/616)） | 兩個 app 的表單（ADR-0041，[#608](https://github.com/iamreal-tw/iamreal/issues/608) 的其他子票）；部署後確認 Gmail 收到第一封通知信（[回饋](#回饋)「通知信」）；儲存桶 `feedback/` 的 90 天生命週期規則由維護者設 |
| 收水啦（[收水啦](#收水啦)，ADR-0042，[#798](https://github.com/iamreal-tw/iamreal/issues/798)）：`POST /api/v1/likes` 收一張卡片對一張上架中的卡面喊的一聲水啦，不必有島民證明；同一張卡片可以再喊，也可以對別張卡面喊。水啦存在證明紀錄的 Durable Object 裡另一張表，不寫進證明紀錄，表裡沒有時間，也沒有不同卡片、不同卡面之間的先後；連線紀錄不記送出水啦的請求；照 IP 的上限另算一類；同一張卡片對同一張卡面一天收一聲（測試網站照設定）。**水啦紀錄每天公布**（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)，[#799](https://github.com/iamreal-tw/iamreal/issues/799)）：台灣時間換日後，把每張有水啦的卡面的水啦紀錄（照匿名編號排序）和數字檔寫到資料網域的 `likes/`；取卡面清單的介面回那一次公布的兩個數字；分類的順序和這兩個數字無關（[#899](https://github.com/iamreal-tw/iamreal/issues/899)）。原本收卡面票選的選票（[#754](https://github.com/iamreal-tw/iamreal/issues/754)）和每天的票數（[#755](https://github.com/iamreal-tw/iamreal/issues/755)）拿掉了 | 水啦頁、兩個 app 的喊水啦（#747 的其他子票） |
| API 的十四個介面：`POST /api/v1/challenges`、`POST /api/v1/card-state`、`POST /api/v1/records`、`POST /api/v1/likes`（[收水啦](#收水啦)）、`GET /api/v1/config`、`GET /api/v1/fingerprint`、`GET /api/v1/rebuild`、`POST /api/v1/counts`、`POST /api/v1/feedback`（[回饋](#回饋)）、`GET /api/v1/faces`、`POST /api/v1/face-preview`、`POST /api/v1/card-page`、`POST /api/v1/card-image`（[給客戶端的清單、預覽和現況](#給客戶端的清單預覽和現況)）、`POST /api/v1/card-face`（[選卡面](#選卡面)）；存著的規則版本和程式不同時、維護者停止收過卡時（[停止和恢復收過卡](#停止和恢復收過卡)），`challenges`、`records` 和 `likes` 回 `paused` | 限流見上面那一列 |
| 寫滿 1,000 筆的紀錄檔和它的雜湊清單搬到 R2，讀回來核對過才刪掉 Durable Object 裡的那 1,000 筆（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)） | |
| 每天台灣時間換日公布證明紀錄：還沒寫滿的最後一檔和它的雜湊清單、當天的卡片狀態檔、指紋檔多一行；那一行寫好之後另外寫當天的宣告總覽（`summary/<日期>.jsonl` 和固定網址的 `summary/latest.jsonl`，有日期的留 7 天，寫不成不擋那一行，`spec/declaration-summary.md`）（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。Go 的 `iamreal-verify` 用預設的讀法獨立驗證寫出來的整個資料網域，通過。測試網站第一次公布是 2026-11-21（空的證明紀錄），獨立驗證通過（[部署後要維護者做的](#每天換日公布證明紀錄)）；清空之後，2026-11-22 公布了維護者用真卡片過卡的那一筆，獨立驗證通過（[#71](https://github.com/iamreal-tw/iamreal/issues/71)） | |
| 驗證證明和 Poseidon2 的雜湊（[驗證證明](#驗證證明)），在本機的 workerd 裡逐案和原生的 `bb verify` 比對過；送出一筆時用它驗證 | |
| 每一種訪客頁面：首頁 `/`、島民證明 `/p/<短編號>`、查詢頁、「所有島民證明」頁、常見問題、如何驗證證明紀錄、用電腦和讀卡機要準備什麼、掛上去、複製按鈕的程式、使用統計的程式，過卡的頁面 `/proof`，和頁面用的衍生表（[頁面和檔案](#頁面和檔案)） | |
| app 網域 `test-app.iamreal.tw`（[app 網域](#app-網域)，ADR-0040）：照主機分流，送 `assetlinks.json`、`apple-app-site-association` 和沒裝 app 時的那一頁，兩個檔從環境設定產生；部署前的檢查核對它認的 app（[#530](https://github.com/iamreal-tw/iamreal/issues/530)） | 測試 app 的 Android 簽章金鑰（測試 app 還沒建在 Play Console，[#479](https://github.com/iamreal-tw/iamreal/issues/479)）；iPhone 的 TestFlight 連結（[#535](https://github.com/iamreal-tw/iamreal/issues/535)）；正式網站的 app 網域 `app.iamreal.tw`，上線時做 |
| 卡面的清單（[卡面的清單](#卡面的清單)，#687、[#723](https://github.com/iamreal-tw/iamreal/issues/723)）：清單存在自己的 Durable Object，維護者在管理後台上架圖檔的卡面（檢查格式、尺寸和字的對比）、下架、重新上架，在「分類和排列」改分類、「你的島民證明」那一排和預設的卡面；圖檔存在資料網域的 `faces/<SHA-256>.png`，每一次上架和下架在 `faces/index.jsonl` 加一行；島民證明頁和每一張島民證明的預覽圖畫得出圖檔的卡面；給客戶端的清單、預覽卡面和島民證明的現況三個介面（[給客戶端的清單、預覽和現況](#給客戶端的清單預覽和現況)，[#726](https://github.com/iamreal-tw/iamreal/issues/726)）。持卡人選卡面（[選卡面](#選卡面)，[#725](https://github.com/iamreal-tw/iamreal/issues/725)）：島民證明頁畫得出這張卡時（有 Threads 帳號），送出成功的回應帶一張許可，客戶端用它呼叫 `POST /api/v1/card-face` 選卡面；有簽許可的密鑰時許可是後端簽的、三個月內有效，沒有時 30 分鐘（[#901](https://github.com/iamreal-tw/iamreal/issues/901)） | 設計師後台對上架的呼叫（[#764](https://github.com/iamreal-tw/iamreal/issues/764)）；頁面上的圖是 PNG，偏大（[圖檔的卡面量到的](#圖檔的卡面量到的)）；第一批十張還沒有上架 |
| 測試專用的建置和測試的工具；本機用真卡片過卡的指令（[在本機用真卡片過卡](#在本機用真卡片過卡)） | |
| 設計師後台不在這裡：它是另一個 Worker（[`studio/`](../studio)，[#767](https://github.com/iamreal-tw/iamreal/issues/767)），有自己的設定檔、儲存、寄信綁定和部署。這個 Worker 的設定檔沒有它的任何綁定，它的路徑在這個 Worker 的三個網域上都不存在（`studio/test/config.test.ts`、`studio/test/apart.test.ts`） | 設計師後台問「這張卡面有哪些島民證明在用」的介面（[#772](https://github.com/iamreal-tw/iamreal/issues/772)） |
| 部署測試環境的指令。2026-11-19 用它第一次部署到 `test.iamreal.tw`（[第一次部署量到的](#第一次部署量到的)） | 推版本標籤時部署正式環境的工作流程 |
| 合併到 `main` 時部署測試環境的工作流程（[從 GitHub Actions 部署](#從-github-actions-部署)） | |
| 清空測試的證明紀錄的步驟（[清空測試的證明紀錄](#清空測試的證明紀錄)），在本機照著做過；部署之後不插卡的檢查（[部署之後不插卡的檢查](#部署之後不插卡的檢查)）；維護者手動設的東西的清單（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)）。2026-11-21 在測試網站上清空過一次（[#37](https://github.com/iamreal-tw/iamreal/issues/37)） | |

## 單獨執行

需要 Node 22 和 pnpm。不需要 Cloudflare 的帳號。有些測試另外要 Go：和原生 `bb` 逐案比對（`test/compare.test.ts`，另要 `IAMREAL_BB`，見「和原生的 `bb verify` 逐案比對」），`test/workflows.test.ts` 裡檢查 `web/` 瀏覽器測試的 `paths` 清單的那一項（`.github/README.md`），紀錄規則跟 Go 的 `prooflog/` 逐筆比對（`test/sequence.test.ts`，見「紀錄規則和 Go 的 `prooflog/` 逐筆比對」），和 Go 的 `iamreal-verify` 讀 Worker 寫出來的紀錄目錄（`test/proof-log-files.test.ts`，見「寫滿的紀錄檔搬到 R2」）。第一項沒設 `IAMREAL_BB` 時跳過；後三項沒有 `go` 時跳過，但設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗（GitHub Actions 會設 `CI`），這樣 CI 上不會悄悄跳過。在程式庫的根目錄 `pnpm install`，然後在這個目錄：

```sh
pnpm dev         # 在本機的 workerd 啟動 Worker
pnpm test        # 測試
pnpm typecheck   # 型別檢查
```

`pnpm dev` 啟動的是測試專用的建置，旁邊有一個假的內政部（本機的伺服器），所以不會對內政部送請求。它印出 Worker 的網址；按 Enter 跑一次排程，印出排程寫的紀錄和 R2 的模擬裡的檔案。R2 的模擬每次啟動都是空的。

## 在本機用真卡片過卡

```sh
pnpm local                       # 可加 --port 8080、--data <目錄>
```

要讀卡機和內政部的元件（`http://localhost:61161`）；不要 Cloudflare 的帳號、`go`、`bb`。[`scripts/local.ts`](scripts/local.ts) 依序：

1. 通用參數不在就下載（`web/scripts/fetch-crs.mjs`）
2. 建置本機用真卡片的頁面（`web/` 的 `vite build --mode localcard`，`web/README.md`「三種用真元件的建置」）：內政部的發證金鑰、真的元件，簽測試的證明紀錄的場合字串
3. 在本機的 workerd 啟動 Worker：部署的那一份程式（內政部的發證金鑰和清冊網址、Worker 裡的驗證器），`wrangler.jsonc` 的測試環境的設定，所以是測試的證明紀錄。入口是 [`local-build/index.ts`](local-build/index.ts)：部署的 Worker 前面多一件事，`GET`、`HEAD` 的 `/crl/…`、`/proof-log/…` 從儲存桶送出檔案。Cloudflare 上那是資料網域做的事，Worker 沒有這條路（ADR-0027）；本機沒有資料網域，這個建置的頁面從自己的網域拿清冊存檔。部署的建置不含這個入口（`test/bundle.test.ts`）
4. 跑一次清冊鏡像，抓內政部真的 G2、G3 清冊。之後不會自己再跑：要新的清冊就重新啟動
5. 跑[部署之後不插卡的檢查](#部署之後不插卡的檢查)（`local`：資料網域是網站自己的網域，不看 CORS 和每天的公布），印出幾項過了

頁面在 `http://localhost:8080/proof`，首頁和其他訪客的頁面在 `http://localhost:8080/`。按 Ctrl-C 停止。證明紀錄（Durable Object）、儲存桶、頁面在 `local/`（不進版控）；刪掉這個目錄就從空的證明紀錄重來。證明紀錄在指令開著的時候跨過台灣的午夜才公布。Go 的舊後端用的 `web/local/` 不讀也不寫。

對外的連線只有下載通用參數（缺的時候）和清冊鏡像抓內政部的兩份清冊；啟動時不對元件送任何請求，也不開瀏覽器。

## 卡面工作台

```sh
pnpm face-bench --dir <候選圖的目錄>   # 可加 --port 61880
```

挑卡面用的本機工具（[`scripts/face-bench.ts`](scripts/face-bench.ts)）。畫圖工具產生的圖還不是卡面：卡上有名稱、第幾張、日期、那一句和帳號，圖要排上這些字才看得出能不能用。工作台把目錄裡每一張 PNG 排成網站會畫的那張卡，用的是網站自己的程式：

| 看到的 | 用什麼畫 |
|---|---|
| 卡、沒有字的小卡 | `proofCard`、`cardFace`（`src/pages/proof-card.ts`）和網站的樣式表 `site/pages.css` |
| 連結預覽圖 | `cardImagePng`（`src/pages/card-image.ts`），後端實際畫的那一張 |
| 字讀不讀得到 | `faceContrast`（`src/face-check.ts`），上架時跑的同一個檢查：六塊字各自最低的對比，墨色字和白色字都量 |

- `/` 是比較牆：每一張候選圖一張卡，下面是 220 寬和 58 寬沒有字的小卡（只畫卡面的一塊，和網站相同）；可以換四種長度的帳號
- `/one?f=<檔名>` 是一張候選圖：幾種大小的卡、四種帳號、連結預覽圖、對比的表
- 圖不是卡的比例時，取中間裁成卡的比例。圖旁邊可以放 `<檔名>.json` 指定 `{"ink": "dark" 或 "light", "shade": true 或 false}`；沒有的話，字用對比比較高的那一種顏色，白色字加字後面的漸層（墨色字沒有漸層，`shade` 對它沒有作用）
- 只聽 `127.0.0.1`，不在部署的 Worker 裡，不寫任何檔案，不碰儲存桶和卡面清單。上架照舊走管理後台（[卡面的清單](#卡面的清單)）
- 候選圖不放進這個程式庫

測試在 [`test/face-bench.test.ts`](test/face-bench.test.ts)。

## 題目、卡片現況、設定

介面的格式在 [`docs/api/card-proof.md`](../docs/api/card-proof.md)。這一節寫這個後端怎麼做。程式在 [`src/api.ts`](src/api.ts)、[`src/proof-log.ts`](src/proof-log.ts)、[`src/card-table.ts`](src/card-table.ts)、[`src/json.ts`](src/json.ts)；測試在 [`test/api.test.ts`](test/api.test.ts)，案例是從 Go 舊後端的 `api_test.go` 搬過來的。

### `/api/` 底下每個回應

- 都帶 `X-Content-Type-Options: nosniff` 和 `X-Request-Id`（8 個隨機位元組的十六進位）。不設 cookie，不送 CORS 標頭。收使用統計的那一個（[使用統計](#使用統計)）回 `204`，沒有內容，也就沒有 `Content-Type`；預覽卡面的那一個回 PNG（[給客戶端的清單、預覽和現況](#給客戶端的清單預覽和現況)）；其他的都是 JSON。
- 都帶 `Cache-Control: no-store`，所以每個回應的 `X-Request-Id` 都是自己的。只有卡面的清單答得出來時（`200`）帶 `public, max-age=300`：每個人收到的都相同，快取會連同它的請求編號一起留著。
- 不是介面的路徑回 `404` `not_found`；方法不對回 `405` `method_not_allowed`，帶 `Allow`。
- **後端只替一種請求存連線紀錄**（ADR-0022，[連線紀錄](#連線紀錄)）：帶著後端發過的題目、被算了一次的送出一筆。其他的請求後端不寫任何東西。後端自己出錯（回 `500` `internal`）時另外寫一行，只在即時的輸出看得到，沒有開保存：

  ```
  {"event":"internal_error","id":"<請求編號>","endpoint":"/api/v1/challenges","where":"proof_log","error":"Error"}
  ```

  `endpoint` 只會是介面自己的路徑，`error` 是例外的類別名稱，`where` 是程式裡寫死的值之一（全部列在 `src/api.ts` 的 `Where`），常見的是下面幾個：

  | `where` | 意思 |
  |---|---|
  | `settings` | 設定不對：`PROOF_LOG_KIND` 不是 `test` 也不是 `production`，或它和 `PROOF_LOG_OBJECT_NAME` 對不上（見[證明紀錄和物件的名稱要對得上](#證明紀錄和物件的名稱要對得上)） |
  | `schema` | 證明紀錄的 Durable Object 裡的表是另一版建的（見[兩個版本號](#兩個版本號)） |
  | `proof_log` | Durable Object 裡其他的錯，包括存著的卡片狀態壞了（見[讀卡片狀態時的檢查](#讀卡片狀態時的檢查)） |
  | `faces` | 卡面的清單的 Durable Object 或卡面的圖讀不到（[給客戶端的清單、預覽和現況](#給客戶端的清單預覽和現況)） |
  | `handler` | 其他地方 |

  例外的訊息不寫：訊息可能引用請求的內容。這一行沒有題目、匿名編號、帳號、對方的位址。
- 介面會讀的請求內容最多 64 KB（65,536 個位元組），超過就是 `malformed`，多的部分不讀。`challenges` 不讀內容，送什麼、多長都不看。巢狀超過 16 層的 JSON 也是 `malformed`。
- 讀 JSON 用自己寫的讀法（`src/json.ts`）：`JSON.parse` 遇到重複的鍵會留下後面那個而不報錯，這裡重複的鍵一律拒絕（ADR-0014）。多一個鍵、少一個鍵、鍵的大小寫不同、值不是字串、物件後面還有東西、不是 UTF-8、開頭有位元組順序記號，都是 `malformed`。

### 五個介面

| 介面 | 誰回答 | 做法 |
|---|---|---|
| `POST /api/v1/challenges` | Durable Object | 日期是發出那一刻的台灣日期，加 16 個隨機位元組；先存進題目表再回。請求的內容不讀。存著的規則版本和程式的不同時不發，回 `503` `paused` |
| `POST /api/v1/records` | Worker 和 Durable Object 各兩段 | 見[送出一筆](#送出一筆) |
| `POST /api/v1/card-state` | Worker 檢查格式，Durable Object 讀卡片狀態表 | 場合字串不是這份證明紀錄的、匿名編號不是它唯一的寫法，都是 `malformed`，不問 Durable Object。平台表的每個平台一項；存著的狀態沒有某個平台的名額時，那一項是沒用過的名額。回應沒有 `head` |
| `GET /api/v1/config` | Worker 自己 | `crl_max_age_days` 是 3；`platforms` 是這份證明紀錄的平台表；`min_app` 是這份證明紀錄的最低版本 |
| `POST /api/v1/counts` | Worker 檢查，收使用統計的 Durable Object 收 | 見[使用統計](#使用統計)。不問證明紀錄的 Durable Object |
| `GET /api/v1/fingerprint` | Durable Object | 最近一次公布的那一行：`date`、`count`、`fingerprint`。回的是物件記著自己已經寫進指紋檔、讀回核對過的最後一行，不去讀儲存桶（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。還沒公布過時 `date` 是 `null`、`count` 是 0、`fingerprint` 是 64 個 0。`paused` 時照常回答。舊後端叫 `head` 的那個介面，Worker 沒有 |

**平台表**寫在 [`protocol/src/platforms.ts`](../protocol/src/platforms.ts)，照證明紀錄分兩張，內容和 `spec/scope.md` 的表一字不差（`protocol/` 的測試拿規格的 Markdown 核對）。後端只從 [`src/settings.ts`](src/settings.ts) 的 `proofLogSettingsOf` 一個地方取得它：`config` 送給裝置的、`card-state` 列的、檢查存著的卡片狀態用的是同一張。這個環境用哪一份證明紀錄，是設定 `PROOF_LOG_KIND`（見[設定檔](#設定檔)）；設定只說是哪一份，表的內容不在設定裡。

**最低版本**（`min_app`，`spec/min-app.md`、ADR-0035）寫在 [`src/min-app.ts`](src/min-app.ts)，正式的證明紀錄和測試的證明紀錄各一組，同樣照 `PROOF_LOG_KIND` 選，從 `proofLogSettingsOf` 取得。現在兩組的 `build` 都是最小的 1，不擋任何一版 app。調高時改這個檔和 `test/api.test.ts` 裡逐字比對的 `config`，一次一個 PR，說明裡寫理由。後端收證明時不看 app 的版本；`test/api.test.ts` 確認兩份證明紀錄送出的值兩個 app 都讀得懂（`protocol/src/min-app.ts`）。

**教操作的示範**（`design/motion/`，[#369](https://github.com/iamreal-tw/iamreal/issues/369)）的算法寫在 [`src/teaching-animation.ts`](src/teaching-animation.ts)：給時間表、平台和秒數，算出那一刻的狀態。後端自己不執行它；它是網站的播放程式（`site/demo.js`）帶到瀏覽器的那一份，所以不引用任何檔。`test/teaching-animation.test.ts` 檢查兩份時間表自己說得通，並拿 `spec/vectors/teaching-animation.json` 的每一個答案比對。答案由 `test/generate/teaching-animation.ts` 寫出（在這個目錄跑 `node --experimental-strip-types test/generate/teaching-animation.ts`）：每一個答案手寫在裡面，寫檔前用 `src/teaching-animation.ts` 算一次，有一個不同就不寫。

### 證明紀錄和物件的名稱要對得上

**命名規則：測試的證明紀錄的 Durable Object 名稱（`PROOF_LOG_OBJECT_NAME`）一律以 `test-` 開頭；正式的證明紀錄的不可以以 `test-` 開頭。** 所以從名稱就看得出一個物件裡是哪一份證明紀錄，設定錯了有兩層擋：

| | 擋什麼 | 怎麼擋 |
|---|---|---|
| 合併之前 | 經過 PR 的設定錯誤 | [`test/environments.test.ts`](test/environments.test.ts) 用 wrangler 的讀法讀 `wrangler.jsonc`：`test` 環境的 `PROOF_LOG_KIND` 必須是 `test`、`PROOF_LOG_OBJECT_NAME` 必須以 `test-` 開頭、R2 的儲存桶必須是 `iamreal-test-data`。PR 的檢查會跑它。之後加正式環境時，這個測試要加對應的一段 |
| 執行時 | 不經過 PR 的：從本機用改過的設定檔部署 | 後端取得設定的那一處（`src/settings.ts` 的 `proofLogSettingsOf`）每次都檢查 `PROOF_LOG_KIND` 合法、而且和 `PROOF_LOG_OBJECT_NAME` 相符：`test` 配 `test-` 開頭的名稱，`production` 配不是 `test-` 開頭的名稱 |

執行時不符的話：

- 五個介面（`challenges`、`card-state`、`records`、`config`、`fingerprint`）一律回 `500`，寫一行 `where` 是 `settings` 的紀錄。每個介面都是先讀設定才做別的事。
- Worker 不去問 Durable Object。Durable Object 自己啟動時也讀同一處，設定不對就不啟動，不建表、不讀不寫。
- 設定改對之後照常，物件裡原有的東西都還在。

之後的介面（頁面）只要經過 `proofLogSettingsOf` 取得設定，就有同樣的檢查。

### 讀卡片狀態時的檢查

`src/card-table.ts` 的 `readCard` 讀出一列之後，照 `spec/record-rules.md`「State」和這份證明紀錄的平台表檢查，不合就丟例外，`card-state` 回 `500`；壞掉的狀態不交給任何人：

- `last_card_proof` 是日期；`proofs_on_last_date` 至少是 1（不設上限：一天幾筆是後端的設定，寫入那時的上限可能和現在不同）；`last_seq` 至少是 1
- 每個名額的平台在平台表裡
- `switch_count` 是 0 到 5；名額的各項彼此說得通，也和上次過卡日說得通（`protocol/` 的 `possibleSlot`：例如 `current` 有值時等於 `last_declared`、有帳號就有上次過卡日）
- `current` 和 `last_declared` 合那個平台的帳號格式

5 這個上限用的是 `protocol/src/record-rules.ts` 的常數。`writeCard` 寫入時不做這些檢查：它寫的是規則的函式交出來的狀態。

### Durable Object 裡存的

建表的程式在 `src/proof-log.ts` 的 `TABLES` 和 `src/card-table.ts` 的 `CARD_TABLE`，物件每次啟動時執行（`CREATE TABLE IF NOT EXISTS`）。

| 表 | 一列是什麼 | 欄位 |
|---|---|---|
| `challenges` | 一個發出、還沒過期的題目 | `challenge`、`issued_ms`（發出的時間）、`submissions`（送出的次數）、`accepted`（是否已接受） |
| `records` | 一筆還沒搬到 R2 的紀錄：還沒寫滿的最後一檔的每一筆，和寫滿了、還沒搬完的那一檔 | `seq`、`line`（它在紀錄檔裡的那一行，含結尾的換行；照序號接起來就是紀錄檔）、`record_hash`、`fingerprint`（加上這一筆之後的指紋） |
| `published` | 指紋檔的一行：證明紀錄公布過的一天 | `date`（台灣日期）、`count`（那一刻的筆數）、`fingerprint`（那一刻的指紋）、`in_bucket`（這一行是不是已經在儲存桶的指紋檔裡） |
| `first_day` | 只有一列：證明紀錄從哪一天之後開始公布 | `date`（物件第一次用會公布的程式啟動那一天的台灣日期） |
| `rebuild_state` | 只有一列：上一次從證明紀錄重建是哪一次、做到哪裡（[從證明紀錄重建](#從證明紀錄重建)） | `token`（維護者取的名稱）、`status`（`running`、`swapped`、`refused`）、`source`（從物件自己記的讀，還是只從儲存桶讀）、`records` 和 `fingerprint`（做到第幾筆、那時的指紋）、`published_count`、`published_fingerprint`、`published_date`（要對上的那一行）、`reason`（沒換的原因）。重建進行中另有一組 `rebuild_` 開頭的暫存表，做完就刪 |
| `full_files` | 一個已經搬到 R2 的寫滿的紀錄檔 | `records_before`（這一檔之前的筆數，就是檔名裡的數字）、`fingerprint_after`（這一檔結尾的指紋）、`file_sha256`（寫進 R2、讀回來核對過的那一檔的 SHA-256） |
| `cards` | 一張有過有效紀錄的卡片 | `scope_string`、`scoped_id`、`last_card_proof`、`proofs_on_last_date`、`slots`、`last_seq`（這張卡片最後一筆有效紀錄的序號） |
| `cards_copy` | 公布途中才有：卡片狀態表在公布那一刻的複本，欄位和 `cards` 相同 | 同 `cards` |
| `newest_crls` | 一把發證金鑰最新兩份可用清冊的其中一份，照鏡像上一次交來的（[排程做什麼](#排程做什麼)第三步） | `issuer`、`place`（0 是最新的）、`root`、`crl_number`、`crl_date` |
| `crl_arrivals` | 一份清冊第一次交給物件的時間 | `issuer`、`crl_number`、`root`、`first_ms` |
| `likes` | 一張卡片對一張卡面喊的一聲水啦（[收水啦](#收水啦)）。不是證明紀錄的一部分 | `scope_string`（那張卡面的水啦場合字串）、`scoped_id`（卡片在這個水啦場合的匿名編號）、`n`（這個匿名編號在這個水啦場合的第幾聲，從 1 起）、`date`（題目的日期，從那一行讀出來的）、`line`（它在水啦紀錄裡的那一行，含結尾的換行） |
| `like_counts` | 上一次公布時一份水啦紀錄的數字（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)） | `scope_string`（水啦場合字串）、`likes`（行數）、`cards`（喊過的卡片數）、`recent`（最近 30 天內喊過的卡片數）、`files`（它的每個檔的檔名和 SHA-256，JSON 陣列） |
| `like_publication` | 水啦紀錄公布到哪裡，只有一列 | `published`（上一次公布成功的日期）、`moment`（已經開始、還沒成功的那一次的日期）、`in_bucket`（儲存桶裡的 `likes.json` 的 SHA-256）、`writing`（正要寫的那一份的 SHA-256）；沒有的是空值 |
| `likes_waiting` | 那一次公布開始之後收下的水啦，等下一個日期。沒有已經開始、還沒成功的公布時是空的 | `scope_string`、`scoped_id`、`n`（`likes` 的鍵） |
| `challenge_uses` | 一個送出過、還沒刪掉的題目第一次送出時當什麼用（[收水啦](#收水啦)） | `challenge`、`use`（`record` 或 `like`）。題目刪掉時跟著刪 |
| `proof_log` | 整份證明紀錄，只有一列 | `count`（筆數）、`fingerprint`（指紋）、`latest_valid_date`（證明紀錄裡最晚的有效日期）、`rules_version`（卡片狀態是照哪一版規則算的）、`schema_version`（這些表是照哪一版建的） |

- `cards` 的欄位就是 `spec/record-rules.md`「State」的項目，加上 `last_seq` 和 `proofs_on_last_date`（這張卡片日期是 `last_card_proof` 的有效紀錄有幾筆）。後者不是紀錄規則的狀態，是後端自己的上限要讀的（[送出一筆](#送出一筆)的 `daily_limit`），卡片狀態檔不寫它；放在同一列，是因為它和規則的狀態在同一個交易裡跟著每一筆有效紀錄改。`slots` 是一個 JSON 物件，鍵是平台代號，每個值恰好是 `current`、`last_declared`、`switch_count`，名稱和寫法跟 `card-state` 回應的 `platforms` 相同。只存事實（更換過幾次），不存結論（還能不能換）。沒有有效紀錄的卡片沒有列。
- 這張表只放紀錄規則的狀態，和頁面用的衍生表（`view_` 開頭的五張，見[頁面用的衍生表](#頁面用的衍生表)）分開：衍生表可以整份重建，規則的狀態錯了會收下拿不掉的紀錄。
- `records` 是送出一筆（[#67](https://github.com/iamreal-tw/iamreal/issues/67)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上這張表。`fingerprint` 每一筆都存，切檔時最後一筆的那個值記進 `full_files`，下一檔的雜湊清單第一行就是它（`spec/record.md`「Record hash lists」），不必從頭重算。
- `full_files` 是搬檔（[#149](https://github.com/iamreal-tw/iamreal/issues/149)）加的新表，表的版本也沒有變。一檔的 1,000 筆從 `records` 刪掉和這張表多一列是同一個交易，所以每一筆紀錄不是還在 `records`，就是它那一檔列在這裡（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）。列是連續的：`records_before` 是 0、1000、2000……，`records` 的第一筆緊接在最後一列那一檔之後。
- `published` 和 `first_day` 是每天公布（[#70](https://github.com/iamreal-tw/iamreal/issues/70)）加的新表，表的版本沒有變。`published` 的列寫了就不改、不刪：一個日期的那一行不會變。它是指紋檔的正本，儲存桶裡的檔每次整個從它寫出來，寫之前先看儲存桶現有的是不是它的開頭（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。
- `cards_copy` 是換日公布寫卡片狀態檔用的（[#183](https://github.com/iamreal-tw/iamreal/issues/183)），不是一直在的表：公布那一刻建、公布結束就刪，表的版本沒有變（[每天換日公布證明紀錄](#每天換日公布證明紀錄)「同一刻」）。除了公布，沒有程式讀它。
- `retries` 是失敗後等多久再試（[#181](https://github.com/iamreal-tw/iamreal/issues/181)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上一張空表，等於沒有失敗過。一件定時工作（重建衍生表、搬檔、每天公布、宣告總覽、公布水啦紀錄、從證明紀錄重建）上一次失敗時有一列：連續失敗了幾次、下一次什麼時候試；成功就刪掉那一列（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。
- `crl_arrivals` 是後端收第二新的樹根加時限（[#543](https://github.com/iamreal-tw/iamreal/issues/543)）加的新表，表的版本沒有變。列寫了就不改：同一份清冊再交一次，時間不變。不在最新兩份裡、而且是 7 天前交來的列刪掉；7 天比任何一份清冊能當最新的時間都長（清冊日期加 3 天），所以換回比較舊的兩份時，還找得到它們第一次的時間。在它之前建的物件下一次啟動時補上這張表，存著的最新兩份都當作那一刻才交來：升級那一刻正在進行的過卡，照樣收第二新的樹根。
- `summary_written` 是宣告總覽（[#665](https://github.com/iamreal-tw/iamreal/issues/665)）加的新表，表的版本沒有變。只有一列：最新寫過宣告總覽的那一行的日期。在它之前建的物件下一次啟動時補上一張空表，等於還沒寫過，接著就寫最新那一行的宣告總覽（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。
- `likes` 是收水啦（[#798](https://github.com/iamreal-tw/iamreal/issues/798)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上一張空表。列寫了就不改、不刪。表裡有什麼、沒有什麼，見[收水啦](#收水啦)「存什麼」。
- `like_counts`、`like_publication`、`likes_waiting` 是每天公布水啦紀錄（[#799](https://github.com/iamreal-tw/iamreal/issues/799)）加的新表，表的版本沒有變；在它之前建的物件下一次啟動時補上，等於還沒公布過，接著的第一次 alarm 就公布。`like_counts` 在 `likes.json` 寫成之後、同一個交易裡整個換掉，別的地方不寫它。
- 卡面票選的三張表 `ballots`、`ballot_counts`、`ballots_counted`（[#754](https://github.com/iamreal-tw/iamreal/issues/754)、[#755](https://github.com/iamreal-tw/iamreal/issues/755)）拿掉了：票選沒有在正式網站上線就換成水啦（ADR-0042）。有這三張表的物件下一次啟動時把它們刪掉，測試網站收過的選票跟著刪除（`src/like-table.ts` 的 `RETIRED_BALLOT_TABLES`）。刪掉的是物件現在的儲存；Durable Object 的儲存可以還原到過去 30 天內的時間點，那段時間內仍然還原得出來。`challenge_uses` 裡 `use` 是 `ballot` 的列是那時候留下的，那個題目不能當紀錄用，也不能當水啦用，題目過期之後，下一次刪過期題目的工作執行時跟著刪。
- `rules_version` 在物件第一次啟動時記下當時程式的版本號；和程式的不同時不收過卡（見下面）。

### 兩個版本號

`proof_log` 那一列記著兩個版本號，都是物件第一次啟動時寫入當時程式的常數。那一列用 `INSERT OR IGNORE` 建，已經有了就不動：沒有任何程式會把存著的版本號改成新的。

| | 規則的版本 `rules_version` | 表的版本 `schema_version` |
|---|---|---|
| 程式裡的常數 | `protocol/` 的 `RULES_VERSION` | `src/proof-log.ts` 的 `SCHEMA_VERSION`，現在是 1 |
| 什麼時候加一號 | 紀錄規則改了、存著的卡片狀態因此失效（`spec/record-rules.md`「The version number」） | **改到任何一張已經存在的表**：加欄位、拿掉欄位、欄位的意思變了、改主鍵。只是多一張新的表、多一個索引不用加：建表的程式會在沒有它們的物件上補上 |
| 存著的和程式的不同時 | 不收過卡：`challenges`、`records` 和 `likes` 回 `503` `paused`，不發題目、不計次、不寫入；`card-state` 和 `config` 照常。`records` 的請求本身讀不懂時（`malformed`、`scope`、`platform`）仍然先回那個代碼，那一段不問 Durable Object。這不是後端出錯，不寫那一行紀錄 | Durable Object 的每個方法都不讀不寫，丟錯誤；`challenges`、`card-state`、`records`、`likes` 回 `500`，那一行紀錄的 `where` 是 `schema`；`GET /api/v1/faces` 也回 `500`，因為水啦的數字存在這個物件裡。alarm 響了也什麼都不做 |
| 怎麼處理 | 重建狀態（[#51](https://github.com/iamreal-tw/iamreal/issues/51)） | 現在沒有搬移表的程式。處理的方法是清空測試的證明紀錄（[清空測試的證明紀錄](#清空測試的證明紀錄)）。真正的搬移留給 [#118](https://github.com/iamreal-tw/iamreal/issues/118)，封閉試用之前定 |

兩件事不共用代碼：`paused` 是規則的版本，`schema` 是表的版本。

表的版本為什麼要擋：表是用 `CREATE TABLE IF NOT EXISTS` 建的，已經存在的表不會跟著程式變，新的程式會照新的欄位去讀舊的表。

`config` 由 Worker 自己回答、不問 Durable Object，所以表的版本不同時它照常回 `200`；不是介面的路徑（`404`）、方法不對（`405`）也照常。

### 過期的題目怎麼刪

題目發出後不到 10 分鐘可以用；剛好 10 分鐘就是過期。Durable Object 用自己的 alarm 刪。

一個 Durable Object 同一時間只能排一個 alarm，再呼叫 `setAlarm` 會蓋掉原來的（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)：「Each Durable Object is able to schedule a single alarm at a time by calling `setAlarm()`」「If you call `setAlarm` when there is already one scheduled, it will override the existing alarm」，2026-11-20 讀的）。所以定時的工作不各自設 alarm，而是照同一個形狀寫（`src/proof-log.ts` 的 `TimedWork`）：

- 每一件工作回答兩件事：自己下一次什麼時候到期（沒事可做就說沒有）、到期時做什麼。它不知道別的工作。
- 物件的 alarm 不晚於所有工作裡最早到期的那一個；都沒事可做就沒有 alarm。任何一件工作的到期時間可能變了（例如發了一個題目），就看一次要不要重設（`setAlarmForTimedWork`）。
- **已經有一個不晚於要設的時間的 alarm 時，不重設。** 每次設都至少設在 1 秒後（免得一件一直到期的工作讓 alarm 空轉），而每發一個題目就會看一次：如果每次都重設，題目發得比一秒一個密的時候，alarm 會一直被往後推、永遠不響，到期的工作（搬檔、之後的換日）就一直不做。留下來的 alarm 可能比需要的早（例如到期時間後來往後了），那一次響了沒有工作到期，再設成對的時間，只是多醒一次。響過的那個 alarm 在它的處理函式執行時已經不算設著（同一頁：「If `getAlarm` is called while an `alarm` is already running, it returns `null` unless `setAlarm` has also been called since the alarm handler started running」），而處理函式最後一定會看一次要不要設，所以處理函式結束時，一定留著一個不晚於需要的 alarm：最後那一次設的，或處理函式執行途中設的、更早的一個（例如等 R2 的時候有人來拿題目）。alarm 自己響、之後沒有任何請求時下一個 alarm 有設好，測試看過（`test/api.test.ts`）。
- alarm 響的時候，到期的工作各做一次，沒到期的不做，然後重設。

現在有八件，alarm 響的時候照這個順序一件做完再做下一件：

- 刪過期的題目，到期時間是最舊那個題目發出後 10 分鐘。所以題目表裡只有最近 10 分鐘左右發的題目。
- 刪過期的選卡面許可（[選卡面](#選卡面)）：最早到期的那一張許可到期時到期；沒有許可就沒有這件事。只有沒簽章的許可有這件事：簽過的許可後端不保存，沒有東西要刪。
- 從證明紀錄重建（[從證明紀錄重建](#從證明紀錄重建)）：重建進行中，或重建完還沒寫好那一天的卡片狀態檔時到期；失敗時，等一段時間才到期。
- 衍生表重建失敗之後再試一次（[頁面用的衍生表](#頁面用的衍生表)）：失敗後等一段時間到期（下面「失敗後多久再試」）；沒有失敗過就沒有這件事。
- 把寫滿的紀錄檔搬到 R2（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）：物件裡有寫滿的檔就到期；搬不成時，等一段時間才到期。
- 每天公布證明紀錄（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）：上一次公布的日期的隔天，台灣時間零點到期；公布不成時，等一段時間才到期。`paused` 和重建進行中時沒有這件事。
- 寫宣告總覽（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）：指紋檔最新的一行已經在儲存桶裡、還沒寫它的宣告總覽時到期；寫不成時，等一段時間才到期。`paused` 和重建進行中時沒有這件事。
- 每天公布水啦紀錄（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)）：上一次公布的日期的隔天，台灣時間零點到期；公布失敗時，等一段時間才到期。`paused` 和重建進行中時照樣做。

每天公布永遠有下一次，所以物件啟動過之後通常一直有 alarm，通常最晚是下一個台灣午夜（公布失敗之後等重試時，會晚於午夜，最多晚 1 小時）。`paused` 時不公布證明紀錄，但照樣每天公布水啦紀錄，所以還是有 alarm。兩種時候沒有：表的版本和程式不同時物件什麼都不做，也不設 alarm；清空測試的證明紀錄之後被換掉的那個物件不做任何定時的工作，啟動時就把 alarm 刪掉（[清空測試的證明紀錄](#清空測試的證明紀錄)）。物件啟動時（建構子跑完之後）自己設一次 alarm，不等有人來拿題目；之後每一次 alarm 響完都會設下一個。物件平常不會整天沒人叫醒：清冊鏡像每小時把最新的清冊交給它一次（[排程做什麼](#排程做什麼)）。

一件工作占著 alarm 不會讓別的晚做，一件工作失敗也不會讓排在它後面的不做，題目每 300 毫秒發一個時到期的工作照樣在幾秒內做：測試用測試專用的建置多塞一件假的工作來確認（`test/api.test.ts`），搬檔本身也測一次（`test/proof-log-files.test.ts`）。過期的題目有沒有被刪，從介面看不出來（過期的題目不管刪了沒有都是不認得），所以這一點是用那件假的工作確認的。

**失敗後多久再試**（`src/proof-log.ts` 的 `Retries`）。重建衍生表、搬檔、每天公布、宣告總覽、公布水啦紀錄、從證明紀錄重建這六件，失敗後等的時間照同一個規則，各算各的：第一次失敗等 1 分鐘，之後每連續再失敗一次，等的時間加倍，到那一件的上限為止，一直試下去，不停下來等人。成功一次，下一次失敗又從 1 分鐘算起。

| 工作 | 上限 | 連續失敗時等的時間 | 從第一次失敗算起，嘗試在第幾分鐘 | 要有人處理的失敗，一天最多試幾次 |
|---|---|---|---|---|
| 搬檔、每天公布、宣告總覽、公布水啦紀錄、從證明紀錄重建 | 1 小時 | 1、2、4、8、16、32 分鐘，然後每次 1 小時 | 1、3、7、15、31、63，之後每小時 | 約 24 次 |
| 重建衍生表 | 5 分鐘 | 1、2、4 分鐘，然後每次 5 分鐘 | 1、3、7、12，之後每 5 分鐘 | 約 288 次 |

- **衍生表的上限比較短**：衍生表沒跟上的時候，首頁、島民證明和送出都回 `500`（[頁面用的衍生表](#頁面用的衍生表)），而維護者排除原因之後，手上沒有辦法叫它馬上再試。上限就是排除原因之後最長還要等多久：衍生表 5 分鐘，搬檔和每天公布 1 小時（這兩件晚一點沒有人看得到）。代價是要有人處理的失敗一天約 288 次嘗試、288 行 `views_not_filled`，每一次都從 R2 重讀到失敗的那一檔為止。

- 第一次等 1 分鐘，是為了避開 R2 一秒只能寫同一個物件一次的限制（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）。
- 會自己好的失敗（R2 逾時、暫時的錯誤）幾分鐘內就恢復，不必重啟物件：原因持續了 2 分鐘的，第 3 分鐘那一次就成功；持續了 10 分鐘的，第 15 分鐘那一次。在等的時間到上限之前，原因消失之後最晚再等大約它已經持續的那麼久。
- 要有人處理的失敗（R2 上的紀錄檔不見或被改過、這一版讀不懂的一筆、儲存桶的指紋檔不是物件的）不會每分鐘整個重做一次：搬檔、每天公布、宣告總覽和公布水啦紀錄約一小時之後變成每小時一次，衍生表約十分鐘之後變成每 5 分鐘一次，每次照樣寫一行即時輸出（`views_not_filled`、`full_file_not_moved`、`proof_log_not_published`、`fingerprint_file_differs`、`summary_not_written`、`likes_not_published`、`like_logs_differ`）。這些失敗後端不另外往外送（[#413](https://github.com/iamreal-tw/iamreal/issues/413)「通知」）：公布不成的後果是資料網域上沒有今天的那一行和卡片狀態檔，[從外面定時檢查](../.github/README.md#從外面定時檢查53)每小時看一次，沒有就失敗，維護者收到 GitHub 的通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。衍生表、搬檔、宣告總覽的失敗，這個檢查看不到，只有這一行即時輸出。公布水啦紀錄的失敗，這個檢查也看不到；除了即時輸出，`likes.json` 的 `date` 會停在前一次公布的日期。
- **失敗的次數和下一次的時間存在物件的儲存裡**（`retries` 表），不是記憶體：Cloudflare 上的物件沒事做大約 10 秒就休眠，記憶體裡的東西丟掉，alarm 響時建構子重跑（[Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)：「After 10 seconds of no incoming request or event, and all the above conditions satisfied, the Durable Object will transition into the hibernated state」「When hibernated, the in-memory state is discarded, so ensure you persist all important information in the Durable Object's storage」，2026-11-21 讀的）。等的時間最短 1 分鐘，記在記憶體的話，沒人用的物件每一次失敗都會是第一次。所以物件重新啟動（休眠後被叫醒、部署、被換掉）之後，照存著的時間繼續等，不會馬上再試；衍生表的重建也一樣，啟動時還沒到時間就不在啟動當下做，等 alarm（[頁面用的衍生表](#頁面用的衍生表)）。測試的 workerd 不會讓物件休眠，所以測試用「兩次嘗試之間讓物件重啟」代替（`test/publication.test.ts`、`test/proof-log-files.test.ts`）。
- 代價：原因排除後（例如把 R2 的檔放回去、部署了讀得懂那一筆的程式），重新部署也不會讓它馬上再試，最晚要等到下一次的時間：衍生表最長 5 分鐘，搬檔和每天公布最長 1 小時。
- **存著的時間不會比「現在加上限」更晚**：時鐘曾經跑快時存下的時間，讀的時候拉回到現在加上限，也照這樣存回去；不會卡到時鐘走到那個時間才再試。
- **`paused` 期間不累計**：`paused` 時不重建衍生表、不公布、不寫宣告總覽，物件以 `paused` 啟動時刪掉這三件的那一列；恢復之後的第一次失敗等 1 分鐘，不接著舊的次數算。搬檔 `paused` 時照搬，那一列照常。
- 1 小時對每天公布也夠短：一天裡還有二十幾次機會；錯過的日子本來就不補（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。

alarm 的處理函式丟例外時 Cloudflare 會重試，但最多 6 次（上面那一頁，2026-11-20 讀的：「Retries are performed using exponential backoff starting at a 2 second delay from the first failure with up to 6 retries allowed」，並建議「catch any exceptions inside your `alarm()` handler and schedule a new alarm before returning」）。所以會失敗的工作自己接住例外、自己定下一次的時間，不靠那 6 次。

## 送出一筆

`POST /api/v1/records`：一次過卡，帶這張卡片的整份帳號清單。檢查的順序照 [`docs/api/card-proof.md`](../docs/api/card-proof.md)，第一個不過的就是回應的代碼。Worker 和證明紀錄的 Durable Object 之間分四段：

| | 誰 | 做什麼 | 停在這裡的代碼 |
|---|---|---|---|
| 1 | Worker（`src/submission.ts`） | 讀請求、檢查每個欄位的格式。不問 Durable Object，不算一次送出 | `malformed`、`scope`、`platform` |
| 2 | Durable Object（`beginSubmission`） | 檢查題目，算一次送出 | `paused`、`challenge_unknown`、`challenge_used`、`challenge_attempts` |
| 3 | Worker（`src/record-proof.ts`） | 從紀錄的欄位重建公開輸入，驗證證明。在 Durable Object 外面做，驗證的時候證明紀錄不被佔住 | `proof` |
| 4 | Durable Object（`accept`） | 再看一次題目；檢查清冊；套紀錄規則；套後端自己一天的筆數上限；寫入 | `challenge_unknown`、`challenge_used`、`crl_stale`、`root`、`date_order`、`empty`、`switch_limit`、`daily_limit` |

- **後端自己不判斷一筆紀錄有效或無效。** 第 4 段把存著的卡片狀態、證明紀錄裡最晚的有效日期、樹根對到的清冊日期交給 `protocol/` 的 `applyRecord`，照它的結果回。這個檔自己決定的只有後端自己的事：題目、今天收哪些樹根、一天的筆數上限。
- **一天的筆數上限**（ADR-0018）：紀錄規則接受的一筆，如果這張卡片日期是同一天的有效紀錄已經寫入 `dailyLimit` 筆（正式的證明紀錄是 3，`src/settings.ts` 的 `PRODUCTION_DAILY_LIMIT`；測試的證明紀錄是設定值 `TEST_DAILY_LIMIT`，平常是 20，[一天的上限](#一天的上限)），就不寫入，回 `400` `daily_limit`。數的是 `cards` 那一列的 `proofs_on_last_date`：一張卡片的日期不往回（檢查 4），所以同一天的筆數只要記最後那一天的。規則先套：會被規則擋下的一筆回規則的代碼，不是 `daily_limit`。這是後端的政策，不是紀錄規則：已經在證明紀錄裡的紀錄只照紀錄規則判斷，獨立驗證也不看這個數字。`card-state` 把這張卡片的筆數和上限一起回，裝置在要 PIN 之前就知道今天滿了沒有。
- **題目**：發出滿 10 分鐘就是不認得（剛好 10 分鐘也是）。已經寫入過一筆的題目是 `challenge_used`，不計次。第 6 次送出起是 `challenge_attempts`：第 2 段每通過一次就加一，不管後來停在哪一段，第 4 段再看題目時擋下的（`challenge_used`、`challenge_unknown`）和回 `500` 的（驗證器跑不起來、第 4 段出錯）也算。第 1 段擋下的、`paused` 的、第 2 段就是 `challenge_unknown` 或 `challenge_used` 的不計次；計次的那一次寫入自己失敗（`500`）也沒有計到。
- **第 4 段為什麼再看一次題目**：驗證證明的那段時間，同一個題目可能已經被另一個請求寫入（回 `challenge_used`），也可能剛好過期（回 `challenge_unknown`）。同一個題目同時送兩次，只有一次寫入。過期是照寫入那一刻的時鐘看的：第 2 段時還差 1 毫秒到 10 分鐘、驗證完已經滿 10 分鐘的那一次，回 `challenge_unknown`、不寫入、已經算一次。這一點比 Go 的舊後端嚴，是有意的：它只在第一次看題目時看過期，寫入時只看題目是不是已經用過。
- **清冊**：`issuer` 那把發證金鑰在鏡像裡沒有可用的清冊，或最新一份的清冊日期加 3 天早於今天（台灣日期），是 `crl_stale`；`smt_root` 不是最新那一份的樹根，也不是後端還收的第二新那一份的樹根，是 `root`。第二新那一份只收題目在最新那一份第一次交給 Durable Object 之前、或之後 2 分鐘內發出的（`CRL_SWITCH_GRACE_MS`）：題目在清冊換之前拿到的過卡照常通過，換了之後才拿題目的要用最新的。裝置在下載清冊索引之前就拿題目，第一次簽章在拿題目後 3 分鐘內的就簽這個題目（#553），所以清冊在過卡途中換了照樣通過；超過 3 分鐘才第一次簽章的，裝置在按下確認時再拿一個題目，這時清冊已經換了超過 2 分鐘，送出會是 `root`（`docs/api/card-proof.md`「`POST /api/v1/challenges`」）。2 分鐘是資料網域上索引的快取（60 秒）加上鏡像寫索引到交給 Durable Object 的時間差。這是後端的政策，不是紀錄規則（`spec/revocation-tree.md`「Who checks what」），紀錄規則的版本號不動。樹根收下之後，紀錄規則的檢查 3 拿到的清冊日期，是這兩份裡樹根相同的那幾份的日期，第二新那一份過了時限也算：兩份樹根相同，列的卡片就相同。獨立驗證的人用的是整份清冊存檔，日期只會更多，所以後端收下的紀錄獨立驗證時這一項一定過。
- **驗證器跑不起來**（`EngineError`，見[驗證證明](#驗證證明)）不是拒絕也不是通過：回 `500`，那一行紀錄的 `where` 是 `verifier`，不問 Durable Object 寫任何東西。這一次送出已經在第 2 段算了一次。

### 寫入是一個交易

第 4 段每一項都過了之後，在一個交易裡（`transactionSync`）寫五樣，寫完才回應：

1. 紀錄：序號、它在紀錄檔裡的那一行（`protocol/` 的 `recordLine`）、紀錄雜湊、加上它之後的指紋
2. 這張卡片的狀態，和它最後一筆有效紀錄的序號
3. 證明紀錄的那一列：筆數、指紋、證明紀錄裡最晚的有效日期
4. 頁面用的衍生表（[頁面用的衍生表](#頁面用的衍生表)）
5. 題目標成已接受

任何一步丟例外，五樣都不留下，回 `500`；[`test/records-storage.test.ts`](test/records-storage.test.ts) 和 [`test/views.test.ts`](test/views.test.ts) 讓每一步各失敗一次來確認（衍生表的五張各一次），後者另外確認衍生表的每一列和頁面都沒變。寫入之前，那一行先照 `spec/record.md`「Check a line」讀一次（`readRecordLine`），讀不過就不寫。

**交易提交之後沒有會丟例外的程式。** `201` 的回答（這張卡片的順序號碼、每個平台是哪個帳號、有幾張卡片宣告它）在交易結束前就做好：帳號在交易之前取，讀號碼和數卡片在交易裡、寫完衍生表之後做。所以不會出現「紀錄寫進去了、題目標成用過了，裝置卻拿到 `500`」。

**數卡片查的是衍生表，不讀卡片狀態表。** `account_cards` 是 `view_slots` 裡同一個場合、同一個平台、現在的帳號相同的列數，走一個索引（`src/views.ts` 的 `accountCards`）。[#67](https://github.com/iamreal-tw/iamreal/issues/67) 的做法是每寫一筆掃同一個場合每張卡片存著的 `slots`，其中一列壞掉，那個場合的每一筆送出都回 `500`。現在：

- 一張卡片存著的狀態壞掉，別的卡片照常送出、照常寫入
- 數出來的數字照樣算到那張卡片：衍生表是每一筆紀錄寫進去的，不是從卡片狀態表讀來的，所以不會因為有一列讀不出來就少數
- 那張卡片自己的送出回 `500`、什麼都不寫：紀錄規則要讀它的狀態，讀不出來就不套規則（`src/card-table.ts` 的 `readCard`）。它的島民證明照常打得開，頁面不讀卡片狀態表

[`test/views.test.ts`](test/views.test.ts) 把一張卡片存著的名額改成不是 JSON 的字來確認這三件事。

**序號**是寫入那一刻的筆數加一。紀錄雜湊要用到序號，而算雜湊（WebCrypto）是非同步的，所以做法是：先照現在的筆數算好雜湊和指紋，接著從檢查到寫入一口氣做完、中間不等任何東西，而且一開始先確認筆數沒有變；變了就重算。所以不會有兩筆拿到同一個序號，每一筆都是照前一筆留下的狀態檢查的。本機的 workerd 裡算雜湊不會讓別的請求插進來（20 個請求同時送，筆數也不會在這中間改變），所以測試專用的建置可以讓 Durable Object 在算雜湊之前先等幾毫秒（`PUT /__test/proof-log/hash-delay`；`src/proof-log.ts` 的 `hashOf` 就是為了這個拆出來的，只有測試專用的建置覆寫它）：等的時候別的請求會插進來，20 個同時送的請求就會拿著同一個筆數算雜湊。測試確認這時 20 筆仍然各拿到一個序號、存下來的紀錄檔驗得過，而且有紀錄重算過。拿掉確認筆數的那一行，這個測試會看到 `500`（序號重複的那一筆因為主鍵寫不進去）。

紀錄寫進 Durable Object 的 `records` 表；一檔寫滿 1,000 筆之後搬到 R2（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)），還沒寫滿的最後一檔留在表裡，每天換日時照那一刻的內容公布一次（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。存著的那一行、每一筆的紀錄雜湊和指紋、證明紀錄那一列的筆數和指紋，部署的後端沒有任何介面讀得到。測試從兩個地方拿整份證明紀錄：搬走的檔從 R2 的模擬讀，還留著的從測試專用建置的 `GET /__test/proof-log/stored` 讀。[`test/records.ts`](test/records.ts) 的 `checkProofLog` 只拿每一行，用 `protocol/` 照 `spec/record.md` 重算：留著的紀錄緊接在搬走的檔之後、搬走的每一檔在 R2 裡剛好 1,000 行；每一行讀得過（「Check a line」）、序號從 1 連續；R2 裡每一份雜湊清單的每一行、存著的紀錄雜湊和每一筆之後的指紋都對；證明紀錄那一列的筆數和指紋是最後一筆的。它對應 Go 舊後端測試裡檢查證明紀錄的那一段（它的 `harness_test.go`），用在同時送出、`empty` 和 `switch_limit`、`daily_limit` 的案例。

### 寫滿的紀錄檔搬到 R2

證明紀錄每 1,000 筆切一檔（`spec/record.md`「The published proof log」）。一檔寫滿之後，證明紀錄的 Durable Object 把它和它的雜湊清單寫進資料儲存桶（ADR-0027），讀回來核對過，才刪掉自己存的那 1,000 筆。程式在 [`src/proof-log.ts`](src/proof-log.ts) 的 `#moveFile` 和 [`src/proof-log-files.ts`](src/proof-log-files.ts)；檔名和雜湊清單的寫法在 `protocol/`（`proofLogFileName`、`hashListName`、`hashList`），拿 `spec/vectors/record.json` 的紀錄目錄核對。測試在 [`test/proof-log-files.test.ts`](test/proof-log-files.test.ts)。

| R2 的物件 | 內容 | `Cache-Control` | `Content-Type` |
|---|---|---|---|
| `proof-log/0000000000000000.jsonl`、`proof-log/0000000000001000.jsonl`…… | 寫滿的紀錄檔：1,000 筆紀錄的那一行，照序號接起來 | `public, max-age=31536000, immutable` | `application/x-ndjson` |
| `proof-log/hashes/0000000000000000.txt`…… | 那一檔的雜湊清單：第一行是前一檔結尾的指紋（第一檔是 64 個 0），之後每筆紀錄的雜湊一行 | `public, max-age=31536000, immutable` | `text/plain; charset=utf-8` |

寫滿的檔和它的清單之後不會再變，所以標一年；資料網域的快取只照物件上的標頭，沒標的不快取。唯一會讓同一個網址換內容的是清空測試的證明紀錄，那時要另外清快取（[清空測試的證明紀錄](#清空測試的證明紀錄)第 4 步、「清不到的快取」）。

`Content-Type` 寫入時一起設（維護者 2026-11-20 決定，[#149](https://github.com/iamreal-tw/iamreal/issues/149)），兩個字串定義在 `src/proof-log-files.ts` 一處，之後紀錄目錄裡其他 `.jsonl` 的檔用同一個：

- 雜湊清單是給人拿來核對的文字，標 `text/plain; charset=utf-8`，瀏覽器點開就直接顯示。
- 紀錄檔標 `application/x-ndjson`。這不是 IANA 註冊的型別，只是這種一行一個 JSON 的檔常見的寫法；`iamreal-verify` 和照規格讀證明紀錄的人都不看它。
- 清冊存檔（`crl/` 底下）的物件寫入時沒有設 `Content-Type`，已經寫出去的不動，所以兩邊不同。

還沒寫滿的最後一檔、指紋檔、卡片狀態檔是每天換日時寫的，標 60 秒（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。

**寫入第 1,000 筆的回應不等 R2。** 紀錄在寫入的交易提交時就算寫入了（[寫入是一個交易](#寫入是一個交易)），搬檔是之後的事：寫滿一檔的那一筆只多做一件事，把物件的 alarm 設好（約 1 秒後響），alarm 設不成也不影響那一筆的 `201`：那時寫一行 `{"event":"alarm_not_set","error":"Error"}`，下一次發題目時會再設。搬檔是 `timedWork()` 的一件（[過期的題目怎麼刪](#過期的題目怎麼刪)），alarm 響的時候做。寫 R2 是非同步的，放不進寫入一筆的那個 SQLite 交易；等 R2 的時候，物件照常收別的請求，新的紀錄屬於下一檔，搬檔不讀它們。

搬一檔的步驟，照順序：

1. 從存著的 1,000 筆組出紀錄檔和雜湊清單的位元組。只用存著的東西，所以重做一次組出來的位元組相同
2. 寫紀錄檔，連同它的 SHA-256 一起交給 R2；讀回來，逐位元組比對，`Cache-Control` 和 `Content-Type` 也比對
3. 寫雜湊清單，讀回來，同樣比對
4. 一個交易裡：`full_files` 記下這一檔（它之前的筆數、結尾的指紋、檔案的 SHA-256），刪掉 `records` 裡的那 1,000 筆

- **先寫紀錄檔，再寫清單。** 規格說沒有紀錄檔的雜湊清單是一個問題（「There is no list without a log file」），所以任何時刻儲存桶裡不會有清單而沒有它的紀錄檔。兩步之間有紀錄檔而沒有清單的那一段，那一檔還沒被任何一行指紋檔涵蓋：指紋檔的那一行要等兩個物件都寫好才會有（每天公布的那一步，還沒做）。
- **任何一步失敗，紀錄不刪。** 寫不進去、R2 收到的位元組和 SHA-256 不符、讀不回來、讀回來的位元組或標頭不同，都停在那一步，寫一行 `{"event":"full_file_not_moved","error":"Error"}`（`error` 是例外的類別名稱），一分鐘後重做，連續失敗時等得更久（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。重做是整個再來一次：兩個物件都重寫，位元組和沒失敗時相同。第一次只等一分鐘也不更短，是為了避開 R2 的限制：同一個物件一秒最多寫一次，超過回 `429`（[R2 limits](https://developers.cloudflare.com/r2/platform/limits/)：「Maximum concurrent writes to the same object name (key)：1 per second」，2026-11-20 讀的）。
- **寫完 R2、還沒刪就重啟**：物件重新啟動後紀錄還在，照上面重做一次，兩個物件被同樣的位元組重寫，然後才刪。重啟之後照存著的下一次的時間做（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。
- **寫入時帶著 SHA-256**（`put` 的 `sha256` 選項）。只靠讀回來核對的話，錯的位元組要等寫進去之後才看得出來，那時它已經帶著一年的快取標頭在公開的網址上，至少留到一分鐘後重寫。R2 的文件寫這個選項是「A SHA-256 hash to use to check the received object's integrity」（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)，2026-11-20 讀的），沒有寫不符時會怎樣。**不符時的行為是在本機的 workerd 上看到的，Cloudflare 上還沒確認**：`put` 丟例外（「The SHA-256 checksum you specified did not match what we received」），物件沒有被寫入。所以讀回來核對照樣留著：它不靠這個選項，也管得到「R2 存下來的和它收到的不同」和標頭。
- **讀回來核對靠得住的理由**：R2 的寫入是強一致的，寫入成功之後的讀取一定看得到新的物件（[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)：「R2 writes are strongly consistent. Once the Promise resolves, all subsequent read operations will see this key value pair globally」，2026-11-20 讀的）。
- **同時只有一次搬檔。** 物件在記憶體裡記著正在進行的那一次；搬檔還沒結束時再被觸發（測試直接跑 alarm 時會發生），等的是同一次。一次搬檔把物件裡寫滿的檔由前往後都搬完。
- **失敗不影響別的。** 搬不成時紀錄照常寫入、題目照常過期、頁面照常：頁面只讀衍生表。物件裡會多留紀錄，直到搬成。
- **`paused` 時照樣搬**：搬檔不套紀錄規則，只搬已經寫入的那幾行。

**和每天公布的關係**：指紋檔的一行要涵蓋的紀錄，在寫那一行之前都要下載得到，所以每天公布先確定寫滿的檔都搬完了（`#moveFullFiles`），再寫最後一檔。最後一檔的雜湊清單第一行，是 `full_files` 最後一列的 `fingerprint_after`。最後一檔寫滿之後，同一個檔名會被搬檔蓋成 1,000 行、標一年的那一份。**最後一檔和寫滿的檔同名，所以最後一檔只能從 alarm 的定時工作裡寫**：定時工作在一次 alarm 裡一件做完才做下一件，寫最後一檔就不會落在搬檔「讀回來核對過」和「刪掉紀錄」之間；從別的地方寫，可能把剛核對過的 1,000 行蓋成比較短的舊檔，而物件接著就刪了那 1,000 筆。

**記憶體**：一檔約 20 MB（一筆約 20 KB，幾乎都是證明）。搬檔時各行直接寫進一塊緩衝區，寫入後讀回來是邊讀邊比，不另外存一份。重建衍生表的那條路不一樣：一次讀一檔，但那一檔同時有位元組、解出來的字串和切好的 1,000 行在記憶體裡，另外有一張每張卡片一項的表（規則的狀態），隨卡片數變大、沒有上限。都沒有量過。

**只在本機的 workerd 上跑過，Cloudflare 上還沒看過的**：一次寫一個 20 MB 的物件、讀回來要多久；搬檔時物件的記憶體高點；R2 寫入失敗時實際丟的是什麼。測試的證明紀錄現在不到 1,000 筆，第一次寫滿時要看 `wrangler tail` 有沒有 `full_file_not_moved`，和 `test-data.iamreal.tw/proof-log/0000000000000000.jsonl` 的回應標頭。

**Go 讀得懂**：`test/proof-log-files.test.ts` 寫入 2,001 筆，把 R2 的模擬裡的紀錄目錄抄到一個目錄，跑 `go test -run '^TestWorkerDirectory$' ./cmd/iamreal-verify`（環境變數 `IAMREAL_WORKER_DIRECTORY` 指到那個目錄；[`cmd/iamreal-verify/worker_directory_test.go`](../cmd/iamreal-verify/worker_directory_test.go)）。那個測試用 `iamreal-verify` 讀紀錄目錄的同一段程式，配它自己測試用的假驗證器和假清冊存檔（證明是佔位的位元組）：兩檔 2,000 筆讀得過、每一筆有效、指紋和這裡算的相同、兩份雜湊清單和它從紀錄重寫的逐位元組相同、一張有四筆紀錄的卡片算出來的現況和 `card-state` 相同。它唯一報的問題是少了 `fingerprints.jsonl`。要有 `go`；沒有時跳過，設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗。用真的 `bb`、真的清冊存檔、指紋檔、卡片狀態檔走完整條路的比對，等每天公布做好。

### 每天換日公布證明紀錄

證明紀錄每天公布一次（ADR-0027「每天換日時」；`spec/record.md`「What is published when」）：台灣的日期換了之後，物件的 alarm 第一次響的時候。程式在 [`src/proof-log.ts`](src/proof-log.ts) 的 `#dailyPublication`、`#publish`、`#publicationMoment`、`#writeLastFile`、`#writeCardStateFile`、`#fingerprintFileToWrite`、`#writeFingerprintFile`，宣告總覽在 `#dailySummary`、`#writeSummary`，卡片狀態表的複本在 [`src/card-table.ts`](src/card-table.ts)，宣告總覽從衍生表讀的那一段在 [`src/views.ts`](src/views.ts) 的 `summaryRecords`，刪舊的宣告總覽在 [`src/proof-log-files.ts`](src/proof-log-files.ts) 的 `deleteOldSummaries`；指紋檔那一行的寫法在 `protocol/`（`fingerprintLine`），卡片狀態檔的寫法也是（一次寫一列的 `cardStateFileWriter`，`spec/record-rules.md`「The card state file」），宣告總覽的寫法也是（`summaryCards`、一次寫一列的 `declarationSummaryWriter`，`spec/declaration-summary.md`）。測試在 [`test/publication.test.ts`](test/publication.test.ts)、[`test/publication-verify.test.ts`](test/publication-verify.test.ts)、[`test/declaration-summary.test.ts`](test/declaration-summary.test.ts)。

一次公布照順序做：

0. 把寫滿的紀錄檔都搬完（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）
1. 還沒寫滿的最後一檔和它的雜湊清單，蓋掉前一天的
2. 當天的卡片狀態檔 `proof-log/card-state/<日期>.jsonl`
3. 指紋檔 `proof-log/fingerprints.jsonl` 多一行

那一行寫進儲存桶的指紋檔之後，同一次 alarm 接著寫那一行的宣告總覽（`#dailySummary`，另一件定時工作）：`summary/<日期>.jsonl`，同樣的位元組寫成 `summary/latest.jsonl`，再刪掉最近 7 個日期以前的宣告總覽。

| R2 的物件 | 內容 | `Cache-Control` | `Content-Type` |
|---|---|---|---|
| `proof-log/<筆數>.jsonl`（最後一檔） | 最後一檔在那一刻的每一行，1 到 999 行 | `public, max-age=60` | `application/x-ndjson` |
| `proof-log/hashes/<筆數>.txt` | 它的雜湊清單 | `public, max-age=60` | `text/plain; charset=utf-8` |
| `proof-log/card-state/<日期>.jsonl` | 那一刻每張有過有效紀錄的卡片一列 | `public, max-age=60` | `application/x-ndjson` |
| `proof-log/fingerprints.jsonl` | 每個公布過的日期一行：日期、筆數、指紋 | `public, max-age=60` | `application/x-ndjson` |
| `summary/<日期>.jsonl` | 宣告總覽：那一刻每張有過有效紀錄的卡片一列，照第一筆有效紀錄的順序（`spec/declaration-summary.md`） | `public, max-age=60` | `application/x-ndjson` |
| `summary/latest.jsonl` | 最新公布的那一天的宣告總覽，位元組和 `summary/<那一天>.jsonl` 相同 | `public, max-age=60` | `application/x-ndjson` |

最後一檔、雜湊清單、指紋檔都和搬檔一樣寫：帶 SHA-256、讀回來逐位元組和標頭都核對。卡片狀態檔和宣告總覽用串流寫（[大小的上限](#每天換日公布證明紀錄)那一段）：一樣帶 SHA-256，讀回來比長度、SHA-256 和標頭。`summary/latest.jsonl` 是從剛寫好、讀回核對過的 `summary/<日期>.jsonl` 讀出來再寫一次，不從衍生表再讀一遍。

- **宣告總覽從衍生表讀**，不從卡片狀態表：衍生表 `view_history` 有每一筆有效紀錄在每個平台的種類和帳號，`view_ordinals` 的順序就是每張卡片第一筆有效紀錄的順序（[頁面用的衍生表](#頁面用的衍生表)）。只讀 `seq` 不超過那一刻筆數的列，所以寫 R2 的那段時間寫進來的紀錄不在裡面，不需要複本。一批 1,000 張卡片，照順序號碼一批一批讀（`summaryRecords`）；每一批交給 `protocol/` 攤成每張卡片的歷史、寫成列。順序號碼排在後面的卡片第一筆有效紀錄也比較晚，所以讀到一批沒有任何一列時就停。
- **宣告總覽和公布分開，寫不成不擋那一行**（專案擁有者在 [#665](https://github.com/iamreal-tw/iamreal/issues/665) 定的）：最後一檔、卡片狀態檔、指紋檔那一行照常公布，宣告總覽在那一行之後另外寫。寫不成時寫一行 `{"event":"summary_not_written",…}`，照下面「失敗後多久再試」再試，直到下一個日期的那一行寫好；那時還沒寫成，那一天就跳過：沒有那一天的 `summary/<日期>.jsonl`，`summary/latest.jsonl` 留在上一份，下一個日期的照常寫。
- **用的是那一行的筆數**：宣告總覽只讀衍生表裡 `seq` 不超過那一行 `count` 的列，晚一點寫、中間又收了紀錄，內容也一樣。衍生表要在最後一筆才寫（不然那幾筆的列還沒有），沒跟上時算一次失敗；衍生表沒跟上的時候首頁、島民證明和送出本來就都回 `500`（[頁面用的衍生表](#頁面用的衍生表)）。
- **偶爾會缺某一天，要最新的就讀 `summary/latest.jsonl`**：有指紋檔那一行、沒有那一天的宣告總覽，是上面那種跳過；`spec/declaration-summary.md` 寫明這不算證明紀錄的錯，獨立驗證那一天就不比。給開發者的文件（[#667](https://github.com/iamreal-tw/iamreal/issues/667)）照這樣寫。
- **寫過哪一行的宣告總覽**記在物件的 `summary_written` 表（一列：最新寫過的那一行的日期）。這張表是後來加的，表的版本沒有變：部署這一版之後，舊的物件啟動時補上空表，接著就寫最新那一行的宣告總覽，不用等到下一個午夜。
- **有日期的宣告總覽留 7 個日期**：寫完當天的兩份之後，刪掉 `summary/` 底下檔名是日期、而且比當天往前數第 6 天還早的檔；`latest.jsonl` 和檔名不是日期的檔不動。這是程式刪的，不是儲存桶的生命週期規則（卡片狀態檔用的那種）：生命週期規則照物件建立的時間刪，公布停了 7 天以上時會連 `latest.jsonl` 一起刪掉。刪的時候失敗算一次宣告總覽的失敗，再試時兩份都重寫再刪；刪的範圍照寫的那一天算，跳過的日期和上一次沒刪成的也一起刪。

- **同一刻。** 日期、筆數、指紋和卡片狀態表的複本，是在同一段不等任何東西的程式裡取的（`#publicationMoment`，中間沒有 `await`）。宣告總覽用那一行的筆數，所以也是那一刻的。複本是用 SQLite 把卡片狀態表整張複製成另一張表 `cards_copy`，資料不經過 JavaScript。之後的讀和寫都可以等：最後一檔用 `seq` 不超過那一刻筆數的紀錄組成（紀錄只往後加，那些不會變，所以不需要複本），卡片狀態檔只從複本讀。所以卡片狀態檔就是那一行 `count` 筆之後的狀態，這是它的格式要的。寫 R2 的那段時間照常收紀錄，那些紀錄等下一次公布。測試讓最後一檔的寫入慢下來、中間寫入一筆，又讓卡片狀態檔的寫入慢下來、中間寫入兩筆（改一張檔裡有的卡片、一張新卡片），確認都不在當天公布的東西裡；後面那一種也在 `test/publication-verify.test.ts` 交給 `iamreal-verify` 獨立驗證。
- **複本用完就刪。** 那一列寫進 `published` 之後馬上刪掉；公布中斷時也刪。物件在公布途中停掉留下的複本不拿來用：下一次公布先刪掉再複製。複本只有公布讀，查卡片、過卡讀的都是 `cards`。
- **沒有最後一檔可寫的時候不寫。** 筆數剛好是 1,000 的倍數時，每一檔都寫滿、都搬走了；筆數是 0 時一檔都沒有（規格：沒有空的紀錄檔）。卡片狀態檔和指紋檔的那一行照寫，空的證明紀錄是一個 0 位元組的卡片狀態檔和「筆數 0、64 個 0」的一行。
- **那一行最後寫，前面有一步沒成就不寫。** 指紋檔的一行涵蓋的每一筆紀錄，在那一行出現時都下載得到。
- **一個日期的那一行，由物件裡的一列決定**（`published` 表）。第 3 步分兩下：先寫那一列，再把指紋檔寫出去。
  - 那一列還沒寫之前失敗（第 0、1、2 步，或寫那一列本身）：一分鐘後整個重做，照重做那一刻的證明紀錄，三步都重寫，筆數可能比上一次試的時候多。
  - 那一列寫了之後：這個日期就算公布了，當天不再公布任何東西，那一行不再變。同一天後來又有紀錄，也等隔天（`spec/record.md`：同一個日期只公布一次）。
  - 那一列寫了、指紋檔沒寫成：一分鐘後只重寫指紋檔，內容是那一列記的（公布那一刻的筆數和指紋），最後一檔和卡片狀態檔不重寫。宣告總覽等指紋檔寫成才寫。`GET /api/v1/fingerprint` 在指紋檔寫成之前回的還是前一行。
- **後端不刪、不改任何一行已經公開的指紋。** 指紋檔每次整個從 `published` 表寫出來，但寫之前先讀儲存桶裡現有的那一份：現有的內容必須是要寫的內容的開頭。
  - 是開頭的（檔不存在、是空的、少了後面幾行、斷在一行中間）：照表整個寫，少的行補回來。**補回來的時間是下一次公布**，通常是隔天的台灣午夜：物件只在有一行還沒寫進檔的時候才寫指紋檔，每一行都寫過之後，同一天的 alarm 和物件重啟都不會去看儲存桶。所以儲存桶裡的指紋檔被刪掉的話，最長約一天公開的指紋檔不在，那段時間 `iamreal-verify` 拿不到指紋檔；`GET /api/v1/fingerprint` 照常回答。
  - 不是的（有一行表裡沒有、或某一行和表裡的不同）：**這一次公布整個不做**，在寫任何東西之前就停：最後一檔、卡片狀態檔、那一列、指紋檔都不寫，所以也沒有新的宣告總覽。寫一行 `{"event":"fingerprint_file_differs","error":"Error"}`（不含檔的內容），一分鐘後再看一次，直到有人處理；一直不是的話，看的間隔拉長到每小時一次（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。`GET /api/v1/fingerprint` 維持原樣。
  - 為什麼整個不做、不是只跳過第 3 步：儲存桶裡的指紋檔不是這個物件的，最可能的原因是整個紀錄目錄是另一個物件寫的；那時連最後一檔和卡片狀態檔也不該蓋。
  - 那一列寫了、指紋檔還沒寫成的時候（上一條）也是同一個檢查：儲存桶的檔不是開頭就不寫，每次嘗試一行。
  - **只蓋掉剛看過的那一份。** 看完到寫入之間儲存桶的檔如果又變了，寫入不會發生：寫入帶著條件，只有儲存桶裡還是剛才讀到的那一版（照 ETag），或讀的時候沒有、現在也還沒有，才寫得進去（[R2 的條件式操作](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations)，同一頁 `put` 的說明：「In the event that a precondition specified in `options` fails, `put()` returns `null`, and the object will not be stored.」，2026-11-20 讀的；清冊鏡像寫索引用的是同一個做法）。沒寫成算一般的失敗（`proof_log_not_published`），一分鐘後重新讀、重新比：是開頭就補，不是就 `fingerprint_file_differs`。本機 workerd 的 R2 模擬上，「有檔、ETag 不同了」「讀的時候有、現在沒有」「讀的時候沒有、現在有」三種都不會寫入（`test/publication.test.ts`）；Cloudflare 上沒有另外確認。
  - **會碰到的兩種情況，和維護者要做的**：(1) 清空測試的證明紀錄時換了 `PROOF_LOG_OBJECT_NAME`、沒有清空儲存桶：新的物件表是空的，儲存桶裡還有舊的證明紀錄的指紋檔。照清空的步驟把儲存桶的 `proof-log/` 清掉（[清空測試的證明紀錄](#清空測試的證明紀錄)第 3 步），下一次重試就會公布。(2) 之後從證明紀錄重建物件（ADR-0033）：重建出來的物件要先把 `published` 表從公開的指紋檔灌回來，不然它的表比公開的檔短，會停在這裡。正式的證明紀錄裡看到這一行事件，表示公開的指紋檔和物件記的不一樣，要先查出是哪一邊，不要為了讓它公布而刪掉儲存桶的檔。
  - 這個檢查擋的只有每天公布寫的這幾樣。寫滿的紀錄檔照搬：換了物件名稱沒清儲存桶時，新的證明紀錄寫滿的檔會蓋掉舊的證明紀錄同名的檔。
- **寫入那一行之前再看一次日期**：寫 R2 的時候剛好跨過午夜的話，這一次不算，一分鐘後照新的日期重做。一行的日期是它寫入那天的台灣日期。
- **失敗**：寫一行 `{"event":"proof_log_not_published","error":"Error"}`（儲存桶的指紋檔不是物件的那一種是 `fingerprint_file_differs`，見上面），一分鐘後重做；連續失敗時等得更久，兩種失敗算在一起（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。一件失敗不擋別的定時工作，各自算各自的等待（[過期的題目怎麼刪](#過期的題目怎麼刪)）。上面寫「一分鐘後」的地方，都是指連續失敗的第一次。
- **有一張卡片存著的狀態寫不成一列時，整個公布不成**（例如存著的名額不是 JSON、平台不在平台表裡）：那一天沒有新的一行，每次嘗試一行 `proof_log_not_published`（間隔照上一條拉長）。每一列在寫的時候檢查格式、而且卡片比前一列大（`cardStateFileWriter`）；複本讀第一遍時就全部檢查過，有一列不對就在寫出卡片狀態檔的任何位元組之前停。那時最後一檔和雜湊清單已經寫了，下一次公布會蓋掉。狀態只是不合規則、但寫得成一列的，照寫出去：卡片狀態檔就是要讓獨立驗證的人看到錯的狀態。維護者知道「今天沒有公布」，是靠[從外面定時檢查](../.github/README.md#從外面定時檢查53)：台灣時間 01:00 之後，資料網域的指紋檔沒有今天那一行、或沒有今天的卡片狀態檔，那一個整點後的檢查就失敗，GitHub 寄通知信（[#53](https://github.com/iamreal-tw/iamreal/issues/53)）。

**什麼時候公布**

- 到期的時間是「上一次公布的日期」隔天的台灣時間零點（UTC 16:00）；用的是物件的時鐘。alarm 設在那個時間，實際在它響的時候做。
- **第一次**：物件第一次用這一版程式啟動的那一天不公布（`first_day` 表記著那一天），從隔天零點開始。所以部署之後的第一行，是部署後第一個台灣午夜那一天的。
- **alarm 晚響、或一整天都沒公布成**（一直失敗）：不補。下一次公布成的那一行寫的是那一天的日期，中間的日期沒有行。規格只要求日期一行比一行晚。
- **`paused`**（存著的規則版本和程式的不同）：不公布，寫滿的檔照搬。那時存著的卡片狀態是另一版規則算的，公布出去會被當成這一版的。恢復之後照常：下一次 alarm 就公布當天的。
- 最後一檔和寫滿之後的那一檔同名，所以最後一檔只在這件定時工作裡寫：一次 alarm 裡的工作一件做完才做下一件，不會落在搬檔「核對過」和「刪掉紀錄」之間（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)）。公布和搬檔會在不同時候寫同一個檔名，兩者的先後靠的就是這一點，程式裡沒有另外的鎖：一個物件的 alarm 不會同時跑兩個（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)：「Only one instance of `alarm()` will ever run at a given time per Durable Object instance.」，2026-11-20 讀的），而一次 alarm 裡的定時工作是依序做的。公布寫了最後一檔之後不到一秒，那一檔剛好寫滿、搬檔寫同一個檔名的話，會碰到 R2 一秒一次的限制：搬檔那一次失敗，一分鐘後重做。

**大小的上限**（在本機的 workerd 上量過；Cloudflare 上還沒量，[#196](https://github.com/iamreal-tw/iamreal/issues/196)）

一次公布在記憶體裡握著的東西不隨卡片數長大：

- **卡片狀態檔**從複本一批 1,000 列讀、一批寫（`#cardStateChunks`），同時在記憶體裡的只有一批的列、文字和位元組，一批幾百 KB。每一批是一次獨立的查詢，讀完才交出去，等 R2 的時候沒有開著的查詢。每一批之間等一個 0 毫秒的計時器，讓物件收這段時間進來的請求：沒有它的話，第一遍只等每一批的雜湊，整遍讀完之前一個請求都進不來。
  - 複本讀兩遍：第一遍算長度和 SHA-256（`crypto.DigestStream`），第二遍當串流寫給 R2（`writeStreamAndReadBack`）。R2 只收知道長度的串流，所以串流接過一個給定長度的 `FixedLengthStream`；R2 照樣收到 SHA-256，收到的不是那些位元組就不存，串流給的位元組數不對也不存。讀回來時一樣邊讀邊算 SHA-256，比長度、SHA-256 和標頭，不握著寫出去的位元組。
  - 這幾件在本機的 workerd 上試過（2026-11-21）：給長度的串流 `put` 寫得進去，邊讀邊算的 SHA-256 和整塊算的相同；SHA-256 給錯、長度不符時 `put` 失敗，儲存桶裡沒有那個物件；沒給長度的串流 `put` 直接被拒。
- **宣告總覽**和卡片狀態檔一樣，一批 1,000 張卡片讀、一批寫，讀兩遍（長度和 SHA-256，再當串流寫），每一批之間等一個 0 毫秒的計時器；`latest.jsonl` 從 R2 讀出剛寫的那一份當串流寫。一列約 150 個位元組加每個帳號約 60 個位元組。卡片很多時要多久、物件要等多久，還沒量：`test/publication-size.ts` 只寫卡片狀態表、沒有紀錄，衍生表是空的（#196 一起量）。
- **最後一檔**最多 999 行，和搬檔一樣直接寫進一塊緩衝區（`#storedFile`），只有一份位元組，快寫滿時約 20 MB；它和雜湊清單寫完、放掉之後才開始寫卡片狀態檔。
- 複本在 SQLite 裡複製，不經過 JavaScript。SQLite 複製時用的記憶體算不算在 isolate 的 128 MB 裡（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)：「Each isolate can consume up to 128 MB of memory, including the JavaScript heap and WebAssembly allocations」，2026-11-20 讀的），還沒量（#196）。

**本機 workerd 上量到的**（2026-11-21，Apple Silicon 的 Mac）：

- 量法：[`test/publication-size.ts`](test/publication-size.ts)，`node --experimental-strip-types test/publication-size.ts [卡片數]`。它不是 `pnpm test` 的一部分。它透過測試建置的門把假卡片直接寫進測試的證明紀錄物件的卡片狀態表（證明紀錄沒有紀錄，所以公布不寫最後一檔），從 Node 這邊計時：單獨複製卡片狀態表、刪掉複本各三次，和台灣午夜的一次 alarm（整次公布）；公布期間每 10 ms 對物件送一個請求，記最久等了多久。最後比 R2 裡的卡片狀態檔和 `cardStateFile` 對同樣的卡片一次組出來的。
- 20 萬張卡片（每張一個 Threads 名額，三張有一張另有 test-example 名額；卡片狀態檔 68.7 MB），跑兩輪：
  - 複製卡片狀態表 371 到 1,100 ms（六次，每輪第一次最久），刪掉複本 17 到 32 ms
  - 整次公布 5.4 秒、7.5 秒
  - 公布期間一個請求最久等了 388 ms、547 ms，和複製那一段差不多：複製是在一段不等任何東西的程式裡做的（同一刻要的就是這個），這段時間過卡的請求在等。其他時候物件照常收請求。
  - R2 裡的卡片狀態檔逐位元組等於 `cardStateFile` 一次組出來的；公布完物件的資料庫裡沒有複本
- 本機的 workerd 上，物件在等 R2 寫入、讀回的時候不收請求（一次組出整個檔的舊做法在 2 萬張卡片時，一個請求等到寫完 R2：整次 363 ms 裡等了 347 ms）。現在每一批之間有計時器，所以不受這個影響。Cloudflare 上是不是這樣，和上面的數字一起要在 #196 量。

**撞到上限時會怎樣**（照程式和文件推的，沒有試過）：不會寫出截斷的檔。卡片狀態檔寫到一半斷掉時，R2 收到的位元組數或 SHA-256 不對，不存（測試讓寫入在串流中間斷掉，儲存桶裡沒有那個檔、指紋檔沒有那一行、複本沒有留下，重做時照重做那一刻的證明紀錄）；其他物件先在記憶體裡組好、算好 SHA-256 才交給 R2。指紋檔的那一行排在最後。同一頁文件寫超過記憶體上限時「the Workers runtime lets in-flight requests complete and creates a new isolate for subsequent requests」：物件換了 isolate 的話，下一次再試的時間和失敗的次數存在物件的儲存裡，照樣在，等的時間照樣拉長（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。

- **指紋檔**一天多一行，一行 110 個位元組上下：一年約 40 KB，一次公布讀它三次（開始前看一次、寫之前再看一次、寫完讀回核對一次）、整個重寫一次。

**部署後要維護者做的**

- 儲存桶的生命週期規則：刪掉 `proof-log/card-state/` 底下超過 7 天的物件（ADR-0027「留多久」）。這是儲存桶的設定，程式不刪卡片狀態檔；沒設的話每天多一個檔，一直留著。測試的儲存桶 `iamreal-test-data` 已經有這條規則：名稱 `card-state-7-days`，物件建立 7 天後刪除（2026-11-20 在儀表板確認，[#185](https://github.com/iamreal-tw/iamreal/issues/185)）；它的前綴當時是改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 部署之後由維護者改成 `proof-log/card-state/`。正式的儲存桶建立時同樣要設（[#111](https://github.com/iamreal-tw/iamreal/issues/111)）。
- WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加資料網域的 `/summary/`（宣告總覽，[#665](https://github.com/iamreal-tw/iamreal/issues/665)），照[維護者的說明](#維護者的說明)「一」的式子（那裡已經寫成加上之後的樣子）。宣告總覽不用設生命週期規則：舊的由程式刪（上面）。
- 部署後第一個台灣午夜過後，看 `https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 有沒有那一天的一行、`proof-log/card-state/<那一天>.jsonl`、`summary/<那一天>.jsonl`、`summary/latest.jsonl` 在不在、它們的 `Cache-Control` 是不是 `public, max-age=60`；`wrangler tail` 有沒有 `proof_log_not_published`、`summary_not_written`。然後用 `iamreal-verify -proof-log test -data https://test-data.iamreal.tw/` 獨立驗證一次。
- **第一次公布看過了**（2026-11-21 03:30 UTC 看的；這一版是 2026-11-20 13:40 UTC 前後部署的）：
  - 指紋檔在 2026-11-20 16:00:03 UTC 寫出（`Last-Modified`），一行：`{"date":"2026-11-21","count":0,"fingerprint":"000…0"}`（64 個 0）。`GET /api/v1/fingerprint` 回同一行。
  - 卡片狀態檔 `card-state/2026-11-21.jsonl` 在（當時證明紀錄的檔在改名之前的目錄，[#277](https://github.com/iamreal-tw/iamreal/issues/277) 改成 `proof-log/`），0 位元組（`Last-Modified` 16:00:02 UTC）。兩個物件都是 `Cache-Control: public, max-age=60`、`Content-Type: application/x-ndjson`。
  - `main`（`ea18b94`）建出來的 `iamreal-verify` 讀測試的證明紀錄（`-data https://test-data.iamreal.tw/`，旗標和輸出的字是改名之前的，#277 之後旗標是 `-proof-log test`）：紀錄檔合格、`records: 0`、`fingerprints.jsonl` 1 行而且每一行的指紋都對、`card-state/2026-11-21.jsonl` 0 張相同、0 張跳過，結束碼 0。
  - **那時測試的證明紀錄是 0 筆，所以看到的只有空的證明紀錄的公布。** 還沒在 Cloudflare 上看過的：最後一檔和它的雜湊清單（0 筆時沒有這兩個物件，第一檔 `0000000000000000.jsonl` 是 `404`）、有內容的卡片狀態檔、指紋檔第二行之後的條件式寫入（第一次是「讀的時候沒有、現在也還沒有」那一種）。測試的證明紀錄有紀錄之後的下一個台灣午夜要再看一次。

**整條路的比對**（[#70](https://github.com/iamreal-tw/iamreal/issues/70) 的驗收條件），兩個測試，都要有 `go`：

| | [`test/publication-verify.test.ts`](test/publication-verify.test.ts) | [`test/records-real.test.ts`](test/records-real.test.ts) 的第二項 |
|---|---|---|
| 證明紀錄 | 假卡片 2,005 筆，三天：第一天 998 筆；第二天再 2 筆，剛好寫滿第一檔（那一次公布沒有最後一檔可寫）；第三天到 2,003 筆；之後 2 筆沒有任何一行涵蓋，是在最後一次公布寫卡片狀態檔的途中寫進來的（改一張檔裡有的卡片、一張新卡片）。有當天的更換、隔天的更換、收回、兩個平台 | `cmd/iamreal-verify/testdata/card-proofs/` 的 11 筆，五天，最後一天之後公布一次（前面幾天物件自己的 alarm 剛好響了的話，那幾天也各有一行） |
| 證明 | 佔位的位元組；後端用替身驗證器，Go 用它測試的假驗證器 | 真的證明；後端用部署的驗證器，Go 用原生的 `bb`（要設 `IAMREAL_BB`） |
| 清冊存檔 | 後端的鏡像從假的內政部抓來寫進 R2 的；Go 用測試的發證金鑰重新驗章、建樹 | 同左，發證金鑰是 `cmd/iamreal-verify/testdata/card-proofs/` 的 |
| Go 怎麼跑 | `go test -run '^TestWorkerData$' ./cmd/iamreal-verify`：指令的 `run`，只給 `-proof-log test -data <R2 的模擬抄下來的目錄>` | `go build -tags iamrealtest` 建出來的執行檔，`-data` 加測試建置才有的 `-test-issuers` |
| 結果 | 結束碼 0；2,003 筆每一筆有效、指紋相同；指紋檔三行、三份雜湊清單都對；卡片狀態檔 1,998 張都是相同、沒有跳過；清冊存檔的索引和重建的相同；三張改過清單的卡片的現況和 `card-state` 相同 | 結束碼 0；11 筆每一筆有效；指紋檔的每一行、一份雜湊清單都對；卡片狀態檔 2 張都是相同 |

兩個測試都把整個 R2 的模擬抄成一個目錄交給 Go，Go 那邊讀的是預設的讀法會讀的每一樣：指紋檔、它最後一行筆數以內的紀錄檔和雜湊清單、最後一行那天的卡片狀態檔、清冊存檔的索引和每一份清冊。假卡片的那一個比不到的只有證明；真的證明的那一個只有 11 筆，沒有跨過 1,000 筆。

### 紀錄規則和 Go 的 `prooflog/` 逐筆比對

刪掉舊的後端之前，要確定這裡的每一筆判斷都和 Go 的 `prooflog/` 相同（[#9](https://github.com/iamreal-tw/iamreal/issues/9) 結論第 8 項）。分三層，三層都過才算：

| | 比什麼 | 在哪裡 |
|---|---|---|
| 1 | `spec/vectors/record-rules.json` 的每一案，配 Durable Object 的儲存，每筆之間重啟 | `test/records-storage.test.ts` |
| 2 | 一串固定種子產生的長序列，`protocol/` 的規則配記憶體（`MemoryRules`），以 Go 的 `prooflog/` 當答案 | `test/sequence.test.ts` |
| 3 | 同一串，配 Durable Object 的儲存，每一筆之間重啟證明紀錄的 Durable Object | `test/sequence.test.ts` |

第 2、3 層（[#73](https://github.com/iamreal-tw/iamreal/issues/73)）在同一個檔。第 2 層在 `pnpm test` 裡，改到 `typescript` 清單的 PR 和合併佇列都跑（不到 1 秒；清單見 `.github/README.md`「必要檢查在 PR 階段照路徑跳過」，`worker/` 整個在裡面）。第 3 層約 107 秒，幾乎是這個檔全部的時間，只在設了 `IAMREAL_SEQUENCE_STORAGE=1` 時跑，沒設時測試的輸出列它為跳過並寫明原因。在這個目錄：

```sh
node --experimental-strip-types --test test/sequence.test.ts                             # 第 2 層
IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts  # 第 2、3 層
```

**什麼時候要跑第 3 層**：改到紀錄規則的狀態怎麼存、怎麼讀的時候，也就是 `src/proof-log.ts` 的 `ruleState`、`keepRuleState`、`accountCards`，`src/card-table.ts`，數卡片查的衍生表（`src/views.ts` 的 `viewOf`、`writeView`、`accountCards`），和這些表的結構；刪掉舊的後端之前也要跑一次。PR 的說明寫跑的結果。為什麼不是每個 PR 都跑：規則本身的不同由第 2 層擋著，存了再讀的不同由第 1 層擋著（標準答案的每一案，每筆之間重啟），兩層都在改到 `typescript` 清單的 PR 和合併佇列跑；第 3 層多守的是長序列累積出來的狀態存了再讀，只有上面那幾處會改變它，而每個 PR 多跑約 2 分鐘（維護者 2026-11-20 決定）。CI 上不在這些路徑有改時自動跑。這是 [#69](https://github.com/iamreal-tw/iamreal/issues/69) 施工時定的（那張票把這個問題留給施工的人），不是量過之後的結論，維護者可以改。理由：`checks.yml` 的工作固定是四個必要檢查，要照路徑多跑一項就得多一個工作流程檔和它在 `test/workflows.ts` 的一份白名單，換來的只是上面那幾處有改時少一個手動的步驟。所以改到上面那幾處、或要刪掉舊的後端時，在這個目錄手動跑 `IAMREAL_SEQUENCE_STORAGE=1 node --experimental-strip-types --test test/sequence.test.ts`，PR 的說明寫結果；沒改到的 PR 寫明沒改到。

要有 `go`：沒有時跳過，但設了 `CI` 或 `IAMREAL_BB` 時沒有 `go` 是失敗，和 `test/workflows.test.ts` 相同。

做的事：

1. **產生一串紀錄。** [`test/sequence.ts`](test/sequence.ts) 的 `generateSequence` 從種子（現在是 1）產生 10,000 筆測試的證明紀錄（兩個平台）的事件。它不知道規則，只記得每張卡片在每個平台想宣告哪個帳號，讓規則的各種情況常常發生：160 張卡片，同一時間只有 8 張在送、每 64 筆換一張，偶爾是剛離開的卡片回來送一筆、日期是 4 天前；每個平台 4 個帳號名稱；一天約 18 筆，日期大多是當天，常常是前一天（午夜前拿的題目），有時往回 2 到 8 天（沒超過和超過檢查 4 的 4 天）、有時往後 1 到 3 天；有時是空的清單、重送最近 30 筆之一的題目、證明不過、沒有一份清冊的日期對得上（含差一天就對得上的）。亂數是自己寫的 mulberry32，只用 32 位元的整數運算，不用 Node 內建的，所以同一個種子產生的序列不隨 Node 的版本改變；同一個種子長一點的序列，開頭就是短的那一串。
2. **Go 算答案。** 測試把序列寫進 `worker/test-output/sequence-…/events.json`，跑 `go test -count=1 -run '^TestSequenceAnswers$' ./prooflog`，環境變數 `IAMREAL_PROOF_LOG_SEQUENCE` 指到那個目錄。`prooflog/sequence_test.go` 用 `prooflog.Rules` 一筆一筆套用，寫同一個目錄的 `answers.json`。兩個檔的格式見下面「交換的檔」。`test-output/` 不進版控（`worker/.gitignore`）：每一項都過時刪掉這個目錄；有任何一項失敗（包括 Go 那邊失敗、最後的現況不同）時留著，失敗的訊息寫著路徑。
3. **比每一筆。** 每一筆的結果（有效或無效、代碼、每個平台的種類）和那張卡片在這一筆之後的狀態（`last_card_proof`、每個名額的 `current`、`last_declared`、`switch_count`；沒有有效紀錄的卡片是空的狀態）。
   - 記憶體那一次另外每一筆比證明紀錄裡最晚的有效日期，每 100 筆比一次每個帳號底下的卡片數（`account_cards`），最後比整個現況（每張卡片的清單，每個帳號底下的卡片）。
   - Durable Object 那一次，每一筆走測試專用建置的 `POST /__test/proof-log/rule-event`，接著重啟證明紀錄的 Durable Object，再從 `POST /api/v1/card-state` 讀那張卡片；它的 `proofs_on_last_date`（後端自己數的，不是規則的狀態）另外和照 Go 的結果數出來的筆數比。`rule-event` 對有效的一筆除了寫卡片的狀態，也照送出一筆的同一段程式寫衍生表（`viewOf`、`writeView`）：數卡片查的是衍生表。這個入口不存紀錄，所以寫完把衍生表記的筆數放回證明紀錄的筆數，物件重啟時才不會當成衍生表沒跟上、拿不存在的紀錄去重建。每 100 筆（共 100 次，最後一筆也是）再從 `POST /__test/proof-log/rule-state` 讀證明紀錄裡最晚的有效日期（`ruleState` 讀出來給規則的那一個）和每個帳號底下的卡片數（部署的 `accountCards` 那一句查詢數的，就是 `201` 回應裡的 `account_cards`：查衍生表 `view_slots`，不讀卡片狀態表；有哪些帳號則是從卡片狀態表列出來的，所以這一步同時比了兩張表對不對得上），和 Go 的比。
4. **遇到第一筆不同就停**，訊息寫第幾筆、哪張卡片、哪個欄位、兩邊的值，例如（把 `accountCards` 的查詢故意改成最多回 1 時）：

   ```
   record 100 of 10000 (seq 100), card 52BSJ2X5Y0JK8VWSEYGDKTAPYQ6GHCSF333XYD5WCR8C8ZYWNW00, accounts[0].account_cards: Go 3, Durable Object 1. The events and Go's answers are kept in /…/worker/test-output/sequence-…
   ```

   Durable Object 讀不出那張卡片時（存著的狀態不合規則，`card-state` 回 `500`，見[讀卡片狀態時的檢查](#讀卡片狀態時的檢查)），訊息寫第幾筆、哪張卡片。
5. **印出統計，設下限。** 每個代碼、每個平台的每個種類都要至少 100 次。另外數下面幾種情境，下限約是種子 1 實際次數的四分之三，換了種子或改了產生器時確認序列還涵蓋它們。情境從事件和 Go 的答案數，不用 `protocol/`（`test/sequence.ts` 的 `scenarios`）。

**交換的檔**是這兩個測試檔之間的約定（`prooflog/sequence_test.go`、`test/sequence.ts`），不在 `spec/` 裡。它們以 `spec/vectors/record-rules.json` 一個案例的樣子為底，因為 Go 和 TypeScript 互不引用、只共用 `spec/`，這是兩邊本來都讀的格式；找到不一致時，最小的重現案例可以直接寫成標準答案的一案。多出來的欄位：

| 檔 | 和標準答案的案例相同的 | 多出來的 |
|---|---|---|
| `events.json` | `name`、`proof_log`、`events`（事件的欄位相同） | `checkpoint_every`：每幾筆列一次帳號 |
| `answers.json` | 上面三項、`results`、`state`（最後的現況，寫法相同） | `rules_version`；每一筆一項的 `cards`（這一筆之後那張卡片的狀態，寫法和標準答案的 `slots` 相同）和 `latest_valid_dates`（到這一筆為止有效紀錄最晚的日期；`prooflog.Rules` 沒有匯出它，由 Go 的測試照規格的定義從 `Rules` 判為有效的紀錄的日期取）；`checkpoints`（每 `checkpoint_every` 筆和最後一筆之後，每個有卡片宣告的帳號和 `AccountCards` 數的卡片數） |

**這一層測不到搬檔。** 長序列走 `rule-event`，不寫 `records`，所以 10,000 筆裡沒有一檔會寫滿。它確認的是卡片狀態存了再讀沒有被改壞；寫滿的檔搬到 R2 之後證明紀錄、卡片現況、衍生表還對，是 [`test/proof-log-files.test.ts`](test/proof-log-files.test.ts) 負責的（`checkProofLog`、`card-state`、頁面、衍生表逐列比對）。

**這一層沒比到的。** `rule-event` 和真的送出一筆共用的只有讀狀態、寫狀態那兩段（`src/proof-log.ts` 的 `ruleState`、`keepRuleState`）、寫衍生表的那兩段（`src/views.ts` 的 `viewOf`、`writeView`）和 `protocol/` 的 `applyRecord`。送出一筆的第 4 段（`#acceptAt`）其餘的部分這裡都沒走到：

- 題目表：`challenge_unknown`、`challenge_used`、計次。用過的題目記在測試專用建置自己的表（`test_used_challenges`），`challenge_reused` 比的是那張表配規則的檢查 2
- 清冊的政策：`crl_stale`、只認最新那一份清冊的樹根，第二新那一份只在清冊剛換時認
- 寫 `records`、證明紀錄那一列的 `count`、`fingerprint` 的交易
- 數 `account_cards` 的查詢在寫入的交易裡跑的那一次（這裡比的是同一句查詢，在交易外面另外叫）

`proof` 和 `root` 兩邊都照事件的旗標回答（`verifies`、`crl_dates`），不驗證證明，也不讀清冊，所以比到的是檢查的先後和檢查 3 的日期範圍（清冊日期的前 1 天到後 3 天），不是驗證器和清冊存檔。這些由 `test/records.test.ts`（每個錯誤代碼和先後順序、題目、清冊、午夜、`201` 的內容）、`test/records-real.test.ts`（真的證明和鏡像抓的清冊）和 `test/records-storage.test.ts`（同時送出、寫到一半失敗、`paused`）守著。

2026-11-27 跑的結果（種子 1，10,000 筆，紀錄規則第 3 版）：Go、記憶體、Durable Object 三邊**沒有一筆不同**，100 次的證明紀錄最晚有效日期和帳號的卡片數也相同，最後的現況也相同，Durable Object 每一筆之後 `card-state` 回的 `proofs_on_last_date` 也和照 Go 的結果數的相同。有效 5,021 筆、無效 4,979 筆（第 2 版時是 4,766 和 5,234：拿掉每天 3 筆和更正之後，原本的 `daily_limit` 多半變成有效，用掉的更換變多，`switch_limit` 也跟著變多）：

| 代碼 | 筆數 | | 種類 | 次數（`test-example`／`threads`） |
|---|---|---|---|---|
| `proof` | 313 | | `first` | 320（160／160） |
| `challenge_reused` | 279 | | `refresh` | 5,412（2,754／2,658） |
| `root` | 292 | | `switch` | 1,483（735／748） |
| `date_order` | 1,413 | | `withdraw` | 984（486／498） |
| `empty` | 281 | | | |
| `switch_limit` | 2,401 | | | |

| 情境 | 怎麼數 | 次數 | 下限 |
|---|---|---|---|
| 跨午夜 | 有效，日期是證明紀錄裡最晚有效日期的前一天 | 843 | 630 |
| 日期往回超過 4 天 | `date_order`，日期早於證明紀錄裡最晚有效日期超過 4 天 | 371 | 300 |
| 剛好往回 4 天而有效 | 有效，日期剛好是證明紀錄裡最晚有效日期的 4 天前 | 62 | 60 |
| 第 5 次更換 | 一個 `switch` 讓那個名額的 `switch_count` 變成 5 | 251 | 165 |
| 第 6 次被擋 | `switch_limit` | 2,401 | 980 |
| 同一天換帳號 | `switch`，任何平台，日期就是那張卡片在這一筆之前的上次過卡日 | 794 | 595 |
| 全部收回後再宣告 | 有效、清單不是空的，那張卡片之前有有效紀錄、一個帳號都沒宣告 | 347 | 230 |
| 帳號被兩張以上的卡宣告 | 有效，之後清單裡有一個帳號被兩張以上的卡宣告 | 4,609 | 3,300 |

下限是 2026-11-20 第 2 版時定的（約是當時次數的四分之三），只有「同一天換帳號」是第 3 版新加的。

量到的時間（Apple Silicon，本機的 workerd 1.20261110.1）：2026-11-20 單獨跑這個檔約 107 秒（2026-11-27 約 126 秒）。Go 算答案（含編譯測試）約 0.7 秒，記憶體 0.07 秒，Durable Object 約 106 秒（含啟動 Worker）：每一筆約 10 ms，是套用、重啟、讀 `card-state` 三次往返，加上 100 次讀 `rule-state`。

## 收水啦

`POST /api/v1/likes` 收一張卡片對一張卡面喊的一聲水啦（ADR-0042，[#747](https://github.com/iamreal-tw/iamreal/issues/747)、[#798](https://github.com/iamreal-tw/iamreal/issues/798)）。介面和錯誤代碼在 [`docs/api/likes.md`](../docs/api/likes.md)；水啦的格式、怎麼驗證、兩個數字怎麼算在 [`spec/like.md`](../spec/like.md)，後端呼叫 `protocol/` 裡的實作，自己不判斷一聲水啦有效或無效。原本這裡收的是卡面票選的選票（`POST /api/v1/ballots`，[#754](https://github.com/iamreal-tw/iamreal/issues/754)）；票選沒有在正式網站上線就換成水啦，那個介面、選票和票數的表、它們的設定值都拿掉了。

一聲水啦用的是過卡的同一份電路：卡片簽的第一段字是那張卡面的水啦場合字串（`iamreal:like-<代號>:0`，測試網站是 `iamreal-test:like-<代號>:0`），第二段是水啦碼。請求沒有卡面的欄位，卡面的代號就在場合字串裡。題目透過 `POST /api/v1/challenges` 取得，和過卡共用同一張題目表：一個題目只能用一次，用在一筆紀錄或一聲水啦。**一個題目第一次送出時當什麼用，之後就只能當那一種**：送過卡用過的題目（不管有沒有寫成一筆）不收水啦，送過水啦的題目也不寫紀錄，都回 `challenge_used`，不算次數（`src/proof-log.ts` 的 `#countSubmission`，表 `challenge_uses`）；收下一聲水啦的題目也不能再用在另一聲，對別張卡面喊的也一樣。理由是紀錄的那一行和水啦的那一行裡都有題目，沒有寫成紀錄的送出在連線紀錄裡也留著內文，內文裡有題目，旁邊是 IP 和過卡裝置編號。同一個題目出現在兩個地方，就看得出那兩行是同一張卡片的，或是那一聲水啦接到過卡的那一筆連線紀錄。

檢查分四段，順序和 `docs/api/likes.md` 的錯誤代碼表相同，停在哪一段就回哪個代碼（例外是第 2、4 段的 `paused`，見第 2 段）：

1. **Worker**：讀請求，檢查每個欄位的格式（`malformed`）；場合字串必須是這個網站的水啦場合字串（`scope`：測試網站只收 `iamreal-test` 的，正式網站只收 `iamreal` 的）；維護者沒有停止收過卡（`paused`）；場合字串裡的卡面在清單裡而且上架中（`face_unlisted`，問[卡面的清單](#卡面的清單)的物件）。停在這一段的請求不算次數，也不問證明紀錄的物件。
2. **Durable Object**（`beginLike`）：題目是後端發的、還沒過期、還沒用過、沒有當過卡送出過（`challenge_unknown`、`challenge_used`），這一次算進題目的五次（第六次起 `challenge_attempts`）。物件的規則版本和程式不同、或正在重建時，這一段和第 4 段回 `paused`，和送出一筆相同。不管停在哪一段，送出水啦都不寫連線紀錄（[連線紀錄](#連線紀錄)「送出水啦不記」）。
3. **Worker**：驗證證明（`proof`）。公開輸入照 `spec/like.md`「Verifying a like」從這一聲水啦自己的欄位重建，最後一個是後端自己算的水啦碼。水啦碼是 `L` 開頭、宣告碼是 `D` 開頭，所以過卡的證明當不成水啦。`test/likes-real.test.ts` 用帶真的證明的水啦看過：最後一個公開輸入是後端算的水啦碼時證明成立，換成同一個場合字串和題目的宣告碼、或把開頭的 `L` 換成 `D`，就不成立；同一份證明配上另一張卡面的場合字串也不成立。水啦的證明也寫不成紀錄：證明紀錄不收水啦場合字串（`scope`）。
4. **Durable Object**（`acceptLike`）：題目再看一次（卡面在不在清單裡不再問：第 1 段問過之後、驗證證明的那一兩秒內才下架的卡面，這一聲照樣收下）；樹根照送出一筆的規則（`crl_stale`、`root`，同一段程式）；一天的上限（`daily_limit`）；然後把這一聲水啦和「題目已經用過」在同一個交易裡寫下。回 `201` 和 `{}`。回應不分這張卡片以前對這張卡面喊過沒有（#747「定了的」第 1 點）。

- **不必有島民證明。** 卡片在一張卡面的水啦場合的匿名編號，和它在證明紀錄裡的匿名編號不同，和它在別張卡面的水啦場合的匿名編號也不同（`spec/scoped-id.md`）。後端查不出喊的卡片有沒有島民證明，也不查。
- **證明紀錄不動。** 收水啦不讀、不寫 `records`、`cards`、`proof_log` 和頁面用的衍生表，也不寫資料儲存桶。`test/likes.test.ts` 在收水啦前後比對資料儲存桶裡 `faces/` 以外的每一個檔、物件存的紀錄、指紋和卡片現況，逐位元組相同。
- **一天的上限**是後端的政策，不是水啦紀錄的規則（ADR-0042）：同一個匿名編號（也就是同一張卡片對同一張卡面）、題目日期是同一天的水啦，正式網站收 1 聲（`src/settings.ts` 的 `PRODUCTION_LIKE_DAILY_LIMIT`，不是設定值），測試網站照設定值 `TEST_LIKE_DAILY_LIMIT`（[設定檔](#設定檔)）。一張卡片一天對幾張卡面喊沒有上限。和過卡的[一天的上限](#一天的上限)分開算。`daily_limit` 在證明驗過之後才回，所以只有拿得出這張卡片的證明的人，才問得出它今天對這張卡面喊過沒有。
- **只存通過全部檢查的水啦。** 被擋下的水啦不進這張表。
- **下架的卡面不收**（#747「定了的」第 12 點）：已經收下的水啦留在表裡，重新上架之後照樣收。
- **卡面的代號符合規格的格式才喊得了**（`spec/scope.md`「Face ID」）。上架時照同一個格式檢查代號（[卡面的清單](#卡面的清單)）。在有這項檢查之前上架、代號超過 11 個字元的卡面沒有水啦場合字串，送不出水啦；測試網站的清單裡沒有這樣的卡面（2026-12-02 讀公開的清單檔，十張的代號最長 11 個字元）。
- **停止收過卡時也不收水啦**（[停止和恢復收過卡](#停止和恢復收過卡)）：題目那時本來就不發。
- **限流**：送出水啦在照 IP 的上限裡自己算一類（[限流](#限流)），和過卡的三類互不占用。全站的總量上限數的是 `config?start`：`docs/api/likes.md` 要客戶端在開始喊水啦時照過卡的做法問一次，這樣喊一聲算一次開始。後端不另外數送出水啦的請求，也不檢查送出之前有沒有問過；兩個 app 的喊水啦還沒做。

### 存什麼

表在 [`src/like-table.ts`](src/like-table.ts)，欄位見[Durable Object 裡存的](#durable-object-裡存的)。一列就是那一聲水啦在水啦紀錄裡的那一行，加上從那一行讀出來的日期。

- **沒有時間。** 一聲水啦的日期是題目裡的日期，在那一行裡。
- **沒有不同卡片、不同卡面之間的先後。** `n` 只在同一個匿名編號、同一個水啦場合裡數（第 1 聲、第 2 聲），這是公布時同一個匿名編號的幾行要照的順序（`spec/like.md`「The like log」）。表是 `WITHOUT ROWID`，SQLite 不另外記一個照寫入順序的編號。
- **沒有卡面的欄位。** 是哪一張卡面由場合字串決定；同一張卡片在兩張卡面的兩列，場合字串和匿名編號都不同，表裡沒有東西說它們是同一張卡片的。`test/likes-real.test.ts` 用同一張測試卡片對兩張卡面各喊一聲，比對存下的兩列。
- **沒有請求的資料**：請求編號、IP、過卡裝置編號都不在。送出水啦的請求本來就不帶過卡裝置編號，帶了是 `malformed`。

`test/likes.test.ts` 逐一比對一列的欄位，多一欄就不過。

公布水啦紀錄時另外有一張 `likes_waiting`，記著那一次公布開始之後收下的是哪幾聲，公布成功就清空，沒有時間也沒有先後（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)）。公布一直失敗時它留得比較久，最長到下一個日期的公布開始。

**這不表示後端無法把一聲水啦對到送出它的請求，也不表示後端無法得知同一支手機對哪幾張卡面喊過。** 後端收到的當下同時看得到 IP 和水啦的內容（包括是哪一張卡面），只是不把兩樣記在一起（ADR-0042「Consequences」）。另外有三件事：

- 題目表記著每個題目發出的時間（到毫秒），到題目過期（10 分鐘）、被刪掉為止（[過期的題目怎麼刪](#過期的題目怎麼刪)）。水啦的那一行裡有題目，所以這段時間物件裡查得出一聲水啦的題目是什麼時候發的；同一支手機連續對兩張卡面喊時，兩行的題目發出的時間很接近，先過卡再喊的也一樣，這段時間內都查得出來。
- Cloudflare 自己那一份請求的資料（IP、路徑、時間，31 天，抽樣的，ADR-0022）裡，發題目和送出水啦的請求都可能在。它沒有請求的內文，看不出是哪一張卡面；水啦少的日子，時間加上路徑仍然對得出一點。這一份請求的資料維護者讀得到，連維護者也關不掉。後端自己的連線紀錄不記送出水啦（ADR-0022）：如果記了，那一筆會有收下的時間和 IP，水啦少的日子比對筆數就對得出哪幾列是哪個 IP 送的，所以不記。
- 表存在 Cloudflare 的 Durable Object 裡。它的 SQLite 可以還原到過去 30 天內的任何一個時間點（[Point In Time Recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)），所以持有 Cloudflare 帳號的人，從儲存本身查得出某一列大約是什麼時候寫的，雖然表裡沒有時間；題目表在那些時間點的內容也讀得到。差不多同一個時刻寫入的兩列（兩張卡面的兩聲水啦，或一聲水啦和證明紀錄的一筆），用這個方法看得出時間相近。還原出來的寫入時間，也可以拿去和 Cloudflare 那一份請求的資料對照。後端的程式不做這件事，也沒有存任何讓這件事更容易的欄位；這是不做，不是做不到。

### 每天公布水啦紀錄和數字

程式在 [`src/like-publication.ts`](src/like-publication.ts)，格式照 [`spec/like.md`](../spec/like.md)「The published like logs」「Counting」「The like counts file」。兩個數字、數字檔的寫法和檔名用 `protocol/` 的程式（`countLikes`、`likeCountsFile`、`likeLogFileName`）；行的順序就是 `likes` 表的鍵的順序，每 1,000 行切一個檔也在這裡做：`protocol/` 的 `likeLogFiles` 要把整份水啦紀錄放進記憶體。它是證明紀錄的物件的一件定時工作（`src/proof-log.ts` 的 `#dailyLikes`），一次公布寫這些檔到資料儲存桶：

| 檔 | 內容 | `Content-Type` |
|---|---|---|
| `likes/<代號>/<16 位數字>.jsonl` | 一張卡面的水啦紀錄，每 1,000 行一個檔，照匿名編號排序；沒有水啦的卡面沒有目錄 | `application/x-ndjson` |
| `likes/likes.json` | 數字檔：照哪一天算、每張有水啦的卡面的行數、兩個數字、每個檔的 SHA-256 | `application/json` |

這兩種檔的標頭都有 `Cache-Control: public, max-age=60`。後端寫入時帶 SHA-256，寫完再讀回來，逐位元組核對內容，也核對標頭。

**什麼時候**

- 台灣時間換日後公布一次，和[證明紀錄的公布](#每天換日公布證明紀錄)同一個到期時間，排在同一次 alarm 的最後。數字照公布那一天的台灣日期算，那一天的日期寫在 `likes.json` 的 `date`。
- 一個日期只公布一次。公布成功之後，同一天 alarm 再響、物件重啟，都不寫任何檔，所以檔案逐位元組不變。
- 新的物件第一次啟動那天不公布，從隔天開始。在有這件工作之前就啟動過的物件，換成這一版之後第一次 alarm 就公布。
- 和證明紀錄的公布互不相關：一邊失敗不擋另一邊；`paused`、重建證明紀錄的期間照樣公布水啦紀錄，因為它不讀證明紀錄。

**怎麼寫**

- **一個日期只取一次「那一刻」。** 那個日期第一次嘗試開始時收下的水啦，就是那一天要公布的全部；之後才收下的水啦記在 `likes_waiting`，等下一個日期公布。那一刻存在物件裡，所以失敗後重做、物件重啟，寫出的都是同樣的位元組。如果每次重做都重新取一刻，比對兩次嘗試留下的檔，就看得出中間那幾分鐘收下的是哪幾聲；照匿名編號排序要防的就是這件事（ADR-0042）。一個日期到最後都沒有公布成功，就放棄那一刻，下一個日期重新取。
- **一張卡面一張卡面寫，最後才寫 `likes.json`，再把數字存進 `like_counts`。** 取卡面清單的介面讀的是 `like_counts`，所以它回的就是上一次公布成功的 `likes.json` 裡的數字，不是即時算出的數字。
- **沒有新水啦的卡面不重寫檔。** 收下的水啦不改、不刪，所以行數和上次相同就是同樣的行，`likes.json` 沿用上次存的 SHA-256；數字照樣重算，因為最近 30 天會隨日期變。有新水啦的卡面整份重寫：新的一行照匿名編號插在中間，後面每個檔的內容都跟著變。儲存桶裡沒有 `likes.json` 時，全部卡面都重寫：有人清過 `likes/`。
- **同時在記憶體裡的只有一個檔**，1,000 行、約 20 MB。寫每個檔之前，先讓物件收正在等的請求。算數字時另外要讀那張卡面每一行的匿名編號和日期。
- **儲存桶裡的 `likes.json` 不是這個物件寫的，就什麼都不寫。** 公布過的水啦不收回（`spec/like.md`）。物件記著自己寫過的 `likes.json` 的 SHA-256（要寫之前就先記，所以寫成了但沒收到回應的那一份也認得），開始前讀儲存桶的那一份來比；不是的話，寫一行 `{"event":"like_logs_differ",…}`，照[失敗後多久再試](#過期的題目怎麼刪)再看。會碰到的情況：換了一個新的物件，儲存桶裡還是舊物件的檔；物件的儲存還原到了以前的時間點。
- **公布失敗時**，寫一行 `{"event":"likes_not_published",…}`，1 分鐘後重做；連續失敗時，間隔每次加倍，最長到每小時一次。介面上的數字維持前一次公布的數字。

**檔案和 `likes.json` 有一小段時間對不上。** 檔名每天都相同，沒辦法一次全部換掉：從第一個重寫的檔到 `likes.json` 寫成（下面量到的是幾秒）；中間失敗的話，到重做成功為止。那段時間下載的人，重算的結果會和 `likes.json` 不同，或看到一份水啦紀錄壞掉（新舊的檔混在一起）；快取讓這段時間最多再延長 60 秒。`cmd/iamreal-verify/README.md` 寫了遇到時怎麼做。

**外部檢查不看水啦紀錄的公布。** [從外面定時檢查](../.github/README.md#從外面定時檢查53)的項目裡沒有水啦紀錄，每天的獨立驗證也不重算水啦。公布不成功時，看得到的是即時輸出那一行，和 `likes.json`、取卡面清單的介面上的日期停在前一次公布的日期。

**量到的時間**（2026-12-02，Apple Silicon，本機的 workerd）：一張卡面 5,000 聲水啦（5 個檔，約 100 MB），整次 alarm 7.5 秒，期間一個請求最久等 4.2 秒；隔天沒有新水啦，整次 0.3 秒。量的時候電腦同時在跑別的測試（load average 約 50），空閒時會比較短。Cloudflare 上還沒量。水啦一直留在物件裡，一行約 20 KB，照一個物件 10 GB 的上限（[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)），大約 50 萬聲會達到上限；還沒有把水啦搬出物件的做法。

**測試**：`test/like-publication.test.ts` 從送出水啦到公布的檔和介面的數字，全部經過 Worker；`test/like-publication-verify.test.ts` 公布 1,011 聲，寫第一個檔的途中再收 23 聲，再讓 Go 的 `iamreal-verify -likes` 從公布的檔重算，和 `likes.json` 比對（要有 `go`）。那些證明是佔位的位元組，兩邊都用假的驗證器；比的是每一行的寫法、順序、樹根、兩個數字和數字檔。

**部署後要維護者做的**

- WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加資料網域的 `/likes/`，照[維護者的說明](#維護者的說明)「一」的式子（那裡已經寫成加上之後的樣子）。
- 部署後第一次公布之後，看 `https://test-data.iamreal.tw/likes/likes.json` 的 `date` 是不是當天，再重算一次：`iamreal-verify -bb <bb 的路徑> -crs <通用參數目錄> -proof-log test -data https://test-data.iamreal.tw/ -likes https://test-data.iamreal.tw/likes/`。

### 清空測試的證明紀錄時

水啦跟著一起清：表在證明紀錄的物件裡，[清空測試的證明紀錄](#清空測試的證明紀錄)是換一個新的物件，新的物件沒有任何水啦。公布過的檔在儲存桶的 `likes/`，要和 `proof-log/` 一起刪（同一節第 3 步）：不刪的話，新的物件不蓋掉它們（`like_logs_differ`），水啦紀錄就不公布；已經不在新的水啦紀錄裡的卡面，目錄也會一直留著。舊的物件還在 Cloudflare 上，連同它存的水啦，之後沒有請求會到它那裡，它也不再做定時的工作。清空那一刻還沒過期的題目和它發出的時間也留在舊的物件裡，不會被刪。

## 頁面和檔案

`/api/` 以外的網址分兩種：頁面由 Worker 產生（[`src/visitor.ts`](src/visitor.ts)），檔案由 Cloudflare 的 Static Assets 直接送，不跑 Worker（[Static Assets](#static-assets)）。

| 網址 | 內容 | 從哪裡來 |
|---|---|---|
| `/` | 首頁（`design/copy/home.md`） | Worker 產生，兩個數字問證明紀錄，示意圖的卡面問卡面的清單（[首頁和 `/why` 的示意圖](#首頁和-why-的示意圖)） |
| `/p/<短編號>` | 島民證明（`design/copy/proof-page.md`） | Worker 產生，問證明紀錄 |
| `/p/<短編號>/card.png?v=<版本號>` | 這張島民證明的連結預覽圖（[每一張島民證明的預覽圖](#每一張島民證明的預覽圖)），PNG | Worker 畫，問證明紀錄；這個資料中心的快取有就不重畫 |
| `/threads/@<名稱>` | 查詢頁（`design/copy/account-page.md`） | Worker 產生，名稱合 Threads 的格式才問證明紀錄 |
| `/proof-log` | 「所有島民證明」頁（`design/copy/proof-log-page.md`，原本叫證明紀錄頁）：`?q=` 是查詢框，`?after=` 是「更多」 | Worker 產生，兩個數字和清單一次問證明紀錄；查詢框轉到查詢頁時不問 |
| `/faq` | 常見問題（`design/copy/faq.md`） | Worker 產生，不問證明紀錄 |
| `/verify` | 如何驗證證明紀錄（`design/copy/verify.md`） | Worker 產生，不問證明紀錄 |
| `/check` | 如何檢查島民證明（`design/copy/check.md`） | Worker 產生，不問證明紀錄 |
| `/prepare` | 用電腦和讀卡機要準備什麼（`design/copy/prepare.md`） | Worker 產生，不問證明紀錄 |
| `/privacy` | 隱私權說明（`design/copy/privacy/`）；每一頁的頁尾和兩個 app 的設定頁連到這裡 | Worker 產生，不問證明紀錄 |
| `/feedback` | 意見回饋（`design/copy/feedback.md`，[回饋](#回饋)）；每一頁的頁尾連到這裡。不送使用統計，只載入表單的程式 `/feedback.js` | Worker 產生，不問證明紀錄 |
| `/developers` | 給開發者（`design/copy/developers.md`）；每一頁的頁尾連到這裡。承諾不寫在這一頁，連到 `docs/developers.md` | Worker 產生，不問證明紀錄 |
| `/why` | 為什麼需要島民證明（`design/copy/why.md`）：原本在首頁的「為什麼」整段和「一起能改變什麼」的三格；首頁的「為什麼」和每一頁的頁尾連到這裡 | Worker 產生，不問證明紀錄；示意圖的卡面問卡面的清單 |
| `/how` | 島民證明如何運作（`design/copy/how.md`）：卡片簽署了什麼、裝置上算了什麼、寫進證明紀錄的有哪些、任何人能驗證哪兩件事、島民證明無法保證的事；首頁的「怎麼做到的」和每一頁的頁尾連到這裡 | Worker 產生，不問證明紀錄 |
| `/llms.txt` | 給 AI 程式助理的索引（`design/copy/developers.md`「llms.txt」，格式照 <https://llmstxt.org/>）：純文字（`text/plain; charset=utf-8`），每個網站都是同一份，寫正式網站的網址；不是頁面，不送使用統計。由 Worker 送、不放 Static Assets，所以 WAF 的限流規則照樣算它，不用加排除 | Worker 產生，不問證明紀錄 |
| `/hang` | 掛上去，沒有帶著一張島民證明時（`design/copy/hang.md`「沒有帶著島民證明時」）；`/hang/<短編號>` 對不到一張有 Threads 帳號的島民證明時轉到這裡 | Worker 產生，不問證明紀錄 |
| `/hang/<短編號>` | 掛上去，帶著一張島民證明（`design/copy/hang.md`） | Worker 產生，短編號讀得成才問證明紀錄 |
| `/copy.js` | 複製按鈕的程式，只有 `/faq`、`/verify` 和 `/hang/<短編號>` 載入；在常見問題上也展開網址指到的那一題 | Static Assets 直接送 `site/copy.js`，不跑 Worker |
| `/demo.js` | 掛上去的示範的播放程式（`design/copy/hang.md`「示範」），只有 `/hang` 和 `/hang/<短編號>` 載入 | Static Assets 直接送 `site/demo.js`，不跑 Worker |
| `/deck.js` | 首頁那一疊示意卡和結尾那一排卡的程式（`design/copy/home.md`「現在有幾張」「示意圖的卡面」），只有首頁載入 | Static Assets 直接送 `site/deck.js`，不跑 Worker |
| `/count.js` | 訪客頁面的使用統計（ADR-0032、ADR-0039，`spec/counts.md`），上面每一頁回 `200` 時都載入，`/feedback` 除外 | Static Assets 直接送 `site/count.js`，不跑 Worker |
| `/feedback.js` | 意見回饋的表單的程式，只有 `/feedback` 載入：算出要帶的裝置欄位；網址的 `#` 後面是請求編號時，填成內文的第一行；在瀏覽器裡重新存檔選好的截圖；送出、顯示結果。句子都在頁面上 | Static Assets 直接送 `site/feedback.js`，不跑 Worker |
| `/pages.css` | 訪客頁面的樣式表 | Static Assets 直接送 `site/pages.css`，不跑 Worker |
| `/og-image.png` | 連結預覽圖（`design/copy/proof-page.md` 第 7 段「預覽圖」） | Static Assets 直接送 `site/og-image.png`，不跑 Worker |
| `/favicon.ico` | 網站的圖示：每一頁的 `<link rel="icon">` 指到這裡，瀏覽器和連結預覽也會自己來要（[#356](https://github.com/iamreal-tw/iamreal/issues/356)） | Static Assets 直接送 `site/favicon.ico`，不跑 Worker |
| `/proof` | 過卡的頁面：`web/` 建置的 `index.html`；`/proof/` 和 `/proof/index.html` 轉（`301`）到 `/proof` | Static Assets 直接送 `site/proof/` 的檔，不跑 Worker |
| `/proof/…` | 那份建置的其他檔案 | 同上 |
| 其他網址 | 「找不到這一頁」（`design/copy/not-found.md`），`404` | Worker 產生，不問證明紀錄 |

**連結預覽圖除了有帳號的島民證明頁，每一頁都是同一張。** 有連結預覽（`og:title`）的每一頁，`<head>` 都多五行：`og:image` 是 `https://<網站的網域>/og-image.png?v=<圖的 SHA-256 前 12 碼>`（測試的證明紀錄是 `test.iamreal.tw`，正式的是 `iamreal.tw`，`src/settings.ts` 的 `SITE_HOSTS`），加上 `og:image:type`、`og:image:width`、`og:image:height`（`image/png`、1200、630）和替代文字 `og:image:alt`（逐字照 `design/copy/proof-page.md` 第 7 段）。圖是 `design/screens/og-image.png` 的拷貝，上面沒有帳號名稱、日期、島民編號，不隨頁面改變。例外是對到一張自然人憑證、而且它現在有 Threads 帳號的島民證明頁：圖是這張島民證明卡（下一節）。沒有連結預覽的頁面（查詢頁打了不合 Threads 格式的名稱）也沒有圖。過卡的頁面 `/proof` 是 `web/` 的建置，沒有連結預覽，也沒有圖。`test/pages.ts` 的 `getPage` 對每一頁檢查這五行；用卡的圖的島民證明頁，`getPage` 只看 `og:image` 的網址是這一頁的卡的、`og:image` 一共五行，五行的值由各自的測試用 `cardImageMeta` 檢查。

**圖的網址帶圖的雜湊**（[#631](https://github.com/iamreal-tw/iamreal/issues/631)）。Threads 這類平台照圖的網址快取預覽圖，網址沒變就不重抓；換了圖，網址跟著變，平台就會去抓新的。雜湊不是每次請求時算的：`scripts/site-files.ts` 拷貝圖的時候一起寫出 `src/pages/og-image-path.ts`（`OG_IMAGE_PATH`），頁面照它寫。查詢字串不影響 Static Assets：`/og-image.png?v=…` 送的是同一個檔，也不跑 Worker（`run_worker_first` 的 `!/og-image.png` 只比路徑）。換了 `design/screens/og-image.png` 卻沒重跑那支腳本的話，`test/pages.test.ts` 不過（它自己從圖算雜湊，不讀 Worker 的程式），部署前的檢查也不過（`checkOgImagePath`）。

**圖示每一頁都是同一個。** 每一頁的 `<head>` 都有 `<link rel="icon" href="/favicon.ico">`（`src/pages/layout.ts` 的 `FAVICON_PATH`；過卡的頁面 `/proof` 也是，`web/index.html`），指到 Static Assets 送的 `site/favicon.ico`：瀏覽器和 Threads 這類連結預覽不看那一行、直接要 `/favicon.ico` 的，拿到的也是同一個檔（Threads 怎麼取圖示還不知道，兩種都放）。圖案是頁首的記號（`LOGO`），顏色照 `design/tokens.json`，16、32、48 像素三張 PNG 包在一個 ICO 裡，由 `scripts/favicon.ts` 用這台電腦的 Chrome 畫（改了記號時手動跑；部署和建置都不跑）。和 `pages.css`、`copy.js` 一樣在版控裡，帶訪客頁面的標頭、`Cache-Control: no-cache` 和 `ETag`；`Content-Type` 是 Static Assets 照副檔名給的。兩個 app 的圖示是同一個記號放在白底上（[#490](https://github.com/iamreal-tw/iamreal/issues/490)）。

「找不到這一頁」和其他頁面一樣有導覽列、頁尾，測試的證明紀錄時有標示和 `noindex`，快取 60 秒；舊後端對這種網址回的是純文字。`/api/` 底下不認得的路徑不是這一頁，是介面自己的 `404`（JSON）。資料網域上紀錄檔的路徑 `/proof-log/…`（舊後端把紀錄檔放在這個網域，現在只在資料網域）和沒有 `@` 的 `/threads/<名稱>` 也是這一頁。

首頁、島民證明、導覽列、頁尾和其他每一頁上連到這個網站的連結都回 `200`，不轉址（`test/site-pages.test.ts` 逐一打開；`/proof` 用一份代替 `web/` 建置的檔）。

**`/copy.js` 是檔案，和樣式表一樣由 Static Assets 送**：`site/copy.js` 是從舊後端逐位元組搬過來的，之後加了常見問題展開網址指到的那一題的幾行（[#343](https://github.com/iamreal-tw/iamreal/issues/343)），帶訪客頁面的標頭、`Cache-Control: no-cache` 和 `ETag`，帶著 `If-None-Match` 再要一次時回 `304`。和舊後端不同的地方：`ETag` 的值是 Static Assets 給的（舊後端是 SHA-256 的前 8 個位元組）；其他方法的 `405` 沒有 `Allow`；設定讀不出來時照常送。`Content-Type` 本機是 `text/javascript; charset=utf-8`，和舊後端相同；Cloudflare 上是 `text/javascript`，不帶 `charset`（樣式表線上也是 `text/css`，不帶；見 [Static Assets](#static-assets)「Cloudflare 上看過的」）。這對 `copy.js` 沒有影響：檔裡 ASCII 以外的字只在開頭的註解（兩行，`LC_ALL=C grep -n '[^ -~]' site/copy.js`），程式本身全是 ASCII，照哪一種編碼讀都一樣。之後要在這個檔的程式裡寫 ASCII 以外的字時再看：沒有 `charset` 時瀏覽器用載入它的頁面的編碼來讀（HTML 標準的 [fetch a classic script](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-classic-script) 把頁面的編碼當成後備），而這裡的頁面都是 `text/html; charset=utf-8`。

- **樣板和複製按鈕的程式是舊後端的，樣式表照新的設計。** `src/pages/` 的 HTML 照舊後端的樣板逐段搬過來，`site/copy.js` 是舊後端的那一支（後來多了常見問題的幾行）；舊後端刪掉之前，測試核對過 `copy.js` 和當時的 `site/pages.css` 和舊後端的逐位元組相同。之後導覽列、頁尾和整站的外觀換成 `design/DESIGN.md` 的（[#283](https://github.com/iamreal-tw/iamreal/issues/283)）：`site/pages.css` 的 `:root` 每一個值和 `design/tokens.json` 同名的相同，顏色只從那裡來，`760px` 以下換成手機的排法，`1100px` 以下導覽列的連結收進「選單」（`test/style-sheet.test.ts`）；各頁自己的排法等各頁的票：首頁、島民證明頁、查詢頁、用電腦和讀卡機要準備什麼（`/prepare`）、常見問題（`/faq`）、如何驗證證明紀錄（`/verify`）、如何檢查島民證明（`/check`）、掛上去（`/hang`）、給開發者（`/developers`）、為什麼需要島民證明（`/why`）、島民證明如何運作（`/how`）、所有島民證明（`/proof-log`）已經照 `design/DESIGN.md` 排，其他頁現在仍是一欄。畫面上的每一句寫在樣板裡，逐字照 `design/copy/`；測試（[`test/pages.test.ts`](test/pages.test.ts)、[`test/copy.ts`](test/copy.ts)）直接讀 `design/copy/` 的每一段，確認那一種情況的每一句都在頁面上、順序相同。
- **放進 HTML 的值一律跳脫。** 樣板是 `src/pages/html.ts` 的 `html` 標籤：放進去的字串全部跳脫，只有這個標籤自己產生的片段不跳脫。訪客打的網址、證明紀錄裡的帳號都走這一條。
- **頁面只有自己網域的程式**：沒有行內的程式、沒有行內樣式、沒有事件屬性，不設 cookie。回 `200` 的每一頁載入使用統計的程式 `/count.js`（下一點），意見回饋 `/feedback` 除外，它只載入表單的程式 `/feedback.js`（[回饋](#回饋)）；常見問題、如何驗證證明紀錄和帶著島民證明的掛上去另外載入 `/copy.js`（`<script src="/copy.js" defer>`），掛上去的兩頁（`/hang`、`/hang/<短編號>`）載入示範的播放程式 `/demo.js`（再下一點），首頁載入那一疊卡的程式 `/deck.js`（[首頁和 `/why` 的示意圖](#首頁和-why-的示意圖)）。這些頁的 CSP 多 `script-src 'self'` 和 `connect-src 'self'`（[頁面送的標頭](#頁面送的標頭)）。「找不到」的 `404`、人太多的 `429`、轉址、`405`、`500` 沒有程式。程式只讓「複製」的按鈕出現、按了複製；沒有程式時按鈕藏著，要複製的字照樣在頁面上選得起來。常見問題上，程式只做一件事：網址指到某一題（`/faq#<id>`）時，打開那一題的 `<details>`（頁面打開時，和 `#` 後面改變時）。每一題本身是 `<details>`，瀏覽器捲到它但不會打開它（瀏覽器只打開包著目標的 `<details>`）；沒有程式時題目照樣點得開，連到某一題時捲到那一題的題目，只是不自動展開。只收 `GET` 和 `HEAD`，其他方法回 `405`。產生頁面時只讀請求的方法和路徑，「所有島民證明」頁另外讀網址的查詢（`q`、`after`）。
- **訪客頁面送使用統計**（ADR-0032、ADR-0039，[#275](https://github.com/iamreal-tw/iamreal/issues/275)）：回 `200` 的每一頁在 `<head>` 載入 `<script src="/count.js" defer data-page="…">`，`data-page` 是 `spec/counts.md`「Pages」的代碼；島民證明那一頁多一個 `data-short-id`，是網址裡那張證明的短編號（標準寫法）。HTML 是頁面的種類和網址決定的，每個人看到的仍然相同，快取不受影響（ADR-0023）。程式做的事：
  - 頁面打開時送一筆 `page`：頁面的種類，島民證明的短編號，`source`。按上一頁、下一頁從瀏覽器的快取回來時不再送。`source` 是 `document.referrer` 的主機名稱，合 `spec/counts.md` 的格式才帶。完整的 `Referer`、網址的查詢和 `#` 後面都不送、不讀
  - 按了標了 `data-count` 的元素時送那個動作：每一個連到 `/proof` 的連結標 `start_card_proof`，帶著島民證明的掛上去那一頁的「複製連結」標 `copy_proof_link`（`test/pages.ts` 的 `getPage` 檢查每一頁每一個 `/proof` 的連結都有標）。在島民證明那一頁按的，使用統計也帶短編號，維護者才數得出每張證明帶來幾次開始過卡（#275 2026-11-27 的留言）。「下載 app」的連結還沒有（[#457](https://github.com/iamreal-tw/iamreal/issues/457)）；展開了哪一題常見問題不在表上，不送
  - 每一筆帶造訪編號、瀏覽器和作業系統的大類（`protocol/src/families.ts`，和過卡的頁面同一份），沒有別的。造訪編號是 16 個隨機位元組，存在分頁的 `sessionStorage`（`iamreal.visit_id`），每次送都重新讀：分頁關掉就沒了；過卡的頁面打開時把它刪掉、不讀（`web/src/counts.ts` 的 `endVisit`），之後再打開的訪客頁面換一個新的。這支程式不讀 `localStorage`，讀不到過卡裝置編號。Do Not Track、Global Privacy Control 照樣送
  - 請求是 `POST /api/v1/counts`，`credentials: "omit"`、`referrerPolicy: "no-referrer"`、`keepalive`：點了連結離開頁面時也送得出去；不等回應、失敗不重送。頁面本來就是 `Referrer-Policy: no-referrer`，使用統計的請求不帶這一頁的網址
  - 擋掉這支程式時頁面照常顯示，只是數不到（`web/test/worker-card-proof.ts` 擋掉它看過）
  - `site/count.js` 由 `scripts/site-files.ts` 寫出，提交進版控：`protocol/src/families.ts`（去掉型別），`protocol/src/counts.ts` 的三個值（造訪編號的鍵名 `VISIT_ID_KEY`、編號的格式 `COUNT_ID`、來源的格式 `SOURCE`），再接 `count/visitor.js`。`test/count-script.test.ts` 檢查版控裡的那一份就是這樣寫出來的，並在假的頁面裡跑它，看送出的每一筆都是表上收的；在真的瀏覽器裡對本機的 Worker 跑一次是 `web/test/worker-card-proof.ts`
- **頁面的請求不進連線紀錄**（[連線紀錄](#連線紀錄)只記送出一筆的請求），回答了就不寫任何東西；例外是首頁和 `/why` 讀不到卡面的清單時寫的一行（[首頁和 `/why` 的示意圖](#首頁和-why-的示意圖)），和限流的綁定出錯時寫的一行（[限流](#限流)）。後端自己出錯時回 `500`（純文字），寫一行：`{event: "internal_error", page, where, error}`，`page` 是哪一種頁面（`home`、`card`、`card_image`、`face_picture`、`face_thumbnail`、`face_small`、`account`、`proof_log`、`hang`、`faq`、`verify`、`check`、`prepare`、`privacy`、`developers`、`why`、`how`、`feedback`、`llms_txt`、`none`），不含短編號、帳號和網址的任何部分。檔案的請求不跑 Worker，後端的程式對它們什麼都不寫。

### 每一張島民證明的預覽圖

對到一張自然人憑證、而且它現在有 Threads 帳號的島民證明頁，連結預覽圖是這張島民證明卡（`design/copy/proof-page.md` 第 7 段「預覽圖」，[#694](https://github.com/iamreal-tw/iamreal/issues/694)）：`og:image` 是 `https://<網站的網域>/p/<短編號>/card.png?v=<版本號>`，替代文字是卡上的字。全部收回、短編號對到兩張以上、對不到任何卡片的頁面，照舊用全站那一張。

**版本號**（[`src/pages/card-image.ts`](src/pages/card-image.ts) 的 `cardImageVersion`）是下面六行（每一行後面接一個換行，UTF-8）的 SHA-256 的前 12 個十六進位字：

```
iamreal card image <畫法的版本，DRAWING>
face <卡面的名稱：程式畫的那一張是 island，清單裡的卡面是它的代號>
account <帳號名稱，不帶 @>
checked <上次用自然人憑證簽署的日期，YYYY-MM-DD>
ordinal <第幾張，十進位>
over <none 或 three-months：上次用自然人憑證簽署超過 90 天（台灣日期）是 three-months>
```

圖上畫的每一樣東西都在這六行裡，所以任何一樣變了網址就變，平台下次讀這一頁時就會去抓新的圖；沒變的時候網址不變（`test/pages.test.ts` 檢查換了帳號和日期的網址不同、隔一天沒變的相同）。改了畫法、會動到任何一個像素的，`DRAWING` 加一：`test/card-image.test.ts` 釘著三張卡的像素的 SHA-256，畫法變了它不過，訊息會提醒。持卡人做完之後分享的連結帶同一個版本號：`POST /api/v1/records` 的 `201` 回 `card_image_version`，是用和島民證明頁同一份的 `cardImageOf`、`cardImageVersion`，從寫入這筆紀錄之後的檢視表算的（`src/api.ts`），裝置把它接在島民證明的網址後面（`?v=`，`spec/records-response.md`）；島民證明頁收到帶 `?v=` 的網址照常顯示同一頁。清單裡的卡面上架之後不會變（[卡面的清單](#卡面的清單)），所以 `face` 寫它的代號就夠了。

**送圖。** `GET`、`HEAD` `/p/<短編號>/card.png`：

- 短編號要是標準寫法；讀不成、不是標準寫法的，不問證明紀錄，回「找不到這一頁」（`404`）
- 讀得成的，每一次都問證明紀錄，和島民證明頁一樣。現在對不到這樣的卡（全部收回、對到兩張以上、找不到），回 `404`，不管哪裡的快取存著舊的圖
- `v` 和現在的版本號相同：回 PNG（`image/png`），`Cache-Control: public, max-age=31536000, immutable`（`src/headers.ts` 的 `CARD_IMAGE_CACHE`），帶訪客頁面的標頭。同一個版本號的圖永遠相同，所以可以放一年
- `v` 是別的（包括以前對過的版本號）或沒有：轉（`302`）到現在的版本號，快取 60 秒。平台留著舊的網址時，拿到的是現在的卡，卡上寫著它自己的日期
- 版本號對了，才查這個資料中心的快取（Cache API，`caches.default`，鍵是帶版本號的網址）：有就直接送，不重畫；沒有才畫，畫完放進去。快取省的是畫圖，不省問證明紀錄。Cloudflare 上 Worker 前面沒有快取（[維護者的說明](#維護者的說明)「三」），這是 Worker 自己的快取，不是設定。圖的請求一樣算在照 IP 的「頁面」那一類
- 後端出錯的那一行，`page` 是 `card_image`

**怎麼畫。** 收到請求時在 Worker 裡畫，不引用別的套件：

- [`src/raster.ts`](src/raster.ts) 把填滿的形狀畫進 RGB 的畫布，每個像素照形狀蓋住它的面積塗色，再寫成 PNG。卡的影子是圓角矩形模糊之後的樣子：每個像素照它離矩形邊緣的距離算深淺（和瀏覽器畫的差在四個角，那裡會深一點）。算面積的 `line` 是 [font-rs](https://github.com/raphlinus/font-rs)（Raph Levien，Copyright 2015 Google Inc.，Apache License 2.0）`src/raster.rs` 的 `draw_line` 改寫成 TypeScript；每一行用 Sub 濾波，用執行環境的 `CompressionStream("deflate")` 壓縮
- [`src/pages/card-image.ts`](src/pages/card-image.ts) 照樣式表（`site/pages.css` 的 `.proof-card`）排卡面、記號和卡上的字，用卡寬的百分比；卡的兩層影子照卡寬 600 時的像素等比例放大；1200 × 630 的白底，只有卡，在中間，上下留 36 像素；超過三個月時卡下面多琥珀色、粗體的那一行，在圖的中間，卡跟著縮小。字、記號、帳號的字級和頁面上的卡用同一份（`src/pages/proof-card.ts` 的 `CARD_NAME`、`CARD_SAY`、`CARD_SIGNED`、`accountSize`，`src/pages/layout.ts` 的 `LOGO_DRAWING`）。帳號在它的字級放不進卡時不畫，丟出錯誤：`accountSize` 照同一份外框的寬度選字級，`test/proof-card.test.ts` 檢查 30 個最寬的字母也放得下
- 字的外框在 [`src/pages/card-glyphs.ts`](src/pages/card-glyphs.ts)，由 [`scripts/card-glyphs.ts`](scripts/card-glyphs.ts) 寫出（改了圖上的字時手動跑，部署和建置都不跑）：帳號名稱是 `design/fonts/` 的源流明體子集，其餘是 Noto Sans TC（頁面的黑體寫的是系統的字型，Worker 裡沒有，用頁面列的其中一個）的 700（「島民證明」、琥珀色那一行）和 500（第幾張、日期、那一句）。腳本從 Google Fonts 的程式庫釘 commit 下載 Noto Sans TC、先核對 SHA-256 才讀，用釘版本的 fonttools（`uv run --with`）讀出外框；每一種字都收整段可列印的 ASCII。授權是 SIL OFL 1.1，附在 [`scripts/card-glyphs-OFL.txt`](scripts/card-glyphs-OFL.txt)
- 和頁面上的卡的差別：不做字距調整（kerning）；字和字之間加的間距（`letter-spacing`）和頁面相同。數字和頁面相同：第幾張和日期用 Noto Sans TC 的等寬數字（`tnum`）

**量到的**（2026-12-01，Apple Silicon）：

| | 中位數 |
|---|---|
| Node 25，畫一張（`drawCardImage`） | 12 ms |
| Node 25，寫成 PNG（`png`，約 100 KB） | 19 ms |
| 本機的 workerd，第一次要一張圖（問證明紀錄、畫、寫 PNG、放進快取），從測試的程序經 HTTP 量 | 32 ms（12 張：28 到 62 ms） |
| 本機的 workerd，再要同一張（問證明紀錄，快取有，不重畫） | 8 ms |
| 本機的 workerd，島民證明頁（多算一次版本號） | 9 ms |

這張表是 #715 之前量的；之後畫一張多了卡的兩層影子和記號，還沒有重量（同一台電腦忙的時候量到畫一張和寫成 PNG 差不多久）。本機的 workerd 不限 CPU，這些數字只說明量級。一張卡的一個版本，在一個資料中心的快取還留著時不重畫（同時進來的第一批請求各畫一次，快取也可能提早清掉）；Cloudflare 上的 CPU 時間合併後在儀表板的 Metrics 看。不夠時改成寫進紀錄時先畫好存起來（#694）。

### 讀證明紀錄經過一個介面

頁面要的資料只從 [`src/page-data.ts`](src/page-data.ts) 的 `PageData` 拿（ADR-0026）：首頁的兩個數字、一個短編號對到的卡片、把名額給了一個帳號的卡片、「所有島民證明」頁的兩個數字和一段紀錄（同一次讀）。現在的實作 `pageDataOfProofLog` 問證明紀錄的 Durable Object；用哪一個實作只寫在 `src/index.ts` 一處。之後讀取要搬出 Durable Object（ADR-0026 的 Consequences），換的是這一塊，頁面的程式不動。

- **格式不對的短編號不問 Durable Object**：照 `spec/scoped-id.md` 的寬鬆讀法（`protocol/` 的 `readShortIdInUrl`，讀 `spec/vectors/scoped-id.json`）讀不成 10 個字元的，直接回「找不到這張島民證明」那一頁，`404`。讀得成、但寫法不是標準的那一種（小寫、`O`、`I`、`L`），`301` 轉到標準寫法，也不問。掛上去的 `/hang/<短編號>` 讀法相同，讀不成的 `302` 到 `/hang`，也不問。
- **格式不對的帳號不問 Durable Object**：查詢頁的名稱先把 A–Z 轉成小寫，不合平台表裡 Threads 的格式就直接回「Threads 沒有這樣的帳號名稱」那一頁，`404`；有大寫的 `301` 轉到小寫。「所有島民證明」頁的查詢框是 Threads 的名稱時 `303` 轉到查詢頁，也不問。測試把 Durable Object 弄成什麼都不答來確認這幾種照樣回答。
- **查詢框去掉前後的空白，照舊後端的 `strings.TrimSpace`**：Go 的空白（`unicode.IsSpace`）和 JavaScript 的 `trim` 差兩個字元：U+0085 Go 算空白，U+FEFF 不算。這裡照 Go。
- **掛上去的示範**（`/hang`、`/hang/<短編號>`，`design/copy/hang.md`「示範」，[#371](https://github.com/iamreal-tw/iamreal/issues/371)、[#372](https://github.com/iamreal-tw/iamreal/issues/372)）：頁面裡多一個送出時隱藏的區塊（五個示意畫面，寫著這張卡片的帳號和網址，`/hang` 寫固定的例子）和一個資料區塊 `<script type="application/json">`，內容是 `design/motion/hang.json`；瀏覽器不執行它。播放程式 `/demo.js` 載入後才顯示示範和它的小標、隱藏四張靜態圖和結果圖；示範停在第一格，按「播放教學」才播（[#882](https://github.com/iamreal-tw/iamreal/issues/882)）；播放程式沒有載入時，頁面和原本相同。`/hang/<短編號>` 原本就准本站的程式（`script-src 'self'`）；`/hang` 原本完全不准程式，為了示範改成相同（[#369](https://github.com/iamreal-tw/iamreal/issues/369)，維護者 2026-11-26 同意），它只載入 `/demo.js`，不載入 `/copy.js`（那一頁沒有複製的按鈕）。
  - **示範有兩個版本**（回到「連結」那一頁後，iPhone 按右上角的「完成」，Android 按左上角的 ✕）：頁面同時帶著兩個版本要按的那一顆，由播放程式在瀏覽器裡看 `navigator.userAgent` 選（有 `Android` 的是 Android 的版本，其餘是 iPhone 的）。後端送給每一種裝置的頁面相同，不讀 `User-Agent`，回應不帶 `Vary`，頁面的快取不受影響。規格（[#369](https://github.com/iamreal-tw/iamreal/issues/369)）原本寫伺服器選；改成瀏覽器選的理由在那張票 2026-11-26 的最後一則留言
  - `site/demo.js` 由 `scripts/site-files.ts` 從兩個檔寫出，提交進版控：`src/teaching-animation.ts`（算狀態的函式，去掉型別）和 `demo/player.js`（畫的部分）。`test/demo.test.ts` 檢查版控裡的那一份就是這兩個檔寫出來的，而且它算的狀態和 `spec/vectors/teaching-animation.json` 的答案相同
  - 播放程式不向任何地方要資料、不寫 cookie、不改網址，也不在元素上寫樣式：會動的部分是它把時間表每一秒六十個時刻的狀態交給瀏覽器的 `Element.animate`。`test/site-pages.test.ts` 檢查程式裡沒有那些字
  - 後端的程式不引用 `worker/`、`protocol/` 以外的檔，所以時間表有一份拷貝 `src/pages/hang-timeline.ts`，同一支腳本寫出，同一個測試核對
  - 在瀏覽器裡的行為（播到最後一格、停止、再看一次、標出現在的一步、沒有程式時是靜態圖）由 `web/test/worker-card-proof.ts` 檢查
- **快取**：Worker 產生的每一頁都帶 `Cache-Control: public, max-age=60`，查不到的 `404` 和轉址（`301`、`302`、`303`）也一樣（ADR-0026：Workers 的快取打開時，沒帶的話它會把 `404` 放更久；現在沒有打開，見這一點的最後）；常見問題、如何驗證證明紀錄、`/hang` 不問證明紀錄，也用同一個值，不分兩種。所以一筆紀錄寫入後，頁面最慢 60 秒後跟上；Worker 自己不另外存一份，每個跑到 Worker 的請求都問當下的證明紀錄。**這個標頭現在只對瀏覽器和中間的代理有用：Cloudflare 上 Worker 前面沒有快取**，每一個跑到 Worker 的頁面請求都跑一次 Worker（量到的和文件：[維護者的說明](#維護者的說明)「三」第 2 題；要不要打開在 [#472](https://github.com/iamreal-tw/iamreal/issues/472)）。舊後端把證明紀錄頁（現在的「所有島民證明」頁）的兩個數字在記憶體裡留 60 秒、頁面帶 `no-cache`；這裡數字每次都問，快取靠回應的標頭。樣式表和 `/copy.js` 帶 `no-cache`，靠 `ETag` 重新確認（寫在 `site/_headers`）。`/api/` 的回應是 `no-store`，`405` 和 `500` 也是。
- **首頁的兩個數字**：現在把 Threads 的名額給了某個帳號的卡片有幾張；其中上次過卡日在今天往回 90 天以內（含第 90 天）的有幾張，今天照台灣的日期。一個查詢、一個索引（`src/views.ts` 的 `counts`）。
- **頁面只列 Threads**（`src/pages/proof.ts` 的 `PLATFORM`）：測試的證明紀錄另一個平台 `test-example` 的帳號不出現在頁面上。

### 頁面用的衍生表

證明紀錄的 Durable Object 裡 `view_` 開頭的五張表（[`src/views.ts`](src/views.ts)）。前四張的內容和舊後端的四張相同，`view_ordinals` 是順序號碼（[#299](https://github.com/iamreal-tw/iamreal/issues/299)）加的：

| 表 | 一列是什麼 |
|---|---|
| `view_state` | 只有一列：衍生表反映到第幾筆紀錄 |
| `view_cards` | 一張有過有效紀錄的卡片：短編號、第一次過卡日、上次過卡日、過卡幾次 |
| `view_slots` | 一張卡片在一個平台的名額：現在的帳號、從哪一天哪一筆開始、更換過幾次、上次過卡日 |
| `view_history` | 一筆有效紀錄在一個平台做了什麼：種類、是不是收回之後、之前和之後的帳號 |
| `view_ordinals` | 一張有過有效紀錄的卡片的順序號碼（`spec/record-rules.md`「The ordinal」）：卡片第一筆有效紀錄寫入時給下一個號碼，之後不變（`view_ordinals_card` 是一張卡片一列的唯一索引）。`test/views.test.ts` 拿標準答案的 `ordinals` 逐案比對。不分場合字串，整份證明紀錄一起數；每個網站照自己的證明紀錄數，測試網站的號碼和正式網站的無關。島民證明頁卡片右上角的「第 N 張」和送出一筆的 `201` 回應的 `ordinal`（分享的預填文字用，[#300](https://github.com/iamreal-tw/iamreal/issues/300)）讀它 |

- **和紀錄在同一個交易寫**（[寫入是一個交易](#寫入是一個交易)）。寫進去的是紀錄規則算出來的種類和前後的狀態，這裡不判斷任何一筆是哪一種。
- **可以整份重建。** 物件啟動時，衍生表反映到的筆數和證明紀錄的筆數不同就清掉重寫（`src/proof-log.ts` 的 `#fillViews`；上一次重建失敗、等的時間還沒到時例外，見下面「重建失敗會自己再試」）：照序號讀每一行，用 `protocol/` 的 `applyList`（紀錄規則的檢查 5、6 和之後的狀態）從空的狀態一筆一筆重算。紀錄都是寫入時過了檢查 1 到 4 的，所以只重算後半。重建會發生在三種時候：物件是這幾張表出現之前建的（表的版本沒有變，`CREATE TABLE IF NOT EXISTS` 補上空表），衍生表被清掉，或衍生表是 `view_ordinals` 出現之前填好的：`view_cards` 有卡片、`view_ordinals` 是空的（`ordinalsOwed`），反映到的筆數雖然對，物件啟動時也整份重建；`paused` 時不重建，其他頁面照常，只有島民證明回 `500`（它要寫號碼）。順序號碼只在衍生表裡，不在卡片狀態表、不進卡片狀態檔：它不影響任何一筆紀錄有效或無效，重算得出來；`test/sequence.test.ts`、`test/proof-log-files.test.ts` 確認和 Go 算的相同。測試確認重建的結果逐列和一筆一筆寫的相同，頁面也相同。重建讀紀錄的地方有兩個，做法因此分兩種：
  - **紀錄都還在物件裡**（還沒有任何一檔搬到 R2）：一個交易做完，在物件啟動的當下，第一個請求之前。哪一筆讀不懂或規則不接受，整個重建就不算數，衍生表維持原樣。「失敗就維持原樣」只在這一種成立。
  - **有紀錄檔已經搬到 R2**：先清空，再一檔一檔從 R2 讀（每一檔核對 SHA-256 是 `full_files` 記的那一個、剛好 1,000 行），一檔一個交易寫進衍生表，最後寫物件裡還留著的紀錄。讀 R2 是非同步的，所以這一種不在啟動的當下做完：物件先啟動、照常回答，重建在背景進行，做完之前衍生表算沒跟上（見下面）。中途失敗時衍生表停在做到的那一檔（不是維持原樣：開頭就清空了），仍然算沒跟上，之後從頭再來。沒有用 `blockConcurrencyWhile` 把請求擋到重建做完：它有 30 秒的上限，超過物件會被重設（[Durable Object State](https://developers.cloudflare.com/durable-objects/api/state/)：「there is a 30 second timeout applied when executing the callback. If this timeout is exceeded, the Durable Object will be reset」，2026-11-20 讀的），而重建的時間隨證明紀錄的檔數變長。重建進行中不搬檔。
- **`paused` 時不重建**：存著的規則版本和程式的不同時，那些紀錄不是這一版規則收下的，不拿這一版去重算種類。衍生表本來就跟到最後一筆的話，頁面照常。
- **重建失敗會自己再試。** 失敗後一分鐘再做一次（`timedWork()` 的一件），連續失敗時等得更久，最長 5 分鐘（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」）。物件啟動時也做一次，但上一次失敗後等的時間還沒到時不做，等 alarm：Cloudflare 上物件沒事做幾秒就休眠、被叫醒時重新啟動，每次啟動都重建的話，等的時間就沒有意義。成功的那一刻頁面和送出就恢復，不必重啟物件。讀 R2 的失敗有會自己好的（逾時、暫時的錯誤），所以要再試。資料或程式造成的失敗（R2 裡的檔不見或被改過、這一版讀不懂的一行、規則不接受的一筆）再試也不會好：**每次嘗試寫一行 `views_not_filled`**，約十分鐘之後是每 5 分鐘一行，直到原因排除。每一次重試做的事照上面兩種：紀錄都還在物件裡時，失敗的那個交易整個退回，衍生表維持原樣；有檔在 R2 時，先清空，重讀前面的每一檔、重寫它們的每一筆，停在失敗的那一檔。
- **衍生表沒跟上時**（物件啟動時決定；重建做完的那一刻改成跟上）：衍生表反映到的筆數和證明紀錄的筆數不同，而且重建失敗、從 R2 的重建還沒做完，或正在 `paused` 不能重建。這時候物件照樣啟動，但不用衍生表：
  - 首頁和島民證明回 `500`（純文字，`no-store`）。不拿沒跟上的衍生表出頁面：那會是「現在有 0 張」，或把一張存在的島民證明說成找不到，還被快取 60 秒。格式不對的短編號和「找不到這一頁」不問證明紀錄，照常。
  - 送出一筆（`POST /api/v1/records`）回 `500` `internal`，和後端自己出錯時相同（`docs/api/card-proof.md`），什麼都不寫，題目不算用過、也不算送過一次。`paused` 時照舊是 `503` `paused`。
  - 拿題目、讀卡片現況、清冊鏡像照常：它們不讀衍生表。
  - 重建失敗時寫一行 `{event: "views_not_filled", error}`。之後照上一條再試，物件啟動時等的時間已經到了也試；原因排除後（例如把 R2 的那一檔放回去、部署了讀得懂那一筆的程式），下一次嘗試就補上。
  - **營運上的後果**：一筆這一版程式讀不懂、或規則不接受的紀錄，或 R2 裡少了一個紀錄檔、內容和寫入時不同，會讓頁面和送出都停在 `500`，直到換上處理得了它的程式、或把那一檔放回去（ADR-0033 的副本）；衍生表本來就跟上的物件不讀 R2 的紀錄檔，不受影響；但已經過卡的人查得到現況，證明紀錄本身（紀錄、卡片狀態、指紋）沒有被動到。後端自己不會寫出這樣的列；會碰到的情況是紀錄規則改了、舊的紀錄照新規則不接受，那照 ADR-0030、ADR-0031 本來就要先處理。
- **重建多久沒有量過。** 一檔要讀 20 MB、讀 1,000 行、套 1,000 次規則。證明紀錄長到幾十檔時，重建的那段時間頁面和送出都是 `500`。頁面的讀取之後要搬出 Durable Object（ADR-0026），到時候這個重建也要跟著重想。
- 日期存成天數（`protocol/` 的 `Day`），頁面的每個查詢各走一個索引：島民證明 `view_cards_short_id`，每張卡片的順序號碼另一個查詢走 `view_ordinals_card`；查詢頁 `view_slots_account`（`cardsOfAccount`，照「從哪一天起」、同一天照那一筆的序號；送出一筆時數卡片也用這個索引，`accountCards`，[寫入是一個交易](#寫入是一個交易)）；「所有島民證明」頁的清單 `view_history_log`（`logRows`，照序號倒著讀 `view_history` 裡 Threads 的列，一筆有效的紀錄一列，再次過卡、收回都在裡面）；兩個數字 `view_slots_recency`。`test/views.test.ts` 確認每個查詢都只讀一個索引的一段、不另外排序。
- **「所有島民證明」頁的「更多」是序號**：`?after=53` 列序號小於 53 的紀錄。序號是紀錄在證明紀錄裡的位置，寫入之後不變，所以上一頁打開之後才寫進來的紀錄排在最上面，不會讓下一頁重複或漏掉。寫法是不是 0、沒有正負號和開頭的 0 的十進位，最大 2⁵³ − 1；讀不成的從最新的開始列。舊的清單照「從哪一天起」排、寫成 `2026-10-01.3`（[#287](https://github.com/iamreal-tw/iamreal/issues/287) 之前），這種網址現在讀不成，從最新的開始列。
- 舊的清單用的索引 `view_slots_latest` 由建表的程式拿掉（`DROP INDEX IF EXISTS`），新的索引補上；表沒有改，`SCHEMA_VERSION` 不變（[兩個版本號](#兩個版本號)）。

### 測試的證明紀錄的標示

`PROOF_LOG_KIND` 是 `test` 時，每一頁最上面有一行 `測試的證明紀錄　不定期清空，上次清空：<日期>`（`design/copy/test-site.md`，[#59](https://github.com/iamreal-tw/iamreal/issues/59) 定的字），`404` 的頁面也有；日期是設定值 `TEST_PROOF_LOG_CLEARED_ON`，寫在 `<time>` 裡，樣式表讓它不折行：手機寬度下整行放不下時，斷在日期之前，不斷在日期中間的連字號。每一頁的 `<head>` 有 `<meta name="robots" content="noindex">`，而且 `/api/` 以外的每個回應都帶 `X-Robots-Tag: noindex`（ADR-0028）：Worker 產生的每一頁（包括「找不到這一頁」、`405`、`500`）由 Worker 加，樣式表、`/copy.js` 和 `/proof` 底下的每個回應由 `site/_headers` 加。正式的證明紀錄都沒有。

- **檔案的 `X-Robots-Tag` 不是 Worker 加的**，是 `site/_headers` 寫的，上傳時就定了，不跟著 `PROOF_LOG_KIND` 變。所以 `_headers` 照證明紀錄的種類各有一份（[`scripts/site-files.ts`](scripts/site-files.ts) 的 `siteHeaders`），版控裡的是測試的證明紀錄的；部署前的檢查核對每個環境的 `_headers` 是它那一種證明紀錄的那一份（[Static Assets](#static-assets)）。
- `TEST_PROOF_LOG_CLEARED_ON` 不是日期時，測試環境的介面和 Worker 產生的頁面都回 `500`（設定在同一處讀，`src/settings.ts`）：寧可不出頁面，也不出一行沒有日期的標示。樣式表、`/copy.js` 和 `/proof` 的檔案不跑 Worker，照常送。`wrangler.jsonc` 裡的這個值在部署前就核對過是日曆上有的日期（`checkClearedOn`，`2026-11-31` 過不了），所以這種情況只會出在沒經過檢查的設定。
- **島民證明上寫的網址用測試網站的網域。** 個人檔案上要有的連結那一行、和短編號對不到時的那一句，測試的證明紀錄寫 `test.iamreal.tw/p/<短編號>`，正式的證明紀錄寫 `iamreal.tw/p/<短編號>`（`design/copy/test-site.md`「寫出島民證明網址的地方」）。掛上去的 `/hang/<短編號>` 寫的連結、「複製連結」複製的和示意圖裡的網址也是同一個網域（`/hang` 的示意圖寫例子的短編號，網域一樣）：`design/copy/hang.md` 第 2 部分說那一行「和島民證明頁面上的寫法相同」。舊後端沒有測試網站，那裡一律寫 `iamreal.tw`。網域跟著 `PROOF_LOG_KIND` 走，寫在 `src/settings.ts` 的 `SITE_HOSTS`（ADR-0028 定的兩個網域），不是另一個設定值，也不從請求的 `Host` 取：`Host` 是訪客的瀏覽器送的。導覽列、頁尾、分頁標題、連結預覽裡的 `iamreal.tw` 不變。
- **過卡的頁面上的這一行不是 Worker 加的。** `/proof` 是 `web/` 建置出來的檔案，原樣送出，只有標頭是另外加的；標示由 `web/` 測試網站的建置自己寫在頁面最上面（`web/README.md`「三種用真元件的建置」），句子同樣來自 `design/copy/test-site.md`，日期是建置時從 `wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON` 帶進去的。所以改這個日期要重新部署才會兩邊一致；部署前的檢查核對頁面裡的日期就是設定裡的那一個（`scripts/proof-page.ts`）。`web/test/e2e/ui.ts` 在本機的 workerd 上比過：過卡頁面上的那一行和 Worker 產生的首頁上的相同。
- **清空測試的證明紀錄時**一起改 `PROOF_LOG_OBJECT_NAME` 和 `TEST_PROOF_LOG_CLEARED_ON`，部署之後維護者刪掉測試的儲存桶裡的 `proof-log/`。順序和每一步之後怎麼確認在[清空測試的證明紀錄](#清空測試的證明紀錄)。過卡的頁面上的日期是建置時從 `wrangler.jsonc` 讀的，所以同一次部署就跟著變。

### 頁面送的標頭

定義在 [`src/headers.ts`](src/headers.ts) 一處，和舊後端送的那一組相同。測試對每一種回應核對整組標頭：多一個、少一個、值不同都不過。

送出去的地方有兩個，值都從那一處來：

- Worker 產生的頁面，由 `src/visitor.ts` 加上。
- 樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、圖示（`/favicon.ico`）、字型（`/fonts/…`）、連結預覽圖和 `/proof` 的檔案不跑 Worker，標頭寫在 [`site/_headers`](site/_headers)，由 Static Assets 加上。這個檔是 [`scripts/site-files.ts`](scripts/site-files.ts) 從 `src/headers.ts` 的值寫出來的，不手改；`src/headers.ts` 改了之後在這個目錄跑 `node --experimental-strip-types scripts/site-files.ts` 重寫。測試和部署前的檢查都核對版控裡的 `_headers` 和重寫出來的逐字相同。

每個回應：

| 標頭 | 值 | 理由 |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | 瀏覽器照 `Content-Type` 處理內容，不自己猜 |

訪客的頁面、樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js` 和字型（程式自己的 CSP 不決定什麼能執行，決定的是載入它的頁面的 CSP）：

| 標頭 | 值 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | 頁面上任何程式都不執行（沒有 `script-src`）；樣式表、字型和圖片只收自己網域的（字型是 `site/fonts/` 那一份，不經過第三方，`design/fonts/README.md`）；只能嵌 Threads 的框（島民證明上的個人檔案）；表單只能送回自己的網域（「所有島民證明」頁的查詢欄）；頁面不能被別的網站嵌進框裡 |
| `Referrer-Policy` | `no-referrer` | 從頁面點出去的連結、嵌進來的 Threads 個人檔案，都拿不到這一頁的網址（網址裡有短編號） |
| `Cross-Origin-Opener-Policy` | `same-origin` | 開啟這一頁的別的網站，和這一頁開出去的視窗，彼此拿不到對方 |
| （沒有 `Cross-Origin-Embedder-Policy`、`Document-Isolation-Policy`） | | 送了的話 Threads 的框會被擋 |

Worker 產生的頁面回 `200` 時（每一頁都載入使用統計的程式 `/count.js`，有的另外載入 `/copy.js`、`/demo.js`、`/deck.js`；意見回饋只載入 `/feedback.js`）：上面那一組，`Content-Security-Policy` 換成多兩項的 `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`。`script-src 'self'`：只跑自己網域的程式，沒有行內的程式、沒有別的網站的，和舊後端的 `scriptPageHeaders` 相同。`connect-src 'self'`：使用統計送到自己網域的 `POST /api/v1/counts`，回饋送到 `POST /api/v1/feedback`；頁面上的程式，不論是誰的，都不能把東西送到別的網域。同一個網址的轉址、`404`、`405`、`429`、`500` 不載入程式，用上面那一組。（2026-11-27 改，#275；之前只有載入 `/copy.js`、`/demo.js` 的四頁准程式，其他頁完全不准。這一項改了什麼、換到什麼寫在那張票的 PR 裡：換到的是每一頁有幾個人看、從哪個網域來、按了哪幾個按鈕；代價是每一頁都有一支程式在跑，擋掉它時頁面照常。）

過卡的頁面和它的每個檔案（`/proof`、`/proof/…`）：`Content-Security-Policy`、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Opener-Policy: same-origin-allow-popups` 三個，值和每一項的理由寫在 [`web/README.md`](../web/README.md)「頁面需要的標頭」。[`test/proof-files.test.ts`](test/proof-files.test.ts) 從那份 README 讀出這三個值，確認它們和 `src/headers.ts` 的相同，本機的 workerd 對 `/proof` 的每一種回應（檔案、`301`、`404`、`405`、`304`）送的也一字不差。`connect-src` 裡的資料網域照證明紀錄的種類（`src/headers.ts` 的 `DATA_ORIGINS`、`proofPageHeaders`）：測試的證明紀錄的網站是 `https://test-data.iamreal.tw`，正式的證明紀錄的是 `https://data.iamreal.tw`（舊後端只有後面這一份）。兩份 `web/README.md` 都引用了，測試各比一次。

測試的證明紀錄另外加 `X-Robots-Tag: noindex`（上一節）。

管理後台的回應用另一組標頭，比訪客頁面的那一組更嚴：頁面上沒有任何程式，也不留快取，見[管理後台](#管理後台)「路徑」。

### Static Assets

`wrangler.jsonc` 最上層的 `assets` 指到 [`site/`](site)。這些檔案由 Cloudflare 直接送，**檔案的請求不跑 Worker**（ADR-0023「靜態檔」：這些下載不經過後端的程式）。要保住的是：持卡人拿到的過卡頁面就是建置出來的那些檔，後端沒有一段程式能對不同的人送不同的內容。這件事靠兩樣：這幾個路徑先找檔案、找到就直接送；Worker 沒有 binding，讀不到檔。下面寫的行為是在本機的 workerd 上看到的；其中沒有建置時的那些，Cloudflare 上也看過了，結果相同。看過的和還沒確認的列在這一節後面。

| `site/` 裡的 | 是什麼 |
|---|---|
| `pages.css` | 訪客頁面的樣式表，在版控裡 |
| `copy.js` | 複製按鈕的程式，在版控裡 |
| `count.js` | 訪客頁面的使用統計，在版控裡，由 `scripts/site-files.ts` 從 `protocol/src/families.ts` 和 `count/visitor.js` 寫出 |
| `deck.js` | 首頁那一疊示意卡和結尾那一排卡的程式，在版控裡，直接寫的，不由別的檔產生 |
| `demo.js` | 掛上去的示範的播放程式，在版控裡，由 `scripts/site-files.ts` 從 `src/teaching-animation.ts` 和 `demo/player.js` 寫出 |
| `feedback.js` | 意見回饋的表單的程式，在版控裡，由 `scripts/site-files.ts` 從 `protocol/src/families.ts`、`protocol/src/versions.ts` 和 `feedback/form.js` 寫出 |
| `fonts/` | 標題的字型：`design/fonts/web/` 的切片和它們的樣式表 `GenRyuMin2TW-B.css` 的拷貝，在版控裡，由 `scripts/site-files.ts` 拷過來。樣式表裡每一片一條 `@font-face`，`unicode-range` 寫那一片的字；`pages.css` 用 `@import` 載入這份樣式表，一頁只下載它的標題用到的字所在的那幾片。`test/font.test.ts` 檢查兩邊逐位元組相同 |
| `og-image.png` | 連結預覽圖：`design/screens/og-image.png` 的拷貝，在版控裡，由 `scripts/site-files.ts` 拷過來，同時寫出頁面上帶雜湊的網址（`src/pages/og-image-path.ts`）；`test/pages.test.ts` 和部署前的檢查核對兩份逐位元組相同 |
| `favicon.ico` | 網站的圖示：頁首的記號，16、32、48 像素，在版控裡，由 `scripts/favicon.ts` 畫出來；`test/favicon.test.ts` 檢查三張都是那個大小的 PNG，部署前的檢查核對它是 HEAD 的那一份 |
| `proof/` | 過卡的頁面：`web/` 測試網站的建置（`web/README.md`「三種用真元件的建置」），部署時才建置出來，不進版控 |
| `_headers` | 這些檔案的標頭，在版控裡，由 `scripts/site-files.ts` 寫出來（[頁面送的標頭](#頁面送的標頭)） |
| `_redirects` | `/proof` 的三條規則，在版控裡，內容是 `scripts/site-files.ts` 的 `SITE_REDIRECTS` |

`_headers` 和 `_redirects` 是給 Static Assets 讀的規則，本身不會被送出去。

**部署時 `site/proof/` 裡是 `web/` 測試網站的建置**（[#69](https://github.com/iamreal-tw/iamreal/issues/69)）。[`scripts/deploy.ts`](scripts/deploy.ts) 的 `buildSite` 在打包 Worker 之前做三件事，本機的 `pnpm run deploy:test` 和 GitHub Actions 的 `build` 工作都經過它：

1. **通用參數**（[`scripts/proof-page.ts`](scripts/proof-page.ts) 的 `fetchCrs`）：跑 `web/scripts/fetch-crs.mjs`，核對 `web/crs/` 兩個檔的 SHA-256，沒有或不符就從 Aztec 的 CDN 下載再核對（`web/README.md`）。本機和 GitHub Actions 都走這一步；已經有而且相符時不送任何請求。
2. **建置**（`buildProofPage`）：在 `web/` 跑它自己的建置 `vite build --mode testsite`，輸出到 `site/proof/`（先清空，電腦上原本留在那裡的東西不會被帶上去）。標示旁的日期是 `wrangler.jsonc` 的 `TEST_PROOF_LOG_CLEARED_ON`，用環境變數交給建置。`web/` 的建置自己會擋一件事：`web/src/target-test-site.ts` 讓卡片簽的不是測試的證明紀錄的場合字串，就不建置。`worker/` 沒有引用 `web/` 的程式，只是執行它的建置指令。
3. **檢查**（`checkProofPage`）：
   - 檔案恰好是頁面的那些：`index.html`、`bb/` 的兩個 WASM、`circuits/` 的兩個電路檔、`crs/` 的兩個通用參數檔（都不是空的），和 `assets/` 底下的 `.js`、`.css`、`.wasm`、`.woff2`（標題的字型，`design/fonts/web/` 的切片）；多一個別的檔（例如 `_headers`、別的目錄、拿掉了的說明頁 `help.html`）不過，少一個也不過
   - 程式裡有內政部元件的網址 `http://localhost:61161` 和 `spec/vectors/issuers.json` 的兩把發證金鑰
   - 沒有假卡片、測試的發證金鑰、假元件的痕跡（和 `web/test/build.test.ts` 同一份清單）
   - 寫到這台電腦或這個專案的網址只有元件的和 `https://test-data.iamreal.tw`：正式的建置（寫的是 `data.iamreal.tw`）、本機真卡片的建置（沒有資料網域）、測試的建置（假元件在別的埠）都不過
   - 有測試的證明紀錄的標示。標示在建置裡是一段 JSON（`web/src/ui/test-proof-log.ts`），恰好一段，裡面的日期就是 `TEST_PROOF_LOG_CLEARED_ON`，場合字串是測試的證明紀錄的 `iamreal-test:public:0__________`：那是建置時從它用的 target 算出來寫進去的。把 `target-test-site.ts` 的證明紀錄改成正式的再建置，建置就停；連建置的那一道也拿掉，這裡擋下（兩種都實際改過、跑過）
   - 完成畫面寫連結用的網域是 `test.iamreal.tw`，沒有 `iamreal.tw`（頁首網站的名字 `common.site_name` 在每個網站都是 `iamreal.tw`，只容許那一個鍵）
   - 沒有建置（`site/proof/` 是空的或不存在）不過：部署出去的 `/proof` 會是 `404`

   這些檢查找的是「放錯了哪一種建置」的幾種已知情況，不是頁面的程式做了什麼；兩種證明紀錄的場合字串都在 `protocol/` 的表裡、每一種建置都有，光找字串分不出簽的是哪一個，所以看的是標示裡那段 JSON 寫的場合字串；它是建置時寫的，不是從打包好的過卡流程讀出來的（`web/test/e2e/ui.ts` 在瀏覽器裡另外看頁面自己說的場合字串）。檔案沒有逐檔的清單和雜湊：`assets/` 多一支或少一支程式、某一支被改過，這裡看不出來。兩個入口每次都清空重建，所以那要建置本身出錯才會發生，結果是測試網站壞掉。電路檔和通用參數的內容這裡不比：頁面自己在用之前核對它們的 SHA-256（`web/README.md`「從伺服器拿到的值」）。正式的證明紀錄的環境這裡一律不過：它要另一種建置和自己的檢查，等有正式環境時再加。

`site/` 裡 `proof/` 以外的檔案照舊由 `checkSiteFiles` 核對：恰好是 `scripts/site-files.ts` 的 `SITE_FILES` 列的那些（十個檔，加上 `fonts/` 底下從 `design/fonts/web/` 拷來的每一個檔）；`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js` 和 `favicon.ico` 要和目前 checkout 的 commit（`HEAD`）裡的那一份逐位元組相同（`git show HEAD:./pages.css`，`deploy-build-checks.ts` 的 `sha256InHead`）。所以部署上傳的是提交過的那一份（GitHub Actions 上就是 `main` 審查過的那一份）：本機 `pnpm run deploy:test` 時這幾個檔有還沒提交的改動、或建置過程改到它們，都過不了；`HEAD` 裡讀不到那一份（不在 git 的 checkout 裡、檔案沒進版控）也不過，不會跳過。改這兩個檔時不用改別的檔；`test/environments.test.ts` 也拿真的設定跑這項檢查，所以改了之前先提交，再跑測試、再部署。`fonts/` 的每一個檔另外要和 `design/fonts/web/` 的逐位元組相同：比的是工作目錄裡的那一份，不是 `HEAD`。

- 本機的 `pnpm run deploy:test` 結束時（不論有沒有上傳）刪掉 `site/proof/`。單獨跑 `scripts/build-deploy.ts`（GitHub Actions 的做法）會把它留著，因為下一個工作要從那裡拿；留著不影響測試（`checkSiteFiles` 和測試的工具都不看 `proof/`），下一次部署的建置會先清空它。
- GitHub Actions 上，`build` 工作在自己的 checkout 裡建置、檢查，把 `worker/site/proof/` 交成第二個 artifact（`proof-page`）；`deploy` 工作把它下載到自己 checkout 的同一個位置，wrangler 上傳時和版控裡的那些檔一起讀到（[從 GitHub Actions 部署](#從-github-actions-部署)）。
- 帶著這份建置的第一次部署是 2026-11-21（`main` 的 `1400e11`，GitHub Actions）。線上看到的在下面「Cloudflare 上看過的」。

設定的每一項：

- **`run_worker_first` 是 `["/*", "!/copy.js", "!/count.js", "!/deck.js", "!/demo.js", "!/favicon.ico", "!/feedback.js", "!/fonts/*", "!/og-image.png", "!/pages.css", "!/proof", "!/proof/*"]`**：這幾個路徑以外的請求先跑 Worker。`!` 開頭的是排除，排除優先；排除的路徑先找檔案，檔案在就直接送。本機的 workerd 上，排除的路徑不論檔案在不在都不跑 Worker：不在就由 Static Assets 自己回 `404`（空的內容）。Cloudflare 上檔案不在時也是這樣；檔案在的時候還沒看過（線上還沒有 `/proof` 的檔）。測試專用的建置記下每一個跑到 Worker 的請求（`GET /__test/seen`），`test/proof-files.test.ts` 用它確認 `/proof` 的檔案、轉址、`404`、`405` 沒有一個跑到 Worker；`test/pages.test.ts`、`test/site-pages.test.ts` 對樣式表、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js` 和字型也確認一次，`test/pages.test.ts` 對連結預覽圖也是。
- **沒有 `binding`**：Worker 沒有 `ASSETS`，讀不到這些檔，也就沒辦法自己送。部署前的檢查核對 wrangler 列出的 binding 裡沒有它。
- **`html_handling` 和 `not_found_handling` 都是 `none`**：一個路徑要嘛就是那個檔案，要嘛 `404`；不替目錄找 `index.html`、不把 `.html` 拿掉、沒有替代的頁面。
- **`_redirects`**：`/proof` 送 `proof/index.html` 的內容（`200`，網址不變）；`/proof/` 和 `/proof/index.html` 轉（`301`）到 `/proof`，和舊後端相同。過卡的說明頁拿掉了（#292），它的網址 `/proof/help.html` 轉（`301`）到 `/prepare`：Android、iOS 的 app 改版之前還連到那裡（「了解更多」「怎麼驗證島民證明」）。查詢字串照樣帶過去（`/proof/help.html?topic=more` 到 `/prepare?topic=more`），`/prepare` 不看它。
- **`_headers`**：`/proof`、`/proof/*`、`/pages.css`、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/favicon.ico`、`/feedback.js`、`/fonts/*`、`/og-image.png` 十一條規則，另有管理後台網域的一條。本機的 workerd 上規則照路徑套用，不看檔案在不在，所以 `/proof` 底下的 `301`、`404`、`405` 也帶同一組標頭；Cloudflare 的文件只說規則套在靜態檔的回應上；線上 `301` 和 `404` 都帶；`405` 線上有了（`POST /copy.js`），它帶不帶這一組標頭還沒看。樣式表、程式、圖示、字型和連結預覽圖的規則先拿掉 Static Assets 預設的 `Cache-Control` 再設 `no-cache`（同一個標頭設兩次會被接成一個值）：每次用都憑 ETag 再問一次，字表加了字、重新產生切片之後，頁面不會拿到舊的字型。

沒有用 `html_handling: "drop-trailing-slash"`（它也能讓 `/proof` 送 `index.html`）：它會把每個 `.html` 的網址轉走（例如當時的說明頁 `/proof/help.html` 變成 `307` 到 `/proof/help`），連到它們的每個連結都多轉一次。

和 Worker 自己送的時候不同的地方（本機的 workerd 上量的，[`test/proof-files.test.ts`](test/proof-files.test.ts)）：

| 請求 | 現在 | 之前 |
|---|---|---|
| `/proof/index.html` | `301` 到 `/proof` | `200`，同一個檔兩個網址 |
| `/proof//index.html`、`/proof/%69ndex.html`、`/proof/assets%2findex.js` | `307` 到那個檔自己的路徑 | `200` |
| `/proof` 底下不存在的檔 | `404`，內容是空的 | `404`，`not found` |
| `/proof` 和它的檔用 `POST` 等其他方法 | `405`，沒有 `Allow` | `405`，`Allow: GET, HEAD` |
| `/proof/` 用 `POST` 等其他方法 | `301` 到 `/proof`（轉址不分方法） | `405` |
| 設定讀不出來時（`PROOF_LOG_KIND` 不對等） | 檔案照常送 | `500` |
| `/proof/` 的 `301` | 沒有 `Cache-Control` | 沒有 `Cache-Control` |

`/proof/../pages.css` 這種路徑在送到 Static Assets 之前就被正規化成 `/pages.css`，拿到的是樣式表和樣式表的標頭；`/proof/..%2fpages.css` 是 `404`。兩種寫法都拿不到 `site/` 以外的檔。

檔案預設帶 `Cache-Control: public, max-age=0, must-revalidate` 和 `ETag`：瀏覽器每次用之前重新確認，沒變就回 `304`。`/proof` 的檔案用這個預設值，通用參數那個 8 MB 的檔也是。

**這個做法依據的 Cloudflare 文件**（2026-11-20 讀的）：

- [Headers](https://developers.cloudflare.com/workers/static-assets/headers/)：`_headers` 的格式；不套用在 Worker 產生的回應上；最多 100 條規則、每行 2,000 個字元；`! 名稱` 拿掉先前的標頭；同一個標頭設兩次會用逗號接起來；預設的 `Cache-Control` 和 `ETag`。文件的例子裡有 `Content-Security-Policy` 和 `X-Robots-Tag`，沒有提到 `Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy`。
- [Redirects](https://developers.cloudflare.com/workers/static-assets/redirects/)：`_redirects` 的格式；`200` 是送另一個路徑的內容而網址不變（文件叫 proxying），只能指到自己網站的路徑；轉址在標頭之前處理。
- [Configuration and Bindings](https://developers.cloudflare.com/workers/static-assets/binding/)：`run_worker_first` 可以是路徑樣式的清單，`!` 開頭的是排除、排除優先，最多 100 條；`binding` 可以不設。
- [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)：`none` 時只有檔案自己的路徑送得出檔案；其他三種會用 `307` 轉走 `.html` 和 `index.html`。
- [Billing and Limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)：對靜態檔的請求免費、不限次數；排除的樣式把請求導向檔案，不執行 Worker。

**Cloudflare 上看過的**（2026-11-20，[#142](https://github.com/iamreal-tw/iamreal/pull/142) 合併後的第一次部署，`test.iamreal.tw`；線上的檔案只有 `pages.css`，`site/proof/` 是空的）：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| 部署 | 成功：只能部署 `iamreal-test` 的那把權杖可以上傳 Static Assets 的檔案 | |
| `GET /pages.css` | `200`；`Content-Security-Policy`、`Cross-Origin-Opener-Policy: same-origin`、`Referrer-Policy`、`X-Content-Type-Options`、`X-Robots-Tag: noindex` 都有；`Cache-Control` 只有 `no-cache` | 標頭相同。`Content-Type` 線上是 `text/css`，本機是 `text/css; charset=utf-8` |
| `GET /proof`、`GET /proof/nothing.js` | 空的 `404`，帶 `/proof` 的那一組標頭（`Document-Isolation-Policy` 在裡面）。是 Static Assets 回的：Worker 的「找不到這一頁」有內容、帶訪客頁面的標頭和 `Cache-Control` | 相同 |
| `GET /proof/`、`GET /proof/index.html`（不跟著轉） | `301` 到 `/proof`，帶 `/proof` 的那一組標頭 | 相同 |
| `POST /proof`、`POST /proof/nothing.js` | 空的 `404`，帶 `/proof` 的那一組標頭 | 相同（檔案不在時，其他方法也是 `404`） |
| `POST /proof/`（不跟著轉） | `301` 到 `/proof` | 相同 |

2026-11-21，[#231](https://github.com/iamreal-tw/iamreal/pull/231) 合併（`f0ca916`）部署之後，用 `curl` 看的（線上的檔案是 `pages.css`、`copy.js`，`site/proof/` 還是空的）：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| `GET /copy.js` | `200`；`Cache-Control: no-cache`，有 `ETag`，帶 `X-Robots-Tag: noindex` 和 `_headers` 那一組 CSP；內容的 SHA-256 和 `site/copy.js` 相同 | 標頭相同。`Content-Type` 線上是 `text/javascript`，本機是 `text/javascript; charset=utf-8` |
| `POST /copy.js` | `405` | 相同：檔案存在時，其他方法是 `405` |
| `GET /pages.css` | `Content-Type` 是 `text/css`，沒有 `charset` | 和 2026-11-20 看到的相同 |
| `GET /proof-log`、`/faq`、`/verify`、`/hang`、`/threads/@alice` | `200`，`Cache-Control: public, max-age=60` | 相同 |
| `GET /hang/7K2Q9FM4XD`（證明紀錄裡沒有這個短編號） | `302` | 相同 |
| `GET /privacy` | `404`（這一頁還沒有） | 相同 |

所以：

- **檔案存在時，其他方法是 `405`**，線上和本機相同（之前線上沒有存在的檔可以試）。`/proof` 底下的檔要等帶著頁面的部署才看得到。
- **Static Assets 在線上送的 `Content-Type` 不帶 `charset`**，樣式表和程式都是；本機的 workerd 會帶。`copy.js` 的程式全是 ASCII，不受影響（[頁面和檔案](#頁面和檔案)講 `copy.js` 的那一段）。`pages.css` 有一個 ASCII 以外的字在值裡（清單記號的 `·`，`list-style-type` 那一行）：沒有 `charset`、檔裡也沒有 `@charset` 時，樣式表照引用它的頁面的編碼讀（CSS Syntax 的 [input byte stream](https://www.w3.org/TR/css-syntax-3/#input-byte-stream) 的後備順序），這裡的頁面都是 UTF-8，所以讀得對；這一點是照規格推的，線上那個記號畫出來的樣子沒有另外看。
- `Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy` 寫在 `_headers` 裡，線上照樣送出。
- **排除的路徑上檔案不存在時，線上是 Static Assets 回 `404`，不轉給 Worker。** Cloudflare 的文件有三句，讀起來不完全一致；線上的行為是第一句和第三句照字面、而「asset-first」裡沒有第二句說的那一步：
  - 排除的路徑「will follow the default asset-first routing behavior」（[Configuration and Bindings](https://developers.cloudflare.com/workers/static-assets/binding/)）。
  - 預設的行為是「If no asset matches, Cloudflare invokes that version's `fetch()` handler. … A missing asset does not automatically produce a `404` response.」（[Worker script](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)）。
  - 排除的樣式「will continue to serve assets correctly, as requests are directed to assets, without invoking your Worker script」（[Billing and Limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)，講的是超過免費額度時）。

  這是看到的行為，文件沒有保證；部署前後的檢查沒有一項會發現它變了。它變了的話，檔案不存在的 `/proof` 網址會由 Worker 回「找不到這一頁」；Worker 仍然送不出檔案（沒有 binding），也改不了一個存在的檔。
- `_headers` 的規則套在不是檔案的回應上：`301` 和不存在的檔的 `404` 都帶。

2026-11-21，[#235](https://github.com/iamreal-tw/iamreal/pull/235) 合併（`1400e11`）由 GitHub Actions 部署之後，用 `curl` 看的。這是第一次帶著 `web/` 的建置（`site/proof/` 有檔）。只送了 `GET`、`HEAD`，和為了看 `405` 對 `/proof` 底下的檔送的 `POST`、`DELETE`：

| 請求 | 線上回的 | 和本機 |
|---|---|---|
| 部署 | 成功：只能部署 `iamreal-test` 的那把權杖（GitHub Actions 用的那一把）上傳得了整份建置。最大的檔 `crs/bn254_g1_compressed_2p18.dat` 下載回來是 8,388,608 位元組，`bb/barretenberg-threads.wasm.gz` 是 4,071,596 位元組 | |
| `GET /proof` | `200`，`text/html`，495 位元組，內容是 `web/` 建置的那種 `index.html`（引用 `/proof/assets/` 底下的一支程式和標示的樣式表）；帶 `/proof` 的那一組標頭：`Content-Security-Policy`（`connect-src 'self' https://test-data.iamreal.tw`）、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Opener-Policy: same-origin-allow-popups`、`X-Content-Type-Options`、`X-Robots-Tag: noindex`。所以 `_redirects` 的 `200` 送 `index.html` 時，`_headers` 的 `/proof` 那一條有套上 | 標頭相同 |
| `GET /proof/help.html`、`GET /proof/assets/<程式>.js` | `200`，同一組標頭；`Content-Type` 是 `text/html`、`text/javascript`，不帶 `charset` | 標頭相同 |
| `/proof` 和它的檔的 `Cache-Control`、`ETag` | `Cache-Control: public, max-age=0, must-revalidate`，有 `ETag`；帶 `If-None-Match` 再要一次是 `304`，標頭照樣帶 | |
| `GET /proof/`、`GET /proof/index.html`（不跟著轉） | `301` 到 `/proof`，帶同一組標頭，沒有 `Cache-Control` | 相同 |
| `GET /proof//index.html`、`/proof/%69ndex.html`、`/proof/assets%2f<程式>.js` | `307` 到那個檔自己的路徑，帶同一組標頭 | 相同 |
| `GET /proof/nothing.js`、`GET /proof/crs/` | 空的 `404`，帶同一組標頭 | 相同 |
| `GET /proof/..%2fpages.css` | 空的 `404` | 相同 |
| `GET /proof/../pages.css`（`curl --path-as-is`，路徑原樣送出） | `200`，是樣式表和樣式表的標頭 | 相同 |
| `POST /proof`、`POST` 和 `DELETE /proof/assets/<程式>.js` | `405`，內容是空的，沒有 `Allow`，帶 `/proof` 的那一組標頭 | 相同 |
| `POST /proof/`（不跟著轉） | `301` 到 `/proof` | 相同 |
| `POST /proof/nothing.js` | 空的 `404` | 相同 |
| `POST /api/v1/challenges` | `200`（經維護者同意送的一次）：證明紀錄不是 `paused` | |

所以上面那張「和 Worker 自己送的時候不同的地方」的表，除了「設定讀不出來時」那一列（線上的設定是對的，看不到），每一列線上都和本機相同；`_headers` 的規則在 `200`、`301`、`304`、`307`、`404`、`405` 上都有套。

**線上的頁面被 Cloudflare 加了一個別的網域的 `<script>`**（2026-11-21 看到的，當天維護者關掉了：[#240](https://github.com/iamreal-tw/iamreal/issues/240)）。

- **看到什麼**：請求帶 `Accept: text/html` 時（瀏覽器都帶），Worker 產生的每一種頁面和 `/proof`、`/proof/help.html` 回來的 HTML 都多一個 `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/…" integrity="…" data-cf-beacon="…">`。不帶這個標頭（`curl` 和 Node 的 `fetch` 的預設）就沒有，所以上面用 `curl` 看到的 `/proof` 還是 495 位元組。
- **怎麼重現**：`curl -s --compressed -H 'Accept: text/html' https://test.iamreal.tw/faq | grep -c cloudflareinsights` 印 1，拿掉 `-H` 印 0；或跑 `test/site-check.ts`（[部署之後不插卡的檢查](#部署之後不插卡的檢查)），「沒有一頁有不是自己網站的 script」那一項不過。
- **不是這個程式庫加的**：Worker 的頁面沒有這一段，`web/` 的建置也沒有；是 Cloudflare 在回應送出去的路上加的。
- **瀏覽器沒有執行它**：兩種頁面的 CSP 都不准它載入（訪客的頁面是 `default-src 'none'`，過卡的頁面是 `script-src 'self' 'wasm-unsafe-eval'`）。過卡的頁面上，無頭的 Chrome 記了一筆 CSP 違規、沒有載入它；訪客的頁面沒有另外用瀏覽器看。但送到瀏覽器的頁面因此不是建置出來的那一份，訪客的頁面也不再是沒有 `<script>`。
- **是什麼**：Cloudflare 的 Real User Measurements（RUM，儀表板上的標題是 Web Analytics）。這個 zone 的 RUM 從來沒有設定過，頁面裡就已經被加了它。Cloudflare 的文件寫，經過 Cloudflare 的網站加進 Web Analytics 之後「is now using Web Analytics through the automatic setup, which is enabled by default」（[Get started](https://developers.cloudflare.com/web-analytics/get-started/)「Sites proxied through Cloudflare」）；自動安裝「will inject the JS snippet on all pages (sub-domains) under the zone」、加的 `<script>` 帶 `type="module"` 和 `integrity`（[FAQ](https://developers.cloudflare.com/web-analytics/faq/)）。都是 2026-11-21 讀的。
- **怎麼關的**：文件寫的是在 Web Analytics 那個網站的 **Manage site** 把自動安裝改成 **Disable**，但帳號層的 Web Analytics 清單裡沒有 `iamreal.tw`，沒有那個 Manage site。實際關的地方在 zone：`iamreal.tw` → Speed → Real user monitoring（網址結尾 `/iamreal.tw/speed/rum`）。畫面有 Enable Globally、Exclude EU 兩個按鈕和一行 Disable completely；按 Disable completely，確認視窗按 Disable RUM，之後畫面寫「RUM is currently disabled for this zone.」。只有維護者能做（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)）。這和 ADR-0032「沒有第三方的程式」有關：不關的話，要靠每一頁的 CSP 一直擋著它。
- **關掉之後**（等過訪客頁面 60 秒的快取）：上面的 `curl` 帶 `-H` 也印 0，`test/site-check.ts` 21 項全過。

**Cloudflare 上還沒確認的**：

- 檔案存在時直接送、不跑 Worker。線上沒有 `GET /__test/seen` 這種入口，從外面分不出一個回應有沒有經過 Worker；本機的 workerd 上是不跑。
- 真的瀏覽器打開 `https://test.iamreal.tw/proof`、從 `https` 的網域開內政部元件的視窗、用真卡片走完整個流程：等 [#71](https://github.com/iamreal-tw/iamreal/issues/71)。無頭的 Chrome 開到第一個畫面為止（不按「讀取卡片」，元件沒有收到請求）看過一次，2026-11-21，`web/test/e2e/smoke.ts`：頁面是跨來源隔離的、證明引擎啟動（3.5 秒）、畫面是第 1 步、`Document-Isolation-Policy` 和 `Cross-Origin-Opener-Policy` 對。那時有三項不過：連到別的網域和 CSP 違規，都是上面那個被加進來的 script；`Content-Security-Policy` 那一項是 `smoke.ts` 比的是正式的證明紀錄的那一份。`smoke.ts` 改成照網址比該有的那一份之後（[#241](https://github.com/iamreal-tw/iamreal/issues/241)），2026-11-26 再跑一次，八項都過：`Content-Security-Policy` 是測試網站的（`connect-src` 是 `test-data.iamreal.tw`），沒有連到別的網域，沒有 CSP 違規。

**加正式環境時**：`assets` 在最上層，每個環境共用同一個 `site/`，而 `_headers` 只有一份。正式的證明紀錄的 `_headers` 沒有 `X-Robots-Tag`，所以兩個環境不能用同一個目錄；部署前的檢查（`checkSiteFiles`）會擋下來。到時候給正式環境自己的目錄，或在上傳之前照環境寫出 `_headers`。

測試的工具把 `wrangler.jsonc` 原樣複製到每個測試自己的目錄再啟動 Worker，`./site` 就是那個測試自己的：設定和部署的是同一份，同時跑的測試不共用過卡頁面的檔案。`startWorker({ proofFiles })` 給一個目錄當 `site/proof/`；用正式的證明紀錄啟動時，工具把 `_headers` 換成正式的證明紀錄的那一份。

### 用假卡片走完一次

`web/` 的三套無頭瀏覽器的測試都對本機 workerd 裡的 Worker 跑（[#69](https://github.com/iamreal-tw/iamreal/issues/69)；`web/README.md`「怎麼單獨執行和測試」），用的是這裡的測試工具 `startWorker({ proofFiles, issuers })`：`web/` 測試的建置放進 Static Assets，Worker 用部署的那一個驗證器驗假卡片的證明、寫入。

| 在 `web/` 跑 | 做什麼 |
|---|---|
| `pnpm test:e2e` | 引擎：三種設定各過卡兩次，Worker 驗證、寫入，再用原生的 `bb` 驗一次 |
| `pnpm test:ui` | 畫面：`design/copy/card-proof.md` 的每一步、每一種停止原因、跨午夜、同一天第 4 筆、更換的上限、Worker 重啟；最後 Worker 公布證明紀錄，Go 的 `iamreal-verify` 照預設的讀法獨立驗證寫出來的每個檔（證明是真的） |
| `pnpm test:worker` | [`web/test/worker-card-proof.ts`](../web/test/worker-card-proof.ts)：過卡之後打開 `/p/<短編號>` 和首頁，比對 `design/copy/` 的句子，各拍桌機和手機寬度的截圖（`web/test-output/worker/screens/`）。接著 [`web/test/worker-admin.ts`](../web/test/worker-admin.ts)：管理後台的每一頁各拍桌機和手機寬度的截圖（`web/test-output/worker-admin/screens/`），確認沒有左右捲動、側欄標對了項目；在手機寬度改處理狀態後按「存下」，再按「刪除」，兩個按鈕都在手機寬度按（[管理後台](#每個請求怎麼檢查)） |

- 清冊由 Worker 的排程從假的內政部鏡像進 R2 的模擬。測試的建置從自己的網域拿清冊，而 Worker 沒有把清冊送給人的路由，所以測試在 Worker 前面起一個小的服務扮演資料網域（[`web/test/e2e/worker-site.ts`](../web/test/e2e/worker-site.ts)）：`/crl/…`、`/proof-log/…` 從 R2 的模擬讀（只讀），其他請求原樣交給 Worker。
- Worker 測試專用建置的時鐘設了就不走。要讓後端的時鐘和頁面的一起走時，那個小服務在每個交給 Worker 的請求之前把它設成這台電腦的時間加上一段固定的時間（`setClockAhead`）。
- 三套測試用到的埠都由系統分配：Worker、它前面的小服務、假的內政部和假的元件各自的埠，以及 Chrome 的除錯埠。所以不同工作樹裡的測試可以同時跑。同一個工作樹裡，同一套一次只跑一份：每一套的建置和輸出寫在 `web/test-output/` 裡各自固定的位置，開始時會清空或覆寫。
- 三套都在 CI 的 `browser` 工作裡（`.github/workflows/checks-browser.yml`），`worker/` 有改的 PR 會跑；前兩套在 `CONTRIBUTING.md`「完成的定義」的清單上。

## app 網域

ADR-0040，`GLOSSARY.md`「app 網域」。測試網站的 app 網域 `test-app.iamreal.tw` 是 Worker `iamreal-test` 的第二個自訂網域（2026-11-28 在儀表板加的，[#528](https://github.com/iamreal-tw/iamreal/issues/528)），不另開 Worker：部署的權杖只能部署這一個。在手機上打開這個網域的任何網址，裝了 app 就打開 app（Android App Links、iOS Universal Links），沒裝就落在沒裝 app 時的那一頁（`design/copy/app-domain.md`）。app 不讀網址裡的任何東西（#92）。程式在 [`src/app-domain.ts`](src/app-domain.ts)、[`src/app-domain-setting.ts`](src/app-domain-setting.ts)、[`src/pages/no-app.ts`](src/pages/no-app.ts)；測試在 [`test/app-domain.test.ts`](test/app-domain.test.ts)。

### 照主機分流

請求的主機是設定 `APP_DOMAIN` 的 `host` 時，Worker 在看路徑之前就交給 app 網域的那一段，`/api/` 也一樣：

| 路徑 | 回什麼 |
|---|---|
| `/.well-known/assetlinks.json` | `200`，`application/json`：每個有 Android 簽章金鑰的 app 一筆，`delegate_permission/common.handle_all_urls` |
| `/.well-known/apple-app-site-association` | `200`，`application/json`：`applinks.details` 一項，`appIDs` 是團隊代號加每個 app 的識別碼，`components` 是 `{"/": "*"}`（每一條路徑、任何查詢字串） |
| `/.well-known/` 底下其他的 | `404`，純文字 |
| `/admin`、`/admin/` 底下的 | 任何方法都回 `404`，純文字，`Cache-Control: no-store`：管理後台的路徑，只在管理後台的網域上有（[管理後台](#管理後台)）。下一點的方法、快取和 `X-Robots-Tag` 不適用於這一列 |
| 其他每一條路徑，帶查詢字串的也一樣 | `200`，沒裝 app 時的那一頁 |

- 只收 `GET`、`HEAD`，其他的方法回 `405`。不轉址，不看 User-Agent，不設 cookie。快取一小時（`Cache-Control: public, max-age=3600`）；Apple 的 CDN 和手機自己還會再留更久（[Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)）。測試網站上每個回應帶 `X-Robots-Tag: noindex`。
- **其他主機（`test.iamreal.tw`、本機的 `localhost`）照舊**：兩個檔是找不到的頁面，`404`。所以 `test.iamreal.tw` 上的連結（過卡第 7 步的 `/hang/<短編號>`）照舊在瀏覽器裡打開。
- **兩個檔不放 Static Assets**：Static Assets 不分主機，放了 `test.iamreal.tw` 也會送。反過來，Static Assets 的檔案在 app 網域上照樣由 Cloudflare 直接送、不跑 Worker：沒裝 app 時的那一頁用的 `/pages.css`、`/fonts/…`、`/favicon.ico` 靠這一點；`/proof` 在 app 網域上打開的也是過卡的頁面，但它問 `/api/` 拿到的是沒裝 app 時的那一頁，走不下去；`site/_redirects` 的轉址（`/proof/` 等）也照樣轉。所以「其他路徑都是沒裝 app 時的那一頁」不包括這些檔的路徑（`wrangler.jsonc` 的 `run_worker_first` 列的那些）：要讓它們也分主機，Worker 得先跑、再讀 Static Assets 的檔，那就要給 Worker 讀檔的 binding，這是 [Static Assets](#static-assets) 刻意不給的。QR code 和按鈕都只連 `/`。
- **不問任何 Durable Object，不算照 IP 的上限**：這裡的回答不讀證明紀錄，Apple 的 CDN 和 Google 的驗證從少數幾個 IP 來抓。整個 zone 的 WAF 限流規則照樣算，資料網域的目錄底下的路徑除外（[維護者的說明](#維護者的說明)）。不送使用統計（#527）。
- 設定格式不對時，app 網域的每個請求回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"app_domain","where":"settings",…}`；網站照常。沒有設定 `APP_DOMAIN` 時，這個主機只是網站的另一個名字。

### 設定和部署前的檢查

`wrangler.jsonc` 的 `vars.APP_DOMAIN`：`host`、`apple_team_id`（Apple 開發者帳號的團隊代號，不是金鑰，每個簽過的 app 都看得到）、`apps`（每個 app 的識別碼和 `android_sha256`）。`android_sha256` 是 Google 產生的簽章金鑰的 SHA-256（ADR-0040），照 Play Console「應用程式簽署」頁的寫法：大寫十六進位、冒號隔開。

部署前的檢查（`scripts/deploy-build-checks.ts` 的 `checkAppDomains`）核對：

- 測試的證明紀錄的環境有 app 網域，是 `test-app.iamreal.tw`；正式的證明紀錄的環境上線前沒有（`APP_DOMAINS`）
- 它認的 app 正好是正式 app `tw.iamreal.app` 和測試 app `tw.iamreal.app.test`，各一次；開發用 build `tw.iamreal.app.dev` 不在裡面
- 團隊代號是 10 個大寫英數字；每個指紋是 32 個位元組的寫法，同一個 app 不重複
- 每個 app 至少有一把簽章金鑰，`APPS_NOT_ON_GOOGLE_PLAY_YET` 裡的除外，而且那裡的一把都不能有

現在的值：

- **正式 app 列兩把**：Play Console 上「使用中」的那一把（傳統金鑰，不是後量子的那一把）和「先前的」那一把（#528）。Play 同一頁產生的 Digital Asset Links 片段只列先前的那一把，頁面上看不出手機上的 app 是哪一把簽的；兩把都列，任一把簽的 app 都驗證得過。實機用 `adb shell pm get-app-links tw.iamreal.app` 確認之後，再決定要不要拿掉一把（[#534](https://github.com/iamreal-tw/iamreal/issues/534)）。
- **測試 app 還沒有**：還沒建在 Play Console（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），沒有 Google 產生的金鑰。它在 `APPS_NOT_ON_GOOGLE_PLAY_YET`，`assetlinks.json` 先不列它，`apple-app-site-association` 照樣列。建好之後從「應用程式簽署」頁抄指紋寫進 `android_sha256`，同一個 PR 把它從 `APPS_NOT_ON_GOOGLE_PLAY_YET` 拿掉。

### 部署後的確認

```sh
curl -sD - https://test-app.iamreal.tw/.well-known/assetlinks.json
curl -sD - https://test-app.iamreal.tw/.well-known/apple-app-site-association
curl -s https://app-site-association.cdn-apple.com/a/v1/test-app.iamreal.tw          # Apple 的 CDN，最多要等 24 小時
curl -s 'https://digitalassetlinks.googleapis.com/v1/assetlinks:check?source.web.site=https://test-app.iamreal.tw&relation=delegate_permission/common.handle_all_urls&target.android_app.package_name=tw.iamreal.app&target.android_app.certificate.sha256_fingerprint=<指紋>'
```

最後一行每把指紋各問一次，回 `"linked": true`。現在只問得到正式 app：測試 app 還沒有指紋（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），補上之後也照這一行問它。兩個檔要在宣告了 app 網域的 app 發出去之前上線：Android 14 以下只在安裝或更新 app 時驗證網域（[Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks)）。

### 上線那天

ADR-0040「Consequences」：正式 app 改認 `app.iamreal.tw`，所以

1. `test-app.iamreal.tw` 的 `apps` 拿掉正式 app，`APP_DOMAINS.test.apps` 跟著拿掉；沒裝 app 時那一頁的商店連結換成測試 app 的（`design/copy/app-domain.md`）
2. 正式環境的 `APP_DOMAIN` 寫 `app.iamreal.tw` 和正式 app，`APP_DOMAINS.production` 寫同樣的網域和 app；正式的那一頁照 #135 的第一版句子做
3. 儀表板上把 `app.iamreal.tw` 加成正式 Worker 的自訂網域

## 三樣不是設定值的東西

後端認哪些發證金鑰、去哪裡抓內政部的清冊、現在幾點，都寫在程式裡，不是設定值（ADR-0028）：設定寫錯，不會讓後端收下假卡片簽的東西。

- [`src/target.ts`](src/target.ts) 是部署用的那一份：內政部的兩把發證金鑰（[`src/issuers.ts`](src/issuers.ts)，測試拿 `spec/vectors/issuers.json` 核對）、內政部的兩個清冊網址（和 [`crl/README.md`](../crl/README.md) 寫的相同）、真的時鐘。其他程式用 `#target` 這個名字引用它（`package.json` 的 `imports`）。
- [`test-build/`](test-build) 是測試專用的建置換上的那一份：`target.ts` 是測試當場產生的發證金鑰、假的內政部的網址、可以調的時鐘；`index.ts` 是進入點。它收到請求時，先讀完整個 body，再交給 Worker：如果 Worker 沒有讀 body 就回應，本機的 workerd 可能會關閉自己和 wrangler 的 proxy 之間的連線，使這個請求或下一個請求失敗（[#841](https://github.com/iamreal-tw/iamreal/issues/841)）。`index.ts` 也在 Worker 前面多一個調時鐘的開關 `PUT /__test/clock`，和三個常設的入口，各測一件 `records` 看不到或到不了的事：
  - `POST /__test/verify` 讓測試直接呼叫驗證證明，呼叫的就是 `src/in-worker.ts` 的 `proofVerifier`，沒有換掉任何一部分。`records` 到不了的：和原生的 `bb verify` 逐案比對的 1,128 案，大多是任何一筆紀錄都帶不出來的公開輸入。
  - `GET /__test/newest-crls` 讓測試看得到證明紀錄的 Durable Object 存著的最新清冊，呼叫的就是 `src/proof-log.ts` 的 `newestCrls`。`records` 看不到的：清冊鏡像的測試比的是 Durable Object 拿到哪幾份的編號和日期，`records` 只回收或不收。
  - `PUT /__test/proof-log/card` 照給的內容寫卡片狀態表的一列。`records` 寫不出來的：紀錄規則不會留下的狀態。只用來寫這種狀態：壞掉的（`card-state` 要回 `500`），和少了平台表裡某個平台的名額的（平台加進表之前寫的）。唯一的例外是壞掉的那些案例的起點：每個壞掉的狀態都是從同一個好的狀態改一項來的，那個好的狀態也用這個入口寫一次，確認它本身讀得過。其他規則會留下的狀態，測試一律用真的送出（`POST /api/v1/records`）寫。
  - `PUT /__test/verifier` 選 `records` 用哪一個驗證器。預設是 `real`，就是部署的那一個；用真的證明的測試（[`test/records-real.test.ts`](test/records-real.test.ts)）用它。`stand-in` 只看證明的第一個位元組：0 通過、1 拒絕、2 是驗證器跑不起來、3 是先把測試的時鐘往後撥 1 毫秒再通過（驗證花了時間，用來測題目在驗證時過期）。做一份真的證明要卡片的金鑰和幾秒鐘，所以測題目、清冊、紀錄規則、寫入的那些案例用它，和 Go 舊後端的測試相同（它的 `harness_test.go` 的 `fakeProofs`）。它接在 `src/index.ts` 指定驗證器的同一個介面後面（`ApiParts`）。
  - `index.ts` 另外有通到證明紀錄那個 Durable Object 的入口，`/__test/proof-log/…`。測試專用建置的 Durable Object 是部署的那一個類別（`src/proof-log.ts`）加上只給測試用的方法：現在就跑一次 alarm、讀 alarm 設在什麼時候（這兩個加 `?object=<名稱>` 時問的是那個名稱的物件，不是設定指的那一個：清空之後被換掉的物件只有這樣叫得到）；多塞一件假的定時工作、讀那件工作什麼時候跑過；指定下一個題目的 16 個位元組（測試才拿得到證明當初用的那個題目）；把存著的表的版本、規則的版本改成另一個數字；照給的內容寫卡片狀態表的一列（上面的 `PUT /__test/proof-log/card`），或一次寫一批（`PUT /__test/proof-log/cards`，只給量測用，見[每天換日公布證明紀錄](#每天換日公布證明紀錄)「大小的上限」）；單獨複製卡片狀態表或刪掉複本（`POST /__test/proof-log/cards-copy`，也只給量測用）；列出物件資料庫裡的表（`GET /__test/proof-log/tables`，看公布完沒有留下複本）；把題目表和卡片狀態表丟掉、把一張卡片存著的名額改成不是 JSON 的字再改回來、或讓某一張表的每次寫入都失敗（看後端自己出錯時回什麼、寫到一半失敗留下什麼）；把最新清冊的那張表丟掉；拿 `spec/vectors/record-rules.json` 的一筆事件（或長序列的一筆，寫法相同），對存著的狀態跑一次紀錄規則（讀狀態、寫狀態用的是送出一筆的同一段程式；無效的紀錄後端不會寫，所以要有這個入口）；讀證明紀錄裡最晚的有效日期和每個帳號底下的卡片數，讀法和數法是部署的那一段（`POST /__test/proof-log/rule-state`，見[紀錄規則和 Go 的 `prooflog/` 逐筆比對](#紀錄規則和-go-的-prooflog-逐筆比對)）；讀出存著的紀錄和證明紀錄那一列（`GET /__test/proof-log/stored`，部署的後端沒有介面讀得到它們；搬到 R2 的檔不在裡面，測試從 R2 的模擬讀）；只讀物件裡留著幾筆、從哪一筆到哪一筆（`GET /__test/proof-log/kept`）；讓物件對資料儲存桶某一個物件的寫入或讀取出錯（`PUT /__test/proof-log/bucket-fault`：寫不進去、寫到串流中間斷掉、送出去或存下來的位元組不同、標頭不同、寫進去了但回應丟了、讀不出來；物件經過 `src/proof-log.ts` 的 `bucket()` 拿儲存桶，只有測試專用的建置覆寫它）；等物件把衍生表重建完或放棄（`POST /__test/proof-log/views-filled`）；算一筆紀錄的雜湊之前先等幾毫秒、讀它算過幾次雜湊（`/__test/proof-log/hash-delay`，見[寫入是一個交易](#寫入是一個交易)）。部署的那一包沒有這些方法。
  - `PUT /__test/settings` 換掉環境的設定（`PROOF_LOG_KIND`、`PROOF_LOG_OBJECT_NAME`、`CARD_PROOFS_PAUSED`、`REBUILD_PROOF_LOG`、`TEST_PROOF_LOG_CLEARED_ON`）：換上的值只放在測試專用建置的記憶體裡，蓋在 Worker 和 Durable Object 拿到的環境上。`wrangler.jsonc` 沒有動，部署的建置讀的是設定檔裡的值。正式的證明紀錄的案例、設定寫錯的案例用它測。
- 測試的發證金鑰每個測試的程序產生一次（[`test/crls.ts`](test/crls.ts)）。私鑰留在那個程序的記憶體裡，用來簽測試的清冊；不寫進任何檔案，也不進任何建置。和 `crl/testdata/` 比對的那個測試，G2 換成簽 `crl/testdata/` 的那一把（只有公鑰）。
- 怎麼換：[`test/build.ts`](test/build.ts) 經由 [`scripts/deploy.ts`](scripts/deploy.ts) 的 `bundleWorker` 跑 `wrangler deploy --dry-run`，用 `--alias` 把 `#target` 指到 `test-build/target.ts`，進入點換成 `test-build/index.ts`，金鑰和網址用 `--define` 帶進去。wrangler 的設定檔和部署的指令裡沒有這些參數，所以部署的建置拿到的一定是 `src/target.ts`。
- 部署的那一包在上傳之前一定經過 [`scripts/deploy-build-checks.ts`](scripts/deploy-build-checks.ts) 的檢查（本機的 `pnpm run deploy:test` 和 GitHub Actions 的 `build` 工作都是，見「[部署測試環境](#部署測試環境)」）：
  - JavaScript 裡的網址只有內政部的兩個，加上頁面和標頭裡寫的那幾個（`PAGE_ADDRESSES`：公開的程式庫、它的一個檔（`cmd/iamreal-verify/README.md`）、維護者的部落格（常見問題「誰在做島民證明？」）、Threads、掛上去複製的島民證明網址、通知信裡的管理後台網址、「給開發者」和 `/llms.txt` 連到的 `docs/developers.md` 和 `spec/` 的幾個檔）。後面這幾個只是寫在頁面、標頭和通知信裡的字，Worker 自己發出的請求仍然只有內政部的兩份清冊（通知信由 `send_email` 綁定寄出，不是 Worker 發出的請求）。過卡頁面的 CSP 裡的資料網域不在這一包裡：那一組標頭寫在 `site/_headers`
  - 連結預覽圖在這一包裡的路徑都是帶 `design/screens/og-image.png` 雜湊的那一個（`checkOgImagePath`）：換了圖、沒重跑 `scripts/site-files.ts` 就部署不出去，平台也就不會一直顯示舊圖
  - JavaScript 裡長到可能是 RSA 金鑰的字串，恰好是 `spec/vectors/issuers.json` 的兩個模數，加上 Barretenberg 通用參數的那一個點（128 個位元組寫成十六進位，用它的 SHA-256 認，要恰好出現一次）。找得到的寫法是十六進位、十進位、base64、PEM；拆成數字陣列或執行時才拼起來的金鑰，這個檢查看不到
  - 沒有假的內政部、時鐘的開關和測試專用建置的其他痕跡
  - wrangler 列出的 binding 只有 `PROOF_LOG`、`DATA`、`PROOF_LOG_OBJECT_NAME`、`PROOF_LOG_KIND`、`TEST_PROOF_LOG_CLEARED_ON`，所以金鑰、網址、時鐘沒有設定值可以讀，Worker 也沒有 `ASSETS` 可以讀 Static Assets 的檔。用 `wrangler secret` 另外設在 Worker 上的密鑰不在設定檔裡，這個檢查看不到
  - 不是 JavaScript 的模組恰好是 WASM 檔和兩把驗證金鑰，SHA-256 是核對過的那三個
  - `wrangler.jsonc` 每一個環境的 `limits.cpu_ms` 都是鏡像一輪假設自己拿得到的 CPU 時間（`src/round-budget.ts` 的 `ROUND_CPU_MS`，300,000 毫秒）。設定檔裡有幾個環境就讀幾次，每個照 wrangler 讀 `--env <名稱>` 的方式讀；有一個環境沒有設、或是別的數字就不過。這一項用 wrangler 的函式庫在跑檢查的那個程序裡讀設定檔，不另外起指令，也不送請求
  - `wrangler.jsonc` 裡用測試的證明紀錄的環境，`TEST_PROOF_LOG_CLEARED_ON` 是日曆上有的日期，讀法和 Worker 執行時相同（`checkClearedOn`）。寫錯的話部署出去的測試網站全部回 `500`，這一項讓它在部署前就被擋下
  - `wrangler.jsonc` 每一個環境的 Static Assets（`checkSiteFiles`，讀法同上一項）：`run_worker_first` 是把 `/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/favicon.ico`、`/feedback.js`、`/fonts/*`、`/og-image.png`、`/pages.css`、`/proof`、`/proof/*` 排除在外的那一份，沒有 `binding`，`html_handling` 和 `not_found_handling` 是 `none`；那個環境的 `site/_headers` 和 `scripts/site-files.ts` 照它的 `PROOF_LOG_KIND` 寫出來的逐字相同，`site/_redirects` 也是；`site/` 裡 `proof/` 以外的檔案恰好是 `scripts/site-files.ts` 的 `SITE_FILES` 列的那些，`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`favicon.ico` 和 `HEAD` 裡的那一份逐位元組相同，`fonts/` 的每一個檔和 `design/fonts/web/` 的逐位元組相同。所以把設定改回「每個請求先跑 Worker」、手改一個標頭、測試網站的 `_headers` 少了 `noindex`、`site/` 多了別的檔、或 `pages.css`、`copy.js` 有還沒提交的改動，都過不了
  - `site/proof/` 裡的過卡頁面另外檢查（`checkProofPages`，[Static Assets](#static-assets) 列了每一項）。它不在 `checkDeployBuild` 裡，因為要先建置頁面；兩種部署的入口（`scripts/build-deploy.ts`、`scripts/deploy-test.ts`）都先呼叫 `buildSite`，建置完就檢查。`test/deploy.test.ts` 讀這兩支腳本，釘住 `buildSite` 在打包、讀權杖、上傳之前
- [`test/bundle.test.ts`](test/bundle.test.ts) 對新打的部署那一包逐項跑這些檢查，也把測試專用的建置打出來，確認同樣的檢查在那一包會失敗（找得到測試的金鑰、假的內政部和時鐘的開關）。

**驗證證明的程式兩種建置相同，測試專用的建置預設用的也是真的那一個；它另外能在測試明確要求時（`PUT /__test/verifier`）把 `records` 用的驗證器換成替身，替身進不了部署的那一包。** 測試專用的建置換掉的只有 `#target` 和進入點；驗證證明和 Poseidon2 的六個檔（`src/in-worker.ts` 和它引用的 `src/verify.ts`、`src/poseidon2.ts`、`src/engine.ts`、`src/barretenberg.ts`、`src/circuits.ts`）不引用 `#target`，也不引用 `src/` 裡這六個以外的檔（[`test/layout.test.ts`](test/layout.test.ts) 檢查）。兩包裡不是 JavaScript 的模組都恰好是 WASM 檔和兩把驗證金鑰，SHA-256 是核對過的那三個：部署的那一包由 `scripts/deploy-build-checks.ts` 的 `checkEngineFiles` 檢查，少一個、多一個、內容不同都不過。部署的那一包從清冊鏡像開始含這三個檔：鏡像引用 `src/in-worker.ts` 的 `poseidon2Hash`，驗證金鑰跟著同一個檔進來，送出一筆時呼叫驗證的也是它的 `proofVerifier`。測試專用的建置可以把 `records` 用的驗證器換成只看第一個位元組的那一個（上面的 `PUT /__test/verifier`），預設不換，重啟整個 Worker 之後也變回真的（[`test/records.test.ts`](test/records.test.ts) 有這兩個案例）；換上的那一個在 `test-build/index.ts`，不在這六個檔裡。部署的那一包沒有它：進入點是 `src/index.ts`，`scripts/deploy-build-checks.ts` 的 `checkNothingOfTheTestBuild` 不准那一包裡有 `/__test/`、`test-build` 這些字。找網址和金鑰長度的字串只掃 JavaScript，不掃這三個檔（它們的內容由 SHA-256 定死）。

`target.ts` 還有兩樣時間，也是測試專用的建置會換的：等內政部一份清冊最久等多久（部署的是 5 分鐘，測試換成一兩秒，測逾時才不用等幾分鐘），和一輪鏡像補之前留下的檔最久補多久（部署的是 2.5 分鐘，寫在 [`src/round-budget.ts`](src/round-budget.ts)，`target.ts` 引用它；測試可以設成別的數字來測這條界線）。

Worker 載入時檢查發證金鑰是一把 2048 位元的 G2 和一把 4096 位元的 G3，不是就不啟動。

## 驗證證明

照 ADR-0023 和 [#16](https://github.com/iamreal-tw/iamreal/issues/16) 的結論，在 Worker 裡用 Barretenberg 的 WASM 驗（[`spec/proof-verification.md`](../spec/proof-verification.md)）。

### 介面

[`src/verify.ts`](src/verify.ts) 的 `ProofVerifier`，後端只經過它驗證：

```ts
interface ProofVerifier {
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[]): Promise<boolean>;
}
```

- `circuit` 是電路的名稱，`card_proof_rs2048` 或 `card_proof_rs4096`；`publicInputs` 每個值是 32 個位元組、大端序，照電路的順序。
- 回 `true` 是通過，`false` 是拒絕。請求本身有任何不對都是拒絕，不丟例外：不認得的名稱、長度不對的證明、個數或大小不對的公開輸入、不小於模數的值、驗不過的證明、讓 Barretenberg 丟例外的證明。
- **跑不起來不是拒絕，也不是通過。** 驗證器自己跑不起來（WASM 實例化失敗、載入通用參數失敗）時 `verify` 丟例外（`EngineError`，`notStarted` 是 `true`），不回任何結果；那和證明無關，沒有任何輸入會造成它。呼叫的人不可以把它當成通過：送出一筆時這一筆不接受、不寫入，回 `500`（見[送出一筆](#送出一筆)），是後端自己的錯誤，不是 `proof` 這個拒絕代碼。下一次呼叫會重新試著實例化。[`test/engine.test.ts`](test/engine.test.ts) 確認這條路不會回 `true`，也不會回 `false`。
- Barretenberg 回的不是預期的那一種答覆、或答覆裡沒有結果時，算拒絕，並丟掉那個實例。
- 在 Worker 裡驗的那一個是 [`src/in-worker.ts`](src/in-worker.ts) 的 `proofVerifier`。之後改走 Containers 跑原生的 `bb`，換掉的是它，其他程式不動。

### 呼叫 WASM 之前的檢查

和 Go 的 [`verifier/verify.go`](../verifier/verify.go) 在呼叫 `bb` 之前做的相同，不通過就不問 WASM：

1. 證明剛好 14,656 個位元組
2. 公開輸入的個數是這個電路的個數（23 或 40），每個值剛好 32 個位元組
3. 每個值小於模數 `p`

在這幾種輸入上，WASM 和原生的 `bb` 出錯的方式不同（#16），所以兩邊都不問。

### 丟例外就換實例

WASM 丟出任何例外都算拒絕，並丟掉那個實例，下一筆重新實例化（[`src/engine.ts`](src/engine.ts)）。同一個實例一直吃例外會漏記憶體，到大約第 335 次之後連正確的證明都驗不過（#16）；[`test/verify.test.ts`](test/verify.test.ts) 有連續 500 個丟例外的證明之後再驗正確證明的案例，拿掉「丟掉實例」那一行它會失敗。測試沒辦法讓真的 WASM 回形狀不對的答覆或不啟動，這幾種情況在 [`test/engine.test.ts`](test/engine.test.ts) 用一個頂替 Barretenberg 實例的假物件測，在 Node 裡跑。

一個實例的記憶體上限設在 16 MiB（驗一筆用到 2.6 MiB）。Barretenberg 自己印的訊息不留：裡面可能帶著正在驗的內容。

### WASM 檔和驗證金鑰從哪裡來

每一次建置（測試的、`pnpm dev` 的、部署的）都先跑 [`scripts/engine-files.ts`](scripts/engine-files.ts)，核對下面三個檔的 SHA-256，寫進 `generated/`（不進版控）；任何一個不對，建置就停在這裡，不呼叫 wrangler。

| 檔案 | 來源 | SHA-256 |
|---|---|---|
| `barretenberg.wasm`（18,278,515 個位元組） | `@aztec-foundation/bb.js` 6.0.0 的 `dest/browser/barretenberg_wasm/fetch_code/browser/barretenberg.js`：單執行緒的 WASM 以 gzip 加 base64 寫在這個檔裡，取出來解壓縮 | `88c435ec45998ad74b51b25659b37e59b4beea256073138415547f8153f9ead9` |
| `card_proof_rs2048.vk.bin` | [`verifier/vk/card_proof_rs2048.vk`](../verifier/vk)，Go 的驗證器編進去的同一個檔 | `816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8` |
| `card_proof_rs4096.vk.bin` | [`verifier/vk/card_proof_rs4096.vk`](../verifier/vk) | `bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2` |

- 驗證金鑰在程式庫裡只有 `verifier/vk/` 那一份；`generated/` 裡的是每次建置時抄的，檔名加 `.bin` 是為了讓 wrangler 照預設的規則把它當成位元組載入，設定檔不用改。兩個 SHA-256 和 `spec/proof-verification.md` 的表相同（[`test/engine-files.test.ts`](test/engine-files.test.ts) 核對）。
- 自己核對 WASM 的 SHA-256：在這個目錄 `node --experimental-strip-types -e 'import("./scripts/engine-files.ts").then((m) => m.prepareEngineFiles())' && shasum -a 256 generated/barretenberg.wasm`。
- bb.js 只用到這一個檔，它的程式沒有進 Worker。載入程式是自己寫的（[`src/barretenberg.ts`](src/barretenberg.ts)）：bb.js 是抓位元組來編譯（`WebAssembly.compile`），Workers 不允許：Cloudflare 的文件把 `WebAssembly.compile`、`WebAssembly.compileStreaming`、收位元組的 `WebAssembly.instantiate`、`WebAssembly.instantiateStreaming` 和 `eval()`、`new Function` 列在一起，寫「For security reasons, the following are not allowed」（[JavaScript and web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/)，2026-11-20 讀的）。這裡是把 WASM 當模組引用，執行環境給的是編好的模組（[WebAssembly in JavaScript](https://developers.cloudflare.com/workers/runtime-apis/webassembly/javascript/)）。提供給 WASM 的是 1 塊記憶體和 5 個函式，用和 bb.js 相同的 msgpack 格式（`msgpackr`）呼叫 `bbapi` 的 `SrsInitSrs`、`CircuitVerify`、`Poseidon2Hash`；`CircuitVerify` 的設定是 `noir-recursive`，沒有別的。
- 通用參數不下載：G1 的第一個點 `(1, 2)` 和 G2 的那一個點寫在載入程式裡。G2 那 128 個位元組和 `https://crs.aztec-cdn.foundation/g2.dat` 相同（bb.js 6.0.0 的 `src/crs/net_crs.ts` 下載的網址；2026-11-20 抓下來逐位元組對過，SHA-256 `01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f`）。WASM 自己核對這兩個點，不對就中止（#16），所以寫錯的後果是什麼都驗不過，不是驗錯。
- 直接跑 `wrangler deploy` 不會經過這個核對，用的是 `generated/` 裡現有的檔；部署一律用 `pnpm run deploy:test`。

### Poseidon2

[`src/in-worker.ts`](src/in-worker.ts) 的 `poseidon2Hash(inputs: readonly Uint8Array[]): Uint8Array`（型別 `Poseidon2Hash` 在 [`src/poseidon2.ts`](src/poseidon2.ts)）：輸入和輸出都是 32 個位元組、大端序的體元素，同步，用驗證證明的同一個 WASM 實例。清冊鏡像建樹用它（[`src/crl-tree.ts`](src/crl-tree.ts)），Worker 裡沒有另一份 Poseidon2。不是 32 個位元組或不小於 `p` 的輸入丟 `RangeError`，不問 WASM。Barretenberg 跑不起來、丟例外、或回的不是雜湊時丟 `EngineError`，並丟掉那個實例（跑不起來時沒有實例可丟）；下一次呼叫用新的實例。[`test/poseidon2.test.ts`](test/poseidon2.test.ts) 拿 `spec/vectors/poseidon2.json`（Go 的 `crl/poseidon2` 讀的同一份）核對：`hash_2`、`hash_3`、`scoped_id` 每一案在 Node 裡直接呼叫這個函式（Worker 沒有只算雜湊的入口）；`revocation_tree` 每一案的樹根在本機的 workerd 裡經過清冊鏡像核對。

### 和原生的 `bb verify` 逐案比對

```sh
IAMREAL_BB=/path/to/bb pnpm test                                                          # 全部的測試，包含比對
IAMREAL_BB=/path/to/bb node --experimental-strip-types --test test/compare.test.ts        # 只跑比對
```

`IAMREAL_BB` 指到 `bb` 6.0.0（和 Go 的測試同一個變數），另外要有 `go`；沒設就跳過。約 80 秒。GitHub Actions 上，`typescript` 工作（`.github/workflows/checks.yml`；改到它的清單的 PR 和合併佇列都跑）設了兩樣，會跑到它；`web/` 的兩套瀏覽器測試在另一個工作流程，只在它們用到的檔改了才跑（`.github/README.md`）。[`test/compare.test.ts`](test/compare.test.ts) 做的事：

1. 用一個頂替 `bb` 的腳本跑 `go test ./verifier`，留下每次交給 `bb verify` 的驗證金鑰、證明、公開輸入，再把同樣的參數交給真的 `bb`。內容相同的算一案。Go 的測試裡有亂數的證明，所以每次跑的案例不完全相同。
2. 加上 Go 在呼叫 `bb` 之前就擋掉、所以腳本看不到的那幾種，每個電路 16 案：公開輸入加上 `p`、等於 `p`、`2^256 − 1`、個數多一個少一個、沒有、少一個位元組；證明是空的、多或少一個位元組、多或少一個值、非零知識的證明；別的電路的驗證金鑰（配原本的公開輸入、配那個電路的公開輸入）。
3. 每一案各問一次原生的 `bb verify -t noir-recursive`（結束代碼 0 是通過，其他都是拒絕）和本機 workerd 裡的 Worker，通過或拒絕要相同。全部比完之後，兩個電路正確的證明還要驗得過。

2026-11-20 跑的結果（原生 `bb` 6.0.0，macOS arm64；workerd 1.20261110.1）：Go 的測試呼叫 `bb verify` 1,109 次，內容不同的 1,096 案，加上第 2 項的 32 案，共 1,128 案；原生通過 2 案、拒絕 1,126 案，**沒有一案不同**。

比不到的：驗證金鑰本身被改過的情況（#16 試過少一個位元組的驗證金鑰）。這個介面不收驗證金鑰，金鑰是建置時核對過 SHA-256 的那兩把。

### 量到的

2026-11-20，Apple Silicon，本機的 workerd（1.20261110.1），從測試的程序經 HTTP 量，各 200 次的中位數。本機的 workerd 不限 CPU 和記憶體，這些數字只說明量級。

| | 往返一次 |
|---|---|
| 不存在的網址（只有 HTTP 的往返） | 2.6 ms |
| 驗證的入口，在呼叫 WASM 之前就拒絕（往返加上讀請求） | 3.9 ms |
| 驗一筆 `card_proof_rs2048` | 18.5 ms |
| 驗一筆 `card_proof_rs4096` | 18.7 ms |
| 前一筆丟了例外之後驗一筆（多一次實例化） | 20.3 ms |

- 扣掉往返，驗一筆約 15 ms，實例化約 2 ms。Worker 啟動後的第一筆（第一次實例化加驗證）往返 84 ms。
- 在 Node 22 裡直接跑載入程式一次：實例化加載入通用參數 10 ms，第一筆驗證 26 ms，第二筆 13 ms；WASM 的記憶體實例化後是 2.5 MiB，驗完兩筆是 2.6 MiB。
- 打包後的大小（部署的那一包，`wrangler deploy --dry-run` 印的）：17,999 KiB，gzip 後 4,034 KiB，幾乎都是 WASM。清冊鏡像做好之前，部署的那一包是 23 KiB（gzip 後 8.4 KiB）；**這個大小的一包還沒有上傳到 Cloudflare 過**。

## 設定檔

[`wrangler.jsonc`](wrangler.jsonc)。最上層是每個環境都一樣的：進入點、相容日期、Durable Object 的 migration、不送使用統計給 Cloudflare、一次呼叫的 CPU 時間上限（`limits.cpu_ms`，見這一節最後）。沒有 `build.command`，部署時不會執行任何自訂的指令。

每個環境一段，寫在 `env` 底下。現在只有測試環境 `env.test`（ADR-0028）：

| 欄位 | 值 | 說明 |
|---|---|---|
| `name` | `iamreal-test` | Worker 的名稱。部署的權杖只能部署這一個 |
| `workers_dev`、`preview_urls` | `false` | 不開 `workers.dev` 的網址，只走自訂網域 `test.iamreal.tw`、app 網域 `test-app.iamreal.tw` 和管理後台的網域 `test-admin.iamreal.tw`。自訂網域在儀表板上設，不在這裡（ADR-0029） |
| `triggers.crons` | `0 * * * *` | 每小時整點跑一次排程 |
| `durable_objects` | `PROOF_LOG` → 類別 `ProofLog`；`COUNTS` → 類別 `Counts`；`STARTS` → 類別 `Starts`；`CARD_PROOFS_SWITCH` → 類別 `CardProofsSwitch` | 一份證明紀錄一個 Durable Object；收使用統計的是另一個（[使用統計](#使用統計)），最上層的 migration `v3` 建它的類別；數開始過卡的又是另一個（[全站的總量上限](#全站的總量上限)），migration `v4` 建它的類別；管理後台停止收過卡的開關又是另一個（[停止和恢復收過卡](#停止和恢復收過卡)），migration `v5` 建它的類別。這個開關的狀態不存放在證明紀錄的物件裡：清空測試的證明紀錄會換物件的名稱，開關的狀態不能跟著消失 |
| `ratelimits` | `RATE_CHALLENGES` 等十個 | 照 IP 的上限，一類一個（[限流](#限流)） |
| `vars.COUNT_EVENTS_PER_MINUTE` | `600` | 一分鐘的使用統計明細最多留幾筆（[使用統計](#使用統計)）。0 到 100000 的整數；不是的話收使用統計的介面回 `500` |
| `vars.FEEDBACK_PER_DAY` | `200` | 全站每天（UTC）最多存下幾份回饋（[回饋](#回饋)）。0 到 10000 的整數；不是的話收回饋的介面回 `500`，什麼都不存 |
| `vars.CARD_PROOF_STARTS_PER_MINUTE` | `60` | 全站每分鐘最多幾次開始過卡（[全站的總量上限](#全站的總量上限)）。0 到 100000 的整數；不是的話不擋，即時的輸出寫一行 |
| `r2_buckets` | `DATA` → `iamreal-test-data` | 公開的檔案，經 `test-data.iamreal.tw` 下載（ADR-0027） |
| `vars.PROOF_LOG_OBJECT_NAME` | `test-4` | 證明紀錄那個 Durable Object 的名稱。清空測試的證明紀錄時換成下一個號碼，用過的名稱不再用（[清空測試的證明紀錄](#清空測試的證明紀錄)）；維持 `test-` 開頭（[證明紀錄和物件的名稱要對得上](#證明紀錄和物件的名稱要對得上)） |
| `vars.PROOF_LOG_KIND` | `test` | 這個環境用哪一份證明紀錄，`test` 或 `production`。它決定接受哪個場合字串、平台表是哪一張（ADR-0028）；兩者的內容寫在 `protocol/`，不在設定裡。不是這兩個值、或和 `PROOF_LOG_OBJECT_NAME` 對不上時，五個介面和 Worker 產生的每個頁面都回 `500`（Static Assets 的檔案不跑 Worker，照常送） |
| `vars.TEST_PROOF_LOG_CLEARED_ON` | `2026-11-27` | 測試的證明紀錄上次清空的日期，每一頁的標示旁寫它（[測試的證明紀錄的標示](#測試的證明紀錄的標示)）。第一次清空是 2026-11-21（紀錄規則的版本從 1 加到 2，[#120](https://github.com/iamreal-tw/iamreal/issues/120)）；第二次是 2026-11-23（Durable Object 的類別改名，migration `v2` 刪掉舊的類別，[#277](https://github.com/iamreal-tw/iamreal/issues/277)）；第三次是 2026-11-27（紀錄規則的版本從 2 加到 3，拿掉當天的更正，[#509](https://github.com/iamreal-tw/iamreal/issues/509)）；在那之前寫的是測試網站第一次部署的日期 2026-11-19。清空時和 `PROOF_LOG_OBJECT_NAME` 一起改（[清空測試的證明紀錄](#清空測試的證明紀錄)） |
| `vars.TEST_DAILY_LIMIT` | `20` | 一張卡片一天最多寫入幾筆（[一天的上限](#一天的上限)）。1 到 100，只寫數字、不補零；不是的話 API 回 `500`，Worker 產生的頁面也是。維護者在儀表板改；下一次部署寫回這裡的值。正式網站的上限是 3，寫在 `src/settings.ts`，不是設定值 |
| `vars.TEST_LIKE_DAILY_LIMIT` | `20` | 同一個匿名編號（同一張卡片對同一張卡面）、題目日期是同一天的水啦最多收幾聲（[收水啦](#收水啦)）。1 到 100，寫法和不合時的結果同上一列。正式網站是 1，寫在 `src/settings.ts`，不是設定值 |
| `send_email` | `FEEDBACK_MAIL` → 收件 `th33ts@gmail.com`，寄件 `feedback@notify.iamreal.tw` | 新回饋的通知信（[回饋](#回饋)「通知信」）。綁定只寄到這一個收件地址、只用這一個寄件地址 |
| `vars.FEEDBACK_NOTICE` | `from`、`to`，和上一列的兩個地址相同 | 通知信的寄件人和收件人，給程式用。格式不對時，Worker 不寄通知信，即時的輸出寫一行 `feedback_notice_not_sent`，`error` 是 `settings`。地址和綁定不同，或寄件地址不在 `iamreal.tw` 的子網域上時，部署前的檢查不會通過 |
| `vars.CARD_PROOFS_PAUSED` | `false` | `"true"` 停止收過卡，`"false"` 收，除非管理後台的開關是停止（[停止和恢復收過卡](#停止和恢復收過卡)）。管理後台壞掉時、要從證明紀錄重建時，維護者在儀表板改；下一次部署寫回這裡的值。不是這兩個值時，API 回 `500` |
| `vars.REBUILD_PROOF_LOG` | 空字串 | 維護者要的一次重建的名稱，空字串是沒有（[從證明紀錄重建](#從證明紀錄重建)）。1 到 40 個 `A-Za-z0-9._-`；不是的話 API 回 `500`。維護者在儀表板改；下一次部署寫回這裡的值 |
| `vars.ADMIN` | `test-admin.iamreal.tw`、團隊網域、AUD | 管理後台的網域，和 Worker 驗 Access 的 JWT 用的團隊網域和 AUD（[管理後台](#管理後台)）。格式不對時管理後台回 `500`，網站照常 |
| `vars.APP_DOMAIN` | `test-app.iamreal.tw`、團隊代號、兩個 app | app 網域和它認的 app，兩個給系統讀的檔從它產生（[app 網域](#app-網域)）。格式不對時 app 網域回 `500`，網站照常；部署前的檢查擋下格式不對、網域不對、多一個或少一個 app |
| `assets`（最上層，每個環境共用） | `./site`，沒有 binding | 樣式表、複製按鈕的程式和過卡頁面的檔案，Cloudflare 直接送，不跑 Worker（[Static Assets](#static-assets)） |

**`limits.cpu_ms` 是 `300000`，寫在最上層。** 一次呼叫最多用多少 CPU 時間：300,000 毫秒是能設的最大值，沒有設是 30 秒（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「CPU time」，2026-11-20 讀的），一棵樹都建不完（[Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)）。

- **為什麼在最上層**：鏡像的一輪照這個數字留餘裕（`src/round-budget.ts` 的 `ROUND_CPU_MS`），那是程式裡的常數，每個環境都一樣。wrangler 4.160.1 讀設定時，`limits` 是環境沒寫就沿用最上層的那一種欄位（`wrangler-dist/cli.js` 的 `normalizeAndValidateLimits` 呼叫 `inheritable`：先拿環境自己的，沒有才拿最上層的），所以之後加的環境不用再寫一次就有。[`test/environments.test.ts`](test/environments.test.ts) 釘住最上層是 300,000、環境自己沒有另外寫、每個環境照 wrangler 的讀法讀到的都是 300,000；部署前的檢查對每個環境再核對一次。
- **它不只管排程。** 這是每一次呼叫的上限：每個 HTTP 請求一樣是 300,000 毫秒；證明紀錄的 Durable Object 也是，它的每次呼叫和 alarm 用同一個設定（[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)：「Durable Objects are Worker scripts, and have the same per invocation CPU limits as any Workers do」，2026-11-20 讀的）。所以一個請求能讓後端算多久，現在是程式擋，不是這個上限擋。
- **現在可以接受的理由**：請求的內容最多讀 64 KiB（`src/api.ts` 的 `MAX_BODY_BYTES`），超過就拒絕；五個介面做的事和內容的大小無關或只和這 64 KiB 有關。送出一筆（[送出一筆](#送出一筆)）每次驗一筆證明，工作量是固定的，本機約 15 ms（[量到的](#量到的)），而且一個題目最多驗 5 次。Durable Object 裡沒有照請求內容放大的計算：寫入一筆和頁面的每個查詢各走索引；一個短編號對到的卡片通常只有一張，島民證明要讀的是那張卡片的全部紀錄，一張卡片一天最多 3 筆（測試網站照 `TEST_DAILY_LIMIT`，最多 100 筆）。頁面只收 `GET`，不讀請求的內容。之後加的介面要守住這一點：有哪個請求能讓後端算上幾秒，這個上限就不再是它的保護。

之後加正式環境，是在 `env` 底下多一段；Worker 的程式不用改，但 Static Assets 的檔案要分開：兩種證明紀錄的 `_headers` 不同，共用同一個 `site/` 過不了部署前的檢查（[Static Assets](#static-assets)「加正式環境時」），`test/environments.test.ts` 也要加對應的一段。正式的儲存桶要有和測試的同樣的生命週期規則（[每天換日公布證明紀錄](#每天換日公布證明紀錄)「部署後要維護者做的」）。最上層沒有 `name`，也沒有 binding：指令沒帶 `--env` 時，wrangler 拿套件名稱 `iamreal-worker` 當 Worker 的名稱，不會是 `iamreal-test`。

## 排程做什麼

每小時一次。先公布連線紀錄最舊一筆的日期（[連線紀錄](#連線紀錄)）、使用統計明細最舊一檔的日期（[使用統計](#使用統計)）和最早一天的加總的日期（[使用統計的加總](#使用統計的加總)），三件各做各的，和下面的鏡像也互不影響；接著公布最舊一份回饋的日期，並在有新的回饋時寄出通知信（[回饋](#回饋)），這兩件同樣各自進行，一件出錯不影響其他工作；再做一輪清冊鏡像。鏡像之後算使用統計的加總：鏡像失敗也照算，算完才把鏡像的錯誤丟出來，這一次執行照樣算失敗；加總自己出錯只寫一行 `{"event":"count_totals_not_made","error":"Error"}`，下一個小時再算。鏡像在前，是因為鏡像的一輪從自己開始時算時間（`src/round-budget.ts`）。

清冊鏡像的程式在 [`src/mirror.ts`](src/mirror.ts)，照 [`spec/revocation-tree.md`](../spec/revocation-tree.md)。鏡像四步：

**一、抓和存。**

1. 同時抓 G2、G3 的清冊，兩份互不等待。每一份從送出請求到收完最多等 5 分鐘：G2 的清冊約 17 MB，每秒 0.5 Mbit 也收得完；排程一次的牆上時間最多 15 分鐘（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「Wall time limits by invocation type」），等回應的時間不算 CPU 時間（同一頁「CPU time」）。
2. 收到完整的 `200` 時，算內容的 SHA-256。R2 裡已經有 `crl/<SHA-256>.crl` 就不重存；沒有才寫入。
3. **請求帶條件**（[#266](https://github.com/iamreal-tw/iamreal/issues/266)）。內政部一天簽 4 份清冊，鏡像一天問 24 次，大約 20 次是同一份。寫入一份新的檔時，把內政部那一次回應的 `ETag`、`Last-Modified` 和問的網址記在那個 R2 物件的自訂中繼資料（`source`、`etag`、`last-modified`）。下一輪先列出 `crl/`，每個網址找它最後存進來、帶著這些標頭、而且索引裡是可用清冊（驗過內政部的簽章）的那個檔：有 `ETag` 就帶 `If-None-Match`，沒有 `ETag` 才帶 `If-Modified-Since`，只帶一個。內政部回 `304` 時不下載、不存，那一輪這一份的結果是 `not_modified`，寫出條件所指的那個檔的 SHA-256；那個檔索引裡已經有行就不建樹，還沒有行的（上一輪中斷）照第二步補上。回 `304` 時那個檔要還在儲存桶裡，不在就算失敗
   - 標頭跟著檔走：檔被刪掉，它的條件也跟著沒有。下一輪用的是同一個網址更早的那個檔的標頭（內政部已經不是那一份，所以整份下載）；那個網址一個帶標頭的檔都沒有時不帶條件
   - 整份下載回來、發現儲存桶已經有同樣內容的檔時（`already_stored`），如果內政部這一次說的標頭和那個檔記的不同，把檔連同新的標頭重寫一次，下一輪就用新的。少了這一步，內政部把同一份內容重新放上去（`ETag` 變了）之後，到下一份清冊之前每一輪都會整份下載
   - 不記的：回應沒有 `Content-Length` 的（可能是截斷的，見下面）、標頭不是可見的 ASCII 或超過 256 個字元的。這一版之前存的檔沒有標頭：部署後第一輪照舊整份下載，照上一點把標頭補記上去，第二輪開始帶條件
   - **只拿驗過章的檔當條件**：內政部的兩個網址是明文 HTTP，路上的人可以回一次假的內容、配上內政部真的 `ETag`。那個檔會被存下來（索引裡是不可用的一行），但不會被拿來當條件，下一輪照樣問到真的那一份。拿它當條件的話，內政部自己會一直回 `304`，到下一份清冊之前鏡像都拿不到真的
   - 沒有 `ETag`、只有 `Last-Modified` 時，條件是「在那之後有沒有改」：內政部換回比較舊的檔時會回 `304`。現在兩個網址都給 `ETag`，不走這一條
   - 內政部兩個標頭都不給時，每一輪照舊整份下載、比 SHA-256
   - 沒帶條件卻收到 `304` 算失敗
4. 下面的情況算失敗，那一份不存任何檔，另一份照常：
   - 狀態不是 `200`（帶了條件的 `304` 除外）、連不上、超過 5 分鐘
   - 執行環境回報連線中斷
   - 收到的長度和回應的 `Content-Length` 不同
   - 內容是 0 個位元組
   - 內容超過 32 MiB（33,554,432 個位元組）。回應有 `Content-Length` 時看它，不讀內容；沒有時邊讀邊數，超過就停

**二、補索引。** 列出儲存桶裡 `crl/` 底下的清冊檔，讀 `crl/index.jsonl`；有檔案、索引裡沒有行的，一個一個讀出來：

1. 核對內容的 SHA-256 和檔名相同。
2. 讀清冊、驗章（[`src/crl.ts`](src/crl.ts)）：可不可用、原因代碼和它們的順序，和 Go 的 [`crl/`](../crl) 相同。簽章用兩把發證金鑰各試一次，哪一把驗得過，`issuer` 就是哪一把。
3. 可用的建樹（[`src/crl-tree.ts`](src/crl-tree.ts)），得到樹根。
4. 這個檔的行加進索引，整份索引重寫一次。
5. 把索引現在列著的最新清冊告訴證明紀錄的 Durable Object（第三步）。

所以：

- **可用不可用都存、都有一行。** 內政部的伺服器回一頁 HTML 的錯誤訊息，也會存起來，索引裡是 `-not_usable_der`。
- **索引裡已經有的檔不再讀、不再建樹。** 內政部沒有換清冊的那幾個小時，這一步只列一次儲存桶、讀一次索引，索引不重寫。
- **寫到一半失敗，下一輪補得回來。** 補的依據是儲存桶裡有什麼，不是這一輪抓到什麼：上一輪存了檔、還沒寫行就結束，這一輪補上那一行，內政部那時已經換了清冊也一樣。索引是一個物件，每次整份換掉，不會有人讀到半份。讀到的索引有寫法不合規格的行、重複的行、對不到檔案的行時，那些行不算數，從檔案重來。
- **一個檔拿不到行，只是那個檔的事。** 內容和檔名不符、讀不出來、建樹時 Barretenberg 出錯：那個檔記一行 `failed`，其他檔照做，Durable Object 照樣被告知，下一輪再試那個檔。這一次排程最後以例外結束。
- **這一輪抓到的檔先做，一定做。** 之前留下、還沒有行的檔接著做，照寫進儲存桶的時間，新的先做（過卡要用的是最新的清冊）；但這一輪開始補索引滿 2.5 分鐘之後就不再開始新的一份，留給下一輪。一輪假設自己拿得到 300,000 毫秒的 CPU 時間（`wrangler.jsonc` 的 `limits.cpu_ms` 設的數字；排程實際拿到的是不是這個數字還沒量到，見 [Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)），留下的 2.5 分鐘給最後開始的那一份建樹：最大的一份（G2）在本機要 27 到 29 秒，留的是本機的 5 倍；Cloudflare 上量到的是四棵樹約 157 秒，不到本機的 2 倍。Worker 裡讀不到自己用了多少 CPU 時間，所以用牆上時間算；補索引這一段不是在算就是在等儲存桶，用掉的 CPU 時間不會比牆上時間多。**這個算法靠時鐘是新的，而 Cloudflare 上的時鐘只在 I/O 之後才前進**：程式在算的時候 `Date.now()` 停在上一次 I/O 的時間（[Performance and timers](https://developers.cloudflare.com/workers/runtime-apis/performance/)：「only advance or increment after I/O occurs」；[Security model](https://developers.cloudflare.com/workers/reference/security-model/)：「`Date.now()` returns the time of the last I/O. It does not advance during code execution」；2026-11-20 讀的）。一棵樹是幾十秒沒有 I/O 的計算，所以每次要不要再起一份之前，先對儲存桶問一次索引在不在（`head`），問完才讀時鐘（`src/mirror.ts` 的 `elapsedMs`）；前一份失敗、後面沒有任何 I/O 的時候也一樣。把讀時鐘挪到別的地方，這條界線在線上會無聲地失效，而本機的 workerd 時鐘照常前進（同一頁：「In local development, however, timers will increment regardless of whether I/O happens or not」），測試看不出來。整份索引不見時，要分好幾輪才補得完，每一輪寫的行都留著。
- **一輪做到一半被停掉，寫好的行留著。** 用完 CPU 時間的那一次呼叫會被 Cloudflare 停掉。索引每做完一個檔就寫一次、寫完就告訴 Durable Object，所以停在第二份的建樹時，第一份的行已經在索引裡、Durable Object 也知道；第二份的檔已經存著，之後的某一輪補它的行。這一輪抓到的兩份不看時間、一定做：兩份加起來超過一次呼叫的上限時，沒有哪一輪做得完，那是把鏡像搬出 Worker 的時候（ADR-0023）。
- **兩輪同時跑，不會蓋掉對方的行。** 索引用條件式寫入：只有儲存桶裡的索引還是這一輪讀到的那一份（照 ETag），或讀的時候沒有、現在也還沒有，才寫得進去（[R2 的條件式操作](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations)）。寫不進去就重讀索引、把自己的行加到新的那一份上再寫，最多試 5 次。Durable Object 那邊沒有同樣的保護：`setNewestCrls` 整份換掉、不比新舊，所以兩輪同時跑時，比較晚讀索引的那一輪第一次交，可能把 Durable Object 換回比較舊的兩份，到它下一次交（寫完下一行，或下一輪開始）才又是最新的。換回來時，最新那一份第一次交來的時間照舊（`crl_arrivals` 的列寫了就不改，不在最新兩份裡也留 7 天），所以它不會被當成剛到，第二新那一份也不會因此多收一段。排程一小時一次、一輪不到一分鐘，兩輪重疊要有一輪跑超過一小時或被手動觸發。
- **讀一個檔花的時間和記憶體不超過它大小的線性倍數。** 清冊編號最多 20 個位元組、延伸欄位最多 16 個是規格的規定（[#120](https://github.com/iamreal-tw/iamreal/issues/120)）：超過的清冊不可用，讀的時候先看長度、只數個數，不轉成數字、不留下來。16 個以內的延伸欄位兩兩比有沒有重複。見[量到的](#清冊鏡像量到的)「故意做來拖時間的檔」。
- **不替每一筆廢止建物件**（[#26](https://github.com/iamreal-tw/iamreal/issues/26)）：在原始位元組上逐筆走，簽章驗得過之後再走一遍，每個序號的鍵直接寫進一個 `Uint32Array`，重複的序號和最低 127 位元相同的鍵用排序找。沒有簽章的檔不配置鍵的陣列。讀完之後檔案的位元組就放掉，建樹時只留著鍵。
- **建樹時讓出執行緒。** 樹切成最多 4,096 塊（樹根往下 12 層的子樹），每做完約 256 個鍵就等一次 `setTimeout(0)`，同一個實例裡等著的請求在這時候被處理。

**三、告訴證明紀錄的 Durable Object。** 從索引取每把發證金鑰最新兩份可用的清冊（照清冊編號，和裝置選清冊的方法相同；不可用的不算），把樹根、編號、清冊日期交給證明紀錄的 Durable Object，它整份換掉自己存的（[`src/proof-log.ts`](src/proof-log.ts) 的 `setNewestCrls`），並記下每一份第一次交來的時間：同一份（同一把金鑰、同一個清冊編號、同一個樹根）再交一次，時間不變。每一輪一開始讀完索引就交一次，不管有沒有新的清冊；之後每寫完一次索引再交一次，所以 G2 的新清冊不用等 G3 的樹建完。

要守住的只有一條：**鏡像交給 Durable Object 的樹根，交的那一刻已經列在儲存桶的索引裡。** 交出去的是從剛寫成功、或剛讀到的那一份索引算的。寫索引時丟例外的話，那次寫入可能其實做了，所以先重讀索引才決定交什麼；重讀也失敗，就在讀到之前都不交（[`test/mirror-invariant.test.ts`](test/mirror-invariant.test.ts) 用一個寫入會出錯的假儲存桶，在每一次交的當下核對）。

這一條講的是每一次交的當下，不是 Durable Object 任何時刻存著的東西：見下面「兩輪同時跑」。

**四、寫清冊差異檔**（[#545](https://github.com/iamreal-tw/iamreal/issues/545)）。清冊差異檔從同一把發證金鑰的上一份可用清冊還原出這一份，格式、檔名、哪兩份算相鄰、什麼樣的差異檔不可用，寫在規格「CRL patches」；讀它的程式和標準答案的測試在 [`src/crl-patch.ts`](src/crl-patch.ts)、[`test/crl-patch.test.ts`](test/crl-patch.test.ts)（讀 `spec/vectors/crl-patch.json`）。差異檔放在 `crl/patches/<上一份的 SHA-256>-<這一份的 SHA-256>.patch`，不是清冊存檔的一部分：索引不列它，上面兩步列檔案時也不看它。

1. 第二步做完、每一份補上的行都交給 Durable Object 之後才開始，所以差異檔不會讓 G3 的新清冊等 G2 的差異檔。
2. 這一輪補上行的每一份可用清冊，寫它的差異檔：上一份是索引現在列著的、同一把金鑰照清冊編號排在它前面的那一份可用清冊。第一份沒有。不可用的檔不做差異檔，也不當上一份。這幾份不看時間，一定做，和它們的行一樣。
3. 接著把索引裡每一對相鄰、還沒有差異檔的可用清冊補上，新的先補。和第二步補舊的檔用同一條時間界線（`catchUpMs`，從這一輪開始補索引算起）：每開始一份之前先看時間，到了就留給下一輪，這不算錯誤。這一版部署之前已經在存檔裡的清冊，也是這樣補上的。哪些差異檔已經有，看第二步列 `crl/` 時一起列到的 `crl/patches/`。
4. 一份差異檔：從儲存桶讀出兩份原檔，各自核對 SHA-256 和檔名相同；算出差異檔；在記憶體裡用它還原一次，還原出來的 SHA-256 等於檔名的後半才寫。差異檔怎麼找相同的段落不屬於規格，只影響大小：以上一份每 32 個位元組為一段建雜湊表，在這一份上逐位元組找得到的段落，往前往後延伸成一次複製，中間的寫入；延伸之後不到 64 個位元組的段落不複製（內政部的清冊照序號排，同一秒廢止的每一筆，序號以外的 33 個位元組都相同，散在整個檔裡，複製那種段落會跳過中間的整段，見下面「清冊差異檔量到的」）。測試網站 2026-11-28 的存檔，每一對相鄰的可用清冊都量了（見同一節）。
5. 一份差異檔寫不成（原檔讀不到、還原出來對不上、寫入出錯）只是那一份的事：那份清冊的行、交給 Durable Object 都已經做完，不等它；其他差異檔照做；這一次排程最後以例外結束，下一輪再試。
6. 一對清冊之間後來多了一份（比較晚才補上行的檔），原本那一對的差異檔留著：它照樣還原得出那一份，只是不再是相鄰的兩份。新的兩對照上面補上。

差異檔從原檔隨時重算得出來，不像原檔那樣鎖（ADR-0033 的鎖只在 `crl/0` 到 `crl/f`）。

```ts
interface KnownCrl {
  root: string;      // 樹根，64 個小寫十六進位數字，和紀錄的 smt_root 同一種寫法
  crlNumber: string; // 清冊編號，十進位
  crlDate: string;   // 清冊日期：thisUpdate 的台灣日期，YYYY-MM-DD
}
type NewestCrls = { G2: KnownCrl[]; G3: KnownCrl[] }; // 每把最多兩份，最新的在前
```

Durable Object 用 `newestCrls()` 讀出來。送出一筆時的檢查（樹根是不是最新那一份的，或清冊剛換時第二新那一份的；最新那一份是不是太舊）用的就是它和第一次交來的時間（見[送出一筆](#送出一筆)）。

只要有一份清冊沒抓到、有一個檔沒補上行、索引沒寫成、沒交給 Durable Object、或有一份差異檔沒寫成，這一次排程就以例外結束，在 Cloudflare 的紀錄上是失敗的一次；做得到的部分照樣做完。

寫進資料儲存桶的每個物件都設 `Cache-Control`：資料網域的快取規則是「有就照它，沒有就不快取」。

| 物件 | `Cache-Control` | 理由 |
|---|---|---|
| `crl/<SHA-256>.crl` | `public, max-age=31536000, immutable` | 檔名就是內容的雜湊，內容不會變 |
| `crl/index.jsonl` | `public, max-age=60` | 內政部簽發新的清冊就會變 |
| `crl/patches/<SHA-256>-<SHA-256>.patch` | `public, max-age=31536000, immutable` | 和原檔一樣：檔名是兩份原檔的雜湊，同一個名字還原出來的一定是同一個檔 |

**鏡像在一個換得掉的介面後面**（ADR-0023）：`src/mirror.ts` 的 `CrlMirror`，只有一個方法 `round()`，回傳這一輪做了什麼、哪裡出錯，不丟例外。現在的實作 `crlMirrorInWorker` 全部在 Worker 裡做，要的東西（來源、儲存桶、發證金鑰、雜湊、兩個時間、告訴 Durable Object 的函式 `tell`）由 `src/index.ts` 交給它；超過 Workers 的限制時換掉它（例如在 Containers 跑 Go 的 `crl/`），`src/index.ts` 只改建立它的那幾行。

**有一種截斷在抓的時候擋不住。** 回應沒有 `Content-Length`（chunked）、連線在最後一塊之前斷掉時，本機的 workerd（1.20261110.1）不回報錯誤，收到的那一段看起來就是完整的回應，會被存起來。它不是內政部簽的清冊，索引裡是不可用的一行。回應有 `Content-Length`、連線提早斷掉時，本機的 workerd 既不報錯也不結束，所以是等到逾時才算失敗。這兩件事在 Cloudflare 上是不是一樣，還沒有在部署的環境看過。

排程寫的紀錄只在即時的輸出看得到（`wrangler tail` 或儀表板的即時紀錄），沒有開保存。每一份來源一行，每一個補上行的檔一行：

```
{"event":"crl_mirror","at":"2026-11-20T08:00:00.123Z","issuer":"G3","result":"stored","sha256":"…"}
{"event":"crl_index","at":"2026-11-20T08:00:00.123Z","result":"indexed","sha256":"…","issuer":"G3","crl_number":"2026112016","crl_date":"2026-11-20","root":"…","entries":178020,"keys":178020,"hashes":434659,"read_ms":113,"tree_ms":15657}
{"event":"crl_patch","at":"2026-11-20T08:00:00.123Z","result":"written","from":"…","to":"…","bytes":11295,"ms":512}
```

- `crl_mirror` 的 `result` 是 `stored`（新的一份）、`already_stored`（整份下載了，已經有）、`not_modified`（內政部回 `304`，沒有下載；`sha256` 是鏡像手上的那一份）、`failed`（附 `error`）。
- `crl_patch` 的 `result` 是 `written` 或 `failed`（附 `error`）；`from`、`to` 是兩份原檔的 SHA-256，`bytes` 是差異檔的大小，`ms` 是從讀原檔到寫完，和 `read_ms` 一樣只有本機是準的。
- `crl_index` 的 `result` 是 `indexed` 或 `failed`（附 `error`）。`entries` 是廢止的筆數，`keys` 是樹裡的鍵數，`hashes` 是建樹算了幾次 Poseidon2；`read_ms` 是從儲存桶讀出來到驗完章，`tree_ms` 是建樹，都是毫秒。**`read_ms` 和 `tree_ms` 只有在本機是準的**：Cloudflare 上時鐘在計算時不前進（見上面「這一輪抓到的檔先做」），這兩個數字都是算完才讀時鐘，中間沒有 I/O，線上會偏小，可能是 0。線上用了多少 CPU 時間看儀表板的 Metrics。

### 和 Go 的 `crl/` 逐案比對

[`test/crl-testdata.test.ts`](test/crl-testdata.test.ts)，在 `pnpm test` 裡。每一份清冊當成假的內政部的回應，經過本機 workerd 裡的整個 Worker，看儲存桶裡的索引。

1. `crl/testdata/` 的 61 份自製清冊：每一份的可用不可用、原因代碼、樹根、編號、時間、清冊日期，和 `crl/testdata/expected.json`（Go、`web/`、`device-core/` 的測試讀的同一份）相同。包括清冊編號剛好 20 和 21 個位元組、清冊和一筆的延伸欄位剛好 16 和 17 個。
2. `crl/testdata/times/` 的 75 份（最後十六份不是時間：九份是延伸欄位的 OID，一個數字剛好是 2^31−1 和 2^31、不是最短寫法、沒寫完、空的，規格「Object identifiers」；七份是元素後面多了東西）：`thisUpdate`、`nextUpdate`、一筆的 `revocationDate` 用各種寫法（沒有秒的 UTCTime、帶時差、有小數、`Z` 後面還有字元、西元 0 年和 9999 年、不存在的日期……）。每一份在索引裡的那一行，和 `crl/testdata/times/expected.json` 寫的逐字相同；Go、`web/`、`device-core/` 的測試讀同一份。時間只收 RFC 5280 的兩種寫法（規格「Times」）：`Z` 結尾、有秒的 UTCTime 和 GeneralizedTime，其他寫法的檔是 `-not_usable_der`。線上的清冊每個時間都是 12 位數字加 `Z` 的 UTCTime。
3. 把儲存桶裡的清冊檔寫到一個目錄、鏡像寫的清冊差異檔寫到它的子目錄 `patches/`，跑 Go 的 `iamreal-crl index`，印出來的索引和儲存桶裡的 `crl/index.jsonl` 逐位元組相同：子目錄不是存檔的一部分。除了上面 136 份，還有 3 個不是清冊的檔和 1 份測試金鑰簽的清冊。**這一項要有 `go`，沒有就跳過；前兩項不用。**

2026-11-21 跑的結果（#120 之後，那時是 106 份）：三項都過，共 110 個檔，索引 110 行，沒有一行不同。

### 清冊鏡像量到的

2026-11-20，Apple Silicon。清冊是測試網站 2026-11-19 鏡像下來的兩份（[第一次部署量到的](#第一次部署量到的)那兩個 SHA-256），從 `test-data.iamreal.tw` 下載，沒有對內政部送請求。**本機的 workerd 不限 CPU 和記憶體，這些數字只說明量級；Cloudflare 上量到的在 [Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)：30 秒的 CPU 時間不夠建完 G2 的樹，設成 300,000 毫秒之後一輪建四棵樹約 157 秒。**

本機的 workerd（1.20261110.1），整個 Worker，發證金鑰換成內政部的兩把，假的內政部送出那兩份檔，跑一次排程：

| | G2 | G3 |
|---|---|---|
| 大小 | 16,893,934 位元組 | 8,818,913 位元組 |
| 廢止的筆數、樹裡的鍵數 | 341,055 | 178,020 |
| 從儲存桶讀出來、算 SHA-256、讀清冊、驗章、排序 | 200 ms | 113 ms |
| 建樹 | 29.2 秒 | 15.7 秒 |
| Poseidon2 算了幾次 | 833,443 | 434,659 |
| 樹根 | `08aca62b…e1f9` | `04c63283…ffdd` |

- 整次排程 45.4 秒，幾乎都是 Poseidon2：每次約 35 µs，包含 msgpack 的編碼和解碼。`limits.cpu_ms` 設的 300,000 毫秒是這個數字的 6 倍多；沒有設的時候排程約 30 秒被停，比這個數字少。
- 兩個樹根和 Go 的 `iamreal-crl check` 對同一份檔案算的相同。
- 接著再跑一次排程（兩份都已經在索引裡）：48 ms。
- 建樹的時候每 100 ms 對同一個 Worker 送一個請求，共 314 個：往返的中位數 41 ms，第 95 百分位 64 ms，最久 339 ms。沒有鏡像在跑時是 2.6 ms。
- 在 Node 22 裡直接跑同一段程式，Poseidon2 每次約 30 µs，G2 建樹 25.7 秒、G3 13.5 秒。
- 審查後的修正（條件式寫入、每寫一次索引就告訴 Durable Object 一次）之後再跑一次：整次排程 42.5 秒，G2 建樹 27.5 秒、G3 14.4 秒，樹根相同；建樹時的請求往返中位數 38 ms。

記憶體，在 Node 22 裡量（workerd 裡量不到）。G2 那一份，和一份 Go 的 `crl/internal/crltest/makecrl` 做的同樣大小的自製清冊（16,937,158 位元組，342,152 筆），結果相同：

| | JavaScript 的記憶體（`heapUsed`） | `ArrayBuffer` |
|---|---|---|
| 讀完清冊（放掉檔案之前），沒有強制回收時看到的高點 | 25 MB | 30.5 MB：檔案 16.9 MB，加鍵的兩份陣列（排序前、排序後）各 6.5 MB |
| 讀完、檔案放掉、回收之後 | 8.6 MB | 6.5 MB：排序後的鍵 |
| 建完樹、回收之後 | 6 到 10 MB | 6.6 MB |

- 排序當下多一個 1.4 MB 的陣列，沒有取樣到，所以 `ArrayBuffer` 的高點約 32 MB。
- 自製的那一份在 JavaScript 的記憶體限制 24 MB（`--max-old-space-size=24`）下跑得完，樹根和 Go 算的相同。
- WASM 的線性記憶體另計，上限 16 MiB，建樹用到 2.5 MiB 上下（[#26](https://github.com/iamreal-tw/iamreal/issues/26)）。
- 抓和存的那一步，兩份清冊同時在記憶體裡，約 26 MB；補索引時一次只讀一份。兩份都剛好是上限 32 MiB 時，這一步是 64 MiB；沒有 `Content-Length` 的回應在接起來的那一刻多佔一倍。
- 寫一份清冊差異檔時，上一份、這一份、還原出來的一份同時在記憶體裡，加上找相同段落的雜湊表（上一份每 32 個位元組一格，格數取 2 的次方、至少兩倍，兩個 `Int32Array`）：G2 現在約 17 MB，合計約 67 MB；三份都是上限 32 MiB 時約 112 MiB，接近 Worker 的 128 MB。只有內政部簽的可用清冊才做差異檔，所以路上的人送不出這麼大的檔；內政部的清冊長到 25 MB 上下時，要改成不另外配置還原出來的那一份（例如逐段比對這一份），或把鏡像搬出 Worker（ADR-0023）。這是在 Node 裡算的，Cloudflare 上還沒量。

**故意做來拖時間的檔。** 這種檔不需要簽章就會被存下來：內政部的網址是 `http://`，路上的人可以換掉回應；存下來之後，每一個獨立驗證的人都要讀它。[#120](https://github.com/iamreal-tw/iamreal/issues/120) 之前，清冊編號沒有長度上限、延伸欄位沒有個數上限，第二輪審查 2026-11-20 在 Node 裡量到：清冊編號 1 MB 的檔讀一次記憶體的高點多 97 MiB，4 MB 多 339 MiB，32 MiB 多 2.7 GiB；280 萬個清冊層級延伸欄位的檔多 623 MiB；Go 讀 16 MB 的清冊編號要 44.4 秒。現在規格給了上限（[`spec/revocation-tree.md`](../spec/revocation-tree.md)「Which CRLs」）：清冊編號最多 20 個位元組，超過的先看長度就停，不轉成數字；清冊和每一筆的延伸欄位最多 16 個，超過的只數、不留。

照下載上限 32 MiB（33,554,432 個位元組）之內能造的最壞情況重量，每一種一個檔。檔案由 [`crl/internal/crltest/makelarge`](../crl/internal/crltest/makelarge) 寫（`go run ./crl/internal/crltest/makelarge -out DIR`），用一把當場產生、沒有人信任的金鑰簽，所以都是 `-not_usable_signature`。量法是 [`test/crl-size.ts`](test/crl-size.ts)（`node --experimental-strip-types test/crl-size.ts DIR [INDEX]`，不是 `pnpm test` 的一部分）：每個檔一個 Node 的程序，從讀檔前到 `readCrl` 回來，程序的最高常駐記憶體（`maxRSS`）多了多少。

2026-11-21，Node 22.23.4，Apple Silicon（M1 Max），同一份量兩次，數字差不到 10%，表裡是第一次的：

| 檔案 | 大小 | `readCrl` | 記憶體高點多用 | 其中檔案本身 |
|---|---|---|---|---|
| 清冊編號 1,000,000 個位元組 | 1,000,482 | 3 ms | 2.7 MiB | 1.0 MiB |
| 清冊編號 4,000,000 個位元組 | 4,000,482 | 4 ms | 6.4 MiB | 0.7 MiB |
| 清冊編號約 33,553,000 個位元組（上限之內最長） | 33,553,490 | 23 ms | 66.0 MiB | 32.1 MiB |
| 3,050,361 個不同的清冊層級延伸欄位 | 33,554,428 | 113 ms | 68.4 MiB | 32.1 MiB |
| 一筆帶 3,050,356 個不同的延伸欄位 | 33,554,423 | 112 ms | 68.0 MiB | 32.1 MiB |
| 1,677,697 筆廢止（一個位元組的序號，沒有延伸欄位） | 33,554,417 | 147 ms | 68.6 MiB | 32.1 MiB |
| 一筆的序號約 33,553,000 個位元組 | 33,553,505 | 23 ms | 66.0 MiB | 32.2 MiB |
| 發證者名稱約 33,553,000 個位元組 | 33,553,457 | 23 ms | 66.0 MiB | 32.1 MiB |
| 一個延伸欄位的 OID 約 3,355 萬節 | 33,553,505 | 90 ms | 66.1 MiB | 32.1 MiB |
| 16 個延伸欄位，其中 15 個的 OID 各約 224 萬節、只差最後一節 | 33,554,176 | 441 ms | 66.1 MiB | 32.2 MiB |
| 一個清冊延伸欄位，OID 後面 16,776,000 個 NULL（2026-11-26 加量的四個檔，[#410](https://github.com/iamreal-tw/iamreal/issues/410)；不是 DER） | 33,552,489 | 1 ms | 32.5 MiB | 32.2 MiB |
| 一筆廢止，日期後面 16,776,000 個 NULL（不是 DER） | 33,552,501 | 0 ms | 32.4 MiB | 32.1 MiB |
| `tbsCertList` 最後面 16,776,000 個 NULL（不是 DER） | 33,552,471 | 2 ms | 37.1 MiB | 36.8 MiB |
| 1,118,000 筆廢止，每筆一個延伸欄位 | 33,540,477 | 241 ms | 69.0 MiB | 32.1 MiB |
| 對照：線上的 G2（2026-11-21 05 時，340,633 筆，可用） | 16,873,034 | 229 ms | 59.3 MiB | 16.2 MiB |

- 小的檔「其中檔案本身」比檔案小：讀檔用到的是程序原本就有、還沒算進高點的記憶體。
- **記憶體的高點約是檔案的兩倍，不管內容是什麼。** 多出來的那一份是驗章：Node 的 `crypto.subtle.verify` 把要驗的內容複製一份（另外量過：驗一段 32 MiB 的內容，高點多 32.9 MiB），驗完放掉。鍵的陣列（每筆 20 個位元組，排序時再兩份）只在簽章驗得過之後才配置，所以沒有簽章的檔用不到它；上表最後一列可用的 G2 有。上限之內最大的檔，讀的這一步約 66 到 69 MiB，離每個實例的 128 MB（約 122 MiB）有約 50 MiB；實例本身另外用的（JavaScript 的程式、WASM 的 16 MiB 上限）沒有量進來。
- **時間和大小成線性。** 最慢的是 15 個長得幾乎一樣的 OID，0.44 秒（Spec 審查用 16 個各 1.9 MB 的量到 0.58 秒）：找重複的延伸欄位是兩兩比（最多 16 個，120 次），每一對都要比到最後一節，比的位元組總數最多是檔案大小的 15 倍左右。其次是 168 萬筆，0.15 秒。找重複不再用集合，也不替 OID 建字串。
- **其他沒有給上限的，和為什麼不用：** 筆數、序號的長度、發證者名稱的長度、OID 的長度，上表各有一列，都在檔案大小的兩倍之內；序號超過 20 個位元組的先看長度就不讀。巢狀沒有列：讀的程式只走固定的幾層（`CertificateList`、`tbsCertList`、每一筆、延伸欄位），發證者名稱和延伸欄位的內容不往下讀（清冊編號除外，它是一個 INTEGER），所以裡面巢狀再深也只是一段位元組。
- **Go 的 `iamreal-crl index` 對這 10 個檔寫出的索引，和 `test/crl-size.ts` 用 `src/crl-index.ts` 寫的逐位元組相同。** Go 讀完 10 個檔共 1.5 秒，程序的最高常駐記憶體 702 MB：Go 的 `crl.Parse` 把 OID 的每一節存成一個 `int`，每一筆存成一個結構。Go 的程式是獨立驗證的人在自己的電腦上跑的，不在 Worker 裡。
- **數字只說明量級。** 是在 Node 裡量的，不是在 workerd 裡；本機的 workerd 不限記憶體，量不到。workerd 的 `crypto.subtle.verify` 會不會也複製一份沒有查。Cloudflare 上超過記憶體上限時實際會怎樣也沒有試過。
- **這種檔不再讓每一輪停在它。** 它照樣存進儲存桶、照樣有一行（`-not_usable_signature` 或更前面的原因），之後每一輪讀到它的時間和記憶體都在上表之內，排在它後面的檔照常補。索引的那一行不會變長：超過 20 個位元組的清冊編號寫 `-`。

**部署之後要看的**（第一項有答案了，其餘還沒有）：

- Cloudflare 上一次排程真的 CPU 時間：看儀表板的 Metrics。`wrangler tail` 的 `crl_index` 那幾行的 `tree_ms` 在線上不可靠（時鐘在計算時不前進，見「排程做什麼」），不能拿來當建樹的時間。第一次只知道超過 30 秒；`limits.cpu_ms` 設成 300,000 之後的第一輪約 157 秒，建了四棵樹（[Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)）
- 18 MB（gzip 後 4 MB）的一包上傳得上去、啟動得了
- 編好的 WASM 機器碼算不算進每個實例 128 MB 的記憶體上限。Cloudflare 的文件寫的是「Each isolate can consume up to 128 MB of memory, including the JavaScript heap and WebAssembly allocations」（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)，2026-11-20 讀的），沒有講機器碼
- 第一次排程要補的檔：儲存桶裡從 2026-11-19 起每小時鏡像下來的清冊都還沒有行，有幾份沒有查過。一輪補不完時分幾輪補，補齊之前索引只列一部分

### 清冊差異檔量到的

2026-11-28（台灣時間），[#545](https://github.com/iamreal-tw/iamreal/issues/545) 合併、部署到測試網站之後。

**部署後第一輪。** 04:00（台灣）的排程開始補存檔裡已經有的 68 份清冊之間的差異檔，04:11 看到 43 份：G3 的 33 對全部，G2 照新的先補了最新的 10 對，其餘 23 對留給下一輪（時間界線，見上面第 3 點）。下載兩份最新的差異檔：

| 金鑰 | 差異檔 | 大小 | `Cache-Control` | 還原 |
|---|---|---|---|---|
| G3（2026112717 → 2026112723，多 168 筆） | `47c191c8…-a50f5608….patch` | 11,295 | `public, max-age=31536000, immutable` | 用 `src/crl-patch.ts` 和另外寫的 20 行 Python 各還原一次，8,962,944 個位元組，SHA-256 和檔名的後半相同 |
| G2（2026112717 → 2026112723，多 56 筆） | `ec595cbf…-b1015551….patch` | 3,906 | 同上 | 同上，16,823,199 個位元組 |

**第一版找段落的方法在一半的對上做出幾 MB 的差異檔。** 同一輪寫出的 43 份裡，G3 有 17 份超過 1 MB（最大 7,894,659 位元組），G2 有 6 份（最大 16,389,646 位元組，幾乎是整份）。還原都對，只是大。原因：內政部的清冊照序號排，一筆約 49 到 50 個位元組，其中序號以外的 33 個位元組（廢止時間、原因代碼、下一筆的開頭）對同一秒廢止的每一筆都相同，散在整個檔裡（G3 的 2026112723 那一份：180,928 筆照序號排好，其中 112,915 筆的廢止時間和別的某一筆相同）。新加的那一筆剛好有一段和上一份後面某處的這種段落相同時，第一版就從那裡複製，複製只能往前走，中間的整段只好寫入。2026112710 → 2026112717 那一對（G3，多 360 筆，全是新增，順序不變）是 4,467,743 位元組。修正：延伸之後不到 64 個位元組的段落不複製。[`test/crl-patch.test.ts`](test/crl-patch.test.ts) 有一案照這個樣子做，修正前差異檔 1,096 個位元組，修正後不到 200。

**修正後，同一份存檔的每一對**（本機的 Node 22，從 `test-data.iamreal.tw` 下載全部 68 份，851 MB）：

| 金鑰 | 對數 | 全部還原得出原檔 | 差異檔合計 | 最大 | 最小 | 做一份最久 |
|---|---|---|---|---|---|---|
| G2 | 33 | 是 | 160,945 | 14,447 | 323 | 204 ms |
| G3 | 33 | 是 | 348,881 | 23,491 | 2,765 | 44 ms |

一對多一筆約 65 個位元組（一筆約 50 個位元組加一次複製的 9 個和一次寫入的 5 個）；簽章 256 或 512 個位元組，每一份都要寫入。整份存檔 851 MB，差異檔合計約 510 KB。

**已經寫出去的大差異檔不會自己換掉。** 鏡像只補沒有差異檔的對，名字在就不再寫。那些檔還原得對，只是大；要換成小的，在 Cloudflare 上刪掉測試網站資料儲存桶的 `crl/patches/`，之後的排程會照上面的方法補回來。正式網站還沒有差異檔，不受影響。

**測試網站重做了一次**（2026-11-28，[#545 的留言](https://github.com/iamreal-tw/iamreal/issues/545#issuecomment-7231674004)）：

- 09:25 在儀表板刪了 `iamreal-test-data` 的 `crl/patches/`：68 個物件，全是差異檔，約 140 MB（139,841,560 位元組），其中 23 個超過 1 MB。`crl/index.jsonl` 和 70 份原檔沒動。
- 10:00 的排程補回 59 份，11:00 的補完剩下的 9 份：索引裡每一對相鄰的可用清冊（G2、G3 各 34 對）都有差異檔了。
- 從資料網域下載全部 68 份（帶查詢字串，繞過下面講的快取），用另外寫的 20 行 Python 還原，68 份的 SHA-256 都和檔名的後半相同。每一份也和本機用同一版 `src/crl-patch.ts` 從兩份原檔做出來的逐位元組相同。

| 金鑰 | 對數（2026111917 到 2026112805） | 合計 | 最大 | 最小 |
|---|---|---|---|---|
| G2 | 34 | 161,881 | 14,447 | 323 |
| G3 | 34 | 356,329 | 23,491 | 2,765 |

**刪掉的差異檔，資料網域的快取還會送。** 差異檔和原檔一樣帶 `Cache-Control: public, max-age=31536000, immutable`，資料網域照這個標頭在 Cloudflare 的邊緣留一份。刪掉之後：

- 不帶查詢字串的 `GET` 照樣回 `200` 和舊的內容（`cf-cache-status: HIT`，`age` 約 19,600 秒）。
- `HEAD`、帶查詢字串的 `GET` 回 `404`（`DYNAMIC`、`BYPASS`）。

同一個名字重寫成小的之後，已經在快取裡的那一份大概會一直送到被淘汰。還原照樣對，只是下載的人拿到大的。要讓大家拿到新的，得照網址或前綴清掉 `test-data.iamreal.tw/crl/patches/` 的快取。換掉找段落的方法之後，同一對清冊的差異檔位元組會變，這一步每次都要做。原檔沒有這個問題：同一個名字的內容永遠一樣。

2026-11-28 13:30 清了一次（[#545 的留言](https://github.com/iamreal-tw/iamreal/issues/545#issuecomment-7234737473)）：

- 做法：zone `iamreal.tw` → Caching → Configuration → Custom Purge → URL，貼這 68 個網址。免費方案一次最多 30 個，所以分三次（30、30、8）。
- 清完之後，不帶查詢字串的 `GET` 68 個都是 `MISS`，內容和儲存桶裡的逐位元組相同，合計 518,210 位元組。再要一次是 `HIT`，大小是新的。

### Cloudflare 上第一次建樹

2026-11-20，時間都是 UTC（[#128](https://github.com/iamreal-tw/iamreal/issues/128)）。

- 04:12 部署了會驗章、建樹的鏡像。05:00 的排程在 05:00:25 把 `crl/index.jsonl` 寫成空檔（`200`、0 個位元組），之後索引沒有再變：一行都沒有寫出來。
- Cloudflare 儀表板上 `iamreal-test` 的 Metrics，「Errors by invocation status」：Exceeded CPU Time Limits 1 次，Exceeded Memory、Uncaught Exception、Internal 都是 0。那一次的 CPU 時間約 32 秒，牆上時間約 47 秒，記憶體高點約 50 MB。
- 那時 `wrangler.jsonc` 沒有 `limits`，儀表板上這個 Worker 的 CPU Time Limit 是空的。
- Workers Logs 沒有開，所以看不到 `crl_mirror`、`crl_index` 那幾行。

原因和 Cloudflare 文件寫的對得上的部分：付費方案每次呼叫的 CPU 時間預設 30 秒，用 `limits.cpu_ms` 最多調到 300,000 毫秒（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「CPU time」，2026-11-20 讀的）。G2 那一棵樹在本機要 27 到 29 秒，一份檔要建完樹才有索引的那一行，所以 30 秒內連這一輪抓到的第一份都做不完。

對不上的部分：同一頁的 CPU 表寫間隔一小時以上的排程有 15 分鐘的 CPU 時間；這裡每小時一次的排程是約 32 秒就被停。同一頁另外兩處的 15 分鐘（「Duration」、「Wall time limits by invocation type」）講的是排程一次的牆上時間。

之後的做法：`limits.cpu_ms` 設成 300,000（[設定檔](#設定檔)）；一輪補之前留下的檔時，留 2.5 分鐘給最大的一份（[排程做什麼](#排程做什麼)）。

**設了 `limits.cpu_ms` 之後的第一輪**（06:06 部署，07:00 的排程）：

- 索引在 07:01:43 有兩行（這一輪抓到的 G2、G3，清冊編號都是 `2026112010`），07:03:08 有四行（補了之前留下的兩份，編號 `2026112005`）。之後照 2.5 分鐘的界線停下來，剩下的留給後面幾輪。
- 儀表板 Metrics 上那一次：CPU 時間約 157 秒，牆上時間約 176 秒（圖上的數字只到千毫秒），沒有 Exceeded CPU Time Limits。「Errors by invocation status」過去 24 小時的 Exceeded CPU Time Limits 共 2 次，是 05:00 和 06:00 那兩輪，都在這次部署之前。
- 四棵樹（G2、G3 各兩份）約 157 秒，一對約 78 秒，是本機（42 到 45 秒）的不到 2 倍。單獨一棵樹在線上要多久沒有量到。
- 四行的樹根和 Go 的 `iamreal-crl check` 對同一份檔（從 `test-data.iamreal.tw/crl/<sha256>.crl` 下載，SHA-256 和索引的相同）算的相同。

**還沒量的**：每小時的排程拿到的上限是設的 300,000 毫秒，還是那張表寫的 15 分鐘（這一輪用了約 157 秒，兩個都沒碰到）。一輪用掉的 CPU 時間接近 5 分鐘時，另外開票（建樹跨輪接續，或把鏡像搬出 Worker）。

### 內政部看得到什麼

- `User-Agent` 是一般的 `Mozilla/5.0 (compatible)`，不帶專案名稱。
- `If-None-Match` 或 `If-Modified-Since`：值是內政部自己上一次回的 `ETag` 或 `Last-Modified`（[排程做什麼](#排程做什麼)）。
- Cloudflare 會在 Worker 送出的每個請求加上 `CF-Worker` 標頭，值是這個 Worker 所在 zone 的名稱（[Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)），照這份文件會是 `iamreal.tw`；沒有實際看過送到內政部的請求。這一項不是程式決定的；維護者知道並接受，`CONTRIBUTING.md`「工作時對外的請求」把它列為例外。本機的 workerd 會模仿它，值是 Worker 的名稱加 `.example.com`。

## 測試的工具

[`test/harness.ts`](test/harness.ts) 的 `startWorker()`：打出測試專用的建置，在本機的 workerd 啟動整個 Worker（用 wrangler 的 `createTestHarness`），旁邊開一個假的內政部。之後每一張後端的票都用它。

| 測試要做的事 | 用法 |
|---|---|
| 送 HTTP 請求 | `worker.fetch("/路徑")`。`worker.fetch` 只重用閒置不到 1 秒的連線，避免用 workerd 已經關閉的連線送出請求（[#809](https://github.com/iamreal-tw/iamreal/issues/809)）。Worker 回應轉址到同一個 origin 時，`worker.fetch` 照 `fetch` 的規則跟隨轉址；轉址到別的 origin 時，`worker.fetch` 丟出錯誤。要收到轉址的 `3xx` 回應本身，兩種情況都要帶 `redirect: "manual"`。Worker 沒有接住例外時，`worker.fetch` 收到的是 `500` 的回應，不會丟出錯誤。也可以對 `worker.url` 用一般的 `fetch` |
| 觸發排程 | `worker.runSchedule()`，回傳 `outcome`（`ok` 或 `exception`） |
| 讀 R2 的模擬裡寫出來的檔案 | `worker.files("crl/")`：檔名、內容、`Cache-Control`、寫入時間；清冊差異檔也在裡面（`crl/patches/`），只要原檔和索引時濾掉 |
| 調時鐘 | `worker.setClock(new Date("…"))` |
| 假的內政部 | `worker.moica.serve("G2", 位元組)`、`.fail("G3", 503)`、`.cutOff(…)`（送到一半斷線）、`.stall(…)`（不回應或送到一半停住）、`.requests` |
| 縮短等內政部的上限 | `startWorker({ crlTimeoutMs: 1500 })`，預設 2 秒 |
| Worker 寫的紀錄 | `worker.logLines()` |
| 驗一份證明 | `worker.verify(電路名稱, 證明, 公開輸入)`，回 `true` 或 `false` |
| 做一份測試金鑰簽的清冊 | [`test/crls.ts`](test/crls.ts) 的 `makeCrl({ issuer, number, thisUpdate, serials })`，交給 `worker.moica.serve` |
| 證明紀錄的 Durable Object 知道的最新清冊 | `worker.newestCrls()` |
| 把儲存桶弄成上一輪做到一半的樣子 | `worker.putFile(檔名, 內容)`、`worker.deleteFile(檔名)`；`worker.putFile(檔名, 內容, Cache-Control, Content-Type)` 連標頭一起放 |
| 假的內政部不帶 `Content-Length` | `worker.moica.serve("G2", 位元組, "chunked")` |
| 改一輪補舊檔的界線 | `startWorker({ crlCatchUpMs: 0 })`，預設是部署的 2.5 分鐘 |
| 重啟整個 Worker（連同 Durable Object） | `worker.restart()`：儲存的東西和儲存桶的檔案留著，記憶體裡的（包括調過的時鐘）不見 |
| 換發證金鑰 | `startWorker({ issuers: [G2, G3] })`，預設是測試自己的兩把 |
| 重啟證明紀錄的 Durable Object | `worker.proofLog.restart()`：記憶體裡的東西丟掉，存著的留著 |
| 清空測試的證明紀錄之後，被換掉的那個物件 | `worker.clearedProofLog(原本的名稱)`：`.restart()` 讓它重新啟動（部署會做的事），`.runAlarm()` 讓它的 alarm 響，`.hasAlarm()` 看它還有沒有設 alarm。`worker.proofLog` 的每一項問的都是設定現在指的那個物件 |
| 跑 Durable Object 的 alarm、看 alarm 還有多久會響 | `worker.proofLog.runAlarm()`、`worker.proofLog.alarmInMs()` |
| 確認 Durable Object 把 alarm 設在多久之後 | `worker.proofLog.alarmWait()`：回傳 `{ least, most }`，物件設 alarm 時要等的時間在兩者之間。呼叫 `setClock` 之後，測試的時鐘停在那個時間，alarm 則照真的時鐘走，所以 `alarmInMs()` 的值會隨測試花掉的時間變小。如果測試拿這個值和固定的下限比較，在慢的機器上就可能失敗（[#841](https://github.com/iamreal-tw/iamreal/issues/841)）。`alarmWait()` 把上一次呼叫 `setClock` 之後經過的時間算進去，只適用於那次呼叫之後才設的 alarm |
| 測試照 IP 的限流 | 送請求之前先 `await minuteWithRoom()`：本機的 workerd 照真的時鐘每分鐘重新計數。這一分鐘剩不到 10 秒時，這個函式會等到下一分鐘開始。只要測試的請求在 10 秒內送完，計數就不會在途中歸零 |
| 要一個題目 | `worker.issueChallenge()`；`worker.issueChallenge(十六進位的 16 個位元組)` 指定題目的亂數那一段 |
| 換 `records` 用的驗證器 | `worker.setVerifier("stand-in")`、`("real")` |
| 送出一筆、看卡片現況、發一份清冊、換一份空的證明紀錄 | [`test/records.ts`](test/records.ts) 的 `sub`、`submit`、`mustSubmit`、`wantError`、`cardState`、`publishCrl`、`day`、`freshProofLog` |
| 寫卡片狀態表的一列 | `worker.proofLog.writeCard({…})`，寫法和 `card-state` 的回應相同。只用在紀錄規則不會留下的狀態（壞掉的、少了某個平台的名額的）和那些壞掉的案例的起點；其他規則會留下的狀態用 `sub`、`mustSubmit` 真的送出 |
| 後端還認得哪些題目 | `worker.proofLog.knownChallenges()`：問 `records`，回 `challenge_unknown` 的就是不認得。問一次算一次送出 |
| 讓某一張表的寫入失敗 | `worker.proofLog.failWritesTo("cards")`，`(null)` 恢復 |
| 把存著的規則版本改成另一個數字、改回來 | `worker.proofLog.setStoredRulesVersion("another")`、`("the build's")`，之後 `worker.proofLog.restart()` |
| 對存著的狀態跑一筆標準答案的事件 | `worker.proofLog.applyRuleEvent(事件)` |
| 讀證明紀錄裡最晚的有效日期、每個帳號底下的卡片數 | `worker.proofLog.ruleState(場合字串, 匿名編號)` |
| 讓後端自己出錯 | `worker.proofLog.breakTables()` |
| 把一張卡片存著的名額弄壞 | `worker.proofLog.breakCard(匿名編號)`：改成不是 JSON 的字，讀到那一列的都會丟例外；`worker.proofLog.mendCard(匿名編號)` 改回原樣 |
| 讀存著的紀錄和證明紀錄那一列、照規格重算整份證明紀錄 | `worker.proofLog.stored()` 讀出物件裡還留著的；`test/records.ts` 的 `checkProofLog(worker)` 連同 R2 裡寫滿的紀錄檔和雜湊清單，重算每一行、紀錄雜湊、指紋，回傳每一筆紀錄 |
| 讓搬紀錄檔的某一步出錯 | `worker.proofLog.setBucketFault({ key, how })`，`(null)` 恢復；`how` 是 `put fails`、`put sends other bytes`（送給儲存桶的位元組少一個，SHA-256 照原樣帶）、`put writes other bytes`（儲存桶存下的位元組少一個）、`put writes another Cache-Control`、`put writes another Content-Type`、`put loses its answer`、`put takes a while`（等 600 毫秒才寫，這段時間物件照常收別的請求）、`get fails`。記在記憶體裡，物件重啟就沒有了 |
| 物件裡還留著幾筆紀錄、從哪一筆到哪一筆 | `worker.proofLog.kept()`。`stored()` 把每一行都傳回來，一行約 20 KB，留著約 1,600 筆以上時拿不到。Cloudflare 的文件寫呼叫物件方法的上限是「The maximum serialized RPC limit is 32 MiB.」（[Workers RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/)「Limitations」，2026-11-20 讀的），沒有寫算的是送過去的、回傳的，還是兩者；回傳的超過就回 `500` 是在本機的 workerd 上看到的（1,500 筆、30 MB 回得來，1,700 筆是 `500`），Cloudflare 上沒有確認。物件裡卡著兩檔以上時用 `kept()` |
| 等衍生表從 R2 重建完 | `worker.proofLog.viewsFilled()` |
| 頁面的每個讀取跑的每一句 SQL 和它的查詢計畫 | `worker.proofLog.pagePlans({ platform, short_id, username, after })`：照頁面和送出一筆那樣呼叫部署的物件的讀取（首頁的兩個數字、島民證明、查詢頁、「所有島民證明」頁從最新的和 `after` 之後、數一個帳號底下的卡片），每一句先問 `EXPLAIN QUERY PLAN`，回傳哪個讀取、那一句、計畫的每一行 |
| 讓同時送出的請求真的交錯 | `worker.proofLog.setHashDelay(毫秒)`：算紀錄雜湊之前先等；`worker.proofLog.hashes()` 是算過幾次 |
| 驗證花了時間的證明 | `test/records.ts` 的 `SLOW_PROOF`（替身驗證器）：通過，但時鐘往後 1 毫秒 |
| 把存著的表的版本改成另一個數字、改回來 | `worker.proofLog.setStoredSchemaVersion("another")`、`("the build's")`，之後 `worker.proofLog.restart()` |
| 多塞一件定時的工作、看它什麼時候跑過 | `worker.proofLog.setExtraWork(到期的時間, 間隔)`、`worker.proofLog.extraWorkRuns()` |
| 換掉環境的設定 | `startWorker({ settings: { PROOF_LOG_KIND: "production", PROOF_LOG_OBJECT_NAME: "…" } })`，或啟動後 `worker.setSettings({…})`；已經在跑的 Durable Object 要 `worker.proofLog.restart()` 才讀到新的 |
| 換成另一個物件的證明紀錄，照部署做的那樣 | `worker.switchProofLog({…})`：`setSettings` 之後，原本的物件（和之前的 `setSettings` 換掉、還沒重新啟動過的）重新啟動、讓它的 alarm 響一次，它就知道自己被換掉，之後不再設 alarm。`freshProofLog` 用這個，而且先換物件才清空儲存桶。換成物件啟動不了的設定（Worker 回 `500`）時，原本的物件只停掉，等下一次換成啟動得了的設定時才重新啟動 |
| 比對「接下來只多這幾行紀錄」之前，確認 alarm 不會在中間響 | `test/records.ts` 的 `wantNoAlarmSoon(worker)`：alarm 沒設，或在 30 秒以後 |

**測試裡證明紀錄也會自己公布。** 測試把時鐘撥到隔天之後，只要有任何請求讓物件重設 alarm（例如拿題目），alarm 約 1 秒後就會自己響、公布當天的證明紀錄（[每天換日公布證明紀錄](#每天換日公布證明紀錄)），不必等測試去跑 alarm。所以跨日的測試不要斷言 `proof-log/` 底下恰好有哪些檔、或指紋檔恰好幾行，除非它自己控制公布（撥時鐘之後馬上 `runAlarm()`）。同樣的，比對一段時間內寫的全部紀錄行時，那段時間裡 alarm 不能響：它公布、刪過期的題目，失敗時多寫一行，處理函式執行的那段時間 `alarmInMs()` 讀到 `null`（[#232](https://github.com/iamreal-tw/iamreal/issues/232)、[#255](https://github.com/iamreal-tw/iamreal/issues/255)）。要比對前先 `wantNoAlarmSoon(worker)`。`test/pages.ts` 的 `pagesWorld` 最後跑一次 alarm，把到「今天」為止該做的公布和刪題目做完，下一次到期至少在 10 分鐘以後（有一筆是「今天」的話，是刪那個題目；沒有的話是隔天的公布）。

**前一個測試的物件也可能公布。**只用 `setSettings` 換物件的名稱時，原本的物件還在記憶體裡，用它啟動時的設定，仍然以為自己是證明紀錄的物件，alarm 一響就把它的證明紀錄公布到新的證明紀錄用的儲存桶（`fingerprint_file_differs` 就是這樣來的）。Cloudflare 上換名稱要部署，物件下一次啟動就讀到新的設定：沒在跑的物件下一次被叫醒時，還在跑的最晚 5 分鐘後（[Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)：「By default, Durable Objects defer code updates for up to 300 seconds (5 minutes).」「If the object is still active when `max_delay` is reached, it resets and adopts the new code.」，2026-11-23 讀的）。本機的 workerd 不會讓物件休眠（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」最後一句），沒有人讓它重新啟動，它就一直用舊的設定。所以測試要換物件時用 `switchProofLog`。測試專用建置的 alarm 一次只跑一個：`runAlarm()` 和物件自己響的那一次排隊做，不會同時跑（`test-build/index.ts` 覆寫了 `alarm()`）。部署的程式沒有這個排隊，靠的是一個物件的 alarm 本來就不會同時跑兩個（[每天換日公布證明紀錄](#每天換日公布證明紀錄)「什麼時候公布」最後一條引了文件的那一句）、定時的工作一件做完才做下一件。

測試不對內政部送請求。測試用 Node 內建的 test runner，和 `protocol/`、`web/` 相同。

## 型別檢查

Workers 執行環境的型別（`R2Bucket`、`DurableObject`……）和 `Env` 由 `wrangler types` 從設定檔和本機的 workerd 產生，寫到 `worker-configuration.d.ts`；這個檔不進版控，`pnpm typecheck` 每次重新產生。沒有另外裝型別的套件。

型別檢查分兩份設定，因為兩邊的全域型別不同：

- `tsconfig.json`：在 Worker 裡執行的程式（`src/`、`test-build/`），用上面產生的型別，沒有 Node 也沒有 DOM 的型別
- `test/tsconfig.json`：在 Node 裡執行的測試和指令（`test/`、`scripts/`）。它另外帶 DOM 的型別：測試在 Node 裡直接載入 WASM 檔（`test/poseidon2.test.ts`），`WebAssembly` 的型別在那裡

## 部署測試環境

```sh
pnpm run deploy:test
```

部署分三段，本機和 GitHub Actions 走同一段程式（[`scripts/deploy.ts`](scripts/deploy.ts)）：

1. **過卡的頁面**（`buildSite`）：核對通用參數（沒有就下載），把 `web/` 測試網站的建置做到 `site/proof/`，檢查它（[Static Assets](#static-assets)）。不帶權杖；下載通用參數是唯一可能送出的請求。
2. **打包**（`buildDeploy`）：先核對 WASM 檔和驗證金鑰的 SHA-256（[WASM 檔和驗證金鑰從哪裡來](#wasm-檔和驗證金鑰從哪裡來)），不對就停；再用 `wrangler deploy --dry-run --outdir <目錄>` 打包，不帶權杖；最後跑部署那一包的檢查（[三樣不是設定值的東西](#三樣不是設定值的東西)）；其中核對 `limits.cpu_ms` 的那一項不是起 wrangler 的指令，是在跑檢查的這個程序裡用 wrangler 的函式庫讀 `wrangler.jsonc`。打包唯一的入口是 `bundleWorker`，測試專用的建置也經過它：打包之前要做的事只寫在那裡。
3. **上傳**（`uploadArgs`）：`wrangler deploy <目錄>/index.js --no-bundle`，把那一包程式原樣上傳，旁邊的 WASM 檔和驗證金鑰照 wrangler 的副檔名規則一起帶上（`test/bundle.test.ts` 用 `--dry-run` 確認），binding 照 `wrangler.jsonc`。只有這一段的 wrangler 指令帶權杖。
   **Static Assets 的檔案不在那一包裡**：wrangler 上傳時照 `wrangler.jsonc` 的 `assets.directory` 讀工作目錄裡的 `site/`，一起上傳。在 GitHub Actions 上，那是 `deploy` 工作自己 checkout 出來的 `worker/site/`（版控裡的 `pages.css`、`copy.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects`），加上 `build` 工作交出來的過卡頁面（artifact `proof-page`，下載到 `worker/site/proof/`）。兩個工作 checkout 的是同一個 commit；`build` 工作的檢查核對過那個 commit 的 `_headers`、`_redirects` 和設定（`checkSiteFiles`）、它交出去的頁面（`checkProofPages`），`pages.css`、`copy.js` 和 `favicon.ico` 是那個 commit 裡的那一份、字型和 `design/fonts/` 相同，也核對過。

打包和上傳這兩段的 wrangler 指令共用的參數：

- `--config wrangler.jsonc`：只讀這個設定檔，不會被 `.wrangler/deploy/config.json` 轉到別的檔。
- `--env test`：環境固定是測試環境。
- `--experimental-provision=false`：wrangler 不問 Cloudflare 儲存桶在不在；為什麼要帶，見[下一節](#第一次部署量到的)。
- `--env-file=/dev/null`：wrangler 4.160.1 啟動時會把工作目錄的 `.env`、`.env.local`、`.env.test`、`.env.test.local` 讀進自己的環境變數，除非 `--env-file` 指定別的檔（`wrangler-dist/cli.js`：`args["env-file"] ?? getDefaultEnvFiles(args.env)`，再交給 `loadDotEnv`）。這樣的檔可以設 `CLOUDFLARE_API_BASE_URL`，把權杖送到別的主機（用假權杖和本機監聽的伺服器試過，請求帶著 `Authorization: Bearer <權杖>` 送到了那裡）。指到 `/dev/null` 就一個也不讀（`test/deploy.test.ts`）。

本機：[`scripts/deploy-test.ts`](scripts/deploy-test.ts) 先建置頁面、打包到暫存目錄、跑完檢查，才讀程式庫根目錄的 `.env.local` 裡的兩行，`CLOUDFLARE_API_TOKEN_TEST` 和 `CLOUDFLARE_ACCOUNT_ID`，再上傳。那把權杖只能部署 `iamreal-test`（ADR-0029）。不用 `wrangler login`。shell 裡原有的 `CLOUDFLARE_*`、`CF_*`、`WRANGLER_*` 變數都不會傳給 wrangler 的指令（打包和上傳各起一個子程序，環境是濾過的），所以別的權杖或別的 API 網址不會被用到。這句話只對子程序成立：檢查裡讀設定檔的那一步在 `deploy-test.ts` 自己的程序裡用 wrangler 的函式庫做，那個程序的環境就是 shell 的；它只讀 `wrangler.jsonc`、不送請求，而且在讀 `.env.local` 之前就做完，權杖讀進來之後只放在交給上傳那個子程序的環境裡，不放進這個程序自己的環境變數。唯一接受的參數是 `--dry-run`：三段都做，不上傳。正式環境只從 GitHub Actions 部署，這裡沒有它的指令。

### 從 GitHub Actions 部署

合併到 `main` 時，[`.github/workflows/deploy-test.yml`](../.github/workflows/deploy-test.yml) 部署測試環境（ADR-0029）。兩個工作：

1. `build`：沒有權杖。跑 [`scripts/build-deploy.ts`](scripts/build-deploy.ts)，就是上面的第 1 段和第 2 段：下載通用參數並核對 SHA-256（從 Aztec 的 CDN，`web/README.md`）、建置並檢查過卡的頁面、打包並檢查 Worker，交成兩個 artifact（`worker-build`、`proof-page`）。
2. `deploy`：在 `build` 之後。依序：裝 Node、用 npm 從 `https://registry.npmjs.org/` 裝 pnpm（這時還沒 checkout，程式庫裡的 `.npmrc` 不在）、checkout、用 pnpm 照 lockfile 裝 `worker/` 的套件（`--ignore-scripts`：不跑任何安裝腳本；`--ignore-pnpmfile`：不跑 `.pnpmfile.cjs`，`--ignore-scripts` 擋不住它，pnpm 10.16.1 試過；`--registry`：不照 `.npmrc` 換來源）、拿回那兩包（頁面放到 `worker/site/proof/`），最後一步上傳。之前沒有一步跑這個程式庫的程式。

權杖只在最後一步的環境裡：程式庫的 Actions secrets `CLOUDFLARE_API_TOKEN_TEST`、`CLOUDFLARE_ACCOUNT_ID`，交給 wrangler 時的名稱是 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。

**執行紀錄裡不印儀表板上的值。** Worker 的設定上一次是在儀表板改的，而且這次上傳會蓋掉或拿掉儀表板上的東西時，`wrangler deploy` 上傳前會印出儀表板上的設定和 `wrangler.jsonc` 差在哪裡；這次上傳會拿掉的變數，名稱和值都印。執行紀錄是公開的，誤設成一般變數的密鑰就這樣被印出來過（[#903](https://github.com/iamreal-tw/iamreal/issues/903)，[簽許可的密鑰](#簽許可的密鑰)「類型選錯會怎樣」）。wrangler 4.160.1 沒有只關掉這一段的選項（`WRANGLER_LOG=error` 會連其他警告一起關掉），所以上傳的那一行把 wrangler 的輸出（標準輸出和錯誤輸出）接到一段 `awk`（[`scripts/deploy.ts`](scripts/deploy.ts) 的 `hidingRemoteValues`）：

- 從「differs from the remote configuration」那一句到「Uploading the Worker will override the remote configuration」那一句之間，只照原樣印空行和括號（括號前面有名稱的行，連名稱一起印）；有名稱和值的行印名稱和 `(value not shown)`；認不出來的行整行印成 `(line not shown)`。這一段的顏色碼會去掉。第一句只在這一段開始之前才算，第二句要在行首才算；值裡面剛好有這兩句的其中一句時，那一行照樣遮掉，這一段不會提早結束；第二句沒出現時，之後的每一行都這樣處理
- 這一段以外的行照原樣印：那裡的值是 `wrangler.jsonc` 的，本來就公開
- `set -o pipefail`：上傳失敗時這一步照樣失敗，離開碼是 wrangler 的
- `awk` 是執行環境內建的，不是程式庫的腳本；設計師後台的部署（`deploy-studio-test.yml`）用同一段
- 測試：`test/deploy.test.ts` 用 #903 那一次執行紀錄的樣子（值是編的）跑這一行，並確認 lockfile 裡的 wrangler 還印這兩句、差異只印在這一處；升級 wrangler 後措辭如果變了，這個測試會失敗。`test/workflows.test.ts` 確認兩個工作流程的那一行少了 `pipefail`、少了這一段或沒把錯誤輸出接進去都不收
- 遮不到的地方：在自己的電腦上跑 `pnpm run deploy:test` 時，wrangler 照原樣印在終端機；這個修正之前的執行紀錄也不會回頭遮掉

**上傳的那一步還信任的東西**（改到它們的 PR 要逐行看，`CONTRIBUTING.md`「部署會執行到的東西」）：

- 釘在 commit 上的五個 action（清單在 [`test/workflows.ts`](test/workflows.ts) 的 `ACTIONS`）
- npm 上的 pnpm 10.16.1：沒有核對雜湊
- `pnpm-lock.yaml` 裡的套件，包括 wrangler：pnpm 核對 lockfile 記的雜湊，所以換來源換不了內容，但 lockfile 本身就是提交的一部分
- `pnpm-workspace.yaml`：安裝時一定會讀，設定能改裝進來的套件（例如 `patchedDependencies` 加一個 `patches/` 的修補，在 `--ignore-scripts --ignore-pnpmfile` 之下照樣套到 wrangler 上，試過）。`test/workflows.test.ts` 確認它只有現在的三個鍵、lockfile 沒有 `patchedDependencies` 這類段落、程式庫沒有追蹤 `.npmrc`、`.pnpmfile.cjs`、`patches/`、`worker/` 底下的 `.env*`
- `worker/site/`：Static Assets 的檔案。`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 不在 `build` 工作交出來的東西裡，是 `deploy` 工作從自己的 checkout 上傳的；`_headers` 和 `_redirects` 決定這些檔案帶什麼標頭、哪些網址轉到哪裡。`build` 工作的檢查核對過同一個 commit 的這十一個檔（`checkSiteFiles`）。`proof/` 底下的過卡頁面是 `build` 工作建置、檢查過再交過來的（`checkProofPages`）
- `build` 工作建置過卡頁面時用到的東西，它們決定持卡人在測試網站拿到的頁面：`web/` 和 `protocol/` 的程式、`design/copy/`、lockfile 裡 `web/` 的套件（Vite、bb.js、noir_js），和 `web/scripts/fetch-crs.mjs` 從 Aztec 的 CDN 下載的通用參數（核對 SHA-256）。`build` 工作沒有權杖；它交出去的頁面由部署前的檢查看過幾種已知的錯法，看不到頁面的程式做了什麼
- `wrangler.jsonc`：上傳時 wrangler 讀它。它不能有 `build.command`：wrangler 在上傳之前會執行它，加了 `--no-bundle` 也一樣（Cloudflare 的文件寫它「will be run as part of `wrangler dev` and `npx wrangler deploy`」，[custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)；wrangler 4.160.1 的 `getEntry`（`src/deployment-bundle/entry.ts`）不看 `--no-bundle` 就呼叫 `runCustomBuild`；用 `--no-bundle --dry-run` 試過，指令跑了）。`test/workflows.test.ts` 檢查設定檔沒有它

[`test/workflows.ts`](test/workflows.ts) 是工作流程的白名單：`deploy-test.yml` 的兩個工作必須逐字是那裡寫的（上傳那一行由 `uploadArgs` 組出來），PR 的四個檢查工作流程 `checks.yml`、`checks-browser.yml`、`checks-ios.yml`、`checks-circuits.yml` 的每個鍵、action、`with`、`env`、`working-directory` 都要在清單裡，觸發條件逐字照寫（`paths` 只准在 `checks-browser.yml`、`checks-ios.yml`、`checks-circuits.yml`，內容逐字等於 `BROWSER_PATHS`、`IOS_PATHS`、`CIRCUITS_PATHS`；`merge_group` 只准在 `checks.yml`），`checks-ios.yml` 的 runner 和 Xcode 逐字是 `IOS_RUNNER`、`IOS_DEVELOPER_DIR`，`checks-circuits.yml` 唯一的工作逐字是 `CIRCUITS_JOB_STEPS`，`concurrency` 的群組各自不同，`checks.yml` 的工作恰好是 `main` 的 ruleset 要求的四個必要檢查 `go`、`typescript`、`device-core`、`android`（`REQUIRED_CHECKS`），而且都不設 `name`：必要檢查照工作的名稱比對，改了 id 或設了 `name`，合併佇列就等不到它要的檢查（#180，`.github/README.md`「合併佇列」），每個工作流程最上面的 `cache-mode` 逐字照寫（`cache.yml` 是 `write`，`checks.yml` 是 `read`，其他和新的工作流程是 `none`），工作層級不准設；存快取的 `cache.yml` 只在推到 `main` 時觸發、工作逐字是那裡寫的（#203，`.github/README.md`「快取」），整個 `.github/workflows/` 有 `secrets` 這個字的行（註解也算）恰好是上傳那一步的兩行。檔案用一個只讀 YAML 一小部分的讀法讀，那部分以外的寫法都算問題；檔裡只准可列印的 ASCII 和換行，註解也一樣，空白只認 ASCII 的空格（不然 U+00A0 這類空白開頭、接著 `#` 的一行，這裡當成註解，libyaml 這類照 YAML 規格只認 ASCII 空白的解析器卻會把它接到上一行的值後面，折進 `run`（#39 第二輪審查用 libyaml 實測））。它防手誤和明顯的改動，不能代替逐行看；它看不到什麼，寫在那個檔的開頭。

## 第一次部署量到的

2026-11-19，從維護者的電腦用 `.env.local` 那把只有 `iamreal-test` 的 `Editor` 的權杖部署（wrangler 4.160.1），版本 `12ae49e5-228c-4122-b1e7-335e47392499`。時間都是 UTC。經過記在 [#63](https://github.com/iamreal-tw/iamreal/issues/63)。這一節是 [#26](https://github.com/iamreal-tw/iamreal/issues/26) 和 ADR-0029 留下「部署時確認」的那兩件事的出處。

### 只有 `Editor` 權限的權杖也跑得了 Durable Object 的 migration

14:30 的部署上傳了帶 migration `v1`（`new_sqlite_classes: ["Proof log"]`）的 Worker，沒有用別的權杖。部署後用同一把權杖讀 Worker 的設定（`GET …/workers/scripts/iamreal-test/settings`），`PROOF_LOG` 這個 binding 帶著 Durable Object 的 `namespace_id`。只看過建立類別的這一種 migration；改名、刪除類別的沒有試過。

這把權杖做得到和做不到的：

| 做的事 | 結果 |
|---|---|
| 上傳 Worker，連同 Durable Object 的 migration | 做得到 |
| 設排程 `0 * * * *` | 做得到 |
| `workers_dev: false`、`preview_urls: false` | 做得到。部署後用同一把權杖 `GET …/workers/scripts/iamreal-test/subdomain`，回 `enabled: false`、`previews_enabled: false` |
| `wrangler tail --env test`，讀即時的紀錄 | 做得到 |
| 讀 R2 儲存桶的資料（`GET …/r2/buckets/iamreal-test-data`，wrangler 部署時自己送的） | 做不到：`Authentication error [code: 10000]`。wrangler 寫在本機的紀錄檔記這個回應是 `Unauthorized 401` |
| 列出帳號的 Durable Object namespace（`GET …/workers/durable_objects/namespaces`）、列出自訂網域（`GET …/workers/domains`） | 做不到：部署後用同一把權杖各送一次，都回 `403` 和同一個錯誤代碼 |

**第一次試沒有部署成功。** 14:29 跑 `pnpm run deploy:test`，那時它給 wrangler 的參數是 `deploy --env test`。wrangler 在上傳之前問 Cloudflare 儲存桶 `iamreal-test-data` 在不在（它會自動建不存在的資源），權杖讀不了 R2，wrangler 就停在這裡，什麼都沒上傳：

```
✘ [ERROR] A request to the Cloudflare API (/accounts/<帳號編號>/r2/buckets/iamreal-test-data) failed.

  Authentication error [code: 10000]
```

指令加上 `--experimental-provision=false` 之後 wrangler 不問這一題，部署成功。權杖沒有換，也沒有加權限。

關於這個參數：

- 它是 wrangler 4.160.1 的隱藏參數，每個指令都收，`wrangler deploy --help` 不列；預設是 `true`，別名 `x-provision`。升級 wrangler 時要確認它還在。
- 設成 `false` 只是跳過「資源在不在、要不要建」那一步，上傳的內容不變。
- 什麼時候非帶不可：Worker 上還沒有這個 binding 的時候，也就是第一次部署和之後新增 binding。照 wrangler 的程式讀，已部署的 Worker 上有同名、同 `bucket_name` 的 binding 時它不會去問 R2，所以之後不帶應該也過；這一點沒有試過。
- 儲存桶是維護者在儀表板建的（ADR-0029），部署不該建任何資源，所以指令一律帶著。

部署沒有動到儀表板上設的自訂網域。從本機 `curl` `https://test.iamreal.tw/`：部署前（14:29）回 `200`、`content-length: 12`，是部署前就在那個 Worker 上的程式；部署後（14:30）每個網址都回 `404`、沒有內容，就是骨架那時的行為。

部署時 wrangler 印一則警告：設定檔最上層沒有 `name`。那是故意的（見「設定檔」）；有警告時 wrangler 會問 npm 有沒有新版（見「套件」）。

### 從 Cloudflare 抓得到內政部的兩個清冊網址

排程第一次在 Cloudflare 上跑，是 15:00 那一次：排定的時間 15:00:12.752，13,261 毫秒跑完，CPU 時間 72 毫秒，結果是 `ok`。兩份都抓到、都存進 R2：

| | G2 | G3 |
|---|---|---|
| 網址 | `http://moica.nat.gov.tw/repository/MOICA/CRL2/complete.crl` | `http://crl-moica.moi.gov.tw/crl/MOICA-G3-complete.crl` |
| 排程印的 `result` | `stored` | `stored` |
| 大小 | 16,893,934 位元組 | 8,818,913 位元組 |
| SHA-256 | `9f7785eca72a4e94d0418345e7961d5376cc44bb8831b3e6f748df375a712a19` | `ebd20bbd621375da8bd7b75fabcc309ebd0db4ad12ce1289e4e80752a9e0c18f` |
| R2 記的寫入時間 | 15:00:19 | 15:00:26 |
| 清冊的 `thisUpdate`、cRLNumber | 09:11:05、2026111917 | 09:11:54、2026111917 |

- **狀態碼**：排程的紀錄不印狀態碼。`stored` 只有在收到完整的 `200` 時才會出現（見「排程做什麼」），所以兩個都是 `200`。
- **花的時間**：排程的紀錄也不印每一份花多久。兩份同時開始抓；從排程開始（15:00:13.551）到 R2 記的寫入時間，G2 約 6 秒，G3 約 13 秒，包含抓、算 SHA-256、寫入。R2 的時間只到秒。離每一份 5 分鐘的上限很遠。
- **下載得到**：`https://test-data.iamreal.tw/crl/<SHA-256>.crl` 兩個都回 `200`，`Content-Length` 和上表相同，`Cache-Control` 是 `public, max-age=31536000, immutable`；下載回來重算的 SHA-256 和檔名相同，`openssl crl` 讀得出兩份都是內政部憑證管理中心簽發的清冊。回應沒有 `Content-Type`：鏡像寫入時沒有設。
- 這些數字來自 `wrangler tail --env test --format json`（同一把權杖）和資料網域的回應標頭。只看了這一次排程，沒有從別的地方對內政部的網址送請求。

還沒看過的：內政部回錯誤、斷線、逾時的時候，Cloudflare 上的行為和本機的 workerd 是不是一樣（「排程做什麼」最後一段寫的那兩件事）。

#### 內政部對條件式請求怎麼回

2026-11-26 19:36（台灣時間）從開發用的電腦對兩個網址各問了三次，都沒有下載內容（[#266](https://github.com/iamreal-tw/iamreal/issues/266)）：

| | G2（`moica.nat.gov.tw`，前面有 CDN：回應帶 `X-CDN: Imperva`） | G3（`crl-moica.moi.gov.tw`） |
|---|---|---|
| `HEAD`，不帶條件 | `200`，`ETag: "100cdf3-6612bc6704b40"`，`Last-Modified: Thu, 26 Nov 2026 10:55:01 GMT`，`Content-Length: 16829939`，`Cache-Control: public,max-age=300` | `200`，`ETag: "884f83-6612bc6704b40"`，`Last-Modified` 相同，`Content-Length: 8933251`，`Cache-Control: public,max-age=300` |
| `HEAD`，同時帶 `If-None-Match` 和 `If-Modified-Since` | `200` | `200` |
| `GET`，只帶 `If-None-Match` | `304` | `304` |

- 兩個網址都給 `ETag` 和 `Last-Modified`，`GET` 帶 `If-None-Match` 時回 `304`。鏡像送的就是這一種。
- `HEAD` 同時帶兩個條件時回的是 `200`。是 `HEAD` 的關係還是同時帶兩個的關係，沒有再問；鏡像不走這兩條路。只帶 `If-Modified-Since` 的 `GET` 也沒有問過（鏡像只在沒有 `ETag` 時才這樣問）。
- 兩個 `ETag` 的後半相同，`Last-Modified` 也相同（18:55 台灣時間），比清冊的 `this_update`（約 17:11）晚：看起來是檔案放上伺服器的時間。
- **還沒看過的**：從 Cloudflare 問時是不是一樣回 `304`。部署後的第二輪排程起（第一輪補記標頭），看 `crl_mirror` 是不是 `not_modified`。

## 限流

ADR-0026 的三層裡，這裡做的是第三層：Worker 裡照 IP 算的上限（[#418](https://github.com/iamreal-tw/iamreal/issues/418)）。第一層（Cloudflare 自動的防護）不用設定；第二層（WAF 的一條限流規則）和緊急時的挑戰頁由維護者在儀表板設，見下面「維護者的說明」。全站的總量上限和 Durable Object 撐不住時的 `busy` 在這一節的後面（[#32](https://github.com/iamreal-tw/iamreal/issues/32)）。

程式在 [`src/rate-limit.ts`](src/rate-limit.ts)，用的是 Workers 的 [Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)。一個位址算成哪一個網路（IPv4 照單一位址、IPv6 照 /64）在 [`src/network.ts`](src/network.ts)，單獨一個檔、不碰任何綁定：設計師後台是另一個 Worker（[`studio/`](../studio)），它的請求另算兩類，用自己的綁定和自己的計數，讀位址用的是這同一份（`studio/README.md`「限流」）。

**十一類分開算**，一類一個綁定，上限寫在 [`wrangler.jsonc`](wrangler.jsonc) 的 `ratelimits`：

| 類 | 綁定 | 哪些請求 | 每分鐘（起始值，待維護者定） |
|---|---|---|---|
| 題目 | `RATE_CHALLENGES` | `POST /api/v1/challenges` | 30 |
| 卡片現況 | `RATE_CARD_STATE` | `POST /api/v1/card-state` | 30 |
| 送出 | `RATE_RECORDS` | `POST /api/v1/records` | 30 |
| 送出水啦 | `RATE_LIKES` | `POST /api/v1/likes`（[收水啦](#收水啦)） | 30 |
| 選卡面 | `RATE_CARD_FACE` | `POST /api/v1/card-face`（[選卡面](#選卡面)） | 30 |
| 公開的讀取 | `RATE_PUBLIC_READS` | `GET /api/v1/config`、`fingerprint`、`rebuild`、`faces`，四個合起來 | 180 |
| 使用統計 | `RATE_COUNTS` | `POST /api/v1/counts`（[使用統計](#使用統計)） | 120 |
| 回饋 | `RATE_FEEDBACK` | `POST /api/v1/feedback`（[回饋](#回饋)） | 10 |
| 預覽卡面 | `RATE_FACE_PREVIEWS` | `POST /api/v1/face-preview`、`POST /api/v1/card-image`（[給客戶端的清單、預覽和現況](#給客戶端的清單預覽和現況)） | 30 |
| 島民證明的現況 | `RATE_CARD_PAGES` | `POST /api/v1/card-page`（同上） | 30 |
| 頁面 | `RATE_PAGES` | 每一個跑到 Worker 的頁面請求（`GET`、`HEAD`），找不到的網址也算 | 300 |

全站的總量上限不照 IP，也不是綁定，見[下面](#全站的總量上限)。

- **擋得住的是在同一條連線上連發的來源**：綁定的計數器在 Cloudflare 的每台機器各一份（下面「這個綁定的性質」）。每次開新連線的來源，請求散到很多台機器，每一台都沒到上限，這一層擋不住，要靠第二層的 WAF 規則（[維護者的說明](#維護者的說明)）。

- **一類被擋不影響另一類**：看了很多頁面的網路，過卡的三個介面照樣回答。
- **不算的**：Static Assets 直接送的檔（過卡的頁面 `/proof`、樣式、字型，不跑 Worker）；方法不對的請求（`405`）；`/api/` 底下不是介面的路徑（`404`）。這幾種都不問 Durable Object。
- **`config` 放在公開的讀取**：規格說不帶記號的 `config` 只受照 IP 的上限，沒有說哪一類。它不問 Durable Object；和 `fingerprint`、`rebuild`、`faces` 放在一起是因為都是誰都能隨時問的讀取。一次過卡現在問 `config` 兩次（網頁版）或更多次（app 打開、回到前景、三次感應之前，算 6 次），所以這一類的上限是題目那一類的 6 倍：題目的上限還沒到之前，`config` 不會先被擋。卡面的清單客戶端在選卡面時才問，而且可以快取 5 分鐘，算在同一類不會讓 `config` 先被擋；客戶端開始問之後照量測再看要不要調。網頁版過卡途中問的 `config`（不帶記號）被限流時不停下，用開始時拿到的那一份；兩個 app 還沒有，那裡 `config` 回 `429` 仍會讓那一次過卡停在讀卡之前。

**計次的鍵**由一個函式產生（`rateKey`）：類別加上來源的網路。

- IPv4 照單一位址
- IPv6 照 /64：取前 64 個位元，不管位址怎麼寫（大小寫、補零、`::`、後面接 IPv4 的寫法）都算成同一個鍵
- 寫成 IPv6 的 IPv4（`::ffff:192.0.2.1`）就是那個 IPv4
- 來源是 Cloudflare 給的 `CF-Connecting-IP`。沒有這個標頭、或它不是一個位址的請求不算：不拿別人編得出來的字當鍵。在 Cloudflare 上每個請求都有
- **本機的位址（`127.0.0.0/8`、`::1`）不算**：本機的 workerd 會替沒帶標頭的請求補上它連進來的本機位址，所以 `pnpm dev`、`pnpm local`（用真卡片過卡）和其他測試都不受上限影響。Cloudflare 上不會出現這種來源

**被擋的請求**在讀內文、問 Durable Object 之前就回答：

- 介面：`429`，`{"error":"rate_limited"}`，`Retry-After: 60`
- 頁面：`429`，一頁 HTML（[`design/copy/too-many-requests.md`](../design/copy/too-many-requests.md)），`Retry-After: 60`，`Cache-Control: no-store`。頁面上不寫位址，也不把訪客要的網址寫回來
- 不算進題目的 5 次，不寫連線紀錄（[連線紀錄](#連線紀錄)），即時的輸出也不寫任何一行
- `Retry-After` 固定是 60：綁定只回答過或不過，不說還剩幾次、什麼時候重新算（文件裡 `limit()` 的回應只有 `success`）；計次的期間是 60 秒，所以 60 秒是最長要等的時間
- 綁定本身出錯、或環境沒有那個綁定時放行（問不到上限，不能把所有人都擋下），即時的輸出寫一行 `{"event":"rate_limit_unavailable","class":"pages","error":"TypeError"}`，裡面沒有請求的內容。新開一個環境（正式的）時要在它底下另外寫 `ratelimits`：綁定不會從別的環境繼承

**這個綁定的性質**（[文件](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)，2026-11-26 讀的）：

- 期間只能是 10 或 60 秒（「Must be either 10 or 60」）
- 「Rate limits are approximate and apply separately in each Cloudflare location.」文件說每個機房各算各的，是近似值。**實際量到的是每台機器各一份**（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)，測試網站，連線都進 SJC）：同一條連線連送 50 次 `POST /api/v1/challenges`，29 次 `200`、21 次 `429`；每次開新連線平行送 100 次，3 秒內全部 `200`；緊接著再用新連線送 40 次，只有 4 次 `429`，是落到剛才那台機器的。文件寫的「Cloudflare updates shared counts in the background within the same Cloudflare location」在一分鐘內看不出效果
- 文件寫「It is not recommended to use IP addresses or locations (regions or countries)」當鍵，理由是很多人可能共用一個 IP。這裡照 ADR-0026 用 IP：上限訂成共用 IP 的家庭或辦公室也用不完的量，擋的是單一來源的大量請求；之後查詢介面發金鑰時，帶金鑰的請求改用金鑰當鍵
- `namespace_id` 是帳號裡自己取的正整數，「unique within your Cloudflare account」：兩個綁定用同一個就會算在一起。測試環境用 1001 到 1011（1008 原本給送票，現在給送出水啦那一類用，1009 給預覽卡面、1010 給島民證明的現況、1011 給選卡面那一類用）；正式環境要另外十一個。1007 用過（2026-11-26 到 11-27 的全站總量上限），現在給回饋那一類用

**改上限**：改 `wrangler.jsonc` 那一行的 `limit`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。照 Cloudflare 的分析裡被擋的量調；被擋的請求後端自己不留紀錄。

**本機的 workerd 模擬得了這個綁定**（[bindings per environment](https://developers.cloudflare.com/workers/development-testing/bindings-per-env/) 的表：Rate Limiting，local simulations ✅），所以測試直接用它，沒有另外做假的計次。[`test/rate-limit.test.ts`](test/rate-limit.test.ts) 啟動一個上限只有幾次的 Worker（測試工具把設定檔的副本裡那幾個數字換掉，`startWorker` 的 `rateLimits`），來源用 `CF-Connecting-IP` 標頭給。

### 全站的總量上限

ADR-0026 的「全站的總量上限」：不照 IP，數的是**每分鐘開始過卡的次數**（`src/rate-limit.ts` 的 `withinStarts`，起始值每分鐘 60 次，設定是 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，正式上線前照量測重定，[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。

- **只算帶記號的那一次 `config`**：持卡人按下「開始過卡」時，客戶端問 `GET /api/v1/config?start`（`docs/api/card-proof.md`）。其他時候問的 `config` 不帶記號，不算進這裡，只受上面照 IP 的上限。
- **超過時**回 `503`，`{"error":"busy"}`，`Retry-After: 60`。網頁版在讀卡之前就停下，說現在人太多，不開內政部元件的視窗。
- 先過照 IP 的上限才算這裡：被照 IP 擋下的請求不佔全站的名額。被這裡擋下的也不算：一分鐘裡被擋的再多，下一分鐘照樣有 60 個名額。
- 沒有來源位址的請求（本機）也算：沒有網路可以不算。上限遠比一個人在本機過卡的次數大。
- **誰在數**：一個專用的 Durable Object（[`src/starts.ts`](src/starts.ts)，綁定 `STARTS`，類別 `Starts`，名稱固定是 `starts`）。整個網站只有一份計數器，不分機房。分鐘照時鐘（UTC）算；計數器只放在記憶體，什麼都不存（每次開始過卡都寫一次，成本比計數器本身值得的多）。閒置 10 秒的物件會被移出記憶體，計時器還沒跑完的不會（[使用統計](#使用統計)也是這樣做）：有人開始過卡的那一分鐘，物件留一個到這一分鐘結束才跑完的計時器，所以一陣請求之後靜 10 秒，這一分鐘不會從零重算。物件還是被停下時（部署、Cloudflare 搬它），這一分鐘從零重算：只會多放人，不會多擋人。
- **為什麼是另一個物件**：不是證明紀錄的物件，也不是收使用統計的物件（[使用統計](#使用統計)）。使用統計只受照 IP 的上限，很多網路一起送使用統計時那個物件可能撐不住，開始過卡不該跟著停；證明紀錄的物件撐不住時，照下一節回 `busy`。
- **為什麼不用綁定**：原本用的是 Rate Limiting binding，整個網站一個鍵（綁定 `RATE_STARTS`）。綁定的計數器在每台機器各一份，實際的上限是 60 乘上收到請求的機器數：測試網站上 2 秒內 80 次 `config?start` 全部回 `200`（2026-11-27，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。
- 物件出錯或不在、或設定不是 0 到 100000 的整數時放行，即時的輸出寫一行 `{"event":"rate_limit_unavailable","class":"starts",…}`，和每一類被綁定放行時相同。物件撐不住（`overloaded`）也一樣放行：接著問的證明紀錄的物件撐不住時，自己會回 `busy`。
- **改上限**：改 `wrangler.jsonc` 的 `CARD_PROOF_STARTS_PER_MINUTE`，合併到 `main`，部署後生效。這是「部署會執行到的東西」，維護者看過才合併（`CONTRIBUTING.md`）。

### Durable Object 撐不住時

Durable Object 回 `overloaded`（錯誤帶著 `overloaded: true`，文件說不要馬上重試，[error handling](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)）時：

- **介面**回 `503`，`{"error":"busy"}`，`Retry-After: 60`，即時的輸出寫 `{"event":"proof_log_overloaded","id":…,"endpoint":…}`。客戶端的畫面和被限流時相同。已經被算了一次、之後才撐不住的那一筆送出，照連線紀錄的規則記下（`error` 是 `busy`）。
- **頁面**（要讀它的首頁、島民證明、查詢頁、「所有島民證明」頁、掛上去）回 `503`，一頁「現在人太多」（[`design/copy/too-many-requests.md`](../design/copy/too-many-requests.md)「人太多的時候」），`Retry-After: 60`，`Cache-Control: no-store`。
- 不問 Durable Object 的（`config`、常見問題這類頁面）照常回答。
- 本機測不到真的 `overloaded`：測試用的建置有一個開關（`PUT /__test/proof-log-overloaded`），打開後每一次問證明紀錄的物件都照 Cloudflare 的樣子失敗（[`test/busy.test.ts`](test/busy.test.ts)）。

### 維護者的說明

第二層和緊急時的挑戰頁都在 Cloudflare 的儀表板設（ADR-0029：後端以外的設定由維護者做）。測試網站的這兩樣 2026-11-27 設好、實際打過一次（[#423](https://github.com/iamreal-tw/iamreal/issues/423)，設定的原文在那張票）；下面寫的是設好的樣子、和原本的步驟不同的地方、量到的。zone `iamreal.tw` 是 Free 方案。

**一、WAF 的那一條限流規則（平時開著）**

- 在哪裡：zone `iamreal.tw` → Security → Security rules，規則的編輯頁網址是 `…/security/security-rules/rate-limiting-rules/<id>`（[rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)）。Free 方案只有 1 條、計算期間 10 秒。（原本寫的是 Security → WAF → Rate limiting rules；2026-12-02 開啟原本的位置時，會轉到 Security rules。）
- 名稱：`Per IP: Worker paths (API and pages)`
- 比對哪些請求：會跑到 Worker 的每個路徑（介面和頁面），也就是 Static Assets 直接送的檔和資料網域的目錄以外的：
  ```
  not (http.request.uri.path in {"/copy.js" "/count.js" "/deck.js" "/demo.js" "/favicon.ico" "/feedback.js" "/og-image.png" "/pages.css" "/proof"} or starts_with(http.request.uri.path, "/fonts/") or starts_with(http.request.uri.path, "/proof/") or starts_with(http.request.uri.path, "/proof-log/") or starts_with(http.request.uri.path, "/crl/") or starts_with(http.request.uri.path, "/connection-log/") or starts_with(http.request.uri.path, "/count-events/") or starts_with(http.request.uri.path, "/count-totals/") or starts_with(http.request.uri.path, "/feedback/") or starts_with(http.request.uri.path, "/summary/") or starts_with(http.request.uri.path, "/faces/") or starts_with(http.request.uri.path, "/likes/"))
  ```
- **整個 zone 都算**：Free 方案的限流規則只能比對路徑，沒有主機名稱（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability) 的表：Free 只有 Path、Verified Bot，2026-11-27 讀的）。所以這條規則套在 `test.iamreal.tw`、`test-data.iamreal.tw`，和之後的 `iamreal.tw`、`data.iamreal.tw`：正式網站接上來時自動涵蓋，不用改規則。（原本的步驟寫「主機是 `test.iamreal.tw`（正式上線後加 `iamreal.tw`）」，這個方案做不到。）
- **資料網域的目錄排除**：`/proof-log/`、`/crl/`、`/connection-log/`、`/count-events/`、`/count-totals/`、`/feedback/`、`/summary/`、`/faces/`、`/likes/`，免得獨立驗證和重算水啦的工具一次下載很多檔、外掛每天下載宣告總覽、任何人讀卡面的清單檔和圖檔時被擋。`/faces/` 是 2026-12-02 上架第一批卡面時加的（[卡面的清單](#卡面的清單)）。`/likes/` 是每天公布水啦紀錄（[#799](https://github.com/iamreal-tw/iamreal/issues/799)）時加的（2026-12-02）。**資料網域多一個目錄時，要加進這條規則的排除**
- **網站上跑 Worker 的路徑不能用和資料網域相同的前綴**：規則不分主機，排除了資料網域的目錄，網站上同一個前綴的路徑也不算進次數，只剩 Worker 裡照 IP 的那一層，而那一層擋不住每次開新連線的來源（上面「這個綁定的性質」）。所以島民證明頁的卡面圖、縮圖和小卡的圖在網站的 `/face-img/`，不在 `/faces/`（[#810](https://github.com/iamreal-tw/iamreal/issues/810)）。現在網站上有名字的路徑都不在這些前綴底下（「所有島民證明」頁是 `/proof-log`、意見回饋頁是 `/feedback`，都沒有斜線，照樣算）；網站上這些前綴底下的任何路徑，`GET` 和 `HEAD` 都是「找不到」的頁面（`404`）：跑 Worker、不讀證明紀錄的物件和儲存桶，只算在 Worker 裡照 IP 的「頁面」那一類（其他方法回 `405`，不算）。網站要加跑 Worker 的路徑時，先對照上面資料網域的目錄排除
- **同一個 zone 的其他網域也落在這些前綴底下**：app 網域除了 `/.well-known/` 以外的每個路徑都回同一頁（測試網站是沒裝 app 時的那一頁，正式網站是 `404`，[app 網域](#app-網域)），所以 `/faces/…`、`/crl/…` 這類路徑也跑 Worker；那一頁不讀證明紀錄的物件和儲存桶，但 app 網域沒有 Worker 裡照 IP 的那一層，落在這些前綴底下的請求兩層都不算。管理後台的網域先檢查 Cloudflare Access 的登入，沒有登入的請求回 `403`。之後同一個 zone 再加跑 Worker 的網域（例如 ADR-0043 的設計師後台）時，也先對照這份排除
- **Static Assets 的檔排除**：`/proof` 和它底下的檔、`/pages.css`、`/copy.js`、`/count.js`、`/deck.js`、`/demo.js`、`/feedback.js`、`/fonts/`、`/favicon.ico`、`/og-image.png`。`site/` 多一個不跑 Worker 的檔時（[Static Assets](#static-assets)），也加進排除，不然那個檔的請求也算進這條規則的次數
- 照什麼算：IP，完整的位址（Free 方案只能照 IP；IPv6 的 /64 由 Worker 那一層管）
- 上限：**每 10 秒 100 次**；動作 Block，擋 10 秒（Free 方案的選項）
- **為什麼是 100**：Worker 裡六類的上限合起來約每分鐘 690 次，約每 10 秒 115 次。這條規則是唯一擋得住每次開新連線的洪水的一層（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)），訂得比 Worker 寬很多就等於沒有作用；訂在 Worker 合起來的上限附近：在一分鐘裡平均送、照 Worker 的上限走的來源，不會先被它擋下；一下子送完一分鐘份量的（例如頁面那一類一分鐘 300 次的一半以上擠在 10 秒裡）會先被它擋 10 秒，因為 Worker 的上限是每 60 秒算的。代價：很多人共用一個 IPv4（電信業者的 NAT）時，一起被擋 10 秒；Worker 裡照 IP 的上限本來就有同樣的情形。上線後看 Security → Events 的量再調（[#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測也會給數字）。（原本寫的是「訂得比 Worker 裡各類的上限合起來寬很多」，那時以為 Worker 那一層擋得住單一來源的洪水。）
- 打開和關掉：在規則的編輯頁改 Status（Active、Disabled）再存檔。演練挑戰頁時，規則列表上的開關因為表格太寬看不到，改用這裡（下面「二」）。（原本寫的是「規則列表上的開關」。）關掉之後只剩 Worker 裡的那一層，而那一層擋不住每次開新連線的來源
- 被這一條擋下的請求不會跑到 Worker，後端什麼都不知道；看 Security → Events
- **實際打過一次**（2026-11-27 01:24 UTC，從一台電腦，每次新連線，30 個平行）：

  | 送什麼 | 結果 |
  |---|---|
  | 140 次 `POST /api/v1/challenges` | 104 次 `200`（JSON），36 次 `429`（`text/plain`，Cloudflare 的回應，不是 Worker 的 `rate_limited`） |
  | 被擋的 10 秒裡，`/pages.css`、`/count.js`、`/favicon.ico`、`test-data.iamreal.tw/connection-log/oldest.json` | 都是 `200`：排除的路徑不受影響 |
  | 被擋的 10 秒裡，`/` | `429`：被擋的是這個 IP 對所有算在內的路徑 |
  | 10 秒後，130 次 `GET /` | 約 111 次 `200`、19 次 `429` |

  每次開新連線的請求也算在一起，和 Worker 裡的綁定不同（文件：計數器是每個機房一份，「Each data center maintains its own counters」，[request rate calculation](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/)）。同一個部署上，全站的總量上限另外驗過：平行 80 次 `GET /api/v1/config?start`，60 次 `200`、20 次 `503`（`Retry-After: 60`）。
- 再驗一次的指令（`N` 比上限多，例如 140）：
  ```sh
  seq 1 N | xargs -P 30 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' --data '{}' https://test.iamreal.tw/api/v1/challenges | sort | uniq -c
  ```

**二、緊急時的挑戰頁（平時關著）**

- 在哪裡：Security → WAF → Custom rules（[custom rules](https://developers.cloudflare.com/waf/custom-rules/)），名稱 `Emergency: challenge visitor pages (keep off)`，動作 Managed Challenge，存成**關著**的
- 只套在訪客的頁面：首頁 `/`、島民證明 `/p/…`、查詢頁 `/threads/…`、「所有島民證明」頁 `/proof-log`：
  ```
  (http.host in {"test.iamreal.tw"} and (http.request.uri.path in {"/" "/proof-log"} or starts_with(http.request.uri.path, "/p/") or starts_with(http.request.uri.path, "/threads/")))
  ```
- 自訂規則可以比對主機名稱，所以只套測試網站。**正式上線時把 `iamreal.tw` 加進 `http.host` 的集合**
- **不套**在 `/api/`、`/proof` 和它底下的檔、資料網域（`data.iamreal.tw`、`test-data.iamreal.tw`）：挑戰頁回的是一整頁 HTML，頁面裡的 `fetch()` 會直接失敗，過卡和獨立驗證的工具都會壞（ADR-0026「緊急時的挑戰頁」）
- 不用整站的 I'm Under Attack 模式
- 什麼時候打開：限流和總量上限都開著，頁面還是撐不住
- 打開、關掉：規則的編輯頁的 Status，存檔後約十幾秒生效（和上一條一樣，列表上的開關可能看不到；原本寫的是「規則列表上把那一條打開。關掉：同一個開關」）。事後公告開了多久
- 開著的期間：訪客要先過一次檢查，通過後 Cloudflare 放一個 `cf_clearance` cookie（預設 30 分鐘）；用程式讀頁面會被擋；平台抓連結預覽的程式過不了，那段時間貼出去的島民證明連結可能沒有預覽
- **演練過一次**（2026-11-27，01:26 UTC 打開、01:27 關掉），照上面做沒有卡住的地方：

  | 送什麼 | 打開時 | 關掉後 |
  |---|---|---|
  | `curl` 開 `/`、`/p/…`、`/threads/…`、`/proof-log` | `403`，`cf-mitigated: challenge`，一整頁 HTML | `/`、`/proof-log` 回 `200`；`/p/7K2Q9FM4XD` 回網站自己的「找不到這張島民證明」 |
  | `/faq` | `200`（不在規則裡） | |
  | `/api/v1/config`、`/proof`、`/pages.css` | `200`：不受影響 | |
  | 瀏覽器（Chrome）開 `/p/7K2Q9FM4XD` | 沒有要互動的檢查，自動通過，頁面正常 | |

**三、ADR-0026 列的三個問題**（Consequences「還沒查到」；文件都是 2026-11-27 讀的。原本這裡是「上線後要看、再補回這裡的」，一的上限寫著「起始值待定」，等第 1 題）

1. **WAF 的限流規則算不算快取命中的請求**：算。Free 方案的限流規則沒有「cache exclusion」（[availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability) 的表），文件寫這個選項沒有的方案「Cloudflare will also apply rate limiting to cached assets」（[Also apply rate limiting to cached assets](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/#also-apply-rate-limiting-to-cached-assets)）。對這個網站也不用分：會跑到 Worker 的路徑前面沒有快取（下一題），連送首頁會被這條規則擋下（上面的表），所以這些路徑的每一個請求都算；靜態檔由運算式排除，不算。
2. **Workers 的快取哪些方案能用**：
   - **Workers Cache**（[Workers Cache](https://developers.cloudflare.com/workers/cache/)：設定檔的 `cache.enabled`，Cloudflare 在跑 Worker 之前先查快取，命中就不跑 Worker）：文件沒有列方案的限制。[計價](https://developers.cloudflare.com/workers/platform/pricing/#workers)的請求那一欄（Free 和 Standard 兩列）的註腳寫，打開之後從快取回的請求「billed at the same per-request rate as requests that invoke the Worker」：不另外收費，但命中的也算請求數，只有 CPU 時間不算；註腳接著寫「This includes requests to static assets」：打開之後，平常免費、不限次數的 Static Assets 的請求（`/proof` 的檔、字型、樣式表）也照請求計費。
   - **Cache API**（[`caches.default`](https://developers.cloudflare.com/workers/runtime-apis/cache/)：程式自己存、自己讀，只在回答的那個機房）：Workers Free 和 Paid 都能用，差在每個請求能呼叫幾次，50 和 1,000（[Cache API limits](https://developers.cloudflare.com/workers/platform/limits/#cache-api-limits)）；要自訂網域（`test.iamreal.tw` 是）。
   - **這個 Worker 沒有用 Workers Cache**：`wrangler.jsonc` 沒有 `cache`。Cache API 只有每一張島民證明的預覽圖用到，存的是畫好的圖，不是頁面（[每一張島民證明的預覽圖](#每一張島民證明的預覽圖)，2026-12-01 補）。#423 量到會跑到 Worker 的路徑回應沒有 `cf-cache-status`；文件也寫「Cloudflare Workers runs before the Cloudflare cache」（[計價](https://developers.cloudflare.com/workers/platform/pricing/)）。所以頁面的 `Cache-Control: public, max-age=60`（[頁面和檔案](#頁面和檔案)「快取」）只對瀏覽器和中間的代理有用，每一個跑到 Worker 的頁面請求都跑一次 Worker。要不要打開 Workers Cache 在 [#472](https://github.com/iamreal-tw/iamreal/issues/472)。
   - 快取命中時 WAF 還跑不跑：文件寫 WAF 的各階段在請求進來時依序跑（[feature interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)），沒有直接寫它和 Workers Cache 誰先；這個網站沒有打開 Workers Cache，沒有量過。
3. **Rate Limiting binding 的計數器存在哪裡、留多久**：每台機器各一份，一分鐘內各台之間看不出同步（上面「這個綁定的性質」，[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。

**上線後要看的**：各類被擋的量（Security → Events、Cloudflare 的分析），WAF 和 Worker 的起始值要不要調（[#52](https://github.com/iamreal-tw/iamreal/issues/52)）。

## 連線紀錄

後端替送出一筆（`POST /api/v1/records`）的請求記一筆連線紀錄，其他的請求不記，送出水啦（`POST /api/v1/likes`，ADR-0042）也不記（ADR-0022，[#20](https://github.com/iamreal-tw/iamreal/issues/20)）。理由見下面「送出水啦不記」。這是後端唯一存 IP 的地方。程式在 [`src/connection-log.ts`](src/connection-log.ts)，一個不引用別的模組的檔。

**記哪些請求**：被 Durable Object 算了一次的送出（[送出一筆](#送出一筆)的第 2 段通過），不管後來停在哪一段。這樣定的理由是量有上限：一個題目最多算 5 次，所以一個題目最多 5 筆（第 5 次成功的話就是那 5 筆之一）。不記的：

- 看頁面、靜態檔、`config`、拿題目、查卡片現況、選卡面、`fingerprint`、`rebuild`
- 第 1 段擋下的送出（`malformed`、`scope`、`platform`）
- 第 2 段擋下的送出：題目不是後端發的或已經過期（`challenge_unknown`）、這個題目已經寫過一筆（`challenge_used`）、第 6 次起（`challenge_attempts`）、停止收過卡（`paused`）。這幾種誰都能無限次送。第 4 段再看題目時才擋下的 `challenge_used`、`challenge_unknown` 不同：那一次已經算了，照記，有內文
- 被限流擋下的請求（[限流](#限流)）：在讀內文、問 Durable Object 之前就回 `429`，沒有被算，走不到這裡

**送出水啦不記**（ADR-0022、ADR-0042「伺服器收到時記什麼」）。送出水啦的請求不寫連線紀錄：收下的水啦和沒收下的水啦都不寫，沒收下的水啦也不記內文。如果記了，連線紀錄的那一筆會有收下的時間和 IP，水啦的那一行有日期；水啦少的日子，比對筆數就對得出哪幾列是哪個 IP 送的，這是把一聲水啦接回 IP 最直接的路。代價是送出水啦出現濫用或出問題時，後端自己的紀錄查不到來源，也沒有內文可以用來重現問題；照 IP 的限流照樣算，那是當下的計數，不留紀錄。`src/api.ts` 的 `postLike` 不收 `postRecord` 用來要求寫一筆連線紀錄的那個參數；`test/likes.test.ts` 在送出水啦前後比對連線紀錄的儲存桶，沒有多出任何物件。後端自己出錯的那一次送出水啦，程式在即時紀錄裡寫一行：回 `500` 時是請求編號、路徑、出錯的是哪一步、錯誤的類別；物件忙不過來回 `503` 時是事件的名稱、請求編號、路徑。兩種都沒有 IP 也沒有內文（和其他介面相同，[`/api/` 底下每個回應](#api-底下每個回應)）。限流的綁定出錯時另有一行 `rate_limit_unavailable`，只寫是哪一類，沒有請求編號。收下的和被擋下的水啦，程式不寫任何一行。即時紀錄沒有開保存。**但維護者開著 `wrangler tail` 的那段時間，每一個請求都有一筆事件，不限出錯的**：事件裡有路徑、時間和請求的標頭，標頭裡有 IP（[Threads 的 app 開連結時送的標頭](#threads-的-app-開連結時送的標頭)那一節寫了事件的形狀），送出水啦的請求也一樣；事件裡沒有請求的內文，看不出是哪一張卡面。這是當下看得到，不是存下來的。2026-12-02 以前的版本替送出水啦（和更早的選票）寫過只有請求編號、時間、結果、錯誤代碼、IP、國家代碼、網路業者編號的一筆，測試網站上的那幾筆照 31 天的規則到期刪除。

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
- 規則本身由維護者在儲存桶上設（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)）：`connection-31-days`，前綴 `connection/`，31 天後刪除。新的儲存桶在第一筆滿 31 天之前，這個檢查看不出規則設錯；維護者設的時候看一次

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

**Cloudflare 上看過的**：寫得進去，每小時的排程列得出最舊的一筆（2026-11-27，[上線前的量測](#不用維護者就量得到的)）。

**還沒在 Cloudflare 上看過的**：`CF-Connecting-IP`、`request.cf` 的 `country` 和 `asn` 實際的值（本機的 workerd 裡 IP 是測試自己帶的標頭）；滿 32 天後 `oldest.json` 的日期有沒有跟著往後移（2026-12-30 看，[滿 32 天後看的](#滿-32-天後看的)）。

### 查連線紀錄

維護者在自己的電腦上查，後端沒有讀連線紀錄的介面（[#417](https://github.com/iamreal-tw/iamreal/issues/417)、[#413](https://github.com/iamreal-tw/iamreal/issues/413)）。指令是 [`scripts/connection-log.ts`](scripts/connection-log.ts)：給一段 UTC 的日期，下載那幾天的每一筆，印出符合條件的，一筆一行 JSON，舊的在前。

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

## 使用統計

客戶端在幾個固定的地方回報「發生了哪一件事」，後端收下來（ADR-0032、ADR-0039；規格 [#431](https://github.com/iamreal-tw/iamreal/issues/431)，這一段是 [#54](https://github.com/iamreal-tw/iamreal/issues/54)）。一筆使用統計能帶什麼，寫死在一張表：[`spec/counts.md`](../spec/counts.md)，TypeScript 的那一份是 [`protocol/src/counts.ts`](../protocol/src/counts.ts)，後端和網頁版的過卡用同一份，標準答案在 `spec/vectors/counts.json`。後端的程式在 [`src/counts.ts`](src/counts.ts) 和 `src/api.ts` 的 `postCount`。

**收**（`POST /api/v1/counts`）：

- 內容最多 2,048 個位元組。照表讀（`readCount`）：有一個值不在表上、多一個或少一個成員、編號或版本號或讀卡機名稱的格式不對、不是 JSON，整筆丟掉，什麼都不留
- 收下和丟掉回的都是 `204`，沒有內容。客戶端不看回應
- 限流另算一類（[限流](#限流)的 `RATE_COUNTS`），照 IP 算。**IP 只用在這裡**：交給 Durable Object 的是讀表時照表重新組出來的那一筆，沒有請求的任何東西（位址、標頭、請求編號）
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
- **每分鐘最多留 `COUNT_EVENTS_PER_MINUTE` 筆**（[設定檔](#設定檔)，現在 600）。超過的不留，只在那個檔的 `dropped` 記這一分鐘另外來了幾筆：明細的量不由送的人決定。這個數字由 Worker 每次帶給物件，物件自己不讀設定
- 寫檔失敗時，即時的輸出寫一行 `{"event":"count_events_not_written","minute":"…","error":"Error"}`，那一分鐘的使用統計就沒了。物件被重啟或換版（部署）時，還在記憶體裡的那一分鐘也沒了。使用統計只供維護者參考，不補
- 儲存桶裡三個前綴互不重疊：`connection/`（連線紀錄）、`count-events/`（使用統計的明細，31 天）、`count-totals/`（加總，永久，[使用統計的加總](#使用統計的加總)）

**31 天後刪除**靠儲存桶的生命週期規則（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)），程式不刪明細。（加總為了每月的裝置數寫在同一個目錄的 `devices.json`，程式自己在 31 天時刪，規則是備援：[使用統計的加總](#使用統計的加總)。）規則有沒有在刪，和連線紀錄同一種看法（[連線紀錄](#連線紀錄)）：每小時的排程用後端自己的綁定列出 `count-events/` 底下的第一個鍵，把它的日期寫成公開資料的 `count-events/oldest.json`（`{"checked":"<UTC 的時間>","oldest":"<UTC 的日期>"}`，一檔都沒有時 `oldest` 是 `null`）。比今天早超過 33 天時，即時的輸出寫一行 `count_events_overdue`，外部的檢查（`test/outside-check.ts`）也會失敗。不在部署前讀回規則，不用讀 R2 的權杖。外部檢查的那一行 2026-11-27 打開了（`COUNT_EVENTS_CHECKED`）：測試網站上已經有這個檔。

**測試**：[`test/counts.test.ts`](test/counts.test.ts) 對本機 workerd 上的整個 Worker 送請求，移動時鐘、讓物件的 alarm 響一次，讀 R2 模擬裡的檔。`spec/vectors/counts.json` 的每一案都送一次，檔裡只有表收的那些；檔裡沒有 IP、標頭、請求編號；沒有多出連線紀錄；超過每分鐘上限時明細停在上限、多的記成次數；證明紀錄的 Durable Object 什麼都不回答時使用統計照收；放一個 34 天前的檔，公布的日期、即時的輸出和外部檢查都看得到。超過照 IP 的上限回 `429` 在 `test/rate-limit.test.ts`。

**還沒在 Cloudflare 上看過的**：

- 這個物件一秒收得了多少（和 [#52](https://github.com/iamreal-tw/iamreal/issues/52) 的量測一起量，[要臨時的 Worker 和負載的](#要臨時的-worker-和負載的)）
- 計時器是不是真的讓物件留到那一分鐘寫出來（照文件會；本機的 workerd 不會收掉物件，測不到）
- 生命週期規則真的刪掉 `count-events/` 的檔：2026-12-30 看一次（[滿 32 天後看的](#滿-32-天後看的)）

## 使用統計的加總

每小時的排程讀使用統計的明細，算出加總，永久存在同一個不公開的儲存桶的 `count-totals/` 底下（ADR-0032、ADR-0039，[#435](https://github.com/iamreal-tw/iamreal/issues/435)）。`count-totals/` 不設生命週期規則。程式在 [`src/count-totals.ts`](src/count-totals.ts)；要問證明紀錄的三件事是證明紀錄的 Durable Object 的 `totalsKnownShortIds`、`totalsShortIdsThrough`、`totalsScopedIds`，都只讀。

**加總裡沒有的**：IP、造訪編號、過卡裝置編號、嘗試編號、請求編號。嘗試編號只在算那一天時用來把同一次嘗試的各步接起來，算完就丟。每張島民證明的短編號只在每月的檔裡（ADR-0039 允許的每月一筆），每天的檔裡沒有。

**什麼時候算**：

- 「一天」「一個月」照 UTC，和明細的檔名一樣
- 一天結束 2 小時以後的那一次排程算那一天：最後一分鐘的檔一定已經寫好。算過的天不再算，那一天的檔寫一次就不再改；之後才出現的使用統計不改變它
- 只算明細還在的天：今天往前 30 天以內（還要讀前一天的最後一小時）。從有使用統計的第一天開始：那一天有明細，或更早已經有一天的加總。之後沒有任何使用統計的天也算，數字都是 0
- 一次排程最多算 1 天，從早的開始：一次讀的檔是一天的量（約 1,500 個，加上那一天的送出）；停過一陣子之後，一小時追一天
- 同一段時間跑兩次，加總不變：每月的檔記著已經加過哪幾天；先寫每月的檔、再寫那一天的檔，中途停下時下一次會把那一天再算一次（結果相同），每月的檔不會加兩次

**每天的**：`count-totals/day/<日期>.json`，一個 JSON 物件，最後換行：

| 欄位 | 內容 |
|---|---|
| `date` | 這一天（UTC） |
| `minutes`、`dropped` | 這一天有幾個每分鐘的檔，那些檔一共記了幾筆超過上限沒留下（`dropped`） |
| `clients` | 各客戶端的使用統計有幾筆 |
| `pages` | 各種頁面被打開幾次 |
| `sources` | 每一種頁面：沒有來源的幾次（`none`）、各網域幾次（`domains`）、其他網域合起來幾次（`other`）。見下面「量的上限」 |
| `browsers`、`oses` | 訪客頁面被打開的次數，照瀏覽器、作業系統的大類 |
| `actions` | 每個客戶端各動作幾次；`taps_dropped` 是兩個 app 的感應中途掉線，照第幾次感應 |
| `steps`、`stops`、`retries`、`durations` | 每個客戶端：各步、停下來的各原因、重試的各原因、計時的各步各級，照收到的使用統計直接數 |
| `attempts` | 每個客戶端，照嘗試編號接起來之後：這一天開始的嘗試有幾個（`started`）、走到各步的有幾個（`reached`）、完成的有幾個（`done`）。一個嘗試算在它第一筆使用統計的那一天；讀前一天的最後一小時和後一天的第一小時，跨午夜的也接得起來。同一個嘗試編號超過一小時沒有使用統計，之後的算另一個嘗試；只有完成之後的兩個動作（`done_copy_link`、`done_share_threads`）時不開新的嘗試，只算進 `actions`。一個嘗試過了午夜一小時還在送，之後的使用統計不算進去（算開始，不算完成） |
| `card_pages` | 證明紀錄裡有幾個短編號的島民證明（`cards`），這一天被打開 0 次、1 到 9 次、10 到 99 次、100 次以上的各幾張（`opened`）。「在證明紀錄裡」是那張卡片第一筆有效紀錄的日期不晚於這一天結束時台灣的日期（UTC 這一天結束時，台灣已經是隔天 08:00）：所以台灣隔天 08:00 以後才第一次過卡的卡片也算在 `cards` 和被打開 0 次裡，多算一點；只到這一天的話，這一天裡真的有、被打開過的卡片會漏掉 |

表上有的代碼都在，沒有人送的是 0；只有適用於那個客戶端的代碼（例如網頁版沒有 `nfc_off`）。

**每月的**：`count-totals/month/<年-月>.json`，每算完一天就把那一天加進去：

| 欄位 | 內容 |
|---|---|
| `month`、`days` | 這個月，已經加進來的天 |
| `cards` | 每張島民證明（短編號）：被打開幾次（`opened`）、按了幾次「下載 app」（`download_app`，Android 和 iOS 合計）、從它開始了幾次過卡（`start_card_proof`）。三個都從訪客頁面的使用統計算；只有證明紀錄裡有的短編號（那張卡片第一筆有效紀錄的日期，不晚於這一天結束時台灣的日期）。過卡的使用統計不帶是從哪張證明來的，所以不數從它過完了幾次 |
| `card_proofs` | 每個客戶端各自照什麼分：網頁版是瀏覽器和版本（`chrome 131.0`）、作業系統和版本、讀卡機的名稱；兩個 app 是系統版本、app 版本。每一個值：嘗試幾次（`attempts`）、完成幾次（`done`）、各停下來的原因（`stops`）、各重試的原因（`retries`）。沒有帶這個值的嘗試在 `none`，其他值合起來在 `other`。只存次數，不數人數、不設門檻（維護者 2026-11-27） |
| `devices` | 月份結束才有，之前是 `null`：這個月送出過 2 張不同卡片的裝置幾台（`cards_2`）、3 張以上的幾台（`cards_3_or_more`），和用了哪幾天的檔（`days`） |

版本照客戶端送的原樣，不截成大版本。手機型號：`spec/counts.md` 現在沒有這個欄位，等表加了再加。

**送出好幾張卡片的裝置**：不從使用統計算（使用統計誰都能送，灌假的會改變數字），從連線紀錄裡成功的送出算。每算一天，就把那一天連線紀錄裡成功、帶過卡裝置編號的送出，照第幾筆問證明紀錄是哪張卡片（scoped ID），寫成 `count-events/<日期>/devices.json`：`{"date":"…","devices":{"<過卡裝置編號>":["<scoped ID>",…]}}`。和連線紀錄比沒有多出任何連結：連線紀錄本來就有過卡裝置編號和第幾筆，第幾筆是哪張卡片是公開的。

- 為什麼要這個檔：每月的數字要等月份結束才算得出來，連線紀錄 31 天就刪，月初的已經沒了
- 它放在 `count-events/` 底下，規則照樣 31 天刪；程式自己在那一天開始後滿 31 天時刪（每次排程刪掉滿 31 天的，往回看 45 天），規則是備援。所以它裡面的過卡裝置編號不比連線紀錄活得久（維護者 2026-11-27 定）
- 月份的最後一天算完時才數。最後一天一直沒算到（排程停得比明細留的還久）時，那個月的 `devices` 一直是 `null`
- 月份結束後的那一次排程，照那時還在的檔算。31 天的月份，1 日的檔那時已經滿 31 天刪了：那一天送出的卡片接不起來，數字會少算一點（`days` 看得出用了哪幾天）。30 天以下的月份每一天都在
- 一台裝置同一張卡片送了好幾次算一張

**量的上限**：網域、版本、讀卡機的名稱是外面的人寫的字串，使用統計誰都能偽造。

- 每天只留次數最多的 **100 個**網域（各種頁面加起來的次數；次數相同照網域的字母順序），其餘併成 `other`。永久的那一格只有日期、頁面的種類、網域、次數，不加次數的門檻（#275 的留言，2026-11-27）
- 每月的格子同樣（施工時定，票只要求網域）：每一天每個客戶端的每一種分法，留嘗試次數最多的 100 個值，其餘併進那一天的 `other`，再加進每月的檔。所以每月的檔每一種分法最多 31 × 100 個值。不設的話，灌進大量不同的版本號、讀卡機名稱，就是永久的檔裡大量的格子。代價：一天裡排不進前 100 的少見值，那一天算在 `other`
- 讀一天的明細時，網域和每一種分法各最多記 20,000 個不同的值，超過的直接算進 `other`：灌進大量不同的字串時，算加總的記憶體有上限。有效的嘗試也一樣：超過一小時沒有使用統計的嘗試先算完丟掉
- 每天的檔和每月的檔都照鍵的字母順序寫：同樣的明細寫出同樣的位元組

**檔不見的時候**：每分鐘的檔讀不懂時跳過那一檔，即時的輸出寫一行 `{"event":"count_totals_file_unreadable","key":"count-events/2026-11-26/2026-11-26T14:05Z.json"}`（只有鍵）。

**加總有沒有被刪**：加總是永久的，最早一天不會變。每小時的排程用後端自己的綁定列出 `count-totals/day/` 的第一個鍵，把日期寫成公開資料的 `count-totals/oldest.json`（`{"checked":"<UTC 的時間>","oldest":"<UTC 的日期>"}`，還沒有加總時 `oldest` 是 `null`；ADR-0027）。外部的檢查（`test/outside-check.ts`）比對它和 `COUNT_TOTALS_FIRST`：日期變晚就是到期規則刪了最早一天，失敗。不在部署前讀回規則。測試網站第一天的加總是 2026-11-26，2026-11-27 填進 `COUNT_TOTALS_FIRST`，那一行打開了。

**測試**：[`test/count-totals.test.ts`](test/count-totals.test.ts) 對本機 workerd 上的整個 Worker：把已知的使用統計照收使用統計的物件寫的格式放進儲存桶，用假的驗證器送出幾筆紀錄（連線紀錄跟著寫），移動時鐘、跑一次排程，讀加總的檔逐欄比對。測到：每一種加總和放進去的相符；重試後完成算一次完成、跨午夜的嘗試算在開始的那一天；前 100 個網域和其餘的 `other`；不在證明紀錄裡的短編號不在；送出 2 張、3 張卡片的裝置，灌進帶假編號的使用統計不改變它；31 天的月份 1 日的檔已經刪了、30 天的月份還在；加總的檔裡沒有 IP、請求編號、任何 32 位十六進位的編號；同一段時間跑兩次不變，中途停下再算一次也不變；公布的最早日期。外部檢查的那一行在 `test/outside-check.test.ts`。

**還沒在 Cloudflare 上看過的**：

- 一天的明細滿載時（每分鐘 600 筆，一天 1,440 個檔）一次排程讀完要多久、用多少 CPU 和記憶體
- 每天的送出很多時（一筆一個連線紀錄的物件），一次排程的子請求數：付費方案每次執行預設 10,000 個（[Workers limits](https://developers.cloudflare.com/workers/platform/limits/)「Subrequests」，2026-11-27 讀的）；一天約是 1,500 個明細的檔加上那一天的送出筆數

### 維護者看數字的那一頁

後端沒有統計頁，也沒有維護者的登入（ADR-0032，[#436](https://github.com/iamreal-tw/iamreal/issues/436)）。維護者在自己的電腦上跑一支指令，產生一個 HTML 檔，用瀏覽器打開。指令是 [`scripts/maintainer-page.ts`](scripts/maintainer-page.ts)：

```sh
cd worker
node --experimental-strip-types scripts/maintainer-page.ts [--days 30] [--out <檔名>]
```

- `--days`：最近幾天的加總，預設 30；每月的檔讀最近 3 個月
- `--out`：寫到哪裡，預設系統暫存目錄的 `iamreal-maintainer-page.html`（權限 600）。不要寫進程式庫的目錄
- **要哪一種權限**：只要讀不公開的儲存桶裡的 `count-totals/`。用的是[查連線紀錄](#查連線紀錄)的同一把權杖、同一個金鑰檔（`~/.config/iamreal/connection-log.env`）：R2 的「Object Read only」，只限 `iamreal-test-logs` 一個儲存桶。不要為這一頁建別的權杖，也不要用讀得到整個帳號的。照那一節的做法，要看的時候才建、看完刪。這把權杖也讀得到連線紀錄（有 IP），一樣當敏感的東西保管；這支指令只列出、讀取 `count-totals/day/` 和 `count-totals/month/` 底下的檔
- 營運的狀況讀公開的東西，不用權杖：公開資料網域的 `proof-log/fingerprints.jsonl`（最後 14 行）、`crl/index.jsonl`（兩把發證金鑰各自最新的一行），和 GitHub 公開的 API 上 `reverify.yml`、`watch-test.yml` 在 `main` 最近一次跑完的結果。這兩個請求不登入，帶一般的 `User-Agent`；GitHub 對沒登入的請求照 IP 算，「The primary rate limit for unauthenticated requests is 60 requests per hour」（[Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)，2026-11-27 讀的），一次跑用兩個

頁面上有什麼（第一版，維護者看了再調）：

| 段落 | 內容 |
|---|---|
| 營運的狀況 | 指紋檔每天的筆數；清冊存檔兩把發證金鑰最新一行的編號和時間；每天的獨立驗證、外部檢查最近一次的結果和執行紀錄的連結 |
| 過卡 | 每個客戶端：每天開始和完成的嘗試、完成的比例、趨勢線；這幾天加起來的漏斗（走到每一步的嘗試） |
| 停下來和重試的原因 | 每個客戶端這幾天加起來的各原因，次數多的在前 |
| 動作 | 每個客戶端這幾天加起來的各動作，次數多的在前，沒有發生的不列；`done_` 開頭的兩個是過卡完成之後按的「複製連結」「分享到 Threads」 |
| 花了多久 | 每個客戶端、每個計時的步驟，各級的次數 |
| 各客戶端的使用統計 | 每天每個客戶端的使用統計筆數，每分鐘的檔有幾個、超過上限沒留下幾筆 |
| 型號、版本、讀卡機 | 每月的檔：每個客戶端每一種分法，嘗試最多的 20 個值，和沒帶這個值的、`other`：嘗試、完成、最多的停下原因。手機型號等 `spec/counts.md` 有這個欄位再加 |
| 頁面瀏覽和來源 | 每天各種頁面被打開的次數、趨勢線；這幾天加起來前 20 個來源 |
| 每張島民證明 | 最後一天證明紀錄裡的張數和被打開次數的分布；每月被打開最多的 20 張：打開、下載 app、從它開始過卡 |
| 送出好幾張卡片的裝置 | 每月 2 張、3 張以上的裝置數；月份還沒結束時沒有 |

**頁面不對外送任何東西**：樣式寫在檔裡，沒有程式，`Content-Security-Policy` 是 `default-src 'none'`，什麼都不載入；只有按了執行紀錄的連結才會連出去。頁面上的字（標題、欄名）寫在指令裡，不在 `design/copy/`：這不是網站的頁面，不用網站的字型。

**測試**：[`test/maintainer-page.test.ts`](test/maintainer-page.test.ts) 對一批固定的加總檔（[`test/maintainer-page-fixture.ts`](test/maintainer-page-fixture.ts)）產生頁面，逐表比對頁面上的數字和檔裡的；檢查頁面沒有程式、沒有要載入的東西、連結只連到頁面自己和 GitHub 的執行紀錄；網域、讀卡機名稱裡的 HTML 只當文字；讀不到檔時頁面照樣產生、寫明讀不到。另外對本機 workerd 上的整個 Worker 放進使用統計、跑一次排程，用同一支指令讀它寫出的加總，數字相同：加總的格式改了，這一頁的讀法跟著要改時測試會失敗。[`test/maintainer-page-browser.ts`](test/maintainer-page-browser.ts)（不在 `pnpm test` 裡，要 Chrome）用無頭的 Chrome 打開固定的那一頁，記下所有的請求，除了檔案本身有任何一個就失敗，再照桌機寬度截圖到 `design/screens/maintainer-page-desktop.png`（不在版控裡；`pnpm screens maintainer` 跑的就是它，`design/screens/README.md`）。

## 回饋

網站送來的回饋（ADR-0041，[#610](https://github.com/iamreal-tw/iamreal/issues/610)）：`POST /api/v1/feedback`，介面寫在 [`docs/api/feedback.md`](../docs/api/feedback.md)。程式在 [`src/feedback.ts`](src/feedback.ts)，表單頁是 [`src/pages/feedback.ts`](src/pages/feedback.ts)，表單頁的程式檔 `site/feedback.js` 由 [`scripts/site-files.ts`](scripts/site-files.ts) 從 [`feedback/form.js`](feedback/form.js) 和 `protocol/` 的兩個檔寫出（[頁面和檔案](#頁面和檔案)）。截圖從 [#613](https://github.com/iamreal-tw/iamreal/issues/613) 起收；兩個 app 是 #608 的其他子票。維護者在[管理後台](#管理後台)看回饋和截圖、標處理狀態。

**收什麼**：內文最多 4,000 字（照 Unicode 的字元數算）、選填的 email、裝置欄位（客戶端、瀏覽器、作業系統、它們的版本、app 版本、手機型號，格式照 `spec/counts.md`），和最多三張截圖。只有內文的回饋是一個 JSON；有截圖時是 `multipart/form-data`，一個 `feedback` 放那個 JSON，每張截圖一個 `screenshot`（`src/feedback.ts` 的 `readFeedbackForm`）。

- **截圖**：表單頁的程式（[`feedback/form.js`](feedback/form.js)）在選好的時候就用瀏覽器的 canvas 重新畫一次再存檔：EXIF 裡的定位、拍攝的裝置跟著拿掉，長邊超過 2,000 像素的縮到 2,000，PNG 存不進 1 MiB 的改存 JPEG（ADR-0041「回饋收什麼」）。後端不解碼圖片，只檢查張數（最多三張）、每張的大小（1 MiB 內）、開頭的位元組確實是 PNG 或 JPEG 而且和它寫的型別相同；不合就整份不收。檔名不讀也不存。不做自動偵測個資

- **內文只留可見的字元**（[`src/visible-text.ts`](src/visible-text.ts)，ADR-0041）：零寬字元、標籤字元、雙向文字的控制字元這些格式字元，換行和 Tab 以外的控制字元、私人使用區和未指定的碼位、變體選擇符（variation selector）和幾個畫出來是空白的字元移除之後再量長度、再存；各種換行統一成 `\n`，不同寬度的空格換成一般的空格（全形空格留著）。完整的清單在 [`docs/api/feedback.md`](../docs/api/feedback.md)。維護者在管理後台看不到這些字元，模型讀得到。用零寬連接字元組成的表情符號會拆成組成它的那幾個（一家三口變成三個人）。email 有這種字元時整份不收。在這之前收的回饋不改寫，管理後台顯示、回給 AI 和 `scripts/feedback.ts` 印出時用同一個過濾
- 裝置欄位格式不對的，那一欄丟掉，其他照收
- 內文超過 4,000 字、內文是空的（移除看不見的字元之後）、email 格式不對、不是 JSON、多了不認得的欄位（包括過卡裝置編號、嘗試編號、請求編號、造訪編號）、截圖超過三張或超過 1 MiB、截圖不是 PNG 或 JPEG：整份不收
- 回應只有收到（`204`）或沒收到和原因代碼，不回回饋的內容

**存在哪裡**：連線紀錄的那個不公開的儲存桶（`CONNECTION_LOG`），前綴 `feedback/`，一份一個物件：`feedback/<日期>/<收到的時間>-<16 位十六進位>.json`，日期和時間是 UTC。物件裡只有 `received`（到秒）、`message`、`email`、`device`，沒有 IP、標頭，也沒有請求編號這一欄（`test/feedback.test.ts` 逐字比對）；送的人留在內文裡的請求編號，是 `message` 的一部分。物件寫了就不再改：R2 的生命週期規則從物件建立的時間算 90 天。截圖和處理狀態另存物件，放在那一份回饋自己的鍵底下（`feedback/<日期>/<鍵，不含 .json>/…`）：截圖是 `screenshot-<n>.png` 或 `.jpg`，`n` 是送來的順序（1 到 3），內容是收到的位元組，型別是檢查過的那一種。先寫回饋、再寫截圖；有一張寫不進去時，刪掉這一份回饋和已經寫進去的截圖，回 `500`。不直接放在當天的前綴底下：當天的前綴底下直接的物件就是當天的回饋，每天的上限和讀回饋的指令都照這樣數（ADR-0041）。

- 送出回饋的請求不寫連線紀錄；IP 只在 Worker 裡拿來算照 IP 的上限（[限流](#限流)），不交給存回饋的程式
- **全站每天的上限**：`FEEDBACK_PER_DAY`（[設定檔](#設定檔)，起始值 200）。存之前列出當天（UTC）`feedback/<日期>/` 底下的物件，滿了回 `503` `full_today`，表單頁照 `design/copy/feedback.md` 說「現在收不下，請明天再試。」。同一瞬間來的兩份可能都收下：上限是讓存下來的量不由送的人決定，不是精確的計數
- 存不進去時回 `500` `internal`，即時的輸出寫一行 `internal_error`，`where` 是 `feedback`，沒有回饋的任何內容
- **到期的檢查**：排程每小時把最舊一份的日期寫成資料網域的 `feedback/oldest.json`（和連線紀錄的 `connection-log/oldest.json` 同一種格式），最舊的早於 92 天時即時的輸出寫一行 `feedback_overdue`。外部檢查（`test/outside-check.ts`）有一行比對它，2026-11-29 測試網站上的檔出現之後打開（`FEEDBACK_CHECKED`）

**在自己的電腦上看回饋**：維護者平常在[管理後台](#管理後台)看回饋，也可以在自己的電腦上用 [`scripts/feedback.ts`](scripts/feedback.ts) 讀，權杖和金鑰檔和[查連線紀錄](#查連線紀錄)是同一份（同一個儲存桶，只能讀）：

```sh
cd worker
node --experimental-strip-types scripts/feedback.ts --from 2026-11-29 --to 2026-11-29
```

一份一行 JSON（鍵和物件的內容，字串只留可見的字元；截圖不印），舊的在前；`--from`、`--to` 是 UTC 的日期，最長 33 天。**交給 AI 工具時一次只給一份**（ADR-0041「交給 AI、回信、開票」）：用 `--key <鍵>` 只印那一份，不要把整段日期的輸出交給它。印出來的是別人寫的字和 email：和連線紀錄一樣，不要留著輸出的檔、不要貼到公開的地方。

**通知信**（ADR-0041「有新的回饋時」，[#616](https://github.com/iamreal-tw/iamreal/issues/616)）：排程每小時檢查一次；上一封通知信寄出之後收到新的回饋時，就寄一封通知信給維護者。程式在 [`src/feedback-notice.ts`](src/feedback-notice.ts)。

- 信裡只寫是哪個網站（測試網站或正式網站）、有幾份還沒通知過的回饋，以及管理後台的網址（`https://test-admin.iamreal.tw/admin/`，總覽）。信裡不包含回饋的內文、email、裝置欄位和名稱：信件一進 Gmail，就不受儲存桶 90 天刪除規則的限制。標題的格式如「測試網站有 2 份新的回饋」，內文是純文字
- **每小時最多一封**：同一個小時（UTC）裡已經試過寄通知信時（寄出或寄不出去都算），就不再寄；排程在同一個小時裡多執行一次也一樣。例外是下面「`notices/feedback.json` 寫不進去」的情形。沒有新的回饋時不寄
- 上一封通知信算到哪一份回饋，記錄在同一個不公開的儲存桶的 `notices/feedback.json`：內容是最後一次試著寄信的那一次排程的時間，和最後一封寄出的通知信算到的最新一份回饋的名稱（收到的時間加 16 位十六進位），不含回饋的內容。它不在 `feedback/` 底下，所以 90 天的規則不刪它，讀回饋的程式也不會把它當成回饋。這個檔不存在時（第一封通知信寄出之前），儲存桶裡的每一份回饋都算還沒通知過的
- **寄不出去時**，即時的輸出寫一行 `{"event":"feedback_notice_not_sent","error":"E_…"}`（`error` 是 Email Service 的錯誤代碼，沒有代碼時是錯誤的名稱；不寫信箱）。`notices/feedback.json` 只記下這一次的時間，所以這個小時裡不再重試；下一個小時的通知信會把這次沒有通知到的回饋一起算進去。排程的其他工作照常
- 讀不到儲存桶、或 30 秒內沒做完時，也寫同一個事件，`error` 是錯誤的名稱（例如 `Error`）。30 秒內沒做完的那一次，信之後可能照樣寄出
- `notices/feedback.json` 寫不進去時，即時的輸出寫一行 `feedback_notice_not_recorded`。這時檔裡還是上一次的時間：排程在同一個小時裡再執行一次的話，會再試一次；通知信已經寄出的話，下一封會把同樣的這幾份回饋再算一次
- 一份回饋收到得比較早，卻在排程列出回饋之後才寫入，而它的名稱排在那一次列出的最新一份之前時（例如同一秒收到的兩份），這一份回饋不會算進任何一封通知信。收到和寫入之間，存回饋的程式要先列出當天的回饋、算每天的上限（`src/api.ts`）。管理後台照樣列得出這一份回饋
- 寄信用 Worker 的 `send_email` 綁定 `FEEDBACK_MAIL`（[Email Service](https://developers.cloudflare.com/email-service/)，2026-12-01 讀的）。綁定本身就固定了收件人（`destination_address`，「The binding can only send to the single destination address configured here」）和寄件人（`allowed_sender_addresses`）；Worker 的程式要求寄到別的地址或改用別的寄件人時，綁定都不會寄出。綁定沒有 API 權杖。這個帳號是 Workers 的付費方案；[Pricing](https://developers.cloudflare.com/email-service/platform/pricing/)（2026-12-01 讀的）只把「只寄給驗證過的地址」列在免費方案，所以限定收件人的是綁定的 `destination_address`。測試網站的收件信箱（維護者的 Gmail）在帳號裡是驗證過的（2026-12-01 在儀表板看的）。設定 `FEEDBACK_NOTICE` 寫同樣的兩個地址給程式用（[設定檔](#設定檔)）；部署前的檢查核對兩邊相同、寄件地址在 `iamreal.tw` 的子網域上，而且只有這一個 `send_email` 綁定（`scripts/deploy-build-checks.ts` 的 `checkFeedbackNotices`）。收件人是隱私權說明裡公開的那個信箱
- 測試：`test/feedback-notice.test.ts` 在本機的 Worker 上，用測試建置裡代替綁定的假物件（`PUT /__test/feedback-mail`）核對：信的收件人、寄件人、標題和內文，沒有回饋的內容；沒有新的回饋時不寄、寄過的不再算；同一個小時不寄第二封；寄不出去時恰好一行、沒有信箱，`feedback/oldest.json` 照樣公布，同一個小時不重試，下一個小時補寄；以及部署前的檢查擋下的設定。假物件不擋收件人和寄件人：綁定只寄到那一個地址是 Cloudflare 的行為。本機的 workerd 自己模擬的綁定不寄信，只把信寫成檔，測試沒有用它

**部署前維護者要在儀表板做的設定**（ADR-0029；在通知信的綁定第一次部署之前，也就是 #616 合併之前）。Cloudflare 的文件沒有寫明寄件網域還沒登記時，帶著這個綁定的部署會不會被拒；部署得上去的話，每次寄信都會失敗，即時的輸出每小時寫一行 `feedback_notice_not_sent`，排程的其他工作照常。測試網站在 2026-12-01 登記了子網域（第 1 步）；收件信箱在那之前就驗證過了，第 2 步不用做；第 3 步比對的是 2026-11-29 查到的結果，因為登記前那一次 `dig` 沒有查到結果（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)）：

1. **登記寄件的子網域** `notify.iamreal.tw`：Compute → Email Service → Email Sending → Onboard domain，選 zone `iamreal.tw`，Subdomain 填 `notify`。照推算，加的 DNS 紀錄應該只在 `cf-bounce.notify.iamreal.tw`、`cf-bounce._domainkey.notify.iamreal.tw` 和 `_dmarc.notify.iamreal.tw`（[寄件的子網域](#寄件的子網域)的表，以儀表板列出的為準）。`iamreal.tw` 本身的 null MX、DMARC `p=reject`、SPF 都不動；儀表板要新增或修改 `iamreal.tw` 本身的紀錄時停下來，不要繼續
2. **驗證收件信箱**（做得到才做）：Email Service → Email Routing → Destination Addresses 新增維護者的 Gmail，到 Gmail 點驗證信裡的「Verify email address」。收件地址是整個帳號共用的（[Destination addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)，2026-12-01 讀的）；驗證過的信箱不算進每天的寄件額度。Cloudflare 的文件沒有寫明新增收件地址之前，是否要先在 zone 打開 Email Routing：**儀表板要在 `iamreal.tw` 打開 Email Routing（它會把 `iamreal.tw` 的 MX 換成 Cloudflare 的）時停下來，不要繼續**，這個收件地址先不驗證
3. 做完之後，確認 `dig +short MX iamreal.tw`、`dig +short TXT _dmarc.iamreal.tw`、`dig +short TXT iamreal.tw` 的結果和做之前相同，並記錄在[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)

部署之後，從表單送出一份回饋，確認 Gmail 在一個小時內收到通知信。

**部署後要維護者做的**：

1. 在 `iamreal-test-logs` 加生命週期規則 `feedback-90-days`（前綴 `feedback/`，物件建立 90 天後刪除），記進[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)。
2. WAF 的限流規則 `Per IP: Worker paths (API and pages)` 的排除加 `/feedback.js`（Static Assets 的檔）和資料網域的 `/feedback/`（`feedback/oldest.json`），照[維護者的說明](#維護者的說明)「一」上面那一段的式子（那裡已經寫成加上之後的樣子）。

## 停止和恢復收過卡

收過卡有兩個開關，任一個是停止就停止收過卡（ADR-0033、ADR-0041，[#105](https://github.com/iamreal-tw/iamreal/issues/105)、[#615](https://github.com/iamreal-tw/iamreal/issues/615)）：

| 開關 | 在哪裡改 | 部署之後 | 留下的紀錄 |
|---|---|---|---|
| **管理後台的開關** | [管理後台](#管理後台)的 `/admin/card-proofs`，只有維護者能改，service token 不能 | 照舊：狀態存在 Durable Object `CardProofsSwitch`（[`src/card-proofs-switch.ts`](src/card-proofs-switch.ts)），部署不會改到它 | 每改一次，資料網域的 `card-proof-pauses.jsonl` 多一行 |
| **設定值 `CARD_PROOFS_PAUSED`** | Cloudflare 的儀表板，`"true"` 停止，`"false"` 收 | 被 `wrangler.jsonc` 的值蓋掉（下面「部署會把值寫回設定檔的」） | 不寫公開檔；獨立驗證沒有通過時，照舊另外開公開的 issue（ADR-0025） |

平常用管理後台的開關。設定值留著，給管理後台壞掉時用，也給[從證明紀錄重建](#從證明紀錄重建)用：重建只認設定值。

停止的時候，不論是哪一個開關停的：

- `GET /api/v1/config` 回 `"paused": true`。過卡的頁面第 1 步一打開就問，在讀卡之前講「目前暫停受理過卡。……」，沒有「下一步」（`design/copy/card-proof.md` 第 1 步「停止收過卡時」）。第 1 步之後才停的，停在「連上島民證明的伺服器」或「送出」下面：「目前暫停受理過卡，證明紀錄沒有變動。請晚點再來。」。第 2 步停下時按鈕照舊是「再讀一次卡片」（和第 2 步其他停下的一樣）；第 5 步停下時只有「回到開頭」，不給「再試一次」
- `POST /api/v1/challenges` 和 `POST /api/v1/records` 回 `503` `paused`（`docs/api/card-proof.md`）。Worker 在問證明紀錄的物件之前就回：題目不發，送出不計次（同一個題目恢復後照樣能送），證明紀錄不多任何一筆。格式讀不懂的送出照樣是 `400`
- 卡片現況、指紋、每一種訪客頁面、儲存桶裡的檔案（證明紀錄、清冊存檔）照常。每天換日的那一次照常寫（最後一檔、卡片狀態檔、指紋檔的那一行）：證明紀錄的物件不知道停止了，它的 alarm 照常響。清冊鏡像照常
- 設定值不是 `"true"` 也不是 `"false"` 時，API 回 `500`，Worker 產生的頁面也是（和 `PROOF_LOG_KIND` 一樣，不猜）

`config`、`challenges`、`records` 先看設定值；設定值是 `"false"` 時，再問管理後台開關的物件。這個物件只有一個，把狀態留在記憶體裡回答，不問證明紀錄的物件。它撐不住時，這三個介面回 `503` `busy`，即時的輸出寫 `{"event":"card_proofs_switch_overloaded",…}`；其他原因問不到時回 `500` `internal`，`where` 是 `card_proofs_switch`。設定值是 `"true"` 時不問它。

[從證明紀錄重建](#從證明紀錄重建)只認設定值：只有管理後台的開關停止、設定值是 `"false"` 時，`REBUILD_PROOF_LOG` 不會開始重建。

`test/pause.test.ts` 在本機的 Worker 上核對：用設定值停止時上面每一項；用管理後台停止時 `config`、題目、送出、三種訪客頁面和公開檔；兩個開關各自停止、另一個是收的時候都停止；恢復之後照常收；`web/` 的 `pnpm test:worker` 在無頭的 Chrome 裡按「停止收過卡」和「恢復收過卡」（[`web/test/worker-admin.ts`](../web/test/worker-admin.ts)）。

### 管理後台的開關和公開檔

`/admin/card-proofs` 列出兩個開關現在的狀態，和改管理後台開關的表單：停止的時候是「恢復收過卡」，收的時候是「停止收過卡」。兩個按鈕都要先寫一句理由，1 到 200 個字元，不能只有空白。理由會公開。

每次改管理後台的開關，Worker 在資料網域的 `card-proof-pauses.jsonl` 加一行（`https://test-data.iamreal.tw/card-proof-pauses.jsonl`，正式網站是 `https://data.iamreal.tw/card-proof-pauses.jsonl`），格式寫在 [`docs/api/card-proof.md`](../docs/api/card-proof.md)「Public files」：

```
{"time":"2026-11-30T03:12:45Z","action":"pause","reason":"獨立驗證沒有通過，先停下來查。"}
{"time":"2026-11-30T05:40:02Z","action":"resume","reason":"查完了，是設定寫錯。"}
```

- `time` 是改的時間（UTC，到秒），`action` 是 `pause`（停止）或 `resume`（恢復），`reason` 是維護者寫的理由，照原樣寫成 JSON 字串
- **先寫這一行，再改開關。** 寫不進去時，開關維持原狀，頁面寫「公開檔寫不進去，開關沒有改。請再試一次。」（`503`）。每一次改動都有它的一行
- **Worker 只在後面加一行，不改舊的。** Worker 讀出整個檔，在後面加一行，只在檔案和讀到的那一份相同時寫回去（R2 的條件式寫入）；兩次改動依序進行，不會同時寫。儲存桶本身照 ADR-0029 只有 Worker 透過 binding 寫
- 開關已經是那個狀態時（例如已經停止，又按停止），回 `409`，不寫任何一行
- 寫入失敗或逾時，那一行仍可能已經寫進去：Worker 再讀一次檔，最後一行就是剛才要寫的那一行時，照樣改開關。那一行寫進去了、Worker 卻確認不到時（再讀之後才寫進去、再讀也失敗，或寫進去之後開關存不下來），檔裡會有一行開關沒有改的紀錄；維護者再按一次，檔裡就有兩行相同動作的紀錄，後面那一行才是開關改動的時間
- 檔案的 `Cache-Control` 是 `public, max-age=60`，`Content-Type` 是 `application/x-ndjson`
- 從設定值停止，不寫這個檔

**WAF 的限流規則不用加排除。** 這是資料網域最上層的一個檔，不是一個目錄；獨立驗證的工具不會一次下載它很多次，讀它的請求和頁面一樣算進[維護者的說明](#維護者的說明)「一」的那一條規則就好。

### 怎麼停、怎麼恢復

**從管理後台（平常用這個）：**

1. 登入 `https://test-admin.iamreal.tw/admin/card-proofs`，在「停止收過卡」寫理由，按「停止收過卡」。頁面標題變成「現在停止收過卡」
2. 確認停了：`curl -s https://test.iamreal.tw/api/v1/config` 的 `paused` 是 `true`；`curl -s -X POST https://test.iamreal.tw/api/v1/challenges` 回 `{"error":"paused"}`；`curl -s https://test-data.iamreal.tw/card-proof-pauses.jsonl` 的最後一行是剛剛那一次（最多晚一分鐘出現）
3. 恢復：同一頁寫理由，按「恢復收過卡」，再看一次 `config` 的 `paused` 是 `false`、公開檔多了一行

停止期間照常合併、部署：部署不會改到這個開關。

**管理後台壞掉時，從設定值：**

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test` → Settings → Variables and Secrets，把 `CARD_PROOFS_PAUSED` 改成 `true`（純文字），按 Deploy。存下去就是 Worker 的一個新版本
2. 確認停了：同上面第 2 步的前兩個指令。打開 `https://test.iamreal.tw/proof`，第 1 步是停止的那一句
3. 恢復：同一個地方改回 `false`，按 Deploy，再看一次 `config` 的 `paused` 是 `false`。管理後台的開關是停止時，仍然停止

**部署會把值寫回設定檔的。** `wrangler deploy` 照 `wrangler.jsonc` 的 `vars` 寫整份設定，儀表板上改的值會被設定檔裡的 `false` 蓋掉（沒有用 `keep_vars`：設定值的來源只有這個檔）。測試網站每一次合併到 `main` 就部署一次（[從 GitHub Actions 部署](#從-github-actions-部署)），所以用設定值停止的期間有 PR 合併，就會恢復收過卡。用設定值停得久、或停止期間要部署：開一個 PR 把 `wrangler.jsonc` 的 `CARD_PROOFS_PAUSED` 改成 `"true"`，和要部署的東西一起合併；恢復時同樣開 PR 改回 `"false"`。正式網站從推版本標籤部署時（還沒有），同樣是設定檔的值算數。

## 卡面的清單

島民證明卡的卡面可以是一張圖檔（#687）。可以用的卡面列在一份清單裡，由維護者在[管理後台](#管理後台)的「卡面」頁上架和下架；清單不在程式庫裡，圖檔也不在。持卡人過卡之後可以從清單選一張（[選卡面](#選卡面)）；沒有選的島民證明顯示「預設的卡面」，沒有設定預設的卡面時，照舊是程式畫的那一張（點排成的台灣）。

### 清單存在哪裡

清單存在自己的 Durable Object `Faces`（[`src/faces.ts`](src/faces.ts)，SQLite），整個環境一個，和證明紀錄的物件分開：

- 清單不是從證明紀錄算出來的。[從證明紀錄重建](#從證明紀錄重建)不會讀它，也不會改它；[清空測試的證明紀錄](#清空測試的證明紀錄)換的是證明紀錄那個物件的名稱，清單的物件不變。清空時只刪資料網域的 `proof-log/` 和 `likes/`，`faces/` 留著
- 一張卡面一筆：代號、名稱、署名、署名的連結、字的顏色（墨色或白色）、加不加漸層、圖檔的 SHA-256、授權（程式庫的授權、給設計師的條款，或只供島民證明使用；見下面「授權」）、是不是政治類、設計師編號、系列（[設計師和系列](#設計師和系列)）、上架的時間、下架的時間。現在沒有規則讀「政治類」，只是記錄下來
- **上架之後不能改。** 程式裡沒有任何一句會改寫已經上架的卡面的圖、名稱、署名、設計師編號或它屬於哪個系列，管理後台也沒有這樣的路徑（`test/admin.test.ts` 檢查帶卡面代號的路徑只有四條：讀圖、下架前的確認頁、下架、重新上架）。要改，就上架一張新的，再把舊的下架。代號用過就不能再給另一張卡面，已經下架的卡面用過的代號也算（`test/faces.test.ts`）：卡面的代號寫在它自己的水啦場合字串裡（ADR-0042），代號如果換給另一張卡面，兩張卡面的水啦就會算在一起
- 分類、「你的島民證明」那一排、預設是哪一張，是清單旁邊的設定，維護者隨時可以改，不寫進公開的清單檔。每一張卡面至少屬於一個分類：會讓某一張卡面不屬於任何分類的修改不會存下
- 欄位的格式和公開的清單檔怎麼讀，在 [`src/face-list.ts`](src/face-list.ts)，不引用 Worker 的執行環境，測試直接讀它。隨機產生的代號（卡面的 `d-`、系列的 `s-`、設計師編號的 `ds-`）在 [`src/generated-id.ts`](src/generated-id.ts)，單獨一個檔、不碰任何綁定：設計師後台用同一份程式產生設計師編號

### 上架

上架是一個動作（`src/faces.ts` 的 `listFace`），不論誰要求都走它：現在是管理後台的表單，之後設計師後台的「通過」也是（[#764](https://github.com/iamreal-tw/iamreal/issues/764)；兩個 Worker 之間的呼叫由設計師後台的票接上）。它照下面的順序檢查，任何一項不合格就不上架，並回報是哪一項。管理後台的表單在呼叫它之前先擋兩件事：整個表單超過 12 MiB 加 64 KiB 回 `413`，沒有選圖檔回 `400`。

1. 欄位：代號符合 `spec/scope.md`「Face ID」的格式（格式以那裡為準；`test/face-code.test.ts` 讀 `spec/vectors/scope.json` 比對），而且不是 `island`（那是程式畫的那一張在預覽圖版本號裡的名稱）。沒有給代號時，後端產生一個清單裡沒有的代號：`d-` 加 8 個隨機的小寫英文字母或數字，上架的結果裡有這個代號。分類的代號不是卡面的代號，不受這個格式的長度限制，長度是 1 到 40 個字元。名稱 1 到 40 個字，署名 1 到 60 個字，都不能換行；署名的連結留空，或是 `https://` 開頭的網址；字的顏色、加不加漸層、授權、是不是政治類都要有填；`designer` 是 `official`（島民證明提供的卡面），或一個設計師編號，`ds-` 加 8 個小寫英文字母或數字；系列是一個系列的代號，或沒有
2. 代號沒有用過；有系列時，這個系列存在，而且它的 `designer` 和這張卡面的相同；至少屬於一個分類，而且每個分類都在清單的設定裡
3. 圖檔不超過 12 MiB，是 PNG，2022 × 1276 像素（實體卡的 600 dpi），8 位元的 RGB 或 RGBA，不交錯；RGBA 的圖每個像素都要不透明。圖由 [`src/png-read.ts`](src/png-read.ts) 讀，不引用別的套件；先讀檔頭的尺寸，解壓縮時超過這個尺寸該有的位元組數就停
4. 對比（[`src/face-check.ts`](src/face-check.ts)）：照預覽圖的畫法畫出卡面和漸層，不畫字；用 `@alice` 和一個 30 個字元的帳號各量一次（長的帳號字比較小，會橫跨卡的下緣）。卡上要寫的每一個字和記號裡的島（照島的顏色和它後面的圖量，當作沒有記號自己的紅色卡片和島外面那一圈；紅色卡片和晶片不量），各自量「字的顏色」和「這個字蓋住的那些像素的平均」的對比（WCAG 的對比值），六塊（記號、「島民證明」、第幾張、簽署的日期、那一句話、帳號名稱）各取最低的一個字，每一塊都要到 3:1（[#922](https://github.com/iamreal-tw/iamreal/issues/922)；WCAG 2 的 AA 級對一般大小的字要求 4.5:1，3:1 低於這個要求，取捨寫在 [`design/DESIGN.md`](../design/DESIGN.md)「無障礙」）。漸層算在裡面：加了漸層的卡面，量的是加了之後的樣子；墨色字的卡面沒有漸層，量的是圖本身
5. 存圖：原圖存到資料網域的 `faces/<SHA-256>.png`，內容和上傳的逐位元組相同；另外存一份寬 1200 像素的 `faces/<SHA-256>.1200.png`，是 Worker 從原圖縮的，頁面和預覽圖用它。兩個檔都只在那個位置還沒有東西時才寫（`If-None-Match: *`），所以同一個網址的內容不會被改寫；`Cache-Control: public, max-age=31536000, immutable`
6. 在公開的清單檔加一行，寫得進去才把這張卡面寫進清單。圖存好之後這一步才失敗的話，那張圖留在資料網域（網址是它的 SHA-256；除非同一張圖已經用別的代號上架，沒有清單指到它），重試時不會再寫一次

### 公開的清單檔

資料網域的 `faces/index.jsonl`（`docs/api/card-proof.md`「Public files」）一行一筆，只會在最後面加：每一次上架是一行 `list`，帶這張卡面公開的欄位和圖檔的 SHA-256；每一次下架是一行 `unlist`；重新上架是同一張卡面再一行 `list`，欄位和原來的相同；建立系列、替系列改名各是一行 `series`。照這個檔從第一行讀到最後一行，就得到現在的清單和每個系列現在的名稱（`src/face-list.ts` 的 `facesOfLines`、`seriesOfLines`）；`test/faces.test.ts`、`test/face-designers.test.ts` 和 `test/admin.test.ts` 在上架、下架、建立系列和改名之後比對它和 Durable Object 裡的清單。讀到不認得的 `action` 時略過那一行；之後新增其他種類的行時，舊的讀法仍然可用。

寫法和[管理後台的開關和公開檔](#管理後台的開關和公開檔)相同（[`src/append-line.ts`](src/append-line.ts)）：先寫那一行，寫得進去才改清單；寫不進去時清單不變，管理後台回 `503`。寫入的回應沒有回來時會重讀檔案，那一行在最後面就算寫成了。只有寫入在重讀之後才完成（儲存桶兩次都沒有及時回應）時，檔裡才會有一行對不到任何變動；維護者重試之後，同樣的兩行以後面那一行為準。這樣的一行是上架時，它的代號就留給那一行寫的卡面：用同樣的欄位和同一張圖重試會上架，換了欄位或圖的會被拒絕（代號用過），所以檔裡同一個代號不會對到兩張不同的卡面。

### 設計師和系列

每張卡面上架時記錄兩項資料，都寫入公開的清單檔，`GET /api/v1/faces` 的回應裡也有（[#919](https://github.com/iamreal-tw/iamreal/issues/919)）。這兩項都在上架時決定，之後不能改。

- **設計師編號**（`designer`）：這張卡面是哪一位設計師的。設計師的卡面寫的是設計師後台那個帳號的設計師編號：`ds-` 加 8 個隨機的小寫英文字母或數字，帳號建立時由設計師後台產生（`studio/README.md`「設計師編號」）。島民證明提供的卡面沒有設計師，這一欄是固定的 `official`；它不是一位設計師，畫面上寫「島民證明提供」。設計師編號不是從 email 算出來的，也不是流水號，所以從編號推不回 email，也看不出一共有幾位設計師。設計師後台的上架接上之後，後端取得的是編號和署名，拿不到 email，也不知道編號屬於哪個帳號。同一個帳號上架的卡面都帶同一個編號；之後設計師能改署名時（[#774](https://github.com/iamreal-tw/iamreal/issues/774)，還沒有做），編號不變，改名前後的卡面仍然對得起來
- **系列**（`series`）：這張卡面屬於哪個系列，可以沒有。系列有自己的代號（`s-` 加 8 個隨機的小寫英文字母或數字，後端在建立時產生）和名稱（1 到 40 個字）。卡面記錄的是系列的代號

系列的規則：

- 一個系列只屬於一位設計師，或是島民證明提供的：建立時記下它的 `designer`。上架時，卡面的 `designer` 和系列的不同的話，這張卡面不會上架（`series`）。所以島民證明提供的系列裡只會有島民證明提供的卡面
- 系列的名稱可以改：改名是清單檔多一行 `series`，不動任何一張卡面。系列的 `designer` 不能改
- 建立時不會建出同一位設計師的第二個同名系列（島民證明提供的也一樣）：建立一個已經有的，得到的是原來那一個，清單檔不多一行。清單檔裡有那一行、清單裡卻沒有這個系列時（寫入沒有及時回應，見[公開的清單檔](#公開的清單檔)），再建立一次就是那一行的系列，用同一個代號。改名不檢查同名，所以改名之後同一位設計師可以有兩個同名的系列
- 卡面屬於哪個系列（或不屬於任何系列）不能改。選錯了系列，就把這張卡面下架，另外上架一張新的
- 系列和分類不同：分類用來安排選卡面的畫面，隨時可以修改；一張卡面可以屬於好幾個分類，分類不寫入清單檔

「這位設計師全部的卡面」「這一套」沒有另外的介面：分別列出 `designer` 相同、`series` 相同的卡面即可。顯示它們的畫面還沒有做。

**加這兩欄之前上架的卡面**，清單檔的那一行沒有這兩個鍵，讀成兩項都沒有記錄（`null`），不補成 `official`：清單檔只增不改，也不替過去的行補上當時沒有記錄的事實。

系列現在只能在管理後台的「分類和排列」頁建立和改名；上架的表單可以選系列，`designer` 固定是 `official`。設計師的卡面要等設計師後台的上架接上之後才會有（[#771](https://github.com/iamreal-tw/iamreal/issues/771)）；設計師的系列這一版也只能在管理後台改名。

做不到的事：已經上架的卡面，事後無法移除它們彼此的關聯（同一個設計師編號）；只能下架，而下架之後清單檔裡那一行還在。

### 授權

每一張卡面上架時，後端記錄圖檔適用哪一種授權（`licence`），並寫入公開的清單檔；上架後不能改（[#943](https://github.com/iamreal-tw/iamreal/issues/943)）。條件寫在 [`design/face-terms.md`](../design/face-terms.md)：

| `licence` | 管理後台顯示的文字 | 適用的卡面 |
|---|---|---|
| `iamreal-only` | 只供島民證明使用 | 島民證明提供的卡面。上架表單預設選這一個 |
| `repository` | 程式庫的授權 | 以程式庫的 Apache License 2.0 公開的圖。測試網站標這一種的，都是 2026-12-03（含）以前上架的卡面；清單檔只增不改，那些行不會改 |
| `face-terms` | 給設計師的條款 | 設計師投稿的卡面 |

後端不照這一欄做任何事：它是記錄，給讀清單檔的人看。`GET /api/v1/faces` 的回應沒有這一欄。值的名稱公開之後不改；讀清單檔的程式遇到不認得的值時，不要當成其中任何一種。

### 下架和預設的卡面

- 下架的卡面留在清單裡，只是記錄了下架的時間。選了它的島民證明改成顯示預設的卡面；重新上架之後，回到它選的那一張。「哪一張卡片選了哪一張卡面」不保存在清單裡，而是保存在證明紀錄的物件裡（[選卡面](#選卡面)），所以下架和重新上架都不會改動它
- 預設的卡面是設定：設成清單裡的某一張之後，沒有選卡面的島民證明、和選的卡面已經下架的島民證明，都顯示它。沒有設定，或設定的那一張自己下架了，顯示程式畫的那一張
- 圖檔不刪：下架之後 `faces/<SHA-256>.png` 還在資料網域
- 管理後台下架前先到一頁確認（`GET /admin/faces/<代號>/unlist`）。頁面寫卡面的名稱、代號、現在有幾張有帳號的島民證明選了它、下架之後顯示哪一張。張數和「熱門」用同一個算法（`faceUses`）；衍生表還沒跟上最後一筆紀錄，或讀不到時，頁面寫「現在算不出來」，不寫 0。預設的卡面和「你的島民證明」那一排裡的卡面也可以下架，頁面另外寫會發生什麼

### 畫在頁面和預覽圖上

- **島民證明頁**：卡面是一個 `<img>`，網址是本網站的 `/face-img/<SHA-256>.png`（不和資料網域的 `faces/` 用同一個前綴，[維護者的說明](#維護者的說明)；舊的 `/faces/<SHA-256>.png` 在網站上是 `404`），由 Worker 從資料網域的儲存桶讀出寬 1200 像素的那一份送出。不直接連到資料網域，訪客頁面的 `Content-Security-Policy` 就維持 `img-src 'self'`（[頁面送的標頭](#頁面送的標頭)）。網址裡的 SHA-256 是原圖的，同一個網址的內容不會變，所以快取一年；儲存桶裡沒有這個檔時回 `404`。這個請求算在照 IP 的「頁面」那一類。卡上的字、記號和它們的位置，和程式畫的那一張卡面的卡是同一份標記，只有最下面那一層換成圖
- **卡面的名稱和署名**（#733）：島民證明頁在卡（和琥珀色那一行）的正下方寫一行「卡面：名稱　繪：署名」（`design/copy/proof-page.md` 第 1 段「署名」），名稱和署名照清單寫。署名的連結只用清單裡的那一個，而且必須是上架時接受的網址（`src/face-list.ts` 的 `isCreditUrl`），在新分頁打開、不帶來源（`rel="noopener noreferrer"`）；清單裡的卡面沒有署名的連結時，署名是一般的字。程式畫的那一張卡面沒有這一行。預覽圖上不寫這一行。
- **字後面的漸層**（#687「定了的」第 13 點）：白色字的卡面設成要加時，圖和字中間多一層深色的漸層，是 `design/tokens.json` 的 `--card-shade`，和 [`src/pages/proof-card.ts`](src/pages/proof-card.ts) 的 `SHADE` 是同一組數字（`test/face-card.test.ts` 比對）。墨色字的卡面不畫漸層，清單裡它的「加不加漸層」不論是哪一個都一樣（#881：原本有一層白色的漸層，2026-12-03 拿掉；`proof-card.ts` 的 `shaded`）
- **白色字的卡面用反白的記號**：島是 `#F4F1EA`，卡是 `#D94A72`，晶片和島外面那一圈是 `#1B1B1F`（`src/pages/card-image.ts` 的 `REVERSED_MARK`；`design/tokens.json` 的 `--mark-light-*`）
- **預覽圖**：[`src/pages/card-image.ts`](src/pages/card-image.ts) 讀寬 1200 像素的那一份，縮到卡在圖上的大小（每個像素取它蓋到的原圖範圍的平均），畫上漸層，照卡的圓角切掉四個角，再用和程式畫的那一張卡面相同的程式畫字和記號，所以字和記號的位置相同（`test/face-card.test.ts` 比對兩種卡面畫出來的每一個字的外框）。版本號的 `face` 那一行是卡面的代號；卡面上架之後不會變，所以代號相同，圖就相同。加這個功能時程式畫的那一張卡面的像素沒有變，`DRAWING` 沒有加；#881 拿掉墨色字後面的白色漸層，設成加漸層的墨色字卡面的像素變了，`DRAWING` 加到 6

### 首頁和 `/why` 的示意圖

首頁和 `/why` 的示意圖用清單裡不同的卡面（[#850](https://github.com/iamreal-tw/iamreal/issues/850)）。哪一張放哪裡寫在 [`design/copy/home.md`](../design/copy/home.md)「示意圖的卡面」，程式是 [`src/pages/example-faces.ts`](src/pages/example-faces.ts)：只寫卡面的代號，圖從清單來。

- **指定的卡面不在清單裡、已經下架**：那一張用預設的卡面（結尾那一排除外，那裡不放）。清單是空的，就都用程式畫的那一張
- **讀不到清單**：首頁和 `/why` 照常回 `200`，卡都用程式畫的那一張，即時的輸出寫一行 `{"event":"example_faces_not_read","page":"home","error":"Error"}`。島民證明頁讀不到清單時仍然不顯示卡（`500`；清單的物件撐不住時是 `503`）：那裡的卡面是持卡人選的，畫成別的樣子就是錯的；示意圖不是
- **每次請求都讀清單**，Worker 裡不另外存一份：上架、下架之後的下一個請求就是新的。首頁同時問證明紀錄的物件和清單的物件，等比較慢的那一個；`/why` 原本不問任何物件，現在問清單的物件一次。兩頁的 `Cache-Control` 不變（瀏覽器快取 60 秒）
- **那一疊卡和結尾那一排**（[#851](https://github.com/iamreal-tw/iamreal/issues/851)）：首頁「現在有幾張」的七張卡和結尾那一排，各用一份固定的卡面代號（`DECK_FACES`、`ROW_FACES`）。結尾那一排只放這一份裡上架中的卡面，不照分類排；一張都不在清單裡時，放 13 張預設的卡面。兩處用手拖動的部分由 [`site/deck.js`](site/deck.js) 處理，只有首頁載入：它不向任何地方要資料、不寫 cookie、不改網址，寫在元素上的樣式只有手指拖著的那一張卡的位置（`style.transform`，頁面的 CSP 管不到程式從 CSSOM 寫的樣式），其餘都是換類別（`test/site-pages.test.ts` 檢查程式裡沒有 `fetch`、`cookie`、`location` 這類字串）。程式沒有載入時，那一疊卡是前三張疊成扇形，結尾那一排照樣可以用手指滑
- **小卡的圖**：留言旁邊沒有字的小卡只畫卡面的一塊（`design/DESIGN.md`「沒有字的小卡」），範圍是 [`src/face-list.ts`](src/face-list.ts) 的 `SMALL_PART`。網址是 `/face-img/<SHA-256>.small.png`，440 × 278 像素，Worker 從寬 1200 像素的那一份裁切、縮小（[`src/face-copies.ts`](src/face-copies.ts)），快取和縮圖相同（下一節「縮圖」）。不用縮圖來裁：縮圖寬 360 像素，裁下來只剩約 206 像素寬，會糊。程式畫的那一張卡面不用圖，SVG 的 `viewBox` 是同一塊。結尾那一排畫整張卡面，用的就是清單的縮圖（`/face-img/<SHA-256>.360.png`），程式畫的那一張是整張卡的 `viewBox`
- **第一屏以外的圖都是 `loading="lazy"`**，快要看到時瀏覽器才要
- **算在限流裡的次數**：每一張圖的請求都算在照 IP 的「頁面」那一類。`ROW_FACES` 的二十八張都上架時，而且示意圖指定的卡面也都上架時，第一次打開首頁、從頭捲到尾、把結尾那一排滑到兩端，最多是 39 個圖的請求（第一屏 1 張、那一疊卡 7 張、留言旁邊 3 張、結尾那一排 28 張），加上首頁自己 1 個；之後瀏覽器的快取還在時（最長一年），不再要同樣的圖

### 給客戶端的清單、預覽和現況

選卡面的畫面和 app 主畫面往下拉重新整理（#736「定了的」第 6、19 到 23、25 點）用四個介面，格式在 [`docs/api/card-proof.md`](../docs/api/card-proof.md)，程式在 [`src/api.ts`](src/api.ts)：

- **`GET /api/v1/faces`**：回現在上架的每一張卡面（代號、名稱、署名、署名的連結、縮圖的路徑、設計師編號、系列的代號）、現在架上有卡面的系列（代號、名稱、設計師編號；[設計師和系列](#設計師和系列)）、分類（照順序，各有哪些卡面）和「你的島民證明」那一排。下架的卡面不出現在回應的任何地方；沒有上架中卡面的分類不列出。每個人收到的回應都相同，`Cache-Control: public, max-age=300`。算在照 IP 的「公開的讀取」那一類。每張卡面帶兩個水啦的數字（喊過的卡片數、最近 30 天內喊過的卡片數），回應另外寫數字是哪一天算的；數字是上一次公布水啦紀錄時算好存下的（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)），所以這個介面也問證明紀錄的物件。最前面的分類「熱門」（`popular`）由伺服器產生，每張上架中的卡面都在裡面，照現在有幾張島民證明用這張卡面，由多到少排（[#899](https://github.com/iamreal-tw/iamreal/issues/899)）：只算持卡人自己選了這張卡面、現在還是這張卡面，而且卡片現在有帳號的島民證明；持卡人沒選過、顯示預設卡面的島民證明不算。張數是回應當下從證明紀錄的物件算的（`src/proof-log.ts` 的 `faceUses`：讀 `card_faces` 這個場合的每一列，每一列照 `view_slots` 主鍵開頭的兩欄讀那張卡片的列），不在回應裡；衍生表還沒跟上最後一筆紀錄時，`faceUses` 回 null，伺服器把每一張卡面的張數當作 0，清單照常回。張數相同時，最後一次上架的時間較晚的卡面在前（重新上架的也算）；上架時間也相同時，照代號由小到大排。水啦的兩個數字不影響任何分類的順序。`popular` 這個代號維護者的分類不能用（`src/face-list.ts`，名稱逐字照 [`design/copy/faces.md`](../design/copy/faces.md)）
- **縮圖**：本網站的 `/face-img/<SHA-256>.360.png`，寬 360 像素，沒有字，Worker 從寬 1200 像素的那一份縮的。有請求時才畫，不存進儲存桶；收到請求的資料中心在自己的快取（Cache API）存一份，之後同一個資料中心的請求從快取拿，不重畫，`Cache-Control` 和頁面上的圖相同（快取一年）。算在照 IP 的「頁面」那一類
- **`POST /api/v1/face-preview`**：給短編號和卡面的代號，回那張島民證明換成這張卡面之後的預覽圖（1200 × 630 的 PNG）。和島民證明的預覽圖用相同的畫法：持卡人選了那張卡面之後，島民證明的預覽圖和這個介面回的圖逐像素相同（`test/face-api.test.ts`）。不需要許可，畫進圖裡的都是公開的內容；不寫入任何資料，圖也不保存
- **`POST /api/v1/card-page`**：給短編號，回這個短編號對到、有 Threads 帳號的每一張卡片（短編號不保證唯一，`GLOSSARY.md`「短編號」），每張是 app 存在手機上的那一組欄位（帳號、第幾張、上次用自然人憑證簽署的日期、卡面、卡的圖的版本號）和這張卡片今天的筆數；以及一天的上限。app 留第幾張和它存的相同的那一張（#732）
- **`POST /api/v1/card-image`**：給短編號和第幾張，回那一張卡片現在的圖（1200 × 630 的 PNG），app 存在手機上顯示它的島民證明。和島民證明的預覽圖用相同的畫法，短編號只對到這一張時逐像素相同（`test/face-api.test.ts`）；短編號對到兩張以上時，島民證明頁沒有自己的預覽圖，這個介面照樣畫得出每一張。不寫入任何資料，圖也不保存
- **短編號放在請求的內容裡，不放在網址上**：Cloudflare 的文件列出它自己那一份連線資料的欄位，裡面有 IP、路徑和查詢字串，沒有請求的內容；記錄請求內容的 payload logging 只有 Enterprise 方案有，這個網站沒有用。文件沒有寫明不保存請求的內容，所以這一點的依據是文件列出的欄位（ADR-0039「不動的線」）。程式也只認內容裡的短編號，而且只收它唯一的寫法，不像網址那樣把小寫、`O`、`I`、`L` 讀成別的字
- **不記錄**：`face-preview`、`card-page`、`card-image` 這三個介面的請求不寫入連線紀錄（[連線紀錄](#連線紀錄)），即時的紀錄裡也沒有短編號；出錯時，即時紀錄裡的那一行和其他介面一樣，只有請求編號、介面、出錯的地方和例外的類別名稱（[`/api/` 底下每個回應](#api-底下每個回應)），沒有請求的任何內容
- **找不到時**：`face-preview` 的短編號對不到「有自己預覽圖的島民證明」時（沒有這張、對到兩張以上、所有帳號都拿掉了）、`card-page` 的短編號沒有對到任何有帳號的卡片時、`card-image` 對不到那一張時，回 `404` `proof_unknown`；卡面的代號對到的不是現在上架中的卡面時，回 `404` `face_unknown`
- **限流**：預覽卡面（含卡的圖）、島民證明的現況各自一類（[限流](#限流)），上限先訂每分鐘 30，和過卡的三個介面分開算

### 圖檔的卡面量到的

2026-12-02，Apple Silicon。圖是第一批十張（不在程式庫裡）和測試自己畫的圖（2022 × 1276，平塗，檔案很小）。第一批的原稿是 1712 × 1080，每張 2.7 到 3.3 MB；用 macOS 的 `sips` 放大到 2022 × 1276 之後是 3.7 到 4.3 MB。本機的 workerd 不限 CPU，量的時候同一台電腦還在跑別的測試，這些數字只說明量級。

| | 量到的 |
|---|---|
| 部署的那一包（`wrangler deploy --dry-run`） | 18,645 KiB，gzip 後 4,228 KiB；這張票之前是 18,596 KiB 和 4,215 KiB，多了 49 KiB（gzip 後 13 KiB） |
| Node 22，讀一張圖（解壓縮、還原濾波） | 1712 × 1080 的原稿 90 到 250 ms；放大到 2022 × 1276 的 400 到 840 ms |
| Node 22，量一種字色的對比（畫兩次、量每一個字） | 原稿 250 到 490 ms；放大的 570 到 1,130 ms |
| Node 22，縮成寬 1200 像素並寫成 PNG | 原稿 200 到 360 ms；放大的 450 到 710 ms。寫出來 1.32 到 1.70 MB |
| 第一批十張放大之後照上架的檢查量對比 | 量的時候門檻是 4.5:1（#922 之後是 3:1）。九張用其中一種字色、加漸層時六塊都到 4.5:1（那時墨色字後面有白色的漸層；#881 拿掉之後，梅花鹿那一張是 4.16，其餘墨色字的三張仍然到 4.5:1）；台灣獼猴那一張用白色字時「簽署的日期」是 4.2，用墨色字時有四塊不到 4.5:1，照當時的門檻無法上架 |
| Node 22，讀寬 1200 像素的那一份 | 25 到 70 ms |
| Node 22，畫一張圖檔卡面的預覽圖並寫成 PNG | 約 200 ms；寫出來 0.69 到 0.88 MB |
| 本機的 workerd，上架一張測試的圖（檢查、存兩個檔、寫一行），從測試的程序經 HTTP 量 | 中位數 385 ms（5 次：370 到 406 ms） |
| 本機的 workerd，第一次要一張圖檔卡面的預覽圖（測試的圖） | 中位數 114 ms（12 張：110 到 133 ms）；同一次量到程式畫的那一張是 40 ms |
| 本機的 workerd，再要同一張（快取有，不重畫） | 6 ms |
| 本機的 workerd，圖檔卡面的島民證明頁（多問一次清單的物件） | 6 ms；程式畫的那一張是 5 ms |

從這些數字定下來的做法：

- **圖的格式**：只收 PNG，8 位元的 RGB 或 RGBA（全部不透明），不交錯，2022 × 1276。其他的 PNG（調色盤、灰階、16 位元、交錯）不轉檔，直接拒絕
- **大小上限**：12 MiB，大約是第一批的圖放大到 2022 × 1276 之後（3.7 到 4.3 MB）的三倍。上架一張這樣的圖，Worker 要讀圖、量對比、縮圖各一次，照上面的數字合計一到三秒的 CPU 時間，在每個請求 300 秒的上限裡（[設定檔](#設定檔)）；只有維護者送得出這個請求
- **讀圖要不要快取**：不另外做。預覽圖照舊用帶版本號的網址存放在資料中心的快取（[每一張島民證明的預覽圖](#每一張島民證明的預覽圖)），沒有快取到的那一次才從儲存桶讀寬 1200 像素的那一份；頁面上的圖（`/face-img/<SHA-256>.png`）只靠瀏覽器照 `immutable` 快取：Worker 前面沒有快取，這條路徑也沒有用 Cache API，所以瀏覽器沒有快取到的每一個請求都跑一次 Worker、讀一次儲存桶
- **還沒解決的**：頁面上的那一份是 PNG，第一批的圖每張 1.3 到 1.7 MB，對島民證明頁來說偏大。Worker 裡沒有 JPEG 或 WebP 的編碼器；要縮小得另外寫一個，或用 Cloudflare 的圖片服務，這張票沒有做

### 選卡面

持卡人送出證明成功之後，用一張許可選卡面（[#900](https://github.com/iamreal-tw/iamreal/issues/900)「許可」，[#901](https://github.com/iamreal-tw/iamreal/issues/901)；原本的做法是 #687「定了的」第 2、3 點，[#725](https://github.com/iamreal-tw/iamreal/issues/725)）。介面寫在 `docs/api/card-proof.md`（`records` 的 `face_permit`、`face_permit_expires`，`POST /api/v1/card-face`）。許可只能換卡面：寫不進證明紀錄，改不了帳號和日期。

許可有兩種。一個環境有簽許可的密鑰（[簽許可的密鑰](#簽許可的密鑰)）就發簽過的，沒有就發沒簽章的；發哪一種就只收哪一種。格式和算法寫在 [`src/face-permits.ts`](src/face-permits.ts) 開頭。

- **什麼時候發**：送出成功、而且島民證明頁畫得出這張卡（它在頁面的場合、有 Threads 帳號）時。回應同時帶到期的時刻 `face_permit_expires`；客戶端照這個時刻決定畫面，不寫死多久
- **簽過的許可**：`2.<seq>.<issued>.<expires>.<mac>`，只有 `0-9a-f.`，最長 108 個字元。`2` 是版本；`seq` 是剛寫進去的那一筆紀錄的編號，也就是發的時候這張卡片最新的一筆；`issued`、`expires` 是發的時刻和到期的時刻（從 1970 年起的秒數）；`mac` 是 HMAC-SHA-256 的十六進位。數字不能有前導零，一張許可只有一種寫法。許可裡不另外寫是哪一張卡片：第 `seq` 筆紀錄只屬於一張卡片，後端從那一筆讀出場合字串和匿名編號
- **簽章蓋住什麼**：八行字，每行以換行結尾：用途和版本（`iamreal face permit 2`）、哪一個證明紀錄（`log test` 或 `log production`）、場合字串、匿名編號、`seq`、第 `seq` 筆的紀錄雜湊、`issued`、`expires`。場合、卡片和紀錄雜湊是後端自己從第 `seq` 筆讀的，不是請求給的。蓋住紀錄雜湊，是為了測試的證明紀錄清空之後，同一張卡片剛好又寫在同一個 `seq` 時，舊的許可不會又能用
- **到期**：那一筆紀錄的日期加 91 天那一天的台灣時間 00:00。島民證明頁從同一刻開始寫「超過建議的三個月」，用的是同一個常數（`src/views.ts` 的 `RECENT_DAYS`）
- **怎麼比對**（`src/proof-log.ts` 的 `chooseFace`）：不是這個格式；第 `seq` 筆不是任何一張卡片最新的、給了許可的那一筆（查 `permit_records`，見下面「存什麼」）；請求指名的卡片不是那一筆的卡片；HMAC 用現在的密鑰驗不過。這四種回的都是 `permit_unknown`：改過任何一個欄位的、別張卡片的、另一個網站發的、舊密鑰簽的、隨便寫的，從回應分不出是哪一種。HMAC 的比對用執行環境的 `crypto.subtle.verify`，時間不隨內容變。驗過之後才看：到期了（`permit_expired`）；驗 HMAC 的那一下子裡卡片又寫了一筆（`permit_unknown`）；卡面是政治類而且發了滿 30 分鐘（`permit_expired`）；卡面不在清單上（`face_unknown`）。所以 `permit_expired` 只有現在這把密鑰簽過的許可才拿得到。驗 HMAC 之後到寫入之間沒有等待，讀到的「最新的一筆」就是寫入時的
- **什麼時候失效**：到期；這張卡片再寫一筆紀錄（取得、更新、換帳號、全部拿掉；在哪一支裝置上做的都一樣，後端分不出來）；換密鑰。水啦不是紀錄，送出水啦不會讓許可失效。[從證明紀錄重建](#從證明紀錄重建)之後紀錄和 `seq` 不變，許可照舊能用
- **請求可以只帶許可和卡面**：`{"face_permit":"…","face":"…"}`，卡片由許可決定。原本的四個欄位照舊能用，指名的卡片不是許可的那一張就不收。存許可的客戶端用這個寫法，就不用另外存完整的匿名編號（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）
- **政治類的卡面**（[卡面的清單](#卡面的清單)上架時選的）：只收發了 30 分鐘內的許可，等於每次都要卡片在場。現在清單上沒有這一類
- **不算一天的上限**：選卡面不是紀錄，[一天的上限](#一天的上限)不數它；只受照 IP 的限流（`RATE_CARD_FACE`，[限流](#限流)）
- **沒簽章的許可**（沒有密鑰時）：到期的時刻（從 1970 年起的秒數）、一個 `.`、32 個隨機位元組的十六進位，30 分鐘內有效。到期的時刻寫在許可裡，所以過期的許可在表裡的那一列刪除之後，後端回的錯誤代碼照樣是 `permit_expired`。檢查的順序：不是許可的格式（`permit_unknown`）；許可裡的時刻已經到了（`permit_expired`，不論是不是後端發的）；物件裡沒有這張許可（`permit_unknown`）；許可屬於別張卡片（`permit_card`）；卡面不在清單上（`face_unknown`）
- **存什麼**：證明紀錄的物件多兩張表（`src/proof-log.ts` 開頭的說明）。`card_faces` 一張卡片一列：選的卡面的代號。簽過的許可後端什麼都不存。有密鑰時多寫一張 `permit_records`，一張卡片最多一列：這張卡片最新一筆紀錄的 `seq` 和紀錄雜湊，只在那一筆給了許可時有；卡片再寫一筆就換掉或刪掉。裡面都是證明紀錄本來就有的，沒有許可的任何部分（沒有發的時刻、到期的時刻和 HMAC）。要它是因為 `records` 表的列在紀錄檔滿 1,000 筆、搬到 R2 之後就刪了（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)），遠早於許可到期；比對許可要的場合、卡片和紀錄雜湊從這張表讀。`face_permits` 只有沒有密鑰時才寫入，一張卡片最多一列：許可的 SHA-256、對應的卡片（場合字串和匿名編號）、到期的時刻；除此之外沒有其他欄位，不含 IP、過卡裝置編號，也不含許可本身。同一張卡片再送出一筆，這一列就換成新的許可或刪掉（有密鑰時一律刪掉，所以設了密鑰之後這張表會自己清空）；到期的列由物件的 alarm 刪除，沿用[過期的題目怎麼刪](#過期的題目怎麼刪)的做法
- **許可不寫進任何紀錄**：不進證明紀錄和它的檔案；`card-face` 不是送出，不寫入連線紀錄，送出成功的那一筆連線紀錄也不記回應（[連線紀錄](#連線紀錄)）；後端出錯時寫的那一行不含請求的內容；密鑰格式不對時的錯誤只寫設定的名稱，不寫值。`test/face-permit-signed.test.ts` 逐項核對
- **不進證明紀錄**：這兩張表不是從證明紀錄算出來的。選卡面不會改動紀錄、紀錄檔、指紋和卡片狀態檔；[從證明紀錄重建](#從證明紀錄重建)不讀也不改這兩張表，選過的卡面在重建之後仍然保留；[清空測試的證明紀錄](#清空測試的證明紀錄)換了物件，選過的卡面跟著舊的物件留在那裡，新的證明紀錄裡每一張卡都還沒有選卡面
- **檢查的順序**：先檢查請求的格式（`malformed`）；接著向清單的物件查詢卡面在不在清單上、是不是政治類；再由證明紀錄的物件照上面的順序檢查許可。全部通過才寫入 `card_faces`
- **回應的版本號**：選卡面的回應和送出成功的回應，預覽圖的版本號都照頁面的算法，用這張卡片現在畫的卡面算（`src/card-faces.ts` 的 `facesOfCards`，頁面和介面共用）。所以更新之後，回應裡的版本號照上次選的卡面算；那張卡面已經下架時，照預設的卡面算。送出成功時算不出卡面（清單的物件或證明紀錄的物件沒有回答），回應照樣是 `201`，版本號是 null，即時的輸出寫一行 `card_image_version_unknown`
- 測試：`test/face-permit-signed.test.ts`（簽過的許可；用寫死在測試裡的假密鑰，測試自己照上面那八行算 HMAC，所以格式也釘在那裡）和 `test/face-choice.test.ts`（沒有密鑰時），全部經過 Worker 的 HTTP，用假卡片送出。只畫卡、不必真的選卡面的測試（`test/faces.test.ts`），用測試專用建置的 `PUT /__test/faces/chosen` 直接寫 `card_faces`，不經過許可和清單的檢查

### 簽許可的密鑰

一把 Worker 的 secret，名稱 `FACE_PERMIT_KEY`：32 個隨機位元組，寫成 64 個小寫的十六進位。測試網站和正式網站各一把，不能相同。它只用來簽和驗換卡面的許可；拿到它的人能替任何一張島民證明換卡面（政治類的也可以），做不了別的事。它不在 `wrangler.jsonc`、不在程式庫、不貼到 issue、PR 或訊息裡；只有維護者設（[#903](https://github.com/iamreal-tw/iamreal/issues/903)）。

**產生和設定**（維護者在自己的電腦和儀表板上做）：

1. 產生：`openssl rand -hex 32 | tr -d '\n' | pbcopy`。值直接進剪貼簿，不顯示在終端機，結尾沒有換行
2. Cloudflare 的儀表板：Workers & Pages → `iamreal-test`（正式網站是它自己的 Worker）→ Settings → Variables and Secrets → Add，Type 選 **Secret**，名稱 `FACE_PERMIT_KEY`，值貼上，按 Deploy。貼上時不要帶換行或空白。存下去就是 Worker 的一個新版本
3. 確認類型：存好之後回到 Variables and Secrets 的清單，`FACE_PERMIT_KEY` 那一列的 Type 要是 Secret，值是遮住的、按了也看不到。看得到值，就是類型選成了一般的變數（Text）：把這一列刪掉、按 Deploy，從第 1 步**重新產生一把**，不要沿用。原因見下面「類型選錯會怎樣」
4. 馬上確認：`curl -s -o /dev/null -w '%{http_code}\n' https://test.iamreal.tw/api/v1/config` 印出 `200`。印出 `500` 就是值的格式不對（不是剛好 64 個 `0-9a-f`）：這時整個後端都不回答，先在同一個地方把這個 secret 刪掉、按 Deploy，網站回到 30 分鐘的做法，再從第 1 步重做。這一步和下一步驗不出類型：類型選錯時，網站一樣回 `200`、許可一樣是簽過的，要到下一次部署，這個變數才會被拿掉
5. 在測試網站過一次卡，送出成功的回應裡 `face_permit` 是 `2.` 開頭，`face_permit_expires` 是三個月後
6. 清掉剪貼簿（複製別的東西）。這個值不用另外保存：弄丟了就照「換一把」做

**值不對時為什麼整個後端不回答**：設了但格式不對，設定就讀不過（`src/settings.ts`），和其他設定寫錯時一樣。悄悄退回 30 分鐘的做法的話，設錯了不會有人發現。

**部署不會動它**：`wrangler deploy` 照 `wrangler.jsonc` 寫的是 `vars`，secret 不在裡面，部署之後還在（[Cloudflare 的文件](https://developers.cloudflare.com/workers/wrangler/configuration/)寫 wrangler 不會刪掉 secret，要 `wrangler secret delete` 才會；2026-12-03 讀的）。反過來，`wrangler.jsonc` 的 `vars` 不能出現同名的值：同名的變數會取代 secret，secret 被刪掉（[Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)）。設好之後第一次有 PR 合併、測試網站重新部署之後，再做一次上面第 5 步確認。

**類型選錯會怎樣**（2026-12-03 在測試網站發生過，[#903](https://github.com/iamreal-tw/iamreal/issues/903)）：類型是一般的變數時，後端照常讀得到、照常簽許可，從外面測不出差別。下一次部署，`wrangler deploy` 會把 `wrangler.jsonc` 沒有的變數拿掉（「部署會把值寫回設定檔的」那一段），網站回到 30 分鐘的做法；而且 wrangler 上傳前會印出儀表板上的設定和設定檔差在哪裡，被拿掉的變數連值一起印。GitHub Actions 的執行紀錄是公開的，所以那一把密鑰要當作已經外流，不能改成 Secret 繼續用。部署的那一行現在會把這一段的值遮掉、只留名稱（[從 GitHub Actions 部署](#從-github-actions-部署)「執行紀錄裡不印儀表板上的值」），但遮不到的地方還有：在自己的電腦上跑 `pnpm run deploy:test` 時 wrangler 照原樣印在終端機；儀表板上任何有權限的人也看得到一般變數的值。

**換一把**：照上面第 1 到 5 步，在同一個 secret 上改值（Edit）。新的版本一生效，舊密鑰簽的許可全部驗不過：每個持卡人下次換卡面時會被要求先更新島民證明，更新之後拿到新密鑰簽的許可。沒有兩把並用的過渡期，也沒有只作廢其中一張的做法。懷疑密鑰外流時就換。

**拿掉**：刪掉這個 secret、按 Deploy。簽過的許可全部不收，後端回到發 30 分鐘的許可。

**第一次設的那一刻**：還沒到期的沒簽章的許可（最多是前 30 分鐘內發的）不再收，那幾位持卡人換卡面時會被要求再確認一次。

**本機和測試**：`pnpm dev`、`pnpm local` 和測試的後端都沒有這把密鑰，走 30 分鐘的做法。`test/face-permit-signed.test.ts` 用寫死在測試裡的假密鑰，經測試專用建置的 `PUT /__test/settings` 放進環境。

### 維護者怎麼上架第一批十張

1. 圖檔不在程式庫裡。每一張先轉成 2022 × 1276 的 PNG（8 位元 RGB，不交錯）；原稿是 1712 × 1080 的要先放大（例如 `sips -z 1276 2022 原稿.png --out 放大.png`），尺寸不對的圖檔不會上架
2. 登入管理後台（測試網站是 `https://test-admin.iamreal.tw/admin/face-settings`），在「分類和排列」先加分類：例如代號 `begonia`、名稱「海棠花玻璃」，和代號 `animals`、名稱「台灣的動物」
3. 從「卡面」頁按「上架一張卡面」，逐張上傳：選圖檔，填代號（定了不能改；第一批的代號列在這些步驟後面）、名稱、署名（第一批是「島民證明提供」），選字的顏色和加不加漸層，授權選「只供島民證明使用」（表單的預設選項，見[授權](#授權)；第一批十張當時選的是「程式庫的授權」），政治類選「不是」，勾分類，按「上架」
4. 不合格時頁面會說是哪一項。對比不到 3:1 時，頁面列出是哪一塊、量到多少（寫到小數第二位，無條件捨去）；換字的顏色或換圖之後再上傳一次。沒有上架成功的卡面不佔用代號（唯一的例外見[公開的清單檔](#公開的清單檔)最後一段）
5. 都上架之後，回到「分類和排列」：在「預設的卡面」填要當預設的那一張的代號，在「你的島民證明那一排」填要顯示的代號和順序
6. 每個分類有一欄「卡面的代號，照顯示的順序，用空白隔開」：上架時勾了這個分類的卡面照上架的先後排在裡面。要換順序就改這一欄，按「存這個分類」；每一張卡面都要至少在一個分類裡：改完之後，如果有卡面不在任何分類裡，就無法儲存
7. 測試網站和正式網站各有自己的清單，兩邊各做一次

第一批的代號（測試網站 2026-12-02 上架了十張，見測試網站資料網域的 `faces/index.jsonl`）：`glass-white`、`glass-jade`、`glass-night`、`black-bear`、`macaque`、`salmon`、`leopard-cat`、`blue-magpie`、`glass-teal`、`sika-deer`；最後兩張 2026-12-03 下架（#881）。正式網站不照這一批上架，照下面的 28 張卡面。

### 正式網站上線時的 28 張卡面

正式網站上線時（[#686](https://github.com/iamreal-tw/iamreal/issues/686)）上架這 28 張卡面，由維護者在 2026-12-03 決定（[#925](https://github.com/iamreal-tw/iamreal/issues/925)）。首頁的示意圖固定用這些代號（[首頁和 `/why` 的示意圖](#首頁和-why-的示意圖)），所以正式網站和測試網站要用同一組代號。

| 順序 | 代號 | 名稱 | 系列 | 分類 |
|---|---|---|---|---|
| 1 | `island-line` | 島・橫線 | 島 | 台灣 |
| 2 | `p-bear-face` | 台灣黑熊・近看 | 海報 | 動物 |
| 3 | `lily-night` | 台灣百合・夜晚 | 線描 | 植物 |
| 4 | `p-hsr` | 高鐵 | 海報 | 人文 |
| 5 | `p-magpie` | 台灣藍鵲 | 海報 | 動物 |
| 6 | `glass-night` | 海棠花玻璃・夜晚 | 材質 | 人文 |
| 7 | `p-cloudpeak` | 高山雲海 | 海報 | 自然風景 |
| 8 | `p-leopard` | 石虎 | 海報 | 動物 |
| 9 | `island-gold` | 島・金色 | 島 | 台灣 |
| 10 | `p-alishan` | 阿里山小火車 | 海報 | 人文 |
| 11 | `p-sika` | 梅花鹿 | 海報 | 動物 |
| 12 | `p-taroko` | 太魯閣 | 海報 | 自然風景 |
| 13 | `lily` | 台灣百合 | 線描 | 植物 |
| 14 | `p-pheasant` | 帝雉 | 海報 | 動物 |
| 15 | `p-turtle` | 龜山島 | 海報 | 自然風景 |
| 16 | `p-temple` | 廟的屋脊 | 海報 | 人文 |
| 17 | `p-pangolin` | 穿山甲 | 海報 | 動物 |
| 18 | `glass-white` | 海棠花玻璃・白 | 材質 | 人文 |
| 19 | `p-eastcoast` | 東海岸 | 海報 | 自然風景 |
| 20 | `p-bear` | 台灣黑熊 | 海報 | 動物 |
| 21 | `p-tea` | 茶園 | 海報 | 自然風景、人文 |
| 22 | `p-salmon` | 櫻花鉤吻鮭 | 海報 | 動物 |
| 23 | `island-dark` | 島・墨色 | 島 | 台灣 |
| 24 | `p-eluanbi` | 鵝鑾鼻燈塔 | 海報 | 自然風景、人文 |
| 25 | `p-macaque` | 台灣獼猴 | 海報 | 動物 |
| 26 | `p-paddy` | 花東的稻田 | 海報 | 自然風景、人文 |
| 27 | `p-sambar` | 水鹿 | 海報 | 動物 |
| 28 | `p-cloudsea` | 雲海・夜晚 | 海報 | 自然風景 |

1. 建立四個系列（都是島民證明提供的）：島、材質、線描、海報。系列的代號是後端產生的，正式網站的會和測試網站的不同
2. 建立分類，照這個順序：`taiwan` 台灣、`plants` 植物、`animals` 動物、`food` 食物、`nature` 自然風景、`culture` 人文、`other` 其他、`official` 島民證明提供。「食物」「其他」上線時沒有卡面，選卡面的畫面不列出沒有卡面的分類
3. 照表逐張上架。每一張：署名填「島民證明提供」，署名的連結不填，授權選「只供島民證明使用」（`iamreal-only`，[授權](#授權)），政治類選「不是」，選表上的系列，勾表上的分類，另外都勾「島民證明提供」。字的顏色和漸層：海報 21 張是白色的字、加漸層；其餘 7 張照測試網站的清單檔裡同一個代號的那一行（`ink`、`shade`）。名稱和系列上架後不能改，送出前逐張核對
4. 每個分類的「卡面的代號」排成表上的順序
5. 「你的島民證明那一排」：`lily`、`p-bear-face`、`glass-night`、`p-leopard`。預設的卡面由維護者在上線時決定；測試網站現在是 `lily`
6. 圖檔不在程式庫裡，向維護者索取

測試網站 2026-12-03 上架了其中的海報 21 張（設計師那一欄是 `official`，系列是「海報」，授權是 `iamreal-only`）。其餘 7 張在測試網站是加設計師和系列這兩欄之前上架的，清單檔的那幾行沒有這兩欄，授權寫的是 `repository`，不另外上架一張有這兩欄的：上架後欄位不能改，新的一張要用新的代號（用過的代號不能再用），正式網站也得跟著換成新的代號。這 7 張的圖已經以 Apache License 2.0 公開，仍然適用該授權（`design/face-terms.md`「島民證明提供的卡面」）。所以測試網站上島、材質、線描三個系列沒有卡面，`GET /api/v1/faces` 不列出它們；正式網站上線時，28 張都有設計師和系列這兩欄。

上架之前要在 Cloudflare 上確認的事項（#723 的程式沒有動任何設定，由維護者在儀表板做）：整個 zone 的 WAF 限流規則對資料網域的排除要加上 `/faces/`（維護者 2026-12-02 加了；網站上的卡面圖因此換到 `/face-img/`，[維護者的說明](#維護者的說明)）；資料網域的儲存桶沒有會刪除 `faces/` 的生命週期規則。

## 一天的上限

一張卡片一天最多寫入幾筆（[送出一筆](#送出一筆)的 `daily_limit`）是後端的政策，不是紀錄規則（ADR-0018）。正式網站的上限是 3，寫在 `src/settings.ts` 的 `PRODUCTION_DAILY_LIMIT`，不是設定值：儀表板上沒有任何值改得了它，正式網站也不讀 `TEST_DAILY_LIMIT`。測試網站的上限是 Worker 的設定值 `TEST_DAILY_LIMIT`，`wrangler.jsonc` 裡是 `20`：一張卡片一天可以過卡 20 次，過了正式網站的 3 次之後還能繼續測（[#602](https://github.com/iamreal-tw/iamreal/issues/602)）。

- `card-state` 回的 `daily_limit`、送出時擋下的 `daily_limit`、常見問題「帳號填錯、想改帳號、想停用島民證明怎麼辦？」寫的次數（`design/copy/test-site.md`「一天最多過卡幾次」），都是這個值
- 值不是 1 到 100、只寫數字不補零（`20` 可以，`020`、` 20`、`+20` 不行），或沒有這個值時，API 回 `500`，Worker 產生的頁面也是，證明紀錄的物件也不啟動（和 `CARD_PROOFS_PAUSED` 的值讀不懂時一樣，不猜）。最多 100，是因為島民證明的頁面一次讀一張卡片的全部紀錄（[設定檔](#設定檔)「現在可以接受的理由」）
- Worker 和證明紀錄的物件各自讀這個值：在儀表板存下去就是 Worker 的一個新版本，物件下一次啟動時帶著新的值，和 `REBUILD_PROOF_LOG` 相同
- 超過上限寫入的紀錄照紀錄規則仍然有效，獨立驗證也不看這個數字，所以改這個值不用動證明紀錄、規格和清空的步驟
- `test/records.test.ts` 在本機的 Worker 上核對 20、1、讀不懂的值，以及正式的證明紀錄不論這個值是什麼都是 3；`test/site-pages.test.ts` 核對常見問題的那一句
- 網頁、Android、iOS 的測試用的後端（`web/test/e2e/worker-site.ts`）把它設成 3，那些測試是照 3 寫的

### 要測「今天已經過卡」停下之後的畫面

1. Cloudflare 的儀表板：Workers & Pages → `iamreal-test` → Settings → Variables and Secrets，把 `TEST_DAILY_LIMIT` 改成 `1`（純文字），按 Deploy
2. 確認改了：`curl -s https://test.iamreal.tw/faq | grep -o '同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 [0-9]* 次。'` 印出「同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 1 次。」
3. 用真卡片在手機上過卡一次，同一天再過卡一次：第二次到第 4 步就停在「今天已經過卡」那一頁（`design/copy/card-proof.md`），走過它的「重新放上連結」和「回到開頭」。畫面上的次數在 [#603](https://github.com/iamreal-tw/iamreal/issues/603) 改好之前照舊寫「3 次」
4. 測完同一個地方改回 `20`，按 Deploy，再跑一次第 2 步的指令，印出「同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 20 次。」

改成 `1` 的這段時間，其他測試的人也是過卡一次就停。

**部署時寫回的是設定檔裡的值。** 和 `CARD_PROOFS_PAUSED` 一樣，`wrangler deploy` 照 `wrangler.jsonc` 的 `vars` 寫整份設定，儀表板上改的 `1` 會被設定檔裡的 `20` 蓋掉。測試期間有 PR 合併到 `main`，測試網站就回到 20；還要測的話再改一次。這沒有害處：蓋回去的是平常的值，超過 1 筆的紀錄照樣有效。

## 從證明紀錄重建

把 Durable Object 裡所有從證明紀錄算得出來的東西重算一遍（ADR-0033「從證明紀錄重建」，[#107](https://github.com/iamreal-tw/iamreal/issues/107)）：每張卡片的狀態和最晚的有效日期、頁面的衍生表、用過的題目、筆數和指紋。卡片狀態檔和 Go 的獨立驗證比出不同、紀錄規則的版本號加了一號、物件的資料沒了，都走這一條；沒有只重建其中一樣的做法。程式在 [`src/rebuild.ts`](src/rebuild.ts)，什麼時候開始、什麼時候做下一步在 `src/proof-log.ts`。

**怎麼開始。** 維護者先用設定值 `CARD_PROOFS_PAUSED` 停止收過卡（[停止和恢復收過卡](#停止和恢復收過卡)；只有管理後台的開關停止時，不會開始重建），再把設定值 `REBUILD_PROOF_LOG` 改成一個自己取的名稱（例如 `2026-11-27-1`），做法和改 `CARD_PROOFS_PAUSED` 相同：在儀表板改，存下去就是 Worker 的一個新版本，物件下一次啟動時帶著新的值。

- 物件啟動時看：有名稱、設定值 `CARD_PROOFS_PAUSED` 是 `"true"`、這個名稱它還沒做過，就開始。設定值不是 `"true"` 時不開始，寫一行 `{event: "rebuild_not_begun", reason: "card proofs are not stopped"}`。
- **一個名稱只做一次**，不論結果是換了還是沒換；要再做一次就換一個名稱。物件沒事做幾秒就休眠、被叫醒時重新啟動，所以不能是「設定值在就做」。
- 名稱會出現在即時輸出和 `GET /api/v1/rebuild` 的回應裡，不要拿不能公開的字當名稱。
- 和 `CARD_PROOFS_PAUSED` 一樣，下一次部署會把設定檔裡的值（空字串）寫回去；已經做完的那一次不受影響。
- **重建完不會自己恢復收過卡**：維護者照 ADR-0033 的兩個條件確認後，自己把 `CARD_PROOFS_PAUSED` 改回 `false`。

**怎麼做。**

- 照序號讀每一筆紀錄：先是物件搬到 R2 的每一個寫滿的檔（每一檔核對 SHA-256 是物件當初寫的那一個），最後是物件自己還留著的紀錄。每一筆用 `protocol/` 的規則（`applyList`）套在重算出來的那張卡片的狀態上，和重建衍生表相同（[頁面用的衍生表](#頁面用的衍生表)）。
- **一次 alarm 做一檔**（是 `timedWork()` 的一件），做到第幾筆存在物件裡（`rebuild_state` 表），所以物件重啟、部署、中斷之後，下一次 alarm 接著做，不用從頭來。一步是一個交易。
- **先算進另一組表**：和卡片狀態表、五張衍生表同樣的表，名字前面加 `rebuild_`。`card-table.ts`、`views.ts` 的讀寫照舊，由 `rebuild.ts` 把它們的 SQL 換成這一組表的名字再執行，並擋下任何沒有換到的表名。重建期間，頁面、`card-state`、每天的公布讀的都是原本的表。
- **全部算完才換**，在一個交易裡：卡片狀態、衍生表、`proof_log` 那一列（筆數、指紋、最晚的有效日期，`rules_version` 寫成這一版的）、用過的題目。之後暫存的表刪掉。
- **換之前核對**，有一項不對就不換、寫下原因，原本的表沒有動：
  - 每一行都是格式正確的一筆，序號接得上
  - 物件記著的每一個寫滿的檔結尾的指紋、自己留著的最後一筆的指紋，和重算的相同
  - 算到指紋檔最後一行的筆數那一刻，指紋和那一行相同；紀錄的總數不少於那個筆數
  - 沒有一筆是這一版規則對那張卡片的狀態不接受的（空的清單、更換超過上限、同一天超過上限：`applyList` 的檢查 5、6）。遇到的話停在那裡，原因裡寫第幾筆和規則的代碼；不把它當成無效的紀錄跳過。證明、題目、清冊、日期先後那四項檢查（1 到 4）這裡不重做，和重建衍生表相同：那是寫入時過了的，重做要清冊存檔；整份從第 1 筆獨立驗證是 Go 的 `iamreal-verify` 的事。後端只寫入規則接受的紀錄，所以會遇到只有兩種情況：規則改得比原本嚴（ADR-0031 說這時要照日期切換版本，那段程式第一次需要時才加），或紀錄檔不是後端寫的那一份
- **重建期間不發題目、不收紀錄**（回 `paused`）：維護者已經停止收過卡，這是物件自己多擋的一層。
- **重建期間不公布證明紀錄**：換日時那一天的那一行和卡片狀態檔等重建做完才寫，不從快要被換掉的表寫。寫滿的檔照常搬到 R2。重建也不會在一次公布進行到一半時開始。
- **套用紀錄時出的錯一律算沒換**（`refused`），原因裡只寫錯誤的種類：那一段不等任何東西，同樣的錯每次都會再發生，不讓重建一直停在進行中、擋著收過卡。只有 R2 沒有回應會等一下再試。
- **題目**：還沒用掉的題目全部丟掉，持卡人重拿一個。用過的題目只留日期是今天和昨天的紀錄的（題目十分鐘就過期，再早的不可能還有效），再送一次照舊是 `challenge_used`。
- **換完立刻重寫卡片狀態檔**：寫的是指紋檔最後一行那一天的檔（`proof-log/card-state/<那一天>.jsonl`），內容是重算到那一行的筆數那一刻的每張卡片，不是重算到最後一筆的。這樣 Go 的獨立驗證照規格比得起來（`spec/record-rules.md`「The card state file」：一張卡片的 `last_seq` 大於那一行的筆數算不同）。沒有公布過的證明紀錄沒有這個檔可寫，等下一次每天的公布。寫檔失敗不影響已經換好的表：寫一行 `rebuild_card_state_file_not_written`，那一刻的狀態留在物件裡（`rebuilt_cards_at_published` 表），一分鐘後再寫，物件中途重啟也接著寫，寫成了才刪。

**物件是空的時候**（資料沒了，或搬到新的地方：`PROOF_LOG_OBJECT_NAME` 換了一個新的名稱，R2 上還是原本的檔）走同一條，只是讀的地方不同。物件沒有任何紀錄、沒有搬過檔、沒有公布過時：

- 從 R2 的 `proof-log/` 照檔名一檔一檔讀，讀到沒有下一檔或讀到一個沒寫滿的檔為止；指紋檔也從 R2 讀
- 核對的是 R2 的指紋檔最後一行。R2 上有紀錄檔卻沒有指紋檔時不換：沒有東西能說這些檔就是那份證明紀錄
- 換的時候多補三樣：最後一檔的紀錄（放回物件）、寫滿的檔的清單（每一檔的 SHA-256 和結尾的指紋）、公布過的每一行
- **最後一次公布之後的紀錄不在 R2 上，補不回來**（ADR-0033 的 Consequences）
- 重建完，物件要等清冊鏡像下一輪（每小時）告訴它最新的清冊，在那之前 `records` 回 `crl_stale`：最新的清冊不是從證明紀錄算得出來的

**看進度和結果。** `GET /api/v1/rebuild`（`docs/api/card-proof.md`）：名稱、狀態（`running`、`swapped`、`refused`）、做到第幾筆、沒換的原因。它是公開的，沒有維護者專用的入口；每一種裝置都不讀它。它每次都問物件（讀 `rebuild_state` 的那一列），回應和 API 的其他回應一樣帶 `Cache-Control: no-store`，沒有快取：和 `GET /api/v1/fingerprint` 是同一種請求，物件做的事是讀一列。ADR-0026 的 60 秒快取是訪客頁面的；會打到物件的 API 路徑靠的是那份 ADR 的限流（WAF 那一條規則把這些路徑合起來算，Worker 裡的 Rate Limiting binding），照 IP 的那一層有了（[限流](#限流)）：這個路徑和 `fingerprint`、`config` 算在同一類。沒有替它另外加快取：維護者要看的是當下做到第幾筆，而且重建進行中的回應每一步都在變。即時輸出（`wrangler tail` 或儀表板的即時紀錄，沒有開保存）每一步一行：

| 事件 | 什麼時候 |
|---|---|
| `rebuild_begun` | 開始 |
| `rebuild_step` | 做完一檔，`records` 是做到第幾筆 |
| `rebuild_swapped` | 換了 |
| `rebuild_refused` | 沒換，`reason` 是原因 |
| `rebuild_step_failed` | 這一步沒做成但重建還在（R2 沒有回應；檔案不在、不是物件寫的那一份則是 `rebuild_refused`）：等一分鐘再試，連續失敗時等得更久，最長一小時（[過期的題目怎麼刪](#過期的題目怎麼刪)的「失敗後多久再試」） |
| `rebuild_not_begun` | 有名稱但沒有開始：沒有停止收過卡，或開始時出錯 |

**之後維護者要做的**（ADR-0033）：看 `GET /api/v1/rebuild` 是 `swapped`；手動觸發一次獨立驗證的工作流程，Go 逐張比過卡片狀態檔；兩個都過才恢復收過卡。完整的步驟寫成 playbook 是 [#109](https://github.com/iamreal-tw/iamreal/issues/109)。

**沒有做、沒有量的：**

- **多久沒有量過**，在臨時的 Worker 上量十萬筆（[要臨時的 Worker 和負載的](#要臨時的-worker-和負載的)），寫到 [#52](https://github.com/iamreal-tw/iamreal/issues/52)。一步要從 R2 讀一個約 20 MB 的檔、算 1,000 筆的雜湊、套 1,000 次規則。最後一步另外在一個交易裡把卡片狀態表和五張衍生表整份換掉，表越大越久；大到一次 alarm 做不完時，那一步會一直重來，換不過去。這個上限在哪裡也還沒有量。
- **指紋檔最後一行之後的紀錄**只用規則重算，沒有東西可以對：它們要到下一次每天的公布、下一次獨立驗證才被比到。
- **清空測試的證明紀錄時**不要留著 `REBUILD_PROOF_LOG` 的名稱和停止收過卡：新的空物件會把儲存桶裡還沒清掉的舊檔讀進來（[清空測試的證明紀錄](#清空測試的證明紀錄)的步驟本來就先清儲存桶）。
- **沒有另外留一份每筆紀錄的精簡內容**（#107 的留言提過）：先只做從紀錄檔讀的這一條，物件的資料沒了時本來就只能這樣讀；太慢再加。
- **沒有在 Cloudflare 上跑過**：本機的 workerd 測過的寫在 `test/rebuild.test.ts`；在測試網站從儀表板觸發一次是維護者做的（[#110](https://github.com/iamreal-tw/iamreal/issues/110)）。
- **照日期切換規則版本**（ADR-0031）還沒有：現在只有一版規則在用。

## 清空測試的證明紀錄

測試的證明紀錄不定期清空（ADR-0028）：規則或紀錄的格式改了、測試的證明紀錄裡舊的紀錄照新規則讀不懂的時候，或要從空的證明紀錄試某種狀況的時候。這份說明裡碰到這兩種情況要清空的地方：存著的規則版本和程式的不同（`paused`）、表的版本和程式的不同（[兩個版本號](#兩個版本號)）。只有維護者能清；Worker 裡沒有任何清空證明紀錄的介面，正式網站上也就沒有這樣的程式。

**清空是換一個物件，不是刪掉資料。** `PROOF_LOG_OBJECT_NAME` 換成新的名稱之後，後端問的是一個新的、空的 Durable Object；資料儲存桶裡 `proof-log/` 和 `likes/` 底下的檔由維護者刪掉。原本的那個物件還在 Cloudflare 上，連同它存的紀錄；這些步驟不刪它，之後也沒有請求會到它那裡。

- **被換掉的物件不再做任何定時的工作。** 物件啟動時比對自己是不是設定指的那一個（`ctx.id.equals(env.PROOF_LOG.idFromName(env.PROOF_LOG_OBJECT_NAME))`，[Durable Object ID](https://developers.cloudflare.com/durable-objects/api/id/)：「`equals` is used to compare equality between two instances of `DurableObjectId`」，2026-11-21 讀的）；不是的話，alarm 響了什麼都不做，也不再設下一次（`src/proof-log.ts` 的 `#replaced`）。沒有這一條的話，它的 alarm 是還當著證明紀錄的時候設的，下一個台灣午夜照樣會響，把舊的證明紀錄的最後一檔、雜湊清單、卡片狀態檔和整份舊的指紋檔寫回同一個儲存桶：在本機照下面的步驟做的時候看到的就是這樣（`test/clearing.test.ts`，拿掉這一條就不過）。那之後新的物件要公布時，儲存桶裡的指紋檔不是它的，照[每天換日公布證明紀錄](#每天換日公布證明紀錄)會停在 `fingerprint_file_differs`。這個比對在 Cloudflare 上還沒看過：下面第 5 步的確認就是在看它。
- **被換掉的物件每次啟動寫一行即時輸出** `{"event":"proof_log_object_replaced","object":"<它的名稱>"}`（`wrangler tail` 或儀表板的即時紀錄，沒有開保存；名稱是 `ctx.id.name`，拿不到時是 `null`）。真的被換掉的物件最多寫一次：部署之後它的 alarm 響的那一次，啟動時就把 alarm 刪了，之後沒有東西會再叫醒它。兩種例外：部署傳到每個地方的那幾秒，還跑著舊設定的 Worker 可能再問到它，每叫醒它一次多一行；被換掉時本來就沒有 alarm 的物件（表的版本和程式不同的那種）不會被叫醒，一行都不寫。**現任的物件不該寫這一行**；每隔一陣子就看到它，表示比對把現任的物件當成被換掉的了，那時不公布、不搬寫滿的檔、不刪過期的題目，而過卡照收。不看即時輸出也看得出來：指紋檔不再每天多一行，`test/site-check.ts` 有一項看這個（[部署之後不插卡的檢查](#部署之後不插卡的檢查)）。
- **名稱不重複使用。** 把名稱改回用過的，後端問的就是那個舊物件，它存的紀錄都還在，也會重新開始公布。新的名稱用下一個號碼（`test-1` 之後是 `test-2`），維持 `test-` 開頭（[證明紀錄和物件的名稱要對得上](#證明紀錄和物件的名稱要對得上)）。
- **維護者刪儲存桶的檔，依據是 ADR-0028 和 ADR-0029。** 儲存桶只有 Worker 透過 binding 寫（ADR-0027、ADR-0029），例外有兩個，都寫在 ADR-0029：從副本換回一個檔（ADR-0033），和清空測試的證明紀錄時維護者在儀表板刪掉測試的儲存桶裡證明紀錄的目錄（ADR-0028「清空」）。正式的儲存桶沒有後面這個步驟。
- **`summary/` 不清。** 宣告總覽是從證明紀錄算出來的，不是證明紀錄的一部分。新的物件第一次公布時 `summary/latest.jsonl` 換成新的證明紀錄的，舊的證明紀錄的有日期的那幾份在 7 個日期內被程式刪掉（[每天換日公布證明紀錄](#每天換日公布證明紀錄)）。在那之前（通常到部署後第一個台灣午夜），`latest.jsonl` 還是舊的證明紀錄的。
- **`crl/` 不清。** 清冊存檔和證明紀錄無關，檔名是內容的雜湊。留著的話，過卡的頁面一直下載得到清冊，鏡像也不必重抓、重建每一棵樹。

### 步驟

照順序做。第 1、2 步 agent 可以做到開 PR 為止；第 3、4 步只有維護者能做。

1. **改設定，開 PR。** `wrangler.jsonc` 的 `env.test.vars`：
   - `PROOF_LOG_OBJECT_NAME`：下一個號碼
   - `TEST_PROOF_LOG_CLEARED_ON`：部署那一天的台灣日期，`YYYY-MM-DD`

   [設定檔](#設定檔)表格裡的這兩個值跟著改。要改的只有這兩個檔：測試的工具從 `wrangler.jsonc` 讀物件的名稱，看頁面上日期的測試各自設自己的日期，沒有測試寫死這兩個值（把這兩個值換成 `test-2`、`2026-11-20` 跑過 `worker/` 整套，都過）。
   - 測試擋得到的：名稱是 `test-` 開頭、日期是日曆上有的日期（[`test/environments.test.ts`](test/environments.test.ts)）；日期不在今天（台灣日期）之後（[`test/clearing.test.ts`](test/clearing.test.ts)）。
   - **測試擋不到的：只改了名稱、忘了改日期，或日期填成更早的某一天。** 兩個值各自都合法，測試看不到上一次的值。看 PR 的人要看這兩行是不是一起改的；部署之後首頁最上面那一行的日期是另一次機會。`wrangler.jsonc` 是「部署會執行到的東西」（`CONTRIBUTING.md`），這個 PR 由維護者看過才合併。清空是因為程式改了的時候（規則的版本加了一號），這兩行和那個修改放在同一個 PR，或緊接著合併：改名稱的部署先出去的話，新的物件第一次啟動時記下的是舊程式的版本號，程式一換又是 `paused`。
2. **部署。** 合併到 `main`，由 GitHub Actions 部署（[從 GitHub Actions 部署](#從-github-actions-部署)）；或維護者在自己的電腦上 `pnpm run deploy:test`。部署完成之後：
   - `curl -s https://test.iamreal.tw/api/v1/fingerprint` 回 `{"date":null,"count":0,"fingerprint":"000…0"}`（64 個 0）：後端問的是新的物件，它還沒公布過
   - 首頁最上面那一行的日期是新的日期，兩個數字都是 0。頁面最多被快取 60 秒，剛部署完看到舊的，過一兩分鐘再看
   - **從這時候到鏡像的下一輪（整點，最長一小時），過卡送出會回 `crl_stale`**：新的物件不知道任何一份清冊，鏡像每一輪一開始把索引列著的最新清冊交給證明紀錄的物件（[排程做什麼](#排程做什麼)第三步）。發題目、查卡片現況照常
3. **維護者清空儲存桶的 `proof-log/` 和 `likes/`。** 在 Cloudflare 的儀表板：R2 → `iamreal-test-data` → 勾「View prefixes as directories」→ 選 `proof-log/` 和 `likes/` 這兩個目錄 → Delete（[Delete objects](https://developers.cloudflare.com/r2/objects/delete-objects/)：「Select the objects or folders you want to delete」，2026-11-21 讀的）。`crl/` 和 `faces/`（[卡面的清單](#卡面的清單)）不要選。部署的權杖做不到這一步：它沒有 R2 的權限，連讀儲存桶的資料都被拒絕（[第一次部署量到的](#第一次部署量到的)），這個專案也沒有 R2 的 API 權杖（ADR-0029）。
   - `likes/` 是公布的水啦紀錄（[每天公布水啦紀錄和數字](#每天公布水啦紀錄和數字)），還沒公布過就沒有這個目錄。它的檔都只快取 60 秒，不用另外清快取。
   - **在部署之後做，不要在之前。** 部署之前，舊的物件還是證明紀錄的物件：台灣午夜一到它會把剛刪掉的檔再寫出來。
   - **在部署後的第一個台灣午夜之前做完最好。** 新的物件在它第一次啟動那天不公布，隔天的台灣午夜才第一次公布。那時 `proof-log/fingerprints.jsonl` 還是舊的證明紀錄的那一份的話，這一次公布整個不做（`fingerprint_file_differs`），之後每隔一段時間再看一次（最長一小時），到 `proof-log/` 清掉為止；清掉之後的下一次嘗試就公布，不用再部署（`test/clearing.test.ts` 的第二項）。舊的證明紀錄從來沒有公布過（沒有指紋檔）的話不會停，但舊的卡片狀態檔會留到生命週期規則刪掉它。
   - 清完之後：`curl -sI https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 回 `404`。`-I` 送的是 `HEAD`，這個網域上 `HEAD` 不經過 Cloudflare 的快取（回應是 `cf-cache-status: DYNAMIC`，2026-11-21 看到的），所以刪了馬上就是 `404`；用 `GET` 下載的人最多 60 秒內還會拿到快取著的舊檔
4. **維護者清資料網域上 `proof-log/` 的快取。** 舊的證明紀錄有寫滿的紀錄檔（滿 1,000 筆）時才需要；沒有的話 `proof-log/` 底下每個檔都只快取 60 秒，等一分鐘就好，做了也無妨。在 Cloudflare 的儀表板：`iamreal.tw` 這個 zone → Caching → Configuration → Purge Cache → Custom Purge → Purge by 選 Prefix → 填 `test-data.iamreal.tw/proof-log` → Purge（[Purge cache by prefix](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)，2026-11-21 讀的；每一種方案都能用，[Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)「Availability and limits」）。部署的權杖只有一個 Worker 的權限（ADR-0029），做不到這一步。
   - **為什麼要清**：寫滿的紀錄檔和它的雜湊清單標的是 `public, max-age=31536000, immutable`（[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)），那是照「同一個網址的內容不會再變」標的。清空之後新的證明紀錄從 0 筆開始，寫滿第一檔時用的是同一個網址 `proof-log/0000000000000000.jsonl`，內容不同。不清的話，Cloudflare 上快取著舊檔的地方最長一年照樣送舊檔。
   - **在第 3 步之後做。** 先清快取、後刪檔的話，中間有人下載，舊檔又被快取一年。
   - **用 Prefix，不用 Single-file（URL）。** 資料網域的回應帶 `Vary: Origin`（2026-11-21 線上看到的）；Cloudflare 的文件寫，從儀表板照網址清，清不掉請求帶 `Origin` 的那一份（[Purge by single-file](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/)「Resources with special headers」：「A single-file purge performed through your Cloudflare dashboard does not clear objects that contain any of the following: Origin header…」，2026-11-21 讀的）。照前綴清的文件寫的是那個目錄底下的每一個網址都清（Purge cache by prefix：「any URI for a resource within the purged directory is purged」），沒有另外講帶 `Origin` 的那一份，所以下面確認時兩種都問。
   - **清完之後確認，用 `GET`**：舊的證明紀錄每一個寫滿的檔（檔名 0、1000、2000……小於舊的證明紀錄筆數的每一個）和它的雜湊清單，帶和不帶 `Origin` 各下載一次，都要是 `404`，而且不是 `cf-cache-status: HIT`（文件：「To verify a purge, request the asset after purging and confirm that `CF-Cache-Status` is no longer `HIT`」，[Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)）。回 `200`、`HIT` 就是快取裡還有舊檔。

     ```sh
     for f in proof-log/0000000000000000.jsonl proof-log/hashes/0000000000000000.txt; do
       curl -s -o /dev/null -D - "https://test-data.iamreal.tw/$f" | grep -i -e '^HTTP' -e '^cf-cache-status' -e '^age'
       curl -s -o /dev/null -D - -H 'Origin: https://test.iamreal.tw' "https://test-data.iamreal.tw/$f" | grep -i -e '^HTTP' -e '^cf-cache-status' -e '^age'
     done
     ```

     - **不能用 `curl -I`。** `-I` 送的是 `HEAD`，這個網域上 `HEAD` 不經過快取、直接問儲存桶：第 3 步刪了檔之後，不管快取清了沒有都是 `404`。2026-11-21 對一份標一年的清冊檔（`crl/<SHA-256>.crl`）看到的：`GET` 是 `cf-cache-status: HIT`、帶著 `age`，同一個網址的 `HEAD` 是 `DYNAMIC`。
     - **帶和不帶 `Origin` 是兩份快取，兩種都要問。** 同一天對同一個檔：不帶 `Origin` 的 `GET` 是 `HIT`、`age` 約 144,000 秒；帶 `Origin: https://test.iamreal.tw` 的是另一份（第一次 `MISS`，接著 `HIT`、`age` 幾十秒，帶 `Access-Control-Allow-Origin`）。過卡的頁面在瀏覽器裡下載時帶的是後面那一種。
     - **每個來源各有一份，指令問不完。** 2026-11-21 對指紋檔 `fingerprints.jsonl`（當時在改名之前的目錄）用 `GET` 看到的：不帶 `Origin` 的第二次是 `HIT`；帶 `Origin: https://test.iamreal.tw` 的第一次 `MISS`、第二次 `HIT`，多 `Access-Control-Allow-Origin`；帶別的來源的又是它自己的一份，第一次 `MISS`、第二次 `HIT`，沒有那個標頭（當時 CORS 只允許測試網站；2026-11-30 改成任何來源之後，回應照樣帶 `vary: Origin`，沒問過的來源照樣第一次 `MISS`）。所以任何一個網站的頁面下載過舊檔，快取裡就多一份帶它那個來源的。照前綴清會不會把這些都清掉，文件沒有講；測試的證明紀錄還沒有寫滿的檔，現在也驗不到。上面的指令只問得到不帶來源和帶測試網站來源的這兩份。
     - 不存在的檔不會被快取（`404` 的回應是 `cf-cache-status: BYPASS`，同一天看到的），所以清乾淨之後這兩行都是 `404`，不會因為問過一次就留下東西。
     - 新的證明紀錄已經公布過才做這一步的話，`proof-log/0000000000000000.jsonl` 可能是新的證明紀錄還沒寫滿的最後一檔：`200`，`Cache-Control` 是 `public, max-age=60`，不是一年的那一種。
     - 這個指令問到的應該只是回答這一次請求的那個 Cloudflare 機房：這是從文件推的，沒有實測。文件寫清掉的檔之後是在「the specific Cloudflare data center that served the request」重新放進快取（[Purge by single-file](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/)），也就是每個機房各有自己的一份；其他機房沒辦法從外面一個一個問。
5. **確認。**
   - `node --experimental-strip-types test/site-check.ts`（[部署之後不插卡的檢查](#部署之後不插卡的檢查)）全過。新的證明紀錄還沒公布過，所以指紋檔那兩項比的是「沒有檔、介面回的日期是 `null`」。**它全過不表示可以過卡**：它只送 `GET`，看不到證明紀錄是不是 `paused`，也看不到新的物件知不知道清冊，這兩種狀態下每個 `GET` 的回答都和平常一樣
   - **證明紀錄收不收過卡**：送一次 `curl -s -X POST https://test.iamreal.tw/api/v1/challenges`。這是唯一會寫入的確認：後端存一個題目，10 分鐘後不認得，之後定時刪掉（[過期的題目怎麼刪](#過期的題目怎麼刪)），證明紀錄裡不留任何東西。agent 送之前要維護者同意。

     | 回應 | 意思 |
     |---|---|
     | `200`、`{"challenge":"<今天的台灣日期>.…"}` | 收。存著的規則版本和程式的相同 |
     | `503`、`{"error":"paused"}` | 不收：物件存著的規則版本和程式的不同（[兩個版本號](#兩個版本號)）。剛清空就看到這個，表示後端問的還是舊的物件（設定沒有部署出去），或新的物件是在程式換掉之前第一次啟動的（第 1 步講的順序） |
     | `500` | 設定對不上（`PROOF_LOG_KIND` 和名稱、`TEST_PROOF_LOG_CLEARED_ON` 不是日期），或表的版本和程式的不同 |

   - **新的物件知不知道清冊，沒有不過卡就能確認的方法。** 發題目不看清冊，`200` 不表示送出不會回 `crl_stale`。靠的是時間：部署後的第一個整點那一輪鏡像交給它（第 2 步）。那一輪有沒有成功，看儀表板上排程的那一次是不是成功的，或 `wrangler tail` 那一輪沒有以例外結束（[排程做什麼](#排程做什麼)：沒交給 Durable Object 的一輪以例外結束）。整點過後第一次真的過卡（維護者用真卡片）才是最後的確認
   - 部署後的第一個台灣午夜過後：`https://test-data.iamreal.tw/proof-log/fingerprints.jsonl` 恰好一行，日期是那一天，筆數是新的證明紀錄的筆數；`proof-log/card-state/` 只有那一天的檔。這一行多於一行、或筆數是舊的證明紀錄的筆數，表示被換掉的物件還在寫（上面「被換掉的物件」那一條在 Cloudflare 上沒有成立），那時回報，不要再刪一次了事
   - 然後 `iamreal-verify -proof-log test -data https://test-data.iamreal.tw/` 獨立驗證一次（[`cmd/iamreal-verify/README.md`](../cmd/iamreal-verify/README.md)）

### 做到一半停下來時

| 停在 | 測試網站的狀態 | 接下來 |
|---|---|---|
| 第 1 步的 PR 還沒合併 | 沒有變。清空是因為 `paused` 的話，照舊不收過卡，頁面照常 | 合併 |
| 部署沒有成功 | 用 `GET /api/v1/fingerprint` 看：回的還是舊的證明紀錄的那一行，就是沒有換 | 修好再部署 |
| 部署了，`proof-log/` 還沒清 | 後端和頁面已經是空的證明紀錄；資料網域上還是舊的證明紀錄的檔，`iamreal-verify` 獨立驗證資料網域看到的是舊的證明紀錄。隔天起不公布，每次嘗試一行 `fingerprint_file_differs` | 做第 3 步 |
| `proof-log/` 清了，`likes/` 還沒清 | 資料網域上還是舊的水啦紀錄。隔天起水啦紀錄不公布，每次嘗試一行 `like_logs_differ`，取卡面清單的介面的數字都是 0；證明紀錄照常公布 | 刪掉 `likes/` |
| `proof-log/` 清了，快取還沒清 | 舊的證明紀錄有寫滿的檔時，那幾個網址在快取著它的地方還是舊檔（最長一年）；其餘同下一列 | 做第 4 步 |
| `proof-log/` 和快取都清了，還沒到午夜 | 資料網域上沒有證明紀錄的檔（`404`），`iamreal-verify` 當成公布了 0 筆、報少了指紋檔 | 等午夜，做第 5 步 |

清空之後，測試網站上原本的島民證明連結都是「找不到」，頁面上的清空日期說明原因（ADR-0028）。別人下載過的舊的證明紀錄收不回來（`design/copy/privacy/`）。

### 清不到的快取

第 4 步清的只有 Cloudflare 自己的快取。清不到的：

- **瀏覽器的快取。** 用瀏覽器打開過舊的證明紀錄寫滿的檔的人，瀏覽器在一年內可以直接用存著的那一份，重新整理也不必再問（`immutable`：「The user should not send a conditional revalidation request … to check for updates, even when the user explicitly refreshes the page」，[Cloudflare 的 Cache-Control 說明](https://developers.cloudflare.com/cache/concepts/cache-control/)，2026-11-21 讀的）。清掉瀏覽器自己的快取才會拿到新的。
- **Cloudflare 以外的快取。** 回應標的是 `public`，下載的人和 Cloudflare 之間的代理伺服器可以存一年。
- **已經下載到自己電腦上的檔。**

`iamreal-verify` 自己沒有快取，但它送的是一般的 `GET`，一樣經過 Cloudflare 的快取：它拿到的是回答它的那個機房存著的、不帶 `Origin` 的那一份。所以第 4 步清到了，它拿到的才是新的；第 4 步沒做或沒清到，它也會拿到舊檔。它不受影響的只有瀏覽器的快取那一層。過卡的頁面只從資料網域拿 `crl/`，不拿 `proof-log/`，不受影響。

**獨立驗證的人拿到舊檔時會看到什麼。** 舊的證明紀錄的檔本身是一份完整的紀錄檔，每一行都讀得懂，所以不會是「讀不懂」；對不上的是它和每天重寫的那幾樣（指紋檔、還沒寫滿的最後一檔的雜湊清單、卡片狀態檔，都只快取 60 秒）：

- 紀錄檔是舊的、指紋檔是新的：指紋檔的行對不上證明紀錄，`iamreal-verify` 每一行印 `fingerprints.jsonl line <行號>: fingerprint … is not the proof log fingerprint of the first <筆數> records, …`，或筆數超過時 `count <筆數>, but the proof log has <筆數> records`
- 紀錄檔和雜湊清單一新一舊：`<檔名> is not the record hash list of the proof log`
- 卡片狀態檔和從舊紀錄算出來的卡片逐張不同

這幾種結束碼都是 1（[`cmd/iamreal-verify/README.md`](../cmd/iamreal-verify/README.md)「紀錄目錄」）。在測試的證明紀錄裡看到這些，先看拿到的紀錄檔是不是清空之前的：頁面最上面寫著上次清空的日期，紀錄檔裡的紀錄比它早就是。那時先分是哪一層的快取：檔是用瀏覽器下載的，清掉瀏覽器的快取，或改讓 `iamreal-verify` 自己下載（`-data https://test-data.iamreal.tw/`），就不經過瀏覽器的那一層；`iamreal-verify` 自己下載的還是舊檔，最可能是 Cloudflare 的快取沒清到（第 4 步沒做，或回答你的那個機房還留著），也可能是你和 Cloudflare 之間的代理存著舊檔；從外面分不出是哪一種。換一個網路再下載一次；還是舊檔就在這個程式庫開 issue，請維護者再做一次第 4 步。正式的證明紀錄不清空，同一個網址的內容不會變，沒有這個問題。

### 在本機照著做

[`test/clearing.test.ts`](test/clearing.test.ts) 在本機的 workerd 上照上面的步驟做一次：一份有紀錄、公布過的測試的證明紀錄；換物件的名稱和日期、所有物件重新啟動（部署）；刪掉儲存桶的 `proof-log/`；鏡像跑一輪；寫入新的一筆；過兩個台灣午夜，舊的物件的 alarm 各響一次。它確認每一步之後這裡寫的狀態，被換掉的物件寫了一行 `proof_log_object_replaced`、沒有設 alarm，和兩個午夜之後儲存桶裡只有新的證明紀錄的檔、沒有 `fingerprint_file_differs`。第二項是晚了才清儲存桶的情況：午夜時不公布、寫一行 `fingerprint_file_differs`、舊的證明紀錄的檔原樣留著，清掉之後的下一次 alarm 就公布。儀表板上的那兩個動作（選目錄、刪除）本機做不到，用測試的工具刪檔代替。

## 部署之後不插卡的檢查

```sh
node --experimental-strip-types test/site-check.ts
node --experimental-strip-types test/site-check.ts https://test.iamreal.tw https://test-data.iamreal.tw   # 同上，寫明兩個網址
node --experimental-strip-types test/site-check.ts http://localhost:8080 http://localhost:8080             # pnpm local 的本機 Worker
```

兩個網址同一個來源時，當成 `pnpm local` 的本機 Worker（[在本機用真卡片過卡](#在本機用真卡片過卡)；`pnpm local` 啟動時自己跑一次）：不看資料網域的 CORS（頁面從自己的網域讀），也不看每天的公布（本機的證明紀錄只在指令開著跨過午夜時公布），其他各項照樣。

[`test/site-check.ts`](test/site-check.ts) 對部署好的測試網站和它的資料網域只送 `GET`，每檢查一樣印一行（`ok` 或 `FAIL`），有一項不過結束碼是 1。不用卡片、不開瀏覽器、不用權杖，不會對內政部的元件送任何請求，可以隨時重跑。它檢查：

- Worker 產生的每一種頁面（首頁、島民證明的「找不到」、查詢頁、「所有島民證明」頁、常見問題、如何驗證證明紀錄、如何檢查島民證明、用電腦和讀卡機要準備什麼、隱私權說明、掛上去、「找不到這一頁」）：狀態碼、[頁面送的標頭](#頁面送的標頭)的每一項、不設 cookie、頁面上有測試的證明紀錄的標示和 `noindex`，標示旁的日期是這個 checkout 的 `wrangler.jsonc` 寫的 `TEST_PROOF_LOG_CLEARED_ON`。島民證明用範例的短編號 `7K2Q9FM4XD`，要回 `404`
- 沒有一頁有不是自己網站的 script：Worker 產生的頁面和 `/proof` 都看。頁面裡每一個 `<script>` 都要有 `src`、而且指到自己網站的路徑；別的網域的、寫在頁面裡的都不過（這個程式庫的頁面沒有寫在頁面裡的 script）
- 每個請求都照瀏覽器的送法：頁面帶 `Accept: text/html`，其餘帶 `Accept: */*`。Worker 和訪客之間的東西（Cloudflare 的功能）可能只在這種請求上改頁面：2026-11-21 就是這樣，不帶這個標頭的 `curl` 看不到被加進去的 script
- 樣式表、複製按鈕的程式、圖示、字型、連結預覽圖（也用頁面上帶雜湊的網址問一次）、過卡的頁面 `/proof` 在不在，和它們帶的 `noindex`、`nosniff`；說明頁的舊網址 `/proof/help.html` 是 `301` 到 `/prepare`
- `GET /api/v1/config`、`GET /api/v1/fingerprint` 的狀態碼和標頭；`config` 是測試的證明紀錄的平台表，`crl_max_age_days` 是 3
- 資料網域的 `crl/index.jsonl`：兩把發證金鑰各有一份可用的清冊，清冊日期不早於今天（台灣日期）往前 3 天
- 資料網域的 `proof-log/fingerprints.jsonl` 最後一行就是 `GET /api/v1/fingerprint` 回的那一行；證明紀錄還沒公布過時（沒有檔），介面回的日期要是 `null`
- 證明紀錄每天有在公布：`GET /api/v1/fingerprint` 回的日期是今天或昨天（台灣日期）。公布在台灣午夜之後 alarm 響的時候做，所以午夜剛過、還沒公布時最後一行是昨天的，照樣過；要到整整一天沒有公布才不過。`paused` 的證明紀錄不公布，隔一天起這一項不過，那是對的。日期是 `null`（還沒公布過）只在今天不晚於 `wrangler.jsonc` 的上次清空日期加 2 天時算過：清空當天物件第一次啟動，隔天午夜公布第一行；部署剛好壓在午夜前、物件隔天才第一次啟動的話再晚一天。過了這兩天還是 `null`，就是新的物件沒有在公布（啟動時就是 `paused`，或把自己當成被換掉的），不過
- 資料網域的 CORS：帶 `Origin: https://test.iamreal.tw` 和帶 `Origin: https://example.com` 各問一次 `crl/index.jsonl`，回應的 `Access-Control-Allow-Origin` 都是 `*`。過卡的頁面在瀏覽器裡下載清冊存檔、別的網站的頁面讀公開的檔，靠的是這個（ADR-0027）

[`test/site-check.test.ts`](test/site-check.test.ts) 在本機的 Worker 上跑同一段檢查：照部署的樣子全過（隔天、午夜的 alarm 還沒響時也過）；下面每一樣各自只讓它的那一行不過：清冊舊於 3 天、少一把發證金鑰的清冊；一頁的狀態碼不對、少一個標頭、設了 cookie、頁面裡沒有 `noindex`、標示旁的日期不對；沒有過卡的頁面、樣式表的 `Cache-Control` 不對；頁面在送給瀏覽器的路上被加了別的網域的 script 或寫在頁面裡的 script；`config` 的平台表不是測試的證明紀錄的、`crl_max_age_days` 不是 3、回應可以被快取；指紋檔最後一行和介面回的不同、介面說公布過卻沒有指紋檔；最後一行的日期比昨天早、清空超過兩天還沒公布過；過卡的頁面被加了 script、不在，說明頁的舊網址還回 `200`；資料網域不讓測試網站讀、或只讓測試網站讀。資料網域在測試裡是儲存桶的模擬加上維護者設的那條 CORS 規則。`local` 時少那兩行，資料網域沒有 CORS 的標頭、清空很久還沒公布過也全過，清冊太舊照樣不過。

**它只送 `GET`，所以回答不了「現在能不能過卡」。** 證明紀錄 `paused`（存著的規則版本和程式的不同）時、清空之後新的物件還不知道清冊時（送出回 `503` `crl_stale`），每個 `GET` 的回答都和平常一樣，這支程式照樣全過。要知道證明紀錄收不收過卡，送一次 `POST /api/v1/challenges`（[清空測試的證明紀錄](#清空測試的證明紀錄)第 5 步有每一種回應的意思）；那是寫入的請求，不在這支程式裡。

**它不開瀏覽器，所以過卡的頁面只看在不在。** 頁面在瀏覽器裡的那一半（標頭、跨來源隔離、證明引擎啟動、沒有違反 CSP、沒有連到別的網域，開到第一個畫面為止、不按「讀取卡片」）是 `web/` 的 [`test/e2e/smoke.ts`](../web/test/e2e/smoke.ts)（`web/README.md`）；它對線上跑的結果在 [Static Assets](#static-assets)「Cloudflare 上還沒確認的」。

**2026-11-21 對 `main` 的 `1400e11` 部署出去的版本**：21 項過 20 項。不過的是「沒有一頁有不是自己網站的 script」，十個頁面都列在那一行：Cloudflare 在每一個 HTML 頁面加了一個別的網域的 script（[Static Assets](#static-assets)「Cloudflare 上看過的」最後一段），維護者當天關掉（[#240](https://github.com/iamreal-tw/iamreal/issues/240)）之後重跑，21 項全過。改成照瀏覽器的送法之後，其他各項的結果沒有變。

## 上線前的量測

[#52](https://github.com/iamreal-tw/iamreal/issues/52) 要量的數字，連同 [#196](https://github.com/iamreal-tw/iamreal/issues/196) 的十萬張卡片。分成四種：不用維護者就量得到的（這一節第一段，量了）、維護者用真卡片過卡時看的、要臨時的 Worker 和負載的、滿 32 天後看的；加上 Threads 的 app 送什麼標頭。已經量過、不再量的：從 Cloudflare 抓得到內政部的兩個清冊網址（[從 Cloudflare 抓得到內政部的兩個清冊網址](#從-cloudflare-抓得到內政部的兩個清冊網址)）、清冊鏡像一輪的 CPU 時間和記憶體（[Cloudflare 上第一次建樹](#cloudflare-上第一次建樹)）、Rate Limiting binding 的計數器每台機器各一份（[#466](https://github.com/iamreal-tw/iamreal/issues/466)）。

### 不用維護者就量得到的

2026-11-27 量的，時間都是 UTC。

**公開的資料**（01:16 從 `test-data.iamreal.tw` 下載；那時測試的證明紀錄有 2 筆、1 張卡片）：

| | 大小 | 推到更多的時候 |
|---|---|---|
| 紀錄檔的一行（`proof-log/0000000000000000.jsonl`，2 行 39,918 個位元組） | 19,959 個位元組。`proof` 一個欄位是 19,544 個字元（base64，14,658 個位元組），其他欄位合起來約 400 | 一檔 1,000 筆約 20 MB；十萬筆的證明紀錄約 2 GB |
| 卡片狀態檔的一行（`proof-log/card-state/2026-11-27.jsonl`） | 302 個位元組，一個 Threads 名額 | 十萬張約 30 MB。本機量的 20 萬張是 68.7 MB（三張有一張多一個名額，[每天換日公布證明紀錄](#每天換日公布證明紀錄)「大小的上限」），對得上 |

**一筆連線紀錄的物件**（照 `src/connection-log.ts` 的格式算，請求編號 16 個十六進位數字）：成功的約 190 個位元組（IPv4，帶過卡裝置編號）、約 215（IPv6），沒帶過卡裝置編號少 30；沒成功的多一份內文，一次送出的內文約 20 KB，最多 64 KiB。Cloudflare 上實際的大小在下面「維護者用真卡片過卡時看的」第 8 步看。

**Cloudflare 文件寫的上限**（2026-11-27 讀的）：

- 一個 Durable Object：「An individual Object has a soft limit of 1,000 requests per second.」；SQLite 的物件「Storage per Durable Object | 10 GB」；一列「Maximum string, `BLOB` or table row size | 8 MB」（[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)）
- R2：「Maximum concurrent writes to the same object name (key) | 1 per second」（[R2 limits](https://developers.cloudflare.com/r2/platform/limits/)）；不同的鍵沒有寫每秒的上限
- 照這些推的（還沒量，量了換掉）：一筆紀錄只在物件裡留到搬檔（最多約 2,000 筆、40 MB），長期留在物件裡的是卡片狀態表和衍生表，一張卡片幾百個位元組到 1 KB 上下，千萬張以下碰不到 10 GB。每秒 1,000 個請求是頁面的讀取和寫入**合起來**的軟上限，做的事越多越低（ADR-0026），實際的數字要負載才量得到

**往返的時間從開發用的電腦量不準**：那台電腦送的請求進的是一個不在台灣附近的 Cloudflare 機房（回應的 `cf-ray` 結尾），三種請求（`/faq`、`/`、`/api/v1/fingerprint`）各 20 次，TLS 之後到第一個位元組的中位數都在 154 到 165 ms 之間，分不出問不問 Durable Object。負載要從進台灣附近機房的網路送，先看 `cf-ray`。

**連線紀錄在 Cloudflare 上寫得進去**：01:23 送了一筆題目是後端發的、證明是隨機位元組的送出（帳號是 `test-example` 的 `alice`，匿名編號是 `spec/vectors/` 裡的那一個），回 `400` `proof`，往返 703 ms。這一筆被算了一次，照規則有一筆連線紀錄；裡面的 IP 是送出的那台電腦的，31 天後由規則刪掉。02:00 的排程之後 `connection-log/oldest.json` 從 `{"checked":"2026-11-27T01:00:13.139Z","oldest":null}` 變成 `{"checked":"2026-11-27T02:00:13.158Z","oldest":"2026-11-27"}`：Cloudflare 上連線紀錄寫得進去、排程列得出來，這是第一次看到。

### 維護者用真卡片過卡時看的

[#177](https://github.com/iamreal-tw/iamreal/issues/177) 過卡的那一天一起看。**後端不為這個加量測的紀錄**：Worker 裡讀不到自己用了多少 CPU 時間，`Date.now()` 在計算時不走（[排程做什麼](#排程做什麼)），驗證的時間從裡面量不到；寫入動到幾列在物件裡數得到（cursor 的 `rowsWritten`），但寫入那段程式分在 `src/proof-log.ts`、`src/card-table.ts`、`src/views.ts`，要每一處都包，換來的數字儀表板本來就有。

過卡之前：

1. 挑一個不在整點前後 5 分鐘的時間：每小時 00 分的排程會讓 CPU 的圖多一個大的
2. 打開 Workers & Pages → `iamreal-test` → Logs → Live（即時紀錄，不保存；[Real-time logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)）
3. 記下開始的時間，到分鐘

過卡時：

4. 每一次送出，記下從按下送出到看到完成大約幾秒，和即時紀錄裡那一行 `POST /api/v1/records` 的時間（點開那一行，有 CPU 時間、牆上時間的話一起記）

過卡之後馬上：

5. **驗一筆證明的 CPU 時間**：Workers & Pages → `iamreal-test` → Metrics，時間範圍縮到過卡的那幾分鐘，看「CPU Time per execution」的 P999：那幾分鐘裡最重的就是送出那一筆，頁面、`config`、使用統計都在 1 ms 上下。本機約 15 ms（[量到的](#量到的)）。第 4 步記到每一行的 CPU 時間的話，以那個為準
6. **寫入一筆要多久**：同一頁的「Wall time per execution」P999；Durable Objects → 證明紀錄的那個 namespace → Metrics 有牆上時間或 CPU 時間的話也記。看有沒有比其他送出久很多的一筆（停頓）
7. **每筆寫入動到幾列**：同一個 namespace 的 Metrics，看過卡那一小時的 rows written、rows read（SQLite 計費用的數字）。那一小時物件做的事是發題目、計次、寫入、alarm 刪過期的題目；寫入的交易寫 `records`、`cards` 各 1 列，`proof_log` 更新 2 次，衍生表的列，`challenges` 1 列，加上它們的索引。儀表板上沒有這兩個數字的話，等臨時的 Worker 那一次量（下一節）
8. **一筆連線紀錄的物件多大**：R2 → `iamreal-test-logs` → Objects → `connection/<UTC 的日期>/`，列表上每一筆有大小，不用打開、不用建權杖。成功的那一筆應該約 190 個位元組；2026-11-27 那一筆約 20 KB

第 5 到 8 步的數字貼回給維護者（截圖不要有帳號名稱和 IP），寫進這一節。**每張卡片在各張表佔多少位元組不在這裡量**：測試的證明紀錄只有一兩張卡片，SQLite 一頁 4 KB，從物件的大小看不出一張卡片的幾百個位元組。灌了十萬張卡片的臨時 Worker 上量（下一節）。

### 要臨時的 Worker 和負載的

同一個 Durable Object 一秒回答幾個頁面讀取、一秒寫得了幾筆（物件那一側）、收使用統計的物件一秒收多少、從證明紀錄重建十萬筆要多久、每張卡片佔多少位元組，和 #196 的十萬張卡片換日公布，在一個臨時的 Worker 和兩個臨時的儲存桶上一次量。假卡片不進測試的證明紀錄（ADR-0028）。設定、負載的程式和維護者的步驟在 [`measure/README.md`](measure/README.md)：那個建置寫入沒有驗證過的紀錄，為什麼不違反 ADR-0028、怎麼確保它只部署成那一個臨時的 Worker，也寫在那裡。在本機的 workerd 上跑過一次小的（2,000 筆），數字只說明每一步走得通。

### 滿 32 天後看的

連線紀錄和使用統計明細的生命週期規則真的有刪：

| | 最舊的一筆 | 到期（31 天） | 文件說 24 小時內刪掉（[Object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)），最晚 |
|---|---|---|---|
| 連線紀錄 `connection/` | 2026-11-27 01:23（上面送的那一筆） | 2026-12-28 01:23 | 2026-12-29 01:23 |
| 使用統計明細 `count-events/` | 2026-11-26（2026-11-27 的 `count-events/oldest.json`） | 2026-12-27 | 2026-12-28 |

**2026-12-30 看**（台灣時間 10:00 以後）：`https://test-data.iamreal.tw/connection-log/oldest.json` 的 `oldest` 不是 `2026-11-27`、`https://test-data.iamreal.tw/count-events/oldest.json` 的不是 `2026-11-26`（是更晚的日期；之後一筆都沒有時是 `null`），兩個的 `checked` 都在一小時內。結果寫在 #52。沒看也會知道：`oldest` 比今天早超過 33 天時外部的檢查失敗（[連線紀錄](#連線紀錄)「規則有沒有在刪，從外面看得到」）。

### Threads 的 app 開連結時送的標頭

訪客頁面的使用統計收的是 `document.referrer` 的網域和瀏覽器的大類（`spec/counts.md`「Sources」「Browsers」），看不到完整的 `User-Agent` 和其他標頭（例如 `X-Requested-With`，有的 app 裡的瀏覽器會帶）。完整的標頭只在即時紀錄看得到，不保存。[#275](https://github.com/iamreal-tw/iamreal/issues/275) 要照看到的定來源的分類。維護者用手機，iOS、Android 各做一次：

1. 電腦上打開即時紀錄（上面第 2 步）。點開一行看不到請求的標頭的話，改在自己的電腦跑 `wrangler tail --env test --format json`，用部署測試網站的那把權杖：它印的每個請求有 `event.request.headers`，裡面有 IP，不要貼出去
2. 在 Threads 發一則只有自己看得到的貼文，或私訊給自己，內容是 `https://test.iamreal.tw/faq`（每一種訪客頁面都跑 Worker；這一頁不問證明紀錄）
3. 貼出去之後，即時紀錄裡如果先出現一個不是自己點的 `GET /faq`（抓連結預覽的程式），記下它的 `User-Agent`：它不是訪客，分來源時要認得它
4. 在手機的 Threads app 裡點那個連結。記下那一行 `GET /faq` 的 `Referer`、`User-Agent`，和有沒有 `X-Requested-With`
5. 在 app 裡選「用瀏覽器開啟」再開一次，記下同樣三樣：分得出 app 裡的瀏覽器和外面的瀏覽器

三種請求各自的這三樣原文（不含 IP、`CF-Connecting-IP`、cookie）貼在 #52。

## 管理後台

管理後台是維護者看回饋、標記處理狀態的地方（ADR-0041「管理後台」，[#612](https://github.com/iamreal-tw/iamreal/issues/612)）。程式在 [`src/admin/`](src/admin)，測試在 [`test/admin.test.ts`](test/admin.test.ts)。能進入管理後台的身分有兩種：維護者用一次性密碼登入，維護者電腦上的 AI 用 service token 進入（[AI 用 service token 進來](#ai-用-service-token-進來)，[#614](https://github.com/iamreal-tw/iamreal/issues/614)）；AI 能做的事比維護者少。它現在管回饋、卡面和停止、恢復收過卡，首頁是總覽（[#931](https://github.com/iamreal-tw/iamreal/issues/931)）。Cloudflare 上先設好的項目和施工前查清楚的事，寫在下面從[Cloudflare 上設了什麼](#cloudflare-上設了什麼)起的幾節（[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。

### 外框

每一頁都在同一個外框裡（[`src/admin/frame.ts`](src/admin/frame.ts)，[#932](https://github.com/iamreal-tw/iamreal/issues/932)）：側欄和內容。「找不到」和操作被拒絕的頁也是。視窗窄於 760 像素時，側欄變成頁面上方的一排，放不下時那一排自己左右捲。側欄標出現在這一頁屬於哪一項，依路徑決定。六項是：

| 項目 | 連到 | 帶的東西 |
|---|---|---|
| 總覽 | `/admin/` | |
| 回饋 | `/admin/feedback` | 「新的」有幾份；沒有時不顯示 |
| 審核 | 設計師後台自己網域上的 `/admin/`（測試網站是 `https://test-studio.iamreal.tw/admin/`；ADR-0043「審核頁」） | 還沒有數字（[#937](https://github.com/iamreal-tw/iamreal/issues/937)） |
| 卡面 | `/admin/faces` | |
| 分類和排列 | `/admin/face-settings` | |
| 過卡 | `/admin/card-proofs` | 管理後台的開關或設定值停止收過卡時，寫「停止中」 |

「審核」只是一個連結：審核頁在另一個 Worker、另一個 Access 應用程式後面，這個 Worker 不向它要任何東西，也讀不到那裡的資料（`studio/README.md`「審核頁」）。

每一頁都要列一次回饋的前綴、問一次開關的物件，才寫得出側欄上的兩樣。其中一樣讀不到時，那一項寫「讀不到」，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"feedback_list",…}` 或 `"where":"card_proofs_switch"`，頁面照常，總覽也是：儲存桶壞掉時，維護者仍然停得了收過卡。回饋的清單和單一份回饋讀不到時回 `500`，也是同一個外框裡的一頁。

總覽（`GET /admin/`）有四格和一張表。四格是新的回饋幾份、待審的作品、待核准的註冊（這兩格先只連到審核頁），和收過卡是照常還是停止。停止時那一格是紅色，寫出理由：管理後台的開關停止時，寫維護者當時寫的那一句，它和開關的狀態一起存在 Durable Object 裡；從設定值停止的沒有理由，寫明是設定值。開關如果是在 #932 部署之前停止的，物件裡沒有理由，那一格請人看公開檔的最後一行。表列出「新的」和「待處理」的回饋，「新的」全部在前、「待處理」在後，各自最近收到的在前，最多 50 份；超過時下面有連到清單的連結。每一列和清單的相同（[清單和單一則](#清單和單一則)），只是沒有勾選框。

### 清單和單一則

維護者在清單和總覽上直接處理回饋（[#933](https://github.com/iamreal-tw/iamreal/issues/933)）。

- **每一列**：處理狀態、內文的前 80 個字、收到的時間、客戶端、截圖幾張、有沒有留 email（地址只在單一則的頁面）、issue 編號、已回覆、還有幾天刪除
- **標狀態**：每一列有「不處理」「待處理」「處理完」三個按鈕，現在的狀態那一個按不下去。按了只改狀態，issue 編號和已回覆照原樣；回到原來的篩選和那一頁，從總覽標的回到總覽，上面寫剛才標了幾份
- **勾選多份**：清單的每一列有一個勾選框，「把勾選的標成不處理」一次全部標。一次最多 50 份，就是清單的一頁。已經不在的跳過，其餘照做，回到清單時寫幾份標了、幾份找不到
- **單一則**：從哪個篩選（或總覽）點進來，網址就帶著它（`?show=`），「上一則」「下一則」照那裡的順序。存下處理狀態之後到下一則，沒有下一則就回到那個篩選。順序寫在 [`src/admin/views.ts`](src/admin/views.ts)
- **名稱**：單一則的頁面寫出這一份的名稱，點一下全選，複製給電腦上的 AI。全選是樣式表的 `user-select: all`，頁面上沒有程式

管理後台的頁面上，時間都是台灣時間，頁面上寫明（[`src/admin/time.ts`](src/admin/time.ts)）。回饋的名稱、路徑、公開檔和給 AI 的 JSON 照舊是 UTC。

### 網域和登入

- **網域**：測試網站的管理後台在 `test-admin.iamreal.tw`，寫在 `wrangler.jsonc` 的 `vars.ADMIN.host`。請求的主機是它時，Worker 在看路徑之前就把請求交給 `src/admin/`，`/api/` 也一樣：Worker 在這個網域上只回答管理後台。Static Assets 的檔案（`wrangler.jsonc` 的 `run_worker_first` 排除的那些：`/pages.css`、`/fonts/…`、`/proof` 等）在這個網域上照樣由 Cloudflare 直接送、不跑 Worker，前面只有 Access 擋著，和 [app 網域](#照主機分流)的情形相同。所以 `site/_headers` 有一條只套用在這個網域的規則（`https://test-admin.iamreal.tw/*`，`src/headers.ts` 的 `ADMIN_SITE_FILE_HEADERS`）：這些檔案在這裡多帶一個 `Content-Security-Policy: sandbox`；檔案原本帶的 `Content-Security-Policy` 和這個 `sandbox`，瀏覽器會同時套用。在這個網域上打開過卡頁面這類帶程式的頁面時，頁面裡的程式不會執行，頁面的來源也不是管理後台的來源。所以在管理後台的網域上，Worker 和 Static Assets 送出的頁面都不執行程式，這些頁面不能借用維護者的登入讀取回饋或執行管理後台的操作；Cloudflare 自己的 `/cdn-cgi/` 頁面和瀏覽器的擴充功能不在這個範圍內。這條規則的效果是在本機的 workerd 裡看到的（`test/admin.test.ts`）；Cloudflare 上還沒看過，第一次部署後要看（[部署後的確認](#部署後的確認)）。部署前的檢查（`scripts/deploy-build-checks.ts` 的 `checkAdmins`）核對 `vars.ADMIN.host` 是 `src/headers.ts` 的 `ADMIN_HOSTS`，也就是這條規則寫的網域。其他網域（`test.iamreal.tw`、app 網域、本機的 `localhost`）上，`/admin` 和 `/admin/` 底下的每一條路徑都回 `404`，帶維護者的 JWT 也一樣；`/` 照舊是那個網域自己的頁面。
- **登入**：Cloudflare Access 擋在前面，維護者用 email 收一次性密碼登入，AI 帶上 service token 的兩個標頭通過驗證（下面[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過之後，以 `Cf-Access-Jwt-Assertion` 標頭把 JWT 傳給 Worker；AI 的請求是不是也這樣，要部署 #614 之後才看得到（[AI 用 service token 進來](#ai-用-service-token-進來)「部署後的確認」）。
- **Worker 自己再驗一次 JWT**（[`src/access-jwt.ts`](src/access-jwt.ts)，由 [`src/admin/access.ts`](src/admin/access.ts) 接上這個 Worker 的時鐘和拿金鑰的方法；設計師後台的審核頁用同一個檔驗它自己的 Access 應用程式，`studio/README.md`「審核頁」；照 [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)，2026-11-29 讀的）：
  - 標頭的 `alg` 是 `RS256`，有 `kid`；簽章用團隊網域公布的、和 `kid` 對應的金鑰驗證得過
  - `iss` 是團隊網域，`aud` 含應用程式的 AUD，`exp` 在現在之後；有 `nbf` 的話，`nbf` 不在現在之後
  - JWT 屬於兩種身分之一（[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)）：維護者的 JWT 有 `email` 和 `sub`，兩者都不是空的，而且沒有 `common_name`；AI 的 JWT 有不是空的 `common_name`（service token 的 Client ID），`sub` 是空字串，而且沒有 `email`。兩種都不是，或同時帶有兩種身分的欄位時，都回 `403`
- **金鑰不寫在程式裡**：Worker 從 `<團隊網域>/cdn-cgi/access/certs` 讀，照 `kid` 找出對應的金鑰；讀到的金鑰保存在記憶體裡一小時。JWT 的 `kid` 不在記憶體裡的金鑰之中時重讀一次，但一分鐘內最多重讀一次：亂填 `kid` 的請求不能讓 Worker 每次都向團隊網域重讀金鑰。重讀失敗時沿用記憶體裡的金鑰，但從讀到起最多沿用一天，超過一天就當作一把都沒有；一把都沒有時回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"access_keys",…}`。
- **團隊網域和 AUD 寫在設定裡**：`vars.ADMIN.team_domain`、`vars.ADMIN.aud`，值見下面[設定 `ADMIN` 裡的團隊網域和 AUD](#設定-admin-裡的團隊網域和-aud)。團隊網域只能是 `https://<名稱>.cloudflareaccess.com` 這種形式。設定格式不對時，管理後台的每個請求回 `500`，即時的輸出寫一行 `{"event":"internal_error","page":"admin","where":"settings"}`；網站照常。

### 每個請求怎麼檢查

Worker 收到的每個請求，不論路徑是什麼，都照這個順序檢查：

1. 設定 `ADMIN` 的格式對，否則回 `500`
2. JWT 驗證得過，是維護者或 AI 的，否則回 `403`
3. 方法和路徑在下面的表上，否則回 `404`
4. 請求的身分列在表上這一條的「誰可以」裡，否則回 `403`
5. 會改動資料的動作（表上的 `POST`），Worker 不接受別的網站送來的請求，回 `403`：瀏覽器送了 `Sec-Fetch-Site` 的話要是 `same-origin`，送了 `Origin` 的話要是請求自己的來源（主機就是管理後台的網域），帶 `Origin: null` 的請求也不接受。維護者的請求兩個標頭都沒帶時，Worker 也不接受：別的網站不能借維護者瀏覽器裡的登入替他按按鈕。這兩個標頭由送出請求的一方填寫，這道檢查擋的是別的網站讓瀏覽器送出的請求；手上有維護者 `CF_Authorization` cookie 的命令列程式自己填上管理後台的 `Origin`，Worker 一樣接受。AI 的請求兩個標頭都沒帶時，Worker 接受，理由見[為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin](#為什麼-ai-的請求可以不帶-sec-fetch-site-和-origin)。`test/admin.test.ts` 自己填這兩個標頭送出請求；瀏覽器自己填這兩個標頭時 Worker 是否接受，由 `web/` 的 `pnpm test:worker` 在無頭的 Chrome 裡按「存下」和「刪除」檢查（[`web/test/worker-admin.ts`](../web/test/worker-admin.ts)）。

Worker 不替管理後台的請求寫連線紀錄，管理後台的頁面不送使用統計，這些請求也不計入 Worker 裡照 IP 的上限：前面有 Access，Worker 只回答驗得過的維護者和 AI。整個 zone 的 WAF 限流規則照樣算（[維護者的說明](#維護者的說明)）。

### 路徑

[`src/admin/routes.ts`](src/admin/routes.ts) 的 `ADMIN_ROUTES` 是唯一的一張表，Worker 只照它回答；每一條標了誰可以用（`who`），回答在 [`src/admin/index.ts`](src/admin/index.ts) 的 `ANSWERS`，一條一個。測試照這張表逐條檢查：沒有有效的 JWT、送到其他網域時都被拒絕，會改動資料的路徑從別的網站送來時也被拒絕，AI 不能用的路徑由 AI 送出時也被拒絕。表上多一條、測試沒有跟著列，測試就失敗。

下表的「回什麼」是給維護者的回答。對維護者，`404`、`400`、`403`（別的網站送來的表單）、`500` 也是一頁，在同一個外框裡，寫出了什麼事；JWT 驗不過的 `403` 和設定不對的 `500` 還不知道是誰，是一行文字。AI 收到的回答見[AI 用 service token 進來](#ai-用-service-token-進來)。

| 方法和路徑 | 誰可以 | 回什麼 |
|---|---|---|
| `GET /` | 維護者、AI | `303`，轉到 `/admin/` |
| `GET /admin/` | 維護者、AI | 總覽（[外框](#外框)）。回饋的清單原本在這裡：帶 `?show=` 或 `?after=` 的網址 `303` 轉到 `/admin/feedback`，帶同樣的參數。AI 一律轉到 `/admin/feedback`：總覽是給人看的一頁，AI 讀的是清單 |
| `GET /admin/admin.css` | 維護者、AI | 管理後台的樣式表 |
| `GET /admin/feedback` | 維護者、AI | 回饋的清單。預設列「新的」和「待處理」（`open`），`?show=` 換篩選：`open`、`new`、`pending`、`wontfix`、`done`、`all`。較舊的回饋排在前面，一頁 50 份，`?after=<名稱>` 是下一頁。每一列寫什麼、有哪些按鈕，見[清單和單一則](#清單和單一則)。`state`、`marked`、`missing` 是剛才標了什麼，標狀態的路徑轉回來時帶的 |
| `GET /admin/feedback/<名稱>` | 維護者、AI | 一份回饋：內文、email、裝置欄位、截圖、處理狀態，改處理狀態的表單，提早刪除的按鈕；寫明哪一天刪除、還有幾天。`?show=` 是從哪裡點進來的：清單的篩選，或總覽（`overview`）；「上一則」「下一則」照它的順序。回饋已經不在、`show` 不是其中一個時回 `404` |
| `GET /admin/feedback/<名稱>/screenshots/<n>` | 維護者 | 那一份回饋的第 `n` 張截圖（1 到 3），收到時的位元組。`Content-Type` 照物件的名稱是 `image/png` 或 `image/jpeg`，不看物件自己寫的型別；加上每個回應都有的 `X-Content-Type-Options: nosniff`，瀏覽器只會把它當成圖片。回饋或那一張不在時回 `404`。AI 無法取得截圖：截圖裡可以放人看不出來、模型讀得到的字（ADR-0041） |
| `POST /admin/feedback/<名稱>/state` | 維護者、AI | 改處理狀態：`state`（`new`、`pending`、`wontfix`、`done`）、`issues`（用逗號或空白隔開的 issue 編號，可以加 `#`，最多 20 個）、`replied`（勾了是 `yes`）；`show` 和上一頁的 `?show=` 相同。存下之後 `303` 到那裡的下一則，沒有下一則就回到那裡；格式不對回 `400`，什麼都不寫 |
| `POST /admin/feedback/<名稱>/delete` | 維護者 | 提早刪除：`confirm` 要是 `yes`（頁面上要先勾選）。刪掉回饋、它的處理狀態和截圖之後 `303` 回到清單 |
| `POST /admin/feedback/state` | 維護者、AI | 改一份或多份的處理狀態，別的都不動：`name`（一個或多個，最多 50 個）、`state`（`new`、`pending`、`wontfix`、`done`）；`show`、`after` 是從哪個篩選的哪一頁送出的，或總覽（`overview`）。不在的名稱跳過，其餘照做，`303` 回到那裡，網址帶標了幾份、幾份找不到。沒有名稱、超過 50 個、其他欄位格式不對回 `400`，什麼都不寫 |
| `GET /admin/card-proofs` | 維護者 | 過卡：管理後台的開關和設定值 `CARD_PROOFS_PAUSED` 現在的狀態、公開檔的檔名，和改管理後台開關的表單（[管理後台的開關和公開檔](#管理後台的開關和公開檔)）。AI 不能停止、恢復收過卡（ADR-0041 的權限表），這一頁也只給維護者 |
| `POST /admin/card-proofs/pause` | 維護者 | 停止收過卡：`reason`（1 到 200 個字元，不能只有空白）。先在公開檔加一行，再改開關，`303` 回到開關的頁面；理由不對回 `400`、已經停止回 `409`，這兩種都不寫公開檔、不改開關；公開檔寫不進去回 `503`，開關不改（寫入逾時的情形見[管理後台的開關和公開檔](#管理後台的開關和公開檔)） |
| `POST /admin/card-proofs/resume` | 維護者 | 恢復收過卡：和上一條相同，方向相反；已經是照常收過卡的時候回 `409` |
| `GET /admin/faces` | 維護者 | 卡面的清單（[卡面的清單](#卡面的清單)）：上架過的每一張，寫名稱、代號、上架中或已下架、屬於哪些分類、設計師和系列，和上架時填的其他欄位；上架中的有到確認頁的「下架」，已下架的有「重新上架」。卡面的每一條路徑都只給維護者，AI 不能上架、下架或改設定 |
| `GET /admin/faces/list` | 維護者 | 上架一張卡面的表單。分成「上架後還能改」（只有分類）和「上架後不能改」（其他每一項和圖檔）兩段。授權預設選「只供島民證明使用」，選了別的，頁面再提醒一次上架後不能改 |
| `GET /admin/faces/<代號>/picture` | 維護者 | 那一張卡面的圖，寬 1200 像素的那一份，`image/png`。沒有這張卡面、或儲存桶裡沒有那一份時回 `404` |
| `POST /admin/faces/list` | 維護者 | 上架一張卡面（`multipart/form-data`）：`picture`（圖檔）、`code`（留空時後端產生一個）、`name`、`credit`、`credit_url`、`ink`（`light`、`dark`）、`shade`（`yes`、`no`）、`licence`（`iamreal-only`、`repository`、`face-terms`）、`political`（`yes`、`no`）、`series`（系列的代號，留空是沒有系列）、`category`（一個以上）。`designer` 固定是 `official`。檢查通過、圖存好、公開的清單檔加了一行之後 `303` 回到清單；不合格回 `400`（代號用過回 `409`，圖檔太大回 `413`，儲存桶寫不進去回 `503`），什麼都不上架，回應是同一個表單：寫出是哪一項，文字、單選、勾選的欄位留著填過的值，圖檔要重新選（瀏覽器不讓頁面預先填檔案欄位）。圖檔在表單的最後一欄，所以圖檔大到整份表單不讀完時，前面的欄位還是讀得到 |
| `GET /admin/faces/<代號>/unlist` | 維護者 | 下架前的確認（[下架和預設的卡面](#下架和預設的卡面)）：不改任何東西，頁面上的按鈕才下架。已經下架時 `303` 回到清單，沒有這張卡面回 `404` |
| `POST /admin/faces/<代號>/unlist` | 維護者 | 下架：先在公開的清單檔加一行，再改清單，`303` 回到清單。已經下架回 `409`，沒有這張卡面回 `404`，清單檔寫不進去回 `503` |
| `POST /admin/faces/<代號>/relist` | 維護者 | 重新上架一張下架的卡面，欄位和圖照原來的；回應和上一條相同，已經在架上回 `409` |
| `GET /admin/face-settings` | 維護者 | 分類和排列：分類、系列、「你的島民證明」那一排和預設的卡面，各有自己的表單 |
| `POST /admin/face-settings/series` | 維護者 | 建立一個系列，或替系列改名（[設計師和系列](#設計師和系列)）：`name`（1 到 40 個字）；`code` 留空是建立一個島民證明提供的系列（`designer` 是 `official`），代號由後端產生，已經有同名的就不再建立；帶現有系列的代號是替它改名。先在公開的清單檔加一行，再存進清單，`303` 回到「分類和排列」；名稱不對回 `400`，沒有這個系列回 `404`，清單檔寫不進去回 `503` |
| `POST /admin/face-settings/category` | 維護者 | 新增或修改一個分類：`code`、`name`（1 到 20 個字）、`position`（整數，小的在前）、`faces`（卡面的代號，照順序，用空白或逗號隔開）。`303` 回到「分類和排列」；格式不對、代號不在清單裡、會讓某一張卡面不屬於任何分類時回 `400`，不存 |
| `POST /admin/face-settings/category/remove` | 維護者 | 拿掉一個分類：`code`。回應和上一條相同 |
| `POST /admin/face-settings/row` | 維護者 | 設定「你的島民證明」那一排：`faces`（卡面的代號，照順序）。回應和上一條相同 |
| `POST /admin/face-settings/default` | 維護者 | 設定預設的卡面：`face`，一個代號；留空是程式畫的那一張。回應和上一條相同 |

`<名稱>` 是回饋的鍵去掉 `feedback/<日期>/` 和 `.json` 的部分：收到的時間和 16 位十六進位數字，例如 `2026-11-29T03:04:05Z-0123456789abcdef`。

「還有幾天刪除」從收到的時間加 90 天算：儲存桶的生命週期規則從物件建立的時間算（[回饋](#回饋)），文件寫通常在期滿後 24 小時內刪除。這要儲存桶設了 `feedback-90-days` 規則之後才成立。

**Worker 的每個回應的標頭**（`src/headers.ts` 的 `ADMIN_HEADERS`，加上每個回應都有的 `X-Content-Type-Options: nosniff`；Static Assets 的檔案不在內）：

| 標頭 | 值 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | 頁面上沒有任何程式，行內的也沒有；只載入自己網域的樣式表和圖片，不載入別的網站的資源；表單只能送回自己的網域；頁面不能被嵌進框裡 |
| `Cache-Control` | `no-store` | 任何快取都不留 |
| `Referrer-Policy` | `same-origin` | 從頁面點出去的連結（GitHub 上的 issue）無法取得這一頁的網址；管理後台自己的表單送出時，瀏覽器在 `Origin` 標頭填入管理後台的來源。設為 `no-referrer` 時，瀏覽器送出表單的 `POST` 會把 `Origin` 填成 `null`，送回同一個來源也一樣（Fetch 規格的 [append a request `Origin` header](https://fetch.spec.whatwg.org/#append-a-request-origin-header)），Worker 因此回 `403`（[#644](https://github.com/iamreal-tw/iamreal/issues/644)） |
| `Cross-Origin-Opener-Policy` | `same-origin` | 開啟這一頁的網站，和這一頁開出去的視窗，彼此拿不到對方 |
| `X-Robots-Tag` | `noindex` | 兩個網站的管理後台都不讓搜尋引擎收錄 |

**回饋的每個欄位都當文字顯示。** 內文、email、裝置欄位都是陌生人送來的，頁面用 `src/pages/html.ts` 的 `html` 跳脫每一個值，`<script>` 和其他 HTML 原樣以字元出現，不解讀 HTML 或 Markdown。頁面上的網址只有管理後台自己的路徑、設計師後台的審核頁、issue 的連結 `https://github.com/iamreal-tw/iamreal/issues/<編號>`，和卡面的署名連結（維護者上架時填的）。頁面上的字寫在 [`src/admin/`](src/admin) 的 `frame.ts`、`pages.ts`、`views.ts`（處理狀態和篩選的名稱）、`time.ts`、`faces-page.ts` 和 `arrange-page.ts`，不在 `design/copy/`：管理後台只有維護者看得到，和[維護者看數字的那一頁](#維護者看數字的那一頁)相同。

**樣式是工具用的，手機上也能用。** 樣式表在 [`src/admin/style.ts`](src/admin/style.ts)：一個畫面要放得下很多列，所以字級、行高和間距是自己的（`--tool-` 開頭的變數），比對外的頁面小；顏色只從 `design/tokens.json` 來，視窗窄於 `760px` 時換成手機的排法（`test/style-sheet.test.ts`）。要按的東西在寬的畫面高 34 像素，在手機的排法至少 44 像素。這個檔只有樣式，不碰 Worker 的執行環境和綁定，設計師後台的審核頁可以直接引用（[#937](https://github.com/iamreal-tw/iamreal/issues/937)）。字型只用系統字型，因為回饋裡可能有任何字，網站的明體只收了用到的字。「新的」和「待處理」的標籤用覆盆子紅，表示還要處理，停止收過卡也是；「不處理」和「處理完」的標籤用淺灰色的底。一份回饋的頁面用分隔線把內文、email、裝置欄位、截圖、處理狀態的表單和「提早刪除」分成幾區；「刪除」的按鈕用墨色的框，和「存下」分開，不用紅色表示警告（`design/DESIGN.md`「顏色」）。每一頁在手機寬度不會左右捲動，表單和清單每一列的按鈕按得到，處理狀態存得下來，由 `web/` 的 `pnpm test:worker` 在 375 像素寬檢查（[`web/test/worker-admin.ts`](../web/test/worker-admin.ts)）。

### AI 用 service token 進來

維護者電腦上的 AI（ADR-0041「交給 AI、回信、開票」）用 Access 的 service token `iamreal-test-admin-ai` 進入管理後台（[#614](https://github.com/iamreal-tw/iamreal/issues/614)）。AI 用的路徑和維護者的相同；清單、一份回饋和改處理狀態的回答，Worker 給 AI 的是 JSON（下面的表）。AI 能做的事比維護者少：讀回饋的清單、讀一份回饋的文字、改處理狀態，不能看截圖，也不能提早刪除回饋（ADR-0041 的權限表；每一條路徑誰可以用，見[路徑](#路徑)的表）。

**每個請求帶 service token 的兩個標頭**：`CF-Access-Client-Id` 和 `CF-Access-Client-Secret`，值保存在維護者電腦的 `.env.local`：`ADMIN_ACCESS_CLIENT_ID_TEST`、`ADMIN_ACCESS_CLIENT_SECRET_TEST`（[Cloudflare 上設了什麼](#cloudflare-上設了什麼)）。Access 驗過這兩個標頭之後，應該也以 `Cf-Access-Jwt-Assertion` 把 service token 的 JWT 傳給 Worker；這要部署之後才看得到（下面的「部署後的確認」）。兩個值不寫在命令列上（同一台電腦的 `ps` 看得到），也不用 cookie 檔保存回應裡的 `CF_Authorization` cookie（例如 `curl` 的 `-c`、`-b`）：每個請求都帶這兩個標頭就夠了。用 `curl` 時從標準輸入傳入標頭：

```sh
set -a; . ./.env.local; set +a
printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$ADMIN_ACCESS_CLIENT_ID_TEST" "$ADMIN_ACCESS_CLIENT_SECRET_TEST" \
  | curl -sS -H @- https://test-admin.iamreal.tw/admin/feedback
```

service token 的有效期限是一年，2027-11-29 之前要續期；到期或外流時怎麼做，見[service token 到期和更換](#service-token-到期和更換)。

**AI 收到的回答**：

| 方法和路徑 | 回什麼 |
|---|---|
| `GET /admin/` | `303`，轉到 `/admin/feedback` |
| `GET /admin/feedback` | `200`，`{"show":"open","count":2,"feedback":[…],"next":null}`。`feedback` 的每一份是 `name`、`received`（收到的時間）、`state`、`issues`、`replied`、`deleted_on`（哪一天刪除，UTC 的日期）、`days_left`（還有幾天刪除）；`count` 是這個篩選底下的份數，`next` 是下一頁的路徑，沒有下一頁時是 `null`。`?show=`、`?after=` 和維護者的清單相同。清單裡沒有內文：AI 一次只讀一份回饋（ADR-0041），讀清單時不會讀進每一份的內容 |
| `GET /admin/feedback/<名稱>` | `200`，一份回饋：`name`、`received`、`message`（內文）、`email`（沒有填時是 `null`）、`device`（裝置欄位）、`state`、`issues`、`replied`、`deleted_on`、`days_left`，和 `screenshots`：有幾張截圖（數字）。每個字串都只留可見的字元，和維護者在頁面上看到的是同一串字 |
| `GET /admin/feedback/<名稱>/screenshots/<n>` | `403`，不論那一張在不在 |
| `POST /admin/feedback/<名稱>/state` | 欄位和維護者的表單相同，以 `application/x-www-form-urlencoded` 送出（例如 `curl --data-urlencode state=pending --data-urlencode issues=12`）。存下之後回 `200`，`{"name":…,"state":"pending","issues":[12],"replied":false}`；格式不對時回 `400`，`{"error":"form"}`（不是表單，或超過 4,096 位元組）、`"state"`、`"issues"` 或 `"replied"`（哪一個欄位不對），什麼都不寫 |
| `POST /admin/feedback/state` | `name` 和 `state` 和維護者的相同（多個 `name` 就重複送）。回 `200`，`{"state":"wontfix","marked":[…],"not_found":[…]}`：標了哪幾份、哪幾份不在；格式不對時回 `400`，`{"error":"form"}`、`"name"`（沒有名稱，或超過 50 個）或 `"state"`，什麼都不寫 |
| `POST /admin/feedback/<名稱>/delete` | `403` |

`GET /` 和 `GET /admin/admin.css` 的回答和維護者收到的相同。JWT 驗不過、AI 不能用的路徑回 `403`，不在表上的路徑、已經不在的回饋回 `404`，回應是一行文字。Worker 不設 cookie；`CF_Authorization` 是 Access 設的。

#### 為什麼 AI 的請求可以不帶 Sec-Fetch-Site 和 Origin

Worker 在會改動資料的路徑檢查 `Sec-Fetch-Site` 和 `Origin`（[每個請求怎麼檢查](#每個請求怎麼檢查)第 5 點），擋的是別的網站借維護者瀏覽器裡的登入替他按按鈕：維護者登入之後，瀏覽器保存 Access 設的 `CF_Authorization` cookie；別的網站讓這個瀏覽器送出表單時，瀏覽器帶不帶這個 cookie，要看 Access 給它設的 `SameSite` 屬性，[Cloudflare 上設了什麼](#cloudflare-上設了什麼)沒有記錄。Worker 的這道檢查不靠這個屬性，當作瀏覽器會帶上、Access 照它放行。命令列送出的請求不帶 `Sec-Fetch-Site`、`Origin`，照維護者的檢查會回 `403`，所以 AI 的請求兩個都沒帶時，Worker 接受。這樣放寬，別的網站仍然借不到維護者的登入：

- **AI 的用法是每個請求自己帶 service token 的兩個標頭，不保存 cookie。** 這是用法，不是 Worker 擋下的：Worker 只看 Access 傳來的 JWT，不看 JWT 是用這兩個標頭還是用 cookie 換來的（cookie 的情形見下一點）。別的網站沒有 service token 的 Secret，做不出這兩個標頭。瀏覽器要跨站送出帶自訂標頭的請求時，會先送出 CORS 的預檢請求；預檢到得了 Worker 時，Worker 回 `403` 或 `404`（`OPTIONS` 不在[路徑](#路徑)的表上），不帶任何 `Access-Control-*` 標頭，預檢通不過，Access 應用程式的 CORS 設定則沒有記錄在[Cloudflare 上設了什麼](#cloudflare-上設了什麼)。就算預檢過了，別的網站還是沒有 Secret。
- **Access 驗過 service token 之後也會設 `CF_Authorization` cookie**（[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)），裡面是 AI 的 JWT。只要這個 cookie 不在任何瀏覽器裡，就沒有可以借用的登入：AI 從命令列送出請求，不保存 cookie（上面的用法）。萬一這個 cookie 進了瀏覽器（例如有人用瀏覽器的擴充功能帶 service token 的標頭），別的網站讓瀏覽器送出的表單照樣會帶上 `Sec-Fetch-Site: cross-site` 或別的網站的 `Origin`，Worker 一樣回 `403`。只有 `Sec-Fetch-Site` 和 `Origin` 都不送出的瀏覽器，Worker 擋不住；而那時借得到的也只有 AI 能做的事。
- **維護者的請求照舊要帶 `Sec-Fetch-Site` 或 `Origin`，而且值要表示請求來自管理後台自己。** Worker 照 Access 傳來的 JWT 分辨身分，不看請求帶不帶 `Sec-Fetch-Site`、`Origin` 或 service token 的標頭：別的網站讓維護者的瀏覽器送出的請求，帶的是維護者的 cookie，Access 傳給 Worker 的是維護者的 JWT，照維護者的檢查回 `403`。

`test/admin.test.ts` 涵蓋下面三種情形：AI 的請求兩個標頭都沒帶時接受，帶了指向別的網站的標頭時拒絕；維護者的請求兩個標頭都沒帶時拒絕。

**部署後的確認**：維護者在自己的終端機帶 service token 對 `https://test-admin.iamreal.tw/admin/feedback` 讀清單，Worker 應回 `200` 和 JSON；讀一份回饋、改它的處理狀態也一樣，取得截圖、提早刪除則回 `403`。這一步同時核對 Access 傳給 Worker 的 JWT 照[service token 和一般登入在 JWT 裡怎麼分](#service-token-和一般登入在-jwt-裡怎麼分)的分法認得出是 AI。維護者把看到的結果寫進這一段。

### 處理狀態存在哪裡

處理狀態和回饋存放在同一個儲存桶、同一個前綴，位於那一份回饋自己的鍵底下（[`src/admin/feedback-store.ts`](src/admin/feedback-store.ts)）：

| 鍵 | 內容 |
|---|---|
| `feedback/<日期>/<名稱>.json` | 回饋本身，收到時寫的，之後不再改寫 |
| `feedback/<日期>/<名稱>/state.json` | 處理狀態：`{"state":"pending","issues":[12,34],"replied":true}`。同樣的三個值也寫在物件的 custom metadata，產生清單時，列一次儲存桶就讀得到每一份的處理狀態 |

- **不改寫回饋本身**：生命週期規則從物件建立的時間算 90 天，改寫一次就從頭算（ADR-0041）。`test/admin.test.ts` 核對改過處理狀態之後，回饋的物件內容、ETag 和建立時間都沒變。
- **沒有處理狀態的物件**，視為「新的」、沒有 issue、沒有回覆。處理狀態裡沒有回饋的內容，也沒有自由填寫的備註（ADR-0041）。
- **提早刪除**：先刪回饋本身，再刪它底下的處理狀態。
- **回饋刪除後，處理狀態也一併刪除**：生命週期規則刪掉回饋時，比它晚寫的處理狀態還沒到期。每小時的排程在公布最舊一份回饋的日期之前，先刪掉回饋已經不在的處理狀態；不先刪的話，`feedback/oldest.json` 的日期會被留下來的處理狀態卡住。之後的截圖也存放在回饋自己的鍵底下，同樣跟著刪除。

### 加一位維護者

在 Access 的應用程式 `iamreal-test-admin`，政策 `iamreal-test-admin: maintainer` 的 Include → Emails 加入新維護者的 email（Zero Trust → Access controls → Applications）。程式不用改：Worker 認的是 Access 簽發的 JWT，不是一份 email 名單。加進名單，就是讓他看得到這個網站所有的回饋，包括 email 和內文（ADR-0041「Consequences」）。移除一位維護者時，從同一個地方刪除他的 email，並在應用程式撤銷現有的 session（Revoke existing tokens）：他已經登入的 session 在到期（一個月）之前都還有效。

### 部署後的確認

維護者用一次性密碼登入 `https://test-admin.iamreal.tw/admin/`，看得到從表單送出的回饋，改得了處理狀態。沒有登入時同一個網址被 Access 轉到登入頁（`302`）；`https://test.iamreal.tw/admin/` 回 `404`。登入之後，在同一個瀏覽器的開發者工具看 `https://test-admin.iamreal.tw/pages.css` 和 `/proof` 的回應：`Content-Security-Policy` 有檔案原本的那一個和 `sandbox` 兩個；`https://test.iamreal.tw/pages.css` 沒有 `sandbox`。看到的結果寫進這一節。

### Cloudflare 上設了什麼

下面幾項是 2026-11-29 由 agent 用 Claude in Chrome 在維護者登入的儀表板設的，service token 由維護者自己建（[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。

- **自訂網域**：`test-admin.iamreal.tw` 是 Worker `iamreal-test` 的第三個自訂網域，DNS 紀錄是新增自訂網域時自動建立的那一筆。
- **Access 的應用程式** `iamreal-test-admin`（self-hosted）：只涵蓋 `test-admin.iamreal.tw`，沒有限定路徑。登入方法只開一次性密碼，打開「Apply instant authentication」，沒登入的請求直接被導到輸入 email 的畫面。Session 的有效期限是一個月。兩條政策：
  - `iamreal-test-admin: maintainer`：Allow，Include → Emails，名單只有維護者的 Gmail
  - `iamreal-test-admin: ai`：Service Auth，Include → Service Token，只有 `iamreal-test-admin-ai`
- **Service token** `iamreal-test-admin-ai`：2026-11-29 建的，有效期限一年（ADR-0041），**2027-11-29 到期**。Client ID 和 Secret 寫在維護者電腦的 `.env.local`：`ADMIN_ACCESS_CLIENT_ID_TEST`、`ADMIN_ACCESS_CLIENT_SECRET_TEST`，不進程式庫、不貼到 issue 或 PR。Secret 只在建立時顯示一次；Client ID 在儀表板看得到，也會出現在 JWT 的 `common_name`。到期、外流時怎麼做見下面[service token 到期和更換](#service-token-到期和更換)。
- **一次性密碼的身分提供者**：這個帳號的 Zero Trust 組織之前就有一個，沒有另外加。新建的 Zero Trust 組織，Cloudflare 不會自動加上這個身分提供者（[One-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/)，2026-11-29 讀的：「OTP is no longer added automatically」）。

沒有登入時打開 `https://test-admin.iamreal.tw/`，會回 `302`，轉到團隊網域的 `/cdn-cgi/access/login/test-admin.iamreal.tw`。

### 設定 `ADMIN` 裡的團隊網域和 AUD

這兩個值寫在 `wrangler.jsonc` 的 `vars.ADMIN.team_domain`、`vars.ADMIN.aud`，不是秘密：任何人沒登入打開管理後台的網址，被轉去的登入頁就在團隊網域上，網址的 `kid` 參數就是 AUD。Worker 怎麼用它們驗 JWT，見 [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)（2026-11-29 讀的）。

| | 值 |
|---|---|
| 團隊網域（JWT 的 `iss`；簽章的金鑰在 `<團隊網域>/cdn-cgi/access/certs`） | `https://steep-sea-44e4.cloudflareaccess.com` |
| 應用程式的 AUD（JWT 的 `aud`） | `9cbff6d4482b96b8e3079763f4fd93e7c46b80a4301bd728c49239ab33c19dd7` |

### Zero Trust 的方案

儀表板的 Zero Trust → Settings → Cloudflare One plan（2026-11-29 看的）：方案是「Zero Trust Free」，`$0 / month`，50 個座位，和同一個帳號裡其他的 Access 應用程式共用。Access 和一次性密碼在這個方案上都用得到：上面的應用程式就建在這個方案上，維護者 2026-11-29 用一次性密碼登入過。文件沒有寫免費方案的人數上限：[Cloudflare One](https://developers.cloudflare.com/cloudflare-one/) 只寫「Cloudflare Zero Trust offers both Free and Paid plans」，[Account limits](https://developers.cloudflare.com/cloudflare-one/account-limits/) 的 Access 上限沒有分方案，都是 2026-11-29 讀的。

### service token 和一般登入在 JWT 裡怎麼分

2026-11-29 帶著 `iamreal-test-admin-ai` 對 `https://test-admin.iamreal.tw/` 送出一次請求：Access 放行（`200`，沒帶的是 `302`），看的是回應的 `CF_Authorization` cookie 裡的 JWT；Access 傳給 Worker 的 `Cf-Access-Jwt-Assertion` 應該是同一份。兩者是不是同一份不另外核對，要緊的是分法：部署 #614 之後，維護者帶 service token 讀清單，Worker 回 `200` 和 JSON 時，就表示 Worker 收到的 JWT 照下面的分法認得出是 AI（[AI 用 service token 進來](#ai-用-service-token-進來)「部署後的確認」）；其他欄位一樣不一樣，這一步看不出來。這次請求由維護者在自己的終端機執行，只印出欄位名稱和值的樣子，Client ID、Secret 和 JWT 本身都沒有印出來。這份 JWT 的欄位：

| 欄位 | service token 的值 |
|---|---|
| `type` | `"app"` |
| `aud` | 上面那個 AUD |
| `iss` | 上面那個團隊網域 |
| `common_name` | 等於這把 service token 的 Client ID（`CF-Access-Client-Id`） |
| `sub` | 空字串 |
| `iat`、`exp` | 相差 2,628,000 秒，等於應用程式的 session 長度（一個月） |
| `policy_id` | 字串，放行的那一條政策的編號 |
| `h_INTERNAL_DO_NOT_USE` | 字串，Cloudflare 內部用的欄位 |

這份 JWT 沒有 `email`，和 [Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)（2026-11-29 讀的）寫的相同：`common_name` 是「The Client ID of the service token」，`sub`「Contains an empty string when authentication was through a service token」；文件列的一般登入的欄位有 `email`、`sub`（使用者的編號）、`identity_nonce`、`country`，沒有 `common_name`。一般登入的 JWT 這次沒有看。

所以 Worker 驗過簽章、`iss`、`aud`、`exp` 之後，這樣分辨（`src/access-jwt.ts`）：`common_name` 不是空的、`sub` 是空字串、沒有 `email`，是 AI；有 `email`、`sub` 不是空的、沒有 `common_name`，是維護者；兩種都不是的請求就拒絕。帶 service token 取得的 cookie 也是一個月有效，和維護者登入後取得的 cookie 一樣。

### service token 到期和更換

都由維護者在儀表板做：Zero Trust → Access controls → Service credentials → Service Tokens。新的值只寫進 `.env.local`，不貼到 issue、PR 或任何對話裡。做法照 [Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)（2026-11-29 讀的）。

- **快到期時（2027-11-29 之前）**：在這把 service token 上續期（refresh）：文件寫續期照原本的期限，從續期那天重新算。文件沒寫 Client ID 和 Secret 會不會變；續期之後帶這把 service token 對 `https://test-admin.iamreal.tw/` 送出一次請求，確認還是 `200`。
- **要換 Secret 時**：輪替這把 service token（Rotate secret），把取得的新 Secret 寫進 `.env.local`；舊的 Secret 照輪替時的選擇立即失效，或在寬限期（一小時到 30 天）後失效。Client ID 不變，政策不用改。
- **確定外流時**：刪掉這把 service token；已經用它換到的 `CF_Authorization` cookie 在 session 到期前（一個月）還有效，所以同時在應用程式 `iamreal-test-admin` 撤銷現有的 session（Revoke existing tokens，維護者也要重新登入）。再建一把同名的 service token（Custom 填 8760 小時，或選「1 year」），應用程式 `iamreal-test-admin` 的政策 `iamreal-test-admin: ai` 改選新的那一把，新的值寫進 `.env.local`。取得這把 service token 的人，最多做得到 AI 做得到的事（ADR-0041 的表），刪不了回饋、停不了收過卡。

### 寄件的子網域

2026-11-29 只做了查證。2026-12-01 登記了 `notify.iamreal.tw`：儀表板列出的紀錄和下表相同，DKIM 紀錄裡的公鑰是 Cloudflare 產生的，沒有一筆在 `iamreal.tw` 本身；登記之後，這幾筆紀錄用 `dig` 都查得到。登記的步驟在[回饋](#回饋)「部署前維護者要在儀表板做的設定」（#616）。

[Domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/)（2026-11-29 讀的）寫的 DNS 紀錄，都建立在登記的網域底下的 `cf-bounce` 子網域：「Email Sending creates DNS records on a cf-bounce. subdomain of your domain」。儀表板的 Email Sending → Onboard Domain 選了 zone 之後有一欄 Subdomain（2026-11-29 看的，沒有按下一步）（「Leave blank to use the top level」）；文件的例子只寫了登記整個網域的情形，下表照它的寫法換成登記 `notify.iamreal.tw`，名稱是推算出來的，登記時以儀表板列出的名稱為準（2026-12-01 登記時列出的名稱相同）：

| 類型 | 名稱 | 內容 |
|---|---|---|
| MX | `cf-bounce.notify.iamreal.tw` | `route1.mx.cloudflare.net`、`route2…`、`route3…`，收退信用 |
| TXT（SPF） | `cf-bounce.notify.iamreal.tw` | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| TXT（DKIM） | `cf-bounce._domainkey.notify.iamreal.tw` | Cloudflare 產生的公鑰 |
| TXT（DMARC） | `_dmarc.notify.iamreal.tw` | `v=DMARC1; p=reject;`，「Cloudflare adds this record only if the domain has no DMARC record」 |

和 `iamreal.tw` 現在的紀錄（2026-11-29 用 `dig` 查的：MX `0 .`、SPF `v=spf1 -all`、`_dmarc` `v=DMARC1; p=reject;`）比較：

- **MX 不衝突**：寄件的 MX 在 `cf-bounce.notify.iamreal.tw`，`iamreal.tw` 的 null MX 不動。`iamreal.tw` 本身照舊不收信。
- **DMARC 不衝突**：新的一筆在 `_dmarc.notify.iamreal.tw`，`_dmarc.iamreal.tw` 不動。就算沒有 `_dmarc.notify.iamreal.tw` 那一筆，`iamreal.tw` 的 `p=reject` 也適用於子網域；從 `notify.iamreal.tw` 寄的信，DKIM 簽在 `notify.iamreal.tw`、退信地址在 `cf-bounce.notify.iamreal.tw`，兩個都和寄件人的網域同屬 `iamreal.tw`，照 DMARC 預設的 relaxed 對齊過得了。
- **SPF 不衝突**：`iamreal.tw` 的 `-all` 只適用於退信地址是 `iamreal.tw` 的信。
- **Email Routing 和驗證過的收件地址**（2026-11-29 留下的問題，#616 的結論在這一條最後）：收件地址在 Email Service → Email Routing → Destination Addresses 驗證（#616 查到的，[回饋](#回饋)「部署前維護者要在儀表板做的設定」第 2 步）；如果要在這個 zone 打開 Email Routing，它會在 `iamreal.tw` 加 MX，`iamreal.tw` 就不再是 null MX（同一頁 [Domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/) 寫 Email Routing 的紀錄加在「your root domain」，2026-11-29 讀的）。文件沒寫寄給驗證過的地址要不要先開 Email Routing。另外，ADR-0041 引的「只寄給驗證過的收件地址」是 Workers 免費方案的限制，這個帳號是付費方案（[維護者在 Cloudflare 和 GitHub 上設的](#維護者在-cloudflare-和-github-上設的)）。#616 用綁定的 `destination_address` 限定收件人（[回饋](#回饋)「通知信」）。Pricing 頁只把「只寄給驗證過的地址」列在免費方案；收件信箱沒有驗證時寄不寄得出去，還沒有人試過：2026-12-01 登記時，儀表板上維護者的 Gmail 已經是帳號裡驗證過的收件地址，所以沒有打開 Email Routing。

### 上線那天

正式網站照上面的設定再做一次，換成正式網站的名稱：

1. 正式的 Worker 加自訂網域 `admin.iamreal.tw`
2. Access 的應用程式 `iamreal-admin`：只涵蓋 `admin.iamreal.tw`，登入方法只開一次性密碼，名單只有維護者的 email，另一條 Service Auth 的政策只選正式的 service token。正式和測試在同一個 Zero Trust 組織裡，共用一次性密碼的身分提供者和團隊網域
3. 維護者自己建 service token `iamreal-admin-ai`，值寫進 `.env.local` 的 `ADMIN_ACCESS_CLIENT_ID`、`ADMIN_ACCESS_CLIENT_SECRET`
4. 正式環境的設定寫正式應用程式的 AUD
5. 測試的應用程式和 service token 留著：測試網站的管理後台照舊用
6. 新回饋的通知信（[回饋](#回饋)「通知信」）：正式環境加同樣的 `send_email` 綁定 `FEEDBACK_MAIL` 和設定 `FEEDBACK_NOTICE`，寄件地址用同一個子網域 `notify.iamreal.tw`（已經登記過，不用再登記）。信裡寫「正式網站」，連到 `admin.iamreal.tw`。正式環境沒有這兩項時，部署前的檢查讓它過，但正式網站不寄通知信

## 維護者在 Cloudflare 和 GitHub 上設的

部署的權杖做不到、由維護者在儀表板手動做的事（ADR-0029）。測試網站的這幾項是 2026-11-19 做的（[#58](https://github.com/iamreal-tw/iamreal/issues/58)，那裡有做的時候和原本計畫不同的地方）；之後加正式環境時照同一份做，名稱換成正式的。程式和部署靠的是右邊那一欄。

| 在哪裡 | 設了什麼 | 程式和部署靠它的地方 |
|---|---|---|
| Cloudflare 的 DNS | `iamreal.tw` 的名稱伺服器在 Cloudflare | 各個自訂網域要這個 zone 在 Cloudflare 上 |
| Cloudflare 的帳號 | Workers 的付費方案 | 驗一筆證明、建一棵樹的 CPU 時間（ADR-0023；[設定檔](#設定檔)的 `limits.cpu_ms`） |
| Workers | Worker `iamreal-test`，從 Hello World 範本建的（儀表板不能建空的）；自訂網域 `test.iamreal.tw`，app 網域 `test-app.iamreal.tw`（2026-11-28，[#528](https://github.com/iamreal-tw/iamreal/issues/528)），和管理後台的網域 `test-admin.iamreal.tw`（2026-11-29，[#611](https://github.com/iamreal-tw/iamreal/issues/611)） | 部署的權杖建不了 Worker、改不了自訂網域。`workers.dev` 的網址由 `wrangler.jsonc` 的 `workers_dev: false` 關掉 |
| R2 | 儲存桶 `iamreal-test-data`，位置 Automatic、存放等級 Standard；自訂網域 `test-data.iamreal.tw` | `wrangler.jsonc` 的 `r2_buckets`；部署不建任何資源（`--experimental-provision=false`，[第一次部署量到的](#第一次部署量到的)） |
| R2 儲存桶的 CORS | 任何來源都可以用 `GET`（Allowed Origins `*`，Allowed Methods `GET`；2026-11-30 之前只允許 `https://test.iamreal.tw`，[#664](https://github.com/iamreal-tw/iamreal/issues/664)）。**改了之後，快取裡改之前存的那幾份標頭照舊**：快取照 `Origin` 每個來源各存一份，過期時向儲存桶重新確認，檔沒變（`cf-cache-status: REVALIDATED`）就留著原本的標頭，檔換了才帶新的。2026-11-30 改完看到的：當天沒變的 `proof-log/fingerprints.jsonl`，帶 `Origin: https://example.com` 照樣沒有 `Access-Control-Allow-Origin`，帶沒問過的來源是 `*`；當天換過的 `crl/index.jsonl` 每個來源都是 `*` | 過卡的頁面從資料網域下載清冊存檔；別的網站的頁面在瀏覽器裡讀公開的檔（ADR-0027） |
| R2 儲存桶的生命週期規則 | `card-state-7-days`：前綴 `proof-log/card-state/`（[#277](https://github.com/iamreal-tw/iamreal/issues/277) 之前是改名之前的目錄），物件建立 7 天後刪除（[#185](https://github.com/iamreal-tw/iamreal/issues/185)） | 程式不刪卡片狀態檔（[每天換日公布證明紀錄](#每天換日公布證明紀錄)「部署後要維護者做的」） |
| 連線紀錄的儲存桶 `iamreal-test-logs`（[#415](https://github.com/iamreal-tw/iamreal/issues/415)） | Public Access 關著，沒有網域、沒有 CORS。生命週期規則 `connection-31-days`：前綴 `connection/`，物件建立 31 天後刪除。使用統計的明細在同一個儲存桶：規則 `count-events-31-days`，前綴 `count-events/`，31 天後刪除（2026-11-26，[#54](https://github.com/iamreal-tw/iamreal/issues/54)）；`count-totals/` 不設規則（[使用統計](#使用統計)）。回饋也在同一個儲存桶：規則 `feedback-90-days`，前綴 `feedback/`，90 天後刪除（[回饋](#回饋)，**#610 合併後由維護者設**）。不設 bucket lock | 後端存 IP 的地方，留 31 天（ADR-0022，[連線紀錄](#連線紀錄)）。規則沒有在刪時，公開的 `connection-log/oldest.json` 看得出來 |
| `test-data.iamreal.tw` 的快取規則 | 可以快取；Edge TTL 選「有 `Cache-Control` 就照它，沒有就不快取」，Browser TTL 照物件的標頭。儀表板沒有「沒有就用 60 秒」這個選項 | 所以後端寫進儲存桶的每個物件都自己設 `Cache-Control`：會變的 60 秒，不會變的一年（[排程做什麼](#排程做什麼)、[寫滿的紀錄檔搬到 R2](#寫滿的紀錄檔搬到-r2)、[每天換日公布證明紀錄](#每天換日公布證明紀錄)）；沒設的物件不會被快取 |
| Real User Measurements（Web Analytics） | `iamreal.tw` → Speed → Real user monitoring 選 **Disable completely**（2026-11-21，[#240](https://github.com/iamreal-tw/iamreal/issues/240)）。沒設定過時是開著的：每個 HTML 頁面會被加一個 `static.cloudflareinsights.com` 的 `<script>`（[Static Assets](#static-assets)「Cloudflare 上看過的」最後一段）。正式的網域在第一次部署之前同樣關掉 | 頁面只載入自己網域的資源（`CONTRIBUTING.md`「頁面」）、沒有第三方的程式（ADR-0032）。`test/site-check.ts` 的「沒有一頁有不是自己網站的 script」檢查它 |
| WAF 的限流規則 | `Per IP: Worker paths (API and pages)`，開著：整個 zone 會跑到 Worker 的路徑，照 IP 每 10 秒 100 次，Block 10 秒（2026-11-27，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 每次開新連線的洪水只有它擋得住；什麼時候要改排除，見[維護者的說明](#維護者的說明)「一」 |
| WAF 的自訂規則 | `Emergency: challenge visitor pages (keep off)`，Managed Challenge，關著：只套 `test.iamreal.tw` 的訪客頁面（2026-11-27，[#423](https://github.com/iamreal-tw/iamreal/issues/423)） | 緊急時才打開；正式上線時要改的，見[維護者的說明](#維護者的說明)「二」 |
| `iamreal.tw` 這個 zone | 新增網域時關掉「Bot Preference Sync」：它會在網站的 `robots.txt` 前面插入 Cloudflare 的設定；AI 爬蟲的政策留預設 | `robots.txt` 由程式決定 |
| Email Service | 寄件的子網域 `notify.iamreal.tw`（2026-12-01，[#616](https://github.com/iamreal-tw/iamreal/issues/616)，[回饋](#回饋)「部署前維護者要在儀表板做的設定」）；收件信箱（維護者的 Gmail）在 Email Routing → Destination Addresses 是驗證過的，沒有打開 `iamreal.tw` 的 Email Routing。登記之後用 `dig` 查 `iamreal.tw` 本身：MX `0 .`、SPF `v=spf1 -all`、`_dmarc` `v=DMARC1; p=reject;`，和 2026-11-29 查到的結果相同 | 通知信的綁定 `FEEDBACK_MAIL` 的寄件地址要在登記過的網域上；收件人由綁定的 `destination_address` 限定（ADR-0041，[回饋](#回饋)「通知信」） |
| Zero Trust（Access） | 方案 Zero Trust Free；應用程式 `iamreal-test-admin`、service token `iamreal-test-admin-ai`（2026-11-29，[#611](https://github.com/iamreal-tw/iamreal/issues/611)）。設定、到期日和更換的做法見[管理後台](#管理後台) | 管理後台的登入（ADR-0041）；Worker 照設定 `ADMIN` 的團隊網域和 AUD 再驗一次 JWT（[網域和登入](#網域和登入)） |
| Cloudflare 的 API 權杖 | 兩把 Account API token：範圍「Specified Workers → `iamreal-test`」，權限「Individual Workers: Editor」。`iamreal-test-ci` 放在程式庫的 Actions secrets（`CLOUDFLARE_API_TOKEN_TEST`，帳號編號是 `CLOUDFLARE_ACCOUNT_ID`），`iamreal-test-local` 放在維護者電腦的 `.env.local`，同樣兩個名稱 | [部署測試環境](#部署測試環境)。這把權杖做得到和做不到的事在[第一次部署量到的](#第一次部署量到的) |
| GitHub 組織的 Actions 設定 | 所有外部貢獻者的工作流程都要先核准才跑 | ADR-0029「外人的 PR」 |

平常要維護者動手的只有三件：看過並合併動到「部署會執行到的東西」的 PR（`CONTRIBUTING.md`）、清空測試的證明紀錄時清儲存桶和資料網域的快取（[清空測試的證明紀錄](#清空測試的證明紀錄)第 3、4 步）、用真卡片過卡。從維護者的電腦部署測試網站是 `pnpm run deploy:test`（[部署測試環境](#部署測試環境)）。

## 套件

都釘精確版本。

在 Worker 裡執行的套件只有一個：

- `msgpackr` 1.12.1：呼叫 Barretenberg 的 WASM 用的編碼，和 bb.js 6.0.0 用的是同一版（[#59](https://github.com/iamreal-tw/iamreal/issues/59)）。只有 [`src/barretenberg.ts`](src/barretenberg.ts) 引用它

四個開發用的套件：

- `wrangler`（連帶 `miniflare`、`workerd`、`esbuild`）：在本機跑 Worker、打包、部署
- `typescript`、`@types/node`：型別檢查，版本和 `protocol/`、`web/` 相同
- `@aztec-foundation/bb.js` 6.0.0：只在建置時讀它裡面的 WASM 檔（[驗證證明](#wasm-檔和驗證金鑰從哪裡來)），它的程式不進 Worker。`web/` 用的是同一版，lockfile 裡本來就有

部署出去的程式裡的外部套件就是 `msgpackr`，另外帶 WASM 檔和兩把驗證金鑰：清冊鏡像用 Poseidon2 建樹，它們跟著進了部署的那一包。

沒有任何套件的安裝腳本會執行。有安裝腳本的三個套件列在根目錄 `pnpm-workspace.yaml` 的 `ignoredBuiltDependencies`：`workerd` 和 `esbuild` 的執行檔是各自平台的套件直接帶的，安裝腳本沒跑也能用；`msgpackr-extract` 是 `web/` 那邊的。

wrangler 執行時對外送的東西：使用統計關掉了（設定檔的 `send_metrics`，指令再加 `WRANGLER_SEND_METRICS=false`）。它印開頭那一行時會問 npm 有沒有新版，測試和部署的指令用 `WRANGLER_HIDE_BANNER=true` 關掉那一行；設定檔有警告或 wrangler 自己出錯時，它還是會問。

## 檔案

| 檔案 | 內容 |
|---|---|
| `wrangler.jsonc` | Worker 專案的設定 |
| `src/index.ts` | 進入點：HTTP（管理後台的網域交給 `src/admin/`，app 網域交給 `src/app-domain.ts`，`/api/` 交給 `src/api.ts`，其他交給 `src/visitor.ts`）和排程 |
| `src/admin/` | 管理後台（[管理後台](#管理後台)）：`routes.ts`（路徑的表）、`index.ts`（每條路徑的回答、檢查的順序）、`access.ts`（驗 Access 的 JWT、團隊網域的金鑰；驗的程式在 `src/access-jwt.ts`，不碰綁定，設計師後台也包一份）、`setting.ts`（設定 `ADMIN`）、`feedback-store.ts`（處理狀態、清單、提早刪除、刪除留下的處理狀態）、`frame.ts`（每一頁的外框和側欄）、`views.ts`（清單的篩選和總覽的順序、上一則和下一則）、`time.ts`（頁面上的台灣時間）、`pages.ts`（總覽、回饋和過卡的頁面）、`faces-page.ts`（卡面的清單、上架的表單、下架前的確認）、`arrange-page.ts`（分類和排列）、`style.ts`（樣式表） |
| `src/app-domain.ts`、`src/app-domain-setting.ts`、`src/pages/no-app.ts` | app 網域（[app 網域](#app-網域)）：照主機分流和每一種回答；設定 `APP_DOMAIN` 的格式和從它產生的兩個檔；沒裝 app 時的那一頁 |
| `src/visitor.ts` | `/api/` 以外的網址：每一種訪客頁面和複製按鈕的程式；方法、轉址、`404`、快取、出錯時的那一行 |
| `src/headers.ts` | 頁面和檔案送的標頭，只定義在這裡 |
| `src/page-data.ts` | 頁面讀證明紀錄的介面 `PageData`，和問 Durable Object 的那一個實作 |
| `src/views.ts` | 頁面用的衍生表：建表、一筆紀錄寫什麼、清空和照一串紀錄重寫、頁面的查詢、數有幾張卡片宣告同一個帳號 |
| `src/pages/` | 把資料變成 HTML：`html.ts`（跳脫）、`layout.ts`（每一頁的外框、導覽列、頁尾、測試的證明紀錄的標示、程式的 `<script>`）、`home.ts`、`proof.ts`（島民證明）、`proof-card.ts`（島民證明卡：卡上的字和預設的卡面，卡面可以換）、`face-credit.ts`（島民證明頁上卡面的名稱和署名那一行）、`example-faces.ts`（首頁和 `/why` 的示意圖各用哪一張卡面）、`account.ts`（查詢頁）、`proof-log-page.ts`（「所有島民證明」頁和 `?after=` 的讀法）、`record-words.ts`（一筆紀錄做了什麼的寫法：島民證明頁的紀錄寫帳號，「所有島民證明」頁的清單同樣的種類不寫帳號）、`faq.ts`（常見問題，首頁的六題也讀它）、`verify.ts`、`hang.ts`、`not-found.ts`（找不到這一頁） |
| `count/` | 訪客頁面的使用統計的原始檔 `visitor.js`；送出去的是 `site/count.js` |
| `demo/` | 掛上去的示範的播放程式的原始檔 `player.js`；送出去的是 `site/demo.js` |
| `site/` | Static Assets 的檔案，Cloudflare 直接送：`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 在版控裡，`proof/` 放 `web/` 的建置 |
| `src/api.ts` | `/api/` 底下的介面：路徑和方法、每個回應的標頭、每個介面、後端自己出錯時的那一行 |
| `src/counts.ts` | 收使用統計的 Durable Object：一分鐘的使用統計放在記憶體、寫成 `count-events/` 底下的一個檔、每分鐘的上限（[使用統計](#使用統計)） |
| `src/count-totals.ts` | 使用統計的加總：每天、每月、每張島民證明、送出好幾張卡片的裝置，寫進 `count-totals/`；每天的 `devices.json` 和它 31 天的刪除（[使用統計的加總](#使用統計的加總)） |
| `src/submission.ts` | 讀 `records` 的請求：`malformed`、`scope`、`platform` 各是哪一種 |
| `src/like-submission.ts` | 讀 `likes` 的請求：`malformed`、`scope` 各是哪一種，場合字串裡的卡面代號 |
| `src/like-publication.ts` | 每天公布水啦紀錄和數字檔：一個日期的那一刻、寫哪些檔、存下的數字；它的三張表 |
| `src/like-table.ts` | 水啦的表：建表的程式，數一個匿名編號在一個水啦場合的水啦，寫一聲水啦；刪掉卡面票選的三張表 |
| `src/record-proof.ts` | 從一筆紀錄、一聲水啦的欄位重建公開輸入、交給驗證器 |
| `src/json.ts` | 讀請求的 JSON，鍵重複就拒絕 |
| `src/mirror.ts` | 清冊鏡像：介面 `CrlMirror` 和在 Worker 裡做的那一個 |
| `src/crl.ts`、`src/crl-time.ts` | 讀一份清冊：可不可用、原因代碼、索引那一行的欄位、樹的鍵 |
| `src/crl-tree.ts` | 從鍵算樹根 |
| `src/crl-index.ts` | 索引的寫法和順序、最新兩份可用的清冊 |
| `src/proof-log.ts` | 證明紀錄的 Durable Object：建表、發題目、算送出的次數、寫入一筆、讀卡片現況、刪過期的題目、把寫滿的紀錄檔搬到 R2、重建衍生表、存鏡像交給它的最新清冊 |
| `src/proof-log-files.ts` | 紀錄目錄在資料儲存桶裡的位置、`Cache-Control` 和 `Content-Type`；寫一個物件並讀回來核對；讀回一個寫滿的紀錄檔 |
| `src/card-table.ts` | 卡片狀態表：建表的程式，讀（連同檢查）和寫一張卡片的狀態 |
| `src/slot-json.ts` | 一個名額寫成 JSON 的那一種寫法：`card-state` 的回應和卡片狀態表共用 |
| `src/settings.ts` | 環境的設定：這個環境用哪一份證明紀錄、它的平台表 |
| `src/target.ts`、`src/issuers.ts` | 部署用的發證金鑰、清冊網址、時鐘、等清冊的上限、補舊檔的界線 |
| `src/round-budget.ts` | 鏡像一輪假設自己拿得到的 CPU 時間（和 `wrangler.jsonc` 的 `limits.cpu_ms` 相同）、留給最大一份清冊的時間、補舊檔的界線 |
| `src/in-worker.ts` | 在 Worker 裡用的 `proofVerifier` 和 `poseidon2Hash`：把下面幾個檔和 WASM 檔、驗證金鑰接起來，只有它引用 `generated/` |
| `src/verify.ts` | 驗證證明的介面 `ProofVerifier`、呼叫 Barretenberg 之前的檢查 |
| `src/poseidon2.ts` | Poseidon2 的雜湊 |
| `src/circuits.ts` | 接受的電路：名稱、哪一把發證金鑰、公開輸入的個數、驗證金鑰的 SHA-256。`worker/` 裡電路的清單只有這一份 |
| `src/engine.ts`、`src/barretenberg.ts` | Barretenberg 的實例（丟例外或答覆不對就換）、WASM 的載入程式 |
| `scripts/maintainer-page.ts` | 維護者在自己的電腦上產生看數字的那一頁（[維護者看數字的那一頁](#維護者看數字的那一頁)） |
| `scripts/engine-files.ts` | 建置的第一步：核對 WASM 檔和驗證金鑰的 SHA-256，寫進 `generated/` |
| `test-build/` | 測試專用的建置換上的那一份 |
| `measure-build/`、`measure/` | 上線前負載量測的臨時 Worker：部署的 Worker 加幾個要密碼的門、做出來的證明紀錄、設定、部署、負載的程式（[`measure/README.md`](measure/README.md)）。不驗證證明就寫入，只部署成 `iamreal-measure` |
| `test/measure.test.ts` | 量測的臨時 Worker 只部署成那一個名稱、用自己的儲存桶和權杖、沒有工作流程跑它、門沒有密碼打不開 |
| `test/harness.ts`、`test/build.ts`、`test/proofs.ts` | 測試的工具、兩種建置、`verifier/testdata/` 的測試證明和驗證的測試共用的小工具 |
| `test/clearing.test.ts` | 清空測試的證明紀錄，照[清空測試的證明紀錄](#清空測試的證明紀錄)的步驟在本機做一次：新的證明紀錄是空的、鏡像下一輪之後收得下紀錄、隔天公布的只有新的證明紀錄；被換掉的物件啟動時寫一行、不再設 alarm、alarm 響了什麼都不寫；晚了才清儲存桶時清掉就恢復；`wrangler.jsonc` 的清空日期不在今天之後 |
| `test/site-check.ts`、`test/site-check.test.ts` | 部署之後不插卡的檢查（[部署之後不插卡的檢查](#部署之後不插卡的檢查)），和在本機的 Worker 上確認它每一項都擋得到的測試 |
| `test/crls.ts` | 測試的發證金鑰、用它們簽的清冊 |
| `test/maintainer-page.test.ts`、`test/maintainer-page-fixture.ts` | 維護者的那一頁：固定的加總檔產生的頁面，數字和檔相符、不載入任何東西；Worker 自己寫的加總讀起來一樣 |
| `test/maintainer-page-browser.ts` | 用 Chrome 打開維護者的那一頁：除了檔案本身沒有任何請求；截圖（不在 `pnpm test` 裡） |
| `test/count-totals.test.ts` | 使用統計的加總（[使用統計的加總](#使用統計的加總)）：已知的使用統計和送出放進去，跑一次排程，每一種加總逐欄比對；加總裡沒有 IP 和編號；跑兩次不變；送出好幾張卡片的裝置和 31 天的刪除 |
| `test/crl-testdata.test.ts` | 清冊鏡像和 Go 的 `crl/` 逐案比對（第三項要有 `go`） |
| `test/mirror-invariant.test.ts` | 寫索引出錯時，鏡像交給 Durable Object 的樹根仍然都列在索引裡（在 Node 裡，用假的儲存桶和假的雜湊） |
| `test/mirror-faults.test.ts` | 清冊鏡像出錯和遇到大東西的時候：拿不到行的檔、拖時間的檔、太大的回應、超過一頁的儲存桶、之前留下的檔和補它們的界線、建樹到一半被停掉的一輪、兩輪同時寫索引 |
| `test/admin.test.ts`、`test/access.ts` | 管理後台：路徑的表上每一條路徑的請求，在沒有有效的 JWT、送到其他網域時都被拒絕，會改動資料的路徑從別的網站送來時也被拒絕；回饋的欄位當文字顯示；處理狀態、清單、提早刪除；團隊網域的金鑰怎麼讀、保存多久。`access.ts` 產生測試自己的金鑰、簽 JWT |
| `test/app-domain.test.ts` | app 網域：兩個檔的內容和標頭、`/.well-known/` 的其他路徑、沒裝 app 時的那一頁逐字照 `design/copy/app-domain.md`、`test.iamreal.tw` 上沒有兩個檔、設定不對時、部署前的檢查擋得下的每一種設定 |
| `test/api.test.ts` | `challenges`、`card-state`、`config` 和 `/api/` 的外框，整個 Worker 在本機的 workerd 裡 |
| `test/records.test.ts`、`test/records.ts` | `records` 的每個錯誤代碼和先後順序、題目、清冊、午夜、`201` 的內容（Go 的舊後端的 `api_test.go` 的案例），用只看第一個位元組的驗證器 |
| `test/likes.test.ts` | `likes` 的每個錯誤代碼、再喊一次和對別張卡面喊、一天的上限、收水啦前後證明紀錄不變、表的一列有哪些欄位、連線紀錄沒有多出任何物件，用只看第一個位元組的驗證器 |
| `test/like-publication.test.ts` | 每天公布水啦紀錄：檔案、順序、數字檔的位元組和標頭；取卡面清單的介面在公布前後的數字；同一張卡片隔天再喊、31 天前喊過的水啦；水啦的數字不影響分類的順序、下架和重新上架；同一天再跑一次不變、寫檔途中收下的水啦、寫入失敗後重做寫出同樣的位元組、`likes/` 被清掉、儲存桶裡是別的物件寫的檔、`paused` |
| `test/face-uses.test.ts` | 「熱門」的順序：照自己選了這張卡面、現在有帳號的島民證明張數；換卡面、沒選過而顯示預設卡面、拿掉所有帳號再加回來、下架和重新上架、衍生表重填之後。管理後台下架前的確認頁寫的張數，和衍生表落後時寫算不出來 |
| `test/like-publication-verify.test.ts` | Go 的 `iamreal-verify -likes` 從後端公布的檔重算，和數字檔比對；證明是佔位的，用假的驗證器（要有 `go`） |
| `test/likes-real.test.ts` | 帶真的證明的水啦（`cmd/iamreal-verify/testdata/like-proofs/`）從鏡像抓清冊、發題目走到表裡：沒有島民證明的卡片喊得了，同一張卡片對兩張卡面喊的兩行匿名編號不同；換了卡面、匿名編號或題目的同一份證明是 `proof`，過卡的證明當水啦也是 |
| `test/records-real.test.ts` | `cmd/iamreal-verify/testdata/card-proofs/` 的十三份真的證明，從鏡像抓清冊、發題目走到寫入，用部署的那一個驗證器；寫出來的證明紀錄公布之後，Go 建出來的 `iamreal-verify` 配原生的 `bb` 獨立驗證通過（這一項要設 `IAMREAL_BB`、要有 `go`） |
| `test/records-storage.test.ts` | 同時送出時序號連續、每筆之間重啟、寫到一半失敗、`paused`、`spec/vectors/record-rules.json` 配 Durable Object 的儲存 |
| `test/rebuild.test.ts` | 從證明紀錄重建：重算的和原本的相同、改壞的一列修回來、跨 1,000 筆中斷後接著做、R2 的檔被改過或不是指紋檔那一行的證明紀錄時不換表、空的物件從 R2 重建、換完重寫卡片狀態檔、用設定值觸發而且只在停止收過卡時；`test/publication-verify.test.ts` 在 Go 獨立驗證之前也重建一次 |
| `test/count-script.test.ts` | 訪客頁面的使用統計：`site/count.js` 是 `scripts/site-files.ts` 寫出來的那一份；在假的頁面裡跑，送出的每一筆都是表上收的：頁面、來源只有網域、島民證明的短編號、標了 `data-count` 的動作、造訪編號被過卡的頁面刪掉後換新的 |
| `test/teaching-animation.test.ts`、`test/demo.test.ts` | 教操作的示範：時間表自己說得通、算法對 `spec/vectors/teaching-animation.json`；`site/demo.js` 和 `src/pages/hang-timeline.ts` 是 `scripts/site-files.ts` 寫出來的那一份，`site/demo.js` 算的狀態和答案相同 |
| `test/pages.test.ts`、`test/pages.ts`、`test/copy.ts` | 首頁和島民證明的每一種情況：`design/copy/` 的每一句和順序、標頭、轉址、`404`；每一頁共同的：跳脫、方法、正式的證明紀錄、測試的證明紀錄的標示、找不到這一頁；讀 `design/copy/` 的工具 |
| `test/lookup-pages.test.ts` | 查詢頁和「所有島民證明」頁的每一種情況：`design/copy/` 的每一句和順序、轉址、`404`、查詢框的每一種輸入、「所有島民證明」頁一頁一頁接著拿、寫入後下一頁就跟上（Go 的舊後端的 `visitor_test.go` 的案例） |
| `test/site-pages.test.ts` | 常見問題、如何驗證證明紀錄、如何檢查島民證明、用電腦和讀卡機要準備什麼、掛上去的每一種情況、`/copy.js`、`/deck.js`（Static Assets 送、不跑 Worker）（Go 的舊後端的 `site_test.go` 的案例）；每一頁上連到這個網站的連結都回 `200` |
| `test/proof-files.test.ts` | `/proof` 和它的檔案：標頭和 `web/README.md` 引用的一字不差、`/proof/` 的轉址、沒有建置時是 `404` |
| `test/views.test.ts` | 衍生表和紀錄同一個交易、從紀錄重建逐列相同、數卡片不受壞掉的卡片狀態影響；一筆在 `test-example` 收回、在 `threads` 更換的紀錄，四張表逐列和預期的相同；`spec/vectors/record-rules.json` 的每一案，有效的每一筆寫進衍生表的列和從紀錄規則前後的狀態算出來的相同；頁面的每個讀取跑的每一句只讀一個索引（或主鍵）的一段、不排序，用的是 `src/views.ts` 給每個讀取寫的那幾個索引（Go 的舊後端的 `sqlite_view_test.go` 的 `TestViewsTwoPlatforms`、`TestViewsMatchVectors`、`TestViewQueriesUseIndexes`） |
| `test/page-refusals.test.ts` | 頁面的程式拒絕畫出的：不合 Threads 格式的帳號（查詢頁、掛上去、島民證明的每一張卡片）、證明紀錄裡沒有寫法的一列（不認得的種類，或少了要寫的帳號）、沒有卡片的島民證明；在 Node 裡直接呼叫 `src/pages/`，因為 Worker 不會交給頁面這樣的資料（Go 的舊後端的 `pages_test.go` 的 `TestRenderAlone` 後半） |
| `test/publication.test.ts` | 每天換日公布：空的證明紀錄、每一天的四個物件和標頭、沒有新紀錄的一天、沒響的那一天不補、同一刻、每一步失敗和重做、連續失敗時等 1、2、4 … 分鐘到每次一小時、成功之後又從一分鐘算起、兩次嘗試之間物件重啟也照樣等、時鐘跑快時存下的時間最多等一小時、`paused` 之前的失敗不接著算、那一行寫了就不變、儲存桶的指紋檔少了行會補回來、有物件沒有的行就不公布（開始前和寫之前各看一次；自己寫了但沒收到回應的那一行不算別人的）、寫的時候跨過午夜、`paused` 不公布、`GET /api/v1/fingerprint`、Worker 沒有送這些檔的網址 |
| `test/publication-verify.test.ts` | 整條路的比對：假卡片寫三天 2,005 筆，Go 的 `iamreal-verify` 用預設的讀法獨立驗證後端寫出來的整個資料網域（要有 `go`） |
| `test/proof-log-files.test.ts` | 寫滿 1,000 筆的紀錄檔和雜湊清單搬到 R2：位元組、標頭、物件裡不再留那 1,000 筆、卡片現況和頁面不變；每一步失敗時紀錄不刪、重做的位元組相同；第一檔搬不成時第二檔寫滿；題目發得密時照樣搬；衍生表從 R2 重建（每一種紀錄跨過檔的邊界）、連續失敗時等 1、2、4 分鐘然後每次 5 分鐘、物件重啟時還沒到時間不重建、到時間由 alarm 叫醒時只有一次重建、成功之後又從一分鐘算起；搬不成時連續失敗的間隔加倍到一小時、重啟之後照樣等、由每天公布搬成也算成功（下一檔寫滿就馬上搬）；Worker 沒有送紀錄檔的網址；Go 的 `iamreal-verify` 讀得懂寫出來的目錄（最後一項要有 `go`） |
| `test/sequence.test.ts`、`test/sequence.ts` | 固定種子的長序列：產生器，Go 的 `prooflog/` 算的答案，配記憶體和配 Durable Object 的儲存逐筆比對（要有 `go`） |
| `test/environments.test.ts` | `wrangler.jsonc` 裡每個環境的證明紀錄、物件名稱、儲存桶對得上；每個環境的 `limits.cpu_ms` 和鏡像假設的 CPU 時間相同 |
| `test/engine.test.ts` | Barretenberg 丟例外、答覆不對、跑不起來時的行為（在 Node 裡，用假的實例） |
| `test/compare.test.ts` | 和原生的 `bb verify` 逐案比對（要設 `IAMREAL_BB`） |
| `test/*.test.ts` | 測試 |
| `scripts/dev.ts` | `pnpm dev` |
| `scripts/deploy.ts` | 部署的三段：過卡頁面的建置和檢查 `buildSite`、打包唯一的入口 `bundleWorker` 和 `buildDeploy`、上傳的參數 `uploadArgs`；怎麼讀權杖、給 wrangler 的環境 |
| `scripts/deploy-build-checks.ts` | 部署那一包上傳之前的檢查 |
| `scripts/site-files.ts` | 寫出 `site/_headers`（從 `src/headers.ts`，照證明紀錄的種類）和 `site/_redirects`；部署前的檢查和測試拿它核對版控裡的那兩個檔 |
| `scripts/face-template.ts`、`scripts/psd.ts` | 寫出給畫卡面的人的樣板 `design/face-template/`（分層的 PSD、SVG、四張透明底的 PNG 疊圖，2022 × 1276 像素），字和記號照連結預覽圖的排法（`src/pages/card-image.ts` 的 `layCardWords`）；卡上的字和位置改了時手動跑，部署和建置都不跑；`test/face-template.test.ts` 核對版控裡的檔案 |
| `scripts/favicon.ts` | 把頁首的記號畫成 `site/favicon.ico`（16、32、48 像素，用這台電腦的 Chrome）；記號改了時手動跑，部署和建置都不跑 |
| `scripts/proof-page.ts` | 過卡的頁面：核對通用參數、建置 `web/` 的測試網站模式、上傳之前檢查那份建置（[Static Assets](#static-assets)） |
| `scripts/issuers-in-spec.ts` | 從 `spec/vectors/issuers.json` 讀內政部的兩把發證金鑰，給部署前的兩種檢查比對 |
| `scripts/build-deploy.ts` | GitHub Actions 的 `build` 工作跑的：建置並檢查過卡的頁面、打包並檢查 Worker |
| `scripts/deploy-test.ts` | `pnpm run deploy:test` |
| `test/workflows.ts` | 工作流程的白名單和讀它們的程式 |
