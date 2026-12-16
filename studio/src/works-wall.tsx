// The designer's home (`/`, design/copy/studio.md "設計師的作品" and
// "作品管理側欄"): the sidebar, the quota, the upload form and the wall of
// works with its filters. Written on the server with the three sites' shared
// components (design/ui). The actions and delete confirmation use native popovers.
import { CHECK_ACCOUNTS, checkWords } from "../../worker/src/face-check.ts";
import { proofCard } from "../../worker/src/pages/proof-card.ts";
import { Badge } from "iamreal-ui/badge.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";
import { CONFIRM_FORM, CONFIRM_POPOVER, Withdraw } from "./controls.tsx";
import { deskNavigation } from "./desk.tsx";
import { html } from "../../worker/src/pages/html.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import type { Account, Listed } from "./account.ts";
import { ARRANGE_TITLE, OrderSaved, arrangeAddress } from "./order-page.tsx";
import { page } from "./pages.ts";
import { faceOf } from "./picture.ts";
import type { StudioSetting } from "./setting.ts";
import {
  FILTERS, type Filter, PHONE_NOTE, type WallStatus, type WorkProblem, filterOf, hasNewPictureForm, hasReturn, listingState,
  notYetListedCount, problemOf, shortReturnReason, wallQuery, wallState,
} from "./work-pages.ts";
import { UploadForm, markedPreview, nameOf } from "./work-editor.tsx";
import { BATCH_UPLOAD_COPY as BATCH } from "./batch-upload-copy.ts";
import { WORKS_MOST, type Work, mayDelete } from "./work.ts";

/** The filters: each state there is, with how many works are in it; "all" always. */
function Filters({ works, byState, filter }: { works: readonly Work[]; byState: ReadonlyMap<Filter | "unknown", Work[]>; filter: Filter }) {
  return <nav aria-label="作品狀態" className="mb-6 flex flex-wrap gap-1.5 border-b border-line pb-3">
    {(Object.keys(FILTERS) as Filter[]).map(key => {
      const count = key === "all" ? works.length : byState.get(key)?.length ?? 0;
      if (!count && key !== filter && key !== "all") return null;
      const current = key === filter;
      return <a key={key} href={`/?state=${key}#works`} aria-current={current ? "page" : undefined}
        className={cn("inline-flex min-h-8 max-narrow:min-h-(--min-target) items-center gap-2 rounded-md px-2.5 py-1 text-foreground no-underline hover:bg-accent hover:underline",
          current && "bg-foreground text-background hover:bg-foreground hover:text-background")}>
        {`${FILTERS[key]} `}
        <Badge variant="secondary" className={cn("rounded-md px-1.5 py-0 text-[13px] font-normal tabular-nums", current ? "bg-background text-foreground" : "bg-line")}>{String(count)}</Badge>
      </a>;
    })}
  </nav>;
}

/** Only the confirmation button submits the revision that the designer saw. */
function DeleteWork({ work, filter }: { work: Work; filter: Filter }) {
  const confirmation = `delete-${work.id}`;
  return <div className="wall-delete">
    <Button type="button" variant="outline" size="sm" popoverTarget={confirmation} autoFocus>刪除</Button>
    <div popover="" id={confirmation} role="group" aria-labelledby={`title-${confirmation}`}
      className={CONFIRM_POPOVER}>
      <h3 id={`title-${confirmation}`}>{nameOf(work)}</h3>
      <p>刪除之後無法恢復。</p>
      <form method="post" action={`/works/${work.id}/delete`} className={CONFIRM_FORM}>
        <input type="hidden" name="revision" value={work.revision} />
        <input type="hidden" name="state" value={filter} />
        <Button type="button" variant="outline" size="sm" popoverTarget={confirmation} popoverTargetAction="hide" autoFocus>取消</Button>
        <Button type="submit" size="sm" name="confirm" value="yes">確定刪除這件作品</Button>
      </form>
    </div>
  </div>;
}

function WorkActions({ work, filter, href }: { work: Work; filter: Filter; href: string }) {
  const actions = `actions-${work.id}`;
  return <div className="wall-more">
    <Button type="button" variant="outline" size="sm" popoverTarget={actions} aria-label={`${nameOf(work)}：更多操作`}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="5" cy="12" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="19" cy="12" r="1.5" />
      </svg>
    </Button>
    <div popover="auto" id={actions} className="wall-actions">
      {work.state === "in_review" ? <Withdraw work={work} wallFilter={filter} />
        : mayDelete(work) ? <DeleteWork work={work} filter={filter} />
          : <Button asChild variant="outline" size="sm"><a href={href} autoFocus>查看作品</a></Button>}
    </div>
  </div>;
}

/** The same lettering and gradient as the canvas, without measurement guides. */
const wallPreview = (work: Work, lazy: boolean) => raw(markedPreview(proofCard(checkWords(CHECK_ACCOUNTS[0]), {
  face: faceOf(work), picturePath: `/works/${work.id}/copy.png?picture=${work.pictureVersion}`, lazy,
}), "live-card"));

/** Each work's card, name, state and available action. */
function Wall({ works, statuses, filter, submitted }: { works: readonly Work[]; statuses: ReadonlyMap<string, WallStatus>; filter: Filter; submitted?: Work }) {
  return <ul className="works">
    {works.map((work, index) => {
      const href = `/works/${work.id}${work.listed ? wallQuery(filter) : ""}`;
      return <li key={work.id}>
        <a id={`work-${work.id}`} href={href}>
          <div aria-hidden="true">{wallPreview(work, index >= 6)}</div>
          <span className="wall-name">{nameOf(work)}</span>
        </a>
        {work === submitted ? <p role="status" className="submission-result">{`「${nameOf(work)}」已送審。`}</p> : null}
        <p className="note work-state">{listingState(work, statuses.get(work.id))}</p>
        <WorkActions work={work} filter={filter} href={href} />
        {hasReturn(work) ? raw(shortReturnReason(work)) : null}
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
  { order = null, orderSaved = false, submittedId = null }: {
    order?: readonly { shown: boolean }[] | null;
    orderSaved?: boolean;
    submittedId?: string | null;
  } = {},
): Promise<string> {
  const filter = filterOf(state);
  const byState = new Map<Filter | "unknown", Work[]>();
  for (const work of works) {
    const key = wallState(work, statuses.get(work.id));
    byState.set(key, [...byState.get(key) ?? [], work]);
  }
  const submitted = works.find(work => work.id === submittedId && work.submitted !== null);
  const matches = (work: Work) => filter === "all" || work === submitted || wallState(work, statuses.get(work.id)) === filter;
  const visible = works.filter(matches);
  const omitted = works.filter(work => !matches(work));
  const full = !hasNewPictureForm(works);
  const designer = "designer" in account ? account.designer : undefined;
  // A page whose works are all stopped is not found: it is not linked to.
  const canArrange = order === null ? works.some(work => work.listed !== null) : order.length > 0;
  const publicPage = designer && (order?.some(face => face.shown) ?? byState.has("listed")) ? new URL(`designers/${designer}`, `https://${setting.site}/`).href : undefined;
  const body = await fromReact(<>
    {raw(PHONE_NOTE)}
    <div className="wall" id="works" data-wall-owner={problem === null && "designer" in account ? account.designer : undefined}>
      <header>
        <h2>你的作品</h2>
        <p className="note" id="quota" tabIndex={-1}>{`還沒上架的作品：${notYetListedCount(works)} 件，最多 ${WORKS_MOST} 件。`}</p>
        {full ? null : <Button type="button" data-upload-pick="" hidden>{BATCH.pick}</Button>}
      </header>
      {orderSaved ? <OrderSaved publicPage={publicPage} /> : null}
      <div className="desktop-only">
        {raw(problemOf(setting, full ? "works" : problem))}
        {full ? null : <details id="work-upload" className="work-upload" open={works.length === 0 || !!problem}>
          <summary>{BATCH.pick}</summary>
          <Button type="button" variant="outline" data-upload-empty="" hidden>{BATCH.drop}</Button>
          <UploadForm full={full} batch fullProblem={problemOf(setting, "studio_full")} />
        </details>}
      </div>
      <div id="wall-works" data-wall-empty={works.length === 0 ? "" : undefined}
        data-wall-filter={filter} data-wall-omitted={omitted.length ? omitted.map(work => work.id).join(" ") : undefined}>
        {canArrange ? <p><a href={arrangeAddress(state)} className="inline-flex min-h-(--min-target) min-w-(--min-target) items-center">{ARRANGE_TITLE}</a></p> : null}
        {works.length || filter !== "all" ? <Filters works={works} byState={byState} filter={filter} /> : null}
        {visible.length ? <Wall works={visible} statuses={statuses} filter={filter} submitted={submitted} />
          : <p role="status">{filter === "all" ? "還沒有作品。" : "沒有符合篩選條件的作品。"}</p>}
      </div>
      {full ? null : <div className="upload-drag-layer desktop-only" hidden aria-hidden="true" data-upload-hint="">
        <span>{BATCH.dropHint}</span>
      </div>}
    </div>
  </>);
  return page(setting, "設計師後台", body, { desk: await deskNavigation(setting.host, account, "/", { publicPage }), editor: true });
}
