// The review pages: their words are design/copy/studio.md's ("審核頁"), line
// for line (test/copy.test.ts). Every value a designer typed goes through
// `html` (worker/src/pages/html.ts), which escapes it, and is shown as text:
// the link a designer gave is never a link here. Only the two account lists load a local script (../headers.ts).
import { layout, REVIEW_LISTS, type ReviewDestination } from "../../../worker/src/admin/frame.tsx";
import { Html, html } from "../../../worker/src/pages/html.ts";
import type { Listing, PendingConfirmation } from "../account.ts";
import { DECISION_COPY } from "./decisions.ts";
import { GUIDELINES_LINK } from "../pages.ts";
import type { StudioSetting } from "../setting.ts";

const TAIWAN_MS = 8 * 60 * 60 * 1000;

/** A time as the pages write it: Taiwan's (UTC+8, no summer time), to the minute. */
export const minuteOf = (time: number): string => new Date(time + TAIWAN_MS).toISOString().slice(0, 16).replace("T", " ");

/** What a page of 沒有改動 says (design/copy/studio.md, "審核頁：沒有改動"). */
export const REVIEW_PROBLEMS = {
  registration_changed: "這筆申請已處理、代碼已更換或過期，或 Threads 帳號已由另一個設計師帳號確認。請回到清單重新查看。",
  registration_not_mailed: "Threads 帳號已確認，但通知信沒有寄出。",
  change_unavailable: "設計師後台目前無法確認新帳號是否已寫入公開清單。設計師可在後台重試同一個 Threads 帳號。",
  change_no_proof: "新帳號沒有有效的島民證明，本次更換未完成。",
  not_listed: "設計師帳號資料已變更，或帳號已不在清單中。",
  not_confirmed: "請先勾選「確定停用這個帳號」。",
  not_in_review: "這件作品已經不在待審的清單裡。",
  changed: "打開這件作品的頁面之後，作品有了變動。請回到清單重新查看。",
  withdrawn: "設計師已經撤回這件作品",
  return_not_mailed: "作品已經退回，但通知信沒有寄出。設計師登入後，可以在作品的頁面讀到理由。",
  not_approved: "這件作品已經不在「已通過審核、待核對的作品」的清單裡。",
  not_answered: "作品已通過審核，但目前無法確認是否已上架。請回到清單查詢上架結果。",
  list_not_mailed: "作品已經上架，但通知信沒有寄出。設計師登入後，可以在作品的頁面看到可以分享的連結。",
  threads_missing: "作品已通過審核。設計師的 Threads 帳號確認後，就可以上架。",
  not_kept: "作品已經上架，但設計師的帳號在上架的同時停用了，所以設計師後台沒有這件作品的紀錄，也沒有寄信。要下架這張卡面，請到管理後台。",
  close_unconfirmed: "帳號沒有停用，請再試一次。",
} as const;
export type ReviewProblem = keyof typeof REVIEW_PROBLEMS;

/** The review pages' lists, each the first page of its kind. */
export type ReviewList = `/admin/${ReviewDestination}`;

export type ReviewSite = Pick<StudioSetting, "host" | "site">;

/** The shared admin frame, with links among the studio's review pages. */
export function page(site: ReviewSite, title: string, body: Html, current: ReviewList, interactive = false): Promise<string> {
  const reviewDestination = current.slice("/admin/".length) as ReviewDestination;
  const link = (href: ReviewList, name: string): Html =>
    html`<a href="${href}"${href === current ? html` aria-current="true"` : html``}>${name}</a>`;
  return layout(title, { host: site.host, site: site.site, section: "review", reviewDestination }, html`<div class="review">
<nav class="review-lists" aria-label="審核">
${REVIEW_LISTS.map(({ destination, name }) => link(`/admin/${destination}`, name))}
${GUIDELINES_LINK}
</nav>
<h1>${title}</h1>
${body}
</div>`, interactive ? html`<script defer src="/admin/review.js"></script>` : html``);
}

export function unreadListPage(site: ReviewSite, list: Exclude<ReviewList, "/admin/works">): Promise<string> {
  return page(site, list === "/admin/designers" ? "設計師" : "待確認的 Threads 帳號",
    html`<p class="problem" role="alert">${DECISION_COPY.unread}</p><a href="${list}">${DECISION_COPY.retry}</a>`, list);
}

/** The dialog repeats the exact row under review. Only disabling requires the checkbox. */
function decisionDialog(disable: boolean): Html {
  return html`<dialog id="decision" aria-labelledby="decision-title">
<h2 id="decision-title"></h2>
<div class="facts"></div>
<form method="dialog">
${disable ? html`<p><strong>停用後無法恢復。</strong></p>
<p>設計師後台會刪除 Email、Threads 帳號資料、設計師編號、登入狀態、所有作品和授權資料。</p>
<p>設計師後台的停用紀錄只保留 Email 的雜湊和停用時間。同一個 Email 無法再登入或註冊。</p>
<p>這個帳號上架的卡面都會停止提供，其他持卡人不能再選用。已下架或被禁止使用的卡面維持原狀，其他卡面在已經選用的島民證明上照常顯示。公開的卡面清單仍會保留設計師編號和歷次署名。</p>
<label class="check"><input type="checkbox" name="confirm" value="yes" required> 確定停用這個帳號</label>` : html`<p>請核對傳送私訊的 Threads 帳號和訊息中的代碼。</p>`}
<div class="decision-actions"><button class="quiet" type="button" autofocus>取消</button>
<button type="submit"></button></div>
</form>
<p role="status"></p>
</dialog>`;
}

export function designersPage(site: ReviewSite, accounts: Listing): Promise<string> {
  return page(site, "設計師", html`<div id="review-list">
<p>${accounts.accounts.length === 0 ? "現在沒有設計師帳號。" : `設計師帳號：${accounts.accounts.length} 個。`}已停用的帳號：${accounts.disabled} 個。</p>
<ul class="decisions">
${accounts.accounts.map(a => html`<li>
<div class="facts"><h2>${a.email}</h2>
<p>Threads 帳號：${a.threads === null ? "尚未確認" : `@${a.threads}`}</p>
<p>設計師編號：${a.designer}</p></div>
<form method="post" action="/admin/designers/disable">
<input type="hidden" name="email" value="${a.email}">
<input type="hidden" name="designer" value="${a.designer}">
<input type="hidden" name="threads" value="${a.threads ?? ""}">
<button type="button" class="quiet" data-decision="disable">停用</button>
</form></li>`)}
</ul></div>${decisionDialog(true)}`, "/admin/designers", true);
}

export function registrationsPage(site: ReviewSite, registrations: readonly PendingConfirmation[]): Promise<string> {
  return page(site, "待確認的 Threads 帳號", html`<div id="review-list">
${registrations.length === 0 ? html`<p>目前沒有待確認的 Threads 帳號。</p>` : html`<p>請核對傳送私訊的 Threads 帳號和訊息中的代碼。申請時間是台灣時間。</p>`}
<ul class="decisions">
${registrations.map(({ designer, threads, code, requested, previous }) => html`<li>
<div class="facts"><div><p class="note">${previous === null ? "首次確認（含註冊）" : "更換 Threads 帳號"}</p>
<h2>@${threads}</h2>
${previous === null ? html`` : html`<p>原帳號：@${previous}</p>`}</div>
<p>代碼：<strong>${code}</strong></p>
<p>申請時間：${minuteOf(requested)}</p></div>
<form method="post">
<input type="hidden" name="designer" value="${designer}">
<input type="hidden" name="threads" value="${threads}">
<input type="hidden" name="code" value="${code}">
<input type="hidden" name="requested" value="${requested}">
<button type="button" data-decision="${previous === null ? "register" : "change"}" data-action="/admin/registrations/confirm">確認</button>
<button type="button" class="quiet" data-decision="reject" data-action="/admin/registrations/reject">拒絕</button>
</form></li>`)}
</ul></div>${decisionDialog(false)}`, "/admin/registrations", true);
}

/** The page that says what was not changed, or what went wrong after it was, with the way back to `back`. */
export function reviewProblemPage(site: ReviewSite, problem: ReviewProblem, back: ReviewList, href: string = back): Promise<string> {
  return page(site, problem === "change_unavailable" ? "更換結果尚未確認" : problem === "not_answered" ? "上架結果尚未確認" : problem === "list_not_mailed" || problem === "not_kept" || problem === "return_not_mailed" || problem === "registration_not_mailed" ? "通知信沒有寄出" : "沒有改動", html`<p class="problem" role="alert">${REVIEW_PROBLEMS[problem]}</p>
<p><a href="${href}">回到清單</a></p>`, back);
}
