# 裝置出證的分段記憶體量測

以 macOS Release 建置跑原生出證，對照 Rust 配置器、macOS 配置器和行程記憶體的高點。原始資料、條件和結論見[研究筆記](../../proof-memory-peak-2026-12-12.md)。

## 重跑

從程式庫根目錄執行。需要 Xcode 命令列工具、Python 3、已安裝的 Rust 1.99.1 和已快取的 Cargo 依賴。量測使用基準提交的 [`fixture.py`](../../../../circuits/card-proof/fixture.py) 產生 `g2-leaf`、`g3-leaf` 假卡。`spartan` 指向包含釘住提交的 Spartan2 Git checkout。下列命令用基準提交重建電路產物、原生函式庫與獨立驗證器。若已有同一版本的產物，可接著從準備 `artifacts` 開始。兩把未壓縮的證明金鑰、`.dat` 和驗證金鑰都會檢查釘住的 SHA-256。每個測次用全新的行程，作業系統可沿用檔案快取。[電路重建步驟](../../../../circuits/card-proof/README.md)

```sh
scratch=docs/research/scratch/proof-memory-peak
out=$(mktemp -d)
spartan=/absolute/path/to/Spartan2
git worktree add --detach "$out/source" fb571aa758c5f045b5da721eff4f69fed89ded1b
(
  cd "$out/source"
  circuits/card-proof/rebuild.sh "$out/circuit" --artifacts-only
  device-core/prover/native/build.sh "$out/circuit" "$out/native"
  cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
)
verifier="$out/source/verifier/spartan-verify/target/release/spartan-verify"

mkdir "$out/artifacts"
for bits in 2048 4096; do
  name=card_proof_rs$bits
  cp "$out/circuit/$bits/${name}_cpp/$name.dat" "$out/artifacts/"
  gzip -n -c "$out/circuit/$bits/proving.key" > "$out/artifacts/$name.proving.key.gz"
  cp "$out/circuit/$bits/verifying.key" "$out/artifacts/$name.verifying.key"
done

for variant in baseline release-fold release-fold-exact-key; do
  bash "$scratch/build.sh" "$spartan" "$out/native" "$out/$variant" "$variant"
  for threads in 6 1; do
    bash "$scratch/run.sh" "$out/$variant/memory-probe" "$variant" \
      "$out/artifacts" "$out/$variant-$threads" "$threads" 3
  done
done

python3 "$scratch/results.py" "$verifier" "$out/artifacts" \
  "$out/baseline-6" "$out/baseline-1" "$out/release-fold-6" "$out/release-fold-1" \
  "$out/release-fold-exact-key-6" "$out/release-fold-exact-key-1" > "$out/samples.csv"
```

`build.sh` 取基準提交 `fb571aa7` 的 Rust 核心和釘住的 Spartan2 原始碼到輸出目錄。`instrument.py` 在複本插入量測點。`release-fold` 試作提前釋放及重用內層 sum-check 表格。`release-fold-exact-key` 在此基礎上試作依已認證金鑰中的長度預配矩陣向量。兩種試作都跑同一個原生入口。[寫入複本的位置](instrument.py) · [原生出證入口](../../../../device-core/prover/src/proof.rs)

`run.sh` 檢查建置標記，每次寫一個階段 CSV，另記開始及結束的 1／5／15 分鐘負載。`results.py` 要求各組完整，將證明和公開輸入交給 `spartan-verify`，全數驗過才輸出合併的 CSV。若重跑時調整次數，用 `results.py --runs` 設成同樣的次數。記憶體的欄位皆為位元組，`ms` 是毫秒。

| 欄位 | 量法 |
|---|---|
| `rss_end`, `rss_peak` | `TASK_VM_INFO.resident_size` 的階段末值、取樣最高值 |
| `footprint_end`, `footprint_peak` | `TASK_VM_INFO.phys_footprint` 的階段末值、取樣最高值 |
| `malloc_end`, `malloc_peak` | 全部 Darwin malloc zone 加總的 `size_in_use`，涵蓋 C++、GMP、Rust 等配置，取階段末值和取樣最高值 |
| `rust_end`, `rust_peak` | `ZeroOnFree` 底下的計數器每筆追蹤 Rust 的 `Layout::size()`，取階段末值和最高值。搬移配置時兩份在同一時間存在，會同時入帳 |
| `ru_maxrss` | 核心記下的整個量測行程最高 RSS。每個測次一個值 |

取樣在階段起訖和約每 2 ms 進行，排程延遲可能漏掉短尖峰。`malloc` 和 Rust 欄位涵蓋重疊的配置，只能各自比較。RSS 含常駐檔案頁，且配置器釋放物件後可能還保留頁面。[計數器及取樣](profile.rs) · [Darwin 呼叫](macos.c)
