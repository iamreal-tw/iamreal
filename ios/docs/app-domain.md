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
