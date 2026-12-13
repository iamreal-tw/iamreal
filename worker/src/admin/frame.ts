// The frame every page of the admin is in (#931, "外框和樣式"): the sidebar,
// which opens above the page in a narrow window (style.ts), and the page's
// own content beside it. The sidebar says which of its items the page is
// under, how many feedback are new, and that card proofs are stopped while
// they are, so that a maintainer sees both on every page.
//
// This file holds no code of the Worker's runtime and reads no binding: what
// the sidebar says is handed to it (index.ts, `frameOf`).
import type { ReviewCounts } from "../studio-listing.ts";
import { type Html, html } from "../pages/html.ts";
import { taiwanTimeWithZone } from "./time.ts";

/** An item of the sidebar that a page of the admin may be under. */
export type Section = "overview" | "accounts" | "redactions" | "feedback" | "faces" | "arrange" | "card-proofs" | "display-stops" | "patrol" | "review";

/** Whether card proofs are taken, as far as it could be read. */
export type CardProofs = "taken" | "stopped" | "unknown";

/** What the frame of one page says. */
export interface Frame {
  /** The admin's domain. */
  readonly host: string;
  /** The item the page is under, null for none. */
  readonly section: Exclude<Section, "review"> | null;
  /** How many feedback are new, null if it could not be read. */
  readonly newFeedback: number | null;
  readonly cardProofs: CardProofs;
  readonly reviewCounts?: (ReviewCounts & { readonly receivedAt: string }) | null;
}

interface StudioReviewFrame {
  readonly host: string;
  readonly site: string;
  readonly section: "review";
}

/** The item a path of the admin is under: a path that is no route too, by where it would be. */
export function sectionOf(pathname: string): Frame["section"] {
  if (pathname === "/admin/") return "overview";
  const first = pathname.startsWith("/admin/") ? pathname.split("/")[2]! : "";
  if (first === "patrol" || first === "accounts" || first === "redactions") return first;
  return first === "feedback" ? "feedback" : first === "faces" ? "faces" : first === "face-settings" ? "arrange" : first === "card-proofs" ? "card-proofs" : first === "display-stops" ? "display-stops" : null;
}

/**
 * The designers' studio of each admin's site (ADR-0043, "審核頁"): where its
 * review pages are, on the studio's own domain and behind an Access
 * application of their own. The admin only links there: the back end asks
 * the studio for nothing.
 */
const ENVIRONMENTS = [
  { site: "iamreal.tw", admin: "admin.iamreal.tw", studio: "studio.iamreal.tw" },
  { site: "test.iamreal.tw", admin: "test-admin.iamreal.tw", studio: "test-studio.iamreal.tw" },
] as const;

/** The address of the review pages of the admin at `host`, or null: a domain that is neither site's has none. */
export function reviewAddress(host: string, reviewDestination: "" | "works" = ""): string | null {
  // A name no other module has, so that the bundle keeps it: the check of a deploy build reads the address as the code writes it (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES`).
  const reviewStudioHost = ENVIRONMENTS.find(({ admin }) => admin === host)?.studio;
  return reviewStudioHost === undefined ? null : `https://${reviewStudioHost}/admin/${reviewDestination}`;
}

export const NO_REVIEW_COUNTS = "還沒有數字";

export function receivedReviewTime(receivedAt: string): Html {
  return html`<time datetime="${receivedAt}">收到時間 ${taiwanTimeWithZone(receivedAt)}</time>`;
}

/** The sidebar: grouped by task, each with the number or the state it has. */
function sidebar(frame: Frame | StudioReviewFrame): Html {
  const item = (section: Section, href: string, name: string, says: Html = html``): Html => html`<li><a href="${href}"${href.startsWith("/") ? html`` : html` rel="noreferrer"`}${section === frame.section ? html` aria-current="true"` : html``}>${name}${says}</a></li>`;
  const unknown = html` <span class="badge unknown">讀不到</span>`;
  const reviewing = frame.section === "review";
  const environment = ENVIRONMENTS.find(({ site, admin }) => reviewing ? site === frame.site : admin === frame.host);
  const adminHost = environment?.admin;
  const adminLink = (adminSectionPath: string): string | null => reviewing ? (adminHost === undefined ? null : `https://${adminHost}${adminSectionPath}`) : adminSectionPath;
  const adminItem = (section: Section, path: string, name: string, says?: Html): Html => {
    const href = adminLink(path);
    return href === null ? html`` : item(section, href, name, says);
  };
  const review = reviewing ? "/admin/" : reviewAddress(frame.host);
  const counts = reviewing ? null : frame.reviewCounts;
  const reviewBadge = reviewing ? html`` : counts == null
    ? html` <span class="badge unknown">${NO_REVIEW_COUNTS}</span>`
    : html` <span class="badge">${counts.works + counts.registrations}</span>
${receivedReviewTime(counts.receivedAt)}`;
  const newFeedback = reviewing ? html`` : frame.newFeedback === null ? unknown : frame.newFeedback === 0 ? html`` : html` <span class="badge">${frame.newFeedback}<span class="unseen"> 份新的</span></span>`;
  const cardProofs = reviewing || frame.cardProofs === "taken" ? html`` : frame.cardProofs === "unknown" ? unknown : html` <span class="badge">停止中</span>`;
  const label = environment === undefined ? html`` : html`<span class="environment">${environment.site === "iamreal.tw" ? "正式" : "測試"}</span>`;
  return html`<nav class="side" aria-label="管理後台">
<div class="place"><div>管理後台 ${label}<span class="host">${frame.host}</span></div>
${reviewing || frame.cardProofs === "taken" ? html`` : html`<a class="quick" href="/admin/card-proofs">過卡${cardProofs}</a>`}
<label class="menu"><input type="checkbox" aria-controls="sections">選單</label></div>
<div id="sections">
<ul>${adminItem("overview", "/admin/", "總覽")}</ul>
<h2>日常處理</h2>
<ul>
${adminItem("feedback", "/admin/feedback", "回饋", newFeedback)}
${adminItem("accounts", "/admin/accounts", "帳號顯示管理")}
</ul>
<h2>卡面管理</h2>
<ul>
${adminItem("faces", "/admin/faces", "卡面")}
${adminItem("arrange", "/admin/face-settings", "分類和排列")}
${adminItem("patrol", "/admin/patrol", "作品巡查")}
</ul>
${review === null ? html`` : html`<h2>設計師管理</h2><ul>${item("review", review, "審核", reviewBadge)}</ul>`}
<h2>系統管理</h2>
<ul>
${adminItem("card-proofs", "/admin/card-proofs", "過卡", cardProofs)}
${adminItem("display-stops", "/admin/display-stops", "停止顯示")}
${adminItem("redactions", "/admin/redactions", "遮蔽帳號名稱")}
</ul>
</div>
</nav>`;
}

/** A page of the admin: the sidebar and `body`. */
export function layout(title: string, frame: Frame | StudioReviewFrame, body: Html, resources: Html = html``): string {
  return html`<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · ${frame.host}</title>
<link rel="stylesheet" href="/admin/admin.css">
${resources}
</head>
<body>
${sidebar(frame)}
<main>
${body}
</main>
</body>
</html>
`.text;
}
