## Android 的完整過卡流程（#911）

[`workflows/android-flow.yml`](../workflows/android-flow.yml) 在 GitHub 的 Linux runner 上開模擬器，跑 `android/test/card-proof.ts`（[模擬器上過一次卡](../../android/docs/build.md#模擬器上過一次卡)）。測試分成八份，八台 runner 各開一台模擬器、各跑一份（[#1034](https://github.com/iamreal-tw/iamreal/issues/1034)）。還沒有分開時，採用之前在同一種 runner 上連跑十次，十次都過，整個工作 36 分 34 秒到 41 分 15 秒（2026-12-04，[run 47189501072](https://github.com/iamreal-tw/iamreal/actions/runs/47189501072)）。十次不代表之後不會失敗。怎麼量的、之前失敗過的原因，在 [#911](https://github.com/iamreal-tw/iamreal/issues/911)。

整合分支的 PR 建置假卡 app。第一份在模擬器用假卡標準答案出證，G2、G3 由同一提交建出的 `spartan-verify` 驗證。第 1、2、3、7 份照跑不需收件的段落，原本的畫面、背景清除 PIN、請求和儲存檢查照常執行。完整流程和八份結果的合計等後端能收 Spartan2 證明並提供新樹根再開。 [#1324](https://github.com/iamreal-tw/iamreal/issues/1324) · [#1325](https://github.com/iamreal-tw/iamreal/issues/1325)

- **少一份就不算通過。** `android-flow` 這個工作等八份（`part`）都結束才跑，有一份失敗、取消或被跳過，它就失敗，不會跟著被跳過（`if: always()`）。每一份通過時留下一個檔，寫它做過哪些段落；`android-flow` 再把八個檔合起來，和 `android/test/parts.ts` 的表比對，少一份、少一段、多一段、重複一段，都算失敗（`android/test/flow.ts` 的 `--all-of`）。一份失敗時，其他的照樣跑完，一次就看得到每一份的問題；重跑時可以只重跑失敗的工作
- **份數寫在 `android/test/parts.ts`。** 工作流程裡的份數要和它相同，不同時必要檢查 `typescript` 不會通過。這個程式庫的所有工作同時最多用 20 台 runner，其中 macOS 最多 5 台（GitHub Free，[Actions limits](https://docs.github.com/en/actions/reference/limits)），八份會占用其中八台；常常要排隊時，把份數改少
- **它不連測試網站和正式網站，也沒有真的資料。** 卡片、憑證和發證機關的金鑰在測試開始時產生，後端是同一台 runner 上的 Worker（`web/test/app-backend.ts`），測試會關掉模擬器的網路，只留後端的那一個埠。留下的 log 和截圖裡是假卡片的假姓名
- **模擬器。** [`workflows/android-emulator.sh`](../workflows/android-emulator.sh) 自己下載模擬器、Android 10（API 29，x86_64）的系統映像檔和 platform-tools，每一個都固定在一個版本，解開之前核對 SHA-256，不使用 runner 映像檔內建的。模擬器配置 4 GiB 記憶體。2 GiB 的模擬器曾在出證時因系統記憶體不足終止假卡 app。開機之後它重新啟動一次 zygote，再核對 app 的記憶體上限：系統有時在取得 `dalvik.vm.heapsize` 之前就啟動 zygote，這時每個 app 的記憶體上限只有 16 MB，載入不了算證明要用的檔
- **`main` 上每次合併都觸發，不看改了什麼。** `full-flow` 需要每一個提交自己的結果；如果用 `paths` 篩選，被略過的提交就不會有結果
- **`main` 連續合併時，中間的提交沒有結果。** 正在跑的不取消；排隊的只留最後排進來的一個（GitHub 的 `concurrency`），被取代的執行結論是 `cancelled`，那些提交不會有成功的 `full-flow`。重跑 `main` 上比較舊的執行，也可能把正在排隊的最新提交擠掉：先確認沒有執行在排隊再重跑
- **開模擬器和跑測試這兩步各有自己的上限（15 分鐘、25 分鐘）。** 步驟超過上限時，看得出是哪一步，log 和截圖也會留下來。一份的整個工作超過上限（60 分鐘）是取消，這時 `android-flow` 失敗，整次執行也是失敗
- **PR 上的清單**（`worker/test/workflows.ts` 的 `ANDROID_FLOW_PATHS`）是 `checks.yml` 的 `android` 自己的路徑（不含[每一份清單都有的](README.md)路徑），加上啟動這套測試的檔。`design/copy/` 只列 `app.json`、`card-proof.json`：app 包進去的、這套測試讀的都只有這兩個檔，所以只改網站的字不會跑。app 的單元測試另外讀 `app.md`、`card-proof/1-before.md`，由必要檢查 `android` 跑，那一份清單照舊是整個 `design/copy/`。後端（`worker/`）不在裡面：後端的改動大多和 app 無關；和 app 有關的，合併之後在 `main` 上的那一次執行會測到
- **`worker/test/workflows.ts` 擋下的改動**：權杖能寫；引用 secret；能存快取；用 `pull_request_target` 觸發；PR 上的清單和規則裡寫的不同，`main` 上改成只在改到某些檔時跑。兩個工作的步驟規則不檢查，由改它的人和審查的人逐行看：`main` 上要跑、測試失敗時工作要失敗、八份都在、`android-flow` 等那八份而且有一份沒通過它就不通過
