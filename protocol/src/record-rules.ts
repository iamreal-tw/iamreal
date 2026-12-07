// The record rules (spec/record-rules.md, "Per record") as one function that
// keeps nothing: applyRecord takes a record, the state of its card before it
// and the three facts about the rest of the proof log the checks read, and gives
// the record's result and the state of the card after it. It does not know
// where the state is kept. The server (one card's state read from and written
// to storage), a recomputation from the first record (rules-memory.ts) and
// the device (applyList: what a list would do, from the facts the server
// reports about one card, docs/api/card-proof.md) all run this code.
import { validCommitment, type RedactedAccount } from "./declaration-code.ts";
import type { RedactionKind } from "./redactions.ts";
import { byBytes } from "./bytes.ts";
import type { Day } from "./date.ts";
import type { PlatformRow } from "./platforms.ts";

/**
 * The version number of these rules (spec/record-rules.md, "The version
 * number"). A stored card state was computed by one version; the Go
 * implementation has the same constant (prooflog.RulesVersion).
 */
export const RULES_VERSION = 4;

/** The state of one slot: one card on one platform (spec/record-rules.md, "State"). */
export type DeclaredValue = string | { commitment: string };
export function isDeclaredValue(value: unknown): value is DeclaredValue {
  return typeof value === "string" || (typeof value === "object" && value !== null &&
    Object.keys(value).length === 1 && "commitment" in value && validCommitment(value.commitment));
}
export interface SlotState<T extends DeclaredValue = DeclaredValue> {
  current: T | null;
  lastDeclared: T | null;
  /** Valid switches of the slot, 0 to 5; it never decreases. */
  switchCount: number;
}

/** The state of one card: its own items, and its slots by platform ID. Facts only, no conclusions. */
export interface CardState {
  lastCardProof: Day | null;
  slots: ReadonlyMap<string, SlotState>;
}

export const EMPTY_SLOT: Readonly<SlotState<never>> = Object.freeze({ current: null, lastDeclared: null, switchCount: 0 });
/**
 * A record's date is no earlier than this many days before the latest date
 * among the earlier valid records, of any card (check 4, `date_order`).
 */
export const DATE_ORDER_DAYS = 4;
/** A card has 5 switches on each platform, for good (spec/record-rules.md, "Switches"). */
export const MAX_SWITCHES = 5;
/**
 * How many days after today a date in the proof log can be: a record's date is
 * at most 3 days after the date of the CRL behind its root
 * (spec/record-rules.md, "How far dates are trusted").
 */
export const MAX_DAYS_AHEAD = 3;
/**
 * A record's date is at most this many days before the date of the CRL
 * behind its root (spec/revocation-tree.md, "Which roots a record may use").
 */
export const ROOT_DAYS_BEFORE = 1;

/** A platform's kind in a valid record. */
export type Kind = "first" | "refresh" | "switch" | "withdraw";

/** An account of a record's list: at most one per platform. */
export interface Account {
  platform: string;
  username: string;
}

/** What a valid record did on one platform. */
export interface PlatformKind {
  platform: string;
  kind: Kind;
  redacted?: true;
}

/** The reason code of an invalid record (spec/record-rules.md, "Per record"). */
export type Reason = "proof" | "challenge_reused" | "root" | "date_order" | "empty" | "switch_limit";

/** The reason codes of check 5. */
export type ListReason = "empty" | "switch_limit";

/**
 * The result of one record: valid with its kinds, in ascending order of
 * platform and at least one, or invalid with its reason code.
 *
 * `blockedPlatform`, with `switch_limit`, is the first platform blocked. It
 * is an explanation for people: the reason code is the whole result of an
 * invalid record (spec/record-rules.md, "Output").
 */
export type RecordResult<R extends Reason = Reason> =
  | { valid: true; kinds: PlatformKind[] }
  | (R extends "switch_limit" ? { valid: false; reason: "switch_limit"; blockedPlatform: string } : { valid: false; reason: R });

/** A record as the rules read it: a well-formed record of the proof log. */
export interface RuleRecord {
  /**
   * Its list, in ascending order of platform. A platform outside the table
   * or twice, a list in another order, or a username outside the format of
   * its platform is not a record: applyRecord throws before any check.
   */
  accounts: readonly (Account | RedactedAccount)[];
  redactionKinds?: ReadonlyMap<string, RedactionKind>;
  /** Its date: the date in its challenge. */
  date: Day;
  /** Whether it verifies (spec/record.md, "Verifying a record"): check 1. */
  verifies: boolean;
}

export interface RecordInput {
  /** The proof log's platform table (spec/scope.md; platformsOf of platforms.ts), in any order. */
  platforms: readonly PlatformRow[];
  record: RuleRecord;
  /**
   * The state of the record's card before it; newCard for a card without a
   * record. A platform of the table without a slot here has the empty slot:
   * a state stored before the platform was added reads the same.
   */
  card: CardState;
  /** The latest date among the earlier valid records of the proof log, of any card; null without one. */
  latestValidDate: Day | null;
  /** Whether the record's challenge appears in an earlier record, valid or invalid, of any card. */
  challengeUsed: boolean;
  /**
   * The CRL dates of the usable CRLs of the record's issuer whose tree has
   * the record's `smt_root` (spec/revocation-tree.md): several, or none.
   */
  crlDates: readonly Day[];
}

export interface ListOutcome<R extends Reason = Reason> {
  result: RecordResult<R>;
  /**
   * The state of the card after the record. After an invalid record it is
   * the state given, as it was; after a valid one a new state, with a slot
   * for every platform of the table.
   */
  card: CardState;
}

export interface RecordOutcome extends ListOutcome {
  /** The latest date among the valid records of the proof log after the record: an invalid record does not move it. */
  latestValidDate: Day | null;
}

/** The state of a card without a valid record: nothing, and an empty slot for every platform. */
export function newCard(platforms: readonly PlatformRow[]): CardState {
  return { lastCardProof: null, slots: new Map(platforms.map((p) => [p.platform, { ...EMPTY_SLOT }])) };
}

/**
 * The event rules for one slot (spec/record-rules.md, "Event rules"):
 * `entry` is the account the list has for the slot's platform, or null. The
 * first row that applies gives the kind and the slot after it; null is no
 * kind, "blocked" is blocked.
 */
function applyEntry(slot: SlotState, entry: DeclaredValue | null, recorded?: RedactionKind): { kind: Kind; slot: SlotState } | "blocked" | null {
  if (entry === null) return slot.current === null ? null : { kind: "withdraw", slot: { ...slot, current: null } };
  const hidden = typeof entry !== "string";
  if (hidden && !recorded) throw new Error("redactions");
  let kind: RedactionKind;
  if (slot.lastDeclared === null) kind = "first";
  else if (hidden ? typeof slot.lastDeclared === "object" && recorded === "refresh" : slot.lastDeclared === entry) kind = "refresh";
  else kind = slot.switchCount < MAX_SWITCHES ? "switch" : "blocked";
  if (recorded && kind !== recorded) throw new Error("redactions");
  if (kind === "blocked") return "blocked";
  return { kind, slot: { current: entry, lastDeclared: entry, switchCount: slot.switchCount + (kind === "switch" ? 1 : 0) } };
}

/**
 * What the rules are never asked about (spec/record-rules.md, "What an
 * invalid record changes"): a list that names a platform outside the table
 * or one platform twice, is not in ascending order of platform, or has a
 * username outside the format of its platform; and a state with a slot
 * outside the table. Such a list is a malformed line, not an invalid record:
 * this throws, and no check runs.
 *
 * Go's prooflog/ stops the same way before check 1 (verifier.CheckAccounts),
 * and for a list wrong in several ways both report the same thing: account
 * by account, its platform, then its place after the account before, then
 * its username.
 *
 * Returns the IDs of the table in ascending order and the list by platform.
 */
function readList(platforms: readonly PlatformRow[], card: CardState, accounts: readonly (Account | RedactedAccount)[]): { table: string[]; list: Map<string, DeclaredValue> } {
  const rows = new Map(platforms.map((p) => [p.platform, p]));
  const list = new Map<string, DeclaredValue>();
  let last: string | null = null;
  for (const a of accounts) {
    const row = rows.get(a.platform);
    if (row === undefined) throw new Error(`record rules: the list names ${JSON.stringify(a.platform)}, a platform outside the table`);
    if (last === a.platform) throw new Error(`record rules: the list names ${a.platform} twice`);
    if (last !== null && !(last < a.platform)) throw new Error("record rules: the list is not in ascending order of platform");
    if ("commitment" in a) {
      if (!validCommitment(a.commitment)) throw new Error("record rules: invalid account commitment");
      list.set(a.platform, { commitment: a.commitment });
    } else {
      if (!row.format.accepts(a.username)) throw new Error(`record rules: a username not in the format of ${a.platform}`);
      list.set(a.platform, a.username);
    }
    last = a.platform;
  }
  for (const p of card.slots.keys()) {
    if (!rows.has(p)) throw new Error(`record rules: the card's state has a slot on ${JSON.stringify(p)}, a platform outside the table`);
  }
  return { table: [...rows.keys()].sort(byBytes), list };
}

/** Check 5 and the effects of a valid record, for a list readList accepted. */
function checkList(table: readonly string[], card: CardState, list: ReadonlyMap<string, DeclaredValue>, date: Day, recorded?: ReadonlyMap<string, RedactionKind>): ListOutcome<ListReason> {
  for (const platform of recorded?.keys() ?? []) {
    if (!list.has(platform)) throw new Error("redactions");
  }
  // 5. The event rules, on a copy. One blocked platform blocks the record.
  const slots = new Map<string, SlotState>();
  const kinds: PlatformKind[] = [];
  let blockedPlatform: string | undefined;
  for (const platform of table) {
    const before = card.slots.get(platform) ?? EMPTY_SLOT;
    const entry = list.get(platform);
    const o = applyEntry(before, entry ?? null, recorded?.get(platform));
    if (o === "blocked") {
      blockedPlatform ??= platform;
      continue;
    }
    slots.set(platform, o === null ? { ...before } : o.slot);
    if (o !== null) kinds.push({ platform, kind: o.kind, ...(typeof entry === "object" ? { redacted: true } : {}) });
  }
  if (blockedPlatform) return { result: { valid: false, reason: "switch_limit", blockedPlatform }, card };
  if (kinds.length === 0) return { result: { valid: false, reason: "empty" }, card };
  return { result: { valid: true, kinds }, card: { lastCardProof: date, slots } };
}

/**
 * Check 5 and the effects of a valid record: the event rules on every
 * platform of the table, whether the list has an entry for it or not. It is
 * the second half of applyRecord, for a record that passed checks 1 to 4;
 * `date` is then no earlier than the card's `lastCardProof`. Like
 * applyRecord, it throws for a list that is not a record's.
 *
 * The device calls it by itself for what a list would do today: of checks 1
 * to 4 it could compute only the card's own half of check 4, and it leaves
 * that one to the server too (web/README.md).
 */
export function applyList(platforms: readonly PlatformRow[], card: CardState, accounts: readonly (Account | RedactedAccount)[], date: Day, recorded?: ReadonlyMap<string, RedactionKind>): ListOutcome<ListReason> {
  const { table, list } = readList(platforms, card, accounts);
  return checkList(table, card, list, date, recorded);
}

/**
 * The record rules for one record (spec/record-rules.md, "Per record"): the
 * five checks in order, the first that fails giving the reason code. It reads
 * nothing but its input, changes none of it and keeps nothing; the same
 * input gives the same outcome.
 *
 * What the caller keeps between records: the card's state (`card` of the
 * outcome), the proof log's latest valid date (`latestValidDate` of the
 * outcome) and, whatever the result, that the record's challenge is used.
 * When it throws, the input was not a record, and the caller keeps nothing.
 */
export function applyRecord(input: RecordInput): RecordOutcome {
  const { platforms, record, card, latestValidDate, challengeUsed, crlDates } = input;
  const { date } = record;
  const { table, list } = readList(platforms, card, record.accounts);
  const invalid = (reason: Exclude<Reason, ListReason>): RecordOutcome => ({ result: { valid: false, reason }, card, latestValidDate });
  // Audit the asserted row even on a record that fails an earlier validity check.
  const auditHistory = record.redactionKinds?.size || record.accounts.some(a => "commitment" in a);
  const audited = auditHistory ? checkList(table, card, list, date, record.redactionKinds) : undefined;
  // 1. The record verifies.
  if (!record.verifies) return invalid("proof");
  // 2. Its challenge appears in no earlier record.
  if (challengeUsed) return invalid("challenge_reused");
  // 3. Its root is recognized for its issuer and date.
  if (!crlDates.some((crl) => crl - ROOT_DAYS_BEFORE <= date && date <= crl + MAX_DAYS_AHEAD)) return invalid("root");
  // 4. Its date is no earlier than 4 days before the latest valid date, and
  // no earlier than its card's last card proof.
  if (latestValidDate !== null && date < latestValidDate - DATE_ORDER_DAYS) return invalid("date_order");
  if (card.lastCardProof !== null && date < card.lastCardProof) return invalid("date_order");
  // 5.
  const o = audited ?? checkList(table, card, list, date, record.redactionKinds);
  return { ...o, latestValidDate: o.result.valid && (latestValidDate === null || date > latestValidDate) ? date : latestValidDate };
}

/**
 * False if no proof log can give a slot this state by the rules (the device
 * then does not read the server's answer). Only what follows directly from
 * the event rules:
 *
 *   - `current` is set only together with `last_declared` (first, refresh,
 *     switch), and a withdrawal clears `current` only. So `current`, when
 *     set, is `last_declared`.
 *   - `switch_count` is 0 to 5, and grows only by a switch, which needs a
 *     `last_declared` already.
 *   - Every slot's items come from valid records, so none is set without
 *     `last_card_proof`.
 */
export function possibleSlot(slot: SlotState, lastCardProof: Day | null): boolean {
  const { current, lastDeclared, switchCount } = slot;
  if (!Number.isSafeInteger(switchCount) || switchCount < 0 || switchCount > MAX_SWITCHES) return false;
  if (current !== null && !(typeof current === "object" && lastDeclared !== null && typeof lastDeclared === "object" ? current.commitment === lastDeclared.commitment : current === lastDeclared)) return false;
  if (lastDeclared === null && switchCount > 0) return false;
  if (lastDeclared !== null && lastCardProof === null) return false;
  return true;
}

/** False if no proof log can give a card this `last_card_proof`: no date is more than MAX_DAYS_AHEAD days after today. */
export function possibleLastCardProof(lastCardProof: Day | null, today: Day): boolean {
  return lastCardProof === null || lastCardProof <= today + MAX_DAYS_AHEAD;
}
