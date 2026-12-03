// The home page: design/copy/home.md, from 第一屏 to 結尾 (the navigation
// bar and the foot are the layout's), laid out after design/DESIGN.md and
// design/screens/home-desktop.png, home-phone.png. Six sections: the first
// screen, how many there are, three steps, what is not made public, why,
// and the FAQ with the end.
//
// 常見問題 shows six questions of design/copy/faq.md, each with the answer
// faq.md has for it, from faq.ts, where the FAQ page reads them too.
//
// Every drawing is hidden from a screen reader, which is told it in one
// sentence instead (home.md). Nothing moves. An avatar is a circle with a person's
// shape in it (sketch.ts, `avatar`): grey for @alice, of a colour of its own for
// each account of the thread, and which colour does not go by whether a card
// is beside it. The pages allow no inline style
// (README.md, "頁面送的標頭"): everything is placed by the style sheet.
//
// The cards have faces of the list, a different one in each place
// (example-faces.ts).
import { dayOf } from "iamreal-protocol/date.ts";
import type { ExampleFaces } from "./example-faces.ts";
import { type Question, question } from "./faq.ts";
import { type Html, html, thousands } from "./html.ts";
import { type Document, INTRO, type Site } from "./layout.ts";
import { cardFace, proofCard } from "./proof-card.ts";
import { AUTHOR_AVATAR, avatar, commentAvatar, profile } from "./sketch.ts";

/** The home page's two numbers (home.md, 現在有幾張). */
export interface HomeNumbers {
  /** The cards that give their place on Threads to an account now. */
  readonly declared: number;
  /** Those among them whose last card proof is in the last 90 days. */
  readonly recent: number;
}

/** The six questions of 常見問題, in its order, by their ids on the FAQ page: the same words and the same markup as there (faq.ts). */
const QUESTIONS: readonly Question[] = ["personal-data", "government", "not-a-troll", "someone-else", "free", "who"].map(question);

/** The link preview (home.md, 連結被貼出去時的預覽): its title, the <title>, and the headline followed by the sentence under it. */
const TITLE = "島民證明";
const TAB_TITLE = "島民證明｜iamreal.tw";
const DESCRIPTION = "在 Threads 上證明你是台灣人。用自然人憑證取得一張島民證明，放到 Threads 個人檔案上，不必公開姓名和身分證字號。";

/** The fixed example of the drawings (home.md): the first screen's card, and the day every example card was signed on. */
const EXAMPLE = { account: "alice", shortId: "7K2Q9FM4XD", ordinal: 128 } as const;
const SIGNED = dayOf(2026, 11, 6);

/**
 * The deck of 現在有幾張, from the top card down (home.md). Without the
 * deck's script the first three are fanned out, `at` saying where, and the
 * rest are not shown.
 */
const DECK = [
  { account: "bob", ordinal: 127, at: "front" },
  { account: "carol.tw", ordinal: 126, at: "right" },
  { account: EXAMPLE.account, ordinal: EXAMPLE.ordinal, at: "left" },
  { account: "dave", ordinal: 125 },
  { account: "erin_w", ordinal: 124 },
  { account: "frank", ordinal: 123 },
  { account: "grace.lin", ordinal: 122 },
] as const;

/** The comments of 為什麼, in their order; `card` for the three with a small card beside them (home.md). */
const COMMENTS: readonly { readonly words: string; readonly card?: true }[] = [
  { words: "真的！我也在用，超好用" },
  { words: "先存起來 +1" },
  { words: "我用過，沒有說的那麼好", card: true },
  { words: "早知道就好了，謝分享" },
  { words: "已經推薦給同事了" },
  { words: "這一串的留言怎麼都這麼像？", card: true },
  { words: "用了一週，真的有差" },
  { words: "怎麼沒有早點看到這篇" },
  { words: "有人是實際用過的嗎", card: true },
];

/** The row of small outlines under a comment, where a thread has its actions (like, reply, repost, share): shapes only, no count and no name. */
const ACTS = html`<span class="acts"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 13.5C2 9.5 2.5 3.5 6 3.5c1.2 0 2 1 2 1.5 0-.5.8-1.5 2-1.5 3.5 0 4 6-2 10Z"/></svg><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2.5a5.5 5.5 0 1 0 2.6 10.3l2.9.7-.7-2.9A5.5 5.5 0 0 0 8 2.5Z"/></svg><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 7V5.5A1.5 1.5 0 0 1 5.5 4H11M9.5 2.5 11 4 9.5 5.5M12 9v1.5a1.5 1.5 0 0 1-1.5 1.5H5m1.5 1.5L5 12l1.5-1.5"/></svg><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.5 2.5 2.5 7l4 1.5 1.5 4ZM6.5 8.5l7-6"/></svg></span>`;

/** The picture of step 1: a hand holds a phone with NFC on its screen against the red citizen digital certificate behind it, a chip card with its yellow chip, the arcs of the reading beside them. Its colours are the style sheet's. */
const CARD_PHONE = html`<svg viewBox="0 0 120 96" aria-hidden="true" focusable="false"><g transform="rotate(32 84 62)"><rect class="id-card" x="66" y="40" width="34" height="50" rx="5"/><rect class="chip" x="84" y="50" width="11" height="14" rx="2.2"/><path class="on-chip" d="M84 57h3.5M91.5 57h3.5M89.5 50v14"/></g><g transform="rotate(-14 56 48)"><rect class="phone" x="38" y="8" width="38" height="76" rx="8"/><path d="M38 19h38M38 71h38M51 77.5h12"/><path class="letters" d="M41.8 37V24l6.4 13V24M52.8 37V24h5.2M52.8 30.3h4.2M71 26.6a4.9 6.5 0 1 0 0 7.8"/></g><path class="hand" d="M20 95C20 82 20.5 71 22 64.5C23.5 57.5 29 54.5 37.6 50.6C37.6 56 39 61.5 42.4 61L50.2 47.2A5 5 0 0 1 59 52L49 70.5C51 80 48.5 88.5 40 95"/><path transform="rotate(8 87 28)" d="M87 21a7 7 0 0 1 7 7M87 13a15 15 0 0 1 15 15M87 5a23 23 0 0 1 23 23"/></svg>`;

/** How many cards the row under 結尾 has when none of its faces is listed, each then the default face (example-faces.ts, `ROW_FACES`): more than the widest window shows, so that both ends run off it. */
const ROW_CARDS = 13;

/** The main action, and the link for a holder who has a proof already: on the first screen and at the end. `NEXT_BUTTON` is the same action on the deck's empty card, of the usual size. */
const BUTTON = html`<a class="button big" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`;
const NEXT_BUTTON = html`<a class="button" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`;
const AGAIN = html`<p class="again">已經有島民證明了？<a href="/proof" data-count="start_card_proof">更新我的島民證明</a></p>`;

export function homePage(site: Site, numbers: HomeNumbers, faces: ExampleFaces): Document {
  const declared = thousands(numbers.declared);
  // The comments with a small card, in their order: which face each has goes by it.
  const carded = COMMENTS.filter((c) => c.card === true);
  const content = html`<section class="hero">
<div class="in">
<div class="copy">
<h1 class="headline"><span class="line">在 Threads 上</span><span class="line">證明你是台灣人</span></h1>
<p class="lede">用自然人憑證取得一張島民證明，放到 Threads 個人檔案上，不必公開姓名和身分證字號。</p>
<p class="actions">${BUTTON}</p>
</div>
<div class="side">
<figure class="hero-figure">
<figcaption class="sr">Threads 個人檔案的示意：@${EXAMPLE.account} 的簡介下面有一個連結，連到一張島民證明：有人用一張自然人憑證，表示 Threads 的 @${EXAMPLE.account} 是台灣人。</figcaption>
<div class="drawing" aria-hidden="true">
<div class="framed">
<p class="drawing-title">Threads 個人檔案（示意）</p>
${profile({ name: null, account: `@${EXAMPLE.account}`, link: { address: `${site.host}/p/${EXAMPLE.shortId}`, framed: true, plain: true } })}
</div>
${proofCard({ account: EXAMPLE.account, checkedOn: SIGNED, ordinal: EXAMPLE.ordinal }, { face: faces.defaultFace })}
</div>
</figure>
<div class="intro">
<p>${INTRO[0]}</p>
<p>${INTRO[1]}</p>
</div>
${AGAIN}
</div>
</div>
</section>

<section class="tally">
<div class="in">
<div class="words">
<p class="stat"><span class="label">現在有</span> <b class="number">${declared}</b> <span class="unit">張島民證明</span></p>
<p class="recent">其中 ${thousands(numbers.recent)} 張在過去三個月內用自然人憑證確認過</p>
<p class="note">每一張島民證明，背後都是一張自然人憑證。</p>
<p class="more"><a href="/proof-log">看大家的島民證明</a></p>
</div>
<figure class="fan">
<figcaption class="sr">一疊示意的島民證明卡，最上面三張的帳號是 @bob、@carol.tw 和 @alice。</figcaption>
<div class="stack">
<div class="cards" aria-hidden="true">
${DECK.map((c, i) => html`<div${"at" in c ? html` class="${c.at}"` : html``}>
${proofCard({ account: c.account, checkedOn: SIGNED, ordinal: c.ordinal }, { face: faces.deck[i]!, lazy: true })}
</div>`)}
</div>
<div class="next"><p>下一張，<br>留給你。</p>${NEXT_BUTTON}</div>
</div>
<p class="example">此為示意卡片</p>
</figure>
</div>
</section>

<section class="get">
<div class="in">
<h2 class="heading"><span class="phone-line">只要 3 分鐘，</span><span class="phone-line">就可以取得島民證明</span></h2>
<ol class="three-steps">
<li>
<figure class="pic"><figcaption class="sr">示意：一隻手拿著手機，螢幕上寫著 NFC；手機靠著一張紅色的自然人憑證，旁邊是感應的弧線。</figcaption>
<div class="draw card-phone" aria-hidden="true">${CARD_PHONE}</div></figure>
<p class="n">1</p>
<div><h3>準備自然人憑證</h3>
<ul class="needs"><li>實體的卡片、PIN 碼</li><li>支援 NFC 的手機<span class="or">（也可以使用電腦和讀卡機）</span></li></ul></div>
</li>
<li>
<figure class="pic"><figcaption class="sr">示意：一個輸入欄位，裡面填著 @alice。</figcaption>
<div class="draw field" aria-hidden="true"><span class="box"><span class="typed">@alice</span><i class="caret"></i></span></div></figure>
<p class="n">2</p>
<div><h3>填上你的 Threads 帳號</h3>
<p>輸入 Threads 帳號，會取得島民證明的連結。</p></div>
</li>
<li>
<figure class="pic"><figcaption class="sr">示意：一張大頭貼和 @alice，下面是用紅框框起來的連結 iamreal.tw。</figcaption>
<div class="draw holder" aria-hidden="true">${avatar()}<b>@alice</b><span class="link">iamreal.tw</span></div></figure>
<p class="n">3</p>
<div><h3>放到 Threads 個人檔案上</h3>
<p>把連結貼到個人檔案，大家就看得到。</p></div>
</li>
</ol>
</div>
</section>

<section class="unseen">
<div class="in">
<h2 class="heading"><span class="line">證明你是台灣人，</span><span class="line">不必公開你是誰。</span></h2>
<div class="body">
<dl class="public">
<div><dt>不會公開</dt><dd>你的姓名、身分證字號</dd></div>
<div><dt>會公開</dt><dd>你填的 Threads 帳號、取得證明的日期</dd></div>
</dl>
<p class="more"><a href="/how">怎麼做到的</a></p>
</div>
</div>
</section>

<section class="reason">
<div class="in">
<div class="words">
<h2 class="heading">一起讓台灣的網路聲量更真實。</h2>
<p class="lede">當一篇貼文有上千則留言，我們很難知道背後有多少不同的人參與。帳號可以被大量建立，AI 只會讓這件事更便宜、更像真人。</p>
<p class="lede">要有一萬張島民證明，得先有一萬張自然人憑證。島民證明能有效增加假扮台灣人的成本。</p>
<p class="more"><a href="/why">為什麼需要島民證明？</a></p>
</div>
<figure class="thread">
<figcaption class="sr">示意：一則「真心推薦」的貼文，下面有九則留言，其中三則留言旁邊有一張島民證明卡。</figcaption>
<div class="post" aria-hidden="true">
<div class="op">${avatar(AUTHOR_AVATAR)}<div>
<p class="kind">一則「真心推薦」（示意）</p>
<p class="said">救命，這網站到底是在做功德還是怎樣<br>居然到現在都沒什麼人推 ○○○<br>十萬多個單字全部免費刷到飽</p>
<p class="count">428 則留言</p>
</div></div>
<ul class="replies">
${COMMENTS.map((c, i) => html`<li>${commentAvatar(i)}<div><span class="who"></span><p>${c.words}</p>${ACTS}</div>${c.card === true ? cardFace(faces.comment(carded.indexOf(c))) : html``}</li>`)}
</ul>
<p class="rest">還有 419 則</p>
</div>
<p class="caption">示意：一則貼文下面的留言，其中幾則的帳號有島民證明。</p>
</figure>
</div>
</section>

<section class="qa">
<div class="in">
<h2 class="heading">常見問題</h2>
<div class="questions">
${QUESTIONS.map((q) => html`<details><summary>${q.question}</summary>\n${q.answer}</details>`)}
</div>
<p class="more-qa"><a href="/faq">更多常見問題</a></p>
</div>
</section>

<section class="end">
<div class="in">
<h2 class="heading"><span class="line">現在有 ${declared} 張島民證明。</span><span class="line">下一張，留給你。</span></h2>
<p class="ask">${BUTTON}</p>
${AGAIN}
</div>
<figure class="row">
<figcaption class="sr">一整排示意的島民證明卡。</figcaption>
<div class="cards" aria-hidden="true">
${faces.endRow(ROW_CARDS).map((face) => cardFace(face, { whole: true }))}
</div>
</figure>
</section>`;
  return { title: TITLE, tabTitle: TAB_TITLE, description: DESCRIPTION, kind: "home", deck: true, content };
}
