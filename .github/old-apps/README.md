# .github/old-apps/：持卡人手上的 app 對新後端過卡（#1771）

**這個目錄讓人檢查的事：商店裡的 app 是哪幾個提交建出來的；最低版本還讓它過卡的那些 build，對正在測的後端都還過得了卡。**

網站和後端自己部署（推版本標籤），app 的更新卻要經過商店才到持卡人手上。所以後端要能和最低版本（`worker/src/min-app.ts`，[`spec/min-app.md`](../../spec/min-app.md)）還允許的每一個 app build 一起運作。[`checks-old-apps.yml`](../workflows/checks-old-apps.yml) 用舊提交建 app，對這個提交的後端過一次卡。

## 記錄商店版本

[`store-builds.json`](store-builds.json) 一行一個 build：平台、build 號碼、建它的提交、上傳它的 run。由 [`store-builds.ts`](store-builds.ts) 從上傳的 run 寫入，不手打：

```sh
node --experimental-strip-types .github/old-apps/store-builds.ts record <run id> [--replace]
```

它從 `upload-android.yml`、`upload-ios.yml` 的 run 讀出三樣東西：

- 平台：哪個工作流程
- build 號碼：run 的編號。iOS 的 build 號碼就是它；Android 的 `versionCode` 是它加上正式 app 的位移 0（[`android-version.sh`](../workflows/android-version.sh)）
- 提交：run 的標題。兩個上傳工作流程的 `run-name` 帶著它，因為 API 不給 `workflow_dispatch` 的輸入。#1771 以前的 run 標題沒有提交，記不了

只收在 `main` 上手動觸發、成功的 run。寫完開 PR。

什麼時候記：

- **上線前**：送審的那一版上傳之後記，用 `--replace`，每個平台只留最新的一筆
- **上線後**：維護者在 Play Console 或 App Store Connect 把一個 build 推給持卡人之後記，不加 `--replace`。內部測試軌、TestFlight 的上傳不算持卡人手上的版本

調高最低版本之後，低於它的紀錄不用刪：`plan` 會略過它們（見下一節），留著也不花時間。

## 每一筆怎麼測

`store-builds.ts plan` 用這個提交的 `MIN_APP.production` 和台灣的今天，照 `spec/min-app.md` 的表判斷每一筆：

- `ok`、`ok_until`：app 會照常往下走，所以要跑過卡
- `stop`：app 在要 PIN、讀卡之前就停下，要持卡人更新。這是預期的結果，不跑，在執行的摘要寫明哪一筆、哪個最低版本

`stop` 不在模擬器上看停下的畫面，原因有三：

- 舊提交建出的測試 app 版本號固定（Android 的 fake 是 2,000,000），代表不了商店的 build
- 各 app 停下的邏輯在它自己的提交已經測過：Android 是 `oldVersionAndNoNfc`，iOS 是 `DeviceCoreTests`
- 舊 app 讀不讀得懂新後端的 `config`，在 `ok` 的情況下跑過卡就驗證了

跑的時候，app 和驅動它的測試都用舊提交，因為測試認得的是舊畫面的字。後端、假卡、清冊、建樹和事後的獨立驗證都用這個提交：

| | 舊提交（`old/`） | 這個提交 |
|---|---|---|
| Android | fake 的 app、它的電路、`android/test/card-proof.ts` 裡含 `firstProof` 的那一份 | `web/test/app-backend.ts`、驗證金鑰（舊提交的那幾把另外從它自己重建）、`spartan-verify`、`iamreal-crl-root`、`iamreal-verify` |
| iOS | 模擬器的 app、`CardProofTests/testAFirstRecordIsAccepted` | `web/test/app-backend.ts`、`iamreal-crl-root`；Linux 上用這個提交和舊提交的金鑰驗送件和公開紀錄（`verify-ios-proofs.ts … old-app`） |

兩邊只靠 `web/test-output/app/backend.json` 和 HTTP 溝通。舊的測試從舊 checkout 的 `web/test-output/app/` 讀這個檔，工作流程把那個目錄連到這個 checkout 的同一個目錄。所以 `backend.json` 的欄位和 `/__app-test/*` 是給舊測試的約定，只能加，不能改名或刪掉（`web/test/app-backend.ts` 的開頭）。

改電路有一段期間新舊都收（ADR-0035），舊 app 在那段期間用的是舊電路。所以驗證金鑰有兩份：這個提交的，和從舊提交重建的（`IAMREAL_OLD_CARD_PROOF_BUILD`）。每一把照自己的 SHA-256 命名，後端照紀錄的 `circuit` 選。舊提交的電路不在這個提交的電路表裡，或已經不收（`worker/src/record-circuits.ts`），送出就被拒，這一項失敗。這是要抓的情況：**停收一版電路的那一天，最低版本要同一天調高**，讓只有那一版的 app 變成 `stop`。漏洞要立刻停收時例外，這一項會失敗到新版上架、最低版本調高為止。

## 在本機跑 Android

先在舊提交的 worktree 建好 fake 的 app（[android/docs/build.md](../../android/docs/build.md#模擬器上過一次卡)），這個 checkout 照 `android-flow.yml` 備好工具，再從這個 checkout 的 `web/` 執行：

```sh
node --experimental-strip-types ../.github/old-apps/android.ts <舊提交的 worktree>
```

環境變數和 `android-flow.yml` 的 part 相同，寫在 [`android.ts`](android.ts) 的開頭。

## 量到的時間

2026-12-15 第一次試跑（[run 49479522318](https://github.com/iamreal-tw/iamreal/actions/runs/49479522318)，舊提交和這個提交都是當天的 `main`，不靠快取）：

- Android：一個 runner 28 分（舊 app 和它的電路冷建置、這個提交的金鑰和工具、跑一份）
- iOS：一個 macOS job 31 分（舊的 `device-core/` 和 app 冷建置、跑首筆），Ubuntu 的 `ios-verify` 10 分
- macOS 的負擔：每晚每一筆會跑的 iOS 紀錄一個 job。`push` 不跑 iOS，因為免費方案同時只有 5 個 macOS job，Verify main 已經會同時用到 3 個

iOS 的首筆測試把最低版本的判斷注入成 `ok`，不讀 `config` 的 `min_app`：`config` 的 `min_app` 壞了只有 Android 抓得到（[#1774](https://github.com/iamreal-tw/iamreal/pull/1774) 的第一個提交）。
