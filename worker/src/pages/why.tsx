// Why a proof (/why): design/copy/why.md, laid out after design/DESIGN.md and
// design/screens/why-desktop.png, why-phone.png. Two sections: why, with one
// example post and the question under it; what we can change together, with the same thread of comments drawn three
// times, the three boxes and the button.
//
// The page is of the home page's layer (docs/design/principles.md, 首頁和事實頁)
// but has its own class, why-page, and its own rules in the style sheet: the
// home page is laid out again on its own (#717).
//
// The drawings (design/DESIGN.md, 插圖): avatars are a person's shape, of a
// colour each (sketch.tsx, `Avatar`), whichever comment has a card, the
// accounts grey bars, the small cards faces only (proof-card.ts, cardFace),
// the same three faces as the home page's comments (example-faces.ts). A
// comment with no card beside it looks the same as one with a card. What is
// drawn is hidden from a screen reader; the figure of the three threads is
// told in one sentence instead (why.md, 2.).
import { buttonVariants } from "iamreal-ui/button.tsx";
import type { ReactNode } from "react";
import type { ExampleFaces } from "./example-faces.ts";
import type { Document } from "./layout.ts";
import { cardFace } from "./proof-card.ts";
import { fromReact, raw } from "./react.ts";
import { AUTHOR_AVATAR, Avatar, CommentAvatar } from "./sketch.tsx";

/** The link preview (why.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "為什麼需要島民證明？";

/** The example post's comments (why.md, 1.): each an avatar, a grey bar for its account, its words. */
const COMMENTS = ["現在才知道，震驚到說不出話", "難怪最近越來越亂，原來有人在背後操作", "用 AI 查了一下，錢怎麼流的都查得到，大家自己去看"];

/** The number of comments of each drawn thread; the style sheet gives each row's grey bar its own length. */
const ROWS = 6;

/** One drawn thread (why.md, 2.): its label, and which of its comments (from 0) have a small card beside them. */
interface Thread {
  readonly label: string;
  readonly cards: readonly number[];
}

/** The three threads: each one's cards are the one before's and more. */
const THREADS: readonly Thread[] = [
  { label: "現在", cards: [2] },
  { label: "更多人取得", cards: [0, 2, 4] },
  { label: "再更多", cards: [0, 1, 2, 4, 5] },
];


/** A comment's face goes by its place, so the same comment has the same card in each of the three threads. */
function Thread({ t, faces }: { t: Thread; faces: ExampleFaces }) {
  return <div className="thread">
    <p className="label">{t.label}</p>
    <ul>
      {Array.from({ length: ROWS }, (_, i) =>
        <li key={i}><CommentAvatar i={i} /><span className="bar"></span><span className="mini">{t.cards.includes(i) ? raw(cardFace(faces.comment(i))) : null}</span></li>)}
    </ul>
  </div>;
}

function Tier({ kind, when, name, words, children }: { kind: "now" | "later"; when: string; name: string; words: string; children?: ReactNode }) {
  return <div className={`tier ${kind}`}>
    <p className="when">{when}</p>
    <h3>{name}</h3>
    <p>{words}</p>
    {children}
  </div>;
}

function Content({ faces }: { faces: ExampleFaces }) {
  return <>
    <section className="why">
      <div className="in split">
        <div className="head">
          <h1 className="kicker">為什麼需要島民證明？</h1>
          <p className="heading">AI 讓假扮真人越來越容易。</p>
          <p className="lede">當一篇貼文有上千則留言，我們很難知道背後有多少不同的人參與。帳號可以被大量建立，聲量也可能受到協同操作。</p>
          <p className="lede">一位從事網路行銷超過 20 年的業者，在 YouTube 頻道<a href="https://www.youtube.com/watch?v=jiIN4ZdYm8A">志祺七七 2026 年 12 月 22 日的影片</a>中受訪時說，他手上最多曾同時有 2 萬多個假帳號；影片也提到，一個現成的帳號大約只要台幣幾十元。現在，連模仿不同的語氣、產生各種不同的觀點，也能交給 AI。隨著 AI 個人助理逐漸普及，一個人就能輕易操作許多帳號，營造出許多人參與討論的假象。</p>
          <p className="lede">我們可以立場不同、對社會議題有不同的看法。但知道彼此是同一國的人，討論才有意義。有島民證明的帳號，每一個都要用掉一張自然人憑證；要開一百個，就要有一百張。</p>
        </div>
        <div className="side">
          <figure className="post">
            <div className="op"><Avatar n={AUTHOR_AVATAR} /><div>
              <p className="kind">一則「大家都不知道的真相」（示意）</p>
              <blockquote>我一直以為大家都知道○○背後是誰在出錢，沒想到知道的人這麼少。</blockquote>
              <p className="count">2,316 則留言</p>
            </div></div>
            <ul className="comments">
              {COMMENTS.map((c, i) => <li key={i}><CommentAvatar i={i} /><span className="said"><span className="who" aria-hidden="true"></span>{c}</span></li>)}
            </ul>
            <p className="count more">還有 2,313 則</p>
          </figure>
          <p className="ask">看到這樣一串留言，你分得出背後有幾個真的台灣人嗎？</p>
        </div>
      </div>
    </section>
    <section className="together">
      <div className="in">
        <h2 className="kicker">我們一起，能改變什麼？</h2>
        <p className="heading"><span className="line">越多人取得島民證明，</span><span className="line">我們就多一份可以驗證的資訊。</span></p>
        <figure className="grow">
          <p className="sr">同一串留言的示意，畫了三次：現在，六則留言裡有一則的旁邊有島民證明；更多人取得之後，有三則；再更多人取得之後，有五則。</p>
          <div className="threads" aria-hidden="true">
            {THREADS.map((t) => <Thread key={t.label} t={t} faces={faces} />)}
          </div>
          <figcaption>示意：一則貼文底下的留言。越多人取得，就有越多留言多一份可以查證的資訊。</figcaption>
        </figure>
        <div className="tiers">
          <Tier kind="now" when="現在" name="查一個帳號有沒有島民證明" words="任何人都能查一個 Threads 帳號有沒有島民證明，以及每一張上次用自然人憑證簽署是幾天前。" />
          <Tier kind="later" when="延伸應用" name="分析一則貼文的留言區" words="開發者可以利用島民證明的公開資料製作瀏覽器外掛，讓你看到一則貼文下，有多少比例的留言帳號有島民證明，以及這個比例隨時間的變化。">
            <a href="/developers">你是開發者？歡迎一同幫忙。</a>
          </Tier>
          <Tier kind="later" when="願景" name="讓網路聲量變得更真實" words="我們在意隱私，也在意每一個人的意見。我們希望島民證明能帶來更正向的網路討論環境：就像投票是一人一票，而不是誰講話比較大聲，誰就說了算。" />
        </div>
        <p className="closing"><span className="line">平台不會替我們做這件事。</span><span className="line">我們自己來。</span></p>
        <p className="act"><a className={`${buttonVariants({ size: "xl" })} big`} href="/proof" data-count="start_card_proof">取得我的島民證明</a></p>
      </div>
    </section>
  </>;
}

export async function whyPage(faces: ExampleFaces): Promise<Document> {
  return { title: TITLE, kind: "why-page", content: await fromReact(<Content faces={faces} />) };
}
