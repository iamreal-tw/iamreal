# 島民證明（iamreal.tw）

用一張台灣自然人憑證，為 Threads 帳號簽署一張公開的島民證明。任何人都能驗證這次簽署的紀錄，卻無法從證明紀錄查出持卡人是誰。

<p align="center">
  <img src="design/readme/cards.webp" width="32%" alt="同一張島民證明換上五款卡面：刈包、海棠花玻璃、台灣黑熊、高鐵和龜山島。卡上寫著：有人用一張自然人憑證，表示這個 Threads 帳號是台灣人。">
  <img src="design/readme/link.webp" width="32%" alt="Threads 個人檔案的示意：簡介下面有一個連結，打開後是這個帳號的島民證明頁。">
  <img src="design/readme/nfc.webp" width="32%" alt="手機 App 的「感應卡片」畫面：把自然人憑證平貼在手機背面的上方。圖中的卡片是樣卡。">
</p>

<p align="center">
  <a href="https://iamreal.tw">網站</a> ·
  <a href="https://apps.apple.com/app/id6837606453">App Store</a> ·
  <a href="https://play.google.com/store/apps/details?id=tw.iamreal.app">Google Play</a> ·
  <a href="docs/developers.md">開發者文件</a> ·
  <a href="spec/README.md">協定規格（英文）</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/iamreal-tw/iamreal/actions/workflows/reverify.yml"><img src="https://github.com/iamreal-tw/iamreal/actions/workflows/reverify.yml/badge.svg?branch=main" alt="每日獨立驗證的執行狀態"></a>
</p>

## 這是什麼

AI 讓假扮真人越來越容易。一則貼文有上千則留言時，很難知道背後有多少不同的人。

島民證明讓持卡人用內政部簽發給本國國民的自然人憑證，公開表示「這個 Threads 帳號是台灣人」。每張島民證明都有自己的網址，例如 `iamreal.tw/p/7K2Q9FM4XD`，可以放到 Threads 個人檔案上。

建立 Threads 帳號不需要自然人憑證，但要有一萬張島民證明，得先有一萬張自然人憑證。

## 它證明什麼、不證明什麼

以一張寫著 `@alice` 的島民證明為例。

**它證明：**

- 有人用一張內政部簽發給本國國民的自然人憑證，表示 Threads 的 `@alice` 是台灣人。簽署時，這張憑證在效期內，也不在檢查時所用的廢止清冊上。
- 這張卡片同一時間在 Threads 只對應 `@alice` 一個帳號。改成別的帳號，終身最多 5 次。

**它不證明：**

- **`@alice` 是誰的帳號，或背後是不是真人。** 我們無法事先檢查帳號是誰的，別人也可能填上 `@alice`。
- **帳號擁有者承認這張島民證明。** 要看 `@alice` 的 Threads 個人檔案有沒有放上這張島民證明的連結。
- **簽署的人就是卡片的主人。** 卡片可能被借用、出售或遺失。
- **這張憑證現在仍然有效。** 證明紀錄只說明簽署那一天的情況。

島民證明不是 Threads 或政府核發的認證。演算法目前只由 AI 做過設計層面的檢查，[還沒有經過外部專家審查](docs/adr/0007-scope-string-format.md)。

## 怎麼運作

```mermaid
flowchart TB
  subgraph device["持卡人的裝置"]
    card["自然人憑證<br>簽署固定文字，以及由帳號和題目算出的宣告碼"]
    proof["產生零知識證明"]
    card -->|"憑證和簽章"| proof
  end
  server["伺服器<br>驗證零知識證明"]
  log[("公開的證明紀錄<br>data.iamreal.tw")]
  anyone["任何人<br>下載並重新驗證"]
  server -->|"題目：一次性的亂數"| card
  proof -->|"帳號、島民編號、零知識證明"| server
  server -->|"驗證通過才寫入"| log
  log --> anyone
```

- **島民編號從固定文字的簽章算出。** 同一張卡片每次算出的編號都相同，所以能限制一張卡片只對應一個帳號。只有能讓這張卡片簽章的人算得出這個編號，伺服器和維護者都算不出來。
- **題目每次都不同。** 卡片必須當場簽署，不能拿以前的簽章重送。
- **憑證、公鑰、簽章和 PIN 碼不會傳送到伺服器。** 伺服器另外會留下連線紀錄和使用統計，項目和保存期限見[隱私權說明](https://iamreal.tw/privacy)。

電路用 circom 撰寫，證明系統是 Spartan2。完整的定義在[協定規格](spec/README.md)。

## 自己驗證

不需要自然人憑證，也不必依賴伺服器的驗證結果：下載公開的證明紀錄，就能在自己的電腦上從第一筆紀錄開始重新驗證。

請先準備 Go 1.26、Rust 1.99.1、`shasum` 和[重建電路所需的工具](circuits/card-proof/README.md)，並預留至少 8 GiB 的磁碟空間。`card-proof-build` 目錄須尚未存在。驗證金鑰會依[電路表](spec/proof-verification.md#circuits-and-proving-system)每一列記錄的提交（commit）重建，因此需要完整的 clone，不能使用以 `--depth` 取得的淺層 clone。

```sh
git clone https://github.com/iamreal-tw/iamreal.git
cd iamreal
rustup toolchain install 1.99.1 --profile minimal
CGO_ENABLED=0 go build -o iamreal-verify ./cmd/iamreal-verify
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml \
  --target-dir "$PWD/verifier/spartan-verify/target"
verifier/spartan-verify/rebuild-keys.sh "$PWD/card-proof-build" --from-commits
./iamreal-verify -spartan-verify "$PWD/verifier/spartan-verify/target/release/spartan-verify" \
  -vk-dir "$PWD/card-proof-build/vk"
```

結束碼 0 表示驗證通過，輸出會列出驗證了幾筆紀錄。結果怎麼讀、怎麼只核對單一紀錄檔，以及可以直接交給 AI 程式助理的提示詞，都在 [`iamreal-verify` 的說明](cmd/iamreal-verify/README.md)。

## 用公開資料寫程式

證明紀錄和宣告總覽都能直接下載，不需要註冊或 API 金鑰。宣告總覽每天更新，一張卡片一行，列出這張卡片各次宣告的帳號和起訖日期；帳號名稱依法遮蔽時，只列日期。你可以用這些資料做瀏覽器外掛、統計頁或研究。

- [公開了哪些資料、怎麼下載，以及範例程式](docs/developers.md)
- [哪些網址和格式可以放心寫進程式](docs/developers.md#承諾)

## 程式庫導覽

公開程式碼，是為了讓人能自己檢查，所以目錄依照可以檢查的事情劃分。

| 目錄 | 你可以檢查什麼 |
|---|---|
| [`spec/`](spec/README.md) | 協定規格和標準答案：不同的實作是否算出相同的結果 |
| [`circuits/`](circuits/README.md) | 電路檢查了哪些事，重新編譯的電路和金鑰是否與發布的相同 |
| [`verifier/`](verifier/README.md)、[`cmd/`](cmd/iamreal-verify/README.md) | 每一筆紀錄的零知識證明是否成立 |
| [`prooflog/`](prooflog/README.md) | 依照公開的規則重算證明紀錄，每張卡片的現況是否和公布的相同 |
| [`crl/`](crl/README.md) | 從內政部的廢止清冊重建樹根，是否和公布的相同 |
| [`protocol/`](protocol/README.md) | 伺服器和網頁版是否使用同一份協定規則 |
| [`device-core/`](device-core/README.md) | 兩個手機 App 在裝置上做了哪些檢查、怎麼產生證明 |
| [`web/`](web/README.md)、[`android/`](android/README.md)、[`ios/`](ios/README.md) | 憑證、公鑰、簽章和 PIN 碼是否留在裝置上 |
| [`worker/`](worker/README.md) | 伺服器是否照規則驗證和寫入紀錄 |
| [`studio/`](studio/README.md) | 卡面設計師的後台是否和證明紀錄分開 |
| [`design/`](design/README.md) | 網站和 App 對使用者說的話是否一致 |

想知道為什麼這樣設計，請看[設計決策](docs/adr/README.md)；遇到不熟的詞，請查[用詞表](GLOSSARY.md)。

## 參與開發

歡迎開 [issue](https://github.com/iamreal-tw/iamreal/issues) 回報問題或提出想法。送 PR 之前，請先讀[貢獻規範](CONTRIBUTING.md)。

發現安全問題時，請照[安全通報方式](SECURITY.md)私下回報，不要透過公開的 issue 或 PR 回報。

## 授權

程式碼採用 [Apache License 2.0](LICENSE)。專案的名稱和標誌、字型、商店徽章、設計師投稿的卡面和示意圖中的樣卡另有規定，請見[授權與致謝](docs/licensing.md)。

特別感謝以太坊基金會的 [zkID 專案](https://github.com/ethereum/zkID)，島民證明採用了它的部分電路元件。
