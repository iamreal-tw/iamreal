# iamreal

讓持卡人用一張有效的台灣自然人憑證換一張島民證明：把這張卡片在 Threads 的名額公開宣告給一個 Threads 帳號，用零知識證明保護持卡人的身分。對外只講 Threads；規格保留之後加入其他平台的彈性（ADR-0017）。

## 硬限制

設計可能改變或違反下列任一條硬限制時，停下來，先開 issue 討論。

- 電路用 circom 自己寫，在 Spartan2（Hyrax、Tom-256）上算證明。切換時和凍結的 Noir 電路比對的結果留作紀錄。改變電路接受範圍時，要有對應的 ADR，並更新 circom 的標準答案。匿名編號的算法上線後不動（ADR-0012）
- 匿名編號只有持卡人算得出來；伺服器、內政部、維護者都算不出來
- 憑證、公鑰、簽章、PIN 只留在持卡人的裝置上；PIN 只在記憶體裡停留到不需要再送給卡片為止；用 app 時，離開 app 或鎖上手機就會清除
- 畫面和流程都不收身分證字號

## 語言

- 英文：程式碼、註解、API 欄位、協定規格
- 繁體中文：介面文字、設計文件
- 繁體中文或英文皆可：issues、PR、提交訊息

## 慣例

- circom、Spartan2 和電路用的零件釘在特定版本或提交，PSE zkID 的零件列出我們改了哪裡；改電路後重跑逐案與隨機案例的標準答案
- 範例和測試用假資料：帳號 `@alice`、短編號 `7K2Q9FM4XD`
- 密鑰只放在 `.gitignore` 排除的檔案（`.env.local`）

## 目錄

最上層照「公開這段程式，是為了讓人能檢查哪一件事」來分：

| 目錄 | 內容 | 讓人能檢查的事 | 可以引用 |
|---|---|---|---|
| `spec/` | 協定規格和標準答案 | 不同的實作算出相同的答案 | 無 |
| `circuits/` | circom 原始碼、電路測試和標準答案、重建並比對的指令（ADR-0038）、凍結的 Noir 電路和切換時的比對紀錄 | 電路檢查了什麼；從原始碼重編出的電路和金鑰，雜湊和發布的相同；每個案例的接受或拒絕符合 circom 的標準答案 | circom 的函式庫、PSE zkID 的 circom 零件、Spartan2；凍結的電路保留當時釘住的 Noir 函式庫、`nargo`、`bb` |
| `verifier/` | 驗證核心和獨立驗證的指令（Go），和驗證證明的 Rust 程式：指令 `spartan-verify`，和後端在 Worker 裡用的 `spartan-verify-stream` | 任何人都能獨立驗證一筆紀錄 | `spartan-verify`、`spartan-verify-stream` 引用 Spartan2；Go 只呼叫這支指令，不引用它的程式（`testdata/` 的產生器可以引用 `circuits/tests/lib/` 的測試工具） |
| `prooflog/` | 紀錄規則的第二份實作（Go） | 拿快照重算，得到相同的現況 | `verifier/` |
| `design/` | 各客戶端共用的介面文字、設計語彙、卡面的共同定義，和三站共用的純 UI 元件（`design/ui/`） | 各客戶端說同一句話、長得一樣 | `design/ui/` 可以引用 React、Tailwind 和 shadcn/ui 的元件用到的套件：`class-variance-authority`、`clsx`、`tailwind-merge`、`lucide-react` 和 Radix 的個別元件（`@radix-ui/react-*`），讓 Node 載入 `.tsx` 的 `jsx.ts` 引用 esbuild；不碰登入、請求、儲存、Worker 的綁定、過卡和 PIN。其餘無 |
| `crl/` | 廢止清冊的樹的建樹程式（Go） | 拿內政部的清冊能重建相同的樹根 | 無 |
| `cmd/` | 獨立驗證證明紀錄、重算樹根的指令（Go） | 任何人都能從命令列獨立驗證 | `verifier/`、`prooflog/`、`crl/`（`iamreal-verify/testdata/` 的產生器可以引用 `circuits/tests/lib/` 的測試工具；那裡的 `card-proofs/` 是 `worker/` 的測試用的） |
| `protocol/` | `spec/` 的 TypeScript 實作：紀錄規則、場合字串、宣告碼、匿名編號、題目 | 後端和裝置用的是同一份規則 | 無 |
| `worker/` | 後端（TypeScript，Cloudflare 的 Worker 專案，ADR-0023） | 規則有照做 | `protocol/`、`design/ui/`、`design/face-contract.json`（工作流程的白名單讀 `studio/scripts/deploy.ts`）；後端的 Container 映像檔建 `verifier/spartan-verify` 和 `device-core` 的建樹，Worker 包進 `verifier/spartan-verify-stream` 編成的 wasm 和它的載入程式，和 `device-core` 建樹的 wasm |
| `studio/` | 設計師後台（TypeScript，另一個 Cloudflare 的 Worker 專案，ADR-0043）：設計師的帳號、作品、寄信、審核頁 | 設計師的 email 和後端分開；後端寄不了信給維護者以外的人；設計師後台拿不到證明紀錄和連線紀錄 | `design/ui/`；`worker/` 裡畫島民證明卡、檢查對比的程式（兩個 Worker 各包一份），和不碰綁定的程式（讀位址、HTML 的跳脫、用 React 在伺服器輸出 HTML、驗 Access 的 JWT、產生隨機的代號、上架時兩個 Worker 之間傳什麼的型別、打包和檢查建置的工具）；不引用 `worker/` 的其他程式（測試可以引用 `worker/test/` 的測試工具） |
| `device-core/` | Android、iOS 共用的核心（Rust，ADR-0034）：`spec/` 的實作、憑證和清冊的檢查、算證明 | 兩個 app 在手機上做的檢查和算法是同一份，而且不碰 PIN、網路、NFC、檔案 | Spartan2、circom 產生的見證程式 |
| `web/`、`android/`、`ios/` | 持卡人裝置上執行的程式 | 憑證、公鑰、簽章、PIN 沒有離開裝置 | `web/`：`protocol/`、`design/ui/`、React（`react`、`react-dom`）、`device-core/prover` 編成的 wasm（只限算證明和建樹）；`android/`、`ios/`：`device-core/`；都不引用 `worker/`（`web/test/` 的端到端測試可以引用 `worker/test/`、`studio/test/` 的測試工具） |

- 目錄在第一次需要時才建立，建立時附 `README.md`
- 各目錄的 `README.md` 和 `docs/` 只寫三樣：這個目錄讓人檢查什麼、怎麼單獨執行、程式裡讀不出來的事（維護者照著做的步驟、量到的數字、為什麼這樣做）。「現在做了什麼」不寫，指到程式和測試
- 教外人自己驗證的說明寫完整，它們是承諾的一部分：`cmd/iamreal-verify/README.md`、`docs/developers.md`、`crl/README.md`
- Go 的程式是同一個模組，`go.mod` 在根目錄；`verifier/` 和 `prooflog/` 要能不帶後端單獨編譯
- Rust 的程式有三處。`device-core/` 是一個 cargo workspace，兩個套件：`checks/` 不依賴原生函式庫，要能不帶 Spartan2 單獨編譯和測試；`prover/` 連結 Spartan2，對 Kotlin、Swift 開放的 C 函式都在這裡，也編成網頁版的 wasm 和後端 Container 的建樹，慣例寫在 `device-core/README.md`。`verifier/spartan-verify/` 是另一個 cargo 套件，只做證明的密碼學驗證，Go 的獨立驗證和後端的 Container 都呼叫它。`verifier/spartan-verify-stream/` 做同一件事，邊讀邊算，編成後端在 Worker 裡執行的 wasm（ADR-0023、ADR-0030）
- Go 的 `verifier/`、`prooflog/`、`crl/`、`cmd/` 是後端以外的第二份實作，每天的獨立驗證用它（ADR-0025、ADR-0030）。Go、TypeScript、Rust（`device-core/`，ADR-0034）的實作互不引用，只共用 `spec/`
- `worker/` 還沒做完：清冊鏡像、過卡的四個介面、每一種訪客頁面、每天公布證明紀錄有了；限流的三層、全站的總量上限也有了。測試網站跑的是它，本機用真卡片過卡（`pnpm local`）也是
- 做任何畫面、寫任何介面文字之前，先讀 `docs/design/principles.md`；改了對外的文字之後，用 `/iamreal-writing-review` 審查
- 兩種以上語言都要實作的算法，測試一律讀 `spec/vectors/` 裡同一份標準答案

## Agent skills

### 貢獻規範

每個變更要符合的規範在 `CONTRIBUTING.md`。設計和審查時，照「保持簡單（KISS）」衡量流程和機制的成本與好處。

### Issue tracker

Issue 記在 GitHub Issues（`iamreal-tw/iamreal`），用 `gh` CLI 操作。見 `docs/agents/issue-tracker.md`。

### Triage labels

沿用五個預設標籤：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。見 `docs/agents/triage-labels.md`。

### Domain docs

單一 context：根目錄的 `GLOSSARY.md` 加 `docs/adr/`。見 `docs/agents/domain.md`。
