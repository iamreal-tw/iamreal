## 部署的建置沿用先前重建的電路金鑰（#2179）

`deploy-test-build.yml` 的 `web`、`deploy-test.yml` 和 `deploy-production.yml` 的 `build` 都需要兩把證明金鑰和[電路表](../../spec/proof-verification.md#circuits-and-proving-system)每一列的驗證金鑰，過卡頁的 WASM 還需要 circom 產生的見證計算器（`witness` 那一組，內容見[快取](caches.md)）。這些檔只由電路原始碼和釘住的工具決定，每一個的 SHA-256 都記在 checkout 裡：證明金鑰和見證計算器在 `circuits/card-proof/` 的 `artifacts.sha256`、`witness-cpp.sha256` 和 `web/scripts/build-wasm.sh`，驗證金鑰在電路表。三個工作用同一個步驟跑 [`workflows/circuit_keys.py`](../workflows/circuit_keys.py)：

1. 把這些檔的路徑和釘住的 SHA-256 排序後再算一次 SHA-256，得到成品名稱 `circuit-keys-v1-<雜湊>`。釘住的值改了（改電路、電路表加一列），或多帶、少帶檔案，名稱就不同，所以 `v1` 不用跟著換。檔案和雜湊都沒變、只改成品裡的排法時才要換，`test_build.py` 認的開頭也要一起改。
2. 用 GitHub 的 API 找這個名稱的成品，從最新的看起，取第一個來源正確的：沒有過期、大小大於 0；它所屬的執行是這個程式庫自己的（`repository` 和 `head_repository` 都是 `iamreal-tw/iamreal`）、工作流程是 `deploy-test-build.yml`、由推到 `main` 觸發，執行的編號和提交與成品記的相同。不要求那次執行最後成功，也不要求是同一個提交。
3. 下載並解開到暫存目錄，由 `circuits/card-proof/artifact-cache.py install` 核對：只有預期的路徑、都是一般檔案、每個檔的 SHA-256 等於 checkout 釘住的值，才以唯讀放進建置目錄。再跑 `rebuild-keys.sh --link-keys-only`，其中 `table-keys.py` 照電路表把每一列的金鑰再核對一次。
4. 第 2、3 步有任何一項不成立（找不到、API 不回答、下載失敗、雜湊不符、多了或少了檔），就刪掉已放進去的檔，照原本的指令 `rebuild-keys.sh` 從原始碼重建。執行紀錄有一行警告，寫明原因。

接著的頁面建置以 `IAMREAL_CIRCOM_ARTIFACTS` 把同一個目錄交給 `web/scripts/build-wasm.sh`：它不再抓工具、編 circom 和兩代電路（#2184），只從目錄取 `.wasm` 和 `witness_calculator.js`，用之前照樣核對釘住的 SHA-256，不符就讓建置失敗。金鑰是重建的還是沿用的都走這條路。

只有 `deploy-test-build.yml` 的 `web` 會留下成品：這次是重建的（步驟的輸出 `reused` 是 `false`）時，最後兩個步驟把金鑰和見證計算器排好、上傳成第 1 步的名稱。排好時這些檔會從建置目錄搬走，所以放在所有讀它們的步驟之後；中間有步驟失敗（例如頁面建置）就不會留下成品，下一次建置再重建一次。`deploy-test.yml` 和 `deploy-production.yml` 只取用，不留。

- **把關是釘住的雜湊。** 來源的檢查是第二層：從 fork 開的 PR 的執行也能上傳任意名稱的成品，所以不只看名稱。即使來源的檢查被繞過，雜湊不符的檔進不了建置，結果是重建。之後的步驟不變：`verifier-modules.ts` 核對每把精簡金鑰寫回去等於公布的金鑰，`build-deploy.ts` 用包好的 Worker 驗標準答案，上傳前後各核對一次公開的證明金鑰。
- **不碰快取。** 三個工作流程仍是 `cache-mode: none`（[快取](caches.md)）。成品和快取不同：成品由執行自己上傳，照程式庫的保留期限留著（沒有另外設定，目前是 90 天），不會因為容量被擠掉。
- **建置工作多了什麼權限。** `actions: read`，用來列成品和下載別次執行的成品；工作的權限會取代工作流程的，所以 `contents: read` 也寫。權杖只交給找金鑰的那一個步驟，腳本啟動的指令（核對、重建）拿不到。建置仍然沒有任何 secret 和部署憑證。
- **代價。** 沿用時，這次建置不再確認「今天的 runner 從目前的原始碼還建得出釘住的雜湊」。驗證金鑰仍然每天確認：每天的獨立驗證照電路表每一列的提交重建（[每天的獨立驗證](reverify.md)）。證明金鑰、見證計算器和目前的原始碼沒有排程每天確認，只在這幾個時候重建：每輪 Verify main（`checks-circuits`，從要部署的提交無快取重建）、同一個檢查在改到電路輸入的 PR 上、`cache.yml` 換鍵時、成品到期後的下一次建置。runner 的映像變了而讓它們建不出釘住的雜湊時，下一輪 Verify main 會失敗，那個提交不會部署。
- **怎麼退回。** 把三個工作流程的這一步改回 `verifier/spartan-verify/rebuild-keys.sh "$RUNNER_TEMP/card-proof"`，每次都重建。只要頁面自己再編一次電路，拿掉建置步驟的 `IAMREAL_CIRCOM_ARTIFACTS`。要讓一份成品不再被取用，在 GitHub 上刪掉它，下一次建置會重建並留下新的一份。
- **量到的時間。** 2026-12-31 的一次 `web`（[53016967657](https://github.com/iamreal-tw/iamreal/actions/runs/53016967657)）整個工作 18 分 01 秒，其中從 checkout 重建金鑰 336 秒、照電路表前兩列的提交再建一次 290 秒；沿用時這兩段換成下載和核對。同一次執行裡，頁面建置另外編 circom 和兩代電路是 168 秒（整個步驟 254 秒；2027-01-01 的 [53076688175](https://github.com/iamreal-tw/iamreal/actions/runs/53076688175) 是 189 秒，整個步驟 292 秒），傳入目錄後只剩核對雜湊，不到 1 秒（瀏覽器檢查走同一條路量到的，[53074179901](https://github.com/iamreal-tw/iamreal/actions/runs/53074179901)）。代價是成品多帶一組檔，這一組在快取裡壓縮後約 13 MB。
