# 桌機瀏覽器的合併電路量測

[#1322](https://github.com/iamreal-tw/iamreal/issues/1322) 在 MacBook Pro（Apple M1 Max，10 核心，64 GiB，macOS 27.2.1）量桌機瀏覽器使用 Spartan2、Hyrax 與 Tom-256 算 G2、G3 合併電路證明的成本。[重跑指令](../../web/test/browser-proof/README.md)

## 量法

- Chrome for Testing 和 Firefox 每次用新的無頭瀏覽器行程和暫存設定檔。Chrome for Testing 走本庫無頭測試用的 Chrome DevTools Protocol，Firefox 由命令列啟動。Safari 的每次試跑用新的 WebDriver 工作階段與隔離自動化視窗。三種瀏覽器都開啟只綁定 `127.0.0.1` 的量測頁。每代用同一份假卡與止於其他葉節點的假清冊路徑。證明金鑰與 circom 見證 wasm 用本庫公布的 SHA-256 核對。
- 計時由頁面用 `performance.now()` 取得。總時間從載入 prover wasm 前到證明序列化完成，包含計算見證與從本機未壓縮串流載入金鑰。出證時間從呼叫 Rust 算證明到序列化完成，含驗公開欄位、反序列化證明金鑰及 Spartan2 計算。兩者均排除原生驗證指令與開瀏覽器的時間。
- `ps` 每 100 毫秒取樣，把同一次取樣的 RSS 相加後取最高值。Chrome 和 Firefox 取樣各自的行程樹。Safari 的 WebKit 輔助行程由 macOS 另外啟動，取樣加總 Safari 主行程與同一資源群組內的 WebKit WebContent、Networking、GPU 行程，群組須含至少一個 WebContent 行程。Safari 其他視窗的行程也可能計入。共用頁面可能重複計入，取樣也可能錯過短暫的峰值。prover wasm 線性記憶體記的是出證完成時的大小。wasm 記憶體只增不減，因此這也是當次的最高容量，包含配置器尚可重用的頁，和實際常駐的記憶體是不同的量。 [macOS 資源群組](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/coalitions.md)
- Rust 的 WASI 量測入口以單執行緒執行，使用和 app 相同的證明程式。circom 的 wasm 產生見證，頁面透過 Web Crypto 提供證明用的亂數。原生 `spartan-verify` 用規格的驗證金鑰、假清冊及假卡的標準公開輸入逐份驗證。
- 每次試跑前確認機器的 1 分鐘負載平均低於 15，並記下試跑前後的值。

## 結果

兩個無頭瀏覽器、兩代各三次，共 12 份證明全部通過原生驗證。G2 的證明金鑰為 507,637,274 B，G3 為 618,502,234 B。本機傳輸的是未壓縮金鑰，計時從載入 prover 開始，包含從迴路位址讀取金鑰。Firefox 的 G2 第一次結束後，1 分鐘負載升至 34.63，其餘試跑的開始與結束值都低於 15。 [原始 JSON Lines](browser-proof-measurements-2026-12-09.jsonl)、[統計規則](../../web/test/browser-proof/README.md#統計規則)

| 瀏覽器 | 世代 | 次數 | 總時間（秒） | 出證（秒） | RSS 峰值（MiB） | Prover wasm（MiB） | 見證 wasm（MiB） | 1 分鐘負載前 → 後 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Chrome for Testing 151.0.7922.34 | G2 | 1 | 26.17 | 17.75 | 3912.7 | 2519.8 | 287.6 | 7.15 → 8.58 |
| Chrome for Testing 151.0.7922.34 | G2 | 2 | 26.03 | 17.82 | 3920.5 | 2519.8 | 287.6 | 13.45 → 12.56 |
| Chrome for Testing 151.0.7922.34 | G2 | 3 | 25.89 | 17.96 | 4024.7 | 2519.8 | 287.6 | 11.80 → 12.63 |
| Firefox 160.0 | G2 | 1 | 24.70 | 18.14 | 5034.8 | 2519.8 | 287.6 | 12.90 → 34.63 |
| Firefox 160.0 | G2 | 2 | 24.12 | 17.71 | 5055.3 | 2519.8 | 287.6 | 14.45 → 11.61 |
| Firefox 160.0 | G2 | 3 | 24.19 | 17.76 | 5080.9 | 2519.8 | 287.6 | 11.00 → 9.21 |
| Chrome for Testing 151.0.7922.34 | G3 | 1 | 31.15 | 18.81 | 4243.5 | 2631.4 | 296.6 | 8.95 → 8.30 |
| Chrome for Testing 151.0.7922.34 | G3 | 2 | 30.97 | 18.79 | 4248.1 | 2631.4 | 296.6 | 8.12 → 6.60 |
| Chrome for Testing 151.0.7922.34 | G3 | 3 | 31.05 | 18.78 | 4248.0 | 2631.4 | 296.6 | 6.39 → 5.38 |
| Firefox 160.0 | G3 | 1 | 28.82 | 18.97 | 5339.6 | 2631.4 | 296.6 | 5.27 → 6.25 |
| Firefox 160.0 | G3 | 2 | 28.95 | 18.96 | 5319.1 | 2631.4 | 296.6 | 6.47 → 7.33 |
| Firefox 160.0 | G3 | 3 | 28.64 | 18.79 | 5333.3 | 2631.4 | 296.6 | 7.23 → 6.53 |

## Safari 27.2

正式重跑的六份證明全部通過本機 `spartan-verify` 驗證。G2 的總時間中位數與最高 RSS 為 26.19 秒、3.70 GiB，G3 為 31.62 秒、4.06 GiB。 [原始 JSON Lines](browser-proof-measurements-2026-12-09.jsonl)

| 瀏覽器 | 世代 | 次數 | 總時間（秒） | 出證（秒） | RSS 峰值（MiB） | Prover wasm（MiB） | 見證 wasm（MiB） | 1 分鐘負載前 → 後 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Safari 27.2 | G2 | 1 | 26.19 | 17.89 | 3790.6 | 2519.8 | 287.6 | 14.37 → 17.18 |
| Safari 27.2 | G2 | 2 | 26.69 | 18.66 | 3707.6 | 2519.8 | 287.6 | 14.60 → 14.97 |
| Safari 27.2 | G2 | 3 | 25.78 | 17.58 | 3607.5 | 2519.8 | 287.6 | 14.57 → 16.35 |
| Safari 27.2 | G3 | 1 | 31.76 | 18.99 | 4023.5 | 2631.4 | 296.6 | 14.74 → 16.35 |
| Safari 27.2 | G3 | 2 | 31.62 | 18.81 | 4155.7 | 2631.4 | 296.6 | 13.97 → 28.61 |
| Safari 27.2 | G3 | 3 | 31.61 | 18.88 | 4161.9 | 2631.4 | 296.6 | 14.91 → 13.45 |

第一次啟動在建立 WebDriver 工作階段時停止。當時的 1 分鐘負載為 14.35，1.45 秒後 WebDriver 回傳以下錯誤，尚未開啟量測頁。 [原始 JSON Lines](browser-proof-measurements-2026-12-09.jsonl)、[Apple WebDriver 文件](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver)

> WebDriver session not created: Could not create a session: You must enable 'Allow remote automation' in the Developer section of Safari Settings to control Safari via WebDriver.

允許遠端自動化後，三次 G2 初測都通過驗證。初測只加總 Safari 主行程和新出現的 WebKit 行程，第二、三次漏算了重用的 WebContent 行程。改用資源群組取樣後重跑兩代，統計使用重跑的樣本。 [初測原始 JSON Lines](browser-proof-measurements-2026-12-09-safari-rss-preliminary.jsonl)
