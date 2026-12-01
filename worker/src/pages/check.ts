// How to check a proof: design/copy/check.md. The three things to check,
// each a block of its numbered title, its picture and its sentence, side by
// side on a desktop and one under another on a phone; then the date, with a
// small picture of its line; then what a proof cannot tell; then the line to
// how to verify the proof log. The third thing writes the site's own domain
// (design/copy/test-site.md).
//
// The pictures (./sketch.ts, check.md 示意圖): the profile with its link in a
// frame, the accounts compared with ＝ and ≠, the domains marked with ○ and
// ✕, the line of the date. The marks are by a domain only, never by an
// account (docs/design/principles.md, 原則 4). The words to look at are on
// the highlighter yellow (<mark>), only inside a picture and never a whole
// account. The profile's link and the picture of the domains write the
// site's own domain too.
import { type Html, html } from "./html.ts";
import type { Document, Site } from "./layout.ts";
import { profile, sketch } from "./sketch.ts";

/** The short ID of the examples (CONTRIBUTING.md). */
const EXAMPLE_SHORT_ID = "7K2Q9FM4XD";

/** One row of the picture of the accounts: what is seen on Threads, ＝ or ≠, the account on the proof. */
function accountRow(seen: Html, same: boolean): Html {
  return html`<div class="pair${same ? "" : " differ"}">
<p class="side"><span class="label">Threads 上看到的帳號</span><span class="account">${seen}</span></p>
<span class="relation">${same ? "＝" : "≠"}</span>
<p class="side"><span class="label">島民證明上的帳號</span><span class="account">@alice</span></p>
</div>`;
}

/** One row of the picture of the domains: its mark, the domain, and under a wrong one what is wrong with it. */
function domainRow(domain: Html, why?: string): Html {
  return why === undefined
    ? html`<p class="domain-row right"><span class="mark">○</span><span class="domain"><b>${domain}</b></span></p>`
    : html`<p class="domain-row wrong"><span class="mark">✕</span><span class="domain">${domain}</span></p>
<p class="domain-note">${why}</p>`;
}

/** One of the three things: its numbered title, its picture, its sentence. */
function thing(n: number, title: string, picture: Html, sentence: string): Html {
  return html`<li class="thing"><h2><span class="n">${String(n)}</span>${title}</h2>
${picture}
<p>${sentence}</p></li>`;
}

export function checkPage(site: Site): Document {
  const link = `${site.host}/p/${EXAMPLE_SHORT_ID}`;
  const content = html`<section class="intro">
<h1 class="title">如何檢查島民證明</h1>
<p class="lead">看到一張島民證明，檢查三件事。</p>
</section>
<ol class="things">
${thing(
  1,
  "從個人檔案點進來",
  sketch(
    "profile-link",
    "Threads 的個人檔案（示意）",
    `@alice 的 Threads 個人檔案。個人簡介下面有一條連結 ${link}，用粗框框起來，下面寫著「連結在這裡才算」。`,
    profile({ name: null, account: "@alice", link: { address: link, found: "連結在這裡才算", marked: true } }),
  ),
  "用任何一張自然人憑證，都能替任何帳號取得島民證明。連結放在帳號的個人檔案上，才代表帳號主人承認這張證明。",
)}
${thing(
  2,
  "帳號一字不差",
  sketch(
    "accounts",
    "兩邊對照（示意）",
    "兩列對照。上一列，Threads 上看到的帳號 @alice 和島民證明上的帳號 @alice 相同；下一列，Threads 上看到的帳號 @alice_（結尾多了一個底線）和島民證明上的帳號 @alice 不同。",
    html`${accountRow(html`@alice`, true)}
${accountRow(html`@alice<mark>_</mark>`, false)}`,
    "多了一個底線，是另一個帳號",
  ),
  "島民證明上的帳號，要和你看到的 Threads 帳號一模一樣。",
)}
${thing(
  3,
  `網域是 ${site.host}`,
  sketch(
    "domains",
    "畫面最上方的網域（示意）",
    `三個網域。${site.host} 是島民證明的網站。${site.host}.abc.com 在 ${site.host} 後面多了字，iarnreal.tw 的 rn 看起來像 m，這兩個網域都不是島民證明的網站。`,
    html`${domainRow(html`${site.host}`)}
${domainRow(html`${site.host}<mark>.abc.com</mark>`, "後面多了字")}
${domainRow(html`ia<mark>rn</mark>real.tw`, "rn 看起來像 m")}`,
  ),
  `畫面最上方的網域要是 ${site.host}。多一個字，或有一個字只是長得像，都不是。`,
)}
</ol>
<section class="date">
<h2>再看一眼日期</h2>
${sketch("confirmed", "島民證明的頁面（示意）", "島民證明的頁面上的一行：上次用自然人憑證確認是 12 天前。", html`<p class="date-line">上次用自然人憑證確認：<mark>12 天前</mark></p>`)}
<p>離上次用自然人憑證確認越久，越難確定那張卡片現在還有沒有效。我們建議持卡人每三個月用自然人憑證確認一次。</p>
</section>
<section class="limits">
<h2>島民證明看不出來的事</h2>
<ul>
<li>帳號主人自己有沒有自然人憑證。可能是別人替這個帳號取得的。</li>
<li>別的平台上同名的帳號。這張證明只算 Threads 上的這一個。</li>
</ul>
</section>
<p class="verify-line">想自己重算每一張島民證明，請見「<a href="/verify">如何驗證證明紀錄</a>」。</p>`;
  return { title: "如何檢查島民證明", kind: "check", content };
}
