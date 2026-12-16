# 一份 Spartan2／Hyrax 證明能藏住什麼？

## 12 月 8 日的分開出證檢查

島民證明會永久公開證明和紀錄欄位。兩個 AI 模型各自讀同一版程式，沒有看對方的結果。兩份審查都推得：給定一組成立的公開輸入，在下列假設下，只靠這些輸入就能模擬一份證明的抄本。這裡的「模擬」是指觀察者分不出模擬器產生的抄本和誠實裝置產生的抄本。這個結論限定了證明本身會多透露多少資訊。整筆紀錄公開哪些值，還要逐項檢查。[遷移規格 #1307](https://github.com/iamreal-tw/iamreal/issues/1307) · [證明紀錄的欄位](https://github.com/iamreal-tw/iamreal/blob/39e89214cc1d46ad478b26a81991f6c9d5e3111f/spec/record.md)

### 單份證明的檢查

審查看的是 Tom-256 上 Spartan2 的零知識版本和 Hyrax 承諾。讀者可以沿著三步核對推導。第一步解釋承諾怎麼藏住見證，後兩步處理驗證時還要公開的體元素。[Spartan2 固定提交](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8) · [Hyrax 論文](https://eprint.iacr.org/2017/1132)

1. **見證的承諾。** 證明器把見證排成矩陣。每一列各加一個獨立、均勻的隨機純量乘上固定的非零群點。給定任何一列，得到的承諾都均勻分布在整個質數階群上。因此即使觀察者能算離散對數，單靠這個點也分不出承諾了哪一列。阻止證明者把同一個承諾開成不同內容，才用到離散對數的困難性。[承諾與開啟](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/hyrax_pc.rs#L143)
2. **每一輪公開的訊息。** 外層和內層的 sumcheck 都要送出多項式。證明器每輪重新抽遮罩。給定上一輪的公開值後，新多項式的自由係數都有對應的亂數。最後還要公開遮罩的內積，其值受驗證等式限制。兩份審查都依照送出訊息的順序，把內積連同前面的值一起模擬，再檢查內積的開啟證明。[逐輪遮罩](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_sumcheck.rs#L26) · [內積驗證等式](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/pcs/ipa.rs#L193-L237)
3. **最後四個求值。** 驗證端會看到三個約束矩陣乘上見證後的求值，以及見證多項式的一個求值。兩份審查各自算出，在理想均勻的挑戰下，四個獨立的體元素到這四個值的遮罩矩陣滿秩，只有落入特定退化點才會失秩。前三個值公開之後，仍有一個新遮罩可用於第四個值。兩份也都讀了 G2、G3 的憑證驗證金鑰和共用的簽章驗證金鑰，核對最後三個新增約束列的非零係數和所在欄。這項抽查的三把金鑰屬於 zkID 的分開出證方案。島民證明最後採用兩把整卡驗證金鑰，其結果見 12 月 10 日的核對。[整卡核對](#12-月-10-日的整卡金鑰與實作核對) · [產生遮罩與約束列](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/bellpepper/zk_r1cs.rs#L113) · [證明器送出求值的順序](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L534)

12 月 8 日抽查用的三把金鑰取自 zkID 的 `RSA-X.509-Cert-v2.0.0` 發行版。先核對下載的 gzip 檔案與下表的 SHA-256，再解壓縮讀取約束列。[發行檔案與摘要](https://github.com/ethereum/zkID/releases/tag/RSA-X.509-Cert-v2.0.0)

| 用途 | 發行檔名 | gzip 檔案的 SHA-256 |
|---|---|---|
| G2 憑證 | `cert_chain_rs2048_verifying.key.gz` | `24facf3534ea4b0bef36f70dc4d8542201ad94e6779acee4ad36fe647e11c996` |
| G3 憑證 | `cert_chain_rs4096_verifying.key.gz` | `fb7c271aa9f887fbb5bd21e23d079b3b1532cfd2b0a618bc2bdc83e5d28e2b38` |
| 共用簽章電路 | `user_sig_rs2048_verifying.key.gz` | `32389dd40db315ab094ab5a7624990b2ac67da45e15a102d7e4eac6d0ee01618` |

推導假設證明器誠實執行固定版本、每份證明重新取得獨立亂數、驗證金鑰對應正確電路、群點及欄位編碼正確。從互動式協定推到永久公開的證明時，兩份審查都把 Fiat–Shamir 的雜湊視為可程式化的經典隨機預言機，並按程式實際吸收公開輸入與驗證金鑰摘要的順序推導。承諾的隱藏性可以直接用群上的均勻分布說明。後來對固定 Keccak 的滿秩結論，見 12 月 10 日的核對。[抄本與公開輸入](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/zk_spartan.rs#L228) · [Keccak 抄本](https://github.com/0xVikasRushi/Spartan2/blob/0578977f/src/provider/keccak.rs#L27) · [Spartan 論文 §5](https://iacr.org/archive/crypto2020/12171304/12171304.pdf)

### 三份證明合在一筆紀錄裡

島民證明要檢查一張憑證和卡片的兩個簽章。若用 zkID 的憑證電路一次、簽章電路兩次，驗證者就要確認三份證明用的是同一把卡片公鑰。做法是讓各份證明公開同一個值 K，由卡片公鑰和這次共用的亂數算出，驗證者核對三個 K 相等。一份證明的零知識從「已經知道 K」開始推導。驗證者或發證機關看到 K 本身能知道什麼，是另一個問題。[zkID 的憑證電路](https://github.com/ethereum/zkID/blob/81b26d0/wallet-unit-poc/circom/circuits/certChain.circom) · [簽章電路](https://github.com/ethereum/zkID/blob/81b26d0/wallet-unit-poc/circom/circuits/userSig.circom) · [公鑰承諾](https://github.com/ethereum/zkID/blob/81b26d0/wallet-unit-poc/circom/circuits/components/pkCommit.circom)

三份分開出證時，要靠一個公開的公鑰承諾值 K 把三份連起來。島民證明的紀錄長期公開，而發證機關本來就有每張卡的公鑰；兩份審查都沒有為『把 K 放進這樣的公開紀錄』找到可以引用的隱私論證。審查因此支持把憑證和兩個簽章放在同一個電路，三處直接共用見證裡的公鑰，公開紀錄就不需要 K。兩份審查都沒有從公開紀錄辨認出持卡人。[ADR-0013 每次過卡一份證明](https://github.com/iamreal-tw/iamreal/blob/39e89214cc1d46ad478b26a81991f6c9d5e3111f/docs/adr/0013-one-proof-per-card-proof.md) · [#1307 的採用理由](https://github.com/iamreal-tw/iamreal/issues/1307)

另一個候選系統 ProveKit 的公開議題列出驗證時兩個求值仍待補上的零知識處理。#1307 把可供審查的論證列為重新考慮它的條件。[ProveKit #494](https://github.com/worldfnd/provekit/issues/494) · [遷移規格](https://github.com/iamreal-tw/iamreal/issues/1307)

12 月 8 日的兩份獨立審查只抽查了上表的約束列。當時尚未核對整把驗證金鑰、裝置的執行檔或側通道。[#1307「開張前」](https://github.com/iamreal-tw/iamreal/issues/1307) · [ADR-0004](https://github.com/iamreal-tw/iamreal/blob/39e89214cc1d46ad478b26a81991f6c9d5e3111f/docs/adr/0004-scoped-ids-and-proofs-are-public.md)

## 12 月 10 日的整卡金鑰與實作核對

兩個不同模型各自獨立審查零知識論證與整合後的實作。兩份都支持在論證列出的假設下，用可程式化的經典隨機預言機高效率模擬單份和多份證明。兩份都核對了 G2、G3 整卡金鑰的遮罩列與見證欄，沿程式檢查裝置出證、送出和驗證。兩份都沒有發現指定模型內的模擬反例，或正常流程重試時重用遮罩。核對使用的公開庫版本為 `dcd0d5ad`，上游 Spartan2 為 `0578977f`。[論證的實作對照](zero-knowledge-argument.md#5-程式在哪裡滿足假設)

兩份審查各有 4 項和 7 項文件建議。重疊的建議合在同一列。

| 文件要處理的問題 | 結論與處理 |
|---|---|
| 固定 Keccak 和經典 ROM 的結論 | 誠實出證使用獨立均勻的遮罩時，滿秩的證明可只用 x、驗證金鑰和固定 Keccak 取樣。這個方法要算 Tom-256 的離散對數。它給出和誠實出證相同的滿秩證明分布，經典或量子讀者都不會從滿秩的證明取得 x 之外的資訊。目前實際 Keccak 的失秩機率尚無可用上界。高效率模擬在可程式化的經典 ROM 中成立，尚無具體 Keccak 的無條件整體證明或 QROM 零知識證明。第 3.5 節依時序說明三次 IPA、vₒ 和 vᵢ 的取樣。 |
| 理想遮罩、實際取樣與公開回答 | 第 2 節和第 3.1 節列出裝置的亂數假設，計入每份 3,298 個純量的約減偏差。三次 IPA 都公開一個取樣約減後的純量 `z_beta`。這些值也用來監測亂數是否重複。 |
| 會公開的欄位和現行宣告碼 | 第 1 節改用已採用的帳號承諾格式，保留了舊格式的連結。說明一般 R1CS 中常數 1 與 x 位在承諾之外，證明沒有錯誤向量。 |
| 哪些資料可以互相連結 | 論證開頭及第 1、4 節寫明所有公開平台共用一個場合和編號。同一卡片已宣告的公開帳號可以直接連結。重算場合簽章可以把持有的憑證連到公開的證明紀錄，也可用來比對不同場合。 |
| RSA、量子讀者與匿名編號 | 第 4 節寫明 Shor 演算法可解 Tom-256 的離散對數，也可分解 RSA-2048，兩者所需資源不同。只針對 Tom-256 的經典攻擊不影響 RSA。在上述條件下，歷史 `proof` 欄位不會比公開輸入多透露卡片資料。一旦能分解 RSA-2048，持有某張卡片憑證的人就能重算匿名編號。唯一 RSA 簽章靠計算困難保護。截短會影響理想雜湊的通用原像搜尋，這個成本和取得合法簽章的成本是兩件事。 |
| 兩代金鑰、實際程式與待核對項目 | 第 5 節列出兩份審查都核對了哪些 VK 結構，哪一份另做了 R1CS 和 PK 的摘要比對、PK 與 VK 的逐位元組比對及假卡證明驗證，哪一份另重算了 VK 的生成元。表中也列出三端的亂數、重試和發布路徑。本頁 12 月 8 日的抽查範圍是 zkID 的三把分拆金鑰。裝置送出位元組到公開的證明紀錄的實機對照、人工密碼學稽核仍待做。 |
| 出證與驗證的證據 | 第 2、5 節列出上游清除 `blind_vars` 的位置、裝置到紀錄的路徑及三層長度檢查。長度和驗證只能約束收到的資料。PK 與 VK 相符是從實際金鑰比對得到。 |

分歧處理完畢，未解決的分歧為零。對同一公開陳述，用新亂數生成另一份證明仍適用分布論證。若改變樹根或日期再觀察成敗，ADR-0016 的重試限制仍有隱私作用。瀏覽器已有 G2、G3 分開出證的端到端亂數比較。[重試規則](../../spec/device-checks.md#one-proof-for-the-cards-signatures) · [瀏覽器出證比較](https://github.com/iamreal-tw/iamreal/blob/dcd0d5ad/web/test/e2e/run.ts#L280-L286)

三項加固各自追蹤。

- 在手機與瀏覽器的出證位元組測試直接斷言 `blind_vars=None`，並核對分段大小。[#1364](https://github.com/iamreal-tw/iamreal/issues/1364)
- 把兩把整卡金鑰的遮罩結構及生成元檢查放進重建比對或 CI。[#1365](https://github.com/iamreal-tw/iamreal/issues/1365)
- 把同一份算好的假卡見證交給兩個新的瀏覽器 WASM 實例，比對亂數相關欄位。[#1366](https://github.com/iamreal-tw/iamreal/issues/1366)
