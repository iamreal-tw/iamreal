// The page 所有島民證明 (/proof-log): design/copy/proof-log-page.md. Every
// valid record on Threads, by its place in the proof log, the latest first,
// 50 at a time, each row without its accounts; the link 更多 carries the `seq`
// of the last one listed, and with the page's script (site/more.js) it lists
// the next ones below them instead of going to another page. Below the list and 更多 (proof-log-page.md, 下載),
// 下載全部的證明紀錄 goes to the part of iamreal-verify's README about
// downloading: the proof log is on the data domain (ADR-0027), not under
// /proof-log/. This file only turns data into HTML, React written on the
// server (./react.ts); the Worker (src/visitor.ts) reads the address and the
// proof log. 更多 is a link with the look of the shared button (design/ui).
import type { ReactElement } from "react";
import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import type { Counts, LogRow } from "../page-data.ts";
import { thousands } from "./html.ts";
import type { Document } from "./layout.ts";
import { Button, buttonVariants } from "iamreal-ui/button.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { fromReact } from "./react.ts";
import { listWords } from "./record-words.ts";

/** How many records the proof log page lists at a time (proof-log-page.md, 清單). */
export const PAGE_SIZE = 50;

/** The id of the list: 更多 and 回到最新的 open a page there, not at its top (proof-log-page.md, 清單). */
const LIST = "list";

/** Where 下載全部的證明紀錄 goes: the section 下載 of iamreal-verify's README. */
const DOWNLOAD = "https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md#下載";

/**
 * Reads `?after=`: the `seq` of the last record of the page before, written
 * without a sign or a leading zero, at most 2^53 − 1. Null if it does not
 * read: the list then starts from the latest record.
 */
export function readAfter(s: string): number | null {
  if (!/^[1-9][0-9]{0,15}$/.test(s)) return null;
  const seq = Number(s);
  return Number.isSafeInteger(seq) ? seq : null;
}

/** What the proof log page shows. */
export interface ProofLogView {
  readonly counts: Counts;
  /** The records listed: at most PAGE_SIZE, the latest first. */
  readonly rows: readonly LogRow[];
  /** There are records before the last one listed. */
  readonly more: boolean;
  /** The list starts before a record (?after=), not at the latest one. */
  readonly after: boolean;
  /** What the visitor typed in the lookup box, for a lookup that is not in the Threads format; null otherwise. */
  readonly badQuery: string | null;
}

/** The id of the line under the box that says what a name is: the box points at it while it shows (aria-describedby). */
const BAD = "q-bad";

/**
 * The lookup box (proof-log-page.md, 查詢): a native form, sent as
 * /proof-log?q=, which the Worker sends on to the page of the account
 * (src/visitor.ts). `badQuery` is what was typed when it is not a Threads
 * name: the box keeps it, says it is not valid, and the line under it says
 * why.
 */
function Lookup({ badQuery }: { badQuery: string | null }): ReactElement {
  const bad = badQuery !== null;
  return (
    <section className="query">
      <form method="get" action="/proof-log">
        <p><label htmlFor="q">查一個 Threads 帳號</label></p>
        <p className="field">
          <InputGroup>
            <InputGroupAddon>@</InputGroupAddon>
            <InputGroupInput
              type="text" id="q" name="q" defaultValue={badQuery ?? ""}
              autoComplete="off" autoCapitalize="none" spellCheck={false}
              aria-invalid={bad ? true : undefined} aria-describedby={bad ? BAD : undefined}
            />
          </InputGroup>
          {" "}
          <Button type="submit" variant="secondary">查</Button>
        </p>
        {bad ? <p className="small bad" id={BAD}>Threads 的帳號名稱只有英文字母、數字、句點和底線。</p> : null}
      </form>
    </section>
  );
}

/** The list, 更多 under it and the line its script says how it went on (site/more.js), or the sentence that there is none yet (proof-log-page.md, 清單). */
function List({ v }: { v: ProofLogView }): ReactElement {
  if (v.rows.length === 0 && !v.after) return <p className="none">還沒有任何島民證明。</p>;
  const last = v.rows[v.rows.length - 1];
  return (
    <>
      <ol className="rows">
        {v.rows.map((row) => (
          <li key={row.seq}><a href={`/p/${shortId(row.scopedId)}`}><time>{formatDay(row.date)}</time> <span className="id-line">島民編號 <span className="id">{shortId(row.scopedId)}</span> 開頭</span> <span className="what">{listWords(row)}</span></a></li>
        ))}
      </ol>
      {v.more && last !== undefined && (
        <>
          <p className="more"><a className={buttonVariants({ variant: "secondary" })} href={`/proof-log?after=${last.seq}#${LIST}`} data-waiting="讀取中……" data-failed="現在無法載入更多，請稍後再試。" data-added="多了 {n} 筆。">更多</a></p>
          <p className="said" role="status"></p>
        </>
      )}
    </>
  );
}

export async function proofLogPage(v: ProofLogView): Promise<Document> {
  const empty = v.rows.length === 0 && !v.after;
  const content = await fromReact(
    <>
      <div className="head">
        <h1 className="title">所有島民證明</h1>
        <Lookup badQuery={v.badQuery} />
        <section className="numbers">
          <p>現在有 {thousands(v.counts.declared)} 張寫著 Threads 帳號的島民證明，其中 {thousands(v.counts.recent)} 張在過去三個月內用自然人憑證簽署過。</p>
          {!empty && <p className="small">點進一列，可以看到那張島民證明寫的帳號。</p>}
        </section>
      </div>
      <section className="log" id={LIST}>
        {v.after && <p className="latest"><a href={`/proof-log#${LIST}`}>回到最新的</a></p>}
        <List v={v} />
        <p className="download"><a href={DOWNLOAD}>下載全部的證明紀錄</a> <a href="/verify">如何驗證證明紀錄</a></p>
      </section>
    </>,
  );
  return { title: "所有島民證明", kind: "proof_log", more: true, content };
}
