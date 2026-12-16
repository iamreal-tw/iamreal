// The declaration summary (spec/declaration-summary.md) against
// spec/vectors/declaration-summary.json, the file every implementation of it
// reads.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dayOf, parseDay } from "../src/date.ts";
import { type SummaryCard, type SummaryRecord, declarationSummary, declarationSummaryWriter, summaryCards } from "../src/declaration-summary.ts";
import { RULES_VERSION } from "../src/record-rules.ts";
import { summaryRecordsOf } from "./summary-records.ts";
import { vectors } from "./vectors.ts";

const v = vectors("declaration-summary.json");
const ruleCases = vectors("record-rules.json").cases;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const caseOf = (name: string): Json => ruleCases.find((c: Json) => c.name === name);

describe("declaration-summary.json: the version of the rules its results were computed by", () => {
  test("it is the version of record-rules.json and of this implementation", () => {
    assert.equal(v.spec, "declaration-summary");
    assert.equal(v.rules_version, vectors("record-rules.json").rules_version);
    assert.equal(v.rules_version, RULES_VERSION);
  });
});

describe("declaration-summary.json: the summary of the first records of a case", () => {
  for (const s of v.summaries as Json[]) {
    test(`${s.name} (${s.count} of "${s.record_rules_case}")`, () => {
      const c = caseOf(s.record_rules_case);
      assert.ok(c !== undefined, "the case is in record-rules.json");
      assert.equal(c.proof_log, s.proof_log);
      const records = summaryRecordsOf(c, s.count);
      assert.equal(declarationSummary(s.proof_log, records), s.content);
      // One row at a time, the cards in the order summaryCards gives them.
      const write = declarationSummaryWriter(s.proof_log);
      assert.equal(summaryCards(records).map(write).join(""), s.content);
      // `cards` is the file's rows as JSON.
      assert.deepEqual(
        s.content === "" ? [] : s.content.trimEnd().split("\n").map((line: string) => JSON.parse(line)),
        s.cards,
      );
    });
  }

  test("the vectors cover both proof logs, the empty proof log, and every kind", () => {
    const summaries = v.summaries as Json[];
    assert.ok(summaries.some((s) => s.proof_log === "production") && summaries.some((s) => s.proof_log === "test"));
    assert.ok(summaries.some((s) => s.count === 0 && s.content === ""));
    const kinds = new Set<string>();
    for (const s of summaries) for (const r of summaryRecordsOf(caseOf(s.record_rules_case), s.count)) for (const k of r.changes) kinds.add(k.kind);
    assert.deepEqual([...kinds].sort(), ["first", "refresh", "switch", "withdraw"]);
    // Records the rules do not take are among the inputs, and change nothing.
    assert.ok(summaries.some((s) => caseOf(s.record_rules_case).results.slice(0, s.count).some((r: Json) => !r.valid)));
  });
});

const ID = "QSP7N676SN000000000000000000000000000000000000000000";
const d = (s: string): number => parseDay(s)!;
const card = (accounts: Record<string, { username: string; from: string; to: string | null }[]>, more: Partial<SummaryCard> = {}): SummaryCard => ({
  scopedId: ID,
  first: d("2026-01-01"),
  lastCardProof: d("2026-01-02"),
  accounts: new Map(Object.entries(accounts).map(([p, spans]) => [p, spans.map((s) => ({ username: s.username, from: d(s.from), to: s.to === null ? null : d(s.to) }))])),
  ...more,
});

for (const { scoped_id: scopedId, content } of v.scoped_id_format as { scoped_id: string; content: string | null }[]) {
  test(`declaration summary scoped ID at the format boundary (${content === null ? "rejected" : "accepted"})`, () => {
    const summary = () => declarationSummary("production", [{ scopedId, date: d("2026-01-01"), changes: [{ platform: "threads", kind: "first", username: "alice" }] }]);
    if (content === null) assert.throws(summary, /scoped_id/);
    else assert.equal(summary(), content);
  });
}

describe("writing a row", () => {
  test("platforms in ascending order of their ID, whatever order they are given in; a platform without a span is not written", () => {
    const row = declarationSummaryWriter("test")(
      card({ threads: [{ username: "alice", from: "2026-01-01", to: null }], "test-example": [{ username: "a-b", from: "2026-01-02", to: null }], other: [] }),
    );
    assert.equal(
      row,
      `{"scoped_id":"${ID}","first":"2026-01-01","last_card_proof":"2026-01-02","accounts":{"test-example":[{"username":"a-b","from":"2026-01-02","to":null}],"threads":[{"username":"alice","from":"2026-01-01","to":null}]}}\n`,
    );
  });

  test("a history the rules cannot leave is written as it is: the format checks each value by itself", () => {
    const row = declarationSummaryWriter("production")(card({}, { first: d("2026-02-01"), lastCardProof: d("2026-01-01") }));
    assert.equal(row, `{"scoped_id":"${ID}","first":"2026-02-01","last_card_proof":"2026-01-01","accounts":{}}\n`);
  });

  test("a value outside its format is refused; the message names the item, not the card or the value", () => {
    const write = declarationSummaryWriter("production");
    const span = (username: string) => ({ threads: [{ username, from: "2026-01-01", to: null }] });
    // Dates the specification cannot write, as day numbers: parseDay reads none of them.
    const withSpan = (from: number, to: number | null): SummaryCard => ({ ...card({}), accounts: new Map([["threads", [{ username: "alice", from, to }]]]) });
    const refused: [SummaryCard, string][] = [
      [card(span("alice"), { scopedId: ID.toLowerCase() }), "scoped_id"],
      [card(span("alice"), { scopedId: ID.slice(1) }), "scoped_id"],
      [card(span("alice"), { first: dayOf(1999, 12, 31) }), "first"],
      [card(span("alice"), { first: 1.5 }), "first"],
      [card(span("alice"), { lastCardProof: dayOf(2050, 1, 1) }), "last_card_proof"],
      [card({ "test-example": [{ username: "a-b", from: "2026-01-01", to: null }] }), "accounts"],
      [card(span("Alice")), "accounts"],
      [withSpan(dayOf(2050, 1, 1), null), "accounts"],
      [withSpan(d("2026-01-01"), dayOf(1999, 1, 1)), "accounts"],
    ];
    for (const [c, item] of refused) assert.throws(() => write(c), new RegExp(`^Error: declaration summary: ${item} of a card is not in its format$`), item);
  });
});

describe("laying out the records", () => {
  const rec = (date: string, ...changes: [string, string, string | null][]): SummaryRecord => ({
    scopedId: ID,
    date: d(date),
    changes: changes.map(([platform, kind, username]) => ({ platform, kind: kind as SummaryRecord["changes"][number]["kind"], username })),
  });

  test("a kind the rules give in no such case stops with an error", () => {
    const cases: [SummaryRecord[], RegExp][] = [
      [[rec("2026-01-01", ["threads", "first", "alice"]), rec("2026-01-02", ["threads", "withdraw", null]), rec("2026-01-03", ["threads", "first", "bob"])], /a first on a platform that has had an account/],
      [[rec("2026-01-01", ["threads", "first", "alice"]), rec("2026-01-02", ["threads", "withdraw", null]), rec("2026-01-03", ["threads", "withdraw", null])], /a withdraw on a platform without an open span/],
      [[rec("2026-01-01", ["threads", "withdraw", null])], /a withdraw on a platform without an open span/],
      [[rec("2026-01-01", ["threads", "switch", "alice"])], /a switch on a platform that has never had an account/],
      [[rec("2026-01-01", ["threads", "refresh", "alice"])], /a refresh on a platform that has never had an account/],
      [[rec("2026-01-01", ["threads", "first", "alice"]), rec("2026-01-02", ["threads", "refresh", "bob"])], /a refresh of another account than the open span's/],
      [[rec("2026-01-01", ["threads", "first", null])], /a first without an entry/],
      [[rec("2026-01-01", ["threads", "first", "alice"]), rec("2026-01-02", ["threads", "switch", null])], /a switch without an entry/],
    ];
    for (const [records, error] of cases) assert.throws(() => summaryCards(records), error);
  });

  test("the input is not changed, and the same input gives the same cards", () => {
    const records = [rec("2026-01-01", ["threads", "first", "alice"]), rec("2026-01-02", ["threads", "switch", "bob"])];
    const copy = structuredClone(records);
    const first = summaryCards(records);
    assert.deepEqual(records, copy);
    assert.deepEqual(summaryCards(records), first);
  });
});
