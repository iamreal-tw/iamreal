// The privacy statement: design/copy/privacy.md, its sixteen sections in
// its order. Section 1's first line is the page's title; each of the others
// has its heading as the page's heading and its code block as the text (a
// blank line a new paragraph, a line that starts with · an item of a list,
// the lines of one paragraph on lines of their own). What privacy.md says
// under the blocks is done here: the first sentence of each point of section
// 2, and of section 4's 要知道的事 and its points, in bold; the links of
// sections 6, 8, 13 and 15; the ids of section 12, which the feedback page
// links to, and of section 16, which the designers' studio links to
// (design/copy/studio.md). Every page's foot links here (home.md, 頁尾), and
// so do the apps' settings (design/copy/app.md).
import { Html, html } from "./html.ts";
import type { Document } from "./layout.ts";

/** One section of privacy.md after the first: its heading and the paragraphs of its code block. */
interface Section {
  readonly heading: string;
  /** The section's id on the page, for the ones a page links to (privacy.md, section 12: feedback.md links to it; section 16: studio.md does). */
  readonly id?: string;
  readonly paragraphs: readonly string[];
}

/** Section 1: the title, then its paragraphs. */
const OPENING: readonly string[] = [
  "隱私權說明",
  "最後修改：2026-12-02",
  "本說明介紹我們透過 iamreal.tw（以下簡稱本網站）和 app 蒐集哪些資料、公開哪些資料、不蒐集哪些資料、保存多久，以及你可以行使的權利。我們蒐集這些資料，是為了維持一份任何人皆可獨立驗證的公開的證明紀錄、讓本網站正常運作、防止濫用，以及了解及回覆你送出的回饋。",
  "本說明也適用於測試網站 test.iamreal.tw 和 test-data.iamreal.tw，以及設計師後台 studio.iamreal.tw 和 test-studio.iamreal.tw。",
  "維護者：Opass Chang 與他所信任的維護者\n聯絡信箱：th33ts@gmail.com",
];

const SECTIONS: readonly Section[] = [
  {
    heading: "重點摘要",
    paragraphs: [
      "· 連維護者也無法從證明紀錄查出持卡人是誰。你的姓名、身分證字號、自然人憑證、PIN 碼和卡片的簽章都不會離開你的裝置，除非你自己附在回饋裡，或在設計師後台的署名欄填寫本名。你的裝置送出的是一份零知識證明，和一個由你的卡片算出的島民編號；維護者算不出這個編號，也無法從它反推出是哪一張卡片。",
      "· 宣告會公開，而且永久保存。任何人都看得到「有一張卡片宣告了 Threads 的 @alice」，也可以下載整份證明紀錄自行獨立驗證。",
      "· 宣告無法刪除，只能收回。理由見下方「為什麼無法刪除宣告」。",
      "· 過卡時連線的 IP 位址，我們的連線紀錄保存 31 天；Cloudflare 的後台提供我們查閱最近 31 天抽樣的連線資料，其中也有 IP 位址。在這段期間內，我們或依法調閱的機關，可以透過電信業者查出一筆紀錄是從哪一條網路線路送出的。",
    ],
  },
  {
    heading: "持卡人：保存在你裝置上的資料",
    paragraphs: [
      "過卡時，你的裝置會讀取卡片、請卡片簽章，並產生證明。下列資料只在你的裝置上使用，不會傳送到伺服器（你自己附在回饋裡的除外）：",
      "· PIN 碼：只在記憶體中停留到傳送給卡片為止\n· 姓名和自然人憑證的內容，包括憑證序號和公鑰\n· 卡片的簽章",
      "過卡的頁面會在你的瀏覽器中保存兩項資料：一是它用過的廢止清冊的版本號，用來確認下次取得的清冊不比這次舊，這個值不會傳送出去；二是過卡裝置編號，產生 31 天後更換，傳送使用統計和送出證明時都會帶著（見下方「Cookie 和使用統計」）。送出證明之後，以及預覽卡面時，頁面會將島民證明的短編號傳送到伺服器；換卡面時，傳送的是島民編號。伺服器不將這些請求寫入連線紀錄（見下方「連線紀錄」）。過卡的最後一步結束後，頁面會在同一個分頁打開你的島民證明頁。這和你自己打開這一頁相同：頁面會向 Threads 載入那個帳號的個人檔案（見下方「訪客：瀏覽島民證明時」），這次瀏覽也會計入使用統計。",
      "用 app 過卡時，app 會在手機上保存四項資料：一是它用過的廢止清冊的版本號，用途和網頁相同；二是開啟過卡提醒時，提醒的間隔、時刻和下次提醒的日期，關閉提醒時，這些設定隨即刪除；三是過卡裝置編號，產生 31 天後更換；四是你最近一次取得的島民證明公開的內容，包括短編號、帳號名稱、第幾張、上次用自然人憑證確認的日期、卡面、卡的圖和分享連結的版本號，用來在 app 裡顯示和分享你的島民證明、往下拉重新整理、換卡面、打開它的頁面。前兩項不會傳送出去；過卡裝置編號在傳送使用統計和送出證明時都會帶著（見下方「Cookie 和使用統計」）。",
      "第四項只保存一張島民證明。打開 app 時，app 直接顯示保存的內容，不向伺服器取得；你在 app 裡取得或更新島民證明、換了卡面之後，以及往下拉重新整理、使用卡面頁或預覽卡面時，app 才會將短編號（和第幾張）傳送到伺服器，伺服器不將這些請求寫入連線紀錄（見下方「連線紀錄」）。點主畫面的島民證明卡時，由瀏覽器打開島民證明頁，和你自己用瀏覽器打開相同。這些內容不會隨使用統計傳送，也不會隨系統的備份存出手機。你可以在設定裡刪除這些內容，刪除之後，app 裡不會留下這張島民證明的任何資料。拿到這支手機並解鎖的人，打開 app 就看得到這張島民證明和它列著的 Threads 帳號。用網頁過卡時，頁面不保存這些內容。",
    ],
  },
  {
    heading: "持卡人：送出並公開的資料",
    paragraphs: [
      "每次過卡，伺服器會收到下列資料，並寫入公開的證明紀錄：",
      "· 帳號清單：這張卡片宣告的帳號，例如 Threads 的 @alice。收回，就是從清單中移除那個帳號\n· 島民編號：你的卡片在證明紀錄中的編號。由卡片的簽章算出，只有你的裝置算得出來。一張卡片只有一個島民編號，不分平台\n· 題目：伺服器為這次過卡發出的一次性亂數，其中包含當天的日期，只到日\n· 發證金鑰是第幾代：你的自然人憑證是由內政部第二代還是第三代的發證金鑰簽發\n· 廢止清冊的樹根：代表這次過卡所用的那一份內政部廢止清冊\n· 證明：一份零知識證明，確認上述各項成立，但不透露你的自然人憑證",
      "這些資料合起來，任何人都看得到：某一天，有一張由某一代發證金鑰簽發、當時有效的卡片，宣告了這幾個帳號；以及同一張卡片之前在哪幾天宣告過哪些帳號。看不出是哪一張卡片，也看不出是誰。",
      "你換卡面時，伺服器會依島民編號保存你的島民證明所選的卡面，島民證明的頁面和它的連結預覽圖依此顯示；這項選擇不寫入證明紀錄。送出證明後，島民證明上有 Threads 帳號時，伺服器會發給你的裝置一份換卡面的許可，30 分鐘內有效，換卡面時須附上；伺服器只保存許可的雜湊、對應的島民編號和到期的時間。",
      "要知道的事：",
      "· 取得你的卡片和 PIN 碼的人，查得出這張卡片宣告過的帳號。他可以用你的卡片算出同一個島民編號，再對照證明紀錄。請自行保管卡片，不要借給他人。",
      "· 同一張卡片宣告的帳號，會列在同一張島民證明上。更換帳號時，證明紀錄中前後的帳號屬於同一個島民編號，看得出是同一張卡片。",
      "· 卡片展期之後，發證金鑰可能從第二代變成第三代。證明紀錄中同一個島民編號的發證金鑰換了代，就看得出這張卡片在那段期間展期過。內政部知道誰在什麼時候展期。",
      "· 匿名性仰賴現有的加密技術。查不出島民編號屬於哪一張卡片，是因為卡片上的 RSA 金鑰目前沒有已知的破解方法；沒有人能保證永遠如此。",
    ],
  },
  {
    heading: "連線紀錄",
    paragraphs: [
      "你送出證明時，只要伺服器開始驗證你送出的證明，就會寫入一筆連線紀錄：請求編號、時間、結果、錯誤代碼、IP 位址、國家、網路業者的編號、過卡裝置編號（見下方「Cookie 和使用統計」）。送出成功時，另外記錄這筆是證明紀錄的第幾筆。在開始驗證之前就被拒絕的請求，例如格式錯誤、題目已經過期，伺服器不記錄。",
      "· 連線紀錄保存 31 天，期滿自動刪除。",
      "· 開始驗證之後沒有成功時，伺服器把你送出的整份請求內容原樣記錄在同一筆連線紀錄裡，包括島民編號、帳號、題目、證明，以及請求裡的其他欄位，並連同 IP 位址同樣保存 31 天，用來重現問題。這些內容沒有公開在任何地方：例如一張卡片曾試圖宣告某個帳號但沒有成功，這件事不會公開。送出成功時不另外記錄內容，因為內容已經在證明紀錄中。",
      "· 伺服器不記錄其他的請求：瀏覽頁面、開始過卡、查詢卡片現況、查詢島民證明的現況和圖片、預覽卡面、換卡面、送出回饋，以及因為請求太多而被拒絕的請求。本網站透過 Cloudflare 提供服務，Cloudflare 的後台提供我們查閱抽樣的連線資料，其中包含 IP 位址；可查閱的範圍是最近 31 天，這份資料不一定涵蓋每一個請求。",
      "· 頁面和 app 傳送的使用統計不記錄在連線紀錄中，也不記錄 IP 位址（見下方「Cookie 和使用統計」）。",
      "· IP 位址僅用於限制每個來源的請求次數、阻擋濫用的連線，以及排查問題。證明紀錄中的紀錄不會因為 IP 位址而被標記或移除：證明成立的紀錄就算數。",
      "有些請求不經過伺服器，直接由 Cloudflare 回應：下載證明紀錄和廢止清冊（data.iamreal.tw，包括過卡時頁面自動下載的廢止清冊）、過卡頁面的程式和電路檔，以及由 Cloudflare 的快取直接回應的頁面。這些請求不在上述的連線紀錄中，但它們的來源 IP 位址、網址和時間，也包含在 Cloudflare 後台提供我們查閱的抽樣連線資料中，可查閱的範圍同樣是最近 31 天。",
    ],
  },
  {
    heading: "Cloudflare",
    paragraphs: [
      "本網站整個託管在 Cloudflare 上：伺服器的程式在 Cloudflare 的機器上執行，頁面、證明紀錄、連線紀錄和回饋也都存放在 Cloudflare 的機器上，沒有其他的主機。回饋的內容可能另外保存在我們的信箱（Gmail）、維護者的電腦和 Anthropic 的系統中，見下方「回饋」。",
      "· Cloudflare 看得到所有連線。Cloudflare 的後台提供我們查閱的是抽樣的連線資料。Cloudflare 內部的紀錄，依照它的隱私權政策保存，保存多久，連維護者也無法控制。\n· Cloudflare 的機房遍布世界各地，資料的存放位置可能在台灣以外。",
    ],
  },
  {
    heading: "Cookie 和使用統計",
    paragraphs: [
      "本網站不使用 cookie。頁面上沒有其他公司的分析或追蹤程式。設計師後台則在自己的網域上使用一個 cookie 記住登入狀態，見下方「設計師的帳號」。",
      "為了了解網站和 app 哪裡不好用，頁面和 app 會自動向伺服器傳送使用統計：",
      "· 打開了哪一種頁面：首頁、島民證明、查詢頁、「所有島民證明」頁、常見問題、如何檢查島民證明、如何驗證證明紀錄、「用電腦和讀卡機要準備什麼」頁、把島民證明掛到個人檔案、隱私權說明、給開發者、為什麼需要島民證明、島民證明如何運作、過卡。打開島民證明時，包括是哪一張\n· 從哪個網站連過來，只記錄網域，例如 google.com\n· 過卡進行到哪一步，停下來時的錯誤代碼\n· 按了哪些按鈕，例如「開始過卡」「下載 app」\n· 瀏覽器和作業系統的種類；在網頁上過卡時，另外包括它們的版本和讀卡機的名稱\n· 過卡的幾個步驟花了多久，只分成幾個區間，不是確切的時間\n· 在 app 中過卡時：手機型號（系統提供的型號代碼，不是你為手機取的名稱）、系統版本、app 的版本",
      "使用統計的內容只能是事先定好的代號，照固定格式檢查的島民證明短編號、來源網域、版本號、讀卡機名稱和手機型號，以及下列三種隨機編號。其中沒有你輸入的文字，也沒有卡片上的任何內容。",
      "· 造訪編號：瀏覽頁面時帶著，一次造訪一個，關閉分頁就消失。我們看得出你這一次看了哪些頁面，看不出你之後有沒有再來。從過卡的頁面回到其他頁面時，會換一個新的\n· 過卡裝置編號：過卡時帶著，送出證明時也帶著，保存在 app 或瀏覽器中，產生 31 天後更換。我們看得出這 31 天內，同一台裝置過了幾次卡、用了哪幾張卡片。瀏覽頁面時不帶\n· 嘗試編號：一次過卡一個，只保存在記憶體中，開始下一次過卡或關閉網頁、app 時就刪除。因此，我們看得出你在過卡完成之後的畫面，是否按了「複製連結」或「分享到 Threads」",
      "這些編號由你的裝置隨機產生，更換時不保留舊的編號，做法寫在公開的程式碼中。因此我們認不出一個月以前的你。",
      "瀏覽器設定了「不要追蹤」時，使用統計仍會照常傳送。造訪編號只串連得起同一個分頁幾分鐘內的請求，而這些請求本來就從同一個 IP 位址送出；過卡裝置編號用於查核濫用和排查問題，和用於限制請求次數的 IP 位址一樣，不提供退出的選項。",
      "透過過卡裝置編號，同一台裝置 31 天內的每一次過卡都串連得起來，不論當時連的是哪個網路。用自己的手機替家人過卡時，我們在這 31 天內也看得出那幾張卡片是用同一支手機過卡的。",
      "每一筆使用統計保存 31 天，其中沒有 IP 位址。伺服器另外將使用統計加總成每天和每月的次數，永久保存；其中沒有 IP 位址，也沒有造訪編號、過卡裝置編號或嘗試編號。每張島民證明只保存每個月的總數：被打開幾次、「下載 app」被按了幾次、從它開始了幾次過卡。系統版本、app 版本、瀏覽器和作業系統的版本、讀卡機的名稱，也只保存每個月的總數；手機型號不加總，只在每一筆使用統計中保存 31 天。",
      "島民證明上「下載 app」的連結帶著這張島民證明的短編號，App Store 和 Google Play 據此告訴我們每張島民證明帶來幾次安裝。因此 Apple 和 Google 知道經由這個連結的安裝來自哪一張島民證明。app 不讀取連結中的這個短編號。",
      "過卡停下來時，使用統計中包含停在哪一步和原因的代號，但不包含是哪一張卡片。如果停下來的原因是卡片已被廢止或暫時停用，我們在這 31 天內看得出有一台裝置用一張這樣的卡片過卡，但看不出是哪一張。使用統計中沒有 IP 位址；不過，如果這台裝置在這 31 天內也送出過證明，連線紀錄中那一筆有同一個過卡裝置編號和當時的 IP 位址。",
      "這些數字只有我們看得到，不會公開在任何頁面上。",
      "例外：本網站收到大量請求而無法正常運作時，我們會暫時開啟 Cloudflare 的檢查頁，事後公告開啟了多久。這段期間打開首頁、島民證明、查詢頁或「所有島民證明」頁，要先通過一次檢查；通過後，Cloudflare 會放置一個 cf_clearance cookie，只用來記住你已通過檢查，預設 30 分鐘後失效。過卡和下載證明紀錄不受影響。",
    ],
  },
  {
    heading: "訪客：瀏覽島民證明時",
    paragraphs: [
      "打開一張島民證明時，頁面會直接向 Threads 載入那個帳號的個人檔案，讓你當場確認帳號主人有沒有放上這張島民證明的連結。因此 Threads 知道有人從你的 IP 位址瀏覽了這個帳號的個人檔案；如果這個瀏覽器已登入 Threads，Threads 很可能也知道是哪個帳號在瀏覽。",
      "頁面上沒有 Threads 的程式，也不會把你瀏覽的是哪一頁告訴 Threads。　了解更多",
    ],
  },
  {
    heading: "帳號主人：如果有人宣告了你的帳號",
    paragraphs: [
      "任何持卡人都可以宣告任何帳號，宣告不代表帳號主人同意。如果你的帳號被宣告了：",
      "· 證明紀錄中會有「有一張卡片宣告了 @你的帳號」。連維護者也不知道那是誰的卡片，也沒有辦法替你查詢。\n· 你可以把那張島民證明的連結放在自己的個人檔案上，表示你承認它；不放，就表示沒有承認。島民證明的頁面會嵌入你的個人檔案，讓訪客自行判斷。\n· 我們不提供刪除或隱藏宣告的服務，也無法阻止別人宣告你的帳號。收到依法提出的要求時，我們會個別處理。\n· 證明紀錄是公開的，任何人都可以下載保存；別人已經下載保存的證明紀錄無法收回。",
    ],
  },
  {
    heading: "為什麼無法刪除宣告",
    paragraphs: [
      "證明紀錄的用處，是讓任何人都能自行重算，確認維護者沒有造假。要做到這一點，每一筆紀錄都必須附上證明，而且永久保存：",
      "· 如果可以刪除一筆宣告，證明紀錄就無法證明維護者沒有偷偷刪除其他的宣告。\n· 只刪除帳號名稱也沒有用：證明是針對帳號名稱算出的，把猜測的名稱代入驗證，就找得回來。\n· 如果允許沒有證明的刪除，任何人冒充持卡人，就能讓別人的紀錄消失。",
      "你可以做的是收回：再過卡一次，把那個帳號從清單中移除，立即生效。收回本身也會寫入證明紀錄，原本的紀錄仍然保留。",
      "這是設計上的選擇。如果你認為自己依法有權要求刪除或停止處理，請來信，我們會個別處理。",
    ],
  },
  {
    heading: "我們不蒐集的資料",
    paragraphs: [
      "· 身分證字號、姓名、出生日期\n· 自然人憑證本身，包括憑證序號和公鑰（伺服器只收到簽發它的是第幾代發證金鑰，見上方「持卡人：送出並公開的資料」）；卡片的簽章\n· PIN 碼\n· 你在 Threads 的登入資訊、密碼、私訊、追蹤名單。過卡不需要登入 Threads",
      "你自己寫在回饋裡的內容，以及你附上的截圖中出現的內容除外，見下方「回饋」。設計師在設計師後台的署名欄填寫本名時，我們會蒐集這個姓名，見下方「設計師的帳號」。",
    ],
  },
  {
    heading: "回饋",
    id: "feedback",
    paragraphs: [
      "你在網站的「意見回饋」頁或 app 中送出回饋時，我們蒐集下列資料，用來了解問題、改進本網站和 app，以及在需要時回覆你：",
      "· 你寫的內容\n· 你附上的截圖（選填，最多三張）\n· 你填的電子郵件地址（選填）\n· 送出時自動帶上的資料：使用的是網頁版，以及瀏覽器和作業系統的種類及版本；在 app 中送出時，則是 iOS 或 Android 的 app、app 的版本及 build 號碼、系統版本和手機型號（系統提供的型號代碼，不是你為手機取的名稱）\n· 收到的時間\n· 連線的 IP 位址：伺服器只用它限制每個來源的請求次數，不和回饋一起保存",
      "回饋不會自動帶上過卡裝置編號、造訪編號、嘗試編號和請求編號。不過，從過卡出錯的畫面按「回報問題」時，如果畫面上有請求編號，它會先填在內容的第一行；你沒有刪除就送出時，如果那一次請求寫入了連線紀錄（見上方「連線紀錄」），我們可以用它找到那一筆，得知那一次送出的島民編號和帳號。此外，Cloudflare 的後台提供我們查閱抽樣的連線資料，其中可能有送出回饋時的 IP 位址和時間（見上方「連線紀錄」），可查閱的範圍是最近 31 天；在這 31 天內，我們可能把一份回饋對應到同一個 IP 位址的某一次過卡。",
      "· 回饋在收到 90 天後自動刪除，不論是否處理完。\n· 網站與 App 在送出前，會在你的裝置上將你附上的截圖重新存檔，移除圖片中的拍攝地點、拍攝裝置等資料，並縮小過大的圖片。截圖畫面上的內容，例如姓名，不會因此移除，我們也不會自動找出或遮蔽其中的個人資料；介意的話，請先自行打上馬賽克。\n· 回饋不會公開。我們處理時，可能把回饋，包括你填的電子郵件地址和附上的截圖，傳送給 AI 工具（Anthropic 的 Claude）協助整理；傳送給 Anthropic 的資料依照 Anthropic 的條款保存，不受 90 天的限制。維護者用這個工具讀回饋時，對話紀錄和讀過的截圖留在維護者的電腦上，同樣不受 90 天的限制。回饋的原文和截圖不會上傳到 GitHub：要在 GitHub 上建立公開的 issue 時，我們改寫成不含個人資料的內容。\n· 送出回饋的請求不記錄在連線紀錄中。\n· 我們回覆你時往來的信件，保存在我們的信箱（Gmail）中，不受 90 天的限制。\n· 你可以來信要求提早刪除你的回饋。",
    ],
  },
  {
    heading: "其他看得到資料的對象",
    paragraphs: [
      "· 所有人：證明紀錄、廢止清冊的存檔、每天的指紋和程式碼都公開。",
      "· Cloudflare：看得到所有連線，見上方「Cloudflare」。",
      "· 內政部：伺服器從內政部下載公開的廢止清冊。我們不會把任何持卡人的資料傳送給內政部，也沒有持卡人的姓名、身分證字號或自然人憑證可以傳送（你自己附在回饋裡的除外）。",
      "· 內政部的讀卡元件：在電腦上過卡時，讀取卡片上的自然人憑證和請卡片簽章，都透過你電腦上的內政部讀卡元件，和其他使用自然人憑證的網站相同。元件會經手你的自然人憑證、你輸入的 PIN 碼、要簽章的內容和卡片的簽章。這些都在你自己的電腦上：網頁把 PIN 碼交給元件時不經過網路，也不經過伺服器。我們沒有檢查過元件是否會留存或傳送這些資料。",
      "· Threads：我們不和 Threads 交換資料。島民證明的頁面會向 Threads 載入個人檔案，見上方「訪客：瀏覽島民證明時」。",
      "· Apple 和 Google：app 從 App Store、Google Play 安裝。商店自行蒐集安裝數、各版本的使用量和當機報告；當機報告只來自在手機設定中同意分享的人，我們看得到報告，但不知道是誰。這些資料依照 Apple 的隱私權政策和 Google 的隱私權政策處理。",
      "· Anthropic：我們處理回饋時，可能把回饋，包括你填的電子郵件地址和附上的截圖，傳送給 Anthropic 的 AI 工具 Claude，見上方「回饋」。",
      "· 來信：你寄來的信、我們回覆你的回饋時往來的信件，以及你的電子郵件地址，都保存在我們的信箱（Gmail）中。",
    ],
  },
  {
    heading: "保存期限",
    paragraphs: [
      "· 證明紀錄、雜湊清單、每天的指紋、廢止清冊的存檔：永久保存。這是任何人皆可獨立驗證的前提。\n· 每天公開的卡片狀態檔：7 天。\n· 島民證明所選的卡面：保存到下次換卡面；即使拿掉所有帳號，也不刪除。換卡面許可的雜湊：30 分鐘，許可到期後刪除。\n· 連線紀錄，包括送出沒有成功時記錄的內容：31 天。每一筆使用統計：31 天。\n· 回饋：90 天。我們回覆時往來的信件、維護者電腦上的對話紀錄和讀過的截圖，以及傳送給 Anthropic 的資料，不受 90 天的限制。\n· 使用統計加總成的每天和每月的次數：永久保存，其中沒有 IP 位址，也沒有造訪編號、過卡裝置編號或嘗試編號。每張島民證明只有每個月的總數。\n· 設計師的帳號：未經核准的帳號，在註冊 30 天後自動刪除。設計師後台的登入狀態：30 天。用來計算每天寄出幾封驗證碼的 IP 位址雜湊和電子郵件地址雜湊：保存到當天結束。設計師後台的資料刪除後，可能仍保存在 Cloudflare 的還原點中，最長 30 天。\n· 測試網站的證明紀錄會不定期清空。清空之後，其中的紀錄和島民證明就找不到了；別人已經下載保存的證明紀錄無法收回。清空時，島民證明所選的卡面和還沒到期的換卡面許可的雜湊不會刪除，留在伺服器上不再使用。",
    ],
  },
  {
    heading: "你的權利，和本說明的修改",
    paragraphs: [
      "依《個人資料保護法》，你可以就你的個人資料行使下列權利：查詢或請求閱覽、請求製給複製本、請求補充或更正、請求停止蒐集、處理或利用，以及請求刪除。證明紀錄的內容本來就公開；不提供刪除的理由見上方「為什麼無法刪除宣告」。如果你認為自己依法有權要求刪除或停止處理，想查詢連線紀錄中和你有關的部分，或想提早刪除你送出的回饋，請寫信到 th33ts@gmail.com，我們會個別處理。",
      "過卡時送出的證明（見上方「持卡人：送出並公開的資料」）和連線的 IP 位址，是完成過卡所必需的；不提供，就無法過卡。過卡裝置編號和使用統計不提供退出的選項（見上方「Cookie 和使用統計」）。回饋的電子郵件地址是選填的；不填，我們就無法回覆你。在設計師後台註冊時，電子郵件地址、署名，以及 Threads 帳號或作品集的連結都是必填的；不提供，就無法註冊。",
      "本說明存放在公開的程式庫中，每一次修改都有紀錄，任何人都看得到修改了什麼、在什麼時候修改。　修改紀錄",
    ],
  },
  {
    heading: "設計師的帳號",
    id: "designers",
    paragraphs: [
      "投稿卡面的設計師，在設計師後台（studio.iamreal.tw）用電子郵件地址註冊，由我們核准。我們蒐集下列資料，用於審核註冊、聯絡設計師，以及讓設計師登入：",
      "· 電子郵件地址\n· 署名，以及註冊時填寫的 Threads 帳號或作品集的連結\n· 註冊的時間，以及帳號是否已經核准\n· 連線的 IP 位址：伺服器用它限制每個來源的請求次數，以及每天寄出的驗證碼數量。為了計算每天的數量，伺服器把 IP 位址和日期算成雜湊，保存到當天結束（台灣時間）。IPv4 位址的數量有限，取得這份雜湊的人可以推算出原本的位址。Cloudflare 自己保存的連線資料，見上方「連線紀錄」。",
      "· 這些資料不公開。除了 Cloudflare（見上方「Cloudflare」和下方的寄送紀錄），只有我們和設計師本人看得到。\n· 設計師後台無法讀取證明紀錄和連線紀錄；設計師的帳號不會連到任何一張卡片或島民編號。\n· 未經核准的帳號，在註冊 30 天後自動刪除。\n· 設計師後台的資料刪除後，可能仍保存在 Cloudflare 的還原點中，最長 30 天。\n· 設計師後台使用一個 cookie 記住登入狀態，這個 cookie 只在設計師後台的網域上使用，30 天後失效。\n· 設計師後台的信件透過 Cloudflare 寄出。Cloudflare 的寄送紀錄中有收件人的電子郵件地址；信件的內容由 Cloudflare 保存約 7 天。\n· 在註冊頁或登入頁輸入電子郵件地址後，設計師後台會寄一封信到那個地址。在登入頁輸入沒有註冊過的電子郵件地址時，寄出的信說明這個地址還沒有註冊；Cloudflare 的寄送紀錄中同樣有這個地址。為了計算每天寄到同一個地址的信件數量，伺服器把這個地址和日期算成雜湊，保存到當天結束（台灣時間）；取得這份雜湊的人，可以確認某一個地址當天是否被輸入過。",
    ],
  },
];

/** The words of a section that are links, and where they go (privacy.md, under each section). */
const LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Cloudflare: { 它的隱私權政策: "https://www.cloudflare.com/privacypolicy/" },
  "訪客：瀏覽島民證明時": { 了解更多: "/faq#threads-knows" },
  其他看得到資料的對象: { "Apple 的隱私權政策": "https://www.apple.com/legal/privacy/", "Google 的隱私權政策": "https://policies.google.com/privacy" },
  "你的權利，和本說明的修改": { 修改紀錄: "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/privacy.md" },
};

/** The section whose points begin in bold from the start (privacy.md, section 2), and the paragraph after which they do (section 4). */
const BOLD_POINTS = "重點摘要";
const BOLD_FROM = "要知道的事：";

/** `text`, each of `links`' words where it appears a link. */
function linked(text: string, links: Readonly<Record<string, string>>): Html {
  const pieces: Html[] = [];
  let rest = text;
  for (;;) {
    let first: { at: number; words: string } | null = null;
    for (const words of Object.keys(links)) {
      const at = rest.indexOf(words);
      if (at >= 0 && (first === null || at < first.at)) first = { at, words };
    }
    if (first === null) break;
    pieces.push(html`${rest.slice(0, first.at)}<a href="${links[first.words]!}">${first.words}</a>`);
    rest = rest.slice(first.at + first.words.length);
  }
  pieces.push(html`${rest}`);
  return new Html(pieces.map((p) => p.text).join(""));
}

/** A point whose first sentence is in bold. */
function boldFirst(text: string, links: Readonly<Record<string, string>>): Html {
  const end = text.indexOf("。") + 1;
  return end <= 0 ? html`<strong>${linked(text, links)}</strong>` : html`<strong>${linked(text.slice(0, end), links)}</strong>${linked(text.slice(end), links)}`;
}

/**
 * The paragraphs of a section: a paragraph whose lines all start with · is items of a list, and lists that follow one another
 * are one list; another paragraph's lines are lines of one paragraph.
 */
function body(heading: string, paragraphs: readonly string[]): Html {
  const links = LINKS[heading] ?? {};
  const out: Html[] = [];
  let items: Html[] = [];
  let bold = heading === BOLD_POINTS;
  const endList = (): void => {
    if (items.length > 0) out.push(html`<ul class="dots">\n${items}\n</ul>`);
    items = [];
  };
  for (const p of paragraphs) {
    const lines = p.split("\n");
    if (lines.every((l) => l.startsWith("· "))) {
      for (const l of lines) {
        const text = l.slice(2);
        items.push(html`<li>${bold ? boldFirst(text, links) : linked(text, links)}</li>`);
      }
      continue;
    }
    endList();
    if (p === BOLD_FROM) {
      out.push(html`<p><strong>${p}</strong></p>`);
      bold = true;
      continue;
    }
    out.push(html`<p>${new Html(lines.map((l) => linked(l, links).text).join("<br>\n"))}</p>`);
  }
  endList();
  return html`${out}`;
}

export function privacyPage(): Document {
  const [title, updated, ...opening] = OPENING;
  const content = html`<section class="intro">
<h1 class="title">${title!}</h1>
<p class="small">${updated!}</p>
${body("", opening)}
</section>
${SECTIONS.map((s) => html`<section class="part">
<h2${s.id === undefined ? new Html("") : html` id="${s.id}"`}>${s.heading}</h2>
${body(s.heading, s.paragraphs)}
</section>`)}`;
  return { title: title!, kind: "privacy", content };
}
