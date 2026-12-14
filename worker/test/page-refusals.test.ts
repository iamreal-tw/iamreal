// What the code of the pages (src/pages/) refuses to write, called directly in
// Node with the data a page is given: an account that is not a Threads
// username, a row of the history the page has no words for (on the page of
// a card, and in the list of 所有島民證明), the page of a short ID with no
// card. Each stops the page with an error rather than put
// the account in a link or an embed, leave a row blank, or write a page of
// nothing; the Worker answers 500 (README.md, 頁面和檔案). The Worker
// never gives a page such data (it reads the account in the address, and
// the views hold what the record rules wrote), so no request reaches these
// checks; the Go backend's test of the same (e159ab9:server/pages/pages_test.go,
// TestRenderAlone, its second half) called its pages directly too.
//
// Each refusal is next to the same page with the data a page is given,
// which is written: what stops the page is the one thing changed.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { copySection } from "./copy.ts";

// The files of the pages are loaded by a path the type check of the tests
// does not follow: their types import src/page-data.ts, and through it the
// proof log's object, which only the Worker's own type check knows
// (README.md, 型別檢查). What this test gives them and reads back is
// written here: the fields of src/page-data.ts and src/pages/layout.ts it
// uses.
interface HistoryRow {
  readonly date: number;
  readonly platform: string;
  readonly kind: string;
  readonly afterWithdrawal: boolean;
  readonly before: string | null;
  readonly after: string | null;
}
interface PageCard {
  readonly scopedId: string;
  readonly lastCardProof: number;
  readonly slots: readonly { readonly platform: string; readonly current: string | null }[];
  readonly history: readonly HistoryRow[];
}
interface Site {
  readonly testProofLogClearedOn: string | null;
  readonly host: string;
}
interface Document {
  readonly content: { toString(): string };
}
const load = async <T>(file: string): Promise<T> => (await import(new URL(`../src/pages/${file}`, import.meta.url).href)) as T;
const { accountPage } = await load<{ accountPage(username: string, data: { today: number; cards: readonly unknown[] }): Promise<Document> }>("account.tsx");
const { hangPage } = await load<{ hangPage(site: Site, short: string, account: string): Promise<Document> }>("hang.tsx");
const { proofPage } = await load<{ proofPage(site: Site, shortId: string, data: { today: number; cards: readonly PageCard[] }): Promise<Document> }>("proof-page.tsx");
const { proofLogPage } = await load<{
  proofLogPage(v: { counts: { declared: number; recent: number }; rows: readonly (HistoryRow & { seq: number; scopedId: string })[]; more: boolean; after: boolean; badQuery: string | null }): Promise<Document>;
}>("proof-log-page.tsx");

const site: Site = { testProofLogClearedOn: "2026-11-07", host: "test.iamreal.tw" };
const today = parseDay("2026-11-18")!;
const SHORT = "7K2Q9FM4XD";
const SCOPED_ID = `${SHORT}${"0".repeat(42)}`;

/** Accounts that are not a Threads username in its one spelling: a capital letter, markup, the empty name. */
const NOT_NAMES = ["Alice", `a"/><script>`, ""];

/** A card whose account on Threads is `account`, declared on `today` with one record. */
function cardOf(account: string, history?: readonly HistoryRow[]): PageCard {
  return {
    scopedId: SCOPED_ID,
    lastCardProof: today,
    slots: [{ platform: "threads", current: account }],
    history: history ?? [{ date: today, platform: "threads", kind: "first", afterWithdrawal: false, before: null, after: account }],
  };
}

describe("the page of an account", () => {
  test("is written for a Threads username", async () => {
    assert.ok((await accountPage("alice", { today, cards: [] })).content.toString().includes("@alice"));
  });
  for (const name of NOT_NAMES) {
    test(`is not written for ${JSON.stringify(name)}`, async () => {
      await assert.rejects(accountPage(name, { today, cards: [] }), /^Error: pages: the account is not in the Threads format$/);
    });
  }
});

describe("the page to hang a proof", () => {
  test("is written for a Threads username", async () => {
    assert.ok((await hangPage(site, SHORT, "alice")).content.toString().includes('href="https://www.threads.com/@alice"'));
  });
  for (const name of NOT_NAMES) {
    test(`is not written for ${JSON.stringify(name)}`, async () => {
      await assert.rejects(hangPage(site, SHORT, name), /^Error: pages: the account is not in the Threads format$/);
    });
  }
});

describe("the page of a card", () => {
  test("is written for a card whose account is a Threads username, with a row the page has words for", async () => {
    const page = (await proofPage(site, SHORT, { today, cards: [cardOf("alice")] })).content.toString();
    assert.ok(page.includes('src="https://www.threads.com/@alice/embed/"'));
    assert.ok(page.includes("表示 @alice 是台灣人"));
  });

  for (const name of NOT_NAMES) {
    test(`is not written for a card whose account is ${JSON.stringify(name)}`, async () => {
      await assert.rejects(() => proofPage(site, SHORT, { today, cards: [cardOf(name)] }), /^Error: pages: a card has an account that is not a Threads username$/);
    });
    test(`is not written when one of several cards has ${JSON.stringify(name)}`, async () => {
      const other = { ...cardOf(name), scopedId: `${SHORT}${"1".repeat(42)}` };
      await assert.rejects(() => proofPage(site, SHORT, { today, cards: [cardOf("alice"), other] }), /^Error: pages: a card has an account that is not a Threads username$/);
    });
  }

  test("is not written for a short ID with no card", async () => {
    await assert.rejects(() => proofPage(site, SHORT, { today, cards: [] }), /^Error: pages: no card for the short ID$/);
  });

  /** Rows the page has no words for: a kind it does not know, and known kinds without the account their words name. */
  const NO_WORDS: [string, HistoryRow][] = [
    ["a kind it does not know", { date: today, platform: "threads", kind: "something new", afterWithdrawal: false, before: null, after: "alice" }],
    ["a first declaration of no account", { date: today, platform: "threads", kind: "first", afterWithdrawal: false, before: null, after: null }],
    ["a switch from no account", { date: today, platform: "threads", kind: "switch", afterWithdrawal: false, before: null, after: "alice" }],
    ["a withdrawal of no account", { date: today, platform: "threads", kind: "withdraw", afterWithdrawal: false, before: null, after: null }],
  ];
  for (const [what, row] of NO_WORDS) {
    test(`is not written with a row of the history that is ${what}`, async () => {
      const first = cardOf("alice").history[0]!;
      await assert.rejects(() => proofPage(site, SHORT, { today, cards: [cardOf("alice", [row, first])] }), /^Error: pages: no words for a row of the history$/);
    });
  }
});

describe("the proof log page", () => {
  const logOf = (...rows: HistoryRow[]): Promise<Document> =>
    proofLogPage({ counts: { declared: 1, recent: 1 }, rows: rows.map((row, i) => ({ ...row, seq: rows.length - i, scopedId: SCOPED_ID })), more: false, after: false, badQuery: null });
  const first: HistoryRow = { date: today, platform: "threads", kind: "first", afterWithdrawal: false, before: null, after: "alice" };

  test("is written with rows the page has words for, no account named", async () => {
    const page = (await logOf(first)).content.toString();
    // proof-log-page.md, 清單: the row the table writes for 新宣告.
    const words = /^\| 新宣告 \| (.*?) \|$/m.exec(copySection("proof-log-page.md", "清單"))?.[1];
    assert.ok(words !== undefined && page.includes(words) && !page.includes("alice"));
  });

  // The list names no account (proof-log-page.md, 清單), so a known kind is
  // written whatever its accounts; only a kind it does not know has no words.
  test("is not written with a row that is a kind it does not know", async () => {
    await assert.rejects(logOf({ ...first, kind: "something new" }, first), /^Error: pages: no words for a row of the list$/);
  });
});
