// The pages of 遮蔽帳號名稱 (redactions.ts; design/copy/admin.md, 遮蔽帳號名稱):
// the form, the preview that asks before the redaction, and the answers.
// Written on the server with the shared components (design/ui), as the frame
// is: native forms, no script. Every name and ID was typed by the maintainer,
// and React escapes it.
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Badge } from "iamreal-ui/badge.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "iamreal-ui/field.tsx";
import { Input } from "iamreal-ui/input.tsx";
import type { ReactNode } from "react";
import type { ProofLog as LogKind } from "iamreal-protocol/scope.ts";
import type { RedactionKind } from "iamreal-protocol/redactions.ts";
import { fromReact } from "../pages/react.ts";
import { HISTORY_BYTE_LIMIT } from "../redaction-write.ts";
import { type Frame, layout } from "./frame.tsx";

export const REDACTIONS_PATH = "/admin/redactions";
const TITLE = "遮蔽帳號名稱";
const REASON = "依法必須停止提供";
/** The length of a whole anonymous ID (iamreal-protocol/scoped-id.ts). */
export const SCOPED_ID_LENGTH = 52;
/** The longest account the form takes: a Threads username (iamreal-protocol/platforms.ts) and its `@`. */
export const USERNAME_LENGTH = 31;
const kindNames: Record<RedactionKind, string> = { first: "新宣告", refresh: "再次過卡", switch: "更換帳號", blocked: "達更換上限" };

/** What the form has typed in it: the account as typed, with its `@` or not. */
export interface Typed { readonly scopedId: string; readonly username: string }

/**
 * The public redaction log of each kind of proof log, on its data domain (ADR-0027). Written out whole: the check of
 * a deploy build reads the addresses as the code writes them (scripts/deploy-build-checks.ts, PAGE_ADDRESSES).
 */
const REDACTION_LOGS = { production: "https://data.iamreal.tw/proof-log/redactions.jsonl", test: "https://test-data.iamreal.tw/proof-log/redactions.jsonl" } as const;

function PublicLog({ kind, words = "公開的遮蔽紀錄" }: { kind: LogKind; words?: string }) {
  return <p><a href={REDACTION_LOGS[kind]} rel="noreferrer">{words}</a></p>;
}

function Problem({ words }: { words: string }) {
  return <Alert role="alert"><AlertDescription><p>{words}</p></AlertDescription></Alert>;
}

/** The anonymous ID and the account a page is about, as the maintainer checks them. */
function Target({ scopedId, username }: { scopedId: string; username: string }) {
  return <>
    <p>{`匿名編號：${scopedId}`}</p>
    <p>{`Threads 帳號：@${username}`}</p>
  </>;
}

const page = async (frame: Frame, heading: string, body: ReactNode): Promise<string> =>
  layout(heading, frame, await fromReact(<><h1>{heading}</h1>{body}</>));

/**
 * The form, with what `typed` says in it: `missing` and `unmatched` are the
 * proof log's problems a redaction waits on; `problem`, why what was sent
 * last was refused.
 */
/**
 * What a redaction waits on in the proof log: the redaction records with no record (proof-log.ts, `missingRedactionRecords`) and the date files a rebuild matched to no fingerprint;
 * and the bytes of the redaction history with the lines waiting to be published (proof-log.ts, `redactionHistoryBytes`), which come to the limit a redaction is refused at.
 */
export interface Waiting { readonly missing: readonly number[]; readonly unmatched: readonly { key: string; date: string }[]; readonly historyBytes?: number }

const MIB = 2 ** 20;

export async function formPage(frame: Frame, kind: LogKind, typed: Typed, { missing, unmatched, historyBytes = 0 }: Waiting, problem?: string): Promise<string> {
  const used = historyBytes / HISTORY_BYTE_LIMIT;
  return layout(TITLE, frame, await fromReact(<>
    <p className="muted">管理後台　/　系統管理</p>
    <h1>{TITLE}</h1>
    <p>遮蔽帳號名稱會改寫公開的證明紀錄，只用於依法必須停止提供帳號名稱。帳號擁有者要求不顯示時，請用<a href="/admin/accounts">帳號顯示管理</a>；依公文停止顯示時，請用<a href="/admin/display-stops">公文處置</a>。</p>
    {missing.length > 0 && <Alert role="status"><AlertDescription><p>{`已停止收件。遮蔽紀錄缺少對應的原始紀錄，序號：${missing.join("、")}。`}</p></AlertDescription></Alert>}
    {used >= 0.75 && <Alert role="status"><AlertDescription><p>{`遮蔽紀錄已達上限的 ${Math.floor(used * 100)}%：${(Math.floor(historyBytes / MIB * 10) / 10).toFixed(1)} MiB／${HISTORY_BYTE_LIMIT / MIB} MiB，含待公布的行。再寫入的行會超過上限時，就不能再遮蔽或恢復帳號名稱。`}</p></AlertDescription></Alert>}
    {unmatched.length > 0 && <section className="panel">
      <h2>重建後仍沒有對應指紋的日期檔</h2>
      <ul>{unmatched.map(file => <li key={file.key}>{file.date} <code>{file.key}</code></li>)}</ul>
    </section>}
    {problem && <Problem words={problem} />}
    <form method="post" action={`${REDACTIONS_PATH}/preview`} className="panel grid max-w-xl gap-4">
      <Field>
        <FieldLabel htmlFor="scoped_id">匿名編號</FieldLabel>
        <Input id="scoped_id" name="scoped_id" required minLength={SCOPED_ID_LENGTH} maxLength={SCOPED_ID_LENGTH} autoComplete="off" autoCapitalize="off" spellCheck={false}
          defaultValue={typed.scopedId} aria-describedby="scoped_id-hint" className="font-mono max-narrow:text-base" />
        <FieldDescription id="scoped_id-hint">請填完整的匿名編號（52 個字元）。島民編號的開頭可能對到其他卡片。</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="username">Threads 帳號</FieldLabel>
        <Input id="username" name="username" required maxLength={USERNAME_LENGTH} autoComplete="off" autoCapitalize="off" spellCheck={false}
          placeholder="例如 @alice" defaultValue={typed.username} className="max-narrow:text-base" />
      </Field>
      <div>
        <p className="muted">原因</p>
        <p>{REASON}</p>
        <input type="hidden" name="reason" value="law" />
      </div>
      <p><Button type="submit" size="sm">列出受影響的紀錄</Button></p>
    </form>
    <PublicLog kind={kind} />
  </>));
}

/** The preview: each record that is redacted, published or pending, what the redaction does, and the button. */
export function previewPage(frame: Frame, kind: LogKind, scopedId: string, username: string, rows: readonly { seq: number; kind: RedactionKind; pending: boolean }[], confirmation: string): Promise<string> {
  const pending = rows.filter(row => row.pending).length;
  const again = `${REDACTIONS_PATH}?${new URLSearchParams({ scoped_id: scopedId, username: "@" + username })}`;
  return page(frame, "確認遮蔽帳號名稱", <>
    <Target scopedId={scopedId} username={username} />
    <p>{`原因：${REASON}`}</p>
    <section className="panel">
      <p>{`以下是這張卡片列有 @${username} 的紀錄。確認後，本網站會遮蔽每筆紀錄中的這個帳號名稱。遮蔽原因是依法必須停止提供，每一筆都會留下公開的遮蔽紀錄。`}</p>
      <p><strong>{`受影響的紀錄：共 ${rows.length} 筆，已公布 ${rows.length - pending} 筆，待公布 ${pending} 筆。`}</strong></p>
      <ul className="grid gap-1">{rows.map(row => <li key={row.seq} className="flex flex-wrap items-center gap-2">
        {`第 ${row.seq} 筆（${kindNames[row.kind]}）`}
        <Badge variant={row.pending ? "outline" : "secondary"}>{row.pending ? "待公布" : "已公布"}</Badge>
      </li>)}</ul>
    </section>
    <section className="panel">
      <h2>確認後</h2>
      <ul className="grid gap-1">
        <li>證明紀錄：本網站從這些紀錄移除帳號名稱和隨機數，留下帳號的承諾。證明、紀錄的結果和順序不變。遮蔽前已下載證明紀錄的人，仍留有帳號名稱和隨機數。</li>
        <li>這張卡片：島民證明頁的紀錄仍列出日期和當時做的事，不顯示這個帳號名稱。卡片目前的帳號就是這個帳號時，頁面改顯示「這個帳號名稱已停止公開。」，查詢頁也不再列出這張島民證明。</li>
        <li>{`之後的過卡：遮蔽期間，本網站拒收這張卡片列有 @${username} 的過卡。`}</li>
        <li>公開留痕：已公布的紀錄，確認後在遮蔽紀錄各寫入一行。待公布的紀錄，在該筆紀錄首次公布時寫入這一行。</li>
      </ul>
      <p>恢復需要原本的帳號名稱和每一筆的隨機數。</p>
      <form method="post" action={`${REDACTIONS_PATH}/confirm`} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="scoped_id" value={scopedId} />
        <input type="hidden" name="username" value={username} />
        <input type="hidden" name="reason" value="law" />
        <input type="hidden" name="confirmation" value={confirmation} />
        <Button type="submit" size="sm">確認遮蔽</Button>
        <a href={again}>返回修改</a>
      </form>
    </section>
    <PublicLog kind={kind} />
  </>);
}

/** A pair already redacted: how many lines each record has in the redaction log, which a restoration sends. */
export function withheldPage(frame: Frame, kind: LogKind, scopedId: string, username: string, rows: readonly { seq: number; history: number }[]): Promise<string> {
  return page(frame, TITLE, <>
    <Target scopedId={scopedId} username={username} />
    <p>{`這張卡片的 @${username} 已經遮蔽。`}</p>
    <ul>{rows.map(row => <li key={row.seq}>{`第 ${row.seq} 筆的遮蔽與恢復紀錄共 ${row.history} 行（含待公布的行）。`}</li>)}</ul>
    <PublicLog kind={kind} />
    <p><a href={REDACTIONS_PATH}>回到遮蔽帳號名稱</a></p>
  </>);
}

/** What a redaction or a restoration did: how many lines of the redaction log are public now, and how many wait for their record. */
export function donePage(frame: Frame, kind: LogKind, restored: boolean, { published, deferred, skipped }: { published?: number; deferred?: number; skipped?: number }): Promise<string> {
  return page(frame, TITLE, <>
    <p>{restored ? "已恢復帳號名稱。" : "已遮蔽帳號名稱。"}</p>
    {published !== undefined && <p>{`已寫入公開的遮蔽紀錄：${published} 筆。下一次公布時寫入：${deferred} 筆。`}</p>}
    {skipped ? <p>{`已略過上一代證明紀錄留下的日期檔：${skipped} 份。`}</p> : null}
    <PublicLog kind={kind} words="查看公開的遮蔽紀錄" />
    <p><a href={REDACTIONS_PATH}>回到遮蔽帳號名稱</a></p>
  </>);
}

/** A refused restoration: it repeats none of what was sent, the openings least of all. */
export function restoreProblemPage(frame: Frame, words: string): Promise<string> {
  return page(frame, TITLE, <><p>{words}</p><p><a href={REDACTIONS_PATH}>返回</a></p></>);
}
