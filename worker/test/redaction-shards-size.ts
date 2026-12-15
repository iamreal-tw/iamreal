// Measures fixing the redaction prefix at a rollover (#1296): the reads of the data bucket and the CPU time, for
// reading every log file (#1277) and for `prefixAccounts` with and without the summaries of the files.
// Not part of `pnpm test`. In Node, with a bucket in memory and made-up records (worker/docs/submit-record.md):
//   node --experimental-strip-types test/redaction-shards-size.ts [every|summaries]
import { LINES_PER_FILE, proofLogFileName, readRecordLine } from "iamreal-protocol/record.ts";
import { type PrefixAccount, RedactionLog } from "iamreal-protocol/redactions.ts";
import { type ShardSummaries, type ShardSummary, prefixAccounts } from "../src/redaction-shards.ts";
import { filled, recordVectors } from "../../protocol/test/record-vectors.ts";

const template: string = recordVectors.generated_proof_log.line_template;
const VISIBLE = '"accounts":[{"platform":"threads","username":"alice","salt":"000G40R40M30E209185GR38E1W"}]';
const HIDDEN = `"accounts":[{"platform":"threads","commitment":"${"ab".repeat(32)}"}]`;

/** A log directory of `count` records whose files are written when read, counting the reads and the listings. */
class Bucket {
  readonly etags = new Map<number, string>();
  readonly hidden = new Set<number>([7]);
  readonly count: number;
  gets = 0;
  lists = 0;
  #versions = 0;

  constructor(count: number) {
    this.count = count;
    for (let before = 0; before < count; before += LINES_PER_FILE) this.etags.set(before, `v${++this.#versions}`);
  }

  redact(seq: number): void {
    this.hidden.add(seq);
    this.etags.set(Math.floor((seq - 1) / LINES_PER_FILE) * LINES_PER_FILE, `v${++this.#versions}`);
  }

  async list(options: { cursor?: string }) {
    this.lists++;
    const files = [...this.etags.keys()];
    const start = Number(options.cursor ?? 0);
    const page = files.slice(start, start + 1000);
    const truncated = start + page.length < files.length;
    return { objects: page.map(before => ({ key: "proof-log/" + proofLogFileName(before), etag: this.etags.get(before)! })), truncated, cursor: truncated ? String(start + page.length) : undefined };
  }

  async get(key: string) {
    this.gets++;
    const before = Number(key.slice("proof-log/".length, "proof-log/".length + 16));
    let text = "";
    for (let seq = before + 1; seq <= Math.min(this.count, before + LINES_PER_FILE); seq++) {
      const line = filled(template.split("@SEQ@").join(String(seq)));
      text += this.hidden.has(seq) ? line.replace(VISIBLE, HIDDEN) : line;
    }
    return { etag: this.etags.get(before)!, text: async () => text };
  }
}

const history = (seqs: readonly number[]) => new RedactionLog(seqs.map(seq =>
  JSON.stringify({ date: "2026-12-07", action: "redact", seq, platform: "threads", reason: "law", kind: "first" }) + "\n").join(""));

async function timed(work: () => Promise<number>): Promise<{ n: number; cpuMs: number }> {
  const start = process.cpuUsage();
  const n = await work();
  const used = process.cpuUsage(start);
  return { n, cpuMs: Math.round((used.user + used.system) / 1000) };
}

const mode = process.argv[2] ?? "summaries";
if (mode === "every") {
  // Every file read and parsed, as #1277 did, and the first rollover after a deploy or a rebuild, with no summary kept.
  for (const count of [10_000, 50_000]) {
    const bucket = new Bucket(count);
    const every = await timed(async () => {
      const records: [number, readonly PrefixAccount[]][] = [];
      for (let before = 0; before < count; before += LINES_PER_FILE) {
        const file = await bucket.get("proof-log/" + proofLogFileName(before));
        for (const line of (await file.text()).split("\n").slice(0, -1)) {
          const record = readRecordLine("production", line + "\n")!;
          records.push([record.seq, record.accounts]);
        }
      }
      return history([7]).publicationPrefix(records, 0, () => true);
    });
    const everyGets = bucket.gets;
    bucket.gets = 0;
    const rows = new Map<number, ShardSummary>();
    const kept: ShardSummaries = { all: () => new Map(rows), put: (before, summary) => void rows.set(before, summary) };
    const cold = await timed(async () => history([7]).publicationPrefix((await prefixAccounts(bucket, "proof-log/", kept, "production", count, history([7]), count))!, 0, () => true));
    console.log(JSON.stringify({ count, every: { gets: everyGets, ...every }, firstRollover: { gets: bucket.gets, lists: bucket.lists, ...cold } }));
  }
} else {
  // Every file summarized at the rollover before; since then one redaction rewrote one file.
  for (const count of [10_000, 100_000, 1_000_000]) {
    const bucket = new Bucket(count);
    const rows = new Map<number, ShardSummary>();
    for (let before = 0; before < count; before += LINES_PER_FILE) {
      rows.set(before, { etag: bucket.etags.get(before)!, records: LINES_PER_FILE, historyLines: 1, accounts: before === 0 ? [[7, "threads", true]] : [] });
    }
    const kept: ShardSummaries = { all: () => new Map(rows), put: (before, summary) => void rows.set(before, summary) };
    bucket.redact(count - 150);
    const lines = history([7, count - 150]);
    const result = await timed(async () => lines.publicationPrefix((await prefixAccounts(bucket, "proof-log/", kept, "production", count, lines, 1000))!, 1, () => true));
    console.log(JSON.stringify({ count, gets: bucket.gets, lists: bucket.lists, ...result }));
  }
}
