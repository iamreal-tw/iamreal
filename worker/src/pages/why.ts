// Why a proof (/why): design/copy/why.md, laid out after design/DESIGN.md and
// design/screens/why-desktop.png, why-phone.png. Three sections: why, with one
// example post and the question under it; the one sentence of what we need;
// what we can change together, with the same thread of comments drawn three
// times, the three boxes and the button.
//
// The page is of the home page's layer (docs/design/principles.md, 首頁和事實頁)
// but has its own class, why-page, and its own rules in the style sheet: the
// home page is laid out again on its own (#717).
//
// The drawings (design/DESIGN.md, 插圖): avatars are plain grey circles, the
// accounts grey bars, the small cards faces only (proof-card.ts, cardFace),
// the same three faces as the home page's comments (example-faces.ts). A
// comment with no card beside it looks the same as one with a card. What is
// drawn is hidden from a screen reader; the figure of the three threads is
// told in one sentence instead (why.md, 3.).
import type { ExampleFaces } from "./example-faces.ts";
import { type Html, html } from "./html.ts";
import type { Document } from "./layout.ts";
import { cardFace } from "./proof-card.ts";

/** The link preview (why.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "為什麼需要島民證明？";

/** The example post's comments (why.md, 1.): each an avatar, a grey bar for its account, its words. */
const COMMENTS = ["現在才知道，震驚到說不出話", "難怪最近越來越亂，原來有人在背後操作", "用 AI 查了一下，錢怎麼流的都查得到，大家自己去看"];

/** The number of comments of each drawn thread; the style sheet gives each row's grey bar its own length. */
const ROWS = 6;

/** One drawn thread (why.md, 3.): its label, and which of its comments (from 0) have a small card beside them. */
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

/** A drawn piece of the example post, an avatar or the grey bar of an account: empty, hidden from a screen reader. */
const drawn = (kind: "avatar" | "who"): Html => html`<span class="${kind}" aria-hidden="true"></span>`;

/** A comment's face goes by its place, so the same comment has the same card in each of the three threads. */
function thread(t: Thread, faces: ExampleFaces): Html {
  const rows = Array.from(
    { length: ROWS },
    (_, i) => html`<li><span class="avatar"></span><span class="bar"></span><span class="mini">${t.cards.includes(i) ? cardFace(faces.comment(i)) : html``}</span></li>`,
  );
  return html`<div class="thread"><p class="label">${t.label}</p>
<ul>
${rows}
</ul></div>`;
}

function tier(kind: "now" | "later", when: string, name: string, words: string): Html {
  return html`<div class="tier ${kind}"><p class="when">${when}</p>
<h3>${name}</h3>
<p>${words}</p></div>`;
}

const content = (faces: ExampleFaces): Html => html`<section class="why">
<div class="in split">
<div class="head">
<h1 class="kicker">為什麼需要島民證明？</h1>
<p class="heading"><span class="line">我們看得見聲量，</span><span class="line">卻不一定看得清它的來源。</span></p>
<p class="lede">當一篇貼文有上千則留言，我們很難知道背後有多少不同的人參與。帳號可以被大量建立，聲量也可能受到協調操作。AI 只會讓這件事更便宜、更像真人。</p>
<p class="lede">我們可以立場不同、對社會議題有不同的看法。但知道彼此是同一國的人，討論才有意義。至少你知道，對面不是誰一口氣開出來的一百個帳號。</p>
</div>
<div class="side">
<figure class="post">
<div class="op">${drawn("avatar")}<div>
<p class="kind">一則「大家都不知道的真相」（示意）</p>
<blockquote>我一直以為大家都知道○○背後是誰在出錢，沒想到知道的人這麼少。</blockquote>
<p class="count">2,316 則留言</p>
</div></div>
<ul class="comments">
${COMMENTS.map((c) => html`<li>${drawn("avatar")}<span class="said">${drawn("who")}${c}</span></li>`)}
</ul>
<p class="count more">還有 2,313 則</p>
</figure>
<p class="ask">看到這樣一串留言，你分得出背後有幾個真的台灣人嗎？</p>
</div>
</div>
</section>

<section class="need">
<div class="in">
<h2 class="heading"><span class="line">AI 讓假扮真人越來越容易，</span><span class="line">我們需要可以驗證的資訊。</span></h2>
</div>
</section>

<section class="together">
<div class="in">
<h2 class="kicker">我們一起，能改變什麼？</h2>
<p class="heading"><span class="line">越多人取得島民證明，</span><span class="line">我們就多一份可以驗證的資訊。</span></p>
<figure class="grow">
<p class="sr">同一串留言的示意，畫了三次：現在，六則留言裡有一則的旁邊有島民證明；更多人取得之後，有三則；再更多人取得之後，有五則。</p>
<div class="threads" aria-hidden="true">
${THREADS.map((t) => thread(t, faces))}
</div>
<figcaption>示意：一則貼文底下的留言。有島民證明的留言越多，代表真正參與討論的台灣人也越多。</figcaption>
</figure>
<div class="tiers">
${tier("now", "現在", "查一個帳號有沒有台灣人背書", "任何人都能查一個 Threads 帳號有沒有島民證明，和它上次用自然人憑證確認是幾天前。")}
${tier("later", "之後", "讓操作行為更容易被檢視", "任何人都能用公開的資料做服務或外掛，分析留言裡有島民證明的帳號比例。")}
${tier("later", "願景", "讓網路聲量變得更真實", "我們在意隱私，也在意每一個人的意見。我們希望島民證明能帶來更正向的網路討論環境：就像投票是一人一票，而不是誰講話比較大聲，誰就說了算。")}
</div>
<p class="closing"><span class="line">平台不會替我們做這件事。</span><span class="line">我們自己來。</span></p>
<p class="act"><a class="button big" href="/proof" data-count="start_card_proof">取得我的島民證明</a></p>
</div>
</section>`;

export function whyPage(faces: ExampleFaces): Document {
  return { title: TITLE, kind: "why-page", content: content(faces) };
}
