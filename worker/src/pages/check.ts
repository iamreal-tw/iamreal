// How to check a proof: design/copy/check.md. The first screen is the whole
// answer, a list of the three things to check and the limits of a proof;
// under it, what each of the three guards against; then the line to how to
// verify the proof log. One column, the same order on a desktop and a phone.
// The third thing writes the site's own domain (design/copy/test-site.md).
//
// Points 2 and 3 each have a picture (./sketch.ts, check.md 示意圖), both a
// comparison of characters: the accounts compared with ＝ and ≠, the
// domains marked with ○ and ✕. The marks are by a domain only, never by an
// account (docs/design/principles.md, 原則 4), and no character of a
// picture is set apart from the rest. The picture of the domains writes the
// site's own domain too.
import { type Html, html } from "./html.ts";
import type { Document, Site } from "./layout.ts";
import { sketch } from "./sketch.ts";

/** One row of the picture of the accounts: what is seen on Threads, ＝ or ≠, the account on the proof. */
function accountRow(seen: string, same: boolean): Html {
  return html`<div class="pair${same ? "" : " differ"}">
<p class="side"><span class="label">Threads 上看到的帳號</span><span class="account">${seen}</span></p>
<span class="relation">${same ? "＝" : "≠"}</span>
<p class="side"><span class="label">島民證明上的帳號</span><span class="account">@alice</span></p>
</div>`;
}

/** One row of the picture of the domains: its mark, the domain, and under a wrong one what is wrong with it. */
function domainRow(domain: string, why?: string): Html {
  return why === undefined
    ? html`<p class="domain-row right"><span class="mark">○</span><span class="domain"><b>${domain}</b></span></p>`
    : html`<p class="domain-row wrong"><span class="mark">✕</span><span class="domain">${domain}</span></p>
<p class="domain-note">${why}</p>`;
}

export function checkPage(site: Site): Document {
  // Item 2 breaks after its comma when it does not fit a line, so that its last line is never one character alone
  // (check.md, section 1): each half is an inline block, which breaks inside only if it alone is too wide.
  const content = html`<section class="intro">
<h1 class="title">如何檢查島民證明</h1>
<p>在 Threads 上看到島民證明，下面三點都符合，才代表帳號主人承認這張證明：</p>
<ol class="checklist">
<li><span class="n">1</span><p>連結是從 Threads 帳號的個人檔案點開的</p></li>
<li><span class="n">2</span><p><span class="phrase">島民證明上的帳號，</span><span class="phrase">和 Threads 帳號一字不差</span></p></li>
<li><span class="n">3</span><p>畫面最上方的網域是 ${site.host}</p></li>
</ol>
<p class="last-proof">另外看「上次過卡」是幾天前：上次過卡之後，卡片可能已經被廢止或過期，要等下次過卡才知道。我們建議持卡人每三個月過卡一次。</p>
</section>
<section class="limits">
<h2>島民證明無法確定的</h2>
<p>帳號主人自己有沒有自然人憑證。有可能 A 用自己的自然人憑證，替 B 的帳號換島民證明。</p>
<p>證明也只涵蓋 Threads 上的這個帳號，其他平台上同名的帳號不算。</p>
</section>
<section class="why">
<h2>每一點在防什麼</h2>
<section class="point"><h3><span class="n">1</span>從個人檔案點開</h3>
<p>任何一張卡片都能宣告任何帳號，換到一張島民證明。只有帳號主人自己掛在個人檔案上的連結，才代表他承認這張證明。</p></section>
<section class="point"><h3><span class="n">2</span>帳號名稱一字不差</h3>
<p>有人會把別人的島民證明掛到自己的個人檔案上。點開後寫的是別的帳號，這張證明就不能當作這個帳號的背書。</p>
${sketch(
  "accounts",
  "兩邊對照（示意）",
  "兩列對照。上一列，Threads 上看到的帳號 @alice 和島民證明上的帳號 @alice 相同；下一列，Threads 上看到的帳號 @alice_（結尾多了一個底線）和島民證明上的帳號 @alice 不同。",
  html`${accountRow("@alice", true)}
${accountRow("@alice_", false)}`,
  "多了一個底線，是另一個帳號",
)}</section>
<section class="point"><h3><span class="n">3</span>網域一字不差</h3>
<p>仿冒的網站可以照抄畫面，但沒辦法照抄網域。前後多了字，或有字長得很像的，都不是島民證明的網站。</p>
${sketch(
  "domains",
  "畫面最上方的網域（示意）",
  `三個網域。${site.host} 是島民證明的網站。${site.host}.abc.com 在 ${site.host} 後面多了字，iarnreal.tw 的 rn 看起來像 m，這兩個網域都不是島民證明的網站。`,
  html`${domainRow(site.host)}
${domainRow(`${site.host}.abc.com`, "後面多了字")}
${domainRow("iarnreal.tw", "rn 看起來像 m")}`,
)}</section>
</section>
<p class="verify-line">想自己重算每一張島民證明，請見「<a href="/verify">如何驗證證明紀錄</a>」。</p>`;
  return { title: "如何檢查島民證明", kind: "check", content };
}
