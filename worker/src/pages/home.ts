// The home page: design/copy/home.md, from 第一屏 to 結尾 (the navigation
// bar and the foot are the layout's), laid out after design/DESIGN.md and
// design/screens/home-desktop.png, home-phone.png.
//
// 為什麼 is the beginning of section 1 of /why (why.ts, design/copy/why.md),
// the same words: a change to it is made in both.
//
// 常見問題 shows eight questions of design/copy/faq.md, each with the answer
// faq.md has for it, from faq.ts, where the FAQ page reads them too.
//
// The pages allow no inline style (README.md, "頁面送的標頭"), so whatever
// is placed by a number (a dot, the ratio bar) is SVG, placed by its
// attributes; the style sheet gives it its colours.
import { dayOf, formatDay } from "iamreal-protocol/date.ts";
import { type Question, question } from "./faq.ts";
import { type Html, html, thousands } from "./html.ts";
import { type Document, NEEDS, type Site } from "./layout.ts";
import { proofCard } from "./proof-card.ts";
import { profile } from "./sketch.ts";

/** The home page's two numbers (home.md, 一起能改變什麼). */
export interface HomeNumbers {
  /** The cards that give their place on Threads to an account now. */
  readonly declared: number;
  /** Those among them whose last card proof is in the last 90 days. */
  readonly recent: number;
}

/** The eight questions of 常見問題, in its order, by their ids on the FAQ page: the same words and the same markup as there (faq.ts). */
const QUESTIONS: readonly Question[] = ["personal-data", "government", "security", "not-a-troll", "someone-else", "lent-or-sold", "free", "who"].map(question);

/** The link preview (home.md, 連結被貼出去時的預覽): its title, the <title>, and the headline followed by the first sentence under it. */
const TITLE = "島民證明";
const TAB_TITLE = "島民證明｜iamreal.tw";
const DESCRIPTION = "在 Threads 上證明你是台灣人。用你的自然人憑證取得一張島民證明，放到 Threads 個人檔案上。";

/**
 * The card the first screen and 不必公開你是誰 draw (home.md, 第一屏): a fixed
 * example, the island proof card of the page of a card (proof-card.ts) with
 * nothing of the proof log in it.
 */
const EXAMPLE = { account: "alice", shortId: "7K2Q9FM4XD", checkedOn: dayOf(2026, 11, 6), ordinal: 128 } as const;
const EXAMPLE_CARD: Html = proofCard({ account: EXAMPLE.account, checkedOn: EXAMPLE.checkedOn, ordinal: EXAMPLE.ordinal });

/** The distance between two dots, and where the first one is (design/tokens.json, --dot-pitch): every dot is on this grid. */
const PITCH = 18;
const at = (n: number): number => PITCH / 2 + PITCH * n;

/** A dot of an account with a proof, at this column and row of the grid. */
const proofDot = ([c, r]: readonly [number, number]): Html => html`<circle class="proof" cx="${at(c)}" cy="${at(r)}" r="5"></circle>`;

/** "You": the red dot, the ring around it, and its label on a patch of the page's white. It does not move (design/DESIGN.md, 動態). */
function youDot([c, r]: readonly [number, number]): Html {
  const x = at(c);
  const y = at(r);
  return html`<circle class="you-ring" cx="${x}" cy="${y}" r="14"></circle>
<circle class="you" cx="${x}" cy="${y}" r="7"></circle>
<rect class="you-patch" x="${x + 11}" y="${y - 13}" width="32" height="26"></rect>
<text class="you-label" x="${x + 19}" y="${y + 6}">你</text>`;
}

/** A draw of numbers in [0, 1) that is the same every time for the same seed (mulberry32): the dots are placed one by one, and the page is the same on every load. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The crowd of 一起能改變什麼: 71 columns by 17 rows, as wide as the site;
 * an account has a proof the more likely the further right (design/DESIGN.md,
 * 點: density, placed one by one, no pattern). The same every time: the
 * draw is seeded, with a seed of its own.
 */
const CROWD_COLUMNS = 71;
const CROWD_ROWS = 17;
const CROWD_YOU = [5, 8] as const;
const CROWD_PROOF: readonly (readonly [number, number])[] = (() => {
  const random = seeded(0x1d6b78);
  const out: [number, number][] = [];
  for (let c = 0; c < CROWD_COLUMNS; c++) {
    const chance = 0.015 + 0.55 * (c / (CROWD_COLUMNS - 1)) ** 2.2;
    for (let r = 0; r < CROWD_ROWS; r++) {
      const nearYou = Math.abs(c - CROWD_YOU[0]) <= 3 && Math.abs(r - CROWD_YOU[1]) <= 1;
      if (random() < chance && !nearYou) out.push([c, r]);
    }
  }
  return out;
})();

/** The part of the cards with an account now whose last card proof is recent, in per cent: what the ratio bar fills. None when there is no card. */
function recentShare({ declared, recent }: HomeNumbers): string {
  return declared === 0 ? "0" : String(Math.round((recent / declared) * 1000) / 10);
}

export function homePage(site: Site, numbers: HomeNumbers): Document {
  const content = html`<section class="hero">
<div class="in">
<div class="copy">
<p class="kicker brand">一起讓台灣的網路聲量更真實。</p>
<h1 class="headline"><span class="line">在 Threads 上</span><span class="line">證明你是台灣人</span></h1>
<p class="lede">用你的自然人憑證取得一張島民證明，放到 Threads 個人檔案上。這份證明不會透露你的姓名、身分證字號，也看不出是哪一張卡片。</p>
<p class="actions"><a class="button big" href="/proof" data-count="start_card_proof">取得我的島民證明</a> <a href="/proof-log">看其他人的島民證明</a></p>
<p class="again">已經有島民證明了？<a href="/proof" data-count="start_card_proof">更新我的島民證明</a></p>
<p class="small needs">${NEEDS}</p>
</div>
<figure class="hero-figure">
<figcaption class="sr">Threads 個人檔案的示意：@${EXAMPLE.account} 的簡介下面有一個連結，連到一張島民證明：有人用一張自然人憑證，表示 Threads 的 @${EXAMPLE.account} 是台灣人。</figcaption>
<div class="drawing" aria-hidden="true">
<p class="drawing-title">Threads 個人檔案（示意）</p>
${profile({ name: null, account: `@${EXAMPLE.account}`, link: { address: `${site.host}/p/${EXAMPLE.shortId}`, framed: true } })}
<span class="join"></span>
${EXAMPLE_CARD}
</div>
</figure>
</div>
</section>

<section class="get">
<div class="in">
<h2 class="heading">如何取得島民證明</h2>
<ol class="steps">
<li><span class="n">1</span><div><b>準備自然人憑證</b><span class="small">實體的卡片，和支援 NFC 的手機（iPhone 或 Android 都可以）。用讀卡機和電腦也可以。</span></div></li>
<li><span class="n">2</span><div><b>填上你的 Threads 帳號</b><span class="small">輸入你的 Threads 帳號名稱，用自然人憑證在你的裝置上算出一份證明。</span></div></li>
<li><span class="n">3</span><div><b>取得島民證明</b><span class="small">完成後，你會取得島民證明的連結。任何人打開連結，都能看到島民證明上寫著：「有人用一張自然人憑證，表示這個 Threads 帳號是台灣人」。</span></div></li>
<li><span class="n">4</span><div><b><a href="/hang">放到 Threads 個人檔案上</a></b><span class="small">把島民證明的連結放到 Threads 個人檔案上，別人才看得出這個帳號承認這張島民證明：任何持卡人都可以填上任何帳號。一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次。</span></div></li>
</ol>
<div class="after">
<p class="small">還沒有自然人憑證？滿 18 歲，未受監護宣告，本人帶身分證到戶政事務所，250 元，當天拿到。任何一間戶政事務所都可以辦，不限戶籍地。</p>
<p class="small">島民證明只接受本國國民的自然人憑證。非本國國民持有的自然人憑證無法用於島民證明。</p>
</div>
</div>
</section>

<section class="how">
<div class="in">
<div class="split">
<div class="head">
<p class="kicker">保護隱私，也能建立信任</p>
<h2 class="heading"><span class="line">證明你是台灣人，</span><span class="line">不必公開你是誰。</span></h2>
</div>
<div>
<p class="lede">島民證明用台灣自然人憑證，在你自己的裝置上算出一份證明，內容是<span class="claim"><span class="line">「有人用一張有效的台灣自然人憑證，</span><span class="line">表示某個 Threads 帳號是台灣人」</span></span></p>
<p class="lede">這份證明不會透露你的姓名、身分證字號，也看不出是哪一張卡片。每一份證明都會公開在網站上，任何人都能驗證兩件事：每一份證明都來自一張當時有效的自然人憑證；一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次。</p>
</div>
</div>
<figure class="flow">
<figcaption class="sr">自然人憑證、姓名、身分證字號和 PIN 碼留在你的電腦或手機上；只有一份證明送出去，公開在網站上；任何人都能驗證。</figcaption>
<div class="at-home">
<div class="laptop" aria-hidden="true">
<div class="screen"><p class="s-brand">島民證明</p><p class="s-label">PIN 碼</p><p class="s-pin">••••••</p><p class="s-run"><i></i>在這台電腦上算證明</p></div>
<div class="base"></div>
<div class="reader"><div class="id-card"><span class="chip"></span><span class="stripe"></span><span class="stripe short"></span></div></div>
</div>
<p class="caption"><b>個資不離開你的裝置</b>自然人憑證、姓名、身分證字號和 PIN 碼，只會留在你的電腦或手機上。</p>
</div>
<div class="sent">
<p class="label">只送出這一份證明</p>
<div class="sent-card" aria-hidden="true">
${EXAMPLE_CARD}
</div>
<p class="caption">這份證明裡有 Threads 帳號名稱和島民編號，沒有你的姓名和身分證字號。</p>
</div>
<div class="public">
<div class="log-mock" aria-hidden="true"><p class="log-title">所有島民證明</p><p class="row first"><time>${formatDay(EXAMPLE.checkedOn)}</time>　<span>島民編號 <span class="id">${EXAMPLE.shortId}</span> 開頭</span></p><p class="row"><i></i><i class="end"></i></p><p class="row"><i class="mid"></i><i class="end"></i></p><p class="row"><i class="long"></i><i class="end"></i></p></div>
<div class="viewers" aria-hidden="true"><span class="phone"></span><span class="laptop-icon"></span><span class="window"></span></div>
<div class="caption"><b>不需要信任我們，任何人都能自己驗證</b><ol class="checks"><li>1. 每一份證明都來自一張當時有效的自然人憑證</li><li>2. 一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次</li></ol></div>
</div>
</figure>
<p class="see"><a href="/proof-log">看一張島民證明的樣子</a></p>
<dl class="tenets">
<div><dt>保護個資</dt><dd>Threads、政府，甚至連維護者自己，都無法從公開的證明查出一張島民證明背後是哪一張自然人憑證，只知道那一張自然人憑證在取得或更新島民證明的那一天是有效的。</dd></div>
<div><dt>自願參與</dt><dd>要不要取得島民證明、填上哪個帳號、要不要把島民證明的連結放到 Threads 個人檔案上，都由你決定。</dd></div>
<div><dt>無關政治傾向</dt><dd>只要你持有有效的本國國民自然人憑證，就能取得島民證明。我們不審查你填上的帳號，任何政治立場的人都可以使用。</dd></div>
</dl>
<div class="limit">
<p class="heading"><span class="line">一張自然人憑證，</span><span class="line">只能替一個 Threads 帳號背書。</span></p>
<div>
<p>第一次申辦自然人憑證，要年滿 18 歲、本人到戶政事務所、花費 250 元。</p>
<p>要產生一萬張島民證明，得先有一萬張真的自然人憑證，這會大幅增加假扮真人帳號的成本。</p>
</div>
</div>
</div>
</section>

<section class="why">
<div class="in split">
<div class="head">
<p class="kicker">為什麼需要島民證明？</p>
<h2 class="heading"><span class="line">我們看得見聲量，</span><span class="line">卻不一定看得清它的來源。</span></h2>
</div>
<div>
<p class="lede">當一篇貼文有上千則留言，我們很難知道背後有多少不同的人參與。帳號可以被大量建立，聲量也可能受到協調操作。AI 只會讓這件事更便宜、更像真人。</p>
<p class="more-why"><a href="/why">看完整的說明</a></p>
</div>
</div>
</section>

<section class="together">
<div class="in">
<div class="head">
<p class="kicker">我們一起，能改變什麼？</p>
<h2 class="heading"><span class="line">證明的人越多，</span><span class="line">假扮台灣人的成本就越高。</span></h2>
<p class="lede">每多一個人取得島民證明，就多一個有島民證明的帳號。有島民證明的帳號越多，只靠假帳號堆出來的聲量就越顯得單薄，想操作輿論的人得付出更多。</p>
</div>
<div class="tally">
<p class="stat"><span class="label">現在有</span> <b class="number">${thousands(numbers.declared)}</b> <span class="unit">張寫著 Threads 帳號的島民證明</span></p>
<p class="stat recent"><span class="label">其中</span> <b class="number">${thousands(numbers.recent)}</b> <span class="unit">張在過去三個月內用自然人憑證確認過</span></p>
<svg class="ratio" aria-hidden="true" focusable="false"><rect class="track" width="100%" height="12" rx="6"></rect><rect class="part" width="${recentShare(numbers)}%" height="12" rx="6"></rect></svg>
<p class="ratio-key" aria-hidden="true"><span><i class="part"></i>過去三個月內用自然人憑證確認過</span> <span><i class="track"></i>超過三個月沒有用自然人憑證確認</span></p>
<p class="small note">每一張島民證明，背後都是一張自然人憑證。</p>
</div>
</div>
<figure class="crowd">
<figcaption class="sr">一大片留言的帳號，越往右，有島民證明的帳號越多；其中一個是你。</figcaption>
<div class="rings" aria-hidden="true"></div>
<svg class="dot-field" aria-hidden="true" focusable="false">
${CROWD_PROOF.map(proofDot)}
${youDot(CROWD_YOU)}
</svg>
</figure>
</section>

<section class="qa">
<div class="in split">
<h2 class="heading">常見問題</h2>
<div>
<div class="questions">
${QUESTIONS.map((q) => html`<details><summary>${q.question}</summary>\n${q.answer}</details>`)}
</div>
<p class="more-qa"><a href="/faq">更多常見問題</a></p>
</div>
</div>
</section>

<section class="end">
<div class="in">
<p class="kicker">讓台灣的網路討論，多一份真實的力量</p>
<h2 class="heading"><span class="line">改變網路環境，</span><span class="line">從我們自己開始。</span></h2>
<p class="lede">讓保護隱私又能驗證的證明，成為台灣網路討論的一種新選擇。加入島民證明，一起改變我們的網路討論環境。</p>
<p class="ask"><a class="button big" href="/proof" data-count="start_card_proof">取得我的島民證明</a></p>
</div>
</section>`;
  return { title: TITLE, tabTitle: TAB_TITLE, description: DESCRIPTION, kind: "home", content };
}
