## 驗證證明

Worker 依規格重建 Tom-256 公開輸入，經 Durable Object 把證明和公開輸入交給 Container。Container 執行獨立驗證也使用的 `spartan-verify`。Worker 讀到回應結尾後，逐位元組比對 `valid\n` 或 `invalid\n`，只保留最多 8 個位元組。驗證成立才進入紀錄寫入流程。證明驗不過回 `400 proof`，逾時、斷線及格式錯誤等驗證服務問題會阻止寫入。 [證明驗證規格](../../spec/proof-verification.md)

測試網站用同一個私有 Container application、同一個映像和同一個 `ProofContainer` Durable Object class。固定名稱 `proof` 的物件處理驗證並保留已載入的金鑰，`crl-tree` 的物件用自己的實例算清冊樹根。兩個實例各用 1 vCPU、3 GiB 記憶體、4,000 MB 磁碟，設定最多同時兩個。兩邊各自按需啟動，閒置五分鐘後停止。 [Cloudflare Container 實例路由](https://developers.cloudflare.com/containers/configuration/scaling-and-routing/)

iOS 的完整過卡測試在同一台 runner 跑模擬器和原生 HTTP 驗證服務。測試先送一份無效的 G3 封包載入金鑰，再啟動 App 的過卡測試。本機驗證程式用四條 Rayon 執行緒，判定期限為 20 秒。在 macOS arm64 以一份有效 G3 假卡證明量三次，載入金鑰後，一條執行緒花 0.76–0.80 秒，四條花 0.25–0.27 秒。Linux 映像容量測試使用一條執行緒、映像的 10 秒驗證時限與 Worker 的 35 秒請求期限。

### 測試網站的送出耗時量測

量測期間在 `wrangler.jsonc` 的 `env.test.vars` 設 `SUBMIT_TIMING: "1"`，照[測試環境部署](deploy-test.md)部署。Worker 只在 `PROOF_LOG_KIND` 為 `test` 時接受這個開關。**量完改為 `"0"` 並重新部署。** 先請維護者在 Cloudflare 儀表板確認 Workers Logs 保存關閉，再開 Workers & Pages → `iamreal-test` → Logs → Live，篩選 `submit_timing`。 [Cloudflare 即時紀錄](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)

也可在 `worker/` 使用已放入環境的測試部署權杖（`CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`），不用 `wrangler login`。

```sh
pnpm exec wrangler tail --env test --env-file=/dev/null --format json --method POST --search submit_timing \
  | jq --unbuffered -c '.logs[]?.message[]? | strings | fromjson? | select(.event == "submit_timing")'
```

原始 tail 的請求標頭可能帶 IP，**不要保存原始輸出或貼到 issue、PR 或聊天**。只擷取 `submit_timing` 事件，回報時分享不含請求編號的彙整。這是 Worker 的即時輸出。原有連線紀錄及其保存期限見[連線紀錄](connection-log.md)。

維護者用 G3 卡片，固定裝置和網路。每輪先閒置超過 5 分鐘，送 G3 第一筆，緊接用同代再送一筆，重複兩到三輪。有兩代卡時，可在同代兩筆後換另一代送一筆，再緊接用換代後的同代送一筆。另從另一代起跑一輪，以量到兩個方向。每筆用新題目。用 `cold_start` 確認是否啟動或共等該次啟動，用 `key_loaded` 確認是否載入。沒有收到事件，或預期冷啟動的首筆顯示實例仍暖時，另記量測條件並補跑。

一筆已計入題目送出次數的請求，若 Worker 準備好回應，會輸出一行 JSON。用 `id` 對應回應的 `X-Request-Id`，`issuer` 是 G2 或 G3。各耗時都是毫秒：

| 欄位 | 起訖 |
|---|---|
| `before_verify_ms` | API 進入至呼叫驗證流程，含收件、限流和首次題目檢查 |
| `ready_ms` | 這筆在 Durable Object 等 HTTP 就緒，原本就緒為 0 |
| `key_load_ms` | Python 啟動驗證子行程至金鑰就緒，重用為 0 |
| `verify_ms` | Python 從開始寫入驗證封包到收到判定 |
| `verifier_rtt_ms` | Worker 送出私有請求至讀完判定，含轉送和排隊 |
| `accept_ms` | Worker 等證明紀錄的 `accept` RPC，含紀錄規則與寫入 |
| `total_ms` | API 進入到回應準備好，未含裝置往返或後續連線紀錄寫入 |

未執行或拿不到的段落為 `null`。若金鑰已就緒，驗證服務隨後以 HTTP 回報失敗或逾時，事件仍會記下 `key_loaded` 和 `key_load_ms`。雲端 Worker 及 Durable Object 的時鐘只在 I/O 後前進，純 CPU 工作可能反映在下一段或未計入。Python 的金鑰與驗證時間另以單調時鐘計。 [Cloudflare 計時](https://developers.cloudflare.com/workers/runtime-apis/performance/)

### 載入金鑰與驗一份證明

2026-12-09 在 macOS 27.2.1（arm64）用釘住版本的 Rust CLI 量測。檔案快取已暖，Rayon 使用一個執行緒。每代啟動三個新行程，每個行程將同一份有效的假卡證明驗五次。載入時間從啟動行程計到 `ready`，含讀檔、核對金鑰 SHA-256、反序列化及計算 transcript 摘要。驗證時間從送出一筆計到收到判定，含 CLI 傳輸和公開輸入比對。峰值 RSS 以行程的最大值為準。

| 發證者 | 載入金鑰 | 載入後驗一份 | 峰值 RSS |
|---|---:|---:|---:|
| G2 | 4.98–5.35 秒 | 0.71–1.03 秒 | 1.14 GiB |
| G3 | 6.06–6.50 秒 | 0.81–1.25 秒 | 1.35 GiB |

載入金鑰占了第一筆的大半時間，所以同一代的後續請求共用已載入的金鑰。Container 採需求啟動，閒置五分鐘後停止。換代時先釋放舊金鑰再載入另一把。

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
