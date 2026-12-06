// The review pages: their words are design/copy/studio.md's ("審核頁"), line
// for line (test/copy.test.ts). Every value a designer typed goes through
// `html` (worker/src/pages/html.ts), which escapes it, and is shown as text:
// the link a designer gave is never a link here. No page has a script or an
// inline style (../headers.ts).
import { layout } from "../../../worker/src/admin/frame.ts";
import { Html, html } from "../../../worker/src/pages/html.ts";
import type { Listed, Listing } from "../account.ts";
import { GUIDELINES_LINK } from "../pages.ts";
import type { StudioSetting } from "../setting.ts";
import { PENDING_DAYS } from "../account-times.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const TAIWAN_MS = 8 * 60 * 60 * 1000;

/** A time as the pages write it: Taiwan's (UTC+8, no summer time), to the minute. */
export const minuteOf = (time: number): string => new Date(time + TAIWAN_MS).toISOString().slice(0, 16).replace("T", " ");

/** In how many days a sign-up made at `created` is deleted, at `now`: whole days, rounded up, never less than 1 while it is listed. */
export const daysLeft = (created: number, now: number): number => Math.max(1, Math.ceil((created + PENDING_DAYS * DAY_MS - now) / DAY_MS));

/** What a page of 沒有改動 says (design/copy/studio.md, "審核頁：沒有改動"). */
export const REVIEW_PROBLEMS = {
  not_pending: "這個註冊已經不在等待核准的清單裡。",
  not_listed: "這個帳號已經不在設計師的清單裡。",
  not_confirmed: "請先勾選「確定停用這個帳號」。",
  not_mailed: "帳號已經核准，但通知信沒有寄出。設計師登入後，畫面不再顯示「等待核准」。",
  not_in_review: "這件作品已經不在待審的清單裡。",
  changed: "打開這件作品的頁面之後，作品有了變動。請回到清單重新查看。",
  withdrawn: "設計師已經撤回這件作品",
  return_not_mailed: "作品已經退回，但通知信沒有寄出。設計師登入後，可以在作品的頁面讀到理由。",
  not_approved: "這件作品已經不在「已通過、還沒上架的作品」的清單裡。",
  not_answered: "作品已通過，但島民證明的伺服器沒有回應或寫入失敗，所以還沒有上架。請回到清單，在「已通過、還沒上架的作品」按「上架」再試一次。",
  list_not_mailed: "作品已經上架，但通知信沒有寄出。設計師登入後，可以在作品的頁面看到可以分享的連結。",
  not_kept: "作品已經上架，但設計師的帳號在上架的同時停用了，所以設計師後台沒有這件作品的紀錄，也沒有寄信。要下架這張卡面，請到管理後台。",
} as const;
export type ReviewProblem = keyof typeof REVIEW_PROBLEMS;

/** The review pages' lists, each the first page of its kind. */
export type ReviewList = "/admin/" | "/admin/works" | "/admin/designers";

export type ReviewSite = Pick<StudioSetting, "host" | "site">;

/** The shared admin frame, with links among the studio's review pages. */
export function page(site: ReviewSite, title: string, body: Html, current: ReviewList): string {
  const link = (href: ReviewList, name: string): Html =>
    html`<a href="${href}"${href === current ? html` aria-current="true"` : html``}>${name}</a>`;
  return layout(title, { host: site.host, site: site.site, section: "review" }, html`<div class="review">
<nav class="review-lists" aria-label="審核">
${link("/admin/", "待核准的註冊")}
${link("/admin/works", "待審的作品")}
${link("/admin/designers", "設計師")}
${GUIDELINES_LINK}
</nav>
<h1>${title}</h1>
${body}
</div>`);
}

/** An account as both lists show it: the email, then the name and the link, each as text. The list of designers adds the designer number (accounts.ts). */
const account = (a: Listed): Html => html`<h2>${a.email}</h2>
<p>署名：${a.name}</p>
<p>Threads 帳號或作品集的連結：${a.link}</p>`;

/** The sign-ups that wait (`GET /admin/`). */
export function signupsPage(site: ReviewSite, accounts: Listing, now: number): string {
  const items = accounts.pending.map(
    (a) => html`<li>
${account(a)}
<p class="note">${minuteOf(a.created)} 註冊，${daysLeft(a.created, now)} 天後刪除</p>
<form method="post" action="/admin/signups/approve">
<input type="hidden" name="email" value="${a.email}">
<button type="submit">核准</button>
</form>
<form method="post" action="/admin/signups/reject">
<input type="hidden" name="email" value="${a.email}">
<button type="submit" class="quiet">不核准</button>
</form>
</li>`,
  );
  return page(
    site,
    "待核准的註冊",
    html`<p>${accounts.pending.length === 0 ? "現在沒有等待核准的註冊。" : `${accounts.pending.length} 筆註冊等待核准。`}</p>
<p class="note">核准之後，設計師會收到一封信。不核准的註冊會直接刪除，不會寄信；沒有處理的註冊，在註冊 ${PENDING_DAYS} 天後自動刪除。</p>
${items.length === 0 ? html`` : html`<ul class="accounts">
${items}
</ul>`}`,
    "/admin/",
  );
}

/** The approved designers (`GET /admin/designers`). */
export function designersPage(site: ReviewSite, accounts: Listing): string {
  const items = accounts.approved.map(
    (a) => html`<li>
${account(a)}
<p>設計師編號：${a.designer}</p>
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
    html`<p>${accounts.approved.length === 0 ? "現在沒有已核准的設計師。" : `已核准的設計師：${accounts.approved.length} 位。`}已停用的帳號：${accounts.disabled} 個。</p>
<p class="note">停用之後，帳號的 Email、署名、連結、設計師編號，以及設計師後台裡的所有作品會刪除，只保留 Email 的雜湊和停用的時間：同一個 Email 無法登入，也無法再註冊。停用之後無法恢復。已經上架的卡面在公開的卡面清單中仍帶著這個設計師編號。</p>
${items.length === 0 ? html`` : html`<ul class="accounts">
${items}
</ul>`}`,
    "/admin/designers",
  );
}

/** The page that says what was not changed, or what went wrong after it was, with the way back to `back`. */
export function reviewProblemPage(site: ReviewSite, problem: ReviewProblem, back: ReviewList): string {
  return page(site, problem === "not_answered" ? "還沒有上架" : problem === "not_mailed" || problem === "list_not_mailed" || problem === "not_kept" || problem === "return_not_mailed" ? "通知信沒有寄出" : "沒有改動", html`<p class="problem" role="alert">${REVIEW_PROBLEMS[problem]}</p>
<p><a href="${back}">回到清單</a></p>`, back);
}
