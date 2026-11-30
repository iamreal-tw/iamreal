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
import { type Html, html } from "../pages/html.ts";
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

const issueLinks = (issues: readonly number[]): Html[] => issues.map((n) => html`<a href="https://github.com/iamreal-tw/iamreal/issues/${n}">#${n}</a>`);

/** The marks of a feedback in one line: its state, its issues, whether it was replied to. */
const marksLine = (m: Marks): Html => html`<span class="state state-${m.state}">${STATE_NAMES[m.state]}</span>${m.issues.length > 0 ? html` · issue ${issueLinks(m.issues)}` : html``}${m.replied ? html` · 已回覆` : html``}`;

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
<header><a href="/admin/">管理後台</a> <span class="host">${host}</span></header>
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
  const filters = FILTERS.map((f) => (f.show === filter.show ? html`<strong>${f.name}</strong>` : html`<a href="/admin/${f === DEFAULT_FILTER ? "" : `?show=${f.show}`}">${f.name}</a>`));
  const rows = items.map((item) => {
    const received = receivedOf(item.name);
    return html`<li>
<p><a href="/admin/feedback/${item.name}">${shortTime(received)}</a> · ${marksLine(item.marks)} · ${untilText(deletion(received, now).daysLeft)}刪除</p>
<p class="opening">${item.opening ?? "（已經刪除）"}</p>
</li>`;
  });
  return layout(
    "回饋",
    host,
    html`<h1>回饋</h1>
<nav class="filters">${filters}</nav>
<p>${filter.name}：${total} 份，舊的在前。</p>
${items.length > 0 ? html`<ol class="feedback">
${rows}
</ol>` : html``}
${next !== null ? html`<p><a href="${next}">下一頁</a></p>` : html``}`,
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
    html`<p><a href="/admin/">回到清單</a></p>
<h1>${shortTime(f.received)} 收到的回饋</h1>
<p>${marksLine(f.marks)}</p>
<p>${d.day} 刪除（${untilText(d.daysLeft)}）。要長期追的，刪除之前開成 issue。</p>
<h2>內文</h2>
<pre class="message">${f.message}</pre>
<h2>Email</h2>
<p>${f.email ?? "沒有填"}</p>
<h2>裝置</h2>
${device.length > 0 ? html`<table class="device">
${device}
</table>` : html`<p>沒有帶</p>`}
<h2>截圖</h2>
${screenshots.length > 0 ? html`<p class="screenshots">${screenshots}</p>` : html`<p>沒有附</p>`}
<h2>處理狀態</h2>
<form method="post" action="/admin/feedback/${name}/state">
<fieldset><legend>狀態</legend>
${states}
</fieldset>
<p><label>issue 編號（用逗號或空白隔開，可以不只一個）<br><input type="text" name="issues" value="${f.marks.issues.join(", ")}" inputmode="numeric" autocomplete="off"></label></p>
<p><label><input type="checkbox" name="replied" value="yes"${f.marks.replied ? html` checked` : html``}> 已回覆</label></p>
<p><button type="submit">存下</button></p>
</form>
<h2>提早刪除</h2>
<form method="post" action="/admin/feedback/${name}/delete">
<p><label><input type="checkbox" name="confirm" value="yes" required> 刪除這一份回饋和它的處理狀態。刪了就救不回來。</label></p>
<p><button type="submit">刪除</button></p>
</form>`,
  );
}

/** A page that says what went wrong with what was sent, with the way back. */
export function problemPage(host: string, problem: string, back: string): string {
  return layout("沒有存下", host, html`<h1>沒有存下</h1>
<p>${problem}</p>
<p><a href="${back}">回上一頁</a></p>`);
}

/** The admin's style sheet (`GET /admin/admin.css`). */
export const ADMIN_CSS = `body { margin: 0 auto; max-width: 48rem; padding: 1rem; font-family: system-ui, sans-serif; line-height: 1.6; color: #1a1a1a; background: #fff; }
header { display: flex; gap: 1rem; align-items: baseline; border-bottom: 1px solid #ccc; padding-bottom: .5rem; }
header .host { color: #666; font-size: .875rem; }
h1 { font-size: 1.5rem; }
h2 { font-size: 1.125rem; margin-top: 2rem; }
.filters { display: flex; flex-wrap: wrap; gap: .25rem 1rem; }
ol.feedback { padding-left: 1.5rem; }
ol.feedback li { margin-bottom: 1rem; }
ol.feedback p { margin: 0; }
.opening { color: #444; overflow-wrap: anywhere; }
.state { font-weight: 600; }
.state-new { color: #b00020; }
.state-pending { color: #8a5a00; }
pre.message { white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; background: #f5f5f5; padding: .75rem; border-radius: 4px; }
.screenshots { display: flex; flex-direction: column; gap: 1rem; }
.screenshots img { display: block; max-width: 100%; height: auto; border: 1px solid #ccc; }
table.device th { text-align: left; padding-right: 1rem; font-weight: normal; color: #666; }
fieldset { border: none; padding: 0; display: flex; gap: 1rem; flex-wrap: wrap; }
input[type="text"] { width: 100%; max-width: 20rem; }
`;
