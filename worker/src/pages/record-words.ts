// What one valid record did on one platform, in words: a row of the record on
// the page of a card (design/copy/proof-page.md, section 3) and a row of the
// list of 所有島民證明 (design/copy/proof-log-page.md, 清單). The page of a
// card writes the accounts, each kind as the "對外：" line of its entry in
// GLOSSARY.md; the list writes the same kinds without the accounts, so that a
// visitor scrolling it is not shown a list of accounts: they are on the page
// of each card the rows link to.
import type { HistoryRow } from "../page-data.ts";
import { Html, html } from "./html.ts";

/**
 * One row of the page of a card, with its accounts. After a withdrawal,
 * giving the place to the account withdrawn again is 再次表示, and to another
 * one is written as a change from the account withdrawn. A row there are no
 * words for stops the page, rather than leave the row blank.
 */
export function recordWords(row: HistoryRow, account: (name: string) => Html = (name) => html`@${name}`): Html {
  if (row.redacted) return html`${listWords(row)}`;
  const { kind, before, after } = row;
  if (kind === "first" && after !== null) return html`表示 ${account(after)} 是台灣人`;
  if (kind === "refresh" && !row.afterWithdrawal) return html`用自然人憑證再次簽署，帳號沒有改`;
  if (kind === "refresh" && row.afterWithdrawal && after !== null) return html`再次表示 ${account(after)} 是台灣人`;
  if (kind === "switch" && before !== null && after !== null) return html`從 ${account(before)} 改成 ${account(after)}`;
  if (kind === "withdraw" && before !== null) return html`停用 ${account(before)} 的島民證明`;
  throw new Error("pages: no words for a row of the history");
}

/**
 * One row of the list of 所有島民證明: the same kinds, no account. A change
 * after a withdrawal is a change, as on the page of a card.
 */
export function listWords(row: HistoryRow): string {
  const { kind } = row;
  if (kind === "first") return "取得島民證明";
  if (kind === "refresh") return row.afterWithdrawal ? "恢復之前停用的島民證明" : "用自然人憑證再次簽署，帳號沒有改";
  if (kind === "switch") return "改成別的帳號";
  if (kind === "withdraw") return "停用島民證明";
  throw new Error("pages: no words for a row of the list");
}
