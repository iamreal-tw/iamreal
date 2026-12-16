// The two lists a maintainer decides on (designers, Threads confirmations):
// the rows as the server writes them, and as the browser draws them again
// after a decision (review-ui/decisions.tsx). One view for both, so that the page
// reads the same before and after its script runs. Its words are
// design/copy/studio.md's ("審核頁", "設計師帳號處理"), line for line
// (test/copy.test.ts). This file touches no binding and sends nothing.
import { Button } from "iamreal-ui/button.tsx";
import type { ReactNode, Ref } from "react";
import { DECISION_COPY, minuteOf } from "./decisions.ts";

/** A request to confirm a Threads name: a first one (`previous` null) or a change. */
export interface RegistrationRow {
  readonly designer: string;
  readonly threads: string;
  readonly code: string;
  readonly requested: number;
  readonly previous: string | null;
}

/** A designer's account as the list shows it. */
export interface DesignerRow {
  readonly email: string;
  readonly threads: string | null;
  readonly designer: string;
}

/** What one list holds: what the page writes into it, and reads again after a decision. */
export type ReviewData =
  | { readonly list: "registrations"; readonly rows: readonly RegistrationRow[] }
  | { readonly list: "designers"; readonly rows: readonly DesignerRow[]; readonly disabled: number };

export type Row = RegistrationRow | DesignerRow;

/** What a button asks: a first confirmation is sent at once, the others open the dialog first. */
export type Decision = "register" | "change" | "reject" | "disable";

export const isDesigner = (row: Row): row is DesignerRow => "email" in row;

/** The fields a decision on `row` sends, as its form holds them. */
export function fieldsOf(row: Row): [string, string][] {
  return isDesigner(row)
    ? [["email", row.email], ["designer", row.designer], ["threads", row.threads ?? ""]]
    : [["designer", row.designer], ["threads", row.threads], ["code", row.code], ["requested", String(row.requested)]];
}

/** A row's identity: the same request in a fresh list has the same key. */
export const keyOf = (row: Row): string => new URLSearchParams(fieldsOf(row)).toString();

/** Where a decision on `row` is sent. */
export function actionOf(row: Row, decision: Decision): string {
  return isDesigner(row) ? "/admin/designers/disable" : `/admin/registrations/${decision === "reject" ? "reject" : "confirm"}`;
}

/** What the list says above its rows. */
export function summaryOf(data: ReviewData): string {
  if (data.list === "designers") {
    return `${data.rows.length === 0 ? "現在沒有設計師帳號。" : `設計師帳號：${data.rows.length} 個。`}已停用的帳號：${data.disabled} 個。`;
  }
  return data.rows.length === 0 ? "目前沒有待確認的 Threads 帳號。" : "請核對傳送私訊的 Threads 帳號和訊息中的代碼。申請時間是台灣時間。";
}

/** The facts a maintainer checks: on the row, and again in the dialog. */
export function Facts({ row }: { row: Row }) {
  if (isDesigner(row)) {
    return <div className="facts"><h2>{row.email}</h2>
      <p>{`Threads 帳號：${row.threads === null ? "尚未確認" : `@${row.threads}`}`}</p>
      <p>{`設計師編號：${row.designer}`}</p></div>;
  }
  return <div className="facts"><div><p className="note">{row.previous === null ? "首次確認（含註冊）" : "更換 Threads 帳號"}</p>
    <h2>{`@${row.threads}`}</h2>
    {row.previous === null ? null : <p>{`原帳號：@${row.previous}`}</p>}</div>
    <p>代碼：<strong>{row.code}</strong></p>
    <p>{`申請時間：${minuteOf(row.requested)}`}</p></div>;
}

/** What the dialog says under the row it repeats: what disabling an account does, or what to check. */
export function DecisionNote({ disable }: { disable: boolean }) {
  return disable ? <>
    <p><strong>停用後無法恢復。</strong></p>
    <p>設計師後台會刪除 Email、Threads 帳號資料、設計師編號、登入狀態、所有作品和授權資料。</p>
    <p>設計師後台的停用紀錄只保留 Email 的雜湊和停用時間。同一個 Email 無法再登入或註冊。</p>
    <p>這個帳號上架的卡面都會停止提供，其他持卡人不能再選用。已下架或被禁止使用的卡面維持原狀，其他卡面在已經選用的島民證明上照常顯示。仍在架的卡面會繼續列在公開清單上，顯示設計師編號和目前的署名。</p>
  </> : <p>請核對傳送私訊的 Threads 帳號和訊息中的代碼。</p>;
}

/** The dialog's box to tick before disabling, and its button that goes back. */
export const DIALOG_WORDS = { confirm: "確定停用這個帳號", cancel: "取消" } as const;

/** One line of the list: a request still to decide, or what became of one. */
export type Entry =
  | { readonly kind: "row"; readonly key: string; readonly row: Row }
  /** A decision whose outcome is not known, or whose list could not be read again: only a fresh read, never the request again. */
  | { readonly kind: "lookup"; readonly key: string; readonly row: Row; readonly message: string; readonly outcome: string; readonly done: boolean }
  /** A row a fresh list replaced, kept apart to compare until closed. */
  | { readonly kind: "previous"; readonly key: string; readonly row: Row; readonly message: string }
  /** The outcome of a decision, where its row was. */
  | { readonly kind: "notice"; readonly key: string; readonly message: string };

export const entriesOf = (data: ReviewData): Entry[] => data.rows.map((row) => ({ kind: "row", key: keyOf(row), row }));

/** How the browser's script runs the list; the server writes none of it. */
export interface Controls {
  readonly busy: Decision | "retry" | null;
  /** The line whose button was pressed, while its decision or its fresh read is sent. */
  readonly sending: string | null;
  readonly decide: (entry: Entry & { kind: "row" }, decision: Decision) => void;
  readonly retry: (entry: Entry & { kind: "lookup" }) => void;
  readonly dismiss: (entry: Entry & { kind: "previous" }) => void;
  /** The outcome to move the focus to, once drawn. */
  readonly focus: string | null;
  readonly focusRef: Ref<HTMLParagraphElement>;
}

function Result({ entry, controls }: { entry: Entry & { message: string }; controls?: Controls }) {
  return <p className="decision-result" role="status" tabIndex={-1} ref={controls?.focus === entry.key ? controls.focusRef : undefined}>{entry.message}</p>;
}

/** The word of a decision's button, on its row and in its dialog alike (design/copy/studio.md: the dialog's button keeps the list's word). */
export const BUTTON_WORDS: Readonly<Record<Decision, string>> = { register: "確認", change: "確認", reject: "拒絕", disable: "停用" };

function Buttons({ entry, controls }: { entry: Entry & { kind: "row" }; controls?: Controls }) {
  const { row } = entry;
  const press = (decision: Decision) => controls ? () => controls.decide(entry, decision) : undefined;
  const disabled = controls !== undefined && controls.busy !== null;
  // A first confirmation is sent from here: while it is, its button says so.
  const label = (decision: Decision, word: string): ReactNode =>
    controls?.busy === decision && controls.sending === entry.key ? DECISION_COPY.busy : word;
  if (isDesigner(row)) {
    return <Button type="button" variant="outline" size="sm" data-decision="disable" disabled={disabled} onClick={press("disable")}>{BUTTON_WORDS.disable}</Button>;
  }
  const confirm: Decision = row.previous === null ? "register" : "change";
  return <>
    <Button type="button" size="sm" data-decision={confirm} disabled={disabled} onClick={press(confirm)}>{label(confirm, BUTTON_WORDS[confirm])}</Button>
    <Button type="button" variant="outline" size="sm" data-decision="reject" disabled={disabled} onClick={press("reject")}>{BUTTON_WORDS.reject}</Button>
  </>;
}

/** The list: its summary and its lines. `controls` is the browser's; without it, the buttons do nothing. */
export function ReviewList({ data, entries, controls }: { data: ReviewData; entries: readonly Entry[]; controls?: Controls }) {
  return <div id="review-list">
    <p>{summaryOf(data)}</p>
    <ul className="decisions">
      {entries.map((entry) => {
        switch (entry.kind) {
          case "row":
            return <li key={entry.key} data-key={entry.key}>
              <Facts row={entry.row} />
              <form method="post" action={actionOf(entry.row, "change")} onSubmit={(e) => e.preventDefault()}>
                {fieldsOf(entry.row).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                <Buttons entry={entry} controls={controls} />
              </form></li>;
          case "lookup":
            return <li key={entry.key} data-key={entry.key} className="lookup">
              <Facts row={entry.row} />
              <Result entry={entry} controls={controls} />
              <Button type="button" variant="outline" size="sm" disabled={controls?.busy != null} onClick={controls ? () => controls.retry(entry) : undefined}>
                {controls?.busy === "retry" && controls.sending === entry.key ? DECISION_COPY.busy : DECISION_COPY.retry}</Button></li>;
          case "previous":
            return <li key={entry.key} data-key={entry.key} className="previous">
              <strong>{DECISION_COPY.previous}</strong>
              <Facts row={entry.row} />
              <Result entry={entry} controls={controls} />
              <Button type="button" variant="outline" size="sm" onClick={controls ? () => controls.dismiss(entry) : undefined}>{DECISION_COPY.close}</Button></li>;
          case "notice":
            return <li key={entry.key} data-key={entry.key}><Result entry={entry} controls={controls} /></li>;
        }
      })}
    </ul>
  </div>;
}

/** The list's data as a page carries it: JSON that cannot close its script element. */
export const dataScript = (data: ReviewData): string => JSON.stringify(data).replaceAll("<", "\\u003c");
