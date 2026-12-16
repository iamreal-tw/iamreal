// The admin's pages (ADR-0041, "管理後台"): the overview, the list of
// feedback, one feedback with the form of its marks, the page of the switch
// that stops taking card proofs, and the page that says what was not found
// or not done; the pages of faces are faces-page.ts and arrange-page.ts, and
// the frame they are all in is frame.tsx. The face report panel draws its
// wording from design/copy/admin.md. Feedback states and filters are in views.ts.
//
// Every field of a feedback came from a stranger: each is put in with
// `html` (pages/html.ts), which escapes it, so a `<script>` in a text shows
// as the characters it is. Address components derived from a feedback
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
import { buttonVariants } from "iamreal-ui/button.tsx";
import type { Face } from "../face-list.ts";
import { type Html, html, thousands } from "../pages/html.ts";
import { ADMIN_HOSTS } from "../headers.ts";
import { type Turn, type CardProofsSwitchState, PAUSES_KEY, REASON_MOST } from "../card-proofs-switch.ts";
import { type PauseReason, pauseReasonFromSetting } from "../settings.ts";
import { FEEDBACK_KEPT_DAYS } from "../feedback.ts";
import { type CardProofs, type Frame, layout, readTime, receivedReviewTime, reviewAddress, reviewCount } from "./frame.tsx";
import { type Glance, type Listed, type Marks, type RelatedReports, STATES, type State, type Stored, receivedOf } from "./feedback-store.ts";
import { FEEDBACK_COPY as COPY } from "./feedback-copy.ts";
import type { ListData, ReportData, WorkspaceData } from "./feedback-data.ts";
import { faceDetailsAddress } from "./patrol-page.ts";
import { taiwanDate, taiwanTime, taiwanTimeWithZone } from "./time.ts";
import { type Around, type FeedbackCursor, DEFAULT_FILTER, FILTERS, OVERVIEW, STATE_NAMES, type View, feedbackAddress, feedbackListAddress, viewAddress, viewOf } from "./views.ts";
import { assetAddress } from "./assets.ts";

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

/** A state as a label. */
const stateLabel = (s: State): Html => html`<span class="state state-${s}">${STATE_NAMES[s]}</span>`;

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
/** What a batch of marks did, as the list after it says. */
const markedSentence = (m: Marked): string => `${m.marked} 份標成「${STATE_NAMES[m.state]}」${m.missing > 0 ? `，${m.missing} 份找不到` : ""}。`;
const markedLine = (m: Marked | null): Html => m === null ? html`` : html`<p class="said" role="status">${markedSentence(m)}</p>`;

/** The states a row's buttons mark it as. */
const ROW_STATES = ["wontfix", "pending", "done"] as const satisfies readonly State[];

/** A row's facts: when it was received in Taiwan, the client, how many screenshots, whether an email was left, the issues, whether it was replied to and the days until it is deleted. */
function factsOf({ name, marks, screenshots, glance }: ListItem, now: Date): string {
  const received = receivedOf(name);
  const { at, daysLeft } = deletion(received, now);
  return [
    taiwanTime(received),
    ...(glance?.client !== undefined ? [CLIENT_NAMES.get(glance.client) ?? glance.client] : []),
    ...(screenshots > 0 ? [`截圖 ${screenshots} 張`] : []),
    ...(glance?.email === true ? ["有留 email"] : []),
    ...(marks.issues.length > 0 ? [`issue ${marks.issues.map((n) => `#${n}`).join(" ")}`] : []),
    ...(marks.replied ? ["已回覆"] : []),
    at <= now.getTime() ? COPY.expired : `${untilText(daysLeft)}刪除`,
  ].join(" · ");
}

/**
 * Feedback as the overview shows them, a row each in the order of `items`;
 * nothing for none. Beside each row is a form of its own with the buttons
 * that mark it. The list draws its rows with React (feedback-workspace.tsx).
 */
function feedbackRows(items: readonly ListItem[], now: Date): Html {
  if (items.length === 0) return html``;
  const rows = items.map((item) => {
    const { name, marks, glance } = item;
    const buttons = ROW_STATES.map((s) => html`<button type="submit" name="state" value="${s}"${marks.state === s ? html` disabled` : html``}>${STATE_NAMES[s]}</button>`);
    return html`<li><a class="row" href="${feedbackAddress(name, OVERVIEW, null)}" data-case="${name}">
${stateLabel(marks.state)}
${glance === null ? html`<span class="opening gone">（已經刪除）</span>` : html`<span class="opening">${glance.opening}</span>`}
<span class="facts">${factsOf(item, now)}</span>
</a>
<form class="mark" method="post" action="/admin/feedback/state"><input type="hidden" name="show" value="${OVERVIEW.show}"><input type="hidden" name="name" value="${name}">${buttons}</form></li>`;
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
  readonly singleChoiceStops: number | null;
  readonly marked: Marked | null;
}

/** The effective switch state, task counts and most recent open feedback. */
export function overviewPage(frame: Frame, o: Overview, now: Date): Promise<string> {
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
${feedbackRows(o.items, now)}
${o.open !== null && o.open > o.items.length ? html`<p><a class="next" href="/admin/feedback">看全部 ${o.open} 份</a></p>` : html``}`,
  );
}

/** A page of the list. */
export interface ListShown {
  readonly filter: View;
  /** How many the filter has, on every page of it. */
  readonly total: number;
  readonly items: readonly ListItem[] | null;
  readonly cursor: FeedbackCursor | null;
  readonly next: FeedbackCursor | null;
  readonly marked: Marked | null;
}

/** What a mark from the list sends of where it is, so that it is led back there. */
const whereOf = (view: View, cursor: FeedbackCursor | null): Record<string, string> => ({ show: view.show, ...(cursor === null ? {} : { [cursor.field]: cursor.name }) });

function listData({ filter, total, items, cursor, next, marked }: ListShown, now: Date, selected?: string): ListData {
  const address = (view: View, page: FeedbackCursor | null) => selected === undefined ? feedbackListAddress(view, page) : feedbackAddress(selected, view, page);
  return {
    address: feedbackListAddress(filter, cursor),
    where: whereOf(filter, cursor),
    filters: FILTERS.map(f => ({ name: f.name, href: address(f, null), current: f === filter })),
    marked: marked === null ? null : markedSentence(marked),
    count: `${filter.name}：${total} 份`,
    rows: items?.map(item => ({
      name: item.name, href: feedbackAddress(item.name, filter, cursor), state: item.marks.state,
      opening: item.glance === null ? null : item.glance.opening, facts: factsOf(item, now), received: taiwanTime(receivedOf(item.name)),
    })) ?? null,
    retry: address(filter, cursor),
    first: cursor !== null ? address(filter, null) : null,
    next: next !== null ? address(filter, next) : null,
    selected: selected ?? null,
  };
}

/** The feedback workspace: the data of the list and of the feedback chosen, which the admin's script draws (feedback-workspace.tsx). */
function workspace(frame: Frame, data: WorkspaceData): Promise<string> {
  return layout("回饋", frame, html`<div id="feedback-workspace"${data.detail === null ? html`` : html` class="reading"`} data-workspace="${JSON.stringify(data)}"></div>`,
    html`<link rel="stylesheet" href="${assetAddress("/admin/feedback/app.css")}"><script defer src="${assetAddress("/admin/feedback/app.js")}"></script>`);
}

/** The list (`GET /admin/feedback`), with no case selected. */
export function listPage(frame: Frame, list: ListShown, now: Date): Promise<string> {
  return workspace(frame, { list: listData(list, now), detail: null, stateNames: STATE_NAMES });
}

export function feedbackUnavailablePage(frame: Frame, name: string, view: View, list: ListShown, now: Date, reportBefore: string | null): Promise<string> {
  return workspace(frame, {
    list: listData(list, now, name),
    detail: { kind: "unavailable", name, back: feedbackListAddress(view, list.cursor), retry: feedbackAddress(name, view, list.cursor, reportBefore) },
    stateNames: STATE_NAMES,
  });
}

interface FaceReport {
  readonly href: string;
  /** Undefined when the face list is unavailable, null when the code is absent from it. */
  readonly face: Face | null | undefined;
  readonly related: RelatedReports | null;
  /** The face's patrol case: its address, null if there is none, undefined if the cases could not be read. */
  readonly patrol: string | null | undefined;
}

function reportData({ href, face, related, patrol }: FaceReport, name: string, view: View, cursor: FeedbackCursor | null, reportBefore: string | null): ReportData {
  const allFeedback = viewOf("all")!;
  const before = related?.before ?? null;
  return {
    face: face === undefined || face === null ? face : { href, name: face.name, listed: face.unlistedAt === null, details: faceDetailsAddress(face.code) },
    patrol,
    related: related?.matches.map(({ name: other, marks, sameMessage }) => ({
      href: feedbackAddress(other, allFeedback),
      label: `${taiwanTimeWithZone(receivedOf(other))} 收到的回饋`,
      after: `・${STATE_NAMES[marks.state]}${sameMessage ? "・內文相同" : ""}`,
    })) ?? null,
    next: before === null ? null : `${feedbackAddress(name, view, cursor, before)}#face-report`,
    retry: `${feedbackAddress(name, view, cursor, reportBefore)}#face-report`,
  };
}

/** One feedback (`GET /admin/feedback/<name>`), opened from `view`: what it holds, the form of its marks, the ones before and after it there, and the button that deletes it early. */
export function feedbackPage(frame: Frame, name: string, f: Stored, view: View, around: Around, list: ListShown, now: Date, report: FaceReport | null, reportBefore: string | null): Promise<string> {
  const step = (to: string | null): string | null => (to === null ? null : feedbackAddress(to, view, list.cursor));
  const d = deletion(f.received, now);
  const due = d.at <= now.getTime() ? [COPY.due] : [
    `${taiwanDate(d.at)} 刪除（${untilText(d.daysLeft)}）。要長期追的，刪除之前開成 issue。`,
    ...(d.daysLeft === 1 ? [COPY.dueSoon] : []),
  ];
  return workspace(frame, {
    list: listData(list, now, name),
    detail: {
      kind: "case", name,
      back: { href: feedbackListAddress(view, list.cursor), label: `回到${view === OVERVIEW ? "總覽" : `「${view.name}」`}` },
      before: step(around.before), after: step(around.after),
      title: `${taiwanTimeWithZone(f.received)} 收到的回饋`,
      marks: f.marks,
      issues: f.marks.issues.map((n) => ({ n, href: `https://github.com/iamreal-tw/iamreal/issues/${n}` })),
      due: [...due, ...(list.filter.states.includes(f.marks.state) ? [] : [COPY.outsideFilter])],
      message: f.message, email: f.email,
      device: DEVICE_FIELD_NAMES.flatMap(([field, label]) => {
        const value = deviceValue(f.device, field);
        return value === undefined ? [] : [[label, value] as const];
      }),
      screenshots: f.screenshots.map(({ n }) => n),
      report: report === null ? null : reportData(report, name, view, list.cursor, reportBefore),
    },
    stateNames: STATE_NAMES,
  });
}

/** A page that says what went wrong with what was sent, with the way back. */
export function problemPage(frame: Frame, problem: string, back: string): Promise<string> {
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
export function noPage(frame: Frame, status: keyof typeof NO_PAGE): Promise<string> {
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
  readonly setting: unknown;
}

/** Whether the setting stops card proofs: an invalid value does too, since the API answers nothing but 500 (settings.ts). */
const settingStops = (s: Switches): boolean => pauseReasonFromSetting(s.setting) !== null;

/** What the two switches come to. */
export const cardProofsOf = (s: Switches): CardProofs => (settingStops(s) || s.admin?.paused === true ? "stopped" : s.admin === null ? "unknown" : "taken");

/** Report each known stop independently, including its configured reason. */
function whyStopped(s: Switches): Html[] {
  const lines: Html[] = [];
  if (s.admin?.paused) {
    if (s.admin.pauseReason) lines.push(html`管理後台的停止原因是「${PAUSE_LABELS[s.admin.pauseReason]}」。`);
    lines.push(s.admin.reason === null ? html`請查閱公開檔 <code>${PAUSES_KEY}</code> 的停止紀錄。` : html`理由：${s.admin.reason}`);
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

const ACTIONS = {
  pause: { path: "pause", name: "停止收過卡" },
  change_reason: { path: "change-reason", name: "更改停止原因" },
  resume: { path: "resume", name: "恢復收過卡" },
} as const;
const STATUS = { taken: "現在照常收過卡", stopped: "現在停止收過卡", unknown: "目前無法確認是否受理過卡請求" };
const SETTING_INVALID = "Cloudflare 設定值無效，過卡介面會回傳 500。";
const UNREADABLE = "無法讀取管理後台的開關狀態。";
const OTHER_STOP = "Cloudflare 設為停止，即使恢復管理後台的開關也無法收過卡。";
const CHECK = "重新查詢開關";
const SWITCH_PRIMARY = buttonVariants({ size: "sm" });
const SWITCH_SECONDARY = buttonVariants({ size: "sm", variant: "secondary" });
const WARNINGS = {
  stale: "開關狀態或送出的內容已變動，請重新核對。",
  uncertain: "無法確認結果，請先核對開關和公開紀錄。",
  unavailable: "無法核對開關，未送出變更。",
};

// Match the API: a proof incident takes precedence. An unreadable admin
// switch can leave the effective category unknown even during a known stop.
function effective(s: Switches, compact = false): Html {
  const setting = pauseReasonFromSetting(s.setting);
  if (setting === undefined) return html`${SETTING_INVALID}`;
  if (s.admin === null && setting !== "proof_untrusted") return setting === null ? html`讀不到` : html`停止，無法確認停止原因`;
  const reason = setting === "proof_untrusted" ? setting : s.admin?.pauseReason ?? setting;
  return compact && reason ? html`${PAUSE_LABELS[reason]}` : stateOf(reason);
}

/** Only management pages receive this warning. */
export function cardWarning(s: Switches): Html {
  const status = cardProofsOf(s);
  if (status === "taken") return html``;
  return html`<div class="switch-alert" role="status">
<div><strong>${STATUS[status]}</strong>
${status === "stopped" ? effective(s, true) : html``}
${s.admin === null ? html`<span>${UNREADABLE}</span>` : html``}</div>
<a href="/admin/card-proofs">查看開關與公開紀錄</a>
</div>`;
}

function publicRecord(host: string): Html {
  const url = host === ADMIN_HOSTS.production ? "https://data.iamreal.tw/card-proof-pauses.jsonl"
    : host === ADMIN_HOSTS.test ? "https://test-data.iamreal.tw/card-proof-pauses.jsonl" : null;
  return url === null ? html`` : html`<a class="next" href="${url}" rel="noreferrer">查看公開紀錄</a>`;
}

const settingState = (setting: PauseReason | null | undefined): Html => setting === undefined ? html`${SETTING_INVALID}` : stateOf(setting);

function switchForm(turn: Turn, admin: CardProofsSwitchState): Html {
  const { path, name } = ACTIONS[turn];
  const button = turn === "change_reason" ? SWITCH_SECONDARY : SWITCH_PRIMARY;
  return html`<section class="panel" id="${path}" tabindex="-1">
<h2>${name}</h2>
${turn === "change_reason" ? html`<p>更改原因期間會維持停止收過卡。</p>` : html``}
<form method="post" action="/admin/card-proofs/${path}">
${turn === "resume" ? html`` : pauseReasonField(admin.pauseReason)}
${publicReasonField}
<button data-slot="button" class="${button}" type="submit">核對${name}</button>
</form>
</section>`;
}

export function cardProofsPage(frame: Frame, s: Switches, issue?: keyof typeof WARNINGS): Promise<string> {
  const setting = pauseReasonFromSetting(s.setting);
  const admin = s.admin;
  return layout("過卡", frame, html`<div class="head" id="status" tabindex="-1">
<h1>${STATUS[frame.cardProofs]}</h1>
${issue ? html`<p class="said" role="alert">${WARNINGS[issue]}</p>` : html``}
<p class="due">${readTime(frame)}</p>
</div>
<div class="operation-layout switches">
<div class="operation-stack">
<section class="panel">
<h2>兩個開關</h2>
<table class="device">
<tr><th>管理後台的開關</th><td>${admin ? stateOf(admin.pauseReason) : html`讀不到`}</td></tr>
<tr><th>Cloudflare 設定值</th><td>${settingState(setting)} <code>CARD_PROOFS_PAUSED</code></td></tr>
<tr><th>實際狀態</th><td>${effective(s)}</td></tr>
</table>
${admin?.paused ? html`<p class="switch-reason">${whyStopped({ admin, setting: undefined })}</p>` : html``}
${setting ? html`<p class="said">${OTHER_STOP}</p>` : html``}
<p>任一開關停止，就會停止收過卡。</p>
<p class="due">管理後台只能改自己的開關。Cloudflare 的設定值要在儀表板修改，部署時會套用 <code>wrangler.jsonc</code> 的值。</p>
<form class="operation-actions" method="get" action="/admin/card-proofs"><button data-slot="button" class="${SWITCH_SECONDARY}" type="submit">${CHECK}</button></form>
</section>
<section class="panel">
<h2>公開紀錄</h2>
<p>每一次從管理後台停止、恢復或更改停止原因，資料網域的 <code>${PAUSES_KEY}</code> 都會多一行，記下時間（UTC）、動作和理由。更改停止原因時，也會記下是維護者操作，以及改前、改後的原因。從設定值停止不寫這個檔。</p>
${publicRecord(frame.host)}
</section>
</div>
${!admin || issue ? html`` : html`<div class="operation-stack">
${admin.paused ? html`${switchForm("change_reason", admin)}${switchForm("resume", admin)}` : switchForm("pause", admin)}
</div>`}
</div>`);
}

interface SwitchChange {
  readonly turn: Turn;
  readonly pauseReason: PauseReason;
  readonly reason: string;
}

export function confirmSwitchPage(frame: Frame, s: Switches & { admin: CardProofsSwitchState }, change: SwitchChange, digest: string): Promise<string> {
  const { turn, pauseReason, reason } = change;
  const { path, name } = ACTIONS[turn];
  const setting = pauseReasonFromSetting(s.setting);
  const next = turn === "resume" ? null : pauseReason;
  const after = effective({ ...s, admin: { paused: next !== null, pauseReason: next, reason } });
  return layout(name, frame, html`<section class="switch-check">
<h1>確認${name}</h1>
<table class="device">
<tr><th>管理後台的開關</th><td>${stateOf(s.admin.pauseReason)} → ${stateOf(next)}</td></tr>
<tr><th>Cloudflare 設定值</th><td>${settingState(setting)}</td></tr>
<tr><th>變更後的實際狀態</th><td>${after}</td></tr>
</table>
${setting ? html`<p class="said">${OTHER_STOP}</p>` : html``}
<h2>公開理由</h2>
<p class="switch-reason">${reason}</p>
<p>這段理由會公開，無法從管理後台刪除或修改。</p>
<p>公開紀錄包含時間、動作和理由。更改停止原因時，還會記錄操作者的角色（維護者）和變更前後的停止原因。</p>
<p class="due">送出後若沒有收到結果，請先核對開關和公開紀錄。</p>
<form method="post" action="/admin/card-proofs/${path}">
<input type="hidden" name="pause_reason" value="${pauseReason}">
<input type="hidden" name="reason" value="${reason}">
<input type="hidden" name="confirm" value="${digest}">
<a class="${SWITCH_SECONDARY}" href="/admin/card-proofs#${path}" autofocus>取消</a>
<button data-slot="button" class="${SWITCH_PRIMARY}" type="submit">確認${name}</button>
</form>
${publicRecord(frame.host)}
</section>`);
}
