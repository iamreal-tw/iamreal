// What a rollover checks the redaction history against, read from the published log files (#1277, #1296).
//
// The prefix of the history that a rollover fixes must agree with every account of every published record
// (`RedactionLog.publicationPrefix`). Only two kinds of account can change that answer: a redacted one, and
// one a line of the history names. This keeps those accounts of each log file in the object (`ShardSummaries`),
// with the file's ETag, so a rollover reads a file again only when it changed or a newer line names one of its
// records: in a day with one redaction, the files that redaction rewrote, the new files and the last one.
import type { PrefixAccount, RedactionLog } from "iamreal-protocol/redactions.ts";
import { LINES_PER_FILE, proofLogFileName, readRecordLine } from "iamreal-protocol/record.ts";
import type { ProofLog } from "iamreal-protocol/scope.ts";

/** What this reads of the data bucket (an R2 bucket is one): the log directory's listing and its files. */
export interface ShardBucket {
  list(options: { prefix: string; delimiter: string; cursor?: string }): Promise<{ objects: readonly { key: string; etag: string }[]; truncated: boolean; cursor?: string }>;
  get(key: string): Promise<{ etag: string; text(): Promise<string> } | null>;
}

/**
 * The most log files one rollover reads for this. A day's new files (100 records each) are read once, so it
 * lets through some 100,000 records a day. Reading a file costs some 60 ms of CPU (worker/docs/submit-record.md),
 * so this is about a minute of the run's 300 s, and a tenth of the 10,000 subrequests a run of a paid Worker may
 * make by default. Past it the prefix stays where it was and the next rollover reads on.
 */
export const SHARD_READS_PER_ROLLOVER = 1000;

/** An account of a published record: its `seq`, its platform, and whether it is redacted. */
export type ShardAccount = readonly [seq: number, platform: string, hidden: boolean];

/** What the object keeps of one published log file. */
export interface ShardSummary {
  /** The ETag of the file these were read from. */
  readonly etag: string;
  /** How many records the file had. */
  readonly records: number;
  /** How many lines the redaction history had: the accounts those lines name are in `accounts`. */
  readonly historyLines: number;
  /** The file's accounts that are redacted or named by one of those lines, in the order of the file. */
  readonly accounts: readonly ShardAccount[];
}

/** The summaries, by the number of records before each file. */
export interface ShardSummaries {
  all(): Map<number, ShardSummary>;
  put(before: number, summary: ShardSummary): void;
}

/**
 * redaction_shards: a `ShardSummary` of each published log file, by `records_before`, `accounts` as JSON. Only a
 * cache of the bucket: a row is used while the file keeps its ETag, so deleting every row only costs reads. A
 * rebuild deletes them (rebuild.ts, `swap`). The table came after the others, with SCHEMA_VERSION unchanged.
 */
export const REDACTION_SHARDS_TABLE = `CREATE TABLE IF NOT EXISTS redaction_shards (
  records_before INTEGER PRIMARY KEY, etag TEXT NOT NULL, records INTEGER NOT NULL, history_lines INTEGER NOT NULL, accounts TEXT NOT NULL
)`;

/**
 * The accounts of the first `count` published records that can change `RedactionLog.publicationPrefix`, by
 * `seq`; or null when this run did not see every file as one version, because it would have to read more than
 * `reads` of them or a file changed after it was listed. `directory` is the log directory's key prefix. What it read is kept either way.
 *
 * The history is append-only (`appendJob`), so the lines a summary counted are the first lines of `history`.
 * Throws if a log file is missing or does not hold its records.
 */
export async function prefixAccounts(
  bucket: ShardBucket, directory: string, summaries: ShardSummaries, kind: ProofLog, count: number, history: RedactionLog, reads: number,
): Promise<Map<number, PrefixAccount[]> | null> {
  const named = new Set<string>();
  const lastNamed = new Map<number, number>();
  let lineNumber = 0;
  for (const { seq, platform } of history.accounts()) {
    named.add(`${seq}:${platform}`);
    lastNamed.set(fileOf(seq), ++lineNumber);
  }
  const listed = new Map<string, string>();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: directory, delimiter: "/", cursor });
    for (const object of page.objects) listed.set(object.key, object.etag);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const kept = summaries.all();
  const stale: number[] = [];
  for (let before = 0; before < count; before += LINES_PER_FILE) {
    const key = directory + proofLogFileName(before);
    const etag = listed.get(key);
    if (etag === undefined) throw new Error(`missing published record file: ${key}`);
    const summary = kept.get(before);
    if (!summary || summary.etag !== etag || summary.records !== Math.min(count - before, LINES_PER_FILE) || summary.historyLines < (lastNamed.get(before) ?? 0)) stale.push(before);
  }
  let oneVersion = stale.length <= reads;
  for (const before of stale.slice(0, reads)) {
    const key = directory + proofLogFileName(before);
    const file = await bucket.get(key);
    if (!file) throw new Error(`missing published record file: ${key}`);
    const lines = (await file.text()).split("\n");
    if (lines.pop() !== "" || lines.length !== Math.min(count - before, LINES_PER_FILE)) throw new Error(`invalid published record file: ${key}`);
    const accounts: ShardAccount[] = [];
    for (const [i, line] of lines.entries()) {
      const record = readRecordLine(kind, line + "\n");
      if (!record || record.seq !== before + i + 1) throw new Error(`invalid record in ${key}`);
      for (const account of record.accounts) {
        const hidden = "commitment" in account;
        if (hidden || named.has(`${record.seq}:${account.platform}`)) accounts.push([record.seq, account.platform, hidden]);
      }
    }
    const summary = { etag: file.etag, records: lines.length, historyLines: history.count, accounts };
    summaries.put(before, summary);
    kept.set(before, summary);
    if (file.etag !== listed.get(key)) oneVersion = false;
  }
  if (!oneVersion) return null;

  const shown = new Map<number, PrefixAccount[]>();
  for (let before = 0; before < count; before += LINES_PER_FILE) {
    for (const [seq, platform, hidden] of kept.get(before)!.accounts) {
      let accounts = shown.get(seq);
      if (!accounts) shown.set(seq, accounts = []);
      // Only whether there is a commitment matters (`PrefixAccount`): the summary does not keep it.
      accounts.push(hidden ? { platform, commitment: "" } : { platform });
    }
  }
  return shown;
}

function fileOf(seq: number): number {
  return Math.floor((seq - 1) / LINES_PER_FILE) * LINES_PER_FILE;
}
