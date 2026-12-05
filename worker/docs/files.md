## 檔案

| 檔案 | 內容 |
|---|---|
| `wrangler.jsonc` | Worker 專案的設定 |
| `src/index.ts` | 進入點：HTTP（管理後台的網域交給 `src/admin/`，app 網域交給 `src/app-domain.ts`，`/api/` 交給 `src/api.ts`，其他交給 `src/visitor.ts`）和排程 |
| `src/admin/` | 管理後台（[管理後台](admin.md#管理後台)）：`routes.ts`（路徑的表）、`index.ts`（每條路徑的回答、檢查的順序）、`access.ts`（驗 Access 的 JWT、團隊網域的金鑰；驗的程式在 `src/access-jwt.ts`，不碰綁定，設計師後台也包一份）、`setting.ts`（設定 `ADMIN`）、`feedback-store.ts`（處理狀態、清單、提早刪除、刪除留下的處理狀態）、`frame.ts`（每一頁的外框和側欄）、`views.ts`（清單的篩選和總覽的順序、上一則和下一則）、`time.ts`（頁面上的台灣時間）、`pages.ts`（總覽、回饋和過卡的頁面）、`faces-page.ts`（卡面的清單、上架的表單、下架前的確認、重新上架前選分類）、`arrange-page.ts`（分類和排列）、`style.ts`（樣式表） |
| `src/app-domain.ts`、`src/app-domain-setting.ts`、`src/pages/no-app.ts` | app 網域（[app 網域](app-domain.md#app-網域)）：照主機分流和每一種回答；設定 `APP_DOMAIN` 的格式和從它產生的兩個檔；沒裝 app 時的那一頁 |
| `src/visitor.ts` | `/api/` 以外的網址：每一種訪客頁面和複製按鈕的程式；方法、轉址、`404`、快取、出錯時的那一行 |
| `src/headers.ts` | 頁面和檔案送的標頭，只定義在這裡 |
| `src/page-data.ts` | 頁面讀證明紀錄的介面 `PageData`，和問 Durable Object 的那一個實作 |
| `src/views.ts` | 頁面用的衍生表：建表、一筆紀錄寫什麼、清空和照一串紀錄重寫、頁面的查詢、數有幾張卡片宣告同一個帳號 |
| `src/pages/` | 把資料變成 HTML：`html.ts`（跳脫）、`layout.ts`（每一頁的外框、導覽列、頁尾、測試的證明紀錄的標示、程式的 `<script>`）、`home.ts`、`proof.ts`（島民證明）、`proof-card.ts`（島民證明卡：卡上的字和預設的卡面，卡面可以換）、`face-credit.ts`（島民證明頁上卡面的名稱和署名那一行）、`example-faces.ts`（首頁和 `/why` 的示意圖各用哪一張卡面）、`account.ts`（查詢頁）、`proof-log-page.ts`（「所有島民證明」頁和 `?after=` 的讀法）、`record-words.ts`（一筆紀錄做了什麼的寫法：島民證明頁的紀錄寫帳號，「所有島民證明」頁的清單同樣的種類不寫帳號）、`faq.ts`（常見問題，首頁的六題也讀它）、`verify.ts`、`hang.ts`、`not-found.ts`（找不到這一頁） |
| `count/` | 訪客頁面的使用統計的原始檔 `visitor.js`；送出去的是 `site/count.js` |
| `demo/` | 掛上去的示範的播放程式的原始檔 `player.js`；送出去的是 `site/demo.js` |
| `site/` | Static Assets 的檔案，Cloudflare 直接送：`pages.css`、`copy.js`、`count.js`、`deck.js`、`demo.js`、`feedback.js`、`more.js`、`favicon.ico`、`fonts/`、`og-image.png`、`_headers`、`_redirects` 在版控裡，`proof/` 放 `web/` 的建置 |
| `src/api.ts` | `/api/` 底下的介面：路徑和方法、每個回應的標頭、每個介面、後端自己出錯時的那一行 |
| `src/counts.ts` | 收使用統計的 Durable Object：一分鐘的使用統計放在記憶體、寫成 `count-events/` 底下的一個檔、每分鐘的上限（[使用統計](counts.md#使用統計)） |
| `src/count-totals.ts` | 使用統計的加總：每天、每月、每張島民證明、送出好幾張卡片的裝置，寫進 `count-totals/`；每天的 `devices.json` 和它 31 天的刪除（[使用統計的加總](count-totals.md#使用統計的加總)） |
| `src/submission.ts` | 讀 `records` 的請求：`malformed`、`scope`、`platform` 各是哪一種 |
| `src/retired-tables.ts` | 拿掉的表：有這些表的物件啟動時把它們刪掉（[Durable Object 裡存的](challenge-card-state-settings.md#durable-object-裡存的)） |
| `src/record-proof.ts` | 從一筆紀錄的欄位重建公開輸入、交給驗證器 |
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
| `scripts/maintainer-page.ts` | 維護者在自己的電腦上產生看數字的那一頁（[維護者看數字的那一頁](count-totals.md#維護者看數字的那一頁)） |
| `scripts/engine-files.ts` | 建置的第一步：核對 WASM 檔和驗證金鑰的 SHA-256，寫進 `generated/` |
| `test-build/` | 測試專用的建置換上的那一份 |
| `measure-build/`、`measure/` | 上線前負載量測的臨時 Worker：部署的 Worker 加幾個要密碼的門、做出來的證明紀錄、設定、部署、負載的程式（[`measure/README.md`](../measure/README.md)）。不驗證證明就寫入，只部署成 `iamreal-measure` |
| `test/measure.test.ts` | 量測的臨時 Worker 只部署成那一個名稱、用自己的儲存桶和權杖、沒有工作流程跑它、門沒有密碼打不開 |
| `test/harness.ts`、`test/build.ts`、`test/proofs.ts` | 測試的工具、兩種建置、`verifier/testdata/` 的測試證明和驗證的測試共用的小工具 |
| `test/clearing.test.ts` | 清空測試的證明紀錄，照[清空測試的證明紀錄](clear-test-proof-log.md#清空測試的證明紀錄)的步驟在本機做一次：新的證明紀錄是空的、鏡像下一輪之後收得下紀錄、隔天公布的只有新的證明紀錄；被換掉的物件啟動時寫一行、不再設 alarm、alarm 響了什麼都不寫；晚了才清儲存桶時清掉就恢復；`wrangler.jsonc` 的清空日期不在今天之後 |
| `test/site-check.ts`、`test/site-check.test.ts` | 部署之後不插卡的檢查（[部署之後不插卡的檢查](site-check.md#部署之後不插卡的檢查)），和在本機的 Worker 上確認它每一項都擋得到的測試 |
| `test/crls.ts` | 測試的發證金鑰、用它們簽的清冊 |
| `test/maintainer-page.test.ts`、`test/maintainer-page-fixture.ts` | 維護者的那一頁：固定的加總檔產生的頁面，數字和檔相符、不載入任何東西；Worker 自己寫的加總讀起來一樣 |
| `test/maintainer-page-browser.ts` | 用 Chrome 打開維護者的那一頁：除了檔案本身沒有任何請求；截圖（不在 `pnpm test` 裡） |
| `test/count-totals.test.ts` | 使用統計的加總（[使用統計的加總](count-totals.md#使用統計的加總)）：已知的使用統計和送出放進去，跑一次排程，每一種加總逐欄比對；加總裡沒有 IP 和編號；跑兩次不變；送出好幾張卡片的裝置和 31 天的刪除 |
| `test/crl-testdata.test.ts` | 清冊鏡像和 Go 的 `crl/` 逐案比對（第三項要有 `go`） |
| `test/mirror-invariant.test.ts` | 寫索引出錯時，鏡像交給 Durable Object 的樹根仍然都列在索引裡（在 Node 裡，用假的儲存桶和假的雜湊） |
| `test/mirror-faults.test.ts` | 清冊鏡像出錯和遇到大東西的時候：拿不到行的檔、拖時間的檔、太大的回應、超過一頁的儲存桶、之前留下的檔和補它們的界線、建樹到一半被停掉的一輪、兩輪同時寫索引 |
| `test/admin.test.ts`、`test/access.ts` | 管理後台：路徑的表上每一條路徑的請求，在沒有有效的 JWT、送到其他網域時都被拒絕，會改動資料的路徑從別的網站送來時也被拒絕；回饋的欄位當文字顯示；處理狀態、清單、提早刪除；團隊網域的金鑰怎麼讀、保存多久。`access.ts` 產生測試自己的金鑰、簽 JWT |
| `test/app-domain.test.ts` | app 網域：兩個檔的內容和標頭、`/.well-known/` 的其他路徑、沒裝 app 時的那一頁逐字照 `design/copy/app-domain.md`、`test.iamreal.tw` 上沒有兩個檔、設定不對時、部署前的檢查擋得下的每一種設定 |
| `test/api.test.ts` | `challenges`、`card-state`、`config` 和 `/api/` 的外框，整個 Worker 在本機的 workerd 裡 |
| `test/records.test.ts`、`test/records.ts` | `records` 的每個錯誤代碼和先後順序、題目、清冊、午夜、`201` 的內容（Go 的舊後端的 `api_test.go` 的案例），用只看第一個位元組的驗證器 |
| `test/retired-tables.test.ts` | 有拿掉的那幾張表、表裡有列的物件，啟動之後表不見了，存著的紀錄不變，照常寫入；當過別種用途的題目回 `challenge_unknown`；`POST /api/v1/likes`、`POST /api/v1/ballots` 回 `404` |
| `test/face-uses.test.ts` | 「熱門」的順序：照自己選了這張卡面、現在有帳號的島民證明張數；換卡面、沒選過而顯示預設卡面、拿掉所有帳號再加回來、下架和重新上架、衍生表重填之後。管理後台下架前的確認頁寫的張數，和衍生表落後時寫算不出來 |
| `test/records-real.test.ts` | `cmd/iamreal-verify/testdata/card-proofs/` 的十三份真的證明，從鏡像抓清冊、發題目走到寫入，用部署的那一個驗證器；寫出來的證明紀錄公布之後，Go 建出來的 `iamreal-verify` 配原生的 `bb` 獨立驗證通過（這一項要設 `IAMREAL_BB`、要有 `go`） |
| `test/records-storage.test.ts` | 同時送出時序號連續、每筆之間重啟、寫到一半失敗、`paused`、`spec/vectors/record-rules.json` 配 Durable Object 的儲存 |
| `test/rebuild.test.ts` | 從證明紀錄重建：重算的和原本的相同、改壞的一列修回來、跨 1,000 筆中斷後接著做、R2 的檔被改過或不是指紋檔那一行的證明紀錄時不換表、空的物件從 R2 重建、換完重寫卡片狀態檔、用設定值觸發而且只在停止收過卡時；`test/publication-verify.test.ts` 在 Go 獨立驗證之前也重建一次 |
| `test/count-script.test.ts` | 訪客頁面的使用統計：`site/count.js` 是 `scripts/site-files.ts` 寫出來的那一份；在假的頁面裡跑，送出的每一筆都是表上收的：頁面、來源只有網域、島民證明的短編號、標了 `data-count` 的動作、造訪編號被過卡的頁面刪掉後換新的 |
| `test/teaching-animation.test.ts`、`test/demo.test.ts` | 教操作的示範：時間表自己說得通、算法對 `spec/vectors/teaching-animation.json`；`site/demo.js` 和 `src/pages/hang-timeline.ts` 是 `scripts/site-files.ts` 寫出來的那一份，`site/demo.js` 算的狀態和答案相同 |
| `test/pages.test.ts`、`test/pages.ts`、`test/copy.ts` | 首頁和島民證明的每一種情況：`design/copy/` 的每一句和順序、標頭、轉址、`404`；每一頁共同的：跳脫、方法、正式的證明紀錄、測試的證明紀錄的標示、找不到這一頁；讀 `design/copy/` 的工具 |
| `test/lookup-pages.test.ts` | 查詢頁和「所有島民證明」頁的每一種情況：`design/copy/` 的每一句和順序、轉址、`404`、查詢框的每一種輸入、「所有島民證明」頁一頁一頁接著拿、寫入後下一頁就跟上（Go 的舊後端的 `visitor_test.go` 的案例） |
| `test/site-pages.test.ts` | 常見問題、如何驗證證明紀錄、如何檢查島民證明、用電腦和讀卡機要準備什麼、掛上去的每一種情況、`/copy.js`、`/deck.js`、`/more.js`（Static Assets 送、不跑 Worker）（Go 的舊後端的 `site_test.go` 的案例）；每一頁上連到這個網站的連結都回 `200` |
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
| `scripts/proof-page.ts` | 過卡的頁面：核對通用參數、建置 `web/` 的測試網站模式、上傳之前檢查那份建置（[Static Assets](pages-and-files.md#static-assets)） |
| `scripts/issuers-in-spec.ts` | 從 `spec/vectors/issuers.json` 讀內政部的兩把發證金鑰，給部署前的兩種檢查比對 |
| `scripts/build-deploy.ts` | GitHub Actions 的 `build` 工作跑的：建置並檢查過卡的頁面、打包並檢查 Worker |
| `scripts/deploy-test.ts` | `pnpm run deploy:test` |
| `test/workflows.ts` | 工作流程的白名單和讀它們的程式 |
