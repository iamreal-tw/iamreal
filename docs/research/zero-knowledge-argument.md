# 一筆島民證明紀錄會透露哪些卡片資訊？

島民證明公開哪些 Threads 帳號由同一張卡片宣告，以及每次宣告的日期。這些資料可能讓讀者認出持卡人。我們要檢查一個更精確的問題：**讀者已經看得到這些欄位，也可能持有候選人的憑證；多拿到證明的位元組後，能不能再辨認是哪一張卡片？**

本文是 Spartan2、Hyrax、Tom-256 遷移方案的論證初稿。以下給一個模擬器：給它八個公開欄位和正確的驗證金鑰，即使不給它任何人的卡片資料，它也能在明列的模型裡產生第九個欄位 `proof`，使整行紀錄與誠實裝置產生的紀錄不可區分。這個結論以每次重新取樣、矩陣中的遮罩位置、公開輸入的編碼和實際發布的位元組都符合下文為條件。本文能指到固定版本的上游程式。島民證明兩份最終電路、金鑰和三個裝置端是否滿足這些條件，仍待核對。[遷移規格 #1307](https://github.com/iamreal-tw/iamreal/issues/1307) · [本次論證的範圍 #1309](https://github.com/iamreal-tw/iamreal/issues/1309)

## 1. 模擬器可以知道什麼

取一筆確有有效見證的紀錄。見證包括憑證及發證者簽章、卡片公鑰、卡片對場合字串和宣告碼的兩個簽章、憑證序號、清冊的缺席路徑及電路內部的計算值。島民證明的紀錄會長期公開，發證機關又持有候選憑證的公鑰。如果把一次過卡拆成三份證明，用公開的公鑰承諾 K 把它們連起來，就還要說明持有候選公鑰的人能從 K 得知什麼。為此，我們在同一份電路裡用憑證中的卡片公鑰核對兩個簽章，一次過卡只出一份證明。公鑰承諾 K 和宣告碼簽章的雜湊都不需要公開。PIN 是裝置送給卡片的資料，電路不需要它。[單份電路的理由](https://github.com/iamreal-tw/iamreal/blob/39e89214/docs/adr/0013-one-proof-per-card-proof.md) · [遷移規格](https://github.com/iamreal-tw/iamreal/issues/1307)

| 紀錄欄位 | 讀者已經知道什麼 | 如何進入證明的公開陳述 |
|---|---|---|
| `seq` | 這筆紀錄在整份證明紀錄裡的順序 | 由紀錄規則處理，電路不讀取。 |
| `scope_string` | 卡片簽署的場合 | 31 個位元組打包成 `scope_packed`，也參與計算宣告碼。 |
| `scoped_id` | 同卡同場合的固定匿名編號。更換帳號前後仍可連在一起 | 解碼為一個小於 2²⁴⁸ 的整數，即公開輸入 `nullifier`。 |
| `accounts` | 卡片宣告的整份帳號清單，也可以是空清單。完整寫法公開平台和名稱 | 依該版規格用整份清單重算宣告碼。帳號名稱沒有獨立的電路輸入。 |
| `challenge` | 伺服器核發的題目，含臺灣日期和隨機值，可和持有同一題目的人比對 | 整段題目參與計算宣告碼；日期另換算為當天臺灣時間最後一秒的 `current_time`。 |
| `issuer` | 發證金鑰的代別 G2 或 G3，可縮小候選憑證的範圍 | 查表取得發證者的 RSA 模數，從最低位起每 120 位元一段。 |
| `smt_root` | 這筆證明使用哪一個公開清冊樹根及相應的未廢止條件 | 樹根本身是一個公開體元素。序號和路徑是見證。 |
| `circuit` | 電路版本及相應的證明長度 | 用紀錄裡的 SHA-256 選擇與代別相符的驗證金鑰（VK）。Spartan2 在抄本裡另吸收自己的 VK 摘要。 |
| `proof` | 可解碼的整份證明，包括其中的明文純量、群點、長度和選項標記 | 這是待模擬的欄位，以規格的標準 base64 發布。 |

令 `x = (issuer_modulus 各段, smt_root, current_time, nullifier, scope_packed, declaration_code_packed)`，這是送進證明系統的順序。G2 有 18 段模數，共 23 個元素；G3 有 35 段，共 40 個。驗證端依紀錄重算整個向量，選用可信的 VK，並須把 Spartan2 驗證成功後回傳的 `public_values` 與它逐項比對。題目的日期影響兩項輸入，題目的隨機部分只經宣告碼進入。這裡的題目也與 Fiat–Shamir 在每輪導出的挑戰有別。[紀錄的欄位與重建](https://github.com/iamreal-tw/iamreal/blob/39e89214/spec/record.md#verifying-a-record) · [日期](https://github.com/iamreal-tw/iamreal/blob/39e89214/spec/challenge.md#the-date-and-current_time) · [上游驗證的回傳值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L415-L433)

帳號要依採用的紀錄版本解讀。原格式以平台及名稱重算宣告碼。採用帳號名稱遮蔽設計後，完整寫法另有裝置為每筆每個帳號新取的 128 位元 `salt`，用平台、名稱與鹽重算帳號承諾；遮蔽後的寫法留下平台和承諾，宣告碼和紀錄雜湊使用同一個承諾。模擬器取用實際公開的寫法。遮蔽的行為與日期仍可見，先前下載過名稱和鹽的人仍可核對。只看到遮蔽版的人猜測名稱的難度另取決於鹽的新鮮度、保密性和雜湊假設。[原宣告碼格式](https://github.com/iamreal-tw/iamreal/blob/39e89214/spec/declaration-code.md) · [帳號遮蔽的決定](https://github.com/iamreal-tw/iamreal/blob/39e89214/docs/adr/0005-proof-log-is-an-append-only-event-log.md) · [遮蔽整合 #1306](https://github.com/iamreal-tw/iamreal/pull/1306)

## 2. 假設及適用範圍

1. **電路與金鑰。** 固定 G2 或 G3 的真陳述、對應的公開參數與 VK。證明金鑰、VK 和矩陣都由同一份規定的電路產生。體 F 是 Tom-256 的純量體，大小記為 q，也是 P-256 的基體大小。所有群點及運算位於階 q 的群，Pedersen 遮罩用的 H 非零。隱藏性用到這些代數性質；承諾的計算綁定性另需產生元間的離散對數關係未知且難求。若要從驗證成功推出確有有效卡片，還要論證電路、簽章、清冊與證明系統的健全性。[Tom-256 參數](https://eprint.iacr.org/2021/1183) · [上游 Hyrax 金鑰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L138-L169)
2. **誠實證明器與新亂數。** 證明器執行固定提交的 `zk_spartan::R1CSSNARK`。每次生成證明（包括重試）都為四個額外見證值、每列承諾、內外兩層的逐輪遮罩和遮罩承諾、三次內積論證分別取新的獨立亂數。理想實驗用 F 上均勻的值。裝置實際依賴密碼學安全亂數來源、正確的純量取樣和失敗時停止出證。快取公開金鑰可以，快取的私有狀態若造成承諾或遮罩重用，下面的多筆推導就失去前提。假設裝置不刻意把身分編進亂數、欄位或重試的選擇。[四個見證值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L405-L435) · [兩層遮罩](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L461-L477) · [內積證明的亂數](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L146-L194)
3. **實際矩陣與發布格式。** 下文分析一般的單份電路路徑，沒有共享或預先承諾的見證區段，內部電路挑戰向量為空。矩陣補零後仍保留第 3.3 節的三列與四個不同的見證座標。證明內的 `U` 只含規定的公開資料，`blind_vars=None`，長度和選項由電路固定。發布端只送規定欄位與證明的標準編碼。上游在組裝證明時清掉的是 `U` 的副本，原始 instance 仍可能含私有遮罩；`verify` 成功也不證明裝置只發布了這份副本。[加入矩陣的列](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L113-L160) · [組裝證明](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L685-L700) · [驗證 instance 的項目](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/r1cs/mod.rs#L805-L873)
4. **抄本與觀察者。** 兩端對同一把 VK、同一個有序 `x`、群點、純量和輪訊息產生相同且在固定形狀下無歧義的抄本編碼。先分析誠實驗證者的隨機公開挑戰，再把 Keccak256 理想化為可程式化的經典隨機預言機（ROM）。觀察者可持有候選憑證、公鑰和先前紀錄，可查詢同一預言機多項式次。分析限於公開紀錄的位元組。裝置記憶體、網路位址、傳輸時間與伺服器的連線紀錄會提供另外的觀察，模型沒有模擬這些資料。[Keccak 抄本編碼與挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/keccak.rs#L27-L99)

## 3. 從公開輸入產生一份證明

以下用 Spartan 對 R1CS 的內外兩層 sumcheck（逐輪核對多項式的和），以及 Hyrax 的向量承諾與內積論證（IPA）。Hyrax 論文提供承諾和線性內積協定的依據，Spartan 論文說明從公開挑戰到非互動證明的架構。以下對**這份程式**的逐輪加法遮罩、末端四個值的聯合分布、公開遮罩內積和序列化所做的推導，需要分別檢查。[Hyrax 論文](https://eprint.iacr.org/2017/1132) · [Spartan 論文](https://eprint.iacr.org/2019/550) · [固定版本的證明欄位](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L162-L175)

### 3.1 先取出與見證無關的承諾

將見證向量排成矩陣 W。Hyrax 對第 i 列送出 Dᵢ = Σⱼ WᵢⱼGⱼ + ρᵢH。固定任何 W，只要 ρᵢ 均勻，從 ρᵢ 到 Dᵢ 就是 F 到群的雙射，因為 H 的階是 q。各列的 ρᵢ 獨立，所以模擬器可直接抽取同樣多個獨立均勻群點。內、外兩層又各以獨立亂數對該層的整個遮罩向量做一次相同形式的承諾，因此即使先公開承諾，遮罩仍有原來的條件分布。這一步的分布等式與求離散對數要花多少時間無關。[Hyrax 承諾，定理 7](https://eprint.iacr.org/2017/1132.pdf) · [列承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L167-L215) · [外層遮罩承諾](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L527-L539)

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

四個 u 的係數矩陣行列式為 α₀α₁α₂η₃。只要 xᵣ 和 y′ 的座標皆避開 0、1，這個乘積就非零。對均勻的公開挑戰，以聯集界計，排除事件的機率至多 2(dim xᵣ + dim y′)/q。這給固定挑戰下的滿秩條件。實際挑戰依先前訊息而定，所以還要按出現的時序取樣。[末端三個求值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L539-L586) · [W 的求值](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L301-L360)

1. **外層。** 第 3.1、3.2 節產生的承諾和各輪訊息對四個 u 的條件分布沒有影響。得到好的 xᵣ 後，前三行構成滿秩映射，可以獨立均勻取 a、b、c。令 Tₒ 為已產生的外層尾值。定義外遮罩內積 vₒ = Tₒ − eq(τ,xᵣ)(ab − c)，其中 eq 是布林相等函數的多線性延伸。用第 3.4 節生成這個 vₒ 的 IPA，然後才依程式吸收 `claims_outer` 的三值、導出混合係數 λ。可以提前在模擬器內取值，寫入抄本的順序仍與程式相同。[外層尾值與抄本](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L286-L336)
2. **內層。** 從 T = a + λb + λ²c 開始，吸收新的內層遮罩承諾，再依第 3.2 節產生二次輪，得到尾值 Tᵢ 和 y。外層三值與外遮罩內積都未用到 u₃，外層 IPA 在其公開實例給定後可模擬；內層輪訊息又各有獨立遮罩。因此在給定這段歷史後，u₃ 仍自由。在好的 y′ 上，η₃ 非零，此時可獨立均勻取 E。令 X̃ 為 (1,x) 補零後在 y′ 的多線性求值，M 為 A、B、C 的矩陣多線性延伸在 (xᵣ,y) 各自求值後，以 1、λ、λ² 加權的和。內遮罩內積取 vᵢ = Tᵢ − M·[(1 − y₀)E + y₀X̃]。這兩個遮罩內積都由最後等式決定，再獨立抽一次會得到錯誤的聯合分布。[內層尾值與見證開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L329-L429)

### 3.4 三次內積論證的訊息

三次 IPA 分別開啟外遮罩內積 vₒ、內遮罩內積 vᵢ，以及見證求值 E。寫 Com(t,s) = ΣⱼtⱼGⱼ + sH，每次的公開實例記為 (D,h,v)，其中 D = Com(t,s)、h 是公開係數向量、v = ⟨t,h⟩。最後一次用 y′ 算出 Hyrax 的列權重 L 和欄權重 R，取 D = Σᵢ LᵢDᵢ、h = R、v = E。讀者可以重算列承諾的加權和；證明檔沒有揭露被加權的見證向量。[Hyrax 多項式開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L281-L413)

給定公開實例及一個預先抽好的誠實挑戰 e，模擬器獨立均勻取向量 z 及兩個純量 zδ、zβ，再算兩個群點。Gₛ 是金鑰中用來承諾純量的基點。

```text
δ = Com(z,zδ) − eD
β = (⟨z,h⟩ − ev)Gₛ + zβH
```

誠實證明器會先抽 d、sδ、sβ，回答 z = d + et、zδ = sδ + es、zβ = sβ。固定 e 和見證，這是亂數的一一對應；把回答代回上式即得到誠實的兩個群點。因此對給定 e，整次互動的分布相同。這是 Hyrax 線性內積論證的特殊誠實驗證者模擬，實作把結果承諾的隨機項取零。v 本身是明文，其來源已在第 3.3 節交代。[Hyrax 附錄圖 6、定理 11](https://eprint.iacr.org/2017/1132.pdf) · [上游證明及兩條驗證等式](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L146-L238)

### 3.5 把公開挑戰換成 Fiat–Shamir，再寫回紀錄

在實作裡，驗證者用 Keccak256 從抄本重算 e。每次 IPA 先加入協定標記，吸收實例的 D 和 v，再吸收 δ 和 β。向量 h 從先前挑戰導出，實例編碼省略它；兩個遮罩 IPA 另逐項核對證明裡的向量。最後一次 IPA 之前還吸收 `poly_com`。每次取挑戰時，已吸收的位元組、域標記、輪號、前一個狀態和挑戰標籤共同決定查詢，用末位 0、1 分開取兩個 32 位元組輸出，串接後映入 F。[IPA 實例的抄本編碼](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L77-L88) · [Keccak 挑戰](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/keccak.rs#L27-L99)

在可程式化的經典 ROM 中，模擬器保存一張所有查詢共用的表，一般查詢首次均勻作答，再查給相同答案。對三次 IPA 各先取兩段輸出，照實作轉為 e，由第 3.4 節算出 δ、β，再將這兩個完整查詢的答案設定成預取值。若查詢已有不相容的答案就中止。δ 有新的獨立群遮罩；固定先前歷史且編碼無歧義時，Q 次預查詢猜中這次新輸入的機率量級至多為 Q/q，全部開啟再取聯集界。還要計入雜湊碰撞、第 3.3 節排除的挑戰及純量映射偏差。512 個均勻位元約減至 F，每次與均勻的統計距離至多 q/2⁵¹²。這是針對本版抄本的模型推導；實體 Keccak 無法由模擬器設定，裝置的亂數品質也是實作假設。本文沒有量子隨機預言機或實體雜湊下的無條件證明。[Spartan 的非互動轉換](https://eprint.iacr.org/2019/550) · [純量映射](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/traits.rs#L240-L251)

現在依固定格式序列化 `U`、兩層壓縮輪多項式、兩個遮罩 IPA 及其公開實例、三個外層求值、`eval_W` 和最後的開啟證明。把得到的 `proof` 依標準 base64 寫回第 1 節的同一組欄位，就得到整筆模擬紀錄。紀錄的雜湊與證明紀錄的指紋可在模擬行上依序重算；模擬實驗比較的是這些衍生量的分布，不要求重現某筆既有紀錄的雜湊。對多筆紀錄（即使反覆使用同一張卡），固定其公開歷史及同一張預言機表，逐筆以模擬證明取代真證明。各筆用新亂數，每次取代的區分優勢及中止機率相加。公開欄位原已顯示的連結會完整保留。[上游證明組裝](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L685-L700) · [證明紀錄指紋](https://github.com/iamreal-tw/iamreal/blob/39e89214/docs/adr/0021-proof-log-fingerprint-published-daily.md)

## 4. 有候選人的公鑰，能比對匿名編號嗎？

上一節把匿名編號給了模擬器。要問一個握有發證資料的人能不能從編號認出卡片，還需要另一段推導。依遷移規格，卡片對固定的 31 位元組場合字串以 RSASSA-PKCS1-v1_5（SHA-256）簽章，得整數 s。取 SHA-256(ASCII("iamreal/scoped-id/v2") ∥ 0x00 ∥ I2OSP(s,256)) 的前 31 個位元組，讀作大端整數。簽章補足 256 位元組、保留前導零。對正確產生的 RSA 金鑰，公開指數與 λ(n) 互質，模 n 的指數映射為雙射。固定訊息的編碼唯一，電路又要求 s < n、每段在規定範圍內，所以同一把卡片金鑰在同一場合得到同一個編號。[簽章編碼 RFC 8017 §§8.2、9.2](https://www.rfc-editor.org/rfc/rfc8017#section-8.2) · [匿名編號的遷移定義](https://github.com/iamreal-tw/iamreal/issues/1307)

假設觀察者即使知道候選憑證、公鑰、其他已知簽章及相同的公開條件，也算不出該卡對這個場合的簽章，且從未取得該簽章或身分與編號的對照。在把 SHA-256 視為隨機預言機的模型中，直到查中該簽章組成的輸入之前，該候選卡首次產生的編號分布是均勻的 248 位元；有兩張候選卡時還須兩者的雜湊輸入不同。這個假設比雜湊抗碰撞更具體。若日後能從某候選人的 RSA 公鑰算出簽章，或另有同一場合的簽章，就能重算編號，與已公開的紀錄比對。單純求解 Tom-256 的離散對數並未出現在上述模擬中；整筆紀錄的長期身分隱私仍依賴 RSA、SHA-256 和可取得的外部資料。[遷移規格的匿名編號及隱私目標](https://github.com/iamreal-tw/iamreal/issues/1307)

## 5. 請審查的問題

1. **整筆紀錄。** 固定第 1 節全部公開資料及候選憑證後，第 3.3 節按時序取樣的四個求值、兩個遮罩內積與三次 IPA，是否有漏掉可觀察的相依性？多筆共用同一預言機、依序取代時，哪個條件分布或編碼可能使論證失效？
2. **七次方 Poseidon 的輪數。** 清冊樹在 Tom-256 純量體用寬度 3 和 4、8 個完整輪加 46 個部分輪，從容量位置取輸出。#1307 引用約 2¹⁶³ 次體運算的攻擊估計。對這兩個具體實例，估計適用到哪一類攻擊？相對 128 位元目標的約 35 位元餘裕是否足夠？本文沒有獨立驗證這個估計。
3. **葉、分支與空節點。** 葉為 H₃(key,1,1)，分支為 H₂(left,right)，空節點為 0。除了各自抗碰撞，還需要跨寬度難以撞到同值、難以讓非空節點得到 0。不同寬度和不同常數是否足以支持這兩點？是否需要顯式種類標記？
4. **體的選擇。** 設 p 為這裡跑 Poseidon 的體模數（即上文的 q）。p−1 有多個小因數，對子空間類攻擊的成本有何影響？上述三個樹的問題關係到清冊非成員證明的健全性。本文沒有從零知識模擬推得這些性質。[遷移規格列出的審查問題與參數](https://github.com/iamreal-tw/iamreal/issues/1307)

覆核時可指出節號、等式、程式位置，以及失效的假設。就本案的實作，仍待以兩份重建的 VK 查驗補零後的矩陣、公開輸入及承諾形狀；沿 Android、iOS 和桌機瀏覽器的一般與重試路徑核對亂數；從裝置實際送出的資料一路比到紀錄的 `proof`，再比對後端及獨立驗證端重建的 `x`。這些對照和針對最終實作的兩份不同模型獨立審查，列在後續工作。本稿未經人工密碼學稽核，最終實作是否符合每一項假設仍未知。[開張前的論證與實作覆核 #1327](https://github.com/iamreal-tw/iamreal/issues/1327)
