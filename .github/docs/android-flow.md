## Android 的完整過卡流程（#911）

[`workflows/android-flow.yml`](../workflows/android-flow.yml) 在 GitHub 的 Linux runner 上開模擬器，跑 `android/test/card-proof.ts`（[模擬器上過一次卡](../../android/docs/build.md#模擬器上過一次卡)）。測試分成八份，八台 runner 各開一台模擬器、各跑一份（[#1034](https://github.com/iamreal-tw/iamreal/issues/1034)）。還沒有分開時，採用之前在同一種 runner 上連跑十次，十次都過，整個工作 36 分 34 秒到 41 分 15 秒（2026-12-04，[run 47189501072](https://github.com/iamreal-tw/iamreal/actions/runs/47189501072)）。十次不代表之後不會失敗。怎麼量的、之前失敗過的原因，在 [#911](https://github.com/iamreal-tw/iamreal/issues/911)。

第一份另用假卡標準答案算兩代證明，由同一提交建出的 `spartan-verify` 驗證。八份各自啟動本機 Worker 和 Container 的 HTTP 服務，建樹並驗證送出的證明。每份公布後，Go 由原始清冊重建樹根並逐筆驗證。彙總工作再核對八份的段落是否涵蓋整張流程表。 [#1324](https://github.com/iamreal-tw/iamreal/issues/1324) · [#1325](https://github.com/iamreal-tw/iamreal/issues/1325)

- **八份測試共用同一次執行的建置成品。** `build-app` 先還原並核對兩代電路的產物，缺少或不符就完整重建，再組裝假卡 APK。`build-tools` 同時建 Linux 上的 `spartan-verify`、`iamreal-crl-root`、`iamreal-verify`。兩個工作各交出 artifact ID 和 SHA-256。八份先確認兩個 ID 都有值，再下載到各自新建的暫存目錄。兩組成品的目錄、固定檔名、一般檔案類型和 SHA-256 全部核對成功後，才把唯讀的 APK、驗證金鑰和工具放到測試使用的位置。只重跑失敗的分片時，沿用同次執行先前成功建置的成品。成品保留 14 天，過期後要重跑所有工作
- **少一份就不算通過。** `android-flow` 這個工作等八份（`part`）都結束才跑，有一份失敗、取消或被跳過，它就失敗，不會跟著被跳過（`if: always()`）。每一份通過時留下一個檔，寫它做過哪些段落；`android-flow` 再把八個檔合起來，和 `android/test/parts.ts` 的表比對，少一份、少一段、多一段、重複一段，都算失敗（`android/test/flow.ts` 的 `--all-of`）。一份失敗時，其他的照樣跑完，一次就看得到每一份的問題；重跑時可以只重跑失敗的工作
- **份數寫在 `android/test/parts.ts`。** 工作流程裡的份數要和它相同，不同時必要檢查 `typescript` 不會通過。這個程式庫的所有工作同時最多用 20 台 runner，其中 macOS 最多 5 台（GitHub Free，[Actions limits](https://docs.github.com/en/actions/reference/limits)），八份會占用其中八台；常常要排隊時，把份數改少
- **它不連測試網站和正式網站，也沒有真的資料。** 卡片、憑證和發證機關的金鑰在測試開始時產生，後端是同一台 runner 上的 Worker（`web/test/app-backend.ts`），測試會關掉模擬器的網路，只留後端的那一個埠。留下的 log 和截圖裡是假卡片的假姓名
- **模擬器。** [`workflows/android-emulator.sh`](../workflows/android-emulator.sh) 自己下載模擬器、Android 10（API 29，x86_64）的系統映像檔和 platform-tools，每一個都固定在一個版本，解開之前核對 SHA-256，不使用 runner 映像檔內建的。模擬器配置 4 GiB 記憶體。2 GiB 的模擬器曾在出證時因系統記憶體不足終止假卡 app。開機之後它重新啟動一次 zygote，再核對 app 的記憶體上限：系統有時在取得 `dalvik.vm.heapsize` 之前就啟動 zygote，這時每個 app 的記憶體上限只有 16 MB，載入不了算證明要用的檔
- **`main` 上每次合併都觸發，不看改了什麼。** `full-flow` 需要每一個提交自己的結果；如果用 `paths` 篩選，被略過的提交就不會有結果
- **`main` 連續合併時，中間的提交沒有結果。** 正在跑的不取消；排隊的只留最後排進來的一個（GitHub 的 `concurrency`），被取代的執行結論是 `cancelled`，那些提交不會有成功的 `full-flow`。重跑 `main` 上比較舊的執行，也可能把正在排隊的最新提交擠掉：先確認沒有執行在排隊再重跑
- **開模擬器和跑測試這兩步各有自己的上限（15 分鐘、25 分鐘）。** 步驟超過上限時，看得出是哪一步，log 和截圖也會留下來。一份的整個工作超過上限（60 分鐘）是取消，這時 `android-flow` 失敗，整次執行也是失敗
- **PR 上的清單**（`worker/test/workflows.ts` 的 `ANDROID_FLOW_PATHS`）是 `checks.yml` 的 `android` 自己的路徑（不含[每一份清單都有的](README.md)路徑），加上啟動這套測試的檔。`design/copy/` 只列 `app.json`、`card-proof.json`：app 包進去的、這套測試讀的都只有這兩個檔，所以只改網站的字不會跑。app 的單元測試另外讀 `app.md`、`card-proof/1-before.md`，由必要檢查 `android` 跑，那一份清單照舊是整個 `design/copy/`。後端（`worker/`）不在裡面：後端的改動大多和 app 無關；和 app 有關的，合併之後在 `main` 上的那一次執行會測到
- **契約測試。** `worker/test/workflows.ts` 檢查權杖、觸發條件和快取權限。`worker/test/workflows.test.ts` 也執行 artifact 的核對程式，檢查建置、測試與彙總工作的依賴。其餘步驟由改動者和審查者逐行看

### 同一提交的兩種用途（#1600）

App 上傳前查的是 [`full-flow`](full-flow.md)。其中 Android 的結果只採認本庫 `main` 的 push 在同一提交啟動的 `android-flow.yml`。共同驗證即使在同一提交補跑全部八份，也不能代替這次 push。原執行缺席或取消，補驗成功仍不會產生成功的 `full-flow`。原執行失敗，補驗也不能蓋過失敗。

共同驗證的父流程（#1602）要在同一併行群組內依序做決定。從可信的工作目錄執行下列指令，`S` 和 `MAIN` 分別是這一輪固定的候選提交與主線上限，兩者都要給完整 SHA。`VERSION` 是 S 的清單版本。只有定期對帳才加 `--reconcile`。

```sh
node --experimental-strip-types .github/workflows/verified-android.ts "$S" "$MAIN" "$VERSION"
```

指令以 `verified-commit.sh android`（#1599）查證兩種來源。查證端按 S 的 `worker/test/verified-checklist.json` 裡的 `workflows["android-flow.yml"]` 核對同一 attempt 的工作和步驟。兩個建置、八片和彙整都要成功。彙整要通過 `Every part passed` 和 `The parts are the whole flow`，後者核對每段恰好一次。缺查證指令、清單或可回查的來源就停止。

父流程讀回傳 JSON 的 `action`，保留整份回應。決策只適用於 `query=android` 的這個 `main`、`sha` 和 `version`。`evidence` 保留查證端的原生與補驗結果。只有 `use` 才有 `workflows["android-flow.yml"]` 分項，列出 `state`、`reason` 和實際採認的 `sources`。

| action | 父流程怎麼做 |
| --- | --- |
| `use` | `source=push` 代表原生，`source=supplement` 代表補驗。從 Android 分項的 `sources` 留下 run ID、attempt 和連結 |
| `supplement` | 只呼叫一次同庫的 `./.github/workflows/android-flow.yml`，傳 `candidate: S`。父流程依補驗工作的結果完成本輪，不能再補一次 |
| `stop` 或指令失敗 | 不放行。不重跑，不改用另一個提交 |

演練時，父流程把回傳的 `android` 寫進 `verified-plan` 步驟。採用原生結果時填 `android=<run_id>.<attempt>`，補驗時填 `android=supplement`。要看 `action` 才知道是否需要呼叫。已採用過的補驗不能再啟動一次。

只有本輪第一次執行，由唯一正在跑的 `verified-plan` 自查時，查證端才可能排除本輪尚未啟動的補驗。查證端會比對 GitHub Actions 環境與 API 紀錄。呼叫者不能指定排除哪一輪。演練須核實所有補驗工作都依賴 `verified-plan`。父流程不能等自己的執行結束。父流程完成後，由外部查證者以 `exact` 確認整輪結果。

查詢失敗時，即使指令成功讀到 `{"query":"android","error":{"code":"api_error"}}`，仍回 `stop`，以 `error.code` 作為 `reason`。這個回應沒有可採認的來源。

完整查證由 `verified-commit.sh` 負責。它的 `latest` 在主線上限內選版，`exact` 固定查指定的 S。完整回應頂層的 `sources` 屬於整輪驗證，與 Android 分項的執行可以不同。部署前仍須重新核對同版 `exact` 的完整結果，不能用 Android 分項或 `latest` 代替。Android 決策也不接受這兩種完整回應作為原生查詢結果。

正式入口未登記時，補驗查詢回 `unknown / unregistered_workflow`。即使原生成功，共同驗證也要停下。缺少可信的保存期或索引進度證據時，查無執行只代表 `unknown / insufficient_evidence`。查到前後兩次推送、連續查到空頁或加上 `--reconcile` 都不能據此補驗。

每次查詢上限一分鐘。原生或補驗還在跑就隔一分鐘再查，總共最多查 61 次。只有能證實原生尚未開始就被取代，或對帳已核實該版沒有原生執行，且歷次均未補過，才立即複查。兩次依據一致才可補驗。[這次取消](https://github.com/iamreal-tw/iamreal/actions/runs/49111782557) 即使沒有工作，也查不到取消原因，不能補驗。

補驗工作屬於呼叫者的執行。每個工作都要確認 `Verify Android checkout <S>` 成功，避免把排程當下的主線版本誤認為 S。分片報告依 S 和 attempt 分開。實際接上父流程前，須以演練核對呼叫者的工作名稱 `android-flow.yml / <工作名>`、步驟和執行來源。演練本身不授予資格。

### 耗時

整合分支的 PR 上，八份各自建置時整次執行約 36 分 34 秒。改用共用成品後為 32 分 19 秒，含排隊、成品傳輸和彙總。兩次合計的 runner 用量分別為 237.75 和 123.82 分鐘，按各工作的執行時間加總。改後的瓶頸是 `build-app` 的電路重建（513 秒）和第 4 份的測試本體（957 秒）。 [改前 run 48717274314](https://github.com/iamreal-tw/iamreal/actions/runs/48717274314) · [改後 run 48728297844](https://github.com/iamreal-tw/iamreal/actions/runs/48728297844)
