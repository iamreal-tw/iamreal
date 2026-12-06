# 帳號和兩個 Worker 的分工

決定和修改時要守的線在 [ADR-0043](../../docs/adr/0043-designer-studio.md)。帳號和驗證碼的儲存與清理見[設計師後台的帳號說明](../README.md#帳號驗證碼登入狀態)。兩個 Worker 的綁定、寄信和部署，照[維護者設定](../README.md#維護者在-cloudflare-和-github-上設的)核對。

## 核對帳號和寄信的說明

- 輸入正確的六位數驗證碼才會建立帳號。註冊表單先和驗證碼一起暫存 10 分鐘；還沒有收過信的人不會出現在設計師帳號裡。登入頁對未註冊的 email 也寄信，信裡說明還沒註冊，不帶驗證碼。這樣未註冊的地址也有同樣的寄信步驟和頁面，寄信失敗的頁面也不會只對已註冊的地址出現。
- 寄信的每天上限照 email、網路、全站分開算。email 和網路都同日期一起算雜湊，台灣時間換日時清掉，不進連線紀錄。IPv4 的範圍有限，讀得到儲存的人仍能推算位址，所以對外的說明要列出這類資料。
- 驗證碼的雜湊避免原碼直接出現在儲存裡；六位數只有一百萬種，讀得到儲存的人在 10 分鐘內就能試完。登入狀態的值是 32 個隨機位元組，無法用同樣的方法試完。
- Message preview 約保存 7 天。Email Service 的活動紀錄說明沒有寫寄送紀錄的保存期限；數據說明的 31 天是指含收件地址的事件數據。文件沒寫新帳號每天有多少額度，達上限時綁定回 `E_DAILY_LIMIT_EXCEEDED`。寄件網域登記後由維護者確認實際額度。文件出處見[寄信](../README.md#寄信)。

## #1055、#1056 施工後

核對註冊和換帳號時的確認方式，照 [ADR-0043「設計師的帳號和登入」](../../docs/adr/0043-designer-studio.md#設計師的帳號和登入)。註冊和換 Threads 帳號時，都要確認這個帳號有有效的島民證明；維護者只審作品。對外告知須和對應功能一起更新。

## 核對「誰在用」

這是 [ADR-0043「另一個 Worker」](../../docs/adr/0043-designer-studio.md#另一個-worker)的五條線之一。開啟已上架的作品頁時，設計師後台確認作品屬於登入者後，以卡面代號呼叫 `ForStudio.proofsUsingFace`。後端只回目前仍選用這張卡面的公開 Threads 帳號和島民證明短編號。標記為 `official` 或缺少設計師編號的舊卡面都屬於專案提供，回空名單。證明現況暫時無法讀取時，作品頁顯示提示。設計師後台每次開啟作品頁時重新查詢，儲存裡沒有這份名單。

從程式庫根目錄執行 `cd studio && node --experimental-strip-types --test --test-concurrency=1 test/listing.test.ts`。測試在同一個 workerd 裡接起兩個 Worker，用假卡片過卡和選卡面，核對換卡面、下架或收回帳號後名單更新，以及非作品擁有者無法讀取名單。上線須和三個客戶端的選卡面告知同步（[#773](https://github.com/iamreal-tw/iamreal/issues/773)）。

## 核對網域和部署

- 設計師後台的正式網域是 `studio.iamreal.tw`，測試網域是 `test-studio.iamreal.tw`。審核頁在設計師後台的 `/admin/` 下。把 `studio.iamreal.tw` 登記為寄件網域後，照維護者設定核對 Email Service 加入的 MX、SPF、DKIM 和 DMARC 紀錄；本網站的 MX 和 DMARC 及回饋通知的寄件網域照舊。
- 測試網站的設計師後台由 `deploy-studio-test.yml` 部署，用 `CLOUDFLARE_API_TOKEN_STUDIO_TEST`。後端的部署不拿它；設計師後台的部署也不拿後端的權杖。設計師後台沒有從電腦部署的指令。
