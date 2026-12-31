# 單一 Linux 驗證容器常駐 G2、G3 金鑰

2026-12-12 · 程式基準 `cc1bfafa`

**建議用 1 vCPU、4 GiB。** 兩種架構在 4 GiB 上限各跑三輪，兩把金鑰同時載入並各驗一筆，全部通過。最高取樣峰值 **2,925 MiB**，距上限約 **1,171 MiB（1.14 GiB）**。6 GiB 對照的最高值為 2,929 MiB，仍比 4 GiB 少約 1,167 MiB。測試網站目前以 3,072 MiB 常駐一把。 [實例設定](../../worker/wrangler.jsonc#L73-L82) · [金鑰切換](https://github.com/iamreal-tw/iamreal/blob/cc1bfafaea6d581520599f5404a4a04dbde22bb9/worker/container-verify.py#L82-L112)

| Linux | 上限（MiB） | 通過／OOM | 載入峰值 | 就緒 | 驗 G2／G3 峰值 | 驗完 | 載入 G2／G3（秒） |
|---|---:|---:|---:|---:|---:|---:|---:|
| arm64 | 3,072 | 3／0 | 2,729–2,787 | 2,138–2,165 | 2,332–2,358 ／ 2,332–2,359 | 2,139–2,166 | 10.7–11.5 ／ 11.8–12.7 |
| arm64 | 4,096 | 3／0 | 2,656–2,760 | 2,058–2,166 | 2,251–2,360 ／ 2,251–2,360 | 2,059–2,167 | 10.6–11.4 ／ 11.7–12.5 |
| arm64 | 6,144 | 3／0 | 2,489–2,774 | 1,869–2,166 | 2,062–2,360 ／ 2,063–2,360 | 1,870–2,167 | 11.9–14.3 ／ 13.1–15.5 |
| amd64 | 3,072 | 3／0 | 2,912–2,923 | 2,223–2,241 | 2,420–2,438 ／ 2,423–2,441 | 2,231–2,248 | 122.0–130.7 ／ 136.5–145.9 |
| amd64 | 4,096 | 3／0 | 2,913–2,925 | 2,239–2,240 | 2,436 ／ 2,439–2,442 | 2,247–2,249 | 121.2–131.4 ／ 135.4–146.6 |
| amd64 | 6,144 | 3／0 | 2,881–2,929 | 2,188–2,238 | 2,385–2,437 ／ 2,388–2,442 | 2,195–2,250 | 125.7–140.5 ／ 140.6–156.2 |

記憶體欄位皆為 MiB。就緒和驗完各靜置 0.5 秒後讀值。6 GiB 組的 G2／G3 行程 `VmHWM` 最大值為 arm64 970／1,182、amd64 990／1,203 MiB。驗完後兩行程各自的 `RssAnon` 約為 arm64 485／590、amd64 506／612 MiB，`RssFile` 分別約 2／2、5／5 MiB。先前原生 macOS 驗完的約 2,574 MiB 是行程 RSS 加總。 [前次量測](submit-latency-2026-12-12.md#本機重測)

3 GiB 的最小取樣餘裕為 149 MiB。amd64 有一輪在 180 秒仍等不到 G3 就緒，當時兩個行程仍在，未觸及 cgroup 上限，也沒有 OOM。將量測等待上限延長至 360 秒後補跑通過。表中數值採完成的輪次，原始資料保留逾時與補跑。

量測映像沿用正式基底和 Rust 鎖檔。每輪用新容器，限 1 vCPU、關閉 swap，每行程一條 Rayon 執行緒。兩把重建金鑰為 484.12／589.85 MiB，SHA-256 與規格相符，載入前以 `mincore` 確認均無快取頁。Python 量測程式同時啟動兩個 CLI，分別計時至 `ready`，再直接透過管線依序各驗一筆假卡向量。CLI 只接受一把金鑰，因此沒有單一行程雙載的樣本。 [映像](https://github.com/iamreal-tw/iamreal/blob/cc1bfafaea6d581520599f5404a4a04dbde22bb9/worker/container.Dockerfile) · [CLI](../../verifier/spartan-verify/src/main.rs) · [摘要](../../spec/proof-verification.md) · [向量](../../spec/vectors/spartan-verify/README.md)

本機是 Apple M1 Max 上的 Docker Desktop 4.8.2，Linux 5.10.104 的 cgroup v2 沒有 `memory.peak`。以 10 ms 為目標間隔取樣 `memory.current`，數字含檔案快取，可能漏掉短峰。OOM 以 `memory.events` 和 Docker 狀態判定。正式映像目標為 amd64，本機經模擬執行。Cloudflare 主機的 CPU、核心、快取計帳和額外用量可能不同。 [正式建置目標](https://github.com/iamreal-tw/iamreal/blob/cc1bfafaea6d581520599f5404a4a04dbde22bb9/worker/scripts/build-container.ts) · [重跑](scratch/verifier-two-keys-memory/README.md) · [arm64 原始資料](scratch/verifier-two-keys-memory/arm64.jsonl) · [amd64 原始資料](scratch/verifier-two-keys-memory/amd64.jsonl)
