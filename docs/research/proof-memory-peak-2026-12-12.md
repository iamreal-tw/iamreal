# 裝置端出證的記憶體峰值

Mac 原生基準的 **Rust 配置峰值在內層 sum-check 準備**，G2、G3 都約 **2.03 GiB**。**行程最高 RSS 在清理**，兩代分別為 **2.65／2.76 GiB**。切成單執行緒幾乎沒有降低這兩個高點。先縮短 Spartan2 大表格與見證複本的存活期，再調整證明金鑰的反序列化容量。這兩種修改可沿用現有證明格式及驗證金鑰。[原始量測](scratch/proof-memory-peak/samples.csv) · [重跑與驗證](scratch/proof-memory-peak/README.md)

兩步都做後，Mac 試作的最高 RSS 降到 **G2 2.04 GiB、G3 2.21 GiB**，比基準少約 **623／573 MiB**。取樣 `phys_footprint` 降到 **1.55／1.61 GiB**。已有 4 GB iPhone 完成出證，4 GB Galaxy A07 六次有一次遭系統終止。**4 GB 能否穩定完成仍待改後實機回歸。** [既有 4 GB 數字](#4-gb-實機要驗到什麼)

## Mac 原生量測

2026-12-12，Apple M1 Max（10 核、64 GiB）、macOS 27.2.1（26B131）、arm64 Release、Rust 1.99.1。基準為 `fb571aa7`，Spartan2 為 `0578977f51cf0989dc90ec4fec5a951e5cec7fe8`。每次開新行程，交替跑 [`fixture.py`](../../circuits/card-proof/fixture.py) 的 `g2-leaf`、`g3-leaf`，保留作業系統檔案快取。基準及試作以同一份 iOS C 載入器串流解壓、對映金鑰，再核對兩個 SHA-256，呼叫與 app 相同的 `proof::prove`，包含 circom C++、Spartan2 及 Rust 的清零配置器。這個行程直接從假卡電路輸入開始。主程式止於出證結束、解除對映。完整 app 數字用後文的實機表對照。[原生入口](../../device-core/prover/src/session.rs#L853-L866) · [載入器](../../device-core/prover/native/key_mapping.c#L71-L144) · [重跑指令](scratch/proof-memory-peak/README.md)

儀器每約 2 ms 及各階段起訖記 RSS、Darwin `phys_footprint` 和全部 malloc zone 現用位元組。Rust 另在每筆配置即時計數，`realloc` 搬移時兩份同時計入。取樣有可能漏掉短尖峰，`ru_maxrss` 可核對整趟 RSS。`proof_cleanup` 從序列化完成到 Rust 出證返回，`unmap` 邊界包含前段終值。三種建置、兩種執行緒數、兩代各三次，共 36 份證明，全部由原版 `spartan-verify` 用釘住的驗證金鑰及固定的公開輸入驗過。開始前的一分鐘負載在 6.41–10.64 之間。CSV 保留每筆開始和結束的 1／5／15 分鐘負載、毫秒和各階段末值及峰值（位元組）。[量測與驗證欄位](scratch/proof-memory-peak/README.md) · [原始量測](scratch/proof-memory-peak/samples.csv)

下表為基準六執行緒、每代三次的中位數。每格是階段末值／階段峰值，單位 MiB。RSS 與 malloc 是取樣，Rust 是配置計數。單執行緒與試作的每筆階段值都在 CSV。

| 階段 | G2 RSS | G2 malloc | G2 Rust | G3 RSS | G3 malloc | G3 Rust |
|---|---:|---:|---:|---:|---:|---:|
| 讀取、解壓、對映 | 2／33 | 0／0 | 0／0 | 2／44 | 0／0 | 0／0 |
| 核對產物雜湊 | 499／499 | 0／0 | 0／0 | 606／606 | 0／0 | 0／0 |
| circom 見證 | 855／855 | 51／354 | 51／51 | 978／978 | 57／370 | 57／57 |
| 線路解碼、建池 | 961／961 | 64／147 | 64／147 | 1,091／1,091 | 64／153 | 64／153 |
| 反序列化證明金鑰 | 1,361／1,361 | 842／858 | 800／816 | 1,491／1,491 | 856／872 | 800／816 |
| Spartan2 預處理 | 1,361／1,361 | 906／906 | 864／864 | 1,491／1,491 | 920／920 | 864／864 |
| Spartan2 合成線路 | 1,508／1,508 | 1,034／1,066 | 992／1,024 | 1,644／1,644 | 1,048／1,080 | 992／1,024 |
| Hyrax 見證承諾 | 1,573／1,573 | 1,098／1,098 | 1,056／1,056 | 1,709／1,709 | 1,112／1,112 | 1,056／1,056 |
| 外層 sum-check 準備 | 1,893／1,893 | 1,418／1,418 | 1,376／1,376 | 2,029／2,029 | 1,432／1,432 | 1,376／1,376 |
| 外層 sum-check、遮罩開啟 | 1,893／1,893 | 1,418／1,418 | 1,376／1,376 | 2,029／2,029 | 1,432／1,432 | 1,376／1,376 |
| 內層 sum-check 準備 | 2,597／2,597 | 2,058／2,122 | 2,016／2,080 | 2,733／2,733 | 2,072／2,136 | 2,016／2,080 |
| 內層 sum-check | 2,598／2,598 | 1,802／2,058 | 1,760／2,016 | 2,734／2,734 | 1,816／2,072 | 1,760／2,016 |
| 內層遮罩開啟 | 2,598／2,598 | 1,802／1,802 | 1,760／1,760 | 2,734／2,734 | 1,816／1,816 | 1,760／1,760 |
| Hyrax 見證開啟 | 2,611／2,611 | 906／1,803 | 864／1,761 | 2,741／2,741 | 920／1,817 | 864／1,761 |
| 證明序列化 | 2,611／2,611 | 906／906 | 864／864 | 2,741／2,741 | 920／920 | 864／864 |
| Rust 清理 | 2,708／2,708 | 0／906 | 0／864 | 2,831／2,831 | 0／920 | 0／864 |
| 解除對映 | 2,212／2,708 | 0／0 | 0／0 | 2,227／2,831 | 0／0 | 0／0 |

### 三個高用量階段

1. **見證結束時已釋放 C++ 配置。** G2／G3 的見證階段 malloc 取樣峰值為 354／370 MiB，返回時為 51／57 MiB，與線路輸出大小相符。此時 G3 的 RSS 約 978 MiB，其中約 605 MiB 可由金鑰、`.dat` 的唯讀對映解釋（同時 footprint 約 373 MiB）。Rust 要算見證之後才反序列化證明金鑰。到了反序列化末，Rust 從約 64 MiB 增至約 800 MiB，兩代都多約 736 MiB。壓縮檔的大小會低估這段配置。[見證呼叫順序](../../device-core/prover/src/proof.rs#L33-L61) · [C++ 釋放](../../device-core/prover/native/prepare.py#L25-L55) · [反序列化](../../device-core/prover/src/proof/assignment.rs#L27-L48)
2. **最大 Rust 配置在內層 sum-check 準備。** 兩代各補到 `2^21` 列及 `2^21` 個見證槽位，每個 field element 32 B。進內層時，外層四張 64 MiB 表仍在，內層另外有 `r_x` 評估 64 MiB、A/B/C 三張各 128 MiB、再合成 `poly_ABC` 一張 128 MiB。`z.resize` 到 128 MiB 時還活著舊約 64 MiB 的 `z`。基準內層準備達 2,080 MiB Rust，承諾最高約 1,056 MiB。上述資料依問題大小決定，與 Rayon 執行緒數無關。六條和一條執行緒的 Rust 峰值相同至 0.1 MiB，G2 RSS 中位數只少約 1.3 MiB，G3 約持平。iPhone 的單執行緒數字也只比六執行緒均值低 26／35 MiB。Mac 從算見證到 Rust 出證返回，G2 中位數從 3.68 增至 5.71 秒，G3 從 3.74 增至 6.24 秒。保留依資源選擇平行度的做法，優先縮短大物件的重疊。[外層表和 `z`](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L477-L517) · [內層表和 `z.resize`](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L108-L147) · [內層準備](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L583-L647) · [iPhone 實測](proof-migration-measurements-2026-12-08.md#整合版的-iphone-實機量測2026-12-10)
3. **常駐頁的最高點較晚。** 基準六執行緒時，Rust 內層準備的瞬時峰值約 2,080 MiB，序列化末已降至 864 MiB，清理末不到 1 MiB。同期 RSS 從序列化末的 2,611／2,741 MiB 升到 2,708／2,831 MiB。配置器的 `ZeroOnFree` 在釋放前寫滿整塊配置，可能讓原本未觸及的容量變成常駐頁，macOS 也可能保留釋放後的頁面。量到的是這兩種記帳的差異。原始數字無法逐頁歸因。G3 峰值時的 RSS 與 footprint 約差 605 MiB，接近當時仍對映的證明金鑰加 `.dat` 各 590、14 MiB。[清零路徑](../../device-core/prover/src/alloc.rs#L55-L78) · [原始樣本](scratch/proof-memory-peak/samples.csv)

## 為什麼 CI 的 3.30 GiB 比 iPhone 的 2.08 GiB 大

整合版 iPhone 14 Pro（6 GB、iOS 27.2.1）每筆用新行程。出證回傳時讀核心累計的 `ledger_phys_footprint_peak`，六執行緒的 G2 為 2,067–2,103 MiB、G3 為 2,099–2,132 MiB。基準版與當時量測的核心出證路徑、C 對映載入器及釘住產物相同，可用下列命令查核。校準行動裝置時應使用這一組整合版數字。[iPhone 14 Pro 實測](proof-migration-measurements-2026-12-08.md#整合版的-iphone-實機量測2026-12-10)

```sh
git diff dcd0d5ad..fb571aa7 -- circuits/card-proof/artifacts.sha256 \
  device-core/prover/src/proof.rs device-core/prover/src/proof \
  device-core/prover/native/key_mapping.c ios/App/BundledFile.swift
```

- **紀錄能確認的事。** #1385 留言摘錄第六片在「改成別的帳號」出證時，lowmemorykiller 結束 app，報 `3,457,756 kB`，測試看到桌面。若依 Linux 這類日誌的 1 kB = 1,024 B 換算，是 3,376.7 MiB（3.298 GiB），數值上與 iPhone 最大值差 1,245 MiB。AOSP 的 Android 10 使用者空間 `lmkd` 從 `/proc/<pid>/statm` 取當時的 RSS 頁數來估計，然後乘以每頁的 KiB 數。這筆數字來自票上摘錄。完整 log tag、映像來源與 PID 才能確認這次走的實作及記帳口徑。[#1385 留言](https://github.com/iamreal-tw/iamreal/issues/1385) · [CI 第六片](https://github.com/iamreal-tw/iamreal/actions/runs/48905176018/job/150409938346) · [AOSP RSS 讀法](https://android.googlesource.com/platform/system/core/+/refs/heads/android10-dev/lmkd/lmkd.c#1221) · [AOSP 終止日誌](https://android.googlesource.com/platform/system/core/+/refs/heads/android10-dev/lmkd/lmkd.c#1379)
- **流程能確認的事。** Android CI 用 Linux runner、API 29 x86_64 模擬器，guest 配 4 GiB、4 個虛擬 CPU。#1377 的 iOS/macOS runner 屬於另一套流程。第六片在換帳號前先建立和更新過證明，區段之間沒有要求重啟 app，兩張一般假卡的發證金鑰都是 G3。其他七片執行不同流程。工作流程可收 `logcat.txt` 及失敗畫面，可用來核對同一 PID 的事件順序。[Android CI 設定](../../.github/workflows/android-flow.yml#L275-L294) · [模擬器配置](../../.github/workflows/android-emulator.sh#L45-L72) · [第六片計畫](../../android/test/parts.ts#L82-L125) · [逐段執行](../../android/test/card-proof.ts#L230-L256) · [假卡發證金鑰](../../web/test/app-backend.ts#L176-L192) · [失敗資料](../../.github/workflows/android-flow.yml#L338-L355)
- **可能貢獻的差值。** Linux RSS 計入常駐的檔案頁，Darwin 的 footprint 依行程 ledger 記帳。G3 金鑰對映長 618,502,234 B（589.9 MiB），因此單一對映最多能解釋這個量級的 RSS，當時的常駐頁數待核對。Mac 的 G3 在同一行程同時量到 RSS 和 footprint 約差 605 MiB，即使拿 Mac 的 RSS 和 CI 比，數值仍差約 545 MiB。JNI 在預先檢查時會對映再解除，出證時再對映，保持到 Rust 返回。前次出證後配置器保留的頁、完整 app 的其他資料、ABI 與配置器差異，都可能增加同一行程的用量。guest 中其他行程和檔案快取也可能改變系統何時終止 app。要分辨這幾項，需在同一平台量新行程與連做數份，按階段記 `RssAnon`、`RssFile`、`RssShmem`，必要時用 `smaps_rollup` 核對。拿到分項樣本後才能量化差值和檢查是否有洩漏。[Linux `/proc` 記帳](https://www.kernel.org/doc/html/v6.11/filesystems/proc.html) · [Darwin 記帳](https://github.com/apple/darwin-xnu/blob/main/osfmk/kern/task.c) · [Android 檢查金鑰](../../android/jni/iamreal_device_core_jni.c#L388-L397) · [Android 出證](../../android/jni/iamreal_device_core_jni.c#L446-L467) · [iOS 金鑰長度](../../ios/App/BundledFile.swift#L18-L29)

## 各階段能省多少

下表的「格式相同」指現行證明的欄位和序列化格式，以及現行驗證金鑰的位元組。出證使用新鮮亂數，同一組假卡輸入的兩次證明本來就會有不同位元組。保持逐輪算式、transcript 順序和遮罩來源，才能沿用原驗證器。[證明格式及驗證金鑰摘要](../../spec/proof-verification.md) · [既有逐列遮罩檢查](../../ios/test-proof-randomness.mjs)

| 階段 | 能採取的做法、改動位置 | 可省容量、格式與風險 |
|---|---|---|
| 讀取、解壓、核對 | app 已用 64 KiB 緩衝串流解壓到暫存檔，以唯讀方式對映。可在解壓時同步算 SHA-256，驗過完整檔案才使用，把核對的一次全掃描移出對映的生命週期。改 app 的 C 載入器和核心的檔案認證交界。[解壓與對映](../../device-core/prover/native/key_mapping.c#L71-L144) · [核對](../../device-core/prover/src/artifacts.rs#L47-L55) | 估計省去核對階段最多約 484／590 MiB 的金鑰檔常駐頁，普通反序列化會再觸碰這些頁，對後段最高點預期很小。格式相同。須保證核對的是之後讀的同一份不可變資料、失敗即停止。 |
| 反序列化 | 針對已認證的 bincode 金鑰按已驗界線的長度分配 CSR `data`、`indices`、`indptr`，避開 Serde 由最多 1 MiB 起逐次成長。路徑在釘住的 Spartan2、Rust 核心的認證之後。[CSR 形狀](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/r1cs/sparse.rs#L11-L23) · [Serde 1 MiB 起始上限](https://github.com/serde-rs/serde/blob/v1.0.228/serde_core/src/private/size_hint.rs#L12-L22) · [試作](scratch/proof-memory-peak/instrument.py) | 實測金鑰在 Rust 現用的增量從兩代各 736 MiB 降至 484／590 MiB，整趟 RSS 在第一步的基礎上再省約 174／125 MiB。格式及兩把金鑰檔相同。正式做法需先驗各區段長度、總長及索引，使用可失敗的配置。專用讀取入口可保留一般反序列化和驗證端對不可信資料的原行為。 |
| 反序列化再減 | 在 Spartan2 讓兩次矩陣走訪讀唯讀 CSR 視圖或固定大小區塊。可從現有 bincode 的偏移讀取並逐段解碼欄位。另一路是提供有明確長度、對齊及固定寬度的證明金鑰格式，例如把符合上限的索引縮成 `u32`。同一批矩陣會在外層乘法和內層評估各走一次。[兩次走訪](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L492-L612) · [金鑰重建承諾](../adr/0038-circuit-source-in-this-repository.md) | exact-capacity 版後，估計尚可把約 484／590 MiB 的整份 Rust 工作物件換成區塊緩衝。例如三個 16 MiB 工作區，目標少約 436／542 MiB Rust 現用。檔案頁仍可常駐，RSS／footprint 的節省需再量。沿用 bincode 視圖可保留兩把金鑰。另制格式改證明金鑰及釘住摘要，驗證金鑰和證明格式可維持。須驗長度、索引、溢位、對齊和欄位正規表示，以解碼轉成欄位的 Rust 表示。重解碼與 I/O 可能拉長低階裝置出證時間。 |
| 見證、釋放 circom | C++ 的 calculator、訊號陣列、見證索引等在 `witness::calculate` 返回前已釋放，初始 `.dat` 對映由 app 持有。訊號陣列仍是見證階段最大的配置，可另評估 circom 的活躍訊號區域重用。保守做法先在兩階段呼叫之間解除 `.dat`，並在 Rust 解碼時按已知線數預配 `Vec`。[C++ 建、釋放](../../device-core/prover/native/prepare.py#L25-L55) · [Rust 輸出長度](../../device-core/prover/src/witness.rs#L85-L114) · [線路解碼](../../device-core/prover/src/proof/assignment.rs#L19-L24) | 基準見證結束 malloc 從取樣的 354／370 MiB 回到 51／57 MiB，約 303／313 MiB 的暫時配置已消失。估計 `.dat` 只再省約 13／14 MiB RSS，預配解碼向量省該階段約 45／39 MiB Rust 配置峰值、後段約 13／7 MiB 常駐容量。格式相同。訊號重用需保證生成程式最後一次讀取和清零語意。 |
| 金鑰和見證重疊 | 現在先對映並核對金鑰，算完見證才反序列化。若將出證入口分成先產生線路、後載入金鑰，可使見證時的檔案金鑰頁與 C++ 大陣列少重疊。後半需要工作金鑰及見證同時存在。將 Rust `Assignment` 改為擁有線路並在合成後釋放，可縮短這段重疊。[原生呼叫順序](../../device-core/prover/src/proof.rs#L33-L61) · [借用線路](../../device-core/prover/src/proof/assignment.rs#L66-L88) | 後移金鑰讀取的見證階段 RSS 最多省約 484／590 MiB，出證峰值仍讀兩者。合成後釋放線路估計可讓後半少約 64 MiB Rust 容量。格式相同。仍需在 Spartan2 讀取金鑰前完成認證，維持同一題目、錯誤及取消時釋放。 |
| Spartan2 準備與承諾 | 改釘住分支，讓單次出證移交已有的 `W`、在最後用完後立即釋放合成的 `aux_assignment` 與 `PrepSNARK` 複本。避免串接 `z` 前先複製 `W.W`。承諾對 1,024 欄各列做 MSM，可讓每個 worker 重用 scratch 並保留亂數遮罩。[準備與 clone](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L208-L251) · [合成、承諾、返回 W](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/bellpepper/zk_r1cs.rs#L434-L484) · [Hyrax 承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/hyrax_pc.rs#L131-L217) | `release-fold` 實測的配置差額見[試作結果](#建議順序與預期峰值)。單一補齊的 `W` 是 64 MiB，合成的 aux 容量約 64 MiB。避免 `W.W.clone()` 的局部估計上界再省 64 MiB。承諾 MSM 的分配份額在本輪未單獨試改。格式相同。正式介面須保留需要重用預處理狀態的其他呼叫者，並走原有清零路徑。 |
| 外層及內層 sum-check | 外層四個表最後一輪後可釋放。內層以兩個向量重用暫存器，同時仍按每個矩陣原來的順序累積及乘權重。也可把權重先乘進 `r_x`，三個矩陣直接累加到一個表，將峰值少一張表，代價是改迴圈與平行方式。[外層、內層的表](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L477-L647) · [truncate 保留容量](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/polys/multilinear.rs#L34-L61) | `release-fold` 實測見[試作結果](#建議順序與預期峰值)。尺寸推算，四個外層表共 256 MiB，內層每張表 128 MiB。兩表再減到一表，局部估計最多另省 128 MiB，整趟峰值也可能已在外層。格式相同。改變矩陣遍歷會影響平行度及時間，應比對同一輸入的多項式值並用原版驗證器跑差異測試。 |
| 遮罩及 Hyrax 開啟 | 開啟需保留 `W` 和其遮罩，以及 Hyrax 的承諾金鑰。大矩陣走訪在內層表完成時已結束，讓 Spartan2 只把開啟需要的資料帶到這裡，可使工作金鑰更早釋放。開啟以 1,024 欄的 `LZ` 等短陣列為主。[開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L639-L700) · [Hyrax 的 LZ](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/hyrax_pc.rs#L289-L357) | 估計可提前釋放約 484／590 MiB 的 CSR（按精確預配後），不直接降低先前的表格高點。若配置器保留頁面，RSS 下降會延遲。格式相同。須保留開啟用的遮罩與 `W`，並維持 transcript。 |
| 序列化與清理 | 序列化的輸出只有 112,459／113,003 B，bincode 已按編碼後的長度預配。可讓原生端把出證後的物件先釋放，再組送出請求。清零會觸碰整塊配置，縮小 `Vec` 的未使用的容量比換寫出方法有用。[原生序列化](../../device-core/prover/src/proof/assignment.rs#L48-L61) · [bincode 的預配](https://docs.rs/crate/bincode/1.3.3/source/src/internal.rs#25) · [清零配置器](../../device-core/prover/src/alloc.rs#L55-L78) | 直接串流編碼即使省掉一份證明輸出，估計也只少約 0.11 MiB Rust 配置。Mac 基準清理期間 RSS、footprint 比序列化末再高約 90–97 MiB。針對空容量的試作見[試作結果](#建議順序與預期峰值)。格式相同。見證和中間資料仍須清零。 |

以上估計是各階段的容量差，不能直接相加當作整趟峰值。兩個試作的證明均以現行驗證金鑰及已知公開輸入獨立驗證。[量測及驗證指令](scratch/proof-memory-peak/README.md)

## 建議順序與預期峰值

| Mac 組合（六執行緒，各三次） | 最高 RSS G2／G3（MiB） | 取樣 footprint G2／G3（MiB） | Rust 峰值 G2／G3（MiB） |
|---|---:|---:|---:|
| 基準 | 2,708／2,831 | 2,211／2,227 | 2,080／2,080 |
| ① 提早釋放、重用表格 | 2,260／2,383 | 1,762／1,778 | 1,312／1,312 |
| ② 加上證明金鑰精確預配 | 2,085／2,258 | 1,587／1,653 | 1,060／1,166 |

1. **先做 Spartan2 中間資料的生命週期。** 在保留現有 `PrepSNARK` 介面的前提下走單次出證路徑，提早釋放用完的見證複本與外層表，再重用內層表。第一步的試作兩代 RSS 各少約 449 MiB，Rust 配置峰值各少 768 MiB。兩代的 RSS 仍在清理達峰。以現行 bincode 和驗證金鑰核對這一步，另比較裝置端時間。表內為中位數，Mac 從開始載入到解除對映的六執行緒時間約 4.1–5.2 秒，同時間有其他工作，先量手機才可下速度結論。[試作與命令](scratch/proof-memory-peak/README.md) · [每筆時間及負載](scratch/proof-memory-peak/samples.csv)
2. **接著精確分配工作金鑰。** 讀已核對的金鑰後按已驗界線的長度預配。試作讓序列化後清理時的額外 RSS 由約 97／90 MiB 降至約 13／7 MiB，支持清零觸碰空容量是原峰值成因之一。兩步完工後，原生出證可用 G3 約 2.21 GiB RSS、約 1.61 GiB footprint 作 Mac 預期值。在同樣 64 位元配置和相同表格尺寸的假設下，行動平台的 Rust 配置目標約 1.14 GiB，整個 app 的 RSS 和 footprint 要以實機為準。[階段末值及峰值](scratch/proof-memory-peak/samples.csv)
3. **量完 4 GB app 再決定是否改金鑰讀法。** 先量兩步改後的完整流程，尤其 Galaxy A07 的同一行程多次出證。若仍有低記憶體終止或餘裕不足，優先試唯讀分段的 CSR 讀法，再依重跑結果決定是否新增證明金鑰格式。保留現行清零和驗證相容性，並用重建流程對照釘住的驗證金鑰。[金鑰重建規則](../adr/0038-circuit-source-in-this-repository.md) · [實機驗證條件](#4-gb-實機要驗到什麼)

## 4 GB 實機要驗到什麼

既有 4 GB iPhone 13 在 iOS 15.4.1 完成一筆，在 iOS 18.5 完成六次出證，其中一筆未擷取完成畫面。都用一條執行緒，iOS 18.5 的 G3 取樣 footprint 約 1,878 MiB。Galaxy A07（裝置回報 3,612 MiB）同樣用一條執行緒，五筆成功的最高 RSS 為 2,116–2,152 MiB，另有一筆 G2 被系統終止。被終止那筆出證前估計可用 1,535 MiB，比三筆成功的樣本高。Android 的全系統 `availMem - threshold` 和 iOS 行程 `os_proc_available_memory()` 都是當下估計，各有自己的口徑。標示 4 GB 無法推出 app 的可用額度，也無法從 Mac 的差額推算手機的安全門檻。[4 GB iPhone 量測](proof-migration-measurements-2026-12-08.md#4-gb-iphone-的遠端實機量測) · [Galaxy A07 量測](proof-migration-measurements-2026-12-08.md#整合版的-android-實機量測2026-12-10) · [Android 預算](../../android/app/src/main/kotlin/tw/iamreal/app/core/AndroidProof.kt#L7-L14) · [Apple API](https://developer.apple.com/documentation/os/os_proc_available_memory)

先在 iPhone 13、Galaxy A07 與另一款 4 GB Android 的 Release app 用假卡對照改前改後。每代都跑冷啟動一份、同一行程接連做首次／更新／換帳號，並涵蓋乾淨開機和平常背景負載。各輪要完成出證並獨立驗過，記錄裝置、系統版本、階段峰值、出證時間、終止原因和剩餘量。Android 取 `VmHWM` 和 RSS 分項，API 30 以上加 `ApplicationExitInfo`。iOS 取 `phys_footprint`、ledger 峰值和系統終止紀錄。每個條件十輪零終止可作回歸檢查。若要聲稱某個條件下失敗率低於 5%，且各次獨立、條件相同，至少要 59 次零失敗才有單邊 95% 上界低於 5%（`1 - 0.05^(1/59)`）。同一行程內的三次出證計作一輪。對整個 4 GB 分級的結論還需更多裝置。[Android 終止原因的既有取法](../../android/measure/src/debug/kotlin/tw/iamreal/app/measure/MeasurementActivity.kt#L158-L170) · [iOS 的 RSS 與 footprint 取樣](../../ios/Tests/TestBackend.swift#L144-L156) · [獨立驗證](../../cmd/iamreal-verify/README.md)
