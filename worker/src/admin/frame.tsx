// The frame every page of the admin is in (#931, "外框和樣式"): the sidebar,
// which opens above the page in a narrow window (style.ts), and the page's
// own content beside it. Management pages show the same task counts and
// effective card proof status. Studio pages only link to management.
//
// This file holds no code of the Worker's runtime and reads no binding: what
// the sidebar says is handed to it (index.ts, `frameOf`). The sidebar is the
// shared components' (design/ui: shadcn/ui's sidebar layout and Badge),
// written on the server; its menu on a phone opens by CSS (style.ts).
import { Badge } from "iamreal-ui/badge.tsx";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "iamreal-ui/sidebar.tsx";
import type { ReactNode } from "react";
import type { ReviewCounts } from "../studio-listing.ts";
import { type Html, html } from "../pages/html.ts";
import { fromReact } from "../pages/react.ts";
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
  readonly pendingFeedback: number | null;
  readonly patrol: { readonly enabled: boolean; readonly pending: number | null };
  readonly readAt: string;
  readonly cardProofs: CardProofs;
  readonly cardWarning?: Html;
  /** No report yet is undefined. Failure to read one is null. */
  readonly reviewCounts?: (ReviewCounts & { readonly receivedAt: string }) | null;
}

export const REVIEW_LISTS = [
  { destination: "works", name: "待審的作品" },
  { destination: "designers", name: "設計師" },
  { destination: "registrations", name: "待確認的 Threads 帳號" },
] as const;
export type ReviewDestination = typeof REVIEW_LISTS[number]["destination"];

interface StudioReviewFrame {
  readonly host: string;
  readonly site: string;
  readonly section: "review";
  readonly reviewDestination?: ReviewDestination;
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
export function reviewAddress(host: string, reviewDestination: "" | ReviewDestination = ""): string | null {
  // A name no other module has, so that the bundle keeps it: the check of a deploy build reads the address as the code writes it (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES`).
  const reviewStudioHost = ENVIRONMENTS.find(({ admin }) => admin === host)?.studio;
  return reviewStudioHost === undefined ? null : `https://${reviewStudioHost}/admin/${reviewDestination}`;
}

export function reviewCount(frame: Frame, kind: keyof ReviewCounts): number | string {
  return frame.reviewCounts === undefined ? "尚未收到件數" : frame.reviewCounts === null ? "讀不到" : frame.reviewCounts[kind];
}

export function readTime(frame: Frame): Html {
  return html`<time datetime="${frame.readAt}">讀取時間 ${taiwanTimeWithZone(frame.readAt)}</time>`;
}

export function receivedReviewTime(receivedAt: string): Html {
  return html`<time datetime="${receivedAt}">收到時間 ${taiwanTimeWithZone(receivedAt)}</time>`;
}

type Item = { readonly key: Section | ReviewDestination | "task"; readonly href: string | null; readonly name: string; readonly says?: ReactNode };

/** A number or a state beside an item: raspberry red when there is something to do (design/DESIGN.md, 顏色), a grey frame when not. */
function Count({ value, alert = false }: { value: number | string | null; alert?: boolean }) {
  const loud = alert || (typeof value === "number" && value > 0);
  // As narrow as the counts were before the shared components: no frame, 6px either side.
  return <Badge variant={loud ? "default" : "secondary"} className={loud ? "rounded-md border-0 px-1.5 py-0" : "rounded-md border-0 bg-line px-1.5 py-0"}>{value ?? "讀不到"}</Badge>;
}

/** One group of the sidebar: its heading, if any, and its items; an item with no address is left out. */
function Group({ name, items, current }: { name?: string; items: readonly Item[]; current: string | null }) {
  return (
    <SidebarGroup className="px-3 py-0">
      {name === undefined ? null : <SidebarGroupLabel asChild className="mt-5 mb-1 h-auto px-2 font-normal text-muted-foreground"><h2>{name}</h2></SidebarGroupLabel>}
      <SidebarMenu className="gap-0">
        {items.filter((i) => i.href !== null).map(({ key, href, name, says }) => (
          <SidebarMenuItem key={href}>
            <SidebarMenuButton asChild isActive={key === current} className="h-auto min-h-[34px] max-narrow:min-h-(--min-target) flex-wrap justify-between gap-x-1 gap-y-0 px-2 py-0 text-foreground no-underline data-[active=true]:bg-foreground data-[active=true]:text-background hover:text-foreground data-[active=true]:hover:text-background">
              <a href={href!} rel={href!.startsWith("/") ? undefined : "noreferrer"} aria-current={key === current ? "true" : undefined}>{says === undefined || says === null ? name : <>{`${name} `}{says}</>}</a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

/** The sidebar: grouped by task, each with the number or the state it has. */
function Sidebar({ frame }: { frame: Frame | StudioReviewFrame }) {
  const reviewing = frame.section === "review";
  const current = reviewing ? frame.reviewDestination ?? "works" : frame.section;
  const environment = ENVIRONMENTS.find(({ site, admin }) => reviewing ? site === frame.site : admin === frame.host);
  const adminHost = environment?.admin;
  const adminLink = (adminSectionPath: string): string | null => reviewing ? (adminHost === undefined ? null : `https://${adminHost}${adminSectionPath}`) : adminSectionPath;
  const review = reviewing ? "/admin/" : reviewAddress(frame.host);
  const place = reviewing ? "設計師後台" : "管理後台";
  const managing = (f: Frame | StudioReviewFrame): f is Frame => f.section !== "review";
  const reviewTask = (kind: keyof ReviewCounts, name: string): Item[] =>
    managing(frame) ? [{ key: "task", href: reviewAddress(frame.host, kind), name, says: <Count value={reviewCount(frame, kind)} /> }] : [];
  const cardProofs = managing(frame) ? <Count value={{ taken: "照常", stopped: "停止中", unknown: "讀不到" }[frame.cardProofs]} alert={frame.cardProofs === "stopped"} /> : null;
  const patrol = managing(frame) ? <>{frame.patrol.enabled ? null : <><span className="hint">未啟用</span>{" "}</>}<Count value={frame.patrol.pending} /></> : null;
  return (
    <nav className="side" aria-label={place}>
      <div className="place"><div>{`${place} `}{environment === undefined ? null : <span className="environment">{environment.site === "iamreal.tw" ? "正式" : "測試"}</span>}<span className="host">{frame.host}</span></div>
        {!managing(frame) || frame.cardProofs === "taken" ? null : <a className="quick" href="/admin/card-proofs">過卡{cardProofs}</a>}
        <label className="menu"><input type="checkbox" aria-controls="sections" />選單</label></div>
      <div id="sections">
        <Group current={current} items={[{ key: "overview", href: adminLink("/admin/"), name: reviewing ? "返回管理後台" : "總覽" }]} />
        <Group name="日常處理" current={current} items={[
          { key: "feedback", href: adminLink("/admin/feedback"), name: "回饋" },
          ...(managing(frame) ? [
            { key: "task", href: "/admin/feedback?show=new", name: "新的回饋", says: <Count value={frame.newFeedback} /> },
            { key: "task", href: "/admin/feedback?show=pending", name: "待處理的回饋", says: <Count value={frame.pendingFeedback} /> },
          ] satisfies Item[] : []),
          { key: "accounts", href: adminLink("/admin/accounts"), name: "帳號顯示管理" },
        ]} />
        <Group name="卡面管理" current={current} items={[
          { key: "faces", href: adminLink("/admin/faces"), name: "卡面" },
          { key: "arrange", href: adminLink("/admin/face-settings"), name: "分類和排列" },
          { key: "patrol", href: adminLink("/admin/patrol"), name: "作品巡查", says: patrol },
        ]} />
        {review === null ? null : <>
          <Group name="設計師管理" current={current} items={reviewing
            ? REVIEW_LISTS.map(({ destination, name }) => ({ key: destination, href: `/admin/${destination}`, name }))
            : [{ key: "review", href: review, name: "審核" }, ...reviewTask("registrations", "待確認的 Threads 帳號"), ...reviewTask("works", "待審的作品")]} />
          {managing(frame) && frame.reviewCounts ? <ReceivedTime at={frame.reviewCounts.receivedAt} /> : null}
        </>}
        <Group name="系統管理" current={current} items={[
          { key: "card-proofs", href: adminLink("/admin/card-proofs"), name: "過卡", says: cardProofs },
          { key: "display-stops", href: adminLink("/admin/display-stops"), name: "停止顯示" },
          { key: "redactions", href: adminLink("/admin/redactions"), name: "遮蔽帳號名稱" },
        ]} />
        {managing(frame) ? <time dateTime={frame.readAt}>{`讀取時間 ${taiwanTimeWithZone(frame.readAt)}`}</time> : null}
      </div>
    </nav>
  );
}

function ReceivedTime({ at }: { at: string }) {
  return <time dateTime={at}>{`收到時間 ${taiwanTimeWithZone(at)}`}</time>;
}

/** A page of the admin: the sidebar and `body`. The sidebar is React, written on the server (../pages/react.ts): no script. */
export async function layout(title: string, frame: Frame | StudioReviewFrame, body: Html, resources: Html = html``): Promise<string> {
  const sidebar = await fromReact(<Sidebar frame={frame} />);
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
${sidebar}
<main>
${frame.section === "review" ? html`` : frame.cardWarning ?? html``}
${body}
</main>
</body>
</html>
`.text;
}
