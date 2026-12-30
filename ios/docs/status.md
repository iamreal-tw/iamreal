## 現在有什麼

過卡的畫面和流程（[#170](https://github.com/iamreal-tw/iamreal/issues/170)），輸入 PIN 和感應在同一個畫面（[#1004](https://github.com/iamreal-tw/iamreal/issues/1004)、[#1014](https://github.com/iamreal-tw/iamreal/issues/1014)），順序和 Android 相同。第一次取得時，在這之前多感應一次：這一次不用 PIN，app 讀取憑證、檢查憑證，並確認卡片沒有被停用。簽署的那一次感應裡，app 讀憑證、檢查憑證，通過了才把 PIN 送給卡片，卡片簽好場合字串和宣告碼。拿開卡片之後，app 檢查廢止清冊，通過了才向後端查卡片的現況。簽章保存在記憶體。查到現況之後，取得島民證明、改帳號、停用島民證明都會停在「確認公開」「確認停用」的畫面，持卡人按下按鈕，app 才計算證明並送出，這時不用再感應卡片；更新時，卡片的現況和簽署的畫面寫的內容完全相同，app 就直接計算並送出。按「取消」時，app 清除簽章。卡片用 iPhone 的 NFC 讀（[#174](https://github.com/iamreal-tw/iamreal/issues/174)）：每一次感應是系統的一個讀卡面板，讀憑證不用 PIN；簽章前先和第二代卡片建立安全通道（`spec/card-channel.md`），才送 PIN。畫面和啟動畫面照 `design/screens/` 的 `card-proof-app-*`、`app-splash-phone.png`（[#296](https://github.com/iamreal-tw/iamreal/issues/296)），「感應卡片」的畫面有感應位置的示範（`card-proof-app-2-read-iphone-phone.png`，下面「感應位置的示範」）。每次過卡經過哪幾個畫面，由持卡人在 app 裡按下什麼決定（下面「來意和步數」）。本文件所說的「第 4 步」「第 5 步」，指的是 `design/copy/card-proof.md` 兩節標題的編號（你的帳號、確認），不是畫面上寫的步數。每個畫面的字和第 4 步的分流照 `design/copy/card-proof.md`（[#363](https://github.com/iamreal-tw/iamreal/issues/363)）：主畫面的「找附近的戶政事務所」交給 iPhone 的地圖搜尋「戶政事務所」（地圖的連結 `https://maps.apple.com/?q=…`，app 不要位置的權限），另一個連結用瀏覽器開內政部憑證管理中心的網站；第 4 步在輸入 PIN 之前只有填帳號的欄位；查到卡片的現況之後再到這一步時，卡片沒有宣告就只有填帳號的欄位，已經有宣告時主按鈕是「更新島民證明」，下面是「改成別的帳號」和「停用 @alice 的島民證明」；這張卡片今天已經到了一天的上限時，一進到這個畫面就清除 PIN 和簽章，下面是「打開你的島民證明看看。」和「重新放上連結」「回到開頭」，「重新放上連結」在 app 裡打開「放到 Threads 個人檔案」，帳號是這張卡片現在宣告的帳號（畫面上不寫步數；「上一步」回到第 4 步）。過卡提醒和設定（[#298](https://github.com/iamreal-tw/iamreal/issues/298)，照 [#93](https://github.com/iamreal-tw/iamreal/issues/93)）照 `design/screens/` 的 `app-reminder-*`、`app-settings-phone.png`：提醒是手機自己排的本機通知。送出之後，原本沒有帳號的卡片到「選一張卡面」；帳號是新填的或改過的時候，再進入「放到 Threads 個人檔案」；其他的直接回到主畫面（[#741](https://github.com/iamreal-tw/iamreal/issues/741)）；分享和提醒都在主畫面，不在流程裡。「選一張卡面」和「放到 Threads 個人檔案」沒有「上一步」。填帳號和 PIN 時，鍵盤右下角的鍵是「完成」，按了收起鍵盤（`card-proof.md`「app：鍵盤」）。按了按鈕到另一頁（另一步，或同一步標題不同的一頁；第 4 步的「改成別的帳號」「修改帳號清單」各算一頁；從提醒的通知打開主畫面也算，最上面那一句才看得到）時，整頁重新畫、從頂端開始，不帶動畫：上一頁的東西（同一個位置的按鈕、捲到哪裡、示範播到第幾步）一樣都不留到下一頁（`Screen.page`）。Android 每一步重新組畫面，同一步裡的幾頁（第 4 步）不重組，但它換頁本來就沒有動畫，看起來一樣。同一頁裡的變化（打字、進度、「已複製」）也直接換。設定頁、選間隔和時刻的那一頁和過卡畫面互換時同樣不帶動畫。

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
- 卡片簽的清單，是感應之前就決定的（`CardProofModel.listBefore`）：取得和改成別的帳號是剛才填的帳號；更新和換卡面是手機記著的那個帳號；停用島民證明時是空清單。填帳號時還沒有查卡片的現況，所以只檢查帳號的寫法
- 卡片的現況和按的按鈕對不上時，app 不送出紀錄，回到「你的 Threads 帳號」（`Intent.isWhatWasPressed`、`CardProofModel.cardStateKnown`）。哪些情況算對不上，列在 `card-proof.md`「app 的來意和步數」。按「取得我的島民證明」而填的正好是卡片現在的帳號時，帳號不變，直接到「確認公開」（第 4 步，共 4 步）
- 回到「你的 Threads 帳號」之後，畫面照卡片的現況顯示：沒有帳號時是填帳號的欄位，有帳號時是三個選擇（從設定進入停用島民證明的流程時，只有停用島民證明這一個選項；按改到別的帳號時是填新帳號的畫面，按「上一步」才看到三個選擇）。選的清單和卡片簽過的相同，就直接到「確認」；不同時，按鈕下面寫著要再感應一次；持卡人再感應一次，app 把記憶體裡的 PIN 送給卡片，卡片重新簽宣告碼（題目是同一個）
- 步數在查到卡片的現況之前照按的按鈕計算；更新和換卡面一個畫面做完，不寫步數。回到「你的 Threads 帳號」時：第一次取得是第 2 步，改成別的帳號是第 1 步；停用島民證明會多出這一步，這個畫面是第 2 步；更新、換卡面從這時起才寫步數，這個畫面也是第 2 步。原本沒有帳號的卡片，確認之後有「選一張卡面」；帳號是新的或改過時，確認之後有「放到 Threads 個人檔案」；其他情況，確認就是最後一步。送出之後，改依後端記錄的結果計算（`Route.place`）
- 在「確認」按「上一步」回到「你的 Threads 帳號」，顯示卡片的現況。這時簽章還在，選回卡片簽過的清單不用再感應；PIN 已經清除了，選別的清單時要重新輸入 PIN，再感應一次。這時簽署的畫面，更新、換卡面、停用島民證明寫的是「你的 Threads 帳號」的那一步，不往回跳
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
| 送出之後 65 秒沒有收到回應或連線中斷，或再送同一筆而後端回「題目用過了」（`challenge_used`）、過期（`challenge_unknown`） | 送出 30 秒時畫面先寫還沒有收到回應。之後自動用先前那一個請求再查一次現況，畫面寫還在確認（`CardProofFlow.foundInCardState`）。現況和送出的清單相同、日期是這一筆的日期，就當作送出成功。沒有收到回應時還要比查現況時多了當天的紀錄：同一天用同一份清單更新過的卡片，只比清單和日期會誤判。沒有收到回應而查不到，或現況讀不到：可以按「再試一次」重送同一筆。後端說題目用過了或過期，而現況不同：停下來，不能重送。後端這次記了什麼、順序號碼、換卡面的許可都不知道，畫面和回應讀不懂時相同 |
| 卡片簽完滿 5 分鐘還沒按確認 | 5 分鐘從卡片簽好兩段的那一次感應算起，檢查廢止清冊、查現況的時間算在內，多感應的一次不會重新計算。app 清除簽章，還留著等再感應的 PIN 也一起清除，回到主畫面，上面寫原因。請求或感應做到一半時也一樣：面板以失敗收起來，之後才到的回答不再有作用。最後半分鐘不開始多感應的那一次，還在等卡片的面板收起來，一樣回到主畫面（`CardProofFlow.lastTapSeconds`，和 Android 相同）；及時貼上卡片後，送出 VERIFY 前還會再核對期限。若讀卡或建立安全通道時到期，app 會清除 PIN 並結束感應。app 每秒檢查一次時間，打開面板之前、卡片貼上來要送出 PIN 的那一刻、app 回到前景的那一刻再各檢查一次。按下「確認」的按鈕之後就不再計時，算證明和送出會做完 |
| app 被系統結束 | 從主畫面重新開始（[PIN、憑證、簽章在哪裡的「不寫磁碟」](#pin憑證簽章在哪裡)） |
| 這一版比 `config` 的最低版本舊（`min_app`，由核心的 `idc_min_app` 讀，`spec/min-app.md`） | 起算日之前：主畫面最上面提醒（在過卡提醒的那一段上面），照常過卡。起算日當天起：整個畫面換掉主畫面，沒有任何通到感應或 PIN 的按鈕；打開 app、回到 app、回到主畫面、開始一次過卡、按下感應的按鈕的時候各看一次；`config` 之後說可以了，畫面換回主畫面 |
| `min_app` 讀不懂（包括 app 自己的 build number 不是整數） | 和 `config` 讀不懂相同：留在主畫面，最上面寫原因，不問 PIN、不讀卡 |
| 手機不能讀卡（沒有 NFC） | 整個畫面換掉主畫面 |

「到 App Store 更新」開的是正式 app（`tw.iamreal.app`，ADR-0036）在 App Store 的頁面，`https://apps.apple.com/app/id<數字>`。TestFlight 和 App Store 是 App Store Connect 的同一筆，所以數字只有一個，連測試網站或正式網站都一樣：

- **數字是 `6837606453`**，寫在 `App/AppEnvironment.swift` 的 `storeAppID`（一行；只有數字，不帶 `id`）。它是 App Store Connect 正式 app 的「App 資訊」裡的 Apple ID，不是密鑰。要換就改那一行。
- **正式 app（Release）** 在那兩個畫面有「到 App Store 更新」的按鈕。`storeAppID` 是 `nil` 時沒有按鈕，句子照舊。
- **測試 app（TestApp，`tw.iamreal.app.test`）和開發用 build（Debug，`tw.iamreal.app.dev`）沒有按鈕**（#484）：測試 app 永遠不上 App Store，開發用 build 不在任何商店；那個號碼的頁面是正式 app 的，在那裡更新不會讓這兩個變新。測試 app 從 TestFlight 更新；開發用 build 太舊時，從新的原始碼再用線裝一次（[怎麼用線裝到手機](install-by-cable.md)）。畫面上的句子不分 app，照樣寫到 App Store 更新，不加新的字。

感應位置的示範（[#376](https://github.com/iamreal-tw/iamreal/issues/376)）在第一次取得的第 1 步「感應卡片」：進到這個畫面就開始，三輪（10.55 秒）後停在卡片貼好的那一格；示範框右下角一行小字（「停止播放」「再看一次」），點示範本身也一樣。按鈕在示範上面，由上往下照號碼做。按了感應的按鈕、等卡片的時候，示範在畫面上半，下面是系統的面板；感應到卡片就換成清單。簽署的畫面按了按鈕之後也一樣。停下來時清單在上、按鈕在下；面板被取消時，回到按下之前的畫面（`design/copy/card-proof.md`「app：每個畫面」）。減少動態時照樣播，對 VoiceOver 是一句說明（`app_demo.sense_iphone`）。

「放到 Threads 個人檔案」的連結下面是「複製連結」和「打開 Threads」，左右並排，位置和示範的第一格相同（[#1000](https://github.com/iamreal-tw/iamreal/issues/1000)）；示範第一格的兩顆和它們同一份外觀（`CardProofView.swift` 的 `ButtonLook`）、同高、一樣寬、間距相同，按鈕的樣式改了，示範跟著變，只有字是固定的大小（[#1803](https://github.com/iamreal-tw/iamreal/issues/1803)）；按鈕下面有掛上去的示範（[#375](https://github.com/iamreal-tw/iamreal/issues/375)，[#369](https://github.com/iamreal-tw/iamreal/issues/369)；`design/copy/card-proof.md`「示範」、`design/motion/README.md`）：五個示意畫面由左到右排成一列，鏡頭從按「複製連結」一路帶到個人檔案多出來的那一行，20.7 秒，帳號和網址是這張島民證明自己的，回程是按「連結」那一頁右上角的「完成」（iPhone 的做法）。示範不會自己開始：停在第一格，蓋一層半透明的淺灰，中間有一顆「播放教學」按鈕，整張第一格都按得到，按了才從頭播一次（和網頁 `/hang` 相同，[#882](https://github.com/iamreal-tw/iamreal/issues/882)）；按了之後示範框右下角才有一行小字，播的時候是「停止播放」（按了直接到最後一格），停了或播完是「再看一次」，點示範本身也一樣；示範下面一行字跟著示範的畫面換（`card-proof.md`「6. 掛上去」app 段的表），停在最後一格時是結果那一行。系統設定減少動態時照樣播，看的人用「停止播放」停下來（#369 的決定）。對 VoiceOver 整段示範是一句說明（完整的步驟），示範下面那一行不唸。卡片在 Threads 上沒有帳號時沒有示範。沒有加任何程式庫：示意畫面是 SwiftUI 自己的元件，每一格的時間來自系統的 `TimelineView`。一步最下面的兩顆按鈕也左右並排，往下走的那一顆在右，任一顆的字在半寬裡放不下一行、或三顆時上下排、往下走的在上；主畫面的「分享到 Threads」和分享符號的小按鈕排成一排（`design/DESIGN.md`「按鈕」，`CardProofView.swift` 的 `ButtonRow`、`Screen.top`、`Screen.beside`）。iOS 15 沒有辦法問系統按鈕的字有多寬，一律上下排。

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
| `App/Mark.swift` | 記號：斜放的卡片和從後面站起來的島，和 `web/src/ui/logo.tsx` 同一張圖、同一份輪廓 |
| `App/SplashView.swift` | 啟動畫面：記號和「島民證明 │ iamreal.tw」（`design/copy/app.json`）。打開 app 時顯示一秒，同時向後端拿 `config`。系統自己的啟動畫面沒有改（它只能放圖片和底色，改它要動專案檔） |
| `App/Copy.swift`、`App/Platforms.swift` | 句子從 `design/copy/card-proof.json` 讀，不屬於過卡的從 `design/copy/app.json` 讀（兩個檔都原樣包進 app）；Threads 的名稱、`@`、怎麼整理輸入的帳號、個人檔案的網址寫死在 app |
| `App/CRLNumbers.swift` | 每一把發證金鑰用過的最高清冊編號。公開的數字；過卡之後 app 留下來的，除了它只有提醒的四樣和「問過了」的記號、過卡裝置編號和島民證明公開的內容 |
| `App/KeptProof.swift` | 手機記著的島民證明（ADR-0016「app 在手機上留下什麼」，#736）：最近一次在這支手機上取得的島民證明公開的內容（短編號、帳號、第幾張、上次用自然人憑證簽署的日期、卡面、卡的圖和它的版本號），和換卡面的許可（「換卡面的許可」），存成 Application Support 裡的 `kept-proof.json`，設 `isExcludedFromBackup`（不進 iCloud 和電腦的備份；`UserDefaults` 會進備份，不能單獨排除）。打開 app 不向後端拿這張島民證明（`config` 照舊拿）；做完一次流程時存下，接著和往下拉時一樣查詢 `card-page`；送出的回應裡已經有卡的圖的版本號，所以 app 同時取得 `card-image`（#880）；換卡面時存下後端回的版本號，不是因為許可而沒有換成、或預覽還沒來時，也問 `card-page`；圖還沒有或換了版本才拿 `card-image`，短編號都放在請求的內容裡。後端說沒有這一張，或短編號對到的卡片裡沒有記著的第幾張，就刪掉；設定裡「讓這支手機忘記這張島民證明」也是，主畫面跟著回到還沒有島民證明的樣子 |
| `App/HomeScreens.swift`、`App/HomeView.swift` | 主畫面（`design/copy/app.md`「主畫面」）：還沒有島民證明時是介紹（排法和手機上的網站首頁相同；圖裡的卡是 `design/screens/proof-og-image.png`，原樣包進 app），有的時候是卡、上次用自然人憑證簽署是幾天前（超過 90 天換成琥珀色那一句，主要的按鈕換成「更新島民證明」）、分享和次要的幾行；往下拉重新整理（iOS 15 沒有 `refreshable` 的捲動畫面，`PullToRefresh` 自己做），給螢幕閱讀器的是卡上的「重新整理」動作 |
| `App/CardLanding.swift` | 剛做完一次過卡時，主畫面的卡放到桌上的動畫：每一個時刻的位置、大小、角度、影子，數字和 Android 的 `ui/CardLanding.kt` 相同（`CardLandingTests`） |
| `App/Faces.swift`、`App/FaceChoosing.swift`、`App/FacePictures.swift`、`App/FaceScreens.swift`、`App/FacesView.swift` | 選卡面（[#729](https://github.com/iamreal-tw/iamreal/issues/729)、[#1015](https://github.com/iamreal-tw/iamreal/issues/1015)，`design/copy/card-proof.md`「你的島民證明和卡面」的 app 段）。兩個畫面用同一組零件：卡固定在上面，下面是伺服器回的分類和格狀的清單，左右滑換到下一類、上一類。點一張卡面只換預覽：卡換成伺服器用這張卡面畫的圖（`face-preview`）；收到圖之前，app 顯示那張卡面的縮圖，位置和伺服器畫的圖裡的卡相同（#880）。**「選一張卡面」**：原本沒有帳號的卡片，送出成功後的畫面。按「選這張卡面」才送出換卡面的請求（`card-face`），帶著證明送出成功時收到的許可，伺服器換好才到「放到 Threads 個人檔案」；沒有點別張時什麼都不送，直接往下；沒有換成時留在這個畫面寫原因，卡是原本的，可以再點一張或直接往下。**「卡面」頁**：從主畫面的「換一張卡面」打開。有許可時，伺服器現在的那一張寫「使用中」，按鈕是「上一步」和「換成這一張」（[#1001](https://github.com/iamreal-tw/iamreal/issues/1001)）：「換成這一張」送出 `card-face`，等伺服器換好才回到主畫面，沒換成時留在這一頁寫原因；「上一步」什麼都不送，沒有網路也離得開。沒有許可時（從來沒有、過了到期時刻、後端不收了），按鈕是「上一步」和「更新島民證明後換上」排成一排，一打開就問一次 `card-page` 這張卡今天的筆數（只問，記著的島民證明不改），到上限就寫明天才能換、按鈕不能按，問不到就照常；頁面開著時許可過了，再點一張就換成這個樣子，不感應卡片；用存著的許可按「換成這一張」、後端才說不收時也換成這個樣子，點的那一張留著當預覽，不寫錯誤。許可存在哪裡、什麼時候刪見下面「換卡面的許可」（[#902](https://github.com/iamreal-tw/iamreal/issues/902)）。按「更新島民證明後換上」就是更新島民證明，簽署的畫面最上面寫著換成哪一張（`Screen.underWay`）；送出成功後自動用新的許可選挑好的卡面，回到主畫面，沒有換成時主畫面寫 `app_faces.not_changed`。清單和圖由 `App/FacePictures.swift` 取得（#880）：「確認公開」出現時，app 先取得清單和第一類的縮圖（這兩種請求對每個人都相同，不帶短編號和帳號）；正在看的那一類最先，接著是左右兩類，由上到下，同時最多取得 4 張；預覽在點選後才取得。署名有 `https:` 的連結時是連結，交給系統用瀏覽器打開。縮圖和還沒換成的卡面、預覽都只在記憶體裡；手機收到伺服器換好的回應時，先記下新的卡面和版本號（`KeptProofs.chose`）才往下，所以回到主畫面，卡和分享的連結是新的；app 在收到回應之前被系統結束時，手機上還是原本的版本號，往下拉才更新；預覽還沒來時再問一次 `card-page` 和 `card-image` |
| `App/Counts.swift` | 使用統計：過卡裝置編號（換的規則在核心）、一次過卡的嘗試、`CardProofFlow.Stop` 對到表上的原因（見「PIN、憑證、簽章在哪裡」的使用統計那一點） |
| `App/Reminder.swift` | 過卡提醒：下次提醒的日子怎麼算（間隔是整數週，落在同一個星期幾；選日期；一週後再提醒；每次過卡完成重排），和手機上存的四樣（開關、間隔、時刻、下次提醒的日子，存在偏好設定，關掉就一起刪掉，只留「問過了」的記號；ADR-0016「app 在手機上留下什麼」，哪幾項列在 `docs/api/card-proof/on-the-phone.md`） |
| `App/ReminderScreens.swift`、`App/ReminderPages.swift`、`App/ReminderViews.swift` | 提醒的畫面：日子和時刻的寫法、選間隔和時刻、設定、從通知點進來的主畫面上面那一段（句子從 `design/copy/app.json` 讀）；兩個畫面的按鈕要做的事；系統的通知（`UNUserNotificationCenter`，通知上有「一週後再提醒我」）。通知的權限在持卡人於選間隔和時刻那一頁按「開啟提醒」時才要（主畫面的「提醒我更新」和詢問的區塊都先到那一頁，關掉提醒也在那一頁）；系統不允許時什麼都不存，留在那一頁說明。點通知打開主畫面；正在過卡（可能有 PIN 在記憶體裡）時不丟掉，主畫面上面那一段等回到主畫面才出現，過完卡就不再出現。app 開著的時候通知照樣跳出來 |
| `App/Feedback.swift`、`App/FeedbackView.swift` | 意見回饋（[#619](https://github.com/iamreal-tw/iamreal/issues/619)，`design/copy/app.md`「意見回饋」，ADR-0041）：表單、截圖在手機上重新編碼、送到 `POST /api/v1/feedback`（`docs/api/feedback.md`）。見[PIN、憑證、簽章在哪裡的「意見回饋」](#pin憑證簽章在哪裡) |
| `App/Keyboard.swift` | 有輸入框的畫面收起鍵盤的方式（現在是意見回饋）：往下拖畫面把鍵盤拉下來（`scrollDismissesKeyboard`，iOS 16 起），點輸入框以外的地方收起（視窗上的點按，不吃掉按鈕的點按；輸入框四周 16 點內、系統畫在畫面上的選單和面板不算） |
| `App/AppEnvironment.swift` | 這個 build 連哪個網站、簽哪一份證明紀錄的場合字串，是三種 app 的哪一種，正式 app 在 App Store 的頁面。建置時寫死 |
| `App/BundledFile.swift` | 包進 app 的檔案 |
| `App/IamrealApp.swift` | app 的進入點：用上面那些組出這個 build 的過卡 |
| `App/Bridge.h` | Swift 看得到的 C：只有 `device-core/include/iamreal_device_core.h` |
| `App/Assets.xcassets` | app 的圖示：記號放在白底上（[#490](https://github.com/iamreal-tw/iamreal/issues/490)），和 Android 的相同。1024×1024、沒有透明度（App Store Connect 不收有透明度的圖示，也不收沒有圖示的 build），由 `android/test/AppIcon.java` 照 Android 的圖示畫出來（[圖示](../../android/docs/icon.md)），不要手改 |
| `Config/Shared.xcconfig`、`Config/Production.xcconfig`、`Config/Test.xcconfig` | 最低的 iOS 版本、只做 iPhone、連結哪一份核心；三種 app 的識別碼，正式網站和測試網站的環境 |
| `Config/Info.plist`、`Config/IamrealAppProduction.entitlements`、`Config/IamrealApp.entitlements`、`Config/IamrealAppDev.entitlements` | 讀卡要的宣告（[讀卡的宣告](nfc-declarations.md)）和 app 網域（[app 網域](app-domain.md)）。`Info.plist` 的其他項目照專案檔的設定產生，和這個檔合在一起；entitlement 檔正式 app 用第一個，測試 app 用第二個，開發用 build 用第三個 |
| `IamrealApp.xcodeproj` | 手寫的 Xcode 專案，兩個 target：`IamrealApp`、`IamrealAppTests`。`App/`、`Tests/` 是跟著資料夾走的群組，加檔案不用改專案檔 |
| `build-core.sh` | 編譯 iOS 核心及見證程式，核對並封裝兩代證明產物 |
| `check-app.sh`、`check-app-test.sh` | 建置時的檢查，和它自己的測試 |
| `archive.sh`、`check-archive.sh`、`check-archive-test.sh`、`ExportOptions.plist` | 上傳到 TestFlight 的 archive、對它的檢查和檢查的測試、簽章和上傳的設定（[上傳到 TestFlight](upload-to-testflight.md)） |
| `Tests/` | 在模擬器上跑的測試，包含假卡片（`Tests/FakeCard.swift`） |

### 換卡面的許可

送出成功時，後端給一份換卡面的許可和它的到期時刻（`face_permit`、`face_permit_expires`，`docs/api/card-proof.md`）。app 不讀許可的內容，把它和到期時刻跟島民證明公開的內容存在一起（ADR-0016「app 在手機上留下什麼」；#900、#902），之後從主畫面的「換一張卡面」選一張、按「換成這一張」就換好，不用卡片和 PIN 碼。

- **存在哪裡**：`KeptProof.facePermit`（`App/KeptProof.swift`），和島民證明公開的內容在同一個檔 `kept-proof.json`（Application Support）。這個檔設了 `isExcludedFromBackup`，不進 iCloud 和電腦的備份；不在 iCloud 的容器裡，也不放鑰匙圈，所以不會同步到別台裝置；寫入時設 `completeFileProtectionUntilFirstUserAuthentication`，手機開機後第一次解鎖之前讀不到。只存一份；app 不存匿名編號，用存著的許可換卡面時，請求只有許可和卡面的代號（`App/Faces.swift` 的 `chooseFace`）
- **什麼時候刪**：再做完一次流程（換成新的；回應沒有到期時刻或沒有許可時就沒有）、停用島民證明、設定裡讓手機忘記這張島民證明、往下拉時後端說沒有這一張、到期時刻過了（照手機的時鐘；到期之後下一次打開卡面頁時刪，`KeptProofs.permit(at:)`）、拿它換卡面而後端不收（`permit_unknown`，或只帶許可的請求被回 `malformed`；`KeptProofs.dropPermit`）。後端回 `permit_expired` 而手機的時鐘還沒到到期時刻時不刪：手機的時鐘可能慢於後端，這一頁改成「更新島民證明後換上」
- **沒有設簽許可密鑰的網站**：許可是 30 分鐘的那一種，到期時刻也照後端給的存；它只能和匿名編號一起送，所以從主畫面用它換卡面時後端回 `malformed`，app 把它刪掉，卡面頁改成「更新島民證明後換上」。回應沒有到期時刻時，許可不存，只放在記憶體，當成從收到起 30 分鐘內有效
- **不進 log、crash 報告、使用統計和意見回饋**：app 不寫任何 log，沒有回報 crash 的套件，也沒有用 MetricKit；使用統計（`App/Counts.swift`）和意見回饋（`App/Feedback.swift`、`App/FeedbackView.swift`）的程式沒有碰許可；許可不顯示在任何畫面上，所以截圖裡也沒有。`Tests/BuildTests.swift` 檢查 `App/` 的原始碼沒有寫 log 的呼叫、這三個檔沒有出現 permit；`Tests/HomeTests.swift` 檢查 `KeptProof.Permit` 和帶著它的 `KeptProof` 轉成文字（`description`、`dump`）時沒有許可的內容，也檢查存檔的鍵和排除備份的記號；檔案保護等級在模擬器上讀不到，那一項只在實機上檢查。要自己查，在 `App/` 搜尋 `permit`，碰到它的只有 `CardProofFlow.swift`（讀回應）、`KeptProof.swift`（存）、`Faces.swift`（送）、`FaceChoosing.swift` 和 `CardProofModel.swift`（接起來）；`FaceScreens.swift` 只有「有沒有許可」的真假值，`Screen.swift` 只在註解裡提到
- **拿到解鎖手機的人**能用它換這張島民證明的卡面，直到許可到期或持卡人再過一次卡；改不了帳號和日期。許可被複製走時，讓手機忘記沒有用，要再過一次卡（ADR-0016）

### PIN、憑證、簽章在哪裡

要檢查它們有沒有離開手機，看這幾個檔就夠：

- **PIN**：從畫面的欄位（`CardProofView` 的 `SecureField`，值在 `CardProofModel.pinText`）進 `PIN`（按簽署畫面的「感應卡片，……」時，`CardProofModel.toRead`），交給 `CardProofFlow` 的 `PinHolder`。第一次感應簽完兩段時，欄位清空，持有者開始計五分鐘。之後重打 PIN 或重做感應都沿用同一期限。到「確認」、取消、停下來或期限到時，持有者蓋成零。離開 app 或鎖上手機時，`CardProofFlow.forgetPIN` 立即清除 PIN 並中斷感應。卡片離開且依規則可重試時，持有者在期限內保留原 PIN。規則是**欄位裡是什麼就送什麼**：感應停下來時按「上一步」，PIN 在欄位裡，可以改、可以刪掉；改過的是另一個 `PIN` 物件，刪掉就沒有 PIN，按下按鈕後不會開始感應。多感應的一次在輸入 PIN 的畫面按（`CardProofModel.confirmCard`）：欄位可以改時，送給卡片的是按下感應的按鈕那一刻欄位裡的字；欄位不能改時（`Screen.takesPIN`），「再感應一次」送的是為這一次感應留著的那一個，感應途中進到欄位的字不算 PIN。卡片有沒有接受過，記在那一個 `PIN` 物件上；再輸入一次就是另一個物件，app 當作卡片沒有接受過。
- **VERIFY 的 PIN**：`CardConnection.sign` 和 `signTwo` 一開始只收到 `PinSource`。讀過憑證、檢查安全通道之後，`GpkiCard` 才以 `take` 同步核對期限並取出一份明文，只能取用一次。過期會清除持有者的 PIN 並結束過卡。取出的明文和補成 10 個位元組的資料在送出加密指令前蓋成零。等待卡片回應時，持有者仍可保留重試用的 PIN。第一次感應另有 `SecureField` 綁定的 `pinText` 字串，兩段簽好時才清空；重試回填欄位時會用 `PIN.text` 產生字串。流程自己的計時器到期時中斷感應、清除 PIN、憑證和簽章，再通知畫面。畫面計時延後時，VERIFY 照樣核對期限。`Backend` 和 `DeviceCore` 沒有函式收 PIN
- **送 PIN 的感應**：`CardProofFlow.withPIN` 每一次都先讀憑證，通過了才把 PIN 交給卡片。第一次感應時，核心檢查這張卡片的憑證（`CardProofFlow.checkCard`，在手機上做，不用網路），沒有通過的卡片收不到 PIN；每重做一次就重新檢查一次。卡片已經接受過這個 PIN，或是多感應的一次時，之前的那一張憑證要在裡面，不在就是 `CardFailure.otherCard`，PIN 沒有送。持卡人在面板等卡片時離開這一次過卡，卡片也收不到 PIN
- **憑證和簽章**：選定的憑證和兩個簽章從感應起留在 `CardProofFlow`。取得島民證明、改帳號、停用島民證明都等持卡人按下「確認」的按鈕才算證明；更新和換卡面查到現況後直接算。證明算完、取消、停下來（廢止清冊的檢查沒有通過也是）、簽完滿 5 分鐘還沒按確認、更新和換卡面在送出之前離開 app、查到今天已經到了一天的上限時蓋成零；核心自己的那一份跟著 session 蓋掉
- **姓名**：核心檢查憑證後回傳遮掉中間的姓名（`masked_name`），app 沒有拿到完整的姓名。它寫在兩個地方：第一次取得的第 1 步讀完卡片之後，和卡片回 PIN 不正確之後，主畫面最上面那一段的第二行
- **憑證的到期日**：`CardProofFlow` 把選定的憑證的 `not_after` 交給送出之後的畫面（`CardProofFlow.Done.notAfter`），用來和下次提醒的日子比較（`Reminders.certificateEnds`）：憑證比下次提醒早到期時，主畫面和「選間隔和時刻」那一頁會顯示到期日；到期日只保存在記憶體裡，關掉 app 就不再保留，不存進手機，通知也不提
- **不寫磁碟**：過卡做到一半的狀態只在 `CardProofModel` 和 `CardProofFlow` 的記憶體裡，沒有用系統保存畫面狀態的任何機制，app 被系統結束，就從主畫面重新開始。`Tests/BuildTests.swift` 檢查 `App/` 的原始碼沒有寫檔、偏好設定、鑰匙圈、狀態保存的呼叫，例外只有 `CRLNumbers.swift` 的清冊編號、`Reminder.swift` 的提醒的四樣和「問過了」的記號、`Counts.swift` 的過卡裝置編號、`KeptProof.swift` 的島民證明公開的內容和換卡面的許可（排除備份的檔案），和持卡人按「複製連結」時的剪貼簿
- **使用統計**（`App/Counts.swift`，`spec/counts.md`；ADR-0032、ADR-0039，#434）：過卡到了表上的哪一步、停下來或要再試一次的原因代碼、感應中途卡片離開（第幾次感應）、送出被擋後再送同一筆、下載清冊、建樹、算證明花了多久的分級（時鐘往回調時不送）。一筆一個請求（`Backend.count`），不等回應、送不出去不重送，過卡照常。每一筆過卡使用統計帶 `client`（`ios`）、嘗試編號（一次過卡一個，只在記憶體裡）、過卡裝置編號（`UserDefaults`，台灣的日期起算 31 天後換新的，舊的不留，規則在核心的 `idc_count_device_id`）、系統版本（`UIDevice.current.systemVersion`）、app 版本（`CFBundleShortVersionString`）、手機型號（`utsname` 的 machine，例如 `iPhone15,2`；不是 `UIDevice.name` 那個持卡人取的名字）；版本和型號不合格式的整個不送。內文由核心照步驟表組（`idc_count`）。原因是 `Counts.reason(of:)` 從 `CardProofFlow.Stop` 選的，不帶任何文字、帳號、匿名編號、卡片上的值。`CardProofFlow` 停下來（`fail`）的送 stop、讓那一步再做一次的送 retry；設定、最低版本、開始時被擋這幾種在建立流程之前，由 `CardProofModel` 送；`open` 在主畫面出現時送。持卡人取消、呼叫的順序不對被拒絕都不送。完成之後，在流程裡的「放到 Threads 個人檔案」按「複製連結」，會送出 `done_copy_link`，按一次送一筆，帶完成的那一次過卡的嘗試編號（`Counts.Attempt.afterDone`）：統計的是按了按鈕，不是真的貼上。主畫面的「用其他 app 分享」按一次送一筆 `done_share_sheet`，只有客戶端和動作代碼。主畫面的「分享到 Threads」和從主畫面打開教學時的「複製連結」不送（`spec/counts.md`）。嘗試編號留到回到主畫面，還沒完成時（一天的上限，第 4 步的「重新放上連結」）按「複製連結」不送。送出一筆的內文最前面加上過卡裝置編號（`CardProofFlow.withDeviceID`）。不用 IDFA、`identifierForVendor`、推播權杖，不連結 `AdSupport`，沒有第三方的分析（#94）

- **意見回饋**（`App/Feedback.swift`）：設定頁的「提供回饋」和過卡出錯畫面的「回報問題」（`design/copy/card-proof.md`「後端回錯誤時」的 app 段；`Screens.report`）打開 app 裡的表單。送的是內文、填了的 email、截圖，和使用統計同一份裝置欄位（`client`、`app_version`、`os_version`、`model`），加上使用統計不帶的 build 號碼（`app_build`，`CFBundleVersion`；`docs/api/feedback.md`「A build number」），格式不合的那一欄不送；不帶過卡裝置編號、嘗試編號。請求編號只在從出錯畫面打開時寫在內文的第一行，看得到、刪得掉。截圖用系統的照片選擇器選（不用相簿的權限），只收 PNG 和 JPEG；選好就用 ImageIO 照 EXIF 的方向重畫在新的畫布上、長邊縮到 2,000 像素、存成 PNG 或 JPEG（存不進 1 MiB 就降品質、再縮小，和網頁 `worker/feedback/form.js` 同一套），再拿掉編碼器自己寫的中繼資料（JPEG 的 APP1 等、PNG 的 `eXIf`、文字），所以拍攝地點、相機都不會送出。表單離開就丟掉，不寫進手機
- **app 不擋截圖**：整個 app 都沒有擋截圖或錄影（回饋要附的就是截圖）

已知的限制：`SecureField` 交出來的是 Swift 的 `String`，欄位清空之後它在記憶體裡的那一份 app 蓋不到；`PIN` 自己的位元組會蓋成零。

### 還沒有的

- 在面板上按「取消」和卡片中途離開，系統告訴 app 的先後沒有文件：卡片接上之後按「取消」，系統讓指令失敗比告訴 app「取消了」早到時，app 會當成卡片中途離開（畫面寫再感應一次），不是取消。要真手機才看得出來
- 第一代的卡片：`GpkiCard` 認得出來（選不到第二代的應用程式、選得到主檔案），但只有在卡片有 `Config/Info.plist` 那三個應用程式之一時，系統才會把卡片交給 app。第一代的卡片有沒有，手上沒有卡片能試；沒有的話持卡人看到的是面板一直等、最後「沒有感應到卡片」
- 送不出去之後的再送：後端沒有回應、或說人太多（`429`、`503` `busy`）時同一筆可以再送一次；網頁版在後端回其他 5xx 時也可以再送，這裡還沒有
- 文字沒有對應句子的兩種情況，畫面只顯示代碼，和網頁版相同（`web/src/ui/messages.ts`）：核心回了 app 不認得的憑證原因代碼、app 自己把步驟的順序叫錯（`state`）。兩種都是程式的錯，不是持卡人會遇到的情況；要不要有一句話留給 #172
- 清冊的索引或檔案下載不到時，畫面一律寫`stops.crl_unavailable` 那一句（代碼 `crl_unavailable`），不分是連不上還是 HTTP 的錯誤：`spec/device-checks.md` 把兩種都歸在 `crl_unavailable`。網頁版的代碼相同，但兩種各寫一句
- `design/copy/card-proof.md` 標了「app 的寫法還沒有定」的句子，先用網頁的那一句：讀卡時的其他錯誤、讀到兩張都通過檢查的憑證、檔案的內容和預期的不同、後端列了而 app 不認得的平台那一列、讀不出後端回報每個帳號記成什麼時的那一句

主畫面上 app 的名稱，正式 app 是「島民證明」，測試 app 是「島民證明 測試」，開發用 build 是「島民證明 dev」（`design/copy/app.md`，第一版，Android 相同）；正式的名稱在商店頁的那張票定（[#154](https://github.com/iamreal-tw/iamreal/issues/154)）。連測試網站的 app（測試 app、開發用 build），除了啟動畫面，每個畫面最上面都有「測試網站」的標示（`design/copy/app.md`「測試網站的標示」）。
