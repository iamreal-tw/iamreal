// The only edit a redaction or restoration can make to one canonical record.
import { accountCommitment, validSalt } from "iamreal-protocol/declaration-code.ts";
import { readRecordLine, recordHash, recordLine } from "iamreal-protocol/record.ts";
import type { RedactionLog, RedactionKind } from "iamreal-protocol/redactions.ts";
import type { CardState, DeclaredValue } from "iamreal-protocol/record-rules.ts";
import type { ProofLog } from "iamreal-protocol/scope.ts";

export interface RedactionTarget {
  scopeString: string;
  scopedId: string;
  platform: string;
  username: string;
}

export type AccountRewrite = { seq: number; commitment: string } & (
  { action: "redact" } | { action: "restore"; salt: string }
);

export async function rewriteAccount(log: ProofLog, line: string, target: RedactionTarget, edit: AccountRewrite): Promise<string> {
  const record = readRecordLine(log, line);
  if (!record || record.seq !== edit.seq || record.scopeString !== target.scopeString || record.scopedId !== target.scopedId) {
    throw new Error("redaction target does not match the record");
  }
  const index = record.accounts.findIndex(a => a.platform === target.platform);
  const original = record.accounts[index];
  if (!original || ("username" in original && original.username !== target.username) || await accountCommitment(original) !== edit.commitment) {
    throw new Error("redaction target does not match the account");
  }
  if (edit.action === "restore" && !validSalt(edit.salt)) throw new Error("invalid restoration salt");
  const accounts = record.accounts.slice();
  accounts[index] = edit.action === "redact"
    ? { platform: target.platform, commitment: edit.commitment }
    : { platform: target.platform, username: target.username, salt: edit.salt };
  const changed = { ...record, accounts };
  const rewritten = recordLine(changed);
  if (!readRecordLine(log, rewritten) || await recordHash(changed) !== await recordHash(record)) {
    throw new Error("rewritten record does not match the original hash");
  }
  return rewritten;
}

export type Opening = { seq: number; salt: string; history: number; username?: string };
export type RedactionResult = {
  overBudget?: boolean; publicationWaiting?: boolean; waiting?: boolean; stale?: boolean; conflict?: number; missing?: number; invalid?: number;
  withheld?: { seq: number; history: number }[];
  /** Each record of the preview, `pending` when it is not yet in the published proof log. */
  rows?: { seq: number; kind: RedactionKind; pending: boolean }[]; confirmation?: string;
  published?: number; deferred?: number; skipped?: number;
};

export interface PlannedAccount {
  seq: number;
  kind: RedactionKind;
  commitment: string;
  salt?: string;
  deferred?: boolean;
}

export interface RedactionJob {
  id?: string;
  target: RedactionTarget;
  action: "redact" | "restore";
  entries: PlannedAccount[];
  date: string;
  previousCount: number;
  previousDigest: string;
}

export function auditLine(job: RedactionJob, entry: PlannedAccount): string {
  const row = { date: job.date, action: job.action, seq: entry.seq, platform: job.target.platform, reason: job.action === "redact" ? "law" : "error" };
  return JSON.stringify(job.action === "redact" ? { ...row, kind: entry.kind } : row);
}

/**
 * The most bytes the redaction history may reach. The object reads the history as it comes and keeps what each line
 * says, not the lines; only a rebuild's beginning holds the file whole (worker/docs/submit-record.md, "遮蔽紀錄"):
 * at 16 MiB the most any of them holds is under half of a Worker's 128 MB.
 * The Go verifier reads up to 64 MiB (spec/record.md); this limit is lower, not the verifier's.
 */
export const HISTORY_BYTE_LIMIT = 16 * 1024 * 1024;

/** Canonical audit lines are ASCII, including the fixed-width date used when a deferred action is published. */
export function fitsHistoryBudget(publishedBytes: number, deferredBytes: number, job: RedactionJob): boolean {
  let bytes = publishedBytes + deferredBytes;
  for (const entry of job.entries) bytes += auditLine(job, entry).length + 1;
  return bytes <= HISTORY_BYTE_LIMIT;
}

/** The lines `job` writes to the public redaction history: one for each entry whose record is published. */
export function publicLines(job: RedactionJob): string[] {
  return job.entries.filter(entry => !entry.deferred).map(entry => auditLine(job, entry));
}

/**
 * Appends `lines` after the first `count` lines of `history`, each checked with every line before it, and returns
 * whether there were any to write; or returns false when they are there already, as an earlier try of the same write left them. Throws for
 * any other history, and for one that would pass `HISTORY_BYTE_LIMIT`. `history` must keep the hash of its first
 * `count` lines.
 */
export function appendOnce(history: RedactionLog, count: number, lines: readonly string[]): boolean {
  if (history.count === count) {
    if (lines.reduce((bytes, line) => bytes + line.length + 1, history.bytes) > HISTORY_BYTE_LIMIT) throw new Error("redaction history exceeds its byte limit");
    for (const line of lines) history.add(line);
    return lines.length > 0;
  }
  if (history.count !== count + lines.length || history.hashAfter(count, lines) !== history.prefixHash(history.count)) throw new Error("unexpected redaction history suffix");
  return false;
}

/** `appendOnce` of the job's public lines, after the history the job was planned on. */
export function appendJob(history: RedactionLog, job: RedactionJob): boolean {
  if (history.count < job.previousCount || history.prefixHash(job.previousCount) !== job.previousDigest) throw new Error("redaction history prefix changed");
  return appendOnce(history, job.previousCount, publicLines(job));
}

export function editOf(job: RedactionJob, entry: PlannedAccount): AccountRewrite {
  const { seq, commitment } = entry;
  if (job.action === "redact") return { seq, commitment, action: "redact" };
  if (!entry.salt) throw new Error("missing restoration salt");
  return { seq, commitment, action: "restore", salt: entry.salt };
}

export function sameTarget(a: RedactionTarget, b: RedactionTarget): boolean {
  return a.scopeString === b.scopeString && a.scopedId === b.scopedId && a.platform === b.platform && a.username === b.username;
}

/** A dated snapshot carries the last record applied to this card, including withdrawals. */
export function rewriteState(card: CardState, lastSeq: number, job: RedactionJob): CardState {
  const { platform, username } = job.target;
  const slot = card.slots.get(platform);
  let entry: PlannedAccount | undefined;
  for (const candidate of job.entries) {
    if (candidate.seq > lastSeq) break;
    entry = candidate;
  }
  if (!slot || !entry) return card;
  const update = (value: DeclaredValue | null): DeclaredValue | null => {
    if (job.action === "redact" && value === username) return { commitment: entry.commitment };
    if (job.action === "restore" && value && typeof value !== "string" && value.commitment === entry.commitment) return username;
    return value;
  };
  const slots = new Map(card.slots);
  slots.set(platform, { ...slot, current: update(slot.current), lastDeclared: update(slot.lastDeclared) });
  return { ...card, slots };
}
