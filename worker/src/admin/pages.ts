// The admin's pages (ADR-0041, "管理後台"): the list of feedback, one
// feedback with the form of its marks, and the page of the switch that stops
// taking card proofs; the page of faces is faces-page.ts. They are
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
import { PAUSES_KEY, REASON_MOST } from "../card-proofs-switch.ts";
import { FEEDBACK_KEPT_DAYS } from "../feedback.ts";
import { type Listed, type Marks, STATES, type State, type Stored, receivedOf } from "./feedback-store.ts";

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

/** What the device's fields are called, in spec/counts.md's order (feedback.ts, DEVICE_FIELDS); an app's build number is written with its version (deviceValue). */
const DEVICE_FIELD_NAMES: readonly (readonly [string, string])[] = [
  ["client", "客戶端"],
  ["browser", "瀏覽器"],
  ["browser_version", "瀏覽器版本"],
  ["os", "作業系統"],
  ["os_version", "作業系統版本"],
  ["app_version", "app 版本"],
  ["model", "手機型號"],
];

/** A device field's value as the admin shows it: an app's version followed by its build number, `2026.11.30（1000042）`, as the app's settings write it (design/copy/app.json, settings.version_value). */
function deviceValue(device: Stored["device"], field: string): string | undefined {
  if (field !== "app_version" || device.app_build === undefined) return device[field];
  return `${device.app_version ?? ""}（${device.app_build}）`;
}

/** `2026-11-29T03:04:05Z` as `2026-11-29 03:04 UTC`. */
const shortTime = (received: string): string => `${received.slice(0, 10)} ${received.slice(11, 16)} UTC`;

/** When the lifecycle rule deletes a feedback received at `received`, and how many days are left until then at `now` (0 on the day). */
export function deletion(received: string, now: Date): { day: string; daysLeft: number } {
  const at = Date.parse(received) + FEEDBACK_KEPT_DAYS * DAY_MS;
  return { day: new Date(at).toISOString().slice(0, 10), daysLeft: Math.max(0, Math.ceil((at - now.getTime()) / DAY_MS)) };
}

/** How long until it is deleted: 今天, or 還有 N 天. */
const untilText = (daysLeft: number): string => (daysLeft === 0 ? "今天" : `還有 ${daysLeft} 天`);

/** An issue as a link to it, on the page of one feedback. */
const issueLink = (n: number): Html => html`<a href="https://github.com/iamreal-tw/iamreal/issues/${n}">#${n}</a>`;
/** An issue as text, in a row of the list, which is a link itself. */
const issueText = (n: number): Html => html`#${n}`;

/** The marks of a feedback in one line: its state as a label, its issues each as `issue` writes it, whether it was replied to. */
const marksLine = (m: Marks, issue: (n: number) => Html): Html =>
  html`<span class="state state-${m.state}">${STATE_NAMES[m.state]}</span>${m.issues.length > 0 ? html` · issue ${m.issues.map(issue)}` : html``}${m.replied ? html` · 已回覆` : html``}`;

/**
 * The designers' studio of each admin's site (ADR-0043, "審核頁"): where its
 * review pages are, on the studio's own domain and behind an Access
 * application of their own. The admin only links there: the back end asks
 * the studio for nothing, and reads nothing of it.
 */
const STUDIO_OF: Readonly<Record<string, string>> = { "admin.iamreal.tw": "studio.iamreal.tw", "test-admin.iamreal.tw": "test-studio.iamreal.tw" };

/** A page of the admin: the bar at its top, with the links to the pages that are not the list of feedback and to the studio's review pages, and `body`. */
export function layout(title: string, host: string, body: Html): string {
  // A name no other module has, so that the bundle keeps it: the check of a deploy build reads the address as the code writes it (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES`).
  const reviewStudioHost = STUDIO_OF[host];
  const review = reviewStudioHost === undefined ? html`` : html` <a href="https://${reviewStudioHost}/admin/" rel="noreferrer">設計師後台的審核頁</a>`;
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
<header class="bar"><div class="bar-in"><a href="/admin/">管理後台</a> <span class="host">${host}</span> <a class="side" href="/admin/faces">卡面</a> <a href="/admin/card-proofs">停止收過卡</a>${review}</div></header>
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
<span class="when">${shortTime(received)}</span><span class="sep"> · </span><span class="marks">${marksLine(item.marks, issueText)}</span><span class="sep"> · </span><span class="until">${untilText(deletion(received, now).daysLeft)}刪除</span>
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
  const device = DEVICE_FIELD_NAMES.flatMap(([field, label]) => {
    const value = deviceValue(f.device, field);
    return value === undefined ? [] : [html`<tr><th>${label}</th><td>${value}</td></tr>`];
  });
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
<p class="marks">${marksLine(f.marks, issueLink)}</p>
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

/** What the page of the switch shows: the admin's switch, and the setting CARD_PROOFS_PAUSED as it is. */
export interface Switches {
  readonly adminPaused: boolean;
  /** The setting's value: `"true"` stops, `"false"` or none does not. */
  readonly setting: string | undefined;
}

/** Whether a switch stops: 停止, or 照常. */
const stateOf = (paused: boolean): Html => (paused ? html`<span class="state state-new">停止</span>` : html`<span class="state">照常</span>`);

/**
 * The switch (`GET /admin/card-proofs`, ADR-0041, "停止和恢復收過卡"): the
 * two switches and what they come to, and the form that turns the admin's,
 * with the reason that goes in the public file.
 */
export function cardProofsPage(host: string, s: Switches): string {
  const settingPaused = s.setting === "true";
  // A value that is neither stops card proofs too: the API answers nothing but 500 (settings.ts).
  const settingStops = s.setting !== undefined && s.setting !== "false";
  const turn = s.adminPaused ? { path: "resume", name: "恢復收過卡" } : { path: "pause", name: "停止收過卡" };
  const setting = s.setting === undefined || s.setting === "true" || s.setting === "false" ? stateOf(settingPaused) : html`<span class="state state-new">不是 true 也不是 false：介面都回 500</span>`;
  return layout(
    "停止收過卡",
    host,
    html`<div class="head">
<h1>${s.adminPaused || settingStops ? "現在停止收過卡" : "現在照常收過卡"}</h1>
<p class="due">兩個開關任一個是停止就停。</p>
</div>
<div class="one">
<div>
<section class="panel">
<h2>兩個開關</h2>
<table class="device">
<tr><th>管理後台的開關</th><td>${stateOf(s.adminPaused)}</td></tr>
<tr><th>設定值</th><td>${setting} <code>CARD_PROOFS_PAUSED</code></td></tr>
</table>
<p class="due">設定值在 Cloudflare 的儀表板改，管理後台改不到；部署時照 <code>wrangler.jsonc</code> 的值寫回去（worker/README.md「停止和恢復收過卡」）。</p>
</section>
<section class="panel">
<h2>公開檔</h2>
<p>每一次從管理後台停止、恢復，資料網域的 <code>${PAUSES_KEY}</code> 多一行：時間（UTC）、停止或恢復、理由。從設定值停止不寫這個檔。</p>
</section>
</div>
<aside>
<section class="panel">
<h2>${turn.name}</h2>
<form method="post" action="/admin/card-proofs/${turn.path}">
<label class="field"><span>理由（最多 ${REASON_MOST} 字）。會公開：照原樣寫進公開檔，任何人都看得到，管理後台不能刪改。</span><input type="text" name="reason" required maxlength="${REASON_MOST}" autocomplete="off"></label>
${s.adminPaused && settingStops ? html`<p class="due">設定值也是停止：從管理後台恢復之後，仍然停止。設定值要在儀表板改回 false；寫在 <code>wrangler.jsonc</code> 的，要開 PR 改回。</p>` : html``}
<p><button type="submit">${turn.name}</button></p>
</form>
</section>
</aside>
</div>`,
  );
}
