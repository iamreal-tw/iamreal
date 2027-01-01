## 驗證證明

證明在 Worker 自己的 Durable Object 裡驗（[`worker-verifier.ts`](../src/worker-verifier.ts)）。每天的獨立驗證用另一支程式 `verifier/spartan-verify`（ADR-0030）。兩支讀同一份標準答案，每一案都要給標準答案的結論（[`worker-verifier-real.test.ts`](../test/worker-verifier-real.test.ts)）。Worker 不會收下 `spartan-verify` 拒絕的證明；有兩種不正常的證明，Worker 會多拒絕或沒有結論（[和 `spartan-verify` 不同的地方](../../verifier/spartan-verify-stream/README.md#和-spartan-verify-不同的地方)）。

以前另有一條交給 Cloudflare Container 驗的路，2026-12-31 拿掉（[#2069](https://github.com/iamreal-tw/iamreal/issues/2069)）。所以 Worker 裡的驗證出問題時沒有別條路可換，做法見[驗證出問題時](#驗證出問題時)。

### 在 Worker 裡驗

`verifier/spartan-verify-stream` 編成的 wasm 和電路表每一版的精簡金鑰跟著 Worker 一起上傳，不用另外的機器，也就沒有叫醒和拿不到機器的問題。這樣安排的理由：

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

每個版本部署後，每分鐘的排程讓它用 Worker 裡的驗證程式驗每一版電路各一筆成立、一筆改過一個位元的標準答案，結果寫到公開檔 `verifier/check.json`。這些證明一筆一筆送：物件要是落在同一個 isolate，同時送的會互相排隊，排在後面的等過期限就沒有判定（#2192）。照上面 2026-12-26 量到的每筆時間估，四版電路的一次檢查約半分鐘到一分鐘，還沒在 Cloudflare 上量過。通過之後這個版本不再驗，連續 10 次沒過也停下。只算這個版本的程式驗出來的：部署後，還在忙的物件最多會繼續跑 5 分鐘的舊程式（[程式更新](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)）。兩個網站都做。部署測試網站的工作流程會等這個檔，8 分鐘內沒有通過就失敗。沒有通過的原因在即時輸出的 `verifier_check_failed`。**正式網站的部署不等它**，所以每次部署正式網站之後，維護者跑一次。版本是部署紀錄裡 wrangler 印的 `Current Version ID`：

```sh
node --experimental-strip-types worker/scripts/wait-for-verifier-check.ts production <部署的版本>
```

### 驗證出問題時

看到 `key_stream`、`key_rejected`、`key_fault`、`wasm_trap`（[送出失敗的原因](#送出失敗的原因)），或送出一直回 `500`、`503 busy` 時：

1. **先停止收過卡**，照[怎麼停止、更改停止原因和恢復](pause-and-resume.md#怎麼停止更改停止原因和恢復)。驗證程式只是跑不起來時，選平常的停止。懷疑它收下了不該收的證明時，選證明本身不再可信。停止收過卡不影響已經寫入的紀錄和頁面
2. 查原因：即時輸出的 `verifier_unavailable`、`verifier_not_warm` 和 `verifier_check_failed`，前幾天的看[驗證的每日加總](count-totals.md#驗證的每日加總)
3. 修好後照平常的方式部署，等[部署後的檢查](#部署後的檢查)通過，再恢復收過卡

正式網站不能從儀表板退回還有 Container 的版本：Cloudflare 不讓版本退到刪除 Durable Object 類別之前（[退版的限制](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)）。要用舊的程式時，改程式再部署。

### iOS 的完整過卡測試

測試在同一台 runner 跑模擬器和原生 HTTP 驗證服務。測試先送一份無效的 G3 封包載入金鑰，再啟動 App 的過卡測試。本機驗證程式用四條 Rayon 執行緒，判定期限為 20 秒。在 macOS arm64 以一份有效 G3 假卡證明量三次，載入金鑰後，一條執行緒花 0.76–0.80 秒，四條花 0.25–0.27 秒。

### 測試網站的送出耗時量測

量測期間在 `wrangler.jsonc` 的 `env.test.vars` 設 `SUBMIT_TIMING: "1"`，照[測試環境部署](deploy-test.md)部署。Worker 只在 `PROOF_LOG_KIND` 為 `test` 時接受這個開關。**量完改為 `"0"` 並重新部署。** 先請維護者在 Cloudflare 儀表板確認 Workers Logs 保存關閉，再開 Workers & Pages → `iamreal-test` → Logs → Live，篩選 `submit_timing`。 [Cloudflare 即時紀錄](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)

也可在 `worker/` 使用已放入環境的測試部署權杖（`CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`），不用 `wrangler login`。

```sh
pnpm exec wrangler tail --env test --env-file=/dev/null --format json --method POST --search submit_timing \
  | jq --unbuffered -c '.logs[]?.message[]? | strings | fromjson? | select(.event == "submit_timing")'
```

原始 tail 的請求標頭可能帶 IP，**不要保存原始輸出或貼到 issue、PR 或聊天**。只擷取 `submit_timing` 事件，回報時分享不含請求編號的彙整。這是 Worker 的即時輸出。原有連線紀錄及其保存期限見[連線紀錄](connection-log.md)。

驗收時，維護者先讓網站閒置超過 5 分鐘，期間不取題目。照正常流程過卡，先 G2 再 G3，另一輪閒置後反過來。每筆取新題目，也用 iPhone 不停在確認畫面的更新流程量一輪。從裝置送出 `records` 到讀完回應，逐筆核對是否在 10 秒內。另記發題目到送出的間隔，區分剛部署和閒置後的第一筆。

一筆已計入題目送出次數的請求，若 Worker 準備好回應，會輸出一行 JSON。用 `id` 對應回應的 `X-Request-Id`，`issuer` 是 G2 或 G3。各耗時都是毫秒：

| 欄位 | 起訖 |
|---|---|
| `before_verify_ms` | API 進入至呼叫驗證流程，含收件、限流和首次題目檢查 |
| `cold` | 是否驗證時才載入金鑰 |
| `waited_ms` | 從問第一個物件，到開始問最後一個物件 |
| `attempts` | 沒有給出判定的物件，見[送出失敗的原因](#送出失敗的原因) |
| `verifier_rtt_ms` | 最後一次問物件至收到判定，含排隊和載入金鑰 |
| `verifier_isolate`、`proof_log_isolate` | 給出判定的物件和寫紀錄的物件各在哪個 isolate，隨機產生的代號，相同就是同一個。沒有給出判定的物件，代號在 `attempts` 那一項的 `isolate`。寫紀錄的物件在驗證前就問，寫入失敗時也看得到；來不及回答的就沒有 |
| `accept_ms` | Worker 等證明紀錄的 `accept` RPC，含紀錄規則與寫入 |
| `total_ms` | API 進入到回應準備好，未含裝置往返或後續連線紀錄寫入 |

未執行或拿不到的段落為 `null`。雲端 Worker 及 Durable Object 的時鐘只在 I/O 後前進，純 CPU 工作可能反映在下一段或未計入。 [Cloudflare 計時](https://developers.cloudflare.com/workers/runtime-apis/performance/)

### 送出失敗的原因

兩個網站都記，不用打開 `SUBMIT_TIMING`。有物件沒有給出判定時，即時輸出寫一行 `verifier_unavailable`，有請求編號、世代、回應的狀態碼和 `attempts`。每一項是物件的名稱（`g3-2` 是驗 G3 的第 2 個）、段落和原因。一筆最多問兩個物件，換了物件之後成功的也會寫，這時 `status` 是 201。

- `status` 是 `503`：兩個物件都只是等太久或太忙。`500`：至少一個有別的原因
- `stage`：都是 `verify`
- `reason`，物件自己回答的：`key_stream` 讀不到金鑰檔、`key_rejected` 不是釘住的金鑰、`key_fault` 驗證途中讀金鑰出錯、`wasm_trap` wasm 中止、`out_of_memory` wasm 要不到記憶體、`timeout` 輪到它時已經過了期限。前四個不該出現，看到就照[驗證出問題時](#驗證出問題時)做
- `reason`，呼叫物件時 Cloudflare 丟回來的：`exceeded_memory` 和 `exceeded_cpu` 物件超過平台上限、`overloaded`、`disconnected`、`timeout`、`unknown`。`unknown` 是訊息不屬於前面幾種的錯誤，例如部署換版時物件被重設。只用這些固定的字，不寫錯誤原本的訊息

即時輸出不保存，所以同樣的原因也累加在[驗證的每日加總](count-totals.md#驗證的每日加總)的 `unavailable`，隔天查得到是哪個物件、什麼原因、幾次。拿掉容器的版本部署之前的檔可能有 `proof-g3-primary` 這種名稱和 `ready`、`stub` 兩種段落，那是容器的。

### 重新評估驗證用量

正式上線後第 2–4 週看第一次，之後每季看一次。從[維護者的本機指令](count-totals.md#驗證的每日加總)取正式網站的每日數字，測試網站的另查。

- 已計入題目送出次數的請求按 Worker 收件日加總，含成功和失敗。將超過 10 秒與冷啟動的筆數各除以送出總筆數，並一起看 G2、G3 各自的送出量。耗時到 Worker 準備好回應為止。要評估持卡人的等待，再看既有客戶端用時區間或在測試網站重測裝置端。冷啟動數是驗證時才載入金鑰的筆數。
- 每日加總看不出哪一個尖峰曾經排隊。要確認排隊，在測試網站重現，看 `submit_timing` 的 `waited_ms` 和 `verifier_rtt_ms`。

| 看到的情況 | 調整 |
|---|---|
| 超過 10 秒的比例很低 | 維持 |
| 尖峰時有很多 `503 busy`（`unavailable` 有很多 `timeout`） | 加 `WORKER_VERIFIERS_PER_ISSUER`，最多 9 |

### 原生驗證程式的時間和記憶體

每天的獨立驗證用的 `spartan-verify`。它的記憶體超過 Worker 的上限，所以 Worker 用邊讀邊算的另一支（ADR-0023）。

2026-12-09 在 macOS 27.2.1（arm64）用釘住版本的 Rust CLI 量測。檔案快取已暖，Rayon 使用一個執行緒。每代啟動三個新行程，每個行程將同一份有效的假卡證明驗五次。載入時間從啟動行程計到 `ready`，含讀檔、核對金鑰 SHA-256、反序列化及計算 transcript 摘要。驗證時間從送出一筆計到收到判定，含 CLI 傳輸和公開輸入比對。峰值 RSS 以行程的最大值為準。

| 發證者 | 載入金鑰 | 載入後驗一份 | 峰值 RSS |
|---|---:|---:|---:|
| G2 | 4.98–5.35 秒 | 0.71–1.03 秒 | 1.14 GiB |
| G3 | 6.06–6.50 秒 | 0.81–1.25 秒 | 1.35 GiB |

### 重跑

從程式庫根目錄執行。先照電路工具鏈的說明準備建置環境，用新的輸出目錄重建假卡及金鑰。重建會核對金鑰摘要。 [電路的工具鏈與重建步驟](../../circuits/card-proof/README.md)

```sh
build=$(mktemp -d)
verifier/spartan-verify/rebuild-keys.sh "$build/card-proof"
cargo +1.99.1 build --locked --release \
  --manifest-path verifier/spartan-verify/Cargo.toml --target-dir "$build/verifier"
cargo +1.99.1 build --locked --release \
  --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root
node --experimental-strip-types worker/scripts/verifier-modules.ts --test-entries "$build/card-proof/vk"
IAMREAL_SPARTAN_VERIFY="$build/verifier/release/spartan-verify" \
  worker/test/check-worker-verifier.sh "$build/card-proof/vk"
```

這和 CI 的 `go-worker` 跑的相同：在本機的 workerd 用真的金鑰驗標準答案、寫入假卡的紀錄、建清冊的樹，再用 Go 的獨立驗證核對公布的檔。測試時本機的服務（[`native-verifier.py`](../test/native-verifier.py)）可以代替 Worker 的驗證和建樹，網頁和 app 的端到端測試用它，部署的 Worker 沒有這條路。
