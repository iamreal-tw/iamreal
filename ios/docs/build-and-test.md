## 怎麼單獨建置和測試

需要 Apple 晶片的 Mac、Xcode 27.2、rustup、Git、Python 3.11 以上、GNU m4 和 `curl`。模擬器的兩代假卡證明驗證另外用 Node。

```
cd ios
(cd ../device-core && rustup target add aarch64-apple-ios-sim)   # 第一次；在 device-core/ 裡跑，裝到 rust-toolchain.toml 的那一版
./build-core.sh simulator
xcodebuild test -project IamrealApp.xcodeproj -scheme IamrealApp \
  -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath build
./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app
```

- `build-core.sh simulator` 編兩份函式庫：app 的，和測試用的（見下面「模擬器的函式庫認測試金鑰」）；`build-core.sh device` 只編 app 的
- `build-core.sh` 透過 `circuits/card-proof/rebuild.sh --artifacts-only` 重建並核對產物，接著針對 iOS 目標編譯見證程式和 GMP，並以 `cargo build --locked --release` 編出裝置核心。Xcode 從 `ios/build/core/` 讀原生輔助函式庫和附帶的證明產物，從 `device-core/target/` 讀 Rust 函式庫。
- 模擬器和手機共用 `ios/build/core/circuit/` 的電路產物。可用 `IAMREAL_CARD_PROOF_BUILD` 指定另一份同樣格式的重建目錄，腳本仍會核對封裝的檔案，不符就停下。`ios/build/core/circuit/` 裡的和 `artifacts.sha256` 不符時（例如換了電路），腳本自己從原始碼重建。
- `xcodebuild test` 建置 app、跑 `check-app.sh`、在模擬器上跑 `Tests/`。
- 拉取請求的檢查（`.github/workflows/checks-ios.yml`）用 `rustup toolchain install` 裝 `rust-toolchain.toml` 的那一版。上面的模擬器測試和截圖、假卡過卡，以及手機建置是各自的工作。假卡過卡先建好模擬器測試，交給同版 Xcode 執行遮罩檢查和假卡的首筆送出，再交給 Linux 重驗。手機建置用 `-configuration Release build` 建一次，最後照上傳的做法做正式 app 和測試 app 給手機的 archive、跑 `check-archive-test.sh`（[上傳到 TestFlight](upload-to-testflight.md)）。`check-app-test.sh` 和 `check-archive-test.sh` 在拉取請求上只有改到相關的檔才跑；合併後 `main` 上 `check-archive-test.sh` 每次都跑，`check-app-test.sh` 照同一份清單決定，另外每晚完整跑一次（[`build-checks.md`](build-checks.md) 最後一段）。所需的工作都通過才算通過。觸發條件與 runner、Xcode、模擬器的來源見 `.github/docs/README.md`。

照上傳的做法做給手機的 archive，再測 `check-archive.sh`（版本和 build 的數字是檢查用的那一組）：

```
./build-core.sh device
./archive.sh build/IamrealApp.xcarchive 1 2026.1.1
./check-archive-test.sh build/IamrealApp.xcarchive 2026.1.1 1
```

要在模擬器上看畫面：用 Xcode 打開 `IamrealApp.xcodeproj` 按執行，或 `xcrun simctl install booted build/Build/Products/Debug-iphonesimulator/IamrealApp.app` 再 `xcrun simctl launch booted tw.iamreal.app.dev`。

### 在模擬器產生兩代證明

在程式庫根目錄執行。先依上節建好模擬器核心，再建測試。

```sh
xcodebuild -project ios/IamrealApp.xcodeproj -scheme IamrealApp \
  -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath ios/build build-for-testing
export IAMREAL_IOS_PROOF_ARTIFACT="$PWD/web/test-output/ios-audit/ios-proof-1"
node ios/test-proof-randomness.mjs "platform=iOS Simulator,name=iPhone 17"
```

測試讀 `spec/vectors/` 的假憑證、清冊和簽章。每一代在兩次獨立的 app 行程各算一份，逐列比較 Hyrax 的承諾值，再把四份證明和公開輸入存進 `masks.json` 供 Linux 驗證。

### 用假卡片過卡

上面的 `xcodebuild test` 會跑 51 個不需 Worker 收錄的 `CardProofTests`。它們使用 `Tests/FakeCard.swift` 和離線後端替身，實際執行裝置核心的檢查。假卡片和清冊在 `Tests/CardProof/Fixtures/offline.json`。清冊用 `spec/vectors/revocation-tree.json` 的 `g3-leaf` 序號，由測試發證金鑰重簽。需要重造夾具時，從程式庫根目錄執行：

```sh
node --experimental-strip-types web/test/generate/ios-card-proof.ts
```

PR 觸發 `ios` 檢查時，彙總工作要求遮罩檢查、首筆送出和 Linux 重驗都通過。首筆流程從啟動開始，涵蓋停止收過卡與恢復、第一次公開和首張卡的請求與顯示順序。Linux 逐份驗證四份遮罩證明、兩份送件證明（停止收件時的送件和恢復後收下的首筆），也驗 G3 負對照，再用 Go 的 `iamreal-verify` 從原始清冊獨立重驗一筆公開紀錄。

[`ios-card-proof-nightly.yml`](../../.github/workflows/ios-card-proof-nightly.yml) 要等 #1328 併回預設分支 `main`，才會在台灣時間每天 02:23 排程執行，也從那時起才可手動觸發。這之前完整九段只在本機跑。#1328 切換前，維護者要在自己的電腦上跑一次完整流程，並把結果附在 #1328。

排程會跑完整九段，由 Linux 獨立重驗九筆公開紀錄。失敗紀錄、記憶體取樣和診斷在執行頁。CI 測試前先用 `quiet-simulator.sh` 停掉模擬器的背景排程：iOS 開機幾分鐘後會把鎖定畫面的桌布全部畫一遍，在 7 GB 的 runner 上會讓本機 Worker 的請求逾時（#2068）。合併後，維護者要在 GitHub Actions 把這個工作流程停用、再啟用一次，排程的失敗通知才會寄給維護者。見[通知信寄給誰](../../.github/docs/outside-check.md#通知信寄給誰)。

**改到過卡核心時，以及每次上傳 app 前，都要在本機跑完整流程。** 在 Apple 晶片的 Mac 上準備上面列的建置工具、`go.mod` 指定的 Go、Node.js 26.15.1 和 pnpm 10.16.1。從程式庫根目錄執行以下指令。指令沿用 `xcode-select -p` 所選的 Xcode，確認版本是 27.2 才開始建置。測試用本機的 Worker、原生驗證器和 Go 獨立驗證。

```sh
(
  set -eu
  unset DEVELOPER_DIR
  if ! xcode_dir=$(xcode-select -p); then
    printf '%s\n' '請先用 xcode-select 選取 Xcode 27.2，再重新執行。' >&2
    exit 1
  fi
  if ! xcode_version=$(xcodebuild -version) || [ "$(printf '%s\n' "$xcode_version" | sed -n '1p')" != "Xcode 27.2" ]; then
    printf '完整流程需要 Xcode 27.2。目前選取的開發工具路徑為 %s。\n%s\n' "$xcode_dir" "$xcode_version" >&2
    printf '%s\n' '請用 xcode-select 選取 Xcode 27.2，再重新執行。' >&2
    exit 1
  fi
  pnpm install --frozen-lockfile
  (cd device-core && rustup toolchain install && rustup target add aarch64-apple-ios-sim)
  (cd ios && ./build-core.sh simulator)
  cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml \
    -p iamreal-device-checks --bin iamreal-crl-root
  cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml \
    --target-dir ios/build/core/verifier
  unset IAMREAL_IOS_PROOF_ARTIFACT
  cd web
  node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw -- \
  xcodebuild test -project ../ios/IamrealApp.xcodeproj -scheme IamrealApp \
    -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath ../ios/build -parallel-testing-enabled NO \
    -only-testing:IamrealAppTests/CardProofTests/testACardDeclaresComesAgainSwitchesAndWithdraws \
    -only-testing:IamrealAppTests/FeedbackTests/testAFeedbackReachesTheBackEndAsShown
)
```

本機重驗的結果在 `web/test-output/app/verify.json` 和 `verify.txt`。上傳仍以同一提交的 [`full-flow` 狀態](../../.github/docs/full-flow.md)為準。

兩份過卡測試要同時跑時（各在自己的工作樹），各用一台模擬器：兩份都用 `name=iPhone 17` 指定時，會在同一台模擬器上安裝和執行 app，互相干擾。另外建一台，用它的識別碼指定：

```
xcrun simctl create iamreal-iPhone17-2 "iPhone 17"     # 印出識別碼；只要建一次
xcrun simctl list devices | grep iamreal-iPhone17-2   # 之後用這個查
```

在 `xcodebuild` 指令裡，把 `-destination` 換成 `"id=<識別碼>"`。後端的埠由系統分配，`backend.json` 和 `-derivedDataPath` 都在各自的工作樹裡，兩份不共用埠和輸出的目錄。上面沒有後端的 `xcodebuild test` 也一樣用 `id=` 指定。

要重驗 CI 的產物，把執行頁的 `ios-proof-1` artifact 解壓到 `web/test-output/ios-audit/ios-proof-1`。在 Linux 的程式庫根目錄裝好 Go、Rust 1.99.1 和根目錄的 pnpm 套件後，執行：

```sh
audit=$(mktemp -d)
export IAMREAL_CARD_PROOF_BUILD="$audit/circuit"
export IAMREAL_SPARTAN_VERIFY="$audit/verifier/release/spartan-verify"
circuits/card-proof/rebuild.sh "$IAMREAL_CARD_PROOF_BUILD" --artifacts-only
CARGO_TARGET_DIR="$audit/verifier" cargo +1.99.1 build --locked --release \
  --manifest-path verifier/spartan-verify/Cargo.toml
node --experimental-strip-types web/test/verify-ios-proofs.ts web/test-output/ios-audit 1 full
```

重驗 PR 的首筆流程時，最後一個參數改成 `first-record`。

測試從畫面那一層操作（按畫面上有的按鈕、在欄位打字），「卡片」換成 `Tests/FakeCard.swift`，「後端」是真的 `HTTPBackend` 連本機的 Worker，核心、證明都是真的：

- 每一條路各走一次。主要的畫面和預期的逐句相同；每一個畫面的每一句都在 `design/copy/` 的 `card-proof.md`、`app.md` 或 `home.md` 裡；每一步寫的步數照[來意和步數](status.md#來意和步數)。設定的三行由測試直接開始那個來意，按下去送出哪個來意在 `ScreensTests` 測。完整流程留下九筆紀錄，依序是 `first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw`。前七筆的流程如下：
  - 第一天：在主畫面按「取得我的島民證明」，經過六個畫面（感應卡片、填帳號、簽署、確認公開、選一張卡面、放到 Threads 個人檔案），按「完成」之後回到有島民證明的主畫面，標題是「你的島民證明完成了」
  - 同一天，手機沒有記著島民證明（換一份空的儲存）、但卡片已經有帳號：填另一個帳號，和卡片的現況對不上，「你的 Threads 帳號」有三個選擇，按「更新島民證明」，再感應一次，到「確認公開」；回到主畫面時手機已經記住這一張。接著從卡面頁換卡面（下面「選卡面」那一項）
  - 隔天：在主畫面按「更新島民證明」，一個畫面，感應一次，簽完直接公開（下面「更新」那一項）；設定的「把島民證明改到別的 Threads 帳號」，四個畫面，先測試一次填的帳號就是卡片現在的帳號（回到「你的 Threads 帳號」、再感應一次、按「取消」）；換新卡（下面「換了新的自然人憑證」那一項），新的卡片取得它自己的島民證明，這張卡片的憑證帶電子郵件（主體別名，ADR-0011），第一張沒有；設定的「停用 @carol.tw 的島民證明」，共 2 步（這裡在「確認停用」按一次「上一步」，所以之後寫共 3 步），回到主畫面的介紹，最上面說明島民證明已經停用，開始下一次過卡之後，這段說明就不再出現
  - 再隔天：手機還記著島民證明、但卡片已經沒有帳號，這時按「更新島民證明」，什麼都沒有公開，畫面出現填帳號的欄位，第 2 步，共 5 步；填卡片簽過的那個帳號時不用再感應，按「取消」，不送出
- 感應幾次：第一次取得共兩次，第一次不用 PIN，遮過的姓名對了才往下；從主畫面更新、停用島民證明各一次；改到別的帳號那一次，卡片在接受 PIN 之後離開，再感應一次。PIN 只輸入一次，查卡片現況的請求送一次，紀錄送一筆；「確認公開」「確認停用」出現時還沒有送出任何紀錄，按下去之後不再感應
- 更新（#1014）：簽署的畫面和文字檔逐句相同，列出會公開的帳號、簽署日期和島民編號的開頭。中途停下來的每一種都沒有送出紀錄：按「取消」、查現況時和算證明時離開 app（主畫面寫這次沒有完成）、卡片接受 PIN 時離開、PIN 不正確、送 PIN 時卡片離開而不確定有沒有收到（要重新輸入）、卡片現在是別的帳號或沒有帳號（到「你的 Threads 帳號」）、感應到另一張卡片
- 換了新的自然人憑證（#1017）：過期的卡片沒有收到 PIN，畫面寫怎麼換新卡；更新和換卡面時感應到從來沒有島民證明的新卡，停在「這是另一張自然人憑證」，放兩分鐘、離開 app 再回來都不會自己送出，滿 5 分鐘就結束；「換一張卡片」回到簽署，PIN 要重新輸入；「用這張卡取得島民證明」到「確認公開」，不用再感應，按「取消」時手機記著的還是原本那一張，按「公開島民證明」送出之後才換成新的；從設定的「我換了新的自然人憑證」走六步。另一張已經有島民證明的卡片，回到它自己的「你的 Threads 帳號」，最上面寫明是另一張，沒有送出
- 「上一步」：欄位空著按「下一步」不往下；簽署的「上一步」回到填帳號的欄位，填的帳號還在，再按一次回到「感應卡片」；「改成別的帳號」的「上一步」回到有三個選擇的畫面；確認的「上一步」進入「你的 Threads 帳號」，照卡片的現況顯示，選卡片簽過的清單不用再感應，選別的要重新輸入 PIN
- 為了簽另一份清單重新輸入 PIN：在面板按取消之後 PIN 在欄位裡，可以改；貼另一張卡之後欄位不能改，那張卡沒有收到 PIN；按「上一步」之後要重新輸入；卡片接受 PIN 之後離開，再感應一次就簽好；送 PIN 時離開而不確定卡片有沒有收到，要重新輸入
- 按「重新輸入 PIN 碼」（第一代的卡片、安全通道建立不起來、卡片本來就鎖著，各一次）：伺服器沒有回應時停在同一個畫面，按鈕還是這一顆；有回應時，填過的帳號還在，PIN 的欄位是空的，接著做得完。查現況時人太多而按「上一步」也是這樣
- 選卡面（#729、#1015）：第一次取得送出後是「選一張卡面」，分類和格子照伺服器回的、先選第一類；在清單上滑到下一類，上面的分類跟著換、卡不變，點分類清單也跟著換；點一張只有預覽，沒有送 `card-face`；後端不收時留在這個畫面，寫原因，卡是原本的；再點一張、按「選這張卡面」，送出一次 `card-face`，後端換好才到「放到 Threads 個人檔案」。之後的主畫面記著選的卡面
- 換卡面（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）：測試的後端有一把編出來的簽許可密鑰，所以許可是三個月的那一種，app 會存下來（[換卡面的許可](status.md#換卡面的許可)）。先讓 app 重開（記著的東西經過存檔再讀回來，換一個新的 model），從主畫面按「換一張卡面」，按鈕是「上一步」「換成這一張」、不問 `card-page`；點一張、按「換成這一張」回到主畫面，`card-face` 只帶許可和卡面，島民證明頁換成那一張，沒有感應卡片；再換一張也一樣。測試把記著的到期時刻改成現在再重開（不調時鐘）：卡面頁是「上一步」「更新島民證明後換上」，記著的許可刪掉了。接著再重開：卡面頁先問 `card-page`，自己的卡面時按鈕不能按，挑一張之後按了到簽署的畫面，最上面寫著換成哪一張，感應一次就公開，自動選挑好的那一張，回到主畫面，記著的換成新的許可；島民證明頁寫著新的卡面，分享的連結帶新的版本號。許可的到期時刻在頁面開著時過了：點一張，頁面換成沒有許可的樣子，不感應卡片、不送 `card-face`；按「上一步」回主畫面，卡面是原本的。最後測試把那一次更新之前的許可放回去（另一支手機過了卡，這支還留著舊的）：點一張、按「換成這一張」，後端不收，畫面換成「更新島民證明後換上」、點的那一張留著當預覽、不寫錯誤，記著的許可刪掉；同一天已經 3 筆，所以寫明天才能換、按鈕不能按
- 主畫面「找附近的戶政事務所」和內政部憑證管理中心的連結交給系統開的網址
- 卡片接受 PIN 之後離開，再感應時換成另一張卡，和多感應的一次換成另一張卡：那張卡沒有收到 PIN，畫面請持卡人換回來，再感應一次就接著做
- 到了「確認」、取消、PIN 不正確之後，記憶體裡沒有 PIN
- 卡片的現況和按的按鈕對不上的每一種情況（取得、更新、換卡面、改到別的帳號、停用島民證明，卡片有另一個帳號或沒有帳號）、換帳號的次數用完、卡片在 app 不認得的平台上有帳號：都不送出紀錄，要簽的清單不同時才多感應一次
- 在「確認」按「取消」、滿 5 分鐘還沒按確認：app 清除簽章，不送出紀錄；「確認」剛出現的 0.6 秒內按了不送出；按下之後不再計時
- app 一打開（畫面第一次畫出來）就向後端拿 `config`，主畫面每次打開和回到 app 時再拿一次；開始一次過卡時（「取得我的島民證明」「更新島民證明」、設定的三行、換卡面）拿一次帶開始記號的（`config?start`），這次過卡就用這一份；沒有回應或讀不懂時才再拿一次不帶記號的。題目在背景拿，第一個畫面不等它，感應之前才等
- 停止收過卡（[#394](https://github.com/iamreal-tw/iamreal/issues/394)、[#402](https://github.com/iamreal-tw/iamreal/issues/402)），在新宣告之前：`app-backend.ts` 的 `PUT /__app-test/paused` 切換後端的 `CARD_PROOFS_PAUSED`（`TestBackend.setPaused`）。停止時打開，主畫面是 `before.paused` 那一句、沒有「取得我的島民證明」；恢復後回到 app，按鈕回來了。過卡做到一半才停止：感應之前拿題目回 `paused`（面板沒有出現，停在按下感應的那個畫面），和送出之前才停止（`CountingBackend.beforeSubmit`）而送出回 `paused`（停在「送出」那一項），兩次都寫 `stops.paused` 和請求編號，只有「回到開頭」，回到的主畫面寫停止的那一句。恢復之後的新宣告就是「恢復之後走得完」，所以證明紀錄還是第一項列出的那幾筆
- 人太多（ADR-0026，[#420](https://github.com/iamreal-tw/iamreal/issues/420)），在再次過卡的那一次：`CountingBackend.turnAway` 把指定的請求照後端被擋時的樣子回（`429` `rate_limited` 或 `503` `busy`），不送到 Worker。回到 app 時主畫面問的 `config` 被擋：主畫面照常有「取得我的島民證明」。按「取得我的島民證明」時的 `config?start` 被擋（`503`、`429` 各一次）：停在主畫面，`before.busy` 在按鈕正上方，沒有問 PIN。開始的那一次有回應：用那一份往下，沒有再問 `config`。感應之前拿題目被擋：停在按下感應的那個畫面，`stops.too_many`，PIN 沒有送、還在，按鈕是「上一步」「再試一次」。卡片簽完後查現況被擋：停在「查這張卡片現在對應的 Threads 帳號」那一項，`stops.too_many`，按鈕是「上一步」「再試一次」，按「再試一次」只再查一次現況，卡片沒有再感應、沒有再收到 PIN。送出被擋：停在那一項，`stops.too_many`，按鈕是「再試一次」和「取消」，「再試一次」不再感應。每一個畫面的每一句都在文字檔裡，截圖是 `screens-ios/` 的 `1-busy`、`3-busy-challenge`、`3-busy`、`5-busy-submit`
- 手機的日期和後端差一天時，停在按下感應的那個畫面，面板沒有出現，卡片沒有被要求簽章
- 「放到 Threads 個人檔案」複製的連結（Worker 上那一頁真的列出帳號）、「打開 Threads」開的網址；點主畫面的島民證明卡時打開的網址；主畫面「分享到 Threads」打開的 Threads web intent 預填的文字，和旁邊分享符號的小按鈕交給分享面板的文字（同一段：帶順序號碼和 Threads 帳號的那一句，號碼和 Worker 上那一頁寫的相同，下一行是這張島民證明接 `?v=` 的網址，版本號和那一頁的預覽圖相同）
- 「放到 Threads 個人檔案」：新宣告時逐句相同（連結、「複製連結」、「打開 Threads」，然後是示範；示範給報讀器的說明和按鈕的字照 `design/copy/`，按「停止播放」後變成「再看一次」，再按又是「停止播放」），「完成」回主畫面；從主畫面打開的是同一個畫面、同樣的「完成」，不寫步數。流程裡沒有詢問要不要提醒：沒有打開選間隔和時刻的畫面，沒有向系統要求通知的權限，什麼都沒有存；提醒開著時，每完成一次過卡，就從今天起重新排定
- 使用統計：七次做完的過卡，每一步各送一次；做完之後的動作只有流程裡那一次「複製連結」（`done_copy_link`），主畫面的分享，和從主畫面打開的「放到 Threads 個人檔案」上的「複製連結」，都不送
- 今天已經到了一天的上限：`CountingBackend.cardStateAnswer` 把 `card-state` 的回答換成今天已經 3 筆（四種紀錄要照順序留在證明紀錄裡，這裡不真的多過三次卡）。到第 4 步時記憶體裡沒有 PIN；「打開你的島民證明」開這張卡片的頁面；「重新放上連結」打開「放到 Threads 個人檔案」，不寫步數、沒有少見的情況那幾句，複製的連結、打開的個人檔案、示範照那個畫面；「上一步」回到第 4 步，「回到開頭」回到主畫面；卡片沒有再簽章、沒有送出；那一頁拍成 `4-daily-limit-hang.png`
- 一天的上限是 `card-state` 回的 `daily_limit`（ADR-0018），不是 3：`cardStateAnswer` 把上限換成 20，已經 20 筆時第 4 步那一句講 20；還沒滿、送出時被後端以 `daily_limit` 擋下時，第 5 步那一句也講 20。上限是 1、3、20 的句子在 `ScreensTests`
- 每個畫面的截圖寫到 `web/test-output/app/screens-ios/`

`ios/` 不引用 `worker/`：和那個腳本之間只有 `backend.json` 和 HTTP。

`checks-ios` 的 `ios-tests` 跑離線的 `CardProofTests`，`ios-card-proof` 用獨立的測試行程驗兩代證明。需要 Worker 的完整過卡和 `testAFeedbackReachesTheBackEndAsShown` 在同一次測試執行中重用已建好的 App。`app-backend.ts` 會核對九筆過卡紀錄，並要求 Worker 實際存下一則附有一張截圖的回饋。跳過回饋測試會讓這項檢查失敗。維護者的電腦怎麼跑 `main` 的完整流程、怎麼看 `full-flow` 結果，見 [`.github/full-flow/README.md`](../../.github/full-flow/README.md)。

```
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, target_url}'
```

### 模擬器的函式庫認測試金鑰

假卡片的憑證是測試金鑰簽的，app 的 session（`idc_session_open`）只認內政部的金鑰，第一步就不收。所以 `build-core.sh simulator` 多編一份測試用的函式庫：`device-core/` 開了 cargo feature `test-issuers`，多一個函式 `idc_testing_session_open`，開一個改認呼叫的人給的發證金鑰的 session。這個 feature 只多這一個函式；核心自己的測試用的 `testing`（會把 Poseidon2、建樹開出來）這裡不開。那一份編在自己的目錄 `device-core/target/test-issuers/`。

- 只有模擬器的 Debug 組態連結它（`Config/Shared.xcconfig`），也就是 `xcodebuild test` 跑的那一種
- 只有 `Tests/` 看得到那個函式（`Tests/Bridge.h`），`App/` 的橋接檔沒有它的宣告
- 模擬器的 Release、給手機的 Debug 和 Release 連結的都是沒有開 feature 的那一份。`check-app.sh` 擋下這幾種 app 裡出現這個函式的名稱或那個函式庫的記號；`check-app-test.sh` 有這兩案。拉取請求的檢查會建一次模擬器的 Release 和一次給手機的 archive，上傳的 build 都是給手機的 Release

### 測試讀什麼

測試在模擬器裡跑，直接讀這個程式庫在 Mac 上的檔案（模擬器看得到 Mac 的磁碟），不複製。

- `Tests/DeviceCoreTests.swift`：從 Swift 呼叫核心，對 `spec/vectors/scope.json`（兩份證明紀錄的場合字串）和 `spec/vectors/min-app.json` 裡 iOS 的每一案（最低版本的四種結果）；連結進來的函式庫的版本等於標頭檔的；核心算出的 Poseidon 值符合標準答案
- `Tests/BuildTests.swift`：包進去的 `hang.json`、`sense.json` 和 `design/motion/` 的逐位元組相同、主畫面圖裡的卡和 `design/screens/proof-og-image.png` 逐位元組相同；這個 build 是開發用 build（識別碼、網址、場合字串；測試跑在 Debug；Release 和 TestApp 的識別碼、名稱、build 號碼、網址由 `check-app.sh` 看）、測試 app 的組態以 `Config/Test.xcconfig` 為底、編譯條件是測試的環境（所以簽的是上面那一支的場合字串）、正式 app 的組態以 `Config/Production.xcconfig` 為底、`AppEnvironment` 的正式分支是正式網站、`app.iamreal.tw`、正式的證明紀錄、不畫標示（讀原始碼核對：測試跑在 Debug）、App Store 的頁面是正式 app 的而且只有正式 app 會開、只給 iPhone、內建的檔案都在而且就是上表的來源、兩代見證資料及解開的證明金鑰和電路固定的雜湊相同、「測試網站」的標示和 app 的名稱在 `design/copy/`、包進去的 `card-proof.json`、`app.json`、字型和程式庫裡的逐位元組相同；`App/` 的原始碼用到的每一句都在 `design/copy/card-proof.json` 或 `app.json`、`app.json` 的每一句都用到了（主畫面上的名稱和 Android 的通知類別除外）、自己沒有寫任何中文的句子；`App/` 的原始碼不寫磁碟（清冊編號、提醒的四樣和「問過了」的記號、過卡裝置編號、島民證明公開的內容除外）
- `Tests/FaceChoosingTests.swift`：不用後端。換卡面：按了按鈕馬上送出，等伺服器換好；許可過期時卡是原本的、不再問伺服器，其他失敗時卡是伺服器現在的那一張，沒有收到回應而伺服器其實已經換好時，當成換好了；伺服器沒說現在是哪一張時，往下之前再問一次，問不到就不往下
- `Tests/FacesTests.swift`：不用後端。卡面清單照伺服器回的讀、讀不了的卡面和它在分類裡的位置拿掉，署名的連結只收 `https:`、只有署名那幾個字是連結；「選一張卡面」：卡、名稱和署名、伺服器的分類、一顆「選這張卡面」，挑了之後的預覽，沒有換成的那一句和許可不收時的那一句在按鈕上面，等伺服器時按鈕寫「進行中……」，拿不到清單時照樣能往下；「卡面」頁的分類照伺服器的順序、選第一個、換分類，在清單上滑和點分類的結果相同；有許可是「上一步」和「換成這一張」、現在的那一張寫「使用中」；沒有許可是「上一步」和「更新島民證明後換上」（沒挑別張不能按），到上限寫明天才能換、不能按；主畫面第一行是「換一張卡面」。兩個畫面照 app 畫的樣子拍（390 點寬，「選一張卡面」另有 375 × 667 的最小的 iPhone）：卡 300 寬，清單至少看得到一排半。從主畫面進卡面頁時問 `card-page`、挑一張拿預覽、沒有送 `card-face`，到上限時按了也不開始過卡。換好卡面之後，卡的新圖一直不來時，約 5 秒後回到主畫面，卡不落下，也不顯示上一版的圖；圖來了才換上，這時也不落下。伺服器照一般網路的時間回應時，測試測量兩段時間：清單有二十六張卡面時，畫面最上面的四張縮圖多久之後顯示；點一張卡面之後，卡多久之後換成那一張（#880）
- `Tests/FacePicturesTests.swift`：不用後端。選卡面的畫面打開之前只取得清單和第一類的縮圖；取得縮圖和預覽的順序、同時取得幾張縮圖、每一張只取得一次，沒有取得的預覽可以再次取得、離開畫面之後才收到的預覽不保存；縮圖顯示的位置和 `docs/api/card-proof/face-preview.md` 寫的相同
- `Tests/HomeTests.swift`：不用後端。記著的島民證明的檔設了排除備份、存了再存還是、忘記之後檔不在；檔裡只有島民證明頁上公開的欄位；打開不問後端；往下拉時留記著的第幾張那一張、圖換了版本才拿、拿不到圖時留舊的、後端說沒有或沒有那一張就刪、後端沒回或回的讀不了就留著；做完一次流程時換成新的、停用島民證明時刪掉手機上保存的內容；主畫面的介紹、12 天前、今天、超過 90 天（主要的按鈕換成「更新島民證明」）、提醒沒開、詢問要不要提醒的區塊、沒有島民證明而提醒開著的那一行；分享的字；「放到 Threads 個人檔案上」打開的畫面和它的「完成」；剛做完一次過卡時的三種標題和請持卡人分享的那一句；設定裡和島民證明有關的四行，只在記著一張時出現
- `Tests/ReminderTests.swift`：下次提醒的日子（一個月、三個月、六個月、跨月跨年、同一個星期幾、選日期只管這一次、能選的日子、一週後再提醒、每次過卡重排）和手機上存的東西，不靠系統真的發通知（換成記下被叫做什麼的假通知）；問一次、回答之後不再問；憑證比下次提醒早到期的那一句；關掉提醒後，偏好設定裡只有「問過了」的記號；系統不允許通知時什麼都不存；從通知點進來的主畫面捲到按鈕剛好還看得到，按「一週後再提醒我」之後，換成的那一句完整顯示在畫面上；沒有往下捲時，按了之後畫面不動
- `Tests/CardProofTests.swift`：用假卡片過卡（上面那一節）。這個檔裡有各個測試共用的狀態，以及四種過卡連著做的那一個測試；那個測試的每一段和其他的測試在 `Tests/CardProof/Sections/`，共用的工具在 `Tests/CardProof/Tools/`，這兩個目錄裡的檔寫的是 `CardProofTests` 這個類別的 `extension`，只有 `Tools/RecordingBackends.swift` 不是：它是測試用的兩個後端和它們用的型別，記下 app 過卡之後請求了什麼，並扣住或放慢回應。停用島民證明的那一次，在感應之後讓 `app-backend.ts` 的假內政部發一份新的 G3 清冊、鏡像交給 Worker，再把 Worker 和手機的時鐘撥過 3 分鐘：題目是開始時、下載清冊索引之前拿的，Worker 照樣收第二新那份的樹根（#553）；更換那一次在開始之後過 3 分鐘才感應，感應之前再拿一個題目，那一次感應重做時簽同一個；人太多、停止收過卡那兩段先擋下開始時拿的題目，感應之前才會自己再拿一個；送出後留下島民證明的六次過卡都核對卡片請求。首筆收到送件成功回應後，核對卡頁與卡圖是接下來最先開始的工作，且卡頁回應仍扣住時畫面已能顯示收到的卡圖。首筆的時間只記錄，案例若互等超過 120 秒會列出事件、放行並失敗。後續案例最多扣住回應 8 秒。共至少三次取圖，其中最快一次啟動卡片請求、最快一次收到卡圖後放進畫面，各須小於 500 毫秒，用最短值減少共用 runner 排程對量測的影響（#880、#911）；中斷和錯誤的每一種（上面那張表）：「感應卡片」和多感應的一次各自的卡片離開、沒有感應到、按了取消，送 PIN 時離開和卡片回了不認得的答案都不自動重送，PIN 停多久都不清除（手機的時鐘往回調也一樣），在每一個畫面、面板等卡片、讀憑證、送 PIN 之前、卡片接受 PIN 之後還沒簽、拿題目、檢查清冊、查現況時離開 app，PIN 都馬上清除，之後沒有卡片收到 PIN，也沒有卡片再簽；簽章的 5 分鐘前後（在檢查清冊、「你的帳號」、多感應的面板、「確認」滿 5 分鐘，都中斷並清除；最後半分鐘不開始多感應的一次，這之前貼上來的卡片簽完）、按下確認之後不受影響、卡片接受過的 PIN 改過之後不當作接受過、過卡做到一半離開時面板不出現、PIN 不送，最低版本的四種結果、沒有 NFC
- `Tests/CardChannelTests.swift`：安全通道對 `spec/vectors/card-channel.json` 的每一案：靜態金鑰、卡片識別碼、金鑰資訊、卡片的挑戰、安全通道的金鑰和 EXTERNAL AUTHENTICATE、一連串指令的加密、MAC 和計數器（沒有資料的指令也加一）、一次連線簽兩段的 15 道指令（`sign_two`）、PIN 的區塊、要簽的區塊
- `Tests/NFCCardTests.swift`：`NFCCard` 怎麼收起系統的面板，面板換成記下被叫做什麼的假面板、卡片是模擬的第二代卡片：卡片接上時面板寫「讀取中」，開始簽章時才換成「簽署中，不要移動卡片……」；簽好時不帶錯誤訊息，面板寫可以拿開卡片；卡片接上之後每一種停下來的原因（PIN 不正確、鎖卡、安全通道、第一代、不是同一張、中途離開、其他錯誤）和 Core NFC 回報的中斷，都帶「沒有完成，請看 app 畫面上的說明。」收一次，面板上的每一句從 `card-proof.json` 讀，那一句在 `card-proof.md` 裡；在面板上按「取消」（PIN 送出之前或之後）、等不到卡片、手機不能讀卡時 app 不再收面板；app 自己中斷感應時（簽章的 5 分鐘到了、離開了 app），面板以失敗收起來，PIN 還沒送出的不送，已經送出而卡片還沒回答的回報「不知道卡片收到了沒有」
- `Tests/GpkiCardTests.swift`：`GpkiCard` 對一張模擬的第二代卡片（`Tests/SimulatedGpkiCard.swift`：照卡片的做法解密、檢查 MAC 和它自己的計數器，有 PIN 的錯誤次數和簽章的金鑰）：讀憑證不用 PIN、不建安全通道；簽章用簽章的那一把；PIN 錯兩次是 PIN 不正確、第三次鎖卡；卡片不接受 PIN 時回的是還剩 2 次、還剩 1 次、這一次才鎖住，還是本來就鎖著；一次連線簽兩段時，卡片解出來的每一道指令和 `spec/vectors/card-channel.json` 的 `sign_two` 相同、PIN 只收到一次；卡片在送第二段的簽章指令時、在送 PIN 時中途離開；卡片在第二段要求再驗 PIN 時不重送；同一次連線不送第二次 PIN；送 PIN 的那一道指令，卡片回 `6Cxx`、`61xx` 時不重送、不接著讀；在沒讀過憑證的連線呼叫 `signTwo` 時，什麼都不送；卡片不接受安全通道裡的指令時不送 PIN；卡片收不了的 PIN 不送；卡片的驗證碼不對、金鑰不是 16 個位元組時不送 PIN；第一代的卡片什麼都不讀、不送 PIN；卡片中途離開時知道 PIN 送出了沒有；在每一道指令中斷感應，後面的指令都不送；複製給這一次感應的 PIN，在卡片開始簽之前已經蓋成零
- `Tests/TeachingAnimationTests.swift`：示範的算法對 `spec/vectors/teaching-animation.json` 掛上去和感應位置的每一案（兩個平台都有），時間表讀 `design/motion/hang.json`、`sense.json`：數字差在檔案寫的 `tolerance` 以內，其餘逐字相同；時間表沒有的平台不收；任何一刻的狀態和先前問過哪一刻無關；iPhone 的感應位置三輪後停住，卡片留在手機背面的上方、沒有紅圈
- `Tests/ThemeTests.swift`：`App/Theme.swift` 的每一個數值和 `design/tokens.json` 同名的那一個相同；標題的字型是 `--font-display` 的第一個，而且就是包進 app 的那一份
- `Tests/ScreensTests.swift`：不用後端，拿 `design/copy/card-proof.md` 的例子（`@alice`、`7K2Q9FM4XD`、2026-11-16、王小明）做出第一次宣告的每一個畫面（「選一張卡面」除外，它在 `FacesTests`），和已經宣告 `@alice` 的卡片的簽署、第 4、5 步（更新、換卡面、目前宣告的帳號、改成別的帳號、停用島民證明，和換了新的自然人憑證的兩個畫面）：每一句都在文字檔裡、沒有「了解更多」；簽署和確認的框在 375 點寬、長的帳號、放大的字體時，帳號沒有被截斷；「感應卡片」和簽署按下之前、感應中、停下來之後各有什麼，卡片簽好之後沒有按鈕；停在每一項時的原因和按鈕；兩顆按鈕在半寬放得下一行時並排、往下走的在右，放不下或三顆時上下排（`SideBySide`）；主畫面（介紹、有島民證明、超過三個月）、簽署的畫面、第 4 步的每一種（沒有宣告、曾停用島民證明、已經有宣告、改成別的帳號和它依次數換掉的那一句、不能再更換、今天已經到了一天的上限和它的「重新放上連結」、沒有可以掛的帳號時只有「回到開頭」、卡片在 app 不認得的平台上有帳號）、第 5 步的每一種逐句照文字檔；選間隔和時刻、設定、從通知點進來的主畫面，每一句照 `design/copy/app.md`；系統不允許通知時選間隔的畫面留著並說為什麼；設定打開的網址；按鈕到另一頁時 `Screen.page` 不同（第一次宣告的主畫面到「放到 Threads 個人檔案」、第 4 步的三頁、今天已經到了一天的上限的第 4 步和它的「重新放上連結」），打字、出錯、複製連結、卡片簽章中留在同一頁；每一個畫面的按鈕字都不重複（按鈕照字認）；照 app 畫的樣子拍成 390 點寬的整頁截圖，連同啟動畫面和提醒的畫面寫到 `web/test-output/app/screens-ios/`，檔名就是 `design/screens/` 裡對應的那一張（下面「截圖」）
- `Tests/OneTapTests.swift`：感應前後的檢查，不用後端，憑證和清冊用 `spec/vectors/device-checks.json` 的：憑證沒有通過的每一種原因，卡片感應了一次、沒有收到 PIN、沒有簽章，也沒有再送出請求，停在「檢查卡片」；卡片在清冊上、拿不到清冊的索引或檔案，停在「確認這張卡片沒有被停用」，卡片已經簽好兩段，PIN 和簽章都清除，沒有送出 `card-state`；檢查清冊時滿 5 分鐘，回到主畫面，同樣沒有送出
- `Tests/PausedTests.swift`：停止收過卡（#394），對著假後端（`config` 說不說 `paused`，`challenges`、`records` 回 `paused`）：主畫面在「取得我的島民證明」的位置寫 `before.paused`，回到 app 時再問一次；開始時帶記號的 `config` 沒有回應、接著那一份說停止的，留在主畫面，不問 PIN；感應之前（拿題目時）和第 5 步（送出時）的 `stops.paused` 只給「回到開頭」，不給「再試一次」；說了 `paused` 的 config 下一次過卡開始時再問；主畫面每次打開（和回到 app 時）都再問一次 `config`，用來在讀卡之前說停止收過卡
- `Tests/CountsTests.swift`：不用後端。過卡裝置編號在台灣的日期滿 31 天才換、讀不懂的值換掉；一筆使用統計帶什麼不帶什麼、版本和型號不合格式的拿掉；每一步只送一次、停下來之後不再送、伺服器的代碼表上沒有的送 `server_other`；`CardProofFlow.Stop` 的每一種都有表上的原因（核心組得出 iOS 的內文才算）；完成之後的兩個動作只在 `done` 之後、停下來之後不送，送出的欄位和 `spec/vectors/counts.json` 裡 iOS 的那幾案相同；送出的內文帶過卡裝置編號；手機型號是系統的代碼。`Tests/CardProofTests.swift` 用假卡片過完七次卡之後，核對這幾次送出的每一筆使用統計：都是 iOS 的、只有表上的欄位、沒有帳號和 PIN；過完卡的七次各送了每一步一次和三個計時、沒有 stop，步驟的順序照感應的順序（先感應再輸入 PIN 的，和在簽署時才感應的）；停止收過卡送了 `server_paused`、換卡送了 `other_card`；第一次過完卡，在「放到 Threads 個人檔案」按「複製連結」送一筆，帶那一次的嘗試編號；主畫面的「用其他 app 分享」按一次送一筆，和過卡無關，不帶編號或裝置資料；「分享到 Threads」和從主畫面打開教學時的「複製連結」不送；每一次送出都帶著使用統計的過卡裝置編號。使用統計也照樣送到本機的 Worker
- `Tests/BusyTests.swift`：人太多（ADR-0026，#420），不用後端：按「取得我的島民證明」時送的是 `GET /api/v1/config?start`，其他時候不帶記號；`429`、`503` `busy` 算人太多，`503` 別的代碼不算（對著本機的假後端，`NWListener`）。開始的那一次被擋時停在主畫面，`before.busy` 在按鈕正上方，卡片沒有被感應；有回應時，第一個畫面不等別的：不再問 `config`，題目還在路上也出現，感應之前才等它；按「重新輸入 PIN 碼」時不帶記號的 `config` 被擋，用開始時拿到的那一份，照樣往下；開始的那一次沒有回答時沒有可以用的，留在主畫面寫 `before.busy`。感應之前拿題目被擋時寫 `stops.too_many`，按鈕是「上一步」「再試一次」；查現況被擋時按鈕是「上一步」「再試一次」；第 5 步送出被擋時停在那一項，寫 `stops.too_many`（不是「送出失敗」那一句），按鈕是「再試一次」和「取消」
- `Tests/SubmitAnswerTests.swift`：對著本機只答一次的假後端（Network 框架的 `NWListener`）送出：201 的內文中途斷線或超過 1 MiB 時，`HTTPBackend.submit` 給沒有位元組、不是 `network`，交給核心讀是「什麼都沒說」（完成畫面只說記下了，#264）；剛好 1 MiB 照收、`503` 照舊是那個代碼
- `Tests/CardProof/Sections/CardProofTests+ConfirmSubmission.swift`：不用後端。送出沒有收到回應、再送被回 `challenge_used` 時查現況（#2049），取得、更新、停用各跑一次：後端寫入後才斷線、再送時現況一致、現況不一致、現況讀不到
- `Tests/ChallengeAgainTests.swift`：對著本機一個照順序回應的假後端（`NWListener`）拿題目（#404）：第一次讀完請求就關連線、第二次才回 → 拿到題目，送了兩次；兩次都不回 → `network`，只送兩次；有回應（429）或回應的內文中途斷掉 → 不重送；等回應的工作被取消 → 不重送；`records`、`card-state` 沒有回應時只送一次
- `Tests/UserAgentTests.swift`：對著本機記下每個請求標頭的假後端，把 `Backend` 的六種請求各送一次，另外讓第一次拿題目的請求沒有回應、看用另一個 session 送的第二次（#404）：每一個的 `User-Agent` 都是 `iamreal`、`Accept-Language` 都是 `zh-TW`，標頭裡沒有 app 的名稱、CFNetwork、Darwin；系統另外加的標頭只有 `Host`、`Accept`、`Accept-Encoding`、`Connection`、`Content-Type`、`Content-Length`，前三個固定的值照模擬器上量到的比（#444；改之前量到的是 `User-Agent: IamrealApp/1 CFNetwork/3860.100.1 Darwin/27.2.0`、`Accept-Language: zh-TW,zh-Hant;q=0.9`）
- `Tests/RouteTests.swift`：不用後端。每一種來意走哪幾個畫面、每一個畫面是第幾步共幾步；卡片有沒有帳號、這次改了什麼之後總數怎麼變
- `Tests/DoneScreenTests.swift`：送出後後端的回應和送出之後的畫面。`spec/vectors/records-response.json` 的每一案由核心讀（`idc_records_response`），app 拿到的和標準答案相同。「放到 Threads 個人檔案」：第一次宣告逐字照 `design/copy/card-proof.md`（「app」那一節），「複製連結」和「打開 Threads」在同一列、在示範上面，示範下面那一行每一段的字，示範右下角的小字播的時候寫「停止播放」、其餘寫「再看一次」，示範裡的帳號和網址是這張卡片的、畫面上的每一句都在 `card-proof.md`「示範」的清單裡；已複製；換了新卡時多一句請持卡人換掉舊的連結。送出之後少見的情況，各有自己的畫面或寫在主畫面：讀不出每個平台記成什麼、別的卡片也宣告了同一個帳號、和確認時不同的每一種（後端是誠實的時候用假卡片過卡遇不到，所以在這裡測）。後端記錄的結果，哪些算有改、哪些算沒變、哪些算停用島民證明。主畫面分享的那一句：順序號碼的寫法、沒有順序號碼時、網址帶不帶版本號。停用島民證明之後主畫面最上面的兩行，以及後端記錄的內容和確認時畫面說的內容不同時，中間多出來的那個畫面。時刻的寫法
- `check-app-test.sh`：`check-app.sh` 讓建好的 app 通過，並擋下每一份改過的副本
- `check-archive-test.sh`：`check-archive.sh` 讓 `archive.sh` 做的 archive 通過，並擋下每一份改過的副本（[上傳到 TestFlight](upload-to-testflight.md)）

### 截圖

`Tests/ScreensTests.swift` 拍的截圖，檔名就是 `design/screens/` 裡 app 共用的那幾張（主畫面的 `app-home-intro-phone.png`、`app-home-phone.png`、`app-home-ask-phone.png`、`app-home-finished-phone.png`、`app-home-stale-phone.png`；過卡的 `card-proof-app-3-pin-phone.png`、`-4-accounts`、`-5-confirm`、`-5-progress`、`-6-hang`、`app-splash-phone.png`；提醒的 `app-reminder-2-schedule-phone.png`、`app-reminder-2-schedule-on-phone.png`、`-4-from-notification`、`app-settings-phone.png`。`app-reminder-3-notification-phone.png` 是系統的通知的示意，不拍）。`design/screens/` 的每一張是哪一個 app 的，寫在那裡的 README「版本」。「實作版（iOS）」的不在版控裡：GitHub Actions 把 `web/test-output/app/screens-ios/` 整個放成 artifact `screens-ios`；在自己的電腦上，`pnpm screens ios`（在 `web/`）跑這個測試，再把那幾張複製過去。更新、改成別的帳號、停用島民證明、換卡面和換了新卡的畫面也拍，列在同一張表。簽署、確認、填帳號的畫面另外在 375 點寬各拍兩張（短的和 30 個字的帳號）到 `framed/`；把模擬器的字體調大再跑一次，看放大時的樣子（`xcrun simctl ui <識別碼> content_size accessibility-large`，跑完調回 `large`）。示範另外畫幾個時間點（第一格、按下「複製連結」、四個 Threads 的示意畫面各自被按的那一刻、貼上、最後一格，和帳號有 30 個字時的三張）到 `web/test-output/app/screens-ios/demo/`，感應位置的示範也畫（手機、卡片進來、貼好、紅圈、離開、停住）；`xcodebuild test` 前面加 `TEST_RUNNER_IAMREAL_DEMO_FRAMES=hang` 或 `=sense` 時那一段改成每十五分之一秒一格，可以接成影片。「感應卡片」的那一張只有 iPhone 的，檔名是 `card-proof-app-2-read-iphone-phone.png`，用的是這裡拍的（#174）。感應中的那一張（`card-proof-app-2-reading-iphone-phone.png`）蓋著系統的面板，這裡拍不到，留著定稿。

## 證明的遮罩

依上面的「在模擬器產生兩代證明」建好測試，然後在程式庫根目錄執行。

```sh
node ios/test-proof-randomness.mjs 'platform=iOS Simulator,name=iPhone 17'
```

測試每份電路各重啟兩次測試用 app，使用同一份假憑證、簽章和清冊。它涵蓋模擬器連結的原生函式庫，實機的 `arm64-ios` 函式庫是另一份建置。
