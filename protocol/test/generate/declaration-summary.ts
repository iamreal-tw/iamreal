// Writes spec/vectors/declaration-summary.json (spec/declaration-summary.md).
// Run in protocol/:
//   node --experimental-strip-types test/generate/declaration-summary.ts
// Every summary is written here by hand, from the events and results of a
// case of spec/vectors/record-rules.json. Before writing, each is computed
// with src/declaration-summary.ts from that case; if one differs, nothing
// is written.
import { readFileSync, writeFileSync } from "node:fs";
import { parseDay } from "../../src/date.ts";
import { type SummaryCard, declarationSummary, declarationSummaryWriter } from "../../src/declaration-summary.ts";
import { summaryRecordsOf } from "../summary-records.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const ruleVectors: Json = JSON.parse(readFileSync(new URL("../../../spec/vectors/record-rules.json", import.meta.url), "utf8"));

/** A span by hand: username, from, to (null while open). */
type S = [string | null, string, string | null];
/** A card by hand: its letter (the cards of a case, A, B, C… in the order they first appear in its events), first, last card proof, spans and switch counts. */
type C = [string, string, string, Record<string, S[]>, Record<string, number>];

const summary = (record_rules_case: string, count: number, name: string, cards: C[], redacted?: true) => ({ record_rules_case, count, name, cards, redacted });

const FIRST = "first declaration, refresh, withdraw by the empty list";
const INVALID_EACH = "an invalid record of each code changes no slot and no last_card_proof; the change after them is a switch";
const ORDINAL = "ordinal: each card by its first valid record, in seq order; invalid records are not counted; later records, a switch and withdrawing everything change nothing";
const AF = ["a", "b", "c", "d", "e"].map((u, i): S => [u, `2026-01-0${i + 1}`, `2026-01-0${i + 2}`]);

const summaries = [
  summary("A to B to A is two switches, on one date or on three", 2, "the cutoff precedes a switch back on the same date", [
    ["A", "2026-01-01", "2026-01-02", { threads: [["alice", "2026-01-01", "2026-01-02"], ["bob", "2026-01-02", null]] }, { threads: 1 }],
  ]),
  summary("A to B to A is two switches, on one date or on three", 3, "switching back on the same date counts again", [
    ["A", "2026-01-01", "2026-01-02", { threads: [["alice", "2026-01-01", "2026-01-02"], ["bob", "2026-01-02", "2026-01-02"], ["alice", "2026-01-02", null]] }, { threads: 2 }],
  ]),
  summary("after the fifth switch: a refresh, a withdraw, a refresh after it and a first on the other platform are valid", 8, "withdrawal keeps the five switches", [
    ["A", "2026-01-01", "2026-01-07", { threads: [...AF, ["f", "2026-01-06", "2026-01-07"]] }, { threads: 5 }],
  ]),
  summary("withdraw then declare the same account is a refresh", 3, "two redacted spans: the same account after withdrawal", [
    ["A", "2026-01-01", "2026-01-03", { threads: [[null, "2026-01-01", "2026-01-02"], [null, "2026-01-03", null]] }, { threads: 0 }],
  ], true),
  summary("withdraw then declare another account counts as a switch", 3, "identical redacted spans: a different account after withdrawal", [
    ["A", "2026-01-01", "2026-01-03", { threads: [[null, "2026-01-01", "2026-01-02"], [null, "2026-01-03", null]] }, { threads: 1 }],
  ], true),
  summary(FIRST, 0, "the empty proof log: the empty file", []),
  summary(FIRST, 1, "a first declaration: one open span", [["A", "2026-01-01", "2026-01-01", { threads: [["alice", "2026-01-01", null]] }, { threads: 0 }]]),
  summary(FIRST, 2, "the same account again: no new span, a later last card proof", [["A", "2026-01-01", "2026-03-01", { threads: [["alice", "2026-01-01", null]] }, { threads: 0 }]]),
  summary(FIRST, 3, "the empty list withdraws everything: the span closes, the card keeps its row", [["A", "2026-01-01", "2026-04-01", { threads: [["alice", "2026-01-01", "2026-04-01"]] }, { threads: 0 }]]),
  summary("A to B to A on three dates is two switches; a third on a fourth date is a switch too", 4, "each switch closes a span and opens one; going back is a span of its own", [
    ["A", "2026-01-01", "2026-04-01", { threads: [["alice", "2026-01-01", "2026-02-01"], ["bob", "2026-02-01", "2026-03-01"], ["alice", "2026-03-01", "2026-04-01"], ["carol", "2026-04-01", null]] }, { threads: 3 }],
  ]),
  summary("withdraw then declare another account counts as a switch", 3, "a switch after a withdrawal opens a span after a day without one", [
    ["A", "2026-01-01", "2026-01-03", { threads: [["alice", "2026-01-01", "2026-01-02"], ["bob", "2026-01-03", null]] }, { threads: 1 }],
  ]),
  summary("withdraw then declare the same account is a refresh", 3, "the same account declared again after a withdrawal is a second span", [
    ["A", "2026-01-01", "2026-01-03", { threads: [["alice", "2026-01-01", "2026-01-02"], ["alice", "2026-01-03", null]] }, { threads: 0 }],
  ]),
  summary("a withdrawal by leaving an account out, with the other account kept", 2, "two platforms: one withdrawn, the other kept", [
    ["A", "2026-01-01", "2026-01-02", { "test-example": [["a-b", "2026-01-01", "2026-01-02"]], threads: [["alice", "2026-01-01", null]] }, { "test-example": 0, threads: 0 }],
  ]),
  summary("the empty list withdraws everything; then the same account is a refresh and another a switch", 3, "two platforms: everything withdrawn, then one account declared again and another switched to", [
    ["A", "2026-01-01", "2026-01-03", { "test-example": [["a-b", "2026-01-01", "2026-01-02"], ["a-b", "2026-01-03", null]], threads: [["alice", "2026-01-01", "2026-01-02"], ["bob", "2026-01-03", null]] }, { "test-example": 0, threads: 1 }],
  ]),
  summary("one record with a first on one platform and a switch on the other", 2, "two platforms: a first on one and a switch on the other in one record", [
    ["A", "2026-01-01", "2026-01-02", { "test-example": [["a-b", "2026-01-02", null]], threads: [["alice", "2026-01-01", "2026-01-02"], ["bob", "2026-01-02", null]] }, { "test-example": 0, threads: 1 }],
  ]),
  summary("an invalid record does not change the state or the last card proof date", 7, "an invalid record changes no span and not the last card proof", [
    ["A", "2026-01-01", "2026-01-06", { threads: [...AF, ["f", "2026-01-06", null]] }, { threads: 5 }],
  ]),
  summary(INVALID_EACH, 13, "an invalid record of each code, and a card whose only record is invalid: no row for it", [
    ["A", "2026-01-01", "2026-01-07", { "test-example": [["a-b", "2026-01-07", null]], threads: [...AF, ["f", "2026-01-06", null]] }, { "test-example": 0, threads: 5 }],
  ]),
  summary(INVALID_EACH, 18, "a card whose first valid record comes after another card's later records is after it", [
    ["A", "2026-01-01", "2026-01-07", { "test-example": [["a-b", "2026-01-07", "2026-01-07"], ["c-d", "2026-01-07", null]], threads: [...AF, ["f", "2026-01-06", null]] }, { "test-example": 1, threads: 5 }],
    ["C", "2026-01-07", "2026-01-07", { threads: [["x", "2026-01-07", null]] }, { threads: 0 }],
  ]),
  summary(ORDINAL, 3, "a card whose first record is invalid has no row until it has a valid one", [["B", "2026-02-01", "2026-02-01", { threads: [["alice", "2026-02-01", null]] }, { threads: 0 }]]),
  summary(ORDINAL, 8, "cards in the order of their first valid record", [
    ["B", "2026-02-01", "2026-02-04", { threads: [["alice", "2026-02-01", "2026-02-04"], ["dave", "2026-02-04", null]] }, { threads: 1 }],
    ["A", "2026-02-02", "2026-02-02", { threads: [["bob", "2026-02-02", null]] }, { threads: 0 }],
    ["C", "2026-02-03", "2026-02-05", { threads: [["carol.tw", "2026-02-03", "2026-02-05"]] }, { threads: 0 }],
  ]),
  summary("two cards on one account are listed by scoped_id, not by seq", 2, "two cards on one account: by their first valid record, not by scoped_id", [
    ["A", "2026-01-01", "2026-01-01", { threads: [["alice", "2026-01-01", null]] }, { threads: 0 }],
    ["B", "2026-01-02", "2026-01-02", { threads: [["alice", "2026-01-02", null]] }, { threads: 0 }],
  ]),
  summary("declare a mistyped account, replace it and withdraw on one date: the replacement is a switch; a fourth record that date is valid", 4, "spans that open and close on one date", [
    ["A", "2026-05-10", "2026-05-10", { threads: [["alcie", "2026-05-10", "2026-05-10"], ["alice", "2026-05-10", "2026-05-10"], ["alice", "2026-05-10", null]] }, { threads: 1 }],
  ]),
  summary("a withdraw and a refresh on one date: another account that date is a switch", 4, "withdrawn, declared again and switched on one date", [
    ["A", "2026-01-01", "2026-01-02", { threads: [["alice", "2026-01-01", "2026-01-02"], ["alice", "2026-01-02", "2026-01-02"], ["bob", "2026-01-02", null]] }, { threads: 1 }],
  ]),
  summary("the empty list as a card's first record is empty", 1, "a proof log whose only record is invalid: the empty file", []),
  summary("the same username on two platforms is two accounts", 3, "the same username on two platforms is a span on each", [
    ["A", "2026-01-01", "2026-01-02", { "test-example": [["alice", "2026-01-01", null]], threads: [["alice", "2026-01-01", "2026-01-02"]] }, { "test-example": 0, threads: 0 }],
    ["B", "2026-01-01", "2026-01-01", { threads: [["alice", "2026-01-01", null]] }, { threads: 0 }],
  ]),
  summary("a blocked switch leaves last_declared; declaring the old account again is a refresh", 8, "a blocked switch changes no span; the account kept is still one span", [
    ["A", "2026-01-01", "2026-01-08", { threads: [...AF, ["f", "2026-01-06", null]] }, { threads: 5 }],
  ]),
];

const caseOf = (name: string): Json => {
  const c = ruleVectors.cases.find((k: Json) => k.name === name);
  if (c === undefined) throw new Error(`no case ${name} in record-rules.json`);
  return c;
};

/** The scoped IDs of a case, in the order they first appear in its events. */
const lettersOf = (c: Json): Map<string, string> => {
  const ids = new Map<string, string>();
  for (const e of c.events) if (![...ids.values()].includes(e.scoped_id)) ids.set(String.fromCharCode(65 + ids.size), e.scoped_id);
  return ids;
};

const day = (s: string): number => parseDay(s)!;

let differs = false;
const out = summaries.map((s) => {
  const c = caseOf(s.record_rules_case);
  const letters = lettersOf(c);
  const cards: SummaryCard[] = s.cards.map(([letter, first, last, accounts, counts]) => ({
    scopedId: letters.get(letter)!,
    first: day(first),
    switchCount: new Map(Object.entries(counts)),
    lastCardProof: day(last),
    accounts: new Map(Object.entries(accounts).map(([p, spans]) => [p, spans.map(([username, from, to]) => ({ username, from: day(from), to: to === null ? null : day(to) }))])),
  }));
  const computed = declarationSummary(c.proof_log, summaryRecordsOf(c, s.count, s.redacted));
  // By hand, written through the same template: what is compared is the history, the cards' order included.
  const byHand = cards.map(declarationSummaryWriter(c.proof_log)).join("");
  if (computed !== byHand) {
    differs = true;
    console.error(`differs: ${s.name}\n  computed: ${computed}\n  by hand:  ${byHand}`);
  }
  return {
    name: s.name,
    record_rules_case: s.record_rules_case,
    proof_log: c.proof_log,
    count: s.count,
    redacted: s.redacted,
    cards: byHand === "" ? [] : byHand.trimEnd().split("\n").map((line) => JSON.parse(line)),
    content: byHand,
  };
});

if (differs) {
  console.error("nothing written");
  process.exit(1);
}

const scopedIds: Json = JSON.parse(readFileSync(new URL("../../../spec/vectors/scoped-id.json", import.meta.url), "utf8"));
const largestId: string = scopedIds.encoding.find((c: Json) => c.label === "2^248 - 1").scoped_id;
const outOfRangeId: string = scopedIds.invalid.find((c: Json) => c.reason === "value equal to 2^248").scoped_id;

const vectors = {
  spec: "declaration-summary",
  status: "draft",
  rules_version: ruleVectors.rules_version,
  note:
    "For spec/declaration-summary.md. Written by protocol/test/generate/declaration-summary.ts. `rules_version` is the version number of the record rules the results of record-rules.json were computed by. Each of `summaries` is the declaration summary of the first `count` events of the case of record-rules.json named by `record_rules_case`, with that case's results: only the valid ones are read, each with its kinds, and the entry of its list for a platform is the `username` a span opens with. `proof_log` is the case's. `content` is the whole file as text; the file is its UTF-8 encoding, all ASCII. `cards` is its rows as JSON, in the order of the file: `scoped_id`, `first`, `last_card_proof`, `accounts`, the spans of each platform with a span, in the order they opened, `to` null while a span is open, and `switch_count`, the number of switches on each listed platform. When `redacted` is true, hide all account names after applying the rules. `scoped_id_format` gives the output for a boundary scoped ID, or null when it must be rejected.",
  scoped_id_format: [
    { scoped_id: largestId, content: `{"scoped_id":"${largestId}","first":"2026-01-01","last_card_proof":"2026-01-01","accounts":{"threads":[{"username":"alice","from":"2026-01-01","to":null}]},"switch_count":{"threads":0}}\n` },
    { scoped_id: outOfRangeId, content: null },
  ],
  summaries: out,
};
writeFileSync(new URL("../../../spec/vectors/declaration-summary.json", import.meta.url), `${JSON.stringify(vectors, null, 2)}\n`);
console.log(`wrote ${out.length} summaries`);
