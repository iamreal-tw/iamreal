# android/：Android 的 app（Kotlin）

**這個目錄讓人檢查的事：憑證、公鑰、簽章、PIN 沒有離開手機；手機上做的檢查和算法是 `device-core/` 那一份；發出去的安裝檔裡有什麼。** app 引用 `device-core/`（ADR-0034），不引用 `protocol/`、`worker/`。

現在有過卡能通的路，從主畫面開始，做完回到主畫面；步數取決於持卡人按的是哪一個按鈕（[#740](https://github.com/iamreal-tw/iamreal/issues/740)，「來意和步數」），第一次取得先感應一次，不用 PIN，讀出這是誰的卡片；簽署都是輸入 PIN 碼之後感應一次（[#1004](https://github.com/iamreal-tw/iamreal/issues/1004)、[#1014](https://github.com/iamreal-tw/iamreal/issues/1014)）：同一次感應讀憑證、檢查、送 PIN，卡片簽好場合字串和宣告碼。卡片拿開之後，app 才下載清冊、確認卡片沒有被廢止，然後查卡片的現況。更新接著計算證明並送出，不用再按；其他的停在「確認公開」或「確認停用」，簽章保存在記憶體，持卡人按下按鈕，app 才計算證明並送出，按「取消」時清除簽章。要簽的帳號清單在感應之前就決定了。卡片的現況和這份清單對不上時，app 不送出紀錄，回到「你的 Threads 帳號」；持卡人在那裡選的清單和卡片簽過的不同時，才再感應一次（「來意和步數」）。畫面照 `design/screens/card-proof-app-*` 和 `design/DESIGN.md`（[#295](https://github.com/iamreal-tw/iamreal/issues/295)），用 Jetpack Compose，文字逐字來自 `design/copy/card-proof.json`；打開 app 先是啟動畫面（`app-splash-phone.png`，字來自 `design/copy/app.json`）。顏色、字級、間距照 `design/tokens.json`，寫在 `app/src/main/kotlin/tw/iamreal/app/ui/Theme.kt`；標題用包進安裝檔的源流明體 TW（「內建的檔案」），內文和等寬字用系統的。只有亮色，和網頁一樣。在模擬器上用假卡片對著本機的 Worker 過得完（「模擬器上過一次卡」）。手機上用 NFC 讀真的自然人憑證（[#173](https://github.com/iamreal-tw/iamreal/issues/173)，「讀卡」）。

啟動畫面之後是 app 的主畫面（[#731](https://github.com/iamreal-tw/iamreal/issues/731)，`design/copy/app.md`「主畫面」），取代過卡原本的第 1 步「開始之前」，程式在 `ui/Home.kt`：

- **還沒有島民證明時**是介紹，排法和手機上的網站首頁相同（`design/copy/app.md`「還沒有島民證明時」）：大標、說明、「取得我的島民證明」、要準備什麼、一張圖（Threads 個人檔案的示意，下緣疊著一張傾斜的島民證明卡）、兩個可以展開的問題，最下面是「常見問題」「隱私權說明」兩個連結，用瀏覽器打開。按鈕在圖的上面，所以在第一屏；字放得很大時仍可能在第一屏外。圖裡的卡是 `design/screens/proof-og-image.png`，原樣包進安裝檔（「內建的檔案」）；螢幕閱讀器把整張圖讀成一句說明
- **有島民證明時**是這張卡：伺服器畫的卡的圖（還沒取得圖時，app 畫一張只有帳號的卡），點了會在瀏覽器打開這張島民證明的頁面；下面一行是上次用自然人憑證簽署是幾天前，超過 90 天是琥珀色的那一句，主要的按鈕換成「更新島民證明」（`ui/HomeView.kt`，天數用台灣的日期算，`HomeViewTest` 注入日期測）。「分享到 Threads」帶順序號碼、帳號和這張島民證明的網址；「放到 Threads 個人檔案上」打開的畫面和第 6 步相同，只是上方不寫第幾步，「完成」回到主畫面；「提醒我更新」打開「選間隔和時刻」那個畫面
- **剛做完一次過卡、回到主畫面時**（[#1003](https://github.com/iamreal-tw/iamreal/issues/1003)，`design/copy/app.md`「有島民證明時」），卡的上面多一個標題（取得、更新、改帳號各一句），「分享到 Threads」的上面多一句請持卡人分享的話，卡放到桌上的動畫播放一次，碰到桌面時手機震一下（`ui/CardLanding.kt`，數字和 iOS 的相同，`CardLandingTest`）。系統的動畫關掉時，卡不動，照樣震一次；震動是系統的觸覺回饋，不要求權限，系統關掉觸覺回饋時不震。標題、那一句和動畫的狀態只保存在記憶體裡（`Model.finished`、`Model.cardLands`），開始下一次過卡、用返回鍵離開 app，或 app 被結束之後就清除；到了隔天，app 還開著也不再顯示（當天切到別的 app 再回來還在，動畫不重播）；停用島民證明之後沒有。從卡面頁換了卡面回來，卡也放到桌上一次，但沒有標題和那一句
- **手機上保存的是哪一張島民證明**（`home/KeptProofs.kt`）：在這支手機上做完一次過卡，app 就換成這次取得的島民證明（全部收回時刪除）。打開 app 時不向伺服器查詢這張島民證明，不送短編號；做完過卡、換卡面之後（包括沒有換成時）和往下拉時，app 才向伺服器查詢這張島民證明現在的內容（`card-page`），卡的圖換了版本才再下載圖（`card-image`）。一個短編號對到幾張卡片時，只看記著的第幾張；伺服器回覆沒有這一張時（`404` `proof_unknown`，或回覆的卡片裡沒有同一張），app 刪除保存的全部內容，回到介紹。查詢失敗或讀不懂回覆時，畫面不變；手機上沒有記下第幾張、短編號又對到幾張卡片時，分不出是哪一張，也不變。往下拉沒有 Material 可以用（「工具和套件」），是自己用 Compose 的巢狀捲動做的，螢幕閱讀器另有「重新整理」的動作
- **選一張卡面和卡面頁**（[#728](https://github.com/iamreal-tw/iamreal/issues/728)、[#1015](https://github.com/iamreal-tw/iamreal/issues/1015)，`design/copy/card-proof.md`「你的島民證明和卡面」的 app 段，程式在 `ui/Faces.kt`、`ui/FacesView.kt`、`faces/FaceChoice.kt`）：兩個畫面用同一組零件：伺服器畫的卡固定在上面，下面是照伺服器的分類排列的卡面，左右滑換到下一類、上一類。點一張卡面只換預覽：畫面上的卡換成伺服器用這張卡面畫的圖（`face-preview`，短編號寫在請求的內容裡，點選後才取得；收到圖之前，app 顯示那張卡面的縮圖，位置和伺服器畫的圖裡的卡相同，#880）。**選一張卡面**：原本沒有帳號的卡片，送出成功後的畫面。按「選這張卡面」才送出換卡面的請求（`card-face`），伺服器換好才到「放到 Threads 個人檔案」；沒有點別張時不送出這個請求，直接往下；沒有換成時留在這個畫面寫原因。「確認公開」出現時，app 就先取得卡面的清單和第一類的縮圖（`faces/FaceLists.kt`；這兩種請求對每個人都相同，不帶短編號和帳號），送出成功之後，app 同時送出 `card-page` 和 `card-image` 兩個請求（`KeptProofs.afterCardProof`），所以畫面打開後很快就會顯示卡和第一類的卡面。手機收到伺服器換好的回應時，先記下新的卡面和版本號（`KeptProofs.chose`）才往下，所以回到主畫面，分享的連結是新的；app 在收到回應之前被系統結束時，手機上還是原本的版本號，往下拉才更新。**卡面頁**：從主畫面的「換一張卡面」打開。送出時收到的換卡面許可和島民證明一起存在手機上，到伺服器給的到期時刻為止（下面「換卡面的許可」；[#902](https://github.com/iamreal-tw/iamreal/issues/902)）。有許可時（[#1001](https://github.com/iamreal-tw/iamreal/issues/1001)），伺服器現在的那一張寫「使用中」，按鈕是「上一步」和「換成這一張」：「換成這一張」送出 `card-face`，等伺服器換好才回到主畫面，沒換成時留在這一頁寫原因；「上一步」什麼都不送，沒有網路也離得開。沒有許可時，按鈕是「上一步」和「更新島民證明後換上」，按了就是更新島民證明，簽署的畫面最上面寫著換成哪一張（`ui/Route.kt` 的 `underWay`），送出成功就自動換上挑的卡面，回到主畫面；沒換成時，主畫面寫沒有換成的那一句。沒有許可，或許可已經失效時，卡面頁向伺服器查詢一次 `card-page`，這張卡今天已經到一天的上限時，在讀卡之前就顯示上限的那一句，按鈕不能按；查詢失敗時照常走
- **設定**多四行，只在手機上保存著一張島民證明時出現：「把島民證明改到別的 Threads 帳號」「停用 @alice 的島民證明」開始過卡，「我換了新的自然人憑證」先說明再開始，三者的步數不同（「來意和步數」）；「讓這支手機忘記這張島民證明」先確認一次，再刪除保存的全部內容，關掉設定之後，主畫面顯示介紹

過卡的提醒和設定頁（[#297](https://github.com/iamreal-tw/iamreal/issues/297)，「過卡提醒」）：提醒從主畫面打開（[#742](https://github.com/iamreal-tw/iamreal/issues/742)），設定裡沒有它，由手機自己排本機通知；「設定」在主畫面的頁首，過卡的畫面上沒有「設定」。字來自 `design/copy/app.json` 和 `card-proof.json`。

除了啟動畫面，每個畫面最上面都有「測試網站」的標示（`design/copy/app.md`「測試網站的標示」，[#638](https://github.com/iamreal-tw/iamreal/issues/638)），樣式和 iOS app 的標示相同。

過卡被打斷時（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），句子都在 `design/copy/card-proof.md` 各步的「app」，哪一個原因說哪一句在 `ui/Messages.kt`：

- **沒有感應到卡片、卡片離開、NFC 被關掉**：app 停在簽署的畫面，PIN 還在，按「再感應一次」重做同一次感應；按「上一步」回到按下感應之前的畫面，PIN 在欄位裡，可以改。在面板上按「取消」不寫原因，畫面回到按下之前（`ui/Model.kt` 的 `readButtonAfter`）
- **換了卡**：卡片接受過這個 PIN，再感應時貼的是另一張，app 不送 PIN，寫「這不是……同一張卡片」那一句，PIN 還在。PIN 還沒有被哪一張卡片接受過時，貼哪一張都可以，照那一張重新檢查；第一次取得只收第 1 步讀到的那一張（`flow/CardProof.kt` 的 `signBoth`）
- **過不了的卡**：過期的、第一代的、不是本國國民的、建立不起安全通道的，在送 PIN 之前停下來。被廢止、暫時停用的，要下載清冊才知道，卡片這時已經簽好：app 清除簽章，沒有任何帶匿名編號的請求送到伺服器。這兩種卡片停下來時，按鈕是「重新輸入 PIN 碼」，只有過期的卡片是「換一張卡片」。按了之後，app 清除 PIN，結束這一次過卡，重新連線，填過的帳號留著（`ui/Model.kt` 的 `pinFromStart`）。第一次取得先在第 1 步檢查，還沒有 PIN，按鈕是「再感應一次」
- **多感應的那一次停下來**（選的清單和卡片簽過的不同才有這一次）：在輸入 PIN 碼的畫面，句子是第 5 步標了「多感應的一次」的那幾句，按鈕是「再感應一次」「取消」。PIN 是重新輸入的（到過「確認」又按「上一步」，或離開過 app）時：在面板上按「取消」，不寫原因，PIN 還在欄位裡，可以改；其他情況欄位不能改，按鈕是「再感應一次」「上一步」（`ui/Model.kt` 的 `afterTap`）。卡片和手機建立不起加密的連線時，這一次過卡就結束，按鈕只有「回到開頭」
- **送 PIN 時掉線**：卡片從來沒有接受過這個 PIN 時，app 不重送，清掉 PIN，回到輸入 PIN 碼的畫面，請持卡人再輸入。卡片回了 app 不認得的答覆時也一樣。卡片接受過（之後才掉線）的，PIN 是對的，留著，持卡人按「再感應一次」才重送：`card/Card.kt` 的 `pinAccepted`，`flow/CardProof.kt` 的 `signWith`。「接受過」只認那一次輸入：欄位裡改過一個字，就當作另一個 PIN（`flow/TypedPin.kt` 的 `typing`）
- **PIN 不正確**：卡片只要回一次 PIN 不正確，app 就清除 PIN、結束這一次過卡，回到主畫面，最上面寫這次沒有完成、沒有公開任何東西，卡片回報剩 2 次或 1 次時，也寫剩幾次（`ui/Messages.kt` 的 `pinRefused`）。第一行下面寫那是誰的卡片，姓名中間遮掉（王○明；`app_before.whose_card`）：第一次取得以外，送 PIN 之前看不到姓名，拿錯卡片的人在這裡看得出來。遮在核心裡做（`masked_name`），完整的姓名不會到 Kotlin；憑證上沒有姓名就沒有這一行。這一次輸入錯誤讓卡片鎖住時，主畫面改寫卡片被鎖住了，以及到哪裡解鎖。卡片本來就鎖著時，app 停在簽署的畫面，按鈕只有「重新輸入 PIN 碼」
- **PIN 沒有計時**（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：app 開在前面時，PIN 留到確定不用再感應為止，不算分鐘。app 一離開畫面就清掉，見下一條
- **離開 app 或鎖上手機**（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：PIN 馬上清掉，欄位裡的、流程裡的、正要交出去的那一份都是。過卡留在原地：回來時在輸入 PIN 碼的畫面，欄位是空的，重新輸入就能接著做；還在等卡片的面板收起來，已經貼上來但還沒收到 PIN 的卡片不會收到。已經簽好的繼續做完，簽章留著，照下一條計時；更新和換卡面例外：送出之前離開，app 清除簽章，回到主畫面，最上面寫這次沒有完成。哪些算離開：[什麼算離開 app](#什麼算離開-app)
- **卡片簽完滿 5 分鐘還沒按確認**：從感應算起，不因為多感應一次重算。app 清除簽章和還留著的 PIN，回到主畫面，最上面寫原因。最後半分鐘不開始多感應的那一次，還在等卡片的面板收起來，一樣回到主畫面（`flow/CardProof.kt` 的 `LAST_TAP_MS`）。app 每秒看一次時間（`ui/Model.kt` 的 `HeldWatch`），回到前景時再看一次；時間同時照手機的時鐘和開機後經過的時間算，先到的算數，所以手機的時鐘往回調不會延長。按下「確認」的按鈕之後就不再計時，算證明和送出會做完
- **「確認」剛出現的 0.6 秒內，按鈕按了沒有作用**（感應的面板還蓋著時不算，面板收起來才開始算）：「確認」之後不用卡片，按下去就公開；在前一個畫面連按兩下、或畫面自己換過來時正好按著，都不會變成送出（`ui/Model.kt` 的 `CONFIRM_MS`）
- **最低版本**（`config` 的 `min_app`，ADR-0035、`spec/min-app.md`）：怎麼判斷在核心（`idc_min_app`），拿 app 自己的 `versionCode` 和手機的時鐘去問。打開 app、每次回到主畫面都看：比最低版本舊、還沒到起算日，主畫面最上面提醒，照常過卡；起算日當天起整個主畫面換掉，只剩開 Google Play 的按鈕（開這個 app 自己的商店頁；開發用 build 沒有這個按鈕，「三種 app」）。每一次感應之前各再看一次（`flow/CardProof.kt` 的 `checkMinApp`）：過卡做到一半到了起算日，也在等卡片之前停下。這一欄讀不懂時不往下，和平台表讀不懂相同
- **沒有 NFC 的手機**：整個主畫面換掉。NFC 只是關著的，在輸入 PIN 碼的欄位下面就說，按鈕換成開系統設定的：去開 NFC 會離開 app，PIN 會清掉，所以不等輸入完才說

還沒有的：

- 「感應卡片」的示範還沒有在真手機上對過（[#153](https://github.com/iamreal-tw/iamreal/issues/153)）：示範裡卡片在手機背面上下找、停在比中間高一點的地方，是時間表定的，不是量過某一支手機的位置

## 圖示

app 的圖示是記號（紅色的自然人憑證和墨色的台灣，`web/src/ui/logo.ts`）放在頁面的白底上，維護者從三個方向裡選的（[#490](https://github.com/iamreal-tw/iamreal/issues/490)），和 iOS 的相同。每一種 build 都是同一個圖示，靠圖示下面的名稱分。

- `app/src/main/res/mipmap-anydpi/ic_launcher.xml`：adaptive icon，底是 `token_bg`，前景是 `drawable/launcher_mark.xml`。前景 108dp，系統只顯示中間的 72dp、裁成它自己的形狀；記號每單位 0.76dp、放在正中間，卡片的每個角都在直徑 66dp 的圓裡，裁成圓形也不會切到。`ThemeTest` 核對底是 `token_bg`、前景畫的記號和啟動畫面的 `splash_mark.xml` 相同，台灣的每一點和卡片的四個角都在那個圓裡
- 沒有單色的那一層（`<monochrome>`）：手機設成用主題色的圖示時，這個 app 照樣顯示原本的顏色
- `test/AppIcon.java` 照 `launcher_mark.xml` 放記號的位置（和台灣的輪廓，卡片照 `web/src/ui/logo.ts` 寫在程式裡）畫出 iOS 的圖示（1024×1024、沒有透明度，寫進 `ios/App/Assets.xcassets/`），和 Google Play 商店頁的兩張圖：圖示（512×512、32 位元 PNG）、主題圖片（1024×500、24 位元 PNG，記號加「島民證明」，名稱從 `design/copy/app.json` 的 `splash.name` 讀、用 `design/fonts/` 的源流明體）。只用 JDK，改了記號或 `launcher_mark.xml` 之後在程式庫的根目錄手動跑；建置和部署都不跑它。商店的兩張由維護者自己換上 Play Console：

  ```sh
  java android/test/AppIcon.java android/test-output/store
  ```

## 讀卡

`app/src/main/kotlin/tw/iamreal/app/card/`：`Card.kt` 是過卡看到的介面，用 NFC 讀真卡片的是這三個檔：

- **`NfcCard.kt`：系統的讀卡模式。** 只有一次感應在等卡片或用著卡片、而且 app 的畫面在前景時，讀卡模式才開著（`NfcAdapter.enableReaderMode`，只收 NFC-A 和 NFC-B，不讀 NDEF）；其他時候貼上卡片，app 不讀。app 切到背景時關掉，回到前景、感應還在等時再打開。等 60 秒沒有卡片，那一次感應就是「沒有感應到卡片」。手機沒有 NFC 或 NFC 關著，不等，直接停下來
- **`GpkiCard.kt`：送給卡片的指令。** 每一次感應：選卡片上的簽章應用程式（沒有它、但有第一代卡片的主檔和 `5030` 目錄的，是第一代的卡片，停下來，不送別的指令）；不用 PIN 讀金鑰和憑證的目錄、每一張憑證；建立安全通道，再送兩道加密的「選擇檔案」，卡片接受了才算讀完。所以通道建立不起來的卡片，PIN 不會送出去（[#365](https://github.com/iamreal-tw/iamreal/issues/365)）。之後在同一個通道裡送 PIN、讓卡片簽章。
  - 送 PIN 的那一道指令（VERIFY）一次連線只送一次，卡片回什麼都不重送；同一次連線再叫一次簽章，什麼都不送。卡片回 PIN 不正確時，`CardException` 的 `triesLeft` 帶著卡片回的剩下幾次（`63CX` 的 X）；`63C0` 是這一次輸入錯誤讓卡片鎖住的（`LOCKED`，`triesLeft` 是 0），`6983` 是卡片本來就鎖著、沒有收這次的 PIN（`LOCKED`，`triesLeft` 是 `null`）
  - `signTwo`：一次連線送一次 PIN、讓卡片簽兩段（場合字串和宣告碼），送出的指令照 `spec/card-channel.md` 的 `sign_two`（[#952](https://github.com/iamreal-tw/iamreal/issues/952)）。兩段都簽好才算成功；第一段簽好之後卡片離開，這次感應就是失敗，但卡片接受過 PIN（`pinAccepted`）。卡片在簽第二段時拒絕（例如要求再驗一次 PIN），這次感應失敗，`CardException` 的 `statusWord` 帶著卡片回的代碼，不重送 PIN。用 iPhone 實測過同一次連線簽兩次不用重驗（[#89](https://github.com/iamreal-tw/iamreal/issues/89)），Android 上還沒有用真卡片試過（「真卡片的測試清單」第 1 項）。過卡的那一次感應用的就是 `signTwo`（[#955](https://github.com/iamreal-tw/iamreal/issues/955)）
- **`SecureChannel.kt`：安全通道的計算**（`spec/card-channel.md`）。卡片的通道金鑰由寫在程式裡的金鑰素材和卡片的識別碼算出來；卡片回的驗證碼和算出來的不同，就不回送認證、不送 PIN。加密計數器每一道指令都加一，沒有資料的也算

這三個檔裡出自上游的兩個（`GpkiCard.kt`、`SecureChannel.kt`），檔頭第一行寫出處：`mctea01/my-Bonds-fork-android` 的 `GpkiCard.kt`，釘在 commit `a8696253`（`spec/card-channel.md`、`NOTICE`）。只讀第二代的卡片：第一代的程式和它的金鑰都不在 app 裡。

卡片會停下來的情況和畫面上的句子在 `design/copy/card-proof.md`「app：每個畫面」；哪一個原因說哪一句在 `ui/Messages.kt`。

### 真卡片的測試清單

讀卡的指令只有真卡片測得到（模擬器的測試用的是假卡片）。維護者用自己的卡片和手機照這份清單測，結果記在拉取請求上。用開發用 build（「怎麼用線裝到手機」）：連測試網站，簽的是測試的證明紀錄的場合字串，不會記進正式的證明紀錄。記下手機的型號和 Android 版本。

1. **第一次取得的完整過卡**：從主畫面的「取得我的島民證明」開始，依序是感應卡片、你的 Threads 帳號、用自然人憑證簽署、確認公開、選一張卡面、放到 Threads 個人檔案，按「完成」回到主畫面：標題是「你的島民證明完成了」，卡放到桌上，手機震一下。整個流程感應兩次：第一次不用 PIN，讀完之後，畫面顯示中間遮掉的姓名；第二次是在簽署的畫面輸入 PIN 之後感應。第二次感應裡讀憑證、送 PIN、簽兩段，這在 Android 上還沒有用真卡片試過：記下從面板變成「讀取中」到「簽好了，可以拿開卡片」大約幾秒、有沒有中途掉線，以及拿開卡片到「確認公開」出現又是幾秒。「確認公開」出現之後不用再感應卡片，按下按鈕之後也不用。卡片在測試的證明紀錄上已經有帳號時，走的不是這六步，先停用島民證明，再從這裡開始。按「開始感應」之前先看示範，再照它做一次：卡片平貼在手機背面、沒有反應就慢慢上下移動，讀不讀得到，實際感應到的位置在哪裡（記下手機的型號和位置，#153）。「打開 Threads」打開後是這次宣告的帳號的個人檔案；回到主畫面，點卡打開的頁面寫的也是這個帳號
2. **更新**：在主畫面按「更新島民證明」，整個流程只有一個畫面。核對框裡的帳號、日期和島民編號，輸入 PIN，按「感應卡片，簽署並公開」，感應一次，拿開卡片之後不用再按，做完回到主畫面，標題是「島民證明更新好了」。記下從拿開卡片到回到主畫面大約幾秒。再做一次，這次在「可以把卡片拿開了。」出現之後馬上切到別的 app：回來時在主畫面，寫「你離開了 app，這次沒有完成，也沒有公開任何東西。」，島民證明頁上沒有多一筆紀錄（送出已經開始時照常做完，那也對，記下是哪一種）
3. **中途拿開卡片**：在簽署的畫面感應，卡片一貼上、面板一變成「讀取中」就拿開。看拿開的時機，畫面是三種之一，都不會自己再送一次 PIN。記下是哪一種
   - 「卡片在讀取途中離開了手機……」：PIN 還沒送出，按「再感應一次」可以做完
   - 「卡片在感應途中離開了手機。PIN 碼還在……」：卡片已經接受了 PIN，按「再感應一次」不用再輸入
   - 「感應在送出 PIN 碼的時候中斷了，不確定卡片有沒有收到。……」：回到簽署的畫面，欄位是空的，要重新輸入
4. **貼上不是自然人憑證的卡**：在第一次取得的第 1 步，貼悠遊卡、金融卡這類別的 IC 卡。畫面停在「讀取卡片」那一項，按鈕是「再感應一次」，沒有要過 PIN。畫面要是寫成第一代的自然人憑證那一句，記下來：那是把別的卡認成了第一代。**不要用家人的自然人憑證更新**：更新時 app 在送 PIN 之前看不到姓名，輸入自己的 PIN 會用掉那張卡片一次錯誤次數
5. **更新時卡片上是另一個帳號**（有兩個 Threads 帳號可以填時才做）：手機保存著 `@alice` 的島民證明，先在另一支手機或網頁把這張卡片改成別的帳號，再回這支手機按「更新島民證明」。感應之後什麼都沒有公開，出現「你的 Threads 帳號」，列出卡片現在的帳號；選「更新島民證明」，按鈕下面寫要再感應一次，多感應一次（不用再輸入 PIN）才到「確認公開」
6. **通知被拒絕的時候**（Android 13 以上的手機）：主畫面還在詢問要不要提醒時，按那裡的「開啟提醒」，已經回答過就按「提醒我更新」；在選間隔和時刻那一頁按「開啟提醒」，系統問要不要允許通知時選不允許。那一頁留著，寫「沒有排定提醒：手機不允許這個 app 發通知。……」，什麼都沒存；按「取消」回到主畫面，「提醒我更新」還是「沒開」。到系統的設定裡允許通知，再按一次「提醒我更新」「開啟提醒」：回到主畫面，「提醒我更新」寫著大約三個月（12 週）後的日子
7. 順手看的：簽署的畫面按了感應之後按面板的「取消」，回到按下之前的畫面，PIN 還在欄位裡；手機的 NFC 關著時，第 1 步和簽署的畫面就寫 NFC 關著，「打開 NFC 設定」打開系統的 NFC 設定，開了再回來就能用；輸入 PIN 之後鎖上手機再打開，欄位是空的
8. **換了新的自然人憑證**（有兩張自己的自然人憑證才做，例如剛換新卡）：在設定按「我換了新的自然人憑證」，用新卡走完六步，帳號的欄位會先填好原本的帳號；做完之後，主畫面顯示新的那一張島民證明，連結和原本的連結不同。用舊卡按「更新島民證明」，什麼都沒有公開，最上面寫「這是另一張自然人憑證，剛才沒有公開任何東西。」

測完回報：每一項過不過，不過的寫畫面上的句子。不傳有姓名的截圖，不傳 PIN。**不要為了看 PIN 不正確的畫面故意輸入錯的 PIN**：錯誤次數是累計的，那幾個畫面由模擬器的測試用假卡片檢查。

## 來意和步數

每一次過卡經過哪幾個畫面，由持卡人按的是哪一個按鈕決定，也就是他的來意（`ui/Route.kt` 的 `Purpose`；`design/copy/card-proof.md`「app 的來意和步數」）：

| 按的按鈕 | 畫面 | 步數 | 感應 |
|---|---|---|---|
| 主畫面「取得我的島民證明」、設定「我換了新的自然人憑證」 | 感應卡片、你的 Threads 帳號、簽署、確認公開、選一張卡面、放到 Threads 個人檔案 | 6 | 2 次 |
| 主畫面「更新島民證明」、卡面頁「更新島民證明後換上」 | 簽署，簽完直接公開 | 不寫 | 1 次 |
| 設定「把島民證明改到別的 Threads 帳號」 | 你的 Threads 帳號、簽署、確認公開、放到 Threads 個人檔案 | 4 | 1 次 |
| 設定「停用 @alice 的島民證明」 | 簽署、確認停用 | 2 | 1 次 |

每一種過卡做完都回到主畫面。停用島民證明之後，主畫面回到還沒有島民證明時的樣子，最上面的灰框寫兩句話：島民證明已經停用，個人檔案上的連結也可以拿掉。這兩句只保存在記憶體裡，開始下一次過卡或關掉 app 之後就不再顯示；只是切到別的 app 再回來，還會顯示。

- **按下主畫面的按鈕之後，先連線，再出現第一個畫面**（`flow/CardProof.kt` 的 `connect`）：暫停受理、人太多、這一版太舊、連不上伺服器，都留在主畫面說，不會等輸入完 PIN 才說。第一個畫面沒有「上一步」，只有「取消」
- **第一次取得先讀卡片，不用 PIN**（`ui/Model.kt` 的 `readFirst`）：app 讀取憑證、檢查憑證，並確認卡片沒有被停用，再顯示中間遮掉的姓名。簽署時感應到另一張卡片，app 不送出 PIN
- **卡片的現況和簽署的畫面寫的內容完全相同時，更新才直接公開**（`ui/Route.kt` 的 `asPublished`）：同一個島民編號、同一個帳號、沒有別的平台的帳號、同一天。送出之前離開 app 時，app 清除簽章，主畫面寫這次沒有完成
- **更新時簽署的是另一張卡片，app 不送出紀錄**（`byAnotherCard`，[#1017](https://github.com/iamreal-tw/iamreal/issues/1017)）：這張卡片從來沒有島民證明時，停在「這是另一張自然人憑證」，持卡人可以用這張卡片取得島民證明，或換一張卡片；這張卡片有過島民證明時，回到這張卡片的「你的 Threads 帳號」，最上面寫明是另一張卡片。新的島民證明送出成功之後，手機才換掉原本保存的那一張
- **卡片簽的清單，是感應之前就決定的**（`ui/Model.kt` 的 `listBefore`）：取得和改成別的帳號是剛才填的帳號；更新和換卡面是手機保存的那個帳號；停用是空的清單。填帳號時還沒查卡片的現況，所以只檢查帳號的寫法
- **卡片的現況和按的按鈕對不上時，app 不送出紀錄，回到「你的 Threads 帳號」**（`ui/Route.kt` 的 `asPressed`，`ui/Model.kt` 的 `cardStateKnown`）：
  - 按「更新島民證明」、「更新島民證明後換上」或「停用 @alice 的島民證明」，但卡片上是另一個帳號，或沒有帳號
  - 按「取得我的島民證明」，但卡片已經有另一個帳號。填的正好是卡片現在的帳號時，帳號不變，直接到「確認公開」（第 4 步，共 4 步）
  - 按「把島民證明改到別的 Threads 帳號」，但卡片沒有帳號（停用過的也算），或填的就是卡片現在的帳號
  - 卡片在這一版 app 不認得的平台上有帳號：那些帳號要原樣放回清單，卡片簽的那一份就不能用
  - 今天已經到了一天的上限；或這次要換帳號，但次數已經用完
- **回到「你的 Threads 帳號」之後**，畫面照卡片的現況顯示：沒有帳號時是填帳號的欄位，有帳號時是三個選擇（按停用時只有停用；按改到別的帳號時是填新帳號的畫面，按「上一步」才看到三個選擇）。選的清單和卡片簽過的相同，就直接到「確認公開」；不同時，按鈕下面寫著要再感應一次，app 用記憶體裡的 PIN 多感應一次，卡片重簽宣告碼（題目是同一個）
- **步數的算法**是 `Route.kt` 的 `place`，`RouteTest` 測每一條路。查到卡片的現況之前，步數照持卡人按的按鈕計算；更新和換卡面一個畫面做完，不寫步數。回到「你的 Threads 帳號」時：第一次取得是第 2 步，改成別的帳號是第 1 步；停用會多出這一步，這個畫面是第 2 步；更新、換卡面從這時起才寫步數，這個畫面也是第 2 步。原本沒有帳號的卡片，確認之後有「選一張卡面」；帳號是新的或改過時，確認之後有「放到 Threads 個人檔案」；其他情況，確認就是最後一步。送出之後照後端記成什麼計算，讀不出來時照確認的畫面寫的計算
- **在確認的畫面按「上一步」**回到「你的 Threads 帳號」，顯示卡片的現況；這時簽章還在，選回卡片簽過的清單不用再感應；PIN 已經清除了，選別的清單時要重新輸入 PIN，再感應一次。這時簽署的畫面，更新、換卡面、停用寫的是「你的 Threads 帳號」的那一步，不往回跳
- **過卡中途停下來時**，按「取消」或「回到開頭」回到主畫面，主畫面不寫原因；按「重新輸入 PIN 碼」「換一張卡片」則直接從簽署的畫面重新開始（第一次取得和換了新卡，從「感應卡片」），不經過主畫面。卡片簽完滿 5 分鐘還沒按確認、卡片回 PIN 不正確、更新在送出之前離開 app 時，app 自己回到主畫面，原因寫在最上面。停止收過卡和人太多的情況，如果在開始過卡時就遇到，原因寫在主畫面上；過卡做到一半才遇到時，先停在那一步，原因寫在那一步的畫面上
- 這份說明裡的第 5 步、第 6 步是 `design/copy/card-proof.md` 的段落（5 確認、6 掛上去），不是畫面上寫的第幾步

## 過卡提醒

照 [#93](https://github.com/iamreal-tw/iamreal/issues/93)、[#742](https://github.com/iamreal-tw/iamreal/issues/742) 和 `design/copy/app.md`「主畫面」「過卡提醒」：

- **手機自己排，不經過伺服器。** 用系統的鬧鐘（`AlarmManager.setWindow`），到了就發一則本機通知。不是精確的鬧鐘：精確的鬧鐘從 Android 12 起要另一個權限（Android 14 起預設不給），提醒不需要準到分鐘。系統最多晚 10 分鐘送出；手機很久沒動、進了省電的休眠（Doze）時會更晚
- **主畫面問一次**：手機記著島民證明、提醒沒開、也還沒有回答過時，「提醒我更新」那一行換成詢問的區塊，問持卡人要不要在三個月後提醒。按「開啟提醒」打開「選間隔和時刻」那一頁，按「不用」換回那一行；按了任何一顆按鈕，app 都不再詢問（`Reminders.ask`、`ReminderModel.answerAsk`）
- **憑證到期的說明**：剛過完卡的那張卡片，憑證比下次提醒早到期時，主畫面和「選間隔和時刻」那一頁會顯示憑證的到期日。到期日只保存在記憶體裡（`ReminderModel.validUntil`）
- **沒有島民證明、提醒還開著時**（停用了島民證明，或忘記了島民證明）：主畫面的兩個問題下面有「提醒我更新」那一行，更改和關閉提醒都從那一行進入
- **手機上只保存四項設定，或一個記號**（`shared_prefs/reminder.xml`）：提醒開著時，保存開關、間隔、時刻和下次提醒的日子；關掉提醒就刪掉這四項，只留「問過了」的記號。沒開過提醒、按了「不用」的手機也只有這個記號。不存帳號、短編號、連結、上次過卡日，也不存卡片的憑證到期日
- **手機關著的時候到了**：系統的鬧鐘在手機重開時就忘了。重開時提醒的時刻在過去 24 小時內，就補發一次；超過 24 小時就等下次過卡。手機不存「發過了沒有」，所以發過之後 24 小時內重開機（包括手機自己在半夜重開），會再發一次
- **過卡完成、改了設定、按了「一週後再提醒我」**，都會收掉還掛著的通知：舊通知上的「一週後再提醒我」會蓋掉新排的日子。在「選間隔和時刻」只改時刻時，日子不變（選過的日子也一樣）；改了間隔、那一天的提醒已經來過、或新的時刻在那一天已經過了，才從今天重算
- **權限**：主畫面的「提醒我更新」和詢問的區塊都打開選間隔和時刻那一頁，在那裡按「開啟提醒」才向系統要通知的權限（`POST_NOTIFICATIONS`，Android 13 起要問；之前的版本只看使用者有沒有關掉這個 app 的通知）。不允許的話什麼都不存，留在那一頁寫出原因（`ReminderModel.saveSchedule`）；允許了就存好，回到主畫面。手機重開會忘掉鬧鐘，所以要被告知手機重開了（`RECEIVE_BOOT_COMPLETED`）；app 更新、換時區、每次打開 app 也重設一次
- **接收器不讓別的 app 叫**（`exported="false"`）：鬧鐘到了、通知上的「一週後再提醒我」、系統的三種廣播。打開 app 的畫面是對外開放的（主畫面要叫得到它），所以別的 app 也能用通知的那個方式打開它：得到的只有 app 的主畫面上方那一段字
- **測試**：日子怎麼算、存什麼、關掉後留下什麼，是單元測試（`app/src/test/…/reminder/`，假的鬧鐘和記憶體裡的儲存）。模擬器上的過卡測試在第一次過卡之後回到主畫面，看到詢問的區塊，按「不用」，重開 app 確認不再問；再按「提醒我更新」，先按「取消」、再按「開啟提醒」，核對「選間隔和時刻」那個畫面、設定裡沒有提醒，以及之後幾次過卡重新計算的日子；接著把模擬器的時鐘撥到提醒的時刻，看通知的字、按「一週後再提醒我」、點通知進主畫面，往下捲到按鈕剛好還看得到再按「一週後再提醒我」，確認換成的那一句完整顯示在畫面上、也送給螢幕閱讀器，再從最上面按一次，確認畫面不動，最後在選間隔和時刻那一頁按「關閉提醒」，確認 app 的儲存裡只剩「問過了」的記號

## 「感應卡片」的示範

第一次取得的第 1 步「感應卡片」，和每一次等卡片的時候，有一段會動的示範（[#374](https://github.com/iamreal-tw/iamreal/issues/374)，`design/copy/card-proof.md`「示範」），取代原本的示意圖和圖說：手機正面朝著持卡人、全程不動，紅色的卡片從右邊滑到手機後面，上下慢慢找兩次，停在比中間高一點的地方，那一刻一個紅圈。被手機擋住的部分用紅色的虛線透出來。不畫手，不轉手機。每一支 Android 感應的位置不同，所以畫的是怎麼找，畫面上標著「2」的那一句說明，也寫怎麼移動卡片（`app_sign.card_step_2_android`）。

- **時間表是 `design/motion/sense.json`**（`raw/sense_motion.json`）的 `variants.android`；算法 `ui/demo/SenseMotion.kt` 的 `senseStateAt` 是純函式，`SenseMotionTest` 讀 `spec/vectors/teaching-animation.json` 感應位置的每一個答案
- **畫面**是一個 `Canvas`（`ui/demo/SenseDemo.kt`），計時和第 6 步的示範共用（`ui/demo/DemoPlayer.kt`）
- **什麼時候播**：進到「感應卡片」就開始，播三輪後停在卡片貼好的那一格。右下角的小字「停止播放」「再看一次」，點示範本身也一樣（`ui/Widgets.kt` 的 `DemoFrame`）。按了感應的按鈕、等卡片的時候，示範在面板上面（`ui/Screens.kt` 的 `WaitsForCard`），沒有小字；感應到卡片就換成清單
- 系統關掉動畫時照樣播，對報讀器是一個元素、唸 `app_demo.sense_android`，和第 6 步的示範相同
- **按下感應的按鈕之前沒有清單**：停下來之後清單在上、按鈕在下；面板被取消時，回到按下之前的畫面（`design/copy/card-proof.md`「app：每個畫面」，`ui/Model.kt` 的 `tapCard`）
- 模擬器上的過卡測試檢查：示範給報讀器的那一句、說明、右下角小字的兩個字樣和 `design/copy/` 逐字相同；進到這一步時小字是「停止播放」，按了變成「再看一次」，按示範本身也能再播、再停；「開始感應」在示範上面、不捲動就看得到，畫面上沒有清單。加上 `IAMREAL_RECORD_SENSE=<檔名>.webm` 時另外錄一段

## 第 6 步的示範

第 6 步有一段會動的示範，教怎麼把連結貼到 Threads（[#373](https://github.com/iamreal-tw/iamreal/issues/373)，`design/copy/card-proof.md`「示範」）：五個示意畫面排成一列，鏡頭從按「複製連結」一路帶到個人檔案多出來的那一行，帳號和網址是這張島民證明自己的。和網頁 `/hang/<短編號>`、iOS 播的是同一段。

- **時間表是 `design/motion/hang.json`**，建置時原樣包進安裝檔（`raw/hang_motion.json`），app 不另外抄一份。Android 播的是回程按左上角 ✕ 的那一版（`variants.android`）
- **算法是純函式**（`ui/demo/HangMotion.kt` 的 `hangStateAt`）：給時間表和秒數，算出那一刻鏡頭在哪、哪個框被標出來、哪一顆被按著、六個畫面變化各走了幾成、現在是四步裡的哪一步。不計時、不碰畫面。`HangMotionTest` 讀 `spec/vectors/teaching-animation.json` 的每一個答案，和網頁、iOS 對的是同一份
- **畫面**（`ui/demo/HangDemo.kt`）用 Compose 自己的元件畫，不加程式庫：整列一個 `graphicsLayer`（位移加縮放），計時用系統給的每一格（`withFrameNanos`，`ui/demo/DemoPlayer.kt`）。五個畫面上的每個框都回報過位置之後才算鏡頭，在那之前整列看不見。示意畫面裡的長度和字級是固定的 dp，不跟系統的字級：帳號最長 30 個字時留在一行，放不下的在尾端截掉
- **什麼時候播**：示範不會自己開始，而是停在第一格，上面蓋一層半透明的淺灰，中間有一顆「播放教學」按鈕，整張第一格都按得到；按了之後，示範才從頭播一次，停在最後一格（`ui/Widgets.kt` 的 `DemoFrame`、`DemoStart`，和網頁 `/hang` 相同，[#882](https://github.com/iamreal-tw/iamreal/issues/882)）。按了之後右下角才有一行小字，播的時候是「停止播放」（直接到最後一格），停了或播完是「再看一次」，點示範本身也一樣。app 切到背景的那段時間不算，回來接著播。示範下面一行字跟著示範的畫面換（`card-proof.md` 第 6 步 app 段的表），對報讀器隱藏
- **系統關掉動畫時照樣播**（[#369](https://github.com/iamreal-tw/iamreal/issues/369) 維護者 2026-11-26 的留言）：這段動畫是自己照每一格的時間算的，系統的那個設定本來就管不到它，app 也不去問；看的人用「停止播放」停下來
- **對報讀器**整段示範是一個元素，唸 `app_demo.hang` 那一句（完整的步驟）；裡面畫的字和下面那一行不唸
- **兩顆按鈕在示範上面**（[#1000](https://github.com/iamreal-tw/iamreal/issues/1000)）：連結下面是「複製連結」和「打開 Threads」，左右並排，位置和示範的第一格相同；字放大到放不下一行時上下排。「打開 Threads」照舊打開這個帳號的個人檔案；對報讀器唸完整的「打開 @alice 的 Threads 個人檔案」。最下面是主要按鈕「完成」，按了之後回到主畫面
- 模擬器上的過卡測試檢查：示範給報讀器的那一句、「播放教學」和右下角小字的兩個字樣和 `design/copy/` 逐字相同，示範在畫面上等一秒也不會自己開始，按「播放教學」才播，按「停止播放」後變成「再看一次」，「複製連結」和「打開 Threads」在同一行、一樣寬、在示範上面，「打開 Threads」給報讀器的是帶帳號的那一句，示範下面那一行不唸；改帳號之後也是同一個畫面，按「完成」回到主畫面。加上 `IAMREAL_RECORD=<檔名>.webm` 時，另外把示範從頭播一次、用模擬器主機這一側的錄影存下來（模擬器裡的 `screenrecord` 讀不到畫面）

## 意見回饋

設定頁的「提供回饋」和過卡出錯畫面的「回報問題」，都打開 app 裡的表單（[#618](https://github.com/iamreal-tw/iamreal/issues/618)，`design/copy/app.md`「意見回饋」；ADR-0041）。這張表單和網站的意見回饋頁是同一份表單，文字照網頁逐字用（不同的幾處見 `app.md`「意見回饋」），傳送到同一個介面 `POST /api/v1/feedback`（`docs/api/feedback.md`）；傳送到哪個網站，看這個 build 連的是哪一個網站：測試 app、上線前的正式 app 和開發用 build 都傳送到測試網站（「三種 app」）。

- **每次打開都是空的表單**（`ui/Feedback.kt` 的 `FeedbackModel`）：表單的內容只在 app 的記憶體裡，不寫進手機的儲存空間；按「返回」關掉表單時就清空。從過卡出錯的畫面打開時，畫面上的請求編號先填在內文的第一行，下面空一行，表單說明的後面多一句，說明這個編號代表什麼；請求編號是 1 到 64 個 0–9、a–f 的字元時才填入。按頁首的「返回」回到打開它的畫面，出錯的那一步原樣還在
- **送出的資料只有表單上的內容和裝置的欄位**（`feedback/Feedback.kt`）：內文、選填的 email、截圖，和自動帶上的 `client`（`android`）、`app_version`、`os_version`、`model`，加上使用統計不帶的 build 號碼（`app_build`，`versionCode`；`docs/api/feedback.md`「A build number」）。前四欄的值和使用統計送出的相同（`spec/counts.md`），由核心照使用統計的同一套規則檢查（`idc_feedback_device`，和 iOS 同一份；build 號碼是 1 到 7 位數字），不合格式的那一欄不送出（開發用 build 的版本 `dev` 就不送出，它的 build 號碼 2,000,000 照樣送出）。請求不帶過卡裝置編號、嘗試編號；請求編號只在使用者留著的內文裡。表單上不列出裝置的欄位；送出哪些欄位，寫在隱私權說明的「回饋」（[#634](https://github.com/iamreal-tw/iamreal/issues/634)）
- **截圖在手機上重新編碼後再送出**（`feedback/Screenshots.kt`）：選照片用系統的照片選擇器（`ActivityResultContracts.PickVisualMedia`、`PickMultipleVisualMedia`，只選圖片，還能附幾張就最多選幾張）；沒有照片選擇器的手機改用系統的選擇檔案畫面。app 不要求讀取相簿的權限。app 先檢查檔頭是不是 PNG 或 JPEG（HEIC 這類格式附不上），再用系統的解碼器讀成像素，畫到新的點陣圖上再存檔：PNG 存得進 1 MiB 就維持 PNG，不然和 JPEG 一樣存成 JPEG（白底），先降低品質，還是太大就再縮小，長邊最多 2,000 像素，步驟和網頁的相同（`Remake`）。存出來的圖片只有像素，原本檔案的 EXIF（拍攝地點、拍攝裝置）和檔名都不送出
- **選好的截圖排成一列縮圖**（`ui/Feedback.kt`，`feedback/Cells.kt`；`design/copy/feedback.md`「選好的截圖」）：每一張截圖佔一格，照選取的順序排列；重新存檔完成之前那一格是「處理中」，之後換成縮圖和「移除」。縮圖從重新存好、要送出的那一張解碼（`Screenshots.thumbnail`），不是從選的檔案，照螢幕的像素密度畫，整張縮小放進正方形的格子，不裁切。螢幕閱讀器唸出「截圖 1」「移除截圖 1」；畫面上不顯示檔名
- **送出前看得出來的錯誤就先提示**：內文超過 4,000 字、email 的格式不對時就先提示，規則和後端的相同（`worker/src/feedback.ts`），後端照樣再檢查一次。後端回的每一種代碼對應 `app.md` 的一句；`malformed` 是「送不出去，請稍後再試。」
- **「回報問題」出現在哪幾種停下來的情況**（`ui/Messages.kt` 的 `reportable`，`design/copy/card-proof.md`「後端回錯誤時」的 app 段）：第 2、3、5 步停在錯誤時，「回報問題」出現在錯誤訊息和請求編號下面、按鈕上面。目前暫停受理、人太多、5 分鐘到期，以及感應時說得出怎麼改的情況（取消感應、沒有感應到卡片、卡片中途離開、NFC 關著、PIN 不正確、換了另一張卡），都不出現「回報問題」。第 2、3 步停下來時有請求編號，也和第 5 步一樣顯示「回報問題時請附上這個編號」
- **app 不擋截圖**：視窗沒有 `FLAG_SECURE`，每一個畫面都截得到（ADR-0041：iOS 擋不住；只在 Android 擋，反而截不到要回報的那一步）。截圖可能拍到什麼，表單上寫明了
- **測試**：送出的內容、裝置欄位、請求編號那一行、送出前的規則、每一種回應對應哪一句、重新編碼截圖的步驟（給假的點陣圖，看它被要求畫成哪幾種大小和品質）是 `FeedbackTest`；請求帶什麼、每一種回應是 `FeedbackSendTest`（這台電腦上手寫回應的伺服器）；哪些停下來的情況有「回報問題」是 `ReportViewTest`；選好的截圖的格子怎麼排、移除或附不上一張之後後面的格子怎麼往前移、「處理中」時能不能送出是 `CellsTest`（格子的名稱是模擬器測試核對的）。系統的解碼和編碼、照片選擇器，以及從打開表單到後端存下回饋的整個流程，在模擬器上的過卡測試裡測（「模擬器上過一次卡」）

## 三種 app

Android 有三種 app（ADR-0040），識別碼不同，三個可以同時裝在一支手機上：

| | 正式 app | 測試 app | 開發用 build |
|---|---|---|---|
| build type | `release` | `trial`（AGP 不收 `test` 開頭的 build type 名稱） | `debug` |
| 識別碼 | `tw.iamreal.app` | `tw.iamreal.app.test`（`applicationIdSuffix = ".test"`） | `tw.iamreal.app.dev`（`applicationIdSuffix = ".dev"`） |
| 圖示下面的名稱（`design/copy/app.md`） | 島民證明 封測（`src/main/res/`） | 島民證明 測試（`src/trial/res/`） | 島民證明 dev（`src/debug/res/`） |
| 連哪裡 | 上線前：`https://test.iamreal.tw`、`https://test-data.iamreal.tw` | 測試網站，上線後也是 | 測試網站，上線後也是 |
| 打開它的 app 網域（「app 網域」） | 上線前：`test-app.iamreal.tw` | `test-app.iamreal.tw`，上線後也是 | 沒有 |
| 簽的場合字串 | 上線前：`iamreal-test:public:0` | `iamreal-test:public:0`，上線後也是 | `iamreal-test:public:0`，上線後也是 |
| 「到 Google Play 更新」開的頁 | `tw.iamreal.app` 的商店頁 | `tw.iamreal.app.test` 的商店頁：從內部測試裝的人在那一頁更新 | 沒有這個按鈕（不在 Google Play 上，和 iOS 的開發用 build 相同），句子照舊 |
| 怎麼裝 | Google Play 的內部測試（維護者手動觸發 [`upload-android.yml`](../.github/workflows/upload-android.yml)；「上傳到 Google Play」） | Google Play 的內部測試（維護者手動觸發 [`upload-android-test.yml`](../.github/workflows/upload-android-test.yml)） | 用線裝（「怎麼用線裝到手機」） |
| 顯示的版本 | 上傳時給：台灣的日期（`2026.11.5`，同一天相同） | 同左 | `dev` |
| build 號碼（`versionCode`） | 上傳工作流程的執行編號，不到 1,000,000 | 它自己的上傳工作流程的執行編號加 1,000,000，1,000,000 以上、不到 2,000,000 | 固定 2,000,000 |

環境寫在每個 build type 自己的 `app/src/<build type>/kotlin/tw/iamreal/app/Environment.kt`：連哪個網站、簽哪一份證明紀錄、商店頁是哪一頁。測試網站的網址和證明紀錄的編號只寫在 `app/src/main/kotlin/tw/iamreal/app/TestSite.kt` 一個地方，各個 `Environment.kt` 引用它。app 裡沒有切換的設定，後端也不能叫它換。Kotlin 呼叫核心時指定的證明紀錄永遠是這一份（`core/DeviceCore.kt`），所以 app 的程式拿不到正式的證明紀錄的場合字串。上線那天用一個 PR 讓正式 app 改連正式網站：改 `app/src/release/` 的那一個，並把 `release` 從 `app/build.gradle.kts` 的 `onTestSite` 拿掉，它的 app 網域換成 `app.iamreal.tw`（「app 網域」）（`checkApk` 只對這一組的 build type 要求連測試網站、不准出現正式網站，`BuildTest` 照它核對網站和場合字串）。測試 app 和開發用 build 的檔、它們在 `onTestSite` 裡的位置都不動；正式網站的設定現在還沒有。

**build 號碼為什麼這樣編**（ADR-0040「測試網站的最低版本」）：上線那天，測試網站的最低版本（ADR-0035，比的是 `versionCode`）調到 1,000,000，擋住正式 app 上線前每一個還連著測試網站的 build；測試 app 和開發用 build 一律在 1,000,000 以上，擋不到。正式 app 的號碼是它的上傳工作流程的執行編號，到 1,000,000 還要上傳一百萬次。測試 app 的號碼是另一個工作流程自己數的執行編號加 1,000,000，兩個 app 的號碼不會交錯。開發用 build 固定 2,000,000，比正式 app 和測試 app 都大，所以裝了它的手機不會被最低版本擋。`app/build.gradle.kts` 的 `buildNumbers` 寫了每個 build type 的範圍，`checkManifest` 擋住範圍以外的（「建置時的檢查」）。

第四種 build type `fake` 只給模擬器的測試（「模擬器上過一次卡」）：它是開發用 build 換上假卡片和本機的後端，識別碼 `tw.iamreal.app.dev.fake`、名稱和 build 號碼和開發用 build 相同，不會上傳到任何地方。它的「到 Google Play 更新」開正式 app 的商店頁（`app/src/fake/` 的 `Environment.kt`），模擬器的測試照正式 app 和測試 app 的樣子走過這個按鈕。

## app 網域

ADR-0040，`GLOSSARY.md`「app 網域」，規格 [#527](https://github.com/iamreal-tw/iamreal/issues/527)。在手機上打開 app 網域的任何網址，裝了 app 就打開 app（Android App Links）；網址送什麼、沒裝 app 時落在哪一頁，見 [`worker/README.md`「app 網域」](../worker/docs/app-domain.md#app-網域)。

- **誰認哪一個**：app 網域跟著 build 連的網站。正式 app 和測試 app 都連測試網站，所以都認 `test-app.iamreal.tw`；開發用 build（和模擬器測試的 `fake`）不認任何 app 網域，不用公開 debug 金鑰的指紋。網域只寫在 `app/build.gradle.kts` 的 `appDomains`；宣告是 `app/src/app-domain/AndroidManifest.xml` 一份，`release`、`trial` 兩個 build type 都用它，主機從 `appDomains` 填進去。`checkManifest` 照 `appDomains` 核對每一種 build 合併後的 manifest（「建置時的檢查」）。
- **怎麼宣告**：app 的那一個畫面（`MainActivity`）多一個 `intent-filter`：`VIEW`、`DEFAULT`、`BROWSABLE`，`https`，只有主機、不限路徑，`autoVerify="true"`，系統去抓主機的 `/.well-known/assetlinks.json` 驗證。不註冊自訂的網址前綴（#92）。`test.iamreal.tw` 上的連結（第 6 步的 `/hang/<短編號>`）照舊在瀏覽器裡打開。
- **從連結打開和從主畫面打開相同**：app 不讀網址裡的任何東西（`MainActivity.kt` 的 `handle`）。畫面只有一份：`MainActivity` 是 `singleTask`，不管是瀏覽器、相機、還是在自己的畫面上直接開它的 app（例如內建的瀏覽器）打開，都是把 app 原本的那一個叫到前面；過卡做到一半時，回到原本的畫面，不重設、不疊出第二份。代價是 app 再被打開時，會關掉它自己開在同一個 task 裡、疊在上面的畫面：系統的設定頁（NFC 的設定）和通知權限的詢問（當作沒有允許）。分享面板因此開在自己的 task，分享到的 app 裡寫到一半的貼文不會被關掉。過卡的狀態本來就只在行程的記憶體裡，app 被系統收掉之後從連結打開，和從手機的主畫面打開一樣，都從 app 的主畫面開始。
- **同一支手機上兩個都裝時**：系統交給最後安裝的那一個（[Add Android App Links](https://developer.android.com/training/app-links/add-applinks)「Check for multiple apps associated with the same domain」）。
- **測試 app 還驗證不過**：它還沒建在 Play Console（[#479](https://github.com/iamreal-tw/iamreal/issues/479)），沒有 Google 產生的簽章金鑰，`assetlinks.json` 還沒列它。在那之前系統不把連結交給測試 app：Android 12 起，沒驗證過的網域在瀏覽器裡打開（[Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks)）。
- **上線那天**：正式 app 改認 `app.iamreal.tw`，和改連正式網站同一個 PR（「三種 app」）：`appDomains` 的 `release` 換掉。測試 app 的不動。同一個 PR 讓正式 app 不畫畫面最上面「測試網站」的標示（`ui/Widgets.kt` 的 `TestSiteMark` 現在一律畫，`design/copy/app.md`「測試網站的標示」）。

在手機上確認（裝好從 Google Play 下載的 build 之後；Android 14 以下只在安裝或更新時驗證）：

```
adb shell pm get-app-links tw.iamreal.app        # test-app.iamreal.tw: verified
adb shell pm get-app-links tw.iamreal.app.test
adb shell pm verify-app-links --re-verify tw.iamreal.app   # 改了 assetlinks.json 之後重新驗證
```

## 上傳到 Google Play

正式 app 和測試 app 只從 GitHub Actions 上傳（ADR-0036、ADR-0040）：維護者在 `main` 上手動觸發 [`.github/workflows/upload-android.yml`](../.github/workflows/upload-android.yml)（正式 app，建置 `bundleRelease`）或 [`.github/workflows/upload-android-test.yml`](../.github/workflows/upload-android-test.yml)（測試 app，建置 `bundleTrial`）。測試 app 建最新的 `main`；正式 app 建觸發時給的提交，那個提交要先上傳過測試 app，否則在建置之前就停（「發正式版」）。兩個都只上傳 commit status `full-flow` 是成功的提交（兩個 app 的完整過卡流程在那個提交上通過，#837；`main` 剛合併了 PR 時，最新的提交要等合併後的測試跑完才能上傳），不是成功的就在建置之前停下（[`.github/README.md`「上傳的提交要有 `full-flow`」](../.github/README.md#上傳的提交要有-full-flow837)）。兩個都跑 `build.gradle.kts` 的 bundle 檢查（「建置時的檢查」）、用上傳金鑰簽章，傳到那個 app 的內部測試。簽章、上傳、版本號怎麼算，見 [`.github/README.md`「上傳 Android 的 app」](../.github/README.md#上傳-android-的-app175)。

版本由兩個 Gradle 屬性給：`-Piamreal.versionName=2026.11.21 -Piamreal.versionCode=42`（`app/build.gradle.kts`）。沒給的時候顯示的版本是 `dev`，build 號碼是那個 build type 範圍裡的第一個：正式 app `1`、測試 app `1000000`；開發用 build 不收這個屬性，固定 `2000000`。

## 發正式版

正式 app 上傳的 build，一定是從上傳過測試 app 的那一個提交建置的（ADR-0040「誰上傳、誰發布」，[`.github/README.md`「正式 app 只建上傳過測試 app 的提交」](../.github/README.md#正式-app-只建上傳過測試-app-的提交641)）。每次發正式版照這個順序做；上線前，每次上傳正式 app（現在的封閉測試）也一樣，先用同一個提交上傳一次測試 app。

1. 要發的改動合併到 `main`
2. 上傳測試 app，在測試網站上測：

   ```
   gh workflow run upload-android-test.yml --repo iamreal-tw/iamreal --ref main
   ```

   從 Google Play 的內部測試裝測試 app
3. 用同一個提交上傳正式 app，到 Google Play 的內部測試。測試 app 那次上傳的提交，在那次執行的頁面上看得到，也可以這樣列出來：

   ```
   gh run list --repo iamreal-tw/iamreal --workflow upload-android-test.yml --branch main --status success --limit 5 --json headSha,createdAt,url
   gh workflow run upload-android.yml --repo iamreal-tw/iamreal --ref main -f commit=<提交>
   ```

   給的提交不在 `main` 的歷史裡，或 `upload-android-test.yml` 沒有在它上面成功跑過，第一個工作 `tested` 就停下來，訊息寫出停下的原因
4. 從 Google Play 的內部測試裝那一個 build，在正式網站上照下面的清單試
5. 在 Play Console 把那一個 build 升上正式版
6. 在那個提交推標籤 `android/v…`（ADR-0036「版本號和標籤」）

清單（從商店裝的那一個 build，維護者用自己的手機和卡片）：

1. 打開 app，看版本：「設定」的「版本」是「日期（build 號碼）」（`design/copy/app.md`「設定」）。日期是正式 app 上傳那天的台灣日期，build 號碼是 `upload-android.yml` 那次執行的編號；再到 Play Console 的內部測試版本裡核對同一個 build 號碼
2. 用維護者自己的卡片再次過卡。手機上還沒有島民證明時，從「取得我的島民證明」開始：感應卡片，填卡片現在的帳號，輸入 PIN 碼，再感應一次。已經有的話，按「更新島民證明」，輸入 PIN 碼，感應一次
3. 查卡片現況（簽完之後自己做；從「取得我的島民證明」來的停在「確認公開」，更新會自己往下）
4. 走到最後。這會寫進一筆真的紀錄，只更新上次過卡日，不用掉更換的次數。卡片在那一份證明紀錄上還沒有宣告時（例如正式網站第一次發版），這一步是新宣告

上線前正式 app 還連測試網站，清單第 4 項寫進的是測試的證明紀錄；清單照樣走一次。

## 商店頁的圖片

Google Play 商店頁的圖片（截圖是 [#489](https://github.com/iamreal-tw/iamreal/issues/489) 的第一版，圖示和主題圖片是 [#490](https://github.com/iamreal-tw/iamreal/issues/490) 的）。都由程式產生，在這台電腦上跑，產生的圖不進程式庫：維護者在 Play Console 的商店資訊上傳。改了 app 的排版、字、顏色之後重跑，換掉商店頁上的。

**手機截圖 4 張**：「模擬器上過一次卡」的測試加上 `IAMREAL_STORE_SCREENS=<目錄>`，在新宣告的那一次拍：

| 檔名 | 畫面 |
|---|---|
| `phone-1-read.png` | 「感應卡片」，感應的面板等著卡片 |
| `phone-2-pin.png` | 輸入 PIN 碼，打好了（畫面上是圓點） |
| `phone-3-accounts.png` | 「你的 Threads 帳號」，填了 `@alice` |
| `phone-4-home.png` | 第一次過卡完成之後的主畫面：卡和「分享到 Threads」 |

```
cd ../web
IAMREAL_STORE_SCREENS=$PWD/../android/test-output/store IAMREAL_BB=<bb 6.0.0 的路徑> node --experimental-strip-types ../android/test/flow.ts 4
```

- 準備和「模擬器上過一次卡」相同（模擬器、`-skin 1080x2280`）；第一次取得在第 4 份，所以只跑那一份，截圖在途中拍。測試沒有全過時，圖照樣留著，但先看哪裡沒過再用
- 每一張是模擬器整個螢幕，和測試相同的大小：1080×2280、密度 420。Google Play 收的手機截圖是 JPEG 或 24 位元、沒有透明度的 PNG，每邊 320 到 3,840 像素、長邊不超過短邊 2.3 倍（[Add preview assets](https://support.google.com/googleplay/android-developer/answer/9866151)）。`screencap -p` 給的 PNG 有透明度，所以測試讀 `screencap` 的原始像素，自己寫成 RGB 的 PNG（`test/emulator.ts` 的 `screenshotRgb`），拍完逐張核對，不合就算沒過
- 拍的那一刻，系統的狀態列換成示範模式（Android 的 SystemUI demo mode）：時間固定 09:00、電池和訊號滿格、網路連上（測試關掉了模擬器的網路）、沒有通知的圖示。拍完換回來
- 畫面上的都是假資料：假卡片（姓名「測試用戶」）、帳號 `@alice`、本機後端給的島民編號。沒有真的姓名
- 測試的 build（`fake`）和發出去的 app 畫面是同一份程式；它連的是本機的後端，畫面上不出現網址

**圖示和主題圖片**（512×512、1024×500）：`test/AppIcon.java` 照 app 的圖示畫（「圖示」）。

## 換卡面的許可

送出成功時，伺服器給一份換卡面的許可和它的到期時刻（`face_permit`、`face_permit_expires`，`docs/api/card-proof.md`）。app 不讀許可的內容，把它和到期時刻跟島民證明公開的內容存在一起（ADR-0016「app 在手機上留下什麼」；#900、#902），之後從主畫面的「換一張卡面」選一張、按「換成這一張」就換好，不用卡片和 PIN 碼。

- **存在哪裡**：`home/KeptProofs.kt` 的 `KeptPermit`，經 `home/StoredProof.kt` 寫進 app 自己的偏好設定檔 `island_proof`（`face_permit`、`face_permit_expires` 兩個鍵）。這個檔在 app 私有的資料夾，`AndroidManifest.xml` 設了不進系統的備份和換機的傳輸；沒有放進任何會同步的地方。只存一份；app 不存匿名編號，用存著的許可換卡面時，請求只有許可和卡面的代號（`backend/Backend.kt` 的 `cardFace`）
- **什麼時候刪**：再做完一次流程（換成新的；回應沒有到期時刻或沒有許可時就沒有）、停用島民證明、設定裡讓手機忘記這張島民證明、往下拉時伺服器說沒有這一張、到期時刻過了（照手機的時鐘；到期之後下一次打開卡面頁時刪，`KeptProofs.permit`）、拿它換卡面而伺服器不收（`permit_unknown`，或只帶許可的請求被回 `malformed`；`KeptProofs.dropPermit`）。伺服器回 `permit_expired` 而手機的時鐘還沒到到期時刻時不刪：那是政治類的卡面（每次都要卡片在場）或時鐘慢了，這一頁改成「更新島民證明後換上」
- **沒有設簽許可密鑰的網站**：許可是 30 分鐘的那一種，到期時刻也照伺服器給的存；它只能和匿名編號一起送，所以從主畫面用它換卡面時伺服器回 `malformed`，app 把它刪掉，卡面頁改成「更新島民證明後換上」。回應沒有到期時刻時，許可不存，只放在記憶體（`faces/FaceChoice.kt` 的 `Permit`），當成從收到起 29 分鐘內有效
- **不進 log、crash 報告、使用統計和意見回饋**：app 不寫任何 log，也沒有回報 crash 的套件；使用統計（`flow/Counts.kt`）和意見回饋（`feedback/`）的程式沒有碰許可；許可不顯示在任何畫面上，所以截圖裡也沒有。`SourcesCopyTest` 檢查原始碼沒有寫 log 的呼叫、這兩處的程式沒有出現 permit；`KeptProofsTest` 檢查 `KeptPermit` 和帶著它的 `Got` 轉成文字時沒有許可的內容。要自己查，在 `app/src/main/kotlin` 搜尋 `permit`，碰到它的只有 `flow/CardProof.kt`（讀回應）、`home/KeptProofs.kt`（存）、`faces/FaceChoice.kt` 和 `backend/Backend.kt`（送）、`ui/Model.kt`（接起來）；`ui/FacesView.kt` 只用「許可還有沒有效」的真假值，`ui/Route.kt` 只在註解裡提到
- **拿到解鎖手機的人**能用它換這張島民證明的卡面，直到許可到期或持卡人再過一次卡；改不了帳號和日期。許可被複製走時，讓手機忘記沒有用，要再過一次卡（ADR-0016）

## PIN、憑證、簽章在哪裡

要檢查它們有沒有離開手機，看這幾個檔：

| 東西 | 在哪裡 | 什麼時候清掉 |
|---|---|---|
| PIN | 輸入時在 `ui/Model.kt` 的 `PinField`（一個字元陣列，不是字串；輸入欄位裡只有圓點）。欄位裡是什麼就送什麼（`PinField.edit`）：有卡片不收的字時，整個 PIN 都不送，只有貼上的字最後面的換行不算；密碼管理員一次填入時，原本的字全部換掉。按「感應卡片」時交給 `flow/CardProof.kt` 一份位元組；卡片簽好之後欄位清空，流程的那一份留到確定不用再感應為止，要多感應一次時留到那一次送出之後。憑證檢查通過，才交給卡片。感應時 `card/GpkiCard.kt` 把它補成卡片要的 10 個位元組，在安全通道裡加密後送給卡片；卡片一回答，交給它的那一份和補好的那一份都蓋成零 | 到了「確認」（卡片簽的就是要送出的清單）、多感應的那一次送出後、取消、停下來、卡片回 PIN 不正確、安全通道建立不起來、離開 app 或鎖上手機、簽完滿 5 分鐘還沒按確認；都是蓋成零 |
| 憑證 | 感應讀到的幾張交給核心；選中的那一張 `CardProof` 留一份。卡片接受過這個 PIN 之後再感應，或多感應一次，先比對是不是同一張，**比對相同才把 PIN 交給卡片** | 算完證明、取消、停下來 |
| 卡片上的姓名 | 完整的只在核心裡。核心回給 app 的中間已經遮掉（王○明），只寫在第一次取得的第 1 步，和 PIN 不正確之後的主畫面 | 開始下一次過卡、關掉 app |
| 兩個簽章 | 感應之後在 `CardProof` 的記憶體裡，到算完證明為止。取得、改帳號、停用等持卡人按下「確認」畫面上的按鈕才算；更新和換卡面查到現況後直接算 | 算完證明、取消、停下來、簽完滿 5 分鐘還沒按確認、更新和換卡面在送出之前離開 app |

- **不寫磁碟。** 做到一半的過卡只在行程的記憶體裡（`MainActivity` 的 `model`）：不放進系統的狀態保存（`onSaveInstanceState` 交出去的是空的），不寫檔案。app 被系統結束就從主畫面來
- **存下來的只有四樣**，都在 app 自己的資料夾，不進備份（`AndroidManifest.xml` 的 `allowBackup="false"` 和 `data_extraction_rules.xml`，`BackupTest` 核對）：這支手機最近一次過卡取得的島民證明的公開內容（ADR-0016「app 在手機上留下什麼」；`home/StoredProof.kt`：`shared_prefs/island_proof.xml` 的短編號、Threads 帳號、第幾張、上次用自然人憑證簽署的日子、卡面、連結預覽圖的版本號，和 `files/island_proof_card.png` 伺服器畫的卡的圖），不進使用統計；每把發證金鑰用過的最高清冊編號（`MainActivity.kt` 的 `StoredCrlNumbers`，清冊編號是公開的數字）；提醒開著時的四樣東西，或「問過了」的記號（`reminder/Phone.kt` 的 `PreferencesStorage`，「過卡提醒」）；過卡裝置編號和產生的日子（`MainActivity.kt` 的 `StoredDeviceId`，16 個隨機位元組，台灣的日期起算 31 天後換新的，舊的不留，`flow/Counts.kt`；ADR-0039）
- **連網路的只有 `backend/Backend.kt`**：後端過卡的四個介面、主畫面的 `card-page` 和 `card-image`（短編號寫在請求內容裡，不出現在網址）、選卡面的 `faces`、縮圖（`/face-img/` 底下的圖，同一份給每一個人）、`face-preview`（帶短編號）和 `card-face`（剛送出的那一次帶場合字串、匿名編號和換卡面的許可；用存著的許可時只帶許可和選的卡面；都寫在請求內容裡）、使用統計和意見回饋的介面，和清冊鏡像的兩種檔案，位置是建置時寫死的。拿題目的那一個請求（`POST /api/v1/challenges`）送出去之後回應的第一行沒有來時（連線被關，或等到逾時），再送一次，第二次還是沒有才寫「伺服器的回應不正確……（代碼 network）」（[#404](https://github.com/iamreal-tw/iamreal/issues/404)）：手機停在填帳號、輸入 PIN 的那幾分鐘，先前留著的連線可能已經不通了。多拿一個題目沒有副作用；送出紀錄的請求不自己重送。連不上伺服器（沒有網路）不重送。最壞的情況是等兩次逾時（各 30 秒）才看到那一句。`ChallengeAgainTest` 對這台電腦上一個手寫回應的伺服器測這幾種情況；模擬器上的過卡測試讓伺服器把一次題目的請求讀完就關掉連線，過卡照常走完。請求不帶 cookie。主畫面、「你的島民證明」和卡面頁的 `card-page`、`card-image`、`face-preview` 帶短編號（`card-image` 另帶第幾張），都不帶過卡裝置編號。帶著手機的東西的只有三種：使用統計（`POST /api/v1/counts`，見下一點）、意見回饋（`POST /api/v1/feedback`，使用者自己寫的內文和 email、自己選的截圖，加上系統版本、app 版本和 build 號碼、手機型號；「意見回饋」）和送出一筆，送出一筆多帶過卡裝置編號（`device_id`，後端只記在連線紀錄，ADR-0022、ADR-0039）。送出去的內容由核心組，只有 `device_id` 是 `flow/CardProof.kt` 的 `withDeviceId` 加在核心組好的內文最前面（它不是證明的一部分，核心不經手）；核心在檢查都通過之前不算匿名編號（`device-core/README.md`「檢查都通過了」），所以這裡的程式順序寫錯時，帶著匿名編號的請求送不出去
- **使用統計**（`flow/Counts.kt`，`spec/counts.md`；ADR-0032、ADR-0039）：過卡到了表上的哪一步、停下來或要再試一次的原因代碼、感應中途卡片離開（第幾次感應）、下載清冊、建樹、算證明花了多久的分級。一筆一個請求，在另一條執行緒送，不等回應、送不出去不重送，過卡照常。每一筆帶 `client`（`android`）、嘗試編號（一次過卡一個，只在記憶體裡）、過卡裝置編號、系統版本（`Build.VERSION.RELEASE`）、app 版本（`versionName`）、手機型號（`Build.MODEL`，不是使用者替手機取的名字）；版本和型號不合格式的整個不送。內文由核心照步驟表組（`idc_count`），後端會丟掉的那一筆不送。原因是 `Counts.reasonOf` 從停下來的代碼選的，不帶例外、卡片、伺服器的任何文字，也沒有帳號、匿名編號、卡片上的值。停下來（過卡結束）和要再試一次（畫面在同一次過卡讓人再按，人太多被擋的卡片現況、題目、送出也是）分開送；送出被擋之後再送同一筆是動作 `resubmit`。完成之後，第 6 步按「複製連結」是 `done_copy_link`，按一次送一筆，帶完成的那一次的嘗試編號（`Counts.Attempt.afterDone`）：量的是按了，不是真的貼上。在主畫面按「分享到 Threads」，或在從主畫面打開的「放到 Threads 個人檔案上」按「複製連結」，都不屬於任何一次過卡，app 不送出使用統計。嘗試編號留到回到主畫面（`Model.opened`）；用系統的返回鍵從第 6 步離開 app 時，行程還在、畫面也留著，但完成的那一次的嘗試編號跟著丟掉（`MainActivity.onDestroy`、`Model.leftApp`），再打開 app 按「複製連結」不送；還沒完成時（例如一天的上限，第 4 步的「重新放上連結」）按「複製連結」不送。`open` 在主畫面出現時送。持卡人自己取消、呼叫的順序不對被拒絕（什麼都沒改變）都不送。不用 AAID、推播權杖，沒有第三方的分析（#94）
- **碰卡片的只有 `card/` 這一層**：一次感應是一次 `tap`，裡面先 `readCertificates`（不用 PIN），再 `signTwo`（帶 PIN；多感應的那一次是 `sign`）。發出去的 app 用 NFC 讀真卡片（「讀卡」）。要的權限多一個 `NFC`，它只讓 app 和貼在手機上的卡片說話
- 看島民證明、Threads 的個人檔案都是開瀏覽器（或 Threads 的 app），app 裡不載入任何網頁。點主畫面的卡，會打開這張島民證明的頁面。主畫面「還沒有自然人憑證，怎麼申辦？」裡的兩個連結也是交給別的 app（`design/copy/card-proof.md`「1. 開始之前」）：「找附近的戶政事務所」交給手機的地圖 app 搜尋「戶政事務所」（`geo:0,0?q=…`；手機上沒有 app 接這種網址時，改開地圖網站的同一個搜尋），另一個開內政部憑證管理中心的網站。這時還沒有讀卡，兩個都不帶任何過卡的資料；app 不要位置的權限，附近是地圖自己判斷的（`ui/Screens.kt` 的 `FIND_OFFICE_MAP`）。「確認」畫面的「隱私權說明」連結，會用瀏覽器打開網站的 `/privacy`。回到 app 時，如果卡片簽完還沒滿 5 分鐘，畫面仍停在「確認」；滿 5 分鐘時，app 會清除簽章，回到主畫面（PIN 在「確認」出現時就清除了）。主畫面「分享到 Threads」旁邊的小按鈕交給系統的分享面板，帶一句話（有後端回的順序號碼就寫「第 N 張」）和這張島民證明的網址（後端回了連結預覽圖的版本號就接 `?v=`，`ui/Messages.kt` 的 `sharedWith`）

### 什麼算離開 app

app 的畫面完全看不到了，就算離開（`MainActivity.onStop`，[Android 的說明](https://developer.android.com/guide/components/activities/activity-lifecycle#onstop)）；這時清掉 PIN（`ui/Model.kt` 的 `left`）。只是被系統的東西蓋住、或失去焦點，不算。

| 情況 | 算不算 | 測試 |
|---|---|---|
| 回手機的主畫面、切到別的 app | 算 | 模擬器 |
| 鎖上手機、螢幕關掉 | 算 | 模擬器（電源鍵關螢幕，再解鎖） |
| 系統的 NFC 設定，或別的設定頁 | 算：那是另一個 app 的整個畫面 | 模擬器 |
| 打開「最近使用的 app」 | 看手機的桌面程式：蓋住整個畫面的算，用手勢滑到一半又放開的不算 | 沒有測：每一家手機的桌面程式不同。選了別的 app 就是第一列 |
| 整個畫面的來電 | 算，和切到別的 app 相同；只在上方跳出一塊的來電不算 | 沒有測：app 收到的是同一個 `onStop`，和第一列沒有分別 |
| 下拉通知 | 不算：app 還在下面，只失去焦點 | 模擬器 |
| 分割畫面時用另一個 app | 不算：app 還看得到 | 模擬器 |
| 權限的對話框 | 不算：對話框後面還看得到 app | 沒有測：app 唯一會問的是過卡提醒的通知權限，在主畫面和「選間隔和時刻」那一頁才問，這時手機上沒有 PIN；Android 12 以下不問，測試的模擬器是 Android 10 |
| 等卡片的面板 | 不算：面板是 app 自己畫的，Android 感應卡片時沒有系統的畫面 | 模擬器（每一次感應） |
| 轉動手機、改字級、切換深色 | 不算：app 的畫面還在，或馬上重建（`isChangingConfigurations`） | 沒有測：`AndroidManifest.xml` 的 `configChanges` 讓這幾種都不重建畫面 |

## 目錄

| 路徑 | 內容 |
|---|---|
| `app/src/main/kotlin/tw/iamreal/app/core/` | `DeviceCore`：Kotlin 呼叫核心的唯一入口，每個函式對應 `device-core/include/iamreal_device_core.h` 的一個 C 函式。失敗時丟 `DeviceCoreException`，裡面只有代碼 |
| `app/src/main/kotlin/tw/iamreal/app/flow/` | `CardProof`：一次過卡，沒有畫面，順序照 `web/src/flow.ts`；每一項檢查和計算都交給核心。`Counts`：使用統計和過卡裝置編號。`Platforms`：app 自己認得的平台（只有 Threads） |
| `app/src/main/kotlin/tw/iamreal/app/card/` | 「卡片」這一層：介面（`Card.kt`），和用 NFC 讀真卡片的三個檔（「讀卡」） |
| `app/src/main/kotlin/tw/iamreal/app/backend/` | 送給後端和清冊鏡像的請求 |
| `app/src/main/kotlin/tw/iamreal/app/faces/` | 選卡面：讀卡面的清單（`FaceList.kt`），清單放在記憶體裡，5 分鐘內不重新取得（`FaceLists.kt`），預覽、換卡面和換卡面的許可（`FaceChoice.kt`；許可存在哪裡見「換卡面的許可」）。畫面在 `ui/Faces.kt`、`ui/FacesView.kt` |
| `app/src/main/kotlin/tw/iamreal/app/feedback/` | 意見回饋送出的內容和規則（`Feedback.kt`），截圖在手機上重新編碼（`Screenshots.kt`）。「意見回饋」 |
| `app/src/main/kotlin/tw/iamreal/app/reminder/` | 過卡提醒：下次提醒的日子怎麼算、存什麼（`Reminders.kt`），日子和時刻的寫法（`When.kt`），系統的鬧鐘、通知和接收器（`Phone.kt`） |
| `app/src/main/kotlin/tw/iamreal/app/ui/` | 啟動畫面和過卡的畫面（Compose）、每一種過卡走哪幾個畫面（`Route.kt`）、感應的面板、哪個情況顯示 `design/copy/` 的哪一句、主題的數值（`Theme.kt`）；提醒的畫面和設定頁（`Reminder.kt`）；意見回饋的表單（`Feedback.kt`） |
| `app/src/main/kotlin/tw/iamreal/app/TestSite.kt` | 測試網站的網址和測試的證明紀錄的編號，只寫在這裡 |
| `app/src/release/`、`app/src/trial/`、`app/src/debug/` | 正式 app、測試 app、開發用 build 各自的 `Environment.kt`（連哪個網站、簽哪一份證明紀錄、商店頁），測試 app 和開發用 build 各自的名稱（`res/`；正式 app 的在 `src/main/res/`）。「三種 app」 |
| `app/src/app-domain/` | 正式 app 和測試 app 宣告 app 網域的 `AndroidManifest.xml`，主機從 `app/build.gradle.kts` 的 `appDomains` 填。「app 網域」 |
| `app/src/real/` | 發出去的安裝檔和用線裝的建置接到什麼（`Target.kt`）：`Environment.kt` 的網站、NFC 讀的卡片、核心自己的 session |
| `app/src/fake/` | 只給模擬器測試的建置（build type `fake`）：假卡片、本機的後端、認測試金鑰的 session，和它自己的 `Environment.kt` |
| `app/src/testing/` | `TestingCore`：測試用的函式庫才有的那一個函式。只編進 `fake` 和單元測試 |
| `test/` | 模擬器上過卡的測試（Node），見「模擬器上過一次卡」；它也拍商店頁的截圖（「商店頁的圖片」）。畫 app 的圖示、商店頁的圖示和主題圖片的 `AppIcon.java`（「圖示」） |
| `jni/` | JNI 那一層（C）：把 `idc_` 的 C 函式包成 Kotlin 呼叫得到的函式。照 `device-core/README.md`「C 函式的慣例」釋放和清除；只呼叫 `idc_` 開頭的函式 |
| `build-native.sh` | 編 `device-core/` 的靜態函式庫，和 JNI 那一層連結成 `libiamreal_device_core_jni.so` |
| `fetch-zig.sh`、`zig.sha256` | 下載 Zig 0.15.1，核對 SHA-256 |
| `bundled.sha256` | 包進安裝檔的電路檔和驗證金鑰的 SHA-256。參數檔的在 `device-core/crs.sha256`，由 `device-core/fetch-crs.sh` 下載（和 iOS 共用） |
| `app/build.gradle.kts` | 識別碼、build 號碼、`minSdk`、函式庫和內建的檔案怎麼進安裝檔、建置時的檢查 |
| `gradle/verification-metadata.xml` | Gradle 下載的每個外掛和程式庫的 SHA-256 |

## 原生的函式庫

Aztec 給 Android 的 Barretenberg 靜態函式庫是用 Zig 0.15.1 編的（函式庫裡每個目的檔的 `.comment` 寫的是 zig-bootstrap 的 clang 20.1.2），用的是 LLVM 的 libc++（`std::__1`）。NDK 的 libc++ 是 `std::__ndk1`，兩者連結不起來（[#88](https://github.com/iamreal-tw/iamreal/issues/88)）。所以：

- `.so` 由同一版 Zig 連結，libc++ 靜態連進去。Zig 由 `fetch-zig.sh` 從 ziglang.org 下載，核對 `zig.sha256`（取自 ziglang.org 的下載頁）
- NDK 提供 Android 的 C 標頭檔和函式庫（sysroot），和一個 C 編譯器：`device-core/` 的套件裡只有 `blake3`（Noir 的 ACVM 帶進來的）有 C 和組合語言（SIMD 的部分），由 cc-rs 編。`build-native.sh` 把 NDK 的 `<target><minSdk>-clang` 和 `llvm-ar` 交給 cc-rs（`CC_<target>`、`AR_<target>`），這是 Rust 在 Android 上常見的設法，編出來的程式碼和 minSdk 一致。這段 C 沒有用到 C++，和上面 libc++ 的問題無關；最後的連結仍由 Zig 做
- `.so` 只開放 Java 執行環境要找的函式（`jni/exports.map`）：`JNI_OnLoad` 和 `DeviceCore` 的幾個（測試用的函式庫多 `TestingCore` 的一個）。Barretenberg 自己的 C 函式和 `idc_` 的函式都在裡面，但從 `.so` 外面呼叫不到
- 不連結 `liblog`
- 連結時加 `-z defs`：有函式沒人定義，連結就停，不會等到手機上載入才失敗
- 分頁對齊 16 KB（`max-page-size=16384`）
- JNI 那一層載入時比對 `idc_abi_version()` 和標頭檔的 `IDC_ABI_VERSION`，不同就不載入

發出去的安裝檔（release）只有 `arm64-v8a`。開發用 build（debug）多帶 `x86_64`，給 x86-64 電腦上的模擬器；Apple 晶片的 Mac 上，模擬器用的也是 `arm64-v8a`。

## minSdk：29（Android 10）

`minSdk` 是 NDK 和 Barretenberg 的 Android 函式庫要求的較高者（[#155](https://github.com/iamreal-tw/iamreal/issues/155)），不往上加：

| 來源 | 要求 | 依據 |
|---|---|---|
| NDK 29.0.14206865 | 21 | sysroot 裡最低的 API 是 21 |
| Barretenberg 6.0.0 的 Android 函式庫 | **29** | 它的執行緒區域變數用 ELF TLS（目的檔裡是 `R_AARCH64_TLSDESC_*` 的重定位，沒有 `__emutls` 的符號），連結出來的 `.so` 有 `PT_TLS` 區段。Android 從 API 29 才支援：「Android supports ELF TLS starting at API level 29」（[Android changes for NDK developers](https://android.googlesource.com/platform/bionic/+/HEAD/android-changes-for-ndk-developers.md)，「ELF TLS」，2026-11-20 讀） |

自己核對：

```
NDK=$ANDROID_HOME/ndk/29.0.14206865/toolchains/llvm/prebuilt/<darwin-x86_64 或 linux-x86_64>/bin
$NDK/llvm-readelf -r ../device-core/vendor/barretenberg/arm64-android/libbb-external.a | grep -c TLSDESC
$NDK/llvm-readelf -lW app/build/intermediates/merged_native_libs/release/mergeReleaseNativeLibs/out/lib/arm64-v8a/libiamreal_device_core_jni.so | grep TLS
```

量測時的實驗 app（#88）用 26 連結，但裡面的函式庫是同一份，要的同樣是 29；Android 9 以下沒有實際裝過。殼在 API 29 的模擬器（`arm64-v8a`）上跑過 debug 和 release 兩種建置。`x86_64` 的函式庫同樣有 `PT_TLS`，有編、有連結、有包進 debug 的安裝檔，但還沒有在 x86-64 的模擬器上載入過（這裡沒有那種電腦）。

`targetSdk` 和 `compileSdk` 是 36。

## 內建的檔案

電路檔、驗證金鑰、參數檔包進安裝檔（ADR-0035），在 `assets/` 底下：

| 檔案 | 從哪裡來 |
|---|---|
| `card_proof_rs2048.json`、`card_proof_rs4096.json` | `web/circuits/`（進版控的那兩份） |
| `card_proof_rs2048.vk`、`card_proof_rs4096.vk` | `verifier/vk/` |
| `bn254_g1_compressed_2p18.dat`（8 MiB）、`bn254_g2.dat` | `device-core/fetch-crs.sh` 從 Aztec 的 CDN 下載到 `device-core/vendor/crs/`，和 `web/scripts/fetch-crs.mjs` 抓的是同樣的檔案 |

`bundled.sha256` 和 `device-core/crs.sha256` 列出每一個的 SHA-256，數字和 `web/circuits/README.md`、`web/src/prover/artifacts.ts` 相同。建置時每個檔案先核對再複製（`bundleFiles`），做出安裝檔後再核對一次裡面的檔案（`checkApk`）。app 用它們之前，核心還會照寫死在 `device-core/` 的 SHA-256 再核對一次（ADR-0035）：卡片簽好之後一次，算證明之前再一次。

`design/` 的六個檔建置時原樣複製進安裝檔的資源（`copyDesign`，清單是 `app/build.gradle.kts` 的 `designResources`），app 的程式裡沒有給人看的句子：

| 資源 | 來源 |
|---|---|
| `raw/card_proof_copy.json` | `design/copy/card-proof.json`：過卡畫面上的每一句話 |
| `raw/app_copy.json` | `design/copy/app.json`：只在 app 上、不屬於過卡的字 |
| `raw/hang_motion.json` | `design/motion/hang.json`：第 6 步示範的時間表（「第 6 步的示範」） |
| `raw/sense_motion.json` | `design/motion/sense.json`：「感應卡片」示範的時間表（「「感應卡片」的示範」） |
| `raw/home_card.png` | `design/screens/proof-og-image.png`：主畫面介紹的圖裡那張島民證明卡（`@alice` 的例子） |
| `font/genryumin2tw_b.otf` | `design/fonts/GenRyuMin2TW-B.otf`：標題用的源流明體 TW 的子集 |

做出安裝檔後 `checkApk`、`checkBundle` 確認每一個都在 `res/` 裡，而且和程式庫裡的逐位元組相同。release 的 APK 把資源換成短的名稱（例如 `res/c7.otf`），所以照內容找，不照路徑。

## 建置時的檢查

`./gradlew build` 會跑；只做安裝檔時也會跑，不管做的是 APK（`assemble*`、`package*`）還是上傳到 Google Play 用的 bundle（`bundle*`，由 `checkBundle` 看 `.aab` 裡的 manifest、函式庫、內建的檔案和 dex，項目相同）。任何一項不過就失敗（`app/build.gradle.kts`）：

- **合併後的 manifest**（`checkManifest`）：識別碼不是這個 build type 該有的就失敗（`release` 是 `tw.iamreal.app`、`trial` 是 `tw.iamreal.app.test`、`debug` 是 `tw.iamreal.app.dev`、`fake` 是 `tw.iamreal.app.dev.fake`，逐字寫在 `app/build.gradle.kts` 的 `ids`）；build 號碼（`versionCode`）不在這個 build type 的範圍裡就失敗（`release` 1 到 999,999、`trial` 1,000,000 到 1,999,999、`debug` 和 `fake` 2,000,000，寫在 `buildNumbers`；「三種 app」）；任何地方出現 `AD_ID` 就失敗；要的權限只能是 `app/build.gradle.kts` 裡 `allowedPermissions` 列的：網路（`INTERNET`）、讀卡（`NFC`；沒有 NFC 的手機也裝得上，`uses-feature` 寫 `required="false"`）、提醒的通知（`POST_NOTIFICATIONS`）、手機重開時被告知（`RECEIVE_BOOT_COMPLETED`，「過卡提醒」），加上 `androidx.core` 替 app 自己宣告、只有這個 app 拿得到的那一個（`<識別碼>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`）；別的 app 叫得到的元件只能是 app 的那一個畫面；打開 app 的網址只能是這個 build type 的 app 網域（`appDomains`：`release`、`trial` 是 `test-app.iamreal.tw`，`debug`、`fake` 沒有；「app 網域」），宣告的主機和它正好相同、不多不少、沒有萬用字元，每一個都在 app 的那一個畫面上、`autoVerify`、只有 `VIEW`、`DEFAULT`、`BROWSABLE`、只有 `https`（沒有自訂的網址前綴、沒有 `http`），除了主機不寫路徑、埠或任何別的。`AndroidManifest.xml` 另外寫了移除 `AD_ID`，之後有程式庫帶進來也會被拿掉；畫面的程式庫帶進來、app 一打開就會自己做的兩件事也在那裡拿掉：找 emoji 字型（手機上有 Google Play services 時會去問它）、安裝啟動用的 profile 和讓開發工具觸發它的接收器
- **安裝檔**（`checkApk`）：原生的函式庫只有我們的那一個，release 只有 `arm64-v8a`；`assets/` 裡的檔案和兩份清單完全相同，不多不少；`.so` 沒有連結 `liblog`。Compose 帶進來的 `androidx.graphics:graphics-path` 有自己的一個原生函式庫（Android 13 以前走訪路徑的線段用的），打包時排除掉；畫面畫的路徑（記號、打勾）只交給系統去畫，不走訪它的線段，模擬器的測試走過每一個畫面。程式庫帶的啟動用 profile 也不放進去
- **沒有假卡片、不認測試的發證金鑰**（`checkApk`）：`debug`、`release`、`trial` 的 dex 裡出現 `tw/iamreal/app/fake/` 或 `TestingCore`，或 `.so` 裡有測試用函式庫的記號（`device-core/prover/src/lib.rs` 的 `IDC_TESTING_MARK`），就失敗。這兩樣只在 build type `fake` 裡
- **上線前只連測試網站**（`checkApk`）：`app/build.gradle.kts` 的 `onTestSite` 裡的 build type（現在是 `release`、`trial`、`debug`、`fake`）只連測試網站。`debug`、`release`、`trial` 的 dex 裡沒有測試網站的網址（`https://test.iamreal.tw`）就失敗；這幾種 build 的 dex 裡出現正式網站的網址（`//iamreal.tw`、`//data.iamreal.tw`）或正式的證明紀錄的場合字串（`iamreal:public:`）就失敗。場合字串本身不在 Kotlin 裡，由核心照代表哪一份證明紀錄的數字給；單元測試核對核心給這個 app 的是 `spec/vectors/scope.json` 裡測試的證明紀錄的那一條，三種 app 各自核對（`BuildTest`，「測試」）。這一項的「上線前」：測試 app 和開發用 build 永遠如此，只有正式 app 上線那天離開（`onTestSite`，「三種 app」）。`.so` 裡兩份證明紀錄的場合字串都有（核心是同一份），Kotlin 只傳得出測試的證明紀錄的數字
- **release build 不輸出 log**（`release` 和 `trial`）：R8 拿掉對 `android.util.Log`、`PrintStream` 的 `print`／`println`、`java.util.logging.Logger` 的 `log` 的呼叫（`app/proguard-rules.pro`；後兩種是 Compose 和 `androidx.concurrent` 裡的幾處警告）。之後 `checkApk` 讀 release 的 dex 裡每一個被呼叫的方法：還提到 `android.util.Log`，或還有呼叫 `java.io.PrintStream` 的任何方法、`java.util.logging.Logger` 除了 `getLogger` 以外的方法、任何 `printStackTrace`，就失敗。留下來的是讀了沒用的 `System.out` 和做了沒用的 `Logger`：R8 拿不掉，但沒有東西寫得出去
- **沒有第三方 SDK**（`checkLibraries`）：app 帶的程式庫只能是 `app/build.gradle.kts` 裡 `allowedLibraries` 逐一列名的：Kotlin 的標準函式庫和它引用的標註，畫面用的 Jetpack Compose（`ui`、`foundation`）和 `androidx.activity`，以及這三個帶進來的（都是 Google 的 AndroidX 和 JetBrains 的 kotlinx，見「工具和套件」）。清單以外的一律不過，以檔案加進來的 jar、aar 也算。沒有 Google Play services，沒有 Material 元件

這些檢查看的是寫錯和不小心加進來的東西。它們看不到的：Android 系統自己寫的 log（app 當掉時系統會記下例外的堆疊；核心的例外只有代碼）、C 函式庫的 `syslog`（Barretenberg 連結到它，在 libc 裡，拿不掉）、`.so` 裡的程式用系統呼叫直接做的事。`.so` 向 libc 要的函式裡有 `syslog`、`fprintf`、`socket`、`connect`（Barretenberg 和 libc++ 帶進來的），app 沒有網路的權限時 `socket` 連不出去。

安裝檔裡另外有 AGP 自己放的兩個小檔：`META-INF/com/android/build/gradle/app-metadata.properties`（AGP 的版本）和 `META-INF/version-control-info.textproto`（建置時的 git 提交）。

## 工具和套件

版本都釘死，選發布滿 7 天的（`CONTRIBUTING.md`「套件」）。

| 東西 | 版本 | 發布 | 釘在哪裡 |
|---|---|---|---|
| Gradle | 9.9.1 | 2026-11-10 | `gradle/wrapper/gradle-wrapper.properties`，連發行檔的 SHA-256；`gradle-wrapper.jar` 的 SHA-256 由 `worker/test/workflows.test.ts` 核對 |
| Android Gradle Plugin | 9.5.1 | 2026-11-05 | `build.gradle.kts` |
| Kotlin（Gradle 外掛和標準函式庫） | 2.4.21 | 2026-10-08 | `build.gradle.kts` |
| Compose 的編譯器外掛（`org.jetbrains.kotlin.plugin.compose`，跟著 Kotlin 發布） | 2.4.21 | 2026-10-08 | `build.gradle.kts` |
| `androidx.compose.ui:ui`、`androidx.compose.foundation:foundation`（畫面） | 1.11.4 | 2026-07-01 | `app/build.gradle.kts` |
| `androidx.activity:activity`（讓畫面接上 Compose 的那個 `ComponentActivity`） | 1.13.0 | 2026-03-11 | `app/build.gradle.kts` |
| JUnit（只在測試） | 4.13.2 | 2021-02-13 | `app/build.gradle.kts` |
| `org.json:json`（只在測試：在 JVM 上讀 `spec/vectors/`；Android 內建同一套 JSON） | 20260814 | 2026-08-14 | `app/build.gradle.kts` |
| Zig | 0.15.1 | 2025-08-19 | `fetch-zig.sh`、`zig.sha256` |
| Android NDK | 29.0.14206865 | | `app/build.gradle.kts` |
| Android SDK：`build-tools;36.0.0`、`platforms;android-36` | | | `app/build.gradle.kts` |
| Rust、Barretenberg | 見 `device-core/README.md` | | |

Compose 用 1.11.4，不是最新的 1.13.0：1.12 起要用 Android 17 的 SDK（`compileSdk` 37）編，這裡的 `compileSdk` 是 36。沒有用 Compose 的 BOM、Material 元件、`activity-compose`：畫面只用 `foundation` 的基本元件自己畫按鈕和欄位。上面三個帶進來 60 幾個套件（`androidx.*` 的 lifecycle、savedstate、core、collection、annotation 等，`kotlinx-coroutines`、`kotlinx-serialization-core`，以及 `com.google.guava:listenablefuture`、`org.jspecify:jspecify` 兩個只有標註和介面的小套件），每一個的名稱都列在 `allowedLibraries`，版本和 SHA-256 在 `gradle/verification-metadata.xml`；`./gradlew :app:dependencies --configuration releaseRuntimeClasspath` 印得出解析到的版本。

Gradle 下載的每一個檔案（外掛、它們帶進來的套件、測試的程式庫）都照 `gradle/verification-metadata.xml` 核對 SHA-256，清單上沒有的不用。它相當於其他目錄的 lockfile。改版本之後重寫它：

```
./gradlew --write-verification-metadata sha256 clean build
```

寫出來的清單只有這台機器下載過的檔案。`aapt2` 每種作業系統一個檔，在 Mac 上重寫之後要補回 Linux 的那一筆（`aapt2-<版本>-linux.jar`，從 Google 的 Maven 下載後算 SHA-256），反過來也一樣；改動要逐行看。

## 怎麼單獨建置

需要：JDK 17、Android SDK（`ANDROID_HOME` 指到它，上表的 NDK、build-tools、platform 裝好）、rustup、`curl`、一個 C 編譯器。Linux 另外要 LLVM 的 libc++（`libc++-dev`、`libc++abi-dev`）。不需要手機、卡片、後端、Node、Go。

```
cd device-core && rustup target add aarch64-linux-android x86_64-linux-android && ./fetch-crs.sh && cd ../android
./gradlew build
```

`build` 做的事：

1. `build-native.sh` 編 `device-core/`（它會叫 `device-core/fetch-barretenberg.sh` 和 `fetch-zig.sh`，各自核對 SHA-256），連結 `.so`
2. 做出四個安裝檔：`app/build/outputs/apk/debug/app-debug.apk`、`app/build/outputs/apk/release/app-release-unsigned.apk`、`app/build/outputs/apk/trial/app-trial-unsigned.apk`（後兩個沒有簽章；簽章和上傳在 GitHub Actions，ADR-0036），和只給模擬器測試的 `app/build/outputs/apk/fake/app-fake.apk`（識別碼 `tw.iamreal.app.dev.fake`，不會上傳到任何地方）
3. 跑單元測試、lint、上面的檢查

拉取請求的檢查（`.github/workflows/checks.yml` 的 `android`）在 Linux 上跑的就是這幾行。

### 測試

`./gradlew test`。測試在這台機器的 JVM 上跑，不需要模擬器。全部的測試跑在開發用 build（`testDebugUnitTest`）；正式 app 和測試 app 另外各跑一次 `BuildTest`（`testReleaseUnitTest`、`testTrialUnitTest`）：每個 build type 的 `Environment.kt` 不同，連哪個網站、簽哪一份證明紀錄要在它自己的 build 裡看。`BuildTest` 核對 `onTestSite` 裡的 build type 連測試網站、核心給它的場合字串是 `spec/vectors/scope.json` 裡測試的證明紀錄的那一條，測試 app 和開發用 build 一直在 `onTestSite` 裡（正式 app 到上線為止）；「到 Google Play 更新」開它自己的商店頁，開發用 build 沒有。`build-native.sh host` 把同一份 Rust 和同一份 JNI 的程式編成這台機器的函式庫，Kotlin 的 `DeviceCore` 載入它。測試讀 `spec/vectors/` 的標準答案，不複製。`SubmitAnswerTest` 對著本機只答一次的假後端送出：201 的內文中途斷線或超過 1 MiB 時，`Backend.submit` 給沒有位元組、不是 `network`，交給核心讀是「什麼都沒說」（完成畫面只說記下了，#264）。`PausedTest`、`PausedViewTest` 測停止收過卡（#394）：`config` 說 `paused` 時連線就停下，不到輸入 PIN 的畫面；`challenges`、`records` 對著本機的假後端回 `503` `paused` 時，畫面是 `stops.paused`，只給重新開始。主畫面每次打開（和回到 app 時）都再問一次 `config`，用來在開始之前說停止收過卡。`BusyTest`、`BusyViewTest` 測人太多（ADR-0026，#419），對著本機的假後端，被擋的請求照後端的樣子回 `429` `rate_limited` 或 `503` `busy`：按主畫面開始過卡的按鈕時問一次帶開始記號的 `config?start`，被擋時過卡停在這裡。有回應就用這一份，不再問第二次；題目在背景拿，第一個畫面不等它，感應之前才等。沒有回應或讀不懂時問一次不帶記號的 `config`，「重新輸入 PIN 碼」開始的過卡不經過主畫面，也是問這一次；後者被擋時用開始時拿到的那一份。卡片現況、題目、送出被擋時過卡不結束：`BusyTest` 用 `spec/vectors/` 的一張卡片（測試的發證金鑰）和測試用的核心走完一次過卡，三個請求各被擋一次、各再送一次（題目在感應之前被擋，app 沒有等卡片），卡片總共感應一次、交出 PIN 一次，再送的卡片現況和紀錄和第一次逐位元組相同。`ChallengeFirstTest` 用同一張卡片和同一個假後端（兩個測試共用的在 `VectorCardProofFixture`）測題目在連線時、下載清冊索引之前拿（#553，`docs/api/card-proof.md`「`POST /api/v1/challenges`」）：清冊在下載之後換了（假後端只收換之前發的題目）照樣送出、只要一個題目；感應距離拿題目不到 3 分鐘（`CardProof.HELD_CHALLENGE_MS`）就用同一個，重做時也簽同一個；滿 3 分鐘、時鐘倒退、跨過午夜時再拿一個；連線時那一次被擋（`429`、`503` `busy`、`paused`、`500`）時照常往下、不送使用統計，感應之前再拿；感應之後、確認之前跨過午夜，停下來、不送出。`OneTapTest` 用同一張卡片測只感應一次的過卡（#1004、#947）：先問伺服器，再感應，簽好之後才下載清冊，檢查都通過才查現況；憑證沒過，卡片沒有拿到 PIN，伺服器什麼都沒收到；清冊沒過，簽章清掉，沒有一個請求指得出是哪一張卡片；卡片接受過的 PIN 只給那一張；卡片簽的清單就是送出的清單，現況只問一次，確認之後不再等卡片；取消，或簽完滿 5 分鐘時，app 清除簽章、不送出；卡片回 PIN 不正確（帶著剩下的次數）或鎖住時，過卡就結束，感應中斷時不結束；PIN 沒有計時；在拿題目、等卡片、讀卡、下載清冊、查現況時離開 app，PIN 都清掉，還沒拿到 PIN 的卡片不會拿到；卡片的現況是另一個帳號時，選了別的清單才再感應一次；在不認得的平台上有帳號時，卡片簽過的清單送不出去；沒簽過的清單也送不出去；改打另一個 PIN 之後，卡片有沒有接受過前一個就不算數。`BusyViewTest` 檢查這三處的句子是 `stops.too_many`、按鈕是「再試一次」，送出被擋時不是「送出失敗」那一句。`DailyLimitTest` 用同一張卡片和同一個假後端測一天的上限是 `card-state` 回的 `daily_limit`（ADR-0018），不是 3：上限是 1、3、20 時，到第 4 步已經滿的，「今天已經到了一天的上限」那一句講這個數字、清單不能送；查現況時還沒滿、送出時被後端以 `daily_limit` 擋下的，第 5 步那一句也講查現況時的數字。`AppNameTest` 讀 `design/copy/app.md`，核對三種 app 圖示下面的名稱各自和它寫的相同、`app.json` 的名稱是三種 app 各一個，三個名稱都不同。`AppCopyTest` 核對 `design/copy/app.md` 和 `app.json` 雙向逐字相同：JSON 的每一個值是 Markdown 某個程式碼區塊的一行，那些區塊的每一行也都是 JSON 的一個值。`FeedbackTest`、`FeedbackSendTest`、`ReportViewTest` 測意見回饋（「意見回饋」）。`SecureChannelTest` 跑 `spec/vectors/card-channel.json` 的每一案（假的金鑰素材）。`GpkiCardTest` 對一張在測試裡模擬的卡片送指令：卡片那一端照 `spec/card-channel.md` 核對每一道加密指令的 MAC、用它自己數的計數器解密，所以計數器少算一道指令，下一道就被拒絕；測的是通道建立不起來時不回送認證、不送 PIN，第一代的卡片停下來，PIN 被拒絕或卡片在送 PIN 時離開都不重送，「取消」在下一道指令之前停下。app 寫在程式裡的金鑰素材是不是真卡片的，只有真卡片測得出來（「真卡片的測試清單」）。`CountsTest` 測使用統計（`flow/Counts.kt`）：過卡裝置編號照 `spec/vectors/counts.json` 的 `device_ids` 換（規則在核心，`idc_count_device_id`）、一筆使用統計帶什麼不帶什麼、版本和型號不合格式的拿掉、每一步只送一次、停下來之後不再送、伺服器的代碼表上沒有的送 `server_other`、送不出去時過卡照常；完成之後的兩個動作只在 `done` 之後、停下來之後不送，送出的欄位和 `spec/vectors/counts.json` 裡 Android 的那幾案相同；`CardProof` 停下來的每一種都有表上的原因（核心組得出內文才算），感應的每一種失敗送的是 stop、retry 還是感應中途掉線的動作，`config` 停止收過卡、沒有回應、版本太舊各送什麼。`RecordedCounts` 是測試記下使用統計的那一份。`KeptProofsTest` 測手機記著的島民證明（`home/KeptProofs.kt`，假的伺服器和記憶體裡的儲存）：做完過卡換成這次取得的島民證明、全部收回時刪除、換一張卡時圖也換掉；之後查詢 `card-page` 再下載圖，查詢失敗時下載這次的版本的圖；往下拉只看同一張、沒有這一張就全部刪除、查詢失敗或讀不懂時不變，沒有記下第幾張又對到幾張卡片時也不變；圖存不進手機時不當成已經有這個版本的圖；忘記之後什麼都不留，在那之後才回來的回應，不會把島民證明寫回手機；選了卡面之後，保存的卡面和連結預覽圖的版本號換成新的，預覽圖存成卡的圖，沒有預覽圖時下載新版本的圖；替別張卡選的卡面，不動手機上保存的內容。`HomeViewTest` 測主畫面說哪幾句：天數、今天、超過 90 天的那一句和按鈕的順序（「換一張卡面」在最前面）、分享的文字、提醒的日子、詢問的區塊、沒有島民證明時的提醒那一行。`ReminderModelTest` 測問了之後按哪一顆、存了什麼、到期那一句、關掉提醒。`FaceListTest` 測讀卡面清單（`faces/FaceList.kt`）：照伺服器的順序、代碼或縮圖路徑不合格式的卡面不列入、署名的連結只收 https、讀不懂時沒有清單。`FaceChoiceTest` 對著假的伺服器測選卡面（`faces/FaceChoice.kt`）：有許可時在那一列點了就是選了，點好幾張時只送出最後那一張，而且只送出一次，點回原本的卡面時什麼都不問，送出的途中點了另一張時，接著再送出一次；卡面頁上不論有沒有許可都只問預覽，從卡面頁回去時放掉點過的，按「換成這一張」才送出一次；沒點就不送 `card-face`；許可過期（手機的時鐘，或伺服器回 `permit_expired`、`permit_unknown`）時卡換回原本的、刪除許可，其他原因時向伺服器查詢一次 `card-page`，卡換成伺服器說的那一張、記錄代碼和請求編號，許可留著，可以再點一張；沒有收到回應，但伺服器其實已經換好時，當成換好了；`card-page` 也查不到時，卡換回先前知道的那一張，再點這一張也會送出；往下之前再查詢一次，查不到就不往下；預覽拿不到時照樣算點了那一張，卡的位置空著；過卡之後自動換的那一張沒換成時，不論原因都是「沒有換成」；卡面頁向伺服器查詢 `card-page` 今天的筆數，到上限時帶出上限的數字，查詢失敗時當成沒有上限。`FacesViewTest` 測兩個畫面說哪幾句，句子都從 `card-proof.json` 讀：沒有清單時那一句、署名有連結時是連結、許可過期的那一句和其他原因的代碼（和請求編號）在按鈕上面、「沒有換成」那一句在卡下面、有許可時「上一步」「換成這一張」、現在的那一張寫「使用中」、送出之前就有帳號時沒有那一列、帳號沒變時「完成」、沒有許可或過期時「更新島民證明後換上」、按鈕上面沒有別的字、到上限或停止收過卡時按鈕不能按。`BackupTest` 讀 `AndroidManifest.xml` 和 `data_extraction_rules.xml`，核對 app 的資料不進備份。`ThemeTest` 讀 `design/tokens.json`，核對 `ui/Theme.kt` 和 `res/values/colors.xml`（視窗和 Android 12 起系統的啟動畫面用的顏色）寫的每一個數值和同名的那一個相同，並核對 app 的圖示（「圖示」）。

這台機器的函式庫是測試用的那一種（`build-native.sh` 的 `test-issuers`：`device-core/` 開 cargo feature `test-issuers`，多一個收測試發證金鑰開 session 的函式 `idc_testing_session_open`，其餘和 app 連結的相同）：標準答案裡的憑證是測試金鑰簽的，不是內政部簽的。`SessionTest` 用它拿 `circuit-inputs.json` 的一張卡片從 Kotlin 走完一次過卡在核心裡的每一步：檢查憑證、選清冊和檢查清冊、建樹、核對內建的檔案、查現況的請求和短編號、算證明和送出的請求，並跑 `list-consequence.json`、`card-status.json` 的每一案。`AnswerTest` 跑 `records-response.json` 的每一案：送出後後端的回應由核心讀（`idc_records_response`），app 拿到的 `seq`、雜湊、每個平台記成什麼、和確認畫面不同的平台，和標準答案相同。`RouteTest` 檢查每一種過卡走哪幾個畫面、畫面上寫第幾步和共幾步。`DoneViewTest` 檢查送出之後畫面上寫哪幾句（`design/copy/card-proof.json` 的哪幾個鍵）：掛到個人檔案、停用島民證明之後主畫面上的那兩句，超過一個平台時各不同的地方；以及對後端的回應：和確認時相同、讀不出每個平台記成什麼（「你的島民證明」標題上面說明原因的那一句）、別的卡片也宣告了同一個帳號、和確認時不同的每一種。後端是誠實的時候模擬器上遇不到最後一種，所以在這裡測。

測到的：Kotlin 到 JNI 到核心這條路的每一個函式、代碼變成例外、傳進去的位元組呼叫後沒有被改、app 自己開的 session 不認測試金鑰。測不到的：Android 上的 `.so`（Zig 連結的那一個）和畫面。那兩樣由下面模擬器的測試看。

### 模擬器上過一次卡

`test/card-proof.ts`：在模擬器上照持卡人的方式（點按、打字）過卡，每一次都核對畫面上寫的第幾步、共幾步（「來意和步數」）。形狀照 `web/test/worker-card-proof.ts`，把瀏覽器換成模擬器。

**整套測試分成八份**（[#1034](https://github.com/iamreal-tw/iamreal/issues/1034)），在 GitHub 上八台機器同時跑，在電腦上一份接一份。哪一段在哪一份，寫在 `test/parts.ts` 的表：每一段剛好在一份裡。每一份開始時，後端、卡片、手機都是全新的；第一段需要手機上已經有島民證明的那幾份，先用最短的走法自己取得一張，開啟提醒。`test/flow.ts` 跑其中一份或全部。全部跑完之後，它核對八份做過的段落合起來正好是整張表，少一份、少一段都不算通過。要改成別的份數，改 `test/parts.ts` 的 `PARTS`，和 `.github/workflows/android-flow.yml` 裡的份數；兩邊不同時，`worker/test/` 的測試不會通過。

每一份的程式從 `test/card-proof.ts` 開始（`test/flow.ts` 執行它，跑一次是一份）：建置並安裝 app，照 `test/parts.ts` 的順序跑這一份的每一段，最後核對 app 送出的請求和它在模擬器上留下的檔案。每一段各有一個檔，放在 `test/sections/`，檔名是段的名稱改成小寫加連字號（`firstProof` 是 `first-proof.ts`）；各段共用的程式放在 `test/tools/`，照用途分檔（測試的伺服器、讀畫面和點按、過卡的每一步、截圖、核對使用統計），完整的清單寫在 `test/card-proof.ts` 開頭的註解。

八份合起來，留下紀錄的過卡有下面七次（每一份自己準備的那一張不算）：

1. 第一次取得 `@alice`：6 步，感應兩次
2. 從主畫面按「更新島民證明」：一個畫面，不寫步數，簽好就送出，沒有「確認公開」
3. 從主畫面換卡面，按「更新島民證明後換上」：和更新相同，送出後換上那張卡面
4. 第一次取得的隔天，手機已經忘記這張島民證明，從主畫面的介紹按「取得我的島民證明」，填的帳號和卡片現在的不同：app 顯示卡片現在的帳號和三個選擇，選「更新島民證明」。這份清單卡片還沒有簽過，所以多感應一次，順利時一共三次；測試在這裡還貼了另一張卡、讓卡片中途離開一次，所以核對的是五次。做完之後，手機重新保存這張島民證明
5. 從設定改成 `@bob`：4 步，感應一次
6. 從設定按「我換了新的自然人憑證」，用另一張卡片取得 `@bob` 的島民證明：6 步，感應兩次。帳號已經填好，放連結的那一步寫著要換掉舊的連結，做完之後手機保存的是新的這一張
7. 從設定停用新卡片的 `@bob`：2 步，感應一次；按「上一步」看過卡片現在的帳號之後是 3 步。做完回到主畫面的介紹，最上面寫著停用島民證明之後的那兩句，重開 app 之後就不再顯示

每一次都核對感應了幾次、卡片收到幾次 PIN、送出了幾次紀錄。會停在「確認公開」或「確認停用」的過卡，這個畫面出現時還沒有送出紀錄，app 也沒有在等卡片，按下按鈕之後不再感應。第一次取得、改成別的帳號、停用時，也核對查卡片現況的請求只送了一次。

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
- 主畫面（#731）：每一次過卡從主畫面開始。第一次過卡之前是介紹：「取得我的島民證明」不用捲動就看得到，圖讀成一句，並核對兩個問題展開後的每一句。第一次過卡完成之後：卡讀成卡的那一句、「今天」、提醒的日子；點卡打開它的頁面，「分享到 Threads」打開 Threads 的 web intent（看系統打開的網址：預填兩行，第一行是帶順序號碼和 Threads 帳號的那一句，號碼和 Worker 上那一頁寫的相同；第二行是這張島民證明接 `?v=` 的網址，版本號和那一頁的預覽圖相同），旁邊分享符號的小按鈕叫出系統的分享面板，面板上顯示同一段文字；「放到 Threads 個人檔案上」是沒有第幾步的第 6 步，「完成」回到主畫面；拿掉 `adb reverse` 讓 app 完全連不到伺服器再重開，卡照樣在，重開時沒有送出任何帶短編號的請求。手機上多出的檔案只有 `island_proof.xml`（伺服器畫得出卡的圖時加上 `island_proof_card.png`），裡面只有短編號、帳號和其他公開的值，沒有 PIN、姓名、憑證。換過卡面之後往下拉：`card-page` 問了一次、卡還在；測試的伺服器回 `404` `proof_unknown` 時，app 刪除保存的全部內容，回到介紹（測試接著還原這些檔案）。從主畫面打開設定，改帳號、換了新的自然人憑證、停用、忘記這幾行都在：「讓這支手機忘記這張島民證明」先問一次，「取消」不刪，「忘記」之後手機上沒有那些檔、那幾行不見，關掉設定是主畫面的介紹，畫面上沒有那個帳號。最後核對 app 送到 `/api/` 的每一個請求的網址都沒有短編號
- 「選一張卡面」和卡面頁（#728），使用測試的後端列出的兩張卡面。第一次取得時，伺服器照一般網路的時間回應（`ANSWERS_IN`），app 在送出成功之前就收到第一個分類的縮圖。滑到下一個分類、點一張，只是預覽，不送出 `card-face`；按「選這張卡面」送出一次，接著到「放到 Threads 個人檔案」。換了新的自然人憑證那一次不點卡面，直接按「選這張卡面」，不送出 `card-face`。測試的後端有一把編出來的簽許可密鑰，所以許可是三個月的那一種，app 會存下來（「換卡面的許可」）。從主畫面按「換一張卡面」（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）：先把 app 整個關掉重開，卡面頁的按鈕是「換成這一張」，不問今天的筆數；點一張、按「換成這一張」回到主畫面，`card-face` 送出一次，請求的內容只有許可和卡面兩個鍵，島民證明頁換成那一張，中間沒有感應卡片、沒有輸入 PIN 碼，也沒有多一筆紀錄；再換一張也一樣。測試把手機存的到期時刻改成剛過去的一秒再重開（不調時鐘：調三個月提醒會響，過卡裝置編號也會換）：卡面頁是「更新島民證明後換上」，手機上的許可刪掉了，島民證明還在。接著：分類和 `GET /api/v1/faces` 回的相同，沒點之前按鈕不能按，點一張之後返回主畫面，不送出 `card-face`；點一張再按「更新島民證明後換上」，簽好就送出，送出之後自動換上這張卡面，只換一次，島民證明頁、手機上保存的內容、分享的連結都是新的，手機存的換成新的許可。最後測試把那一次更新之前的許可放回手機（另一支手機過了卡，這支還留著舊的）：點一張、按「換成這一張」，後端不收，畫面換成「更新島民證明後換上」、點的那一張留著當預覽、不寫錯誤，手機上的許可刪掉，卡面是原本的；今天已經三筆，所以頁面寫明天才能換，按鈕不能按。
- 沒測到的：系統不允許通知的時候。模擬器是 Android 10，不會問通知的權限；整條路在真手機上走（「真卡片的測試清單」）
- 畫面用 `uiautomator dump` 讀，預期的每一句從 `design/copy/card-proof.json` 讀，逐字比對
- 簽署時貼另一張卡，和第一步讀過的不同：畫面說不是同一張卡，假卡片沒有被交到 PIN。卡片接受 PIN 之後離開，再貼另一張也一樣；換回原本那一張就簽好。第一步讀完卡片時，也按過一次「換一張卡片」。隔天多感應的那一次，同樣貼過另一張卡
- 多感應的那一次重新輸入 PIN：步數不往回跳；在面板按「取消」之後改一個字；貼另一張卡（假卡片沒有被交到 PIN，欄位不能改）；按「上一步」之後要重新輸入；卡片接受 PIN 之後離開，再感應一次就簽好
- 貼一次「安全通道建立不起來」的卡（[#365](https://github.com/iamreal-tw/iamreal/issues/365)）：假卡片沒有被交到 PIN，停在「用自然人憑證簽署」，按鈕是「重新輸入 PIN 碼」，沒有「再感應一次」；按了之後從感應卡片重新開始，填過的帳號還在，PIN 的欄位是空的
- 過卡被打斷的每一種（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），用的都是還沒有紀錄的卡片：假卡片在讀取途中、送 PIN 的那一刻、接受 PIN 之後離開（都留在這一次過卡，不算 PIN 不正確）；卡片接受過 PIN 之後按「上一步」再輸入一次，或簽章途中在面板按「取消」、改過欄位裡的一個字，送 PIN 時卡片離開：欄位清空，要重新輸入，沒有「再感應一次」；卡片回 PIN 不正確，剩 2 次、剩 1 次、沒有回次數、這一次讓卡片鎖住，各一次：都回到主畫面，最上面是 `design/copy/card-proof.md`「PIN 碼不正確之後」的那幾句，第二行是遮過的姓名，完整的姓名不在畫面上；再開始時欄位是空的；卡片本來就鎖著；感應之前 NFC 被關掉；PIN 留著等「再感應一次」時下拉通知再收起來（PIN 還在）；卡片簽完、停在「確認公開」時切到背景再回來（還在「確認公開」），和把模擬器的時鐘調快 6 分鐘（app 自己回到主畫面，最上面寫簽完太久沒有確認的那一句）；`am force-stop` 之後重開（從主畫面來）。每一種都數假卡片被交到幾次 PIN：送 PIN 時掉線之後 app 不會自己再送
- PIN 沒有計時（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：調快模擬器的時鐘，app 一直開在前面，PIN 留在欄位裡一小時，還在，照樣感應、簽好。題目太舊時，感應之前另外拿一個；這時按系統的返回鍵，畫面和 PIN 都不變。「下一步」連按兩下，第二下落在剛出現的「確認公開」的按鈕上，沒有送出紀錄
- 手機上有 PIN 時離開 app（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：「什麼算離開 app」那張表裡標「模擬器」的每一種。離開的時候分別是：PIN 在欄位裡、面板在等卡片、PIN 留著等「再感應一次」、卡片簽完正在查現況、停在「你的 Threads 帳號」。前三種回來時欄位是空的，沒有面板，也沒有說 PIN 還在；查現況那一次照樣到「確認公開」（更新時離開則是這一次不做了，見上面）；停在「你的 Threads 帳號」時填別的帳號，要重新輸入 PIN。離開之後，卡片沒有收到 PIN
- 最低版本：測試改寫後端 `config` 的 `min_app` 再交給 app（測試的 build 是 1）。起算日是明天時主畫面最上面有提醒和開 Google Play 的按鈕，照常能往下；畫面停在主畫面、把模擬器的時鐘調到起算日，按下「取得我的島民證明」就換成「這一版需要更新」；輸入 PIN 之後才到起算日，也在等卡片之前換成那個畫面；起算日是今天時一打開就是那個畫面，沒有「取得我的島民證明」。`min_app` 讀不懂、`config` 沒有回應：按下之後留在主畫面，最上面寫網頁版的那一句
- 沒有 NFC 的手機：假卡片在感應時說沒有 NFC，和 app 一打開就問到沒有，兩條路都換成「這支手機不能感應卡片」。NFC 只是關著的：第一步和輸入 PIN 的畫面都寫 NFC 關著，打開之後回到 app，按鈕就回來了
- 隔天的兩筆紀錄（填了別的帳號之後的更新、改成別的帳號）：把後端的時鐘和模擬器的時鐘都調到明天（測試結束時把模擬器的調回來）
- 使用統計（[#433](https://github.com/iamreal-tw/iamreal/issues/433)）：測試中間那台伺服器記下 app 送的每一筆使用統計和每一次送出的 `device_id`，最後核對：每一筆是 Android 的、只有表上的欄位，沒有帳號、短編號、PIN、姓名、憑證；系統版本是模擬器的 10，fake 的 build 版本是 `dev`、不合格式所以不帶；每一次過完卡都送了每一步一次（從 `open` 到 `done`；再次過卡的那一次開始時被擋過，從 `read` 起）和三個計時的步驟；被打斷的那幾種送了對的原因和感應中途掉線的動作（哪一段會有哪些原因，寫在 `test/parts.ts`）；第一次過完卡，在「放到 Threads 個人檔案」按「複製連結」送一筆，帶那一次的嘗試編號，按主畫面的「分享到 Threads」和打開系統的分享面板，都不送出使用統計，用返回鍵離開 app 再打開之後按「複製連結」也不送；每一次送出都帶著使用統計的過卡裝置編號。app 存的檔多一個 `card_proof_device_id.xml`，裡面只有一個編號和它的日期
- 意見回饋（[#618](https://github.com/iamreal-tw/iamreal/issues/618)，「意見回饋」），卡片還沒有紀錄：從主畫面的設定頁打開表單（這時手機上沒有保存島民證明，設定沒有和島民證明有關的那幾行），表單的每一句和 `design/copy/app.json` 逐字相同，畫面上沒有模擬器的型號（裝置的欄位不列出來），沒有填寫內文時，「送出」按不下去。測試在這裡產生一張 4,000×3,000 的 JPEG，EXIF 裡有拍攝地點和相機（`test/photo.ts`），推到模擬器的下載資料夾；Android 10 沒有照片選擇器，測試改從系統的選擇檔案畫面裡的「Downloads」選取圖片。先寫好內文，選一個副檔名是 `.png`、內容不是圖片的檔案：沒有格子，「送出」上方是「只能附 PNG 或 JPEG 的圖片。」；再選一次時這一句消失。接著一次選三張（長按第一張、點另外兩張、按「SELECT」）：兩張需要一些時間重新存檔的雜訊 PNG（4,000×4,000），和一張直式照片。三格照選取的順序排列；第三格要等前兩張重新存檔完成，在那之前是「處理中」（這時測試把 app 重新存檔的執行緒調到最低的優先順序，再讓模擬器的每個核心都忙著，「處理中」才會停留到讀得到）、沒有「移除」，「送出」和「選擇截圖」都按不下去。三格都變成縮圖之後，大小相同、排成一列，螢幕閱讀器的名稱依序是「截圖 1」「移除截圖 1」到「截圖 3」「移除截圖 3」；測試讀取螢幕的像素：直式照片的縮圖是整張照片，從格子的上緣到下緣，左右兩邊露出格子的淺灰。按第一張的「移除」，剩下的兩格重新編號，focus 在「選擇截圖」；再選一張橫式照片（要送出的那一張），它排在最後，縮圖是整張從左到右、上下露出淺灰。移除中間那一格、再移除第一格，只剩要送出的「截圖 1」。畫面上不顯示檔名。email 的格式不對時，出現格式不對的那一句提示，後端沒有多存一份；改好後送出，畫面換成「收到了」。從後端讀回存下的那一份回饋（`app-backend.ts` 的 `GET /__app-test/feedback`）：只有時間、內文、email、裝置欄位，裝置欄位是 `android`、build 號碼（開發用 build 的 2,000,000）、系統版本、型號，沒有任何 32 位十六進位的編號；截圖是 JPEG，沒有 APP1 區段、沒有 `Exif` 和相機的名稱，2,000×1,500、1 MiB 以內。接著感應之後查卡片現況時，測試的伺服器回 `500` `internal` 和一個請求編號：「用自然人憑證簽署」的清單下面依序是錯誤訊息、請求編號、「回報問題」，再來才是按鈕；app 的視窗沒有 `FLAG_SECURE`。按「回報問題」，內文的第一行是那個請求編號，表單說明的後面多了說明這個編號的那一句；送出後存下的內文就是那一行，沒有別的欄位。「返回」回到停下來的那個畫面。停止收過卡和人太多的畫面沒有「回報問題」
- 停止收過卡（[#394](https://github.com/iamreal-tw/iamreal/issues/394)、[#402](https://github.com/iamreal-tw/iamreal/issues/402)），卡片還沒有紀錄：`app-backend.ts` 的 `PUT /__app-test/paused` 切換後端的 `CARD_PROOFS_PAUSED`。停止時打開 app，主畫面是 `before.paused` 那一句、沒有「取得我的島民證明」；恢復後回到 app，按鈕回來了。輸入 PIN 之後才停止：感應之前拿題目回 `paused`，停在「用自然人憑證簽署」，app 沒有等卡片，也沒有交出 PIN；卡片簽完、到了「確認公開」才停止：送出回 `paused`，停在那一項。兩次都寫 `stops.paused` 和請求編號，按鈕都只有「回到開頭」，之後的主畫面（第一次是重開 app，第二次是按「回到開頭」）寫停止的那一句。恢復之後，這一份接著取得自己的那張島民證明，就是「恢復之後走得完」
- app 在送出成功後馬上請求卡的資料（[#880](https://github.com/iamreal-tw/iamreal/issues/880)、[#911](https://github.com/iamreal-tw/iamreal/issues/911)）。七次過卡裡，停用以外的六次做完都有一張卡要顯示，測試核對兩件事：
  - 每一次都核對：這時應該送出的請求是 `card-page`；手機上沒有那個版本的圖時，還有 `card-image`。在這些請求全部送出之前，除了送出成功的回應，測試的伺服器暫時不送出任何回應，最多 15 秒。app 如果先等別的回應才送出請求，測試就一定失敗，和電腦快慢無關。失敗的訊息寫出 app 沒有送出哪些請求、當時在等哪些回應
  - 從送出成功的回應到這些請求全部送出的時間，第一次不超過 1 秒；需要取得卡的圖的過卡有四次，分在不同的份，其中最短的一次不超過 0.5 秒（八份都跑完之後由 `test/flow.ts` 核對）。伺服器畫圖的時間不計算在內。電腦忙只會讓時間變長，所以最短的一次最接近 app 自己花的時間；app 如果每次都多等，最短的一次也會變長
- 每次過卡之後，測試等到 app 送出 `done` 那一筆使用統計才繼續：app 依序送出使用統計，收到前一筆的回應之後才送出下一筆；測試太早關掉 app 時，`done` 那一筆就不會送出
- 人太多（ADR-0026，[#419](https://github.com/iamreal-tw/iamreal/issues/419)），在從主畫面更新的那一次：測試的伺服器把指定的請求照後端被擋時的樣子回（`429` `rate_limited` 或 `503` `busy`，`Retry-After`），不交給後端。這時手機上保存著島民證明。回到 app 時主畫面問的 `config` 被擋：主畫面照常，沒有人太多的那一句。按「更新島民證明」時的 `config?start` 被擋（`503` `busy`、`429` `rate_limited` 各一次）：停在主畫面，`before.busy` 在主要的按鈕「分享到 Threads」上面，app 沒有等卡片。開始的那一次有回應：用那一份往下，沒有再問 `config`。感應之前拿題目被擋：簽署的畫面寫 `stops.too_many`，app 沒有等卡片，也沒有交出 PIN；按「再試一次」，拿到題目之後才感應，不用重新輸入 PIN。卡片簽完後查現況被擋：停在清單的那一項，`stops.too_many`，按鈕是「再試一次」「上一步」，按「再試一次」就接著送出，卡片沒有再感應、沒有再交出 PIN。送出被擋：停在那一項，`stops.too_many`，按鈕是「再試一次」和「取消」，「再試一次」不再感應。整次過卡照樣只感應一次
- 一份測試全過之後，`app-backend.ts` 讓 Worker 在下一個午夜公布這一份的證明紀錄，抄下資料桶，用 Go 的 `iamreal-verify`（帶 `iamrealtest` 標籤建置，才收測試的發證金鑰）和原生的 `bb` 獨立驗證：每一筆紀錄都有效，筆數和每一筆的種類正好是這一份該留下的（`test/parts.ts`），沒有留下紀錄的那幾份是零筆。一份證明紀錄裡最多三筆；同一份裡連續七筆（新宣告、再次過卡三筆、更換、新宣告、收回）由 iOS 的過卡測試核對（`ios/README.md`「用假卡片過卡」）；前一天到了一天的上限、隔天又能更新，也只有那一套走得到
- 截圖留在 `test-output/part-<第幾份>/screens/`。加上 `IAMREAL_DESIGN_SCREENS=<目錄>` 時，另外在那個目錄拍 `design/screens/` 的那幾張（`app-splash-phone.png`、`app-faces-phone.png`、`app-faces-update-phone.png`、`card-proof-app-*`），大小照 `design/screens/README.md`：拍的時候把模擬器的螢幕暫時換成 390 dp 寬、一個像素一個 dp，拍完換回來。裁切用 macOS 的 `sips`，所以這個選項只在 Mac 上用。`pnpm screens android`（在 `web/`）帶著它跑一次，把「實作版（Android）」的那幾張放進 `design/screens/`；那幾張在版控裡，另開一個只換圖的 PR 提交（`design/screens/README.md`「哪些圖在版控裡」）
- 測試有檢查失敗時，會把當時的螢幕截圖、`uiautomator` 讀到的內容、app 的視窗和畫面元件、logcat、測試的伺服器收到 app 每個請求和回應完的時刻（`requests.txt`；使用統計只寫種類和代碼，其他請求不寫內容）保存在 `test-failures/<測試開始的時刻（UTC）>/<第幾個失敗>/`。只保存前五個失敗，以及讓測試停下來的那一個。下一次跑測試時不會刪除這些檔案；有失敗的測試超過十次時，只保留最近十次的檔案
- 電腦太忙時，模擬器裡的 Android 10 會停止繪製 app 的視窗（[#898](https://github.com/iamreal-tw/iamreal/issues/898)）。模擬器用電腦繪製畫面，電腦太忙時，app 等畫面緩衝區等到逾時，Android 10 畫下一個畫面時就可能放棄那個視窗，不再畫它；這時 `uiautomator` 只讀到一部分內容，等再久也讀不到其餘的部分。測試每次讀完畫面都檢查 logcat，看 app 的行程有沒有新增兩筆系統紀錄：`OpenGLRenderer` 的 `dequeueBuffer failed, error = -110`，接著是錯誤碼不是 `-110` 的 `reserveNext failed`。有這兩筆紀錄，而且 app 在前景時，測試把螢幕的高度改一個像素再改回來，讓視窗重新排版，核對 app 在那之後又畫了新的畫面，再重讀一次；app 沒有畫出新的畫面時，測試算失敗。畫面一直空白，但 logcat 沒有這兩筆紀錄時，測試照樣算失敗。視窗重新排版的次數印在 `card-proof.ts` 輸出的最後一行；超過一次時，`app-backend.ts` 在整個輸出的最後印一段 `WARNING`；這段警告不影響測試的結果。看到這段警告時，先確認電腦是不是太忙。要重現時，在 Mac 上用 `taskpolicy -b -p <模擬器的 PID>` 把模擬器降到背景的優先順序再跑測試，跑完用 `taskpolicy -B -p <模擬器的 PID>` 改回來

```
(cd ../worker && pnpm install)                                                  # app-backend.ts 要它們的套件
$ANDROID_HOME/emulator/emulator -avd iamreal-api29 -skin 1080x2280 -no-window &  # 見下面「模擬器」
cd ../web && pnpm install
IAMREAL_BB=<bb 6.0.0 的路徑> node --experimental-strip-types ../android/test/flow.ts
```

只跑其中一份時，在最後加上第幾份（例如 `flow.ts 3`）。

需要 Node 22、go、`bb` 6.0.0（`verifier/README.md`）、一個開著的模擬器。**測試只對模擬器下指令**：每一道 `adb` 都帶模擬器的序號（`test/emulator.ts`，不是 `emulator-<數字>` 的序號不收），接著線的手機不會被碰到。同時開著幾個模擬器時，用 `ANDROID_SERIAL=emulator-5556` 指定一台（`adb` 自己也認這個變數；原本的 `IAMREAL_EMULATOR` 也可以用）；指定的裝置不是開著的模擬器時，測試一開始就停。兩份測試可以同時跑：各在自己的工作樹、各指定一台模擬器（第二台怎麼開，見下面「模擬器」）。測試會改模擬器的網路、時鐘和螢幕密度，有時也會改螢幕大小，所以同一台模擬器一次只給一份測試用。GitHub 上的 `android-flow` 跑的也是這套測試（下面「這套測試什麼時候跑」）。

**這套測試什麼時候跑**（#837、#911）。GitHub 上的 [`android-flow`](../.github/workflows/android-flow.yml) 在兩種時候跑它：PR 動到這個 app、app 包進去的檔、`device-core/` 或這套測試時，和 `main` 每次合併之後。八份同時跑，約 14 分鐘，不是必要檢查，但是動到過卡核心的 PR（路徑列在 `CONTRIBUTING.md`「完成的定義」）要等它通過才合併。每一份的 log、截圖和失敗時留下的檔，在那次執行的 artifact `android-flow-<第幾份>` 裡，保存 14 天。`main` 上的結果由維護者的電腦讀，和電腦自己跑的 iOS 那一套合起來，寫成那個提交的 commit status `full-flow`，失敗時開一張標籤是 `full-flow` 的 issue；上傳 app 的工作流程只上傳 `full-flow` 成功的提交。怎麼看一個提交的結果、GitHub 上的測試不能用時怎麼退回全部在電腦上跑，見 [`.github/full-flow/README.md`](../.github/full-flow/README.md)。

```
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, target_url}'
```

它不測的：會讓過卡停下來的每一種情況（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），和真卡片的指令（維護者用真卡片照「真卡片的測試清單」測）。

## 怎麼用線裝到手機

裝的是開發用 build（`debug`，識別碼 `tw.iamreal.app.dev`），簽的是這台電腦上 Android 開發用的金鑰，不是 Google Play 的。它和從 Google Play 裝的正式 app、測試 app 識別碼不同，三個可以同時留在手機上（ADR-0040）。

1. 手機：設定裡打開「開發人員選項」和「USB 偵錯」，接上線，在手機上允許這台電腦
2. `$ANDROID_HOME/platform-tools/adb devices` 看得到手機
3. 安裝並打開：

   ```
   ./gradlew assembleDebug
   $ANDROID_HOME/platform-tools/adb install -r app/build/outputs/apk/debug/app-debug.apk
   $ANDROID_HOME/platform-tools/adb shell am start -n tw.iamreal.app.dev/tw.iamreal.app.MainActivity
   ```

打開 app 是主畫面。真卡片怎麼測，見「真卡片的測試清單」。

同時接著手機、開著模擬器時，`adb` 要用 `-s <序號>` 指定裝到哪一個。

### 模擬器

```
sdkmanager "emulator" "system-images;android-29;default;arm64-v8a"    # x86-64 的電腦用 x86_64
avdmanager create avd -n iamreal-api29 -k "system-images;android-29;default;arm64-v8a"
$ANDROID_HOME/emulator/emulator -avd iamreal-api29 -skin 1080x2280
```

模擬器的時區要是 `Asia/Taipei`（不是的話在模擬器的設定裡改）：過卡測試把模擬器的時鐘撥到提醒的晚上 9:00，用的是台灣的時間，時區不對時測試一開始就停。

`-skin 1080x2280` 不能省。`avdmanager` 建的 AVD 預設螢幕是 320x640、密度 160；`test/card-proof.ts` 把密度設成手機常見的 420 之後，「感應卡片」的畫面只放得下標題和一段說明，「感應卡片」在畫面外，捲也捲不到，測試就停在那裡。`adb shell wm size` 只能放大到實體螢幕的兩倍，補不回來，所以要在啟動時給螢幕的大小。

之後和手機相同，`adb -s emulator-5554 install …`。要在模擬器上看 release 的建置，先用一把隨便產生的金鑰簽它（`apksigner sign`），沒有簽章的安裝檔裝不上去。

要同時跑兩份過卡測試時，開第二台。一個 AVD 同時只能開一台，所以另外建一個 AVD，複製第一台的設定檔 `config.ini`，資料從頭開始（不複製第一台的磁碟：第一台開著時，複製到的檔案可能只寫了一半）：

```
A=~/.android/avd
mkdir $A/iamreal-api29-2.avd
cp $A/iamreal-api29.avd/config.ini $A/iamreal-api29-2.avd/
printf 'avd.ini.encoding=UTF-8\npath=%s\npath.rel=avd/iamreal-api29-2.avd\ntarget=android-29\n' "$A/iamreal-api29-2.avd" > $A/iamreal-api29-2.ini
$ANDROID_HOME/emulator/emulator -avd iamreal-api29-2 -port 5556 -skin 1080x2280 -timezone Asia/Taipei -no-window &
```

它的序號是 `emulator-5556`（`-port` 指定的埠），跑測試時設 `ANDROID_SERIAL=emulator-5556`。`-timezone Asia/Taipei` 讓它開機就是台灣的時區，不必再到設定裡修改。開著兩台時，沒有指定模擬器的測試會停下來，不會自己挑一台。
