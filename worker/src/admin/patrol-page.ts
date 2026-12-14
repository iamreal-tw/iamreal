// The patrol page (#1551): the cases beside the one chosen, as the feedback
// workspace has them, drawn here with no script. A case is a concern about
// the public version of a work that is listed now; what is shown of it is
// what the patrol recorded (the parts, when) and what the public list says
// (the picture, the names, when it was listed), and no reason of a model.
// The feedback that mention the face are read from the feedback, at the
// feedback's own place and for as long as they are kept, and linked to; none
// of their words are written into the patrol's file.
import { type Html, html } from "../pages/html.ts";
import type { Resolution, patrolQueue } from "./face-patrol.ts";
import { type Frame, layout } from "./frame.tsx";
import { taiwanTimeWithZone } from "./time.ts";

type Case = Awaited<ReturnType<typeof patrolQueue>>[number];
const fields = { image: "圖檔", name: "作品名稱", series: "系列名稱", terms: "請確認這次上架的授權是否涵蓋巡查。" };
const results = { dismissed: "無須處理", handled: "已處理" };
const time = (ms: number) => taiwanTimeWithZone(new Date(ms).toISOString());

/** The address of a case on the page, its details in sight. */
export const caseAddress = (code: string, reportBefore: string | null = null): string =>
  `/admin/patrol?case=${code}${reportBefore === null ? "" : `&report-before=${reportBefore}`}#patrol-case`;
/** The list, at the row of a case. */
const listAddress = (code: string): string => `/admin/patrol#case-${code}`;
/** A face's details in the admin. */
export const faceDetailsAddress = (code: string): string => `/admin/faces#face-${code}`;

const parts = (c: Case) => c.parts.map(part => html`<span class="state${c.result ? "" : " state-pending"}">${fields[part]}</span>`);

function row(c: Case, selected: string | null) {
  return html`<li id="case-${c.code}"><a class="row" href="${caseAddress(c.code)}"${c.code === selected ? html` aria-current="page"` : html``}>
<span class="state${c.result ? "" : " state-pending"}">${c.result ? results[c.result] : "待處理"}</span>
<span class="opening">${c.name} <span class="marks">${c.code}</span></span>
<span class="facts">${c.parts.map(p => fields[p]).join("、")}・保存期限　${time(c.expires)}</span>
</a></li>`;
}

/**
 * The feedback that mention the face, as the route read them: each one's address and words, and where an older batch starts.
 * Null when they could not be read; undefined on a Worker of no public site, where no report links a face.
 */
export type Reports = { readonly matches: readonly { readonly href: string; readonly label: string }[]; readonly before: string | null } | null | undefined;

function reports(c: Case, related: Reports, reportBefore: string | null) {
  if (related === undefined) return html``;
  return html`<section class="panel" id="patrol-reports">
<h3>相關回饋</h3>
${related === null ? html`<p class="none">暫時讀不到相關回饋。 <a href="${caseAddress(c.code, reportBefore)}">再試一次</a></p>`
  : related.matches.length === 0 ? html`<p class="none">這一批沒有提到這張卡面的回饋。</p>`
  : html`<ul>${related.matches.map(m => html`<li><a href="${m.href}">${m.label}</a></li>`)}</ul>`}
${related?.before ? html`<p><a href="${caseAddress(c.code, related.before)}">查較早收到的回饋</a></p>` : html``}
</section>`;
}

function detail(c: Case, r: Reports, reportBefore: string | null) {
  const image = `/admin/patrol/image?code=${c.code}&version=${c.version}`;
  return html`<a class="back" href="${listAddress(c.code)}">回到作品巡查</a>
<h2 id="patrol-case-title">${c.name} <span class="marks">${c.code}</span></h2>
<p>疑慮部位　${parts(c)}</p>
<p class="due">目前上架的版本　${taiwanTimeWithZone(c.since)}</p>
${c.series === null ? html`` : html`<p>系列名稱　${c.series}</p>`}
<p class="due">建立時間　${time(c.created)}　保存期限　${time(c.expires)}</p>
<p class="patrol-picture"><a href="${image}"><img src="${image}" alt="查看原圖"></a></p>
<p><a href="${faceDetailsAddress(c.code)}">卡面詳情</a></p>
${c.result ? html`<p>查核結果　<strong>${results[c.result]}</strong></p>` : html`<form method="post" action="/admin/patrol" class="decide">
<input type="hidden" name="code" value="${c.code}">
<input type="hidden" name="version" value="${c.version}">
<button name="result" value="dismissed">${results.dismissed}</button>
<button name="result" value="handled">${results.handled}</button>
</form>
<p class="due">要停止提供或禁止使用，請從卡面詳情操作。</p>`}
${reports(c, r, reportBefore)}`;
}

/** What the page shows: the cases, or null if they could not be read, and the one chosen. */
export interface PatrolShown {
  readonly cases: readonly Case[] | null;
  /** The code of the case chosen (`?case=`), or null. */
  readonly selected: string | null;
  readonly reports: Reports;
  readonly reportBefore: string | null;
}

export function patrolPage(frame: Frame, { cases, selected, reports: r, reportBefore }: PatrolShown) {
  const pending = cases?.filter(c => !c.result) ?? [];
  const resolved = cases?.filter(c => c.result) ?? [];
  const chosen = cases?.find(c => c.code === selected);
  let right: Html;
  if (selected === null) right = html`<p class="none">選擇一筆巡查案件查看內容。</p>`;
  else if (chosen === undefined) {
    right = html`<a class="back" href="/admin/patrol">回到作品巡查</a>
<p role="alert">${cases === null ? "暫時無法讀取巡查清單。" : "找不到這筆巡查案件，可能已到期，或作品已換版、下架。"}</p>`;
  } else right = detail(chosen, r, reportBefore);
  return layout("作品巡查", frame, html`<div id="patrol"${selected === null ? html`` : html` class="reading"`}>
<section id="patrol-list" aria-labelledby="patrol-title">
<h1 id="patrol-title">作品巡查</h1>
<p>請核對目前上架的圖文。記錄查核結果不會讓作品下架。</p>
${frame.patrol.enabled ? html`` : html`<p class="said">巡查未啟用，目前不會列出新的疑慮。</p>`}
${cases === null ? html`<p role="alert">暫時無法讀取巡查清單。 <a href="/admin/patrol${selected === null ? "" : `?case=${selected}`}">再試一次</a></p>` : html`
<h2>待處理</h2>
${pending.length ? html`<ol class="rows">${pending.map(c => row(c, selected))}</ol>` : html`<p class="none">目前沒有待處理的疑慮。</p>`}
<h2>查核結果</h2>
${resolved.length ? html`<ol class="rows">${resolved.map(c => row(c, selected))}</ol>` : html`<p class="none">目前沒有查核結果。</p>`}`}
</section>
<section id="patrol-case" tabindex="-1" aria-label="巡查案件">
${right}
</section>
</div>`);
}

const stale: Record<Exclude<Resolution, "saved">, string> = {
  closed: "這筆巡查案件已結案，沒有記錄這次的查核結果。",
  changed: "作品已換版或下架，這筆巡查案件不再適用，沒有記錄查核結果。",
  expired: "這筆巡查案件已到期，沒有記錄查核結果。",
};

/** Why a decision was not recorded, with the way back: to the case if it was closed, which is still there, or else to the list. */
export function staleCasePage(frame: Frame, why: Exclude<Resolution, "saved">, code: string) {
  return layout("作品巡查", frame, html`<h1>作品巡查</h1>
<p role="alert">${stale[why]}</p>
<a class="back" href="${why === "closed" ? caseAddress(code) : "/admin/patrol"}">回到作品巡查</a>`);
}
