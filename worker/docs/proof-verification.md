## 驗證證明

Worker 依規格重建 Tom-256 公開輸入，經 Durable Object 把證明和公開輸入交給 Container。Container 執行獨立驗證也使用的 `spartan-verify`。Worker 讀到回應結尾後，逐位元組比對 `valid\n` 或 `invalid\n`，只保留最多 8 個位元組。驗證成立才進入紀錄寫入流程。證明驗不過回 `400 proof`，逾時、斷線及格式錯誤等驗證服務問題會阻止寫入。 [證明驗證規格](../../spec/proof-verification.md)

### 分代驗證與提早載入金鑰

每個網站各有一個私有 Container application、一份映像和 `ProofContainer` 類別。每一代發證者有 4 個驗證實例（`proof-g2-1` 到 `proof-g2-4`、`proof-g3-1` 到 `proof-g3-4`），只載入自己那一代的驗證金鑰。`crl-tree` 只建清冊樹。每個實例 1 vCPU、3,072 MiB 記憶體、4,000 MB 磁碟，閒置 5 分鐘休眠。同時最多用到 9 個，記憶體合計 27 GiB。`max_instances` 是 12，多的 3 個留給換版時還沒停掉的舊實例，沒用到就不計費。

一個實例一次驗一筆。送出時，Worker 挑同代裡手上最少的實例，一樣少就隨機挑一個。每個 Worker 的執行個體只知道自己送出的，所以流量低時接近隨機分配，偶爾會有兩筆排在同一個實例。沒有用一個集中的物件來分配：那會讓每筆驗證多一個轉送點，它一停，全部的驗證跟著停。重送會換一個實例，仍只算一次題目的送出次數。 [實例路由](https://developers.cloudflare.com/containers/configuration/scaling-and-routing/) · [測試環境設定](../wrangler.jsonc)

成功[發題目](../../docs/api/card-proof/challenges.md)後，Worker 用 `waitUntil` 在背景並行叫醒兩代的全部 8 個實例。每個實例載入金鑰的快慢差很多，全部叫醒，送出時分到哪一個都不必從頭載入。題目請求沒有世代。內部各送一個空的 `POST /warm/<驗證金鑰 SHA-256>`，摘要來自電路表，不轉送裝置的網址、標頭、內文或題目。Python 等 `spartan-verify` 回覆 `ready`，後續驗證重用該行程。若送出時還在載入，分到同一個實例的驗證會先等叫醒完成，避免在單執行緒的服務忙著載入時再開一條連線。叫醒失敗、持卡人停留到實例休眠或子行程退出，驗證仍可按需載入。 [背景工作的時限](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil)

Durable Object 等叫醒的期限（`proof-container.ts` 的 `WARM_TIMEOUT_MS`）要比 Python 載入金鑰的上限（`container-verify.py` 的 `KEY_LOAD_TIMEOUT_SECONDS`）長。Python 一次只處理一個請求，物件若先放棄，接下來的就緒探測會卡在還沒載完的金鑰後面。Worker 的 `waitUntil` 在回應後最多再跑 30 秒，所以載入由 Durable Object 自己的 `waitUntil` 留住，Worker 那一端斷線後仍會做完。 [物件的背景工作](https://developers.cloudflare.com/durable-objects/api/state/#waituntil)

Cloudflare 有時一時給不出實例，回「There is no container instance that can be provided to this Durable Object, try again later」。這時 `start()` 照樣正常返回，之後 `running` 變回 `false`，接著的呼叫都失敗。所以在啟動期限內要自己重新啟動。同一個實例也可能連續 18 秒以上拿不到，換版部署會關掉正在跑的容器，所以期限到了就換一個實例，不在原本的實例上一直等。 [容器的啟動和 `running`](https://developers.cloudflare.com/durable-objects/api/container/)

HTTP 就緒只表示可以接請求。啟動與探測共用一個期限：叫醒和重送是 20 秒，送驗證的第一次是 10 秒。正常最久量到 3 秒就緒，而 #2049 之前的 iOS 和 Android 版本 30 秒就放棄（之後是 65 秒，和網頁相同），第一次等得短，才留得下時間換一個實例驗。之後等金鑰、讀取請求、驗證及必要的重新探測共用 35 秒。這 35 秒比 Python 載入金鑰的上限短。驗證先逾時的時候，Python 仍會把金鑰載完，之後的送出可以直接用。連線暫時中斷且還沒收到驗證回應，或實例在期限內起不來時，Worker 最多重送一次同一份驗證，送到同代的另一個實例。題目的送出次數與寫入流程各只執行一次。若連 Durable Object 的回應都沒收到，無法得知啟動耗時，重送的 35 秒從第一次呼叫物件起算。裝置可能先逾時，仍需實測從裝置送出到收到回應的耗時。

題目沿用每來源限流。全站另用 `Starts` 的 `verifier-warmup` 物件，每個 UTC 分鐘最多放行一組，覆寫保存最後放行的分鐘，沒有請求或持卡人的欄位。這不占用 `config?start` 的額度。限流服務失敗就略過叫醒，發題目不等限流或容器回應。叫醒不寫連線紀錄。

**費用差異。** 休眠的實例不計費，所以費用照醒著的實例數和時間算。發題目會一次叫醒 8 個實例，原本是 2 個。每叫醒一輪，閒置 5 分鐘的部分用掉 7,200 GiB 秒記憶體、9,600 GB 秒磁碟，是原本的 4 倍（原本 1,800 和 2,400）。整天都有人拿題目時，8 個實例一直醒著，一天是 576 GiB 小時記憶體、768 GB 小時磁碟，原本是 144 和 192。vCPU 只計實際用量：每個實例多載入一次金鑰，驗證本身的用量不變。以上未扣內含額度，也不含載入期間、Worker 和 Durable Object 的用量，照[計費表](https://developers.cloudflare.com/containers/platform/pricing/)分項計算。只拿題目沒送出也會叫醒全部，持續拿題目能讓它們一直運轉。

iOS 的完整過卡測試在同一台 runner 跑模擬器和原生 HTTP 驗證服務。測試先送一份無效的 G3 封包載入金鑰，再啟動 App 的過卡測試。本機驗證程式用四條 Rayon 執行緒，判定期限為 20 秒。在 macOS arm64 以一份有效 G3 假卡證明量三次，載入金鑰後，一條執行緒花 0.76–0.80 秒，四條花 0.25–0.27 秒。Linux 映像容量測試使用一條執行緒、映像的 10 秒驗證時限與 Worker 的 35 秒請求期限。

### 測試網站的送出耗時量測

量測期間在 `wrangler.jsonc` 的 `env.test.vars` 設 `SUBMIT_TIMING: "1"`，照[測試環境部署](deploy-test.md)部署。Worker 只在 `PROOF_LOG_KIND` 為 `test` 時接受這個開關。**量完改為 `"0"` 並重新部署。** 先請維護者在 Cloudflare 儀表板確認 Workers Logs 保存關閉，再開 Workers & Pages → `iamreal-test` → Logs → Live，篩選 `submit_timing`。 [Cloudflare 即時紀錄](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)

也可在 `worker/` 使用已放入環境的測試部署權杖（`CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`），不用 `wrangler login`。

```sh
pnpm exec wrangler tail --env test --env-file=/dev/null --format json --method POST --search submit_timing \
  | jq --unbuffered -c '.logs[]?.message[]? | strings | fromjson? | select(.event == "submit_timing")'
```

原始 tail 的請求標頭可能帶 IP，**不要保存原始輸出或貼到 issue、PR 或聊天**。只擷取 `submit_timing` 事件，回報時分享不含請求編號的彙整。這是 Worker 的即時輸出。原有連線紀錄及其保存期限見[連線紀錄](connection-log.md)。

驗收時，維護者先讓全部驗證實例閒置超過 5 分鐘，期間不取題目。照正常流程過卡，先 G2 再 G3，另一輪閒置後反過來。每筆取新題目，也用 iPhone 不停在確認畫面的更新流程量一輪。從裝置送出 `records` 到讀完回應，逐筆核對是否在 10 秒內。另記發題目到送出的間隔，區分剛部署和閒置後的第一筆。

`cold_start` 和 `key_loaded` 只描述送出這筆請求時的工作。兩者都是 false 也可能還在等先前叫醒的金鑰載入，對照 `joined_warm` 和 `warm_wait_ms`。若 `verifier_rtt_ms` 明顯高於驗證時間，需考慮這段排隊、轉送和同一個實例併發的影響。

一筆已計入題目送出次數的請求，若 Worker 準備好回應，會輸出一行 JSON。用 `id` 對應回應的 `X-Request-Id`，`issuer` 是 G2 或 G3。各耗時都是毫秒：

| 欄位 | 起訖 |
|---|---|
| `before_verify_ms` | API 進入至呼叫驗證流程，含收件、限流和首次題目檢查 |
| `ready_ms` | 這筆在 Durable Object 等 HTTP 就緒的總時間，含重新探測 |
| `joined_start`、`joined_warm` | 曾遇到同一個實例啟動中、叫醒中，兩者可同時成立 |
| `warm_wait_ms` | HTTP 就緒後等先前叫醒完成的總時間 |
| `verifier_stage` | 最後一次呼叫停在哪一步。`stub` 表示沒有拿到物件回應，`start` 為啟動或探測，`warm` 為等叫醒，`body` 為讀請求，`port` 為轉送，`reply` 為已取得內部回應 |
| `verifier_status` | 最後一次物件回應的 HTTP 狀態，物件內部轉送失敗可為 502。對外狀態另看 `records` |
| `retry_stage` | 觸發重送的 `stub`、`start` 或 `port`，沒有觸發為 `null` |
| `retryable`、`overloaded` | 是否曾遇到可重試的連線錯誤、最後一次是否過載 |
| `key_load_ms` | Python 啟動驗證子行程至金鑰就緒，重用為 0 |
| `verify_ms` | Python 從開始寫入驗證封包到收到判定 |
| `verifier_rtt_ms` | Worker 送出私有請求至讀完判定，含轉送和排隊 |
| `accept_ms` | Worker 等證明紀錄的 `accept` RPC，含紀錄規則與寫入 |
| `total_ms` | API 進入到回應準備好，未含裝置往返或後續連線紀錄寫入 |

未執行或拿不到的段落為 `null`。若金鑰已就緒，驗證服務隨後以 HTTP 回報失敗或逾時，事件仍會記下 `key_loaded` 和 `key_load_ms`。雲端 Worker 及 Durable Object 的時鐘只在 I/O 後前進，純 CPU 工作可能反映在下一段或未計入。Python 的金鑰與驗證時間另以單調時鐘計。 [Cloudflare 計時](https://developers.cloudflare.com/workers/runtime-apis/performance/)

### 重新評估驗證用量

正式上線後第 2–4 週看第一次，之後每季看一次。從[維護者的本機指令](count-totals.md#驗證容器的每日加總)取正式網站的每日數字，選同一段完整的台灣日期，換算時區後對照 Cloudflare 帳單和容器用量。容器費用依帳單的記憶體、磁碟和 vCPU 用量分項看。測試網站的數字另查。 [Cloudflare 容器計費](https://developers.cloudflare.com/containers/platform/pricing/)

- 已計入題目送出次數的請求按 Worker 收件日加總，含成功和失敗。將超過 10 秒與冷啟動的筆數各除以送出總筆數，並一起看 G2、G3 各自的送出量。耗時到 Worker 準備好回應為止。要評估持卡人的等待，再看既有客戶端用時區間或在測試網站重測裝置端。冷啟動數包含本筆驗證啟動金鑰載入，以及等候期間觀察到先前的叫醒或驗證載入金鑰。重試沿用已觀察到的冷啟動狀態。沒有取得金鑰載入狀態的送出只計入送出與用時。
- 叫醒次數是驗證實例從休眠啟動到可以接請求的次數，啟動失敗的不算，每個實例各算一次，兩代都冷時發一次題目通常是 8 次。一代有任何一個實例醒著，那一分鐘就算那一代醒著，不分幾個，所以用量最多是這個數字的 4 倍。後端在原有的叫醒和驗證請求中觀察容器，依五分鐘閒置期限更新各代的到期分鐘。在兩次更新之間逐分鐘估算哪一代醒著，兩代同一分鐘醒著就另算一分鐘重疊。用重疊分鐘除以至少一代醒著的分鐘（G2 加 G3，再減重疊），看兩代一起占用資源的程度。建樹容器不在這些數字裡。容器提前退出、Cloudflare 延後休眠或統計寫入失敗時，估計會偏離實際用量。用帳單和 Cloudflare 的容器用量交叉核對。 [Cloudflare 的閒置期限](https://developers.cloudflare.com/containers/api/durable-object-container/#setinactivitytimeout)
- 每日加總看不出哪一個尖峰曾經排隊。要確認排隊，可比對容器用量是否到達實例上限，並在測試網站重現，核對轉送時間、載入時間和判定時間。

| 看到的情況 | 調整 |
|---|---|
| 超過 10 秒的比例很低 | 維持 |
| 冷啟動多、常超過 10 秒 | 拉長閒置休眠時間，或改成常熱 |
| 兩代幾乎一直同時醒著 | 評估一個 4 GiB 容器放兩把金鑰。[雙金鑰的記憶體量測](../../docs/research/verifier-two-keys-memory-2026-12-12.md) |
| 某一代很少用 | 那一代不預先叫醒 |
| 尖峰時確認有排隊 | 一起提高 `INSTANCES_PER_ISSUER`（`src/verify.ts`）和 `max_instances`，只調後者沒有用 |
| 流量低，但 8 個實例常常醒著 | 減少 `INSTANCES_PER_ISSUER`，總量上限跟著調低 |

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

同一映像另讓 4 個全新的實例同時啟動，G3 載入 7.7、9.8、20.6、24.5 秒，都成功，從送出到回應最久 29.7 秒。另有幾次剛啟動 1–2 秒內就回 502，和載入上限無關，是平台一時給不出實例（見[上面](#分代驗證與提早載入金鑰)）。同一天在上限 20 秒的映像上，G3 閒置後 4 次都超過 20 秒被切斷，不經叫醒直接送驗的 4 次都回 500，總共 24.1–24.4 秒。量到的最長載入是 24.5 秒，被切斷的那幾次實際要多久不知道。載入上限因此從 20 秒放寬到 60 秒。直接送驗的 35 秒扣掉驗證，容得下約 30 秒的載入，維持不變。載入更久時，直接送驗仍會逾時。放寬它也幫不上忙：網頁和兩個 app 送出的逾時是 65 秒，#2049 之前的 app 是 30 秒。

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

同樣四筆，按代別相鄰時只要換一次金鑰，交錯時要換三次。交錯六筆已接近 Durable Object 的 35 秒轉送時限。建議在真實綁定上重測之後，先試同時最多四筆（一筆驗證、三筆等待），超出時直接回現有的 `503 busy`。四筆交錯的原生樣本約 22 秒，還有餘裕留給環境差異。這是排隊上限的建議值。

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
