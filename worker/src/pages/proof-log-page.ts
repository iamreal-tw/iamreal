// The page 所有島民證明 (/proof-log): design/copy/proof-log-page.md. Every
// valid record on Threads, by its place in the proof log, the latest first,
// 50 at a time, each row without its accounts; the link 更多 carries the `seq`
// of the last one listed, and with the page's script (site/more.js) it lists
// the next ones below them instead of going to another page. Below the list and 更多 (proof-log-page.md, 下載),
// 下載全部的證明紀錄 goes to the part of iamreal-verify's README about
// downloading: the proof log is on the data domain (ADR-0027), not under
// /proof-log/. This file only turns data into HTML; the Worker
// (src/visitor.ts) reads the address and the proof log.
import { createElement as h } from "react";
import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import type { Counts, LogRow } from "../page-data.ts";
import { Html, html, thousands } from "./html.ts";
import type { Document } from "./layout.ts";
import { Button } from "iamreal-ui/button.ts";
import { InputGroup, InputGroupAddon, InputGroupInput } from "iamreal-ui/input-group.ts";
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
 * why. NUL, which HTML does not allow, is written as U+FFFD (./html.ts).
 */
function lookup(badQuery: string | null): Html {
  const bad = badQuery !== null;
  return fromReact(
    h("section", { className: "query" },
      h("form", { method: "get", action: "/proof-log" },
        h("p", null, h("label", { htmlFor: "q" }, "查一個 Threads 帳號")),
        h("p", { className: "field" },
          h(InputGroup, null,
            h(InputGroupAddon, null, "@"),
            h(InputGroupInput, {
              type: "text", id: "q", name: "q", defaultValue: (badQuery ?? "").replaceAll("\0", "\uFFFD"),
              autoComplete: "off", autoCapitalize: "none", spellCheck: false,
              "aria-invalid": bad ? true : undefined, "aria-describedby": bad ? BAD : undefined,
            })),
          " ",
          h(Button, { type: "submit" }, "查")),
        bad ? h("p", { className: "small bad", id: BAD }, "Threads 的帳號名稱只有英文字母、數字、句點和底線。") : null)));
}

export function proofLogPage(v: ProofLogView): Document {
  const empty = v.rows.length === 0 && !v.after;
  const last = v.rows[v.rows.length - 1];
  const list = empty
    ? html`
<p class="none">還沒有任何島民證明。</p>`
    : html`
<ol class="rows">${
        v.rows.length === 0
          ? new Html("")
          : html`
${v.rows.map((row) => html`<li><a href="/p/${shortId(row.scopedId)}"><time>${formatDay(row.date)}</time> <span class="id-line">島民編號 <span class="id">${shortId(row.scopedId)}</span> 開頭</span> <span class="what">${listWords(row)}</span></a></li>`)}`
      }
</ol>${
        v.more && last !== undefined
          ? html`
<p class="more"><a href="/proof-log?after=${last.seq}#${LIST}" data-waiting="讀取中……" data-failed="現在無法載入更多，請稍後再試。" data-added="多了 {n} 筆。">更多</a></p>
<p class="said" role="status"></p>`
          : new Html("")
      }`;
  const content = html`<div class="head">
<h1 class="title">所有島民證明</h1>
${lookup(v.badQuery)}
<section class="numbers">
<p>現在有 ${thousands(v.counts.declared)} 張寫著 Threads 帳號的島民證明，其中 ${thousands(v.counts.recent)} 張在過去三個月內用自然人憑證簽署過。</p>${
    empty
      ? new Html("")
      : html`
<p class="small">點進一列，可以看到那張島民證明寫的帳號。</p>`
  }
</section>
</div>
<section class="log" id="${LIST}">${
    v.after
      ? html`
<p class="latest"><a href="/proof-log#${LIST}">回到最新的</a></p>`
      : new Html("")
  }${list}
<p class="download"><a href="${DOWNLOAD}">下載全部的證明紀錄</a> <a href="/verify">如何驗證證明紀錄</a></p>
</section>`;
  return { title: "所有島民證明", kind: "proof_log", more: true, content };
}
