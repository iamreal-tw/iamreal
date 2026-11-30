// What one valid record did on one platform, in words: a row of the record on
// the page of a card (design/copy/proof-page.md, section 3) and a row of the
// proof log page's list (design/copy/proof-log-page.md, 清單). The two use the
// same words for the same kinds, each the "對外：" line of its entry in
// GLOSSARY.md; the proof log page also names the platform before the first
// account, since its rows are of many cards.
import type { HistoryRow } from "../page-data.ts";
import { Html, html } from "./html.ts";

/** How a page writes the accounts of a row. */
export interface RowStyle {
  /** The first account of the row. */
  account(name: string): Html;
  /** The account after 改成. */
  changedTo(name: string): Html;
}

/** The page of a card's: `@name`. */
export const ON_A_CARD: RowStyle = { account: (name) => html`@${name}`, changedTo: (name) => html`@${name}` };

/** The proof log page's: the first account with its platform, the accounts in bold. */
export function onTheProofLog(platformName: string): RowStyle {
  return { account: (name) => html`${platformName} 的 <b>@${name}</b>`, changedTo: (name) => html`<b>@${name}</b>` };
}

/**
 * One row. After a withdrawal, giving the place to the account withdrawn
 * again is 再次表示, and to another one is written as a change from the
 * account withdrawn. A row there are no words for stops the page, rather
 * than leave the row blank.
 */
export function recordWords(row: HistoryRow, a: RowStyle): Html {
  const { kind, before, after } = row;
  if (kind === "first" && after !== null) return html`表示 ${a.account(after)} 是台灣人`;
  if (kind === "refresh" && !row.afterWithdrawal) return html`用自然人憑證再次確認，帳號沒有改`;
  if (kind === "refresh" && row.afterWithdrawal && after !== null) return html`再次表示 ${a.account(after)} 是台灣人`;
  if (kind === "switch" && before !== null && after !== null) return html`從 ${a.account(before)} 改成 ${a.changedTo(after)}`;
  if (kind === "withdraw" && before !== null) return html`拿掉 ${a.account(before)}`;
  throw new Error("pages: no words for a row of the history");
}
