// The review pages: their words are design/copy/studio.md's ("審核頁"), line
// for line (test/copy.test.ts). Every value a designer typed goes through
// `html` (worker/src/pages/html.ts), which escapes it, and is shown as text:
// the link a designer gave is never a link here. No page has a script or an
// inline style (../headers.ts).
import { layout } from "../../../worker/src/admin/frame.ts";
import { Html, html } from "../../../worker/src/pages/html.ts";
import type { Listed, Listing, ThreadsConfirmation } from "../account.ts";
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
  not_listed: "這個帳號已經不在設計師的清單裡。",
  not_confirmed: "請先勾選「確定停用這個帳號」。",
  not_in_review: "這件作品已經不在待審的清單裡。",
  changed: "打開這件作品的頁面之後，作品有了變動。請回到清單重新查看。",
  withdrawn: "設計師已經撤回這件作品",
  return_not_mailed: "作品已經退回，但通知信沒有寄出。設計師登入後，可以在作品的頁面讀到理由。",
  not_approved: "這件作品已經不在「已通過、還沒上架的作品」的清單裡。",
  not_answered: "作品已通過，但島民證明的伺服器沒有回應或寫入失敗，所以還沒有上架。請回到清單，在「已通過、還沒上架的作品」按「上架」再試一次。",
  list_not_mailed: "作品已經上架，但通知信沒有寄出。設計師登入後，可以在作品的頁面看到可以分享的連結。",
  threads_missing: "作品已通過審核。設計師的 Threads 帳號確認後，就可以上架。",
  not_kept: "作品已經上架，但設計師的帳號在上架的同時停用了，所以設計師後台沒有這件作品的紀錄，也沒有寄信。要下架這張卡面，請到管理後台。",
} as const;
export type ReviewProblem = keyof typeof REVIEW_PROBLEMS;

/** The review pages' lists, each the first page of its kind. */
export type ReviewList = "/admin/works" | "/admin/designers" | "/admin/registrations";

export type ReviewSite = Pick<StudioSetting, "host" | "site">;

/** The shared admin frame, with links among the studio's review pages. */
export function page(site: ReviewSite, title: string, body: Html, current: ReviewList): string {
  const link = (href: ReviewList, name: string): Html =>
    html`<a href="${href}"${href === current ? html` aria-current="true"` : html``}>${name}</a>`;
  return layout(title, { host: site.host, site: site.site, section: "review" }, html`<div class="review">
<nav class="review-lists" aria-label="審核">
${link("/admin/works", "待審的作品")}
${link("/admin/designers", "設計師")}
${link("/admin/registrations", "待確認的 Threads 帳號")}
${GUIDELINES_LINK}
</nav>
<h1>${title}</h1>
${body}
</div>`);
}

export const collaborationStatus = (consented: boolean): string =>
  consented ? "合作邀請：已同意" : "合作邀請：未同意";

const account = (a: Listed): Html => html`<h2>${a.email}</h2>
<p>Threads 帳號：${a.threads === null ? "尚未確認" : `@${a.threads}`}</p>`;

/** The approved designers (`GET /admin/designers`). */
export function designersPage(site: ReviewSite, accounts: Listing): string {
  const items = accounts.accounts.map(
    (a) => html`<li>
${account(a)}
<p>設計師編號：${a.designer}</p>
<p>${collaborationStatus(a.collaborationConsent)}</p>
<form method="post" action="/admin/designers/disable">
<input type="hidden" name="email" value="${a.email}">
<label class="check"><input type="checkbox" name="confirm" value="yes" required> 確定停用這個帳號</label>
<button type="submit" class="quiet">停用</button>
</form>
</li>`,
  );
  return page(
    site,
    "設計師",
    html`<p>${accounts.accounts.length === 0 ? "現在沒有設計師帳號。" : `設計師帳號：${accounts.accounts.length} 個。`}已停用的帳號：${accounts.disabled} 個。</p>
<p class="note">停用之後，帳號的 Email、Threads 帳號、設計師編號，以及設計師後台裡的所有作品會刪除，只保留 Email 的雜湊和停用的時間：同一個 Email 無法登入，也無法再註冊。停用之後無法恢復。已經上架的卡面在公開的卡面清單中仍帶著這個設計師編號。</p>
${items.length === 0 ? html`` : html`<ul class="accounts">
${items}
</ul>`}`,
    "/admin/designers",
  );
}

export function registrationsPage(site: ReviewSite, registrations: readonly ThreadsConfirmation[]): string {
  return page(site, "待確認的 Threads 帳號", registrations.length === 0 ? html`<p>目前沒有待確認的 Threads 帳號。</p>` : html`
<p>請先核對私訊的 Threads 帳號和代碼，再按「確認」。申請時間是台灣時間。</p>
<ul class="accounts">
${registrations.map(({ designer, threads, code, requested }) => html`<li>
<h2>@${threads}</h2>
<p>代碼：${code}</p>
<p>申請時間：${minuteOf(requested)}</p>
<form method="post">
<input type="hidden" name="designer" value="${designer}">
<input type="hidden" name="threads" value="${threads}">
<input type="hidden" name="code" value="${code}">
<input type="hidden" name="requested" value="${requested}">
<button type="submit" formaction="/admin/registrations/confirm">確認</button>
<button type="submit" class="quiet" formaction="/admin/registrations/reject">拒絕</button>
</form>
</li>`)}
</ul>`, "/admin/registrations");
}

/** The page that says what was not changed, or what went wrong after it was, with the way back to `back`. */
export function reviewProblemPage(site: ReviewSite, problem: ReviewProblem, back: ReviewList, href: string = back): string {
  return page(site, problem === "change_unavailable" ? "更換結果尚未確認" : problem === "not_answered" ? "還沒有上架" : problem === "list_not_mailed" || problem === "not_kept" || problem === "return_not_mailed" || problem === "registration_not_mailed" ? "通知信沒有寄出" : "沒有改動", html`<p class="problem" role="alert">${REVIEW_PROBLEMS[problem]}</p>
<p><a href="${href}">回到清單</a></p>`, back);
}
