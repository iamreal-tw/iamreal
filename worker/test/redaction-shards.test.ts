// The accounts a rollover checks the redaction history against (src/redaction-shards.ts): read from the
// published log files, each file only when it changed, and never more files at a time than the limit (#1296).
import assert from "node:assert/strict";
import { test } from "node:test";
import { LINES_PER_FILE, proofLogFileName, readRecordLine } from "iamreal-protocol/record.ts";
import { RedactionLog } from "iamreal-protocol/redactions.ts";
import { type ShardSummaries, type ShardSummary, prefixAccounts } from "../src/redaction-shards.ts";
import { filled, recordVectors } from "../../protocol/test/record-vectors.ts";

const template: string = recordVectors.generated_proof_log.line_template;
const VISIBLE = '"accounts":[{"platform":"threads","username":"alice","salt":"000G40R40M30E209185GR38E1W"}]';
const COMMITMENT = "ab".repeat(32);
const HIDDEN = `"accounts":[{"platform":"threads","commitment":"${COMMITMENT}"}]`;
const DATE = "2026-12-07";

/** The proof log's published files, as the data bucket holds them, counting the reads of a log file. */
class Bucket {
  readonly files = new Map<string, { text: string; etag: string }>();
  reads = 0;
  #versions = 0;
  /** Runs between the listing and the read of a file, as another write of the object could. */
  beforeRead: ((key: string) => void) | null = null;

  readonly count: number;

  constructor(count: number, hidden: readonly number[] = []) {
    this.count = count;
    for (let before = 0; before < count; before += LINES_PER_FILE) {
      let text = "";
      for (let seq = before + 1; seq <= Math.min(count, before + LINES_PER_FILE); seq++) text += lineOf(seq, hidden.includes(seq));
      this.put(before, text);
    }
    this.files.set("proof-log/redactions.jsonl", { text: "", etag: "history" });
    this.files.set("proof-log/hashes/" + "0".repeat(16) + ".txt", { text: "", etag: "hashes" });
  }

  put(before: number, text: string): void {
    this.files.set("proof-log/" + proofLogFileName(before), { text, etag: `v${++this.#versions}` });
  }

  /** Writes record `seq` with its account redacted, or shown again. */
  rewrite(seq: number, hidden: boolean): void {
    const before = Math.floor((seq - 1) / LINES_PER_FILE) * LINES_PER_FILE;
    const lines = this.files.get("proof-log/" + proofLogFileName(before))!.text.split("\n");
    lines[seq - before - 1] = lineOf(seq, hidden).slice(0, -1);
    this.put(before, lines.join("\n"));
  }

  async list(options: { prefix: string; delimiter: string; cursor?: string }) {
    assert.equal(options.prefix, "proof-log/");
    assert.equal(options.delimiter, "/");
    const keys = [...this.files.keys()].filter(key => key.startsWith("proof-log/") && !key.slice("proof-log/".length).includes("/")).sort();
    const start = Number(options.cursor ?? 0);
    const page = keys.slice(start, start + 1000);
    const truncated = start + page.length < keys.length;
    return { objects: page.map(key => ({ key, etag: this.files.get(key)!.etag })), truncated, cursor: truncated ? String(start + page.length) : undefined };
  }

  async get(key: string) {
    this.reads++;
    this.beforeRead?.(key);
    const file = this.files.get(key);
    return file ? { etag: file.etag, text: async () => file.text } : null;
  }
}

function lineOf(seq: number, hidden: boolean): string {
  const line = filled(template.split("@SEQ@").join(String(seq)));
  return hidden ? line.replace(VISIBLE, HIDDEN) : line;
}

function historyOf(lines: readonly [action: "redact" | "restore", seq: number][]): RedactionLog {
  return new RedactionLog(lines.map(([action, seq]) => JSON.stringify(action === "redact"
    ? { date: DATE, action, seq, platform: "threads", reason: "law", kind: "first" }
    : { date: DATE, action, seq, platform: "threads", reason: "error" }) + "\n").join(""));
}

/** The summaries the object keeps, in memory. */
function summaries(): ShardSummaries & { rows: Map<number, ShardSummary> } {
  const rows = new Map<number, ShardSummary>();
  return { rows, all: () => new Map(rows), put: (before, summary) => void rows.set(before, summary) };
}

/** The prefix #1277 fixes when it reads every published record: what the accounts must give too. */
async function prefixFromEveryRecord(bucket: Bucket, history: RedactionLog, previous: number): Promise<number> {
  const records: [number, ReturnType<typeof readRecordLine> & {}][] = [];
  for (let before = 0; before < bucket.count; before += LINES_PER_FILE) {
    for (const line of bucket.files.get("proof-log/" + proofLogFileName(before))!.text.split("\n").slice(0, -1)) {
      const record = readRecordLine("production", line + "\n")!;
      records.push([record.seq, record]);
    }
  }
  return history.publicationPrefix(records.map(([seq, record]) => [seq, record.accounts] as const), previous, () => true);
}

async function prefix(bucket: Bucket, kept: ShardSummaries, history: RedactionLog, previous: number, reads: number): Promise<number | null> {
  const accounts = await prefixAccounts(bucket, "proof-log/", kept, "production", bucket.count, history, reads);
  return accounts && history.publicationPrefix(accounts, previous, () => true);
}

test("with many log files and one line to fix, a rollover reads only the file that changed", async () => {
  const bucket = new Bucket(50 * LINES_PER_FILE, [7]);
  const kept = summaries();
  let history = historyOf([["redact", 7]]);
  assert.equal(await prefix(bucket, kept, history, 0, 50), 1);
  assert.equal(bucket.reads, 50);
  bucket.rewrite(3021, true);
  history = historyOf([["redact", 7], ["redact", 3021]]);
  bucket.reads = 0;
  assert.equal(await prefix(bucket, kept, history, 1, 50), 2);
  assert.equal(bucket.reads, 1);
  assert.equal(await prefixFromEveryRecord(bucket, history, 1), 2);
});

test("past the limit of reads, the prefix waits and the next rollover goes on", async () => {
  const bucket = new Bucket(50 * LINES_PER_FILE, [7]);
  const kept = summaries();
  const history = historyOf([["redact", 7]]);
  const reads: number[] = [];
  const answers: (number | null)[] = [];
  for (let run = 0; run < 3; run++) {
    bucket.reads = 0;
    answers.push(await prefix(bucket, kept, history, 0, 20));
    reads.push(bucket.reads);
  }
  assert.deepEqual(answers, [null, null, 1]);
  assert.deepEqual(reads, [20, 20, 10]);
});

test("an account already redacted in a file but not yet named by a line keeps the prefix where it was", async () => {
  const bucket = new Bucket(5 * LINES_PER_FILE, [7, 412]);
  const history = historyOf([["redact", 7]]);
  assert.equal(await prefix(bucket, summaries(), history, 0, 50), 0);
  assert.equal(await prefixFromEveryRecord(bucket, history, 0), 0);
});

test("a new line naming an account of a file that did not change reads that file again", async () => {
  const bucket = new Bucket(5 * LINES_PER_FILE, [7]);
  const kept = summaries();
  assert.equal(await prefix(bucket, kept, historyOf([["redact", 7]]), 0, 50), 1);
  // The line of a redaction is written before its log file (src/proof-log.ts, `#finishRedaction`): here the file is not yet.
  const history = historyOf([["redact", 7], ["redact", 250]]);
  bucket.reads = 0;
  assert.equal(await prefix(bucket, kept, history, 1, 50), 1);
  assert.equal(bucket.reads, 1);
  bucket.rewrite(250, true);
  assert.equal(await prefix(bucket, kept, history, 1, 50), 2);
  bucket.rewrite(250, false);
  const restored = historyOf([["redact", 7], ["redact", 250], ["restore", 250]]);
  assert.equal(await prefix(bucket, kept, restored, 2, 50), 3);
  assert.equal(await prefixFromEveryRecord(bucket, restored, 2), 3);
});

test("a file that changes after the listing is not mixed with the files listed", async () => {
  const bucket = new Bucket(5 * LINES_PER_FILE, [7]);
  const kept = summaries();
  const history = historyOf([["redact", 7]]);
  bucket.beforeRead = key => {
    if (key !== "proof-log/" + proofLogFileName(200)) return;
    bucket.rewrite(250, true);
    bucket.beforeRead = null;
  };
  assert.equal(await prefix(bucket, kept, history, 0, 50), null);
  assert.equal(await prefix(bucket, kept, history, 0, 50), 0);
});

test("a missing or short log file stops the rollover", async () => {
  const bucket = new Bucket(5 * LINES_PER_FILE);
  bucket.files.delete("proof-log/" + proofLogFileName(300));
  await assert.rejects(prefixAccounts(bucket, "proof-log/", summaries(), "production", bucket.count, historyOf([["redact", 7]]), 50), /missing published record file/);
  const short = new Bucket(5 * LINES_PER_FILE);
  const key = "proof-log/" + proofLogFileName(400);
  short.put(400, short.files.get(key)!.text.split("\n").slice(1).join("\n"));
  await assert.rejects(prefixAccounts(short, "proof-log/", summaries(), "production", short.count, historyOf([["redact", 7]]), 50), /invalid published record file/);
});
