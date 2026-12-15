// The review pages: their words are design/copy/studio.md's ("審核頁"), line
// for line (test/copy.test.ts). Every value a designer typed goes through
// `html` (worker/src/pages/html.ts), which escapes it, and is shown as text:
// the link a designer gave is never a link here. Only the two account lists
// load a local script (../headers.ts): React draws their rows (lists.tsx),
// on the server and again in the browser (review-ui/decisions.tsx), from the data
// the page carries.
import { createElement } from "react";
import { layout, REVIEW_LISTS, type ReviewDestination } from "../../../worker/src/admin/frame.tsx";
import { Html, html } from "../../../worker/src/pages/html.ts";
import { fromReact } from "../../../worker/src/pages/react.ts";
import type { Listing, PendingConfirmation } from "../account.ts";
import { DECISION_COPY, REVIEW_PROBLEMS, type ReviewProblem } from "./decisions.ts";
import { type ReviewData, ReviewList as ReviewListView, dataScript, entriesOf } from "./lists.tsx";
import { GUIDELINES_LINK } from "../pages.ts";
import type { StudioSetting } from "../setting.ts";

export { minuteOf, REVIEW_PROBLEMS, type ReviewProblem } from "./decisions.ts";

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

/**
 * A list a maintainer decides on: its rows, written on the server, and the
 * same rows as data for the script, which draws them again and opens the
 * dialog (review-ui/decisions.tsx). The data is what the rows show and send.
 */
async function decisionList(data: ReviewData): Promise<Html> {
  const rows = await fromReact(createElement(ReviewListView, { data, entries: entriesOf(data) }));
  return html`<div id="review-app">${rows}</div>
<script type="application/json" id="review-data">${new Html(dataScript(data))}</script>`;
}

export async function designersPage(site: ReviewSite, accounts: Listing): Promise<string> {
  const rows = accounts.accounts.map(({ email, threads, designer }) => ({ email, threads, designer }));
  return page(site, "設計師", await decisionList({ list: "designers", rows, disabled: accounts.disabled }), "/admin/designers", true);
}

export async function registrationsPage(site: ReviewSite, registrations: readonly PendingConfirmation[]): Promise<string> {
  const rows = registrations.map(({ designer, threads, code, requested, previous }) => ({ designer, threads, code, requested, previous }));
  return page(site, "待確認的 Threads 帳號", await decisionList({ list: "registrations", rows }), "/admin/registrations", true);
}

/** The page that says what was not changed, or what went wrong after it was, with the way back to `back`. */
export function reviewProblemPage(site: ReviewSite, problem: ReviewProblem, back: ReviewList, href: string = back): Promise<string> {
  return page(site, problem === "change_unavailable" ? "更換結果尚未確認" : problem === "not_answered" ? "上架結果尚未確認" : problem === "list_not_mailed" || problem === "not_kept" || problem === "return_not_mailed" || problem === "registration_not_mailed" ? "通知信沒有寄出" : "沒有改動", html`<p class="problem" role="alert">${REVIEW_PROBLEMS[problem]}</p>
<p><a href="${href}">回到清單</a></p>`, back);
}
