// The admin's pages (ADR-0041, "管理後台"): the overview, the list of
// feedback, one feedback with the form of its marks, the page of the switch
// that stops taking card proofs, and the page that says what was not found
// or not done; the page of faces is faces-page.ts, and the frame they are
// all in is frame.ts. They are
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
import { type CardProofs, type Frame, layout, reviewAddress } from "./frame.ts";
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

/** One feedback of the list: its name, its marks, and the opening of its text (null if it was deleted meanwhile). */
export interface ListItem extends Listed {
  readonly opening: string | null;
}

/** Feedback as the list and the overview show them, a row each in the order of `items`; nothing for none. */
function feedbackRows(items: readonly ListItem[], now: Date): Html {
  if (items.length === 0) return html``;
  const rows = items.map((item) => {
    const received = receivedOf(item.name);
    const opening = item.opening === null ? html`<span class="opening gone">（已經刪除）</span>` : html`<span class="opening">${item.opening}</span>`;
    return html`<li><a class="row" href="/admin/feedback/${item.name}">
<span class="when">${shortTime(received)}</span><span class="sep"> · </span><span class="marks">${marksLine(item.marks, issueText)}</span><span class="sep"> · </span><span class="until">${untilText(deletion(received, now).daysLeft)}刪除</span>
${opening}
</a></li>`;
  });
  return html`<ol class="rows">
${rows}
</ol>`;
}

/** What the overview shows: how many feedback are new and how many are open, the first of the open ones, and the switches that stop taking card proofs. */
export interface Overview {
  /** How many are new or pending, more than `items` when there are more than one page of them; null if they could not be read. */
  readonly open: number | null;
  readonly items: readonly ListItem[];
  readonly switches: Switches;
}

/** The overview (`GET /admin/`, #931, "總覽"): four boxes that say how things are now, and the feedback that is new, then the pending, the newest of each first. */
export function overviewPage(frame: Frame, o: Overview, now: Date): string {
  const review = reviewAddress(frame.host);
  const tile = (href: string | null, name: string, says: string, more: readonly Html[] = [], stopped = false): Html => {
    const what = html`<span class="what">${name}</span> <strong>${says}</strong>${more.map((m) => html` <span class="why">${m}</span>`)}`;
    return html`<li>${href === null ? html`<div>${what}</div>` : html`<a${stopped ? html` class="stopped"` : html``} href="${href}"${href.startsWith("/") ? html`` : html` rel="noreferrer"`}>${what}</a>`}</li>`;
  };
  const toReview = (name: string): Html => tile(review, name, review === null ? "沒有審核頁" : "到審核頁看");
  return layout(
    "總覽",
    frame,
    html`<h1>總覽</h1>
<ul class="tiles">
${tile("/admin/feedback?show=new", "新的回饋", frame.newFeedback === null ? "讀不到" : `${frame.newFeedback} 份`)}
${toReview("待審的作品")}
${toReview("待核准的註冊")}
${tile("/admin/card-proofs", "收過卡", { taken: "照常", stopped: "停止", unknown: "讀不到" }[frame.cardProofs], whyStopped(o.switches), frame.cardProofs === "stopped")}
</ul>
<h2>新的和待處理的回饋</h2>
<p class="count">${o.open === null ? "讀不到。" : o.open === 0 ? "現在沒有。" : `${o.open} 份，「新的」在前，「待處理」在後；各自最近收到的在前。`}</p>
${feedbackRows(o.items, now)}
${o.open !== null && o.open > o.items.length ? html`<p><a class="next" href="/admin/feedback">看全部 ${o.open} 份</a></p>` : html``}`,
  );
}

/** The list (`GET /admin/feedback`): the feedback of one filter, a page of them, oldest first, and the address of the next page if there is one. */
export function listPage(frame: Frame, filter: (typeof FILTERS)[number], total: number, items: readonly ListItem[], next: string | null, now: Date): string {
  const filters = FILTERS.map((f) => (f.show === filter.show ? html`<strong aria-current="page">${f.name}</strong>` : html`<a href="/admin/feedback${f === DEFAULT_FILTER ? "" : `?show=${f.show}`}">${f.name}</a>`));
  return layout(
    "回饋",
    frame,
    html`<h1>回饋</h1>
<nav class="filters" aria-label="篩選">${filters}</nav>
<p class="count">${filter.name}：${total} 份，舊的在前。</p>
${feedbackRows(items, now)}
${next !== null ? html`<p><a class="next" href="${next}">下一頁</a></p>` : html``}`,
  );
}

/** One feedback (`GET /admin/feedback/<name>`): what it holds, the form of its marks, and the button that deletes it early. */
export function feedbackPage(frame: Frame, name: string, f: Stored, now: Date): string {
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
    frame,
    html`<p><a class="back" href="/admin/feedback">回到清單</a></p>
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
export function problemPage(frame: Frame, problem: string, back: string): string {
  return layout("沒有存下", frame, html`<h1>沒有存下</h1>
<p>${problem}</p>
<p><a class="back" href="${back}">回上一頁</a></p>`);
}

/** What a maintainer is told instead of a page of its own: that there is nothing at the address, that another site sent the request, or that the Worker failed. */
const NO_PAGE = {
  404: ["找不到", "沒有這個網址，或它指的回饋、卡面已經不在了。"],
  403: ["沒有執行", "這個請求不是從管理後台自己的頁面送來的，什麼都沒有改。"],
  500: ["出錯了", "後端出錯。剛剛如果按了按鈕，先看有沒有改成，再決定要不要重做。"],
} as const;

/** The page of a status that has no page of its own (NO_PAGE). */
export function noPage(frame: Frame, status: keyof typeof NO_PAGE): string {
  const [title, says] = NO_PAGE[status];
  return layout(title, frame, html`<h1>${title}</h1>
<p>${says}</p>
<p><a class="back" href="/admin/">到總覽</a></p>`);
}

/** The two switches that stop taking card proofs: the admin's, and the setting CARD_PROOFS_PAUSED as it is. */
export interface Switches {
  /** The admin's switch, with the reason it was stopped for (null if it is not stopped, or was before the reason was kept); null if it could not be read. */
  readonly admin: { readonly paused: boolean; readonly reason: string | null } | null;
  /** The setting's value: `"true"` stops, `"false"` or none does not. */
  readonly setting: string | undefined;
}

/** Whether the setting stops card proofs: a value that is neither does too, since the API answers nothing but 500 (settings.ts). */
const settingStops = (s: Switches): boolean => s.setting !== undefined && s.setting !== "false";

/** What the two switches come to. */
export const cardProofsOf = (s: Switches): CardProofs => (settingStops(s) || s.admin?.paused === true ? "stopped" : s.admin === null ? "unknown" : "taken");

/** Why card proofs are stopped, a line for each switch that stops them: the reason the admin's was given, and that the setting has none. */
function whyStopped(s: Switches): Html[] {
  const lines: Html[] = [];
  const admin = s.admin?.paused === true;
  if (admin) lines.push(s.admin.reason === null ? html`理由在公開檔 <code>${PAUSES_KEY}</code> 的最後一行。` : html`理由：${s.admin.reason}`);
  if (settingStops(s)) lines.push(s.setting !== "true" ? html`設定值 <code>CARD_PROOFS_PAUSED</code> 不是 true 也不是 false，介面都回 500。` : admin ? html`設定值 <code>CARD_PROOFS_PAUSED</code> 也是停止。` : html`從設定值 <code>CARD_PROOFS_PAUSED</code> 停止的，沒有記理由。`);
  return lines;
}

/** Whether a switch stops: 停止, or 照常. */
const stateOf = (paused: boolean): Html => (paused ? html`<span class="state state-new">停止</span>` : html`<span class="state">照常</span>`);

/**
 * The switch (`GET /admin/card-proofs`, ADR-0041, "停止和恢復收過卡"): the
 * two switches and what they come to, and the form that turns the admin's,
 * with the reason that goes in the public file.
 */
export function cardProofsPage(frame: Frame, s: Switches & { readonly admin: object }): string {
  const adminPaused = s.admin.paused;
  const turn = adminPaused ? { path: "resume", name: "恢復收過卡" } : { path: "pause", name: "停止收過卡" };
  const setting = s.setting === undefined || s.setting === "true" || s.setting === "false" ? stateOf(s.setting === "true") : html`<span class="state state-new">不是 true 也不是 false：介面都回 500</span>`;
  return layout(
    "過卡",
    frame,
    html`<div class="head">
<h1>${frame.cardProofs === "stopped" ? "現在停止收過卡" : "現在照常收過卡"}</h1>
<p class="due">兩個開關任一個是停止就停。</p>
</div>
<div class="one">
<div>
<section class="panel">
<h2>兩個開關</h2>
<table class="device">
<tr><th>管理後台的開關</th><td>${stateOf(adminPaused)}</td></tr>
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
${adminPaused && settingStops(s) ? html`<p class="due">設定值也是停止：從管理後台恢復之後，仍然停止。設定值要在儀表板改回 false；寫在 <code>wrangler.jsonc</code> 的，要開 PR 改回。</p>` : html``}
<p><button type="submit">${turn.name}</button></p>
</form>
</section>
</aside>
</div>`,
  );
}
