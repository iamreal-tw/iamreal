// The script of the two lists a maintainer decides on (`GET /admin/review.js`,
// built by scripts/ui-assets.ts): it draws the list the page carries
// (lists.tsx), sends a decision, and draws the list again from a fresh read
// of the same page. A first confirmation of a Threads name is sent from its
// button; a change, a rejection and disabling an account open the dialog
// first, which repeats the row (design/copy/studio.md, "設計師帳號處理").
//
// Once a decision is sent, its row can only read the current list again:
// a POST is never sent twice. What the page carries stays the source of
// truth, including after a lost reply.
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Dialog, DialogContent, DialogTitle } from "iamreal-ui/dialog.tsx";
import { Field, FieldLabel } from "iamreal-ui/field.tsx";
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { DECISION_COPY, REVIEW_PROBLEMS } from "../src/review/decisions.ts";
import {
  DIALOG_WORDS, type Decision, DecisionNote, type Entry, Facts, type ReviewData, ReviewList, actionOf, entriesOf, fieldsOf, isDesigner, type Row,
} from "../src/review/lists.tsx";

type RowEntry = Entry & { kind: "row" };

// The Worker's build carries this script as a string, and its check counts the Worker's own calls of fetch
// (scripts/deploy-build-checks.ts): the browser's is called by another name, as the script before it did.
const request = window.fetch.bind(window);

let serial = 0;
const newKey = (kind: string): string => `${kind}:${++serial}`;

/** The list the page at this address carries now. */
async function readList(): Promise<ReviewData> {
  const response = await request(location.pathname, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("not read");
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  const data = page.getElementById("review-data")?.textContent;
  if (!data) throw new Error("no list");
  return JSON.parse(data) as ReviewData;
}

/**
 * The lines after a fresh read: its rows, with the lines kept apart (a
 * lookup, a previous row) placed before the row that followed them, so that
 * Tab still reaches the next request. The line of `target` becomes `note`.
 */
function replaced(old: readonly Entry[], target: string, fresh: ReviewData, note: Entry & { kind: "notice" | "previous" }): Entry[] {
  const rows = entriesOf(fresh);
  const byKey = new Map(rows.map((e) => [e.key, e]));
  const out: Entry[] = [...rows];
  let before: Entry | null = null;
  const insert = (entry: Entry): Entry => {
    out.splice(before === null ? out.length : out.indexOf(before), 0, entry);
    return entry;
  };
  for (const entry of [...old].reverse()) {
    if (entry.kind === "row") {
      before = byKey.get(entry.key) ?? before;
      if (entry.key === target) before = insert(note);
    } else if (entry.kind === "lookup" || entry.kind === "previous") {
      before = insert(entry.key === target && entry.kind === "lookup" ? note : entry);
    }
  }
  return out;
}

const topOf = (key: string): number | null =>
  document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.getBoundingClientRect().top ?? null;

function App({ initial }: { initial: ReviewData }) {
  const [data, setData] = useState(initial);
  const [entries, setEntries] = useState<Entry[]>(() => entriesOf(initial));
  const [busy, setBusy] = useState<Decision | "retry" | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ entry: RowEntry; decision: Decision } | null>(null);
  const [checked, setChecked] = useState(false);
  const [unchecked, setUnchecked] = useState(false);
  const [focus, setFocus] = useState<{ key: string; top: number | null } | null>(null);
  const focusRef = useRef<HTMLParagraphElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const checkRef = useRef<HTMLButtonElement>(null);
  const afterDismiss = useRef<HTMLElement | null>(null);
  // The dialog gives the focus back to the button that opened it, unless a result takes it.
  // Radix gives it back to a DialogTrigger only, and the rows' buttons are not.
  const resultTakesFocus = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const latest = useRef(entries);
  latest.current = entries;

  useLayoutEffect(() => {
    const result = focusRef.current;
    if (focus !== null && result !== null) {
      // Keep the outcome where its row was, not at the top of a long list.
      if (focus.top !== null) window.scrollBy(0, result.parentElement!.getBoundingClientRect().top - focus.top);
      result.focus({ preventScroll: true });
      result.scrollIntoView({ block: "nearest" });
      setFocus(null);
    }
    if (afterDismiss.current !== null) {
      afterDismiss.current.focus();
      afterDismiss.current = null;
    }
  });

  const show = (fresh: ReviewData, target: string, note: Entry & { kind: "notice" | "previous" }, top: number | null) => {
    setData(fresh);
    setEntries(replaced(latest.current, target, fresh, note));
    setFocus({ key: note.key, top });
  };

  const lookup = (entry: RowEntry, outcome: string, done: boolean) => {
    const key = newKey("lookup");
    setEntries(latest.current.map((e) => e === entry
      ? { kind: "lookup", key, row: entry.row, outcome, done, message: done ? `${outcome} ${DECISION_COPY.unread}` : outcome }
      : e));
    setFocus({ key, top: null });
  };

  async function send(entry: RowEntry, decision: Decision, confirmed: boolean) {
    setBusy(decision);
    setSending(entry.key);
    setUnchecked(false);
    resultTakesFocus.current = true;
    const fields = new URLSearchParams(fieldsOf(entry.row));
    if (confirmed) fields.set("confirm", "yes");
    const target = isDesigner(entry.row) ? entry.row.email : `@${entry.row.threads}`;
    let outcome: string = DECISION_COPY.unknown;
    let fresh: ReviewData | undefined;
    let done = false;
    try {
      const response = await request(actionOf(entry.row, decision), {
        method: "POST", body: fields, redirect: "error", headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });
      const answer = await response.json() as { message?: unknown; done?: unknown };
      if (typeof answer.message !== "string") throw new Error("no message");
      outcome = answer.message;
      done = answer.done === true;
      if (done) {
        outcome = `${target}　${outcome}`;
        fresh = await readList();
      }
    } catch {
      // Keep a known decision even if reading the updated rows failed.
    }
    const top = topOf(entry.key);
    setBusy(null);
    setSending(null);
    setDialog(null);
    if (fresh) show(fresh, entry.key, { kind: "notice", key: newKey("notice"), message: outcome }, top);
    else lookup(entry, outcome, done);
  }

  async function retry(entry: Entry & { kind: "lookup" }) {
    if (busy !== null) return;
    setBusy("retry");
    setSending(entry.key);
    const top = topOf(entry.key);
    try {
      const fresh = await readList();
      show(fresh, entry.key, { kind: "previous", key: newKey("previous"), row: entry.row, message: entry.done ? entry.outcome : DECISION_COPY.refreshed }, top);
    } catch {
      const key = newKey("lookup");
      setEntries(latest.current.map((e) => e === entry ? { ...entry, key, message: `${entry.outcome} ${DECISION_COPY.unread}` } : e));
      setFocus({ key, top: null });
    } finally {
      setBusy(null);
      setSending(null);
    }
  }

  function dismiss(entry: Entry & { kind: "previous" }) {
    const line = document.querySelector(`[data-key="${CSS.escape(entry.key)}"]`);
    afterDismiss.current = line?.nextElementSibling?.querySelector("button") ?? document.querySelector<HTMLElement>("h1");
    if (afterDismiss.current?.matches("h1")) afterDismiss.current.tabIndex = -1;
    setEntries(latest.current.filter((e) => e !== entry));
  }

  function decide(entry: RowEntry, decision: Decision) {
    if (busy !== null || dialog !== null) return;
    // The maintainer checked the sender and the code on the row: a first confirmation is sent at once.
    if (decision === "register") void send(entry, decision, false);
    else {
      setChecked(false);
      setUnchecked(false);
      resultTakesFocus.current = false;
      opener.current = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(entry.key)}"] [data-decision="${decision}"]`);
      setDialog({ entry, decision });
    }
  }

  const disable = dialog?.decision === "disable";
  const close = () => { if (busy === null) setDialog(null); };
  return <>
    <ReviewList data={data} entries={entries} controls={{ busy, sending, decide, retry, dismiss, focus: focus?.key ?? null, focusRef }} />
    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) close(); }}>
      {dialog && <DialogContent id="decision" aria-describedby={undefined}
        className="max-w-[min(30rem,calc(100%-2rem))] gap-0 p-6 max-narrow:p-4"
        onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
        onEscapeKeyDown={(e) => { if (busy !== null) e.preventDefault(); }}
        onInteractOutside={(e) => { if (busy !== null) e.preventDefault(); }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (!resultTakesFocus.current) opener.current?.focus();
          opener.current = null;
        }}>
        <DialogTitle id="decision-title">{DECISION_COPY[dialog.decision as Exclude<Decision, "register">]}</DialogTitle>
        <Facts row={dialog.entry.row as Row} />
        <form onSubmit={(e) => {
          e.preventDefault();
          if (busy !== null) return;
          if (disable && !checked) {
            setUnchecked(true);
            checkRef.current?.focus();
            return;
          }
          void send(dialog.entry, dialog.decision, disable);
        }}>
          <DecisionNote disable={disable} />
          {disable && <Field orientation="horizontal" className="check mt-3 items-center gap-2">
            <Checkbox ref={checkRef} id="decision-confirm" checked={checked} disabled={busy !== null}
              aria-invalid={unchecked || undefined} aria-describedby={unchecked ? "decision-status" : undefined}
              onCheckedChange={(value) => { setChecked(value === true); setUnchecked(false); }} />
            <FieldLabel htmlFor="decision-confirm" className="font-normal">{DIALOG_WORDS.confirm}</FieldLabel>
          </Field>}
          <div className="decision-actions">
            <Button ref={cancelRef} type="button" variant="outline" size="sm" disabled={busy !== null} onClick={close}>{DIALOG_WORDS.cancel}</Button>
            <Button type="submit" size="sm" disabled={busy !== null}>{disable ? "停用" : dialog.decision === "reject" ? "拒絕" : "確認"}</Button>
          </div>
        </form>
        <p id="decision-status" role="status">{busy !== null ? DECISION_COPY.busy : unchecked ? REVIEW_PROBLEMS.not_confirmed : ""}</p>
      </DialogContent>}
    </Dialog>
  </>;
}

const data = document.getElementById("review-data")?.textContent;
const app = document.getElementById("review-app");
if (data && app) createRoot(app).render(<App initial={JSON.parse(data) as ReviewData} />);
