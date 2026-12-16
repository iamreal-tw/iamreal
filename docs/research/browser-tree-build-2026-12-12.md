# 瀏覽器建 G2 規模廢止清冊樹的時間

2026-12-12。**先把樹分給四個 Web Worker，依裝置能力保留單 Worker 路徑。** 同一組 339,764 筆假序號，現行 Chrome 的中位數是 **61.8 秒**，四個 Worker 的試作花 **13.34–13.36 秒**。用同一個原型量到的分工倍率回推，正式路徑在這台機器和這份輸入的第一個目標是 **約 16 秒**。現行建樹只有一個 Worker 計算，剖析版約 **99.9%** 的時間花在 Poseidon7。即使同樣只用一個執行緒，WASM 仍比原生 Rust 慢約 **3.0 倍**。四個 Worker 可各用自己的 WASM 記憶體，測試中 `crossOriginIsolated` 為 `false`，現行過卡頁的標頭即可使用。 [#1411](https://github.com/iamreal-tw/iamreal/issues/1411) · [原型與重跑指令](scratch/browser-tree-build/README.md)

## 同一份輸入

| 路徑 | 同時算雜湊的執行緒 | 339,764 筆建樹，秒 |
|---|---:|---:|
| 無頭 Chrome，網頁的 `startTreeBuilder` → WASI | 1 | 61.73、61.83、62.43 |
| 原生 Rust，`checks::tree::build_tree`，`split_bits=0` | 1 | 20.18、20.53、20.55 |
| 原生 Rust，`checks::tree::build_revocation_tree` | 4，另有呼叫者分割、合併 | 5.17、5.94、8.05 |
| Go，`crl.NewTree` 再取缺席路徑 | 1，`GOMAXPROCS=1` | 26.50、27.21、28.56 |

Go 保留全部節點並做碰撞檢查與路徑排序。Rust 和瀏覽器只保留根與目標的缺席路徑。Go 的「約 10 秒」來自舊版 Poseidon2，不能和這張表的 Poseidon7 直接相除。原生 Rust 與 WASM 共用 Rust 的置換程式。同一執行緒的時間差與有限體後端相符，WASM32 的 P-256 整數用八個 32 位元 limb，arm64 用四個 64 位元 limb，乘法與進位的指令不同。Go 用 gnark-crypto 的四個 64 位元 limb 與 `bits.Mul64`。這次有量出整個後端的差距，未單獨切換 limb 寬度以算其增量。 [Go 量測沿革](../../crl/README.md#重用雜湊) · [Go 建樹](../../crl/tree.go) · [Rust 置換](../../device-core/checks/src/poseidon7.rs) · [RustCrypto P-256 0.14.0](https://docs.rs/crate/p256/0.14.0/source/src/arithmetic/field.rs) · [crypto-bigint 0.7.10 的 Word](https://docs.rs/crate/crypto-bigint/0.7.10/source/src/word.rs) · [gnark-crypto P-256 0.21.0](https://github.com/Consensys/gnark-crypto/blob/v0.21.0/ecc/secp256r1/fp/element_purego.go)

## Chrome 的時間用在哪裡

| 階段（339,764 筆） | 秒 | 相對剖析版的全程 |
|---|---:|---:|
| 雜湊，含有限體運算與 canonical 轉換 | 約 52.733 | 約 99.9% |
| Rust 遞迴分割、走訪，含替身雜湊成本 | 0.0326 | 約 0.062% |
| WASM 解碼成 `Key`，複製至分組 | 0.0073 | 約 0.014% |
| JS 寫入 WASM，讀出位元組和解碼回覆 | 約 0.0049 | 約 0.009% |
| 序號全域排序、去重 | 0 | 位於本表建樹計時之外，建樹不做全域排序或去重 |
| 配置器（包含在以上 Rust 階段） | 0.0029 | 約 0.005% |
| 整個剖析版建樹，含 Worker 交接 | 52.7826 | 100% |

剖析版用精簡的 reactor 與加計時的 Worker。它的秒數在同一支剖析程式內相減，不能把相差的約 9 秒歸給啟動或複製。完整雜湊的遞迴為 52.7655 秒，替身為 0.0326 秒，兩者走過相同的 679,527 個節點。Rust 匯出函式內記到 24 次配置或重新配置，合計請求約 44.4 MB，含多次擴充同一塊區域。WASM 線性記憶體在回傳時為 52.4 MB。配置器的秒數涵蓋配置與重新配置，首次寫入頁面及讀寫的成本計在相應階段。

每次 `build` 只開一個 module Worker。主頁移交序號 `ArrayBuffer` 的所有權，再由 Worker 把 6,795,280 B 序號與 20 B 目標寫入 WASM。回傳的根與缺席路徑在 WASM 內共 4,224 B，Worker 解出欄位後才回傳。Rust 以 `split_bits=0` 建樹，遞迴依所處位元交換序號。網頁同時下載或編譯資產時會另用到 CPU。瀏覽器沒有全域排序，清冊檢查已在進入建樹前用兩個雜湊表去重及檢查低 127 位元碰撞。另拿同一批序號產生 16.65 MB、使用測試金鑰簽章的假清冊，三次 DER 解析與檢查共 0.370–0.381 秒。分段為 DER 解析 307.1–314.9 ms、RSA 驗章 8.9–9.1 ms、序號轉換及去重 47.4–53.2 ms、碰撞檢查 5.4–6.6 ms。解出的序號逐位元組與建樹輸入相同。列出的時間排除下載、索引與 DER 摘要核對。 [流程](../../web/src/flow.ts#L810-L841) · [Worker 入口](../../web/src/crl/wasm-tree.ts) · [傳輸與關閉](../../web/src/prover/worker-call.ts) · [WASM 進出](../../web/src/crl/tree-worker.ts) · [Rust 入口](../../device-core/prover/examples/browser-proof.rs#L116-L151) · [節點分割](../../device-core/checks/src/tree.rs#L70-L112) · [清冊去重](../../web/src/crl/crl.ts#L280-L303) · [清冊剖析試作](scratch/browser-tree-build/crl-profile.ts)

樣本有 339,764 個葉與 339,763 個內部節點。每次分支與葉的置換分別有 486 和 864 次 MDS 有限體乘法，以及 70 和 78 次七次方。七次方各用兩個平方與兩個乘法。兩種寬度合計約 4.59 億次 MDS 乘法及 2.01 億次七次方用的平方或乘法。這是依程式計算的運算次數，秒數來自用薄替身換掉整個雜湊的對照。替身照樣走每個節點並回傳子節點資料，使編譯器保留走樹工作。配置時間另用 Rust 配置器的包裝記錄，已包含於所在階段。 [置換輪數與矩陣](../../spec/revocation-tree.md#tree) · [剖析的反應器](scratch/browser-tree-build/reactor-experiment.rs)

## 加速原型

| 方法 | 量到的改變 | 工程選擇 |
|---|---|---|
| 分割低位元，各 Worker 建一棵子樹 | 1 個 52.45 秒，2 個 26.48 秒，4 個 13.34–13.36 秒，8 個 7.37–7.99 秒。 | 先做四個 worker。實作時讓協調工作留在背景，並量低核心裝置及記憶體。 |
| WASM SIMD | 前 20,000 筆的中位數由 3.16 降至 3.11 秒，約快 1%，兩組範圍重疊。 | 單開 `+simd128` 的效果有限。要加速有限體，一個方向是把獨立的兩個節點裝進兩個 64 位元 lane，各自維持進位及模約減。 |
| 中間節點保留 Montgomery 表示 | 前 20,000 筆 3.099 秒，對照 3.102 秒，各一次，差 0.004 秒。這個原型同時省去一份分組拷貝，整體仍看不到可重現的時間差。 | 避免每個分支重新解碼兩個子節點、每個葉反覆轉換常數 1，最後才編碼根和路徑。 |
| Poseidon 部分輪的矩陣稀疏化 | 用完整 reactor，339,764 筆從 61.73–62.43 秒降至 46.93、48.00 秒，約少 23%。WASM 檔由 820,266 B 增至 916,394 B。原生單執行緒量到 16.20–16.72 秒。 | 逐輪換基底與轉換常數，部分輪只對第 0 格做七次方，最後轉回原座標。整個置換的輸出逐項比對。 |
| 重用前一版清冊的節點雜湊 | Go 補上 100 個序號、移除 100 個序號，更新只重算 2,443／679,618 個雜湊，耗時 0.198–0.200 秒。從頭約 26.6 秒。 | 適合已有近版清冊的回訪。瀏覽器秒數仍待量測，第一份清冊仍須算。 |
| 僅建目標路徑 | 從零重建仍需兄弟子樹的根。缺少可信的既有節點時，代表省下 **0 個**必要的 Poseidon 呼叫。 | 按完整清冊重算，或從已驗過的本機資料重用。 |

同一份原型用一個 Worker 花 52.45 秒，改用四個快 **3.93 倍**。四個 Worker 的兩次主頁分割花 3.6–10.5 ms，合併花 0.3–0.4 ms。四個子樹的 WASM 線性記憶體加總約 22.3 MB，八個約 26.7 MB，另有各 Worker、原本的序號緩衝和合併實例。這些數字是線性記憶體大小，瀏覽器程序的 RSS 另計。八個在 M1 Max 上比四個再快約 1.7–1.8 倍。四個是已有原生做法和這批量測支持的起點，裝置若同時執行其他 CPU 工作或提供較少核心，可降低 worker 數。四個與八個 worker 結合稀疏矩陣的各一次建樹是 9.11 秒及 4.90 秒，根和路徑一致。

以 20,000 筆單獨記錄 Chrome 的 renderer CPU。正式路徑的 3.763 秒牆鐘時間消耗 3.728 CPU 秒（約 0.99 個核心），追蹤裡只有一個 `DedicatedWorker thread` 的長任務。分樹原型使用 1／4／8 個 Worker 時，分別在 3.119／0.801／0.474 秒內消耗 3.146／3.168／3.207 CPU 秒，約等於 1.0／4.0／6.8 個核心的平均算力。瀏覽器和作業系統仍可讓執行緒在不同核心間移動。 [分樹協調程式](scratch/browser-tree-build/experiment.ts) · [Chrome CPU 與追蹤量測](scratch/browser-tree-build/run-browser.mjs)

稀疏化的試作把 46 個部分輪的每輪矩陣乘法由分支 9 項降到 5 項、葉 16 項降到 7 項。把七次方和恢復原基底的成本一併計入，分支的有限體平方與乘法從 766 降至 586 次，葉從 1,176 降至 771 次。沿用原常數、對外狀態與結果。Go 的重用原型逐次核對完整樹根與缺席路徑。瀏覽器若重用持久資料，需要規範以發證金鑰和演算法版本區分的快取、資料失效與有上限的記憶體成本，並繼續驗證清冊。按本機第一份清冊的數字，優先做多 Worker，稀疏化可以獨立追蹤。 [矩陣試作及測試](scratch/browser-tree-build/sparse-mds.py) · [重用試作](scratch/browser-tree-build/reuse.go) · [Go 重用定義](../../crl/tree.go#L54-L98) · [清冊規格](../../spec/revocation-tree.md#tree)

### 建置旗標

| 旗標 | 建樹秒數，中位數（範圍） | WASM 位元組 |
|---|---:|---:|
| 預設 `3`／fat LTO | 3.16（3.09–3.19） | 115,138 |
| `+simd128` | 3.11（3.09–3.20） | 115,191 |
| `opt-level=2` | 3.00（2.96–3.06） | 103,440 |
| `opt-level=s` | 3.66（3.65–3.79） | 100,895 |
| `lto=thin` | 2.96（2.95–2.96） | 116,602 |
| `lto=off` | 3.01（3.00–3.02） | 125,254 |

同樣前 20,000 筆假序號、同一個精簡 WASI reactor 的程式，每組跑三次。預設是 `opt-level=3`、fat LTO、`codegen-units=1`、overflow checks 開啟，WASI 用 `panic=abort`；各組只動標出的旗標。`+simd128` 的反組譯有 `v128.load/store`，沒有編出 `i32x4.mul`、`i64x2.mul` 或整數向量擴寬乘法。單獨使用編譯器旗標的量測範圍是樹，完整 prover 與目標瀏覽器仍須另驗。 [Rust release 設定](../../device-core/Cargo.toml) · [正式 WASM 命令](../../web/scripts/build-wasm.sh) · [旗標試作](scratch/browser-tree-build/build-variants.sh)

## 跨來源隔離和元件

同來源 Worker 可各有自己的 WASM 線性記憶體。依序號低位元分派，使用可移交的 `ArrayBuffer`，只把局部根、鍵數與缺席路徑交回合併。四份可沿用原生的最低兩位元分割方式，並照規格處理空樹和單葉直接提升。這種排法可以保留現行標頭。以 `SharedArrayBuffer` 共用 WASM 記憶體的作法，還需要隔離的執行環境與支援共享記憶體的 WASM 建置。 [分割及合併](../../device-core/checks/src/tree.rs#L140-L238) · [樹的形狀](../../spec/revocation-tree.md#tree)

無頭 Chrome 158.0.8127.108 在兩個不同的 loopback 連接埠測頁面與合成元件視窗。頁面讀 `crossOriginIsolated` 並把共享緩衝區交給同來源 module Worker，後者以 `Atomics.store` 寫回。合成視窗用 `window.opener.postMessage` 回報就緒，首頁比對來源與視窗參照。跨來源資源另測 `mode: "cors", credentials: "omit"` 的 GET 和 no-CORS 指令碼。

| 首頁政策 | 首頁和 Worker 可共享緩衝區 | 跨來源視窗回報就緒 | 無 CORS 或 CORP 的 no-CORS 資源 |
|---|---|---|---|
| 現行 `COOP: same-origin-allow-popups` | 否 | 是 | 可載入，帶 cookie |
| 現行 COOP 加 `COEP: require-corp` | 否 | 是 | 擋下 |
| `COOP: same-origin` 加 `COEP: require-corp` | 是 | 否 | 擋下 |
| `COOP: same-origin` 加 `COEP: credentialless` | 是 | 否 | 可載入，省略 cookie |
| 現行 COOP 加 `Document-Isolation-Policy: isolate-and-credentialless` | 是 | 是 | 可載入，省略 cookie |

所有組合都能讀 CORS GET。加 `Cross-Origin-Resource-Policy: cross-origin` 的 no-CORS 資源在 `require-corp` 下也載入。用 `COOP: same-origin` 開的合成視窗仍導覽成功，但原頁面看到 `WindowProxy.closed === true`，收不到回報。這正是目前 HiPKI 橋接需要的參照。它以頂層視窗開 `http://localhost:61161/popupForm`，等就緒訊息後用 `postMessage` 送請求。元件沒有 CORS，改用 `fetch` 無法接起來。這組測試只使用合成視窗與 Chrome，真元件及其他瀏覽器的行為仍待驗。 [HiPKI 橋接](../../web/docs/component-bridge.md) · [視窗程式](../../web/src/card/hipki.ts#L192-L223) · [發送方式](../../web/src/card/hipki.ts#L291-L319)

現行正式及測試站的 `/proof` 靜態檔用 `COOP: same-origin-allow-popups`。腳本、Worker、WASM、CSS、字型、圖片從同來源載入。資料網域的清冊及證明金鑰已用 CORS GET 且省略憑據，對應表中各組都成功的路徑。地圖、憑證中心與過卡頁的 Threads 預覽是頂層導覽。證明頁和查詢頁另有 Threads iframe，若標頭擴到全站，還要驗證它在各瀏覽器的載入。未來新增的跨來源嵌入資源也須符合 CSP，若加 `require-corp` 還須取得 CORS 或 CORP 許可，若加 `credentialless` 則 no-CORS 請求無憑據。僅加 COOP/COEP 也不會把現有的一個 Worker 分成多份。 [頁面標頭](../../worker/src/headers.ts#L114-L128) · [資料檔 GET](../../web/src/api.ts#L52-L72) · [資料網域 CORS 設定](../../worker/docs/maintainer-setup.md) · [外部導覽](../../web/docs/profile-preview.md) · [證明頁的 iframe](../../worker/src/pages/proof.ts#L44)

## 手機 app

Android 從背景步驟呼叫 Kotlin／JNI，iOS 從 detached task 呼叫 Swift／C，兩者都呼叫 `idc_session_build_tree`。現行原生 Rust 由呼叫執行緒分割與合併，另外用四個 scoped threads 同時計算四棵子樹。它們同樣承擔全新清冊的七次方 Poseidon 成本，但沒有瀏覽器 WASM 的單執行緒建樹和 JS 複製路徑。 [Android 呼叫](../../android/app/src/main/kotlin/tw/iamreal/app/flow/CardProof.kt#L685-L694) · [JNI](../../android/jni/iamreal_device_core_jni.c#L340-L344) · [iOS 呼叫](../../ios/App/CardProofFlow.swift#L681-L688) · [Rust Session](../../device-core/prover/src/session.rs#L560-L585) · [四個執行緒](../../device-core/checks/src/tree.rs#L284-L335)

已發布的 iPhone 14 Pro 實機研究量的是 **G3、176,202 筆**假序號，當時的六執行緒研究程式三次只算樹為 **1.949–2.147 秒**。現行 app 的四執行緒路徑與 339,764 筆 G2 的秒數另待實機量測。Android 的 `duration/tree` 只有耗時區間等通用欄位，沒有發證金鑰或清冊筆數，無法由 1–3 秒的區間判定是哪一代。 [iPhone 實機記錄](proof-migration-measurements-2026-12-08.md#手機從清冊建樹) · [計數欄位](../../spec/counts.md#a-count) · [Android 計時](../../android/app/src/main/kotlin/tw/iamreal/app/flow/CardProof.kt#L685-L694)

## 方法與驗證

Apple M1 Max，8 個效能核心、2 個節能核心，64 GB，macOS 27.2.1，Chrome 158.0.8127.108，Rust 1.99.1，Go 1.26.1，Node.js 22.23.4，Vite 8.3.6。以 `79764950` 的程式跑已解碼的序號。從該提交重建的完整 reactor 與前次量測的 WASM 有相同 SHA-256（`c979808b0bac9b65da87cfdb812aac3861141c7b019e1fcb8148ce491f5d8cec`）。同一個固定種子的產生器重建前次 60.7 秒量測的輸入，固定查序號 1。二進位檔是每筆 20 B 的 little-endian 序號，SHA-256 為 `d688daa351c4f7ed79a7f2502d80697fb36c1764f0576b484c12f38c710796d0`。Rust/Go 的計時從建立好序號陣列開始。瀏覽器計時從已編譯且已核對的模組交給 `build` 起，含啟動 Worker、產生本機缺席路徑和回覆。獨立單執行緒量測可用作機器負載的對照，原生四執行緒第三次跑得較慢，仍保留於表內。建樹對照都排除下載、清冊解析與驗章、證明金鑰及見證程式。專用測試服務只開 loopback，執行採用共享測試鎖，有其他工作同時使用機器。 [資料產生器](scratch/browser-tree-build/input.py) · [重跑指令](scratch/browser-tree-build/README.md)

這批假序號的低位元分布規律，恰有 `2n−1` 個非空節點。先前用另一種分布造的 176,202 筆假序號有 430,188 個非空節點，平均每筆 2.44 個。若同樣筆數的清冊接近後者，而且把額外節點按較便宜的分支雜湊計，純算術約多 17%。實際清冊以其分布為準，先用本機多 worker 數字定初步目標，並在舊型或低核心數的電腦驗證。 [先前樣本與節點數](poseidon7-2026-12-08.md#雜湊怎麼用在樹上)

Go、原生 Rust 和 Chrome 得到相同的根 `bab764dcd5db981926041e69251008f5e94e10dda615c66edbaea01d788b20b6`。完整瀏覽器路徑以及通過驗證的加速原型，對 `poseidon7.json` 逐項比對根、128 個 sibling、葉欄位、在樹內與碰撞錯誤。大輸入也比對根與完整缺席路徑的 SHA-256 `510f5717cd108fb64e88b3abd38c081bb77131cc24aa22ec036df1ed6e467562`。Go 和 Rust 的套件測試另讀規格標準答案，Rust 的建樹測試包含整份假清冊。 [樹規格](../../spec/revocation-tree.md#tree) · [ADR-0012](../adr/0012-write-circuits-in-circom-on-spartan2.md) · [共用向量](../../spec/vectors/poseidon7.json) · [整份清冊向量](../../spec/vectors/revocation-tree-poseidon7.json)
