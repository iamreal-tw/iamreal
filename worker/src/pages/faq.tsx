// The questions and answers of design/copy/faq.md, each written once: the
// FAQ page (/faq) has every one, in 最多人問的 or under its category, the home
// page the ones design/copy/home.md (常見問題) lists. The markup is the Go backend's
// (e159ab9:server/pages/templates/faq.html, faq-answers.html). A blank line in
// faq.md is a new paragraph; its lines that start with · are a list.
import { buttonVariants } from "iamreal-ui/button.tsx";
import type { ReactNode } from "react";
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";
import { studioLinks } from "./studio-links.ts";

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
  /** Whether this is a test log's site: its designers' studio is the test one (studio-links.ts). */
  readonly testLog: boolean;
}

/** One category: its name, its id on the FAQ page (faq.md, under each category) and its questions, in faq.md's order. */
export interface Category {
  readonly name: string;
  readonly id: string;
  readonly questions: readonly Entry[];
}

/** The group at the top of faq.md, 最多人問的: six questions; not in the list of the categories. */
export const MOST_ASKED: Category = {
  name: "最多人問的",
  id: "most-asked",
  questions: [
    {
      id: "personal-data",
      question: "我的個資會外流嗎？",
      answer: <>
        <p><strong>取得島民證明時，你的姓名、身分證字號、自然人憑證和 PIN 碼都不會離開你的裝置。</strong>你的 Threads 帳號會公開，但無法從證明紀錄查出是哪一張卡片。</p>
        <p>回報問題時，請勿在文字或截圖中提供敏感資訊。</p>
        <p><strong>注意：</strong>拿到你的卡片和 PIN 碼的人，查得出這張卡片的島民證明寫過哪些帳號，請妥善保管。</p>
        <p>取得、更新或停用島民證明時，請只在 iamreal.tw 或官方的「島民證明」app 輸入 PIN 碼。如果這時在其他網站輸入，對方可能用你的卡片取得島民證明，或把你的島民證明改成別的帳號。</p>
      </>,
    },
    {
      id: "government",
      question: "政府會知道我是哪個帳號嗎？",
      answer: <>
        <p><strong>從證明紀錄查不出來。</strong>即使是政府，也無法從證明紀錄得知哪一張自然人憑證對應哪個 Threads 帳號。</p>
        <p>但這項保障取決於目前的加密技術，並非永久保證。此外，取得、更新或停用島民證明時，連線的 IP 位址會保存 31 天。</p>
      </>,
    },
    {
      id: "free",
      question: "這個服務要錢嗎？",
      answer: <>
        <p>不用。</p>
      </>,
    },
    {
      id: "not-a-troll",
      question: "有島民證明，就代表不是網軍嗎？",
      answer: <>
        <p><strong>不代表。</strong>島民證明無法阻止網軍，但能提高操作大量帳號的成本。要讓一萬個帳號都有島民證明，就需要一萬張不同的自然人憑證。</p>
      </>,
    },
    {
      id: "without-one",
      question: "沒有島民證明，就代表不是台灣人嗎？",
      answer: <>
        <p><strong>不代表。</strong>島民證明是自願取得的，很多台灣人沒有自然人憑證，或沒有取得島民證明。</p>
      </>,
    },
    {
      id: "no-card-yet",
      question: "我還沒有自然人憑證，怎麼辦？",
      answer: <>
        <p><strong>島民證明目前只接受本國國民的自然人憑證（實體卡片）。</strong></p>
        <p>符合<a href="https://moica.nat.gov.tw/apply.html">申辦資格</a>的民眾，請本人攜帶身分證正本，到任一戶政事務所申辦。申辦時需要提供電子郵件信箱和手機號碼，工本費 250 元，當天就能拿到卡片。</p>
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
          <p><strong>會。</strong>你的 Threads 帳號會公開，任何人都可以查詢及下載公開的證明紀錄。即使更換帳號或停用島民證明，過去的紀錄仍會公開。</p>
          <p>依法必須遮蔽帳號名稱時，我們會遮蔽該名稱，但無法收回別人已經下載的資料。</p>
          <p>請留意，公開的帳號可能成為詐騙目標。我們不會主動私訊你，也不會向你索取 PIN 碼。</p>
        </>,
      },
      {
        id: "security",
        question: "島民證明服務安全嗎？",
        answer: <>
          <p><strong>我們無法保證沒有漏洞。</strong>島民證明的程式碼公開在 <a href="https://github.com/iamreal-tw/iamreal">GitHub</a>，任何人都能檢查程式碼、獨立驗證島民證明。</p>
          <p>目前演算法已由 AI 檢查過設計，尚未經過外部專家審查。</p>
          <p><a href="/how">島民證明如何運作</a></p>
        </>,
      },
      {
        id: "what-we-see",
        question: "維護者看得到什麼？",
        answer: <>
          <p><strong>除了公開的證明紀錄，我們還看得到以下資料。</strong></p>
          <ul className="dots">
            <li><strong>連線紀錄</strong>：包括 IP 位址、時間和驗證結果等，保存 31 天。開始驗證後未成功的請求，會保留完整的請求內容。我們也能查閱 Cloudflare 最近 31 天的抽樣連線資料。</li>
            <li><strong>意見回饋</strong>：你填寫的內容、電子郵件信箱及自動附上的資料。</li>
            <li><strong>使用統計</strong>：例如你瀏覽了哪些類型的頁面、在哪個步驟遇到困難。</li>
          </ul>
          <p>使用自然人憑證簽署時，我們看不到你的姓名、身分證字號、自然人憑證和 PIN 碼。</p>
        </>,
      },
      {
        id: "threads-knows",
        question: "打開一張島民證明，Threads 會知道嗎？",
        answer: <>
          <p><strong>島民證明頁顯示帳號時，會嵌入 Threads 個人檔案，因此 Threads 知道你的 IP 位址和你正在查看的帳號。</strong>如果瀏覽器同時傳送登入資料，Threads 也可能知道你用哪個帳號瀏覽。</p>
          <p>如果你使用 Threads 內建的瀏覽器，Threads 還能知道你打開了哪個網址。</p>
        </>,
      },
    ],
  },
  {
    name: "它能證明什麼",
    id: "cat-what",
    questions: [
      {
        id: "sponsored",
        question: "有島民證明，就代表貼文不是業配嗎？",
        answer: <>
          <p><strong>不代表。</strong>島民證明只說明一件事：有人用一張自然人憑證，表示這個 Threads 帳號是台灣人。使用帳號的人仍然可能收費發文，也可能把帳號交給別人經營。</p>
          <p>不過，想讓大量帳號都有島民證明，藉此假扮成許多人，成本會比較高：每一個帳號都需要一張不同的自然人憑證。</p>
        </>,
      },
      {
        id: "someone-else",
        question: "可以替別人的帳號取得島民證明嗎？",
        answer: <>
          <p><strong>不可以，只能填你自己的帳號。</strong>但本網站無法確認帳號是否屬於簽署人，因此請同時確認該帳號的 Threads 個人檔案上是否有這張島民證明的連結。</p>
          <p>如果有人擅自填寫你的帳號，你可以<a href="/proof-log#q">查詢你的 Threads 帳號</a>，選擇「設定顯示方式」，決定哪些島民證明可以顯示你的帳號。</p>
        </>,
      },
      {
        id: "owner-settings",
        question: "有人在簽署島民證明時填了我的帳號，怎麼辦？",
        answer: <>
          <p><strong>你可以決定哪些島民證明能顯示你的帳號。</strong><a href="/proof-log#q">查詢你的 Threads 帳號</a>，再選「設定顯示方式」，選擇所有島民證明都不顯示你的帳號，或只在你指定的一張上顯示。接著照頁面的說明，從該帳號私訊 @iamreal.tw。之後想變更設定或恢復顯示，也用同樣的方式。</p>
          <p>設定只影響本網站和 app，不會更改證明紀錄。我們會公開你的帳號、設定和設定日期，包括你指定的是哪一張。</p>
        </>,
      },
      {
        id: "lent-or-sold",
        question: "卡片借人或賣給別人怎麼辦？",
        answer: <>
          <p><strong>拿到你的自然人憑證和 PIN 碼的人，就能使用你的卡片取得島民證明。</strong>我們無法判斷使用者是否為自然人憑證上記載的人。</p>
          <p>對方還能以你的名義報稅、查詢財產和所得資料，甚至以你的名義簽署電子文件。請勿將卡片和 PIN 碼交給他人。</p>
        </>,
      },
      {
        id: "why-refresh",
        question: "為什麼要定期回來更新？",
        answer: <>
          <p><strong>每次更新島民證明時，網站或 app 都會重新檢查自然人憑證是否仍然有效。</strong>如果憑證已過期，或已列入這次檢查使用的廢止清冊，就無法更新。</p>
          <p>其他人可以從上次簽署的日期，知道這張島民證明有多久沒有更新。</p>
          <p>我們不會寄信或傳訊息提醒你更新。你可以自行在島民證明 app 設定提醒。</p>
        </>,
      },
      {
        id: "lost-card",
        question: "卡片遺失了，我的島民證明怎麼辦？",
        answer: <>
          <p><strong>請先掛失自然人憑證。</strong>掛失後，等內政部更新廢止清冊、網站採用新的清冊，舊卡片就無法再用來更新島民證明。過去的紀錄仍會保留。</p>
          <p>補辦新卡後，請重新取得島民證明，並更新 Threads 個人檔案上的連結。使用 app 的話，請先到設定點選「我換了新的自然人憑證」。</p>
        </>,
      },
      {
        id: "ordinal",
        question: "島民證明上的「第 N 張」是什麼？",
        answer: <>
          <p><strong>代表這是第幾張取得島民證明的自然人憑證。</strong>例如「第 128 張」，就代表這是第 128 張取得島民證明的卡片。</p>
          <p>更新島民證明或改成別的帳號，號碼都不會改變。換了新卡才會取得新的號碼。</p>
        </>,
      },
      {
        id: "profile-not-shown",
        question: "島民證明上的個人檔案為什麼顯示不出來？",
        answer: <>
          <p><strong>可能是帳號不公開、禁止其他網站嵌入個人檔案、改了名稱，或已經不存在。</strong></p>
          <p>請直接到 Threads 查看該帳號的個人檔案，確認是否有這張島民證明的連結。</p>
        </>,
      },
      {
        id: "renamed",
        question: "我改了 Threads 的名稱，島民證明會跟著改嗎？",
        answer: <>
          <p><strong>不會。</strong>其他人可能在 Threads 註冊你的舊帳號名稱，請記得更新島民證明，避免它繼續顯示舊名稱。</p>
          <p>每次修改都會留下公開紀錄，每張自然人憑證終身最多只能修改 5 次。</p>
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
          <p><strong>持有有效的本國國民自然人憑證（實體卡片）就可以使用。</strong></p>
          <p>目前不支援行動自然人憑證及外來人口自然人憑證。未滿 18 歲的民眾因尚無法申辦自然人憑證，也暫時無法使用。</p>
        </>,
      },
      {
        id: "expired-card",
        question: "自然人憑證過期了，怎麼辦？",
        answer: <>
          <p><strong>過期的自然人憑證不能用於島民證明，需要先展期或換新卡。</strong></p>
          <p>過期 3 年內、還沒有展期過的卡片，可以申請展期；其他過期的卡片需要換新卡。</p>
        </>,
      },
      {
        id: "phone-cannot-read",
        question: "手機感應不到自然人憑證，怎麼辦？",
        answer: <>
          <p><strong>可能是卡片沒有 NFC 功能，請先確認發卡時間。</strong>2017 年 8 月之前發的卡片沒有 NFC 功能，而且都已經過期，也不能再展期，需要換新卡。</p>
          <p>2020 年 12 月至 2021 年間發的部分卡片也沒有 NFC 功能，無法用手機感應，展期後也一樣。這類卡片在有效期限內，可以改用電腦和讀卡機取得或更新島民證明。</p>
        </>,
      },
      {
        id: "change-or-remove",
        question: "帳號填錯、想改帳號、想停用島民證明怎麼辦？",
        answer: ({ dailyLimit }) => <>
          <p><strong>你可以回來修改帳號或停用島民證明。</strong></p>
          <ul className="dots">
            <li><strong>修改帳號</strong>：每張自然人憑證終身最多只能改 5 次，即使當天填錯、當天修改，也算一次。</li>
            <li><strong>停用島民證明</strong>：停用及重新填回停用前的帳號，都不計入修改次數。停用後，搜尋該帳號將找不到這張島民證明。</li>
            <li><strong>帳號名稱已遭遮蔽</strong>：遮蔽期間只能改填其他帳號或停用，不能重新填寫同一個帳號。</li>
          </ul>
          <p>同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 {dailyLimit} 次。</p>
          <p>每次成功修改帳號或停用島民證明，都會留下公開紀錄。</p>
        </>,
      },
      {
        id: "how-many",
        question: "一張自然人憑證可以取得幾張島民證明？",
        answer: <>
          <p><strong>一張。</strong>每張自然人憑證同時只能對應一個 Threads 帳號，終身最多可以改 5 次。</p>
        </>,
      },
      {
        id: "new-card",
        question: "換了新的自然人憑證，個人檔案上的連結要換嗎？",
        answer: <>
          <p><strong>要換。</strong>請用新卡重新取得島民證明，再更新 Threads 個人檔案上的連結。使用 app 的話，請先到設定點選「我換了新的自然人憑證」。</p>
          <p>如果只是憑證展期，沒有換卡，就不用更換連結。</p>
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
          <p>Opass Chang，一個希望能改善台灣網路討論環境、減少假帳號協同行為的台灣軟體工程師。目前由本人負擔開發與伺服器維護費用，沒有政黨、政府或公司出資。如果你想了解我，歡迎到我的 <a href="https://opasschang.com">Blog</a>。</p>
        </>,
      },
      {
        id: "support",
        question: "我想支持島民證明，可以做什麼？",
        answer: (site) => <>
          <p><strong>島民證明需要越多人使用，才能發揮越大的價值。</strong>我們希望有一天，能有十萬名台灣 Threads 使用者取得島民證明，讓網路上的討論更貼近真實。</p>
          <p>你可以用以下方式幫助我們：</p>
          <ul className="dots">
            <li><strong>如果你是 Threads 使用者</strong>，請把島民證明放到你的個人檔案，並邀請身邊的朋友一起使用。</li>
            <li><strong>如果你喜歡畫畫或設計</strong>，歡迎為島民證明<a href={studioLinks(site.testLog).signUp}>設計卡面</a>，讓更多人願意分享自己的島民證明。</li>
            <li><strong>如果你是軟體開發者</strong>，歡迎<a href="/developers">利用島民證明的公開資料開發外掛或其他服務</a>，讓更多人受益。</li>
          </ul>
        </>,
      },
      {
        id: "politics",
        question: "島民證明有政治立場嗎？",
        answer: <>
          <p><strong>島民證明支持民主與言論自由等普世價值。</strong>我們不詢問、也不審查使用者的政治立場。只要符合資格，任何人都可以取得島民證明。</p>
        </>,
      },
      {
        id: "shutdown",
        question: "這個服務倒了怎麼辦？",
        answer: <>
          <p><strong>屆時將無法透過本網站取得、更新或查看島民證明。</strong></p>
          <p>不過，島民證明的程式碼和證明紀錄都是公開的，任何人都可以事先下載、獨立驗證，甚至重新架設類似的服務。</p>
        </>,
      },
      {
        id: "request-id",
        question: "回報問題時要附的請求編號是什麼？",
        answer: <>
          <p><strong>請求編號可以幫助我們找出哪一次請求出了問題。</strong></p>
          <p>如果錯誤畫面上有請求編號，點選「回報問題」後，網站或 app 會將編號填入回饋內容。如果該次請求的連線紀錄還在，我們也可能查到當時送出的島民編號和帳號。</p>
          <p>如果不想提供，送出前刪除編號即可。</p>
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
 * its category; then 最多人問的 and the four categories,
 * all questions folded as the home page's are (faq.md, at the top). A
 * question is a <details> with the question's id, the question its
 * <summary>, which opens and closes it without a script. The page loads the
 * copy buttons' script (site/copy.js), which opens the question the address
 * names (/faq#<id>): browsers do not open a <details> that is itself the
 * target. After the last question the button to a card proof, then the foot
 * (faq.md, 最後一題下面).
 */
export async function faqPage(site: FaqSite): Promise<Document> {
  const questions = (c: Category): ReactNode =>
    c.questions.map((e) => answerOn(e, site)).map((q) => <QuestionDetails key={q.id} q={q} />);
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
            {questions(MOST_ASKED)}
          </section>
          {CATEGORIES.map((c) =>
          <section key={c.id} className="category" id={c.id}>
            <h2>{c.name}</h2>
            {questions(c)}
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
 * which a link to /faq#<id> names.
 */
function QuestionDetails({ q }: { q: Question }) {
  return <details className="question" id={q.id}><summary>{q.question}</summary>{q.answer}</details>;
}
