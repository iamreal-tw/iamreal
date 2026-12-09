# 證明亂數的提醒

證明紀錄的格式正確時，`iamreal-verify` 會在本次驗證的範圍內，比對 Spartan2 證明裡的同一欄位。見證承諾逐列比對，兩代電路的同一欄位也一起比。提醒寫到標準錯誤，只列欄位和紀錄序號。

```text
iamreal-verify: warning: repeated proof randomness: comm_W_rest[0] in records 1, 3, 4
```

同一份證明可能重送。證明位元組完全相同時，只用第一次出現的序號參與比對，因為重送沒有重新抽亂數。兩份證明可以有相同的公開輸入，例如同一組假卡測試重算兩次。公開輸入、Fiat–Shamir 挑戰、遮罩內積、各輪多項式、末端求值，以及 IPA 的 `z_vec`、`z_delta` 都有公開資料、見證或抄本導出的成分，這個檢查不逐一比較。

已通過 Rust 驗證而無法取出欄位時，標準錯誤會印出 `proof randomness check incomplete for record` 和紀錄序號。比對完成、警告和其他診斷都印完後，最後一行列出驗證筆數、已檢查筆數、重送筆數、未完成筆數和重複警告行數。空批次也有摘要。診斷保留指令的結束碼和 JSON 輸出。

每日重驗通過時，腳本讀完整份診斷檔。摘要必須是最後一個非空行，警告行數必須和讀到的行數相同。驗證筆數和「已檢查加重送」都要等於紀錄總數，未完成筆數須為零。讀寫失敗、摘要缺漏或數量對不上時，以結束碼 2 回報未完成。檢查完成且發現重複時，工作會在通知步驟失敗。[每日重驗的處理方式](../../../.github/docs/reverify.md)

## 檢查的欄位

以下沿用[零知識論證第 3 節](../../../docs/research/zero-knowledge-argument.md#3-從公開輸入產生一份證明)的記號。令 q 為 Tom-256 的群階，H 是承諾的盲化基點，階同為 q。固定其餘輸入後，表中的每個群點都有一項新抽的均勻純量乘上 H，所以誠實證明器在同一欄位撞到既有值的機率約為 1/q。純量 `z_beta` 則直接來自這次抽樣。撞值值得檢查亂數是否重用。群點可能因不同輸入的組合碰巧相同，見證也可能改變而讓重用的盲化純量未造成撞值。這項檢查只能找出表中的重複值。[Hyrax 基點](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/hyrax_pc.rs#L138-L163)

| 欄位 | 誠實證明器為什麼幾乎不會重複 |
|---|---|
| `comm_W_rest[i]`（`U` 中的第 i 列，由 0 起算） | 每列承諾是 Σⱼ WᵢⱼGⱼ + ρᵢH。即使同一列的見證相同，證明器也會為該列獨立抽 ρᵢ。預備見證重用時也會重新盲化。 [取樣和列承諾][rows] · [預備見證重新盲化][reblind] |
| `ipa_instance_outer.comm_a_vec` | 外層遮罩向量每一項重新抽樣，承諾另外加上新抽的 `r_a H`。已公開的見證列承諾不參與計算。 [外層承諾][outer-mask] |
| `ipa_instance_inner.comm_a_vec` | 內層另抽一組遮罩向量和 `r_a`，承諾再加上這次抽的 `r_a H`。 [內層承諾][inner-mask] |
| `ipa_proof_outer.delta` | 開啟外層遮罩承諾時，承諾新抽的 `d_vec`，再加上新抽的 `r_delta H`。 [外層開啟][outer-ipa] · [IPA 取樣][ipa] |
| `ipa_proof_outer.beta` | 同次開啟以外層的 `b_vec` 和新抽的 `d_vec` 算內積，再加上獨立新抽的 `r_beta H`。 [外層開啟][outer-ipa] · [IPA 取樣][ipa] |
| `ipa_proof_outer.z_beta` | 內積結果的承諾沒有盲化純量，因此回應直接寫出本次新抽的 `r_beta`。 [外層開啟][outer-ipa] · [IPA 回應][ipa] |
| `ipa_proof_inner.delta` | 開啟內層遮罩承諾時，承諾另抽的 `d_vec`，再加上這次新抽的 `r_delta H`。 [內層開啟][inner-ipa] · [IPA 取樣][ipa] |
| `ipa_proof_inner.beta` | 同次開啟以內層的 `b_vec` 和新抽的 `d_vec` 算內積，再加上獨立新抽的 `r_beta H`。 [內層開啟][inner-ipa] · [IPA 取樣][ipa] |
| `ipa_proof_inner.z_beta` | 內層回應直接寫出這次開啟新抽的 `r_beta`。 [內層開啟][inner-ipa] · [IPA 回應][ipa] |
| `eval_arg.ipa.delta` | 開啟見證求值時，承諾另抽的 `d_vec`，再加上這次新抽的 `r_delta H`。 [見證開啟][witness-ipa] · [IPA 取樣][ipa] |
| `eval_arg.ipa.beta` | 同次開啟用 Hyrax 的欄權重 `R` 和新抽的 `d_vec` 算內積，再加上獨立新抽的 `r_beta H`。 [見證開啟][witness-ipa] · [IPA 取樣][ipa] |
| `eval_arg.ipa.z_beta` | 見證求值的回應直接寫出這次開啟新抽的 `r_beta`。 [見證開啟][witness-ipa] · [IPA 回應][ipa] |

## 從證明讀出欄位

兩代電路用同一個 `R1CSSNARK` 結構，依宣告順序以 bincode 1.3.3 固定整數格式寫出。向量長度和 `usize` 欄位各佔 8 位元組，採小端序。空的 `Option` 佔 1 位元組，值是 0。Tom-256 壓縮群點佔 33 位元組，純量佔 32 位元組。[證明結構](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L160-L176) · [群點編碼](https://github.com/privacy-ethereum/halo2curves/blob/4b7a69e6a3f1878b150c212d73ec82a3210c29f9/src/derive/curve.rs#L185-L216) · [Tom-256 的旗標](https://github.com/privacy-ethereum/halo2curves/blob/4b7a69e6a3f1878b150c212d73ec82a3210c29f9/src/t256/curve.rs#L76-L89) · [驗證器的 bincode 設定](../../../verifier/spartan-verify/src/main.rs)

Go 依向量的長度前綴和 `Option` 標籤定位欄位，讀取範圍限在證明的位元組內。`U` 的 `num_shared`、`num_precommitted` 和 `num_rest` 各佔固定的 8 位元組。定位時直接跳過這 24 個位元組。Rust 會依驗證金鑰核對承諾和公開輸入的形狀，並從驗證金鑰決定 sumcheck 的輪數。[公開實例的結構與核對](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/r1cs/mod.rs#L480-L496) · [Rust 驗證入口](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L254-L283)

兩代假卡向量各存 2,048 列的見證承諾。G2 有 23 項公開輸入，G3 有 40 項。外層 sumcheck 有 21 輪，每輪存 3 個係數。內層有 22 輪，每輪存 2 個係數。每層後依序是 IPA 證明和公開實例，其中 `z_vec` 與 `b_vec` 的長度都是該層的輪數乘每輪的係數數量。最後的見證 IPA 有 1,024 項 `z_vec`。[假卡向量](../../../spec/vectors/spartan-verify/README.md) · [壓縮係數](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/polys/univariate.rs#L23-L32) · [IPA 的序列化欄位](https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/ipa.rs#L119-L130)

以 `iamrealnoir` 建置的對照指令仍依[凍結格式的欄位](../../../spec/vectors/proof-randomness.json)比對 Gemini、Libra commitment 和 Libra:Sum。

[rows]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/hyrax_pc.rs#L167-L215
[reblind]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/bellpepper/zk_r1cs.rs#L488-L579
[outer-mask]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L528-L539
[inner-mask]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L626-L637
[outer-ipa]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L554-L575
[inner-ipa]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/zk_spartan.rs#L650-L671
[witness-ipa]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/hyrax_pc.rs#L343-L360
[ipa]: https://github.com/0xVikasRushi/Spartan2/blob/0578977f51cf0989dc90ec4fec5a951e5cec7fe8/src/provider/pcs/ipa.rs#L146-L189
