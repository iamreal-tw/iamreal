# 重跑瀏覽器建樹量測

從程式庫根目錄以 Bash 執行。需要 Go、Rust 1.99.1、已安裝的 `wasm32-wasip1` target、Node.js 22.23.4、`web/node_modules` 的鎖定版 Vite、Chrome 和已快取的 Cargo、Go 相依套件。重的量測照工作環境的方式排隊，避免另一個 CPU 工作與它重疊。瀏覽器使用新設定檔及系統分配的 loopback 連接埠。

```bash
set -eu
repo=$PWD
scratch="$repo/docs/research/scratch/browser-tree-build"
export CARGO_NET_OFFLINE=true GOPROXY=off GOSUMDB=off

stage() {
    local dir=$1
    git -C "$repo" archive 79764950 | tar -x -C "$dir"
    cp "$scratch"/{bundle.mjs,run-browser.mjs,build-variants.sh,go.go,reuse.go} "$dir/"
    cp "$scratch"/{experiment.ts,experiment-worker.ts} "$dir/web/"
    cp "$scratch/browser.ts" "$dir/web/bench.ts"
    mkdir -p "$dir/device-core/checks/examples" "$dir/web/node_modules"
    cp "$scratch/native.rs" "$dir/device-core/checks/examples/tree-bench.rs"
    ln -s "$repo/web/node_modules/vite" "$dir/web/node_modules/vite"
    ln -s ../../protocol "$dir/web/node_modules/iamreal-protocol"
    python3 "$scratch/input.py" "$dir/input.bin"
}

build_full_reactor() {
    CARGO_PROFILE_RELEASE_PANIC=abort cargo +1.99.1 build --locked --release \
        --manifest-path device-core/Cargo.toml --target wasm32-wasip1 \
        -p iamreal-device-core --features browser --example browser-proof
}

run=$(mktemp -d)
stage "$run"
cd "$run"
cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --example tree-bench
go build -o go-bench go.go
for run_number in 1 2 3; do
    /usr/bin/time -l device-core/target/release/examples/tree-bench input.bin 1
    /usr/bin/time -l device-core/target/release/examples/tree-bench input.bin 4
    GOMAXPROCS=1 /usr/bin/time -l ./go-bench input.bin
done
go test ./crl -run 'Test(RevocationTreeVectors|Poseidon7Vectors|EmbeddedPoseidonParameters|TreeBuilderVectors)$'
cargo +1.99.1 test --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --test tree
go build -o reuse-bench reuse.go
GOMAXPROCS=1 ./reuse-bench input.bin

full_reactor=device-core/target/wasm32-wasip1/release/examples/browser_proof.wasm
baseline_wasm="$run/$full_reactor"
build_full_reactor
node bundle.mjs "$baseline_wasm" baseline input.bin
node run-browser.mjs baseline 'bench()' 'bench()' 'bench()' 'bench(20000)'
CPU=1 TRACE='bench(20000)' node run-browser.mjs baseline 'bench(20000)'

python3 "$scratch/prepare-variant.py" "$scratch" "$run"
sh build-variants.sh
node bundle.mjs "$baseline_wasm" experimental input.bin wasm-variants/experiment.wasm
VALIDATE='Promise.all([validateVariant(1),validateVariant(2),validateVariant(4),validateVariant(8),validateVariant("profile"),validateVariant("montgomery")])' \
node run-browser.mjs experimental 'benchVariant("skip")' 'benchVariant(2)' \
    'benchVariant(4)' 'benchVariant(8)' 'benchVariant(4)' 'benchVariant(8)' \
    'benchVariant("profile")' 'benchVariant("montgomery", 20000)' \
    'benchVariant("profile", 20000)'
CPU=1 node run-browser.mjs experimental 'benchVariant(4, 20000)' \
    'benchVariant(8, 20000)' 'benchVariant(1, 20000)' 'benchVariant(1)'

for option in release simd opt2 opts thin nolto; do
    node bundle.mjs "wasm-variants/$option.wasm" "flag-$option" input.bin
    node run-browser.mjs "flag-$option" 'bench(20000)' 'bench(20000)' 'bench(20000)'
done
xcrun llvm-objdump -d wasm-variants/simd.wasm > simd-disassembly.txt

cd "$repo"
node --experimental-strip-types "$scratch/isolation.mjs"
```

`bench()` 使用網頁的 `startTreeBuilder`、`tree-worker.ts` 和完整的 `browser_proof.wasm`。研究用 HTML 只載入測試輸入、樹的向量及 reactor，證明金鑰和見證 WASM 不需要下載。旗標組合用精簡 reactor，比對相同的 Rust 建樹程式和輸入。`benchVariant` 的 `ms`、`partitionMS`、`joinMS` 及 `finished` 的單位為毫秒。`diagnostics` 依序為 Rust 解碼、分組、遞迴、整個 WASM 匯出函式（秒）、配置及重新配置呼叫數、配置秒數、請求的總位元組數、替身雜湊的呼叫數。`skip` 只供剖析使用，刻意換掉雜湊。`memory` 是該 WASM 實例的線性記憶體位元組數。

## 稀疏矩陣及與分樹合併

接著在同一個 Shell 執行。

```bash
sparse=$(mktemp -d)
stage "$sparse"
cd "$sparse"
python3 "$scratch/sparse-mds.py" "$sparse"
cargo +1.99.1 test --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --lib shared_permutations_and_hashes
cargo +1.99.1 test --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --test tree
cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --example tree-bench
for run_number in 1 2 3; do
    device-core/target/release/examples/tree-bench input.bin 1
done
build_full_reactor
node bundle.mjs "$sparse/$full_reactor" sparse-dist input.bin
node run-browser.mjs sparse-dist 'bench(20000)' 'bench()' 'bench()'

python3 "$scratch/prepare-variant.py" "$scratch" "$sparse"
sh build-variants.sh
node bundle.mjs "$baseline_wasm" combined input.bin wasm-variants/experiment.wasm
VALIDATE='Promise.all([validateVariant(4),validateVariant(8)])' \
node run-browser.mjs combined 'benchVariant(4)' 'benchVariant(8)'
```

## 清冊解析、去重及碰撞檢查

```bash
crl_run=$(mktemp -d)
stage "$crl_run"
cd "$crl_run"
python3 "$scratch/prepare-crl-profile.py" "$crl_run"
node bundle.mjs "$baseline_wasm" crl-dist input.bin
node run-browser.mjs crl-dist 'bench()' 'bench()' 'bench()'
```
