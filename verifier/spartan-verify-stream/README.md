# 邊讀邊算的 Spartan2 證明驗證

驗證一筆島民證明的 Spartan2 證明時，不把整把驗證金鑰載進記憶體：金鑰裡的三個約束矩陣只照順序讀一遍。有原生指令和 wasm 兩種編法，給後端用。

`verifier/spartan-verify` 是對照組，也是每天獨立驗證用的那一支：未修改的 Spartan2、完整的金鑰。它的原始碼不因這個套件而改，Go 的 `verifier/`、`cmd/iamreal-verify` 不得改用這個套件。這個套件寫錯時，要靠那一邊發現。

## 讓人檢查什麼

**`spartan-verify` 拒絕的，這裡不會收下。** 同一筆證明、同一組公開輸入，原生版的結論和 `spartan-verify` 一樣；wasm 版只在下面「和 `spartan-verify` 不同的地方」列的兩種情況不同，兩種都不會多收。

- 和上游 Spartan2 只差一處。`spartan2-verify-with-matrix-evals.patch` 是對釘住的提交（和 `verifier/spartan-verify/Cargo.toml` 同一個）唯一的改動，只動 `src/zk_spartan.rs`：`verify` 的本體原樣搬進 `verify_with_matrix_evals`，A、B、C 三個矩陣在 (r_x, r_y) 的值改由呼叫端提供；原本算這三個值的程式原樣留在 `matrix_evals`，`verify` 改成呼叫這兩個。sum-check、內積證明、Hyrax、transcript 都沒有動。`patched-spartan2.sh` 從釘住的提交加這個 patch 產生建置用的 `spartan2-patched/`（不進版本庫），`--check` 重做一次並比對。兩支建置腳本只在這個目錄不存在時才產生它，所以改了 patch 之後要自己重跑；工作流程每次從頭產生
- `src/eval.rs` 用拆開的 eq 表算那三個值（下面「為什麼是同一個值」）
- `src/compact.rs` 是同一把金鑰的精簡寫法。`regenerate` 把它逐位元組寫回公布的金鑰檔，所以任何人都能雜湊後和[電路表](../../spec/proof-verification.md#circuits-and-proving-system)的 `circuit` 比對
- `src/pins.rs` 是每個電路釘住的值；`src/verify.rs` 只在金鑰和釘住的值相符時才給出驗證器
- `compare.py` 把同一批證明送給 `spartan-verify`、原生版、wasm 版，三個回覆要逐筆相同；已知不同的那一種，三邊各自預期的回覆逐筆寫明

## 怎麼跑

從程式庫根目錄。需要電路表每一列的驗證金鑰，`verifier/spartan-verify/rebuild-keys.sh` 會放在 `card-proof-build/vk/<sha256>.vk`（前面幾列的金鑰照該列的提交重建，要完整的 Git 歷史）。

```sh
verifier/spartan-verify-stream/patched-spartan2.sh          # 產生 spartan2-patched/；最後可以給一個含那個提交的本機 Git 庫
export IAMREAL_SPARTAN_KEY_DIR="$PWD/card-proof-build/vk"
(cd verifier/spartan-verify-stream && cargo +1.99.1 test --locked --release --features test-entries \
  && cargo +1.99.1 build --locked --release)                # 最後一步把指令重編成不帶測試入口的

verifier/spartan-verify-stream/build-keys.sh "$IAMREAL_SPARTAN_KEY_DIR" "$PWD/compact"   # <sha256>.irvk，並核對釘住的值
verifier/spartan-verify-stream/build-wasm.sh "$PWD/wasm"                  # spartan_verify_stream.wasm
verifier/spartan-verify-stream/build-wasm.sh --test-entries "$PWD/wasm"   # 測試用的那一份
SPARTAN_VERIFY_STREAM_WASM="$PWD/wasm" IAMREAL_SPARTAN_COMPACT_DIR="$PWD/compact" \
  node --test verifier/spartan-verify-stream/wasm/test.mjs

cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
python3 verifier/spartan-verify-stream/compare.py \
  verifier/spartan-verify/target/release/spartan-verify \
  verifier/spartan-verify-stream/target/release/spartan-verify-stream \
  verifier/spartan-verify-stream/target/release/spartan-verify-stream-compare \
  "$PWD/wasm/spartan_verify_stream.wasm" "$IAMREAL_SPARTAN_KEY_DIR" "$PWD/compact" "$PWD/compare-out"
```

沒有設 `IAMREAL_SPARTAN_KEY_DIR` 時，`tests/keys.rs` 的測試會略過，只跑不需要金鑰的單元測試。

`compare.py` 不加 `--vectors-only` 是大量比對：每份基準證明改位元（頭尾各 16 個位元組逐位元，加 `--flips` 個隨機位置）、截斷、補零、位移、延長、換公開輸入，再換另一把發證金鑰的金鑰、同一把發證金鑰另一列的金鑰、換一把改了一個係數的金鑰，並確認被改過的精簡金鑰載不進來。`--vectors-only` 只送[標準答案](../../spec/vectors/spartan-verify/README.md)和後端測試的假卡證明。`.github/workflows/checks-stream-verifier.yml` 在 PR 動到這個套件或它比對的對象時、每晚、手動時，跑上面全部。

原生指令：

```text
spartan-verify-stream compact PUBLISHED.vk OUT.irvk      產生精簡金鑰，印出要釘的四個值
spartan-verify-stream check PUBLISHED.vk COMPACT.irvk    核對精簡金鑰和釘住的值（下面「建置時」）
spartan-verify-stream serve COMPACT.irvk SHA256 PROOF_BYTES PUBLIC_INPUT_COUNT
```

`serve` 的參數和請求格式同 [`spartan-verify`](../spartan-verify/README.md)，第一個參數換成精簡金鑰；證明長度和公開輸入個數要等於電路表的。金鑰讀不了時行程以非零狀態結束，那一筆沒有回覆。

能拿「不是釘住的金鑰」開驗證器的入口都在 cargo feature `test-entries` 後面，只給測試和比對用：`Verifier::open_with_pin`、另一支指令 `spartan-verify-stream-compare`（`compare.py` 用），和 wasm 的兩個測試入口。不帶這個 feature 時，`Verifier::open` 是唯一的建立方式，只收 `src/pins.rs` 裡的電路。

## 一定要守住的

每一條後面是測它的地方。

1. **先核對，後使用，同一塊記憶體。** `Verifier::open` 拿到電路的 `circuit` 和金鑰的位元組之後，核對長度和 SHA-256 等於釘住的值、檔頭記的兩個雜湊等於釘住的值，才建立驗證器；之後這塊記憶體不再寫入。wasm 版的 SHA-256 在 wasm 裡對自己記憶體中的那一塊算。（`tests/keys.rs` `only_the_pinned_bytes_open`；`wasm/test.mjs`「there is no verifier unless…」）
2. **核對失敗就沒有驗證器。** `open` 回傳錯誤，`sv_key_open` 回傳 0，`openVerifier` 丟出例外；沒有可以拿來驗證的東西。（同上）
3. **回答「成立」只有一條路**：證明的長度是電路表的長度、照唯一的寫法解開而且沒有多餘的位元組；三個矩陣完整讀完、沒有錯；`verify_with_matrix_evals` 成功；它回傳的公開值和請求的公開輸入逐位元組相同。（`src/verify.rs` 的 `verify_once`；`the_shared_vectors_have_their_verdicts`、`compare.py`）
4. **讀矩陣出錯是「錯誤」，不是「不成立」。** 它表示記憶體裡的金鑰不是釘住的那一把，或程式有錯。驗證器從此只回「錯誤」。（`a_key_that_cannot_be_read_is_a_fault_from_then_on`；`wasm/test.mjs`「a key that cannot be read…」）
5. **放進 transcript 的金鑰摘要來自 `src/pins.rs` 的常數**，不來自金鑰檔。只有檔頭和空矩陣的那把金鑰，用上游的 `restore_digest_unchecked` 填入這個值，不呼叫會重算的路徑。（`a_wrong_transcript_digest_rejects_the_valid_proof`）
6. **兩筆證明之間不共用會變的狀態。** 金鑰唯讀，表和累加器每筆重建。（標準答案的順序裡，不成立的後面接成立的）
7. **wasm 中止之後，那個 instance 不再使用。** wasm 以 `panic=abort` 編譯，Spartan2 的 panic 和要不到記憶體都是 trap，之後記憶體的狀態不可信。`wasm/verifier.mjs` 在 trap 或錯誤之後不再進 wasm，每次呼叫都丟 `VerifierFault`。只有一種「沒有回答」之後可以再問同一個物件：要不到放這一筆請求的記憶體（`sv_alloc` 回 0），這時沒有東西 trap，也還沒進 `sv_verify`。呼叫端要把它當成「沒有回答」（後端回 500），丟掉這個物件，下一筆重新載入。（`wasm/test.mjs`「after a trap…」）

### 和 `spartan-verify` 不同的地方

原生版沒有。wasm 版有兩種，都不會把 `spartan-verify` 拒絕的證明當成成立：

- **Spartan2 遇到形狀不對的證明而 panic。** 原生的兩支指令都接住 panic、回答不成立；wasm 版會 trap，呼叫端得到的是「沒有回答」而不是「不成立」。大量比對裡 wasm 版回 `fault` 會算成不一致，目前沒有出現過。
- **證明裡三個沒有人讀的大小欄位寫成 2^32 以上。** 證明帶著自己的 instance，裡面的 `num_shared`、`num_precommitted`、`num_rest`（各 8 個位元組）Spartan2 驗證時不讀，用的是金鑰的大小；所以這 24 個位元組改了，`spartan-verify` 和原生版仍然回成立。wasm32 的 `usize` 是 32 位元，值在 2^32 以上時解不開，wasm 版回不成立。正常的證明程式寫的是電路的大小，不會產生這種證明。`compare.py` 的每一筆這種案例都寫明三邊各自預期的回覆。

第二種也表示：同一筆成立的證明，位元組不是唯一的。這是 Spartan2 本來的性質，`spartan-verify` 也一樣。

## 為什麼是同一個值

上游在 `verify` 裡建兩張完整的表 `T_x = eq(r_x, ·)`、`T_y = eq(r_y, ·)`，對每個矩陣算 `Σ val · T_x[row] · T_y[col]`。

- eq 表是張量積。`EqPolynomial::evals_from_points(r)` 的索引以 `r[0]` 為最高位，所以把 r 切成前段和後 m 個，`T[(hi << m) | lo] = T_hi[hi] · T_lo[lo]`，兩張小表由同一個上游函式算出。`src/eval.rs` 沒有自己寫 eq
- 列拆成高位和低 16 位，欄對半拆。每一項算 `val · X低[列低] · Y低[欄低]`，加進 (列高, 欄高) 那一格；一個矩陣結束時再乘上 `X高`、`Y高` 加總。只用到有限體的結合律、交換律、分配律，加法沒有捨入，順序不影響結果
- 讀到的 (列, 欄, 係數) 就是上游反序列化後的那一組：精簡金鑰寫回去等於公布檔。係數用上游的反序列化讀，並要求寫回去相同
- Spartan2 驗證時其餘用到金鑰的地方（摘要、大小、Hyrax 的生成元）都在公布檔開頭的那一段，不讀矩陣。這一段原樣接上三個空矩陣，用上游的反序列化讀進來

測試：`src/eval.rs` 的 `each_index_bit_meets_its_own_challenge` 一次放一個項，逐個位元核對索引和挑戰的對應（照 eq 的定義算，不經過表）；`matrices_sum_as_over_the_full_tables` 對完整的兩張表；`tests/keys.rs` 的 `spartan2_with_the_whole_key_agrees` 用電路表每一列真的金鑰，在隨機點比對上游的 `matrix_evals`。

## 精簡金鑰和釘住的值

格式寫在 `src/compact.rs` 開頭。同一把公布的金鑰，任何人產生的精簡金鑰位元組相同：係數表照出現次數由多到少排，次數相同的照位元組由小到大；每列裡的順序照公布檔；整數只有最短的一種寫法；結尾沒有多餘的位元組。精簡格式不在規格裡，獨立驗證不用它。

| | 公布的金鑰 | 精簡金鑰 |
|---|---:|---:|
| `card_proof_rs2048` | 507.6 MB | 38,783,893 位元組 |
| `card_proof_rs4096` | 618.5 MB | 46,812,054 位元組 |
| `card_proof_rs2048_v2` | 508.4 MB | 38,817,334 位元組 |
| `card_proof_rs4096_v2` | 619.3 MB | 46,858,919 位元組 |

每個電路釘四個值（`src/pins.rs`）：公布檔的 SHA-256（電路表的 `circuit`）、transcript 摘要、精簡金鑰的 SHA-256、精簡金鑰的長度。證明的長度和公開輸入的個數照電路表。

- transcript 摘要是公布檔的 SHA3-256，也就是未修改的 Spartan2 對整把金鑰算出的 `digest()`。`check` 和 `spartan2_with_the_whole_key_agrees` 都核對這一點
- **建置時**（`build-keys.sh`，也就是 `check`）：公布的金鑰再產生一次，位元組要和手上的精簡金鑰相同；精簡金鑰寫回去的 SHA-256 和 SHA3-256 要等於公布檔的；未修改的 Spartan2 載入整把金鑰算出的摘要要等於釘住的；精簡金鑰的 SHA-256 和長度要等於釘住的
- **執行時**：只核對精簡金鑰的長度、SHA-256 和檔頭的兩個雜湊。「這個 SHA-256 對應到電路表那一把金鑰」由建置時的核對建立，任何人拿公布的金鑰都能重做
- 檔頭記的兩個雜湊不參與寫回公布檔，所以單看格式，改了它們寫回的結果不變；執行時拿它們和常數比對，放進 transcript 的是常數。一份精簡金鑰只寫回一份公布檔。反過來不是一對一：例如在係數表尾端多放一個沒被用到的係數，寫回的還是同一份公布檔。同一份公布檔的標準寫法只有一份，由 `check` 的逐位元組比對和釘住的 SHA-256 保證，所以不是標準寫法的那些都開不起來。測試裡改一個位元或截短的那些，寫回的都不是同一份公布檔（`src/compact.rs` 的 `a_changed_or_cut_compact_key_never_writes_the_same_published_bytes`）

換更大的電路時重看 `src/eval.rs`：列和欄的挑戰各到 32 個以上時，桶數在 wasm32 上會超過 `usize`。現在四把金鑰都是 21 和 22 個，桶數 2^16。

電路表加列時：重建金鑰，`compact` 印出新的四個值，在 `src/pins.rs` 照表的順序加一筆（舊的留著），`build-keys.sh` 要通過。`compare.py`、`wasm/test.mjs` 和 `tests/keys.rs` 另外各寫了一次每一列的 `circuit` 和它的標準答案，一起加。

## wasm 的介面

`build-wasm.sh` 用 `device-core/rust-toolchain.toml` 釘的 Rust 編成 `wasm32-wasip1`、單執行緒、`panic=abort`。產物的位元組和程式庫放在哪裡、cargo 的目錄、建置目錄無關；工作流程每次建兩次比對。

匯出（指標和長度都是 32 位元）：

```text
sv_alloc(len) -> ptr                           要不到記憶體回 0
sv_free(ptr, len)
sv_key_len(circuit) -> len                     circuit：公布檔 SHA-256 的 32 個位元組；回精簡金鑰釘住的長度，不認得回 0
sv_proof_len(circuit) -> len                   這個電路的證明長度，不認得回 0
sv_inputs_len(circuit) -> len                  這個電路的公開輸入長度（每個 32 位元組），不認得回 0
sv_key_open(circuit, key, len) -> verifier     key 來自 sv_alloc(len)、已寫滿；不論成敗都收走這塊記憶體。不是釘住的那一把回 0
sv_verify(verifier, proof, proof_len, inputs, inputs_len) -> 1 成立｜0 不成立｜2 錯誤
```

匯入只有 `wasi_snapshot_preview1` 的六個：`clock_time_get`（Spartan2 計時用）、`environ_get`、`environ_sizes_get`、`fd_write`、`proc_exit`、`sched_yield`。`wasm/verifier.mjs` 提供它們，寫出的內容直接丟掉，沒有一個碰得到外面；它不帶相依，Node 和 workerd 都能跑：

```js
import { openVerifier, VerifierFault } from "./wasm/verifier.mjs";
const verifier = await openVerifier(module, circuit, key); // key：Uint8Array，或一塊一塊給的 (async) iterable
verifier.verify(proof, inputs);                            // 兩個都是 Uint8Array。"valid" 或 "invalid"；長度不是這個電路的直接回 "invalid"，不進 wasm；沒有回答時丟 VerifierFault
verifier.memoryBytes;                                      // 這個 instance 的 wasm 記憶體大小
```

一個 instance 開一把金鑰。`--test-entries` 的那一份多兩個匯出，檔名不同，不得打包進後端：`sv_test_trap_on_next_verify`（讓下一次 `sv_verify` panic）和 `sv_test_key_open_unpinned`（照檔頭開一把不是電路表上的金鑰）。`wasm/verifier.mjs` 的 `openForTests` 只給這個套件的測試用。`wasm/test.mjs` 核對正式那一份的匯出和匯入就是上面這些。

## 升級 Spartan2

`verifier/spartan-verify` 換提交時，`patched-spartan2.sh` 會因為兩邊釘的提交不同而停下。patch 套不上去，或看不出 `verify` 仍然只在那一處讀矩陣時，不要硬套：重新讀上游的 `verify`，確認它用到金鑰的每一處，再改 patch，並重跑這一頁的全部檢查。
