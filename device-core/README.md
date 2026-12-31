# device-core/：Android、iOS 共用的核心（Rust）

**這個目錄讓人檢查的事：兩個 app 在手機上做的檢查和算法是同一份，而且這一份不碰 PIN、網路、NFC、檔案。** `spec/` 的算法、裝置上的檢查、算證明，照 ADR-0034 寫成一份 Rust，Android（Kotlin）和 iOS（Swift）都連結它，不各寫一次。它是 `spec/` 的第三份實作：Go（`verifier/`、`prooflog/`、`crl/`）、TypeScript（`protocol/`）、Rust 互不引用，測試讀同一份 `spec/vectors/`，哪一份走樣了會在測試時出現。

要檢查 PIN 有沒有離開手機，不用看這裡：這裡沒有任何函式收 PIN。看的是兩個 app 裡畫面和讀卡的程式。

## 兩個套件

一個 cargo workspace，兩個套件（ADR-0034）：

| 目錄 | 套件 | 內容 | 依賴 |
|---|---|---|---|
| `checks/` | `iamreal-device-checks` | 協定算法、憑證和清冊檢查、七次方 Poseidon 建樹 | `p256` |
| `prover/` | `iamreal-device-core` | 連結 circom 見證程式和 Spartan2，提供 app 的 C 函式 | `checks/`、Spartan2、C++ 見證程式 |

`checks/` 可單獨編譯和測試。兩代證明的重建和測試指令見下方。

## 「檢查都通過了」

所有不需要簽章的檢查都通過之前，不能有請求帶著匿名編號送出去。流程由 Kotlin、Swift 各寫一次，所以這條順序由核心自己擋（ADR-0034「送後端的請求只由核心組出」）。

做法：一次過卡是核心裡的一個 **session**。app 手上只有一個數字（`idc_session`），檢查的結果留在核心裡，app 拿不到、也組不出來。檢查是 session 的幾個步驟，每一步只在它前面的步驟通過之後才做，否則回 `IDC_ERR_REFUSED`：

| 步驟 | 函式 | 通過的意思 |
|---|---|---|
| | `idc_session_open` | 開一個 session。它只認寫死的發證金鑰和寫死的檔案雜湊 |
| | `idc_session_add_certificate` | 卡片回的憑證，一張呼叫一次，照卡片的順序 |
| 1 | `idc_session_check_certificates` | 選出一張通過每一項檢查的憑證。回收不收、原因代碼、中間遮掉的姓名（`masked_name`，王○明；完整的姓名不出核心） |
| 2 | `idc_session_choose_crl`、`idc_session_check_crl` | 從鏡像的索引選出檔案；下載回來的檔案雜湊對、可用、編號沒有倒退、不過期，而且憑證的序號不在上面 |
| 3 | `idc_session_build_tree` | 樹建好了，憑證的序號有「不在樹裡」的路徑 |
| 4 | `idc_session_check_artifacts` | app 帶的 circom 見證資料和未壓縮證明金鑰符合核心寫死的雜湊。第 1 步之後任何時候都可以做 |
| | `idc_session_check_date` | 日期換了之後：憑證還在效期內、清冊還沒過期。通過的 session 才能在新的那一天繼續用 |
| | `idc_session_card_state_request` | **四步都通過、而且是在通過的那一天才做**：驗卡片對場合字串的簽章、算匿名編號、組出查現況的請求 |
| | `idc_session_check_challenge` | **四步都通過才做**：後端給的題目是唯一的寫法、日期是今天（台灣）。不是就停在 `challenge_malformed`、`challenge_not_today`；今天不是 session 的日期（跨過午夜）時，同時把日期的條件再核一次。通過的題目 session 記住 |
| | `idc_session_records_request` | **四步都通過、而且題目就是 `idc_session_check_challenge` 最後收下的那一個、它的日期就是通過的那一天才做**：驗卡片的兩個簽章、算見證和證明、核對證明帶的公開輸入、組出送出的請求。見下面「算證明」 |
| | `idc_session_close` | 關掉，清掉 |

- **只有通過四步的 session 才能組出帶匿名編號的請求。** 查現況和送出的請求都從同一個 `passed()` 取得憑證和路徑。
- **重做前面的步驟，後面的就不算。** 再檢查一次憑證，整個 session 從頭來；再選一次清冊，樹要重建。檔案核對失敗一次，就要重新核對到通過。再選一次清冊或再核對一次檔案，收下的題目也不算了，要再收一次。
- **停下來的答案不是錯誤。** 檢查的結果是規格裡的原因代碼時（憑證過期、清冊太舊、被廢止），函式回 `IDC_OK` 和一段 JSON：`{"ok":false,"problem":"…"}`，加上規格說要回報的細節；通過時是 `{"ok":true,…}`。每個函式的 JSON 寫在 `prover/src/session.rs` 和標頭檔。
- **數字，不是指標。** `idc_session` 是核心表裡的編號，從 1 開始、不重複使用。關掉之後再拿它呼叫，或拿一個不存在的數字，得到 `IDC_ERR_ARGUMENT`，不會讀到釋放掉的記憶體。同一個 session 一次只跑一個呼叫，第二個會等。
- **核心不下載。** 索引和清冊由 app 下載後交進來；下載不到是 `crl_unavailable`，由 app 自己說，不問核心。後端的 `config` 整份交進來，核心自己讀 `crl_max_age_days`，取它和內建 7 天中較小的。
- **記住的清冊編號由 app 存。** 核心不寫檔案：`idc_session_check_crl` 收 app 記住的編號，回 `highest_after`，app 把它存起來。
- **時間由 app 給；通過只算在那一天。** `now` 是裝置的時鐘（1970 年起的秒數），核心換成台灣的日期，不看裝置的時區。`idc_session_check_certificates` 的那一天就是這個 session 的日期，清冊多舊算過期用同一天。算匿名編號的函式也收 `now`：日期和 session 的不同就回 `IDC_ERR_REFUSED`，要先用 `idc_session_check_date` 拿新的日期再核一次憑證的效期和清冊的日期（過卡可能跨過午夜；網頁版在拿題目之前和拿到題目之後各核一次，app 照做：拿題目之前用 `idc_session_check_date`，拿到之後由 `idc_session_check_challenge` 一起核）。核不過就停，session 從頭來。時鐘在 2000 到 2049 年之外時回 `IDC_ERR_ARGUMENT`：那不是 app 寫錯，是手機的時間不對，由 app 說；先前通過的也一起作廢。 算證明的函式不收 `now`：紀錄的日期是題目的日期，所以題目由 `idc_session_check_challenge` 在收到時拿 `now` 核過是今天，算證明時只收那一個題目，而且它的日期要是 session 的日期，否則 `IDC_ERR_REFUSED`。收到題目時已經過了午夜，題目是昨天的、session 也是昨天通過的，就停在 `challenge_not_today`，拿不到證明。

app 查現況與送出紀錄都經過已通過檢查的 session。可用的 C 函式見下方「C 函式的慣例」。

審 `android/` 和 `ios/` 時，確認查現況和送出的請求由核心組出。Rust 測試透過 `testing` 開啟測試專用模組和信任設定，之後從 C 函式走檢查。發行版的靜態函式庫不開 `testing`。

app 在模擬器上用假卡片過卡的測試也要測試的發證金鑰，但不該拿到 `testing` 開出來的那些模組。所以另有一個只做一件事的 feature `test-issuers`：開了它，靜態函式庫多一個 C 函式 `idc_testing_session_open`（`include/iamreal_device_core_testing.h`），開一個改認呼叫的人給的發證金鑰的 session，其餘和 `idc_session_open` 相同；建樹、session 的 Rust 函式照舊不是 `pub`，之後每一步都走一般的 C 函式，核心擋的順序不變。開了它的函式庫裡有一段固定的記號（`iamreal-device-core:testing-issuer-keys`）。它只開測試的證明紀錄的 session，正式的證明紀錄的不開。`test-issuers` 只給模擬器上跑測試的那一份函式庫；發出去的 app 連結的那一份不開，沒有這個函式（`prover/tests/c_link.rs` 檢查不開 feature 編出來的函式庫裡沒有它），而且由 app 自己的建置檢查擋下帶著這個函式名稱或那段記號的安裝檔。開它的建置和擋它的檢查寫在各 app 的目錄，跟著各 app 的過卡一起加入。審 `android/`、`ios/` 的建置時要看：發出去的那一份沒有開 `test-issuers`，而且 app 自己的程式看不到 `iamreal_device_core_testing.h`。

Android 開它的是只給模擬器測試的建置（build type `fake`）和 JVM 上單元測試用的函式庫（`android/build-native.sh` 的第四個字 `test-issuers`）；debug 和 release 的安裝檔不開，`.so` 裡出現那段記號建置就失敗（[建置時的檢查](../android/docs/build-checks.md)）。JNI 那一層只在編測試用的函式庫時才引用 `iamreal_device_core_testing.h`。

### 算證明

`idc_session_records_request` 收見證資料、證明金鑰、可用記憶體和 CPU 數的估計值、帳號清單、題目和卡片的兩個簽章，回 `POST /api/v1/records` 的內容（`spec/record.md` 的欄位，沒有 `seq`）。它照這個順序做，哪一步不過就停：

1. session 四步都通過，而且題目就是 `idc_session_check_challenge` 最後收下的那一個，否則 `IDC_ERR_REFUSED`。
2. 兩份資料再核對一次 SHA-256（ADR-0035）：第 4 步核對過之後核心沒有留下它們，這裡收到的是另一次交進來的位元組。不對是 `IDC_ERR_INPUT`，而且第 4 步要重新通過。
3. 題目的日期決定 `current_time`，也是紀錄的日期。它要和 session 的日期相同，否則 `IDC_ERR_REFUSED`：題目收下之後又用 `idc_session_check_date` 把 session 移到另一天，就要再收一次題目（上面「時間由 app 給」）。這個函式因此不收 `now`。
4. 帳號清單和題目算出宣告碼；兩個簽章分別是這張卡片對場合字串、對這個宣告碼簽的（`spec/device-checks.md`：卡片的每個簽章用之前都先驗）。不是就是 `IDC_ERR_INPUT`。清單裡的平台和帳號格式這裡只做每個平台都成立的檢查；證明紀錄收不收，簽章之前由 `idc_list_consequence` 算（紀錄規則的第 5、6 項），後端也會擋。
5. 用 circom 算出見證，逐欄核對公開輸入。電路拒絕這組輸入時回 `IDC_ERR_INPUT`，公開輸入不符時回 `IDC_ERR_INTERNAL`。
6. 把同一組見證和公開輸入交給 Spartan2 算證明。證明長度依 `spec/proof-verification.md` 核對。

**一個題目只算一次證明**（`spec/device-checks.md`「One proof for the card's signatures」，ADR-0016）。第 4 步的兩個簽章驗過之後，這個題目就用掉了，不管第 5、6 步有沒有做出證明：同一個 session 再呼叫一次是 `IDC_ERR_REFUSED`，`idc_session_check_challenge` 也不再收這個題目（`IDC_ERR_REFUSED`），重做前面哪一步都一樣。要再算一次就要新的題目，宣告碼跟著不同，卡片要重新簽章。簽章不對（第 4 步的 `IDC_ERR_INPUT`）什麼都沒有算，題目不算用掉。核心擋的是同一個 session 裡的第二次；app 另開一個 session 再拿同一組簽章來，核心認不出來，那要靠 app 的流程在失敗時停下、丟掉簽章（`ios/App/CardProofFlow.swift`、Android 的流程），和上面「關卡擋的是寫錯順序」同一個道理。送出沒有回應時，app 重送的是這個函式回過的那一份內容，不再呼叫它。

核心在算證明前設定 Rayon 執行緒數。app 傳入裝置可用的 CPU 數與此行程可再使用的記憶體位元組數。任一估計值未知時傳零。低於 2.5 GiB 或無法估計時用單執行緒，達到門檻時最多用六個執行緒。門檻參照一般金鑰載入時量到約 2 GiB 的峰值，並保留餘量，待 #1326 實機校正。算證明失敗就結束這次過卡。[公開量測](../docs/research/proof-migration-measurements-2026-12-08.md) · [#1326](https://github.com/iamreal-tw/iamreal/issues/1326)

Android 與 Linux 建置對 Spartan2 的 `OsRng` 所用的 `getrandom` 0.2.17 啟用 `linux_disable_fallback`。取亂數只走 `getrandom` 系統呼叫。系統無法提供亂數時，`OsRng::fill_bytes` 會 panic，核心在 `session::prove_signed` 接住並回 `IDC_ERR_INTERNAL`。此時原題目已消耗，證明與送出的請求都不會產生。[系統呼叫實作](https://docs.rs/crate/getrandom/0.2.17/source/src/linux_android.rs) · [OsRng 實作](https://docs.rs/crate/rand_core/0.6.4/source/src/os.rs)

在 `device-core/` 執行下列指令可核對兩個 target 都啟用了這個 feature。

```sh
for target in aarch64-linux-android x86_64-unknown-linux-gnu; do
  cargo tree --locked -p iamreal-device-core --target "$target" -e features -i getrandom@0.2.17
done
```

### 金鑰的暫存和清除

app 啟動後、開始任何對映前，呼叫 `iamreal_key_cleanup` 清除上次中止遺留的空暫存檔。之後用 `prover/native/key_mapping.h` 的函式從 app 的私有暫存目錄載入公用的證明金鑰。載入器建立檔案，立即解除檔名連結，串流解壓，核對解壓後的長度，再做唯讀對映並關閉檔案描述元。app 把對映的位元組交給 C 函式，等借用它的呼叫都返回，再用 `iamreal_key_unmap` 釋放。過卡失敗或取消也走同一個釋放步驟。Spartan2 在算證明時從對映的位元組反序列化工作用金鑰。

`idc_session_close` 釋放核心持有的憑證和路徑。如果同一個 session 的呼叫還在執行，呼叫返回後才釋放。Rust 的配置器在釋放前覆寫緩衝區，見證程式同樣清除自己的訊號陣列。呼叫端清除自己的憑證、簽章和 PIN。執行緒堆疊和 GMP 的暫存配置由各自的執行環境管理。

### RSA 驗章自己寫

驗憑證和清冊的簽章（RSA 2048、4096，指數 65537）是 `checks/src/rsa.rs` 裡 200 行左右的 Montgomery 乘法，沒有用套件：

- 只有驗證：一次模冪（16 次平方、1 次乘法）和一段固定格式的比對，沒有私鑰、沒有亂數
- 現成的 RSA 套件會帶進大數、亂數等十幾個套件
- 規格把收不收寫得很死（長度、小於模數、整段格式逐位元組相同），標準答案有對應的案例；另外有一把測試用的 512 位元金鑰，簽了七種只差一處的格式，都要不收

憑證和清冊是公開的資料，但卡片對場合字串的簽章也用它驗，所以算式不依簽章的值分支，算完把中間值蓋成零。

## C 函式的慣例

對外是手寫的幾個 C 函式，位元組進、位元組出，沒有回呼，不用產生綁定的工具（[#90](https://github.com/iamreal-tw/iamreal/issues/90) 第 8 點）。宣告在 `include/iamreal_device_core.h`，實作在 `prover/src/lib.rs`，兩邊手寫、要一致；`prover/tests/c_link.rs` 會拿這份標頭檔編一支 C 程式去連結靜態函式庫。後面加的每一個函式都照這幾條：

**名稱。** 函式是 `idc_` 開頭，常數是 `IDC_` 開頭。

**進來的位元組：指標加長度。** 核心只在這一次呼叫裡讀，不留指標；函式的說明沒有寫「核心留一份」的，核心也不留複本。進來的緩衝區從頭到尾是呼叫的人的：誰配置誰釋放，裡面是簽章或憑證時，呼叫的人用完自己清掉。核心留下來的在 session 裡，關掉 session 時蓋成零；哪些蓋得到、哪些蓋不到，見「清掉」。沒有位元組可以傳 `(NULL, 0)`。

**出去的位元組：`idc_buf`。** 核心配置、填好 `ptr` 和 `len`。呼叫的人讀完（要留就自己複製一份），用 `idc_buf_free` 還給核心，每一塊還一次。`idc_buf_free` 先把內容蓋成零再釋放，並把 `idc_buf` 設成空的，所以同一個 `idc_buf` 再呼叫一次不會出事。不要用 `free()` 釋放它。

**回傳值是代碼。** 會失敗的函式都回 `int32_t`：

| 代碼 | 意思 |
|---|---|
| `IDC_OK`（0） | 做到了，`idc_buf` 裡是結果 |
| `IDC_ERR_ARGUMENT`（1） | 呼叫本身寫錯了：指標是 `NULL`、數字不是列出來的值。這是 app 程式的錯 |
| `IDC_ERR_INPUT`（2） | 傳進來的位元組不是這個函式讀得懂的 |
| `IDC_ERR_INTERNAL`（3） | 核心自己失敗：panic，或證明程序失敗 |
| `IDC_ERR_REFUSED`（4） | 這個 session 還沒通過這個函式要先通過的檢查（「檢查都通過了」） |

代碼不是 `IDC_OK` 時，`idc_buf` 一定是空的（`NULL`、0），沒有東西要釋放；呼叫前不必先初始化它。之後的函式需要新的代碼就往後加號碼，已經有的號碼不改意思。`6` 在第 9 版拿掉（不認得的平台上被遮蔽的帳號改成 `idc_card_status` 的一列），之後也不拿來當別的代碼。

**錯誤裡沒有值。** 錯誤只有上面的代碼。Rust 裡的錯誤是固定的名稱，panic 的訊息是固定的字串：不放從卡片、憑證、清冊讀到的值，也不放帳號（[#94](https://github.com/iamreal-tw/iamreal/issues/94) 第 5 點）。panic 在 C 函式的邊界被接住，變成 `IDC_ERR_INTERNAL`，不會穿過邊界；panic 帶的訊息不讀、不傳出去。Rust 預設在 panic 時往 stderr 印一行（訊息和位置），手機上 stderr 會進系統的 log，所以核心裡的 panic 一律不印（`prover/src/quiet.rs`）；不在核心裡的執行緒照原本的方式印。停下來的答案（`{"ok":false,…}`）只帶規格說要回報的東西：原因代碼、憑證的兩個日期、清冊編號、天數。

**有結構的資料用 JSON。** 清單這類有結構的輸入是 UTF-8 的 JSON，形狀照 `spec/` 和 `docs/api/` 裡同一個東西的形狀（例如帳號清單就是紀錄的 `accounts`）。Kotlin 和 Swift 都有內建的 JSON，不用另外帶套件。

**證明紀錄是數字。** `IDC_PROOF_LOG_PRODUCTION`（0）、`IDC_PROOF_LOG_TEST`（1）。一個 app 建置時就定了是哪一份（ADR-0036），每次呼叫都傳那一個；場合字串由核心照這個數字拿寫死的那一條。

**執行緒。** 每個函式做完才回來。建樹和算證明由 app 放到背景執行緒。

**不做 I/O。** 沒有函式收 PIN、開檔案、連網路、碰 NFC；核心也不讀時鐘，需要現在的時間時由呼叫的人傳進來。

**版本。** `IDC_ABI_VERSION` 在函式改了或拿掉時加一號；輸出的 JSON 多一個鍵不算改（app 讀不認得的鍵會略過，例如 `idc_records_response` 加 `ordinal`、`card_image_version`、`face_permit_expires` 時都沒有加）；`idc_abi_version()` 回傳連結進來的函式庫是哪一版，app 可以在啟動時比對標頭檔的數字。

Android 另外有一層 JNI，把這些 C 函式包成 Kotlin 呼叫得到的函式；那一層在 `android/`，照同樣的規矩釋放和清除。

### 現在的函式

| 函式 | 做什麼 |
|---|---|
| `idc_abi_version` | 連結進來的函式庫的 `IDC_ABI_VERSION` |
| `idc_buf_free` | 把 `idc_buf` 還給核心 |
| `idc_self_check` | 核對七次方 Poseidon 的一組標準答案 |
| `idc_proof_threads` | 查詢給定裝置記憶體預算和 CPU 數時會選擇的執行緒數 |
| `idc_scope_string` | 這份證明紀錄的場合字串（31 個位元組），卡片第一次簽的就是它 |
| `idc_salt_accounts` | 呼叫端為每次過卡的每個帳號各向系統安全亂數來源取 16 個位元組，透過 `random` 陣列交給核心。不得由簽章、卡片資料或時間導出，不寫入診斷紀錄，不跨帳號或過卡重用。長度錯誤、全零或同一份清單裡重複回 `IDC_ERR_SALT`。核心將位元組編成 `salt`，同一份清單用於簽署和送出；重送已簽好的紀錄保留原值 |
| `idc_declaration_code` | 帳號清單和題目的宣告碼（31 個位元組），卡片第二次簽的就是它。清單沒照平台排序、同一個平台兩次、題目不是唯一的寫法，都是 `IDC_ERR_INPUT` |
| `idc_check_challenge` | 只看一個題目能不能用：是唯一的寫法、日期是今天（台灣）。不用 session，給卡片簽宣告碼之前用：app 在感應之前就要拿到題目，那時還沒有讀過卡片（#1004）。它不記住題目；session 仍然要用 `idc_session_check_challenge` 收下同一個題目才算證明 |
| `idc_list_consequence` | 持卡人改過的清單在每個平台上的後果（JSON），給確認的畫面（`spec/list-consequence.md`）。收 `config` 的 `platforms` 和 `card-state` 的回應（照後端送來的原樣）、app 有自己那一份的平台、持卡人的清單、裝置時鐘的現在；讀不懂的回應、不認得的平台上有被遮蔽的帳號（沒有清單帶得走它）、清單裡不是提供改的平台，都是 `IDC_ERR_INPUT`。回傳卡片要簽的整份清單（由呼叫端提供每個帳號的隨機位元組，經 `idc_salt_accounts` 再交給 `idc_declaration_code`）和每一列，或不能簽的理由（`username`、`empty`、`switch_limit`、`daily_limit`）。形狀寫在標頭檔 |
| `idc_card_status` | 這張卡片的現況（JSON），給「你的帳號」那個畫面：上次過卡的日期和到今天幾天、後端今天是不是已經不再寫入這張卡片的紀錄（`card-state` 的 `proofs_on_last_date` 和 `daily_limit`）和一天的上限（畫面上講的次數）、每個提供改的平台現在的帳號、上一次宣告的帳號、更換過幾次、還剩幾次，以及裝置不認得的平台上原樣保留的帳號和被遮蔽的帳號（有被遮蔽的帳號時，app 停下來，請持卡人更新）。輸入和讀法同 `idc_list_consequence`，只是不認得的平台上有被遮蔽的帳號時，這裡讀得出現況，那裡不收；算法是 `spec/list-consequence.md` 的「The card's state, as shown」。它不判斷任何一份清單收不收。讀不懂的回應是 `IDC_ERR_INPUT`，錯誤只有代碼。形狀寫在標頭檔 |
| `idc_short_id` | 匿名編號的短編號：文字形式的前 10 個字元（`spec/scoped-id.md`）。收查現況的請求裡那 52 個字元；不是唯一寫法的匿名編號是 `IDC_ERR_INPUT` |
| `idc_min_app` | 這一版 app 能不能過卡（`spec/min-app.md`）：收 `GET /api/v1/config` 的內文、是哪一個 app（`IDC_CLIENT_ANDROID`、`IDC_CLIENT_IOS`）、app 自己的 build、手機的時鐘，回 `{"verdict":…}`：`ok`（照常）、`ok_until`（照常，帶起算日 `from`）、`stop`（不讀卡、不要 PIN，請更新；也帶起算日 `from`，畫面要寫）、`unreadable`（讀不懂，也不往下）。內文不是 JSON 也是 `unreadable`，不是錯誤 |
| `idc_count` | app 要送的一筆使用統計（`POST /api/v1/counts` 的內文，`spec/counts.md`）：收每個值都是字串的 JSON 物件，系統給的版本號、手機型號不合格式的拿掉，剩下的要是後端會收的一筆，照表的順序寫出來；不是的話是 `IDC_ERR_INPUT`（app 的程式寫錯了，沒有東西可以送）。兩個 app 送的每一筆都經過它 |
| `idc_count_device_id` | 過卡裝置編號：收 app 存著的值（`<編號>.<產生的日子>`）、手機的時鐘、16 個隨機位元組，回這次用的編號，和要不要換掉存著的值（`spec/counts.md`「The card proof device ID」：台灣的日期起算，滿 31 天、日期在今天之後、讀不懂的都換）。核心不存，存由 app 做 |
| `idc_count_took` | 一個計時的步驟花了幾毫秒，換成表上的分級（`lt_1s`、`10s_30s`……） |
| `idc_feedback_device` | app 送回饋時帶的裝置欄位（`docs/api/feedback.md`）：收 `client`（`android`、`ios`）和 app 手上的 `os_version`、`app_version`、`app_build`、`model`，格式不合的拿掉，和 `idc_count` 同一套（build 號碼使用統計不帶，是 1 到 7 位數字），照表的順序寫出來，`app_build` 接在 `app_version` 後面；別的鍵、別的客戶端是 `IDC_ERR_INPUT` |
| `idc_records_response` | 送出後後端的回應（`POST /api/v1/records` 的 201），給完成的畫面（`spec/records-response.md`）：這一筆的 `seq` 和雜湊、這張卡片的順序號碼（`ordinal`，給分享的預填文字）、島民證明頁連結預覽圖的版本號（`card_image_version`，給分享的連結）、換卡面的許可和它的到期時刻（`face_permit`、`face_permit_expires`；核心不讀許可的內容，照原樣交給 app）、後端說每個平台記成什麼（`kinds`、`account_cards`），以及和確認畫面那幾列不同的平台（`mismatches`）。接收後端的回應內文（照後端送來的原樣）和 `idc_list_consequence` 回的 `rows`。201 就是紀錄已經在證明紀錄裡：內文讀不懂不是錯誤，讀不出的欄位是 null。只有 `rows` 不是那個形狀時是 `IDC_ERR_INPUT`。後端的回應裝置沒辦法核對，這個函式只比對，不判斷哪一邊是對的。形狀寫在標頭檔 |
| `idc_session_*` | 一次過卡的檢查、「檢查都通過了」、查現況的請求、證明和送出的請求，見上面那一節的表。每一塊緩衝區由誰釋放寫在標頭檔每個函式的說明裡 |

## 怎麼單獨建置和測試

Rust 版本釘在 `rust-toolchain.toml`，Rust 套件版本記在 Cargo 檔內。裝置出證用的 Spartan2 副本、上游提交與比對方法見 [vendor/README.md](vendor/README.md)。主機建置需要 Rust、Python 3.11、C/C++ 工具鏈、m4、make 和 zlib。電路重建也需要 Node.js。GMP 從 [GNU 的 6.3.0 原始碼封存](https://ftp.gnu.org/gnu/gmp/gmp-6.3.0.tar.xz) 靜態編譯。封存的 SHA-256 釘在 `prover/native/build-gmp.sh`。

在程式庫根目錄執行。選兩個尚未存在的輸出目錄，並預留至少 8 GiB。重建指令核對電路和金鑰，測試使用它產生的兩代證明金鑰和見證資料。

```sh
export IAMREAL_CARD_PROOF_BUILD=/tmp/iamreal-card-proof
export IAMREAL_NATIVE_WITNESS_DIR=/tmp/iamreal-native-witness
circuits/card-proof/rebuild.sh "$IAMREAL_CARD_PROOF_BUILD"
device-core/prover/native/build.sh \
  "$IAMREAL_CARD_PROOF_BUILD" "$IAMREAL_NATIVE_WITNESS_DIR"
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
cd device-core
cargo fmt --check
cargo clippy --locked --release --all-targets -- -D warnings
cargo test --locked --release -- --test-threads=1
```

Linux 用系統的 `m4` 和 `zlib1g-dev`。已有原始碼封存時可用 `GMP_SOURCE_ARCHIVE` 交給建置程式，仍核對同一個 SHA-256。`GMP_SOURCE_CACHE` 指一個跨建置保留的目錄：裡面有封存就不下載，沒有就在下載並核對後留一份。交叉建置時以 `CC`、`CXX`、`AR` 指定目標工具，並在輸出目錄參數後傳入 GMP 的 `--host` 等交叉建置參數。編 app 時用一般的 `cargo build --locked --release`，測試才開測試發證金鑰的 feature。保留 `strip = "debuginfo"` 與 `panic = "unwind"`，分別供 app 連結 C 函式和核心接住 panic。

只測不帶原生函式庫的檢查：

```sh
cargo test --locked -p iamreal-device-checks
```

只跑 C 函式的出證與 `spartan-verify` 核對時，沿用上方的環境變數：

```sh
cargo test --locked --release -p iamreal-device-core --test proof -- --test-threads=1
```

### 後端建樹的程式

兩支都用 `checks/src/tree.rs`，算出的樹根相同。部署的是第二支：

- `checks/src/bin/iamreal-crl-root.rs`：原生的指令，一次算完整棵樹，測試用。
- `checks/examples/crl-tree-step.rs`：一次算一棵子樹，或把子樹的根接成樹根，讓 Worker 在中間做別的事。`checks/build-wasm.sh` 把它編成 `wasm32-wasip1`，位元組不隨程式庫和建置目錄的位置變。它用標準輸入和輸出收發，不匯出收指標的函式，所以 `checks/` 仍然不准 `unsafe`。它放在 `examples/`，因為核心的原始碼不准寫標準輸出（`ios/check-app.sh`）。

### 讀清冊的記憶體

清冊是 app 從資料網域下載的；驗過簽章之前，檔裡的位元組可以是路上任何人放的。所以 `checks/src/crl.rs` 的 `parse_crl` 讀到驗章為止，用的記憶體不隨元素裡放了多少東西而長，只隨檔案的大小長。鏡像最多存 32 MiB 的檔，下面量的是這個大小之內最壞的檔；這個上限是鏡像的，核心自己不看檔案多大（app 交什麼就讀什麼）（[#410](https://github.com/iamreal-tw/iamreal/issues/410)）：

- 不先把一個元素裡的子元素列成 `Vec`，一個一個走。一個延伸欄位只看前兩三個子元素，後面還有東西就不是 DER
- 每一筆廢止只留序號的切片（兩個字）。每一筆的延伸欄位讀完就丟，只記第一筆有問題的是哪一筆、什麼原因：各筆依序看，第一筆有問題的決定結果

量法是 `checks/examples/crl_size.rs`，一個檔一個程序，記憶體高點用系統的 `time` 看（整個程序的，含檔案本身的 32 MiB）：

```sh
cargo build --release -p iamreal-device-checks --example crl_size
for f in DIR/*.crl; do /usr/bin/time -l target/release/examples/crl_size "$f"; done   # macOS；Linux 用 /usr/bin/time -v
```

檔由 `go run ./crl/internal/crltest/makelarge -out DIR` 寫（在程式庫的根目錄），都在 32 MiB 之內，用沒有人信任的金鑰簽。2026-11-26，Apple Silicon，release 建置：

| 檔 | 改之前的高點 | 現在的高點 |
|---|---|---|
| 一個清冊延伸欄位，OID 後面 16,776,000 個 NULL | 547.9 MiB | 33.8 MiB |
| 1,118,000 筆廢止，每筆一個延伸欄位 | 249.9 MiB | 53.0 MiB |
| 1,677,697 筆廢止，沒有延伸欄位 | 99.2 MiB | 61.5 MiB |
| 1,765,000 筆廢止，序號沒有內容（一個檔裝得下的最多筆數） | 沒有量 | 62.8 MiB |
| 對照：線上的 G2（2026-11-26 17 時，339,764 把鍵，可用，16.8 MB） | 沒有量 | 60.6 MiB |
| 其餘九個檔（一筆或 `tbsCertList` 後面 1,677 萬個 NULL、305 萬個延伸欄位、很長的 OID、清冊編號、序號、發證者名稱） | 33.8 到 33.9 MiB | 33.8 MiB |

- **32 MiB 之內現在最高是 62.8 MiB**：檔案 32 MiB，加上 177 萬筆的序號切片（每筆 16 個位元組，`Vec` 加倍的那一刻新舊兩份）
- 簽章驗得過之後才配置每一筆的鍵和找重複用的集合：那時位元組是內政部簽的。這一段沒有改；上表只有線上的 G2 那一列走到這裡
- 這是 `checks/` 自己的數字。app 裡還要加上 app 讀進來的那一份檔案和 `prover/` 之後建樹用的，沒有在手機上量過

### 測試讀什麼

- `checks/tests/` 從 `spec/vectors/` 讀算法、憑證和清冊的標準答案。樹的測試把四執行緒和單執行緒的結果與同一份標準答案比對。
- `prover/tests/session.rs` 走 C 函式，核對檢查的順序，以及何時能拿到查現況的請求。
- `prover/tests/proof.rs` 用 `circuit-inputs.json` 的假卡與 `circuit-inputs-circom.json` 的公開輸入，驗證兩代電路的單執行緒與多執行緒證明。每一代都把同一組輸入在兩個新行程算證明，逐一比對 Hyrax 的列承諾，並檢查出證時沒有額外輸出。暫存測試涵蓋成功、解壓失敗、取消及啟動時清理空檔案。
- `prover/tests/c_link.rs` 用公開標頭檔編譯、連結和執行 C 程式。
