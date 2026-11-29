---
status: accepted
---

# 回饋存在 R2 留 90 天，維護者在管理後台處理

網站和 app 都能送出回饋：內文、選填的 email、最多三張截圖，和客戶端、版本、裝置。回饋存在不公開的 R2，收到後 90 天自動刪除，不帶任何能對回一次過卡的編號。維護者在管理後台看回饋、標處理狀態，也在那裡停止和恢復收過卡；管理後台有自己的網域，由 Cloudflare Access 擋在前面，Worker 再驗一次身分。回饋不直接進 GitHub：要開票，由維護者或他交辦的 AI 改寫成不含個資的票。

起因：維護者要一個自己第一手收得到、能一份一份處理、能交給 AI 的回饋管道。原本的「意見回饋」連到 GitHub Discussions（2026-11-22 定的），只收得到有 GitHub 帳號的人，也沒辦法擋人公開貼出有姓名的截圖；它和這份 ADR 同時拿掉，表單是 GitHub 以外唯一的回饋管道。回報漏洞照舊走 `SECURITY.md`。

## 回饋收什麼

- **使用者填的**：內文最多 4,000 字；選填的 email；最多三張 PNG 或 JPEG。
- **自動帶的**：客戶端（`web`、`android`、`ios`）；app 的版本，網頁版是瀏覽器和版本；作業系統和版本；手機型號。格式照使用統計的表檢查（`spec/counts.md`），不合的那一欄不收。
- **截圖在裝置上重新編碼再送**：EXIF 裡的定位、拍攝的裝置跟著拿掉；長邊縮到 2,000 像素、每張 1 MB 以內。後端檢查檔頭確實是 PNG 或 JPEG，大小超過的整份不收。
- **附圖的地方寫明**：截圖可能拍到真實姓名、PIN 的長度等個資，介意請先自行馬賽克；維護者處理時，可能把回饋的文字和截圖交給 AI 工具。不做自動偵測：OCR 會漏，而且會讓人以為有人替他擋了（`docs/design/principles.md` 原則 3）。
- **app 不擋截圖。** Android 的 `FLAG_SECURE` 擋得住過卡第 3 步（畫面上有姓名），iOS 擋不住；只擋一邊，提醒還是要寫，持卡人想截那一步回報問題時反而截不到。

## 不和過卡連起來

- **回饋不帶過卡裝置編號、嘗試編號、請求編號、造訪編號。** 回饋可以帶 email；再帶一個過卡裝置編號或請求編號，連線紀錄就對得出它寫成了證明紀錄的第幾筆，第幾筆就是哪一個島民編號，維護者就知道這個 email 的主人宣告了哪些帳號。這破了 ADR-0004、ADR-0039 的線。
- **請求編號由使用者自己決定要不要附。** 從過卡出錯的畫面打開回饋時，請求編號先填進內文，看得到、刪得掉；旁邊寫明附上它，維護者就對得到那一次過卡。
- **送出回饋的請求不進連線紀錄，IP 只用來限流，不存。** 和使用統計同一種做法（ADR-0022、ADR-0032）。

## 存在哪裡、留多久

- **全部放不公開的 R2**：每份回饋一個物件、每張截圖一個物件，前綴 `feedback/`，生命週期規則在物件建立 90 天後刪除（[Object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)，2026-11-29 讀的：「Objects will typically be removed from a bucket within 24 hours」）。和連線紀錄同一個儲存桶、同一種到期的做法，到期規則有沒有在刪，用同一種公開檔檢查（`worker/README.md`「連線紀錄」）。
- **90 天，不看處理狀態。** 「待處理」的回饋到第 90 天一樣刪；要長期追的，刪除之前開成 issue。90 天而不是 31 天：維護者只有一個人，上線那幾週回饋多，31 天可能看不完、回不完信。
- **處理狀態另存一個不含個資的小物件**：狀態、issue 編號、已回覆。不改寫回饋本身：R2 照物件建立的時間算到期日，改寫一次就從頭算。
- **沒有自由填寫的備註。** 備註是維護者打的字，容易寫進對方的 email 或內容，而它存在狀態的物件裡，可能比回饋活得久。要記的寫在 issue。
- **使用者寫信要求刪除時，維護者在管理後台提早刪。**

## 處理狀態

| 狀態 | 意思 |
|---|---|
| 新的 | 收到之後還沒看過 |
| 待處理 | 看過了，要做事 |
| 不處理 | 看過了，不用做事：重複的、垃圾訊息、已經修好的 |
| 處理完 | 做完了 |

另外記兩樣，不分狀態：issue 編號（可以不只一個）、已回覆。管理後台首頁預設列「新的」和「待處理」，每一份旁邊寫還有幾天刪除。

## 交給 AI、回信、開票

- **維護者指定一份，才交給 AI。** AI 是 Anthropic 的 Claude（維護者電腦上的 Claude Code），隱私權說明寫明這一家；換別家，先改隱私權說明。AI 一次只讀那一份的內文、版本、裝置、email 和截圖，不把整批回饋讀進同一段對話。回饋的內文和截圖是陌生人寫的，可能是提示詞注入；一次一份，讀到惡意的那一份時，手上沒有別人的回饋可以洩漏。
- **回信由維護者電腦上的 agent 用維護者的 Gmail 寄，每一封都經過 Claude Code 的權限確認，由維護者按允許。** agent 擬收件人和內文，維護者看一眼再寄；收件人被換掉時看得出來。管理後台不寄回信。
- **不自動開 GitHub issue。** 公開庫的 issue 是公開的；回饋的原文不進 GitHub，由維護者或 agent 改寫成不含個資的票，管理後台記下 issue 編號。
- 給 agent 處理回饋的規則（不問 PIN、身分證字號、姓名，不要對方寄截圖，不提到別人的回饋）寫在維護者的私有庫。

## 管理後台

維護者要看、要操作的頁面都集中在這裡。這一份做的是回饋和停止收過卡；看數字的那一頁（ADR-0032）之後搬進來，另外改 ADR-0032。

**網域和登入**

- **同一個 Worker，自己的網域**：`admin.iamreal.tw`，測試網站是 `test-admin.iamreal.tw`。Worker 照主機分流，和 app 網域相同（ADR-0040）；後台的路徑在其他網域一律 `404`，後台的網域上只有後台。兩個網站各收各的回饋，各有一個管理後台（ADR-0028）。
- **Cloudflare Access 擋在前面**：一個只涵蓋後台網域的 self-hosted 應用程式，用一次性密碼登入，名單上只有維護者的 email（[One-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/)、[app paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)，2026-11-29 讀的）。主站不受影響。之後加維護者，在 Access 的名單加 email。
- **Worker 自己再驗一次**：驗 `Cf-Access-Jwt-Assertion` 的簽章、`iss`、`aud`、`exp`，金鑰照 `kid` 從團隊網域的 `certs` 拿，不寫死（[Validate JWTs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)，2026-11-29 讀的）。驗不過就不回答。只有一個 hostname 的 Access 應用程式只保護那個網址（[Workers 和 Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)）；這一道擋的是 Access 設錯、或請求從別的路徑進來。
- **登入的強度等於維護者 Gmail 的強度。** 拿到那個信箱的人看得到所有回饋，也能停止收過卡；改不了證明紀錄。

**AI 用 service token 進來，能做的比維護者少**

AI 用 Access 的 service token（`CF-Access-Client-Id`、`CF-Access-Client-Secret`，[service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)，2026-11-29 讀的），一個網站一把，有效期限 90 天，放在維護者電腦的 `.env.local`（ADR-0029）。Worker 分辨這次是人還是 service token：

| | 維護者 | AI（service token） |
|---|---|---|
| 讀內文、版本、裝置、email、截圖 | ✓ | ✓ |
| 改處理狀態、記 issue 編號和已回覆 | ✓ | ✓ |
| 提早刪除一份回饋 | ✓ | |
| 停止、恢復收過卡 | ✓ | |

**後台本身的攻擊面**

回饋的每一個欄位都是陌生人送來的。

- 內文、裝置的欄位一律當文字顯示，不解讀 HTML 或 Markdown；`Content-Security-Policy` 和訪客的頁面一樣嚴，沒有行內的程式，不載入外部的資源。
- 會改東西的動作（改狀態、刪除、停止和恢復收過卡）只接受同一個網站送來的請求，檢查 `Origin` 或 `Sec-Fetch-Site`：別的網站不能借維護者的登入替他按。
- 截圖送給後台時帶 `X-Content-Type-Options: nosniff`，型別只會是收的時候檢查過的那兩種。
- 後台的程式放在自己的目錄。測試列出後台的每一條路徑，逐一確認：沒有有效的 JWT、從別的網站送來、出現在其他網域，都被拒絕；service token 做不到上表沒有勾的事。新增一條路徑沒列進測試，測試就失敗。
- 程式放在公開庫，和其餘的後端一起。擋人的是 Access 和 Worker 的檢查，不是看不到程式；「90 天刪除」「IP 不存」「回饋不帶過卡裝置編號」要靠公開的程式才查得到。保密的是 Access 的名單（在 Cloudflare 的儀表板）、service token、回饋本身和給 agent 的規則。

**停止和恢復收過卡**

- 後台有一個開關「停止收過卡」，狀態存在 Durable Object 裡，部署不會把它蓋掉。原本的設定值 `CARD_PROOFS_PAUSED` 留著當第二個開關：任一個是停止就停。後台壞掉時，照舊在儀表板改設定值（`worker/README.md`「停止和恢復收過卡」）。
- **每次從後台停止、恢復，Worker 在資料網域的公開檔加一行**：時間、停止還是恢復、一句公開的理由。維護者的操作留下任何人看得到的痕跡，和 ADR-0031 同一種想法。獨立驗證沒有通過時，照舊另外開公開的 issue（ADR-0025）。
- 後台只管這一個開關。「人太多」是自動的（ADR-0026）；緊急時的挑戰頁是 WAF 的規則，Worker 要改它得握一把能改整個 zone 的權杖（ADR-0029），留在儀表板；全站的總量上限維持改設定檔，改它是「部署會執行到的東西」，維護者看過才合併。

**有新的回饋時**

每小時的排程有新回饋才寄一封信給維護者，用 Worker 的 `send_email` 綁定，只寄給驗證過的維護者信箱（[Email Service](https://developers.cloudflare.com/email-service/)，2026-11-29 讀的：「On the Workers Free plan, Email Sending sends only to verified destination addresses in your account」）。綁定沒有 API 權杖，Worker 被入侵也只寄得到那個信箱，和「Worker 不握通知的金鑰」相容。信裡只寫哪個網站有幾份新回饋和後台的連結，不放內容：內容一進 Gmail 就不受 90 天的限制。寄件用一個子網域，`iamreal.tw` 本身的 MX 和 DMARC 不動。寄不出去只是晚一點知道，後台照樣列得出來。

## 濫用

- 照 IP 的上限另算一類，送出回饋（ADR-0026）。
- 全站每天收的份數有上限，滿了回「現在收不下，請明天再試」：存下來的量不由送的人決定，和使用統計每分鐘的上限同一種想法。
- 內文長度、張數、每張的大小，後端照樣檢查。
- 不用 Turnstile：它是第三方的程式（`CONTRIBUTING.md`「頁面」），網頁版過卡的頁面上有姓名和 PIN 欄位。
- 後端只回收到或沒收到，不回回饋的內容。

## Considered Options

- **維持 GitHub Discussions**：免費、公開、搜得到。沒有採用：大部分持卡人沒有 GitHub 帳號；有人會公開貼出有姓名的截圖；管理只有維護者一個人。
- **回饋直接寄到維護者的信箱**：最簡單。沒有採用：要一封一封複製給 AI、沒辦法標狀態；內容進了 Gmail 就沒有期限。
- **回饋存在 Durable Object 或 D1**：查詢方便。沒有採用：兩者都能還原到 30 天內的任一個時間點，刪掉的資料很可能救得回來，對外的「90 天刪除」會變成約 120 天。和連線紀錄不用它們的理由相同（ADR-0022）。
- **留 31 天**：對外和連線紀錄、使用統計只講一個數字。沒有採用，理由見上面。
- **第一版不收截圖**：最安全。沒有採用：很多問題要看畫面才說得清楚；附圖前寫明誰會看到，由使用者自己決定要不要附、要不要馬賽克。
- **自動偵測截圖裡的個資**：見上面，會漏，也會給錯誤的安心感。
- **自動開 GitHub issue**：會把回饋的原文公開。
- **管理後台由 Worker 寄回信，收件人由 Worker 填**：AI 指定不了收件人，擋得住「把別人的回饋寄給我」這種提示詞注入。沒有採用：回信要登記寄件的網域，Email Sending 還是 Beta；提示詞注入的風險主要在維護者電腦上的 agent 本身，不只在寄信，每封信由維護者按允許、一次只處理一份，就擋得住同一件事。
- **另開一個 Worker 或私有庫放後台**：公開的 Worker 裡沒有後台的程式。沒有採用：多一個 Worker、一把部署的權杖、跨 Worker 存取同一個儲存桶和 Durable Object；而且隱私的承諾要靠公開的程式才查得到。
- **不做後台，維護者在自己的電腦上跑指令**（看數字的那一頁的做法，ADR-0032）：沒有登入的攻擊面。沒有採用：改狀態、停止收過卡要寫入，維護者的電腦就要握能寫儲存桶的權杖，ADR-0029 只允許臨時的；AI 要處理回饋也要一把長期的權杖，那就和 service token 一樣，還少了 Worker 這一道限制它能做什麼。
- **後台也能調全站的總量上限**：上線當天人多時可以當場調。沒有採用：拿到維護者信箱的人調成很大，就拿掉了「頁面優先」；調成 0，就是不留公開紀錄的停止收過卡。量測做完（[#52](https://github.com/iamreal-tw/iamreal/issues/52)）、真的需要時再加，調整也要寫進公開的那一行。
- **Worker 改 WAF，從後台打開挑戰頁**：Worker 要握一把能改整個 zone 的權杖。

## Consequences

- **隱私權說明和送出回饋的程式在同一個 PR 改**（`design/copy/privacy.md` 的規則）：回饋收什麼、留 90 天、維護者處理時可能把文字和截圖交給 AI 工具（寫明是哪一家）、維護者回覆時往來的信留在 Gmail；「維護者不知道持卡人是誰……都不會離開你的裝置」補上「除非你自己附在回饋裡」；維護者寫成「Opass Chang 與他所信任的維護者」。
- **加一位維護者，就是讓他看得到所有回饋**，包括 email 和截圖。
- **施工前要在 Cloudflare 上確認的**：Zero Trust 免費方案收幾個人、包不包含 Access 和一次性密碼（2026-11-29 讀的文件都沒寫）；service token 進來時 JWT 用哪個欄位分辨（文件沒寫）；登記寄件的子網域時，加的 DNS 紀錄和 `iamreal.tw` 現在的 null MX、DMARC `p=reject` 會不會衝突，在測試網站先試。
- **頁尾的「意見回饋」先拿掉，再關掉 GitHub Discussions**；表單上線時加回頁尾，連到表單。
