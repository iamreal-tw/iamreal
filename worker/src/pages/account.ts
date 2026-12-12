// The page of a Threads account: design/copy/account-page.md. The markup is
// the Go backend's (e159ab9:server/pages/templates/account.html,
// account-not-a-name.html). This file only turns data into HTML; the Worker
// (src/visitor.ts) reads the address and the proof log.
import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import type { CardsOfAccount } from "../page-data.ts";
import { OWNER_SETTINGS_TITLE, ownerSettingsEntry, ownerSettingsPath } from "./display-stops.ts";
import { Html, html } from "./html.ts";
import type { Document } from "./layout.ts";
import { daysAgo, embed, isThreadsUsername, prefixes, profileLine } from "./proof.ts";

/**
 * The longest account, in characters, written at the full size on the first
 * screen of the page of an account (design/DESIGN.md, 字: 76 and 48 pixels,
 * about as many characters as fill the column on a desktop and the width of
 * a phone); a longer one is written one size smaller, so that it stays on
 * one line where it can. The page of a card writes its account on the card,
 * in the card's own sizes (proof-card.ts).
 */
const LONG_ACCOUNT = 12;

/** The account as the first screen of the page of an account writes it: the largest words, one size smaller when it is long. */
function accountName(account: string): Html {
  return html`<span class="${account.length > LONG_ACCOUNT ? "account long" : "account"}">@${account}</span>`;
}

export function noAccountCards(owner: CardsOfAccount["owner"]): Html {
  return owner === undefined ? html`<p class="count">現在沒有島民證明寫著這個帳號。</p>
<p class="small">名稱要和 Threads 上的完全相同。</p>` : html`<p class="count">目前沒有可顯示的島民證明。</p>`;
}

/**
 * The page of the account `username` on Threads (in its one spelling): the
 * cards that give their place to it now (sections 1 to 3). Laid out as the
 * page of a card: the account and the count, then the profile, embedded
 * once and only when there is a card to compare it with, then the list,
 * which only grows; on a desktop the list in the right column (pages.css).
 */
export function accountPage(username: string, { today, cards, owner }: CardsOfAccount): Document {
  if (!isThreadsUsername(username)) throw new Error("pages: the account is not in the Threads format");
  const heading = html`<h1 class="title"><span class="line">Threads 的</span>
${accountName(username)}</h1>`;
  const ownerStatement = owner === undefined ? html`` : html`<p>帳號主人於 <time>${owner.date}</time> ${owner.only === null
    ? "設定不顯示這個帳號的島民證明"
    : "設定只顯示自己選定的島民證明"}。</p>`;
  let content: Html;
  if (cards.length === 0) {
    content = html`<section class="lookup">
${heading}
${ownerStatement}
${noAccountCards(owner)}
</section>`;
  } else {
    const starts = prefixes(cards.map((c) => c.scopedId));
    content = html`<div class="first">
<section class="claim">
${heading}
${ownerStatement}
<p class="count">現在有 ${cards.length} 張島民證明寫著這個帳號。</p>
<p class="small">本網站無法阻止有人填上別人的帳號，張數不代表支持或連署。</p>
</section>
<section class="owner">
<h2 class="ask">個人檔案上有哪一張的連結，才代表 @${username} 承認那一張。</h2>
${embed(username)}
${profileLine(username)}
</section>
<section class="card-list">
<ul class="cards">
${cards.map(
  (c, i) =>
    html`<li><p class="id-line"><span>島民編號 <span class="id">${starts[i]!}</span> 開頭</span> <a href="/p/${shortId(c.scopedId)}">看這張島民證明</a></p><p class="meta"><span>${formatDay(c.since)} 起</span> <span>上次用自然人憑證簽署：${daysAgo(c.lastCardProof, today)}（${formatDay(c.lastCardProof)}）</span></p></li>`,
)}
</ul>
</section>
</div>`;
  }
  return { title: `Threads 的 @${username}`, kind: "account", noindex: true, content: html`${content}<section class="bottom"><p><a href="${ownerSettingsPath(username)}">${OWNER_SETTINGS_TITLE}</a></p>${ownerSettingsEntry}</section>` };
}

/** A name that cannot be a Threads username (section 4). It does not write the name, and has no link preview. */
export function notAName(): Document {
  const content = html`<section class="missing">
<h1 class="title">Threads 沒有這樣的帳號名稱</h1>
<p>Threads 的帳號名稱只有英文字母、數字、句點和底線。</p>
<p><a href="/proof-log#q">查一個 Threads 帳號</a></p>
</section>`;
  return { title: "Threads 沒有這樣的帳號名稱", kind: "account-not-a-name", noindex: true, preview: false, content };
}
