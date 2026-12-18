## 在本機檢查

工作流程本身在本機跑不起來。檢查它們的規則在 [`worker/test/workflows.ts`](../../worker/test/workflows.ts)，測試在 `worker/test/workflows.test.ts`。規則照 `CONTRIBUTING.md`「部署會執行到的東西」分兩級，每個工作流程檔屬於哪一級列在規則裡（`LEVEL_ONE`、`LEVEL_TWO`）：

- **第一級**（`deploy-*.yml`、`upload-*.yml`、`reverify.yml`、`rerun-ios.yml`）：觸發的條件和每一個工作都要逐字是規則裡寫的，檔案只能有可印的 ASCII。改這些檔的任何一行，要同時改規則。
- **第二級**（其餘的，只跑檢查）：規則不寫它們的工作，只檢查這幾條：沒有任何一行有 `secrets`，註解也算；工作流程的權限恰好是 `contents: read`，工作自己的權限只能是讀；每個 `uses:` 是清單上的 action，釘在 commit；不用 `pull_request_target` 觸發；`cache-mode` 照[快取](caches.md)的表，只有 `cache.yml` 能存；四個必要檢查都在、不設 `name`；它們和分出去的工作都等 `changes`，必要檢查的 `if` 以 `always()` 開頭，分出去的以 `!cancelled()` 開頭，只有 `changes` 成功且該項輸出是 `false` 才跳過（GitHub 將條件跳過的必要檢查算作通過）。契約也核對分類步驟沒有 `continue-on-error`，以及主線完整驗證呼叫的 `checks.yml` 按執行 ID 分組。`paths` 和交給 `changed-paths.sh` 的清單是規則裡寫的那幾份，清單涵蓋檢查用到的檔。契約核對 `checks.yml`、`checks-browser.yml`、`checks-ios.yml`、`checks-circuits.yml` 的輸入、輸出、工作集合及候選提交。第五項 `android-flow.yml` 的呼叫介面、併行群組與候選提交另見 `worker/test/android-flow.test.ts`。截圖只上傳到該次執行，工作沒有留言權限。
- **主線完整驗證**　第二級的 `checks-verified-main.yml` 逐一核對 main 推送、人工再驗、併行群組、工作和五個同庫呼叫。父流程只讀快取，只有電路呼叫能在工作層縮限為 `cache-mode: none`。各子流程只收到固定提交。見[單輪完整驗證](verified-checklist.md#單輪完整驗證1642)。
- 新的工作流程檔沒有列進任何一級，測試會失敗。有 secret 或權杖能寫的檔過不了第二級的檢查，只能列在第一級。
- **第二級的規則不看的**：步驟跑什麼、失敗時工作會不會還是通過、有沒有少跑一項。這些由改它的人和審查的人逐行看（`CONTRIBUTING.md`）。跑指令的測試（分幾份、每一份跑什麼、`changed-paths.sh`）直接讀工作流程檔裡的指令和清單來跑，不另外抄一份。

跑這套測試：

```sh
pnpm install --frozen-lockfile   # 在根目錄
cd worker
node --experimental-strip-types --test test/workflows.test.ts
```

`upload-android.yml`、`upload-android-test.yml` 的三個腳本的測試在 `worker/test/upload-android.test.ts`：版本號（台灣的日期、`versionCode` 的範圍、測試 app 加的 1,000,000）、用測試當場產生的上傳金鑰簽章並驗證、對 Google Play 的每一個呼叫（`curl` 換成一個照 API 的文件回答的替身，核對 JWT 的簽章和內容、呼叫的順序、token 沒有出現在命令列、上傳失敗時不提交、傳到工作流程給的那一個 app、不像套件名稱的不送出）。簽章的測試要有 JDK（`JAVA_HOME`，或 Mac 上 `java_home` 找得到的）；沒有時跳過，設了 `CI` 時是失敗。

`tested-commit.sh` 的測試在 `worker/test/tested-commit.test.ts`：在測試當場建的 git 程式庫裡（`main` 兩個提交，另一個分支一個），`curl` 換成一個照 GitHub 的 API 回答的替身，核對 `main` 上測過的提交交出完整的編號（給開頭 7 個字元也是）、問的是那個平台的測試 app 的執行和那個提交、權杖不在命令列；不在 `main` 的歷史裡、測試 app 沒有成功跑過（包括 API 沒照條件篩、回了別的提交、失敗的、別的分支的）時各自停下、印出自己的訊息；不像提交編號的不問 git 和 GitHub；GitHub 不回答時停下、印出它的回答。

`rerun-ios.sh` 的測試在 `worker/test/rerun-ios.test.ts`：`curl` 換成一個照 GitHub 的 API 回答的替身，核對沒分到機器的執行重跑一次；重跑過的、被取代的、有一個工作失敗或在 runner 上被取消的、別的工作流程的、同一個分支有更新執行的不重跑；GitHub 不回答或回別的東西時失敗、不重跑；權杖不在命令列。

`full-flow-commit.sh` 的測試在 `worker/test/full-flow-commit.test.ts`：`curl` 換成一個照 GitHub 的 API 回答的替身，核對最新一筆 `full-flow` 是 `success` 且連結指向本庫正式輪次的第一次嘗試才通過（不管它在回答裡的順序，別的 context 不算）、問的是那個提交、權杖不在命令列；沒有 `full-flow`、最新一筆是 `failure`、`error`、`pending` 時各自停下、印出自己的訊息；status 帶的字串不會變成工作流程指令；不是完整的提交編號時不問 GitHub；GitHub 不回答時停下、印出它的回答。`android-flow.sh` 和 `android-emulator.sh` 的測試在 `worker/test/android-flow.test.ts`：測試換成替身，核對結束碼原樣傳回去、輸出完整留在 log 裡；同一個檔也測分成八份的表（每一段剛好在一份裡，合起來是原本的七次過卡）和合起來的核對（少一份、少一段、重複、多一份都會失敗）；`android-emulator.sh` 啟動的是 Linux 的模擬器，在本機用替身測 ADB 啟動：連線中斷、裝置未出現時會再探測，重連成功並確認 UID 為 0 後才啟動 zygote。測試也核對每個下載檔都有 SHA-256、解開之前先核對，模擬器的埠和交給測試的相同。合併後寫 status 的腳本 `full-flow/full-flow.ts` 的測試在 `worker/test/full-flow.test.ts`（[`full-flow/README.md`「測試」](../full-flow/README.md#測試)）。

`gradle-retry.sh` 的測試在 `worker/test/gradle-retry.test.ts`：Gradle 換成一個照指定的訊息失敗的替身，`sleep` 換成只記下等幾秒的替身，核對哪些失敗重跑（只看 `* What went wrong:` 之後）、跑幾次、等多久、印的警告、結束碼、參數原樣傳下去（個數和每一個）、沒給指令時不跑；快取已還原時先加 `--offline` 跑一次、離線拿不到時改成連網路、離線的其他失敗馬上結束。

`worker/test/download-retries.test.ts` 用替身執行 Ubuntu 套件安裝腳本和 `checks-ios.yml` 的 GitHub 連線檢查。`worker/test/workflows.test.ts` 核對 CI 共用的套件安裝指令，並用替身覆蓋字型的快取命中和下載、固定 Git 提交的傳輸中斷和提交不存在，確認嘗試次數、等待時間和校驗失敗時的結果。

瀏覽器字型用的測試在 `worker/test/workflows.test.ts`。測試讀兩個工作流程的快取鍵和指令，用替身核對命中時只驗雜湊、離線安裝，未命中時下載釘住的版本。雜湊不符、檔案不存在或三次暫時的網路失敗都會讓工作停在測試之前。在 `worker/` 單獨跑：`node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='#998' test/workflows.test.ts`。

`worker/` 的 `pnpm test` 也包括它們。`changed-paths.sh` 的測試要有 `bash` 和 `git`。`paths` 清單的測試要有 `go` 才完整：沒有 `go` 時，檢查 Go 套件的那一項跳過，其他照查；設了 `CI`（GitHub Actions 會設）或 `IAMREAL_SPARTAN_VERIFY` 時沒有 `go`，那一項是失敗，不是跳過。這些規則防手誤和明顯的改動，不能代替逐行看（`CONTRIBUTING.md`「部署會執行到的東西」）。
