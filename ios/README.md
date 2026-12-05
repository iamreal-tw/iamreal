# ios/：iPhone 的 app（Swift）

**這個目錄讓人檢查的事：憑證、公鑰、簽章、PIN 沒有離開手機，而且 app 算的和檢查的就是 `device-core/` 那一份。** 協定的算法、裝置上的檢查、算證明都在 `device-core/`（Rust，ADR-0034），這裡的 Swift 只呼叫它對外的 C 函式（`idc_` 開頭），不自己算。例外是讀卡：對卡片送的指令和卡片要的安全通道（`spec/card-channel.md`）照 ADR-0034 寫在 Swift，`App/CardChannel.swift` 的測試讀 `spec/vectors/card-channel.json`。畫面、讀卡、送出請求都寫在這個目錄；要看 PIN 去了哪裡，看這裡就夠，`device-core/` 沒有任何函式收 PIN。

這個目錄不引用 `protocol/`、`worker/`，沒有第三方的套件。

## 現在有什麼

過卡的畫面和流程（[#170](https://github.com/iamreal-tw/iamreal/issues/170)），輸入 PIN 和感應在同一個畫面（[#1004](https://github.com/iamreal-tw/iamreal/issues/1004)、[#1014](https://github.com/iamreal-tw/iamreal/issues/1014)），順序和 Android 相同。第一次取得時，在這之前多感應一次：這一次不用 PIN，app 讀取憑證、檢查憑證，並確認卡片沒有被停用。簽署的那一次感應裡，app 讀憑證、檢查憑證，通過了才把 PIN 送給卡片，卡片簽好場合字串和宣告碼。拿開卡片之後，app 檢查廢止清冊，通過了才向後端查卡片的現況。簽章保存在記憶體。查到現況之後，取得、改帳號、停用停在「確認公開」「確認停用」的畫面，持卡人按下按鈕，app 才計算證明並送出，這時不用再感應卡片；更新時，卡片的現況和簽署的畫面寫的內容完全相同，app 就直接計算並送出。按「取消」時，app 清除簽章。卡片用 iPhone 的 NFC 讀（[#174](https://github.com/iamreal-tw/iamreal/issues/174)）：每一次感應是系統的一個讀卡面板，讀憑證不用 PIN；簽章前先和第二代卡片建立安全通道（`spec/card-channel.md`），才送 PIN。畫面和啟動畫面照 `design/screens/` 的 `card-proof-app-*`、`app-splash-phone.png`（[#296](https://github.com/iamreal-tw/iamreal/issues/296)），「感應卡片」的畫面有感應位置的示範（`card-proof-app-2-read-iphone-phone.png`，下面「感應位置的示範」）。每次過卡經過哪幾個畫面，由持卡人在 app 裡按下什麼決定（下面「來意和步數」）。本文件所說的「第 4 步」「第 5 步」，指的是 `design/copy/card-proof.md` 兩節標題的編號（你的帳號、確認），不是畫面上寫的步數。每個畫面的字和第 4 步的分流照 `design/copy/card-proof.md`（[#363](https://github.com/iamreal-tw/iamreal/issues/363)）：主畫面的「找附近的戶政事務所」交給 iPhone 的地圖搜尋「戶政事務所」（地圖的連結 `https://maps.apple.com/?q=…`，app 不要位置的權限），另一個連結用瀏覽器開內政部憑證管理中心的網站；第 4 步在輸入 PIN 之前只有填帳號的欄位；查到卡片的現況之後再到這一步時，卡片沒有宣告就只有填帳號的欄位，已經有宣告時主按鈕是「更新島民證明」，下面是「改成別的帳號」和「停用 @alice 的島民證明」；這張卡片今天已經到了一天的上限時，一進到這個畫面就清除 PIN 和簽章，下面是「打開你的島民證明看看。」和「重新放上連結」「回到開頭」，「重新放上連結」在 app 裡打開「放到 Threads 個人檔案」，帳號是這張卡片現在宣告的帳號（畫面上不寫步數；「上一步」回到第 4 步）。過卡提醒和設定（[#298](https://github.com/iamreal-tw/iamreal/issues/298)，照 [#93](https://github.com/iamreal-tw/iamreal/issues/93)）照 `design/screens/` 的 `app-reminder-*`、`app-settings-phone.png`：提醒是手機自己排的本機通知。送出之後，原本沒有帳號的卡片到「選一張卡面」；帳號是新填的或改過的時候，再進入「放到 Threads 個人檔案」；其他的直接回到主畫面（[#741](https://github.com/iamreal-tw/iamreal/issues/741)）；分享和提醒都在主畫面，不在流程裡。「選一張卡面」和「放到 Threads 個人檔案」沒有「上一步」。填帳號和 PIN 時，鍵盤右下角的鍵是「完成」，按了收起鍵盤（`card-proof.md`「app：鍵盤」）。按了按鈕到另一頁（另一步，或同一步標題不同的一頁；第 4 步的「改成別的帳號」「修改帳號清單」各算一頁；從提醒的通知打開主畫面也算，最上面那一句才看得到）時，整頁重新畫、從頂端開始，不帶動畫：上一頁的東西（同一個位置的按鈕、捲到哪裡、示範播到第幾步）一樣都不留到下一頁（`Screen.page`）。Android 每一步重新組畫面，同一步裡的幾頁（第 4 步）不重組，但它換頁本來就沒有動畫，看起來一樣。同一頁裡的變化（打字、進度、「已複製」）也直接換。設定頁、選間隔和時刻的那一頁和過卡畫面互換時同樣不帶動畫。

### 來意和步數

規則寫在 `design/copy/card-proof.md`「app 的來意和步數」「app：每個畫面」（[#736](https://github.com/iamreal-tw/iamreal/issues/736) 第 9 到 14 點），程式在 `App/Route.swift`：`Intent`（來意）表示持卡人按下了什麼，`Route` 表示這一次過卡經過哪些畫面。

| 按下的按鈕 | 畫面 | 步數 | 感應 |
|---|---|---|---|
| 主畫面「取得我的島民證明」、設定「我換了新的自然人憑證」 | 感應卡片、你的 Threads 帳號、簽署、確認公開、選一張卡面、放到 Threads 個人檔案 | 共 6 步 | 2 次 |
| 主畫面「更新島民證明」、卡面頁「更新島民證明後換上」 | 簽署，簽完直接公開 | 不寫步數 | 1 次 |
| 設定「把島民證明改到別的 Threads 帳號」 | 你的 Threads 帳號、簽署、確認公開、放到 Threads 個人檔案 | 共 4 步 | 1 次 |
| 設定「停用 @alice 的島民證明」 | 簽署、確認停用 | 共 2 步 | 1 次 |

- 按下按鈕之後，app 在主畫面等一個請求，`config`，有了就出現第一個畫面，題目同時在背景拿（`CardProofModel.start`）：停止收過卡、人太多、這一版太舊、伺服器沒有回應，都在輸入 PIN 之前寫在主畫面。沒有拿到題目不算停下，感應之前會再拿
- 第一個畫面沒有「上一步」，只有「取消」。感應停下來時的「上一步」回到簽署的畫面，PIN 還在欄位裡，可以改
- 第一次取得的第 1 步不用 PIN，app 讀完卡片之後，顯示中間遮掉的姓名。簽署時感應到另一張卡片，app 不送出 PIN
- 卡片的現況和簽署的畫面寫的內容完全相同時，更新才直接公開：同一個島民編號、同一個帳號、沒有別的平台的帳號、同一天。送出之前離開 app，app 清除簽章，主畫面寫這次沒有完成
- 更新時簽署的是另一張卡片，app 不送出紀錄（[#1017](https://github.com/iamreal-tw/iamreal/issues/1017)）：這張卡片從來沒有島民證明時，停在「這是另一張自然人憑證」，持卡人可以用這張卡片取得島民證明，或換一張卡片；這張卡片有過島民證明時，回到這張卡片的「你的 Threads 帳號」，最上面寫明是另一張卡片。新的島民證明送出成功之後，手機才換掉原本保存的那一張
- 卡片簽的清單，是感應之前就決定的（`CardProofModel.listBefore`）：取得和改成別的帳號是剛才填的帳號；更新和換卡面是手機記著的那個帳號；停用是空的清單。填帳號時還沒有查卡片的現況，所以只檢查帳號的寫法
- 卡片的現況和按的按鈕對不上時，app 不送出紀錄，回到「你的 Threads 帳號」（`Intent.isWhatWasPressed`、`CardProofModel.cardStateKnown`）。哪些情況算對不上，列在 `card-proof.md`「app 的來意和步數」。按「取得我的島民證明」而填的正好是卡片現在的帳號時，帳號不變，直接到「確認公開」（第 4 步，共 4 步）
- 回到「你的 Threads 帳號」之後，畫面照卡片的現況顯示：沒有帳號時是填帳號的欄位，有帳號時是三個選擇（按停用時只有停用；按改到別的帳號時是填新帳號的畫面，按「上一步」才看到三個選擇）。選的清單和卡片簽過的相同，就直接到「確認」；不同時，按鈕下面寫著要再感應一次；持卡人再感應一次，app 把記憶體裡的 PIN 送給卡片，卡片重新簽宣告碼（題目是同一個）
- 步數在查到卡片的現況之前照按的按鈕計算；更新和換卡面一個畫面做完，不寫步數。回到「你的 Threads 帳號」時：第一次取得是第 2 步，改成別的帳號是第 1 步；停用會多出這一步，這個畫面是第 2 步；更新、換卡面從這時起才寫步數，這個畫面也是第 2 步。原本沒有帳號的卡片，確認之後有「選一張卡面」；帳號是新的或改過時，確認之後有「放到 Threads 個人檔案」；其他情況，確認就是最後一步。送出之後，改依後端記錄的結果計算（`Route.place`）
- 在「確認」按「上一步」回到「你的 Threads 帳號」，顯示卡片的現況。這時簽章還在，選回卡片簽過的清單不用再感應；PIN 已經清除了，選別的清單時要重新輸入 PIN，再感應一次。這時簽署的畫面，更新、換卡面、停用寫的是「你的 Threads 帳號」的那一步，不往回跳
- 「重新輸入 PIN 碼」（憑證過期時是「換一張卡片」）是重新開始一次，來意相同（`CardProofModel.pinAgain`）：app 再問一次 `config`、再拿一個題目，到簽署的畫面，欄位是空的，填過的帳號還在；第一次取得和換了新卡，從「感應卡片」重新開始。連不上時，原因寫在同一個畫面，按鈕還是這一顆。查現況時人太多而按「上一步」，也是這樣重新開始
- 「確認」剛出現的 0.6 秒內，按鈕按了沒有作用（`CardProofModel.confirmSettles`）；app 回到前面時重新算，因為系統的面板可能還蓋著「確認」：「確認」之後不用卡片，按下去就公開；在前一個畫面連按兩下時，第二下不會變成送出
- 「確認」畫面的按鈕上方有「隱私權說明」連結，會用瀏覽器打開網站的 `/privacy`。回到 app 時，如果卡片簽完還沒滿 5 分鐘，畫面仍停在「確認」；滿 5 分鐘時，app 會清除簽章，回到主畫面（PIN 在「確認」出現時就清除了）
- 停用島民證明之後，app 直接回到主畫面，最上面說明島民證明已經停用、個人檔案上的連結也可以拿掉。這段說明只保存在記憶體裡，按「取得我的島民證明」或關掉 app 之後就不再出現。後端記錄的內容和確認時畫面說的內容不同時，中間多一個畫面，列出後端記錄的內容
- 取得、更新或改完帳號，回到主畫面時（[#1003](https://github.com/iamreal-tw/iamreal/issues/1003)，`design/copy/app.md`「有島民證明時」），卡的上面多一個標題（三種各一句），「分享到 Threads」的上面多一句請持卡人分享的話，卡放到桌上的動畫播放一次，碰到桌面時手機震一下（`App/CardLanding.swift`）。動畫裡放到桌上的，是新的那一張卡：還沒有收到卡的圖時，app 最多等 5 秒，等待時按鈕寫「進行中……」；5 秒內沒有收到，就不播放動畫，收到圖之後再換上（[#1015](https://github.com/iamreal-tw/iamreal/issues/1015)）。系統設定減少動態時，卡不動，照樣震一次；系統關掉觸覺回饋時不震。標題和那一句只保存在記憶體裡，到了隔天、開始下一次過卡或關掉 app 之後就不再出現（當天切到別的 app 再回來還在，動畫不重播）；停用島民證明之後沒有。從卡面頁換了卡面回來，卡也放到桌上一次，但沒有標題和那一句
- 主畫面和卡面頁不寫步數；從主畫面打開，或在今天已經到了一天的上限時打開的「放到 Threads 個人檔案」，也不寫步數

中斷和錯誤（[#172](https://github.com/iamreal-tw/iamreal/issues/172)，照 [#133](https://github.com/iamreal-tw/iamreal/issues/133)、ADR-0035）：

| 情況 | app 做什麼 |
|---|---|
| 沒有感應到卡片；卡片在 PIN 送出之前離開 | 停在簽署的畫面，原因寫在停住的那一項下面；PIN 留在記憶體，「再感應一次」只重做這一次，「上一步」回去改 PIN |
| 在面板上按「取消」 | 回到按下按鈕之前的畫面，不寫原因；PIN 還在欄位裡 |
| 卡片接受 PIN 之後離開；卡片接受過這個 PIN，再感應時換成另一張卡 | 停在簽署的畫面，PIN 留在記憶體，「再感應一次」只重做這一次，不用再輸入。換成的那一張卡沒有收到 PIN。卡片還沒有接受過這個 PIN 時，再感應的是另一張卡片也可以，app 照那一張重新檢查；第一次取得只收第 1 步讀到的那一張 |
| 卡片在送 PIN 的那一道指令離開，而且還沒有接受過這個 PIN；卡片回了 app 不認得的答案 | 不自動重送：清除 PIN，回到輸入 PIN 的畫面，原因寫在欄位下面，要重新輸入。卡片接受過這個 PIN 之後（接受了、簽章時離開，再感應一次），在送 PIN 時離開照上一列 |
| 卡片回 PIN 不正確 | 卡片只要回一次，app 就清除 PIN、結束這一次過卡，回到主畫面，最上面寫這次沒有完成、沒有公開任何東西，第二行寫卡片上的姓名，中間遮掉（核心的 `masked_name`），讓拿錯卡片的人看得出來；憑證上讀不出姓名時沒有這一行。卡片回報剩 2 次或 1 次時也寫剩幾次。要再試，得從主畫面重新開始。這一次輸入錯誤讓卡片鎖住時，改寫卡片被鎖住了，以及到哪裡解鎖 |
| 憑證沒有通過檢查（過期、不是本國國民等） | 卡片沒有收到 PIN，也沒有簽章。清除 PIN，停在「檢查卡片」，按鈕是「重新輸入 PIN 碼」，憑證過期時是「換一張卡片」。第一次取得時，app 在第 1 步就檢查憑證，這時還沒有 PIN，按鈕是「再感應一次」 |
| 卡片本來就鎖著；第一代的卡片；安全通道建立不起來 | 清除 PIN，停在「讀取卡片」，按鈕只有「重新輸入 PIN 碼」。第一次取得時，第一代的卡片在第 1 步就停下，這時還沒有 PIN，按鈕是「再感應一次」；另外兩種在簽署時停在「卡片簽署」 |
| 卡片簽好之後，廢止清冊的檢查沒有通過（卡片在清冊上、拿不到清冊、清冊太舊） | 清除 PIN 和簽章，停在「確認這張卡片沒有被停用」，按鈕只有「重新輸入 PIN 碼」。帶著匿名編號的請求（`card-state`）沒有送出過（ADR-0016） |
| 感應之前拿題目時人太多 | 面板不出現，停在簽署的畫面寫原因，沒有清單；PIN 還在，按「再試一次」就重新取得題目 |
| 卡片簽好之後查現況時人太多 | 停在清單的最後一項，「再試一次」只再查一次現況，不用卡片；「上一步」丟掉簽章，重新開始一次 |
| 多感應的一次（選的清單和卡片簽過的不同才有）：安全通道建立不起來 | 清除 PIN，這一次過卡結束，按鈕只有「回到開頭」 |
| 多感應的一次：卡片離開（PIN 是第一次感應時卡片接受過的那一個時，不論這一次送出了沒有）、沒有感應到、換了卡（第一代的卡片也算）、在面板上按了「取消」 | 停在輸入 PIN 的畫面，PIN 留在記憶體，欄位不能改，「再感應一次」只重做那一次；按畫面上的「取消」時，app 清除 PIN 和簽章，回到主畫面 |
| 多感應的一次，PIN 是重新輸入的（到過「確認」又按「上一步」） | 在面板上按「取消」，不寫原因，PIN 回到欄位裡，可以改；其他情況欄位不能改，卡片接受了 PIN 之後才離開也是，按鈕是「上一步」「再感應一次」，「上一步」回到「你的 Threads 帳號」，PIN 清除。停下來寫的句子照上一列 |
| 離開 app 或鎖上手機，PIN 還在記憶體裡（#947） | 馬上清除 PIN。卡片還沒簽時，回來看到的是輸入 PIN 的畫面，欄位是空的，重新輸入就能接著做；卡片已經簽好時，過卡留在原地；正在感應時，不管卡片貼上來了沒有，這一次感應都中斷、面板收起來，app 不再送任何指令給卡片：PIN 還沒送出的不會送出；PIN 已經送出、卡片還沒簽完的，這一次的簽章不用，也要重新輸入。正在向伺服器拿的東西（題目、清冊、現況）不中斷。已經簽好的簽章留著，照下一列計時；更新和換卡面例外：送出之前離開，app 清除簽章，回到主畫面，最上面寫這次沒有完成。PIN 自己沒有計時：在簽署的畫面停多久都不會結束。算離開的是 app 進到背景（`scenePhase` 是 `.background`）：回主畫面、切到別的 app、鎖上手機。被系統的東西蓋住（`.inactive`）不算：感應卡片的面板、通知中心、控制中心、系統的對話框、開著 app 切換器還沒選別的 app |
| 卡片簽完滿 5 分鐘還沒按確認 | 5 分鐘從卡片簽好兩段的那一次感應算起，檢查廢止清冊、查現況的時間算在內，多感應的一次不會重新計算。app 清除簽章，還留著等再感應的 PIN 也一起清除，回到主畫面，上面寫原因。請求或感應做到一半時也一樣：面板以失敗收起來，之後才到的回答不再有作用。最後半分鐘不開始多感應的那一次，還在等卡片的面板收起來，一樣回到主畫面（`CardProofFlow.lastTapSeconds`，和 Android 相同）；這之前貼上來的卡片會簽完。app 每秒檢查一次時間，打開面板之前、卡片貼上來要送出 PIN 的那一刻、app 回到前景的那一刻再各檢查一次。按下「確認」的按鈕之後就不再計時，算證明和送出會做完 |
| app 被系統結束 | 從主畫面重新開始（上面「不寫磁碟」） |
| 這一版比 `config` 的最低版本舊（`min_app`，由核心的 `idc_min_app` 讀，`spec/min-app.md`） | 起算日之前：主畫面最上面提醒（在過卡提醒的那一段上面），照常過卡。起算日當天起：整個畫面換掉主畫面，沒有任何通到感應或 PIN 的按鈕；打開 app、回到 app、回到主畫面、開始一次過卡、按下感應的按鈕的時候各看一次；`config` 之後說可以了，畫面換回主畫面 |
| `min_app` 讀不懂（包括 app 自己的 build number 不是整數） | 和 `config` 讀不懂相同：留在主畫面，最上面寫原因，不問 PIN、不讀卡 |
| 手機不能讀卡（沒有 NFC） | 整個畫面換掉主畫面 |

「到 App Store 更新」開的是正式 app（`tw.iamreal.app`，ADR-0040）在 App Store 的頁面，`https://apps.apple.com/app/id<數字>`。TestFlight 和 App Store 是 App Store Connect 的同一筆，所以數字只有一個，連測試網站或正式網站都一樣：

- **數字是 `6837606453`**，寫在 `App/AppEnvironment.swift` 的 `storeAppID`（一行；只有數字，不帶 `id`）。它是 App Store Connect 正式 app 的「App 資訊」裡的 Apple ID，不是密鑰。要換就改那一行。
- **正式 app（Release）** 在那兩個畫面有「到 App Store 更新」的按鈕。`storeAppID` 是 `nil` 時沒有按鈕，句子照舊。
- **測試 app（TestApp，`tw.iamreal.app.test`）和開發用 build（Debug，`tw.iamreal.app.dev`）沒有按鈕**（#484）：測試 app 永遠不上 App Store，開發用 build 不在任何商店；那個號碼的頁面是正式 app 的，在那裡更新不會讓這兩個變新。測試 app 從 TestFlight 更新；開發用 build 太舊時，從新的原始碼再用線裝一次（「怎麼用線裝到手機」）。畫面上的句子不分 app，照樣寫到 App Store 更新，不加新的字。

感應位置的示範（[#376](https://github.com/iamreal-tw/iamreal/issues/376)）在第一次取得的第 1 步「感應卡片」：進到這個畫面就開始，三輪（10.55 秒）後停在卡片貼好的那一格；示範框右下角一行小字（「停止播放」「再看一次」），點示範本身也一樣。按鈕在示範上面，由上往下照號碼做。按了感應的按鈕、等卡片的時候，示範在畫面上半，下面是系統的面板；感應到卡片就換成清單。簽署的畫面按了按鈕之後也一樣。停下來時清單在上、按鈕在下；面板被取消時，回到按下之前的畫面（`design/copy/card-proof.md`「app：每個畫面」）。減少動態時照樣播，對 VoiceOver 是一句說明（`app_demo.sense_iphone`）。

「放到 Threads 個人檔案」的連結下面是「複製連結」和「打開 Threads」，左右並排，位置和示範的第一格相同（[#1000](https://github.com/iamreal-tw/iamreal/issues/1000)）；按鈕下面有掛上去的示範（[#375](https://github.com/iamreal-tw/iamreal/issues/375)，[#369](https://github.com/iamreal-tw/iamreal/issues/369)；`design/copy/card-proof.md`「示範」、`design/motion/README.md`）：五個示意畫面由左到右排成一列，鏡頭從按「複製連結」一路帶到個人檔案多出來的那一行，20.7 秒，帳號和網址是這張島民證明自己的，回程是按「連結」那一頁右上角的「完成」（iPhone 的做法）。示範不會自己開始：停在第一格，蓋一層半透明的淺灰，中間有一顆「播放教學」按鈕，整張第一格都按得到，按了才從頭播一次（和網頁 `/hang` 相同，[#882](https://github.com/iamreal-tw/iamreal/issues/882)）；按了之後示範框右下角才有一行小字，播的時候是「停止播放」（按了直接到最後一格），停了或播完是「再看一次」，點示範本身也一樣；示範下面一行字跟著示範的畫面換（`card-proof.md`「6. 掛上去」app 段的表），停在最後一格時是結果那一行。系統設定減少動態時照樣播，看的人用「停止播放」停下來（#369 的決定）。對 VoiceOver 整段示範是一句說明（完整的步驟），示範下面那一行不唸。卡片在 Threads 上沒有帳號時沒有示範。沒有加任何程式庫：示意畫面是 SwiftUI 自己的元件，每一格的時間來自系統的 `TimelineView`。一步最下面的兩顆按鈕也左右並排，往下走的那一顆在右，任一顆的字在半寬裡放不下一行、或三顆時上下排、往下走的在上；主畫面的「分享到 Threads」和分享符號的小按鈕排成一排（`design/DESIGN.md`「按鈕」，`CardProofView.swift` 的 `ButtonRow`、`Screen.top`、`Screen.beside`）。iOS 15 沒有辦法問系統按鈕的字有多寬，一律上下排。

| 檔案 | 內容 |
|---|---|
| `App/DeviceCore.swift` | `device-core/` 的 C 函式包成 Swift：位元組進、位元組出；核心交出來的每一塊緩衝區複製後立刻還給核心（核心會先蓋成零）。一次過卡的 session 是 `DeviceCore.Session`，放掉時核心把憑證和算出來的東西蓋成零 |
| `App/Card.swift` | 「卡片」這一層：一次感應（`tap`）裡讀憑證、帶 PIN 簽章，和一次感應停下來的原因（`CardFailure`）。`PIN` 也在這裡：只在記憶體，`clear()` 蓋成零 |
| `App/NFCCard.swift` | 用 Core NFC 讀卡：一次感應是一個 `NFCTagReaderSession`，系統的面板中間那一句照 `design/copy/card-proof.md`「app：感應的面板」；感應沒有完成時帶著「沒有完成，請看 app 畫面上的說明。」把面板收成失敗的樣子，不然系統會播完成的勾（[#367](https://github.com/iamreal-tw/iamreal/issues/367)）；同時只開一個；卡片中途離開時說 PIN 送出了沒有 |
| `App/GpkiCard.swift` | 對卡片送的指令：讀 PKCS #15 的目錄和每一張憑證（不用 PIN）；建立安全通道、驗 PIN、簽章；一次連線送一次 PIN、簽兩段（`signTwo`）；卡片不接受 PIN 時回了什麼（還剩幾次、這一次才鎖住、本來就鎖著）；認出第一代的卡片 |
| `App/CardChannel.swift` | `spec/card-channel.md`：卡片的靜態金鑰、安全通道的金鑰和每一道指令的加密與 MAC、PIN 和要簽的區塊。三個讀卡的檔（這個、`GpkiCard.swift`、`NFCCard.swift`）第一行寫出處：上游 `mctea01/my-Bonds-fork-android` 的 `GpkiCard.kt`，釘 commit `a8696253`（Apache-2.0，`NOTICE`） |
| `App/Backend.swift` | 「後端」這一層：`config`、清冊鏡像的兩種檔、查現況、題目、送出。位元組進出，請求和回應的內容由核心寫和讀。拿題目的請求送出去之後回應的標頭沒有來時（連線被關，或等到逾時），再送一次，第二次還是沒有才是 `network`（[#404](https://github.com/iamreal-tw/iamreal/issues/404)）：手機停在填帳號、輸入 PIN 的那幾分鐘，先前留著的連線可能已經不通。第二次用一個新的 session，所以是新的連線。連不上伺服器、等的工作被取消都不重送；送出紀錄的請求不自己重送（`Tests/ChallengeAgainTests.swift`）。每個請求的 `User-Agent` 是固定的 `iamreal`，和 Android 相同，`Accept-Language` 是固定的 `zh-TW`；不設的話系統會送 app 的 build、系統的版本和手機的語言清單（[#444](https://github.com/iamreal-tw/iamreal/issues/444)） |
| `App/HeldSince.swift` | 計算簽章在記憶體裡留了多久：同時照手機的時鐘和開機後經過的時間算，先到的算數 |
| `App/CardProofFlow.swift` | 一次過卡，沒有畫面的狀態機。每一步呼叫核心的哪個函式、PIN 和憑證和簽章各留到什麼時候，寫在檔頭 |
| `App/Route.swift` | 來意（`Intent`）和這一次走哪幾個畫面、第幾步共幾步（`Route`；上面「來意和步數」）。只有規則，不存取卡片和網路 |
| `App/CardProofModel.swift`、`App/Screen.swift`、`App/Screens.swift` | 畫面看到的過卡：`Screen` 是一個畫面上從上到下的每一句話和每一個按鈕，`Screens` 決定 `design/copy/card-proof.md` 的哪一句放在哪裡，`CardProofModel` 做按鈕要做的事 |
| `App/CardProofView.swift` | 把 `Screen` 畫出來（SwiftUI，`ScreenView`），長得和 `design/screens/` 的 `card-proof-app-*` 一樣。它自己沒有任何句子，也不做任何判斷 |
| `App/Theme.swift` | 畫面用的數值：`design/tokens.json` 裡 app 用到的那幾個，有 `-phone` 的用 `-phone` 的值。標題用包進 app 的源流明體 TW（執行時向系統登記，不列在 `Info.plist`）；其他的字用系統的字型 |
| `App/TeachingAnimation.swift` | 兩段示範的算法（`design/motion/README.md`）：給時間表、平台和秒數，算出那一刻的狀態（掛上去：鏡頭在哪兩個取景之間、哪些框被框起來、哪一顆被按著和紅圈、六個畫面變化各走了幾成、現在是四步裡的哪一步；感應位置：卡片的高度、離定位多遠、看不看得見、紅圈、第幾輪、是不是停住了）。純函式：不計時、不碰畫面、不記得上一次問的是幾秒。答案對 `spec/vectors/teaching-animation.json`，和網頁、Android 的實作是同一份 |
| `App/HangDemoView.swift` | 把那個狀態畫出來：五個示意畫面（第一個是有了島民證明之後放連結的畫面，用 app 那個畫面的字；五個的排法都照 `design/copy/hang.md` 的示意圖），每個有名字的框回報自己排在哪裡，鏡頭照時間表的取景對著那些位置算，這個檔裡沒有寫死的座標。帳號和網址放不下時在尾端截掉，不換行。畫面上的字都從 `card-proof.json` 讀（`Screens.hangDemo`） |
| `App/SenseDemoView.swift` | 「感應卡片」的示範：手機正面朝著持卡人、不動，紅色的卡片從右邊滑到手機後面的上方，被手機擋住的部分是紅色的虛線，感應到的那一刻一個紅圈。手機和卡片照實際大小的比例畫（iPhone 約 71.5 × 147 mm，卡片 85.6 × 54 mm），所以卡片比手機寬、兩邊露出來。不畫手，不轉手機 |
| `App/Mark.swift` | 記號：斜放的卡片和從後面站起來的島，和 `web/src/ui/logo.ts` 同一張圖、同一份輪廓 |
| `App/SplashView.swift` | 啟動畫面：記號和「島民證明 │ iamreal.tw」（`design/copy/app.json`）。打開 app 時顯示一秒，同時向後端拿 `config`。系統自己的啟動畫面沒有改（它只能放圖片和底色，改它要動專案檔） |
| `App/Copy.swift`、`App/Platforms.swift` | 句子從 `design/copy/card-proof.json` 讀，不屬於過卡的從 `design/copy/app.json` 讀（兩個檔都原樣包進 app）；Threads 的名稱、`@`、怎麼整理輸入的帳號、個人檔案的網址寫死在 app |
| `App/CRLNumbers.swift` | 每一把發證金鑰用過的最高清冊編號。公開的數字；過卡之後 app 留下來的，除了它只有提醒的四樣和「問過了」的記號、過卡裝置編號和島民證明公開的內容 |
| `App/KeptProof.swift` | 手機記著的島民證明（ADR-0016「app 在手機上留下什麼」，#736）：最近一次在這支手機上取得的島民證明公開的內容（短編號、帳號、第幾張、上次用自然人憑證簽署的日期、卡面、卡的圖和它的版本號），和換卡面的許可（「換卡面的許可」），存成 Application Support 裡的 `kept-proof.json`，設 `isExcludedFromBackup`（不進 iCloud 和電腦的備份；`UserDefaults` 會進備份，不能單獨排除）。打開 app 不向後端拿這張島民證明（`config` 照舊拿）；做完一次流程時存下，接著和往下拉時一樣查詢 `card-page`；送出的回應裡已經有卡的圖的版本號，所以 app 同時取得 `card-image`（#880）；換卡面時存下後端回的版本號，不是因為許可而沒有換成、或預覽還沒來時，也問 `card-page`；圖還沒有或換了版本才拿 `card-image`，短編號都放在請求的內容裡。後端說沒有這一張，或短編號對到的卡片裡沒有記著的第幾張，就刪掉；設定裡「讓這支手機忘記這張島民證明」也是，主畫面跟著回到還沒有島民證明的樣子 |
| `App/HomeScreens.swift`、`App/HomeView.swift` | 主畫面（`design/copy/app.md`「主畫面」）：還沒有島民證明時是介紹（排法和手機上的網站首頁相同；圖裡的卡是 `design/screens/proof-og-image.png`，原樣包進 app），有的時候是卡、上次用自然人憑證簽署是幾天前（超過 90 天換成琥珀色那一句，主要的按鈕換成「更新島民證明」）、分享和次要的幾行；往下拉重新整理（iOS 15 沒有 `refreshable` 的捲動畫面，`PullToRefresh` 自己做），給螢幕閱讀器的是卡上的「重新整理」動作 |
| `App/CardLanding.swift` | 剛做完一次過卡時，主畫面的卡放到桌上的動畫：每一個時刻的位置、大小、角度、影子，數字和 Android 的 `ui/CardLanding.kt` 相同（`CardLandingTests`） |
| `App/Faces.swift`、`App/FaceChoosing.swift`、`App/FacePictures.swift`、`App/FaceScreens.swift`、`App/FacesView.swift` | 選卡面（[#729](https://github.com/iamreal-tw/iamreal/issues/729)、[#1015](https://github.com/iamreal-tw/iamreal/issues/1015)，`design/copy/card-proof.md`「你的島民證明和卡面」的 app 段）。兩個畫面用同一組零件：卡固定在上面，下面是伺服器回的分類和格狀的清單，左右滑換到下一類、上一類。點一張卡面只換預覽：卡換成伺服器用這張卡面畫的圖（`face-preview`）；收到圖之前，app 顯示那張卡面的縮圖，位置和伺服器畫的圖裡的卡相同（#880）。**「選一張卡面」**：原本沒有帳號的卡片，送出成功後的畫面。按「選這張卡面」才送出換卡面的請求（`card-face`），帶著證明送出成功時收到的許可，伺服器換好才到「放到 Threads 個人檔案」；沒有點別張時什麼都不送，直接往下；沒有換成時留在這個畫面寫原因，卡是原本的，可以再點一張或直接往下。**「卡面」頁**：從主畫面的「換一張卡面」打開。有許可時，伺服器現在的那一張寫「使用中」，按鈕是「上一步」和「換成這一張」（[#1001](https://github.com/iamreal-tw/iamreal/issues/1001)）：「換成這一張」送出 `card-face`，等伺服器換好才回到主畫面，沒換成時留在這一頁寫原因；「上一步」什麼都不送，沒有網路也離得開。沒有許可時（從來沒有、過了到期時刻、後端不收了），按鈕是「上一步」和「更新島民證明後換上」排成一排，一打開就問一次 `card-page` 這張卡今天的筆數（只問，記著的島民證明不改），到上限就寫明天才能換、按鈕不能按，問不到就照常；頁面開著時許可過了，再點一張就換成這個樣子，不感應卡片；用存著的許可按「換成這一張」、後端才說不收時也換成這個樣子，點的那一張留著當預覽，不寫錯誤。許可存在哪裡、什麼時候刪見下面「換卡面的許可」（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）。按「更新島民證明後換上」就是更新島民證明，簽署的畫面最上面寫著換成哪一張（`Screen.underWay`）；送出成功後自動用新的許可選挑好的卡面，回到主畫面，沒有換成時主畫面寫 `app_faces.not_changed`。清單和圖由 `App/FacePictures.swift` 取得（#880）：「確認公開」出現時，app 先取得清單和第一類的縮圖（這兩種請求對每個人都相同，不帶短編號和帳號）；正在看的那一類最先，接著是左右兩類，由上到下，同時最多取得 4 張；預覽在點選後才取得。署名有 `https:` 的連結時是連結，交給系統用瀏覽器打開。縮圖和還沒換成的卡面、預覽都只在記憶體裡；手機收到伺服器換好的回應時，先記下新的卡面和版本號（`KeptProofs.chose`）才往下，所以回到主畫面，卡和分享的連結是新的；app 在收到回應之前被系統結束時，手機上還是原本的版本號，往下拉才更新；預覽還沒來時再問一次 `card-page` 和 `card-image` |
| `App/Counts.swift` | 使用統計：過卡裝置編號（換的規則在核心）、一次過卡的嘗試、`CardProofFlow.Stop` 對到表上的原因（見「PIN、憑證、簽章在哪裡」的使用統計那一點） |
| `App/Reminder.swift` | 過卡提醒：下次提醒的日子怎麼算（間隔是整數週，落在同一個星期幾；選日期；一週後再提醒；每次過卡完成重排），和手機上存的四樣（開關、間隔、時刻、下次提醒的日子，存在偏好設定，關掉就一起刪掉，只留「問過了」的記號；ADR-0016「app 在手機上留下什麼」） |
| `App/ReminderScreens.swift`、`App/ReminderPages.swift`、`App/ReminderViews.swift` | 提醒的畫面：日子和時刻的寫法、選間隔和時刻、設定、從通知點進來的主畫面上面那一段（句子從 `design/copy/app.json` 讀）；兩個畫面的按鈕要做的事；系統的通知（`UNUserNotificationCenter`，通知上有「一週後再提醒我」）。通知的權限在持卡人於選間隔和時刻那一頁按「開啟提醒」時才要（主畫面的「提醒我更新」和詢問的區塊都先到那一頁，關掉提醒也在那一頁）；系統不允許時什麼都不存，留在那一頁說明。點通知打開主畫面；正在過卡（可能有 PIN 在記憶體裡）時不丟掉，主畫面上面那一段等回到主畫面才出現，過完卡就不再出現。app 開著的時候通知照樣跳出來 |
| `App/Feedback.swift`、`App/FeedbackView.swift` | 意見回饋（[#619](https://github.com/iamreal-tw/iamreal/issues/619)，`design/copy/app.md`「意見回饋」，ADR-0041）：表單、截圖在手機上重新編碼、送到 `POST /api/v1/feedback`（`docs/api/feedback.md`）。見下面「意見回饋」 |
| `App/Keyboard.swift` | 有輸入框的畫面收起鍵盤的方式（現在是意見回饋）：往下拖畫面把鍵盤拉下來（`scrollDismissesKeyboard`，iOS 16 起），點輸入框以外的地方收起（視窗上的點按，不吃掉按鈕的點按；輸入框四周 16 點內、系統畫在畫面上的選單和面板不算） |
| `App/AppEnvironment.swift` | 這個 build 連哪個網站、簽哪一份證明紀錄的場合字串，是三種 app 的哪一種，正式 app 在 App Store 的頁面。建置時寫死 |
| `App/BundledFile.swift` | 包進 app 的檔案 |
| `App/IamrealApp.swift` | app 的進入點：用上面那些組出這個 build 的過卡 |
| `App/Bridge.h` | Swift 看得到的 C：只有 `device-core/include/iamreal_device_core.h` |
| `App/Assets.xcassets` | app 的圖示：記號放在白底上（[#490](https://github.com/iamreal-tw/iamreal/issues/490)），和 Android 的相同。1024×1024、沒有透明度（App Store Connect 不收有透明度的圖示，也不收沒有圖示的 build），由 `android/test/AppIcon.java` 照 Android 的圖示畫出來（`android/README.md`「圖示」），不要手改 |
| `Config/Shared.xcconfig`、`Config/Test.xcconfig` | 最低的 iOS 版本、只做 iPhone、連結哪一份核心；三種 app 的識別碼和測試網站的環境 |
| `Config/Info.plist`、`Config/IamrealApp.entitlements`、`Config/IamrealAppDev.entitlements` | 讀卡要的宣告（「讀卡的宣告」）和 app 網域（「app 網域」）。`Info.plist` 的其他項目照專案檔的設定產生，和這個檔合在一起；entitlement 檔正式 app 和測試 app 用第一個，開發用 build 用第二個 |
| `IamrealApp.xcodeproj` | 手寫的 Xcode 專案，兩個 target：`IamrealApp`、`IamrealAppTests`。`App/`、`Tests/` 是跟著資料夾走的群組，加檔案不用改專案檔 |
| `build-core.sh` | 編 `device-core/` 給 iOS 用，並下載、核對 Barretenberg 的靜態函式庫和參數檔 |
| `check-app.sh`、`check-app-test.sh` | 建置時的檢查，和它自己的測試 |
| `archive.sh`、`check-archive.sh`、`check-archive-test.sh`、`ExportOptions.plist` | 上傳到 TestFlight 的 archive、對它的檢查和檢查的測試、簽章和上傳的設定（「上傳到 TestFlight」） |
| `Tests/` | 在模擬器上跑的測試，包含假卡片（`Tests/FakeCard.swift`） |

### 換卡面的許可

送出成功時，後端給一份換卡面的許可和它的到期時刻（`face_permit`、`face_permit_expires`，`docs/api/card-proof.md`）。app 不讀許可的內容，把它和到期時刻跟島民證明公開的內容存在一起（ADR-0016「app 在手機上留下什麼」；#900、#902），之後從主畫面的「換一張卡面」選一張、按「換成這一張」就換好，不用卡片和 PIN 碼。

- **存在哪裡**：`KeptProof.facePermit`（`App/KeptProof.swift`），和島民證明公開的內容在同一個檔 `kept-proof.json`（Application Support）。這個檔設了 `isExcludedFromBackup`，不進 iCloud 和電腦的備份；不在 iCloud 的容器裡，也不放鑰匙圈，所以不會同步到別台裝置；寫入時設 `completeFileProtectionUntilFirstUserAuthentication`，手機開機後第一次解鎖之前讀不到。只存一份；app 不存匿名編號，用存著的許可換卡面時，請求只有許可和卡面的代號（`App/Faces.swift` 的 `chooseFace`）
- **什麼時候刪**：再做完一次流程（換成新的；回應沒有到期時刻或沒有許可時就沒有）、停用島民證明、設定裡讓手機忘記這張島民證明、往下拉時後端說沒有這一張、到期時刻過了（照手機的時鐘；到期之後下一次打開卡面頁時刪，`KeptProofs.permit(at:)`）、拿它換卡面而後端不收（`permit_unknown`，或只帶許可的請求被回 `malformed`；`KeptProofs.dropPermit`）。後端回 `permit_expired` 而手機的時鐘還沒到到期時刻時不刪：那是政治類的卡面（每次都要卡片在場）或時鐘慢了，這一頁改成「更新島民證明後換上」
- **沒有設簽許可密鑰的網站**：許可是 30 分鐘的那一種，到期時刻也照後端給的存；它只能和匿名編號一起送，所以從主畫面用它換卡面時後端回 `malformed`，app 把它刪掉，卡面頁改成「更新島民證明後換上」。回應沒有到期時刻時，許可不存，只放在記憶體，當成從收到起 30 分鐘內有效
- **不進 log、crash 報告、使用統計和意見回饋**：app 不寫任何 log，沒有回報 crash 的套件，也沒有用 MetricKit；使用統計（`App/Counts.swift`）和意見回饋（`App/Feedback.swift`、`App/FeedbackView.swift`）的程式沒有碰許可；許可不顯示在任何畫面上，所以截圖裡也沒有。`Tests/BuildTests.swift` 檢查 `App/` 的原始碼沒有寫 log 的呼叫、這三個檔沒有出現 permit；`Tests/HomeTests.swift` 檢查 `KeptProof.Permit` 和帶著它的 `KeptProof` 轉成文字（`description`、`dump`）時沒有許可的內容，也檢查存檔的鍵和排除備份的記號；檔案保護等級在模擬器上讀不到，那一項只在實機上檢查。要自己查，在 `App/` 搜尋 `permit`，碰到它的只有 `CardProofFlow.swift`（讀回應）、`KeptProof.swift`（存）、`Faces.swift`（送）、`FaceChoosing.swift` 和 `CardProofModel.swift`（接起來）；`FaceScreens.swift` 只有「有沒有許可」的真假值，`Screen.swift` 只在註解裡提到
- **拿到解鎖手機的人**能用它換這張島民證明的卡面，直到許可到期或持卡人再過一次卡；改不了帳號和日期。許可被複製走時，讓手機忘記沒有用，要再過一次卡（ADR-0016）

### PIN、憑證、簽章在哪裡

要檢查它們有沒有離開手機，看這幾個檔就夠：

- **PIN**：從畫面的欄位（`CardProofView` 的 `SecureField`，值在 `CardProofModel.pinText`）進 `PIN`（按簽署畫面的「感應卡片，……」時，`CardProofModel.toRead`），同時交給 `CardProofFlow`。卡片簽好的那一刻欄位清空。`PIN` 先保留：確定不用再感應（到了「確認」）時蓋成零，要多感應一次時留到那一次送出之後。PIN 沒有計時（#947）；取消、停下來、卡片回 PIN 不正確、安全通道建立不起來、憑證沒有通過檢查、送 PIN 時卡片離開而卡片還沒有接受過這個 PIN、卡片回了不認得的答案、離開 app 或鎖上手機、簽章滿 5 分鐘時蓋成零。感應沒有做完而 PIN 可以再用時（沒有感應到、卡片離開、換了卡、在面板上按取消），留著等下一次感應。規則是**欄位裡是什麼就送什麼**：感應停下來時按「上一步」，PIN 在欄位裡，可以改、可以刪掉；改過的是另一個 `PIN` 物件，刪掉就沒有 PIN，按下按鈕後不會開始感應。多感應的一次在輸入 PIN 的畫面按（`CardProofModel.confirmCard`）：欄位可以改時，送給卡片的是按下感應的按鈕那一刻欄位裡的字；欄位不能改時（`Screen.takesPIN`），「再感應一次」送的是為這一次感應留著的那一個，感應途中進到欄位的字不算 PIN。卡片有沒有接受過，記在那一個 `PIN` 物件上；再輸入一次就是另一個物件，app 當作卡片沒有接受過。離開 app 時，`CardProofFlow.forgetPIN` 清除 PIN，並中斷正在進行的感應。面板還在等卡片、或正在讀憑證時，貼上來的卡片收不到 PIN（`CardProofFlow.mayBeSent`，在把 PIN 複製給這一次感應之前檢查，檢查和複製之間不等任何東西）；複製之後，`GpkiCard` 送每一道指令之前都看感應中斷了沒有，送 PIN 的那一道也是，檢查和送出之間不等任何東西。複製的那一份在加密成那一道指令之後、送出之前就蓋成零；沒有走到那裡就停下來時，感應結束時蓋成零。收 PIN 的對外介面只有 `CardConnection` 的 `sign` 和 `signTwo`：`GpkiCard` 把它補成 VERIFY 的資料（`CardChannel.pinBlock`），只在安全通道建立之後、加密著送給卡片；安全通道建立不起來（`CardFailure.channel`）、是第一代的卡片（`CardFailure.firstGeneration`）時不送。PIN 的長度或字元沒有卡片收（6 到 10 個可列印的 ASCII 字元以外，`CardChannel.cardTakes`）時，按下按鈕後不會開始感應，app 清除 PIN，請持卡人再輸入一次。`Backend`、`DeviceCore` 沒有任何函式收 PIN
- **送 PIN 的感應**：`CardProofFlow.withPIN` 每一次都先讀憑證，通過了才把 PIN 交給卡片。第一次感應時，核心檢查這張卡片的憑證（`CardProofFlow.checkCard`，在手機上做，不用網路），沒有通過的卡片收不到 PIN；每重做一次就重新檢查一次。卡片已經接受過這個 PIN，或是多感應的一次時，之前的那一張憑證要在裡面，不在就是 `CardFailure.otherCard`，PIN 沒有送。持卡人在面板等卡片時離開這一次過卡，卡片也收不到 PIN
- **憑證和簽章**：選定的憑證和兩個簽章從感應起留在 `CardProofFlow`。取得、改帳號、停用等持卡人按下「確認」的按鈕才算證明；更新和換卡面查到現況後直接算。證明算完、取消、停下來（廢止清冊的檢查沒有通過也是）、簽完滿 5 分鐘還沒按確認、更新和換卡面在送出之前離開 app、查到今天已經到了一天的上限時蓋成零；核心自己的那一份跟著 session 蓋掉
- **姓名**：核心檢查憑證後回傳遮掉中間的姓名（`masked_name`），app 沒有拿到完整的姓名。它寫在兩個地方：第一次取得的第 1 步讀完卡片之後，和卡片回 PIN 不正確之後，主畫面最上面那一段的第二行
- **憑證的到期日**：`CardProofFlow` 把選定的憑證的 `not_after` 交給送出之後的畫面（`CardProofFlow.Done.notAfter`），用來和下次提醒的日子比較（`Reminders.certificateEnds`）：憑證比下次提醒早到期時，主畫面和「選間隔和時刻」那一頁會顯示到期日；到期日只保存在記憶體裡，關掉 app 就不再保留，不存進手機，通知也不提
- **不寫磁碟**：過卡做到一半的狀態只在 `CardProofModel` 和 `CardProofFlow` 的記憶體裡，沒有用系統保存畫面狀態的任何機制，app 被系統結束，就從主畫面重新開始。`Tests/BuildTests.swift` 檢查 `App/` 的原始碼沒有寫檔、偏好設定、鑰匙圈、狀態保存的呼叫，例外只有 `CRLNumbers.swift` 的清冊編號、`Reminder.swift` 的提醒的四樣和「問過了」的記號、`Counts.swift` 的過卡裝置編號、`KeptProof.swift` 的島民證明公開的內容和換卡面的許可（排除備份的檔案），和持卡人按「複製連結」時的剪貼簿
- **使用統計**（`App/Counts.swift`，`spec/counts.md`；ADR-0032、ADR-0039，#434）：過卡到了表上的哪一步、停下來或要再試一次的原因代碼、感應中途卡片離開（第幾次感應）、送出被擋後再送同一筆、下載清冊、建樹、算證明花了多久的分級（時鐘往回調時不送）。一筆一個請求（`Backend.count`），不等回應、送不出去不重送，過卡照常。每一筆帶 `client`（`ios`）、嘗試編號（一次過卡一個，只在記憶體裡）、過卡裝置編號（`UserDefaults`，台灣的日期起算 31 天後換新的，舊的不留，規則在核心的 `idc_count_device_id`）、系統版本（`UIDevice.current.systemVersion`）、app 版本（`CFBundleShortVersionString`）、手機型號（`utsname` 的 machine，例如 `iPhone15,2`；不是 `UIDevice.name` 那個持卡人取的名字）；版本和型號不合格式的整個不送。內文由核心照步驟表組（`idc_count`）。原因是 `Counts.reason(of:)` 從 `CardProofFlow.Stop` 選的，不帶任何文字、帳號、匿名編號、卡片上的值。`CardProofFlow` 停下來（`fail`）的送 stop、讓那一步再做一次的送 retry；設定、最低版本、開始時被擋這幾種在建立流程之前，由 `CardProofModel` 送；`open` 在主畫面出現時送。持卡人取消、呼叫的順序不對被拒絕都不送。完成之後，在流程裡的「放到 Threads 個人檔案」按「複製連結」，會送出 `done_copy_link`，按一次送一筆，帶完成的那一次過卡的嘗試編號（`Counts.Attempt.afterDone`）：統計的是按了按鈕，不是真的貼上。主畫面的分享，和從主畫面打開的「放到 Threads 個人檔案」上的「複製連結」，不屬於任何一次過卡，都不送（`done_share_threads` 只有之前的版本送，`spec/counts.md`）。嘗試編號留到回到主畫面，還沒完成時（一天的上限，第 4 步的「重新放上連結」）按「複製連結」不送。送出一筆的內文最前面加上過卡裝置編號（`CardProofFlow.withDeviceID`）。不用 IDFA、`identifierForVendor`、推播權杖，不連結 `AdSupport`，沒有第三方的分析（#94）

- **意見回饋**（`App/Feedback.swift`）：設定頁的「提供回饋」和過卡出錯畫面的「回報問題」（`design/copy/card-proof.md`「後端回錯誤時」的 app 段；`Screens.report`）打開 app 裡的表單。送的是內文、填了的 email、截圖，和使用統計同一份裝置欄位（`client`、`app_version`、`os_version`、`model`），加上使用統計不帶的 build 號碼（`app_build`，`CFBundleVersion`；`docs/api/feedback.md`「A build number」），格式不合的那一欄不送；不帶過卡裝置編號、嘗試編號。請求編號只在從出錯畫面打開時寫在內文的第一行，看得到、刪得掉。截圖用系統的照片選擇器選（不用相簿的權限），只收 PNG 和 JPEG；選好就用 ImageIO 照 EXIF 的方向重畫在新的畫布上、長邊縮到 2,000 像素、存成 PNG 或 JPEG（存不進 1 MiB 就降品質、再縮小，和網頁 `worker/feedback/form.js` 同一套），再拿掉編碼器自己寫的中繼資料（JPEG 的 APP1 等、PNG 的 `eXIf`、文字），所以拍攝地點、相機都不會送出。表單離開就丟掉，不寫進手機
- **app 不擋截圖**：整個 app 都沒有擋截圖或錄影（回饋要附的就是截圖）

已知的限制：`SecureField` 交出來的是 Swift 的 `String`，欄位清空之後它在記憶體裡的那一份 app 蓋不到；`PIN` 自己的位元組會蓋成零。

### 還沒有的

- 在面板上按「取消」和卡片中途離開，系統告訴 app 的先後沒有文件：卡片接上之後按「取消」，系統讓指令失敗比告訴 app「取消了」早到時，app 會當成卡片中途離開（畫面寫再感應一次），不是取消。要真手機才看得出來
- 第一代的卡片：`GpkiCard` 認得出來（選不到第二代的應用程式、選得到主檔案），但只有在卡片有 `Config/Info.plist` 那三個應用程式之一時，系統才會把卡片交給 app。第一代的卡片有沒有，手上沒有卡片能試；沒有的話持卡人看到的是面板一直等、最後「沒有感應到卡片」
- 送不出去之後的再送：後端沒有回應、或說人太多（`429`、`503` `busy`）時同一筆可以再送一次；網頁版在後端回其他 5xx 時也可以再送，再送被回「題目用過了」時會查現況確認那一筆是不是已經記下，這裡還沒有
- 文字沒有對應句子的兩種情況，畫面只顯示代碼，和網頁版相同（`web/src/ui/messages.ts`）：核心回了 app 不認得的憑證原因代碼、app 自己把步驟的順序叫錯（`state`）。兩種都是程式的錯，不是持卡人會遇到的情況；要不要有一句話留給 #172
- 清冊的索引或檔案下載不到時，畫面一律寫「現在拿不到可用的內政部廢止清冊……（代碼 `crl_unavailable`）」，不分是連不上還是 HTTP 的錯誤：`spec/device-checks.md` 把兩種都歸在 `crl_unavailable`，網頁版也一樣
- `design/copy/card-proof.md` 標了「app 的寫法還沒有定」的句子，先用網頁的那一句：讀卡時的其他錯誤、讀到兩張都通過檢查的憑證、檔案的內容和預期的不同、算不出證明、後端列了而 app 不認得的平台那一列、讀不出後端回報每個帳號記成什麼時的那一句

主畫面上 app 的名稱，正式 app 是「島民證明 封測」，測試 app 是「島民證明 測試」，開發用 build 是「島民證明 dev」（`design/copy/app.md`，第一版，Android 相同）；正式的名稱在商店頁的那張票定（[#154](https://github.com/iamreal-tw/iamreal/issues/154)）。除了啟動畫面，每個畫面最上面都有「測試網站」的標示（`design/copy/app.md`「測試網站的標示」）。

## 環境在建置時寫死

iPhone 有三種 app（ADR-0040），識別碼不同，可以同時裝在一支 iPhone 上。專案的三個組態各做一種：

| | 正式 app | 測試 app | 開發用 build |
|---|---|---|---|
| 組態 | Release | TestApp | Debug |
| 識別碼 | `tw.iamreal.app` | `tw.iamreal.app.test` | `tw.iamreal.app.dev` |
| 圖示下面的名稱（`design/copy/app.md`） | 島民證明 封測 | 島民證明 測試 | 島民證明 dev |
| 連哪裡 | 上線前：`https://test.iamreal.tw`、`https://test-data.iamreal.tw`（ADR-0028）。上線起：正式網站 | 測試網站，上線後也是 | 測試網站，上線後也是 |
| app 網域（「app 網域」） | 上線前：`test-app.iamreal.tw`。上線起：`app.iamreal.tw` | `test-app.iamreal.tw`，上線後也是 | 沒有 |
| 卡片簽的場合字串 | 上線前：`iamreal-test:public:0`（核心的 `IDC_PROOF_LOG_TEST`） | `iamreal-test:public:0`，上線後也是 | `iamreal-test:public:0`，上線後也是 |
| build 號碼 | 1 到 999,999：`upload-ios.yml` 的執行編號 | 1,000,000 到 1,999,999：`upload-ios-test.yml` 的執行編號加 1,000,000 | 固定 2,000,000 |
| 怎麼裝 | TestFlight，上線起也從 App Store（從 GitHub Actions 上傳：「上傳到 TestFlight」） | TestFlight，永遠不上 App Store；上線前只給維護者（ADR-0040） | 用線裝（「怎麼用線裝到手機」） |
| 「到 App Store 更新」的按鈕 | 有 | 沒有 | 沒有 |

三個組態都以 `Config/Test.xcconfig` 為底：這個檔照組態定識別碼，並定一個編譯條件 `IAMREAL_ENV_TEST`；`App/AppEnvironment.swift` 照編譯條件給網址和哪一份證明紀錄，沒有條件就編不過。是哪一種 app 也由編譯條件定：Debug 有 `DEBUG`，TestApp 有 `IAMREAL_TEST_APP`（`AppEnvironment.app`）。名稱和專案檔裡的 build 號碼照組態寫在專案檔（`INFOPLIST_KEY_CFBundleDisplayName`、`CURRENT_PROJECT_VERSION`）。app 裡沒有切換環境的設定，後端也不能叫 app 換環境。上線那天用一個 PR 讓 Release 改用正式網站的設定檔；TestApp 和 Debug 留在 `Config/Test.xcconfig`，那個 PR 不碰它們。正式網站的設定現在還沒有。

## 最低的 iOS 版本：15.0；只做 iPhone

最低版本取兩個要求裡較高的（[#98](https://github.com/iamreal-tw/iamreal/issues/98) 第 3 點），不往上加：

- **Barretenberg 預先編好的 iOS 函式庫：15.0。** 讀它的 `LC_BUILD_VERSION`：

  ```
  xcrun otool -l "$(../device-core/fetch-barretenberg.sh arm64-ios)/libbb-external.a" | grep -A4 LC_BUILD_VERSION | grep minos | sort -u
  ```

  2026-11-20 讀 `v6.0.0` 的 `arm64-ios` 和 `arm64-ios-sim`，每一個目的檔都是 `minos 15.0`。
- **用 NFC 讀 ISO 7816 的卡片：13.0**（[#85](https://github.com/iamreal-tw/iamreal/issues/85)）。

這個數字寫在 `Config/Shared.xcconfig` 的 `IPHONEOS_DEPLOYMENT_TARGET`，`build-core.sh` 編 Rust 時讀同一行。這台開發用的電腦上只有 iOS 18.3 和 26.0 的模擬器，15.0 的手機或模擬器上還沒有跑過。

只做 iPhone：`TARGETED_DEVICE_FAMILY = 1`（沒有 iPad 的介面），也不給 Mac 和 Vision Pro 當 iPhone app 裝（`SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD`、`SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD` 都是 `NO`）。iPad 仍然能用相容模式裝 iPhone 的 app；要讓 iPad 裝不了，`Config/Info.plist` 的 `UIRequiredDeviceCapabilities` 要求 `nfc`（#174），沒有 NFC 的 iPhone 也裝不了。模擬器只支援 Apple 晶片的 Mac：Aztec 沒有給 Intel Mac 的 iOS 模擬器用的函式庫。

## 讀卡的宣告

- `Config/IamrealApp.entitlements`（正式 app、測試 app）和 `Config/IamrealAppDev.entitlements`（開發用 build）：`com.apple.developer.nfc.readersession.formats` 只有 `TAG`（[#85](https://github.com/iamreal-tw/iamreal/issues/85)）。app 的識別碼要在開發者帳號裡開了 NFC Tag Reading，簽出來的 app 才有這一項。兩個檔只差在 app 網域（下一節）
- `Config/Info.plist`：
  - `NFCReaderUsageDescription`：`design/copy/app.md`「讀卡的用途說明（iOS）」那一句
  - `com.apple.developer.nfc.readersession.iso7816.select-identifiers`：`spec/card-channel.md` 的三個應用程式，簽章的那一個排第一。系統照這個順序 SELECT，選到一個就把卡片交給 app；app 之後用名稱 SELECT 的只能是這三個（#85）。卡片管理員的兩個在 iPhone 上選得到（[#89](https://github.com/iamreal-tw/iamreal/issues/89)）
  - `UIRequiredDeviceCapabilities`：`nfc`
- `Tests/BuildTests.swift` 對 app 的 `Info.plist` 檢查這三項。entitlement 由 `check-app.sh` 檢查：組態用的那個檔，和模擬器的 build 放在執行檔裡的那一份（`__TEXT,__entitlements`）。用線裝到手機的 build 由 Xcode 簽章時放進去；上傳的 build 見「合併後才驗得到的」

## app 網域

正式 app 和測試 app 的 entitlement 有 `com.apple.developer.associated-domains`，只有一項 `applinks:test-app.iamreal.tw`：在 iPhone 上打開測試網站的 app 網域的任何網址（Universal Links），裝了 app 就打開 app（[#527](https://github.com/iamreal-tw/iamreal/issues/527)、[#532](https://github.com/iamreal-tw/iamreal/issues/532)）。app 網域跟著 app 連的網站（ADR-0040「app 網域跟著連的網站」）：上線前兩個 app 都連測試網站，所以都認它；網站那一邊，`test-app.iamreal.tw/.well-known/apple-app-site-association` 列出這兩個 app（`worker/`）。開發用 build 不認任何 app 網域：它的 App ID 沒有開 Associated Domains，用線裝的人也不用改網站的檔。

- **app 不讀網址。** 從連結打開和從主畫面打開完全相同：`App/` 沒有任何收網址的地方（`onOpenURL`、`onContinueUserActivity`、`NSUserActivity`、app 或 scene 的 delegate），`Info.plist` 也不註冊自己的網址前綴（`CFBundleURLTypes`），`check-app.sh` 擋下這些名稱（[#92](https://github.com/iamreal-tw/iamreal/issues/92)）。所以別人的連結塞不進帳號或任何東西。app 只有一個畫面（`WindowGroup`），系統把它叫到前面：過卡做到一半時被連結打開，畫面停在原本那一步，不重來
- **檢查。** `check-app.sh` 核對專案檔給每個組態的 entitlement 檔（`CODE_SIGN_ENTITLEMENTS`；Xcode 建置時交給它的也要是那一個）和檔的內容：正式 app、測試 app 是 `Config/IamrealApp.entitlements`，有 `TAG` 和 `applinks:test-app.iamreal.tw` 這兩項、沒有別的；開發用 build 是 `Config/IamrealAppDev.entitlements`，只有 `TAG`。app 帶著 entitlement 的時候（模擬器的 build 在執行檔裡、簽過章的 app 在簽章裡）也核對 app 帶的那一份。上傳的工作流程用同一個檔簽 ad hoc 的章，簽好之後再核對一次（「上傳到 TestFlight」）
- **App ID 和描述檔。** 兩個 App ID 都開了 Associated Domains，App Store 描述檔照著重發（[#529](https://github.com/iamreal-tw/iamreal/issues/529)）。重發的兩份 App Store 描述檔，`com.apple.developer.associated-domains` 是 `*`（#529 用 `security cms -D` 看過），app 實際宣告哪個網域由 entitlement 檔決定
- **還沒在手機上確認的**（#527 的實機驗收）：相機掃 QR code、Safari 和 Threads 內建的瀏覽器裡按按鈕會不會打開 app；過卡做到一半時被連結打開是不是停在原本那一步；正式 app 和測試 app 裝在同一支 iPhone 上時開哪一個（#527 列為要實機測的）；Apple 的 CDN 抓不抓得到檔（`https://app-site-association.cdn-apple.com/a/v1/test-app.iamreal.tw`）
- **上線那天**（ADR-0040 Consequences）：正式 app 改用一個自己的 entitlement 檔，`applinks:app.iamreal.tw`，專案檔 Release 的 `CODE_SIGN_ENTITLEMENTS` 指向它，`upload-ios.yml` 簽 ad hoc 的章和核對的那兩步跟著改，`check-app.sh` 給 Release 新的網域和檔名；正式 app 不畫畫面最上面「測試網站」的標示（`App/ReminderViews.swift` 的 `AppHeader` 現在一律畫，`design/copy/app.md`「測試網站的標示」）；測試 app 和開發用 build 照舊。網站那一邊，`test-app.iamreal.tw` 的檔拿掉正式 app，`app.iamreal.tw` 的檔列正式 app

一次感應裡做的事（`App/NFCCard.swift`、`App/GpkiCard.swift`）：

| 感應 | 指令 |
|---|---|
| 第一次取得的第 1 步「感應卡片」，換了新卡也是 | 只讀憑證，不用 PIN，不建安全通道，卡片不簽章：選第二代的應用程式；讀 DF 5030 底下的 CDF，照它寫的路徑讀每一張憑證。拿開卡片之後核心檢查憑證和清冊 |
| 簽署的那一次 | 選第二代的應用程式（選不到、選得到主檔案的是第一代的卡片，停下）；讀 DF 5030 底下的 CDF，照它寫的路徑讀每一張憑證；核心檢查憑證，沒有通過就停在這裡；讀 PrKDF 找簽章的金鑰；選卡片管理員讀金鑰資訊、選安全網域讀卡片識別碼、算出這張卡片的靜態金鑰；INITIALIZE UPDATE、核對卡片的驗證碼、EXTERNAL AUTHENTICATE；之後每一道指令都在安全通道裡：VERIFY（PIN），接著場合字串和宣告碼各自選金鑰檔、送要簽的區塊兩半、讀回簽章 |
| 多感應的一次（要簽另一份清單才有） | 和上一列相同，憑證改成和簽過的那一張比對，只簽宣告碼 |

簽署的那一次用 `GpkiCard` 的 `signTwo`（`spec/card-channel.md` 的 `sign_two`），在一次連線裡簽兩段：

- 安全通道建立之後先送兩道加密的「選擇檔案」指令，卡片接受了才送 VERIFY；VERIFY 只送一次
- 兩段都簽好才回傳簽章。卡片在簽第二段時離開或拒絕（例如要求再驗一次 PIN），這一次感應失敗：第一段的簽章不回傳，PIN 不重送
- 一次連線只送一次 PIN：送過之後再呼叫 `sign` 或 `signTwo`，什麼都不送
- 要先在同一次連線讀過憑證；沒讀完就什麼都不送

送 PIN 的那一道指令（VERIFY）只送一次，`sign` 和 `signTwo` 都一樣：卡片回「長度不對」（`6Cxx`）或「還有資料」（`61xx`）時不照別的指令那樣重送或接著讀。

卡片接上之後大約 20 秒系統就結束連線（#89），所以一次感應裡不等人、不等網路：題目在感應之前拿好，檢查憑證在手機上算，清冊、查現況、算證明都在拿開卡片之後。#89 量過：從卡片接上到簽完兩次是 1.6 秒。

## 包進 app 的檔案

app 算證明要的檔案都在安裝檔裡，執行時不下載（ADR-0035）：

| app 裡的檔名 | 來源 |
|---|---|
| `card_proof_rs2048.json`、`card_proof_rs4096.json` | `web/circuits/`（版控裡的檔，和網頁版同一份） |
| `card_proof_rs2048.vk`、`card_proof_rs4096.vk` | `verifier/vk/`（後端和獨立驗證的人用的那兩把） |
| `bn254_g1_compressed_2p18.dat`、`bn254_g2.dat` | 參數檔。`device-core/fetch-crs.sh` 下載，核對 `device-core/crs.sha256`，和網頁版的 `web/scripts/fetch-crs.mjs` 是同樣的兩個檔 |
| `card-proof.json` | `design/copy/card-proof.json`：畫面上的每一句話 |
| `app.json` | `design/copy/app.json`：只在 app 上、不屬於過卡的字 |
| `GenRyuMin2TW-B.otf` | `design/fonts/GenRyuMin2TW-B.otf`：標題用的源流明體 TW 的子集 |
| `hang.json` | `design/motion/hang.json`：掛上去的示範的時間表，和網頁、Android 讀的是同一個檔，app 沒有另外抄一份 |
| `sense.json` | `design/motion/sense.json`：感應位置的示範的時間表（app 用其中 iPhone 的那一組） |
| `proof-og-image.png` | `design/screens/proof-og-image.png`：島民證明頁的連結預覽圖的例子，主畫面介紹的圖裡的那張卡。Xcode 打包時會重新壓縮 PNG，所以 `check-app.sh` 不逐位元組核對它，`Tests/BuildTests.swift` 改核對兩邊解開的像素 |
| `PrivacyInfo.xcprivacy` | `App/PrivacyInfo.xcprivacy`：privacy manifest（下面「privacy manifest」） |

Xcode 專案直接引用這些位置，不另存一份。核心在用之前還會自己核對電路檔、驗證金鑰、參數檔的 SHA-256（`idc_session_check_artifacts`，算證明時再核對一次）。

## 怎麼單獨建置和測試

需要 Apple 晶片的 Mac、Xcode 27.2、rustup、`curl`。不需要手機、卡片、後端、Node、Go。

```
cd ios
(cd ../device-core && rustup target add aarch64-apple-ios-sim)   # 第一次；在 device-core/ 裡跑，裝到 rust-toolchain.toml 的那一版
./build-core.sh simulator
xcodebuild test -project IamrealApp.xcodeproj -scheme IamrealApp \
  -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath build
./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app
```

- `build-core.sh simulator` 編兩份函式庫：app 的，和測試用的（見下面「模擬器的函式庫認測試金鑰」）；`build-core.sh device` 只編 app 的
- `build-core.sh` 先下載 Barretenberg 的靜態函式庫（`device-core/fetch-barretenberg.sh`）和參數檔（`device-core/fetch-crs.sh`），兩者都核對 SHA-256 才用，再用 `cargo build --locked --release` 編出 `device-core/target/<target>/release/libiamreal_device_core.a`。Xcode 專案連結的就是那個位置的檔，所以改了 `device-core/` 要重跑它。它不放進 Xcode 的建置階段：下載不該發生在 Xcode 的建置裡，Xcode 給建置階段的環境變數（`SDKROOT` 等）也是給 iOS 的，不是給 cargo 在 Mac 上跑的建置腳本的。
- `xcodebuild test` 建置 app、跑 `check-app.sh`、在模擬器上跑 `Tests/`。
- 拉取請求的檢查（`.github/workflows/checks-ios.yml`）跑的就是上面的指令（它先 `rustup toolchain install` 裝 `rust-toolchain.toml` 的那一版），再用 `-configuration Release build` 建一次，最後照上傳的做法做正式 app 和測試 app 給手機的 archive、跑 `check-archive-test.sh`（「上傳到 TestFlight」）。測試在一台機器上跑，其他的同時在另一台，兩邊都通過才算通過；它只在改到 `ios/`、`device-core/`、它讀的檔（`.github/README.md` 列出來）或那個工作流程檔時跑。runner、Xcode、模擬器的來源在 `.github/README.md`。

要在模擬器上看畫面：用 Xcode 打開 `IamrealApp.xcodeproj` 按執行，或 `xcrun simctl install booted build/Build/Products/Debug-iphonesimulator/IamrealApp.app` 再 `xcrun simctl launch booted tw.iamreal.app.dev`。

### 用假卡片過卡

上面的 `xcodebuild test` 沒有後端，`CardProofTests` 的測試會跳過。要跑它們，由 `web/test/app-backend.ts` 起本機的 Worker 再跑同一道指令（另外需要 Node、pnpm、Go 和 `bb` 6.0.0；在程式庫根目錄先 `pnpm install --frozen-lockfile`）：

```
cd web
IAMREAL_BB=<bb 的路徑> node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw -- \
  xcodebuild test -project ../ios/IamrealApp.xcodeproj -scheme IamrealApp \
  -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath ../ios/build
```

兩份過卡測試要同時跑時（各在自己的工作樹），各用一台模擬器：兩份都用 `name=iPhone 17` 指定時，會在同一台模擬器上安裝和執行 app，互相干擾。另外建一台，用它的識別碼指定：

```
xcrun simctl create iamreal-iPhone17-2 "iPhone 17"     # 印出識別碼；只要建一次
xcrun simctl list devices | grep iamreal-iPhone17-2   # 之後用這個查
```

在上面的指令裡，把 `-destination` 換成 `"id=<識別碼>"`。後端的埠由系統分配，`backend.json` 和 `-derivedDataPath` 都在各自的工作樹裡，兩份不共用埠和輸出的目錄。上面沒有後端的 `xcodebuild test` 也一樣用 `id=` 指定。

那個腳本做的事：產生測試的發證金鑰和一張假卡片，起 Worker 的測試建置（`worker/test/harness.ts`）和假的內政部，鏡像清冊，把位址、假卡片的憑證和金鑰寫到 `web/test-output/app/backend.json`，跑後面的指令；指令成功之後讓 Worker 公布證明紀錄，用 Go 的 `iamreal-verify`（`-tags iamrealtest`，原生的 `bb` 獨立驗證每一份證明）獨立驗證，並比對證明紀錄裡每一筆在 Threads 的種類是第一個參數寫的那幾種。腳本也上架兩張測試用的卡面（`測試卡面甲`、`測試卡面乙`，各在一個分類）和第二張假卡片（換新卡用，另有一張過期的憑證）。

測試從畫面那一層操作（按畫面上有的按鈕、在欄位打字），「卡片」換成 `Tests/FakeCard.swift`，「後端」是真的 `HTTPBackend` 連本機的 Worker，核心、證明都是真的：

- 每一條路各走一次。主要的畫面和預期的逐句相同；每一個畫面的每一句都在 `design/copy/` 的 `card-proof.md`、`app.md` 或 `home.md` 裡；每一步寫的步數照「來意和步數」。設定的三行由測試直接開始那個來意，按下去送出哪個來意在 `ScreensTests` 測。證明紀錄是 first、refresh、refresh、refresh、switch、first、withdraw，照時間是：
  - 第一天：在主畫面按「取得我的島民證明」，經過六個畫面（感應卡片、填帳號、簽署、確認公開、選一張卡面、放到 Threads 個人檔案），按「完成」之後回到有島民證明的主畫面，標題是「你的島民證明完成了」
  - 同一天，手機沒有記著島民證明（換一份空的儲存）、但卡片已經有帳號：填另一個帳號，和卡片的現況對不上，「你的 Threads 帳號」有三個選擇，按「更新島民證明」，再感應一次，到「確認公開」；回到主畫面時手機已經記住這一張。接著從卡面頁換卡面（下面「選卡面」那一項）
  - 隔天：在主畫面按「更新島民證明」，一個畫面，感應一次，簽完直接公開（下面「更新」那一項）；設定的「把島民證明改到別的 Threads 帳號」，四個畫面，先測試一次填的帳號就是卡片現在的帳號（回到「你的 Threads 帳號」、再感應一次、按「取消」）；換新卡（下面「換了新的自然人憑證」那一項），新的卡片取得它自己的島民證明；設定的「停用 @carol.tw 的島民證明」，共 2 步（這裡在「確認停用」按一次「上一步」，所以之後寫共 3 步），回到主畫面的介紹，最上面說明島民證明已經停用，開始下一次過卡之後，這段說明就不再出現
  - 再隔天：手機還記著島民證明、但卡片已經沒有帳號，這時按「更新島民證明」，什麼都沒有公開，畫面出現填帳號的欄位，第 2 步，共 5 步；填卡片簽過的那個帳號時不用再感應，按「取消」，不送出
- 感應幾次：第一次取得共兩次，第一次不用 PIN，遮過的姓名對了才往下；從主畫面更新、停用各一次；改到別的帳號那一次，卡片在接受 PIN 之後離開，再感應一次。PIN 只輸入一次，查卡片現況的請求送一次，紀錄送一筆；「確認公開」「確認停用」出現時還沒有送出任何紀錄，按下去之後不再感應
- 更新（#1014）：簽署的畫面和文字檔逐句相同，列出會公開的帳號、簽署日期和島民編號的開頭。中途停下來的每一種都沒有送出紀錄：按「取消」、查現況時和算證明時離開 app（主畫面寫這次沒有完成）、卡片接受 PIN 時離開、PIN 不正確、送 PIN 時卡片離開而不確定有沒有收到（要重新輸入）、卡片現在是別的帳號或沒有帳號（到「你的 Threads 帳號」）、感應到另一張卡片
- 換了新的自然人憑證（#1017）：過期的卡片沒有收到 PIN，畫面寫怎麼換新卡；更新和換卡面時感應到從來沒有島民證明的新卡，停在「這是另一張自然人憑證」，放兩分鐘、離開 app 再回來都不會自己送出，滿 5 分鐘就結束；「換一張卡片」回到簽署，PIN 要重新輸入；「用這張卡取得島民證明」到「確認公開」，不用再感應，按「取消」時手機記著的還是原本那一張，按「公開島民證明」送出之後才換成新的；從設定的「我換了新的自然人憑證」走六步。另一張已經有島民證明的卡片，回到它自己的「你的 Threads 帳號」，最上面寫明是另一張，沒有送出
- 「上一步」：欄位空著按「下一步」不往下；簽署的「上一步」回到填帳號的欄位，填的帳號還在，再按一次回到「感應卡片」；「改成別的帳號」的「上一步」回到有三個選擇的畫面；確認的「上一步」進入「你的 Threads 帳號」，照卡片的現況顯示，選卡片簽過的清單不用再感應，選別的要重新輸入 PIN
- 為了簽另一份清單重新輸入 PIN：在面板按取消之後 PIN 在欄位裡，可以改；貼另一張卡之後欄位不能改，那張卡沒有收到 PIN；按「上一步」之後要重新輸入；卡片接受 PIN 之後離開，再感應一次就簽好；送 PIN 時離開而不確定卡片有沒有收到，要重新輸入
- 按「重新輸入 PIN 碼」（第一代的卡片、安全通道建立不起來、卡片本來就鎖著，各一次）：伺服器沒有回應時停在同一個畫面，按鈕還是這一顆；有回應時，填過的帳號還在，PIN 的欄位是空的，接著做得完。查現況時人太多而按「上一步」也是這樣
- 選卡面（#729、#1015）：第一次取得送出後是「選一張卡面」，分類和格子照伺服器回的、先選第一類；在清單上滑到下一類，上面的分類跟著換、卡不變，點分類清單也跟著換；點一張只有預覽，沒有送 `card-face`；後端不收時留在這個畫面，寫原因，卡是原本的；再點一張、按「選這張卡面」，送出一次 `card-face`，後端換好才到「放到 Threads 個人檔案」。之後的主畫面記著選的卡面
- 換卡面（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）：測試的後端有一把編出來的簽許可密鑰，所以許可是三個月的那一種，app 會存下來（「換卡面的許可」）。先讓 app 重開（記著的東西經過存檔再讀回來，換一個新的 model），從主畫面按「換一張卡面」，按鈕是「上一步」「換成這一張」、不問 `card-page`；點一張、按「換成這一張」回到主畫面，`card-face` 只帶許可和卡面，島民證明頁換成那一張，沒有感應卡片；再換一張也一樣。測試把記著的到期時刻改成現在再重開（不調時鐘）：卡面頁是「上一步」「更新島民證明後換上」，記著的許可刪掉了。接著再重開：卡面頁先問 `card-page`，自己的卡面時按鈕不能按，挑一張之後按了到簽署的畫面，最上面寫著換成哪一張，感應一次就公開，自動選挑好的那一張，回到主畫面，記著的換成新的許可；島民證明頁寫著新的卡面，分享的連結帶新的版本號。許可的到期時刻在頁面開著時過了：點一張，頁面換成沒有許可的樣子，不感應卡片、不送 `card-face`；按「上一步」回主畫面，卡面是原本的。最後測試把那一次更新之前的許可放回去（另一支手機過了卡，這支還留著舊的）：點一張、按「換成這一張」，後端不收，畫面換成「更新島民證明後換上」、點的那一張留著當預覽、不寫錯誤，記著的許可刪掉；同一天已經 3 筆，所以寫明天才能換、按鈕不能按
- 主畫面「找附近的戶政事務所」和內政部憑證管理中心的連結交給系統開的網址
- 卡片接受 PIN 之後離開，再感應時換成另一張卡，和多感應的一次換成另一張卡：那張卡沒有收到 PIN，畫面請持卡人換回來，再感應一次就接著做
- 到了「確認」、取消、PIN 不正確之後，記憶體裡沒有 PIN
- 卡片的現況和按的按鈕對不上的每一種情況（取得、更新、換卡面、改到別的帳號、停用，卡片有另一個帳號或沒有帳號）、換帳號的次數用完、卡片在 app 不認得的平台上有帳號：都不送出紀錄，要簽的清單不同時才多感應一次
- 在「確認」按「取消」、滿 5 分鐘還沒按確認：app 清除簽章，不送出紀錄；「確認」剛出現的 0.6 秒內按了不送出；按下之後不再計時
- app 一打開（畫面第一次畫出來）就向後端拿 `config`，主畫面每次打開和回到 app 時再拿一次；開始一次過卡時（「取得我的島民證明」「更新島民證明」、設定的三行、換卡面）拿一次帶開始記號的（`config?start`），這次過卡就用這一份；沒有回應或讀不懂時才再拿一次不帶記號的。題目在背景拿，第一個畫面不等它，感應之前才等
- 停止收過卡（[#394](https://github.com/iamreal-tw/iamreal/issues/394)、[#402](https://github.com/iamreal-tw/iamreal/issues/402)），在新宣告之前：`app-backend.ts` 的 `PUT /__app-test/paused` 切換後端的 `CARD_PROOFS_PAUSED`（`TestBackend.setPaused`）。停止時打開，主畫面是 `before.paused` 那一句、沒有「取得我的島民證明」；恢復後回到 app，按鈕回來了。過卡做到一半才停止：感應之前拿題目回 `paused`（面板沒有出現，停在按下感應的那個畫面），和送出之前才停止（`CountingBackend.beforeSubmit`）而送出回 `paused`（停在「送出」那一項），兩次都寫 `stops.paused` 和請求編號，只有「回到開頭」，回到的主畫面寫停止的那一句。恢復之後的新宣告就是「恢復之後走得完」，所以證明紀錄還是第一項列出的那幾筆
- 人太多（ADR-0026，[#420](https://github.com/iamreal-tw/iamreal/issues/420)），在再次過卡的那一次：`CountingBackend.turnAway` 把指定的請求照後端被擋時的樣子回（`429` `rate_limited` 或 `503` `busy`），不送到 Worker。回到 app 時主畫面問的 `config` 被擋：主畫面照常有「取得我的島民證明」。按「取得我的島民證明」時的 `config?start` 被擋（`503`、`429` 各一次）：停在主畫面，`before.busy` 在按鈕正上方，沒有問 PIN。開始的那一次有回應：用那一份往下，沒有再問 `config`。感應之前拿題目被擋：停在按下感應的那個畫面，`stops.too_many`，PIN 沒有送、還在，按鈕是「上一步」「再試一次」。卡片簽完後查現況被擋：停在「查這張卡片現在對應的 Threads 帳號」那一項，`stops.too_many`，按鈕是「上一步」「再試一次」，按「再試一次」只再查一次現況，卡片沒有再感應、沒有再收到 PIN。送出被擋：停在那一項，`stops.too_many`，按鈕是「再試一次」和「取消」，「再試一次」不再感應。每一個畫面的每一句都在文字檔裡，截圖是 `screens-ios/` 的 `1-busy`、`3-busy-challenge`、`3-busy`、`5-busy-submit`
- 手機的日期和後端差一天時，停在按下感應的那個畫面，面板沒有出現，卡片沒有被要求簽章
- 「放到 Threads 個人檔案」複製的連結（Worker 上那一頁真的列出帳號）、「打開 Threads」開的網址；點主畫面的島民證明卡時打開的網址；主畫面「分享到 Threads」打開的 Threads web intent 預填的文字，和旁邊分享符號的小按鈕交給分享面板的文字（同一段：帶順序號碼和 Threads 帳號的那一句，號碼和 Worker 上那一頁寫的相同，下一行是這張島民證明接 `?v=` 的網址，版本號和那一頁的預覽圖相同）
- 「放到 Threads 個人檔案」：新宣告時逐句相同（連結、「複製連結」、「打開 Threads」，然後是示範；示範給報讀器的說明和按鈕的字照 `design/copy/`，按「停止播放」後變成「再看一次」，再按又是「停止播放」），「完成」回主畫面；從主畫面打開的是同一個畫面、同樣的「完成」，不寫步數。流程裡沒有詢問要不要提醒：沒有打開選間隔和時刻的畫面，沒有向系統要求通知的權限，什麼都沒有存；提醒開著時，每完成一次過卡，就從今天起重新排定
- 使用統計：七次做完的過卡，每一步各送一次；做完之後的動作只有流程裡那一次「複製連結」（`done_copy_link`），主畫面的分享，和從主畫面打開的「放到 Threads 個人檔案」上的「複製連結」，都不送
- 今天已經到了一天的上限：`CountingBackend.cardStateAnswer` 把 `card-state` 的回答換成今天已經 3 筆（四種紀錄要照順序留在證明紀錄裡，這裡不真的多過三次卡）。到第 4 步時記憶體裡沒有 PIN；「打開你的島民證明」開這張卡片的頁面；「重新放上連結」打開「放到 Threads 個人檔案」，不寫步數、沒有少見的情況那幾句，複製的連結、打開的個人檔案、示範照那個畫面；「上一步」回到第 4 步，「回到開頭」回到主畫面；卡片沒有再簽章、沒有送出；那一頁拍成 `4-daily-limit-hang.png`
- 一天的上限是 `card-state` 回的 `daily_limit`（ADR-0018），不是 3：`cardStateAnswer` 把上限換成 20，已經 20 筆時第 4 步那一句講 20；還沒滿、送出時被後端以 `daily_limit` 擋下時，第 5 步那一句也講 20。上限是 1、3、20 的句子在 `ScreensTests`
- 每個畫面的截圖寫到 `web/test-output/app/screens-ios/`

`ios/` 不引用 `worker/`：和那個腳本之間只有 `backend.json` 和 HTTP。拉取請求的檢查（`.github/workflows/checks-ios.yml`）沒有跑這一段。

**這套測試什麼時候跑**（#837）。它不在每個 PR 合併之前跑。合併之後，維護者的電腦每小時在最新的 `main` 上跑它，再讀 GitHub 上 Android 那一套（`android/test/card-proof.ts`）在同一個提交的結果（#911），把兩個結果合起來，寫成那個提交的 commit status `full-flow`，失敗時開一張標籤是 `full-flow` 的 issue；上傳 app 的工作流程只上傳 `full-flow` 成功的提交（下面「上傳到 TestFlight」）。動到過卡核心的 PR（路徑列在 `CONTRIBUTING.md`「完成的定義」）照舊在合併之前用上面的指令跑。怎麼看一個提交的結果、怎麼在 `main` 上手動跑一次，見 [`.github/full-flow/README.md`](../.github/full-flow/README.md)。

```
gh api repos/iamreal-tw/iamreal/commits/<提交>/statuses --jq '[.[] | select(.context == "full-flow")][0] | {state, target_url}'
```

### 模擬器的函式庫認測試金鑰

假卡片的憑證是測試金鑰簽的，app 的 session（`idc_session_open`）只認內政部的金鑰，第一步就不收。所以 `build-core.sh simulator` 多編一份測試用的函式庫：`device-core/` 開了 cargo feature `test-issuers`，多一個函式 `idc_testing_session_open`，開一個改認呼叫的人給的發證金鑰的 session。這個 feature 只多這一個函式；核心自己的測試用的 `testing`（會把 Poseidon2、建樹開出來）這裡不開。那一份編在自己的目錄 `device-core/target/test-issuers/`。

- 只有模擬器的 Debug 組態連結它（`Config/Shared.xcconfig`），也就是 `xcodebuild test` 跑的那一種
- 只有 `Tests/` 看得到那個函式（`Tests/Bridge.h`），`App/` 的橋接檔沒有它的宣告
- 模擬器的 Release、給手機的 Debug 和 Release 連結的都是沒有開 feature 的那一份。`check-app.sh` 擋下這幾種 app 裡出現這個函式的名稱或那個函式庫的記號；`check-app-test.sh` 有這兩案。拉取請求的檢查會建一次模擬器的 Release 和一次給手機的 archive，上傳的 build 都是給手機的 Release

### 測試讀什麼

測試在模擬器裡跑，直接讀這個程式庫在 Mac 上的檔案（模擬器看得到 Mac 的磁碟），不複製。

- `Tests/DeviceCoreTests.swift`：從 Swift 呼叫核心，對 `spec/vectors/scope.json`（兩份證明紀錄的場合字串）和 `spec/vectors/min-app.json` 裡 iOS 的每一案（最低版本的四種結果）；連結進來的函式庫的版本等於標頭檔的；Barretenberg 有回應
- `Tests/BuildTests.swift`：包進去的 `hang.json`、`sense.json` 和 `design/motion/` 的逐位元組相同、主畫面圖裡的卡和 `design/screens/proof-og-image.png` 逐位元組相同；這個 build 是開發用 build（識別碼、網址、場合字串；測試跑在 Debug；Release 和 TestApp 的識別碼、名稱、build 號碼、網址由 `check-app.sh` 看）、測試 app 的組態以 `Config/Test.xcconfig` 為底、編譯條件是測試的環境（所以簽的是上面那一支的場合字串，上線後也是）、App Store 的頁面是正式 app 的而且只有正式 app 會開、只給 iPhone、內建的檔案都在而且就是上表的來源、參數檔的雜湊和網頁版下載時核對的相同、「測試網站」的標示和 app 的名稱在 `design/copy/`、包進去的 `card-proof.json`、`app.json`、字型和程式庫裡的逐位元組相同；`App/` 的原始碼用到的每一句都在 `design/copy/card-proof.json` 或 `app.json`、`app.json` 的每一句都用到了（主畫面上的名稱和 Android 的通知類別除外）、自己沒有寫任何中文的句子；`App/` 的原始碼不寫磁碟（清冊編號、提醒的四樣和「問過了」的記號、過卡裝置編號、島民證明公開的內容除外）
- `Tests/FaceChoosingTests.swift`：不用後端。換卡面：按了按鈕馬上送出，等伺服器換好；許可過期時卡是原本的、不再問伺服器，其他失敗時卡是伺服器現在的那一張，沒有收到回應而伺服器其實已經換好時，當成換好了；伺服器沒說現在是哪一張時，往下之前再問一次，問不到就不往下
- `Tests/FacesTests.swift`：不用後端。卡面清單照伺服器回的讀、讀不了的卡面和它在分類裡的位置拿掉，署名的連結只收 `https:`、只有署名那幾個字是連結；「選一張卡面」：卡、名稱和署名、伺服器的分類、一顆「選這張卡面」，挑了之後的預覽，沒有換成的那一句和許可不收時的那一句在按鈕上面，等伺服器時按鈕寫「進行中……」，拿不到清單時照樣能往下；「卡面」頁的分類照伺服器的順序、選第一個、換分類，在清單上滑和點分類的結果相同；有許可是「上一步」和「換成這一張」、現在的那一張寫「使用中」；沒有許可是「上一步」和「更新島民證明後換上」（沒挑別張不能按），到上限寫明天才能換、不能按；主畫面第一行是「換一張卡面」。兩個畫面照 app 畫的樣子拍（390 點寬，「選一張卡面」另有 375 × 667 的最小的 iPhone）：卡 300 寬，清單至少看得到一排半。從主畫面進卡面頁時問 `card-page`、挑一張拿預覽、沒有送 `card-face`，到上限時按了也不開始過卡。換好卡面之後，卡的新圖一直不來時，約 5 秒後回到主畫面，卡不落下，也不顯示上一版的圖；圖來了才換上，這時也不落下。伺服器照一般網路的時間回應時，測試測量兩段時間：清單有二十六張卡面時，畫面最上面的四張縮圖多久之後顯示；點一張卡面之後，卡多久之後換成那一張（#880）
- `Tests/FacePicturesTests.swift`：不用後端。選卡面的畫面打開之前只取得清單和第一類的縮圖；取得縮圖和預覽的順序、同時取得幾張縮圖、每一張只取得一次，沒有取得的預覽可以再次取得、離開畫面之後才收到的預覽不保存；縮圖顯示的位置和 `docs/api/card-proof.md` 寫的相同
- `Tests/HomeTests.swift`：不用後端。記著的島民證明的檔設了排除備份、存了再存還是、忘記之後檔不在；檔裡只有島民證明頁上公開的欄位；打開不問後端；往下拉時留記著的第幾張那一張、圖換了版本才拿、拿不到圖時留舊的、後端說沒有或沒有那一張就刪、後端沒回或回的讀不了就留著；做完一次流程時換成新的、全部收回時刪掉；主畫面的介紹、12 天前、今天、超過 90 天（主要的按鈕換成「更新島民證明」）、提醒沒開、詢問要不要提醒的區塊、沒有島民證明而提醒開著的那一行；分享的字；「放到 Threads 個人檔案上」打開的畫面和它的「完成」；剛做完一次過卡時的三種標題和請持卡人分享的那一句；設定裡和島民證明有關的四行，只在記著一張時出現
- `Tests/ReminderTests.swift`：下次提醒的日子（一個月、三個月、六個月、跨月跨年、同一個星期幾、選日期只管這一次、能選的日子、一週後再提醒、每次過卡重排）和手機上存的東西，不靠系統真的發通知（換成記下被叫做什麼的假通知）；問一次、回答之後不再問；憑證比下次提醒早到期的那一句；關掉提醒後，偏好設定裡只有「問過了」的記號；系統不允許通知時什麼都不存；從通知點進來的主畫面捲到按鈕剛好還看得到，按「一週後再提醒我」之後，換成的那一句完整顯示在畫面上；沒有往下捲時，按了之後畫面不動
- `Tests/CardProofTests.swift`：用假卡片過卡（上面那一節）。這個檔裡有各個測試共用的狀態，以及四種過卡連著做的那一個測試；那個測試的每一段和其他的測試在 `Tests/CardProof/Sections/`，共用的工具在 `Tests/CardProof/Tools/`，這兩個目錄裡的檔寫的是 `CardProofTests` 這個類別的 `extension`，只有 `Tools/RecordingBackends.swift` 不是：它是測試用的兩個後端和它們用的型別，記下 app 過卡之後請求了什麼，並扣住或放慢回應。收回那一次在感應之後讓 `app-backend.ts` 的假內政部發一份新的 G3 清冊、鏡像交給 Worker，再把 Worker 和手機的時鐘撥過 3 分鐘：題目是開始時、下載清冊索引之前拿的，Worker 照樣收第二新那份的樹根（#553）；更換那一次在開始之後過 3 分鐘才感應，感應之前再拿一個題目，那一次感應重做時簽同一個；人太多、停止收過卡那兩段先擋下開始時拿的題目，感應之前才會自己再拿一個；送出後留下島民證明的六次過卡，測試都核對 app 在送出成功後馬上請求卡的資料，做法和 Android 的測試相同（`android/README.md`「模擬器上過一次卡」，#911）：這些請求全部送出之前，除了送出成功的回應，測試暫時不把任何回應交給 app，最多 8 秒，並核對第一次和最短的一次所花的時間；app 收到圖之後，多久把圖放進畫面的內容（`Screen`），也用同樣的上限核對（第一次 1 秒，最短的一次 0.5 秒）；中斷和錯誤的每一種（上面那張表）：「感應卡片」和多感應的一次各自的卡片離開、沒有感應到、按了取消，送 PIN 時離開和卡片回了不認得的答案都不自動重送，PIN 停多久都不清除（手機的時鐘往回調也一樣），在每一個畫面、面板等卡片、讀憑證、送 PIN 之前、卡片接受 PIN 之後還沒簽、拿題目、檢查清冊、查現況時離開 app，PIN 都馬上清除，之後沒有卡片收到 PIN，也沒有卡片再簽；簽章的 5 分鐘前後（在檢查清冊、「你的帳號」、多感應的面板、「確認」滿 5 分鐘，都中斷並清除；最後半分鐘不開始多感應的一次，這之前貼上來的卡片簽完）、按下確認之後不受影響、卡片接受過的 PIN 改過之後不當作接受過、過卡做到一半離開時面板不出現、PIN 不送，最低版本的四種結果、沒有 NFC
- `Tests/CardChannelTests.swift`：安全通道對 `spec/vectors/card-channel.json` 的每一案：靜態金鑰、卡片識別碼、金鑰資訊、卡片的挑戰、安全通道的金鑰和 EXTERNAL AUTHENTICATE、一連串指令的加密、MAC 和計數器（沒有資料的指令也加一）、一次連線簽兩段的 15 道指令（`sign_two`）、PIN 的區塊、要簽的區塊
- `Tests/NFCCardTests.swift`：`NFCCard` 怎麼收起系統的面板，面板換成記下被叫做什麼的假面板、卡片是模擬的第二代卡片：卡片接上時面板寫「讀取中」，開始簽章時才換成「簽署中，不要移動卡片……」；簽好時不帶錯誤訊息，面板寫可以拿開卡片；卡片接上之後每一種停下來的原因（PIN 不正確、鎖卡、安全通道、第一代、不是同一張、中途離開、其他錯誤）和 Core NFC 回報的中斷，都帶「沒有完成，請看 app 畫面上的說明。」收一次，面板上的每一句從 `card-proof.json` 讀，那一句在 `card-proof.md` 裡；在面板上按「取消」（PIN 送出之前或之後）、等不到卡片、手機不能讀卡時 app 不再收面板；app 自己中斷感應時（簽章的 5 分鐘到了、離開了 app），面板以失敗收起來，PIN 還沒送出的不送，已經送出而卡片還沒回答的回報「不知道卡片收到了沒有」
- `Tests/GpkiCardTests.swift`：`GpkiCard` 對一張模擬的第二代卡片（`Tests/SimulatedGpkiCard.swift`：照卡片的做法解密、檢查 MAC 和它自己的計數器，有 PIN 的錯誤次數和簽章的金鑰）：讀憑證不用 PIN、不建安全通道；簽章用簽章的那一把；PIN 錯兩次是 PIN 不正確、第三次鎖卡；卡片不接受 PIN 時回的是還剩 2 次、還剩 1 次、這一次才鎖住，還是本來就鎖著；一次連線簽兩段時，卡片解出來的每一道指令和 `spec/vectors/card-channel.json` 的 `sign_two` 相同、PIN 只收到一次；卡片在送第二段的簽章指令時、在送 PIN 時中途離開；卡片在第二段要求再驗 PIN 時不重送；同一次連線不送第二次 PIN；送 PIN 的那一道指令，卡片回 `6Cxx`、`61xx` 時不重送、不接著讀；在沒讀過憑證的連線呼叫 `signTwo` 時，什麼都不送；卡片不接受安全通道裡的指令時不送 PIN；卡片收不了的 PIN 不送；卡片的驗證碼不對、金鑰不是 16 個位元組時不送 PIN；第一代的卡片什麼都不讀、不送 PIN；卡片中途離開時知道 PIN 送出了沒有；在每一道指令中斷感應，後面的指令都不送；複製給這一次感應的 PIN，在卡片開始簽之前已經蓋成零
- `Tests/TeachingAnimationTests.swift`：示範的算法對 `spec/vectors/teaching-animation.json` 掛上去和感應位置的每一案（兩個平台都有），時間表讀 `design/motion/hang.json`、`sense.json`：數字差在檔案寫的 `tolerance` 以內，其餘逐字相同；時間表沒有的平台不收；任何一刻的狀態和先前問過哪一刻無關；iPhone 的感應位置三輪後停住，卡片留在手機背面的上方、沒有紅圈
- `Tests/ThemeTests.swift`：`App/Theme.swift` 的每一個數值和 `design/tokens.json` 同名的那一個相同；標題的字型是 `--font-display` 的第一個，而且就是包進 app 的那一份
- `Tests/ScreensTests.swift`：不用後端，拿 `design/copy/card-proof.md` 的例子（`@alice`、`7K2Q9FM4XD`、2026-11-16、王小明）做出第一次宣告的每一個畫面（「選一張卡面」除外，它在 `FacesTests`），和已經宣告 `@alice` 的卡片的簽署、第 4、5 步（更新、換卡面、目前宣告的帳號、改成別的帳號、停用，和換了新的自然人憑證的兩個畫面）：每一句都在文字檔裡、沒有「了解更多」；簽署和確認的框在 375 點寬、長的帳號、放大的字體時，帳號沒有被截斷；「感應卡片」和簽署按下之前、感應中、停下來之後各有什麼，卡片簽好之後沒有按鈕；停在每一項時的原因和按鈕；兩顆按鈕在半寬放得下一行時並排、往下走的在右，放不下或三顆時上下排（`SideBySide`）；主畫面（介紹、有島民證明、超過三個月）、簽署的畫面、第 4 步的每一種（沒有宣告、全部收回過、已經有宣告、改成別的帳號和它依次數換掉的那一句、不能再更換、今天已經到了一天的上限和它的「重新放上連結」、沒有可以掛的帳號時只有「回到開頭」、卡片在 app 不認得的平台上有帳號）、第 5 步的每一種逐句照文字檔；選間隔和時刻、設定、從通知點進來的主畫面，每一句照 `design/copy/app.md`；系統不允許通知時選間隔的畫面留著並說為什麼；設定打開的網址；按鈕到另一頁時 `Screen.page` 不同（第一次宣告的主畫面到「放到 Threads 個人檔案」、第 4 步的三頁、今天已經到了一天的上限的第 4 步和它的「重新放上連結」），打字、出錯、複製連結、卡片簽章中留在同一頁；每一個畫面的按鈕字都不重複（按鈕照字認）；照 app 畫的樣子拍成 390 點寬的整頁截圖，連同啟動畫面和提醒的畫面寫到 `web/test-output/app/screens-ios/`，檔名就是 `design/screens/` 裡對應的那一張（下面「截圖」）
- `Tests/OneTapTests.swift`：感應前後的檢查，不用後端，憑證和清冊用 `spec/vectors/device-checks.json` 的：憑證沒有通過的每一種原因，卡片感應了一次、沒有收到 PIN、沒有簽章，也沒有再送出請求，停在「檢查卡片」；卡片在清冊上、拿不到清冊的索引或檔案，停在「確認這張卡片沒有被停用」，卡片已經簽好兩段，PIN 和簽章都清除，沒有送出 `card-state`；檢查清冊時滿 5 分鐘，回到主畫面，同樣沒有送出
- `Tests/PausedTests.swift`：停止收過卡（#394），對著假後端（`config` 說不說 `paused`，`challenges`、`records` 回 `paused`）：主畫面在「取得我的島民證明」的位置寫 `before.paused`，回到 app 時再問一次；開始時帶記號的 `config` 沒有回應、接著那一份說停止的，留在主畫面，不問 PIN；感應之前（拿題目時）和第 5 步（送出時）的 `stops.paused` 只給「回到開頭」，不給「再試一次」；說了 `paused` 的 config 下一次過卡開始時再問；主畫面每次打開（和回到 app 時）都再問一次 `config`，用來在讀卡之前說停止收過卡
- `Tests/CountsTests.swift`：不用後端。過卡裝置編號在台灣的日期滿 31 天才換、讀不懂的值換掉；一筆使用統計帶什麼不帶什麼、版本和型號不合格式的拿掉；每一步只送一次、停下來之後不再送、伺服器的代碼表上沒有的送 `server_other`；`CardProofFlow.Stop` 的每一種都有表上的原因（核心組得出 iOS 的內文才算）；完成之後的兩個動作只在 `done` 之後、停下來之後不送，送出的欄位和 `spec/vectors/counts.json` 裡 iOS 的那幾案相同；送出的內文帶過卡裝置編號；手機型號是系統的代碼。`Tests/CardProofTests.swift` 用假卡片過完七次卡之後，核對這幾次送出的每一筆使用統計：都是 iOS 的、只有表上的欄位、沒有帳號和 PIN；過完卡的七次各送了每一步一次和三個計時、沒有 stop，步驟的順序照感應的順序（先感應再輸入 PIN 的，和在簽署時才感應的）；停止收過卡送了 `server_paused`、換卡送了 `other_card`；第一次過完卡，在「放到 Threads 個人檔案」按「複製連結」送一筆，帶那一次的嘗試編號；主畫面的「分享到 Threads」「用其他 app 分享」，和從主畫面打開的「放到 Threads 個人檔案」上的「複製連結」，都不送；每一次送出都帶著使用統計的過卡裝置編號。使用統計也照樣送到本機的 Worker
- `Tests/BusyTests.swift`：人太多（ADR-0026，#420），不用後端：按「取得我的島民證明」時送的是 `GET /api/v1/config?start`，其他時候不帶記號；`429`、`503` `busy` 算人太多，`503` 別的代碼不算（對著本機的假後端，`NWListener`）。開始的那一次被擋時停在主畫面，`before.busy` 在按鈕正上方，卡片沒有被感應；有回應時，第一個畫面不等別的：不再問 `config`，題目還在路上也出現，感應之前才等它；按「重新輸入 PIN 碼」時不帶記號的 `config` 被擋，用開始時拿到的那一份，照樣往下；開始的那一次沒有回答時沒有可以用的，留在主畫面寫 `before.busy`。感應之前拿題目被擋時寫 `stops.too_many`，按鈕是「上一步」「再試一次」；查現況被擋時按鈕是「上一步」「再試一次」；第 5 步送出被擋時停在那一項，寫 `stops.too_many`（不是「送出失敗」那一句），按鈕是「再試一次」和「取消」
- `Tests/SubmitAnswerTests.swift`：對著本機只答一次的假後端（Network 框架的 `NWListener`）送出：201 的內文中途斷線或超過 1 MiB 時，`HTTPBackend.submit` 給沒有位元組、不是 `network`，交給核心讀是「什麼都沒說」（完成畫面只說記下了，#264）；剛好 1 MiB 照收、`503` 照舊是那個代碼
- `Tests/ChallengeAgainTests.swift`：對著本機一個照順序回應的假後端（`NWListener`）拿題目（#404）：第一次讀完請求就關連線、第二次才回 → 拿到題目，送了兩次；兩次都不回 → `network`，只送兩次；有回應（429）或回應的內文中途斷掉 → 不重送；等回應的工作被取消 → 不重送；`records`、`card-state` 沒有回應時只送一次
- `Tests/UserAgentTests.swift`：對著本機記下每個請求標頭的假後端，把 `Backend` 的六種請求各送一次，另外讓第一次拿題目的請求沒有回應、看用另一個 session 送的第二次（#404）：每一個的 `User-Agent` 都是 `iamreal`、`Accept-Language` 都是 `zh-TW`，標頭裡沒有 app 的名稱、CFNetwork、Darwin；系統另外加的標頭只有 `Host`、`Accept`、`Accept-Encoding`、`Connection`、`Content-Type`、`Content-Length`，前三個固定的值照模擬器上量到的比（#444；改之前量到的是 `User-Agent: IamrealApp/1 CFNetwork/3860.100.1 Darwin/27.2.0`、`Accept-Language: zh-TW,zh-Hant;q=0.9`）
- `Tests/RouteTests.swift`：不用後端。每一種來意走哪幾個畫面、每一個畫面是第幾步共幾步；卡片有沒有帳號、這次改了什麼之後總數怎麼變
- `Tests/DoneScreenTests.swift`：送出後後端的回應和送出之後的畫面。`spec/vectors/records-response.json` 的每一案由核心讀（`idc_records_response`），app 拿到的和標準答案相同。「放到 Threads 個人檔案」：第一次宣告逐字照 `design/copy/card-proof.md`（「app」那一節），「複製連結」和「打開 Threads」在同一列、在示範上面，示範下面那一行每一段的字，示範右下角的小字播的時候寫「停止播放」、其餘寫「再看一次」，示範裡的帳號和網址是這張卡片的、畫面上的每一句都在 `card-proof.md`「示範」的清單裡；已複製；換了新卡時多一句請持卡人換掉舊的連結。送出之後少見的情況，各有自己的畫面或寫在主畫面：讀不出每個平台記成什麼、別的卡片也宣告了同一個帳號、和確認時不同的每一種（後端是誠實的時候用假卡片過卡遇不到，所以在這裡測）。後端記錄的結果，哪些算有改、哪些算沒變、哪些算停用島民證明。主畫面分享的那一句：順序號碼的寫法、沒有順序號碼時、網址帶不帶版本號。停用島民證明之後主畫面最上面的兩行，以及後端記錄的內容和確認時畫面說的內容不同時，中間多出來的那個畫面。時刻的寫法
- `check-app-test.sh`：`check-app.sh` 讓建好的 app 通過，並擋下每一份改過的副本
- `check-archive-test.sh`：`check-archive.sh` 讓 `archive.sh` 做的 archive 通過，並擋下每一份改過的副本（「上傳到 TestFlight」）

### 截圖

`Tests/ScreensTests.swift` 拍的截圖，檔名就是 `design/screens/` 裡 app 共用的那幾張（主畫面的 `app-home-intro-phone.png`、`app-home-phone.png`、`app-home-ask-phone.png`、`app-home-finished-phone.png`、`app-home-stale-phone.png`；過卡的 `card-proof-app-3-pin-phone.png`、`-4-accounts`、`-5-confirm`、`-5-progress`、`-6-hang`、`app-splash-phone.png`；提醒的 `app-reminder-2-schedule-phone.png`、`app-reminder-2-schedule-on-phone.png`、`-4-from-notification`、`app-settings-phone.png`。`app-reminder-3-notification-phone.png` 是系統的通知的示意，不拍）。`design/screens/` 的每一張是哪一個 app 的，寫在那裡的 README「版本」。「實作版（iOS）」的不在版控裡：GitHub Actions 把 `web/test-output/app/screens-ios/` 整個放成 artifact `screens-ios`；在自己的電腦上，`pnpm screens ios`（在 `web/`）跑這個測試，再把那幾張複製過去。更新、改成別的帳號、停用、換卡面和換了新卡的畫面也拍，列在同一張表。簽署、確認、填帳號的畫面另外在 375 點寬各拍兩張（短的和 30 個字的帳號）到 `framed/`；把模擬器的字體調大再跑一次，看放大時的樣子（`xcrun simctl ui <識別碼> content_size accessibility-large`，跑完調回 `large`）。示範另外畫幾個時間點（按下「複製連結」、四個 Threads 的示意畫面各自被按的那一刻、貼上、最後一格，和帳號有 30 個字時的三張）到 `web/test-output/app/screens-ios/demo/`，感應位置的示範也畫（手機、卡片進來、貼好、紅圈、離開、停住）；`xcodebuild test` 前面加 `TEST_RUNNER_IAMREAL_DEMO_FRAMES=hang` 或 `=sense` 時那一段改成每十五分之一秒一格，可以接成影片。「感應卡片」的那一張只有 iPhone 的，檔名是 `card-proof-app-2-read-iphone-phone.png`，用的是這裡拍的（#174）。感應中的那一張（`card-proof-app-2-reading-iphone-phone.png`）蓋著系統的面板，這裡拍不到，留著定稿。

## privacy manifest（`App/PrivacyInfo.xcprivacy`）

App Store 要 app 帶一份 privacy manifest，申報用到的 required reason API（[#445](https://github.com/iamreal-tw/iamreal/issues/445)，「app 的計數、當機回報和商店的隱私標示」[#94](https://github.com/iamreal-tw/iamreal/issues/94) 第 10 點）。檔名和四個鍵照 Apple 的 [Privacy manifest files](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)；API 的類別和理由代碼照 [Describing use of required reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) 和它的 [`NSPrivacyAccessedAPIType`](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitype)（2026-11-26 讀的）。`App/` 是 Xcode 同步的資料夾，檔放在裡面就會包進 app，專案檔不用改。

**用到的 required reason API。** Apple 的清單有五類，這個 app 用到兩類：

| 類別 | 理由代碼 | 用在哪裡 | 為什麼是這個代碼 |
|---|---|---|---|
| `NSPrivacyAccessedAPICategoryUserDefaults` | `CA92.1` | `App/CRLNumbers.swift`（每把發證金鑰用過的最高清冊編號）、`App/Reminder.swift`（提醒的四樣設定，和「問過了」的記號）、`App/Counts.swift`（過卡裝置編號和產生的日子），都是 `UserDefaults.standard` | Apple：「Declare this reason to access user defaults to read and write information that is only accessible to the app itself.」app 沒有 App Group、沒有延伸功能，讀寫的只有自己的 |
| `NSPrivacyAccessedAPICategoryFileTimestamp` | `C617.1` | `App/` 的程式沒有用。連結進來的 `device-core/` 讓執行檔引用了這一類的函式：正式 app 的 build 是 `fstat`、`lstat`（Barretenberg 的 `bbapi`），模擬器上的 Debug build 另外有 `stat`、`fstatat`（2026-11-26 用 `nm -u` 看的） | Apple：「Declare this reason to access the timestamps, size, or other metadata of files inside the app container, app group container, or the app's CloudKit container.」核心不碰檔案（`device-core/README.md`），app 交給它的是位元組，不是路徑；這些函式如果被叫到，碰得到的只有 app 自己容器裡的檔 |

- **另外三類沒有用到**：系統開機時間（`systemUptime`、`mach_absolute_time`）、磁碟空間、使用中的鍵盤。`check-app.sh` 看原始碼裡的名稱和執行檔引用的函式，哪一類用到了卻沒申報、或申報了卻沒用到，建置就失敗。
- **檔案時間戳那一類是往多報的方向填的。** Apple 的文件說的是：執行檔用到 required reason API，包著它的 bundle 就要有 privacy manifest 申報（「For each executable or dynamic library in an app that uses a required reason API, the bundle that includes the executable or dynamic library needs to include a privacy manifest file that reports the API.」）。文件沒有講「連結進來、但 app 的流程不會叫到」的函式算不算用到，也沒有講 C、Rust 的程式；App Store Connect 上傳時實際怎麼判斷，這裡沒有查到。執行檔既然引用了，就照會被叫到來申報。
- **追蹤**：`NSPrivacyTracking` 是 `false`，沒有追蹤的網域（`docs/store-privacy-labels.md`「兩家各自另外問的」）。
- **收集的資料**（`NSPrivacyCollectedDataTypes`）照 [`docs/store-privacy-labels.md`](../docs/store-privacy-labels.md) 裡 app 現在實際送的那幾列，每一類都是連結、不追蹤，用途照那一份（App Functionality、Analytics）：

  | manifest 的值 | 那一份的第幾列 |
  |---|---|
  | `NSPrivacyCollectedDataTypeUserID` | 第 1 列：宣告的帳號和島民編號 |
  | `NSPrivacyCollectedDataTypeCoarseLocation`、`NSPrivacyCollectedDataTypeOtherDiagnosticData` | 第 3 列：IP 位址（Cloudflare 的那一份現在就有） |
  | `NSPrivacyCollectedDataTypeOtherDataTypes` | 第 10 列：紀錄的其他欄位；第 15 列：選的卡面 |
  | `NSPrivacyCollectedDataTypeDeviceID`（App Functionality、Analytics） | 第 5 列：過卡裝置編號 |
  | `NSPrivacyCollectedDataTypeProductInteraction`（Analytics） | 第 6 列：使用統計的步驟和動作；第 15 列：每張卡面有幾張島民證明在用 |
  | `NSPrivacyCollectedDataTypeOtherDiagnosticData` 多一個 Analytics | 第 7、9 列：停下來的原因代碼；手機型號、系統版本、app 版本 |
  | `NSPrivacyCollectedDataTypePerformanceData`（Analytics） | 第 8 列：花了多久的分級 |
  | `NSPrivacyCollectedDataTypeEmailAddress`（App Functionality） | 第 11 列：回饋裡填的 email |
  | `NSPrivacyCollectedDataTypeCustomerSupport`（App Functionality、Analytics） | 第 12 列：回饋的內文 |
  | `NSPrivacyCollectedDataTypePhotosorVideos`（App Functionality、Analytics） | 第 13 列：回饋附的截圖 |
  | `NSPrivacyCollectedDataTypeOtherDiagnosticData`（已有 App Functionality） | 第 14 列：回饋帶的裝置欄位 |

  第 2、4 列（後端的連線紀錄，[#20](https://github.com/iamreal-tw/iamreal/issues/20)）用的類別已經在上面。Apple：Xcode 把 app 和各 SDK 的 manifest 彙整成一份 privacy report，在 App Store Connect 填隱私標示時參考它；標示本身還是要維護者在後端填（[#161](https://github.com/iamreal-tw/iamreal/issues/161)）。

## 建置時的檢查（`check-app.sh`）

app 的最後一個建置階段跑 `check-app.sh`，不過就是建置失敗。它檢查建出來的 `.app` 和 `App/` 的原始碼：

- 識別碼是這個組態的那一種 app 的（Debug 是 `tw.iamreal.app.dev`，Release 是 `tw.iamreal.app`，TestApp 是 `tw.iamreal.app.test`；別的組態一律不過），圖示下面的名稱是 `design/copy/app.md` 給那一種 app 的；build 號碼在那一種 app 的範圍裡（「版本和 build」）；環境是 `IAMREAL_ENV_TEST`，執行檔裡有測試網站的兩個網址、沒有正式網站的。卡片簽的是不是測試的證明紀錄的場合字串，它從執行檔看不出來（兩條場合字串都寫死在核心裡），由 `Tests/BuildTests.swift` 檢查
- `UIDeviceFamily` 只有 iPhone
- app 裡有 `PrivacyInfo.xcprivacy`，內容就是 `App/PrivacyInfo.xcprivacy` 的；它寫不追蹤、沒有追蹤的網域；它申報的 required reason API 和 app 用到的一樣，不多不少（上面「privacy manifest」；用到與否看 `App/` 原始碼裡的名稱和執行檔引用的函式）。看不到的：這些名稱看不出來的用法，和理由代碼寫得對不對
- 內建的電路檔、驗證金鑰和程式庫裡的逐位元組相同，參數檔的 SHA-256 等於 `device-core/crs.sha256`
- app 裡沒有任何執行檔連結 `AdSupport` 或 `AppTrackingTransparency`；沒有 `Frameworks/`；專案檔沒有 Swift 套件。這是「沒有第三方 SDK」能從建置看出來的部分
- 原始碼沒有 `identifierForVendor`
- entitlement 是那一種 app 的：讀卡只有 `TAG`；正式 app、測試 app 的 app 網域只有 `test-app.iamreal.tw`，開發用 build 沒有（上面「app 網域」）
- app 不讀打開它的網址：原始碼沒有 `onOpenURL`、`onContinueUserActivity`、`NSUserActivity`、app 或 scene 的 delegate 這些名稱，`Info.plist` 沒有 `CFBundleURLTypes`
- `App/` 的原始碼沒有寫 log 或標準輸出的呼叫（`print`、`NSLog`、`os_log`、`Logger`、`FileHandle.standardError`、`fatalError` 等），Debug 也沒有；`device-core/` 兩個套件的 `src/` 沒有 `println!`、`eprintln!`、`dbg!`，也沒有拿 `stdout()`、`stderr()`。所以 release build 自己不輸出 log
- 模擬器的 Debug 以外的 app，執行檔裡沒有 `idc_testing_session_open` 和測試用函式庫的記號（上面「模擬器的函式庫認測試金鑰」）
- 原始碼只經過 `App/Bridge.h` 碰 C：它是 app 的 bridging header，內容只有引入 `device-core/` 標頭檔的那一行，`App/` 裡沒有別的 C、Objective-C 或 module map。測試的 target 另有 `Tests/Bridge.h`，內容只有引入測試用標頭檔的那一行。靜態函式庫裡還有 Barretenberg 自己的 C 函式，app 不准呼叫（`device-core/README.md`「Poseidon2 不開放成 C 函式」）

這些檢查是照字面找，防的是手誤，不能代替逐行看。看不到的有兩件：

- **Barretenberg 自己的程式會不會印東西。** 2026-11-20 在模擬器上跑 Release 的 build（只呼叫三個函式），系統的 log 裡沒有任何一行是 app 自己的執行檔寫的，`simctl launch --console` 也沒有收到輸出。2026-11-21 在模擬器上用假卡片算了四份證明（Debug 的 build，`xcodebuild test` 的輸出），那一段除了系統網路層自己的幾行之外沒有別的輸出；Release 的 build 算證明時還沒有看過
- **核心 panic 時 Rust 會印一行。** C 函式的邊界會接住 panic、回 `IDC_ERR_INTERNAL`，但 Rust 預設在接住之前先把 panic 的訊息和位置寫到標準錯誤。訊息是固定的字串（`device-core/README.md`「錯誤裡沒有值」），不含卡片、憑證、帳號的內容；要不要連這一行都不印，是 `device-core/` 的事

拉取請求的檢查另外建一次 Release 的組態，並 archive 正式 app 和測試 app 各一次，讓這些檢查也對三種 app 跑過。

## 怎麼用線裝到手機

開發用 build（Debug，識別碼 `tw.iamreal.app.dev`），不經過商店（ADR-0040）。它和從 TestFlight、App Store 裝的正式 app、測試 app 識別碼不同，三個可以同時留在手機上。需要付費的 Apple 開發者帳號，Xcode 登入過；識別碼 `tw.iamreal.app.dev` 在帳號裡註冊過、開了 NFC Tag Reading（[#161](https://github.com/iamreal-tw/iamreal/issues/161)）。

```
cd ios
(cd ../device-core && rustup target add aarch64-apple-ios)   # 第一次；在 device-core/ 裡跑，裝到 rust-toolchain.toml 的那一版
./build-core.sh device
xcrun devicectl list devices            # 找手機的識別碼
xcodebuild build -project IamrealApp.xcodeproj -scheme IamrealApp -configuration Debug \
  -destination "id=<手機的識別碼>" -derivedDataPath build \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=<團隊的代號>
xcrun devicectl device install app --device <手機的識別碼> build/Build/Products/Debug-iphoneos/IamrealApp.app
```

團隊的代號不寫進專案檔，每次從命令列給（或在 Xcode 的 Signing & Capabilities 選，不要提交那個改動）。手機要先打開開發者模式。

## 用真卡片測試

agent 不碰卡片；這一節由維護者用自己的卡片和 iPhone 照著做，結果記在 PR（[#174](https://github.com/iamreal-tw/iamreal/issues/174)）。用「怎麼用線裝到手機」裝開發用 build：它連測試網站、簽測試的證明紀錄的場合字串，可以重複過卡。

記下來的：iPhone 的機型和 iOS 版本、卡片是第幾代、每一項照預期或不照預期（不照預期時，畫面上的代碼和停在哪一項）。PIN 不寫下來；截圖裡有姓名的不附。

1. **第一次取得和更新**
   - 卡片在測試的證明紀錄上已經有帳號時，先停用島民證明，再從這裡開始
   - 在主畫面按「取得我的島民證明」：第一個畫面是「感應卡片」，還沒有要過 PIN。畫面上有感應位置的示範（`design/screens/card-proof-app-2-read-iphone-phone.png`）：照示範把卡片貼在手機背面的上方，讀不讀得到；示範順不順；VoiceOver 把它唸成一句「示範：手機正面朝你……」（[#376](https://github.com/iamreal-tw/iamreal/issues/376)）
   - 按「開始感應」：系統的面板寫「把自然人憑證貼在 iPhone 背面的上方」；面板出來時，後面的示範看不看得清楚。卡片貼上去後「讀取中，不要移動卡片……」，讀完「讀到了，可以拿開卡片」，面板打勾收起來。清單三項做完，畫面寫「已讀到卡片」和中間遮掉的姓名，按「下一步」
   - 填好帳號按「下一步」：「用自然人憑證簽署」，框裡是要簽的那一句和帳號，畫面上沒有姓名。輸入 PIN，按「感應卡片，開始簽署」，貼同一張卡片：面板寫「讀取中，不要移動卡片……」，接著「簽署中，不要移動卡片……」，簽完「簽好了，可以拿開卡片」。從貼上到收起來大約幾秒，記下來
   - 拿開卡片之後，畫面寫「可以把卡片拿開了。」，清單做完自己出現「確認公開」，寫著會公開的內容，中間不用按任何按鈕
   - 按「公開島民證明」：面板沒有再出現，直接算證明、送出，到「選一張卡面」，再到「放到 Threads 個人檔案」，按「完成」回到有島民證明的主畫面：標題是「你的島民證明完成了」，卡放到桌上，手機震一下；上方寫共 6 步
   - 在主畫面按「更新島民證明」：一個畫面，框裡是會公開的帳號、日期和島民編號。輸入 PIN，按「感應卡片，簽署並公開」，感應一次，拿開卡片之後不用再按，做完回到主畫面。從拿開卡片到回到主畫面大約幾秒，記下來
   - 再更新一次，這次在「可以把卡片拿開了。」出現之後馬上切到別的 app：回來時在主畫面，寫「你離開了 app，這次沒有完成，也沒有公開任何東西。」，`https://test.iamreal.tw/p/<短編號>` 沒有多一筆紀錄（送出已經開始時照常做完，那也對，記下是哪一種）
   - 在設定按「把島民證明改到別的 Threads 帳號」，在「確認公開」按「取消」：回到主畫面，`https://test.iamreal.tw/p/<短編號>` 沒有多一筆紀錄
   - `https://test.iamreal.tw/p/<短編號>` 看得到每一次做完的過卡的紀錄
2. **中途拿開卡片**
   - 第一種（面板寫「讀取中」或「簽署中」時拿開）：系統的面板收起來之前是失敗的樣子，不是藍色的勾，寫「沒有完成，請看 app 畫面上的說明。」（[#367](https://github.com/iamreal-tw/iamreal/issues/367)）。後面兩種是自己按面板的「取消」，面板直接收起來，沒有這一句
   - 面板寫「讀取中」和「簽署中」時拿開，早一點和晚一點各試幾次，記下每次出現的是哪一種。PIN 還沒送出時，停在簽署的畫面，寫「卡片在讀取途中離開了手機。請再感應一次，感應時不要移動卡片。」；卡片已經接受 PIN 時，同一個畫面寫「卡片在感應途中離開了手機。PIN 碼還在，不用再輸入，請再感應一次。」；這兩種按「再感應一次」就接著做。剛好在送 PIN 的那一道指令途中拿開時，回到 PIN 的欄位，寫「感應在送出 PIN 碼的時候中斷了……」，PIN 要重新輸入。三種都不算 PIN 不正確，沒有送出任何紀錄
   - 拿開得太快，卡片還沒接上就離開時，面板會繼續等卡片。這時（或卡片還沒貼上去時）按面板的「取消」：回到按下之前的畫面，不寫原因，PIN 還在欄位裡
   - 卡片接上後、面板寫「讀取中」時按面板的「取消」：也回到按下之前的畫面（寫成「卡片在讀取途中離開了手機……」也記下來：系統告訴 app 的先後和預期的不同）
3. **換一張卡**：感應卡片 A，在卡片接受 PIN 之後拿開（畫面寫「PIN 碼還在」的那一種），再感應時換成另一張第二代的自然人憑證 B：畫面寫「這不是剛才讀到的那張卡片，PIN 碼沒有送出。請換回剛才那張卡片，再感應一次。」，按鈕「再感應一次」；換回 A 再感應就接著做，PIN 不用再輸入。第一次取得時，第 1 步感應 A、簽署時感應 B，寫的是同一句。拿開得不夠準、沒有出現那一種時，記下沒有試到
4. **離開 app**：在簽署的畫面輸入 PIN（還沒感應），切到別的 app 再回來：欄位是空的。面板等卡片時鎖上手機、再解鎖：也一樣，面板收起來了。到「確認公開」之後切到別的 app、5 分鐘內回來：還在「確認公開」，按下去做得完
5. **通知被拒絕**（[#364](https://github.com/iamreal-tw/iamreal/issues/364)）：先在系統的設定裡關掉這個 app 的通知（或第一次被問時按「不允許」）。主畫面還在詢問要不要提醒時，按那裡的「開啟提醒」，已經回答過就按「提醒我更新」；在選間隔和時刻那一頁按「開啟提醒」：那一頁留著，寫「沒有排定提醒：手機不允許這個 app 發通知。……」，什麼都沒存；按「取消」回到主畫面。到系統的設定裡允許通知，再按一次「提醒我更新」「開啟提醒」：回到主畫面，那一行右邊是下次提醒的日子
6. **掛上去的示範**（[#375](https://github.com/iamreal-tw/iamreal/issues/375)）：第一次取得時，走到「放到 Threads 個人檔案」（或從主畫面按「放到 Threads 個人檔案上」），示範停在第一格，按中間的「播放教學」才播，停在個人檔案多出來的那一行；看起來順不順（有沒有卡、掉格）。播的時候按右下角的「停止播放」直接到最後一格，小字變成「再看一次」；點示範本身也一樣。開著 VoiceOver：示範被唸成一句「示範：按「複製連結」……」，裡面的字和示範下面那一行不唸。系統的字體放到最大：字沒有被切掉

沒有在這張清單上的：輸入錯的 PIN（卡片回的還剩幾次、鎖住，只對模擬的卡片測過）、第一代的卡片（手上沒有）、別的 iPhone 機型、從 TestFlight 裝的 build。

## 上傳到 TestFlight

正式 app（Release，`tw.iamreal.app`）和測試 app（TestApp，`tw.iamreal.app.test`）只從 GitHub Actions 上傳（ADR-0036、ADR-0040），各一個工作流程：`.github/workflows/upload-ios.yml` 和 `upload-ios-test.yml`。兩個一樣只能手動觸發，維護者或維護者電腦上的 coding agent 在 `main` 上觸發：

```
gh workflow run upload-ios.yml --repo iamreal-tw/iamreal --ref main -f commit=<提交>   # 正式 app
gh workflow run upload-ios-test.yml --repo iamreal-tw/iamreal --ref main                # 測試 app
```

測試 app 建最新的 `main`；正式 app 建給的提交，那個提交要先上傳過測試 app，否則第一個工作 `tested` 在建置之前就停（「發正式版」，[`.github/README.md`「正式 app 只建上傳過測試 app 的提交」](../.github/README.md#正式-app-只建上傳過測試-app-的提交641)）。

兩個工作流程都只上傳 commit status `full-flow` 是成功的提交（兩個 app 的完整過卡流程在那個提交上通過，#837）：測試 app 的第一個工作 `full-flow` 檢查觸發時 `main` 最新的提交，正式 app 的 `tested` 檢查給的提交；不是成功的就在建置之前停下，訊息寫出原因（[`.github/README.md`「上傳的提交要有 `full-flow`」](../.github/README.md#上傳的提交要有-full-flow837)）。`main` 剛合併了 PR 時，最新的提交要等合併後的測試跑完才能上傳。

合併到 `main` 不會上傳。上傳成功之後，App Store Connect 處理完那個 build，TestFlight 的內部群組「維護者」自動收到（[#161](https://github.com/iamreal-tw/iamreal/issues/161)；測試 app 的 App Store Connect 那一筆和它的群組是 #485）。兩個工作流程用同一個 environment `app-test`、同一把金鑰。`build` 除了取出的提交（正式 app 是 `tested` 交下來的，測試 app 是最新的 `main`），只差在 archive 的那一步（`archive.sh` 帶不帶 `--test-app`、build 號碼）；`upload` 只差在描述檔和核對的識別碼；正式 app 在它們前面多一個 `tested`（下面「發正式版」）。識別碼來自組態（`Config/Test.xcconfig`），工作流程和 `archive.sh` 都不給；檢查的腳本（`check-app.sh`、`check-archive.sh`）照組態核對它是不是那一個。

### 工作

正式 app 的 `upload-ios.yml` 在這兩個工作前面多一個 `tested`，在 Ubuntu 的 runner 上確認給的提交上傳過測試 app（[`.github/README.md`「正式 app 只建上傳過測試 app 的提交」](../.github/README.md#正式-app-只建上傳過測試-app-的提交641)）；測試 app 沒有。

| | `build` | `upload` |
|---|---|---|
| 拿得到金鑰 | 不能 | 能：environment `app-test` 的 App Store Connect API 金鑰（開發者角色的團隊金鑰，#161）、Apple Distribution 發布憑證和描述檔（#143），那個 environment 只讓 `main` 上的執行拿 |
| 跑什麼 | 這個程式庫的程式：`build-core.sh device`，再 `archive.sh`（測試 app 是 `archive.sh --test-app`） | 不取出程式庫、不跑它的任何腳本：解開 `build` 交下來的 tar 檔，把團隊代號寫進 `ExportOptions.plist`，把發布憑證放進自己的鑰匙圈、裝好描述檔，先簽一次檢查 entitlement，再用 Xcode 的 `xcodebuild -exportArchive` 簽章、上傳 |
| 交出去的 | archive 包成一個 tar 檔（artifact 不保留檔案的權限），加 `ExportOptions.plist` | 上傳到 App Store Connect |

- **`archive.sh`** 做 Release（帶 `--test-app` 時 TestApp）的 archive，不簽章（`CODE_SIGNING_ALLOWED=NO`；這個工作沒有能簽章的東西），最後跑 `check-archive.sh`。建置時 `check-app.sh` 照常當最後一個建置階段跑。
- **archive 之後用 entitlement 檔簽一個 ad hoc 的章。** 沒有簽章的 archive 裡沒有 entitlement，Xcode 匯出時只用它在 app 上找得到的：第一次手動簽章（[run 46001796708](https://github.com/iamreal-tw/iamreal/actions/runs/46001796708)，#143）簽出來的 app 沒有 NFC，`upload` 的檢查擋下了。所以 `build` 在 `archive.sh` 之後跑 `codesign --sign -`（ad hoc：不用金鑰、不用團隊）帶 `Config/IamrealApp.entitlements`，交下去的 app 就帶著 entitlement；`upload` 的匯出再用發布憑證重簽。
- **`check-archive.sh`** 確認要上傳的就是那一個 app：識別碼 `tw.iamreal.app`（帶 `--test-app` 時 `tw.iamreal.app.test`）；版本和 build 是給它的那兩個數字，app 裡和 archive 自己的紀錄都是；app 有圖示（App Store Connect 不收沒有圖示的 build）；app 裡只有執行檔、Xcode 放的 `Info.plist`、`PkgInfo`、編好的圖示（`Assets.car` 和給舊版 iOS、給 iPad 相容模式的兩張 PNG）和「包進 app 的檔案」那張表的每一個（privacy manifest 也在裡面），沒有測試（`PlugIns/`，假卡片在裡面）、沒有別的檔，執行檔裡沒有 `FakeCard`；再以那個組態跑一次 `check-app.sh`（build 號碼在那個 app 的範圍裡、連測試網站、沒有正式網站的網址、沒有測試用的函式庫 `idc_testing_session_open`、內建的檔和程式庫的相同）。卡片簽哪一份證明紀錄的場合字串，執行檔裡看不出來（兩條都寫死在核心）；它跟著網址走：`App/AppEnvironment.swift` 在同一個編譯條件底下定網址和證明紀錄，執行檔裡是測試網站的網址，所以編進去的是測試那一支，而 `Tests/BuildTests.swift` 確認那一支簽 `iamreal-test:public:0`。
- **簽章用維護者做的發布憑證，手動簽章**（[#143](https://github.com/iamreal-tw/iamreal/issues/143)）。開發者角色的 API 金鑰用不了 Apple 代管的發布憑證（第一次執行 [run 45933174888](https://github.com/iamreal-tw/iamreal/actions/runs/45933174888)：「You haven't been given access to cloud-managed distribution certificates」），API 金鑰也沒有地方另外給這個權限；它也不能建發布用的描述檔（[Roles](https://developer.apple.com/help/account/access/roles/)：「Create and delete distribution provisioning profiles」開發者那一欄是空的）。所以照 ADR-0036 的備案，維護者做一張 Apple Distribution 憑證和兩份 App Store 描述檔（兩個 app 各一份），放進 `app-test`，`ExportOptions.plist` 寫 `signingStyle` `manual`、`signingCertificate` `Apple Distribution`，描述檔在 `upload` 裡照識別碼寫進 `provisioningProfiles`。API 金鑰只用來上傳。不改用 App Manager 或 Admin 角色的金鑰：兩個都能送審（同一頁的「Submit apps」）。
- **`app-test` 裡簽章用的 secret**：

  | 名稱 | 內容 | 哪個工作流程用 |
  |---|---|---|
  | `IOS_DIST_P12_BASE64` | Apple Distribution 憑證和它的私鑰，`.p12`，base64 | 兩個 |
  | `IOS_DIST_P12_PASSWORD` | `.p12` 的密碼 | 兩個 |
  | `IOS_APPSTORE_PROFILE_BASE64` | `tw.iamreal.app` 的 App Store 描述檔，base64 | `upload-ios.yml` |
  | `IOS_TEST_APPSTORE_PROFILE_BASE64` | `tw.iamreal.app.test` 的 App Store 描述檔，base64 | `upload-ios-test.yml` |

  描述檔要包含 NFC Tag Reading 和 Associated Domains：`upload` 檢查描述檔是這個 app、這個團隊，允許 NFC 的 `TAG`，而且有 Associated Domains，不是就停。App ID 的能力改了，描述檔就失效要重做（[Enable app capabilities](https://developer.apple.com/help/account/identifiers/enable-app-capabilities/)：「Provisioning profiles that contain a modified App ID become invalid.」）。
- **憑證和描述檔有到期日，到期前要換。** 到期日在 Apple Developer 網站的 Certificates、Profiles 頁上看得到；換的時候維護者重做、換掉上面的 secret。`.p12` 用「鑰匙圈存取」匯出：OpenSSL 3 預設的加密方式做的 `.p12`，`security import` 可能讀不了。撤銷憑證時，App Store 上的 app 不受影響，但已經上傳、還沒送審的 build 可能變成無效（[Certificates overview](https://developer.apple.com/help/account/certificates/certificates-overview/)）。
- **先簽一次、不上傳，檢查 entitlement。** Xcode 簽出來的 entitlement 要到這裡才看得到；`upload` 先用 `destination` `export` 簽一次，從簽好的 app 讀出 entitlement，要和 `Config/IamrealApp.entitlements` 相同，不多不少：`com.apple.developer.nfc.readersession.formats` 剛好是 `TAG` 一個，`com.apple.developer.associated-domains` 剛好是 `applinks:test-app.iamreal.tw` 一個（「app 網域」）；識別碼要對，才往下簽章上傳。
- **團隊代號**是 environment `app-test` 的 variable `APPLE_TEAM_ID`（不是 secret：每個簽過的 app 裡都看得到它）。archive 只有 ad hoc 的章、沒有團隊，匯出要知道用哪個團隊（`xcodebuild -help`：`teamID`「Defaults to the team used to build the archive」）。沒有設這個 variable，`upload` 在拿到金鑰之前就失敗。團隊代號不寫進程式庫（「怎麼用線裝到手機」）。
- **`manageAppVersionAndBuildNumber` 是 `false`**：版本和 build 用 `archive.sh` 給的，Xcode 不另外改。`uploadSymbols` 是 `true`：Apple 收到當機報告時能還原成函式名稱（[#94](https://github.com/iamreal-tw/iamreal/issues/94)：當機只看商店自己的報告）。

### 版本和 build

- **版本是觸發那一天的台灣日期**，年.月.日、不補零，例如 `2026.11.5`、`2026.11.21`。App Store Connect 的版本只收三個整數（[`CFBundleShortVersionString`](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleshortversionstring)：「The required format is three period-separated integers」），所以同一天上傳第二次不加 `.1`（網站的標籤才加，ADR-0029），版本相同，靠 build 分（ADR-0036）。TestFlight 同一個版本可以有好幾個 build。
- **build 號碼，三種 app 各一段**（ADR-0040「測試網站的最低版本」）：
  - 正式 app：`upload-ios.yml` 的執行編號（`GITHUB_RUN_NUMBER`），1 到 999,999
  - 測試 app：`upload-ios-test.yml` 的執行編號加 1,000,000，1,000,000 到 1,999,999
  - 開發用 build：專案檔 Debug 的 `CURRENT_PROJECT_VERSION`，固定 2,000,000

  為什麼這樣編：測試網站的最低版本（ADR-0035）只分 Android 和 iOS，不分是哪一個 app。上線那天測試網站的最低版本調到 1,000,000，擋下還連著測試網站的正式 app 舊 build，而測試 app 和開發用 build 的號碼都比它大，照樣能過卡。測試 app 的上傳另外一個工作流程，是因為執行編號各自數，兩個 app 的號碼不會交錯。`check-app.sh` 在每次建置時擋住範圍外的號碼，archive 也一樣（`check-archive.sh` 再以那個組態跑它）。開發用 build 每次都是同一個號碼，裝新的會蓋掉舊的
- **執行編號每次觸發加一**，同一次執行重跑時不變。重跑一個已經傳上去的執行，App Store Connect 會拒收同一個 build；要再傳就重新觸發一次。
- **執行編號跟著工作流程走。** `upload-ios.yml` 或 `upload-ios-test.yml` 改名、或刪掉再加回來，GitHub 當成新的工作流程，編號從 1 重來，比 App Store Connect 上已有的小，上傳會被拒。到那時候在那個工作流程給 `archive.sh` 的 build 加上一個固定的數（上一次的 build），並寫在這裡；加了之後還是要在那個 app 的範圍裡。沒有改成從 App Store Connect 讀最新的 build 再加一：`build` 沒有金鑰，build 要在建置時寫進 app。

### 合併後才驗得到的

這個工作流程只在 `main` 上、手動觸發才跑，拉取請求的檢查跑不到上傳的那一半：

- `build` 交下去的 tar 檔、`upload` 解開它和把團隊代號寫進 `ExportOptions.plist`：第一次執行（run 45933174888）都跑過了，失敗在之後的簽章
- `build` 的指令：`checks-ios.yml` 每次用同樣的 `archive.sh` 做一次 archive、跑 `check-archive-test.sh`，所以拉取請求時就看得到；它沒有包成 tar 檔交下去
- `upload` 的手動簽章：鑰匙圈、描述檔、Xcode 簽章在 run 46001796708 都跑過了；還沒跑到的是開發者角色的金鑰能不能上傳（[Roles](https://developer.apple.com/help/account/access/roles/) 的「Upload builds」開發者那一欄寫要有 Certificates, Identifiers & Profiles 的權限，API 金鑰算不算有，文件沒有寫）、App Store Connect 收不收這個 build
- app 網域的 entitlement（#532）：Xcode 用重發的描述檔重簽時帶不帶上 `applinks:test-app.iamreal.tw`，要等 entitlement 進了 `main` 之後兩個工作流程各跑一次才看得到；`upload` 先簽一次的那一步會看
- 讀卡的 entitlement（`Config/IamrealApp.entitlements`，[#174](https://github.com/iamreal-tw/iamreal/issues/174)）：沒有 ad hoc 簽章時，Xcode 簽出來的 app 沒有 NFC（run 46001796708）。有了 ad hoc 簽章之後，Xcode 重簽時會不會照它帶上 NFC，`upload` 先簽一次的那一步會看；不會的話那一步失敗，不會上傳

### 上傳之後維護者做的

- **第一次觸發之前**：在 environment `app-test` 加 variable `APPLE_TEAM_ID`（團隊代號，2026-11-27 加了），和上面「簽章用的 secret」那張表的 secret（測試 app 的描述檔要等它的 App ID 註冊，#485）。

- **出口管制的加密問題：已經寫在 `Config/Info.plist`，不用每個 build 回答。** App Store Connect 問「App 會使用哪種加密演算法？」，維護者 2026-11-27 對 build 3 選「未使用上方提及的任一種演算法」：app 拿來保密的加密只有連伺服器的 HTTPS（`URLSession`）和卡片安全通道的 AES-128、AES-CMAC（`App/CardChannel.swift` 經由系統的 CommonCrypto），都是系統的加密；`device-core/` 執行的只有雜湊、驗簽章和零知識證明。連結進來的零知識證明程式庫裡有 AES 的實作（Noir 的求解器依賴的 `aes`、`cbc` 套件，Barretenberg 的 `AES128Constraint`），但我們的電路沒有用 AES，這段程式不會執行，也不拿來保護任何資料；維護者知道這一點，仍然選上面那個答案（2026-11-28）。所以 `ITSAppUsesNonExemptEncryption` 是 `NO`：Apple 寫 `NO` 表示 app「including any third-party libraries you link against—either uses no encryption, or only uses encryption that’s exempt from export compliance requirements」（[ITSAppUsesNonExemptEncryption](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)）。app 改用別的加密、或電路用到 AES 時，回頭重看這一項。
- **對外測試的群組**：第一個 build 上傳之後才能建，關掉截圖回饋（#161）。

## 發正式版

正式 app 上傳的 build，一定是從上傳過測試 app 的那一個提交建置的（ADR-0040「誰上傳、誰發布」）。每次發正式版照這個順序做；上線前，每次上傳正式 app（現在給測試者的 TestFlight）也一樣，先用同一個提交上傳一次測試 app。

1. 要發的改動合併到 `main`
2. 上傳測試 app（`gh workflow run upload-ios-test.yml --repo iamreal-tw/iamreal --ref main`），從 TestFlight 裝，在測試網站上測
3. 用同一個提交上傳正式 app，到 TestFlight。測試 app 那次上傳的提交，在那次執行的頁面上看得到，也可以這樣列出來：

   ```
   gh run list --repo iamreal-tw/iamreal --workflow upload-ios-test.yml --branch main --status success --limit 5 --json headSha,createdAt,url
   gh workflow run upload-ios.yml --repo iamreal-tw/iamreal --ref main -f commit=<提交>
   ```

   給的提交不在 `main` 的歷史裡，或 `upload-ios-test.yml` 沒有在它上面成功跑過，第一個工作 `tested` 就停下來，訊息寫出停下的原因
4. 從 TestFlight 裝那一個 build，在正式網站上照下面的清單試
5. 在 App Store Connect 用那一個 build 送 App Store 審查
6. 在那個提交推標籤 `ios/v…`（ADR-0036「版本號和標籤」）

清單（從商店裝的那一個 build，維護者用自己的手機和卡片）：

1. 打開 app，看版本：「設定」的「版本」是「日期（build 號碼）」（`design/copy/app.md`「設定」）。日期是正式 app 上傳那天的台灣日期，build 號碼是 `upload-ios.yml` 那次執行的編號；再到 TestFlight 裡核對同一個 build 號碼
2. 在主畫面按「更新島民證明」，輸入 PIN 碼，感應維護者自己的卡片：卡片感應一次就簽好。這支手機沒有記著島民證明時，主畫面沒有這個按鈕，改成按「取得我的島民證明」：感應卡片，填卡片現在的帳號，輸入 PIN 碼，再感應一次，到「確認公開」（第 4 步，共 4 步）按下按鈕
3. 拿開卡片之後不用再按：app 查到卡片的現況，算好證明送出，回到主畫面
4. 主畫面寫「島民證明更新好了」。這會寫進一筆真的紀錄，只更新上次過卡日，不用掉更換的次數。卡片在那一份證明紀錄上還沒有宣告時（例如正式網站第一次發版），改成按「取得我的島民證明」，走完六個畫面，這一次是新宣告

上線前正式 app 還連測試網站，清單第 4 項寫進的是測試的證明紀錄；清單照樣走一次。

## 工具和版本

版本都釘死；沒有任何套件管理工具裝進來的東西。

- **Xcode 27.2**（build 27B52）。拉取請求的檢查用 GitHub 的 `xcode-27` runner 上 `/Applications/Xcode_27.2.app` 那一份，同一個 build（來源見 `.github/README.md`）
- **Rust**：`device-core/rust-toolchain.toml` 的那一版，加 `aarch64-apple-ios-sim`、`aarch64-apple-ios` 兩個 target
- **Barretenberg 6.0.0 的靜態函式庫、參數檔**：下載後核對 `device-core/barretenberg.sha256`、`device-core/crs.sha256`
- 專案檔是手寫的，不用產生專案的工具；沒有 CocoaPods、Swift Package、Carthage

顯示的版本用日期（`MARKETING_VERSION`），`build`（`CURRENT_PROJECT_VERSION`）是遞增的整數（ADR-0036），三種 app 各一段（「版本和 build」）。上傳的 build 由 `archive.sh` 在建置時給（「上傳到 TestFlight」）；專案檔裡的固定值是用線裝的開發用 build 的 2,000,000，和不經 `archive.sh` 建置時正式 app 的 1、測試 app 的 1,000,000。
