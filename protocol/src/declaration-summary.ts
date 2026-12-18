// The declaration summary (spec/declaration-summary.md): every card with a
// valid record, one row a card, with the accounts it has declared on each
// platform and the dates from and to, published once a day for developers
// to read. It lays out the valid records as the record rules judged them
// (record-rules.ts): nothing here decides whether a record is valid or what
// kind it is on a platform. Like a record, a row has exactly one spelling:
// it is written from a template.
//
// The format checks each value by itself, not whether a history is one the
// rules can leave: a wrong history is to show as a row that differs when a
// re-verifier compares the file with its own.
import { byBytes } from "./bytes.ts";
import { type Day, formatDay, parseDay } from "./date.ts";
import { platformsOf } from "./platforms.ts";
import type { Kind } from "./record-rules.ts";
import type { ProofLog } from "./scope.ts";
import { parseScopedId } from "./scoped-id.ts";

/**
 * What a valid record did on one platform, as the summary reads it: the
 * kind the record rules gave it there, and the entry of the record's list
 * for the platform, null where the list has none (a withdrawal).
 */
export interface SummaryChange {
  readonly platform: string;
  readonly kind: Kind;
  readonly redacted?: true;
  readonly username: string | null;
}

/** A valid record as the summary reads it: its card, its date, and what it did on each platform where it has a kind. */
export interface SummaryRecord {
  readonly scopedId: string;
  readonly date: Day;
  readonly changes: readonly SummaryChange[];
}

/** One account a card declared on a platform, from a date, and to a date or still (`to` null: the span is open). */
export interface Span {
  readonly username: string | null;
  readonly from: Day;
  readonly to: Day | null;
}

/** A card's history: a row of the summary. */
export interface SummaryCard {
  readonly scopedId: string;
  /** The date of the card's first valid record. */
  readonly first: Day;
  /** The date of its last valid record. */
  readonly lastCardProof: Day;
  /** The spans of each platform, in the order they opened. A platform without a span is not written. */
  readonly accounts: ReadonlyMap<string, readonly Span[]>;
  /** Valid switches through the same record as the spans, including zero for each listed platform. */
  readonly switchCount: ReadonlyMap<string, number>;
}

interface Building {
  scopedId: string;
  first: Day;
  lastCardProof: Day;
  accounts: Map<string, Span[]>;
  switchCount: Map<string, number>;
}

/** The span of a platform that is open, or undefined. */
const openSpan = (spans: readonly Span[]): Span | undefined => (spans.at(-1)?.to === null ? spans.at(-1) : undefined);

/** One (platform, kind) of a valid record of date `d`, on the spans of its platform (spec/declaration-summary.md, "A card's history"). */
function apply(spans: Span[], change: SummaryChange, d: Day): void {
  const open = openSpan(spans);
  const close = (): void => {
    spans[spans.length - 1] = { ...open!, to: d };
  };
  const opens = (): void => {
    if (change.username === null && !change.redacted) throw new Error(`declaration summary: a ${change.kind} without an entry in the record's list`);
    spans.push({ username: change.username, from: d, to: null });
  };
  switch (change.kind) {
    case "first":
      if (spans.length > 0) throw new Error("declaration summary: a first on a platform that has had an account");
      return opens();
    case "switch":
      if (spans.length === 0) throw new Error("declaration summary: a switch on a platform that has never had an account");
      if (open !== undefined) close();
      return opens();
    case "refresh":
      if (spans.length === 0) throw new Error("declaration summary: a refresh on a platform that has never had an account");
      if (open === undefined) return opens();
      if (change.username !== open.username) throw new Error("declaration summary: a refresh of another account than the open span's");
      return;
    case "withdraw":
      if (open === undefined) throw new Error("declaration summary: a withdraw on a platform without an open span");
      return close();
  }
}

/**
 * The history of every card of `records`: the valid records of a proof
 * log, or the records of some of its cards, in `seq` order, each with what
 * the record rules gave it. The cards come in the order of their first
 * record among them. Throws on a kind the rules give in no such case (a
 * first on a platform that has had an account, a switch or a refresh on one
 * that has never had one, a withdraw without an open span, a refresh of
 * another account than the open one, an entry missing).
 */
export function summaryCards(records: Iterable<SummaryRecord>): SummaryCard[] {
  const cards = new Map<string, Building>();
  for (const r of records) {
    let card = cards.get(r.scopedId);
    if (card === undefined) {
      card = { scopedId: r.scopedId, first: r.date, lastCardProof: r.date, accounts: new Map(), switchCount: new Map() };
      cards.set(r.scopedId, card);
    }
    card.lastCardProof = r.date;
    for (const change of r.changes) {
      let spans = card.accounts.get(change.platform);
      if (spans === undefined) {
        spans = [];
        card.accounts.set(change.platform, spans);
        card.switchCount.set(change.platform, 0);
      }
      apply(spans, change, r.date);
      if (change.kind === "switch") card.switchCount.set(change.platform, card.switchCount.get(change.platform)! + 1);
    }
  }
  return [...cards.values()];
}

/** A day number that is a date as the specification writes one: year 2000 to 2049. */
const isDate = (d: Day): boolean => Number.isInteger(d) && parseDay(formatDay(d)) === d;

/** The platforms of a row: those with a span, in ascending order of platform ID. */
const listedAccounts = (card: SummaryCard): [string, readonly Span[]][] => [...card.accounts].filter(([, spans]) => spans.length > 0).sort(([a], [b]) => byBytes(a, b));

/** The first item of `card` that is not in its format for `proofLog`, by its name in the row, or null if every one is. */
function rowProblem(proofLog: ProofLog, card: SummaryCard): string | null {
  if (parseScopedId(card.scopedId) === null) return "scoped_id";
  if (!isDate(card.first)) return "first";
  if (!isDate(card.lastCardProof)) return "last_card_proof";
  const table = platformsOf(proofLog);
  const listed = listedAccounts(card);
  for (const [platform, spans] of listed) {
    const row = table.find((p) => p.platform === platform);
    if (row === undefined) return "accounts";
    for (const s of spans) if ((s.username !== null && !row.format.accepts(s.username)) || !isDate(s.from) || (s.to !== null && !isDate(s.to))) return "accounts";
    const count = card.switchCount.get(platform);
    if (count === undefined || !Number.isSafeInteger(count) || count < 0) return "switch_count";
  }
  if (card.switchCount.size !== listed.length) return "switch_count";
  return null;
}

/** The row written from the template and followed by LF. It does not check the values. */
function rowLine(card: SummaryCard): string {
  const listed = listedAccounts(card);
  const counts = listed.map(([platform]) => `"${platform}":${card.switchCount.get(platform)}`);
  const accounts = listed.map(
    ([platform, spans]) => `"${platform}":[${spans.map((s) => `{"username":${JSON.stringify(s.username)},"from":"${formatDay(s.from)}","to":${s.to === null ? "null" : `"${formatDay(s.to)}"`}}`).join(",")}]`,
  );
  return `{"scoped_id":"${card.scopedId}","first":"${formatDay(card.first)}","last_card_proof":"${formatDay(card.lastCardProof)}","accounts":{${accounts.join(",")}},"switch_count":{${counts.join(",")}}}\n`;
}

/**
 * Writes a declaration summary of a proof log of `proofLog` one row at a
 * time: each call takes the next card, in the order of the file (the order
 * of the cards' first valid records), and returns its row, followed by LF.
 * The rows returned, one after the other, are the file. No row at all is
 * the empty file. Throws, returning nothing, if a value is outside its
 * format: the message names the item, never the card or the value.
 */
export function declarationSummaryWriter(proofLog: ProofLog): (card: SummaryCard) => string {
  return (card) => {
    const problem = rowProblem(proofLog, card);
    if (problem !== null) throw new Error(`declaration summary: ${problem} of a card is not in its format`);
    return rowLine(card);
  };
}

/**
 * The declaration summary of `records` (the valid records of the first
 * `count` records of a proof log of `proofLog`, in `seq` order, with what
 * the rules gave each) as text: every character is ASCII, and the file's
 * bytes are its UTF-8 encoding.
 */
export function declarationSummary(proofLog: ProofLog, records: Iterable<SummaryRecord>): string {
  const write = declarationSummaryWriter(proofLog);
  return summaryCards(records).map(write).join("");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads one row including its LF. Writing it back checks the exact spelling, including both platform orders. */
export function readDeclarationSummaryRow(proofLog: ProofLog, line: string): SummaryCard | null {
  let row: unknown;
  try {
    row = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(row)) return null;
  const { scoped_id, first, last_card_proof, accounts, switch_count } = row;
  if (typeof scoped_id !== "string" || typeof first !== "string" || typeof last_card_proof !== "string" || !isObject(accounts) || !isObject(switch_count)) return null;
  const start = parseDay(first);
  const lastCardProof = parseDay(last_card_proof);
  if (start === null || lastCardProof === null) return null;
  const spans = new Map<string, Span[]>();
  for (const [platform, entries] of Object.entries(accounts)) {
    if (!Array.isArray(entries)) return null;
    const history: Span[] = [];
    for (const entry of entries) {
      if (!isObject(entry)) return null;
      const { username, from, to } = entry;
      if ((username !== null && typeof username !== "string") || typeof from !== "string" || (to !== null && typeof to !== "string")) return null;
      const opened = parseDay(from);
      const closed = to === null ? null : parseDay(to);
      if (opened === null || (closed === null && to !== null)) return null;
      history.push({ username, from: opened, to: closed });
    }
    spans.set(platform, history);
  }
  const switchCount = new Map<string, number>();
  for (const [platform, count] of Object.entries(switch_count)) {
    if (typeof count !== "number") return null;
    switchCount.set(platform, count);
  }
  const card = { scopedId: scoped_id, first: start, lastCardProof, accounts: spans, switchCount };
  return rowProblem(proofLog, card) === null && rowLine(card) === line ? card : null;
}
