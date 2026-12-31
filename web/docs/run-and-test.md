## 怎麼單獨執行和測試

需要 Node 26、pnpm 10、Python 3.11、Go 及 rustup。瀏覽器測試可用 `CHROME` 指定無頭測試使用的 Chrome。

從程式庫根目錄執行：

```sh
pnpm install --frozen-lockfile
circuits/card-proof/rebuild.sh "$PWD/card-proof-build"
export IAMREAL_CIRCOM_ARTIFACTS="$PWD/card-proof-build"
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
export IAMREAL_CARD_PROOF_BUILD="$IAMREAL_CIRCOM_ARTIFACTS"
cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root
pnpm --dir web build:wasm
pnpm --dir web typecheck
pnpm --dir web test
pnpm --dir web test:e2e
pnpm --dir web test:ui:1
pnpm --dir web test:ui:2
pnpm --dir web test:worker
```

`pnpm --dir web build` 建正式頁面。建測試網站的頁面時，用 `IAMREAL_TEST_PROOF_LOG_CLEARED_ON=2026-11-19 pnpm --dir web build:test-site` 指定清空日。兩者都建 WASM，輸出到 `web/dist/`。只建頁面時可以省略前面的電路重建與獨立驗證器，建置指令會從固定版本編譯兩代見證計算器。

證明金鑰由獨立的金鑰網域提供，路徑是 `/proving-keys/<未壓縮金鑰的 SHA-256>.key.gz`。上傳的是 gzip 檔，`Content-Type` 用 `application/gzip`，保留 gzip 檔的內容供瀏覽器串流解壓，`Access-Control-Allow-Origin` 允許該網站。金鑰物件不能有 `Content-Encoding`，瀏覽器才能用跨來源回應的 `Content-Length` 顯示壓縮檔總量；部署時會檢查這一點。證明金鑰的雜湊見 `circuits/card-proof/artifacts.sha256`。瀏覽器把解壓後的資料填入 WASM 記憶體，逐段算 SHA-256，核對後才用金鑰算證明。第一次長度或 SHA-256 核對不符時，瀏覽器略過 HTTP 快取重抓一次，再完整核對。

### Node 裡的測試（`pnpm test`）

| 檔案 | 測什麼 |
|---|---|
| `test/tables.test.ts` | 寫死在頁面裡的表對 `spec/`：`issuers.json`（G2、G3 的發證金鑰，加上 `crl/` 的兩張發證憑證）；Threads 的輸入整理只把 ASCII 改小寫，整理後的帳號照 `spec/scope.md` 平台表的格式檢查；`test-example` 照輸入原樣、沒有前綴。規格裡的算法對 `spec/vectors/` 的測試在 `protocol/`（見 `protocol/README.md`），只有頁面自己做的在這裡（`test/list-consequence.test.ts`） |
| `test/list-consequence.test.ts` | `spec/vectors/list-consequence.json` 的每一案：`requestConfig` 讀平台表、`requestCardState` 讀現況（只留頁面有自己那一份的平台）、`consequenceOfChoice`（`src/flow.ts`）算清單在每個平台上的後果，和標準答案相同。`device-core/` 讀同一份 |
| `test/card-status.test.ts` | `spec/vectors/card-status.json` 的每一案：同樣讀平台表和現況，`statusOf`（`src/flow.ts`）算出「你的帳號」那個畫面要的現況（後端今天是不是已經不收這張卡片、後端一天的上限、每一列還剩幾次、原樣保留的帳號），上次過卡到今天幾天用 `daysBetween`（`src/ui/messages.ts`），和標準答案相同。`device-core/` 讀同一份 |
| `test/records-response.test.ts` | `spec/vectors/records-response.json` 的每一案：`submitRecord`（`src/api.ts`）讀送出後後端回的 201（`seq`、`record_hash`、`ordinal`、`kinds`、`account_cards`），`mismatchesOf`（`src/flow.ts`）比對確認畫面那幾列，和標準答案相同。`device-core/` 讀同一份 |
| `test/crl.test.ts` | 對共同向量驗清冊、核對清冊中的序號；依 Go 測試用的清冊檢查可用性、原因、編號和日期。網頁的實際樹根由瀏覽器測試驗算。 |
| `test/device-checks.test.ts` | `spec/vectors/device-checks.json`（`spec/device-checks.md`）：選憑證和檢查憑證（`src/certificate.ts` 的 `selectCertificate`），每一案的結果是選出的憑證和讀到的值，或原因；`crl_max_age_days` 哪些值讀得懂、清冊多舊算過期的 `L`、從索引選哪個檔、鏡像給的清冊用不用（`src/api.ts` 的 `requestConfig`，`src/crl/revocation.ts` 的 `crlMaxAge`、`chooseFromIndex`、`loadCrl`），每一案的結果是用的清冊或原因，和之後記住的編號。標準答案由 `test/generate/device-checks.ts` 用 `test/fixtures/` 產生，每一案的結果手寫在產生器裡（見 `spec/device-checks.md`「Test vectors」） |
| `test/circuit-inputs.test.ts` | `spec/vectors/circuit-inputs.json`：每一案的憑證通過檢查、選到的電路，Circom 的輸入依 `circuit-inputs-circom.json` 和 `revocation-tree-poseidon7.json` 驗算 |
| `test/certificate.test.ts` | 照電路的走法預先檢查憑證時，每一次讀取都在 TBS 裡面（標準答案表達不了的部分） |
| `test/copy.test.ts` | `design/copy/card-proof.json` 和 `card-proof.md` 的句子兩個方向都相同（Markdown 的每個程式碼區塊和表格裡畫面的那幾欄；剩下的只能是照原樣顯示的值和畫按鈕、清單的符號，見[畫面和引擎怎麼分層](layers.md)）；app 的句子（`app_` 開頭的組）不寫「這台裝置」「這台電腦」；`src/ui/` 和 HTML 裡沒有中日韓文字 |
| `test/face-choosing.test.ts` | 點卡面只預覽，確認才送出；許可過期、沒有換成、回應遺失時的處理 |
| `test/interim-card.test.ts` | 收到後端的圖之前，縮圖顯示的位置和 `docs/api/card-proof/face-preview.md` 寫的相同（#880） |
| `test/ui.test.ts` | 每個平台的寫法（Threads 的前綴、格式的提示、帳號的網址；沒有寫法的平台沒有前綴、提示、預覽）、場合字串；每一種停止原因的句子和它寫在讀取卡片清單的哪一項下面（包括 `no_reader`、兩張憑證都通過、後端的 `daily_limit`、`switch_limit`、`empty`、`platform`，沒有提示的平台的格式）；清單每一項的狀態（由上到下、同時做完的照順序顯示、停住的那項、上面沒完成的不顯示）；進行中停住後的按鈕（PIN 還在是「回到上一步」，丟掉了是「再讀一次卡片」，送不出去多「再試一次」）；第 4 步（一個平台和不只一個平台時，還沒宣告過、曾停用島民證明時的上方幾行、每一列下面有沒有那一行和下方的說明；已經有宣告時目前的帳號、上次過卡、更新島民證明，一個平台時改成別的帳號和停用島民證明，不只一個平台時修改帳號清單；改成別的帳號的那幾句：還可以更換幾次、最後一次、次數用完沒有欄位；上次過卡是今天；每一列下面的那一行的每一種：沒宣告過、更換 0 到 5 次、拿掉過帳號、不能再更換時可以清空或只能填回；裝置不認得的平台那一列；今天已經到了後端的上限，句子裡的次數是上限 1、3、20 時各自的數字）；第 5 步（每一列的名稱、代號、帳號、會發生什麼和更換後的那一句的每一種；按鈕的每一種；拿掉帳號時；停用島民證明時的兩點；「所有紀錄公開後無法刪除」是自己的一段，畫面用粗體；只有一個平台時第一句）；只有一個平台的條件（後端的表上裝置認得的平台數、不認得的平台上有帳號時當成超過一個）和第 1 步看建置認得幾個平台；送出之後（共幾步：新宣告、都不變、填回原本的帳號、更換、拿掉部分帳號、停用島民證明、後端記下的不同、讀不出 `kinds`；第 7 步每一次都是同一個畫面，沒有短版；只有一個平台時第 7 步的標題和理由、島民證明的清單、卡片頁的連結、分享的文字、可以移除已拿掉帳號的個人檔案連結、別的卡片也宣告了、`kinds` 讀不懂、後端記下的和第 5 步說的不同時那一列加代碼）（`src/ui/messages.ts`）；後端的錯誤帶請求編號；畫面用頁面自己的平台名稱，不用後端的；後端記下的和第 5 步說的不同時最上面那一句、那一列下面的「確認時畫面說的是：……」和「這次用掉了一次改帳號的機會。」；`201` 讀不懂時的那一句；不認得的平台上的帳號照原樣（含空白） |
| `test/hipki.test.ts` | 元件的回應怎麼讀：沒有讀卡機（`no_reader`）、讀卡機沒有卡片（`no_card`）、憑證、簽章和附的憑證；PIN 錯、鎖卡、其他代碼（照讀程式得知的格式，見[元件的橋接信任什麼](component-bridge.md)）。元件的視窗每次一個新的亂數名稱，上一個關了才開下一個；第一次關不掉的視窗，再看一次時關掉，關掉了就不再關 |
| `test/api.test.ts` | 請求的時間上限（換掉 `setTimeout`）：現況不回答，30 秒到時當成沒有回應、請求被中斷；`fetch` 不理會中斷也一樣；回應的標頭來了、內容不來，當成沒有回應而不是讀不懂；靜態檔 30 秒時還在等、5 分鐘到時停；`requestConfig` 讀得懂哪幾列、整張表讀不懂的 9 種 |
| `test/build.test.ts` | 正式的建置有內政部的發證金鑰、`http://localhost:61161`、公開的證明紀錄的場合字串，沒有假卡片、測試的發證金鑰、假元件、`test-example` 的那一份，`localhost` 以外的本機網址一個都沒有；本機用真卡片的建置（`localcard`）一樣有內政部的金鑰和元件、沒有任何測試的東西，但簽的是測試的證明紀錄的場合字串，和正式的建置一樣只認得 Threads（沒有 `test-example` 的那一份）；測試網站的建置（`testsite`）和本機用真卡片的相同，另外寫入測試網站的資料網域 `https://test-data.iamreal.tw` 和證明金鑰網域 `https://test-keys.iamreal.tw`，連結的網域是 `test.iamreal.tw`，有測試的證明紀錄的標示（一段 JSON：句子、建置時給的日期、測試的證明紀錄的場合字串），頁面載入它；正式的建置沒有標示的檔和字，只有一個 HTML（沒有說明頁）；其他建置沒有標示；沒給日期、或日期不在日曆上，測試網站的建置做不出來 |
| `test/flow.test.ts` | 伺服器或鏡像給了不該接受的值，每一個都停下來，之後沒有請求，沒有請求帶著原因：日期不是今天的題目、寫法不唯一的題目（6 種）、章不對的清冊、舊於 `L` 天的清冊、`/api/v1/config` 回 365、編號比記住的低的清冊、分段的清冊、索引指到不存在的檔案、內容和檔名的雜湊不符的清冊、雜湊不對的電路檔、序號在清冊上。平台表讀不懂（8 種：不是清單、一列都讀不懂、代號重複或沒照順序等）時停在讀卡，不簽章、沒有 `card-state`；格式不是 `[…]{m,n}`、顯示名稱有控制字元的那一列是裝置不認得的平台。現況讀不懂（45 種：結構不對、紀錄規則產生不出來的名額和卡片、裝置不認得的平台上不合最低限度檢查的帳號）停在 `malformed_response`，規則產生得出來的照常。卡片簽的場合字串只有公開的證明紀錄的那一個；裝置不認得的平台上的帳號原樣保留、照位元組順序排進清單、簽進宣告碼、送出；平台表上有、現況裡沒有那一項的平台不提供。每個平台的種類（`first`、`refresh`、填回原本帳號的 `refresh`、`switch`、`withdraw`）；當天換成別的帳號也是更換，5 次用完時是 `switch_limit`；第 4、第 5 次照常是更換，5 次之後是 `switch_limit`，流程不結束，清空或不改那一列照常；空清單是 `empty`；後端今天已經寫入 `daily_limit` 筆時是 `daily_limit`，在更換的原因之後；上限是 1、3、20 時，停止原因帶的是現況的上限，送出時後端回 `daily_limit` 也一樣。帳號用了別的平台的格式、帳號沒有剛好涵蓋提供的平台，引擎拒絕；`proceed` 傳的清單不是引擎算的那一份（4 種）時不簽第二次；跨過午夜時，同一份清單換上新的日期再確認一次才簽，四種都有（改成別的帳號、帳號不變、停用島民證明、不只一個平台）。送出的內容（鍵的順序、`accounts`）。回應的 `kinds` 讀不懂（9 種）時是 `null`、照樣完成；`account_cards` 讀不懂只有那一項是 `null`；`seq`、`record_hash` 不對照舊是 `malformed_response`。送出後比對：畫面說不變、記下的是更換（漏洞 M9）、別的帳號、少一個平台、多一個平台、拿掉帳號而不是不變。再送得到 `challenge_used` 或 `challenge_unknown`（假的後端）：整份清單和 `last_card_proof` 相符時完成（`kinds` 是 `null`）；不相符（7 種，含多一個帳號、少一項）停在後端回的代碼；現況讀不懂時停在那個原因；第一次送出就得到這兩個代碼之一時不查現況。另外，和改之前相同的：過期的憑證在任何請求之前停下；PIN 錯一次就結束這次過卡（帶著元件回報的剩下次數）、PIN 不留、沒有查現況也沒有送出，第二次簽章時也一樣；第 4、5 步來回不簽章、不發請求；PIN 最多等 5 分鐘（換掉時鐘和計時器）；`cancel()` 在每一種等待中；三次點擊各被擋一次；序號在清冊上、清冊不可用、電路檔或證明程式的雜湊不符時卡片沒有被要求簽章、沒有 `card-state`；`crl_stale` 結束流程、`internal` 可以原封不動再送；讀卡機說簽章的憑證不是選出的那一張；伺服器拖住回答；過卡跨過午夜；清掉的憑證、簽章和電路的輸入；一步進行中又被呼叫；給畫面的事件；沒有讀卡機、兩張都通過的憑證；確認的畫面出現之後過了午夜（按下之前、題目在路上時）：卡片不簽第二次，不送出，清單換上新的日期，再確認一次才簽，紀錄是新的日期（#1031）；題目在讀卡時、下載清冊索引之前要（#553）：清冊在下載之後換了（假的後端只收換之前發的題目），照樣送出、只要一個題目；第一次簽章距離要題目差 1 毫秒到 3 分鐘時用同一個、滿 3 分鐘或時鐘倒退時再要一個，卡片簽的是送出的那一個；第一次簽章來得及、按下確認在將近 5 分鐘後，照樣用讀卡時的；讀卡時那一次被擋（`busy`、`rate_limited`、`paused`、`internal`）或沒有回應時照常讀卡、不送使用統計，按下確認時再要；視窗被擋之後再按，簽的還是讀卡時的那一個；跨過午夜時再要一個；`201` 的內容讀不懂（`seq`、`record_hash` 讀不懂、不是 JSON、是清單、空的）：完成，`kinds` 是 `null`；後端的表有、頁面沒有自己那一份的平台：有帳號就原樣保留、不能改，沒有就不顯示；PIN 在算證明時已經不在（第二次簽章後就丟），送不出去時也不在。`src/flow.ts` 清 PIN 的每一處，拿掉任何一處都有測試變紅 |

### 標準答案的產生器

`test/generate/list-consequence.ts` 寫出 `spec/vectors/list-consequence.json`（`spec/list-consequence.md`）。每一案的結果手寫在產生器裡；這個目錄的程式算出來的不同，就停下、不寫檔。改了讀平台表、讀現況或算後果的程式，或要加案例時，在這個目錄跑：

```
node --experimental-strip-types test/generate/list-consequence.ts
```

`test/generate/card-status.ts` 同樣寫出 `spec/vectors/card-status.json`（`spec/list-consequence.md` 的「The card's state, as shown」）：

```
node --experimental-strip-types test/generate/card-status.ts
```

`test/generate/records-response.ts` 同樣寫出 `spec/vectors/records-response.json`（`spec/records-response.md`）：

```
node --experimental-strip-types test/generate/records-response.ts
```

### 無頭瀏覽器的測試（`pnpm test:e2e`）

`test/e2e/run.ts` 用假卡、已簽章的假清冊和本機 API 跑過卡流程。測試從送出的紀錄重建公開輸入，交給本樹的 `spartan-verify`。原始輸入應驗過，改了宣告碼應驗不過。可以在指令後加 `G2` 或 `G3` 單獨驗一代。

整合測試會另外啟動本機 Worker 和原生的驗證服務（`worker/test/native-verifier.py`）。Worker 從兩代已簽章的假清冊建樹，驗證及寫入瀏覽器送來的證明。畫面測試會公布證明紀錄，並用 Go 的 `iamreal-verify` 和獨立驗證器重驗。若把 Rust 產物建到別處，用 `IAMREAL_CRL_ROOT` 指到建樹指令。

變更 `device-core/vendor/spartan2/`、`browser-proof` WASM 入口、出證的亂數來源或出證 Worker 的載入方式時，必須跑一次獨立測試，讓兩個出證 Worker 使用同一份假卡見證。[執行方式](../test/browser-proof/README.md#用同一份假卡見證檢查出證亂數)

### 畫面、橋接和後端（`pnpm test:ui`）

這套測試的程式從 `test/e2e/ui.ts` 開始：不帶參數時只載入 `test/e2e/tools/run.ts`，由它另起兩個程序先後跑兩半。每一半都依序載入 `test/e2e/tools/` 和 `test/e2e/sections/` 的每一個檔，前一個檔執行完才載入下一個，載入的順序就是測試的順序，另一半的步驟跳過。測試的每一段各有一個檔，存放在 `sections/`；各段共用的程式存放在 `tools/`，依用途分檔（例如每一次執行的設定、卡片和清冊、後端、瀏覽器、讀取畫面和點按、過卡的每一步、截圖）。`tools/` 的檔在載入時也做開場的準備（產生金鑰、建置、啟動 Worker、開瀏覽器）。完整的順序寫在 `test/e2e/ui.ts`。

`test/e2e/ui.ts`，分兩半，各有自己的後端、假元件和瀏覽器；`pnpm test:ui` 先後跑兩半，GitHub Actions 同時跑（`.github/docs/README.md`）。前半（`pnpm test:ui:1`）是同一張卡片從第 0 天到第 8 天，加上證明紀錄的公布和獨立驗證，和確認卡片途中再按一次「確認卡片」（它要一張宣告過帳號的卡片），再加上停止收過卡和人太多（兩段各用自己的卡片，放在前半是為了讓兩半在 GitHub 上花的時間差不多，#1757）；後半（`pnpm test:ui:2`）從第 8 天開始，是停在其他原因、其他的卡片、另外兩種建置。第 6 點的標頭在前半檢查，連線、視窗和儲存空間兩半各檢查自己的那一次。單獨跑一半時，另一半的截圖還是上一次的，不要接著跑 `pnpm screens card-proof --last-run`：

1. 產生拋棄式的發證金鑰（G2、G3）、卡片和清冊（`test/fixtures/`）。
2. 在本機的 workerd 啟動 Worker 測試專用的建置（`test/e2e/worker-site.ts`，用 `worker/test/harness.ts`）：這兩把金鑰、一個假的內政部（給鏡像抓清冊）、測試的證明紀錄（平台表是 `test-example` 和 `threads`）、可以調的時鐘；頁面用 `vite build --mode test` 建置（`test/e2e/target.ts` 換掉 `src/target.ts`：測試的證明紀錄、測試的發證金鑰、假元件在 `http://localhost:<埠>`（測試先啟動假元件，埠由系統分配，不會是真元件的 61161）、PIN 等第二次簽章的上限 35 秒），放進 Worker 的 Static Assets，在 `/proof`，帶測試網站的標頭。Worker 前面的小服務扮演資料網域（`/crl/…` 從 R2 的模擬讀，只讀）。不建置也不啟動 Go 的舊後端；唯一建置的 Go 程式是 `iamreal-verify`（第 5 項）。
3. 假元件（`test/e2e/fake-component.ts`）照真元件的訊息來回，用測試金鑰的卡片回答 `GetUserCert` 和 `MakeSignature`，PIN 錯（帶著剩下的次數）、鎖卡回中華電信程式庫寫的代碼，並記下每一個請求。
4. 用無頭 Chrome（`test/e2e/cdp.ts`，Chrome DevTools Protocol，不用套件）從畫面上點，滑鼠事件是真的（瀏覽器當成持卡人的點擊）。瀏覽器不解析 `localhost`、`127.0.0.1` 以外的名稱（`--host-resolver-rules`），預覽開的平台分頁連不出去。後端一天最多寫入一張卡片 3 筆（這是正式網站的上限；測試網站的上限平常是 20，這組測試由 `test/e2e/worker-site.ts` 設成 3），所以同一張卡片的紀錄分在八天：後端的時鐘（Worker 測試專用建置的時鐘，小服務在每個請求之前把它設成這台電腦的時間加上撥的時間）和頁面的時鐘（測試把頁面的 `Date.now` 換掉）一起往後撥整天。測試、後端、頁面三個時鐘都從台灣的中午起跑（`test/e2e/clock.ts`：開始時算出這台電腦的時間到當天台灣中午差多少，三個時鐘都加上它），所以跑的途中不會自己跨過午夜，測試算的日期和頁面顯示的不會落在午夜兩側（[#219](https://github.com/iamreal-tw/iamreal/issues/219)；`test/test-clock.test.ts` 把開始的時間定在午夜前一秒核對）。最後檢查這一輪不超過 6 小時；假的內政部每天發一份當天的清冊，測試讓 Worker 的排程跑一次把它鏡像進來。每次過卡都從第 1 步開始：第 1 步（兩段和上面兩行一樣顯眼的提醒、兩個問題、只有「下一步」；連到別處的只有申辦那一題裡的地圖搜尋和內政部憑證管理中心，都在新分頁開）、第 2 步的六項由上到下一項一項完成（記下清單的每一個樣子：完成的在上、最多一項進行中、下面的沒有狀態）、不顯示姓名、第 3 步的姓名和兩件事（沒有「拿到你的卡片和 PIN 碼的人……」）、「卡片簽章中……」、第一次簽章簽的是測試的證明紀錄的公開場合字串、每一步上方的「第 n 步，共 7 步」（第 5 步起是這次的走法共幾步）。每一次都檢查第 4 步（已經有宣告時：目前的帳號、上次過卡、「更新島民證明」和「修改帳號清單」；按「修改帳號清單」或沒有宣告時每一列的名稱、欄位裡的帳號、下面的那一行、有沒有預覽）和上下的句子、第 5 步要簽的整份清單（每一列的名稱、平台代號、帳號、會發生什麼）、按鈕、清單下面的兩點和粗體的那幾個字、按鈕上方的「公開即表示你接受隱私權說明。」（停用島民證明時換那個動詞）和它的連結（只有一個平台時，另外在 390 寬的畫面上看主要按鈕最多往下捲一個畫面就到）、第 6 步「你的島民證明」（見下面「卡面」）、第 7 步（標題、下面那一句、兩件事的標題、連結、一整句、QR code、個人檔案、已拿掉帳號的個人檔案連結、別的卡片也宣告了；帳號都沒變時沒有這一步）、做完之後這個分頁在 `/p/<短編號>`（「完成」；帳號都沒變時是第 6 步的「下一步」），後端的那一頁有這次之後的 Threads 帳號；停用島民證明時第 5 步之後直接在那一頁，寫著現在沒有任何帳號。瀏覽器的儲存（localStorage、sessionStorage、IndexedDB、Cache、cookie）在第 5 步和最後一個畫面相同；到了島民證明頁只多訪客頁面自己的造訪編號。
   - 第 0 天：第一次宣告一個平台（先輸入一次錯的 PIN；三次點擊各先被瀏覽器擋一次；什麼都沒填按「下一步」是「請至少填一個帳號。」；格式不對的帳號按「預覽個人檔案」：那一列下面是格式的提示、沒有開分頁；`@Alice` 按預覽：頁面呼叫 `window.open("https://www.threads.com/@alice", "_blank", "noopener,noreferrer")`，開出一個拿不到這一頁的新分頁，這一頁自己沒有對別處發請求；`test-example` 格式不對時那一列下面是「帳號的格式不對。請照平台上顯示的帳號填。」；「複製連結」把 `https://iamreal.tw/p/<島民編號>` 寫進剪貼簿；第 7 步的每個連結都在新分頁開；QR code 是頁面上畫的 SVG，內容是 `https://iamreal.tw/hang/<島民編號>`）、再次過卡（「修改帳號清單」看過每一列、按「上一步」回去，再按「更新島民證明」；後端的表把顯示名稱都改掉，畫面照樣寫頁面自己的名稱；第一次送出被丟掉，「再試一次」完成）、當天換成別的帳號（第 5 步「用掉一次更換，之後還可以更換 4 次。」，證明紀錄記下 `switch`）、今天已經 3 筆（目前的帳號照樣顯示，沒有欄位和動作，只有「回到開頭」，沒有第二次簽章）。
   - 卡面：第一次取得和停用後重新取得直接選卡面，更新或改帳號用「換一張卡面」。測試分類順序、窄視窗和鍵盤、預覽圖延遲、預覽失敗、只預覽不送出、確認才換、許可過期、失敗後再選、分享的網址和預覽圖版本。沒有選新卡面時直接往下。
   - 第 1 天：加第二個平台（中間「上一步」來回：輸入的照樣留著，沒有簽章、沒有查現況、沒有要題目）、更換、拿掉一個平台的帳號（清空一列，「拿掉之後……」、第 7 步「已經拿掉的帳號……」）、把現況的回答改成今天 2 筆再送（同一天的第 4 筆，後端回 `daily_limit`：句子和請求編號在「送出」下面，畫面上的請求編號就是 Worker 回 `daily_limit` 的那個回應的，最後一行的「回報問題」在新分頁打開 `/feedback#<那個編號>`、不帶其他編號（停在錯誤時都有這一行：沒有請求編號的連到 `/feedback`；暫停受理、人太多時沒有），證明紀錄沒有多一筆；「再讀一次卡片」在同一次點擊裡讀卡，上一次的 PIN、姓名、憑證、簽章都不在頁面上）。
   - 第 2 天：停用島民證明（「按下後，這張島民證明不再寫著任何帳號：」、「停用這張島民證明」、送出之後直接在島民證明頁，沒有第 6、7 步）、沒有帳號時送空清單是「請至少填一個帳號。」、兩個平台都宣告回去（「再次宣告，不算更換」）。
   - 第 3 天：把現況的 Threads 帳號改成 @dave（後端記的是 @bob），按「更新島民證明」：畫面說不變，證明紀錄記下的是第 3 次更換，那一列下面是代碼 `kind_mismatch`（送出後比對）；第 6 步最上面是「公開的紀錄和你確認時畫面說的不同。……」，那一列下面是「確認時畫面說的是：不變」和「這次用掉了一次改帳號的機會。」；第 5 步寫「共 6 步」，送出之後寫「共 7 步」。
   - 第 4 天：沒有過卡（第 3 次更換在第 3 天）。
   - 第 5 天：更換過 3 次的那一列是「更換過 3 次，還可以更換 2 次。」；第 5 步的「取消」；把後端的平台表拿掉 `test-example`：那一列變成不能修改的「test-example a-b」和「這一頁還不認得這個平台。……」，第 5 步寫「不變」，送出的清單原樣帶著它、照位元組順序；從島民證明頁按瀏覽器的上一頁回到第 1 步；之後同一次頁面載入裡：第 4 步的「取消」、第 3 步的「上一步」（回到第 2 步、沒有讀過的樣子；再讀一次卡片，卡片只被讀、沒有簽章；PIN 欄位是空的）、PIN 等太久（回到第 1 步、顯示那一句、沒有第二次簽章）、過卡（每次回到第 1、2 步都檢查：上一次的 PIN、姓名、兩張憑證、卡片的簽章都不在頁面上；共用證明程式的 WASM 檔只下載一次）。
   - 整個 Worker 連同證明紀錄的 Durable Object 重新啟動（存著的證明紀錄和儲存桶的檔案留著，同一個網址）。第 6、7 天：第 4、第 5 次更換在網頁上照常做（第 5 步是「之後還可以更換 1 次」和「用掉最後一次更換。……」），都被接受。第 8 天：第 4 步那一列是「已經更換 5 次，這個平台不能再更換。」「這一列不能改成別的帳號，可以清空。」；照樣輸入別的帳號，引擎拒絕、那一列下面是「這一列不能改成別的帳號。請填回原本的帳號，或清空。」、卡片沒簽、沒要題目；把現況的次數改成 2 再換，後端回 `switch_limit`（紀錄規則）：「清單裡有一個平台不能再更換，……」。
   - 之後：鎖卡（句子在 PIN 欄位下面，「確認卡片」不能按，「上一步」可以）；PIN 含 `+`、`%`、全形數字（畫面的那一句、元件沒收到簽章的請求）；現況的回答沒有 `platforms`（PIN 欄位下面「伺服器的回應不正確……（代碼 malformed_response）」，沒有清單）；題目的日期不是今天（「連上島民證明的伺服器」停住，只有「再讀一次卡片」）；送出時後端說題目過期（`challenge_unknown`，只有「再讀一次卡片」，PIN 要重新輸入）；按「確認卡片」後拖住現況的回答，期間 PIN 欄位、「確認卡片」、「上一步」都不能按，再輸入、再按一次，卡片只簽一次、只有一個 `card-state`；每一種在輸入 PIN 之前停下的情況，各自的句子寫在清單的哪一項下面：元件不回應（句子後面唯一的連結是「用電腦和讀卡機要準備什麼」，在新分頁開 `/prepare`）、沒有讀卡機、沒有卡片、卡片沒有憑證、過期、還沒生效、不是國民正卡、格式不支援、兩張憑證都通過、不是內政部簽發、電路檔內容不符、後端不回應、平台表讀不懂（每一列的格式都不是 `[…]{m,n}`）、在清冊上、清冊 5 天沒更新、鏡像沒有可用的清冊、清冊比這台電腦用過的舊。每一種都檢查那一項寫「停在這裡」、下面的項目沒有狀態、沒有 PIN 欄位、卡片沒有簽、沒有 `card-state` 請求、「再讀一次卡片」可以按。
   - 證明紀錄公布、獨立驗證之後，另外兩張卡片：一張宣告 `@zoe`、另一張也宣告 `@zoe`（`account_cards` 2：「還有別的卡片也宣告了 @zoe。……」）；第二張再次過卡時把回應的 `kinds` 換成一個不認得的種類（第 6 步最上面是「這一頁讀不出伺服器回報每個帳號記成什麼。……」，島民證明照樣顯示）；第二張再過一次卡時把回應換成讀不懂的 `201`（同一句，不是失敗；分享的文字不寫第幾張）；第一張再次過卡時讓第一次送出到達後端、把回答丟掉，按「再試一次」：後端回 `challenge_used`，頁面再查一次現況、清單相符，到第 6 步（同一句），證明紀錄只多一筆；最後停用第一張島民證明，現況的回答裡的帳號在傳送途中被改掉：第 5 步說的和後端記下的不同，多一個畫面說明，再到島民證明頁。
   - 再一張新的卡片，後端的平台表只留 Threads，從第一次宣告走到停用島民證明，每一種都用第 4 步給它的按鈕：第 4 步只有 Threads 一列，標題是「你的 Threads 帳號」、上方是「填上你的 Threads 帳號。」，欄位下面沒有那一行、沒有更換的規則、沒有「系統無法確認……」，第 5 步是「按下後，會公開下列資訊：」和框（沒有「這些帳號會公開列在……」）、兩點、按鈕「公開島民證明」，30 個字元的帳號在 1280、390、320 像素寬的畫面上都只有一行，不超出框，第 7 步是「放到 Threads 個人檔案」和只講一個帳號的那一句；卡片在午夜前 17 秒簽第一次，午夜前在第 5 步按「更新島民證明」，題目過了午夜才到：先開的元件視窗關掉，畫面換上新的日期，再按一次才送出；隔天再一次，過了午夜才按：畫面換上新的日期和「已經過了午夜，……」，沒有開元件的視窗，卡片沒有簽第二次，沒有再要題目，證明紀錄沒有多一筆，再按一次才送出；隔天「這張卡片現在對應：」、@帳號、「上次用自然人憑證簽署：1 天前」，按「更新島民證明」，第 5 步的按鈕也是「更新島民證明」，「上一步」來回；同一天按「改成別的帳號」：欄位、「改了之後，……」和「這次之後還可以改 4 次。」，欄位空著按「下一步」是「請至少填一個帳號。」，「上一步」回去，再換成別的帳號，「上一步」回來欄位照樣留著；同一天按「停用 @帳號 的島民證明」：第 5 步三點、按鈕同一句，送出的清單是空的；隔天第 4 步是停用島民證明後的樣子，欄位下面是上一次宣告的帳號和還可以更換幾次。（後端的表少了 `test-example`、卡片在那裡有帳號的那一案，照超過一個平台的寫法。）更新島民證明沒有第 7 步；更換的第 7 步按「完成」。
   - 正式的建置（`vite build --mode production`）用一個本機的小伺服器帶著頁面的標頭在 `/proof` 提供，只開到第 1 步、什麼都不按：沒有「一張自然人憑證換一張島民證明……」「你宣告的帳號會公開列在……」，申辦那一題的兩個連結；對元件的網址（`localhost:61161`）的請求一律擋下並記下次數，應該是 0。
   - 最後，測試網站的建置（`vite build --mode testsite`）放進另一個 Worker 的 Static Assets，和部署出去的一樣由它送出，只開到第 1 步、什麼都不按：頁面最上面是測試的證明紀錄的標示，句子和日期跟 Worker 自己產生的首頁上的那一行相同，日期在自己的 `<time>` 裡；頁面說它讓卡片簽的是測試的證明紀錄的場合字串；第 1 步是只有 Threads 一個平台的寫法（沒有「一張自然人憑證換一張島民證明……」「你宣告的帳號會公開列在……」）；送給頁面的程式寫連結用的是 `test.iamreal.tw`、不是 `iamreal.tw`（`iamreal.tw` 只出現在頁首網站的名字 `common.site_name`）（第 6、7 步要過卡才到得了，這份建置只認真卡片，所以是讀程式）；說明頁的舊網址 `/proof/help.html` 轉到 `/prepare`；標頭是測試網站的那一組（CSP 的資料網域是 `test-data.iamreal.tw`、證明金鑰網域是 `test-keys.iamreal.tw`、`X-Robots-Tag: noindex`）；頁面使用單執行緒、只連自己的網域、沒有違反 CSP；對元件的請求是 0。截圖是 `testsite-1-before.png` 和手機寬度的 `testsite-1-before-phone.png`。
5. Worker 照換日時的做法公布證明紀錄（最後一檔和雜湊清單、卡片狀態檔、指紋檔的一行），測試把它寫進 R2 的模擬的每個檔複製出來，用 `iamreal-verify` 照預設的讀法（`-data`）獨立驗證，證明是真的：證明紀錄成立，每一筆有效，十四筆每個平台的種類和畫面送出之後顯示的相同，最後的現況（這張卡片的清單 `test-example:a-b`、`threads:frank`，上次過卡是第 7 天）和畫面最後顯示的相同，畫面上的島民編號是這張卡片的。

6. 頁面的標頭（含 `Cross-Origin-Opener-Policy`）與單執行緒；沒有違反 CSP；頁面和它的 worker 只連到自己的網域、元件的視窗只連到元件；在自己的網域上只拿 `/proof`、`/proof/` 底下的檔案（程式和 WebAssembly 都在那裡）、`/api/`、`/crl/`、卡面的縮圖和做完要打開的島民證明頁（那一頁自己的請求不算在裡面：它是訪客的頁面）；一次元件的請求一個視窗（被擋的點擊沒有開出視窗；PIN 不送時，點擊開的視窗沒用就關掉），上一個視窗關了才開下一個；沒有不帶 PIN 的簽章請求；用過 PIN 之後、PIN 等太久之後頁面上找不到它；姓名在第 3 步之後不在頁面上；瀏覽器的儲存空間只有清冊編號和過卡裝置編號。

截圖在 `test-output/ui/1/screens/`、`test-output/ui/2/screens/`（`pnpm screens` 從這裡拿過卡流程的那幾張，`design/screens/README.md`「重拍」），獨立驗證的輸出在 `test-output/ui/1/verify.json`，兩半的 Worker 寫的紀錄各在自己目錄的 `worker.log`。帶 `IAMREAL_SCREENS_PHONE=1` 時，過卡頁的每一張截圖另外拍一張 390 寬的 `<名稱>-390.png`，用來比對改動前後在手機上的樣子；CI 不帶，`pnpm screens` 也不收。

### 訪客頁面、管理後台和設計師後台（`pnpm test:worker`）

整套依序跑下面三組。只驗一組時可在 `web/` 用各組的指令。

#### 過卡與訪客頁（`pnpm test:worker:pages`）

`test/worker-card-proof.ts`：同樣的 Worker 和小服務，從畫面走完七步宣告 `@alice`，按「完成」打開 `/p/<短編號>`，再分別打開同一頁和首頁，比對 `design/copy/` 的句子和測試的證明紀錄的標示，各拍桌機和手機寬度的截圖（`test-output/worker/screens/`）。

`test/worker-proof-log.ts`：另外啟動一個 Worker，證明紀錄裡有 120 筆編出來的過卡，在「所有島民證明」頁按「更多」（`design/copy/proof-log-page.md`「更多」）。確認接著列的不重複、不漏（中間寫進一筆新的），頁面不動，焦點在第一筆新的，使用統計只算打開一次；矮的視窗裡也不動，連按兩次不會點進新的一列；等待時連按只抓一次，抓不到時頁面寫得出來、再按一次接得上；點進一張再按上一頁，列出來的和位置都還在；擋掉 `/more.js` 時，「更多」和「回到最新的」是連結。截圖在 `test-output/worker-proof-log/screens/`。

#### 管理後台（`pnpm test:worker:admin`）

`test/worker-admin.ts`：另外啟動一個 Worker，透過回饋的 API 送進幾份測試用的回饋，再用管理後台設好處理狀態（四種處理狀態都有），在管理後台的網域（`worker/wrangler.jsonc` 的 `env.test.vars.ADMIN.host`）用桌機（1280 像素）和手機（375 像素）的寬度打開每一頁，確認頁面不會左右捲動，各拍一張截圖（`test-output/worker-admin/screens/`）。用側欄在回饋、卡面、分類和排列之間切兩輪，第二輪沒有任何樣式或程式的請求到 Worker；重新整理、返回、前進和直接輸入網址，工作區都畫得出來，樣式也都載入。接著點一份回饋的名稱，確認整個名稱都選起來；在手機的寬度從清單勾選兩份、按「把勾選的標成不處理」，再用其中一份自己的按鈕標成「待處理」，每次都回到原來的篩選，儲存桶裡的處理狀態也跟著改。然後同樣在手機的寬度改一份回饋的處理狀態、填 issue 編號、勾選「已回覆」之後按「存下」。瀏覽器到下一則，測試按「上一則」回到這份回饋，從頁面讀回的處理狀態，和儲存桶裡存下的處理狀態相同。接著勾選刪除的確認、按「刪除」，也在手機的寬度，頁面回到清單，清單上已經沒有這份回饋，儲存桶裡也沒有。再用手機的寬度上架一張卡面：先選一張太小的圖，被拒絕之後確認填過的欄位都還在，換成對的圖就上架；從清單按「下架」到確認頁，確認這時還沒有下架，按了那一頁的「下架」才下架，再重新上架。在「分類和排列」按「往上」，確認順序改了、頁面打開時那一張還在畫面裡；勾兩張加進「你的島民證明」那一排，再拿掉一張；把沒有上架中卡面的分類拿掉之後，原本在裡面的卡面從「重新上架」先選分類才上架。`Origin` 和 `Sec-Fetch-Site` 由瀏覽器自己填寫；管理後台的 `Referrer-Policy` 改回 `no-referrer` 時，瀏覽器把 `Origin` 填成 `null`，Worker 回 `403`，這個測試就會失敗（[管理後台](../../worker/docs/admin.md)）。瀏覽器把管理後台的網域解析到 127.0.0.1，其他網域除了 localhost 都解析不到。這個測試不經過 Cloudflare Access：分頁送出的每個請求都帶一個 JWT，由測試自己的金鑰簽署。

#### 設計師後台（`pnpm test:worker:studio`）

`test/worker-studio.ts` 啟動本機設計師後台，跑帳號、編輯作品、發布和審核流程。截圖在 `test-output/worker-studio/screens/`。

### 其他的小程式（不在測試裡）

| 指令 | 做什麼 |
|---|---|
| `node --experimental-strip-types test/e2e/check-component.ts` | 對**真的**元件只送 `CheckEnvir`（環境檢查，不讀憑證、不簽章），頁面在 `http://localhost:<埠>`、帶後端的兩個標頭：檢查元件能不能來回 |
| `node --experimental-strip-types test/e2e/smoke.ts <網址>` | 對跑著的頁面（例如 `pnpm local`）開到第一個畫面為止，不碰元件 |
| `node --experimental-strip-types test/e2e/background.ts [次數]` | 量分頁在背景時過卡的時間（見[時間](timings.md)） |
| `node --experimental-strip-types test/crl-size.ts <目錄>` | 量讀清冊的記憶體高點和時間（見[讀清冊的記憶體](crl-memory.md)） |

### 假卡片

`src/card/fake.ts`：測試金鑰簽發的憑證（簽章用和加密用各一張，結構和國民正卡相同，做法照電路測試的 `cert.mjs`，在 `test/fixtures/certs.ts`）和對應的私鑰。`src/index.ts` 不匯出它，正式的建置不含它（`test/build.test.ts`）。畫面的測試不用它：卡片在假元件裡（`test/e2e/fake-component.ts`），頁面走的是真的橋接。
