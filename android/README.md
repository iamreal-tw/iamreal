# android/：Android 的 app（Kotlin）

**這個目錄讓人檢查的事：憑證、公鑰、簽章、PIN 沒有離開手機；手機上做的檢查和算法是 `device-core/` 那一份；發出去的安裝檔裡有什麼。** app 引用 `device-core/`（ADR-0034），不引用 `protocol/`、`worker/`。

這份說明保留開頭（索引之前的內容）和索引；原本各個 `## ` 節的內容在 [`docs/`](docs) 底下，每一節各有一份檔案。要補充或修改某一節，請改 `docs/` 裡對應的檔案。新的主題請在 `docs/` 新增一份檔案（檔名用英文小寫和連字號，第一行是 `## ` 開頭的標題），並在這份說明的最後加上相同的 `## ` 標題，以及一行說明，說明裡只放一個連結，連到那份檔案（`docs/<檔名>.md`，不帶錨點）；`worker/test/docs-index.test.ts` 會檢查索引和 `docs/` 的檔案是否一一對應。

現在有過卡能通的路，從主畫面開始，做完回到主畫面；步數取決於持卡人按的是哪一個按鈕（[#740](https://github.com/iamreal-tw/iamreal/issues/740)，[來意和步數](docs/purpose-and-steps.md#來意和步數)），第一次取得先感應一次，不用 PIN，讀出這是誰的卡片；簽署都是輸入 PIN 碼之後感應一次（[#1004](https://github.com/iamreal-tw/iamreal/issues/1004)、[#1014](https://github.com/iamreal-tw/iamreal/issues/1014)）：同一次感應讀憑證、檢查、送 PIN，卡片簽好場合字串和宣告碼。卡片拿開之後，app 才下載清冊、確認卡片沒有被廢止，然後查卡片的現況。更新接著計算證明並送出，不用再按；其他的停在「確認公開」或「確認停用」，簽章保存在記憶體，持卡人按下按鈕，app 才計算證明並送出，按「取消」時清除簽章。要簽的帳號清單在感應之前就決定了。卡片的現況和這份清單對不上時，app 不送出紀錄，回到「你的 Threads 帳號」；持卡人在那裡選的清單和卡片簽過的不同時，才再感應一次（[來意和步數](docs/purpose-and-steps.md#來意和步數)）。畫面照 `design/screens/card-proof-app-*` 和 `design/DESIGN.md`（[#295](https://github.com/iamreal-tw/iamreal/issues/295)），用 Jetpack Compose，文字逐字來自 `design/copy/card-proof.json`；打開 app 先是啟動畫面（`app-splash-phone.png`，字來自 `design/copy/app.json`）。顏色、字級、間距照 `design/tokens.json`，寫在 `app/src/main/kotlin/tw/iamreal/app/ui/Theme.kt`；標題用包進安裝檔的源流明體 TW（[內建的檔案](docs/bundled-files.md#內建的檔案)），內文和等寬字用系統的。只有亮色，和網頁一樣。在模擬器上用假卡片對著本機的 Worker 過得完（[模擬器上過一次卡](docs/build.md#模擬器上過一次卡)）。手機上用 NFC 讀真的自然人憑證（[#173](https://github.com/iamreal-tw/iamreal/issues/173)，[讀卡](docs/card-reading.md#讀卡)）。

啟動畫面之後是 app 的主畫面（[#731](https://github.com/iamreal-tw/iamreal/issues/731)，`design/copy/app.md`「主畫面」），取代過卡原本的第 1 步「開始之前」，程式在 `ui/Home.kt`：

- **還沒有島民證明時**是介紹，排法和手機上的網站首頁相同（`design/copy/app.md`「還沒有島民證明時」）：大標、說明、「取得我的島民證明」、要準備什麼、一張圖（Threads 個人檔案的示意，下緣疊著一張傾斜的島民證明卡）、兩個可以展開的問題，最下面是「常見問題」「隱私權說明」兩個連結，用瀏覽器打開。按鈕在圖的上面，所以在第一屏；字放得很大時仍可能在第一屏外。圖裡的卡是 `design/screens/proof-og-image.png`，原樣包進安裝檔（[內建的檔案](docs/bundled-files.md#內建的檔案)）；螢幕閱讀器把整張圖讀成一句說明
- **有島民證明時**是這張卡：伺服器畫的卡的圖（還沒取得圖時，app 畫一張只有帳號的卡），點了會在瀏覽器打開這張島民證明的頁面；下面一行是上次用自然人憑證簽署是幾天前，超過 90 天是琥珀色的那一句，主要的按鈕換成「更新島民證明」（`ui/HomeView.kt`，天數用台灣的日期算，`HomeViewTest` 注入日期測）。「分享到 Threads」帶順序號碼、帳號和這張島民證明的網址；「放到 Threads 個人檔案上」打開的畫面和第 6 步相同，只是上方不寫第幾步，「完成」回到主畫面；「提醒我更新」打開「選間隔和時刻」那個畫面
- **剛做完一次過卡、回到主畫面時**（[#1003](https://github.com/iamreal-tw/iamreal/issues/1003)，`design/copy/app.md`「有島民證明時」），卡的上面多一個標題（取得、更新、改帳號各一句），「分享到 Threads」的上面多一句請持卡人分享的話，卡放到桌上的動畫播放一次，碰到桌面時手機震一下（`ui/CardLanding.kt`，數字和 iOS 的相同，`CardLandingTest`）。系統的動畫關掉時，卡不動，照樣震一次；震動是系統的觸覺回饋，不要求權限，系統關掉觸覺回饋時不震。標題、那一句和動畫的狀態只保存在記憶體裡（`Model.finished`、`Model.cardLands`），開始下一次過卡、用返回鍵離開 app，或 app 被結束之後就清除；到了隔天，app 還開著也不再顯示（當天切到別的 app 再回來還在，動畫不重播）；停用島民證明之後沒有。從卡面頁換了卡面回來，卡也放到桌上一次，但沒有標題和那一句
- **手機上保存的是哪一張島民證明**（`home/KeptProofs.kt`）：在這支手機上做完一次過卡，app 就換成這次取得的島民證明（停用島民證明時刪除手機上保存的內容）。打開 app 時不向伺服器查詢這張島民證明，不送短編號；做完過卡、換卡面之後（包括沒有換成時）和往下拉時，app 才向伺服器查詢這張島民證明現在的內容（`card-page`），卡的圖換了版本才再下載圖（`card-image`）。一個短編號對到幾張卡片時，只看記著的第幾張；伺服器回覆沒有這一張時（`404` `proof_unknown`，或回覆的卡片裡沒有同一張），app 刪除保存的全部內容，回到介紹。查詢失敗或讀不懂回覆時，畫面不變；手機上沒有記下第幾張、短編號又對到幾張卡片時，分不出是哪一張，也不變。往下拉沒有 Material 可以用（[工具和套件](docs/tools-and-packages.md#工具和套件)），是自己用 Compose 的巢狀捲動做的，螢幕閱讀器另有「重新整理」的動作
- **選一張卡面和卡面頁**（[#728](https://github.com/iamreal-tw/iamreal/issues/728)、[#1015](https://github.com/iamreal-tw/iamreal/issues/1015)，`design/copy/card-proof.md`「你的島民證明和卡面」的 app 段，程式在 `ui/Faces.kt`、`ui/FacesView.kt`、`faces/FaceChoice.kt`）：兩個畫面用同一組零件：伺服器畫的卡固定在上面，下面是照伺服器的分類排列的卡面，左右滑換到下一類、上一類。點一張卡面只換預覽：畫面上的卡換成伺服器用這張卡面畫的圖（`face-preview`，短編號寫在請求的內容裡，點選後才取得；收到圖之前，app 顯示那張卡面的縮圖，位置和伺服器畫的圖裡的卡相同，#880）。**選一張卡面**：原本沒有帳號的卡片，送出成功後的畫面。按「選這張卡面」才送出換卡面的請求（`card-face`），伺服器換好才到「放到 Threads 個人檔案」；沒有點別張時不送出這個請求，直接往下；沒有換成時留在這個畫面寫原因。「確認公開」出現時，app 就先取得卡面的清單和第一類的縮圖（`faces/FaceLists.kt`；這兩種請求對每個人都相同，不帶短編號和帳號），送出成功之後，app 同時送出 `card-page` 和 `card-image` 兩個請求（`KeptProofs.afterCardProof`），所以畫面打開後很快就會顯示卡和第一類的卡面。手機收到伺服器換好的回應時，先記下新的卡面和版本號（`KeptProofs.chose`）才往下，所以回到主畫面，分享的連結是新的；app 在收到回應之前被系統結束時，手機上還是原本的版本號，往下拉才更新。**卡面頁**：從主畫面的「換一張卡面」打開。送出時收到的換卡面許可和島民證明一起存在手機上，到伺服器給的到期時刻為止（[換卡面的許可](docs/face-permit.md#換卡面的許可)；[#902](https://github.com/iamreal-tw/iamreal/issues/902)）。有許可時（[#1001](https://github.com/iamreal-tw/iamreal/issues/1001)），伺服器現在的那一張寫「使用中」，按鈕是「上一步」和「換成這一張」：「換成這一張」送出 `card-face`，等伺服器換好才回到主畫面，沒換成時留在這一頁寫原因；「上一步」什麼都不送，沒有網路也離得開。沒有許可時，按鈕是「上一步」和「更新島民證明後換上」，按了就是更新島民證明，簽署的畫面最上面寫著換成哪一張（`ui/Route.kt` 的 `underWay`），送出成功就自動換上挑的卡面，回到主畫面；沒換成時，主畫面寫沒有換成的那一句。沒有許可，或許可已經失效時，卡面頁向伺服器查詢一次 `card-page`，這張卡今天已經到一天的上限時，在讀卡之前就顯示上限的那一句，按鈕不能按；查詢失敗時照常走
- **設定**多四行，只在手機上保存著一張島民證明時出現：「把島民證明改到別的 Threads 帳號」「停用 @alice 的島民證明」開始過卡，「我換了新的自然人憑證」先說明再開始，三者的步數不同（[來意和步數](docs/purpose-and-steps.md#來意和步數)）；「讓這支手機忘記這張島民證明」先確認一次，再刪除保存的全部內容，關掉設定之後，主畫面顯示介紹

過卡的提醒和設定頁（[#297](https://github.com/iamreal-tw/iamreal/issues/297)，[過卡提醒](docs/reminder.md#過卡提醒)）：提醒從主畫面打開（[#742](https://github.com/iamreal-tw/iamreal/issues/742)），設定裡沒有它，由手機自己排本機通知；「設定」在主畫面的頁首，過卡的畫面上沒有「設定」。字來自 `design/copy/app.json` 和 `card-proof.json`。

除了啟動畫面，每個畫面最上面都有「測試網站」的標示（`design/copy/app.md`「測試網站的標示」，[#638](https://github.com/iamreal-tw/iamreal/issues/638)），樣式和 iOS app 的標示相同。

過卡被打斷時（[#171](https://github.com/iamreal-tw/iamreal/issues/171)），句子都在 `design/copy/card-proof.md` 各步的「app」，哪一個原因說哪一句在 `ui/Messages.kt`：

- **沒有感應到卡片、卡片離開、NFC 被關掉**：app 停在簽署的畫面，PIN 還在，按「再感應一次」重做同一次感應；按「上一步」回到按下感應之前的畫面，PIN 在欄位裡，可以改。在面板上按「取消」不寫原因，畫面回到按下之前（`ui/Model.kt` 的 `readButtonAfter`）
- **換了卡**：卡片接受過這個 PIN，再感應時貼的是另一張，app 不送 PIN，寫「這不是……同一張卡片」那一句，PIN 還在。PIN 還沒有被哪一張卡片接受過時，貼哪一張都可以，照那一張重新檢查；第一次取得只收第 1 步讀到的那一張（`flow/CardProof.kt` 的 `signBoth`）
- **過不了的卡**：過期的、第一代的、不是本國國民的、建立不起安全通道的，在送 PIN 之前停下來。要下載清冊才知道憑證是否已廢止或暫時停用，卡片這時已經簽好：app 清除簽章，沒有任何帶匿名編號的請求送到伺服器。這兩種卡片停下來時，按鈕是「重新輸入 PIN 碼」，只有過期的卡片是「換一張卡片」。按了之後，app 清除 PIN，結束這一次過卡，重新連線，填過的帳號留著（`ui/Model.kt` 的 `pinFromStart`）。第一次取得先在第 1 步檢查，還沒有 PIN，按鈕是「再感應一次」
- **多感應的那一次停下來**（選的清單和卡片簽過的不同才有這一次）：在輸入 PIN 碼的畫面，句子是第 5 步標了「多感應的一次」的那幾句，按鈕是「再感應一次」「取消」。PIN 是重新輸入的（到過「確認」又按「上一步」，或離開過 app）時：在面板上按「取消」，不寫原因，PIN 還在欄位裡，可以改；其他情況欄位不能改，按鈕是「再感應一次」「上一步」（`ui/Model.kt` 的 `afterTap`）。卡片和手機建立不起加密的連線時，這一次過卡就結束，按鈕只有「回到開頭」
- **送 PIN 時掉線**：卡片從來沒有接受過這個 PIN 時，app 不重送，清掉 PIN，回到輸入 PIN 碼的畫面，請持卡人再輸入。卡片回了 app 不認得的答覆時也一樣。卡片接受過（之後才掉線）的，PIN 是對的，留著，持卡人按「再感應一次」才重送：`card/Card.kt` 的 `pinAccepted`，`flow/CardProof.kt` 的 `signWith`。「接受過」只認那一次輸入：欄位裡改過一個字，就當作另一個 PIN（`flow/TypedPin.kt` 的 `typing`）
- **PIN 不正確**：卡片只要回一次 PIN 不正確，app 就清除 PIN、結束這一次過卡，回到主畫面，最上面寫這次沒有完成、沒有公開任何東西，卡片回報剩 2 次或 1 次時，也寫剩幾次（`ui/Messages.kt` 的 `pinRefused`）。第一行下面寫那是誰的卡片，姓名中間遮掉（王○明；`app_before.whose_card`）：第一次取得以外，送 PIN 之前看不到姓名，拿錯卡片的人在這裡看得出來。遮在核心裡做（`masked_name`），完整的姓名不會到 Kotlin；憑證上沒有姓名就沒有這一行。這一次輸入錯誤讓卡片鎖住時，主畫面改寫卡片被鎖住了，以及到哪裡解鎖。卡片本來就鎖著時，app 停在簽署的畫面，按鈕只有「重新輸入 PIN 碼」
- **第一次簽署前的 PIN 沒有計時**（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：卡片簽完後留給多感應一次的 PIN，與簽章共用五分鐘的期限。app 一離開畫面就清掉，見下一條
- **離開 app 或鎖上手機**（[#947](https://github.com/iamreal-tw/iamreal/issues/947)）：PIN 馬上清掉，欄位裡的、流程裡的、正要交出去的那一份都是。過卡留在原地：回來時在輸入 PIN 碼的畫面，欄位是空的，重新輸入就能接著做；還在等卡片的面板收起來，已經貼上來但還沒收到 PIN 的卡片不會收到。已經簽好的繼續做完，簽章留著，照下一條計時；更新和換卡面例外：送出之前離開，app 清除簽章，回到主畫面，最上面寫這次沒有完成。哪些算離開：[什麼算離開 app](docs/pin-certificate-signature.md#什麼算離開-app)
- **卡片簽完滿 5 分鐘還沒按確認**：從感應算起，不因為多感應一次重算。app 清除簽章和還留著的 PIN，回到主畫面，最上面寫原因。最後半分鐘不開始多感應的那一次，還在等卡片的面板收起來，一樣回到主畫面（`flow/CardProof.kt` 的 `LAST_TAP_MS`）。過卡流程每秒看一次時間（`flow/HeldWatch.kt`），回到前景時再看一次；時間同時照手機的時鐘和開機後經過的時間算，先到的算數，所以手機的時鐘往回調不會延長。按下「確認」的按鈕之後就不再計時，算證明和送出會做完
- **「確認」剛出現的 0.6 秒內，按鈕按了沒有作用**（感應的面板還蓋著時不算，面板收起來才開始算）：「確認」之後不用卡片，按下去就公開；在前一個畫面連按兩下、或畫面自己換過來時正好按著，都不會變成送出（`ui/Model.kt` 的 `CONFIRM_MS`）
- **最低版本**（`config` 的 `min_app`，ADR-0035、`spec/min-app.md`）：怎麼判斷在核心（`idc_min_app`），拿 app 自己的 `versionCode` 和手機的時鐘去問。打開 app、每次回到主畫面都看：比最低版本舊、還沒到起算日，主畫面最上面提醒，照常過卡；起算日當天起整個主畫面換掉，只剩開 Google Play 的按鈕（開這個 app 自己的商店頁；開發用 build 沒有這個按鈕，[三種 app](docs/three-apps.md#三種-app)）。每一次感應之前各再看一次（`flow/CardProof.kt` 的 `checkMinApp`）：過卡做到一半到了起算日，也在等卡片之前停下。這一欄讀不懂時不往下，和平台表讀不懂相同
- **邀請碼**（[#1759](https://github.com/iamreal-tw/iamreal/issues/1759)，`design/copy/card-proof/early-access.md`）：`config` 的 `early_access` 是 `true` 時，按下開始過卡的按鈕之後、讀卡之前，先問邀請碼。輸入的碼先轉成半形（NFKC）、去掉前後的空白，和網頁相同；不是可見的 ASCII 就不送，直接說不收。碼放在 `Early-Access-Code` 標頭，只跟著題目和送出紀錄這兩個請求（`flow/CardProof.kt`、`backend/Backend.kt`），不寫進使用統計和其他請求。連線時就帶碼拿一次題目並等它的回應，所以碼不對在讀卡之前就知道。碼只記在記憶體（`ui/Model.kt` 的 `earlyAccessCode`），不存到手機：app 開著時不再問，用返回鍵離開 app 或 app 被結束之後重新輸入。之後任何一步收到 `403` `early_access`，app 忘記這個碼，回到輸入邀請碼的畫面，欄位上面寫 `early_access.refused`；沒送過碼（開始過卡之後維護者才打開開關）時回到同一個畫面，不寫這一句。`early_access` 不是 `true` 時沒有這個畫面，開始過卡時丟掉記著的碼、不送標頭（`EarlyAccessTest`）
- **沒有 NFC 的手機**：整個主畫面換掉。NFC 只是關著的，在輸入 PIN 碼的欄位下面就說，按鈕換成開系統設定的：去開 NFC 會離開 app，PIN 會清掉，所以不等輸入完才說

還沒有的：

- 「感應卡片」的示範還沒有在真手機上對過（[#153](https://github.com/iamreal-tw/iamreal/issues/153)）：示範裡卡片在手機背面上下找、停在比中間高一點的地方，是時間表定的，不是量過某一支手機的位置

## 圖示

說明 app 的圖示。見 [`docs/icon.md`](docs/icon.md)。

## 讀卡

說明用 NFC 讀真卡片的程式，以及真卡片的測試清單。見 [`docs/card-reading.md`](docs/card-reading.md)。

## 來意和步數

說明持卡人按的按鈕如何決定一次過卡經過哪幾個畫面。見 [`docs/purpose-and-steps.md`](docs/purpose-and-steps.md)。

## 過卡提醒

說明過卡提醒的做法。見 [`docs/reminder.md`](docs/reminder.md)。

## 「感應卡片」的示範

說明「感應卡片」那一步會動的示範。見 [`docs/tap-demo.md`](docs/tap-demo.md)。

## 第 6 步的示範

說明第 6 步教人把連結貼到 Threads 的示範。見 [`docs/step-6-demo.md`](docs/step-6-demo.md)。

## 意見回饋

說明 app 裡的意見回饋表單、送出哪些資料，以及傳送到哪裡。見 [`docs/feedback.md`](docs/feedback.md)。

## 三種 app

說明正式 app、測試 app 和開發用 build 的差別。見 [`docs/three-apps.md`](docs/three-apps.md)。

## app 網域

說明在手機上打開 app 網域的網址時，app 如何接手。見 [`docs/app-domain.md`](docs/app-domain.md)。

## 上傳到 Google Play

說明正式 app 和測試 app 如何從 GitHub Actions 上傳到 Google Play。見 [`docs/upload-to-google-play.md`](docs/upload-to-google-play.md)。

## 發正式版

列出每次發正式版的順序。見 [`docs/release.md`](docs/release.md)。

## 商店頁的圖片

說明 Google Play 商店頁的圖片如何產生。見 [`docs/store-images.md`](docs/store-images.md)。

## 換卡面的許可

說明 app 如何保存和使用換卡面的許可。見 [`docs/face-permit.md`](docs/face-permit.md)。

## PIN、憑證、簽章在哪裡

列出檢查 PIN、憑證、簽章有沒有離開手機時要看的檔案，以及什麼算離開 app。見 [`docs/pin-certificate-signature.md`](docs/pin-certificate-signature.md)。

## 目錄

列出這個目錄的路徑和各自的內容。見 [`docs/directory.md`](docs/directory.md)。

## 原生的函式庫

說明原生的函式庫如何編譯和連結。見 [`docs/native-libraries.md`](docs/native-libraries.md)。

## minSdk：29（Android 10）

說明 `minSdk` 為什麼是 29。見 [`docs/min-sdk.md`](docs/min-sdk.md)。

## 內建的檔案

列出包進安裝檔的檔案。見 [`docs/bundled-files.md`](docs/bundled-files.md)。

## 建置時的檢查

列出建置時對安裝檔做的檢查。見 [`docs/build-checks.md`](docs/build-checks.md)。

## 工具和套件

列出這個目錄使用的工具、套件和版本。見 [`docs/tools-and-packages.md`](docs/tools-and-packages.md)。

## 怎麼單獨建置

說明單獨建置需要什麼、如何執行測試，以及如何在模擬器上過一次卡。見 [`docs/build.md`](docs/build.md)。

## 怎麼用線裝到手機

說明如何用傳輸線把開發用 build 安裝到手機，以及如何安裝到模擬器。見 [`docs/install-by-cable.md`](docs/install-by-cable.md)。
