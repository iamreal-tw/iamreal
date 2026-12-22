# .github/full-flow/：合併後在 `main` 上跑兩個 app 的完整過卡流程（#837）

**這個目錄讓人檢查的事：上傳給測試者的 app，是兩個 app 的完整過卡流程都通過的那個提交建出來的；這個結果由誰寫、寫在哪裡、怎麼重跑。**

兩個 app 的完整過卡流程是這兩套測試，都由 `web/test/app-backend.ts` 啟動本機的後端：

- Android：`android/test/card-proof.ts`（[`android/README.md`「模擬器上過一次卡」](../../android/docs/build.md#模擬器上過一次卡)）
- iOS：`CardProofTests`（[`ios/README.md`「用假卡片過卡」](../../ios/docs/build-and-test.md#用假卡片過卡)）

## 什麼時候可以上傳

**上傳前要等同一個提交 S 的正式驗證成功，約 30 分鐘，另計排隊時間。** [主線完整驗證](../workflows/checks-verified-main.yml)在同一輪跑五項檢查，包含 [Android 完整過卡](../docs/android-flow.md)。任何一項未通過，單跑 Android 成功也不能上傳。

維護者的電腦每小時執行一次 [`full-flow.ts`](full-flow.ts)，取當時最新的 `main`，在本機跑 iOS 過卡。這段時間可以和正式驗證重疊。兩邊都通過才寫入 S 的 `full-flow` 成功狀態。四個上傳流程在建置前就[檢查這筆狀態](../docs/full-flow.md)，過早觸發會停下。等狀態出現後要重新觸發。若 `main` 已前進，測試版要等新的提交也取得資格。

動到過卡核心的 PR 在合併之前也要跑過這兩套測試，路徑列在 `CONTRIBUTING.md`「完成的定義」。

這支腳本不是 GitHub 的 self-hosted runner。這個程式庫是公開的，而 GitHub 建議 self-hosted runner 只用在私有的程式庫：公開程式庫的 fork 可以開一個 PR，讓工作流程在那台機器上執行它的程式（[Adding self-hosted runners](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners) 開頭的警告）。排程只取出已經合併到 `main` 的提交，腳本也只跑在 `origin/main` 歷史裡的提交。

## 怎麼看結果

```sh
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, description, target_url, created_at}'
gh issue list --repo iamreal-tw/iamreal --label full-flow --state all
```

- **成功**的連結指向正式成功輪次的第一次嘗試。過去指向這份 README 的成功狀態不能供上傳使用。
- **失敗**的連結指向問題單。本機步驟附上 log 位置，正式驗證失敗則附上執行連結。
- **`error`** 表示既有成功在複查時無法確認，暫停上傳。下次排程會重測。
- **沒有狀態**時，先查看該提交的正式驗證與排程輸出。排程只測啟動時最新的提交，連續合併時可能跳過中間的版本。

已經有一張腳本開的 issue 還開著時，之後的失敗寫成那張 issue 的留言，不另外開一張；同一個提交、同樣的步驟再失敗一次，不再留言。之後有一次成功，腳本留言寫出成功的提交，並關閉那張 issue。別人自己加上 `full-flow` 標籤的 issue，腳本不留言也不關閉。

## 步驟

每個本機步驟的輸出存到 `<log 目錄>/<提交>/<步驟>.log`。只有本機診斷才跑 `android-setup` 和 `android`。

| 步驟 | 指令 | 前一步 |
|---|---|---|
| `install` | 根目錄的 `pnpm install --frozen-lockfile` | |
| `android-setup`（`--local-android`） | 安裝 Rust target、準備 Android 的電路與金鑰、建置 `iamreal-crl-root` 和 `spartan-verify` | `install` |
| `android`（`--local-android`） | `web/` 的 `node --experimental-strip-types ../android/test/flow.ts`（測試的八份一份接一份，測試自己建置 `fake` 的安裝檔） | `android-setup` |
| `ios-setup` | `device-core/` 的 `rustup target add aarch64-apple-ios-sim`，`ios/` 的 `./build-core.sh simulator`，再編本機的建樹與驗證指令 | `install` |
| `ios` | `web/` 的 `node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw -- xcodebuild test …`（`ios/` 的全部測試，包括 `CardProofTests`） | `ios-setup` |
| `verified`（一般排程） | 查 S 的正式驗證結果 | 本機步驟全部通過 |

前一步失敗就略過相依步驟。每個本機步驟預設上限 180 分鐘，含等鎖時間。超時會停止該步驟和子行程，記為失敗。

腳本開始之前檢查三件事，任何一件不成立就停，不寫 status：

- 取出的提交在 `origin/main` 的歷史裡
- 版控裡的檔案沒有被改過
- 沒有另一次執行正在跑（log 目錄的 `running.pid`）

測試跑完之後，取出的提交和開始時不同的話，腳本也不寫 status。

### 如何確認同版

[`verified-commit.sh exact`](../workflows/verified-commit.sh) 的 `main` 與 `sha` 都固定為啟動時的 S。由[共用查證端](../docs/verified-checklist.md)核對正式入口、啟用界線、第一父系、輪次與完成步驟。App 不另查原生推送，也不換成最近成功的其他提交。

| 查證結果 | 排程處理 |
| --- | --- |
| 同版正式成功 | 把唯一來源的連結寫入 `full-flow` 成功狀態 |
| 正式驗證失敗 | 寫入失敗狀態，開問題單或在已開的問題單留言 |
| 仍在執行 | 每分鐘查一次，最多等約 120 分鐘 |
| 等待逾時、取消、查無紀錄、未啟用、資料不完整或查詢失敗 | 沒有既有成功就不寫狀態。已有成功則改寫 `error` |

本機 iOS 失敗就記為失敗。已有成功時，排程只多查一次 `exact`。同一輪仍有效就省略本機重測。若同一提交被誤觸再驗、資料不全或查詢失敗，排程用同一個 `full-flow` 的 `error` 蓋過舊成功，下次排程再跑。既有狀態可用 `--force` 重測，仍須通過相同查證。舊版成功狀態不阻止排程重測。

## 怎麼安裝

需要 Xcode、rustup、Node 26、pnpm、Go、Python 3 和登入維護者帳號的 [`gh`](https://cli.github.com/)。只有本機 Android 診斷需要 JDK 17、Android SDK 和 AVD。

1. 另外 clone 一份程式庫給排程用，不和開發用的工作目錄共用：排程每次啟動時會把它切到 `origin/main`（[`run.sh`](run.sh)：有一次執行正在跑時什麼都不做，否則 `git fetch`、`git checkout --detach origin/main`，再執行 `full-flow.ts`；`full-flow.ts` 自己不切換提交）

   ```sh
   git clone https://github.com/iamreal-tw/iamreal.git ~/tools/iamreal-full-flow
   ```

2. 建立 issue 用的標籤（只要一次）

   ```sh
   gh label create full-flow --repo iamreal-tw/iamreal --description "合併後的完整流程測試失敗"
   ```

3. 為排程準備專用的模擬器，其他工作目錄的測試才不會和它用到同一台（[`android/README.md`「模擬器」](../../android/docs/install-by-cable.md#模擬器)）。iOS 的模擬器由 `xcodebuild` 啟動；Android 的 AVD 只有 `--local-android` 用到，由腳本在 `android` 那一步之前啟動、之後關閉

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
       <string>/Users/你的帳號/tools/iamreal-full-flow/.github/full-flow/run.sh</string>
     </array>
     <key>StartInterval</key><integer>3600</integer>
     <key>EnvironmentVariables</key>
     <dict>
       <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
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
| `ANDROID_HOME`、`JAVA_HOME` | 只有加了 `--local-android` 才會用到，下面的 `ANDROID_SERIAL`、`IAMREAL_FULL_FLOW_AVD` 也一樣。值和建置 `android/` 時相同 |
| `ANDROID_SERIAL` | Android 的測試用的模擬器，`emulator-<埠>`，測試只對這一台下指令（[`android/README.md`「模擬器」](../../android/docs/install-by-cable.md#模擬器)的第二台做法） |
| `IAMREAL_FULL_FLOW_AVD` | 沒有設定時，`android` 那一步用已經開著的模擬器。設定之後，`ANDROID_SERIAL` 的模擬器如果沒有開著，腳本就在那個埠啟動這個 AVD（`-skin 1080x2280 -timezone Asia/Taipei -no-window -no-audio`；測試不用聲音，不帶 `-no-audio` 時模擬器開機要等 Mac 的音訊，音訊沒有回應就開不起來，[#873](https://github.com/iamreal-tw/iamreal/issues/873)），測試結束後關閉；已經開著就直接用，結束後不關 |
| `IAMREAL_FULL_FLOW_IOS_DESTINATION` | `xcodebuild` 的 `-destination`，預設 `platform=iOS Simulator,name=iPhone 17` |
| `IAMREAL_FULL_FLOW_LOCK` | 一道指令和它的參數，用空白分開，加在每一步的指令前面。這台電腦上的重型測試用同一把鎖輪流跑時，把取得鎖的指令寫在這裡 |
| `IAMREAL_FULL_FLOW_LOGS` | log 目錄，預設 `~/Library/Logs/iamreal-full-flow` |
| `IAMREAL_FULL_FLOW_STEP_MINUTES` | 在電腦上跑的一個步驟的時間上限，預設 180 |

## 怎麼手動跑

在排程用的那一份 clone 裡執行，環境變數和 plist 裡的設定相同：

```sh
~/tools/iamreal-full-flow/.github/full-flow/run.sh            # 切到最新的 main；這個提交還沒有 full-flow 才跑
~/tools/iamreal-full-flow/.github/full-flow/run.sh --force    # 已經有也再跑一次
~/tools/iamreal-full-flow/.github/full-flow/run.sh --dry-run  # 照樣跑測試，不寫到 GitHub，只印出原本會寫的內容
~/tools/iamreal-full-flow/.github/full-flow/run.sh --local-android  # 本機跑兩套測試，只供診斷
```

不等下一個小時、要馬上啟動排程的工作時，執行 `launchctl kickstart gui/$(id -u)/tw.iamreal.full-flow`。

通過或不必跑的結束碼是 0，步驟失敗是 1，啟動或執行錯誤是 2，查不到可採認的結果是 3。

若正式驗證明確失敗，先查失敗原因。符合[分類再驗規則](../docs/verified-checklist.md)才能在正式入口為同一提交再開一次完整驗證。再驗通過後，若 `main` 仍是這個提交，執行 `run.sh --force` 重測本機 iOS 並更新狀態。只重跑失敗工作不算完整再驗。

## 在本機診斷兩個 app

`--local-android` 會在本機跑兩套測試，略過正式查證，不寫狀態、不開關問題單。即使搭配 `--force` 也不能授予上傳資格。不要把這個參數加到定時排程。

`--local-android` 會用到 `ANDROID_HOME`、`JAVA_HOME`、`ANDROID_SERIAL`、`IAMREAL_FULL_FLOW_AVD`，所以平常就把這四個環境變數留在 plist 裡。

## 怎麼停用

```sh
launchctl bootout gui/$(id -u)/tw.iamreal.full-flow
rm ~/Library/LaunchAgents/tw.iamreal.full-flow.plist
```

停用排程後，新提交不會自動取得 `full-flow`。要上傳，先手動跑一般檢查。

## 腳本寫到 GitHub 的內容

- 一筆 commit status，含 `success`、`failure` 或 `error`，以及一句說明和一個連結
- 一張失敗問題單或一則留言，列出提交、失敗與略過的步驟、上一次成功的提交（最多回查 30 個）、其後合併的 PR 及 log 位置。家目錄顯示為 `~`
- 成功時，在開著的那張 issue 留言並關閉它

log 的內容、截圖、環境變數都不寫到 GitHub。

## 限制

排程只複查啟動時最新的 `main`。正式 app 指定較舊的提交時，上傳端仍讀它最後的狀態。即使正式輪次事後因誤觸再驗失去資格，排程也不會回頭更新舊提交。這些提交取得新格式的成功狀態時都已通過完整驗證。

- 有這個程式庫寫入權限的帳號都能寫 commit status（「Users with push access in a repository can create commit statuses for a given SHA」，[Create a commit status](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status)）。這個檢查防的是把沒有跑過完整流程的提交上傳給測試者，不防有寫入權限的人自己寫一筆 `success`
- 維護者的電腦沒有開機、或排程停用時，`main` 的提交不會有結果
- 中途停止腳本（`kill`）時，正在跑的那一步和腳本啟動的模擬器不會跟著停，要另外停止；這一次不會寫 status，下一次排程重跑同一個提交
- 排隊中的正式驗證可能被較新的提交取代。被取消的提交不能取得上傳資格。

## 測試

[`full-flow.test.ts`](../../worker/test/full-flow.test.ts) 在暫存 Git 程式庫測試同版查證、排程、診斷與問題單。[上傳前檢查](../../worker/test/full-flow-commit.test.ts)用替身測試最新狀態與來源連結。[正式查證測試](../../worker/test/verified-commit.test.ts)涵蓋啟用界線、來源、輪次、分類再驗和完整性。
