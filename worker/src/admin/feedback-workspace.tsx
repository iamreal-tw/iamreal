// The feedback workspace (#1542, #1683): the list beside one feedback, as
// React elements. The Worker puts the data they are made of in the page
// (pages.ts, `data-workspace`), and the admin's script (admin-ui/feedback.tsx)
// draws them in the browser, where it keeps what only the browser knows: what
// is being saved, what was typed and not added, which rows are ticked, the
// screenshot that is open. The Worker writes none of them to HTML: Radix's
// controls write inline styles there, which the admin's CSP refuses.
//
// The data is what pages.ts made of a feedback and of the list: every word a
// stranger wrote is a string here, and React puts it in as text. Nothing here
// reads a binding or a clock, or anything of the browser's while it draws.
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Dialog, DialogClose, DialogContent, DialogPortal, DialogTitle } from "iamreal-ui/dialog.tsx";
import { Field, FieldLabel } from "iamreal-ui/field.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "iamreal-ui/radio-group.tsx";
import type { ComponentProps, ReactNode } from "react";
import { FEEDBACK_COPY as COPY } from "./feedback-copy.ts";

// The states and marks as feedback-store.ts has them; written again here so
// that the browser's program reads nothing of a module that reads a bucket.
// pages.ts hands the store's to these, and a store's that differ do not fit.
const STATES = ["new", "pending", "wontfix", "done"] as const;
type State = (typeof STATES)[number];
interface Marks {
  readonly state: State;
  readonly issues: readonly number[];
  readonly replied: boolean;
}

/** A row of the list. */
export interface RowData {
  readonly name: string;
  /** Its page, opened from the list as it is. */
  readonly href: string;
  readonly state: State;
  /** The opening of its text; null if it was deleted meanwhile. */
  readonly opening: string | null;
  /** When it was received, the client, the screenshots and so on, in one line. */
  readonly facts: string;
  /** When it was received, in Taiwan, for the name of its box. */
  readonly received: string;
}

/** The list as it is shown beside a feedback, or alone. */
export interface ListData {
  /** The list's own address: its filter and its page, with no feedback. */
  readonly address: string;
  /** What a mark from the list sends of where it is (`show`, and `before` or `after`), so that it is led back there. */
  readonly where: Readonly<Record<string, string>>;
  readonly filters: readonly { readonly name: string; readonly href: string; readonly current: boolean }[];
  /** The line that says what was just marked. */
  readonly marked: string | null;
  /** The filter and how many it has. */
  readonly count: string;
  /** Null if the list could not be read. */
  readonly rows: readonly RowData[] | null;
  /** The address to read it again. */
  readonly retry: string;
  readonly first: string | null;
  readonly next: string | null;
  /** The feedback shown beside it. */
  readonly selected: string | null;
}

/** The face a feedback is about, and the other feedback on the same face. */
export interface ReportData {
  /** Undefined when the face list could not be read, null when the code is not in it. */
  readonly face: { readonly href: string; readonly name: string; readonly listed: boolean } | null | undefined;
  /** Null when they could not be read. */
  /** Each one's link, its words, and what follows the link: its state, and whether it says the same. */
  readonly related: readonly { readonly href: string; readonly label: string; readonly after: string }[] | null;
  readonly next: string | null;
  readonly retry: string;
}

/** One feedback. */
export interface CaseData {
  readonly kind: "case";
  readonly name: string;
  readonly back: { readonly href: string; readonly label: string };
  readonly before: string | null;
  readonly after: string | null;
  readonly title: string;
  readonly marks: Marks;
  /** When it is deleted, and whether it is in the filter. */
  readonly due: readonly string[];
  readonly message: string;
  readonly email: string | null;
  readonly device: readonly (readonly [string, string])[];
  /** The numbers of its screenshots. */
  readonly screenshots: readonly number[];
  readonly report: ReportData | null;
}

/** A feedback that could not be read. */
export interface UnavailableData {
  readonly kind: "unavailable";
  readonly name: string;
  readonly back: string;
  readonly retry: string;
}

export interface WorkspaceData {
  readonly list: ListData;
  readonly detail: CaseData | UnavailableData | null;
  readonly stateNames: Readonly<Record<State, string>>;
}

/** A line the workspace says, with a button that does something about it. */
export interface Said {
  readonly message: string;
  readonly action?: { readonly label: string; readonly run: () => void };
}

/** What the browser keeps beside the data; at first, IDLE. */
export interface Ui {
  /** While a mark is saved: every control waits. */
  readonly busy: boolean;
  readonly notice: Said | null;
  readonly status: Said | null;
  readonly deleteStatus: Said | null;
  readonly copyStatus: string | null;
  /** The issue number typed for this feedback and not added. */
  readonly draft: string;
  /** The marks shown: the data's, or the one being saved. */
  readonly marks: Marks | null;
  readonly ticked: ReadonlySet<string>;
  readonly confirmed: boolean;
  /** The screenshot open, and whether it could not be loaded. */
  readonly image: { readonly n: number; readonly failed: boolean; readonly attempt: number } | null;
  /** The screenshots whose thumbnails could not be loaded. */
  readonly broken: ReadonlySet<number>;
}

export const IDLE: Ui = { busy: false, notice: null, status: null, deleteStatus: null, copyStatus: null, draft: "", marks: null, ticked: new Set(), confirmed: false, image: null, broken: new Set() };

/** What a control asks the workspace to do. */
export type Action =
  | { readonly type: "tick"; readonly name: string; readonly on: boolean }
  | { readonly type: "mark"; readonly names: readonly string[]; readonly state: State; readonly focus: string }
  | { readonly type: "state"; readonly state: State }
  | { readonly type: "replied"; readonly replied: boolean }
  | { readonly type: "issue" }
  | { readonly type: "copy" }
  | { readonly type: "confirm"; readonly on: boolean }
  | { readonly type: "delete" }
  | { readonly type: "image"; readonly open: boolean }
  | { readonly type: "imageFailed" }
  | { readonly type: "imageRetry" }
  | { readonly type: "thumbnailFailed"; readonly n: number };

export interface WorkspaceProps {
  readonly data: WorkspaceData;
  readonly ui?: Ui;
  readonly act?: (action: Action) => void;
  /** The issue number typed. */
  readonly onDraft?: ComponentProps<"input">["onChange"];
  /** Where the focus goes when the screenshot is closed. */
  readonly onImageClose?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}

const nothing = () => {};

/** The states a row's buttons mark it as. */
const ROW_STATES = ["wontfix", "pending", "done"] as const satisfies readonly State[];

/** A line said, with its button. */
function Saying({ said, className, busy }: { said: Said | null; className?: string; busy: boolean }) {
  if (said === null) return null;
  return <p className={className ?? "said"}>{said.message}{said.action && <>{" "}<Button type="button" size="sm" disabled={busy} onClick={said.action.run}>{said.action.label}</Button></>}</p>;
}

function StateLabel({ state, names }: { state: State; names: WorkspaceData["stateNames"] }) {
  return <span className={`state state-${state}`}>{names[state]}</span>;
}

/** A button of the workspace, as wide as the pane in the narrow layout, as the admin's buttons are there (style.ts). */
/** A screenshot's words: its number, or that it could not be read. */
const altOf = (n: number, broken: ReadonlySet<number>): string => broken.has(n) ? COPY.imageError : COPY.screenshot.replace("{N}", String(n));

const WIDE = "max-narrow:w-full";
/** A row's button, as the overview's are (style.ts, .mark button): a grey frame, and grey words on no fill when it is the row's state already. */
const ROW_BUTTON = "min-w-0 px-2.5 border-muted-foreground hover:border-foreground hover:bg-line disabled:border-line disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-100 max-narrow:flex-1";
/**
 * The choice cards of the states, as the admin's other choices (owner-request.tsx): the whole frame is the label, the one chosen in ink on the soft grey.
 * The ink frame asks for the field too: FieldLabel's grey frame of a card is as specific as one variant, and comes later in the utilities.
 */
const CHOICE = "cursor-pointer font-normal has-[>[data-slot=field]]:has-data-[state=checked]:border-foreground has-data-[state=checked]:bg-accent has-data-[state=checked]:font-bold has-data-disabled:cursor-default [&>*]:data-[slot=field]:px-2.5 [&>*]:data-[slot=field]:py-0";

function List({ list, names, ui, act }: { list: ListData; names: WorkspaceData["stateNames"]; ui: Ui; act: (a: Action) => void }) {
  const { rows } = list;
  const ticked = rows?.filter(r => ui.ticked.has(r.name)).map(r => r.name) ?? [];
  return <section id="feedback-list" aria-labelledby="feedback-title" data-address={list.address}>
    <h1 id="feedback-title" tabIndex={-1}>回饋</h1>
    <nav className="filters" aria-label="篩選">{list.filters.map(f => f.current
      ? <strong key={f.href} aria-current="page">{f.name}</strong>
      : <a key={f.href} href={f.href}>{f.name}</a>)}</nav>
    {list.marked !== null && <p className="said" role="status">{list.marked}</p>}
    {rows === null ? <p role="alert">{COPY.unreadableList} <a href={list.retry}>{COPY.retry}</a></p> : <>
      <p className="count">{list.count}，依收到時間由新到舊排列。時間是台灣時間。</p>
      {rows.length > 0 && <form id="ticked" onSubmit={event => {
        event.preventDefault();
        act({ type: "mark", names: ticked, state: "wontfix", focus: "#ticked button" });
      }}>
        <Button type="submit" variant="outline" size="sm" className={`${ROW_BUTTON} ${WIDE}`} disabled={ui.busy}>把勾選的標成不處理</Button>
      </form>}
      {rows.length > 0 && <ol className="rows">{rows.map(row => <li key={row.name}>
        <label className="tick">
          <Checkbox checked={ui.ticked.has(row.name)} disabled={ui.busy}
            onCheckedChange={on => act({ type: "tick", name: row.name, on: on === true })} />
          <span className="unseen">勾選 {row.received} 收到的這一份</span>
        </label>
        <a className="row" href={row.href} data-case={row.name} aria-current={row.name === list.selected ? "page" : undefined}>
          <StateLabel state={row.state} names={names} />
          {row.opening === null ? <span className="opening gone">（已經刪除）</span> : <span className="opening">{row.opening}</span>}
          <span className="facts">{row.facts}</span>
        </a>
        <div className="marking" data-case={row.name}>{ROW_STATES.map(s =>
          <Button key={s} type="button" variant="outline" size="sm" className={ROW_BUTTON} value={s} disabled={ui.busy || row.state === s}
            onClick={() => act({ type: "mark", names: [row.name], state: s, focus: "#feedback-title" })}>{names[s]}</Button>)}
        </div>
      </li>)}</ol>}
      {(list.first !== null || list.next !== null) && <p>
        {list.first !== null && <><a className="next" href={list.first}>第一頁</a>{" "}</>}
        {list.next !== null && <a className="next" href={list.next}>下一頁</a>}
      </p>}
    </>}
  </section>;
}

const issueLink = (n: number) => <a key={n} href={`https://github.com/iamreal-tw/iamreal/issues/${n}`}>#{n}</a>;

function MarksLine({ marks, names }: { marks: Marks; names: WorkspaceData["stateNames"] }) {
  return <p className="marks">
    <StateLabel state={marks.state} names={names} />
    {marks.issues.length > 0 && <> · issue {marks.issues.map((n, i) => <span key={n}>{i > 0 && " "}{issueLink(n)}</span>)}</>}
    {marks.replied && " · 已回覆"}
  </p>;
}

function Report({ report }: { report: ReportData }) {
  const { face, related } = report;
  return <section className="panel" id="face-report">
    <h2>回饋提到的卡面</h2>
    {face === undefined ? <p>暫時無法確認卡面狀態。</p> : face === null ? <p>找不到這張卡面。</p> : <>
      <p><a href={face.href} rel="noreferrer">{face.name}</a></p>
      <p>{face.listed ? "目前上架中。" : "這張卡面已下架。"}</p>
    </>}
    <h3>同一卡面的其他回饋</h3>
    {related === null ? <p className="none">暫時讀不到其他回饋。</p>
      : related.length === 0 ? <p className="none">這一批沒有同一卡面的其他回饋。</p>
      : <ul>{related.map(r => <li key={r.href}><a href={r.href}>{r.label}</a>{r.after}</li>)}</ul>}
    {report.next !== null && <p><a href={report.next}>查較早收到的回饋</a></p>}
    {(face === undefined || related === null) && <p><a href={report.retry}>{COPY.retry}</a></p>}
  </section>;
}

function Case({ data, names, ui, act, onDraft }: { data: CaseData; names: WorkspaceData["stateNames"]; ui: Ui; act: (a: Action) => void; onDraft: WorkspaceProps["onDraft"] }) {
  const marks = ui.marks ?? data.marks;
  return <section id="feedback-detail" aria-labelledby="feedback-case" data-name={data.name}>
    <nav className="steps" aria-label="其他的回饋">
      <a className="back" href={data.back.href}>{data.back.label}</a>
      {data.before !== null && <a className="step" href={data.before}>上一則</a>}
      {data.after !== null && <a className="step" href={data.after}>下一則</a>}
    </nav>
    <div className="head">
      <h2 id="feedback-case" tabIndex={-1}>{data.title}</h2>
      <MarksLine marks={data.marks} names={names} />
      {data.due.map(line => <p key={line} className="due">{line}</p>)}
      <p className="case-number"><span>{COPY.caseNumber} <code className="name">{data.name}</code></span>{" "}
        <Button id="copy-feedback" type="button" size="sm" className={WIDE} disabled={ui.busy} onClick={() => act({ type: "copy" })}>{COPY.copy}</Button></p>
      <p id="feedback-copy-status" role="status" hidden={ui.copyStatus === null}>{ui.copyStatus}</p>
    </div>
    <div className="feedback-content">
      <section className="panel">
        <h2>內文</h2>
        <pre className="message">{data.message}</pre>
      </section>
      <section className="panel">
        <h2>處理狀態</h2>
        <fieldset>
          <legend>狀態</legend>
          <RadioGroup className="grid-cols-2 gap-1.5" value={marks.state} disabled={ui.busy} onValueChange={value => act({ type: "state", state: value as State })}>
            {STATES.map(s => <FieldLabel key={s} htmlFor={`state-${s}`} className={CHOICE}>
              <Field orientation="horizontal" className="min-h-[34px] items-center gap-1.5 max-narrow:min-h-(--min-target)">
                <RadioGroupItem id={`state-${s}`} value={s} />
                {names[s]}
              </Field>
            </FieldLabel>)}
          </RadioGroup>
        </fieldset>
        <Field orientation="horizontal" className="check w-fit gap-2">
          <Checkbox id="replied" checked={marks.replied} disabled={ui.busy}
            onCheckedChange={on => act({ type: "replied", replied: on === true })} />
          <Label htmlFor="replied" className="font-normal">已回覆</Label>
        </Field>
        <form id="feedback-issue" onSubmit={event => { event.preventDefault(); act({ type: "issue" }); }}>
          <Field className="w-auto gap-1 max-narrow:w-full">
            <FieldLabel htmlFor="issue" className="font-normal text-muted-foreground">{COPY.issue}</FieldLabel>
            <Input id="issue" type="text" name="issue" inputMode="numeric" maxLength={8} required autoComplete="off" aria-describedby="feedback-draft"
              value={ui.draft} disabled={ui.busy} onChange={onDraft}
              className="h-[34px] w-48 text-sm max-narrow:h-(--min-target) max-narrow:text-base" />
          </Field>
          <Button type="submit" size="sm" className={WIDE} disabled={ui.busy}>{COPY.add}</Button>
          <p id="feedback-draft" className="due" hidden={!ui.draft.trim()}>{COPY.draft}</p>
        </form>
        <div id="feedback-save-status" aria-live="polite"><Saying said={ui.status} busy={ui.busy} /></div>
      </section>
      {data.report !== null && <Report report={data.report} />}
      <section className="panel">
        <h2>Email</h2>
        {data.email !== null ? <p>{data.email}</p> : <p className="none">沒有填</p>}
      </section>
      <section className="panel">
        <h2>裝置</h2>
        {data.device.length > 0 ? <table className="device"><tbody>
          {data.device.map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}
        </tbody></table> : <p className="none">沒有帶</p>}
      </section>
      <section className="panel">
        <h2>截圖</h2>
        {data.screenshots.length > 0 ? <p className="screenshots">{data.screenshots.map(n => {
          const src = `/admin/feedback/${data.name}/screenshots/${n}`;
          return <a key={n} href={src} data-zoom={n} aria-label={COPY.zoom.replace("{N}", String(n))}><img src={src} alt={altOf(n, ui.broken)} onError={() => act({ type: "thumbnailFailed", n })} /></a>;
        })}</p> : <p className="none">沒有附</p>}
      </section>
    </div>
    <details className="more delete">
      <summary>{COPY.more}</summary>
      <form id="feedback-delete" onSubmit={event => { event.preventDefault(); act({ type: "delete" }); }}>
        <Field orientation="horizontal" className="check w-fit gap-2">
          <Checkbox id="confirm-delete" name="confirm" value="yes" checked={ui.confirmed} disabled={ui.busy}
            onCheckedChange={on => act({ type: "confirm", on: on === true })} />
          <Label htmlFor="confirm-delete" className="font-normal">刪除這一份回饋和它的處理狀態。刪了就救不回來。</Label>
        </Field>
        {/* In ink, apart from the others: deleting is not what there is to do (style.ts). Pressed only once the box is ticked. */}
        <p><Button type="submit" variant="outline" size="sm" className={`border-foreground font-bold ${WIDE}`} disabled={ui.busy || !ui.confirmed}>提早刪除</Button></p>
        <div id="feedback-delete-status" aria-live="polite"><Saying said={ui.deleteStatus} busy={ui.busy} /></div>
      </form>
    </details>
  </section>;
}

function Viewer({ data, ui, act, onImageClose }: { data: CaseData | null; ui: Ui; act: (a: Action) => void; onImageClose: WorkspaceProps["onImageClose"] }) {
  const image = data === null ? null : ui.image;
  const src = image === null ? "" : `/admin/feedback/${data!.name}/screenshots/${image.n}`;
  // Not Radix's modal: it locks the page's scrolling with a style element of its own, which the admin's CSP refuses.
  // The script makes the rest of the page inert while it is open (admin-ui/feedback.tsx), as the account panel does.
  return <Dialog open={image !== null} modal={false} onOpenChange={open => act({ type: "image", open })}>
    {image !== null && <DialogPortal><div className="fixed inset-0 z-50 bg-foreground/50" /></DialogPortal>}
    <DialogContent id="feedback-image" aria-describedby={undefined} aria-modal
      onCloseAutoFocus={onImageClose}
      // The button or Escape closes it, not a click beside it.
      onInteractOutside={event => event.preventDefault()}>
      <DialogTitle className="unseen">截圖</DialogTitle>
      <DialogClose asChild><Button type="button" variant="outline" size="sm" className="justify-self-start">{COPY.close}</Button></DialogClose>
      <div className="picture">{image === null ? null : image.failed
        ? <Saying busy={false} said={{ message: COPY.imageError, action: { label: COPY.retry, run: () => act({ type: "imageRetry" }) } }} />
        : <img key={image.attempt} src={src} alt={altOf(image.n, ui.broken)} onError={() => act({ type: "imageFailed" })} />}
      </div>
    </DialogContent>
  </Dialog>;
}

function Unavailable({ data }: { data: UnavailableData }) {
  return <section id="feedback-detail" data-name={data.name}>
    <a className="back" href={data.back}>{COPY.backToList}</a>
    <p id="feedback-case" tabIndex={-1} role="alert">{COPY.unreadableDetail}</p>
    <p><a href={data.retry}>{COPY.retry}</a></p>
  </section>;
}

/** The list and one feedback, or the list and a line that says to choose one. */
export function FeedbackWorkspace({ data, ui = IDLE, act = nothing, onDraft, onImageClose }: WorkspaceProps): ReactNode {
  const { detail } = data;
  return <>
    <div id="feedback-notice" aria-live="polite"><Saying said={ui.notice} busy={ui.busy} /></div>
    <List list={data.list} names={data.stateNames} ui={ui} act={act} />
    {detail === null ? <section id="feedback-detail"><p className="none">{COPY.emptyDetail}</p></section>
      : detail.kind === "unavailable" ? <Unavailable data={detail} />
      : <Case key={detail.name} data={detail} names={data.stateNames} ui={ui} act={act} onDraft={onDraft} />}
    <Viewer data={detail?.kind === "case" ? detail : null} ui={ui} act={act} onImageClose={onImageClose} />
  </>;
}
