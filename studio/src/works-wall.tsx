// The designer's home (`/`, design/copy/studio.md "設計師的作品" and
// "作品管理側欄"): the sidebar, the quota, the upload form and the wall of
// works with its filters. Written on the server with the three sites' shared
// components (design/ui): no script runs them. Each form is a native form,
// sent as it was before; the menu of a draft is a native popover.
import { Badge } from "iamreal-ui/badge.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";
import { CONFIRM_FORM, CONFIRM_POPOVER, Withdraw } from "./controls.tsx";
import { deskNavigation } from "./desk.tsx";
import { html } from "../../worker/src/pages/html.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import { THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from "../../worker/src/face-list.ts";
import type { Account, Listed } from "./account.ts";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";
import {
  FILTERS, type Filter, PHONE_NOTE, type WallStatus, type WorkProblem, filterOf, hasNewPictureForm, hasReturn, listingState,
  notYetListedCount, problemOf, returnedReason, wallAddress, wallQuery, wallState,
} from "./work-pages.ts";
import { UploadForm, nameOf } from "./work-editor.tsx";
import { WORKS_MOST, type Work, mayDelete } from "./work.ts";

/** The filters: each state there is, with how many works are in it; "all" always. */
function Filters({ works, byState, filter }: { works: readonly Work[]; byState: ReadonlyMap<Filter | "unknown", Work[]>; filter: Filter }) {
  return <nav aria-label="作品狀態" className="mb-6 flex flex-wrap gap-1.5 border-b border-line pb-3">
    {(Object.keys(FILTERS) as Filter[]).map(key => {
      const count = key === "all" ? works.length : byState.get(key)?.length ?? 0;
      if (!count && key !== filter && key !== "all") return null;
      const current = key === filter;
      return <a key={key} href={`${wallAddress(key)}#works`} aria-current={current ? "page" : undefined}
        className={cn("inline-flex min-h-8 max-narrow:min-h-(--min-target) items-center gap-2 rounded-md px-2.5 py-1 text-foreground no-underline hover:bg-accent hover:underline",
          current && "bg-foreground text-background hover:bg-foreground hover:text-background")}>
        {`${FILTERS[key]} `}
        <Badge variant="secondary" className={cn("rounded-md px-1.5 py-0 text-[13px] font-normal tabular-nums", current ? "bg-background text-foreground" : "bg-line")}>{String(count)}</Badge>
      </a>;
    })}
  </nav>;
}

/** A draft's or a returned work's menu: deleting it, only once its confirmation is pressed; cancelling goes back to the button. */
function WorkMenu({ work, filter }: { work: Work; filter: Filter }) {
  const menu = `menu-${work.id}`;
  return <div className="desk-menu desktop-only">
    <Button type="button" variant="outline" size="sm" popoverTarget={menu} aria-label={`${nameOf(work)}的作品選單`}>選單</Button>
    <div popover="" id={menu} role="group" aria-labelledby={`title-${menu}`}
      className={CONFIRM_POPOVER}>
      <h3 id={`title-${menu}`}>{nameOf(work)}</h3>
      <p>刪除之後無法恢復。</p>
      <form method="post" action={`/works/${work.id}/delete`} className={CONFIRM_FORM}>
        <input type="hidden" name="revision" value={work.revision} />
        <input type="hidden" name="state" value={filter} />
        <Button type="button" variant="outline" size="sm" popoverTarget={menu} popoverTargetAction="hide" autoFocus>取消</Button>
        <Button type="submit" size="sm" name="confirm" value="yes">確定刪除這件作品</Button>
      </form>
    </div>
  </div>;
}

/**
 * A work's thumbnail, as `html` writes it: React's prerender would put a
 * `<link rel="preload">` in the page for each image that is not lazy, and
 * the page loads the six first thumbnails as it did before, no more.
 */
const thumbnail = (work: Work, lazy: boolean) =>
  raw(html`<img src="/works/${work.id}/thumbnail.png" alt="" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}"${lazy ? html` loading="lazy"` : ""}>`);

/** The works: each a thumbnail and its name, its state, why it was returned, and what can be done with it. */
function Wall({ works, statuses, filter }: { works: readonly Work[]; statuses: ReadonlyMap<string, WallStatus>; filter: Filter }) {
  return <ul className="works">
    {works.map((work, index) => {
      return <li key={work.id}>
        <a id={`work-${work.id}`} href={`/works/${work.id}${work.listed ? wallQuery(filter) : ""}`}>
          {thumbnail(work, index >= 6)}
          <span>{nameOf(work)}</span>
        </a>
        <p className="note work-state">{listingState(work, statuses.get(work.id))}</p>
        {hasReturn(work) ? raw(returnedReason(work)) : null}
        {work.state === "in_review" ? <Withdraw work={work} /> : mayDelete(work) ? <WorkMenu work={work} filter={filter} /> : null}
      </li>;
    })}
  </ul>;
}

/** The approved designer's home (design/copy/studio.md, "設計師的作品"). */
export async function deskPage(
  setting: StudioSetting,
  account: Account | Listed,
  works: readonly Work[],
  problem: WorkProblem | null = null,
  statuses: ReadonlyMap<string, WallStatus> = new Map(),
  state: string | null = null,
  /** Whether the designer's public page shows a work (#1698), as the back end's order says; null if that was not read. */
  shown: boolean | null = null,
): Promise<string> {
  const filter = filterOf(state);
  const byState = new Map<Filter | "unknown", Work[]>();
  for (const work of works) {
    const key = wallState(work, statuses.get(work.id));
    byState.set(key, [...byState.get(key) ?? [], work]);
  }
  const visible = filter === "all" ? works : byState.get(filter) ?? [];
  const full = !hasNewPictureForm(works);
  const designer = byState.has("listed") && "designer" in account ? account.designer : undefined;
  // A page whose works are all stopped is not found: it is not linked to.
  const publicPage = designer && (shown ?? true) ? new URL(`designers/${designer}`, `https://${setting.site}/`).href : undefined;
  const body = await fromReact(<>
    {raw(PHONE_NOTE)}
    <div className="wall" id="works">
      <header>
        <h2>你的作品</h2>
        <p className="note" id="quota" tabIndex={-1}>{`還沒上架的作品：${notYetListedCount(works)} 件，最多 ${WORKS_MOST} 件。`}</p>
      </header>
      <div className="desktop-only">
        {raw(problemOf(setting, full ? "works" : problem))}
        {full ? null : <details id="work-upload" className="work-upload" open={works.length === 0 || !!problem}>
          <summary>上傳卡面</summary>
          <UploadForm full={full} batch fullProblem={problemOf(setting, "studio_full")} />
        </details>}
      </div>
      <div id="wall-works">
        {works.length || filter !== "all" ? <Filters works={works} byState={byState} filter={filter} /> : null}
        {visible.length ? <Wall works={visible} statuses={statuses} filter={filter} />
          : <p role="status">{filter === "all" ? "還沒有作品。" : "沒有符合篩選條件的作品。"}</p>}
      </div>
    </div>
  </>);
  return page(setting, "設計師後台", body, { desk: await deskNavigation(setting.host, account, "/", { publicPage, ordering: !!designer }), editor: !full });
}
