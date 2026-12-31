## 驗證證明

驗證有兩條路，由 [`wrangler.jsonc`](../wrangler.jsonc) 的 `PROOF_VERIFIER` 選：`worker` 在 Worker 自己的 Durable Object 裡驗（[`worker-verifier.ts`](../src/worker-verifier.ts)），`container` 交給 Container。兩個網站都用 `worker`，`container` 是退路。兩條路讀同一份標準答案，每一案都要給標準答案的結論（[`worker-verifier-real.test.ts`](../test/worker-verifier-real.test.ts)）。`worker` 不會收下 `container` 拒絕的證明；有兩種不正常的證明，`worker` 會多拒絕或沒有結論（[和 `spartan-verify` 不同的地方](../../verifier/spartan-verify-stream/README.md#和-spartan-verify-不同的地方)）。清冊樹兩種設定都由 Container 建。

### 在 Worker 裡驗

`verifier/spartan-verify-stream` 編成的 wasm 和兩代的精簡金鑰跟著 Worker 一起上傳，不用另外的機器，也就沒有叫醒和拿不到機器的問題。這樣安排的理由：

- **每一版電路 4 個物件（`WORKER_VERIFIERS_PER_ISSUER`）。** 驗一筆是幾秒的純計算，這段時間同一個 isolate 做不了別的事，所以不放在寫紀錄的物件裡。Cloudflare 只說同一個 Worker 的物件可能共用 isolate（[記憶體裡的狀態](https://developers.cloudflare.com/durable-objects/reference/in-memory-state/)），沒有保證會分開；試驗時不同名字的物件都在不同的 isolate。要是和寫紀錄的物件落在一起，寫入會多等幾秒，或那一次沒有結論，但不會收下錯的證明，也不會寫壞紀錄。所以先不拆成另一個 Worker：拆開要多一份部署和權限。`submit_timing` 的 `verifier_isolate` 和 `proof_log_isolate` 相同，而且寫入真的因此變慢或失敗時，再重新考慮拆開。哪一個物件由題目的亂數決定，所以每個收件的 isolate 算出來的都一樣，不同題目平均分散，發題目時預先載入的就是送出時要用的。同一個物件剛好同時分到兩筆時，後一筆排隊，等的時間算在第一次的 15 秒裡。第二次從其他物件裡，挑這個 isolate 手上最少的，一樣少就隨機
- **金鑰掛在 isolate，不掛在物件。** Cloudflare 幾秒就可能重建物件，isolate 還在，金鑰不用重載。同一個 isolate 裡的兩個物件不會同時載入同一把：後來的等前一個載完，連續看 100 次（每次隔 50 毫秒）都沒有新的進度，才當它被停掉了，自己載入。一分鐘以上沒有進度的，不用再看就接手。兩代落在同一個 isolate 時，兩個 wasm 的記憶體合計約 103 MiB，加上約 11 MB 的壓縮金鑰。試驗時這樣跑 7 筆沒有超過 128 MB 的上限，但很接近，所以上線後要看 `exceeded_memory`
- **同一種發證金鑰有兩版電路時，一個 isolate 只留一把金鑰。** 每一版有自己的物件（第二版叫 `g3v2-1`），所以平常不會換來換去。限制：物件要是真的落在同一個 isolate，每發一個題目都會把幾把金鑰輪流載入一遍，那時送出的證明要等，可能等到回 `busy`。試驗時沒有看過物件落在一起，第二版上線後要看 `verifier_unavailable` 和 `busy` 有沒有變多。每多一版，壓縮金鑰就再占幾 MB，兩把同代的 wasm 又比現在的兩代合計更大，照兩代各留一把的做法估計會超過 128 MB。**兩把同代金鑰的記憶體和時間還沒在 Cloudflare 上量過**：要等有第二版電路的真金鑰，在測試網站量到之後寫在這裡
- **沒有結論就不是「不成立」。** 金鑰核對不過、讀金鑰出錯、wasm 中止、物件被 Cloudflare 停掉，都丟掉那個 wasm，換一個物件再試一次。兩次都只是等太久時算忙碌，不算故障
- **第一次最多等 15 秒，連同第二次共 25 秒。** 2026-12-26 在 Cloudflare 量到載入金鑰加驗證最慢 13 秒

2026-12-26 用試驗的 Worker 在 Cloudflare 上量到，金鑰已載入時 G2 約 3.1 秒、G3 約 4.8 秒，連同載入約 5.5 秒和 6.5 秒，wasm 的記憶體 47 MiB 和 56 MiB。那時還沒有在 wasm 裡核對金鑰的 SHA-256，正式版的載入會再久一點。

同一天在測試網站用真卡片送出三筆，後端時間是 6.5 秒（第一筆）、5.3 秒（42 秒後）、7.0 秒（再隔 57 分鐘），都收下，沒有 `verifier_unavailable`。後端時間是即時輸出裡 `records` 那一次請求的 `wallTime`，含驗證、寫入和回應後的收尾，不含裝置到 Cloudflare 的網路。沒有分是哪一代，也沒有記是不是冷啟動。

同一天另在試驗的 Worker 用 G3 的測試證明量吞吐量：每代 4 個物件，每分鐘約驗完 35 筆，同時送出 8 筆時最慢 14.0 秒。

### 停收某一版電路

電路表（`protocol/src/circuits.ts`）的每一版都驗得過，用過的列不刪，已公布的紀錄才查得到自己的金鑰。新紀錄還能用哪幾版，由 [`src/record-circuits.ts`](../src/record-circuits.ts) 決定：在那個網站的 `CIRCUITS_STOPPED` 寫上電路的名字和日期，題目的日期從那一天起的紀錄就不收。

- 看題目的日期，是為了讓午夜前拿到題目的人還送得出去
- 同一個 PR 把最低 app 版本（`src/min-app.ts`）從同一天起調高（ADR-0035）
- 補漏洞要立刻停收時，寫一個已經過去的日期

### 部署後的檢查

每個版本部署後，每分鐘的排程讓它用 Worker 裡的驗證程式驗每一版電路各一筆成立、一筆改過一個位元的標準答案，結果寫到公開檔 `verifier/check.json`。通過之後這個版本不再驗，連續 10 次沒過也停下。只算這個版本的程式驗出來的：部署後，還在忙的物件最多會繼續跑 5 分鐘的舊程式（[程式更新](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)）。兩個網站都做，不管 `PROOF_VERIFIER` 是什麼，所以退回容器的時候也看得到它在那個環境能不能用。部署測試網站的工作流程會等這個檔，8 分鐘內沒有通過就失敗。沒有通過的原因在即時輸出的 `verifier_check_failed`。**正式網站的部署不等它**，所以每次部署正式網站之後，維護者跑一次。版本是部署紀錄裡 wrangler 印的 `Current Version ID`：

```sh
node --experimental-strip-types worker/scripts/wait-for-verifier-check.ts production <部署的版本>
```

### 退回容器

1. 把那個網站的 `PROOF_VERIFIER` 改成 `container`。正式網站只改這一個。測試網站要接住真卡片時，`VERIFIERS_KEPT_AWAKE` 同時改成 `1`，理由在下一節
2. 照平常的方式部署。只改設定，不用動程式和資料，物件裡沒有存東西
3. 送一筆。即時輸出的 `verifier_unavailable` 沒有 `g2-1` 這種名稱（那是 Worker 裡的物件），Cloudflare 儀表板上兩個 `primary` 是 Running

來不及等部署時，在儀表板的 Worker 設定改同一個變數，立刻生效，下一次部署會改回 `wrangler.jsonc` 的值。設成別的值時，送出一律回 500。測試在 `worker-verifier-real.test.ts`：同一個 Worker 只改設定，就由容器驗。

### 用容器驗

Worker 依規格重建 Tom-256 公開輸入，經 Durable Object 把證明和公開輸入交給 Container。Container 執行獨立驗證也使用的 `spartan-verify`。Worker 讀到回應結尾後，逐位元組比對 `valid\n` 或 `invalid\n`，只保留最多 8 個位元組。驗證成立才進入紀錄寫入流程。證明驗不過回 `400 proof`，逾時、斷線及格式錯誤等驗證服務問題會阻止寫入。 [證明驗證規格](../../spec/proof-verification.md)

### 分代驗證與提早載入金鑰

每個網站各有一個私有 Container application、一份映像和 `ProofContainer` 類別。每一代發證者有一個主要實例和一個備用實例（`proof-g2-primary`、`proof-g2-standby`、`proof-g3-primary`、`proof-g3-standby`），只載入自己那一代的驗證金鑰。`crl-tree` 只建清冊樹。每個實例 1 vCPU、3,072 MiB 記憶體、4,000 MB 磁碟，閒置 5 分鐘休眠。同時最多用到 5 個。`max_instances` 是 8，多的 3 個留給換版時還沒停掉的舊實例，沒用到就不計費。 [設定](../wrangler.jsonc)

**哪幾台一直醒著**由 `VERIFIERS_KEPT_AWAKE` 決定，只在 `PROOF_VERIFIER` 是 `container` 時有用。是 `worker` 時沒有東西會叫醒驗證的實例，還醒著的閒置 5 分鐘後休眠。它是每一代的台數：`0` 都閒置就休眠，`1` 主要的醒著，`2` 備用的也醒著。正式網站是 `1`。測試網站平常是 `0`，省下費用，要用真卡片驗的時候才改成 `1`。是 `0` 時由發題目叫醒主要的，第一筆可能要等或回 `busy`。每分鐘的排程向這幾台各送一次叫醒。已經醒著、也載入金鑰的馬上回答。被 Cloudflare 停掉的重新啟動、載入金鑰。拿不到機器時在即時輸出寫一行 `verifier_not_ready`，下一分鐘再試。一直醒著是因為從頭叫醒太慢：2026-12-26 在測試網站同時叫醒 8 個休眠的實例，3 個拿不到機器，1 個等了約 40 秒，4 個約 67 秒，而網頁和兩個 app 送出最多等 65 秒，#2049 之前的 app 是 30 秒。同樣的理由，休眠中的備用實例多半來不及接住第一筆，尖峰要靠它時設 `2`。

**送出只交給準備好的實例**，先問主要的，再問備用的（[`verify.ts`](../src/verify.ts)、[`proof-container.ts`](../src/proof-container.ts)，測試在 [`proof-container.test.ts`](../test/proof-container.test.ts)）。這樣做的理由：

- 每次都實際問容器準備好了沒有，不靠物件記得的狀態。物件閒置就離開記憶體，容器還在跑
- 失敗過的實例可以再試一次，但總次數有上限。一份讓驗證程式結束的證明，不能一直換著實例試
- 25 秒內沒有實例準備好，就回 `503 busy`，不繼續等。#2049 之前的 app 30 秒就放棄，等更久會變成 app 說沒送出、紀錄卻寫入了。之後的 app 和網頁等 65 秒，但從頭叫醒約 67 秒，等滿也不一定趕得上。`busy` 可以用同一份內容再送，每次重送各算一次題目的送出次數。在同一個請求裡換實例只算一次

**發題目時**在背景確認主要的實例，最多看 20 秒。主要的還在載入就不動備用的，起不來或手上有一筆在驗，才叫醒備用的。超過 20 秒才失敗的，由送出時叫醒：主要的沒準備好，送出就會問到備用的。題目請求沒有世代，所以兩代都確認。全站另用 `Starts` 的 `verifier-warmup` 物件限制每個 UTC 分鐘最多確認一次，只保存最後放行的分鐘，沒有請求或持卡人的欄位。

Durable Object 等叫醒的期限（`proof-container.ts` 的 `WARM_TIMEOUT_MS`）要比 Python 載入金鑰的上限（`container-verify.py` 的 `KEY_LOAD_TIMEOUT_SECONDS`，120 秒）長。Python 一次只處理一個請求，物件若先放棄，接下來的就緒探測會卡在還沒載完的金鑰後面。載入由 Durable Object 自己的 `waitUntil` 留住，Worker 那一端斷線後仍會做完。 [物件的背景工作](https://developers.cloudflare.com/durable-objects/api/state/#waituntil)

Cloudflare 有時一時給不出實例，回「There is no container instance that can be provided to this Durable Object, try again later」。這時 `start()` 照樣正常返回，之後 `running` 變回 `false`，接著的呼叫都失敗。所以要一直重新啟動。相反的情況是容器在跑卻一直不回答，每分鐘的排程又讓它不會閒置休眠，所以超過期限就把它關掉重來。 [容器的啟動和 `running`](https://developers.cloudflare.com/durable-objects/api/container/)

**位置。** `constraints.regions` 是 `APAC`，容器只開在亞太區。物件第一次建立時帶 `locationHint: "apac"`，因為物件建立後不會搬，而排程可能從任何地方執行。這個提示 Cloudflare 只盡力照做。Cloudflare 的文件沒有寫亞太區沒有機器時是等待還是報錯，部署到測試網站後要實測。 [容器的位置](https://developers.cloudflare.com/containers/concepts/placement/) · [物件的位置](https://developers.cloudflare.com/durable-objects/reference/data-location/)

**換版部署之後多久會好。** 部署指令成功只表示換版開始，容器之後才逐台換掉。 [容器的換版](https://developers.cloudflare.com/containers/configuration/rollouts/) 2026-12-24 量到的是指令完成後約 95 到 100 秒。以下照 `VERIFIERS_KEPT_AWAKE` 是 `1` 或 `2` 寫，是 `0` 時要等下一次發題目才叫醒。被換掉的主要實例最晚一分鐘後由排程叫醒，再加上啟動和載入金鑰，照上面量到的約 40 到 67 秒。所以部署後約 4 分鐘內過卡可能要等或回 `busy`，這是推算，沒有實測。拿不到機器時會更久。從每代 4 個實例的版本第一次換過來時，舊實例最多還占著 5 分鐘的名額，挑沒有人過卡超過 5 分鐘的時候部署。看好了沒有：即時輸出不再有 `verifier_not_ready`，儀表板上兩個 `primary` 是 Running。人多的時候不要部署。

### 一直醒著的費用

照 [Cloudflare 的容器定價](https://developers.cloudflare.com/containers/platform/pricing/)（2026-12-26 讀的）：記憶體每 GiB 秒 0.0000025 美元，磁碟每 GB 秒 0.00000007 美元，醒著就照配置的大小算。一台是 3 GiB 和 4 GB：

| 一直醒著的 | 每週（7 天） | 每月（30 天） |
|---|---:|---:|
| 一台 | 4.71 美元 | 20.17 美元 |
| 一個網站，`VERIFIERS_KEPT_AWAKE` 是 `1`（2 台） | 9.41 美元 | 40.33 美元 |
| 一個網站，`VERIFIERS_KEPT_AWAKE` 是 `2`（4 台） | 18.82 美元 | 80.66 美元 |

兩個網站都在 Worker 裡驗，所以平常沒有一台一直醒著。退回容器時，正式網站的 2 台每月 40.33 美元，測試網站改成 `1` 的那幾天每天 1.34 美元。以上沒有扣掉整個帳號每月內含的 25 GiB 小時記憶體和 200 GB 小時磁碟，也不含這三項：

- vCPU 只計實際用量，每 vCPU 秒 0.00002 美元。醒著但沒有證明要驗時用得很少，實際數字看帳單
- 物件留在記憶體裡的時間，[每百萬 GB 秒 12.50 美元](https://developers.cloudflare.com/durable-objects/platform/pricing/)，內含 40 萬。一個物件整個月都留著是 331,776 GB 秒，最多約 4.15 美元。每分鐘才叫醒一次，中間能不能休眠沒有量過
- 休眠的備用實例被叫醒的時間，和 `crl-tree`

iOS 的完整過卡測試在同一台 runner 跑模擬器和原生 HTTP 驗證服務。測試先送一份無效的 G3 封包載入金鑰，再啟動 App 的過卡測試。本機驗證程式用四條 Rayon 執行緒，判定期限為 20 秒。在 macOS arm64 以一份有效 G3 假卡證明量三次，載入金鑰後，一條執行緒花 0.76–0.80 秒，四條花 0.25–0.27 秒。Linux 映像容量測試使用一條執行緒、映像的 10 秒驗證時限與 35 秒的請求期限。

### 測試網站的送出耗時量測

量測期間在 `wrangler.jsonc` 的 `env.test.vars` 設 `SUBMIT_TIMING: "1"`，照[測試環境部署](deploy-test.md)部署。Worker 只在 `PROOF_LOG_KIND` 為 `test` 時接受這個開關。**量完改為 `"0"` 並重新部署。** 先請維護者在 Cloudflare 儀表板確認 Workers Logs 保存關閉，再開 Workers & Pages → `iamreal-test` → Logs → Live，篩選 `submit_timing`。 [Cloudflare 即時紀錄](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)

也可在 `worker/` 使用已放入環境的測試部署權杖（`CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`），不用 `wrangler login`。

```sh
pnpm exec wrangler tail --env test --env-file=/dev/null --format json --method POST --search submit_timing \
  | jq --unbuffered -c '.logs[]?.message[]? | strings | fromjson? | select(.event == "submit_timing")'
```

原始 tail 的請求標頭可能帶 IP，**不要保存原始輸出或貼到 issue、PR 或聊天**。只擷取 `submit_timing` 事件，回報時分享不含請求編號的彙整。這是 Worker 的即時輸出。原有連線紀錄及其保存期限見[連線紀錄](connection-log.md)。

驗收時，維護者先讓全部驗證實例閒置超過 5 分鐘，期間不取題目。照正常流程過卡，先 G2 再 G3，另一輪閒置後反過來。每筆取新題目，也用 iPhone 不停在確認畫面的更新流程量一輪。從裝置送出 `records` 到讀完回應，逐筆核對是否在 10 秒內。另記發題目到送出的間隔，區分剛部署和閒置後的第一筆。

金鑰在轉送證明之前就載入，所以 `key_loaded` 平常是 false，等候的時間看 `waited_ms`。若 `verifier_rtt_ms` 明顯高於驗證時間，需考慮就緒探測和轉送的影響。

一筆已計入題目送出次數的請求，若 Worker 準備好回應，會輸出一行 JSON。用 `id` 對應回應的 `X-Request-Id`，`issuer` 是 G2 或 G3。各耗時都是毫秒：

| 欄位 | 起訖 |
|---|---|
| `before_verify_ms` | API 進入至呼叫驗證流程，含收件、限流和首次題目檢查 |
| `cold` | 是否遇到還沒準備好的實例，或驗證時才載入金鑰。只是忙碌的不算 |
| `waited_ms` | 從問第一個實例，到開始問最後一個實例 |
| `attempts` | 沒有給出判定的實例，見[送出失敗的原因](#送出失敗的原因) |
| `verifier_status` | 最後一次轉送證明後物件回應的 HTTP 狀態，物件內部轉送失敗為 502。對外狀態另看 `records` |
| `key_load_ms` | Python 啟動驗證子行程至金鑰就緒，重用為 0 |
| `verify_ms` | Python 從開始寫入驗證封包到收到判定 |
| `verifier_rtt_ms` | 最後一次問實例至讀完判定，含就緒探測和轉送 |
| `verifier_isolate`、`proof_log_isolate` | 給出判定的物件和寫紀錄的物件各在哪個 isolate，隨機產生的代號，相同就是同一個。只有在 Worker 裡驗時才有。沒有給出判定的物件，代號在 `attempts` 那一項的 `isolate`。寫紀錄的物件在驗證前就問，寫入失敗時也看得到；來不及回答的就沒有 |
| `accept_ms` | Worker 等證明紀錄的 `accept` RPC，含紀錄規則與寫入 |
| `total_ms` | API 進入到回應準備好，未含裝置往返或後續連線紀錄寫入 |

未執行或拿不到的段落為 `null`。若金鑰已就緒，驗證服務隨後以 HTTP 回報失敗或逾時，事件仍會記下 `key_loaded` 和 `key_load_ms`。雲端 Worker 及 Durable Object 的時鐘只在 I/O 後前進，純 CPU 工作可能反映在下一段或未計入。Python 的金鑰與驗證時間另以單調時鐘計。 [Cloudflare 計時](https://developers.cloudflare.com/workers/runtime-apis/performance/)

### 送出失敗的原因

兩個網站都記，不用打開 `SUBMIT_TIMING`。有實例沒有給出判定時，即時輸出寫一行 `verifier_unavailable`，有請求編號、世代、回應的狀態碼和 `attempts`。每一項是實例的名稱、停在哪一段和原因。同一個實例連續因為同樣的理由沒收，只記一次。換了實例之後成功的也會寫，這時 `status` 是 201。

- `status` 是 `503`：沒有等到準備好的實例
- `stage`：`ready` 還沒把證明交給它，`verify` 交給它之後失敗（`no_binding` 例外，還沒交出去），`stub` 沒有拿到物件的回應
- `reason`，Worker 裡的：`key_stream` 讀不到金鑰檔、`key_rejected` 不是釘住的金鑰、`key_fault` 驗證途中讀金鑰出錯、`wasm_trap` wasm 中止、`out_of_memory` wasm 要不到記憶體、`exceeded_memory` 和 `exceeded_cpu` 物件超過平台上限、`timeout`。前四個不該出現，看到就先[退回容器](#退回容器)再查
- `reason`，容器的：`busy` 手上有一筆、`loading` 啟動或載入金鑰中、`no_instance` 拿不到機器、`not_running`、`not_listening`、`disconnected`、`timeout`、`overloaded`、`no_binding` 設定裡沒有容器、`http_<狀態碼>`、`unknown`。只用這些固定的字，不寫錯誤原本的訊息

即時輸出不保存，所以同樣的原因也累加在[驗證容器的每日加總](count-totals.md#驗證容器的每日加總)的 `unavailable`，隔天查得到是哪個實例、哪一段、幾次。

### 重新評估驗證用量

正式上線後第 2–4 週看第一次，之後每季看一次。從[維護者的本機指令](count-totals.md#驗證容器的每日加總)取正式網站的每日數字，選同一段完整的台灣日期，換算時區後對照 Cloudflare 帳單和容器用量。容器費用依帳單的記憶體、磁碟和 vCPU 用量分項看。測試網站的數字另查。 [Cloudflare 容器計費](https://developers.cloudflare.com/containers/platform/pricing/)

- 已計入題目送出次數的請求按 Worker 收件日加總，含成功和失敗。將超過 10 秒與冷啟動的筆數各除以送出總筆數，並一起看 G2、G3 各自的送出量。耗時到 Worker 準備好回應為止。要評估持卡人的等待，再看既有客戶端用時區間或在測試網站重測裝置端。冷啟動數是遇到還沒準備好的實例的筆數，換另一個實例很快驗完的也算。
- 叫醒次數和醒著的分鐘只算容器，在 Worker 裡驗時是 0。叫醒次數是驗證實例從休眠啟動到可以接請求的次數，啟動失敗的不算，每個實例各算一次。一代有任何一個實例醒著，那一分鐘就算那一代醒著，不分幾個，所以用量最多是這個數字的 2 倍。一直醒著的那一代整天都算醒著。後端在原有的叫醒和驗證請求中觀察容器，依五分鐘閒置期限更新各代的到期分鐘。在兩次更新之間逐分鐘估算哪一代醒著，兩代同一分鐘醒著就另算一分鐘重疊。用重疊分鐘除以至少一代醒著的分鐘（G2 加 G3，再減重疊），看兩代一起占用資源的程度。建樹容器不在這些數字裡。容器提前退出、Cloudflare 延後休眠或統計寫入失敗時，估計會偏離實際用量。用帳單和 Cloudflare 的容器用量交叉核對。 [Cloudflare 的閒置期限](https://developers.cloudflare.com/containers/api/durable-object-container/#setinactivitytimeout)
- 每日加總看不出哪一個尖峰曾經排隊。要確認排隊，可比對容器用量是否到達實例上限，並在測試網站重現，核對轉送時間、載入時間和判定時間。

| 看到的情況 | 調整 |
|---|---|
| 超過 10 秒的比例很低 | 維持 |
| 在 Worker 裡驗，尖峰時有很多 `busy` | 加 `WORKER_VERIFIERS_PER_ISSUER`，最多 9 |
| 用容器，冷啟動多、常超過 10 秒 | 看 `unavailable` 的原因。常是備用的還沒準備好時，`VERIFIERS_KEPT_AWAKE` 改成 `2` |
| 用容器，要省下一直醒著的費用 | 評估一個 4 GiB 容器放兩把金鑰。[雙金鑰的記憶體量測](../../docs/research/verifier-two-keys-memory-2026-12-12.md) |
| 用容器，某一代很少用 | 評估那一代不要一直醒著，要改程式 |
| 用容器，尖峰時確認有排隊（`unavailable` 有很多 `busy`） | `VERIFIERS_KEPT_AWAKE` 改成 `2`。還不夠時加實例：一起改 `INSTANCE_ROLES`（`src/verify.ts`）和 `max_instances` |

### 載入金鑰與驗一份證明

2026-12-09 在 macOS 27.2.1（arm64）用釘住版本的 Rust CLI 量測。檔案快取已暖，Rayon 使用一個執行緒。每代啟動三個新行程，每個行程將同一份有效的假卡證明驗五次。載入時間從啟動行程計到 `ready`，含讀檔、核對金鑰 SHA-256、反序列化及計算 transcript 摘要。驗證時間從送出一筆計到收到判定，含 CLI 傳輸和公開輸入比對。峰值 RSS 以行程的最大值為準。

| 發證者 | 載入金鑰 | 載入後驗一份 | 峰值 RSS |
|---|---:|---:|---:|
| G2 | 4.98–5.35 秒 | 0.71–1.03 秒 | 1.14 GiB |
| G3 | 6.06–6.50 秒 | 0.81–1.25 秒 | 1.35 GiB |

2026-12-24 在 Cloudflare 的臨時 Worker 量閒置後的載入（1 vCPU、3 GiB）。上限放寬到 120 秒的映像，閒置 5.5 分鐘後：

| 發證者 | 次數 | 載入金鑰 |
|---|---:|---|
| G2 | 9 | 4.9、5.0、7.6、7.7、10.0、14.7、14.9、16.2、17.5 秒 |
| G3 | 8 | 6.5、7.1、7.3、8.9、10.0、11.3、17.3、18.5 秒 |

同一映像另讓 4 個全新的實例同時啟動，G3 載入 7.7、9.8、20.6、24.5 秒，都成功，從送出到回應最久 29.7 秒。另有幾次剛啟動 1–2 秒內就回 502，和載入上限無關，是平台一時給不出實例（見[上面](#分代驗證與提早載入金鑰)）。同一天在上限 20 秒的映像上，G3 閒置後 4 次都超過 20 秒被切斷，不經叫醒直接送驗的 4 次都回 500，總共 24.1–24.4 秒。量到的最長載入是 24.5 秒，被切斷的那幾次實際要多久不知道。載入上限因此從 20 秒放寬到 60 秒。2026-12-26 在測試網站量到從叫醒到結束約 67 秒，離 60 秒的載入上限太近，再放寬到 120 秒。

載入金鑰占了第一筆的大半時間，所以同一個實例的後續請求共用已載入的金鑰。以下交錯測試量的是分代前共用一個實例的情況，換代時先釋放舊金鑰再載入另一把。

### 兩代同時送出

在 macOS arm64 直接啟動與映像相同的 Python HTTP 服務，以假卡證明從 loopback 送出。每批啟動一個新的服務，檔案快取已暖。請求依表列順序每隔 50 毫秒啟動，並行等待回應。各筆時間從開始送出計到收到判定，客戶端的 socket 逾時設為 35 秒。

| 啟動順序 | 最慢的有效判定 | 結果 |
|---|---:|---|
| G2、G3 | 11.35 秒 | 2 筆通過 |
| G2、G2、G3、G3 | 12.26 秒 | 4 筆通過 |
| G2、G3 交錯，共 4 筆 | 21.94 秒 | 4 筆通過 |
| G2、G3 交錯，共 6 筆 | 32.98 秒 | 6 筆通過 |
| G2、G3 交錯，共 8 筆 | 33.62 秒 | 6 筆通過，末兩筆分別約在 1 毫秒內重置連線及中斷寫入 |

同樣四筆，按代別相鄰時只要換一次金鑰，交錯時要換三次。這是分代前的數字。現在一個實例只有一把金鑰，也一次只收一筆，不在 Python 排隊。

測試網站部署規格為 1 vCPU、3 GiB（`memory_mib: 3072`）。建置同一映像時，Linux CI 用 1 vCPU、2 GiB 的上限跑兩代向量和假卡寫入測試。原生驗證行程量到的峰值為 1.35 GiB。Cloudflare 在建立這個 Container application 時要求每個 vCPU 至少 3 GiB，演練時 1 vCPU、2 GiB 收到 `VALIDATE_INPUT`。 [Cloudflare 自訂 Container 規格](https://developers.cloudflare.com/changelog/post/2026-09-29-remove-disk-to-memory-ratio/)

上述時間來自原生行程及本機 HTTP 往返。Cloudflare 的映像冷啟動、實際綁定及測試網站的端到端時間另由部署演練驗證。

### 重跑

從程式庫根目錄執行。先照電路工具鏈的說明準備建置環境，用新的輸出目錄重建假卡及金鑰。重建會核對金鑰摘要。 [電路的工具鏈與重建步驟](../../circuits/card-proof/README.md)

```sh
build=$(mktemp -d)
verifier/spartan-verify/rebuild-keys.sh "$build/card-proof"
cargo +1.99.1 build --locked --release \
  --manifest-path verifier/spartan-verify/Cargo.toml --target-dir "$build/verifier"
verifier="$build/verifier/release/spartan-verify"
keys="$build/card-proof/vk"

for bits in 2048 4096; do
  fixture="$build/card-proof/$bits/empty"
  key="$build/card-proof/$bits/verifying.key"
  digest=$(shasum -a 256 "$key")
  python3 worker/test/measure-verifier.py "$verifier" "$key" "${digest%% *}" "$fixture"
done

python3 worker/test/container-capacity.py "$build/card-proof" 2 4 6 8 --verifier "$verifier"
```

要用和 CI 一樣的 Docker 資源限制驗證向量、假卡寫入及與 Go 的清冊索引逐位元組比對，先建映像，再啟動測試。這兩步只用本機 Docker。 [Linux 映像測試](../test/check-container.sh)

```sh
node --experimental-strip-types worker/scripts/build-container.ts "$keys" iamreal-proof-verifier:check
IAMREAL_SPARTAN_VERIFY="$verifier" IAMREAL_SPARTAN_KEY_DIR="$keys" \
  worker/test/check-container.sh iamreal-proof-verifier:check "$build/card-proof/4096/empty"
```

### 建樹時送出證明

測試金鑰簽出一份 340,000 筆、16,659,075 位元組的 G2 假清冊。鏡像用的讀取程式驗章、整理並打包成 6,800,000 位元組。每輪先驗一份 G3 假卡證明載入金鑰，再驗同一份證明。送完建樹輸入後等 200 毫秒，每隔 50 毫秒送出一筆證明，順序是三筆 G3 和一筆 G2。

隔離前的 Linux Docker 對照用單一實例，限制 1 vCPU、2 GiB。兩輪建樹分別是 19.11 秒和 36.11 秒。第一輪四份證明都通過，最慢 25.84 秒。第二輪四筆都等到 35 秒逾時。共用單執行緒服務時，建樹的時間會加在每筆排隊的驗證前面。 [19.11 秒的對照](https://github.com/iamreal-tw/iamreal/actions/runs/48328454809/job/148395944313) · [36.11 秒的對照](https://github.com/iamreal-tw/iamreal/actions/runs/48331460372/job/148404893878)

隔離後的 Linux CI 從同一映像啟動兩個 Docker 實例，各限 1 vCPU、2 GiB。測試要求樹根成功回傳，四筆證明都在建樹期間送出，而且全在 35 秒內取得有效判定。每個實例各記 cgroup 記憶體峰值，包含檔案快取。Cloudflare 映像啟動及實際綁定的時間另由部署環境量測。

隔離後在 macOS arm64 以兩個原生 HTTP 服務量一輪，建樹耗時 24.43 秒。G3 首筆含載入金鑰是 6.22 秒，暖金鑰是 0.76 秒。四份併發證明各花 0.77、1.46、2.15、7.15 秒，都在樹根回傳前驗完。以 50 毫秒取樣服務與子行程的合計 RSS，驗證端峰值 1,211.6 MiB，建樹端峰值 52.6 MiB。

重跑時先照上一節重建金鑰及建置映像，再產生假清冊的建樹輸入。下列命令只經本機 loopback。

```sh
node --experimental-strip-types worker/test/container-capacity-fixture.ts "$build/tree.bin"
python3 worker/test/container-capacity.py "$build/card-proof" 4 \
  --image iamreal-proof-verifier:check --tree-keys "$build/tree.bin"
```

用原生指令量測時，沿用上面的 `verifier`，另建本機的建樹指令。

```sh
cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml \
  -p iamreal-device-checks --bin iamreal-crl-root
python3 worker/test/container-capacity.py "$build/card-proof" 4 4 4 \
  --verifier "$verifier" --tree-builder device-core/target/release/iamreal-crl-root \
  --tree-keys "$build/tree.bin"
```
