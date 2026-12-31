# 一筆島民證明紀錄會透露哪些卡片資訊？

島民證明公開哪些 Threads 帳號由同一張卡片宣告，以及每次宣告的日期。這些資料可能讓讀者認出持卡人。我們要檢查一個更精確的問題：**讀者已經看得到這些欄位，也可能持有候選人的憑證；多拿到證明的位元組後，能不能再辨認是哪一張卡片？**

在下述條件下，就算日後能破解 Tom-256，證明本身也不會在匿名編號等公開欄位之外，多提供能辨認卡片的線索。實作的 Keccak 固定、誠實出證使用獨立均勻的遮罩時，只要遮罩矩陣滿秩，證明位元組的分布就只由公開輸入 x 和固定的驗證金鑰決定。只用這些公開資料就能取樣，這個方法要算 Tom-256 的離散對數。這個分布結論對經典和量子讀者都成立。可程式化的經典隨機預言機另提供高效率模擬。第 3.5 節說明兩個結論的條件，第 5 節列出實作核對的結果。

Shor 演算法能解 Tom-256 的離散對數，也能分解 RSA-2048。兩種運算需要的資源不同。若日後能分解 RSA-2048，持有某張卡片憑證的人就能從公鑰重算匿名編號，連到公開的證明紀錄。所有公開平台共用一個場合和一個編號。[Shor 的量子演算法](https://arxiv.org/abs/quant-ph/9508027) · [公開平台共用場合的決定](../adr/0017-public-platforms-share-one-scope.md)

## 1. 模擬器可以知道什麼

取一筆確有有效見證的紀錄。見證包括憑證及發證者簽章、卡片公鑰、卡片對場合字串和宣告碼的兩個簽章、憑證序號、清冊的缺席路徑及電路內部的計算值。島民證明的紀錄會長期公開，發證機關又持有候選憑證的公鑰。如果把一次過卡拆成三份證明，用公開的公鑰承諾 K 把它們連起來，就還要說明持有候選公鑰的人能從 K 得知什麼。為此，我們在同一份電路裡用憑證中的卡片公鑰核對兩個簽章，一次過卡只出一份證明。公鑰承諾 K 和宣告碼簽章的雜湊都不需要公開。PIN 是裝置送給卡片的資料，電路不需要它。[單份電路的理由](../adr/0013-one-proof-per-card-proof.md) · [整卡電路](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/circuits/card-proof/card.circom#L59-L83)

釘住的 Spartan2 版本使用一般的 R1CS，證明裡沒有 relaxed R1CS 的錯誤向量。電路的指派含常數 1、公開輸入 x 和私有輔助值。只有常數 1 和 x 在見證承諾之外，私有輔助值都放進 W。[指派的分法](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof/assignment.rs#L72-L94) · [一般 R1CS](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L883-L898) · [證明欄位](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L162-L175)

| 紀錄欄位 | 讀者已經知道什麼 | 如何進入證明的公開陳述 |
|---|---|---|
| `seq` | 這筆紀錄在整份證明紀錄裡的順序 | 由紀錄規則處理，電路不讀取。 |
| `scope_string` | 卡片簽署的場合 | 31 個位元組打包成 `scope_packed`，也參與計算宣告碼。 |
| `scoped_id` | 同卡同場合的固定匿名編號。所有公開平台共用一個場合和編號，更換帳號前後也可連在一起 | 解碼為一個小於 2²⁴⁸ 的整數，即公開輸入 `nullifier`。 |
| `accounts` | 卡片宣告的整份帳號清單，也可以是空清單。完整寫法公開平台和名稱 | 依該版規格用整份清單重算宣告碼。帳號名稱沒有獨立的電路輸入。 |
| `challenge` | 伺服器核發的題目，含臺灣日期和隨機值，可和持有同一題目的人比對 | 整段題目參與計算宣告碼；日期另換算為當天臺灣時間最後一秒的 `current_time`。 |
| `issuer` | 發證金鑰的代別 G2 或 G3，可縮小候選憑證的範圍 | 查表取得發證者的 RSA 模數，從最低位起每 120 位元一段。 |
| `smt_root` | 這筆證明使用哪一個公開清冊樹根及相應的未廢止條件 | 樹根本身是一個公開體元素。序號和路徑是見證。 |
| `circuit` | 電路版本及相應的證明長度 | 用紀錄裡的 SHA-256 選擇與代別相符的驗證金鑰（VK）。Spartan2 在抄本裡另吸收自己的 VK 摘要。 |
| `proof` | 可解碼的整份證明，包括其中的明文純量、群點、長度和選項標記 | 這是待模擬的欄位，以規格的標準 base64 發布。 |

令 `x = (issuer_modulus 各段, smt_root, current_time, nullifier, scope_packed, declaration_code_packed)`，這是送進證明系統的順序。G2 有 18 段模數，共 23 個元素；G3 有 35 段，共 40 個。驗證端依紀錄重算整個向量，選用可信的 VK，並須把 Spartan2 驗證成功後回傳的 `public_values` 與它逐項比對。題目的日期影響兩項輸入，題目的隨機部分只經宣告碼進入。這裡的題目也與 Fiat–Shamir 在每輪導出的挑戰有別。[紀錄的欄位與重建](../../spec/record.md#verifying-a-record) · [日期](../../spec/challenge.md#the-date-and-current_time) · [上游驗證的回傳值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L415-L433)

現行格式以帳號承諾綁定整份清單。完整寫法公開平台、名稱和裝置為每筆每個帳號新取的 128 位元 `salt`，驗證者用這三項重算承諾。遮蔽後留下平台和承諾，宣告碼與紀錄雜湊照樣使用同一個承諾。模擬器取用實際公開的寫法。遮蔽日期仍可見，先前下載過名稱和鹽的人仍可核對。只看到遮蔽版、知道候選名稱而未取得鹽的人，在理想雜湊模型中窮舉鹽約需 2¹²⁸ 次經典查詢，或 2⁶⁴ 次量子查詢。[現行宣告碼](../../spec/declaration-code.md#account-commitment) · [帳號遮蔽的決定](../adr/0005-proof-log-is-an-append-only-event-log.md) · [舊格式](https://github.com/iamreal-tw/iamreal/blob/39e89214/spec/declaration-code.md)

## 2. 假設及適用範圍

1. **電路與金鑰。** 固定 G2 或 G3 的真陳述、對應的公開參數與 VK。證明金鑰、VK 和矩陣都由同一份規定的電路產生。體 F 是 Tom-256 的純量體，大小記為 q，也是 P-256 的基體大小。所有群點及運算位於階 q 的群，Pedersen 遮罩用的 H 非零。隱藏性用到這些代數性質；承諾的計算綁定性另需產生元間的離散對數關係未知且難求。若要從驗證成功推出確有有效卡片，還要論證電路、簽章、清冊與證明系統的健全性。[Tom-256 參數](https://eprint.iacr.org/2021/1183) · [上游 Hyrax 金鑰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L138-L169)
2. **誠實證明器與新亂數。** 證明器執行固定提交的 `zk_spartan::R1CSSNARK`，每出一份都為四個額外見證值、每列承諾、兩層逐輪遮罩及遮罩承諾、三次內積論證分別取新的亂數。理想分析假設這些純量獨立均勻。實作依賴系統或瀏覽器的密碼學安全亂數來源及其偽隨機性，取不到亂數就停止出證。裝置按規定執行，讀者也沒有出證時的私有亂數。第 3.1 節另計純量取樣的偏差，第 5 節對照正式呼叫路徑。
3. **實際矩陣與發布格式。** 兩代整卡電路的共享及預先承諾區段大小都是零，電路內部的挑戰向量也是空的。補零的矩陣保留第 3.3 節的三列與四個見證座標。證明內的 `U` 帶規定的公開值、形狀及列承諾，`blind_vars=None`。出證器清掉 `U` 副本上的 `blind_vars` 後，才交給裝置序列化與送出。裝置、Worker 和 `spartan-verify` 都查固定長度；其他欄位符合原形狀時，加入 `Some(blind_vars)` 就會超長。這些檢查約束收到的位元組，裝置做過的其他輸出仍須沿裝置程式及送出路徑核對。[加入矩陣的列](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L113-L160) · [組裝證明](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L685-L700) · [實作對照](#5-程式在哪裡滿足假設)
4. **抄本與觀察者。** 固定 Keccak 的分布論證使用程式實際的挑戰函數，滿秩是對一份證明可重算的條件。高效率模擬另在可程式化的經典隨機預言機（ROM）中進行，使用證明端和驗證端一致、在固定形狀下無歧義的抄本編碼。觀察者可持有相同的候選憑證、公鑰和先前紀錄，在 ROM 中可對同一預言機作多項式次經典查詢。這裡分析證明紀錄的位元組。裝置記憶體、網路位址、傳輸時間與連線紀錄是另外的觀測資料。[Keccak 抄本編碼與挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/keccak.rs#L27-L99)

## 3. 從公開輸入產生一份證明

以下用 Spartan 對 R1CS 的內外兩層 sumcheck（逐輪核對多項式的和），以及 Hyrax 的向量承諾與內積論證（IPA）。Hyrax 論文提供承諾和線性內積協定的依據，Spartan 論文說明從公開挑戰到非互動證明的架構。下面按抄本順序推導這份實作的分布。[Hyrax 論文](https://eprint.iacr.org/2017/1132) · [Spartan 論文](https://eprint.iacr.org/2019/550) · [固定版本的證明欄位](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L162-L175)

### 3.1 先取出與見證無關的承諾

將見證向量排成矩陣 W。Hyrax 對第 i 列送出 Dᵢ = Σⱼ WᵢⱼGⱼ + ρᵢH。固定任何 W，只要 ρᵢ 均勻，從 ρᵢ 到 Dᵢ 就是 F 到群的雙射，因為 H 的階是 q。各列的 ρᵢ 獨立，所以模擬器可直接抽取同樣多個獨立均勻群點。內、外兩層又各以獨立亂數對該層的整個遮罩向量做一次相同形式的承諾，因此即使先公開承諾，遮罩仍有原來的條件分布。這一步的分布等式與求離散對數要花多少時間無關。[Hyrax 承諾，定理 7](https://eprint.iacr.org/2017/1132.pdf) · [列承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L167-L215) · [外層遮罩承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L527-L539)

兩代每份證明取 3,298 個私有純量。四個新增見證值、2,048 個列盲因子、63＋44 個逐輪遮罩、兩個遮罩承諾盲因子，以及三次 IPA 的 63＋44＋1,024 個向量座標和六個純量，分別重新取樣。每次將 64 個位元組約減到 F。若底層位元組獨立均勻，每次距均勻純量的統計距離至多 q/2⁵¹²，因此，整份證明換成這種取樣增加的距離至多 3,298·q/2⁵¹²。實際亂數產生器的偽隨機性是另外的計算性假設。三次 IPA 的 `z_beta` 各公開一次取樣約減得到的純量。對理想均勻純量的資訊理論結果不能直接套成對實際亂數來源的統計保證。[純量取樣](https://github.com/privacy-scaling-explorations/halo2curves/blob/4b7a69e6a3f1878b150c212d73ec82a3210c29f9/derive/src/field/mod.rs#L392-L396) · [IPA 回答](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L159-L189)

模擬器以 `R1CSSNARK` 起始，依序吸收 `vk`、`public_values` 和 `comm_W_rest`，再導出外層的挑戰向量 τ。這裡 `public_values` 是第 1 節的整個有序向量。驗證端從 VK 檢查向量長度及應有的承諾。接著才吸收外層的遮罩承諾。[證明器入口](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L228-L253) · [驗證器還原順序](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L254-L309) · [公開輸入及列承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L820-L872)

### 3.2 依上一輪的值產生下一輪的多項式

設 d 為該輪次數（外層 3，內層 2），T 為上一輪留下的值，f 為原本的輪多項式。證明器在點 0、2 到 d 各加一個獨立均勻遮罩 mⱼ，得到 g(j) = f(j) + mⱼ；點 1 取 g(1) = T − g(0)。這 d 個自由取值即使給定見證、先前各輪及遮罩承諾，仍聯合均勻。模擬器直接抽 d 個值，補上點 1，插值得到 g。程式把 g 吸收為 `p`，取出挑戰 `c`（以下記為 r），留下 T′ = g(r)。證明檔只保存省略一次項的係數，驗證器用 g(0) + g(1) = T 還原。外層從 T = 0 開始。[三次輪](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_sumcheck.rs#L527-L561) · [二次輪](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_sumcheck.rs#L274-L306) · [驗證時還原](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_sumcheck.rs#L147-L185)

遮罩累積的誤差還會以純量公開。設 Δ 為本輪開始時 T 與未遮值的差，Lⱼ 是節點 0,…,d 的拉格朗日基底在 r 的值。點 1 的誤差是 Δ − m₀，因此 Δ′ = L₁Δ + (L₀ − L₁)m₀ + Σⱼ₌₂ᵈ Lⱼmⱼ。從 Δ = 0 逐輪展開，最後的誤差為 ⟨b,m⟩，向量 b 完全由挑戰決定。每層的 IPA instance 公開 b 和這個內積，驗證器重算 b 並逐項比對。模擬內積時還要保留它和末端求值的關係。[誤差係數的遞迴](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_sumcheck.rs#L26-L68) · [兩層的核對](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L286-L360)

### 3.3 四個額外亂數如何遮住四個求值

令 A、B、C 為 R1CS 的公開矩陣，Z 為含見證和公開輸入的向量。外層結尾公開 AZ、BZ、CZ 的多線性延伸在挑戰點 xᵣ 的值，分別記為 a、b、c。內層結尾另公開 W 在 y′ 的求值 E，其中內層挑戰 y = (y₀,y′)。固定原見證，把新增的四個獨立隨機座標記為 u₀,…,u₃。上游加的三列是 u₀·0 = 0、0·u₁ = 0、u₂·1 = u₂。u₃ 在 W 有位置，在 A、B、C 都沒有非零係數。[矩陣建置](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L113-L160) · [出證時填值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L405-L454)

用 χⱼ(t) 表示布林索引 j 的多線性基底：j 的第 k 位是 1 時取 tₖ，是 0 時取 1 − tₖ，各座標相乘。令 α₀、α₁、α₂ 為上述三列在 xᵣ 的權重，η₀,…,η₃ 為四個見證座標在 y′ 的權重。橫線表示四個 u 都設零時的求值，b̄ 包含第三列的常數 1。直接乘矩陣得到

```text
a = ā + α₀u₀ + α₂u₂
b = b̄ + α₁u₁
c = c̄ + α₂u₂
E = Ē + η₀u₀ + η₁u₁ + η₂u₂ + η₃u₃
```

四個 u 的係數矩陣行列式為 α₀α₁α₂η₃。只要 xᵣ 和 y′ 的座標皆避開 0、1，這個乘積就非零。每把金鑰的 xᵣ、y′ 各有 21 個座標。對理想均勻的挑戰，可以對每個座標遇到 0、1 的機率取聯集界。固定雜湊下，失秩機率要依第 3.5 節的實驗判斷。以下按挑戰及訊息出現的時序取樣。[末端三個求值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L539-L586) · [W 的求值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L301-L360)

1. **外層。** 第 3.1、3.2 節產生的承諾和各輪訊息對四個 u 的條件分布沒有影響。得到好的 xᵣ 後，前三行構成滿秩映射，可以獨立均勻取 a、b、c。令 Tₒ 為已產生的外層尾值。定義外遮罩內積 vₒ = Tₒ − eq(τ,xᵣ)(ab − c)，其中 eq 是布林相等函數的多線性延伸。用第 3.4 節生成這個 vₒ 的 IPA，然後才依程式吸收 `claims_outer` 的三值、導出混合係數 λ。可以提前在模擬器內取值，寫入抄本的順序仍與程式相同。[外層尾值與抄本](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L286-L336)
2. **內層。** 從 T = a + λb + λ²c 開始，吸收新的內層遮罩承諾，再依第 3.2 節產生二次輪，得到尾值 Tᵢ 和 y。外層三值與外遮罩內積都未用到 u₃，外層 IPA 在其公開實例給定後可模擬；內層輪訊息又各有獨立遮罩。因此在給定這段歷史後，u₃ 仍自由。在好的 y′ 上，η₃ 非零，此時可獨立均勻取 E。令 X̃ 為 (1,x) 補零後在 y′ 的多線性求值，M 為 A、B、C 的矩陣多線性延伸在 (xᵣ,y) 各自求值後，以 1、λ、λ² 加權的和。內遮罩內積取 vᵢ = Tᵢ − M·[(1 − y₀)E + y₀X̃]。這兩個遮罩內積都由最後等式決定，再獨立抽一次會得到錯誤的聯合分布。[內層尾值與見證開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L329-L429)

### 3.4 三次內積論證的訊息

三次 IPA 分別開啟外遮罩內積 vₒ、內遮罩內積 vᵢ，以及見證求值 E。寫 Com(t,s) = ΣⱼtⱼGⱼ + sH，每次的公開實例記為 (D,h,v)，其中 D = Com(t,s)、h 是公開係數向量、v = ⟨t,h⟩。最後一次用 y′ 算出 Hyrax 的列權重 L 和欄權重 R，取 D = Σᵢ LᵢDᵢ、h = R、v = E。讀者可以重算列承諾的加權和；證明檔沒有揭露被加權的見證向量。[Hyrax 多項式開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L281-L413)

給定公開實例及一個預先抽好的誠實挑戰 e，模擬器獨立均勻取向量 z 及兩個純量 zδ、zβ，再算兩個群點。Gₛ 是金鑰中用來承諾純量的基點。

```text
δ = Com(z,zδ) − eD
β = (⟨z,h⟩ − ev)Gₛ + zβH
```

誠實證明器會先抽 d、sδ、sβ，回答 z = d + et、zδ = sδ + es、zβ = sβ。固定 e 和見證，這是亂數的一一對應；把回答代回上式即得到誠實的兩個群點。因此對給定 e，整次互動的分布相同。這是 Hyrax 線性內積論證的特殊誠實驗證者模擬，實作把結果承諾的隨機項取零，所以 `z_beta` 就是新抽的純量 sβ。v 本身是明文，其來源已在第 3.3 節交代。[Hyrax 附錄圖 6、定理 11](https://eprint.iacr.org/2017/1132.pdf) · [上游證明及兩條驗證等式](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L146-L238)

### 3.5 把公開挑戰換成 Fiat–Shamir，再寫回紀錄

在實作裡，驗證者用 Keccak256 從抄本重算 e。每次 IPA 先加入協定標記，吸收實例的 D 和 v，再吸收 δ 和 β。向量 h 從先前挑戰導出，實例編碼省略它；兩個遮罩 IPA 另逐項核對證明裡的向量。最後一次 IPA 之前還吸收 `poly_com`。每次取挑戰時，已吸收的位元組、域標記、輪號、前一個狀態和挑戰標籤共同決定查詢，用末位 0、1 分開取兩個 32 位元組輸出，串接後映入 F。[IPA 實例的抄本編碼](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L77-L88) · [Keccak 挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/keccak.rs#L27-L99)

#### 固定 Keccak 時，只用公開輸入取樣滿秩的證明

固定電路、VK、成立的公開輸入 x 和整個實作的挑戰函數，包括抄本編碼、Keccak、狀態更新及映入純量體。每次都用誠實裝置和理想的獨立均勻遮罩。列承諾、遮罩承諾和逐輪多項式在給定已送出的訊息後，仍有第 3.1、3.2 節的公開分布。對這段抄本套固定函數，下一個挑戰就已決定，無須假定它均勻。

對每一次 IPA，固定已送出的訊息、公開實例 (D,h,v) 和任一合法開啟 (t,s)。每個 d 都有兩個新的獨立盲因子，使先送的 (δ,β) 為獨立均勻群點。給定這兩點後 d 仍均勻。此時 e 由抄本決定，z = d + et 仍均勻。給定 z，驗證等式讓 zδ、zβ 成為下列公開群點以 H 為底的唯一離散對數。

```text
zδ H = δ + eD − Σⱼ zⱼGⱼ
zβ H = β + (ev − ⟨z,h⟩)Gₛ
```

所以整次 IPA 可以只用公開實例取樣。先抽 δ、β，從抄本取 e，再抽 z，最後用兩條等式求出 zδ、zβ。取樣時可先求出承諾用的其他生成元相對 H 的離散對數，並記下均勻群點各是 H 的幾倍，再從兩個等式算出回答。[IPA 出證與驗證等式](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L154-L235)

外層到達 α₀α₁α₂ ≠ 0 時，可以先抽 a、b、c，用它們算 vₒ，先送外層 IPA，再把三值吸收進抄本。當 eq(τ,xᵣ) 非零，已送出的 vₒ 會限制 ab−c，這個限制只用公開值就能算出。eq 為零時 vₒ 由前綴決定。此時 u₃ 仍均勻。內層到達 η₃ ≠ 0 時，先抽 E、算 vᵢ 並送內層 IPA，再用 E 做最後一次 Hyrax 開啟。若 M(1−y₀) 非零，看到 vᵢ 就決定 E。係數為零時 vᵢ 由前綴決定。這個順序保留兩個內積和四個尾值的聯合分布。[外層出證順序](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L539-L586) · [內層與證明組裝](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L639-L700)

把這些步驟接起來，取樣器只用 x、VK 和實作的挑戰函數，依抄本順序取樣，再依固定格式寫出證明。取樣器遇到外層 α₀α₁α₂ = 0，或外層滿秩而內層 η₃ = 0，就停止。令 pₓ 為這個失秩機率，機率只對理想的出證亂數取。直到第一次失秩，取樣器每一步都和誠實出證有相同的公開分布。因此，滿秩的每份證明位元組出現的機率，以及 pₓ，都只由公開資料決定。只保留滿秩的結果，就得到以滿秩為條件的證明分布。若把取樣器的停止也算成一個結果，與完整的誠實出證分布相比，總變差距離至多 pₓ。

讀者可從歷史證明重算四個係數，逐份判斷是否滿秩。滿秩的位元組在 x 之外不提供卡片資訊，這個分布等式也適用於收到經典位元組的量子讀者。能求離散對數的讀者可以自己從公開資料做同樣的取樣。這個取樣方式要算離散對數，且滿秩的結果可能要重抽多次。下一節的高效率模擬使用可程式化的經典 ROM。x 內的匿名編號在同一場合已能指向同一張卡片，只比較同一個 x 的兩個見證，回答不了讀者能從證明多知道什麼。公開欄位本身能提供的身分線索見第 4 節。[量子態的跡距離，Watrous 第 3 章](https://jhwatrous.github.io/TQI.3.pdf)

固定 Keccak 的 pₓ 取決於它在實際可到達的出證前綴上的輸出。可以用一個充分條件來找上界。對第 3.3 節的每個相關挑戰座標，先固定抽本輪遮罩前的可到達前綴，並假定先前這些座標都避開了 0、1。若能對每輪尚未抽出的遮罩，給出下一個座標落在 0 或 1 的機率上界，且對這些前綴一律成立，就能把各輪的上界相加，約束 pₓ。前綴有高熵仍不足以證明這些上界。目前對實際的 Keccak 尚無可用的失秩機率上界。失秩的證明不在上述保證內。

#### 可程式化的經典 ROM 中可高效率模擬

在可程式化的經典 ROM 中，模擬器保存一張所有查詢共用的表，一般查詢首次均勻作答，再查給相同答案。對三次 IPA 各先取兩段輸出，照實作轉為 e，由第 3.4 節算出 δ、β，再將這兩個完整查詢的答案設定成預取值。若查詢已有不相容的答案就中止。δ 有新的獨立群遮罩。固定先前歷史且編碼無歧義時，Q 次預查詢猜中這次新輸入的機率量級至多為 Q/q，全部開啟再取聯集界。還要計入雜湊碰撞、第 3.3 節排除的挑戰及純量映射偏差。512 個均勻位元約減至 F，每次與均勻的統計距離至多 q/2⁵¹²。模擬器只做公開的體運算、群運算和查表，無須求離散對數。目前尚無具體 Keccak 的無條件整體證明或量子隨機預言機（QROM）中的零知識證明。[Spartan 的非互動轉換](https://eprint.iacr.org/2019/550) · [純量映射](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/traits.rs#L240-L251)

現在依固定格式序列化 `U`、兩層壓縮輪多項式、兩個遮罩 IPA 及其公開實例、三個外層求值、`eval_W` 和最後的開啟證明。把得到的 `proof` 依標準 base64 寫回第 1 節的同一組欄位，就得到整筆模擬紀錄。紀錄的雜湊與證明紀錄的指紋可在模擬行上依序重算；模擬實驗比較的是這些衍生量的分布，不要求重現某筆既有紀錄的雜湊。在經典 ROM 中模擬多筆紀錄時（即使反覆使用同一張卡），沿用其公開歷史及同一張預言機表，逐筆以模擬證明取代真證明。各筆用新亂數，每次取代的區分優勢及中止機率相加。公開欄位原已顯示的連結會完整保留。[上游證明組裝](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L685-L700) · [證明紀錄指紋](../../spec/record.md#record-hash-and-the-proof-log-fingerprint)

## 4. 有候選人的公鑰，能比對匿名編號嗎？

上一節把匿名編號給了模擬器。要問一個握有發證資料的人能不能從編號認出卡片，還需要另一段推導。依匿名編號規格，卡片對固定的 31 位元組場合字串以 RSASSA-PKCS1-v1_5（SHA-256）簽章，得整數 s。取 SHA-256(ASCII("iamreal/scoped-id/v2") ∥ 0x00 ∥ I2OSP(s,256)) 的前 31 個位元組，讀作大端整數。簽章補足 256 位元組、保留前導零。對正確產生的 RSA 金鑰，公開指數與 λ(n) 互質，模 n 的指數映射為雙射。固定訊息的編碼唯一，電路又要求 s < n、每段在規定範圍內，所以同一把卡片金鑰在同一場合得到同一個編號。[簽章編碼 RFC 8017 §§8.2、9.2](https://www.rfc-editor.org/rfc/rfc8017#section-8.2) · [匿名編號算法](../../spec/scoped-id.md#computation)

知道公鑰和場合字串時，合法簽章已唯一確定，條件資訊熵為零。保護來自算出簽章的困難度。若讀者沒有候選卡片對該場合的簽章，也算不出它，在 SHA-256 的隨機預言機模型中，讀者查中該簽章組成的輸入前，編號看起來是均勻的 248 位元。比較兩張候選卡還需它們的雜湊輸入不同。對一個指定的 248 位元輸出，理想雜湊的通用原像搜尋約用 2²⁴⁸ 次經典查詢或 2¹²⁴ 次量子查詢。任意原像未必是合法卡片的簽章，這些數字也不能當作持卡人身分的安全強度。[匿名編號算法](../../spec/scoped-id.md#computation) · [Grover 的量子搜尋](https://arxiv.org/abs/quant-ph/9605043)

攻破 Tom-256 的離散對數會破壞承諾的綁定性，驗證成功便不足以擔保持卡。在第 3.5 節的條件下，已經公開的誠實 `proof` 仍不會比公開輸入多透露憑證、公鑰或簽章。只針對 Tom-256 的經典攻擊不影響 RSA。[承諾的隱藏和綁定](#2-假設及適用範圍)

Shor 演算法能解 Tom-256 的離散對數，也能分解 RSA-2048。兩者需要的量子資源不同，能解 Tom-256 離散對數的機器未必足以分解 RSA-2048。評估長期風險時，把這兩種能力可能在相近時期出現一併考慮。一旦 RSA-2048 能被分解，持有某張卡片憑證的人就可以從其中的 RSA 公鑰重算卡片對場合字串的簽章，再重算匿名編號，與永久公開的證明紀錄比對。這包括發證機關，以及曾取得該卡片憑證的單位。已經取得該場合簽章的人今天就能做同樣的比對。[Shor 的量子演算法](https://arxiv.org/abs/quant-ph/9508027) · [匿名編號算法](../../spec/scoped-id.md) · [拿到卡片和 PIN 的後果](../adr/0004-scoped-ids-and-proofs-are-public.md)

所有公開平台已經共用一個場合和一個匿名編號。用同一張卡片宣告的公開平台帳號，今天就能連在一起。重算簽章另外讓持有候選憑證的人把該卡對到公開的證明紀錄，也能在取得其他場合的編號時比對是否為同一張卡。測試的證明紀錄用另一個場合，其他服務也可用各自的場合。公開欄位另有自己的線索，例如發證代別、過卡當天的效期和未廢止條件可縮小候選憑證的範圍。[ADR-0017](../adr/0017-public-platforms-share-one-scope.md) · [場合字串](../../spec/scope.md#accepted-scopes)

## 5. 程式在哪裡滿足假設

程式連結固定在整合分支的 `dcd0d5ad` 與上游 Spartan2 的 `0578977f`。兩份獨立審查均讀取既有的 G2、G3 驗證金鑰（VK），確認 SHA-256 符合釘住的值，並核對下表的形狀、遮罩列、見證欄及補零。其中一份另外重算兩份 R1CS 和兩把證明金鑰（PK）的 SHA-256，也逐位元組比對各代 PK 和 VK 的基點及矩陣。摘要都符合釘住的值，基點和矩陣相同，PK 末尾的摘要也等於對應 VK 的 SHA3-256。另一份獨立重算兩把 VK 的全部生成元，逐一比對相符，包括遮罩用的 H。[重建指令](../../circuits/card-proof/README.md) · [釘住的產物摘要](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/circuits/card-proof/artifacts.sha256) · [驗證規格](../../spec/proof-verification.md#circuits-and-proving-system)

| 金鑰中的形狀 | G2 | G3 |
|---|---:|---:|
| 補零前的約束數（含新增三列） | 1,675,934 | 1,870,090 |
| 新增的三列（從 0 起算） | 1,675,931–1,675,933 | 1,870,087–1,870,089 |
| u₀、u₁、u₂、u₃ 的欄（從 0 起算） | 1,658,808–1,658,811 | 1,852,012–1,852,015 |
| 補零後的約束數及見證長度 | 各 2²¹ | 各 2²¹ |
| 公開輸入／電路內部挑戰數 | 23／0 | 40／0 |
| Hyrax 的列數 × 每列純量數 | 2,048 × 1,024 | 2,048 × 1,024 |
| 序列化證明長度（位元組） | 112,459 | 113,003 |

上表和上述兩份獨立審查核對的是電路表前兩列（`card_proof_rs2048`、`card_proof_rs4096`）的金鑰；那兩份審查沒有讀後兩列的金鑰。後兩列（`card_proof_rs2048_v2`、`card_proof_rs4096_v2`，[#2156](https://github.com/iamreal-tw/iamreal/issues/2156)）的電路多了約束，形狀如下表。這兩把金鑰由另一份獨立審查（AI 輔助，2026-12-31）逐項核對：四個檔（兩把 VK、兩把 PK）的 SHA-256 符合釘住的值；遮罩的三列和四欄與前兩列的金鑰結構相同，補零處沒有非零項；基點等於從標籤重算的值；PK 末尾的摘要等於對應 VK 的 SHA3-256；遮罩的三列以外，VK 的矩陣逐條等於審查者自己重編的 R1CS，沒有一條不同；下表的數字相符。這份審查沒有解碼用後兩列出的證明（[審查紀錄](../../circuits/REVIEW.md)）。下面「程式位置及核對結果」表中寫「兩把」的兩列，對後兩把金鑰核對的也是這些項目。[`device-core/prover/tests/checked_key.rs`](../../device-core/prover/tests/checked_key.rs) 在每次建置後對重建出的金鑰核對列數、欄數、遮罩的三列和基點。補零後的大小、Hyrax 的形狀、公開輸入數和證明長度和前兩列相同。

| 金鑰中的形狀（後兩列） | G2 | G3 |
|---|---:|---:|
| 補零前的約束數（含新增三列） | 1,678,691 | 1,872,847 |
| 新增的三列（從 0 起算） | 1,678,688–1,678,690 | 1,872,844–1,872,846 |
| u₀、u₁、u₂、u₃ 的欄（從 0 起算） | 1,661,548–1,661,551 | 1,854,752–1,854,755 |

| 假設或檢查 | 程式位置及核對結果 |
|---|---|
| **每份重新抽亂數** | `Scalar::random` 每次用 `OsRng`。分別抽四個見證遮罩、每列的盲因子、兩層逐輪遮罩、兩個遮罩承諾盲因子和三次 IPA 的亂數。純量由 64 位元組約減，距離界見第 3.1 節。[見證遮罩](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L405-L408) · [列盲因子](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L167-L175) · [逐輪遮罩](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L458-L475) · [外層遮罩承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L528-L539) · [內層遮罩承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L626-L637) · [IPA](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L159-L181) · [純量取樣](https://github.com/privacy-scaling-explorations/halo2curves/blob/4b7a69e6a3f1878b150c212d73ec82a3210c29f9/derive/src/field/mod.rs#L392-L396) |
| **Android、iOS 的亂數來源** | `OsRng` 經 `getrandom` 0.2.17。Android 用核心的 `getrandom` 系統呼叫，停用 `/dev/urandom` 退路。iOS 用 `CCRandomGenerateBytes`。`OsRng` 取不到亂數時會 panic，原生入口攔下錯誤並停止這次出證。[依賴設定](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/Cargo.toml#L43-L52) · [Android](https://github.com/rust-random/getrandom/blob/b625985d852600a3eeb68556811e59e7c9a6a098/src/linux_android.rs#L5-L7) · [iOS](https://github.com/rust-random/getrandom/blob/b625985d852600a3eeb68556811e59e7c9a6a098/src/apple-other.rs#L13-L24) · [OsRng](https://github.com/rust-random/rand/blob/89a1336b934c68ddce548127c6f8afd910b35a18/rand_core/src/os.rs#L61-L69) · [出證入口](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/session.rs#L854-L866) · [失敗處理](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/quiet.rs#L46-L58) |
| **桌機瀏覽器的亂數來源** | 瀏覽器版編成 `wasm32-wasip1`，由 WASI `random_get` 呼叫 Web Crypto 的 `crypto.getRandomValues`，每段最多 65,536 位元組。出錯就停止這份證明。[WASM 建置](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/scripts/build-wasm.sh#L41-L48) · [WASI 入口](https://github.com/rust-random/getrandom/blob/b625985d852600a3eeb68556811e59e7c9a6a098/src/wasi.rs#L7-L14) · [瀏覽器匯入](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/wasm.ts#L32-L50) · [出證失敗處理](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/proof-worker.ts#L59-L77) |
| **正式路徑沒有固定種子或測試亂數** | 在正式呼叫路徑找不到固定種子、自訂亂數或注入測試 RNG 的入口。上游以 `StdRng::from_seed` 抽樣的程式是測試。上游 `getrandom` 的 `js` 功能只用於 `wasm32-unknown-unknown`，瀏覽器版使用上列 WASI 路徑。[測試用亂數](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/sparse.rs#L186-L212) · [上游目標設定](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/Cargo.toml#L38-L42) |
| **私有狀態每份重新建立** | 裝置每份重新 `prep_prove` 再 `prove`，並要求共享、預先承諾及電路挑戰數為零。瀏覽器只共用編譯好的模組，每份另開 worker、WASM 實例和記憶體，取走當次準備的金鑰後就清掉該狀態。[共同出證程式](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof/assignment.rs#L27-L69) · [原生入口](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof.rs#L36-L64) · [瀏覽器模組](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/engine.ts#L17-L28) · [每份的 worker](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/engine.ts#L79-L121) · [建立實例及取走金鑰](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/proof-worker.ts#L44-L76) · [WASM 出證入口](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/examples/browser-proof.rs#L85-L113) |
| **產生元、非零 H 與正確的金鑰** | `from_label(b"ck", 1026)` 從 SHAKE256 分段取值，再映到 Tom-256。兩把 VK 的點逐一相符，1,024 個欄基點、H、Gₛ 互異且均非單位元。兩把 PK 各有相同的基點。裝置在使用前比對 PK 的 SHA-256，驗證端在使用前比對 VK 的 SHA-256。基點間的離散對數關係難求是綁定性的假設，隱藏性只用到 H 在質數階群中非零。[金鑰標籤](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L703-L714) · [生成元推導](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/traits.rs#L174-L190) · [映到 Tom-256](https://github.com/privacy-scaling-explorations/halo2curves/blob/4b7a69e6a3f1878b150c212d73ec82a3210c29f9/src/t256/curve.rs#L75-L115) · [原生摘要](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/artifacts.rs#L22-L54) · [瀏覽器摘要](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/prover/proof-worker.ts#L23-L35) · [VK 摘要](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/verifier/spartan-verify/src/main.rs#L29-L52) |
| **矩陣形狀與遮罩滿秩的條件** | 兩把 VK 的末三條未補零約束依序為 u₀·0 = 0、0·u₁ = 0、u₂·1 = u₂，列出的非零係數都是 1，常數在第 2²¹ 欄。前三個遮罩各只出現在自己的列，u₃ 沒在任何約束出現，補零的列和欄都沒有非零項。程式從抄本導出 xᵣ、y′，讀者可用第 3.3 節的係數重算滿秩條件。[新增列](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L113-L160) · [矩陣補零及欄位移](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L520-L575) · [外層挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L285-L310) · [內層挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L335-L369) |
| **承諾使用完整純量** | 裝置在 `prep_prove` 及 `prove` 都傳 `is_small=false`，Hyrax 對見證做多純量乘法時會讀入完整純量。傳 `true` 則只會使用最低位元組。[呼叫](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof/assignment.rs#L48-L61) · [承諾路徑](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L194-L215) |
| **只送規定的欄位和證明位元組** | 上游只把已清掉 `blind_vars` 的 `U` 副本放進 proof。裝置檢查序列化長度，以標準 base64 送出。Worker 檢查長度與 base64，驗過後才交給證明紀錄。Rust 驗證端檢查長度並拒絕多餘位元組。證明紀錄寫原來的 `proof` 欄位。[組裝](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L685-L700) · [序列化及長度](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof/assignment.rs#L59-L69) · [原生 base64 編碼](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/session.rs#L867-L874) · [組成原生送出的欄位](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/session.rs#L923-L954) · [網頁送出](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/flow.ts#L1241-L1275) · [Worker](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/worker/src/record-proof.ts#L13-L38) · [驗證後寫入](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/worker/src/api.ts#L274-L289) · [讀取整份 proof](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/verifier/spartan-verify/src/main.rs#L55-L79) · [驗證端長度](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/verifier/spartan-verify/src/main.rs#L96-L104) · [紀錄格式](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/protocol/src/record.ts#L124-L126) |
| **雙方以同一順序編碼、比對公開輸入** | 裝置從見證指派核對常數及公開值。瀏覽器送出前另從序列化證明讀回公開向量。Worker 和 Go 各自重建 x，Rust 驗證端逐項比對 `verify` 回傳的公開值。兩個上游入口都以 VK 摘要建抄本，再將公開值和承諾依序加入。[指派](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof/assignment.rs#L81-L94) · [瀏覽器](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/flow.ts#L1241-L1259) · [Worker](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/worker/src/record-proof.ts#L20-L38) · [Go](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/verifier/verify.go#L59-L106) · [Rust](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/verifier/spartan-verify/src/main.rs#L68-L79) · [上游抄本](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L221-L280) · [公開值及承諾的編碼](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L805-L873) |
| **出證失敗或重送不沿用遮罩** | 原生在進證明器之前就把題目記為用過，並在出證前依裝置記憶體選執行緒數。瀏覽器只消耗一次準備好的狀態。重新送出時沿用原紀錄的 proof。固定 x 時，以新亂數再出證仍可使用第 3 節的分布論證。若有人能改清冊樹根或日期，再看出證是否成功，看到的是另一個陳述的結果。一次簽章只算一次證明的規則也限制這種觀測。[原生題目](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/session.rs#L815-L866) · [選擇執行緒](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/src/proof.rs#L17-L22) · [Android 出證與重送](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/android/app/src/main/kotlin/tw/iamreal/app/flow/CardProof.kt#L1297-L1325) · [iOS 出證與重送](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/ios/App/CardProofFlow.swift#L1298-L1352) · [網頁重送](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/src/flow.ts#L1362-L1371) · [規則](../../spec/device-checks.md#one-proof-for-the-cards-signatures) |
| **測試和每天的獨立驗證能發現重複** | 原生測試用兩個行程出證，比對 Hyrax 各列。瀏覽器的 G2、G3 端到端測試比對同一公開陳述的兩份證明，檢查各列、遮罩承諾及三次 IPA 的 δ、β、zβ。測試只固定頁面的帳號鹽，出證 worker 仍用自己的 Web Crypto。每天的獨立驗證也掃描這些欄位是否重複。這些檢查可發現重用，亂數品質仍依賴前述來源。[原生測試](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/device-core/prover/tests/proof.rs#L705-L783) · [瀏覽器情境](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/test/e2e/run.ts#L280-L286) · [測試用的帳號鹽](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/test/e2e/run.ts#L173-L181) · [欄位比對](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/test/e2e/spartan-randomness.ts#L24-L65) · [獨立驗證監測](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/cmd/iamreal-verify/randomness_spartan.go#L223-L255) |

比對 PK 與 VK 的那份審查也逐欄解碼 G2、G3 各兩份假卡證明，讀到檔案末端。每代的兩份證明有相同的預期 x，兩個可選承諾、`blind_vars` 均缺省，電路挑戰為空。相同位置的列承諾、遮罩承諾及三次 IPA 的 δ、β、zβ 全都不同。用正式的驗證指令和對應 VK 驗證，四份都通過。改一個位元、換公開輸入、少一個位元組的三個 G2 案例均被拒絕。[驗證測試向量](../../spec/vectors/spartan-verify/) · [公開輸入驗證規格](../../spec/proof-verification.md#test-vectors)

**尚待核對的部分。** 仍需在三種實際裝置上，比對送出的請求和公開的證明紀錄中 `proof` 的位元組，再比對後端和獨立驗證端重建的 x。本次已核對原始碼、金鑰與假卡測試向量。實機亂數品質及發布檔的來源仍是信任前提，人工密碼學稽核也還沒做。[整卡論證的審查紀錄](spartan2-zero-knowledge-2026-12-08.md#12-月-10-日的整卡金鑰與實作核對)

## 6. 請審查的問題

1. **整筆紀錄。** 第 3.5 節按抄本時序給出的聯合分布，是否還有未計入的相依性？固定 Keccak 時，能否對實際可到達的前綴證明上述逐輪的機率條件，或直接給出 pₓ 的上界？多筆共用同一預言機、依序取代的經典模擬，是否漏計了哪個條件或中止事件？
2. **七次方 Poseidon 的輪數。** 清冊樹在 Tom-256 純量體用寬度 3 和 4、8 個完整輪加 46 個部分輪，從容量位置取輸出。#1307 引用約 2¹⁶³ 次體運算的攻擊估計。對這兩個具體實例，估計適用到哪一類攻擊？相對 128 位元目標的約 35 位元餘裕是否足夠？本文沒有獨立驗證這個估計。
3. **葉、分支與空節點。** 葉為 H₃(key,1,1)，分支為 H₂(left,right)，空節點為 0。除了各自抗碰撞，還需要跨寬度難以撞到同值、難以讓非空節點得到 0。不同寬度和不同常數是否足以支持這兩點？是否需要顯式種類標記？
4. **體的選擇。** 設 p 為這裡跑 Poseidon 的體模數（即上文的 q）。p−1 有多個小因數，對子空間類攻擊的成本有何影響？上述三個樹的問題關係到清冊非成員證明的健全性。本文沒有從零知識模擬推得這些性質。[遷移規格列出的審查問題與參數](https://github.com/iamreal-tw/iamreal/issues/1307)

覆核時可指出節號、等式、程式位置，以及失效的假設。
