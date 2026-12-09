## 驗證證明

Worker 依規格重建 Tom-256 公開輸入，經 Durable Object 把證明和公開輸入交給 Container。Container 執行獨立驗證也使用的 `spartan-verify`。Worker 讀到回應結尾後，逐位元組比對 `valid\n` 或 `invalid\n`，只保留最多 8 個位元組。驗證成立才進入紀錄寫入流程。證明驗不過回 `400 proof`，逾時、斷線及格式錯誤等驗證服務問題會阻止寫入。 [證明驗證規格](../../spec/proof-verification.md)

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

python3 worker/test/measure-container.py "$verifier" "$keys" \
  "$build/card-proof/2048/empty" "$build/card-proof/4096/empty" 2 4 6 8
```

要用和 CI 一樣的 Docker 資源限制驗證向量及寫入，先建映像，再啟動測試。這兩步只用本機 Docker。 [Linux 映像測試](../test/check-container.sh)

```sh
node --experimental-strip-types worker/scripts/build-container.ts "$keys" iamreal-proof-verifier:check
worker/test/check-container.sh iamreal-proof-verifier:check "$build/card-proof/4096/empty"
```
