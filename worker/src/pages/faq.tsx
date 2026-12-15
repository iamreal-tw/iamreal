// The questions and answers of design/copy/faq.md, each written once: the
// FAQ page (/faq) has every one, in 最多人問的 or under its category, the home
// page the ones design/copy/home.md (常見問題) lists. The markup is the Go backend's
// (e159ab9:server/pages/templates/faq.html, faq-answers.html). A blank line in
// faq.md is a new paragraph; its lines that start with · are a list.
import { buttonVariants } from "iamreal-ui/button.tsx";
import type { ReactNode } from "react";
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";

/** One question: its id on the FAQ page (faq.md, under each question), the question and its answer. */
export interface Question {
  readonly id: string;
  readonly question: string;
  readonly answer: ReactNode;
}

/**
 * One question as MOST_ASKED and CATEGORIES write it: its answer, or for an answer that says
 * something of the site it is on, how it is written with that.
 */
interface Entry {
  readonly id: string;
  readonly question: string;
  readonly answer: ReactNode | ((site: FaqSite) => ReactNode);
}

/** What an answer may say of the site it is on. */
export interface FaqSite {
  /** The most card proofs of one card a day (settings.ts, `dailyLimit`): on a test log's site its setting (design/copy/test-site.md), 3 on the production log's. */
  readonly dailyLimit: number;
  /** Whether this is a test log's site: only there does 我想支持島民證明，可以做什麼？ invite designers, to the test studio (design/copy/test-site.md). */
  readonly testLog: boolean;
}

/** One category: its name, its id on the FAQ page (faq.md, under each category) and its questions, in faq.md's order. */
export interface Category {
  readonly name: string;
  readonly id: string;
  readonly questions: readonly Entry[];
}

/** The group at the top of faq.md, 最多人問的: six questions, their answers open when the page opens; not in the list of the categories. */
export const MOST_ASKED: Category = {
  name: "最多人問的",
  id: "most-asked",
  questions: [
    {
      id: "personal-data",
      question: "我的個資會外流嗎？",
      answer: <>
        <p><strong>姓名和身分證字號不會，除非你自己寫在回饋裡，或附在截圖裡。</strong>除了這兩種情況，你的姓名、身分證字號、自然人憑證和 PIN 碼都不會離開你的裝置。公開的證明紀錄會記載哪個 Threads 帳號有島民證明，但無法從中查出是哪一張卡片。</p>
        <p><strong>注意：</strong>拿到你的卡片和 PIN 碼的人，查得出這張卡片的島民證明寫過哪些帳號，所以請小心保管卡片。</p>
      </>,
    },
    {
      id: "government",
      question: "政府會知道我是哪個帳號嗎？",
      answer: <>
        <p><strong>從證明紀錄查不出來。</strong>Threads、政府和維護者，都查不出一張島民證明是用哪一張卡片取得的。這也是島民證明只接受實體卡片的原因。</p>
        <p>但你取得、更新或停用島民證明時，連線的 IP 位址會保存 31 天，用於限制請求次數、阻擋濫用及釐清問題。</p>
        <p>從證明紀錄查不出是哪一張卡片，前提是卡片的金鑰（RSA 2048）目前無法破解，所以這並不是永久的保證。</p>
      </>,
    },
    {
      id: "free",
      question: "這個服務要錢嗎？",
      answer: <>
        <p><strong>不用。</strong></p>
      </>,
    },
    {
      id: "not-a-troll",
      question: "有島民證明，就代表不是網軍嗎？",
      answer: <>
        <p><strong>不代表。</strong>島民證明只代表有人用一張真的自然人憑證，表示島民證明上寫的 Threads 帳號是台灣人。島民證明無法阻止台灣人把自己的卡片賣掉，但會讓假帳號的成本變得很高。</p>
        <p>自然人憑證需要本人到戶政事務所申辦，一張 250 元。一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次；要建立一萬個有島民證明的帳號，得先有一萬張真的卡片。</p>
      </>,
    },
    {
      id: "without-one",
      question: "沒有島民證明，就代表不是台灣人嗎？",
      answer: <>
        <p><strong>不代表。</strong>島民證明是自願取得的，很多台灣人沒有自然人憑證，或沒有取得島民證明。沒有島民證明的人，依然可能是台灣人。</p>
      </>,
    },
    {
      id: "no-card-yet",
      question: "我還沒有自然人憑證，怎麼辦？",
      answer: <>
        <p><strong>本人帶身分證正本，到任何一間戶政事務所申辦。</strong>滿 18 歲、未受監護宣告就可以申辦，不限戶籍地。申請時要填一個電子郵件信箱。工本費 250 元，當天拿到卡片。</p>
      </>,
    },
  ],
};

/** The four categories of faq.md, in its order, after 最多人問的. */
export const CATEGORIES: readonly Category[] = [
  {
    name: "關於隱私",
    id: "cat-privacy",
    questions: [
      {
        id: "account-public",
        question: "我的 Threads 帳號會出現在網站上嗎？",
        answer: <>
          <p><strong>會。</strong>島民證明上寫的 Threads 帳號是公開的：</p>
          <ul className="dots">
            <li>島民證明頁會列出目前及曾經填寫的帳號。目前的帳號名稱已停止公開時，頁面會顯示提示。過去的紀錄仍列出日期和當時做的事，已遮蔽的名稱不會出現。</li>
            <li>輸入帳號名稱，可以查到目前寫有該帳號且可顯示的島民證明。</li>
            <li>帳號名稱預設永久公開。改成別的帳號或停用島民證明後，原本的紀錄仍會公開。任何人都能下載證明紀錄及每天公布的「島民證明總覽」，查閱未遮蔽的帳號名稱。</li>
          </ul>
          <p>「所有島民證明」頁的清單不列帳號名稱。</p>
          <p>依法必須停止提供某張卡片的紀錄所列的一個帳號名稱時，我們會在公開資料中遮蔽該名稱。每次遮蔽或恢復帳號名稱，我們都會為每筆受影響的紀錄公開記下一行。如果該筆紀錄尚未公布，我們會在首次公布該筆紀錄時，依序寫出每一次遮蔽和恢復。遮蔽前已下載完整紀錄的人仍保有其中的帳號名稱，我們無法收回。</p>
          <p>任何人都能從證明紀錄整理出一份名單，列出曾有人用自然人憑證取得島民證明的 Threads 帳號；名單上的帳號可能成為詐騙的目標。我們不會主動私訊你，也不會向你要 PIN 碼；PIN 碼只在你用本網站或 app 取得、更新、修改或停用島民證明時，由你自己輸入。</p>
          <p>你的姓名和身分證字號不會出現在網站上，從證明紀錄也查不出是哪一張卡片。</p>
        </>,
      },
      {
        id: "security",
        question: "島民證明服務安全嗎？",
        answer: <>
          <p><strong>我們無法保證沒有漏洞，但程式碼和證明紀錄全部公開，任何人都能檢查。</strong>程式碼公開在 <a href="https://github.com/iamreal-tw/iamreal">GitHub</a>；任何人都能用公開的程式獨立驗證每一張島民證明，不必相信我們。</p>
          <p>島民證明的演算法由 AI 做過設計層面的檢查，還沒有外部的專家審查過。歡迎到 GitHub 回報你發現的問題。</p>
          <p>島民證明怎麼運作、無法保證哪些事，寫在<a href="/how">島民證明如何運作</a>。</p>
        </>,
      },
      {
        id: "what-we-see",
        question: "維護者看得到什麼？",
        answer: <>
          <p><strong>我們看得到的資料，比證明紀錄裡公開的內容多。</strong>證明紀錄裡公開的內容，包括 Threads 帳號、島民編號、日期和每一筆紀錄的證明。你的姓名、身分證字號、自然人憑證和 PIN 碼都不會傳送到伺服器，除非你自己寫在回饋裡，或附在截圖裡。</p>
          <p>你送出證明時，只要伺服器開始驗證這份證明，就會寫入一筆連線紀錄，包括時間、結果、IP 位址和臨時裝置編號等資料；開始驗證之後沒有成功時，你送出的整份請求內容，包括島民編號、帳號、題目和證明，也原樣記錄在同一筆連線紀錄裡。連線紀錄保存 31 天後自動刪除。本網站透過 Cloudflare 提供服務，Cloudflare 的後台提供我們查閱抽樣的連線資料，其中包含 IP 位址，可查閱的範圍是最近 31 天。連線紀錄和 Cloudflare 的這份資料，我們只用於阻擋濫用及釐清問題；詳見隱私權說明的「連線紀錄」。</p>
          <p>如果你送出回饋，我們看得到你寫的內容、填的 Email 和送出時自動帶上的資料，見隱私權說明的「送回饋時，誰會看到我提供的資料？」。</p>
          <p>網站與 app 也會自動回傳使用統計，例如打開了哪一種頁面、取得或更新島民證明走到哪一步，讓我們知道大家在哪裡卡住。使用統計帶著隨機的編號，最長一個月就會更換，所以維護者認不出一個月以前的你。本網站平常不使用 cookie，頁面上也沒有其他公司的分析或追蹤程式。</p>
        </>,
      },
      {
        id: "threads-knows",
        question: "打開一張島民證明，Threads 會知道嗎？",
        answer: <>
          <p><strong>會。</strong></p>
          <p>如果你在 Threads 裡點連結，網頁是用 Threads 內建的瀏覽器打開的，它是 Meta 的程式，看得到你打開了哪一頁。想避免的話，請複製網址，用你自己的瀏覽器打開。</p>
          <p>島民證明頁顯示帳號時，會直接嵌入該帳號的 Threads 個人檔案。Threads 因此知道有人從你的 IP 位址瀏覽了該個人檔案。如果這個瀏覽器已經登入 Threads，Threads 很可能也知道你是哪個帳號，在看哪個個人檔案。</p>
        </>,
      },
    ],
  },
  {
    name: "它能證明什麼",
    id: "cat-what",
    questions: [
      {
        id: "someone-else",
        question: "可以替別人的帳號取得島民證明嗎？",
        answer: <>
          <p><strong>不可以，只能填你自己的帳號。</strong>但本網站無法確認填寫的帳號是否屬於簽署人，所以無法事先阻止有人填上別人的帳號。一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次；用在別人的帳號上，就不能同時用在自己的帳號上。</p>
          <p>所以島民證明要和個人檔案一起看：帳號的個人檔案上有這張島民證明的連結，才代表這個帳號承認這張證明。如果有人替你的帳號取得了一張，你仍然可以用自己的自然人憑證取得另一張，再把它的連結放到 Threads 個人檔案上。</p>
        </>,
      },
      {
        id: "owner-settings",
        question: "有人在簽署島民證明時填了我的帳號，怎麼辦？",
        answer: <>
          <p><strong>你可以決定哪些島民證明能顯示你的帳號。</strong><a href="/proof-log#q">查詢你的 Threads 帳號</a>，再選「設定顯示方式」。</p>
        </>,
      },
      {
        id: "lent-or-sold",
        question: "卡片借人或賣給別人怎麼辦？",
        answer: <>
          <p><strong>拿到卡片和 PIN 碼的人，就能產生一筆新的證明紀錄；我們無法判斷使用卡片的人是不是自然人憑證上的那個人。</strong></p>
          <p>但把自然人憑證交給別人，代價遠遠大過一張島民證明。卡片加上 PIN 碼，就是你在網路上的身分證和印鑑：對方可以用你的名義報稅、查你的財產和所得資料、向政府申辦各種業務，簽署的文件有法律效力。</p>
          <p>別人看島民證明時，還會注意上次用自然人憑證簽署是幾天前。卡片掛失之後，就不能再用它更新島民證明。</p>
        </>,
      },
      {
        id: "why-refresh",
        question: "為什麼要定期回來更新？",
        answer: <>
          <p><strong>只有用自然人憑證簽署島民證明的當下，才檢查得到這張自然人憑證在效期內、不在廢止清冊上。</strong>卡片之後遺失、被廢止、到了別人手上，證明紀錄都不會知道。下一次更新島民證明時，才會再檢查一次。</p>
          <p>有惡意的持卡人可能會反覆辦新卡、替某個帳號取得島民證明、再掛失卡片。掛失的卡片無法再更新島民證明，這些島民證明上次用自然人憑證簽署的日期就會停住；一般的持卡人則可以持續更新同一張島民證明。</p>
          <p>我們不會寄信或傳訊息提醒你更新島民證明。提醒只會來自你手機上的島民證明 app，而且是你自己設定的。</p>
        </>,
      },
      {
        id: "lost-card",
        question: "卡片遺失了，我的島民證明怎麼辦？",
        answer: <>
          <p><strong>先去掛失。</strong>掛失之後，等內政部更新廢止清冊（通常幾小時，最長一天多），那張卡片就不能再用來更新島民證明。</p>
          <p>舊的那一張島民證明還會留在證明紀錄裡，沒有人能把它刪除，但它上次用自然人憑證簽署的日期會停住，越來越舊。</p>
          <p>補辦的新卡片可以重新取得一張島民證明。使用 app 的話，請在設定按「我換了新的自然人憑證」。取得之後，記得把 Threads 個人檔案上的連結，換成新的那一張島民證明的連結。</p>
        </>,
      },
      {
        id: "ordinal",
        question: "島民證明上的「第 N 張」是什麼？",
        answer: <>
          <p><strong>「第 N 張」代表這張自然人憑證第一次留下有效的紀錄時，是證明紀錄裡的第幾張卡片。</strong>你可以當成「第 N 張開始使用島民證明的卡片」。之後改成別的帳號、停用島民證明再恢復、更新島民證明，號碼都不變；換了新的自然人憑證會拿到新的號碼。</p>
        </>,
      },
      {
        id: "profile-not-shown",
        question: "島民證明上的個人檔案為什麼顯示不出來？",
        answer: <>
          <p><strong>可能是這個帳號不公開、關掉了讓別的網站嵌入的設定、改了名稱，或已經不存在。</strong>這幾種情況下，Threads 嵌入的個人檔案顯示的樣子相同，分不出是哪一種。</p>
          <p>這種時候，請直接到 Threads 上看那個帳號的個人檔案有沒有這張島民證明的連結。</p>
        </>,
      },
      {
        id: "renamed",
        question: "我改了 Threads 的名稱，島民證明會跟著改嗎？",
        answer: <>
          <p><strong>不會。</strong>證明紀錄記載的是你填上的帳號名稱，我們查不到 Threads 上的改動。請回來更新島民證明，把帳號改成新的名稱；這算改成別的帳號，一張自然人憑證在 Threads 終身最多只能改 5 次。每一次改動都會公開記錄。</p>
          <p>請留意，你在 Threads 的舊名稱之後可能被別人註冊使用。記得改掉島民證明上的名稱，避免它繼續寫著舊的帳號。</p>
        </>,
      },
    ],
  },
  {
    name: "怎麼用",
    id: "cat-use",
    questions: [
      {
        id: "who-can-use",
        question: "誰可以用？",
        answer: <>
          <p><strong>持有一張有效的、本國國民的自然人憑證（實體卡片），就可以用。</strong></p>
          <ul className="dots">
            <li>不是本國國民：不行。非本國國民持有的自然人憑證無法用於島民證明。</li>
            <li>未滿 18 歲：目前不行。自然人憑證要年滿 18 歲才能申辦。</li>
            <li>行動自然人憑證：不行。它的簽章要經過內政部的伺服器，內政部查得出是誰在使用，簽章時還需要輸入身分證字號。它的金鑰每年更換，換手機也會換；金鑰一換就是新的島民編號，一個人就能取得好幾張島民證明。</li>
          </ul>
        </>,
      },
      {
        id: "change-or-remove",
        question: "帳號填錯、想改帳號、想停用島民證明怎麼辦？",
        answer: ({ dailyLimit }) => <>
          <p><strong>帳號填錯或想改成別的帳號：可以回來更新島民證明，改成別的帳號。</strong>一張自然人憑證在 Threads 終身最多只能改 5 次，用掉的次數不會恢復；當天發現填錯、當天改掉，也算一次。所有的紀錄都會保存在證明紀錄裡，任何人都能查閱。</p>
          <p>想停用島民證明：可以回來停用，這不算在 5 次裡。若仍可填回上次的帳號，這次不計入更換次數。如果上次填的帳號名稱已遮蔽，你仍可用這張卡片改填別的帳號或停用島民證明。遮蔽期間，你不能用這張卡片再填同一個帳號。填別的帳號仍算一次更換。停用之後，在本網站搜尋這個帳號會找不到你的島民證明，但以前的紀錄仍會公開。</p>
          <p>同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 {dailyLimit} 次。</p>
          <p>成功送出改填帳號或停用的操作後，伺服器會新增一筆公開紀錄。已公布的每筆紀錄，其雜湊和順序都固定，供任何人獨立核對。依法必須停止提供帳號名稱時，我們會遮蔽該名稱，並公開記錄這項處理。</p>
        </>,
      },
      {
        id: "how-many",
        question: "一張自然人憑證可以取得幾張島民證明？",
        answer: <>
          <p><strong>一張自然人憑證只能取得一張島民證明，上面寫一個 Threads 帳號。</strong>你有兩個 Threads 帳號的話，只能選一個。</p>
          <p>有些人可能需要改用別的 Threads 帳號，所以一張自然人憑證在 Threads 終身最多只能改 5 次。每一次改動都會留下公開的紀錄，任何人都能查閱。</p>
        </>,
      },
      {
        id: "new-card",
        question: "換了新的自然人憑證，個人檔案上的連結要換嗎？",
        answer: <>
          <p><strong>要換。</strong>用新的自然人憑證取得的是另一張島民證明，連結和原本的不同。請先用新的自然人憑證取得島民證明；使用 app 的話，請在設定按「我換了新的自然人憑證」。取得之後，再把 Threads 個人檔案上的連結，換成新的那一張島民證明的連結。</p>
          <p>如果自然人憑證只是展期，沒有換卡片，島民編號就不會變，島民證明也還是同一張，所以連結不用換。</p>
        </>,
      },
    ],
  },
  {
    name: "誰在做",
    id: "cat-who",
    questions: [
      {
        id: "who",
        question: "誰在做島民證明？",
        answer: <>
          <p><strong>Opass Chang，一個希望能改善台灣網路討論環境、減少假帳號協同行為的台灣軟體工程師。</strong>目前由本人負擔開發與伺服器維護費用，沒有政黨、政府或公司出資。如果你想了解我，歡迎到我的 <a href="https://opasschang.com">Blog</a>。</p>
        </>,
      },
      {
        id: "support",
        question: "我想支持島民證明，可以做什麼？",
        answer: (site) => <>
          <p><strong>{site.testLog ? "下面三件事最有幫助。" : "下面兩件事最有幫助。"}</strong></p>
          <ul className="dots">
            <li>把島民證明放到 Threads 個人檔案：取得島民證明之後，把它的連結貼到個人檔案，大家就看得到。</li>
            <li>邀朋友取得島民證明：邀請持有本國國民的自然人憑證的朋友，取得自己的島民證明。</li>
            {site.testLog && <li>投稿卡面：如果你是設計師，歡迎你設計島民證明的卡面，請先<a href="https://test-studio.iamreal.tw/signup">註冊設計師帳號</a>。</li>}
          </ul>
        </>,
      },
      {
        id: "politics",
        question: "島民證明有政治立場嗎？",
        answer: <>
          <p><strong>島民證明不詢問、也不審查政治立場。</strong>只要持有有效的本國國民自然人憑證，就能取得島民證明；任何政治立場的人都可以使用。</p>
        </>,
      },
      {
        id: "shutdown",
        question: "這個服務倒了怎麼辦？",
        answer: <>
          <p><strong>島民證明的網址會打不開，也沒有地方可以取得或更新島民證明。</strong></p>
          <p>證明紀錄都是公開的。任何人都可以下載並保存證明紀錄，自己獨立驗證每一筆。原始碼也都是公開的，任何人都能重新架設類似的服務。</p>
          <p>萬一我們放網站的服務商帳號拿不回來，證明紀錄另外存了一份在別的服務商，可以還原。只有出事當天（台灣時間午夜之後）才送出的會不見，服務恢復後要再用自然人憑證簽署一次。</p>
        </>,
      },
      {
        id: "request-id",
        question: "回報問題時要附的請求編號是什麼？",
        answer: <>
          <p><strong>伺服器回了錯誤時，取得或更新島民證明的畫面會顯示一串請求編號。</strong>編號下面有「回報問題」連結，點選後會打開「意見回饋」頁，內容的第一行已經填好這個編號。附上它，我們比較容易找出是哪一次請求出了問題；那一次請求如果寫入了連線紀錄，我們也查得到那一次送出的島民編號和帳號。不想附上，送出前刪除那一行即可。</p>
          <p>回饋不會自動帶上請求編號：只有你留在內容裡的編號，我們才收得到。</p>
        </>,
      },
    ],
  },
];

/** The question with this id, one whose answer is the same on every site (the home page's are). */
export function question(id: string): Question {
  for (const c of [MOST_ASKED, ...CATEGORIES]) for (const q of c.questions) if (q.id === id) return answerOn(q, null);
  throw new Error(`faq: no question ${id}`);
}

/** The question with its answer on this site; null for a question whose answer is the same on every site. */
function answerOn(q: Entry, site: FaqSite | null): Question {
  if (typeof q.answer !== "function") return { ...q, answer: q.answer };
  if (site === null) throw new Error(`faq: the answer of ${q.id} says something of the site`);
  return { ...q, answer: q.answer(site) };
}

/**
 * The FAQ page: under the title the list of the categories, each a link to
 * its category; then 最多人問的, its six questions open, then each category,
 * its questions folded as the home page's are (faq.md, at the top). A
 * question is a <details> with the question's id, the question its
 * <summary>, which opens and closes it without a script. The page loads the
 * copy buttons' script (site/copy.js), which opens the question the address
 * names (/faq#<id>): browsers do not open a <details> that is itself the
 * target. After the last question the button to a card proof, then the foot
 * (faq.md, 最後一題下面).
 */
export async function faqPage(site: FaqSite): Promise<Document> {
  const questions = (c: Category, open: boolean): ReactNode =>
    c.questions.map((e) => answerOn(e, site)).map((q) => <QuestionDetails key={q.id} q={q} open={open} />);
  const content = await fromReact(
    <>
      <h1 className="title">常見問題</h1>
      <div className="faq-body">
        <nav className="categories" aria-label="分類">
          <ol>
            {CATEGORIES.map((c) => <li key={c.id}><a href={`#${c.id}`}>{c.name}</a></li>)}
          </ol>
        </nav>
        <div className="faq-questions">
          <section className="category most-asked" id={MOST_ASKED.id}>
            <h2>{MOST_ASKED.name}</h2>
            {questions(MOST_ASKED, true)}
          </section>
          {CATEGORIES.map((c) =>
          <section key={c.id} className="category" id={c.id}>
            <h2>{c.name}</h2>
            {questions(c, false)}
          </section>)}
          <p className="ask"><a className={`${buttonVariants({ size: "xl" })} big`} href="/proof" data-count="start_card_proof">取得我的島民證明</a></p>
        </div>
      </div>
    </>,
  );
  return { title: "常見問題", kind: "faq", script: true, content };
}

/**
 * One question as the FAQ page has it: a <details> with the question's id,
 * which a link to /faq#<id> names; open when the page opens for 最多人問的.
 */
function QuestionDetails({ q, open }: { q: Question; open: boolean }) {
  return <details className="question" id={q.id} open={open}><summary>{q.question}</summary>{q.answer}</details>;
}
