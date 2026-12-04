# .github/full-flow/：合併後在 `main` 上跑兩個 app 的完整過卡流程（#837）

**這個目錄讓人檢查的事：上傳給測試者的 app，是兩個 app 的完整過卡流程都通過的那個提交建出來的；這個結果由誰寫、寫在哪裡、怎麼重跑。**

兩個 app 的完整過卡流程是這兩套測試，都由 `web/test/app-backend.ts` 啟動本機的後端：

- Android：`android/test/card-proof.ts`（[`android/README.md`「模擬器上過一次卡」](../../android/README.md#模擬器上過一次卡)）
- iOS：`CardProofTests`（[`ios/README.md`「用假卡片過卡」](../../ios/README.md#用假卡片過卡)）

它們需要模擬器、本機的後端和原生的 `bb`。合併之後，兩套都在 `main` 上跑：

1. Android 的測試在 GitHub 上跑：`main` 每次合併之後，工作流程 [`android-flow`](../workflows/android-flow.yml) 跑一次（#911，[`../README.md`「Android 的完整過卡流程」](../README.md#android-的完整過卡流程911)）
2. iOS 的測試在維護者的電腦上跑：電腦每小時執行一次 [`full-flow.ts`](full-flow.ts)，在最新的 `main` 上跑這一套，再讀同一個提交在 GitHub 上的 Android 結果
3. 兩套測試都通過時，電腦把那個提交的 commit status `full-flow` 寫成 `success`；有一套失敗就寫成 `failure`。Android 沒有結果時不寫 `success`（下面「Android 的結果怎麼讀」）。只有維護者的電腦寫這個 status；`android-flow` 的權杖只能讀
4. 失敗時，在這個程式庫開一張標籤是 `full-flow` 的 issue
5. 上傳 app 的四個工作流程在建置之前檢查要上傳的提交：`full-flow` 不是 `success` 就停（[`../workflows/full-flow-commit.sh`](../workflows/full-flow-commit.sh)，[`../README.md`「上傳的提交要有 `full-flow`」](../README.md#上傳的提交要有-full-flow837)）

GitHub 上的 Android 測試不能用時，執行腳本時加上 `--local-android`，兩套測試都在維護者的電腦上跑（下面「退回全部在電腦上跑」）。

動到過卡核心的 PR 在合併之前也要跑過這兩套測試，路徑列在 `CONTRIBUTING.md`「完成的定義」。

這支腳本不是 GitHub 的 self-hosted runner。這個程式庫是公開的，而 GitHub 建議 self-hosted runner 只用在私有的程式庫：公開程式庫的 fork 可以開一個 PR，讓工作流程在那台機器上執行它的程式（[Adding self-hosted runners](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners) 開頭的警告）。排程只取出已經合併到 `main` 的提交，腳本也只跑在 `origin/main` 歷史裡的提交。

## 怎麼看結果

```sh
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, description, target_url, created_at}'
gh issue list --repo iamreal-tw/iamreal --label full-flow --state all
```

在 GitHub 上，`main` 的提交列表裡，跑過測試的提交旁邊有一個勾或叉，點開有 `full-flow` 那一行。`main` 連續合併幾個 PR 時，腳本只跑它啟動時最新的那一個提交；GitHub 上排隊的 Android 測試，也只留最後排進來的一次。所以中間的提交通常沒有 `full-flow`。

- **`success`**：兩套測試都通過，連結指向這份 README
- **`failure`**：連結指向那張 issue。issue 寫出是哪個提交、哪一步失敗、上一次成功的提交、從那之後進 `main` 的 PR，和 log 的位置：在維護者的電腦上跑的步驟，寫 log 在那台電腦上的路徑；在 GitHub 上跑的 Android 測試，附上那一次執行的連結。log 的內容和截圖不貼到 issue 上
- **沒有 `full-flow`**：這個提交還沒有跑過測試、腳本啟動時 `main` 已經有更新的提交、Android 在 GitHub 上沒有結果而 iOS 沒有失敗、腳本在開始之前就停了，或那一次是用 `--dry-run` 跑的

已經有一張腳本開的 issue 還開著時，之後的失敗寫成那張 issue 的留言，不另外開一張；同一個提交、同樣的步驟再失敗一次，不再留言。之後有一次成功，腳本留言寫出成功的提交，並關閉那張 issue。別人自己加上 `full-flow` 標籤的 issue，腳本不留言也不關閉。

## 步驟

腳本依序跑這幾步，在電腦上跑的每一步，輸出寫到 log 目錄裡自己的檔（`<log 目錄>/<提交>/<步驟>.log`）。`android-setup` 和 `android` 只有加了 `--local-android` 才在電腦上跑；沒有加的時候，`android` 是最後一步，內容是等 GitHub 上的結果，沒有 log 檔，等的經過印在腳本的輸出：

| 步驟 | 指令 | 前一步 |
|---|---|---|
| `install` | 根目錄的 `pnpm install --frozen-lockfile` | |
| `android-setup`（`--local-android`） | `device-core/` 的 `rustup target add aarch64-linux-android x86_64-linux-android`、`./fetch-crs.sh` | `install` |
| `android`（`--local-android`） | `web/` 的 `node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw -- node --experimental-strip-types ../android/test/card-proof.ts`（測試自己建置 `fake` 的安裝檔） | `android-setup` |
| `ios-setup` | `device-core/` 的 `rustup target add aarch64-apple-ios-sim`，`ios/` 的 `./build-core.sh simulator` | `install` |
| `ios` | `web/` 的 `node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw -- xcodebuild test …`（`ios/` 的全部測試，包括 `CardProofTests`） | `ios-setup` |
| `android`（沒有加 `--local-android`） | 讀 `android-flow` 在同一個提交的結果，最多等 120 分鐘 | |

前一步沒有通過的步驟不跑。兩個 app 互不等待：Android 失敗時 iOS 照樣跑，所以一次執行就知道兩個 app 各自的結果。在電腦上跑的步驟超過時間上限（預設 180 分鐘，等鎖的時間也算）時，腳本停止它和它啟動的行程，算失敗。等 GitHub 的結果超過 120 分鐘是沒有結果，不算失敗。

腳本開始之前檢查三件事，任何一件不成立就停，不寫 status：

- 取出的提交在 `origin/main` 的歷史裡
- 版控裡的檔案沒有被改過
- 沒有另一次執行正在跑（log 目錄的 `running.pid`）

測試跑完之後，取出的提交和開始時不同的話，腳本也不寫 status。

### Android 的結果怎麼讀

腳本用 GitHub 的 API 查 `android-flow.yml` 的執行紀錄（[List workflow runs for a workflow](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)）。回答裡的每一筆再核對一次，下列條件全部成立才採用：

- 工作流程檔是 `.github/workflows/android-flow.yml`
- 由推到 `main` 觸發（`push`），在這個程式庫裡，不是 fork
- 跑的就是這個提交

PR 或別的分支上的執行，名稱相同也不算。符合的不只一筆時看最新的一筆；重跑過的執行，看最後一次的結論。

| GitHub 上的情況 | 腳本怎麼做 |
|---|---|
| 結論是 `success` | 算通過 |
| 結論是 `failure`、`timed_out`、`startup_failure` | 算失敗：寫 `failure`，開 issue |
| 還沒有這一筆、還在排隊或還在跑、API 不回答 | 每分鐘再問一次，最多 120 分鐘；還是沒有就當成沒有結果 |
| 結論是 `cancelled` 或其他（等著的時候被更新的提交取代，就是 `cancelled`） | 沒有結果 |

沒有結果時，iOS 通過也不寫 status；iOS 失敗就照樣寫 `failure`。下一次排程時，最新的提交如果還沒有 `full-flow`，腳本會從頭再跑。例外是那個提交在 GitHub 上的結論已經是 `cancelled` 或其他（上表最後一列）：腳本什麼都不跑，連 iOS 的測試也不跑，也不開 issue，加了 `--force` 也一樣。`main` 最新的提交停在這種情況時（例如有人手動取消了那次執行、整個工作超過 90 分鐘，或重跑一次比較舊的執行，把它從排隊中擠掉），要在 GitHub 上重跑最新提交的那次執行，或用 `--local-android`，它才會有 `full-flow`。

取出的提交已經有 `full-flow` 時，腳本什麼都不跑；`--force` 會再跑一次，寫一筆新的 status；舊的那一筆還在，讀的時候以最新的一筆為準。

## 怎麼安裝

這台電腦要有 iOS 的測試需要的工具（`ios/README.md`：Xcode、rustup、Node 22、pnpm、Go、`bb` 6.0.0），和登入了維護者帳號的 [`gh`](https://cli.github.com/)：讀 Android 的結果、寫 commit status 和開 issue，用的都是 `gh` 的權杖。要能退回全部在電腦上跑，還要有 Android 的測試需要的工具（`android/README.md`：JDK 17、Android SDK、一個 AVD）；平常用不到，先裝好才來得及用。

1. 另外 clone 一份程式庫給排程用，不和開發用的工作目錄共用：排程每次啟動時會把它切到 `origin/main`（[`run.sh`](run.sh)：有一次執行正在跑時什麼都不做，否則 `git fetch`、`git checkout --detach origin/main`，再執行 `full-flow.ts`；`full-flow.ts` 自己不切換提交）

   ```sh
   git clone https://github.com/iamreal-tw/iamreal.git ~/iamreal-full-flow
   ```

2. 建立 issue 用的標籤（只要一次）

   ```sh
   gh label create full-flow --repo iamreal-tw/iamreal --description "合併後的完整流程測試失敗"
   ```

3. 為排程準備專用的模擬器，其他工作目錄的測試才不會和它用到同一台（[`android/README.md`「模擬器」](../../android/README.md#模擬器)）。iOS 的模擬器由 `xcodebuild` 啟動；Android 的 AVD 只有 `--local-android` 用到，由腳本在 `android` 那一步之前啟動、之後關閉

4. 把下面的內容存成 `~/Library/LaunchAgents/tw.iamreal.full-flow.plist`，路徑和環境變數換成這台電腦的。launchd 不讀 shell 的設定檔，`PATH` 要寫全：`git`、`gh`、`node`、`pnpm`、`go`、`rustup`、`cargo`、`xcodebuild` 都要找得到

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0">
   <dict>
     <key>Label</key><string>tw.iamreal.full-flow</string>
     <key>ProgramArguments</key>
     <array>
       <string>/bin/bash</string>
       <string>/Users/你的帳號/iamreal-full-flow/.github/full-flow/run.sh</string>
     </array>
     <key>StartInterval</key><integer>3600</integer>
     <key>EnvironmentVariables</key>
     <dict>
       <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
       <key>IAMREAL_BB</key><string>/path/to/bb</string>
       <key>ANDROID_HOME</key><string>/path/to/android-sdk</string>
       <key>JAVA_HOME</key><string>/path/to/jdk-17</string>
       <key>ANDROID_SERIAL</key><string>emulator-5580</string>
       <key>IAMREAL_FULL_FLOW_AVD</key><string>iamreal-api29-full-flow</string>
       <key>IAMREAL_FULL_FLOW_IOS_DESTINATION</key><string>id=模擬器的識別碼</string>
     </dict>
     <key>StandardOutPath</key><string>/tmp/iamreal-full-flow.out</string>
     <key>StandardErrorPath</key><string>/tmp/iamreal-full-flow.out</string>
   </dict>
   </plist>
   ```

5. 載入

   ```sh
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/tw.iamreal.full-flow.plist
   ```

launchd 每 3600 秒啟動一次 `run.sh`（`StartInterval`）。上一次執行還在跑時，`run.sh` 什麼都不做就結束。

環境變數：

| 變數 | 意思 |
|---|---|
| `IAMREAL_BB` | `bb` 6.0.0 的路徑（`verifier/README.md`）。必填，腳本開始之前就檢查這個檔在不在：指到這份 clone 的 `node_modules` 裡的那一份時，先在 clone 裡執行一次 `pnpm install --frozen-lockfile` |
| `ANDROID_HOME`、`JAVA_HOME` | 只有加了 `--local-android` 才會用到，下面的 `ANDROID_SERIAL`、`IAMREAL_FULL_FLOW_AVD` 也一樣。值和建置 `android/` 時相同 |
| `ANDROID_SERIAL` | Android 的測試用的模擬器，`emulator-<埠>`，測試只對這一台下指令（[`android/README.md`「模擬器」](../../android/README.md#模擬器)的第二台做法） |
| `IAMREAL_FULL_FLOW_AVD` | 沒有設定時，`android` 那一步用已經開著的模擬器。設定之後，`ANDROID_SERIAL` 的模擬器如果沒有開著，腳本就在那個埠啟動這個 AVD（`-skin 1080x2280 -timezone Asia/Taipei -no-window -no-audio`；測試不用聲音，不帶 `-no-audio` 時模擬器開機要等 Mac 的音訊，音訊沒有回應就開不起來，[#873](https://github.com/iamreal-tw/iamreal/issues/873)），測試結束後關閉；已經開著就直接用，結束後不關 |
| `IAMREAL_FULL_FLOW_IOS_DESTINATION` | `xcodebuild` 的 `-destination`，預設 `platform=iOS Simulator,name=iPhone 17` |
| `IAMREAL_FULL_FLOW_LOCK` | 一道指令和它的參數，用空白分開，加在每一步的指令前面。這台電腦上的重型測試用同一把鎖輪流跑時，把取得鎖的指令寫在這裡 |
| `IAMREAL_FULL_FLOW_LOGS` | log 目錄，預設 `~/Library/Logs/iamreal-full-flow` |
| `IAMREAL_FULL_FLOW_STEP_MINUTES` | 在電腦上跑的一個步驟的時間上限，預設 180 |

## 怎麼手動跑

在排程用的那一份 clone 裡執行，環境變數和 plist 裡的設定相同：

```sh
~/iamreal-full-flow/.github/full-flow/run.sh            # 切到最新的 main；這個提交還沒有 full-flow 才跑
~/iamreal-full-flow/.github/full-flow/run.sh --force    # 已經有也再跑一次
~/iamreal-full-flow/.github/full-flow/run.sh --dry-run  # 照樣跑測試，不寫到 GitHub，只印出原本會寫的內容
~/iamreal-full-flow/.github/full-flow/run.sh --local-android  # Android 也在電腦上跑，不看 GitHub 上的結果
```

不等下一個小時、要馬上啟動排程的工作時，執行 `launchctl kickstart gui/$(id -u)/tw.iamreal.full-flow`。

結束碼：通過或不必跑是 0，有步驟失敗是 1，開始之前就停是 2，Android 沒有結果、所以沒有寫 status 是 3。

Android 在 GitHub 上失敗，查過不是 app 或測試的問題時：先確認 `main` 沒有別的 `android-flow` 在排隊（重跑會把它擠掉），再到那次執行的頁面按「Re-run jobs」。跑完之後在電腦上執行 `run.sh --force`：iOS 的測試會再跑一次，再讀 Android 最後一次的結論，兩套都通過才寫 `success`。這時 `main` 如果已經有更新的提交，`run.sh` 切到的是那一個，不是原來的提交。

## 退回全部在電腦上跑

GitHub Actions 故障，或 `android-flow` 暫時不能用時，用 `--local-android`：兩套測試都在維護者的電腦上跑，和 #911 之前相同，不看 GitHub 上的 Android 結果。寫 `success` 的條件一樣，兩套都要通過。

- **跑一次**：`run.sh --local-android`；那個提交已經有 `failure` 時，再加 `--force`。印出「a run is going on」就結束時，是排程的那一次還在跑，或還在等 GitHub 的結果（最多等 120 分鐘）。輸出的最後一行是 `android, on GitHub: waiting` 開頭時，它只是在等：照「怎麼停用」執行 `launchctl bootout` 停掉它，再跑一次，跑完再照「怎麼安裝」第 5 步載入。測試還在跑時，等那一步跑完再停：`bootout` 不會停掉正在跑的測試，它會和新的一次同時寫同一個目錄（下面「限制」）
- **排程也改成這樣**：在 plist 的 `ProgramArguments` 裡，`run.sh` 那一行的下面加一行 `<string>--local-android</string>`，在沒有測試正在跑的時候執行「怎麼停用」的 `launchctl bootout`，再照「怎麼安裝」第 5 步載入。要改回來時，刪除那一行，再停用、載入一次

`--local-android` 會用到 `ANDROID_HOME`、`JAVA_HOME`、`ANDROID_SERIAL`、`IAMREAL_FULL_FLOW_AVD`，所以平常就把這四個環境變數留在 plist 裡。

## 怎麼停用

```sh
launchctl bootout gui/$(id -u)/tw.iamreal.full-flow
rm ~/Library/LaunchAgents/tw.iamreal.full-flow.plist
```

停用之後，GitHub 上的 `android-flow` 照樣會跑，但是電腦不再定時寫 status：新的提交不會有 `full-flow`，四個上傳的工作流程都會在第一個工作停下。要上傳，先手動跑一次。

## 腳本寫到 GitHub 的內容

- 一筆 commit status：`success` 或 `failure`、一句說明、一個連結
- 失敗時一張 issue 或一則留言：提交的編號、失敗的步驟（名稱、說明和結束碼；Android 在 GitHub 上失敗時是結論和那次執行的連結）、還沒有結果的步驟、因為前一步失敗而沒有跑的步驟、上一次成功的提交（往前 30 個提交都沒有成功時，寫明沒有）、從那之後進 `main` 的 PR 編號（不是 PR 合併的提交寫提交編號和標題）、log 在這台電腦上的路徑（在家目錄底下時，家目錄寫成 `~`），和結尾一行給腳本辨認同一個失敗的 HTML 註解（提交編號和失敗的步驟名稱）。issue 的標題是失敗的步驟和提交編號的開頭，標籤是 `full-flow` 和 `needs-triage`
- 成功時，在開著的那張 issue 留言並關閉它

log 的內容、截圖、環境變數都不寫到 GitHub。

## 限制

- 有這個程式庫寫入權限的帳號都能寫 commit status（「Users with push access in a repository can create commit statuses for a given SHA」，[Create a commit status](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status)）。這個檢查防的是把沒有跑過完整流程的提交上傳給測試者，不防有寫入權限的人自己寫一筆 `success`
- 維護者的電腦沒有開機、或排程停用時，`main` 的提交不會有結果
- 中途停止腳本（`kill`）時，正在跑的那一步和腳本啟動的模擬器不會跟著停，要另外停止；這一次不會寫 status，下一次排程重跑同一個提交
- 腳本只記錄哪一步失敗。失敗的原因要讀 log：在維護者的電腦上跑的步驟，log 在那台電腦上；在 GitHub 上跑的 Android 測試，log 在那次執行的頁面。安裝工具或下載模擬器失敗，GitHub 上的結論也是 `failure`，一樣會開 issue
- `main` 在一個小時裡合併好幾次時，腳本啟動時最新的提交可能還沒輪到跑 Android 就被取代。那一次如果 iOS 沒有失敗，就不寫 status；合併停下來、最新提交的 Android 跑完之後，才會有結果
- GitHub 上的 Android 測試，用的是那個提交自己的 `android-flow.yml`。改動那個檔的 PR 要逐行看（`CONTRIBUTING.md`「部署會執行到的東西」）

## 測試

`worker/test/full-flow.test.ts`：步驟換成小的 shell 指令，GitHub 換成一個照 REST API 回答的替身，在測試當場建的 git 程式庫裡跑。核對成功時只寫一筆 status；失敗時 issue 的全文；同一個失敗不重複開、之後的失敗寫成留言、成功時關閉；`--dry-run` 不寫任何東西；超過時間的步驟被停止；Android 在 GitHub 上的結果怎麼讀（通過、失敗、還在跑、取消、API 不回答，和 PR、別的分支、別的提交、別的檔、fork 的同名執行都不算）；鎖的指令加在每一步前面；模擬器在 `android` 那一步前後啟動和關閉；提交不在 `main` 的歷史裡、檔案被改過、另一次執行正在跑時不跑。同一個檔也測 `run.sh`：有一次執行正在跑時不切換提交、不啟動；否則切到 `origin/main`，帶著參數啟動 `full-flow.ts`。`worker/test/full-flow-commit.test.ts` 測上傳之前的檢查。兩個都包含在 `worker/` 的 `pnpm test` 裡。
