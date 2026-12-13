// The admin's pages (ADR-0041, "管理後台"): the overview, the list of
// feedback, one feedback with the form of its marks, the page of the switch
// that stops taking card proofs, and the page that says what was not found
// or not done; the pages of faces are faces-page.ts and arrange-page.ts, and
// the frame they are all in is frame.ts. The face report panel draws its
// wording from design/copy/admin.md. Feedback states and filters are in views.ts.
//
// Every field of a feedback came from a stranger: each is put in with
// `html` (pages/html.ts), which escapes it, so a `<script>` in a text shows
// as the characters it is. There is no script on these pages at all
// (headers.ts, ADMIN_HEADERS). Address components derived from a feedback
// are limited to its storage name and a validated face code on the configured
// public site (feedback-store.ts, NAME and reportedFaceCode).
// A screenshot is an <img> of the admin's own address for it, which answers
// it as one of the two types it was checked as when it was received, with
// nosniff (index.ts): a file that only says it is an image is not a page.
//
// How they look is the style sheet's (style.ts); the markup only names the
// parts. A row of the list is one link, so it has the feedback's issues as
// text, not as links of their own. The times are in Taiwan (time.ts).
import type { Client } from "iamreal-protocol/counts.ts";
import type { Face } from "../face-list.ts";
import { type Html, html, thousands } from "../pages/html.ts";
import { type CardProofsSwitchState, PAUSES_KEY, REASON_MOST } from "../card-proofs-switch.ts";
import { type PauseReason, pauseReasonFromSetting } from "../settings.ts";
import { FEEDBACK_KEPT_DAYS } from "../feedback.ts";
import { type CardProofs, type Frame, layout, readTime, receivedReviewTime, reviewAddress, reviewCount } from "./frame.ts";
import { type Glance, type Listed, type Marks, type RelatedReports, STATES, type State, type Stored, receivedOf } from "./feedback-store.ts";
import { taiwanDate, taiwanTime, taiwanTimeWithZone } from "./time.ts";
import { type Around, DEFAULT_FILTER, FILTERS, OVERVIEW, STATE_NAMES, type View, feedbackAddress, viewAddress, viewOf } from "./views.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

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

/** When the lifecycle rule deletes a feedback received at `received`, in milliseconds since the epoch, and how many days are left until then at `now` (0 on the day). */
export function deletion(received: string, now: Date): { at: number; daysLeft: number } {
  const at = Date.parse(received) + FEEDBACK_KEPT_DAYS * DAY_MS;
  return { at, daysLeft: Math.max(0, Math.ceil((at - now.getTime()) / DAY_MS)) };
}

/** How long until it is deleted: 今天, or 還有 N 天. */
const untilText = (daysLeft: number): string => (daysLeft === 0 ? "今天" : `還有 ${daysLeft} 天`);

/** An issue as a link to it, on the page of one feedback. */
const issueLink = (n: number): Html => html`<a href="https://github.com/iamreal-tw/iamreal/issues/${n}">#${n}</a>`;

/** A state as a label. */
const stateLabel = (s: State): Html => html`<span class="state state-${s}">${STATE_NAMES[s]}</span>`;

/** The marks of a feedback in one line, on its own page: its state as a label, its issues as links, whether it was replied to. */
const marksLine = (m: Marks): Html => html`${stateLabel(m.state)}${m.issues.length > 0 ? html` · issue ${m.issues.map(issueLink)}` : html``}${m.replied ? html` · 已回覆` : html``}`;

/** What each client is called in a row of the list; one that is none of these is written as it is. */
const CLIENT_NAMES: ReadonlyMap<string, string> = new Map(Object.entries({ web: "網頁", android: "Android", ios: "iOS" } satisfies Record<Client, string>));

/** One feedback of the list, with what its row shows of what it holds (null if it was deleted meanwhile). */
export interface ListItem extends Listed {
  readonly glance: Glance | null;
}

/** What was just marked from a list or the overview: how many as `state`, and how many were not there. */
export interface Marked {
  readonly state: State;
  readonly marked: number;
  readonly missing: number;
}

/** The line that says what was just marked; nothing for nothing. */
const markedLine = (m: Marked | null): Html =>
  m === null ? html`` : html`<p class="said" role="status">${m.marked} 份標成「${STATE_NAMES[m.state]}」${m.missing > 0 ? `，${m.missing} 份找不到` : ""}。</p>`;

/** The states a row's buttons mark it as. */
const ROW_STATES = ["wontfix", "pending", "done"] as const satisfies readonly State[];

/** What a form that marks from a list sends of where it is, so that it is led back there. */
const whereFields = (view: View, after: string | null): Html => html`<input type="hidden" name="show" value="${view.show}">${after === null ? html`` : html`<input type="hidden" name="after" value="${after}">`}`;

/**
 * Feedback as the list and the overview show them, a row each in the order
 * of `items`; nothing for none. Beside each row is a form of its own with
 * the buttons that mark it; in the list each has a box too, which belongs to
 * the form of `tickedForm`, outside the rows, since a form holds no form.
 */
function feedbackRows(view: View, after: string | null, items: readonly ListItem[], now: Date): Html {
  if (items.length === 0) return html``;
  const rows = items.map(({ name, marks, screenshots, glance }) => {
    const received = receivedOf(name);
    const facts = [
      taiwanTime(received),
      ...(glance?.client !== undefined ? [CLIENT_NAMES.get(glance.client) ?? glance.client] : []),
      ...(screenshots > 0 ? [`截圖 ${screenshots} 張`] : []),
      ...(glance?.email === true ? ["有留 email"] : []),
      ...(marks.issues.length > 0 ? [`issue ${marks.issues.map((n) => `#${n}`).join(" ")}`] : []),
      ...(marks.replied ? ["已回覆"] : []),
      `${untilText(deletion(received, now).daysLeft)}刪除`,
    ];
    const box = view === OVERVIEW ? html`` : html`<label class="tick"><input type="checkbox" form="ticked" name="name" value="${name}"><span class="unseen">勾選 ${taiwanTime(received)} 收到的這一份</span></label>\n`;
    const buttons = ROW_STATES.map((s) => html`<button type="submit" name="state" value="${s}"${marks.state === s ? html` disabled` : html``}>${STATE_NAMES[s]}</button>`);
    return html`<li>${box}<a class="row" href="${feedbackAddress(name, view)}">
${stateLabel(marks.state)}
${glance === null ? html`<span class="opening gone">（已經刪除）</span>` : html`<span class="opening">${glance.opening}</span>`}
<span class="facts">${facts.join(" · ")}</span>
</a>
<form class="mark" method="post" action="/admin/feedback/state">${whereFields(view, after)}<input type="hidden" name="name" value="${name}">${buttons}</form></li>`;
  });
  return html`<ol class="rows">
${rows}
</ol>`;
}

/** The button that marks every feedback ticked in the list as 不處理. */
const tickedForm = (view: View, after: string | null): Html =>
  html`<form id="ticked" method="post" action="/admin/feedback/state">${whereFields(view, after)}<button type="submit" name="state" value="wontfix">把勾選的標成不處理</button></form>`;

/** What the overview shows: how many feedback are new and how many are open, the first of the open ones, and the switches that stop taking card proofs. */
export interface Overview {
  /** How many are new or pending, more than `items` when there are more than one page of them; null if they could not be read. */
  readonly open: number | null;
  readonly items: readonly ListItem[];
  readonly switches: Switches;
  readonly singleChoiceStops: number | null;
  readonly marked: Marked | null;
}

/** The effective switch state, task counts and most recent open feedback. */
export function overviewPage(frame: Frame, o: Overview, now: Date): string {
  const tile = (href: string | null, name: string, says: string, more: readonly Html[] = [], stopped = false): Html => {
    const what = html`<span class="what">${name}</span> <strong>${says}</strong>${more.map((m) => html` <span class="why">${m}</span>`)}`;
    return html`<li>${href === null ? html`<div>${what}</div>` : html`<a${stopped ? html` class="stopped"` : html``} href="${href}"${href.startsWith("/") ? html`` : html` rel="noreferrer"`}>${what}</a>`}</li>`;
  };
  const counts = frame.reviewCounts;
  const count = (value: string | number | null, unit = "件") => typeof value === "number" ? `${value} ${unit}` : value ?? "讀不到";
  const empty = o.open === 0 && counts?.registrations === 0 && counts.works === 0 && frame.patrol.pending === 0;
  const received = counts == null ? [] : [receivedReviewTime(counts.receivedAt)];
  return layout(
    "總覽",
    frame,
    html`<h1>總覽</h1>
<p class="count">${readTime(frame)}</p>
<ul class="tiles">
${tile("/admin/card-proofs", "收過卡", { taken: "照常", stopped: "停止", unknown: "讀不到" }[frame.cardProofs], whyStopped(o.switches), frame.cardProofs === "stopped")}
${tile("/admin/feedback?show=new", "新的回饋", count(frame.newFeedback, "份"))}
${tile("/admin/feedback?show=pending", "待處理的回饋", count(frame.pendingFeedback, "份"))}
${tile(reviewAddress(frame.host, "registrations"), "待確認的 Threads 帳號", count(reviewCount(frame, "registrations")), received)}
${tile("/admin/patrol", "待查核的巡查疑慮", count(frame.patrol.pending), frame.patrol.enabled ? [] : [html`未啟用`])}
${tile(reviewAddress(frame.host, "works"), "待審的作品", count(reviewCount(frame, "works")), received)}
${tile("/admin/accounts", "因帳號擁有者只同意一張而未顯示的島民證明", o.singleChoiceStops === null ? "讀不到" : `${thousands(o.singleChoiceStops)} 張`)}
</ul>
${empty ? html`<p>依上列件數，沒有待辦事項。</p>` : html``}
<h2>新的和待處理的回饋</h2>
${markedLine(o.marked)}
<p class="count">${o.open === null ? "讀不到。" : o.open === 0 ? "目前沒有新的或待處理的回饋。" : `共 ${o.open} 份，依收到時間由新到舊排列。時間是台灣時間。`}</p>
${feedbackRows(OVERVIEW, null, o.items, now)}
${o.open !== null && o.open > o.items.length ? html`<p><a class="next" href="/admin/feedback">看全部 ${o.open} 份</a></p>` : html``}`,
  );
}

/** A page of the list. */
export interface ListShown {
  readonly filter: View;
  /** How many the filter has, on every page of it. */
  readonly total: number;
  readonly items: readonly ListItem[];
  /** The name the page starts after, null for the first. */
  readonly after: string | null;
  /** The address of the next page, null for none. */
  readonly next: string | null;
  readonly marked: Marked | null;
}

/** The list (`GET /admin/feedback`): the feedback of one filter, a page of them, oldest first. */
export function listPage(frame: Frame, { filter, total, items, after, next, marked }: ListShown, now: Date): string {
  const filters = FILTERS.map((f) => (f === filter ? html`<strong aria-current="page">${f.name}</strong>` : html`<a href="${viewAddress(f)}">${f.name}</a>`));
  return layout(
    "回饋",
    frame,
    html`<h1>回饋</h1>
<nav class="filters" aria-label="篩選">${filters}</nav>
${markedLine(marked)}
<p class="count">${filter.name}：${total} 份，舊的在前。時間是台灣時間。</p>
${items.length > 0 ? tickedForm(filter, after) : html``}
${feedbackRows(filter, after, items, now)}
${next !== null ? html`<p><a class="next" href="${next}">下一頁</a></p>` : html``}`,
  );
}

interface FaceReport {
  readonly href: string;
  /** Undefined when the face list is unavailable, null when the code is absent from it. */
  readonly face: Face | null | undefined;
  readonly related: RelatedReports | null;
}

function faceReportPanel({ href, face, related }: FaceReport, name: string, view: View): Html {
  const allFeedback = viewOf("all")!;
  const relatedRows = related?.matches.map(({ name: other, marks, sameMessage }) => html`<li><a href="${feedbackAddress(other, allFeedback)}">${taiwanTimeWithZone(receivedOf(other))} 收到的回饋</a>・${STATE_NAMES[marks.state]}${sameMessage ? "・內文相同" : ""}</li>`) ?? [];
  const before = related?.before ?? null;
  const next = before === null ? null : `/admin/feedback/${name}?${new URLSearchParams({ show: view.show, "report-before": before })}#face-report`;
  return html`<section class="panel" id="face-report">
<h2>回饋提到的卡面</h2>
${face === undefined ? html`<p>暫時無法確認卡面狀態。</p>` : face === null ? html`<p>找不到這張卡面。</p>` : html`<p><a href="${href}" rel="noreferrer">${face.name}</a></p>
<p>${face.unlistedAt === null ? "目前上架中。" : "這張卡面已下架。"}</p>`}
<h3>同一卡面的其他回饋</h3>
${related === null ? html`<p class="none">暫時讀不到其他回饋。</p>` : relatedRows.length === 0 ? html`<p class="none">這一批沒有同一卡面的其他回饋。</p>` : html`<ul>${relatedRows}</ul>`}
${next === null ? html`` : html`<p><a href="${next}">查較早收到的回饋</a></p>`}
</section>`;
}

/** One feedback (`GET /admin/feedback/<name>`), opened from `view`: what it holds, the form of its marks, the ones before and after it there, and the button that deletes it early. */
export function feedbackPage(frame: Frame, name: string, f: Stored, view: View, around: Around, now: Date, report: FaceReport | null): string {
  const step = (to: string | null, says: string): Html => (to === null ? html`` : html`<a class="step" href="${feedbackAddress(to, view)}">${says}</a>`);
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
    html`<nav class="steps" aria-label="其他的回饋"><a class="back" href="${viewAddress(view)}">回到${view === OVERVIEW ? "總覽" : `「${view.name}」`}</a>${step(around.before, "上一則")}${step(around.after, "下一則")}</nav>
<div class="head">
<h1>${taiwanTimeWithZone(f.received)} 收到的回饋</h1>
<p class="marks">${marksLine(f.marks)}</p>
<p class="due">${taiwanDate(d.at)} 刪除（${untilText(d.daysLeft)}）。要長期追的，刪除之前開成 issue。</p>
<p class="due">名稱（點一下全選，複製給電腦上的 AI）：<code class="name">${name}</code></p>
</div>
<div class="one">
<div>
<section class="panel">
<h2>內文</h2>
<pre class="message">${f.message}</pre>
</section>
${report === null ? html`` : faceReportPanel(report, name, view)}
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
<form method="post" action="/admin/feedback/${name}/state"><input type="hidden" name="show" value="${view.show}">
<fieldset><legend>狀態</legend>
<div class="choices">
${states}
</div>
</fieldset>
<label class="field"><span>issue 編號（用逗號或空白隔開，可以不只一個）</span><input type="text" name="issues" value="${f.marks.issues.join(", ")}" inputmode="numeric" autocomplete="off"></label>
<label class="check"><input type="checkbox" name="replied" value="yes"${f.marks.replied ? html` checked` : html``}> 已回覆</label>
<p><button type="submit">存下</button></p>
<p class="due">${around.after !== null ? "存下之後到下一則。" : `沒有下一則，存下之後回到${view === OVERVIEW ? "總覽" : "清單"}。`}</p>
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
  readonly admin: CardProofsSwitchState | null;
  /** The dashboard switch as set, including any invalid value. */
  readonly setting: string | undefined;
}

/** Whether the setting stops card proofs: an invalid value does too, since the API answers nothing but 500 (settings.ts). */
const settingStops = (s: Switches): boolean => pauseReasonFromSetting(s.setting) !== null;

/** What the two switches come to. */
export const cardProofsOf = (s: Switches): CardProofs => (settingStops(s) || s.admin?.paused === true ? "stopped" : s.admin === null ? "unknown" : "taken");

/** Report each known stop independently, including its configured reason. */
function whyStopped(s: Switches): Html[] {
  const lines: Html[] = [];
  if (s.admin?.paused) {
    if (s.admin.pauseReason) lines.push(html`管理後台記錄的停止原因是「${PAUSE_LABELS[s.admin.pauseReason]}」。`);
    lines.push(s.admin.reason === null ? html`理由在公開檔 <code>${PAUSES_KEY}</code> 的最後一行。` : html`理由：${s.admin.reason}`);
  }
  const setting = pauseReasonFromSetting(s.setting);
  if (setting === undefined) lines.push(html`設定值 <code>CARD_PROOFS_PAUSED</code> 無效，過卡介面會回傳 500。`);
  else if (setting !== null) lines.push(html`Cloudflare 的設定值 <code>CARD_PROOFS_PAUSED</code> 指定的停止原因是「${PAUSE_LABELS[setting]}」。`);
  return lines;
}

const PAUSE_LABELS: Record<PauseReason, string> = { maintenance: "平常的停止", proof_untrusted: "證明本身不再可信" };

function pauseReasonField(current: PauseReason | null): Html {
  const options = Object.entries(PAUSE_LABELS).map(([reason, label]) => html`<option value="${reason}"${reason === current ? html` selected` : html``}>${label}</option>`);
  return html`<label class="field"><span>停止原因</span><select name="pause_reason">${options}</select></label>`;
}

const publicReasonField = html`<label class="field"><span>理由（最多 ${REASON_MOST} 字）。會公開：照原樣寫進公開檔，任何人都看得到，管理後台不能刪改。</span><input type="text" name="reason" required maxlength="${REASON_MOST}" autocomplete="off"></label>`;

/** Whether a switch stops, and its reason if it does. */
const stateOf = (reason: PauseReason | null): Html => (reason === null ? html`<span class="state">照常</span>` : html`<span class="state state-new">停止</span> ${PAUSE_LABELS[reason]}`);

/**
 * The switch (`GET /admin/card-proofs`, ADR-0041, "停止和恢復收過卡"): the
 * two switches and what they come to, and the form that turns the admin's,
 * with the reason that goes in the public file.
 */
export function cardProofsPage(frame: Frame, s: Switches & { readonly admin: CardProofsSwitchState }): string {
  const adminPaused = s.admin.paused;
  const turn = adminPaused ? { path: "resume", name: "恢復收過卡" } : { path: "pause", name: "停止收過卡" };
  const settingReason = pauseReasonFromSetting(s.setting);
  const setting = settingReason === undefined ? html`<span class="state state-new">設定值無效，介面都回 500</span>` : stateOf(settingReason);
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
<tr><th>管理後台的開關</th><td>${stateOf(s.admin.pauseReason)}</td></tr>
<tr><th>設定值</th><td>${setting} <code>CARD_PROOFS_PAUSED</code></td></tr>
</table>
<p class="due">設定值在 Cloudflare 的儀表板改，管理後台改不到；部署時照 <code>wrangler.jsonc</code> 的值寫回去（worker/README.md「停止和恢復收過卡」）。</p>
</section>
<section class="panel">
<h2>公開檔</h2>
<p>每一次從管理後台停止、恢復或更改停止原因，資料網域的 <code>${PAUSES_KEY}</code> 都會多一行，記下時間（UTC）、動作和理由。更改停止原因時，也會記下是維護者操作，以及改前、改後的原因。從設定值停止不寫這個檔。</p>
</section>
</div>
<aside>
<section class="panel">
<h2>${turn.name}</h2>
<form method="post" action="/admin/card-proofs/${turn.path}">
${adminPaused ? html`` : pauseReasonField(null)}
${publicReasonField}
${adminPaused && settingStops(s) ? html`<p class="due">設定值也是停止：從管理後台恢復之後，仍然停止。設定值要在儀表板改回 false；寫在 <code>wrangler.jsonc</code> 的，要開 PR 改回。</p>` : html``}
<p><button type="submit">${turn.name}</button></p>
</form>
</section>
${adminPaused ? html`<section class="panel">
<h2>更改停止原因</h2>
<p>更改原因期間會維持停止收過卡。</p>
<form method="post" action="/admin/card-proofs/change-reason">
${pauseReasonField(s.admin.pauseReason)}
${publicReasonField}
<p><button type="submit">更改停止原因</button></p>
</form>
</section>` : html``}
</aside>
</div>`,
  );
}
