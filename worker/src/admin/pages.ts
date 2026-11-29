// The admin's pages (ADR-0041, "管理後台"): the list of feedback, one
// feedback with the form of its marks, and the admin's style sheet. They are
// the maintainers' pages, not the public's, so their words are written here
// and not in design/copy/, as the maintainers' page of counts
// (scripts/maintainer-page.ts) does.
//
// Every field of a feedback came from a stranger: each is put in with
// `html` (pages/html.ts), which escapes it, so a `<script>` in a text shows
// as the characters it is. There is no script on these pages at all
// (headers.ts, ADMIN_HEADERS), and nothing a feedback holds is put in an
// address, but its name, which is in its form (feedback-store.ts, NAME).
// A screenshot is an <img> of the admin's own address for it, which answers
// it as one of the two types it was checked as when it was received, with
// nosniff (index.ts): a file that only says it is an image is not a page.
//
// How they look is the style sheet's (style.ts); the markup only names the
// parts. A row of the list is one link, so it has the feedback's issues as
// text, not as links of their own.
import { type Html, html } from "../pages/html.ts";
import { FEEDBACK_KEPT_DAYS } from "../feedback.ts";
import { type Listed, type Marks, STATES, type State, type Stored, receivedOf } from "./feedback-store.ts";

export { ADMIN_CSS } from "./style.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** What each state is called (ADR-0041, "處理狀態"). */
export const STATE_NAMES: Readonly<Record<State, string>> = { new: "新的", pending: "待處理", wontfix: "不處理", done: "處理完" };

/** The filters of the list, by the value of `?show=`: which states each shows. The first, DEFAULT_FILTER, is the one with no `?show=`. */
export const FILTERS: readonly { readonly show: string; readonly name: string; readonly states: readonly State[] }[] = [
  { show: "open", name: "新的和待處理", states: ["new", "pending"] },
  ...STATES.map((s) => ({ show: s, name: STATE_NAMES[s], states: [s] })),
  { show: "all", name: "全部", states: STATES },
];

/** The filter of the list with no `?show=`: 新的和待處理 (ADR-0041). */
export const DEFAULT_FILTER = FILTERS[0]!;

/** What the device's fields are called, in spec/counts.md's order. */
const DEVICE_FIELD_NAMES: readonly (readonly [string, string])[] = [
  ["client", "客戶端"],
  ["browser", "瀏覽器"],
  ["browser_version", "瀏覽器版本"],
  ["os", "作業系統"],
  ["os_version", "作業系統版本"],
  ["app_version", "app 版本"],
  ["model", "手機型號"],
];

/** `2026-11-29T03:04:05Z` as `2026-11-29 03:04 UTC`. */
const shortTime = (received: string): string => `${received.slice(0, 10)} ${received.slice(11, 16)} UTC`;

/** When the lifecycle rule deletes a feedback received at `received`, and how many days are left until then at `now` (0 on the day). */
export function deletion(received: string, now: Date): { day: string; daysLeft: number } {
  const at = Date.parse(received) + FEEDBACK_KEPT_DAYS * DAY_MS;
  return { day: new Date(at).toISOString().slice(0, 10), daysLeft: Math.max(0, Math.ceil((at - now.getTime()) / DAY_MS)) };
}

/** How long until it is deleted: 今天, or 還有 N 天. */
const untilText = (daysLeft: number): string => (daysLeft === 0 ? "今天" : `還有 ${daysLeft} 天`);

const issueLinks = (issues: readonly number[]): Html[] => issues.map((n) => html`<a href="https://github.com/iamreal-tw/iamreal/issues/${n}">#${n}</a>`);
const issueTexts = (issues: readonly number[]): Html[] => issues.map((n) => html`#${n}`);

/** The marks of a feedback in one line: its state as a label, its issues (as links, or as text inside a link), whether it was replied to. */
const marksLine = (m: Marks, links: boolean): Html =>
  html`<span class="state state-${m.state}">${STATE_NAMES[m.state]}</span>${m.issues.length > 0 ? html` · issue ${links ? issueLinks(m.issues) : issueTexts(m.issues)}` : html``}${m.replied ? html` · 已回覆` : html``}`;

function layout(title: string, host: string, body: Html): string {
  return html`<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · ${host}</title>
<link rel="stylesheet" href="/admin/admin.css">
</head>
<body>
<header class="bar"><div class="bar-in"><a href="/admin/">管理後台</a> <span class="host">${host}</span></div></header>
<main>
${body}
</main>
</body>
</html>
`.text;
}

/** One feedback of the list: its name, its marks, and the opening of its text (null if it was deleted meanwhile). */
export interface ListItem extends Listed {
  readonly opening: string | null;
}

/** The list (`GET /admin/`): the feedback of one filter, a page of them, oldest first, and the address of the next page if there is one. */
export function listPage(host: string, filter: (typeof FILTERS)[number], total: number, items: readonly ListItem[], next: string | null, now: Date): string {
  const filters = FILTERS.map((f) => (f.show === filter.show ? html`<strong aria-current="page">${f.name}</strong>` : html`<a href="/admin/${f === DEFAULT_FILTER ? "" : `?show=${f.show}`}">${f.name}</a>`));
  const rows = items.map((item) => {
    const received = receivedOf(item.name);
    const opening = item.opening === null ? html`<span class="opening gone">（已經刪除）</span>` : html`<span class="opening">${item.opening}</span>`;
    return html`<li><a class="row" href="/admin/feedback/${item.name}">
<span class="when">${shortTime(received)}</span><span class="sep"> · </span><span class="marks">${marksLine(item.marks, false)}</span><span class="sep"> · </span><span class="until">${untilText(deletion(received, now).daysLeft)}刪除</span>
${opening}
</a></li>`;
  });
  return layout(
    "回饋",
    host,
    html`<h1>回饋</h1>
<nav class="filters">${filters}</nav>
<p class="count">${filter.name}：${total} 份，舊的在前。</p>
${items.length > 0 ? html`<ol class="rows">
${rows}
</ol>` : html``}
${next !== null ? html`<p><a class="next" href="${next}">下一頁</a></p>` : html``}`,
  );
}

/** One feedback (`GET /admin/feedback/<name>`): what it holds, the form of its marks, and the button that deletes it early. */
export function feedbackPage(host: string, name: string, f: Stored, now: Date): string {
  const d = deletion(f.received, now);
  const device = DEVICE_FIELD_NAMES.filter(([field]) => f.device[field] !== undefined).map(([field, label]) => html`<tr><th>${label}</th><td>${f.device[field]!}</td></tr>`);
  const screenshots = f.screenshots.map(({ n }) => {
    const src = `/admin/feedback/${name}/screenshots/${n}`;
    return html`<a href="${src}"><img src="${src}" alt="截圖 ${n}"></a>`;
  });
  const states = STATES.map((s) => html`<label><input type="radio" name="state" value="${s}"${f.marks.state === s ? html` checked` : html``}> ${STATE_NAMES[s]}</label>`);
  return layout(
    "一份回饋",
    host,
    html`<p><a class="back" href="/admin/">回到清單</a></p>
<div class="head">
<h1>${shortTime(f.received)} 收到的回饋</h1>
<p class="marks">${marksLine(f.marks, true)}</p>
<p class="due">${d.day} 刪除（${untilText(d.daysLeft)}）。要長期追的，刪除之前開成 issue。</p>
</div>
<div class="one">
<div>
<section class="panel">
<h2>內文</h2>
<pre class="message">${f.message}</pre>
</section>
<section class="panel">
<h2>Email</h2>
${f.email !== null ? html`<p>${f.email}</p>` : html`<p class="none">沒有填</p>`}
</section>
<section class="panel">
<h2>裝置</h2>
${device.length > 0 ? html`<table class="device">
${device}
</table>` : html`<p class="none">沒有帶</p>`}
</section>
<section class="panel">
<h2>截圖</h2>
${screenshots.length > 0 ? html`<p class="screenshots">${screenshots}</p>` : html`<p class="none">沒有附</p>`}
</section>
</div>
<aside>
<section class="panel">
<h2>處理狀態</h2>
<form method="post" action="/admin/feedback/${name}/state">
<fieldset><legend>狀態</legend>
<div class="choices">
${states}
</div>
</fieldset>
<label class="field"><span>issue 編號（用逗號或空白隔開，可以不只一個）</span><input type="text" name="issues" value="${f.marks.issues.join(", ")}" inputmode="numeric" autocomplete="off"></label>
<label class="check"><input type="checkbox" name="replied" value="yes"${f.marks.replied ? html` checked` : html``}> 已回覆</label>
<p><button type="submit">存下</button></p>
</form>
</section>
<section class="panel delete">
<h2>提早刪除</h2>
<form method="post" action="/admin/feedback/${name}/delete">
<label class="check"><input type="checkbox" name="confirm" value="yes" required> 刪除這一份回饋和它的處理狀態。刪了就救不回來。</label>
<p><button type="submit">刪除</button></p>
</form>
</section>
</aside>
</div>`,
  );
}

/** A page that says what went wrong with what was sent, with the way back. */
export function problemPage(host: string, problem: string, back: string): string {
  return layout("沒有存下", host, html`<h1>沒有存下</h1>
<p>${problem}</p>
<p><a class="back" href="${back}">回上一頁</a></p>`);
}
