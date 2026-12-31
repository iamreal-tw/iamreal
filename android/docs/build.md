## 怎麼單獨建置

需要 JDK 17、Android SDK（`ANDROID_HOME` 指到它，裝好 NDK、build-tools、platform）、rustup，以及電路和原生見證程式的工具鏈。從程式庫根目錄執行。重建電路和金鑰須預留至少 8 GiB。已有重建輸出時，可用 `IAMREAL_CARD_PROOF_BUILD` 指到其絕對路徑。換了電路之後，先移掉舊的 `android/build/card-proof` 再重建。 [電路工具鏈](../../circuits/card-proof/README.md) · [原生見證程式](../../device-core/README.md#怎麼單獨建置和測試)

```sh
mkdir -p android/build
circuits/card-proof/rebuild.sh "$PWD/android/build/card-proof"
(cd device-core && rustup target add aarch64-linux-android x86_64-linux-android)
cd android
./gradlew build :app:lintRelease :app:lintTrial
```

`build` 做的事：

1. `build-native.sh` 編出 circom 見證程式和 Rust 核心，再用 NDK 連結 JNI 函式庫
2. 做出四個安裝檔：`app/build/outputs/apk/debug/app-debug.apk`、`app/build/outputs/apk/release/app-release-unsigned.apk`、`app/build/outputs/apk/trial/app-trial-unsigned.apk`（後兩個沒有簽章；簽章和上傳在 GitHub Actions，ADR-0036），和只給模擬器測試的 `app/build/outputs/apk/fake/app-fake.apk`（識別碼 `tw.iamreal.app.dev.fake`，不會上傳到任何地方）
3. 跑單元測試、debug 的 lint、上面的檢查

拉取請求的檢查（`.github/workflows/checks.yml` 的 `android`）在 Linux 上跑的就是這幾行。`:app:lintRelease` 和 `:app:lintTrial` 讓正式 app 和測試 app 都產生各自的完整 lint 報告。有錯誤時建置會失敗。

### 測試

`./gradlew test`。測試在這台機器的 JVM 上跑，不需要模擬器。全部的測試跑在開發用 build（`testDebugUnitTest`）；正式 app 和測試 app 另外各跑一次 `BuildTest`（`testReleaseUnitTest`、`testTrialUnitTest`）：每個 build type 的 `Environment.kt` 不同，連哪個網站、簽哪一份證明紀錄要在它自己的 build 裡看。`BuildTest` 核對每個 build type 連自己的網站、讀自己的 app 網域、核心給它的場合字串是 `spec/vectors/scope.json` 裡它那一份證明紀錄的那一條（`onTestSite` 裡的是測試網站和測試的證明紀錄，正式 app 是正式網站和正式的證明紀錄），測試 app 和開發用 build 在 `onTestSite` 裡、正式 app 不在，畫不畫「測試網站」的標示和它一致；「到 Google Play 更新」開它自己的商店頁，開發用 build 沒有。`build-native.sh host` 把同一份 Rust 和同一份 JNI 的程式編成這台機器的函式庫，Kotlin 的 `DeviceCore` 載入它。測試讀 `spec/vectors/` 的標準答案，不複製。`SubmitAnswerTest` 對著本機只答一次的假後端送出：201 的內文中途斷線或超過 1 MiB 時，`Backend.submit` 給沒有位元組、不是 `network`，交給核心讀是「什麼都沒說」（完成畫面只說記下了，#264）。`PausedTest`、`PausedViewTest` 測停止收過卡（#394）：`config` 說 `paused` 時連線就停下，不到輸入 PIN 的畫面；`challenges`、`records` 對著本機的假後端回 `503` `paused` 時，畫面是 `stops.paused`，只給重新開始。主畫面每次打開（和回到 app 時）都再問一次 `config`，用來在開始之前說停止收過卡。`BusyTest`、`BusyViewTest` 測人太多（ADR-0026，#419），對著本機的假後端，被擋的請求照後端的樣子回 `429` `rate_limited` 或 `503` `busy`：按主畫面開始過卡的按鈕時問一次帶開始記號的 `config?start`，被擋時過卡停在這裡。有回應就用這一份，不再問第二次；題目在背景拿，第一個畫面不等它，感應之前才等。沒有回應或讀不懂時問一次不帶記號的 `config`，「重新輸入 PIN 碼」開始的過卡不經過主畫面，也是問這一次；後者被擋時用開始時拿到的那一份。卡片現況、題目、送出被擋時過卡不結束：`BusyTest` 用 `spec/vectors/` 的一張卡片（測試的發證金鑰）和測試用的核心走完一次過卡，三個請求各被擋一次、各再送一次（題目在感應之前被擋，app 沒有等卡片），卡片總共感應一次、交出 PIN 一次，再送的卡片現況和紀錄和第一次逐位元組相同。`ChallengeFirstTest` 用同一張卡片和同一個假後端（兩個測試共用的在 `VectorCardProofFixture`）測題目在連線時、下載清冊索引之前拿（#553，`docs/api/card-proof.md`「`POST /api/v1/challenges`」）：清冊在下載之後換了（假後端只收換之前發的題目）照樣送出、只要一個題目；感應距離拿題目不到 3 分鐘（`CardProof.HELD_CHALLENGE_MS`）就用同一個，重做時也簽同一個；滿 3 分鐘、時鐘倒退、跨過午夜時再拿一個；連線時那一次被擋（`429`、`503` `busy`、`paused`、`500`）時照常往下、不送使用統計，感應之前再拿；感應之後、確認之前跨過午夜，停下來、不送出。`OneTapTest` 用同一張卡片測只感應一次的過卡（#1004、#947）：先問伺服器，再感應，簽好之後才下載清冊，檢查都通過才查現況；憑證沒過，卡片沒有拿到 PIN，伺服器什麼都沒收到；清冊沒過，簽章清掉，沒有一個請求指得出是哪一張卡片；卡片接受過的 PIN 只給那一張；卡片簽的清單就是送出的清單，現況只問一次，確認之後不再等卡片；取消，或簽完滿 5 分鐘時，app 清除簽章、不送出；卡片回 PIN 不正確（帶著剩下的次數）或鎖住時，過卡就結束，感應中斷時不結束；PIN 沒有計時；在拿題目、等卡片、讀卡、下載清冊、查現況時離開 app，PIN 都清掉，還沒拿到 PIN 的卡片不會拿到；卡片的現況是另一個帳號時，選了別的清單才再感應一次；在不認得的平台上有帳號時，卡片簽過的清單送不出去；沒簽過的清單也送不出去；改打另一個 PIN 之後，卡片有沒有接受過前一個就不算數。`BusyViewTest` 檢查這三處的句子是 `stops.too_many`、按鈕是「再試一次」，送出被擋時不是「送出失敗」那一句。`DailyLimitTest` 用同一張卡片和同一個假後端測一天的上限是 `card-state` 回的 `daily_limit`（ADR-0018），不是 3：上限是 1、3、20 時，到第 4 步已經滿的，「今天已經到了一天的上限」那一句講這個數字、清單不能送；查現況時還沒滿、送出時被後端以 `daily_limit` 擋下的，第 5 步那一句也講查現況時的數字。`AppNameTest` 讀 `design/copy/app.md`，核對三種 app 圖示下面的名稱各自和它寫的相同、`app.json` 的名稱是三種 app 各一個，三個名稱都不同。`AppCopyTest` 核對 `design/copy/app.md` 和 `app.json` 雙向逐字相同：JSON 的每一個值是 Markdown 某個程式碼區塊的一行，那些區塊的每一行也都是 JSON 的一個值。`FeedbackTest`、`FeedbackSendTest`、`ReportViewTest` 測意見回饋（[意見回饋](feedback.md)）。`SecureChannelTest` 跑 `spec/vectors/card-channel.json` 的每一案（假的金鑰素材）。`GpkiCardTest` 對一張在測試裡模擬的卡片送指令：卡片那一端照 `spec/card-channel.md` 核對每一道加密指令的 MAC、用它自己數的計數器解密，所以計數器少算一道指令，下一道就被拒絕；測的是通道建立不起來時不回送認證、不送 PIN，第一代的卡片停下來，PIN 被拒絕或卡片在送 PIN 時離開都不重送，「取消」在下一道指令之前停下。app 寫在程式裡的金鑰素材是不是真卡片的，只有真卡片測得出來（[真卡片的測試清單](card-reading.md#真卡片的測試清單)）。`CountsTest` 測使用統計（`flow/Counts.kt`）：過卡裝置編號照 `spec/vectors/counts.json` 的 `device_ids` 換（規則在核心，`idc_count_device_id`）、一筆使用統計帶什麼不帶什麼、版本和型號不合格式的拿掉、每一步只送一次、停下來之後不再送、伺服器的代碼表上沒有的送 `server_other`、送不出去時過卡照常；完成之後的兩個動作只在 `done` 之後、停下來之後不送，送出的欄位和 `spec/vectors/counts.json` 裡 Android 的那幾案相同；`CardProof` 停下來的每一種都有表上的原因（核心組得出內文才算），感應的每一種失敗送的是 stop、retry 還是感應中途掉線的動作，`config` 停止收過卡、沒有回應、版本太舊各送什麼。`RecordedCounts` 是測試記下使用統計的那一份。`KeptProofsTest` 測手機記著的島民證明（`home/KeptProofs.kt`，假的伺服器和記憶體裡的儲存）：做完過卡換成這次取得的島民證明、停用島民證明時刪除手機上保存的內容、換一張卡時圖也換掉；之後查詢 `card-page` 再下載圖，查詢失敗時下載這次的版本的圖；往下拉只看同一張、沒有這一張就全部刪除、查詢失敗或讀不懂時不變，沒有記下第幾張又對到幾張卡片時也不變；圖存不進手機時不當成已經有這個版本的圖；忘記之後什麼都不留，在那之後才回來的回應，不會把島民證明寫回手機；選了卡面之後，保存的卡面和連結預覽圖的版本號換成新的，預覽圖存成卡的圖，沒有預覽圖時下載新版本的圖；替別張卡選的卡面，不動手機上保存的內容。`HomeViewTest` 測主畫面說哪幾句：天數、今天、超過 90 天的那一句和按鈕的順序（「換一張卡面」在最前面）、分享的文字、提醒的日子、詢問的區塊、沒有島民證明時的提醒那一行。`ReminderModelTest` 測問了之後按哪一顆、存了什麼、到期那一句、關掉提醒。`FaceListTest` 測讀卡面清單（`faces/FaceList.kt`）：照伺服器的順序、代碼或縮圖路徑不合格式的卡面不列入、署名的連結只收 https、讀不懂時沒有清單。`FaceChoiceTest` 對著假的伺服器測選卡面（`faces/FaceChoice.kt`）：有許可時在那一列點了就是選了，點好幾張時只送出最後那一張，而且只送出一次，點回原本的卡面時什麼都不問，送出的途中點了另一張時，接著再送出一次；卡面頁上不論有沒有許可都只問預覽，從卡面頁回去時放掉點過的，按「換成這一張」才送出一次；沒點就不送 `card-face`；許可過期（手機的時鐘，或伺服器回 `permit_expired`、`permit_unknown`）時卡換回原本的、刪除許可，其他原因時向伺服器查詢一次 `card-page`，卡換成伺服器說的那一張、記錄代碼和請求編號，許可留著，可以再點一張；沒有收到回應，但伺服器其實已經換好時，當成換好了；`card-page` 也查不到時，卡換回先前知道的那一張，再點這一張也會送出；往下之前再查詢一次，查不到就不往下；預覽拿不到時照樣算點了那一張，卡的位置空著；過卡之後自動換的那一張沒換成時，不論原因都是「沒有換成」；卡面頁向伺服器查詢 `card-page` 今天的筆數，到上限時帶出上限的數字，查詢失敗時當成沒有上限。`FacesViewTest` 測兩個畫面說哪幾句，句子都從 `card-proof.json` 讀：沒有清單時那一句、署名有連結時是連結、許可過期的那一句和其他原因的代碼（和請求編號）在按鈕上面、「沒有換成」那一句在卡下面、有許可時「上一步」「換成這一張」、現在的那一張寫「使用中」、送出之前就有帳號時沒有那一列、帳號沒變時「完成」、沒有許可或過期時「更新島民證明後換上」、按鈕上面沒有別的字、到上限或停止收過卡時按鈕不能按。`BackupTest` 讀 `AndroidManifest.xml` 和 `data_extraction_rules.xml`，核對 app 的資料不進備份。`ThemeTest` 讀 `design/tokens.json`，核對 `ui/Theme.kt` 和 `res/values/colors.xml`（視窗和 Android 12 起系統的啟動畫面用的顏色）寫的每一個數值和同名的那一個相同，並核對 app 的圖示（[圖示](icon.md)）。

這台機器的函式庫是測試用的那一種（`build-native.sh` 的 `test-issuers`：`device-core/` 開 cargo feature `test-issuers`，多一個收測試發證金鑰開 session 的函式 `idc_testing_session_open`，其餘和 app 連結的相同）：標準答案裡的憑證是測試金鑰簽的，不是內政部簽的。`SessionTest` 用它拿 `circuit-inputs.json` 的一張卡片從 Kotlin 走完一次過卡在核心裡的每一步：檢查憑證、選清冊和檢查清冊、建樹、核對內建的檔案、查現況的請求和短編號、算證明和送出的請求，並跑 `list-consequence.json`、`card-status.json` 的每一案。`AnswerTest` 跑 `records-response.json` 的每一案：送出後後端的回應由核心讀（`idc_records_response`），app 拿到的 `seq`、雜湊、每個平台記成什麼、和確認畫面不同的平台，和標準答案相同。`RouteTest` 檢查每一種過卡走哪幾個畫面、畫面上寫第幾步和共幾步。`DoneViewTest` 檢查送出之後畫面上寫哪幾句（`design/copy/card-proof.json` 的哪幾個鍵）：掛到個人檔案、停用島民證明之後主畫面上的那兩句，超過一個平台時各不同的地方；以及對後端的回應：和確認時相同、讀不出每個平台記成什麼（「你的島民證明」標題上面說明原因的那一句）、別的卡片也宣告了同一個帳號、和確認時不同的每一種。後端是誠實的時候模擬器上遇不到最後一種，所以在這裡測。

測到的：Kotlin 到 JNI 到核心這條路的每一個函式、代碼變成例外、傳進去的位元組呼叫後沒有被改、app 自己開的 session 不認測試金鑰。測不到的：Android 上由 NDK 連結的 `.so`和畫面。那兩樣由下面模擬器的測試看。

### 模擬器上過一次卡

`test/card-proof.ts`：在模擬器上照持卡人的方式（點按、打字）過卡，每一次都核對畫面上寫的第幾步、共幾步（[來意和步數](purpose-and-steps.md)）。形狀照 `web/test/worker-card-proof.ts`，把瀏覽器換成模擬器。

**整套測試分成八份**（[#1034](https://github.com/iamreal-tw/iamreal/issues/1034)），在 GitHub 上八台機器同時跑，在電腦上一份接一份。哪一段在哪一份，寫在 `test/parts.ts` 的表：每一段剛好在一份裡。每一份開始時，後端、卡片、手機都是全新的；第一段需要手機上已經有島民證明的那幾份，先用最短的走法自己取得一張，開啟提醒。`test/flow.ts` 跑其中一份或全部。全部跑完之後，它核對八份做過的段落合起來正好是整張表，少一份、少一段都不算通過。要改成別的份數，改 `test/parts.ts` 的 `PARTS`，和 `.github/workflows/android-flow.yml` 裡的份數；兩邊不同時，`worker/test/` 的測試不會通過。

每一份的程式從 `test/card-proof.ts` 開始（`test/flow.ts` 執行它，跑一次是一份）：建置並安裝 app，照 `test/parts.ts` 的順序跑這一份的每一段，最後核對 app 送出的請求和它在模擬器上留下的檔案。每一段各有一個檔，放在 `test/sections/`，檔名是段的名稱改成小寫加連字號（`firstProof` 是 `first-proof.ts`）；各段共用的程式放在 `test/tools/`，照用途分檔（測試的伺服器、讀畫面和點按、過卡的每一步、截圖、核對使用統計），完整的清單寫在 `test/card-proof.ts` 開頭的註解。

八份合起來，留下紀錄的過卡有下面七次（每一份自己準備的那一張不算）：

1. 第一次取得 `@alice`：6 步，感應兩次
2. 從主畫面按「更新島民證明」：一個畫面，不寫步數，簽好就送出，沒有「確認公開」
3. 從主畫面換卡面，按「更新島民證明後換上」：和更新相同，送出後換上那張卡面
4. 第一次取得的隔天，手機已經忘記這張島民證明，從主畫面的介紹按「取得我的島民證明」，填的帳號和卡片現在的不同：app 顯示卡片現在的帳號和三個選擇，選「更新島民證明」。這份清單卡片還沒有簽過，所以多感應一次，順利時一共三次；測試在這裡還貼了另一張卡、讓卡片中途離開一次，所以核對的是五次。做完之後，手機重新保存這張島民證明
5. 從設定改成 `@bob`：4 步，感應一次
6. 從設定按「我換了新的自然人憑證」，用另一張卡片取得 `@bob` 的島民證明：6 步，感應兩次。這張卡片的憑證帶電子郵件（主體別名，ADR-0011），第一張沒有。帳號已經填好，放連結的那一步寫著要換掉舊的連結，做完之後手機保存的是新的這一張
7. 從設定停用新卡片上列著 `@bob` 的島民證明：2 步，感應一次；按「上一步」看過卡片現在的帳號之後是 3 步。做完回到主畫面的介紹，最上面寫著停用島民證明之後的那兩句，重開 app 之後就不再顯示

每一次都核對感應了幾次、卡片收到幾次 PIN、送出了幾次紀錄。會停在「確認公開」或「確認停用」的過卡，這個畫面出現時還沒有送出紀錄，app 也沒有在等卡片，按下按鈕之後不再感應。第一次取得、改成別的帳號、停用島民證明時，也核對查卡片現況的請求只送了一次。

卡片有了紀錄之後，下面幾次過卡走到一半，都沒有留下紀錄；手機上原本有島民證明的，也還在：

- 更新時，卡片簽好、紀錄還沒送出就離開 app：回來時在主畫面，最上面寫這次沒有完成
- 當天已經有三筆紀錄時按「更新島民證明」：簽完顯示一天的上限，按「重新放上連結」打開第 6 步，畫面上不寫第幾步
- 手機上沒有島民證明，按「取得我的島民證明」，填的正好是卡片現在的帳號：直接到「確認公開」（第 4 步，共 4 步），按「取消」
- 按「更新島民證明」，但卡片沒有帳號（測試的伺服器把卡片的現況換成第一筆紀錄之前的那一份）：app 顯示填帳號的畫面，填了之後多感應一次，到「確認公開」（第 3 步，共 5 步）按「取消」。同一種情況再走幾次：多感應時貼安全通道建立不起來的卡，按鈕只有「回到開頭」；停在填帳號的畫面離開 app，回來要重新輸入 PIN；卡片簽完滿 5 分鐘，回到主畫面
- 更新時貼另一張自然人憑證（[#1017](https://github.com/iamreal-tw/iamreal/issues/1017)）：那張卡片沒有帳號時，顯示「這是另一張自然人憑證」，按「用這張卡取得島民證明」會先到「確認公開」，不會自己送出；貼過期的卡，按鈕是「換一張卡片」和「取消」。換成新卡片之後再貼舊卡片，兩張宣告的帳號相同，app 也不送出，顯示舊卡片現在的帳號

- **後端和卡片的金鑰是 `web/test/app-backend.ts` 的**（Android 和 iOS 的測試共用）：它起本機的 Worker（`worker/test/harness.ts` 的測試建置：測試的發證金鑰、假的內政部、可調的時鐘），用 `web/test/fixtures` 當場產生卡片的金鑰和憑證，寫成 `web/test-output/app/backend.json`，再把這裡的測試當成它的指令跑起來。這裡的測試只讀那個檔、講 HTTP，不引用 `web/`、`worker/` 的程式
- **卡片是假的**：`app/src/fake/…/FakeCard.kt`，用那把測試金鑰簽章。每一次感應向測試問「現在貼上來的是哪一張卡」，所以測試決定什麼時候貼卡、貼哪一張
- **app 是 build type `fake`**：`src/fake/` 換掉 `src/real/`（假卡片、連 `127.0.0.1:18169`、認測試金鑰的 session），原生函式庫是測試用的那一種。其他的程式和發出去的 app 是同一份
- **打開 app 先看到開場畫面**：開場只有 1.2 秒，從外面讀一次畫面可能比它久（#983）。build type `fake` 的 `FirstScreen.kt` 把 app 畫出來的第一個畫面上的字寫進 log，測試讀那一行，核對是「島民證明」和「iamreal.tw」。它從外面看 `MainActivity`，app 自己的程式和開場的長度沒有為了測試改
- 測試關掉模擬器的網路，只把模擬器的 18169 埠轉到本機的伺服器（`adb reverse`）：app 連得到的只有它。第 6 步打開 Threads 個人檔案的瀏覽器因此不會真的連出去
- 主畫面的「找附近的戶政事務所」：看系統打開的網址是地圖的搜尋。模擬器上沒有地圖 app，所以測到的是改開地圖網站的那一條路；交給地圖 app 的那一條要在真手機上按一次
- 輸入 PIN 之前填帳號的畫面：什麼都不填時按「下一步」不往下（寫法不對、不送出請求由 `OneTapTest` 測）。在「確認公開」按「上一步」回到「你的 Threads 帳號」，照卡片的現況顯示，欄位照剛才填的；改成別的帳號時，再按一次「上一步」會看到三個選擇。選的和卡片簽過的相同，就直接回到「確認公開」，不再感應。第一次過卡時，測試在「確認公開」點「隱私權說明」，看系統打開的網址，再回到 app 繼續送出
- 「放到 Threads 個人檔案」只在帳號是新的或改過時出現，測試裡是第一次取得、改成別的帳號、換了新的自然人憑證這三次。按鈕：複製連結、打開 Threads 的個人檔案（看系統打開的網址）；「完成」回到主畫面，最上面寫這次做完的事，app 重開之後就不再顯示
- 主畫面（#731）：每一次過卡從主畫面開始。第一次過卡之前是介紹：「取得我的島民證明」不用捲動就看得到，圖讀成一句，並核對兩個問題展開後的每一句。第一次過卡完成之後：卡讀成卡的那一句、「今天」、提醒的日子；點卡打開它的頁面，「分享到 Threads」打開 Threads 的 web intent（看系統打開的網址：預填兩行，第一行是帶順序號碼和 Threads 帳號的那一句，號碼和 Worker 上那一頁寫的相同；第二行是這張島民證明接 `?v=` 的網址，版本號和那一頁的預覽圖相同），旁邊分享符號的小按鈕叫出系統的分享面板，面板上顯示同一段文字；「放到 Threads 個人檔案上」是沒有第幾步的第 6 步，「完成」回到主畫面；拿掉 `adb reverse` 讓 app 完全連不到伺服器再重開，卡照樣在，重開時沒有送出任何帶短編號的請求。手機上多出的檔案只有 `island_proof.xml`（伺服器畫得出卡的圖時加上 `island_proof_card.png`），裡面只有短編號、帳號和其他公開的值，沒有 PIN、姓名、憑證。換過卡面之後往下拉：`card-page` 問了一次、卡還在；測試的伺服器回 `404` `proof_unknown` 時，app 刪除保存的全部內容，回到介紹（測試接著還原這些檔案）。從主畫面打開設定，改帳號、換了新的自然人憑證、停用島民證明、讓手機忘記島民證明這幾行都在：「讓這支手機忘記這張島民證明」先問一次，「取消」不刪，「忘記」之後手機上沒有那些檔、那幾行不見，關掉設定是主畫面的介紹，畫面上沒有那個帳號。最後核對 app 送到 `/api/` 的每一個請求的網址都沒有短編號
- 「選一張卡面」和卡面頁（#728），使用測試的後端列出的兩張卡面。第一次取得時，伺服器照一般網路的時間回應（`ANSWERS_IN`），app 在送出成功之前就收到第一個分類的縮圖。滑到下一個分類、點一張，只是預覽，不送出 `card-face`；按「選這張卡面」送出一次，接著到「放到 Threads 個人檔案」。換了新的自然人憑證那一次不點卡面，直接按「選這張卡面」，不送出 `card-face`。測試的後端有一把編出來的簽許可密鑰，所以許可是三個月的那一種，app 會存下來（[換卡面的許可](face-permit.md)）。從主畫面按「換一張卡面」（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）：先把 app 整個關掉重開，卡面頁的按鈕是「換成這一張」，不問今天的筆數；點一張、按「換成這一張」回到主畫面，`card-face` 送出一次，請求的內容只有許可和卡面兩個鍵，島民證明頁換成那一張，中間沒有感應卡片、沒有輸入 PIN 碼，也沒有多一筆紀錄；再換一張也一樣。測試把手機存的到期時刻改成剛過去的一秒再重開（不調時鐘：調三個月提醒會響，過卡裝置編號也會換）：卡面頁是「更新島民證明後換上」，手機上的許可刪掉了，島民證明還在。接著：分類和 `GET /api/v1/faces` 回的相同，沒點之前按鈕不能按，點一張之後返回主畫面，不送出 `card-face`；點一張再按「更新島民證明後換上」，簽好就送出，送出之後自動換上這張卡面，只換一次，島民證明頁、手機上保存的內容、分享的連結都是新的，手機存的換成新的許可。最後測試把那一次更新之前的許可放回手機（另一支手機過了卡，這支還留著舊的）：點一張、按「換成這一張」，後端不收，畫面換成「更新島民證明後換上」、點的那一張留著當預覽、不寫錯誤，手機上的許可刪掉，卡面是原本的；今天已經三筆，所以頁面寫明天才能換，按鈕不能按。
- 卡面停止提供與禁止使用（[#1693](https://github.com/iamreal-tw/iamreal/issues/1693)），在「換一張卡面」之前，用手機存著的許可換卡面、不感應：`app-backend.ts` 的 `PUT /__app-test/face` 照維護者的操作停止或恢復提供、禁止或解除禁止、指定網站預設。停止提供後往下拉，卡還是原本的卡面；卡面頁寫「你目前使用的卡面已停止提供。換成其他卡面後，就無法再選回這張卡面。」，每個分類都沒有那一張。再禁止：卡改成後端自己畫的那一張；網站預設指定官方卡面時改成它，卡面頁沒有那一句。解除禁止：沒改選的卡回到原本的卡面，仍然停止提供，那一句又出現。停止提供期間打開它的卡面連結，留在主畫面、不預覽；恢復提供後那一張回到清單。提供中被禁止，清單裡也沒有它；禁止期間改選另一張，解除後維持新的。從停止提供的卡面換走之後，清單裡沒有它。卡面頁打開之後才停止提供、再按「換成這一張」：後端回 `face_unknown`，卡和許可不變。`card-page` 沒有回應時，手機存的不變；`card-image` 沒有回應時，卡面照樣更新，主畫面自己畫卡。刪帳和停用設計師在 app 看來和停止提供相同，沒有另外模擬
- 沒測到的：系統不允許通知的時候。模擬器是 Android 10，不會問通知的權限；整條路在真手機上走（[真卡片的測試清單](card-reading.md#真卡片的測試清單)）
- 畫面用 `uiautomator dump` 讀，預期的每一句從 `design/copy/card-proof.json` 讀，逐字比對
- 簽署時貼另一張卡，和第一步讀過的不同：畫面說不是同一張卡，假卡片沒有被交到 PIN。卡片接受 PIN 之後離開，再貼另一張也一樣；換回原本那一張就簽好。第一步讀完卡片時，也按過一次「換一張卡片」。隔天多感應的那一次，同樣貼過另一張卡
- 多感應的那一次重新輸入 PIN：步數不往回跳；在面板按「取消」之後改一個字；貼另一張卡（假卡片沒有被交到 PIN，欄位不能改）；按「上一步」之後要重新輸入；卡片接受 PIN 之後離開，再感應一次就簽好
- 貼一次「安全通道建立不起來」的卡（[#365](https://github.com/iamreal-tw/iamreal/issues/365)）：假卡片沒有被交到 PIN，停在「用自然人憑證簽署」，按鈕是「重新輸入 PIN 碼」，沒有「再感應一次」；按了之後從感應卡片重新開始，填過的帳號還在，PIN 的欄位是空的
- 過卡被打斷的每一種（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），用的都是還沒有紀錄的卡片：假卡片在讀取途中、送 PIN 的那一刻、接受 PIN 之後離開（都留在這一次過卡，不算 PIN 不正確）；卡片接受過 PIN 之後按「上一步」再輸入一次，或簽章途中在面板按「取消」、改過欄位裡的一個字，送 PIN 時卡片離開：欄位清空，要重新輸入，沒有「再感應一次」；卡片回 PIN 不正確，剩 2 次、剩 1 次、沒有回次數、這一次讓卡片鎖住，各一次：都回到主畫面，最上面是 `design/copy/card-proof.md`「PIN 碼不正確之後」的那幾句，第二行是遮過的姓名，完整的姓名不在畫面上；再開始時欄位是空的；卡片本來就鎖著；感應之前 NFC 被關掉；PIN 留著等「再感應一次」時下拉通知再收起來（PIN 還在）；卡片簽完、停在「確認公開」時切到背景再回來（還在「確認公開」），和把模擬器的時鐘調快 6 分鐘（app 自己回到主畫面，最上面寫簽完太久沒有確認的那一句）；`am force-stop` 之後重開（從主畫面來）。每一種都數假卡片被交到幾次 PIN：送 PIN 時掉線之後 app 不會自己再送
- PIN 沒有計時（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：調快模擬器的時鐘，app 一直開在前面，PIN 留在欄位裡一小時，還在，照樣感應、簽好。題目太舊時，感應之前另外拿一個；這時按系統的返回鍵，畫面和 PIN 都不變。「下一步」連按兩下，第二下落在剛出現的「確認公開」的按鈕上，沒有送出紀錄
- 手機上有 PIN 時離開 app（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：[什麼算離開 app](pin-certificate-signature.md#什麼算離開-app)那張表裡標「模擬器」的每一種。離開的時候分別是：PIN 在欄位裡、面板在等卡片、PIN 留著等「再感應一次」、卡片簽完正在查現況、停在「你的 Threads 帳號」。前三種回來時欄位是空的，沒有面板，也沒有說 PIN 還在；查現況那一次照樣到「確認公開」（更新時離開則是這一次不做了，見上面）；停在「你的 Threads 帳號」時填別的帳號，要重新輸入 PIN。離開之後，卡片沒有收到 PIN
- 最低版本：測試改寫後端 `config` 的 `min_app` 再交給 app（測試的 build 是 1）。起算日是明天時主畫面最上面有提醒和開 Google Play 的按鈕，照常能往下；畫面停在主畫面、把模擬器的時鐘調到起算日，按下「取得我的島民證明」就換成「這一版需要更新」；輸入 PIN 之後才到起算日，也在等卡片之前換成那個畫面；起算日是今天時一打開就是那個畫面，沒有「取得我的島民證明」。`min_app` 讀不懂、`config` 沒有回應：按下之後留在主畫面，最上面寫網頁版的那一句
- 沒有 NFC 的手機：假卡片在感應時說沒有 NFC，和 app 一打開就問到沒有，兩條路都換成「這支手機不能感應卡片」。NFC 只是關著的：第一步和輸入 PIN 的畫面都寫 NFC 關著，打開之後回到 app，按鈕就回來了
- 隔天的兩筆紀錄（填了別的帳號之後的更新、改成別的帳號）：把後端的時鐘和模擬器的時鐘都調到明天（測試結束時把模擬器的調回來）
- 使用統計（[#433](https://github.com/iamreal-tw/iamreal/issues/433)）：測試中間那台伺服器記下 app 送的每一筆使用統計和每一次送出的 `device_id`，最後核對：每一筆是 Android 的、只有表上的欄位，沒有帳號、短編號、PIN、姓名、憑證；過卡統計的系統版本是模擬器的 10，fake 的 build 版本是 `dev`、不合格式所以不帶；每一次過完卡都送了每一步一次（從 `open` 到 `done`；再次過卡的那一次開始時被擋過，從 `read` 起）和三個計時的步驟；被打斷的那幾種送了對的原因和感應中途掉線的動作（哪一段會有哪些原因，寫在 `test/parts.ts`）；第一次過完卡，在「放到 Threads 個人檔案」按「複製連結」送一筆，帶那一次的嘗試編號，主畫面的「用其他 app 分享」按一次送一筆，不帶編號或裝置資料；主畫面的「分享到 Threads」和用返回鍵離開 app 再打開後按的「複製連結」都不送；每一次送出都帶著使用統計的過卡裝置編號。app 存的檔多一個 `card_proof_device_id.xml`，裡面只有一個編號和它的日期
- 意見回饋（[#618](https://github.com/iamreal-tw/iamreal/issues/618)，[意見回饋](feedback.md)），卡片還沒有紀錄：從主畫面的設定頁打開表單（這時手機上沒有保存島民證明，設定沒有和島民證明有關的那幾行），表單的每一句和 `design/copy/app.json` 逐字相同，畫面上沒有模擬器的型號（裝置的欄位不列出來），沒有填寫內文時，「送出」按不下去。測試在這裡產生一張 4,000×3,000 的 JPEG，EXIF 裡有拍攝地點和相機（`test/photo.ts`），推到模擬器的下載資料夾；Android 10 沒有照片選擇器，測試改從系統的選擇檔案畫面裡的「Downloads」選取圖片。先寫好內文，選一個副檔名是 `.png`、內容不是圖片的檔案：沒有格子，「送出」上方是「只能附 PNG 或 JPEG 的圖片。」；再選一次時這一句消失。接著一次選三張（長按第一張、點另外兩張、按「SELECT」）：兩張需要一些時間重新存檔的雜訊 PNG（4,000×4,000），和一張直式照片。三格照選取的順序排列；第三格要等前兩張重新存檔完成，在那之前是「處理中」（這時測試把 app 重新存檔的執行緒調到最低的優先順序，再讓模擬器的每個核心都忙著，「處理中」才會停留到讀得到）、沒有「移除」，「送出」和「選擇截圖」都按不下去。三格都變成縮圖之後，大小相同、排成一列，螢幕閱讀器的名稱依序是「截圖 1」「移除截圖 1」到「截圖 3」「移除截圖 3」；測試讀取螢幕的像素：直式照片的縮圖是整張照片，從格子的上緣到下緣，左右兩邊露出格子的淺灰。按第一張的「移除」，剩下的兩格重新編號，focus 在「選擇截圖」；再選一張橫式照片（要送出的那一張），它排在最後，縮圖是整張從左到右、上下露出淺灰。移除中間那一格、再移除第一格，只剩要送出的「截圖 1」。畫面上不顯示檔名。email 的格式不對時，出現格式不對的那一句提示，後端沒有多存一份；改好後送出，畫面換成「收到了」。從後端讀回存下的那一份回饋（`app-backend.ts` 的 `GET /__app-test/feedback`）：只有時間、內文、email、裝置欄位，裝置欄位是 `android`、build 號碼（開發用 build 的 2,000,000）、系統版本、型號，沒有任何 32 位十六進位的編號；截圖是 JPEG，沒有 APP1 區段、沒有 `Exif` 和相機的名稱，2,000×1,500、1 MiB 以內。接著感應之後查卡片現況時，測試的伺服器回 `500` `internal` 和一個請求編號：「用自然人憑證簽署」的清單下面依序是錯誤訊息、請求編號、「回報問題」，再來才是按鈕；app 的視窗沒有 `FLAG_SECURE`。按「回報問題」，內文的第一行是那個請求編號，表單說明的後面多了說明這個編號的那一句；送出後存下的內文就是那一行，沒有別的欄位。「返回」回到停下來的那個畫面。停止收過卡和人太多的畫面沒有「回報問題」
- 停止收過卡（[#394](https://github.com/iamreal-tw/iamreal/issues/394)、[#402](https://github.com/iamreal-tw/iamreal/issues/402)），卡片還沒有紀錄：`app-backend.ts` 的 `PUT /__app-test/paused` 切換後端的 `CARD_PROOFS_PAUSED`。停止時打開 app，主畫面是 `before.paused` 那一句、沒有「取得我的島民證明」；恢復後回到 app，按鈕回來了。輸入 PIN 之後才停止：感應之前拿題目回 `paused`，停在「用自然人憑證簽署」，app 沒有等卡片，也沒有交出 PIN；卡片簽完、到了「確認公開」才停止：送出回 `paused`，停在那一項。兩次都寫 `stops.paused` 和請求編號，按鈕都只有「回到開頭」，之後的主畫面（第一次是重開 app，第二次是按「回到開頭」）寫停止的那一句。恢復之後，這一份接著取得自己的那張島民證明，就是「恢復之後走得完」
- app 在送出成功後馬上請求卡的資料（[#880](https://github.com/iamreal-tw/iamreal/issues/880)、[#911](https://github.com/iamreal-tw/iamreal/issues/911)）。七次過卡裡，除了停用島民證明，其他六次做完都有一張卡要顯示，測試核對兩件事：
  - 每一次都核對：這時應該送出的請求是 `card-page`；手機上沒有那個版本的圖時，還有 `card-image`。在這些請求全部送出之前，除了送出成功的回應，測試的伺服器暫時不送出任何回應，最多 15 秒。app 如果先等別的回應才送出請求，測試就一定失敗，和電腦快慢無關。失敗的訊息寫出 app 沒有送出哪些請求、當時在等哪些回應
  - 從送出成功的回應到這些請求全部送出的時間，第一次不超過 1 秒；需要取得卡的圖的過卡有四次，分在不同的份，其中最短的一次不超過 0.5 秒（八份都跑完之後由 `test/flow.ts` 核對）。伺服器畫圖的時間不計算在內。電腦忙只會讓時間變長，所以最短的一次最接近 app 自己花的時間；app 如果每次都多等，最短的一次也會變長
- 每次過卡之後，測試等到 app 送出 `done` 那一筆使用統計才繼續：app 依序送出使用統計，收到前一筆的回應之後才送出下一筆；測試太早關掉 app 時，`done` 那一筆就不會送出
- 人太多（ADR-0026，[#419](https://github.com/iamreal-tw/iamreal/issues/419)），在從主畫面更新的那一次：測試的伺服器把指定的請求照後端被擋時的樣子回（`429` `rate_limited` 或 `503` `busy`，`Retry-After`），不交給後端。這時手機上保存著島民證明。回到 app 時主畫面問的 `config` 被擋：主畫面照常，沒有人太多的那一句。按「更新島民證明」時的 `config?start` 被擋（`503` `busy`、`429` `rate_limited` 各一次）：停在主畫面，`before.busy` 在主要的按鈕「分享到 Threads」上面，app 沒有等卡片。開始的那一次有回應：用那一份往下，沒有再問 `config`。感應之前拿題目被擋：簽署的畫面寫 `stops.too_many`，app 沒有等卡片，也沒有交出 PIN；按「再試一次」，拿到題目之後才感應，不用重新輸入 PIN。卡片簽完後查現況被擋：停在清單的那一項，`stops.too_many`，按鈕是「再試一次」「上一步」，按「再試一次」就接著送出，卡片沒有再感應、沒有再交出 PIN。送出被擋：停在那一項，`stops.too_many`，按鈕是「再試一次」和「取消」，「再試一次」不再感應。整次過卡照樣只感應一次
- 完整流程的一份測試全過後，`app-backend.ts` 讓 Worker 在下一個午夜公布這一份的證明紀錄，抄下資料桶，用 Go 的 `iamreal-verify`（帶 `iamrealtest` 標籤建置，才收測試的發證金鑰）和原生的 `spartan-verify` 獨立驗證：每一筆紀錄都有效，筆數和每一筆的種類正好是這一份該留下的（`test/parts.ts`）。一份證明紀錄裡最多三筆；同一份裡連續九筆（新宣告、再次過卡三筆、更換、新宣告、停用島民證明，以及遮蔽後的更換和停用島民證明）由 iOS 的過卡測試核對（[用假卡片過卡](../../ios/docs/build-and-test.md#用假卡片過卡)）；前一天到了一天的上限、隔天又能更新，也只有那一套走得到
- 截圖留在 `test-output/part-<第幾份>/screens/`。加上 `IAMREAL_DESIGN_SCREENS=<目錄>` 時，另外在那個目錄拍 `design/screens/` 的那幾張（`app-splash-phone.png`、`app-faces-phone.png`、`app-faces-update-phone.png`、`card-proof-app-*`），大小照 `design/screens/README.md`：拍的時候把模擬器的螢幕暫時換成 390 dp 寬、一個像素一個 dp，拍完換回來。裁切用 macOS 的 `sips`，所以這個選項只在 Mac 上用。`pnpm screens android`（在 `web/`）帶著它跑一次，把「實作版（Android）」的那幾張放進 `design/screens/`；那幾張在版控裡，另開一個只換圖的 PR 提交（`design/screens/README.md`「哪些圖在版控裡」）
- 測試有檢查失敗時，會把當時的螢幕截圖、`uiautomator` 讀到的內容、app 的視窗和畫面元件、logcat、測試的伺服器收到 app 每個請求和回應完的時刻（`requests.txt`；使用統計只寫種類和代碼，其他請求不寫內容）保存在 `test-failures/<測試開始的時刻（UTC）>/<第幾個失敗>/`。只保存前五個失敗，以及讓測試停下來的那一個。下一次跑測試時不會刪除這些檔案；有失敗的測試超過十次時，只保留最近十次的檔案
- 電腦太忙時，模擬器裡的 Android 10 會停止繪製 app 的視窗（[#898](https://github.com/iamreal-tw/iamreal/issues/898)）。模擬器用電腦繪製畫面，電腦太忙時，app 等畫面緩衝區等到逾時，Android 10 畫下一個畫面時就可能放棄那個視窗，不再畫它；這時 `uiautomator` 只讀到一部分內容，等再久也讀不到其餘的部分。測試每次讀完畫面都檢查 logcat，看 app 的行程有沒有新增兩筆系統紀錄：`OpenGLRenderer` 的 `dequeueBuffer failed, error = -110`，接著是錯誤碼不是 `-110` 的 `reserveNext failed`。有這兩筆紀錄，而且 app 在前景時，測試把螢幕的高度改一個像素再改回來，讓視窗重新排版，核對 app 在那之後又畫了新的畫面，再重讀一次；app 沒有畫出新的畫面時，測試算失敗。畫面一直空白，但 logcat 沒有這兩筆紀錄時，測試照樣算失敗。視窗重新排版的次數印在 `card-proof.ts` 輸出的最後一行；超過一次時，`app-backend.ts` 在整個輸出的最後印一段 `WARNING`；這段警告不影響測試的結果。看到這段警告時，先確認電腦是不是太忙。要重現時，在 Mac 上用 `taskpolicy -b -p <模擬器的 PID>` 把模擬器降到背景的優先順序再跑測試，跑完用 `taskpolicy -B -p <模擬器的 PID>` 改回來

開啟模擬器的指令見[模擬器](install-by-cable.md#模擬器)。先依本頁開頭重建電路與金鑰，再從程式庫根目錄執行。

```sh
pnpm install --frozen-lockfile
cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
export IAMREAL_CARD_PROOF_BUILD="$PWD/android/build/card-proof"
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
cd web
node --experimental-strip-types ../android/test/flow.ts
```

只跑其中一份時，在最後加上第幾份（例如 `flow.ts 3`）。

需要 Node 26、Go、Python 3 和一個開著的模擬器。**測試只對模擬器下指令**：每一道 `adb` 都帶模擬器的序號（`test/emulator.ts`，不是 `emulator-<數字>` 的序號不收），接著線的手機不會被碰到。同時開著幾個模擬器時，用 `ANDROID_SERIAL=emulator-5556` 指定一台（`adb` 自己也認這個變數；原本的 `IAMREAL_EMULATOR` 也可以用）；指定的裝置不是開著的模擬器時，測試一開始就停。兩份測試可以同時跑：各在自己的工作樹、各指定一台模擬器（第二台怎麼開，見[模擬器](install-by-cable.md#模擬器)）。測試會改模擬器的網路、時鐘和螢幕密度，有時也會改螢幕大小，所以同一台模擬器一次只給一份測試用。GitHub 上的 `android-flow` 跑的也是這套測試（下面「這套測試什麼時候跑」）。

**這套測試什麼時候跑**（#837、#911）。GitHub 上的 [`android-flow`](../../.github/workflows/android-flow.yml) 在相關 PR 與主線執行。[主線完整驗證](../../.github/docs/verified-checklist.md)固定同一提交，再呼叫這套測試。兩個工作先建置成品，接著八份同時跑（[實測耗時](../../.github/docs/android-flow.md#耗時)）。這項測試不是必要檢查，但是動到過卡核心的 PR（路徑列在 `CONTRIBUTING.md`「完成的定義」）要等它通過才合併。每一份的 log、截圖和失敗時留下的檔，保存 14 天。一般執行的成品名為 `android-flow-<第幾份>`，正式驗證用 `android-candidate-<S>-<attempt>-<第幾份>`。上傳前的 [`full-flow`](../../.github/full-flow/README.md) 要求同版正式完整驗證和本機 iOS 過卡成功。單跑 Android 或本機診斷都不能取得上傳資格。

```
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, target_url}'
```

它不測的：會讓過卡停下來的每一種情況（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），和真卡片的指令（維護者用真卡片照[真卡片的測試清單](card-reading.md#真卡片的測試清單)測）。

### 在模擬器跑不需收件的過卡段落

完成上面的準備後，從 `web/` 執行。會用本機 Worker 提供假卡和假清冊，跑第 1、2、3、7 份中不需收件的段落。可以在命令尾端加份次，只跑那一份。

```sh
IAMREAL_ANDROID_NO_RECORDS=1 node --experimental-strip-types ../android/test/flow.ts
```

### 在模擬器驗證證明

先依上面的方式重建電路，然後從程式庫根目錄執行。序號要換成這次使用的模擬器。這個測試直接呼叫 app 的核心，使用 `spec/vectors/` 的假卡和假清冊。

```sh
export IAMREAL_CARD_PROOF_BUILD="$PWD/android/build/card-proof"
cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml
export IAMREAL_SPARTAN_VERIFY="$PWD/verifier/spartan-verify/target/release/spartan-verify"
(cd android && ./gradlew :app:assembleFake)
ANDROID_SERIAL=emulator-5554 node android/test/proof-randomness.mjs
```

測試在兩個新行程各算一次，對照同一組公開輸入驗證兩份證明。G2、G3 各跑一組。
