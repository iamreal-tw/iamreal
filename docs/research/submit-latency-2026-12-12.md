# 送出一份證明要多久

2026-12-12 · [#1433](https://github.com/iamreal-tw/iamreal/issues/1433) · 程式基準 `c55c1e2a`

- **測試網站觀察約 10 秒。** 維護者在三端看到的約數，尚無逐段計時。同日的本機網頁假卡由送出到 `201`，G2 首次 **4.96 秒**、同代重用 **0.69 秒**，G3 換代 **6.04 秒**、同代重用 **0.80 秒**。G2 首次載入驗證金鑰 **4.25 秒**，G3 換代載入 **5.23 秒**，分別解釋本機差值 4.27、5.24 秒的大部分。雲端啟動、排隊與網路各占多少仍待量。 [既有量測與來源](#既有量測)
- **本機重測，首次或換代的金鑰等待約 4.25–5.53 秒，同代驗證約 0.64–0.78 秒。** 兩把金鑰各由一個驗證行程保留時，兩把就緒時合計 RSS 約 **2,188 MiB**，驗完後常駐 **2,574 MiB**，取樣峰值 **2,574 MiB**。測試網站用 3,072 MiB，但 Linux cgroup 的峰值包含檔案快取等用量，需在同規格 Linux 映像再量才知道餘裕。 [本機重測](#本機重測) · [實例規格](../../worker/wrangler.jsonc#L73-L80)
- **先量雲端基線，再試在開始算證明時叫醒並載入需要的金鑰。** 目前的 `/health` 只表示 Python 已能接 HTTP。只提早叫醒，送出時仍可能要載入金鑰。桌機網頁的計算時間約 **24–30 秒**，iPhone 14 Pro 較快的樣本約 **4.1–4.7 秒**，能重疊的秒數各異。雙金鑰常駐可省暖實例上的換代，但在首筆路徑上依序載兩把會增加等待。 [驗證服務](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L82-L112) · [做法與估計](#做法與估計)

## 送出的時序

從裝置送出 `POST /api/v1/records` 到讀完 `201`。固定表示成功送出會經過，秒數會隨當時的負載及資料變動。

| 順序 | 執行位置與等待 | 發生條件 |
|---|---|---|
| 1 | 裝置組裝請求，將證明和紀錄欄位上傳。Worker 依主機和路徑分流、產生 `X-Request-Id`，先等此路徑的限流判定，再等收完請求並讀取 JSON 與欄位。 [網頁送出入口](../../web/src/flow.ts#L1254-L1309) · [Worker 入口](../../worker/src/index.ts#L41-L50) · [API](../../worker/src/api.ts#L798-L831) · [讀件](../../worker/src/api.ts#L262-L269) | 固定 |
| 2 | Worker 等暫停開關的 Durable Object（DO），再等證明紀錄的 `beginSubmission` RPC。後者用 SQLite 確認題目在 10 分鐘內發出、尚未用於有效紀錄，累計嘗試並放行前五次。 [暫停開關](../../worker/src/api.ts#L162-L170) · [題目檢查](../../worker/src/proof-log.ts#L873-L904) | 固定 |
| 3 | Worker 重建 Spartan2 的公開輸入（含重新計算的宣告碼），選定電路並檢查證明長度，把二進位封包交給名稱固定為 `proof` 的 DO。證明紀錄的 DO 在這段期間可處理其他請求。 [驗證前準備](../../worker/src/record-proof.ts#L13-L38) · [封包與判定](../../worker/src/verify.ts#L16-L62) · [DO 路由](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/src/proof-container.ts#L58-L64) | 固定 |
| 4 | `ProofContainer` 若看見實例已停止，就啟動映像、設閒置期限，並等埠 8080 的 `/health` 回 200。就緒等待由同一個 DO 的請求共用。探測約每次失敗後等 100 ms 再試，每次設 500 ms，迴圈期限為 20 秒，自設定閒置期限後計。 [啟動與探測](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/src/proof-container.ts#L5-L55) | 停止後第一次。DO 重啟時，即使 Container 仍在跑，也可能重新探測。 |
| 5 | DO 讀完封包，再送到 Container HTTP 埠，轉送有獨立 35 秒期限。Python 的 `HTTPServer` 一次處理一筆，請求可在前一筆後面排隊，接到後檢查大小並讀完整個封包。 [轉送](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/src/proof-container.ts#L15-L35) · [讀取與服務迴圈](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L175-L212) · [單執行緒 HTTP](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L266-L277) | 轉送固定，排隊視負載 |
| 6 | Python 收掉舊的驗證行程，再啟動 `spartan-verify` 並等 `ready`，管線等待上限 20 秒。Rust 讀映像裡的驗證金鑰、核對 SHA-256、反序列化並計算 transcript 摘要。 [行程重用與切換](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L34-L112) · [Rust 載入](../../verifier/spartan-verify/src/main.rs#L29-L52) · [映像](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container.Dockerfile#L17-L25) | 首次、換代、子行程退出後重建 |
| 7 | Python 把證明與公開輸入交給已載入金鑰的子行程，使用一條 Rayon 執行緒，預設驗證期限 10 秒。Rust 驗證並逐欄比對公開輸入。Worker 讀完並核對 `valid\n` 才繼續，無效或服務失敗會停止寫入。 [Python 判定](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L53-L112) · [Rust 判定](../../verifier/spartan-verify/src/main.rs#L54-L110) · [Worker 判定](../../worker/src/api.ts#L279-L288) | 固定 |
| 8 | Worker 等證明紀錄的 `accept` RPC。DO 算紀錄雜湊、指紋與卡面許可，若期間已有另一筆寫入便重算。DO 再查題目、清冊樹根、紀錄規則與每日上限，SQLite 交易寫紀錄、更新狀態與檢視、將題目標為已用。滿檔或無簽章許可等情形需要等 alarm 設好。 [預備與重試](../../worker/src/proof-log.ts#L925-L948) · [檢查與寫入](../../worker/src/proof-log.ts#L989-L1083) | 固定，重算及設 alarm 視情況 |
| 9 | 有島民證明頁時 Worker 等卡面查詢並算連結預覽版本，再回 `201`，裝置讀完回應。連線紀錄的 R2 寫入交給 `waitUntil`，證明紀錄的 R2 公布走 DO alarm。 [回應與卡面](../../worker/src/api.ts#L288-L317) · [連線紀錄](../../worker/src/api.ts#L803-L816) · [回應標頭](../../worker/src/api.ts#L847-L861) · [公布程式](../../worker/src/proof-log.ts#L943-L946) | 回應固定，卡面查詢視情況 |

Android 和 iOS 也先在裝置上出證，再送相同的 `/records`。網頁 JSON API 的 30 秒包含讀回應。Android 的連線和讀取逾時各 30 秒，iOS 設請求 30 秒、資源 5 分鐘。DO 的 20 秒探測和 35 秒轉送是相繼的期限，裝置可能較早停止等待。 [Android 流程](../../android/app/src/main/kotlin/tw/iamreal/app/flow/CardProof.kt#L1295-L1344) · [Android 逾時](../../android/app/src/main/kotlin/tw/iamreal/app/backend/Backend.kt#L145-L170) · [iOS 流程](../../ios/App/CardProofFlow.swift#L1320-L1357) · [iOS 逾時](../../ios/App/Backend.swift#L103-L106) · [網頁逾時](../../web/src/api.ts#L28-L31) · [讀取回應](../../web/src/api.ts#L162-L185)

測試網站用一個 Container application 和兩個有固定名稱的實例。驗證只用 `proof`，清冊建樹只用 `crl-tree`，各為 1 vCPU、3,072 MiB、4,000 MB 磁碟，`max_instances: 2`。映像內已有兩把驗證金鑰，Python 依請求啟動子行程，每次保留一把。休眠由程式呼叫 `setInactivityTimeout(5 分鐘)` 設定，期限自 DO 變成不活躍開始。 [Wrangler 設定](../../worker/wrangler.jsonc#L67-L95) · [實例名稱和期限](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/src/proof-container.ts) · [映像](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container.Dockerfile#L17-L25) · [Cloudflare 閒置期限](https://developers.cloudflare.com/containers/api/durable-object-container/#setinactivitytimeout)

## 既有量測

| 量測 | G2（秒） | G3（秒） | 範圍與出處 |
|---|---:|---:|---|
| 12-12 測試網站與測試版 app | 約 10（未分代） | 約 10（未分代） | 票文沒有分代或逐筆資料。 [#1433](https://github.com/iamreal-tw/iamreal/issues/1433) |
| 12-12 本機網頁送出到 `201`，首次／換代 | 4.96（首次） | 6.04（換代） | `79764950`、假卡、Chrome、Vite／workerd 加原生 Python 服務。 [12-12 樣本](#12-12-本機網頁樣本) |
| 同組，暖實例且同代 | 0.69 | 0.80 | Python HTTP 的服務時間為 0.639、0.748 秒。 |
| 同組，金鑰等待 | 4.253 | 5.228 | 子行程啟動後到 `ready`。冷／換代的 Python HTTP 服務時間為 4.907、5.993 秒。 |
| 12-09 原生單執行緒 CLI，載入／暖驗證 | 4.98–5.35／0.71–1.03 | 6.06–6.50／0.81–1.25 | 每代三個新行程、每個暖驗五次，峰值 RSS 1.14／1.35 GiB。另一次本機 HTTP 壓測，兩代交錯四筆最慢 21.94 秒，同代相鄰四筆最慢 12.26 秒。 [後端驗證量測](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/docs/proof-verification.md#載入金鑰與驗一份證明) · [排隊對照](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/docs/proof-verification.md#兩代同時送出) |
| 12-08 舊電路 Mac 原生驗證含載入 | 2.668–2.720 | 3.295–3.355 | 較早的電路，使用預設 Rayon 執行緒數。另量七次方清冊雜湊的 G3 變體 3.316 秒。 [出證遷移量測](proof-migration-measurements-2026-12-08.md#mac-上的時間與記憶體) |

### 12-12 本機網頁樣本

同一原生服務依序驗 G2、G2、G3、G3，各一次。Python 啟動至監聽約 0.065 秒，HTTP 轉送到 accept 為 5–6 ms（含 loopback 與 accept 排隊），前置代理收件到關閉連線減去 Python 的服務時間合計 44–47 ms，涵蓋 Worker、寫入與其餘往返。這個差值無法單獨拆出 SQLite 或卡面查詢。資料來自任務提供的 12-12 本機量測紀錄 `webfb-slow-steps.md`／`webfb-local.log`（原始檔未入庫），其中本機前置代理請求編號 45、97、145、197 各對應 Python 診斷編號 3、4、5、6。可用假卡重跑同一類路徑。 [瀏覽器與 workerd 假卡測試](../../web/docs/run-and-test.md#L69-L74) · [直接重播假卡參考](../../worker/test/records-real.test.ts#L28-L82) · [本機前置代理](../../web/test/e2e/worker-site.ts#L94-L129) · [測試建置診斷](../../worker/test-build/index.ts#L141-L176) · [Python 診斷](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L126-L172)

從 12-08 起的研究也量了出證前後可重疊的區間。12-12 同一批網頁樣本的見證加出證用 G2 24.39–24.51、G3 29.44–29.54 秒。12-09 桌機 Chrome、Firefox、Safari 測得載入 prover 起算至出證完成 G2 24.12–26.69、G3 28.64–31.76 秒。12-10 iPhone 14 Pro 預設六執行緒，含見證、出證及組請求 G2 4.146–4.668、G3 4.625–4.693 秒。12-10 Android Galaxy A07 以單執行緒量到的出證區間，完成的 G2 兩筆 24.228–25.287、G3 三筆 25.524–27.062 秒，另有一筆 G2 在解壓與出證期間由系統結束。這些區間反映裝置上可供重疊的時間，瀏覽器建樹與裝置出證的 RSS 也各屬裝置端。 [桌機量測](browser-proof-measurements-2026-12-09.md) · [iPhone 量測](proof-migration-measurements-2026-12-08.md#整合版的-iphone-實機量測2026-12-10) · [Android 量測](proof-migration-measurements-2026-12-08.md#L67-L82) · [裝置出證記憶體](proof-memory-peak-2026-12-12.md) · [瀏覽器建樹](browser-tree-build-2026-12-12.md)

測試網站缺少同一請求下的 Worker 收件、各 DO 往返、映像啟動、HTTP 轉送排隊、金鑰載入、驗證、SQLite 寫入及回應各段數字。測試網站約 10 秒和本機樣本的差值無法歸給其中一段。 [#1433](https://github.com/iamreal-tw/iamreal/issues/1433) · [雲端架構](https://developers.cloudflare.com/containers/concepts/architecture/)

## 本機重測

| 單一金鑰行程（各列三筆） | 到 `ready` 的金鑰等待（秒） | 已載入後的驗證管線往返（秒） | 呼叫 Python 驗證至判定（秒） |
|---|---:|---:|---:|
| G2 首次 | 4.249–4.322 | 0.657–0.668 | 4.918–4.985 |
| G2 同代 | — | 0.639–0.647 | 0.639–0.647 |
| G3→G2 | 4.245–4.308 | 0.666–0.787 | 4.933–5.115 |
| G3 首次 | 5.256–5.267 | 0.764–0.886 | 6.021–6.157 |
| G3 同代 | — | 0.744–0.775 | 0.745–0.775 |
| G2→G3 | 5.218–5.534 | 0.781–0.814 | 6.027–6.333 |

全部 18 筆判定為 `valid`。同代重用只花暖驗證時間。換代的金鑰等待和新服務首次載入相近，另有收掉舊行程的時間，已含在右欄。

| 雙金鑰預載順序（各一輪） | 兩把依序啟動到就緒（秒） | 兩把就緒、尚未驗證的 RSS（MiB） | 兩代各驗一筆後的 RSS（MiB） | 取樣峰值（MiB） |
|---|---:|---:|---:|---:|
| G2、G3 | 4.263 + 5.431 = 9.694 | 2,188.2 | 2,573.7 | 2,573.7 |
| G3、G2 | 5.228 + 4.233 = 9.461 | 2,188.3 | 2,573.8 | 2,573.8 |

量測程式讓兩個驗證子行程都先收到 `ready`，再各驗一份假卡證明，四份全通過。這次依序載入，兩把同時反序列化的峰值待測。記憶體數字含 Python 和兩個 Rust 子行程，採 macOS RSS 加總，Linux 可用餘裕待量。 [重跑本機量測](#重跑本機量測)

macOS 27.2.1 arm64、Python 3.14.6，原生 `spartan-verify` 從上述基準以 Rust 1.99.1、`--locked --release` 離線重建。重用已按規格重建的 G2、G3 `empty` 假卡證明及預期公開輸入。測前核對兩把驗證金鑰的釘住摘要，檔案快取已暖。單行程兩種起始順序各跑三輪，每輪首次、同代、換代各一筆。服務總時間從呼叫 `Verifier.verify` 到 `valid`，含建立及回收子行程。金鑰時間從建立子行程後的管線等待到 `ready`，驗證時間從送管線封包到判定。 [Python 驗證服務](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L34-L112) · [預置輸入與重跑指令](#重跑本機量測)

沙箱拒絕 Docker socket、Python 在 `127.0.0.1` 的臨時埠監聽，離線工作區安裝亦缺 lockfile 指定的套件。因此以 `container-verify.py` 的 `Verifier` 類別直接送假卡封包。這次涵蓋驗證程式和管線，缺少 HTTP、workerd、Docker/Linux、寫入和回應 `201`，亦無冷檔案快取樣本。可在有 Docker 的環境照既有流程補跑，讓假卡測試 Worker 接本機映像。量首次時，先送有效的第一筆再跑會暖金鑰的負例。 [Docker 和本機 Worker 重跑方式](../../worker/docs/proof-verification.md#重跑) · [本機驗證接線](../../worker/test/records-real.test.ts#L28-L82)

## 做法與估計

把一次無併發的冷送出寫成 `B + C + K`。 `B` 是金鑰已在記憶體時的整段送出，`C` 是實例從停止到 HTTP 就緒的額外等待，`K` 是載入當代金鑰。暖實例換代是 `B + K` 加收掉舊行程的時間，併發另加排隊。可重疊的 `L` 從提前請求到達 Worker 計到送出到達驗證路徑。下面的 `B=1、C=4、K=5 秒` 是用來比較的假設，恰好合成 10 秒。雲端各段仍需實測。本機暖送出的 0.69–0.80 秒及金鑰載入 4.25–5.53 秒提供本機尺度。 [既有量測](#既有量測) · [本機重測](#本機重測)

| 做法 | 預期縮短與剩餘秒數 | 要改哪裡、成本和風險 |
|---|---|---|
| 驗證 Container 啟動時載入兩代 | 暖實例換代少約一把金鑰的時間，本機對應 4.25–5.53 秒，示例 6→1 秒。同代已暖約省 0 秒。首次若兩把串行且等齊，增加另一把載入時間，示例 10→15 秒，可配合提前叫醒把等待移到送出前。 | 在 Python 為 `proof` 初始化兩個驗證子行程，分清 HTTP 就緒和金鑰就緒。清冊實例維持原先啟動方式。現行送出限流照走，每次啟動會多讀一把金鑰、增加 CPU，沒有送出時若被提早叫醒也付出兩把的成本。須量載入與暖驗的 cgroup 峰值、OOM 重啟、預載失敗與現有 20／35 秒期限。1 vCPU 上並行載入的收益待量。 |
| 發題目成功時由 Worker 提早叫醒 | 若只啟動 HTTP，最多省 `min(L,C)`，示例最多 4 秒、剩 6 秒。若同時載好所需金鑰且在送出前仍暖，最多省 `min(L,C+K)`，示例最多 9 秒、剩 1 秒。後者以提前載入所需一代為前提。現行題目請求無代別，若依序預載兩把且需等齊，到送出仍要等 `B + max(0, C + K_G2 + K_G3 − L)`，示例為 `1 + max(0, 14 − L)` 秒。 | 在 `postChallenge` 成功後用 `ctx.waitUntil` 呼叫內部預熱，題目回應維持原路徑。題目可早於讀卡、確認及出證，也可能重拿，超過閒置期限會再冷。只拿題目的人也會啟動或延長運轉，現有每來源限流不足以限制總運轉時間。先以總額、冷卻與合併重複請求控制預熱，再觸及驗證 DO。 [發題目](../../worker/src/api.ts#L230-L236) · [網頁預先取題目](../../web/src/flow.ts#L888-L904) · [iOS 預先取題目](../../ios/App/CardProofFlow.swift#L539-L559) · [Android 預先取題目](../../android/app/src/main/kotlin/tw/iamreal/app/flow/CardProof.kt#L420-L440) |
| 裝置開始算證明時叫醒 | 同樣最多省 `min(L,C)` 或 `min(L,C+K)`。示例若 HTTP 和當代金鑰都提前準備，12-12 桌機與 Galaxy A07 完成樣本都有約 24 秒以上可重疊，示例可把 10 秒縮到 1 秒。iPhone 14 Pro 若只有 4.1–4.7 秒提前量，示例約剩 5.3–5.9 秒，觸發請求的網路延遲還會縮短可重疊時間。 | 三端在出證起點發一筆非阻塞請求，Worker 驗證短期、一次性的預熱資格後，以已知代別觸發相同的 `proof` 實例。設獨立限流和全站預熱額度，去重在觸及 DO 之前完成，已在忙時避免預熱切換金鑰擋住送出。比發題目更貼近送出，取消、出證失敗或裝置離線仍有空轉；新增往返、CPU 和相容性變數。 [三端觸發位置](#送出的時序) · [裝置時間](#12-12-本機網頁樣本) |
| 延長閒置期限，例如 5 → 10 分鐘 | 只有原本會停、新期限內仍暖的請求受益。同代省 `C+K`，示例 10→1；換代省 `C`，示例 10→6；原本已暖或依然已停則省 0。用實測的間隔分布與代別交替率估整體收益。 | 只調 `proof` DO 的 `setInactivityTimeout`，保持清冊實例原期限。維持現有送出限流，也沒有新的公開觸發點。每次閒置多計一段實例運轉時數，少一次初始化時可省載入 CPU。少量合格送出就能讓實例維持更久。 [閒置期限](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/src/proof-container.ts#L5-L8) · [Cloudflare 閒置期限](https://developers.cloudflare.com/containers/api/durable-object-container/#setinactivitytimeout) |
| 常駐一個驗證實例 | 若保留最近一代，閒置後同代省 `C+K`、換代省 `C`，示例 10→1／6 秒。若兩代均常駐，穩定期兩代皆約 `B`，示例約 1 秒。部署、故障或遷移後仍要重新啟動。 | 維護者控制的排程或 DO alarm 在期限前維持固定 `proof`，故障後重新叫醒，`crl-tree` 照原路徑。避免靠公開請求續命。實例在沒人過卡時仍持續計配置的記憶體和磁碟，CPU 按實際使用另計。單實例的排隊和現有入口限流仍存在，須處理停機與保溫失敗。 [Cloudflare 實例路由](https://developers.cloudflare.com/containers/configuration/scaling-and-routing/) · [維護期間的停止](https://developers.cloudflare.com/containers/concepts/architecture/#container-shutdown) |

題目和送出在測試環境各有每來源 30 次／60 秒的 Worker 綁定，Cloudflare 計數是依地點的近似值。全站 60 次／分鐘只算 `config?start`，題目與新增的提前叫醒請求不會自動共用這個上限。送出原有的嘗試上限和每卡每日上限分別在驗證前和驗證後，發題目預熱會把昂貴工作移到更前面。任何預熱試作都應維持原有的送出判定，依未送出比例、運轉秒數與重複觸發率決定上限。 [Worker 設定](../../worker/wrangler.jsonc#L130-L142) · [全站上限](../../worker/wrangler.jsonc#L177-L180) · [三層限流](../../worker/docs/rate-limits.md) · [Cloudflare 限流](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

Cloudflare 對 Container 運轉期間依配置的記憶體與磁碟及實際 CPU 用量計費。主動叫醒或第一筆請求可開始計費，休眠才停止。雙金鑰在同一規格時增加的是載入 CPU 和可能的運轉時間，需升規才會提高每秒的記憶體／磁碟用量。額外 Worker、DO 呼叫和記錄本身也有各自的用量。 `waitUntil` 在 HTTP 回應或斷線後最多延長 30 秒，預熱要允許取消或失敗，送出仍能使用現有按需啟動路徑。 [Container 計費](https://developers.cloudflare.com/containers/platform/pricing/) · [Worker 背景工作](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil)

## 測試網站量測清單

- [ ] **先部署量測版 Worker 與 Container 映像，保留相同的實例規格、金鑰、驗證及紀錄規則。** Worker 重用伺服器產生的 `X-Request-Id`，把編號經 RPC 和私有 HTTP 標頭傳到驗證 DO、Python 和證明紀錄 DO。現有本機測試已示範從送到 Container 至 Python accept 的診斷。雲端只輸出階段耗時、狀態、冷暖、代別、就緒探測次數和樣本條件。預熱實驗用獨立的隨機試跑編號對齊提前請求和送出，避免把題目、IP、帳號、裝置編號、匿名編號、證明或公開輸入寫入量測紀錄。 [本機測試記錄](../../worker/test-build/index.ts#L141-L176) · [Python 記錄](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/container-verify.py#L126-L172) · [測試環境部署](../../worker/docs/deploy-test.md)
- [ ] **用同一次送出拆時間。** 裝置記送出起點、收到標頭、讀完回應，另記題目到送出及開始出證到送出的間隔。Worker 記收件、讀完 body、限流／開關、`beginSubmission`、驗證 RPC、`accept` 和卡面查詢的等待。驗證 DO 記是否已運轉、開始叫醒至端口就緒和轉送至讀完判定的往返，Python 用單調時鐘記 accept、body 完成、子行程就緒、判定和回應。證明紀錄 DO 標記重算及 alarm 等待，Worker 與 DO 的 CPU 時間用平台指標或 profiler 補。部署後的 Worker 時鐘只在 I/O 後前進，純 CPU 或同步 SQLite 段用該時鐘量到 0 無法當作耗時。 [Cloudflare 計時與剖析](https://developers.cloudflare.com/workers/runtime-apis/performance/)
- [ ] **對齊耗時，保留無法拆分的差值。** 以同一層的起訖算耗時，再依編號併表。DO 埠轉送到讀完判定的耗時減掉 Python accept 後到寫完判定的耗時，記為傳輸、代理和 accept 排隊的合計。若要拆出 Cloudflare 平台排隊，需平台追蹤或可驗證的時鐘對齊。裝置往返減 Worker 牆上時間可當作邊緣外側往返的合計。冷啟動記從要啟動到 health 就緒，與 Container 內載入金鑰分開。寫入以 `accept` RPC 牆上時間呈現，另記 DO 的 CPU、交易及儲存指標。 [Worker 計時](https://developers.cloudflare.com/workers/runtime-apis/performance/) · [雲端放置與網路](https://developers.cloudflare.com/containers/concepts/architecture/)
- [ ] **安排可重複的基線。** 每代分別等閒置停止並從狀態確認已停，量首筆；同一實例立即同代連送；再各測 G2→G3、G3→G2。加測少量交錯併發，記每筆排隊、失敗和逾時，以及有無清冊建樹重疊。各條件先收約十筆、跨時段記地區及客戶端版本，保留各筆、樣本數、中位數與最大值，累積足夠樣本才解讀尾部百分位。每筆使用新題目、固定操作種類，分批避免碰到每卡每日上限。預熱開關對照再量兩金鑰的 Linux cgroup 峰值和暖 RSS、預熱命中與空轉運轉秒數，並確認併發下的成功率與原路徑一致。另各跑一組預熱後取消、重複觸發及等到閒置期限才送出的對照，記實際啟動次數、額度拒絕數與無送出的運轉時間。 [現有容量測法](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/docs/proof-verification.md#兩代同時送出) · [每日上限](../../worker/docs/daily-limit.md)
- [ ] **由維護者選資料與部署範圍。** 測試網站完整走到 `201` 要由維護者安排合規真卡樣本。若先做無卡雲端量測，可用維護者限定的診斷量映像啟動、兩把公開驗證金鑰載入及記憶體。另可參考隔離的寫入量測取得儲存對照，兩者都無法替代同一次 `201` 的端到端數字。基線後才部署個別預熱選項，發題目和期限的試驗用 Worker／DO；在裝置出證起點呼叫則也要測試版網頁和 app；變更金鑰常駐策略則要新映像。完成後移除量測輸出與試驗旗標。 [ADR-0028](../adr/0028-test-site-is-a-second-environment.md#只收真卡片) · [隔離的寫入量測](../../worker/measure/README.md) · [映像部署](../../worker/docs/deploy-test.md)

## 重跑本機量測

從基準提交的根目錄執行。先照電路工具鏈說明重建兩代金鑰和假卡向量，或將 `build` 指到已重建、帶 `vk/` 的輸出。原生 verifier 用 Cargo 鎖檔建置。以下 Python 取 RSS 的部分使用 macOS `libproc`。 [固定工具鏈與假卡輸入](../../circuits/card-proof/README.md) · [金鑰與 verifier 重建](../../worker/docs/proof-verification.md#重跑)

```sh
scratch=$(mktemp -d)
build="$scratch/card-proof"
verifier/spartan-verify/rebuild-keys.sh "$build"
cargo +1.99.1 build --locked --release \
  --manifest-path verifier/spartan-verify/Cargo.toml --target-dir "$scratch/verifier"

python3 - "$scratch/verifier/release/spartan-verify" "$build" <<'PY'
import ctypes
import hashlib
import runpy
import sys
from subprocess import DEVNULL, PIPE, Popen
from os import environ, getpid
from pathlib import Path
from threading import Event, Thread
from time import perf_counter

command, build = map(Path, sys.argv[1:])
service = runpy.run_path("worker/container-verify.py")
inputs = {}
for bits, (digest, (size, count)) in zip((2048, 4096), service["CIRCUITS"].items()):
    case = build / str(bits) / "empty"
    body = (case / "card.proof").read_bytes() + (case / "expected.bin").read_bytes()
    assert len(body) == size + 32 * count
    with (build / "vk" / (digest + ".vk")).open("rb") as key:
        assert hashlib.file_digest(key, "sha256").hexdigest() == digest
    inputs[bits] = digest, body

task_info = ctypes.CDLL("libproc.dylib", use_errno=True).proc_pidinfo
task_info.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int)

def rss(*verifiers):
    pids = [getpid()]
    for verifier in verifiers:
        if (child := verifier.child) is not None:
            pids.append(child.pid)
    total = 0
    for pid in pids:
        # macOS proc_taskinfo: six uint64 fields followed by twelve int32 fields.
        row = (ctypes.c_uint64 * 12)()
        size = ctypes.sizeof(row)
        if task_info(pid, 4, 0, ctypes.byref(row), size) != size:
            raise OSError(ctypes.get_errno(), "proc_pidinfo failed")
        total += row[1]
    return total / 1024**2

class TimedVerifier(service["Verifier"]):
    def exchange(self, *args, **kwargs):
        start = perf_counter()
        reply = super().exchange(*args, **kwargs)
        self.stages.append(perf_counter() - start)
        return reply

    def check(self, bits):
        self.stages = []
        start = perf_counter()
        assert self.verify(*inputs[bits]) == b"valid\n"
        return [round(x, 3) for x in (*self.stages, perf_counter() - start)]

def verifier():
    return TimedVerifier(str(command), build / "vk", 10, 1, False)

for trial in range(3):
    for first, other in [(2048, 4096), (4096, 2048)]:
        one = verifier()
        try:
            for label, bits in [("first", first), ("reuse", first), ("switch", other)]:
                print("single", trial + 1, label, bits, one.check(bits), flush=True)
        finally:
            one.close()

def preload(verifier, bits):
    digest, _ = inputs[bits]
    size, count = service["CIRCUITS"][digest]
    verifier.stages = []
    start = perf_counter()
    verifier.child = Popen(
        [verifier.command, verifier.keys / (digest + ".vk"), digest, str(size), str(count)],
        stdin=PIPE, stdout=PIPE, stderr=DEVNULL,
        env=dict(environ, RAYON_NUM_THREADS=verifier.threads),
    )
    verifier.exchange(20, (b"ready\n",), "started")
    verifier.digest = digest
    return perf_counter() - start

for first, other in [(2048, 4096), (4096, 2048)]:
    stop, samples = Event(), []
    def sample():
        while not stop.is_set():
            samples.append(rss(one, two))
            stop.wait(0.05)
    one, two = verifier(), verifier()
    sampler = Thread(target=sample)
    sampler.start()
    try:
        a, b = preload(one, first), preload(two, other)
        ready = rss(one, two)
        first_verify, second_verify = one.check(first), two.check(other)
        idle = rss(one, two)
        print("dual", first, other, "load_s", round(a, 3), round(b, 3),
              "ready_mib", round(ready, 1), "idle_mib", round(idle, 1),
              "verify_s", first_verify[0], second_verify[0], flush=True)
    finally:
        stop.set()
        sampler.join()
        one.close()
        two.close()
    print("dual_peak_mib", round(max(samples), 1), flush=True)
PY
```

`single` 的秒數依序是金鑰等待（重用時省略）、驗證管線往返、服務全程。`dual` 的載入秒數含啟動子行程。兩個子行程先依序載入，兩把都就緒才各驗一筆。以 `PROC_PIDTASKINFO` 每 50 ms 左右取樣一次 Python 與兩個 Rust 子行程的 RSS，另取兩把就緒、驗完後兩個時間點。取樣可能漏掉短峰，共享頁也可能重複計入。Linux 比較時記 `memory.current`、`memory.peak` 及是否 OOM，從每輪新 cgroup 開始量。 [既有 Linux cgroup 量法](https://github.com/iamreal-tw/iamreal/blob/c55c1e2a0d6248ce3560209238f569d8cffa6a63/worker/test/container-capacity.py#L116-L123)
